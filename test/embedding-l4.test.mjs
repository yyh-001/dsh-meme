import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import {
  SUPPORTED_LOCALES,
  SettingsStore,
  normalizeEmbeddingBaseUrl,
  normalizeEmbeddingSettings,
  normalizeLocale,
  publicEmbeddingPayload,
} from '../src/server/config/settings-store.js'
import {
  SCHEMA_VERSION,
  buildSelectMemesSql,
  ensureSchemaV2,
  hasTable,
  readMemesRows,
  readSchemaVersion,
  readTableColumns,
} from '../src/server/storage/migrations.js'
import { ensurePackAt } from '../src/server/storage/pack-ops.js'
import { PackRegistry } from '../src/server/storage/pack-registry.js'
import { MemesStore, liveStore, openIndexWriter } from '../src/server/storage/sqlite-store.js'
import { ExposureTracker, FIELD_WEIGHTS, searchRows } from '../src/server/search/search.js'
import {
  cosineSimilarity,
  createEmbeddingManager,
  decodeVector,
  embeddingTextFor,
  embeddingTextHash,
  encodeVector,
  readPackEmbeddings,
  reciprocalRankFusion,
  requestEmbeddings,
  resolveEmbeddingsEndpoint,
  syncPackEmbeddings,
} from '../src/server/search/embedding.js'
import { createMultiPackSampler } from '../src/server/search/multi-pack.js'

const tmpRoot = mkdtempSync(join(tmpdir(), 'dsh-l4-embedding-'))
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('tiny-png')])

after(() => {
  try { rmSync(tmpRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }) } catch { /* 忽略 */ }
})

function renameRoundtrip(dir) {
  const renamed = dir + '-ren'
  renameSync(dir, renamed)
  renameSync(renamed, dir)
}

function seedV1Pack(dir, id, rows) {
  ensurePackAt(dir, { id, name: '图库-' + id, description: 'v1-' + id })
  const db = new DatabaseSync(join(dir, 'index.db'))
  try {
    const ins = db.prepare(
      'INSERT INTO memes (path, tag, file_name, caption, keywords, mtime, captioned_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    )
    for (const r of rows) {
      const full = join(dir, r.path)
      mkdirSync(dirname(full), { recursive: true })
      writeFileSync(full, PNG)
      ins.run(r.path, r.tag, r.file_name || r.path.split('/').pop(), r.caption, r.keywords || '', 1, 1)
    }
  } finally {
    db.close()
  }
  return dir
}

/** 构造基于主题关键词的确定性 4 维模拟向量生成器（用于测试零词面重叠语义召回）。 */
function makeSemanticFetcher(vectorMap, hooks = {}) {
  let calls = 0
  const receivedInputs = []
  const receivedHeaders = []

  const fetcher = async (url, init) => {
    calls++
    receivedHeaders.push(init && init.headers ? { ...init.headers } : {})
    if (typeof hooks.onCall === 'function') {
      const override = await hooks.onCall(calls, url, init)
      if (override) return override
    }
    const body = JSON.parse(String((init && init.body) || '{}'))
    const inputs = Array.isArray(body.input) ? body.input : [body.input]
    receivedInputs.push(inputs)

    const data = inputs.map((text, idx) => {
      const s = String(text || '')
      let vec = [0.05, 0.05, 0.05, 0.05]
      for (const [pattern, v] of vectorMap) {
        if (typeof pattern === 'string' ? s.includes(pattern) : pattern.test(s)) {
          vec = v
          break
        }
      }
      return { index: idx, embedding: vec }
    })

    // 若配置 outOfOrder，反序返回以验证 index 排序
    const finalData = hooks.outOfOrder ? data.slice().reverse() : data
    return {
      ok: true,
      status: 200,
      async json() {
        return { model: body.model, data: finalData }
      },
      async text() {
        return JSON.stringify({ model: body.model, data: finalData })
      },
    }
  }

  return {
    fetcher,
    get calls() { return calls },
    receivedInputs,
    receivedHeaders,
  }
}

// ---- 1. Schema v1 兼容读取与非破坏性 v1 → v2 迁移 ----

test('migrations: v1 库只读零写盘、#43 无长句柄，ensureSchemaV2 非破坏性迁移并幂等', () => {
  const packDir = seedV1Pack(join(tmpRoot, 'mig-pack'), 'mig-pack', [
    { path: 'memes/happy/a.png', tag: 'happy', caption: '猫猫开心鼓掌', keywords: '开心 鼓掌' },
    { path: 'memes/sad/b.png', tag: 'sad', caption: '雨中独自流泪', keywords: '难过 下雨' },
  ])
  const indexPath = join(packDir, 'index.db')
  const beforeBytes = readFileSync(indexPath)

  // 只读读取 v1 库：绝不修改磁盘文件、自动补齐 use_when / ocr_text 为空串
  const store = new MemesStore(packDir)
  assert.equal(store.rows.length, 2)
  assert.equal(store.rows[0].use_when, '')
  assert.equal(store.rows[0].ocr_text, '')
  assert.equal(store.rows[0]._fields.useWhen, '')
  assert.equal(store.rows[0]._fields.ocrText, '')
  store.close()

  const registry = new PackRegistry({ bundledDir: () => join(tmpRoot, 'no-bundled') })
  const snap = registry.getSnapshot(packDir, { id: 'mig-pack', source: 'user' })
  assert.equal(snap.rows.length, 2)
  assert.equal(snap.byPath.get('memes/happy/a.png').use_when, '')
  assert.equal(snap.byPath.get('memes/happy/a.png').ocr_text, '')

  // 磁盘字节完全未改动，且 Windows 目录改名零句柄锁（#43）
  assert.equal(Buffer.compare(readFileSync(indexPath), beforeBytes), 0, '只读路径绝不能写入 v1 index.db')
  renameRoundtrip(packDir)

  // readPackEmbeddings 在 v1 库上只读返回空 Map 且不改库
  const emptyVecs = readPackEmbeddings(packDir, 'bge-m3')
  assert.equal(emptyVecs.size, 0)
  assert.equal(Buffer.compare(readFileSync(indexPath), beforeBytes), 0)

  // 显式迁移到 v2：非破坏性补列 + 建 meme_embeddings + user_version = 2
  const db = new DatabaseSync(indexPath)
  try {
    assert.equal(readSchemaVersion(db), 0)
    assert.equal(readTableColumns(db, 'memes').has('use_when'), false)
    assert.equal(hasTable(db, 'meme_embeddings'), false)

    const m1 = ensureSchemaV2(db)
    assert.equal(m1.migrated, true)
    assert.equal(m1.toVersion, SCHEMA_VERSION)
    assert.deepEqual(m1.addedColumns, ['use_when', 'ocr_text', 'phash'])
    assert.equal(readSchemaVersion(db), 2)
    assert.equal(hasTable(db, 'meme_embeddings'), true)

    const cols = readTableColumns(db, 'memes')
    assert.ok(cols.has('use_when') && cols.has('ocr_text') && cols.has('phash'))
    assert.match(buildSelectMemesSql(db), /COALESCE\(use_when/)

    // 原有行完好无损且默认空串
    const rows = readMemesRows(db)
    assert.equal(rows.length, 2)
    assert.equal(rows[0].caption, '猫猫开心鼓掌')
    assert.equal(rows[0].use_when, '')
    assert.equal(rows[0].ocr_text, '')

    // 二次调用完全幂等
    const m2 = ensureSchemaV2(db)
    assert.equal(m2.migrated, false)
    assert.deepEqual(m2.addedColumns, [])

    // 写入 v2 字段后，MemesStore 与 PackRegistry 完整透出
    db.prepare('UPDATE memes SET use_when = ?, ocr_text = ? WHERE path = ?')
      .run('夸奖别人干得漂亮', '太强了兄弟', 'memes/happy/a.png')
  } finally {
    db.close()
  }

  // 同时验证 openIndexWriter（bundled 短连接模式）也支持 ensureSchemaV2
  const writer = openIndexWriter(packDir, { packageDir: tmpRoot })
  const m3 = ensureSchemaV2(writer)
  assert.equal(m3.migrated, false)
  writer.close()

  const storeV2 = new MemesStore(packDir)
  const hitA = storeV2.rows.find((r) => r.path === 'memes/happy/a.png')
  assert.equal(hitA.use_when, '夸奖别人干得漂亮')
  assert.equal(hitA.ocr_text, '太强了兄弟')
  assert.ok(hitA._hay.includes('太强了兄弟'))
  assert.ok(hitA._hay.includes('夸奖别人干得漂亮'))
  assert.equal(storeV2.list('', '太强了兄弟').memes.length, 1)
  storeV2.close()
  renameRoundtrip(packDir)
})

// ---- 2. L2 字段权重：ocr_text (2.6) 与 use_when (2.2) ----

test('search.js: v2 字段权重 caption(3.0) > ocr_text(2.6) > file_name(2.5) > use_when(2.2) > keywords(1.5) > tag(0.8)', () => {
  assert.equal(FIELD_WEIGHTS.caption, 3.0)
  assert.equal(FIELD_WEIGHTS.ocrText, 2.6)
  assert.equal(FIELD_WEIGHTS.fileName, 2.5)
  assert.equal(FIELD_WEIGHTS.useWhen, 2.2)
  assert.equal(FIELD_WEIGHTS.keywords, 1.5)
  assert.equal(FIELD_WEIGHTS.tag, 0.8)

  const rows = [
    { path: '6-tag.png', tag: 'nebula', file_name: 'x6.png', caption: '普通图', keywords: '其他' },
    { path: '5-kw.png', tag: 'daily', file_name: 'x5.png', caption: '普通图', keywords: 'nebula 词语' },
    { path: '4-use.png', tag: 'daily', file_name: 'x4.png', caption: '普通图', keywords: '其他', use_when: '聊天提到 nebula 时用' },
    { path: '3-file.png', tag: 'daily', file_name: 'nebula.png', caption: '普通图', keywords: '其他' },
    { path: '2-ocr.png', tag: 'daily', file_name: 'x2.png', caption: '普通图', keywords: '其他', ocr_text: '图上写着 nebula' },
    { path: '1-cap.png', tag: 'daily', file_name: 'x1.png', caption: '闪烁的 nebula 星空', keywords: '其他' },
  ]
  const res = searchRows(rows, 'nebula', 6, { deterministic: true, denoise: false, synonyms: false })
  assert.deepEqual(
    res.memes.map((m) => m.path),
    ['1-cap.png', '2-ocr.png', '3-file.png', '4-use.png', '5-kw.png', '6-tag.png'],
  )
})

// ---- 3. SettingsStore Embedding 与 Locale 归一化（绝不回显明文密钥）----

test('settings-store: locale 与 embedding 归一化默认关闭、校验协议且 publicEmbeddingPayload 绝不泄漏 API Key', () => {
  assert.deepEqual(SUPPORTED_LOCALES, ['auto', 'zh', 'en'])
  assert.equal(normalizeLocale(''), 'auto')
  assert.equal(normalizeLocale('zh-CN'), 'zh')
  assert.equal(normalizeLocale('EN-US'), 'en')
  assert.equal(normalizeLocale('ja'), 'auto')

  // 默认关闭
  const defaults = normalizeEmbeddingSettings({})
  assert.equal(defaults.embeddingEnabled, false)
  assert.equal(defaults.embeddingBaseUrl, '')
  assert.equal(defaults.embeddingApiKey, '')
  assert.equal(defaults.embeddingModel, '')

  // 允许本地回环/局域网与 HTTPS，拒绝非 http(s)
  assert.equal(normalizeEmbeddingBaseUrl('http://127.0.0.1:11434/v1/'), 'http://127.0.0.1:11434/v1')
  assert.equal(normalizeEmbeddingBaseUrl('https://api.openai.com/v1///'), 'https://api.openai.com/v1')
  assert.equal(normalizeEmbeddingBaseUrl('file:///etc/passwd'), '')
  assert.equal(normalizeEmbeddingBaseUrl('ftp://example.com/v1'), '')
  assert.equal(normalizeEmbeddingBaseUrl('not-a-url'), '')

  const pub = publicEmbeddingPayload({
    embeddingEnabled: true,
    embeddingBaseUrl: 'https://api.openai.com/v1/',
    embeddingApiKey: 'sk-secret-do-not-expose-12345',
    embeddingModel: 'text-embedding-3-small',
  })
  assert.deepEqual(pub, {
    embeddingEnabled: true,
    embeddingBaseUrl: 'https://api.openai.com/v1',
    embeddingModel: 'text-embedding-3-small',
    embeddingHasApiKey: true,
  })
  assert.equal('embeddingApiKey' in pub, false)
  assert.equal(JSON.stringify(pub).includes('sk-secret'), false)
})

// ---- 4. Float32 编解码、余弦相似度、RRF 融合与 /embeddings 协议校验 ----

test('embedding primitives: Float32 BLOB 编解码、cosineSimilarity、RRF 融合与 URL 协议校验', async () => {
  const vec = new Float32Array([0.25, -0.5, 1.5, 0.0, 3.1415925])
  const blob = encodeVector(vec)
  assert.equal(blob.byteLength, 20)
  const decoded = decodeVector(blob, 5)
  assert.ok(decoded instanceof Float32Array)
  assert.equal(decoded.length, 5)
  for (let i = 0; i < vec.length; i++) {
    assert.ok(Math.abs(decoded[i] - vec[i]) < 1e-6)
  }
  assert.equal(decodeVector(blob, 4), null, '维度不匹配应返回 null')
  assert.equal(decodeVector(Buffer.from([1, 2, 3])), null, '非 4 字节对齐应返回 null')
  assert.equal(decodeVector(null), null)

  assert.ok(Math.abs(cosineSimilarity([1, 0, 0], [1, 0, 0]) - 1) < 1e-6)
  assert.ok(Math.abs(cosineSimilarity([1, 0, 0], [0, 1, 0])) < 1e-6)
  assert.ok(Math.abs(cosineSimilarity([1, 0], [-1, 0]) + 1) < 1e-6)
  assert.equal(cosineSimilarity([0, 0], [1, 0]), 0)
  assert.equal(cosineSimilarity([1, 2], [1, 2, 3]), 0)

  // RRF 融合：双榜都靠前的条目得分最高，仅语义命中的条目也能平滑上榜
  const rowA = { packId: 'p', path: 'a.png' }
  const rowB = { packId: 'p', path: 'b.png' }
  const rowC = { packId: 'p', path: 'c.png' }
  const fused = reciprocalRankFusion(
    [{ row: rowA, score: 10 }, { row: rowB, score: 8 }],
    [{ row: rowB, score: 0.95 }, { row: rowC, score: 0.90 }],
    { k: 60, semanticWeight: 1.0 },
  )
  assert.equal(fused[0].row.path, 'b.png', '同时在词法 #2 与语义 #1 出现的条目应凭双榜加成登顶')
  assert.equal(fused.length, 3)
  assert.equal(fused[2].row.path, 'c.png')

  // 纯语义（词法空）也能直接产出排序
  const semOnly = reciprocalRankFusion([], [{ row: rowC, score: 0.88 }])
  assert.equal(semOnly.length, 1)
  assert.equal(semOnly[0].row.path, 'c.png')

  // 协议校验与乱序 index 重排 + 错误脱敏
  assert.equal(resolveEmbeddingsEndpoint('http://127.0.0.1:11434/v1/'), 'http://127.0.0.1:11434/v1/embeddings')
  assert.equal(resolveEmbeddingsEndpoint('https://api.example.com/v1/embeddings'), 'https://api.example.com/v1/embeddings')
  assert.throws(() => resolveEmbeddingsEndpoint('file:///etc/passwd'), /http:\/\/ 或 https:\/\//)
  assert.throws(() => resolveEmbeddingsEndpoint('ftp://host/v1'), /http:\/\/ 或 https:\/\//)

  const mock = makeSemanticFetcher([['一', [1, 0]], ['二', [0, 1]]], { outOfOrder: true })
  const res = await requestEmbeddings({
    baseUrl: 'http://127.0.0.1:11434/v1',
    apiKey: '',
    model: 'bge-m3',
    input: ['第一条', '第二条'],
    fetcher: mock.fetcher,
  })
  assert.equal(res.dim, 2)
  assert.equal(res.vectors[0][0], 1, '乱序 index 必须按原输入顺序对齐')
  assert.equal(res.vectors[1][1], 1)
  assert.equal('Authorization' in mock.receivedHeaders[0], false, '无 apiKey 时不发送 Authorization 头')

  // 错误消息不得泄漏明文 apiKey
  await assert.rejects(
    () => requestEmbeddings({
      baseUrl: 'https://api.example.com/v1',
      apiKey: 'sk-top-secret-99999',
      model: 'text-embedding-3-small',
      input: 'hi',
      fetcher: async () => ({
        ok: false,
        status: 401,
        async text() { return 'Invalid key sk-top-secret-99999 in Bearer sk-top-secret-99999' },
      }),
    }),
    (err) => {
      assert.match(err.message, /HTTP 401/)
      assert.equal(err.message.includes('sk-top-secret-99999'), false, '错误消息绝不能回显 API Key')
      return true
    },
  )

  // embeddingTextFor 与 hash
  const t1 = embeddingTextFor({
    caption: '摸鱼打盹',
    use_when: '下午犯困想睡觉',
    ocr_text: '好困',
    keywords: '摸鱼 犯困',
    file_name: 'nap.gif',
  })
  assert.ok(t1.includes('摸鱼打盹') && t1.includes('下午犯困想睡觉') && t1.includes('好困'))
  assert.equal(embeddingTextHash(t1).length, 40)
})

// ---- 5. 增量 syncPackEmbeddings（text_hash 跳过 + 孤儿清理 + #43）----

test('syncPackEmbeddings: 首次嵌入、二次 100% 跳过、单行改写增量重算与删行清理孤儿向量', async () => {
  const packDir = seedV1Pack(join(tmpRoot, 'sync-pack'), 'sync-pack', [
    { path: 'memes/work/burnout.png', tag: 'work', caption: '摊在椅子上灵魂出窍', keywords: '累 瘫痪' },
    { path: 'memes/happy/party.png', tag: 'happy', caption: '放礼花庆祝胜利', keywords: '庆祝 礼花' },
    { path: 'memes/sad/rain.png', tag: 'sad', caption: '抱着膝盖淋雨', keywords: '委屈 下雨' },
  ])

  const mock = makeSemanticFetcher([
    ['灵魂出窍', [1, 0, 0, 0]],
    ['庆祝胜利', [0, 1, 0, 0]],
    ['淋雨', [0, 0, 1, 0]],
    ['改写后的新描述', [0, 0, 0, 1]],
  ])

  const progressEvents = []
  const s1 = await syncPackEmbeddings(packDir, {
    baseUrl: 'http://127.0.0.1:11434/v1',
    model: 'bge-m3',
    batchSize: 2,
    fetcher: mock.fetcher,
    onProgress: (p) => progressEvents.push({ ...p }),
  })
  assert.equal(s1.total, 3)
  assert.equal(s1.embedded, 3)
  assert.equal(s1.skipped, 0)
  assert.equal(s1.failed, 0)
  assert.equal(s1.dim, 4)
  assert.equal(mock.calls, 2, 'batchSize=2 处理 3 条应发 2 批请求')
  assert.ok(progressEvents.length >= 3)
  assert.equal(progressEvents[progressEvents.length - 1].done, 3)

  // 同步完可立即改名整个目录（#43 零长句柄）
  renameRoundtrip(packDir)

  // 二次同步：text_hash 全部命中，0 次 API 请求！
  const callsBeforeSecond = mock.calls
  const s2 = await syncPackEmbeddings(packDir, {
    baseUrl: 'http://127.0.0.1:11434/v1',
    model: 'bge-m3',
    fetcher: mock.fetcher,
  })
  assert.equal(s2.embedded, 0)
  assert.equal(s2.skipped, 3)
  assert.equal(s2.dim, 4)
  assert.equal(mock.calls, callsBeforeSecond, '未变更条目二次同步应 0 次请求 API')

  // 修改 1 行描述 + 删除 1 行 → 仅增量嵌入 1 行并清理 1 条孤儿向量
  const db = new DatabaseSync(join(packDir, 'index.db'))
  try {
    db.prepare('UPDATE memes SET caption = ? WHERE path = ?').run('改写后的新描述', 'memes/happy/party.png')
    db.prepare('DELETE FROM memes WHERE path = ?').run('memes/sad/rain.png')
  } finally {
    db.close()
  }

  const s3 = await syncPackEmbeddings(packDir, {
    baseUrl: 'http://127.0.0.1:11434/v1',
    model: 'bge-m3',
    fetcher: mock.fetcher,
  })
  assert.equal(s3.total, 2)
  assert.equal(s3.embedded, 1)
  assert.equal(s3.skipped, 1)
  assert.equal(s3.pruned, 1)

  const vecs = readPackEmbeddings(packDir, 'bge-m3')
  assert.equal(vecs.size, 2)
  assert.equal(vecs.has('memes/sad/rain.png'), false, '已删除条目的孤儿向量必须被清理')
  assert.equal(vecs.get('memes/happy/party.png')[3], 1, '改写后的条目向量已更新')
})

// ---- 6. EmbeddingManager：测试连通、异步进度任务、Query LRU 缓存与失败/关闭回退 ----

test('createEmbeddingManager: testConnection、startSyncJob 实时进度、Query LRU 缓存与过期淘汰', async () => {
  const packsDir = join(tmpRoot, 'mgr-packs')
  const packA = seedV1Pack(join(packsDir, 'pack-a'), 'pack-a', [
    { path: 'memes/work/exhausted.png', tag: 'work', caption: '社畜摊在椅子上灵魂出窍', keywords: '瘫痪 累' },
    { path: 'memes/happy/cheer.png', tag: 'happy', caption: '举起香槟欢呼庆祝', keywords: '香槟 欢呼' },
  ])
  const settingsFile = join(tmpRoot, 'mgr-settings.json')
  const settingsStore = new SettingsStore(settingsFile)
  settingsStore.write({
    packsDir,
    packId: 'pack-a',
    enabledPacks: ['pack-a'],
    embeddingEnabled: false,
    embeddingBaseUrl: 'http://127.0.0.1:11434/v1',
    embeddingApiKey: 'sk-stored-key-12345',
    embeddingModel: 'bge-m3',
  })

  const registry = new PackRegistry({ bundledDir: () => join(tmpRoot, 'no-bundled-mgr') })
  const mock = makeSemanticFetcher([
    ['灵魂出窍', [1, 0, 0, 0]],
    ['精神内耗', [0.98, 0.05, 0, 0]],
    ['欢呼庆祝', [0, 1, 0, 0]],
    ['q1', [1, 0, 0, 0]],
    ['q2', [0, 1, 0, 0]],
    ['q3', [0, 0, 1, 0]],
  ])

  let fakeNow = 1_000_000
  const mgr = createEmbeddingManager({
    settingsStore,
    registry,
    fetcher: mock.fetcher,
    packsDirNow: () => packsDir,
    queryCacheMax: 2,
    queryCacheTtlMs: 60_000,
    now: () => fakeNow,
  })

  // 默认关闭时 semanticRank 直接返回 null 且 0 次网络请求
  assert.equal(mgr.isEnabled(), false)
  const disabledRes = await mgr.semanticRank('精神内耗', [{ packId: 'pack-a', path: 'memes/work/exhausted.png' }])
  assert.equal(disabledRes, null)
  assert.equal(mock.calls, 0)

  // testConnection 留空 apiKey 时自动复用已保存密钥
  const testRes = await mgr.testConnection({ baseUrl: 'http://127.0.0.1:11434/v1', model: 'bge-m3' })
  assert.equal(testRes.ok, true)
  assert.equal(testRes.dim, 4)
  assert.equal(testRes.model, 'bge-m3')
  assert.equal(mock.receivedHeaders[mock.receivedHeaders.length - 1].Authorization, 'Bearer sk-stored-key-12345')

  // 异步同步任务与状态轮询
  const started = mgr.startSyncJob('pack-a', { batchSize: 1 })
  assert.ok(started.id.startsWith('emb-'))
  const finished = await mgr.waitForJob(started.id)
  assert.equal(finished.state, 'done')
  assert.equal(finished.total, 2)
  assert.equal(finished.done, 2)
  assert.equal(finished.embedded, 2)
  assert.equal(finished.skipped, 0)
  assert.equal(finished.failed, 0)
  assert.equal(finished.dim, 4)
  assert.deepEqual(mgr.getJobStatus(started.id), finished)
  assert.equal(mgr.getJobStatus('nonexistent-job'), null)

  // 开启 Embedding：验证查询向量 LRU 缓存 + TTL 过期 + 上限淘汰
  settingsStore.write({ embeddingEnabled: true })
  assert.equal(mgr.isEnabled(), true)

  const snap = registry.getSnapshot(packA, { id: 'pack-a', source: 'user' })
  const rows = snap.rows
  const callsBeforeLru = mock.calls

  const r1 = await mgr.semanticRank('q1', rows, { packsById: new Map([['pack-a', packA]]) })
  assert.ok(r1 && r1.length >= 1)
  assert.equal(mock.calls, callsBeforeLru + 1)

  // 同查询二次命中 LRU 缓存：0 次新请求
  const r2 = await mgr.semanticRank('q1', rows, { packsById: new Map([['pack-a', packA]]) })
  assert.ok(r2 && r2.length >= 1)
  assert.equal(mock.calls, callsBeforeLru + 1, '命中查询 LRU 缓存不应重复请求 API')

  // 插入 q2, q3 超过 queryCacheMax=2 → 最旧的 q1 被淘汰
  await mgr.semanticRank('q2', rows, { packsById: new Map([['pack-a', packA]]) })
  await mgr.semanticRank('q3', rows, { packsById: new Map([['pack-a', packA]]) })
  assert.equal(mgr.queryCacheSize, 2)
  const callsBeforeEvicted = mock.calls
  await mgr.semanticRank('q1', rows, { packsById: new Map([['pack-a', packA]]) })
  assert.equal(mock.calls, callsBeforeEvicted + 1, '被 LRU 淘汰的 q1 应重新请求')

  // TTL 过期后重新请求
  fakeNow += 120_000
  const callsBeforeExpired = mock.calls
  await mgr.semanticRank('q1', rows, { packsById: new Map([['pack-a', packA]]) })
  assert.equal(mock.calls, callsBeforeExpired + 1, '超过 TTL 后缓存应失效并重查')
})

// ---- 7. MultiPackSampler.searchAsync 端到端混合检索、跨库多样性、L3 曝光与故障回退 ----

test('multi-pack searchAsync: 零词面重叠语义召回、跨库路径映射、L3 曝光衰减、关闭/故障零报错回退 L1-L3', async () => {
  const packsDir = join(tmpRoot, 'mp-packs')
  const pack1 = seedV1Pack(join(packsDir, 'pack-one'), 'pack-one', [
    { path: 'memes/work/burnout.png', tag: 'work', caption: '社畜摊在椅子上灵魂出窍', keywords: '瘫痪 累趴' },
    { path: 'memes/happy/cat.png', tag: 'happy', caption: '猫猫开心鼓掌', keywords: '猫 开心' },
  ])
  const pack2 = seedV1Pack(join(packsDir, 'pack-two'), 'pack-two', [
    { path: 'memes/work/clockout.png', tag: 'work', caption: '盯着工位时钟等下班', keywords: '工位 时钟' },
    { path: 'memes/happy/dog.png', tag: 'happy', caption: '小狗蹦跳撒花', keywords: '小狗 开心' },
  ])

  const settingsStore = new SettingsStore(join(tmpRoot, 'mp-settings.json'))
  settingsStore.write({
    packsDir,
    packId: 'pack-one',
    enabledPacks: ['pack-one', 'pack-two'],
    embeddingEnabled: false,
    embeddingBaseUrl: 'http://127.0.0.1:11434/v1',
    embeddingModel: 'bge-m3',
  })

  let failNetwork = false
  const mock = makeSemanticFetcher(
    [
      ['灵魂出窍', [1.0, 0.0, 0.0, 0.0]],
      ['等下班', [0.92, 0.1, 0.0, 0.0]],
      ['不想干活精神内耗', [0.99, 0.05, 0.0, 0.0]],
      ['猫猫开心', [0.0, 1.0, 0.0, 0.0]],
      ['小狗蹦跳', [0.0, 0.95, 0.0, 0.0]],
    ],
    {
      onCall() {
        if (failNetwork) throw new Error('ECONNREFUSED 127.0.0.1:11434')
      },
    },
  )

  const registry = new PackRegistry({ bundledDir: () => join(tmpRoot, 'no-bundled-mp') })
  const activeStore = liveStore(new MemesStore(pack1))
  const tracker = new ExposureTracker({ windowSize: 10, recentDecay: 0.4, coldBoost: 1.15 })
  const embeddingManager = createEmbeddingManager({
    settingsStore,
    registry,
    fetcher: mock.fetcher,
    packsDirNow: () => packsDir,
  })
  const sampler = createMultiPackSampler({
    registry,
    settingsStore,
    activeStore,
    packsDirNow: () => packsDir,
    exposureTracker: tracker,
    embeddingManager,
  })

  // A) 关闭状态：searchAsync 直接走 L1-L3，零网络调用；零词面重叠查询无命中
  const offZero = await sampler.searchAsync('不想干活精神内耗', 4, null, { deterministic: true, recordExposure: false })
  assert.equal(offZero.memes.length, 0)
  assert.equal(mock.calls, 0, '关闭 L4 时 searchAsync 不应产生任何 Embedding API 调用')

  const offLex = await sampler.searchAsync('猫', 4, null, { deterministic: true, recordExposure: false })
  assert.deepEqual(offLex.memes.map((m) => m.path), ['memes/happy/cat.png'])
  assert.equal(mock.calls, 0)

  // 同步全部启用图库的向量
  const syncJob = embeddingManager.startSyncJob()
  const syncDone = await embeddingManager.waitForJob(syncJob.id)
  assert.equal(syncDone.state, 'done')
  assert.equal(syncDone.embedded, 4)

  // B) 开启 L4：零词面重叠查询「不想干活精神内耗」跨两个图库精准召回！
  settingsStore.write({ embeddingEnabled: true })
  const semHit = await sampler.searchAsync('不想干活精神内耗', 2, null, { deterministic: true, recordExposure: true })
  assert.equal(semHit.hybrid, true)
  assert.equal(semHit.memes.length, 2)
  assert.equal(semHit.memes[0].path, 'memes/work/burnout.png', '激活图库语义最相关图应排第 1')
  assert.equal(semHit.memes[1].path, 'pack-two/memes/work/clockout.png', '非激活图库 (<packId>/<rel>) 也应精准命中并保留跨库多样性')

  // 验证 L3 ExposureTracker 已记录曝光，且下一轮施加了衰减
  assert.equal(tracker.isRecent(semHit.memes[0]), true)

  // C) Embedding API 突然宕机：searchAsync 零报错无缝回退到 L1-L3 词法结果！
  embeddingManager.clearQueryCache()
  failNetwork = true
  const fallback = await sampler.searchAsync('猫', 4, null, { deterministic: true, recordExposure: false })
  assert.deepEqual(fallback.memes.map((m) => m.path), ['memes/happy/cat.png'])
  assert.equal(fallback.hybrid, undefined, '故障回退应平滑退回纯 L1-L3 且不抛错')

  activeStore.replace(new MemesStore(pack1))
})
