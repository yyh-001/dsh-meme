/**
 * 可选 L4 语义检索层（OpenAI 兼容 `/embeddings` + SQLite Float32 BLOB 增量缓存 + 查询 LRU + RRF 融合）。
 *
 * 硬约束：
 * 1. 默认完全关闭（`embeddingEnabled = false`）；关闭、未配置、无向量或远端失败时零阻塞，
 *    立刻返回 `null` 交回零依赖 L1–L3 词法检索；
 * 2. 严格遵守 Windows 0 长读句柄（issue #43）：读向量短开短关，网络等待期间绝不持 DB 句柄；
 * 3. 零第三方运行时依赖（仅用 `node:crypto`、`node:fs`、`node:path`、`node:sqlite` 与内置 `fetch`）；
 * 4. 绝不向前端或日志泄漏明文 `embeddingApiKey`。
 */
import { createHash } from 'node:crypto'
import { existsSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { normalizeEmbeddingSettings } from '../config/settings-store.js'
import { ensureSchemaV2, hasTable, readMemesRows } from '../storage/migrations.js'
import { defaultPacksDir, enabledPackIds } from '../storage/paths.js'
import { runInTransaction } from '../storage/sqlite-store.js'
import { denoiseRowsKeywords } from './denoise.js'
import { prepareSearchRow } from './search.js'

const DEFAULT_TIMEOUT_MS = 15_000
const DEFAULT_SEARCH_TIMEOUT_MS = 4_000
const DEFAULT_QUERY_CACHE_MAX = 256
const DEFAULT_QUERY_CACHE_TTL_MS = 10 * 60 * 1000
const MAX_JOBS = 20

/**
 * 校验并拼接 OpenAI 兼容 `/embeddings` 端点地址。
 * 允许用户配置本机/局域网端点（Ollama / vLLM / LM Studio）及公网 HTTPS 端点，拒绝非 http(s) 协议。
 */
export function resolveEmbeddingsEndpoint(baseUrl) {
  const raw = typeof baseUrl === 'string' ? baseUrl.trim() : ''
  if (!raw) throw new Error('缺少 Embedding Base URL')
  if (raw.length > 500) throw new Error('Embedding Base URL 过长')
  let parsed
  try {
    parsed = new URL(raw)
  } catch {
    throw new Error('Embedding Base URL 格式无效')
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Embedding Base URL 仅支持 http:// 或 https:// 协议')
  }
  if (!parsed.host) {
    throw new Error('Embedding Base URL 缺少主机名')
  }
  const clean = raw.replace(/\/+$/, '')
  if (/\/embeddings$/i.test(parsed.pathname.replace(/\/+$/, ''))) {
    return clean
  }
  return clean + '/embeddings'
}

function sanitizeErrorSnippet(text, apiKey) {
  let out = String(text || '').replace(/\s+/g, ' ').trim()
  if (apiKey && apiKey.length >= 4) {
    out = out.split(apiKey).join('[REDACTED]')
  }
  out = out.replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
  return out.slice(0, 180)
}

/**
 * 调用 OpenAI 兼容 `/embeddings` 接口，返回 Float32Array 向量数组与维度。
 *
 * @param {{
 *   baseUrl: string,
 *   apiKey?: string,
 *   model: string,
 *   input: string | string[],
 *   timeoutMs?: number,
 *   fetcher?: typeof fetch,
 * }} params
 * @returns {Promise<{vectors: Float32Array[], dim: number, model: string}>}
 */
export async function requestEmbeddings({
  baseUrl,
  apiKey = '',
  model,
  input,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  fetcher = globalThis.fetch,
}) {
  const endpoint = resolveEmbeddingsEndpoint(baseUrl)
  const modelName = typeof model === 'string' ? model.trim() : ''
  if (!modelName) throw new Error('缺少 Embedding 模型名称')

  const inputs = (Array.isArray(input) ? input : [input]).map((s) => String(s == null ? '' : s))
  if (inputs.length === 0 || inputs.every((s) => !s.trim())) {
    throw new Error('Embedding 输入文本为空')
  }
  if (typeof fetcher !== 'function') {
    throw new Error('当前运行环境缺少 fetch 函数')
  }

  const key = typeof apiKey === 'string' ? apiKey.trim() : ''
  const headers = { 'Content-Type': 'application/json' }
  if (key) headers.Authorization = 'Bearer ' + key

  const init = {
    method: 'POST',
    headers,
    body: JSON.stringify({ model: modelName, input: inputs }),
  }
  const ms = Number(timeoutMs)
  if (Number.isFinite(ms) && ms > 0 && typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    init.signal = AbortSignal.timeout(Math.max(100, Math.round(ms)))
  }

  let res
  try {
    res = await fetcher(endpoint, init)
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error)
    throw new Error('Embedding 接口请求失败: ' + sanitizeErrorSnippet(msg, key))
  }

  if (!res || !res.ok) {
    let bodyText = ''
    try { bodyText = res && typeof res.text === 'function' ? await res.text() : '' } catch { /* 忽略 */ }
    const detail = sanitizeErrorSnippet(bodyText, key)
    const status = res ? res.status : 0
    throw new Error('Embedding 接口返回 HTTP ' + status + (detail ? ': ' + detail : ''))
  }

  let payload
  try {
    payload = await res.json()
  } catch {
    throw new Error('Embedding 接口返回的不是合法 JSON')
  }

  const data = Array.isArray(payload && payload.data) ? payload.data.slice() : null
  if (!data || data.length !== inputs.length) {
    throw new Error('Embedding 返回条数与输入不匹配')
  }

  // OpenAI 规范允许响应乱序，按 index 字段稳定排序
  if (data.every((item) => item && typeof item.index === 'number')) {
    data.sort((a, b) => a.index - b.index)
  }

  let dim = 0
  const vectors = []
  for (let i = 0; i < data.length; i++) {
    const emb = data[i] && data[i].embedding
    if (!Array.isArray(emb) || emb.length === 0) {
      throw new Error('Embedding 第 ' + i + ' 条缺少有效向量')
    }
    if (dim === 0) dim = emb.length
    else if (emb.length !== dim) throw new Error('Embedding 批次向量维度不一致')

    const vec = new Float32Array(dim)
    for (let j = 0; j < dim; j++) {
      const v = Number(emb[j])
      if (!Number.isFinite(v)) throw new Error('Embedding 向量包含非有限数值')
      vec[j] = v
    }
    vectors.push(vec)
  }

  return {
    vectors,
    dim,
    model: String((payload && payload.model) || modelName),
  }
}

/**
 * 拼装单张表情的语义嵌入文本：融合 `caption`、`use_when`、`ocr_text`、去噪后 `keywords` 与 `file_name`。
 */
export function embeddingTextFor(row) {
  if (!row || typeof row !== 'object') return ''
  const parts = []
  const caption = String(row.caption || '').trim()
  const useWhen = String(row.use_when || '').trim()
  const ocrText = String(row.ocr_text || '').trim()
  const rawKeywords = row._fields && typeof row._fields.denoisedKeywords === 'string'
    ? row._fields.denoisedKeywords
    : (Array.isArray(row.keywords) ? row.keywords.join(' ') : String(row.keywords || ''))
  const keywords = rawKeywords.trim()
  const fileName = String(row.file_name || '').trim()

  if (caption) parts.push(caption)
  if (useWhen) parts.push('适用场景: ' + useWhen)
  if (ocrText) parts.push('配文: ' + ocrText)
  if (keywords) parts.push(keywords)
  if (fileName) parts.push(fileName)
  return parts.join('\n').trim()
}

/** 计算嵌入文本的 SHA-1 哈希，用于增量同步跳过未变更条目。 */
export function embeddingTextHash(text) {
  return createHash('sha1').update(String(text || ''), 'utf8').digest('hex')
}

/** 将 Float32 向量编码为小端序二进制 BLOB（供 SQLite `meme_embeddings.vector` 存储）。 */
export function encodeVector(vec) {
  if (!vec || !vec.length) return Buffer.alloc(0)
  const len = vec.length
  const buf = Buffer.allocUnsafe(len * 4)
  for (let i = 0; i < len; i++) {
    const v = Number(vec[i])
    buf.writeFloatLE(Number.isFinite(v) ? v : 0, i * 4)
  }
  return buf
}

/** 将 SQLite 读取的小端序 BLOB 解码为 `Float32Array`，非法输入返回 `null`。 */
export function decodeVector(blob, expectedDim = 0) {
  if (!blob) return null
  let bytes
  if (blob instanceof Uint8Array) {
    bytes = blob
  } else if (blob instanceof ArrayBuffer) {
    bytes = new Uint8Array(blob)
  } else if (ArrayBuffer.isView(blob)) {
    bytes = new Uint8Array(blob.buffer, blob.byteOffset, blob.byteLength)
  } else {
    return null
  }
  if (bytes.byteLength === 0 || bytes.byteLength % 4 !== 0) return null
  const dim = bytes.byteLength / 4
  if (expectedDim > 0 && dim !== expectedDim) return null
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const out = new Float32Array(dim)
  for (let i = 0; i < dim; i++) {
    out[i] = view.getFloat32(i * 4, true)
  }
  return out
}

/** 计算两个同维向量的余弦相似度（空/零范数/维度不一致返回 0）。 */
export function cosineSimilarity(a, b) {
  if (!a || !b || !a.length || a.length !== b.length) return 0
  let dot = 0
  let normA = 0
  let normB = 0
  for (let i = 0; i < a.length; i++) {
    const va = a[i]
    const vb = b[i]
    dot += va * vb
    normA += va * va
    normB += vb * vb
  }
  if (normA <= 0 || normB <= 0) return 0
  const denom = Math.sqrt(normA) * Math.sqrt(normB)
  return denom > 0 ? dot / denom : 0
}

/**
 * 读取指定图库在目标模型下已缓存的全部向量（严格只读、读完立刻关闭连接，遵守 #43）。
 * v1 库无 `meme_embeddings` 表时直接返回空 Map，绝不写库。
 *
 * @param {string} packRoot
 * @param {string} model
 * @returns {Map<string, Float32Array>}
 */
export function readPackEmbeddings(packRoot, model) {
  const out = new Map()
  const modelName = typeof model === 'string' ? model.trim() : ''
  if (!packRoot || !modelName) return out
  const indexPath = join(resolve(packRoot), 'index.db')
  if (!existsSync(indexPath)) return out

  const db = new DatabaseSync(indexPath, { readOnly: true })
  try {
    if (!hasTable(db, 'meme_embeddings')) return out
    const rows = db
      .prepare('SELECT path, dim, vector FROM meme_embeddings WHERE model = ?')
      .all(modelName)
    for (const row of rows) {
      if (!row || !row.path) continue
      const vec = decodeVector(row.vector, Number(row.dim) || 0)
      if (vec) out.set(String(row.path), vec)
    }
  } catch {
    return out
  } finally {
    try { db.close() } catch { /* 立即释放读句柄 #43 */ }
  }
  return out
}

function withWritableDb(indexPath, fn) {
  const db = new DatabaseSync(indexPath)
  try {
    try { db.exec('PRAGMA busy_timeout = 5000') } catch { /* 忽略 */ }
    return fn(db)
  } finally {
    try { db.close() } catch { /* 立即释放写句柄 #43 */ }
  }
}

/**
 * 为单个图库增量同步语义向量：
 * 1. 短开库执行 `ensureSchemaV2`、读取行与已缓存 `text_hash`，立刻关库；
 * 2. 跳过 `text_hash` 未变更条目，分批调用 `/embeddings`（网络等待期间 0 SQLite 句柄）；
 * 3. 每批结果在单个事务内落盘并立刻关库；
 * 4. 清理已从 `memes` 表删除的孤立向量行。
 *
 * @param {string} packRoot
 * @param {{
 *   baseUrl: string,
 *   apiKey?: string,
 *   model: string,
 *   batchSize?: number,
 *   onProgress?: (p: {total: number, done: number, embedded: number, skipped: number, failed: number, dim: number, model: string}) => void,
 *   fetcher?: typeof fetch,
 *   timeoutMs?: number,
 * }} options
 * @returns {Promise<{total: number, embedded: number, skipped: number, failed: number, pruned: number, dim: number, model: string, errors: string[]}>}
 */
export async function syncPackEmbeddings(packRoot, {
  baseUrl,
  apiKey = '',
  model,
  batchSize = 32,
  onProgress,
  fetcher = globalThis.fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
} = {}) {
  resolveEmbeddingsEndpoint(baseUrl)
  const modelName = typeof model === 'string' ? model.trim() : ''
  if (!modelName) throw new Error('缺少 Embedding 模型名称')

  const absRoot = resolve(String(packRoot || ''))
  const indexPath = join(absRoot, 'index.db')
  if (!existsSync(indexPath)) {
    throw new Error('缺少图库索引: ' + indexPath)
  }

  // Phase 1：短开库迁移 v2 + 读取全部行和既有缓存哈希，立刻关库（网络请求期间不持句柄）
  const { rows, existing } = withWritableDb(indexPath, (db) => {
    ensureSchemaV2(db)
    const allRows = readMemesRows(db)
    const cached = new Map()
    const cachedRows = db
      .prepare('SELECT path, text_hash, dim FROM meme_embeddings WHERE model = ?')
      .all(modelName)
    for (const c of cachedRows) {
      if (c && c.path) {
        cached.set(String(c.path), {
          textHash: String(c.text_hash || ''),
          dim: Number(c.dim) || 0,
        })
      }
    }
    return { rows: allRows, existing: cached }
  })

  // L1 去噪后再构造嵌入文本，避免模板噪音词污染向量
  const { denoised } = denoiseRowsKeywords(rows)
  for (let i = 0; i < rows.length; i++) {
    prepareSearchRow(rows[i], denoised[i])
  }

  const total = rows.length
  let skipped = 0
  let embedded = 0
  let failed = 0
  let dim = 0
  const pending = []
  const errors = []

  for (const row of rows) {
    const p = String(row.path || '')
    if (!p) continue
    const text = embeddingTextFor(row)
    if (!text) {
      skipped++
      continue
    }
    const textHash = embeddingTextHash(text)
    const hit = existing.get(p)
    if (hit && hit.textHash === textHash && hit.dim > 0) {
      skipped++
      if (dim === 0) dim = hit.dim
    } else {
      pending.push({ path: p, text, textHash })
    }
  }

  const emitProgress = () => {
    if (typeof onProgress === 'function') {
      onProgress({
        total,
        done: skipped + embedded + failed,
        embedded,
        skipped,
        failed,
        dim,
        model: modelName,
      })
    }
  }
  emitProgress()

  // Phase 2：分批调用 Embedding API，每批成功即短开事务落盘
  const size = Math.max(1, Math.min(128, Math.round(Number(batchSize) || 32)))
  for (let offset = 0; offset < pending.length; offset += size) {
    const batch = pending.slice(offset, offset + size)
    try {
      const res = await requestEmbeddings({
        baseUrl,
        apiKey,
        model: modelName,
        input: batch.map((b) => b.text),
        timeoutMs,
        fetcher,
      })
      dim = res.dim
      const nowStamp = Date.now()
      withWritableDb(indexPath, (db) => {
        runInTransaction(db, (tx) => {
          const upsert = tx.prepare(
            'INSERT OR REPLACE INTO meme_embeddings (path, model, text_hash, dim, vector, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
          )
          for (let i = 0; i < batch.length; i++) {
            upsert.run(
              batch[i].path,
              modelName,
              batch[i].textHash,
              res.dim,
              encodeVector(res.vectors[i]),
              nowStamp,
            )
          }
        })
      })
      embedded += batch.length
    } catch (error) {
      failed += batch.length
      if (errors.length < 10) {
        errors.push(error instanceof Error ? error.message : String(error))
      }
    }
    emitProgress()
  }

  // Phase 3：清理已从 memes 表删除的孤立向量
  const pruned = withWritableDb(indexPath, (db) => {
    return runInTransaction(db, (tx) => {
      const info = tx.prepare('DELETE FROM meme_embeddings WHERE path NOT IN (SELECT path FROM memes)').run()
      return Number(info && info.changes) || 0
    })
  })

  return {
    total,
    embedded,
    skipped,
    failed,
    pruned,
    dim,
    model: modelName,
    errors,
  }
}

function hitKeyOf(row) {
  if (!row || typeof row !== 'object') return ''
  if (row.id) return String(row.id)
  const pack = String(row.packId || row.pack || '')
  const path = String(row.path || '')
  if (!path) return ''
  return pack && !path.startsWith(pack + '/') ? pack + '/' + path : path
}

/**
 * 倒数排名融合（Reciprocal Rank Fusion）：将 L1–L3 词法排序与 L4 语义排序平滑合并。
 *
 * `score(d) = lexicalWeight / (k + rank_lex) + semanticWeight / (k + rank_sem)`
 *
 * @param {Array<{row: object, score?: number}>} lexicalHits
 * @param {Array<{row: object, score?: number}>} semanticHits
 * @param {{k?: number, semanticWeight?: number, lexicalWeight?: number}} [opts]
 * @returns {Array<{row: object, score: number, lexicalRank: number | null, semanticRank: number | null, lexicalScore: number, semanticScore: number}>}
 */
export function reciprocalRankFusion(lexicalHits = [], semanticHits = [], {
  k = 60,
  semanticWeight = 1.0,
  lexicalWeight = 1.0,
} = {}) {
  const kVal = Math.max(1, Number(k) || 60)
  const lexW = Number.isFinite(Number(lexicalWeight)) ? Number(lexicalWeight) : 1.0
  const semW = Number.isFinite(Number(semanticWeight)) ? Number(semanticWeight) : 1.0

  const merged = new Map()
  const lexList = Array.isArray(lexicalHits) ? lexicalHits : []
  const semList = Array.isArray(semanticHits) ? semanticHits : []

  for (let i = 0; i < lexList.length; i++) {
    const item = lexList[i]
    const row = item && item.row ? item.row : item
    const key = hitKeyOf(row)
    if (!key) continue
    let entry = merged.get(key)
    if (!entry) {
      entry = {
        row,
        score: 0,
        lexicalRank: null,
        semanticRank: null,
        lexicalScore: 0,
        semanticScore: 0,
      }
      merged.set(key, entry)
    }
    if (entry.lexicalRank === null) {
      entry.lexicalRank = i + 1
      entry.lexicalScore = Number(item && item.score) || 0
      entry.score += lexW / (kVal + i + 1)
    }
  }

  for (let i = 0; i < semList.length; i++) {
    const item = semList[i]
    const row = item && item.row ? item.row : item
    const key = hitKeyOf(row)
    if (!key) continue
    let entry = merged.get(key)
    if (!entry) {
      entry = {
        row,
        score: 0,
        lexicalRank: null,
        semanticRank: null,
        lexicalScore: 0,
        semanticScore: 0,
      }
      merged.set(key, entry)
    }
    if (entry.semanticRank === null) {
      entry.semanticRank = i + 1
      entry.semanticScore = Number(item && item.score) || 0
      entry.score += semW / (kVal + i + 1)
    }
  }

  const out = [...merged.values()]
  out.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score
    if (b.lexicalScore !== a.lexicalScore) return b.lexicalScore - a.lexicalScore
    return b.semanticScore - a.semanticScore
  })
  return out
}

function statSafe(filePath) {
  try {
    const st = statSync(filePath)
    return { mtimeMs: st.mtimeMs, size: st.size }
  } catch {
    return null
  }
}

function jobSnapshot(job) {
  if (!job) return null
  return {
    id: job.id,
    state: job.state,
    total: job.total,
    done: job.done,
    embedded: job.embedded,
    skipped: job.skipped,
    failed: job.failed,
    dim: job.dim,
    model: job.model,
    message: job.message,
  }
}

/**
 * 创建可选 L4 语义检索管理器：
 * - 查询向量 LRU 缓存（默认上限 256，TTL 10 分钟）；
 * - 图库向量内存快照缓存（按 `index.db` mtimeMs + size 校验，0 常驻句柄）；
 * - `testConnection` 连通性测试；
 * - `startSyncJob` / `getJobStatus` 异步增量同步任务与实时进度；
 * - `semanticRank` 在关闭/未配置/无向量/失败时立即返回 `null`，不拖慢 L1–L3。
 *
 * @param {{
 *   settingsStore?: {read: () => object},
 *   registry?: import('../storage/pack-registry.js').PackRegistry,
 *   fetcher?: typeof fetch,
 *   packsDirNow?: () => string,
 *   extraRoot?: () => string | null,
 *   activePackId?: () => string,
 *   queryCacheMax?: number,
 *   queryCacheTtlMs?: number,
 *   searchTimeoutMs?: number,
 *   now?: () => number,
 * }} [deps]
 */
export function createEmbeddingManager({
  settingsStore = null,
  registry = null,
  fetcher = globalThis.fetch,
  packsDirNow = null,
  extraRoot = null,
  activePackId = null,
  queryCacheMax = DEFAULT_QUERY_CACHE_MAX,
  queryCacheTtlMs = DEFAULT_QUERY_CACHE_TTL_MS,
  searchTimeoutMs = DEFAULT_SEARCH_TIMEOUT_MS,
  now = () => Date.now(),
} = {}) {
  const cap = Math.max(1, Number(queryCacheMax) || DEFAULT_QUERY_CACHE_MAX)
  const ttlMs = Math.max(0, Number(queryCacheTtlMs) || DEFAULT_QUERY_CACHE_TTL_MS)
  const nowFn = typeof now === 'function' ? now : () => Date.now()

  /** @type {Map<string, {vector: Float32Array, at: number}>} */
  const queryCache = new Map()
  /** @type {Map<string, {mtimeMs: number, size: number, model: string, vectors: Map<string, Float32Array>}>} */
  const packVecCache = new Map()
  /** @type {Map<string, object>} */
  const jobs = new Map()
  /** @type {Map<string, Promise<object>>} */
  const jobPromises = new Map()
  let jobSeq = 0

  const readRawSettings = () => (settingsStore && typeof settingsStore.read === 'function' ? settingsStore.read() : {})
  const getConfig = () => normalizeEmbeddingSettings(readRawSettings())

  const isEnabled = () => {
    const cfg = getConfig()
    return cfg.embeddingEnabled === true && Boolean(cfg.embeddingBaseUrl) && Boolean(cfg.embeddingModel)
  }

  const getQueryVector = async (query, cfg) => {
    const q = String(query || '').trim()
    if (!q) return null
    const cacheKey = cfg.embeddingBaseUrl + '\0' + cfg.embeddingModel + '\0' + q.toLowerCase()
    const ts = nowFn()
    const hit = queryCache.get(cacheKey)
    if (hit) {
      if (ttlMs === 0 || ts - hit.at < ttlMs) {
        // 刷新 LRU 位置
        queryCache.delete(cacheKey)
        queryCache.set(cacheKey, hit)
        return hit.vector
      }
      queryCache.delete(cacheKey)
    }

    const res = await requestEmbeddings({
      baseUrl: cfg.embeddingBaseUrl,
      apiKey: cfg.embeddingApiKey,
      model: cfg.embeddingModel,
      input: q,
      timeoutMs: searchTimeoutMs,
      fetcher,
    })
    const vector = res.vectors[0]
    if (!vector) return null

    if (queryCache.has(cacheKey)) queryCache.delete(cacheKey)
    queryCache.set(cacheKey, { vector, at: nowFn() })
    while (queryCache.size > cap) {
      const oldest = queryCache.keys().next().value
      if (oldest === undefined) break
      queryCache.delete(oldest)
    }
    return vector
  }

  const getPackVectors = (packRoot, model) => {
    const abs = resolve(String(packRoot || ''))
    const indexPath = join(abs, 'index.db')
    const st = statSafe(indexPath)
    if (!st) {
      packVecCache.delete(abs)
      return new Map()
    }
    const cached = packVecCache.get(abs)
    if (
      cached &&
      cached.model === model &&
      cached.mtimeMs === st.mtimeMs &&
      cached.size === st.size
    ) {
      return cached.vectors
    }
    const vectors = readPackEmbeddings(abs, model)
    packVecCache.set(abs, { mtimeMs: st.mtimeMs, size: st.size, model, vectors })
    return vectors
  }

  const resolvePackRoot = (packId, packsById) => {
    if (packsById) {
      const val = packsById instanceof Map ? packsById.get(packId) : packsById[packId]
      if (typeof val === 'string' && val) return val
      if (val && typeof val === 'object' && val.path) return String(val.path)
    }
    if (registry) {
      const settings = readRawSettings()
      const dir = typeof packsDirNow === 'function' ? packsDirNow() : (settings.packsDir || defaultPacksDir())
      const extra = typeof extraRoot === 'function' ? extraRoot() : null
      const snap = registry.getSnapshotById(packId, dir, extra, settings.packId || '_custom')
      if (snap && snap.meta && snap.meta.path) return snap.meta.path
    }
    return ''
  }

  /** 测试 Embedding 接口连通性（支持前端表单未保存覆盖参数，且留空密钥时回退已保存密钥）。 */
  const testConnection = async (overrideCfg = {}) => {
    const stored = getConfig()
    const ov = overrideCfg && typeof overrideCfg === 'object' ? overrideCfg : {}
    const rawBaseUrl = ov.baseUrl !== undefined
      ? ov.baseUrl
      : (ov.embeddingBaseUrl !== undefined ? ov.embeddingBaseUrl : stored.embeddingBaseUrl)
    const rawModel = ov.model !== undefined
      ? ov.model
      : (ov.embeddingModel !== undefined ? ov.embeddingModel : stored.embeddingModel)
    let apiKey = stored.embeddingApiKey
    if (ov.clearApiKey === true) {
      apiKey = ''
    } else if (typeof ov.apiKey === 'string' && ov.apiKey.trim()) {
      apiKey = ov.apiKey.trim()
    } else if (typeof ov.embeddingApiKey === 'string' && ov.embeddingApiKey.trim()) {
      apiKey = ov.embeddingApiKey.trim()
    }

    const baseUrl = String(rawBaseUrl || '').trim()
    const model = String(rawModel || '').trim()
    if (!baseUrl || !model) {
      return {
        ok: false,
        dim: 0,
        latencyMs: 0,
        model,
        message: '请先填写 Embedding Base URL 与模型名称',
      }
    }

    const started = Date.now()
    try {
      const res = await requestEmbeddings({
        baseUrl,
        apiKey,
        model,
        input: 'dsh-meme embedding connection test',
        timeoutMs: 10_000,
        fetcher,
      })
      const latencyMs = Math.max(0, Date.now() - started)
      return {
        ok: true,
        dim: res.dim,
        latencyMs,
        model: res.model || model,
        message: '连接成功（' + res.dim + ' 维，' + latencyMs + 'ms）',
      }
    } catch (error) {
      const latencyMs = Math.max(0, Date.now() - started)
      return {
        ok: false,
        dim: 0,
        latencyMs,
        model,
        message: error instanceof Error ? error.message : String(error),
      }
    }
  }

  const resolveSyncTargets = (packIds) => {
    if (Array.isArray(packIds) && packIds.length > 0 && typeof packIds[0] === 'object' && packIds[0] && packIds[0].path) {
      return packIds.map((p) => ({ id: String(p.id || ''), path: resolve(String(p.path)) }))
    }
    const settings = readRawSettings()
    const dir = typeof packsDirNow === 'function' ? packsDirNow() : (settings.packsDir || defaultPacksDir())
    const extra = typeof extraRoot === 'function' ? extraRoot() : null
    const allPacks = registry
      ? registry.listPacks(dir, { extraRoot: extra, extraId: settings.packId || '_custom', includeSize: false })
      : []

    const wantedList = Array.isArray(packIds)
      ? packIds.map((x) => String(x || '').trim()).filter(Boolean)
      : (typeof packIds === 'string' && packIds.trim() && packIds.trim() !== 'all' ? [packIds.trim()] : [])

    if (wantedList.length > 0) {
      const out = []
      for (const id of wantedList) {
        const hit = allPacks.find((p) => p.id === id)
        if (hit) out.push({ id: hit.id, path: hit.path })
      }
      return out
    }

    const active = typeof activePackId === 'function' ? activePackId() : (settings.packId || '')
    const enabled = enabledPackIds(settings, allPacks, active)
    const targetIds = enabled.length > 0 ? new Set(enabled) : new Set(allPacks.map((p) => p.id))
    return allPacks.filter((p) => targetIds.has(p.id)).map((p) => ({ id: p.id, path: p.path }))
  }

  /**
   * 启动异步图库向量增量同步任务，返回可轮询的任务快照。
   *
   * @param {string | string[] | Array<{id: string, path: string}>} [packIds]
   * @param {{batchSize?: number, overrideCfg?: object}} [opts]
   */
  const startSyncJob = (packIds, opts = {}) => {
    const stored = getConfig()
    const ov = opts && opts.overrideCfg && typeof opts.overrideCfg === 'object' ? opts.overrideCfg : {}
    const baseUrl = String(ov.baseUrl ?? ov.embeddingBaseUrl ?? stored.embeddingBaseUrl ?? '').trim()
    const model = String(ov.model ?? ov.embeddingModel ?? stored.embeddingModel ?? '').trim()
    const apiKey = typeof (ov.apiKey ?? ov.embeddingApiKey) === 'string' && String(ov.apiKey ?? ov.embeddingApiKey).trim()
      ? String(ov.apiKey ?? ov.embeddingApiKey).trim()
      : stored.embeddingApiKey

    resolveEmbeddingsEndpoint(baseUrl)
    if (!model) throw new Error('请先配置 Embedding 模型名称')

    const targets = resolveSyncTargets(packIds)
    const jobId = 'emb-' + Date.now().toString(36) + '-' + (++jobSeq)
    const job = {
      id: jobId,
      state: 'running',
      total: 0,
      done: 0,
      embedded: 0,
      skipped: 0,
      failed: 0,
      dim: 0,
      model,
      message: targets.length > 0 ? '准备同步 ' + targets.length + ' 个图库的语义向量…' : '没有可同步的图库',
      startedAt: nowFn(),
    }
    jobs.set(jobId, job)
    while (jobs.size > MAX_JOBS) {
      const oldest = jobs.keys().next().value
      if (oldest === undefined) break
      jobs.delete(oldest)
      jobPromises.delete(oldest)
    }

    const promise = (async () => {
      if (targets.length === 0) {
        job.state = 'done'
        job.message = '没有需要同步的图库'
        return jobSnapshot(job)
      }
      try {
        // 先估算总条数，让进度条从第 1 批起就准确显示分母
        const packCounts = targets.map((t) => {
          if (registry) {
            const snap = registry.getSnapshot(t.path, { id: t.id, includeSize: false })
            if (snap) return snap.rows.length
          }
          try {
            const db = new DatabaseSync(join(t.path, 'index.db'), { readOnly: true })
            try {
              const r = db.prepare('SELECT COUNT(*) AS n FROM memes').get()
              return Number(r && r.n) || 0
            } finally {
              try { db.close() } catch { /* 忽略 */ }
            }
          } catch {
            return 0
          }
        })
        job.total = packCounts.reduce((acc, n) => acc + n, 0)

        let accDone = 0
        let accEmbedded = 0
        let accSkipped = 0
        let accFailed = 0

        for (let i = 0; i < targets.length; i++) {
          const target = targets[i]
          const res = await syncPackEmbeddings(target.path, {
            baseUrl,
            apiKey,
            model,
            batchSize: opts && opts.batchSize,
            fetcher,
            onProgress: (p) => {
              job.done = accDone + p.done
              job.embedded = accEmbedded + p.embedded
              job.skipped = accSkipped + p.skipped
              job.failed = accFailed + p.failed
              if (p.dim > 0) job.dim = p.dim
              job.message = `正在同步 ${target.id || '图库'} (${job.done}/${Math.max(job.total, job.done)})`
            },
          })
          accDone += res.total
          accEmbedded += res.embedded
          accSkipped += res.skipped
          accFailed += res.failed
          job.done = accDone
          job.embedded = accEmbedded
          job.skipped = accSkipped
          job.failed = accFailed
          if (res.dim > 0) job.dim = res.dim
          packVecCache.delete(resolve(target.path))
        }

        if (job.total < job.done) job.total = job.done
        if (job.failed > 0 && job.embedded === 0 && job.skipped === 0) {
          job.state = 'error'
          job.message = `向量同步失败：${job.failed} 条均未能写入`
        } else if (job.failed > 0) {
          job.state = 'done-with-errors'
          job.message = `同步完成：新增/更新 ${job.embedded} 条，跳过 ${job.skipped} 条，失败 ${job.failed} 条`
        } else {
          job.state = 'done'
          job.message = `同步完成：新增/更新 ${job.embedded} 条，跳过未变更 ${job.skipped} 条`
        }
      } catch (error) {
        job.state = 'error'
        job.message = '向量同步失败: ' + (error instanceof Error ? error.message : String(error))
      }
      return jobSnapshot(job)
    })()

    jobPromises.set(jobId, promise)
    return jobSnapshot(job)
  }

  const getJobStatus = (jobId) => jobSnapshot(jobs.get(String(jobId || '').trim()))

  const waitForJob = (jobId) => jobPromises.get(String(jobId || '').trim()) || Promise.resolve(getJobStatus(jobId))

  /**
   * 对候选行执行 L4 余弦相似度排序。
   * 当功能关闭、配置不全、目标图库尚未生成向量或接口异常时，立即返回 `null`（0 阻塞回退 L1–L3）。
   *
   * @param {string} query
   * @param {Array<object>} rows
   * @param {{packsById?: Map<string, string | {path: string}> | Record<string, string | {path: string}>, minScore?: number, topK?: number}} [opts]
   * @returns {Promise<Array<{row: object, score: number}> | null>}
   */
  const semanticRank = async (query, rows, { packsById = null, minScore = 0.20, topK = 64 } = {}) => {
    if (!isEnabled()) return null
    const q = String(query || '').trim()
    if (!q || !Array.isArray(rows) || rows.length === 0) return null

    const cfg = getConfig()
    const vecMapsByPack = new Map()
    let hasAnyVectors = false

    for (const row of rows) {
      const packId = String((row && (row.packId || row.pack)) || '')
      if (vecMapsByPack.has(packId)) continue
      const root = resolvePackRoot(packId, packsById)
      if (!root) {
        vecMapsByPack.set(packId, null)
        continue
      }
      const vecs = getPackVectors(root, cfg.embeddingModel)
      if (vecs.size > 0) hasAnyVectors = true
      vecMapsByPack.set(packId, vecs)
    }

    // 所有参与图库都没有该模型的缓存向量：跳过网络请求，零延迟回退 L1–L3
    if (!hasAnyVectors) return null

    let queryVec
    try {
      queryVec = await getQueryVector(q, cfg)
    } catch {
      return null
    }
    if (!queryVec || queryVec.length === 0) return null

    const threshold = Number.isFinite(Number(minScore)) ? Number(minScore) : 0.20
    const capTopK = Math.max(1, Number(topK) || 64)
    const scored = []

    for (const row of rows) {
      if (!row || !row.path) continue
      const packId = String(row.packId || row.pack || '')
      const vecs = vecMapsByPack.get(packId)
      if (!vecs || vecs.size === 0) continue

      let vec = vecs.get(row.path)
      if (!vec && packId && typeof row.path === 'string' && row.path.startsWith(packId + '/')) {
        vec = vecs.get(row.path.slice(packId.length + 1))
      }
      if (!vec || vec.length !== queryVec.length) continue

      const score = cosineSimilarity(queryVec, vec)
      if (score >= threshold) {
        scored.push({ row, score })
      }
    }

    if (scored.length === 0) return null
    scored.sort((a, b) => b.score - a.score)
    const relFloor = Math.max(threshold, scored[0].score * 0.55)
    return scored.filter((item) => item.score >= relFloor).slice(0, capTopK)
  }

  return {
    isEnabled,
    getConfig,
    testConnection,
    startSyncJob,
    getJobStatus,
    waitForJob,
    semanticRank,
    clearQueryCache: () => { queryCache.clear() },
    invalidatePackCache: (packRoot) => {
      if (packRoot) packVecCache.delete(resolve(String(packRoot)))
      else packVecCache.clear()
    },
    get queryCacheSize() { return queryCache.size },
  }
}
