import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import {
  ROUTE,
  IMAGE_EXTS,
  SEND_MODES,
  SEND_GEARS,
  LAYOUT_MODES,
  QQ_SEND_EDGES,
  QQ_SEND_DEFAULT_EDGE,
  TAG_ZH,
  tagZh,
  tagLabel,
} from '../src/shared/constants.js'
import {
  DEFAULT_REMOTE_DIR_URLS,
  GITHUB_MIRROR_PREFIXES,
  REMOTE_DIR_PRESETS,
  directoryGroupsFor,
  imageCandidates,
  imageProvider,
  imageUrl,
  mirrorProviderPrefix,
  remoteMirrors,
} from '../src/shared/mirrors.js'
import { compareVersions, fmtBytes, fmtCount, fmtProgressBytes, packSlug } from '../src/shared/format.js'
import {
  SettingsStore,
  normalizeLayoutMode,
  normalizeQqSendEdge,
  normalizeSendChance,
  normalizeSendGear,
  normalizeSendMode,
  resolveSendGear,
} from '../src/server/config/settings-store.js'
import { crc32 } from '../src/server/media/crc32.js'
import { EXT_BY_MIME, IMAGE_KEY_MIME, MIME, extByMime, sniffImageMime } from '../src/server/media/sniff.js'
import {
  ANIM_DEFAULT_FRAMES,
  animationModelNote,
  buildAnimationFilmstrip,
  decodeGifFrames,
  detectAnimation,
  encodePng,
} from '../src/server/media/anim.js'
import { SHARP_RETRY_COOLDOWN_MS, loadSharp, resizeForQq, sharpStatus } from '../src/server/delivery/qq-resize.js'
import {
  bundledPacksDir,
  defaultMemeRoot,
  defaultPacksDir,
  dshHome,
  enabledPackIds,
  isInsidePluginPackage,
  isPackDir,
  packDeleteDir,
  pluginPackageDir,
} from '../src/server/storage/paths.js'
import { MemesStore, liveStore, openIndexWriter, runInTransaction } from '../src/server/storage/sqlite-store.js'
import {
  SCAN_IMAGE_EXTS,
  ensurePackAt,
  movePackEntries,
  pruneCommonKeywords,
  pruneIntraTagKeywords,
  prunePackKeywords,
  scanRowFor,
  walkPackImages,
} from '../src/server/storage/pack-ops.js'
import { PackRegistry } from '../src/server/storage/pack-registry.js'
import { ANIM_FIXTURES } from './fixtures-anim.mjs'

const tmpRoot = mkdtempSync(join(tmpdir(), 'dsh-storage-registry-'))
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('png-body')])
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])
const GIF = Buffer.from('GIF89a-body')
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.from('VP8 ')])

after(() => {
  try { rmSync(tmpRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }) } catch { /* 忽略 */ }
})

function seedPack(dir, id, rows) {
  ensurePackAt(dir, { id, name: '图库-' + id, description: 'desc-' + id })
  const db = new DatabaseSync(join(dir, 'index.db'))
  try {
    runInTransaction(db, (tx) => {
      const ins = tx.prepare('INSERT INTO memes (path, tag, file_name, caption, keywords, mtime, captioned_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      for (const [rel, tag, caption, keywords] of rows) {
        const full = join(dir, rel)
        mkdirSync(dirname(full), { recursive: true })
        writeFileSync(full, PNG)
        ins.run(rel, tag, rel.split('/').pop(), caption, keywords, 1, 1)
      }
    })
  } finally {
    db.close()
  }
  return dir
}

/** 模拟 pnpm 更新插件包目录（Windows 下有未关闭句柄会抛 EPERM）。 */
function renameDirectoryRoundtrip(dir) {
  const renamed = dir + '-renamed'
  renameSync(dir, renamed)
  renameSync(renamed, dir)
}

// ---- 1. src/shared 契约校验 ----

test('src/shared: constants, mirrors, format 完整且与契约一致', () => {
  assert.equal(ROUTE, '/dsh-memes')
  assert.deepEqual(IMAGE_EXTS, ['.jpg', '.jpeg', '.png', '.gif', '.webp'])
  assert.deepEqual(SEND_MODES, ['auto', 'text', 'image'])
  assert.deepEqual(SEND_GEARS, ['off', 'auto', 'active', 'always'])
  assert.deepEqual(LAYOUT_MODES, ['inline', 'stacked', 'inplace'])
  assert.deepEqual(QQ_SEND_EDGES, [200, 300, 400, 450])
  assert.equal(QQ_SEND_DEFAULT_EDGE, 300)
  assert.equal(TAG_ZH.happy, '开心')
  assert.equal(tagZh('happy'), '开心')
  assert.equal(tagZh('misc'), 'misc')
  assert.equal(tagLabel('happy'), '开心 (happy)')
  assert.equal(tagLabel('misc'), 'misc')

  const raw = 'https://raw.githubusercontent.com/o/r/main/previews/p.jpg'
  const gh = 'o/r@main/previews/p.jpg'
  assert.deepEqual(imageCandidates(raw), [
    'https://cdn.jsdmirror.com/gh/' + gh,
    'https://ghfast.top/' + raw,
    'https://gh-proxy.com/' + raw,
    'https://ghproxy.net/' + raw,
    raw,
    'https://cdn.jsdelivr.net/gh/' + gh,
    'https://fastly.jsdelivr.net/gh/' + gh,
  ])
  assert.equal(imageUrl(raw), 'https://cdn.jsdmirror.com/gh/' + gh)
  assert.deepEqual(imageCandidates('/dsh-memes/a.jpg', (u) => '/sub' + u), ['/sub/dsh-memes/a.jpg'])
  assert.equal(imageProvider('https://ghfast.top/' + raw), 'ghfast')
  assert.equal(mirrorProviderPrefix('https://ghfast.top/' + raw), 'https://ghfast.top/')
  assert.equal(remoteMirrors(raw)[0], 'https://cdn.jsdmirror.com/gh/' + gh)
  assert.deepEqual(REMOTE_DIR_PRESETS, ['official', 'mirror'])
  assert.equal(directoryGroupsFor('official')[0].tier0[0], DEFAULT_REMOTE_DIR_URLS[0])
  assert.deepEqual(directoryGroupsFor('mirror')[0].tier0, GITHUB_MIRROR_PREFIXES.map((p) => p + DEFAULT_REMOTE_DIR_URLS[0]))

  assert.equal(fmtBytes(0), '')
  assert.equal(fmtBytes(512), '512 B')
  assert.equal(fmtBytes(2048), '2 KB')
  assert.equal(fmtBytes(2 * 1024 * 1024), '2 MB')
  assert.equal(fmtProgressBytes(500), '1KB')
  assert.equal(fmtProgressBytes(2 * 1048576), '2.0MB')
  assert.equal(fmtCount(1250), '1.3k')
  assert.equal(compareVersions('1.2.0', '1.1.9'), 1)
  assert.equal(compareVersions('1.2.0-beta', '1.2.0'), -1)
  assert.equal(packSlug('  My Pack!! 01 '), 'mypack01')
})

// ---- 2. SettingsStore 缓存 + 原子写 + 归一化 ----

test('SettingsStore: mtimeMs 缓存命中避免重复读盘，racy-stat 窗口防同长度覆写脏读，深拷贝防污染', () => {
  const file = join(tmpRoot, 'settings', 'dsh-expression.json')
  let fakeNow = Date.now()
  const store = new SettingsStore(file, { now: () => fakeNow })

  assert.deepEqual(store.read(), {})
  assert.equal(store.diskReadCount, 0)

  store.write({ sendMode: 'image', allowLanAccess: true, enabledPacks: ['a'] })
  assert.equal(existsSync(file), true)
  const files = readdirSync(dirname(file))
  assert.deepEqual(files, ['dsh-expression.json'], '原子写不应残留 .tmp 文件')

  // 稳态（超过 100ms racy 窗口）：连续多次 read() 零磁盘读取、零 JSON 解析
  fakeNow += 500
  const readsBefore = store.diskReadCount
  const parsesBefore = store.parseCount
  const first = store.read()
  assert.equal(first.sendMode, 'image')
  assert.equal(first.allowLanAccess, true)
  assert.equal(store.read().sendMode, 'image')
  assert.equal(store.diskReadCount, readsBefore, '非 racy 窗口命中 (mtimeMs, size) 应 0 次读盘')
  assert.equal(store.parseCount, parsesBefore, '命中缓存应 0 次 JSON.parse')

  // 深拷贝隔离：修改嵌套数组（如 enabledPacks）不污染内部缓存
  first.enabledPacks.push('mutated')
  assert.deepEqual(store.read().enabledPacks, ['a'], 'structuredClone 应防止嵌套数组污染缓存')

  // 回归（Windows NTFS racy-stat）：不调 utimesSync，连续 30 次同长度外部覆写，0 次脏读！
  const liveStoreInst = new SettingsStore(file)
  for (let i = 0; i < 30; i++) {
    const mode = i % 2 === 0 ? 'auto' : 'text' // 两个 JSON 字节长度完全一致
    writeFileSync(file, JSON.stringify({ sendMode: mode }), 'utf8')
    const got = liveStoreInst.read()
    assert.equal(got.sendMode, mode, `第 ${i} 次同长度快速外部覆写不应读到旧值`)
  }

  // 外部写入修改内容 + mtime 推进 → 自动重新解析
  writeFileSync(file, JSON.stringify({ sendMode: 'text', extra: 42 }, null, 2), 'utf8')
  const bumped = new Date(Date.now() + 2000)
  utimesSync(file, bumped, bumped)
  fakeNow = bumped.getTime() + 500
  const fresh = store.read()
  assert.equal(fresh.sendMode, 'text')
  assert.equal(fresh.extra, 42)
})

test('SettingsStore normalizers: 全部设置归一化正确', () => {
  assert.equal(normalizeSendMode('text'), 'text')
  assert.equal(normalizeSendMode('bad'), 'auto')
  assert.equal(normalizeSendChance(''), 30)
  assert.equal(normalizeSendChance(120), 100)
  assert.equal(normalizeSendChance(-5), 0)
  assert.equal(normalizeLayoutMode('stacked'), 'stacked')
  assert.equal(normalizeLayoutMode('other'), 'inline')
  assert.equal(normalizeSendGear('active'), 'active')
  assert.equal(normalizeSendGear('unknown'), 'auto')
  assert.equal(normalizeQqSendEdge(100), 200)
  assert.equal(normalizeQqSendEdge(500), 450)
  assert.equal(normalizeQqSendEdge(''), 300)
  assert.equal(resolveSendGear({ sendChanceEnabled: true, sendChance: 0 }), 'off')
  assert.equal(resolveSendGear({ sendChanceEnabled: true, sendChance: 100 }), 'always')
  assert.equal(resolveSendGear({ sendGear: 'active', sendChanceEnabled: true, sendChance: 0 }), 'active')
})

// ---- 3. Media (crc32, sniff, anim) & qq-resize ----

test('media/crc32 + media/sniff: 增量 CRC32 与图片魔数嗅探准确', () => {
  const full = Buffer.from('hello dsh-meme world')
  const part1 = full.subarray(0, 8)
  const part2 = full.subarray(8)
  assert.equal(crc32(part2, crc32(part1)), crc32(full), '分块增量 CRC32 必须与整块完全一致')

  assert.equal(MIME.jpg, 'image/jpeg')
  assert.equal(IMAGE_KEY_MIME.png, 'image/png')
  assert.equal(EXT_BY_MIME['image/webp'], '.webp')
  assert.equal(sniffImageMime(PNG), 'image/png')
  assert.equal(sniffImageMime(JPG), 'image/jpeg')
  assert.equal(sniffImageMime(GIF), 'image/gif')
  assert.equal(sniffImageMime(WEBP), 'image/webp')
  assert.equal(sniffImageMime(Buffer.from('not an image')), '')
  assert.equal(extByMime('IMAGE/JPEG'), '.jpg')
  assert.equal(extByMime('text/plain'), '')
})

test('media/anim: 单次 scanGif 胶片条合成 + 全部 Pillow 动图夹具逐字节一致', () => {
  const sha256 = (bytes) => createHash('sha256').update(Buffer.from(bytes)).digest('hex')
  for (const name of ['basic2', 'transparent', 'dispose', 'dispose3', 'partial', 'tenframes']) {
    const fixture = ANIM_FIXTURES[name]
    const buf = Buffer.from(fixture.b64, 'base64')
    const meta = detectAnimation(buf)
    assert.ok(meta && meta.format === 'gif', name + ' 应识别为 GIF 动图')
    const indices = Array.from({ length: fixture.frameCount }, (_, i) => i)
    const decoded = decodeGifFrames(buf, indices)
    assert.equal(decoded.frames.length, fixture.frameCount)
    for (const frame of decoded.frames) {
      assert.equal(sha256(frame.rgba), fixture.framesSha[frame.index], name + ' 帧像素需与 Pillow 一致')
    }
  }
  const interlaced = decodeGifFrames(Buffer.from(ANIM_FIXTURES.interlaced.b64, 'base64'), [0])
  assert.equal(sha256(interlaced.frames[0].rgba), ANIM_FIXTURES.interlaced.framesSha[0])
  assert.equal(detectAnimation(Buffer.from(ANIM_FIXTURES.animwebp.b64, 'base64')).format, 'webp')
  assert.equal(detectAnimation(Buffer.from(ANIM_FIXTURES.apng.b64, 'base64')).format, 'png')

  const tenBuf = Buffer.from(ANIM_FIXTURES.tenframes.b64, 'base64')
  const meta = detectAnimation(tenBuf)
  const strip = buildAnimationFilmstrip(tenBuf, { maxFrames: 4 })
  assert.ok(strip)
  assert.equal(strip.sampled.length, 4)
  assert.equal(strip.png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
  assert.match(animationModelNote(meta, strip), /胶片条/)
  assert.equal(ANIM_DEFAULT_FRAMES, 8)
  const tinyPng = encodePng(1, 1, new Uint8Array([255, 0, 0, 255]))
  assert.equal(tinyPng.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
})

test('delivery/qq-resize: 导出完整、冷却参数可用，有 sharp 时验证 O(1) 缓存复用', async () => {
  assert.equal(SHARP_RETRY_COOLDOWN_MS, 60_000)
  const missing = join(tmpRoot, 'does-not-exist.png')
  const out = await resizeForQq(missing, { edge: 300, cacheDir: join(tmpRoot, 'qq-cache') })
  assert.equal(out, missing)
  const loaded = await loadSharp({ retryCooldownMs: 0 })
  assert.equal(sharpStatus(), loaded !== null)
  if (loaded) {
    const bigPng = join(tmpRoot, 'qq-big.png')
    const buf = await loaded({ create: { width: 500, height: 300, channels: 3, background: { r: 20, g: 40, b: 60 } } }).png().toBuffer()
    writeFileSync(bigPng, buf)
    const cacheDir = join(tmpRoot, 'qq-cache-hit')
    const r1 = await resizeForQq(bigPng, { edge: 300, cacheDir })
    const r2 = await resizeForQq(bigPng, { edge: 300, cacheDir })
    assert.notEqual(r1, bigPng)
    assert.equal(r2, r1, '第二次应直接命中内存缓存映射 + stat')
  }
})

// ---- 4. Paths + PackRegistry + Windows EPERM #43 + Transactional Writes ----

test('paths: bundledPacksDir 从 src/server/storage 正确指向 repo/memes', () => {
  const bundled = bundledPacksDir()
  assert.ok(existsSync(bundled), 'bundledPacksDir 应指向真实 repo/memes: ' + bundled)
  assert.equal(pluginPackageDir(), resolve(bundled, '..'))
  assert.equal(isInsidePluginPackage(defaultMemeRoot()), true)
  assert.equal(isInsidePluginPackage(tmpRoot), false)
  assert.ok(defaultPacksDir().startsWith(dshHome()))
  assert.deepEqual(enabledPackIds({}, [{ id: 'a' }], 'a'), ['a'])
  assert.deepEqual(enabledPackIds({ enabledPacks: ['a', 'gone'] }, [{ id: 'a' }], 'a'), ['a'])
})

test('PackRegistry: 快照缓存 0 SQLite open、mtimeMs 自动失效、显式 invalidate、Windows 0 句柄 (#43)', () => {
  const fakePkg = join(tmpRoot, 'fake-plugin-pkg')
  const packsDir = join(tmpRoot, 'user-packs')
  const packA = seedPack(join(fakePkg, 'memes', 'pack-a'), 'pack-a', [
    ['memes/daily/a1.png', 'daily', '端起水杯喝水', '喝水 摸鱼 吃饭 围观 大肥鱼'],
    ['memes/daily/a2.png', 'daily', '弹出通知气泡', '通知 摸鱼 吃饭 喝水 围观 大肥鱼'],
    ['memes/daily/a3.png', 'daily', '看书学习', '看书 摸鱼 吃饭 喝水 围观 大肥鱼'],
    ['memes/daily/a4.png', 'daily', '充电中', '充电 摸鱼 吃饭 喝水 围观 大肥鱼'],
    ['memes/daily/a5.png', 'daily', '摇折扇', '折扇 摸鱼 吃饭 喝水 围观 大肥鱼'],
    ['memes/happy/h1.png', 'happy', '开心跳舞', '跳舞 开心 大肥鱼'],
  ])
  const packB = seedPack(join(packsDir, 'pack-b'), 'pack-b', [
    ['memes/angry/b1.png', 'angry', '气鼓鼓叉腰', '生气 叉腰'],
  ])

  const registry = new PackRegistry({
    dirTtlMs: 2000,
    bundledDir: () => join(fakePkg, 'memes'),
  })

  // 首次读取：触发 1 次 DB open，并产出 pathSet/byPath/cover/L1 去噪
  const snap1 = registry.getSnapshot(packA, { id: 'pack-a', source: 'bundled' })
  assert.ok(snap1)
  assert.equal(registry.stats.dbOpens, 1)
  assert.equal(snap1.meta.count, 6)
  assert.equal(snap1.meta.cover, 'memes/happy/h1.png', '封面优先 happy 桶')
  assert.equal(snap1.pathSet.has('memes/daily/a1.png'), true)
  assert.equal(snap1.byPath.get('memes/daily/a2.png')._fields.denoisedKeywords, '通知', '模板词 摸鱼/吃饭/喝水/围观/大肥鱼 已被运行时去噪')
  assert.ok(snap1.byPath.get('memes/daily/a1.png')._fields.denoisedKeywords.includes('喝水'), 'caption 印证的 喝水 必须保留')

  // 二次读取与 hasPath：0 次 SQLite open
  const snap2 = registry.getSnapshot(packA, { id: 'pack-a', source: 'bundled' })
  assert.equal(snap2, snap1)
  assert.equal(registry.hasPath(packA, 'memes/daily/a1.png'), true)
  assert.equal(registry.hasPath(packA, 'memes/daily/nope.png'), false)
  assert.equal(registry.stats.dbOpens, 1, '缓存命中时必须 0 次 SQLite open')
  assert.ok(registry.stats.cacheHits >= 3)

  // Windows EPERM #43 校验：快照加载后立刻 rename 整个插件包目录必须成功！
  renameDirectoryRoundtrip(fakePkg)

  // listPacks 短 TTL 缓存 + 跨库 CorpusStats 预计算
  const packs1 = registry.listPacks(packsDir)
  assert.equal(packs1.length, 2)
  const scansBefore = registry.stats.dirScans
  const packs2 = registry.listPacks(packsDir)
  assert.equal(packs2.length, 2)
  assert.equal(registry.stats.dirScans, scansBefore, 'TTL 内目录列表应命中缓存')

  const stats1 = registry.getCorpusStats([packA, packB])
  const stats2 = registry.getCorpusStats([packA, packB])
  assert.equal(stats1, stats2, '未变化时跨库 CorpusStats 应复用缓存')
  assert.equal(stats1.totalDocs, 7)

  // 写入新行后，index.db 的 mtime/size 变化自动触发热重载
  const writer = openIndexWriter(packA, { packageDir: fakePkg })
  writer.transaction((db) => {
    db.prepare('INSERT INTO memes (path, tag, file_name, caption, keywords, mtime, captioned_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run('memes/happy/h2.png', 'happy', 'h2.png', '新加的图', '新词', 2, 2)
  })
  // 包内图库事务写完后立刻释放句柄，仍可 rename 包目录！
  renameDirectoryRoundtrip(fakePkg)

  const snap3 = registry.getSnapshot(packA, { id: 'pack-a', source: 'bundled' })
  assert.notEqual(snap3, snap1, 'index.db 变更后应自动重载快照')
  assert.equal(snap3.meta.count, 7)
  assert.equal(snap3.pathSet.has('memes/happy/h2.png'), true)

  // 显式 invalidate(packId)
  const opensBeforeInv = registry.stats.dbOpens
  registry.invalidate('pack-a')
  registry.getSnapshot(packA, { id: 'pack-a', source: 'bundled' })
  assert.equal(registry.stats.dbOpens, opensBeforeInv + 1, '显式 invalidate 后应强制重读')

  // extraRoot 未注册在 packsDir 中：getSnapshotById('_custom', ...) 与自定义 extraId 均能命中
  const extraPack = seedPack(join(tmpRoot, 'outside-custom-dir'), 'outside-custom-dir', [
    ['memes/happy/ext.png', 'happy', '外部自定义图库', '外部'],
  ])
  const listedWithExtra = registry.listPacks(packsDir, { extraRoot: extraPack })
  assert.ok(listedWithExtra.some((p) => p.id === '_custom' && p.path === resolve(extraPack)))
  const customSnap = registry.getSnapshotById('_custom', packsDir, extraPack)
  assert.ok(customSnap, 'getSnapshotById("_custom", packsDir, extraRoot) 应返回快照')
  assert.equal(customSnap.meta.id, '_custom')
  assert.equal(customSnap.pathSet.has('memes/happy/ext.png'), true)
  assert.ok(registry.getSnapshotById('outside-custom-dir', packsDir, extraPack), '按目录名也应命中 extraRoot')
  assert.ok(registry.getSnapshotById('alias-pack', packsDir, extraPack, 'alias-pack'), '支持显式 extraId')
  assert.equal(registry.getSnapshotById('nonexistent', packsDir, extraPack), null)

  // packDeleteDir 校验
  assert.equal(packDeleteDir({ id: 'pack-b', path: packB, source: 'user' }, packsDir), resolve(packB))
  assert.equal(isPackDir(packB), true)
})

test('runInTransaction + movePackEntries + prunePackKeywords: 原子事务提交与回滚', () => {
  const txPack = seedPack(join(tmpRoot, 'tx-pack'), 'tx-pack', [
    ['memes/happy/1.png', 'happy', '第一张', '全库噪音 独家1'],
    ['memes/happy/2.png', 'happy', '第二张', '全库噪音 独家2'],
    ['memes/happy/3.png', 'happy', '第三张', '全库噪音'],
    ['memes/happy/4.png', 'happy', '第四张', '全库噪音'],
    ['memes/happy/5.png', 'happy', '第五张', '全库噪音'],
    ['memes/happy/6.png', 'happy', '第六张', '全库噪音'],
    ['memes/happy/7.png', 'happy', '第七张', '全库噪音'],
    ['memes/happy/8.png', 'happy', '第八张', '全库噪音'],
  ])

  // 事务失败必须完整回滚
  const writer = openIndexWriter(txPack, { packageDir: join(tmpRoot, 'other-pkg') })
  try {
    assert.throws(() => {
      runInTransaction(writer, (db) => {
        db.prepare('INSERT INTO memes (path, tag, file_name, caption, keywords, mtime, captioned_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
          .run('memes/happy/new.png', 'happy', 'new.png', '新', '', 1, 1)
        throw new Error('simulated crash mid-tx')
      })
    }, /simulated crash/)
    const count = writer.prepare('SELECT COUNT(*) AS n FROM memes').get().n
    assert.equal(count, 8, '事务异常必须回滚全部已执行语句')
  } finally {
    writer.close()
  }

  // prunePackKeywords 事务批量清洗
  const pruned = prunePackKeywords(join(txPack, 'index.db'))
  assert.ok(pruned.drop.includes('全库噪音'))
  assert.equal(pruned.changed, 8)

  // movePackEntries 事务搬运（src → dst）
  const dstPack = ensurePackAt(join(tmpRoot, 'tx-dst'), { id: 'tx-dst', name: '目标包' })
  const res = movePackEntries(txPack, dstPack, ['memes/happy/1.png', 'memes/happy/2.png', 'memes/missing.png'])
  assert.equal(res.moved.length, 2)
  assert.deepEqual(res.missing, ['memes/missing.png'])

  const srcStore = new MemesStore(txPack)
  const dstStore = new MemesStore(dstPack)
  assert.equal(srcStore.rows.length, 6)
  assert.equal(dstStore.rows.length, 2)
  assert.equal(typeof dstStore.rows[0]._hay, 'string', 'MemesStore 快照应预计算 _hay')

  const live = liveStore(dstStore)
  assert.equal(live.list().memes.length, 2)
  live.replace(srcStore)
  assert.equal(live.list().memes.length, 6)

  assert.deepEqual(SCAN_IMAGE_EXTS, IMAGE_EXTS)
  assert.equal(scanRowFor('memes/happy/x.png').tag, 'happy')
  assert.ok(walkPackImages(dstPack).length === 2)
  assert.deepEqual(pruneCommonKeywords([{ keywords: 'a' }]).drop, [])
  assert.deepEqual(pruneIntraTagKeywords([{ tag: 'happy', keywords: 'a' }]).dropped, [])
})
