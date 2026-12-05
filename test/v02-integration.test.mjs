/**
 * v0.2.x 服务端 Wave 2 端到端集成测试：
 * 经真实 `index.js` `apply()` 启动完整路由与工具链 + 本地 HTTP 模拟 OpenAI `/v1/embeddings` 服务，验证：
 * 1. 全部 8 个新增管理 op（`setLocale`, `setEmbeddingConfig`, `testEmbedding`, `syncEmbeddings`,
 *    `embeddingJobStatus`, `inspectPackHealth`, `fixPackHealth`, `getDiagnostics`）；
 * 2. API Key 零泄漏（`getMemeRoot`、`setEmbeddingConfig`、`GET ?packId=all`、`getDiagnostics` 全程脱敏）；
 * 3. ADR-003 局域网分权：LAN IP 调用高危新 op 一律 403；
 * 4. `send_meme` 开启可选 L4 后实现零词面重叠语义召回，关闭或后端故障时零报错平滑回退 L1–L3；
 * 5. `inspectPackHealth` + `fixPackHealth` 安全修复且绝不删除重复图片文件。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { createServer } from 'node:http'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import * as entryMod from '../index.js'
import { ensurePackAt } from '../src/server/storage/pack-ops.js'
import { openIndexWriter } from '../src/server/storage/sqlite-store.js'

function makePng(tag) {
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.from(tag),
  ])
}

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
      try { rmSync(tmpHome, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) } catch { /* 忽略 */ }
    })
}

function createApiCaller(apiHandler) {
  return (method, url, body, host = '127.0.0.1:3999') => new Promise((resolve_, reject) => {
    const req = new EventEmitter()
    req.method = method
    req.url = url
    req.headers = { host }
    const res = {
      statusCode: null,
      body: '',
      writeHead(status) { res.statusCode = status },
      end(chunk) {
        if (chunk !== undefined) res.body += String(chunk)
        try {
          resolve_({ statusCode: res.statusCode, rawBody: res.body, json: JSON.parse(res.body) })
        } catch (err) {
          reject(new Error('Non-JSON response (' + res.statusCode + '): ' + res.body))
        }
      },
    }
    Promise.resolve(apiHandler(req, res)).catch(reject)
    if (method === 'POST') {
      process.nextTick(() => {
        req.emit('data', Buffer.from(JSON.stringify(body)))
        req.emit('end')
      })
    }
  })
}

function startMockEmbeddingServer() {
  const state = {
    calls: 0,
    lastAuth: '',
    failMode: false,
  }
  const vectorRules = [
    ['灵魂出窍', [1.0, 0.0, 0.0, 0.0]],
    ['精神内耗', [0.99, 0.04, 0.0, 0.0]],
    ['猫猫比心', [0.0, 1.0, 0.0, 0.0]],
    ['喝水', [0.0, 0.0, 1.0, 0.0]],
  ]
  const srv = createServer((req, res) => {
    let raw = ''
    req.on('data', (c) => { raw += c })
    req.on('end', () => {
      state.calls++
      state.lastAuth = String(req.headers.authorization || '')
      if (state.failMode) {
        res.writeHead(503, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: { message: 'embedding backend unavailable' } }))
        return
      }
      if (req.method !== 'POST' || !String(req.url || '').endsWith('/embeddings')) {
        res.writeHead(404, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: 'not found' }))
        return
      }
      const parsed = JSON.parse(raw || '{}')
      const inputs = Array.isArray(parsed.input) ? parsed.input : [parsed.input]
      const data = inputs.map((text, index) => {
        const s = String(text || '')
        let vec = [0.05, 0.05, 0.05, 0.9]
        for (const [kw, v] of vectorRules) {
          if (s.includes(kw)) { vec = v; break }
        }
        return { index, embedding: vec }
      })
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ model: parsed.model || 'mock-emb', data }))
    })
  })
  return new Promise((ok) => {
    srv.listen(0, '127.0.0.1', () => {
      ok({
        srv,
        state,
        baseUrl: `http://127.0.0.1:${srv.address().port}/v1`,
        close: () => new Promise((done) => srv.close(() => done())),
      })
    })
  })
}

test('v0.2.x 端到端集成: 8 个新增 op、API Key 零泄漏、LAN 403、L4 语义 send_meme 与图库体检安全修复', async () => {
  await runWithTempHome('dsh-meme-v02-e2e-', async (tmpHome) => {
    const packsDir = join(tmpHome, '.dsh', 'meme-packs')
    const packDir = join(packsDir, 'v02-pack')
    ensurePackAt(packDir, { id: 'v02-pack', name: 'v0.2 集成图库' })

    const dupBytes = makePng('dup-bytes-exact-match')
    const writeImg = (rel, buf) => {
      const full = join(packDir, rel)
      mkdirSync(dirname(full), { recursive: true })
      writeFileSync(full, buf)
    }

    writeImg('memes/work/burnout.png', makePng('burnout-unique'))
    writeImg('memes/happy/cat.png', dupBytes)
    writeImg('memes/happy/cat_copy.png', dupBytes) // 精确重复文件，绝不能被自动删除
    writeImg('memes/daily/d1.png', makePng('d1-a'))
    writeImg('memes/daily/d2.png', makePng('d2-bb'))
    writeImg('memes/daily/d3.png', makePng('d3-ccc'))
    writeImg('memes/daily/d4.png', makePng('d4-dddd'))
    writeImg('memes/daily/d5.png', makePng('d5-eeeee'))
    writeImg('memes/sad/unindexed.png', makePng('unindexed-extra'))

    const w = openIndexWriter(packDir)
    try {
      const ins = w.prepare(
        'INSERT INTO memes (path, tag, file_name, caption, keywords, mtime, captioned_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      ins.run('memes/work/burnout.png', 'work', 'burnout.png', '社畜摊在椅子上灵魂出窍', '瘫痪 累趴', 1, 1)
      ins.run('memes/happy/cat.png', 'happy', 'cat.png', '猫猫比心开心', '猫 比心', 1, 1)
      ins.run('memes/happy/cat_copy.png', 'happy', 'cat_copy.png', '猫猫比心开心', '猫 比心', 1, 1)
      ins.run('memes/daily/d1.png', 'daily', 'd1.png', '端起杯子喝水中', '喝水 摸鱼 吃饭 围观', 1, 1)
      ins.run('memes/daily/d2.png', 'daily', 'd2.png', '认真看书学习中', '看书 喝水 摸鱼 吃饭 围观', 1, 1)
      ins.run('memes/daily/d3.png', 'daily', 'd3.png', '打开折扇扇风中', '折扇 喝水 摸鱼 吃饭 围观', 1, 1)
      ins.run('memes/daily/d4.png', 'daily', 'd4.png', '插电努力充电中', '充电 喝水 摸鱼 吃饭 围观', 1, 1)
      ins.run('memes/daily/d5.png', 'daily', 'd5.png', '头顶弹出新通知', '通知 喝水 摸鱼 吃饭 围观', 1, 1)
      // 失效记录（磁盘无文件）
      ins.run('memes/angry/missing_ghost.png', 'angry', 'missing_ghost.png', '气鼓鼓', '', 1, 1)
    } finally {
      w.close()
    }

    const settingsFile = join(tmpHome, '.dsh', 'dsh-expression.json')
    mkdirSync(dirname(settingsFile), { recursive: true })
    writeFileSync(settingsFile, JSON.stringify({
      memeRoot: packDir,
      packId: 'v02-pack',
      enabledPacks: ['v02-pack'],
      allowLanAccess: true,
    }))

    const mockSrv = await startMockEmbeddingServer()
    const routes = []
    const disposers = []
    const tools = []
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
      tools: { register(t) { tools.push(t) } },
      agentDefaultModel: null,
    }

    try {
      entryMod.apply(ctx, {})
      const api = routes.find((r) => r.path === '/dsh-memes-api')
      assert.ok(api, 'apply() 应注册 /dsh-memes-api')
      const sendMeme = tools.find((t) => t.name === 'send_meme')
      assert.ok(sendMeme, 'apply() 应注册 send_meme 工具')

      const call = createApiCaller(api.handler)
      const SECRET_KEY = 'sk-live-secret-v02-999999'

      // ---- 1) setLocale + GET ?packId=all / getMemeRoot 透出 locale ----
      const locBad = await call('POST', '/', { op: 'setLocale', locale: 'fr' })
      assert.equal(locBad.statusCode, 400)

      const locEn = await call('POST', '/', { op: 'setLocale', locale: 'en' })
      assert.equal(locEn.statusCode, 200)
      assert.equal(locEn.json.ok, true)
      assert.equal(locEn.json.locale, 'en')
      assert.equal(locEn.json.embeddingEnabled, false, '默认 Embedding 必须关闭')

      const allGet = await call('GET', '/dsh-memes-api?packId=all')
      assert.equal(allGet.statusCode, 200)
      assert.equal(allGet.json.locale, 'en')

      // ---- 2) setEmbeddingConfig 校验、密钥保存/保留/零泄漏 ----
      const badScheme = await call('POST', '/', {
        op: 'setEmbeddingConfig',
        enabled: true,
        baseUrl: 'file:///etc/passwd',
        model: 'bge-m3',
      })
      assert.equal(badScheme.statusCode, 400)

      const missingModel = await call('POST', '/', {
        op: 'setEmbeddingConfig',
        enabled: true,
        baseUrl: mockSrv.baseUrl,
        model: '',
      })
      assert.equal(missingModel.statusCode, 400)

      // 先保存配置并写入密钥（先保持 disabled，验证 L4 默认关闭）
      const save1 = await call('POST', '/', {
        op: 'setEmbeddingConfig',
        enabled: false,
        baseUrl: mockSrv.baseUrl,
        apiKey: SECRET_KEY,
        model: 'bge-m3',
      })
      assert.equal(save1.statusCode, 200)
      assert.equal(save1.json.ok, true)
      assert.equal(save1.json.embeddingEnabled, false)
      assert.equal(save1.json.embeddingBaseUrl, mockSrv.baseUrl)
      assert.equal(save1.json.embeddingModel, 'bge-m3')
      assert.equal(save1.json.embeddingHasApiKey, true)
      assert.equal(save1.rawBody.includes(SECRET_KEY), false, 'setEmbeddingConfig 响应绝不能泄漏 API Key')

      // 二次保存留空 apiKey：保留原密钥
      const save2 = await call('POST', '/', {
        op: 'setEmbeddingConfig',
        enabled: false,
        baseUrl: mockSrv.baseUrl,
        apiKey: '',
        model: 'bge-m3',
      })
      assert.equal(save2.statusCode, 200)
      assert.equal(save2.json.embeddingHasApiKey, true, '留空 apiKey 应保留已保存密钥')
      assert.equal(save2.rawBody.includes(SECRET_KEY), false)

      // getMemeRoot 与 GET ?packId=all 绝不泄漏 API Key
      const rootPayload = await call('POST', '/', { op: 'getMemeRoot' })
      assert.equal(rootPayload.json.embeddingHasApiKey, true)
      assert.equal(rootPayload.rawBody.includes(SECRET_KEY), false)
      const allGet2 = await call('GET', '/dsh-memes-api?packId=all')
      assert.equal(allGet2.rawBody.includes(SECRET_KEY), false)

      // ---- 3) testEmbedding：省略 apiKey 时使用已保存密钥 ----
      const tested = await call('POST', '/', { op: 'testEmbedding' })
      assert.equal(tested.statusCode, 200)
      assert.equal(tested.json.ok, true)
      assert.equal(tested.json.dim, 4)
      assert.equal(tested.json.model, 'bge-m3')
      assert.equal(mockSrv.state.lastAuth, 'Bearer ' + SECRET_KEY)
      assert.equal(tested.rawBody.includes(SECRET_KEY), false)

      // ---- 4) send_meme 关闭 L4 时：零词面重叠查询 0 次调 Embedding API ----
      const callsBeforeDisabled = mockSrv.state.calls
      const resDisabled = await sendMeme.execute({ query: '不想干活精神内耗' }, {})
      assert.equal(mockSrv.state.calls, callsBeforeDisabled, '关闭 L4 时 send_meme 不得调用 Embedding 接口')
      assert.equal(resDisabled.ok, false)

      // ---- 5) syncEmbeddings + embeddingJobStatus 轮询同步 ----
      const sync1 = await call('POST', '/', { op: 'syncEmbeddings', packId: 'v02-pack' })
      assert.equal(sync1.statusCode, 200)
      assert.equal(sync1.json.ok, true)
      assert.ok(sync1.json.id)

      let jobStatus = sync1.json
      for (let i = 0; i < 60 && jobStatus.state === 'running'; i++) {
        await new Promise((r) => setTimeout(r, 20))
        const polled = await call('POST', '/', { op: 'embeddingJobStatus', jobId: sync1.json.id })
        assert.equal(polled.statusCode, 200)
        jobStatus = polled.json
      }
      assert.equal(jobStatus.state, 'done', jobStatus.message)
      assert.equal(jobStatus.embedded, 9)
      assert.equal(jobStatus.skipped, 0)
      assert.equal(jobStatus.dim, 4)

      // ---- 6) 开启 L4：send_meme 命中零词面重叠语义结果，故障时优雅回退 L1–L3 ----
      const enableL4 = await call('POST', '/', {
        op: 'setEmbeddingConfig',
        enabled: true,
        baseUrl: mockSrv.baseUrl,
        apiKey: '',
        model: 'bge-m3',
      })
      assert.equal(enableL4.json.embeddingEnabled, true)

      const resSemantic = await sendMeme.execute({ query: '不想干活精神内耗', limit: 3 }, {})
      assert.equal(resSemantic.ok, true, resSemantic.message)
      assert.equal(resSemantic.mode, 'keyword')
      assert.equal(resSemantic.hits[0].caption, '社畜摊在椅子上灵魂出窍', 'L4 应把零词面重叠但语义最相关的图排第 1')

      // 模拟 Embedding 后端宕机（HTTP 503）：send_meme 平滑回退 L1–L3 词法检索不报错
      mockSrv.state.failMode = true
      const resFallback = await sendMeme.execute({ query: '猫猫比心', limit: 3 }, {})
      assert.equal(resFallback.ok, true, 'L4 后端故障时必须平滑回退 L1–L3')
      assert.equal(resFallback.mode, 'keyword')
      assert.ok(resFallback.hits.some((h) => h.caption.includes('猫猫比心')))
      mockSrv.state.failMode = false

      // ---- 7) inspectPackHealth + fixPackHealth 端到端（绝不删除重复图片！）----
      const healthBefore = await call('POST', '/', { op: 'inspectPackHealth', packId: 'v02-pack' })
      assert.equal(healthBefore.statusCode, 200)
      assert.equal(healthBefore.json.ok, true)
      assert.equal(healthBefore.json.stats.exactDuplicates, 1)
      assert.equal(healthBefore.json.stats.deadRows, 1)
      assert.equal(healthBefore.json.stats.unindexedFiles, 1)
      assert.ok(healthBefore.json.stats.boilerplateCount >= 4)

      const fixed = await call('POST', '/', {
        op: 'fixPackHealth',
        packId: 'v02-pack',
        pruneBoilerplate: true,
        removeDeadRows: true,
        indexNewFiles: true,
      })
      assert.equal(fixed.statusCode, 200)
      assert.equal(fixed.json.ok, true)
      assert.equal(fixed.json.removedDead, 1)
      assert.equal(fixed.json.prunedKeywords, 5)
      assert.equal(fixed.json.indexedNew, 1)
      assert.equal(fixed.rawBody.includes(SECRET_KEY), false)

      // 重复图片文件完好无损！
      assert.equal(existsSync(join(packDir, 'memes/happy/cat.png')), true)
      assert.equal(existsSync(join(packDir, 'memes/happy/cat_copy.png')), true)

      const healthAfter = await call('POST', '/', { op: 'inspectPackHealth', packId: 'v02-pack' })
      assert.equal(healthAfter.json.stats.deadRows, 0)
      assert.equal(healthAfter.json.stats.boilerplateCount, 0)
      assert.equal(healthAfter.json.stats.unindexedFiles, 0)
      assert.equal(healthAfter.json.stats.exactDuplicates, 1)

      // ---- 8) getDiagnostics 脱敏验证（绝无密钥与真实主目录）----
      const diag = await call('POST', '/', { op: 'getDiagnostics' })
      assert.equal(diag.statusCode, 200)
      assert.equal(diag.json.ok, true)
      assert.equal(diag.json.report.embedding.enabled, true)
      assert.equal(diag.json.report.embedding.hasApiKey, true)
      assert.equal(diag.rawBody.includes(SECRET_KEY), false, 'getDiagnostics 绝不能泄漏明文 API Key')
      assert.equal(diag.rawBody.includes(tmpHome), false, 'getDiagnostics 必须脱敏 DSH_MEME_HOME')
      assert.equal(diag.rawBody.includes(homedir()), false, 'getDiagnostics 必须脱敏 os.homedir()')
      assert.match(diag.json.text, /=== dsh-meme Diagnostics \(Redacted\) ===/)

      // ---- 9) ADR-003 局域网分权：LAN IP 调用全部高危新 op 一律 403 ----
      const lanHost = '192.168.1.99:3999'
      for (const op of [
        'setEmbeddingConfig',
        'testEmbedding',
        'syncEmbeddings',
        'inspectPackHealth',
        'fixPackHealth',
        'getDiagnostics',
      ]) {
        const denied = await call('POST', '/', { op }, lanHost)
        assert.equal(denied.statusCode, 403, 'LAN IP 应被拒绝执行高危 op: ' + op)
      }

      // LAN IP 允许只读 GET ?packId=all（带 locale，无明文密钥）与非高危 setLocale
      const lanAll = await call('GET', '/dsh-memes-api?packId=all', null, lanHost)
      assert.equal(lanAll.statusCode, 200)
      assert.equal(lanAll.json.locale, 'en')
      assert.equal(lanAll.rawBody.includes(SECRET_KEY), false)

      const lanLocale = await call('POST', '/', { op: 'setLocale', locale: 'zh' }, lanHost)
      assert.equal(lanLocale.statusCode, 200)
      assert.equal(lanLocale.json.locale, 'zh')

      // ---- 10) clearApiKey 清除已保存密钥 ----
      const cleared = await call('POST', '/', {
        op: 'setEmbeddingConfig',
        enabled: false,
        baseUrl: mockSrv.baseUrl,
        model: 'bge-m3',
        clearApiKey: true,
      })
      assert.equal(cleared.statusCode, 200)
      assert.equal(cleared.json.embeddingHasApiKey, false)
    } finally {
      for (const d of disposers) {
        try { d() } catch { /* 忽略 */ }
      }
      await mockSrv.close()
    }
  })
})
