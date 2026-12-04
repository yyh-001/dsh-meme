/**
 * Wave 2B 服务端路由、API 处理器、无头工具注册、远程下载与跨库检索集成单元测试。
 *
 * 重点覆盖：
 * 1. `image-route.js`: O(1) PackRegistry 白名单（0 额外 SQLite open）、异步读盘、ETag / If-None-Match 304、同步桩兼容；
 * 2. `export-route.js`: 流式 ZIP 导出（writeZipToStream）与同步桩兼容；
 * 3. `panel-route.js`: `/memes-panel` 与 `tapIndex` `data-plugin="dsh-meme"` 样式注入；
 * 4. `api-router.js`: 全部 34 个 op 注册、S4 upload 8MB+魔数校验、ADR-003 LAN 管理接口 403、
 *    `GET ?packId=all` 省略逐图 statSync + 启用图库优先排序 + `recentCaptionUrls` 暴露；
 * 5. 无头模式（无 `webServer`）注册并运行 `learn_meme`（含 SSRF 拦截）、`meme_list`、`meme_update`（B8）；
 * 6. `send-meme.js` + `multi-pack.js` + `createMemeService`: `packId` 过滤、`recentCaptionUrls` 写入、
 *    `prepareSendPath` 并发度上限 ≤ 2；
 * 7. `recognize.js` 与 `remote/{catalog,downloader,job-manager}.js`: 场景词识图提示词、B5 更新后自动刷新、
 *    B6 归档更新采用目录新版 archiveUrl/sha256。
 */
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { createServer } from 'node:http'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, join, resolve } from 'node:path'

import * as entryMod from '../index.js'
import { loadSharp, sharpStatus } from '../src/server/delivery/qq-resize.js'
import { encodePng } from '../src/server/media/anim.js'

import { SettingsStore } from '../src/server/config/settings-store.js'
import { createApiRouteHandler, buildApiOpMap } from '../src/server/http/api-router.js'
import { createExportRouteHandler } from '../src/server/http/export-route.js'
import { createImageRouteHandler } from '../src/server/http/image-route.js'
import { registerPanelRoute } from '../src/server/http/panel-route.js'
import { createHostGuard } from '../src/server/http/security.js'
import { recognizeCatalog, recognizeImageBytes } from '../src/server/media/recognize.js'
import { createCatalogService } from '../src/server/remote/catalog.js'
import { createRemoteDownloader } from '../src/server/remote/downloader.js'
import { createRemoteJobManager, normalizeRemoteManifest } from '../src/server/remote/job-manager.js'
import { createMemeService, createMultiPackSampler, createRecentCaptionUrls } from '../src/server/search/multi-pack.js'
import { ensurePackAt } from '../src/server/storage/pack-ops.js'
import { PackRegistry } from '../src/server/storage/pack-registry.js'
import { MemesStore, liveStore, openIndexWriter } from '../src/server/storage/sqlite-store.js'
import { unzipStore, zipStore } from '../src/server/storage/zip.js'
import { USER_PACK_ID, registerLearnMemeTool } from '../src/server/tools/learn-meme.js'
import { registerMaintainTools } from '../src/server/tools/maintain.js'
import { registerSendMemeTool } from '../src/server/tools/send-meme.js'

const home = mkdtempSync(join(tmpdir(), 'dsh-meme-wave2b-'))
const packsDir = join(home, '.dsh', 'meme-packs')
const settingsPath = join(home, '.dsh', 'dsh-expression.json')
mkdirSync(packsDir, { recursive: true })

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from('wave2b-png-payload'),
])
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('wave2b-jpeg-payload')])

function seedPack(id, name, rows) {
  const dir = join(packsDir, id)
  ensurePackAt(dir, { id, name })
  const w = openIndexWriter(dir)
  try {
    const ins = w.prepare('INSERT INTO memes (path, tag, file_name, caption, keywords, mtime, captioned_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    for (const [rel, tag, caption, keywords, bytes = PNG] of rows) {
      const full = join(dir, rel)
      mkdirSync(dirname(full), { recursive: true })
      writeFileSync(full, bytes)
      ins.run(rel, tag, rel.split('/').pop(), caption, keywords || '', Date.now(), Date.now())
    }
  } finally {
    w.close()
  }
  return dir
}

const packA = seedPack('pack-a', '图库甲', [
  ['memes/happy/a1.png', 'happy', '开心撞名', '开心 贴贴', PNG],
  ['memes/daily/moyu.jpg', 'daily', '上班摸鱼', '摸鱼 打工', JPEG],
])
const packB = seedPack('pack-b', '图库乙', [
  ['memes/happy/b1.png', 'happy', '开心撞名', '开心 大笑', PNG],
  ['memes/sad/cry.png', 'sad', '委屈大哭', '难过 破防', PNG],
])

const settingsStore = new SettingsStore(() => settingsPath)
settingsStore.replace({ packsDir, packId: 'pack-a', enabledPacks: ['pack-a'] })

const registry = new PackRegistry({ bundledDir: () => join(home, '_no_bundled_') })
const activeStore = liveStore(new MemesStore(packA))
const recentCaptionUrls = createRecentCaptionUrls(200)
const hostGuard = createHostGuard()
let adminDb = openIndexWriter(activeStore.root)

const listAllPacks = (includeSize = true) => registry.listPacks(packsDir, {
  extraRoot: activeStore.root,
  extraId: settingsStore.read().packId || '_custom',
  includeSize,
})
const activePackId = () => settingsStore.read().packId || 'pack-a'

after(() => {
  try { adminDb.close() } catch { /* ignore */ }
  try { rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) } catch { /* ignore */ }
})

// ---- 1. image-route.js: O(1) PackRegistry + async readFile + ETag / 304 ----

test('image-route:异步读取、ETag/304 Not Modified 与 PackRegistry 零重复 SQLite open', async () => {
  const handler = createImageRouteHandler({
    hostGuard,
    allowLanAccess: () => settingsStore.read().allowLanAccess === true,
    registry,
    activeStore,
    packsDirNow: () => packsDir,
    activePackId,
  })

  const srv = createServer((req, res) => { handler(req, res) })
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok))
  const base = `http://127.0.0.1:${srv.address().port}`
  try {
    // 预热一次快照
    const first = await fetch(base + '/dsh-memes/pack-a/memes/happy/a1.png')
    assert.equal(first.status, 200)
    assert.equal(first.headers.get('content-type'), 'image/png')
    const etag = first.headers.get('etag')
    assert.match(etag, /^W\/"\d+-\d+"$/, '应返回弱 ETag')
    assert.ok(first.headers.get('last-modified'), '应返回 Last-Modified')
    assert.deepEqual(Buffer.from(await first.arrayBuffer()), PNG)

    const opensAfterWarm = registry.stats.dbOpens
    // 第二次带 If-None-Match → 304 且 0 SQLite open
    const cached = await fetch(base + '/dsh-memes/pack-a/memes/happy/a1.png', {
      headers: { 'If-None-Match': etag },
    })
    assert.equal(cached.status, 304)
    assert.equal((await cached.arrayBuffer()).byteLength, 0)
    assert.equal(registry.stats.dbOpens, opensAfterWarm, '命中 PackRegistry 快照时不应再开 SQLite')

    // 未知图库显式 404（issue #23）
    const missingPack = await fetch(base + '/dsh-memes/no-such-pack/memes/happy/a1.png')
    assert.equal(missingPack.status, 404)
    assert.match(await missingPack.text(), /未知图库 no-such-pack/)

    // 未入索引路径 404
    const unindexed = await fetch(base + '/dsh-memes/pack-a/memes/happy/unindexed.png')
    assert.equal(unindexed.status, 404)

    // 同步测试桩（无 res.write）同样同步返回 200 + ETag 且支持 304
    let syncStatus = 0
    let syncHeaders = null
    handler(
      { method: 'GET', url: '/dsh-memes/pack-a/memes/happy/a1.png', headers: { host: '127.0.0.1:3999' } },
      { writeHead(s, h) { syncStatus = s; syncHeaders = h }, end() {} },
    )
    assert.equal(syncStatus, 200)
    assert.equal(syncHeaders.ETag, etag)

    let sync304 = 0
    handler(
      { method: 'GET', url: '/dsh-memes/pack-a/memes/happy/a1.png', headers: { host: '127.0.0.1:3999', 'if-none-match': etag } },
      { writeHead(s) { sync304 = s }, end() {} },
    )
    assert.equal(sync304, 304)
  } finally {
    srv.close()
  }
})

// ---- 2. export-route.js & panel-route.js ----

test('export-route 流式写出 ZIP 且 panel-route 注入带 data-plugin 的小图样式', async () => {
  const exportHandler = createExportRouteHandler({
    hostGuard,
    allowLanAccess: () => false,
    activeStore,
    listAllPacks: () => listAllPacks(false),
    getAdminDb: () => adminDb,
  })
  const srv = createServer((req, res) => { exportHandler(req, res) })
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok))
  try {
    const res = await fetch(`http://127.0.0.1:${srv.address().port}/dsh-memes-export?packId=pack-a`)
    assert.equal(res.status, 200)
    assert.equal(res.headers.get('content-type'), 'application/zip')
    const zipBuf = Buffer.from(await res.arrayBuffer())
    const entries = unzipStore(zipBuf)
    assert.ok(entries.has('index.db'))
    assert.ok(entries.has('manifest.json'))
    assert.deepEqual(entries.get('memes/happy/a1.png'), PNG)
    assert.deepEqual(entries.get('memes/daily/moyu.jpg'), JPEG)
  } finally {
    srv.close()
  }

  // panel-route + tapIndex
  const registered = []
  let transform = null
  const webServer = {
    register(r) { registered.push(r); return () => {} },
    tapIndex(fn) { transform = fn; return () => {} },
  }
  registerPanelRoute({ effect: (b) => b() }, webServer, {
    hostGuard,
    allowLanAccess: () => false,
    config: { memeSize: 180 },
  })
  assert.equal(registered[0].path, '/memes-panel')
  const tapped = transform('<html><head></head><body></body></html>')
  assert.match(tapped, /<style data-plugin="dsh-meme">/)
  assert.match(tapped, /max-width:180px/)
})

// ---- 3. api-router.js: S4 upload + ADR-003 LAN 分权 + GET ?packId=all ----

test('api-router:覆盖全 op 分发、S4 upload 8MB+魔数校验、ADR-003 LAN 403 与 packId=all 暴露 recentCaptionUrls', async () => {
  const catalogService = createCatalogService({ settingsStore })
  const downloader = createRemoteDownloader({ assetMirrors: catalogService.assetMirrors })
  const reloadMemeStore = (dir, packId) => {
    const next = new MemesStore(dir)
    const nextDb = openIndexWriter(dir)
    try { adminDb.close() } catch { /* ignore */ }
    activeStore.replace(next)
    adminDb = nextDb
    settingsStore.write({ memeRoot: resolve(dir), packId: packId || '_custom' })
  }
  const ensureUserPack = () => {
    const dir = join(packsDir, USER_PACK_ID)
    ensurePackAt(dir, { id: USER_PACK_ID, name: '我的收藏(升级不丢)' })
    registry.invalidate(USER_PACK_ID)
    return dir
  }
  const jobManager = createRemoteJobManager({
    registry,
    settingsStore,
    activeStore,
    packsDirNow: () => packsDir,
    activePackId,
    listAllPacks: () => listAllPacks(false),
    reloadMemeStore,
    enablePack: (id, before) => settingsStore.write({ enabledPacks: [...new Set([...before, id])] }),
    closeAdminDb: () => { try { adminDb.close() } catch { /* ignore */ } },
    downloader,
    catalogService,
  })

  const deps = {
    ctx: { get: () => undefined },
    hostGuard,
    allowLanAccess: () => settingsStore.read().allowLanAccess === true,
    registry,
    settingsStore,
    activeStore,
    getAdminDb: () => adminDb,
    packsDirNow: () => packsDir,
    activePackId,
    listAllPacks,
    packPayload: () => ({ packId: activePackId(), packs: listAllPacks(true) }),
    writeTarget: () => activeStore.root,
    ensureUserPack,
    isVolatileRoot: () => false,
    volatileNote: () => '',
    recognizeSelection: () => null,
    defaultRecognizeSelection: () => null,
    reloadMemeStore,
    enablePack: (id, before) => settingsStore.write({ enabledPacks: [...new Set([...before, id])] }),
    catalogService,
    downloader,
    jobManager,
    recentCaptionUrls,
  }

  const opMap = buildApiOpMap(deps)
  assert.ok(opMap.size >= 34, '应注册全部 34 个 API op,实际: ' + opMap.size)

  const apiHandler = createApiRouteHandler(deps)
  const callApi = (method, url, body, host = '127.0.0.1:3999') => new Promise((resolve_, reject) => {
    const req = new EventEmitter()
    req.method = method
    req.url = url
    req.headers = { host }
    const res = {
      statusCode: null,
      body: '',
      writeHead(s) { res.statusCode = s },
      end(b) { if (b) res.body += String(b); resolve_({ statusCode: res.statusCode, json: JSON.parse(res.body) }) },
    }
    apiHandler(req, res).catch(reject)
    if (method === 'POST') {
      process.nextTick(() => {
        req.emit('data', Buffer.from(JSON.stringify(body)))
        req.emit('end')
      })
    }
  })

  // S4-1: 非法魔数（HTML 伪装 .png）被拒绝
  const fakeImg = await callApi('POST', '/', {
    op: 'upload',
    tag: 'happy',
    fileName: 'evil.png',
    dataBase64: Buffer.from('<script>alert(1)</script>').toString('base64'),
  })
  assert.equal(fakeImg.statusCode, 400)
  assert.equal(fakeImg.json.ok, false)
  assert.match(fakeImg.json.error, /不是有效的/)

  // S4-2: 超过 8MB 的上传被拒绝
  const huge = Buffer.concat([PNG, Buffer.alloc(8 * 1024 * 1024 + 16)])
  const tooBig = await callApi('POST', '/', {
    op: 'upload',
    tag: 'happy',
    fileName: 'huge.png',
    dataBase64: huge.toString('base64'),
  })
  assert.equal(tooBig.statusCode, 400)
  assert.match(tooBig.json.error, /超限/)

  // S4-3: 真实 PNG 上传成功并立即刷新快照
  const goodUp = await callApi('POST', '/', {
    op: 'upload',
    tag: 'happy',
    fileName: 'real.png',
    dataBase64: PNG.toString('base64'),
    caption: '合法上传',
  })
  assert.equal(goodUp.statusCode, 200)
  assert.equal(goodUp.json.ok, true)

  // ADR-003: 打开 allowLanAccess 后,LAN 可读 GET ?packId=all,但 browse / setAgentsMd / deleteMemePack 403
  settingsStore.write({ allowLanAccess: true, enabledPacks: ['pack-b'] })
  recentCaptionUrls.record('开心撞名', '/dsh-memes/pack-b/memes/happy/b1.png')

  const lanGet = await callApi('GET', '/dsh-memes-api?packId=all', null, '192.168.1.88:3999')
  assert.equal(lanGet.statusCode, 200)
  assert.equal(lanGet.json.ok, true)
  // P1: 默认 packId=all 不逐图 statSync 附带 size
  assert.equal('size' in lanGet.json.memes[0], false, 'packId=all 默认省略逐图 size 避免 statSync 风暴')
  // 启用包 pack-b 排在未启用包 pack-a 之前
  assert.match(lanGet.json.memes[0].path, /^pack-b\//, '已启用图库应排在未启用图库之前')
  // L3: 暴露 recentCaptionUrls
  assert.equal(lanGet.json.recentCaptionUrls['开心撞名'], '/dsh-memes/pack-b/memes/happy/b1.png')

  // includeSize=1 按需返回 size
  const withSize = await callApi('GET', '/dsh-memes-api?packId=all&includeSize=1')
  assert.equal(typeof withSize.json.memes[0].size, 'number')

  // LAN 调用高危管理 op 全部 403
  for (const op of ['browse', 'setAgentsMd', 'deleteMemePack']) {
    const blocked = await callApi('POST', '/', { op }, '192.168.1.88:3999')
    assert.equal(blocked.statusCode, 403, 'LAN 应拦截高危 op: ' + op)
  }

  settingsStore.write({ allowLanAccess: false, enabledPacks: ['pack-a', 'pack-b'] })
})

// ---- 4. 无头模式工具注册（B8）+ send_meme packId/recentCaptionUrls/并发限流 ----

test('无头模式(无 webServer)可独立注册并运行 learn_meme / meme_list / meme_update / send_meme', async () => {
  const registeredTools = []
  const headlessCtx = {
    get(name) {
      // 故意不提供 webServer！
      if (name === 'attachments') {
        return { readImage: async () => ({ data: PNG, ref: { mediaType: 'image/png', name: 'cat.png' } }) }
      }
      return undefined
    },
    tools: { register(t) { registeredTools.push(t) } },
  }

  const ensureUserPack = () => {
    const dir = join(packsDir, USER_PACK_ID)
    ensurePackAt(dir, { id: USER_PACK_ID, name: '我的收藏(升级不丢)' })
    registry.invalidate(USER_PACK_ID)
    return dir
  }

  registerLearnMemeTool(headlessCtx, {
    registry,
    activeStore,
    ensureUserPack,
    recognizeSelection: () => null,
    getAdminDb: () => null, // 无头模式没有 adminDb，走短开短关 writer
  })
  registerMaintainTools(headlessCtx, {
    registry,
    activeStore,
    listAllPacks: () => listAllPacks(false),
    enabledIds: () => ['pack-a', 'pack-b'],
    activePackId,
  })

  const sampler = createMultiPackSampler({
    registry,
    settingsStore,
    activeStore,
    activePackId,
    packsDirNow: () => packsDir,
    recentCaptionUrls,
  })

  // 验证 prepareSendPath 并发度严格 ≤ 2
  let inFlight = 0
  let maxInFlight = 0
  registerSendMemeTool(headlessCtx, sampler, null, '/dsh-memes', {
    recentCaptionUrls,
    async prepareSendPath(abs) {
      inFlight++
      if (inFlight > maxInFlight) maxInFlight = inFlight
      await new Promise((r) => setTimeout(r, 15))
      inFlight--
      return abs
    },
  })

  const names = registeredTools.map((t) => t.name).sort()
  assert.deepEqual(names, ['learn_meme', 'meme_list', 'meme_update', 'send_meme'], '无 webServer 仍应注册全部 4 个工具(B8)')

  // learn_meme 无头学图写入「我的收藏」+ 拦截 SSRF imageUrl
  const learn = registeredTools.find((t) => t.name === 'learn_meme')
  const exec = { agent: { inbox: { nextTurn: [{ content: [{ type: 'image', attachment: { attachmentId: 'a1' } }] }] } } }
  const learned = await learn.execute({ tag: 'happy', caption: '无头收藏' }, exec)
  assert.equal(learned.ok, true, learned.message)
  assert.ok(existsSync(join(packsDir, USER_PACK_ID, learned.path)))

  const ssrfBlocked = await learn.execute({ tag: 'happy', imageUrl: 'http://127.0.0.1:9999/internal.png' }, exec)
  assert.equal(ssrfBlocked.ok, false)
  assert.match(ssrfBlocked.message, /私网或本机/)

  // meme_list & meme_update
  const memeList = registeredTools.find((t) => t.name === 'meme_list')
  const memeUpdate = registeredTools.find((t) => t.name === 'meme_update')
  const listed = await memeList.execute({ packId: 'pack-b' })
  assert.equal(listed.ok, true)
  assert.equal(listed.rows.length, 2)
  const upd = await memeUpdate.execute({ path: listed.rows[0].path, caption: '更新后描述' })
  assert.equal(upd.ok, true)
  assert.equal(registry.getSnapshot(packB).byPath.get('memes/happy/b1.png').caption, '更新后描述')

  // send_meme: packId 过滤 + recentCaptionUrls 记录 + prepareSendPath 并发 ≤ 2
  const sendMeme = registeredTools.find((t) => t.name === 'send_meme')
  assert.ok(sendMeme.parameters.properties.packId, 'send_meme 应暴露 packId 参数')
  recentCaptionUrls.clear()
  const filtered = await sendMeme.execute({ tag: 'happy', packId: 'pack-a', limit: 10 }, {})
  assert.equal(filtered.ok, true)
  assert.ok(filtered.hits.every((h) => h.library === '图库甲'))
  assert.ok(maxInFlight <= 2, 'prepareSendPath 并发度必须 ≤ 2,实际: ' + maxInFlight)
  assert.match(recentCaptionUrls.get('开心撞名'), /^\/dsh-memes\/pack-a\/memes\/happy\/a1\.png$/)

  // createMemeService
  const svc = createMemeService({ sampler })
  assert.equal(svc.contractVersion, 1)
  assert.ok(Object.isFrozen(svc))
  const picked = svc.pick({ query: '摸鱼' })
  assert.equal(picked.ok, true)
  assert.ok(isAbsolute(picked.path) && existsSync(picked.path))
})

// ---- 5. recognize.js + remote/{catalog,downloader,job-manager}.js (B5 & B6) ----

test('recognizeImageBytes 提示词引导口语场景词,并兼容 reasoning-delta JSON 兜底', async () => {
  let capturedPrompt = ''
  const llm = {
    async resolveModelInfo() { return { inputModalities: ['text', 'image'] } },
    async resolveCallConfig(cfg) { return cfg },
    prepareCall() {
      return {
        stream(args) {
          capturedPrompt = args.messages[0].content[0].text
          return (async function* () {
            yield { type: 'reasoning-delta', text: '思考结果 {"tag":"daily","caption":"打工摸鱼","keywords":"摸鱼 打工 摆烂"}' }
          })()
        },
      }
    },
    listProviders: () => [{ id: 'p1', name: 'P1' }, { id: 'bad', name: 'Bad' }],
    async listModels(id) {
      if (id === 'bad') throw new Error('offline')
      return [{ id: 'm1', name: 'M1', inputModalities: ['text', 'image'] }]
    },
  }
  const attachments = { async saveImage() { return { attachmentId: 'att-rec' } } }
  const rec = await recognizeImageBytes(llm, attachments, { provider: 'p1', model: 'm1' }, PNG, 'image/png', 'x.png')
  assert.match(capturedPrompt, /摸鱼|贴贴|敷衍/, '识图提示词应引导输出聊天场景口语词')
  assert.equal(rec.tag, 'daily')
  assert.equal(rec.caption, '打工摸鱼')
  assert.equal(rec.animation, null)

  const cat = await recognizeCatalog(llm, { provider: 'p1', model: 'm1' })
  assert.equal(cat.providers.length, 1)
  assert.equal(cat.providers[0].models[0].image, true)
})

test('remote/job-manager:B5 清单更新后刷新快照与 store,B6 归档更新自动采用目录新版 archiveUrl/sha256', async () => {
  // 造 v1 和 v2 两个 ZIP 包挂在本地 HTTP fixture
  const mkZip = (id, version, cap) => {
    const tmp = mkdtempSync(join(tmpdir(), 'dsh-meme-zip-'))
    try {
      ensurePackAt(tmp, { id, name: '市场包-' + version })
      const w = openIndexWriter(tmp)
      w.prepare('INSERT INTO memes VALUES (?,?,?,?,?,?,?)').run('memes/happy/x.png', 'happy', 'x.png', cap, '开心', 1, 1)
      w.close()
      const buf = zipStore([
        { name: 'index.db', data: readFileSync(join(tmp, 'index.db')) },
        { name: 'manifest.json', data: Buffer.from(JSON.stringify({ id, name: '市场包-' + version, version })) },
        { name: 'memes/happy/x.png', data: PNG },
      ])
      return { buf, sha256: createHash('sha256').update(buf).digest('hex') }
    } finally {
      try { rmSync(tmp, { recursive: true, force: true }) } catch { /* ignore */ }
    }
  }
  const v1 = mkZip('arc-pack', '1.0.0', '第一版')
  const v2 = mkZip('arc-pack', '2.0.0', '第二版')

  let catalogPayload = null
  const srv = createServer((req, res) => {
    const p = (req.url || '').split('?')[0]
    if (p === '/catalog.json') {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(catalogPayload))
      return
    }
    if (p === '/v1.zip') { res.writeHead(200, { 'Content-Type': 'application/zip' }); res.end(v1.buf); return }
    if (p === '/v2.zip') { res.writeHead(200, { 'Content-Type': 'application/zip' }); res.end(v2.buf); return }
    if (p === '/img.png') { res.writeHead(200, { 'Content-Type': 'image/png' }); res.end(PNG); return }
    res.writeHead(404); res.end('nope')
  })
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok))
  const base = `http://127.0.0.1:${srv.address().port}`
  catalogPayload = {
    schemaVersion: 1,
    packs: [{ id: 'arc-pack', name: '市场包-2.0.0', version: '2.0.0', archiveUrl: base + '/v2.zip', sha256: v2.sha256 }],
  }

  try {
    // 默认严格 SSRF 拦截本机 fixture
    const strictDl = createRemoteDownloader()
    await assert.rejects(strictDl.fetchRemoteArchive(base + '/v1.zip', v1.sha256), /私网或本机/)

    // 显式 allowPrivateHosts 允许本地 fixture
    const catalogService = createCatalogService({
      settingsStore,
      config: { remoteDirUrl: base + '/catalog.json' },
      allowPrivateHosts: true,
      catalogCachePath: join(home, '.dsh', 'catalog-cache-test.json'),
    })
    const downloader = createRemoteDownloader({
      assetMirrors: catalogService.assetMirrors,
      allowPrivateHosts: true,
    })
    const reloadMemeStore = (dir, packId) => {
      const next = new MemesStore(dir)
      const nextDb = openIndexWriter(dir)
      try { adminDb.close() } catch { /* ignore */ }
      activeStore.replace(next)
      adminDb = nextDb
      settingsStore.write({ memeRoot: resolve(dir), packId: packId || '_custom' })
    }
    const jm = createRemoteJobManager({
      registry,
      settingsStore,
      activeStore,
      packsDirNow: () => packsDir,
      activePackId,
      listAllPacks: () => listAllPacks(false),
      reloadMemeStore,
      enablePack: (id, before) => settingsStore.write({ enabledPacks: [...new Set([...before, id])] }),
      closeAdminDb: () => { try { adminDb.close() } catch { /* ignore */ } },
      downloader,
      catalogService,
    })

    const waitDone = async (jobId) => {
      for (let i = 0; i < 100; i++) {
        const j = jm.getJob(jobId)
        if (j && j.state !== 'running') return j
        await new Promise((r) => setTimeout(r, 20))
      }
      throw new Error('job timeout')
    }

    // 先装 v1
    const j1 = jm.startArchiveJob({ archiveUrl: base + '/v1.zip', sha256: v1.sha256, requestedId: 'arc-pack', name: '市场包-1.0.0', version: '1.0.0' })
    const done1 = await waitDone(j1.id)
    assert.equal(done1.state, 'done', done1.message)
    assert.equal(activeStore.list().memes[0].caption, '第一版')

    // 拉一次目录缓存新版 v2，再用 B6 startArchiveUpdateJob 更新（sub 里仍是旧 v1 archiveUrl/sha256）
    const dirData = await catalogService.fetchRemoteDirectory()
    assert.equal(dirData.entries[0].version, '2.0.0')
    const sub = settingsStore.read().remoteSubs.find((s) => s.id === 'arc-pack')
    const j2 = jm.startArchiveUpdateJob(sub)
    const done2 = await waitDone(j2.id)
    assert.equal(done2.state, 'done', done2.message)
    assert.equal(activeStore.list().memes[0].caption, '第二版', 'B6: 应拉取并校验目录新版 v2')

    // B5: 清单任务 fresh → update 事务提交后自动 invalidate + activeStore.refresh()
    const m1 = normalizeRemoteManifest({ id: 'mf-pack', name: '清单包', version: '1', memes: [{ url: base + '/img.png', tag: 'happy', caption: '旧描述', file: 'one.png' }] }, '', base + '/m.json')
    const jm1 = await waitDone(jm.startRemoteJob(m1, base + '/m.json', 'fresh').id)
    assert.equal(jm1.state, 'done', jm1.message)
    assert.equal(activeStore.list().memes[0].caption, '旧描述')

    const m2 = normalizeRemoteManifest({ id: 'mf-pack', name: '清单包', version: '2', memes: [{ url: base + '/img.png', tag: 'happy', caption: '新描述B5', file: 'one.png' }] }, '', base + '/m.json')
    const jm2 = await waitDone(jm.startRemoteJob(m2, base + '/m.json', 'update').id)
    assert.equal(jm2.state, 'done', jm2.message)
    assert.equal(activeStore.list().memes[0].caption, '新描述B5', 'B5: update 后 activeStore 应已刷新')
    assert.equal(registry.getSnapshot(join(packsDir, 'mf-pack')).rows[0].caption, '新描述B5', 'B5: registry 快照应已同步刷新')
  } finally {
    srv.close()
  }
})

// ---- 6. Wave 2C: 真实 index.js apply() 端到端集成测试 ----

function runWithTempHome(prefix, fn) {
  const tmpHome = mkdtempSync(join(tmpdir(), prefix))
  const prevMemeHome = process.env.DSH_MEME_HOME
  const prevDshHome = process.env.DSH_HOME
  process.env.DSH_MEME_HOME = tmpHome
  process.env.DSH_HOME = join(tmpHome, '.dsh')
  return Promise.resolve()
    .then(() => fn(tmpHome))
    .finally(() => {
      if (prevMemeHome === undefined) delete process.env.DSH_MEME_HOME
      else process.env.DSH_MEME_HOME = prevMemeHome
      if (prevDshHome === undefined) delete process.env.DSH_HOME
      else process.env.DSH_HOME = prevDshHome
      try { rmSync(tmpHome, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) } catch { /* ignore */ }
    })
}

function seedPackIn(rootPacksDir, id, name, rows) {
  const dir = join(rootPacksDir, id)
  ensurePackAt(dir, { id, name })
  const w = openIndexWriter(dir)
  try {
    const ins = w.prepare('INSERT INTO memes (path, tag, file_name, caption, keywords, mtime, captioned_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    for (const [rel, tag, caption, keywords, bytes = PNG] of rows) {
      const full = join(dir, rel)
      mkdirSync(dirname(full), { recursive: true })
      writeFileSync(full, bytes)
      ins.run(rel, tag, rel.split('/').pop(), caption, keywords || '', Date.now(), Date.now())
    }
  } finally {
    w.close()
  }
  return dir
}

test('apply() 端到端: ADR-003 LAN 高危管理 op 403、默认 SSRF 拦截与 ctx.effect 卸载释放 adminDb (B3)', async () => {
  await runWithTempHome('dsh-meme-e2e-admin-', async (tmpHome) => {
    const tmpPacks = join(tmpHome, '.dsh', 'meme-packs')
    const packDir = seedPackIn(tmpPacks, 'e2e-pack', '端到端图库', [
      ['memes/happy/a.png', 'happy', '开心测试', '开心', PNG],
    ])
    const settingsFile = join(tmpHome, '.dsh', 'dsh-expression.json')
    mkdirSync(dirname(settingsFile), { recursive: true })
    writeFileSync(settingsFile, JSON.stringify({
      memeRoot: packDir,
      packId: 'e2e-pack',
      enabledPacks: ['e2e-pack'],
      allowLanAccess: true,
    }))

    const routes = []
    const disposers = []
    const webServer = {
      host: '127.0.0.1',
      port: 3999,
      register(r) { routes.push(r); return () => {} },
      tapIndex() { return () => {} },
    }
    const ctx = {
      effect(body) {
        const d = body()
        if (typeof d === 'function') disposers.push(d)
        return d
      },
      on() {},
      get(k) { return k === 'webServer' ? webServer : undefined },
      tools: { register() {} },
      agentDefaultModel: null,
    }

    entryMod.apply(ctx, {})
    const api = routes.find((r) => r.path === '/dsh-memes-api')
    assert.ok(api, 'apply() 应注册 /dsh-memes-api')

    const call = (method, url, body, host = '127.0.0.1:3999') => new Promise((ok, fail) => {
      const req = new EventEmitter()
      req.method = method
      req.url = url
      req.headers = { host }
      const res = {
        statusCode: null,
        body: '',
        writeHead(s) { res.statusCode = s },
        end(b) { if (b) res.body += String(b); ok({ statusCode: res.statusCode, json: JSON.parse(res.body) }) },
      }
      api.handler(req, res).catch(fail)
      if (method === 'POST') {
        process.nextTick(() => {
          req.emit('data', Buffer.from(JSON.stringify(body)))
          req.emit('end')
        })
      }
    })

    // 1. LAN 允许只读 GET ?packId=all，拦截高危管理 op
    const lanGet = await call('GET', '/dsh-memes-api?packId=all', null, '192.168.1.66:3999')
    assert.equal(lanGet.statusCode, 200)
    assert.equal(lanGet.json.ok, true)

    for (const op of ['browse', 'setAgentsMd', 'deleteMemePack']) {
      const denied = await call('POST', '/', { op }, '192.168.1.66:3999')
      assert.equal(denied.statusCode, 403, 'apply() LAN 应拦截高危 op: ' + op)
    }

    const loopbackBrowse = await call('POST', '/', { op: 'browse', path: tmpPacks }, '127.0.0.1:3999')
    assert.equal(loopbackBrowse.statusCode, 200)
    assert.equal(loopbackBrowse.json.ok, true)

    // 2. 生产默认 SSRF 严格拦截本机地址（未设置 allowPrivateRemote）
    const ssrf = await call('POST', '/', { op: 'previewManifest', manifestUrl: 'http://127.0.0.1:1/m.json' })
    assert.equal(ssrf.statusCode, 400)
    assert.equal(ssrf.json.ok, false)
    assert.match(ssrf.json.error, /私网或本机/)

    // 3. B3: 执行全部 ctx.effect 清理器后，adminDb 句柄释放，Windows 下可立即重命名非内置图库目录
    assert.ok(disposers.length >= 1, '应注册包含 adminDb 在内的 ctx.effect 清理器')
    for (const dispose of disposers) dispose()
    const renamed = packDir + '-renamed'
    renameSync(packDir, renamed)
    assert.equal(existsSync(renamed), true, 'B3: 卸载清理 adminDb 后应能立即重命名包目录（无 EBUSY）')
  })
})

test('apply() 端到端: 无头模式（无 webServer）仍注册并可调用 learn_meme / meme_list / meme_update (B8)', async () => {
  await runWithTempHome('dsh-meme-e2e-headless-', async (tmpHome) => {
    const tmpPacks = join(tmpHome, '.dsh', 'meme-packs')
    const packDir = seedPackIn(tmpPacks, 'hl-pack', '无头图库', [
      ['memes/happy/h1.png', 'happy', '原始描述', '开心', PNG],
    ])
    const settingsFile = join(tmpHome, '.dsh', 'dsh-expression.json')
    mkdirSync(dirname(settingsFile), { recursive: true })
    writeFileSync(settingsFile, JSON.stringify({ memeRoot: packDir, packId: 'hl-pack', enabledPacks: ['hl-pack'] }))

    const tools = []
    const ctx = {
      effect(body) { return body() },
      on() {},
      get(k) {
        // 故意不提供 webServer
        if (k === 'attachments') {
          return { readImage: async () => ({ data: PNG, ref: { mediaType: 'image/png', name: 'hl.png' } }) }
        }
        return undefined
      },
      tools: { register(t) { tools.push(t) } },
      agentDefaultModel: null,
    }

    entryMod.apply(ctx, {})
    const names = tools.map((t) => t.name).sort()
    assert.deepEqual(names, ['learn_meme', 'meme_list', 'meme_update'], 'B8: 无 webServer 时也应注册维护与学图工具')

    const learn = tools.find((t) => t.name === 'learn_meme')
    const memeList = tools.find((t) => t.name === 'meme_list')
    const memeUpdate = tools.find((t) => t.name === 'meme_update')

    const exec = { agent: { inbox: { nextTurn: [{ content: [{ type: 'image', attachment: { attachmentId: 'hl-1' } }] }] } } }
    const learned = await learn.execute({ tag: 'happy', caption: '无头端到端收藏' }, exec)
    assert.equal(learned.ok, true, learned.message)

    const listed = await memeList.execute({ packId: 'hl-pack' })
    assert.equal(listed.ok, true)
    assert.equal(listed.rows.length, 1)

    const updated = await memeUpdate.execute({ path: listed.rows[0].path, caption: '无头端到端更新' })
    assert.equal(updated.ok, true)
  })
})

test('apply() 端到端: OneBot 会话启用 qqSendResize 时发图经 .send-cache 缩图 (B7)', async () => {
  await loadSharp()
  await runWithTempHome('dsh-meme-e2e-onebot-', async (tmpHome) => {
    const tmpPacks = join(tmpHome, '.dsh', 'meme-packs')
    // 造一张 600x400 合法真 PNG（超过目标长边 260px，触发 sharp 实际缩图）
    const w = 600
    const h = 400
    const rgba = Buffer.alloc(w * h * 4, 0x80)
    const bigPng = encodePng(w, h, rgba)
    const packDir = seedPackIn(tmpPacks, 'ob-pack', 'OneBot图库', [
      ['memes/happy/big.png', 'happy', '大尺寸测试', '开心 大图', bigPng],
    ])
    const settingsFile = join(tmpHome, '.dsh', 'dsh-expression.json')
    mkdirSync(dirname(settingsFile), { recursive: true })
    writeFileSync(settingsFile, JSON.stringify({
      memeRoot: packDir,
      packId: 'ob-pack',
      enabledPacks: ['ob-pack'],
      qqSendResize: true,
      qqSendEdge: 260,
    }))

    const sid = '22109686-120f-9f40-d05e-4efce7f6c7df'
    const qqStateDir = join(tmpHome, '.dsh', 'dsh-qq')
    mkdirSync(qqStateDir, { recursive: true })
    writeFileSync(join(qqStateDir, 'session-state.json'), JSON.stringify({
      gens: {},
      sessions: { 'qq:10001:group:20002@iso': sid },
      turns: {},
    }))

    const tools = []
    const disposers = []
    const webServer = {
      host: '127.0.0.1',
      port: 3999,
      register() { return () => {} },
      tapIndex() { return () => {} },
    }
    const ctx = {
      effect(body) {
        const d = body()
        if (typeof d === 'function') disposers.push(d)
        return d
      },
      on() {},
      get(k) {
        if (k === 'webServer') return webServer
        if (k === 'dshHomePath') return (sub) => join(tmpHome, '.dsh', sub)
        return undefined
      },
      tools: { register(t) { tools.push(t) } },
      agentDefaultModel: null,
    }

    try {
      entryMod.apply(ctx, {})
      const sendMeme = tools.find((t) => t.name === 'send_meme')
      assert.ok(sendMeme, '应注册 send_meme')
      const res = await sendMeme.execute({ tag: 'happy', limit: 1 }, {
        agent: {
          session: {
            id: sid,
            header: { id: sid, cwd: tmpHome },
            snapshotEvents: () => [],
          },
        },
      })
      assert.equal(res.ok, true)
      assert.match(res.message, /qq_send_image\(file=\.\.\.\)/, 'OneBot 会话应走 qq_send_image 投递')
      assert.equal(res.hits.length, 1)
      if (sharpStatus() === true) {
        assert.ok(res.hits[0].path.includes('.send-cache'), 'B7: OneBot 开启 qqSendResize 后应返回 .send-cache 缩图路径: ' + res.hits[0].path)
        assert.ok(existsSync(res.hits[0].path), '缩图文件应已落盘')
      } else {
        assert.ok(existsSync(res.hits[0].path), '无 sharp 环境下回退原图路径')
      }
    } finally {
      for (const dispose of disposers) dispose()
    }
  })
})
