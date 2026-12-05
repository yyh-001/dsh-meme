/**
 * 插件设置持久化与归一化：mtimeMs + size 读缓存 + 原子写（tmp + renameSync）。
 */
import { mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import {
  DEFAULT_SEND_CHANCE,
  LAYOUT_MODES,
  QQ_SEND_DEFAULT_EDGE,
  QQ_SEND_EDGES,
  SEND_GEARS,
  SEND_MODES,
} from '../../shared/constants.js'
import { dshHome } from '../storage/paths.js'

export {
  DEFAULT_SEND_CHANCE,
  LAYOUT_MODES,
  QQ_SEND_DEFAULT_EDGE,
  QQ_SEND_EDGES,
  SEND_GEARS,
  SEND_MODES,
}

export function normalizeSendMode(value) {
  return SEND_MODES.includes(value) ? value : 'auto'
}

export function normalizeSendChance(value) {
  if (value == null || value === '') return DEFAULT_SEND_CHANCE
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n)) return DEFAULT_SEND_CHANCE
  return Math.max(0, Math.min(100, Math.round(n)))
}

export function normalizeLayoutMode(value) {
  return LAYOUT_MODES.includes(value) ? value : 'inline'
}

export function normalizeSendGear(value) {
  return SEND_GEARS.includes(value) ? value : 'auto'
}

export function normalizeQqSendEdge(value) {
  if (value === undefined || value === null || value === '') return QQ_SEND_DEFAULT_EDGE
  const n = Number(value)
  if (!Number.isFinite(n)) return QQ_SEND_DEFAULT_EDGE
  return Math.max(200, Math.min(450, Math.round(n)))
}

export const SUPPORTED_LOCALES = Object.freeze(['auto', 'zh', 'en'])

export function normalizeLocale(value) {
  const raw = typeof value === 'string' ? value.trim().toLowerCase() : ''
  if (raw === 'zh' || raw.startsWith('zh-')) return 'zh'
  if (raw === 'en' || raw.startsWith('en-')) return 'en'
  return 'auto'
}

/**
 * 归一化可选 L4 Embedding 的 OpenAI 兼容 Base URL：
 * 允许本机回环 / 局域网（Ollama / vLLM / LM Studio）与公网 HTTPS 端点，拒绝非 http(s) 协议。
 */
export function normalizeEmbeddingBaseUrl(value) {
  const raw = typeof value === 'string' ? value.trim() : ''
  if (!raw || raw.length > 500) return ''
  try {
    const parsed = new URL(raw)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return ''
    if (!parsed.host) return ''
    return raw.replace(/\/+$/, '')
  } catch {
    return ''
  }
}

/** 归一化可选 L4 Embedding 配置（默认关闭；密钥仅用于本地持久化与出站鉴权，不对外回显）。 */
export function normalizeEmbeddingSettings(settings = {}) {
  const obj = settings && typeof settings === 'object' ? settings : {}
  const enabledRaw = obj.embeddingEnabled !== undefined ? obj.embeddingEnabled : obj.enabled
  const baseUrlRaw = obj.embeddingBaseUrl !== undefined ? obj.embeddingBaseUrl : obj.baseUrl
  const apiKeyRaw = obj.embeddingApiKey !== undefined ? obj.embeddingApiKey : obj.apiKey
  const modelRaw = obj.embeddingModel !== undefined ? obj.embeddingModel : obj.model
  return {
    embeddingEnabled: enabledRaw === true,
    embeddingBaseUrl: normalizeEmbeddingBaseUrl(baseUrlRaw),
    embeddingApiKey: typeof apiKeyRaw === 'string' ? apiKeyRaw.trim().slice(0, 512) : '',
    embeddingModel: typeof modelRaw === 'string' ? modelRaw.trim().slice(0, 200) : '',
  }
}

/** 返回可安全暴露给前端/HTTP 负载的 Embedding 配置摘要（绝不包含明文 API Key）。 */
export function publicEmbeddingPayload(settings = {}) {
  const norm = normalizeEmbeddingSettings(settings)
  return {
    embeddingEnabled: norm.embeddingEnabled,
    embeddingBaseUrl: norm.embeddingBaseUrl,
    embeddingModel: norm.embeddingModel,
    embeddingHasApiKey: Boolean(norm.embeddingApiKey),
  }
}

/** 从设置对象解析当前生效的主动发图档位（兼容旧版 0-100% 概率字段）。 */
export function resolveSendGear(settings = {}) {
  if (typeof settings.sendGear === 'string') return normalizeSendGear(settings.sendGear)
  if (settings.sendChanceEnabled !== true) return 'auto'
  const legacy = normalizeSendChance(settings.sendChance)
  if (legacy <= 0) return 'off'
  if (legacy >= 100) return 'always'
  return 'auto'
}

let tmpSeq = 0

/**
 * 原子写入 JSON 文本：先写同目录临时文件，再 renameSync 覆盖目标文件。
 * 避免并发写入或进程异常退出导致设置文件截断损坏。
 */
function atomicWriteText(filePath, text) {
  const dir = dirname(filePath)
  mkdirSync(dir, { recursive: true })
  const tmp = filePath + '.tmp-' + process.pid + '-' + Date.now() + '-' + (++tmpSeq)
  writeFileSync(tmp, text, 'utf8')
  try {
    renameSync(tmp, filePath)
  } catch (err) {
    // Windows 下偶发短暂文件锁（杀毒/并发读）：退回一次重试，仍失败则清理临时文件
    try {
      renameSync(tmp, filePath)
    } catch {
      try { unlinkSync(tmp) } catch { /* 清理失败忽略 */ }
      throw err
    }
  }
}

/**
 * Windows NTFS 等文件系统 mtime 精度约 15.6ms（racy-stat 窗口）：
 * 文件在最近 100ms 内刚被改动时，即使外部同长度覆写也可能落在同一 mtime tick。
 * 窗口内读取原始字节比对，窗口外直接信任 (mtimeMs, size) 实现零读盘缓存。
 */
const RACY_STAT_WINDOW_MS = 100

/**
 * 基于 mtimeMs + size 缓存（带 racy-stat 保护）的设置读写器。
 * 构造参数支持固定路径字符串或动态函数（默认随 `dshHome()` 解析，方便测试切换 DSH_MEME_HOME）。
 */
export class SettingsStore {
  /**
   * @param {string | (() => string)} [filePathOrGetter]
   * @param {{racyWindowMs?: number, now?: () => number}} [options]
   */
  constructor(filePathOrGetter, options = {}) {
    this._resolvePath = typeof filePathOrGetter === 'function'
      ? filePathOrGetter
      : filePathOrGetter
        ? () => String(filePathOrGetter)
        : () => join(dshHome(), '.dsh', 'dsh-expression.json')
    this._racyWindowMs = typeof options.racyWindowMs === 'number'
      ? Math.max(0, options.racyWindowMs)
      : RACY_STAT_WINDOW_MS
    this._now = typeof options.now === 'function' ? options.now : () => Date.now()
    this._cache = null // { path, mtimeMs, size, rawText, data }
    this._readCount = 0 // 诊断/测试用：实际磁盘内容读取次数
    this._parseCount = 0 // 诊断/测试用：JSON.parse 次数
  }

  get filePath() {
    return resolve(this._resolvePath())
  }

  get diskReadCount() {
    return this._readCount
  }

  get parseCount() {
    return this._parseCount
  }

  invalidate() {
    this._cache = null
  }

  /**
   * 读取设置：
   * - 非 racy 窗口内命中 (mtimeMs, size) 缓存时零磁盘读取；
   * - racy 窗口内（<100ms，防 Windows NTFS 同 tick 同长度外部覆写）校验原始字节后再决定是否重解析；
   * - 返回 structuredClone 深拷贝，防止调用方误改缓存中的数组/对象字段（如 enabledPacks）。
   */
  read() {
    const file = this.filePath
    let st
    try {
      st = statSync(file)
    } catch {
      this._cache = null
      return {}
    }
    const statMatch = !!(
      this._cache &&
      this._cache.path === file &&
      this._cache.mtimeMs === st.mtimeMs &&
      this._cache.size === st.size
    )
    const isRacy = this._racyWindowMs > 0 && Math.abs(this._now() - st.mtimeMs) < this._racyWindowMs
    if (statMatch && !isRacy) {
      return structuredClone(this._cache.data)
    }
    try {
      const rawText = readFileSync(file, 'utf8')
      this._readCount++
      if (statMatch && rawText === this._cache.rawText) {
        return structuredClone(this._cache.data)
      }
      const parsed = JSON.parse(rawText)
      this._parseCount++
      const data = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
      this._cache = { path: file, mtimeMs: st.mtimeMs, size: st.size, rawText, data }
      return structuredClone(data)
    } catch {
      this._cache = null
      return {}
    }
  }

  /** 合并补丁并原子落盘，同时刷新内存缓存。 */
  write(patch) {
    const file = this.filePath
    const next = { ...this.read(), ...(patch && typeof patch === 'object' ? patch : {}) }
    return this._persist(file, next)
  }

  /** 完整替换设置对象并原子落盘。 */
  replace(nextSettings) {
    const file = this.filePath
    const next = nextSettings && typeof nextSettings === 'object' && !Array.isArray(nextSettings)
      ? structuredClone(nextSettings)
      : {}
    return this._persist(file, next)
  }

  _persist(file, next) {
    const text = JSON.stringify(next, null, 2)
    try {
      atomicWriteText(file, text)
      const st = statSync(file)
      this._cache = { path: file, mtimeMs: st.mtimeMs, size: st.size, rawText: text, data: structuredClone(next) }
    } catch {
      this._cache = null
    }
    return structuredClone(next)
  }
}
