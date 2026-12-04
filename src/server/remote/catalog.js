/**
 * 远程图库目录服务：分层竞速（tier0 实时层 → tier1 jsDelivr 兜底层）、
 * 60s 内存缓存 + 磁盘缓存 `dsh-meme-catalog-cache.json`、优先镜像链路复用与 GitHub 下载量汇总。
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import {
  DEFAULT_REMOTE_DIR_URLS,
  REMOTE_DIR_PRESETS,
  REMOTE_DIR_PRESET_LABELS,
  directoryGroupsFor,
  mirrorProviderPrefix,
  remoteMirrors,
} from '../../shared/mirrors.js'
import { dshHome } from '../storage/paths.js'
import { safeFetch } from './ssrf.js'

const REMOTE_DIR_ATTEMPT_TIMEOUT = 6000
const DIR_TOTAL_BUDGET = 12000
const DIR_MEMORY_TTL_MS = 60_000
const DOWNLOAD_CACHE_TTL_MS = 30 * 60 * 1000

/** 从 GitHub releases 按图库 id 汇总下载量（tag 形如 `<id>-v1.2.0`）。 */
export function parseDownloadCounts(releases) {
  const out = {}
  for (const r of (Array.isArray(releases) ? releases : [])) {
    const tag = String((r && r.tag_name) || '')
    const id = tag.replace(/-v[\d.]+$/i, '').trim()
    if (!id || id === tag) continue
    let sum = 0
    for (const a of (Array.isArray(r && r.assets) ? r.assets : [])) {
      sum += Number(a && a.download_count) || 0
    }
    out[id] = (out[id] || 0) + sum
  }
  return out
}

/** 展示用目录源名称。 */
export function dirSourceLabel(setting) {
  const key = String(setting || '').trim().toLowerCase()
  if (!key || key === 'auto') return REMOTE_DIR_PRESET_LABELS.auto
  if (REMOTE_DIR_PRESETS.includes(key)) return REMOTE_DIR_PRESET_LABELS[key]
  return '自定义源:' + String(setting)
}

/** 压缩 fetch 异常为简短可读消息（截断 120 字）。 */
export function shortFetchError(error) {
  const cause = error && error.cause
  const text = cause
    ? (cause.code || cause.message)
    : (error instanceof Error ? error.message : String(error))
  return String(text || '未知错误').slice(0, 120)
}

const withCacheBust = (u) => u + (u.includes('?') ? '&' : '?') + 't=' + Date.now()

/** 解析目录 JSON：支持裸数组与 `{ packs: [] }`，过滤无下载地址条目。 */
async function readDirectoryPayload(res) {
  const raw = await res.json()
  const list = Array.isArray(raw) ? raw : (Array.isArray(raw && raw.packs) ? raw.packs : null)
  if (!list) throw new Error('目录不是数组或 { packs: [] }')
  return list.filter((e) => e && (e.manifestUrl || e.archiveUrl))
}

/**
 * 创建远程目录服务实例。
 *
 * SSRF 说明：默认使用 `safeFetch` 拦截私网/本机地址；本地 HTTP fixture 测试或自建内网目录
 * 可通过 `allowPrivateHosts: true`、`config.allowPrivateRemote: true`、
 * `allowedHosts` 或 `process.env.DSH_MEME_ALLOW_PRIVATE_REMOTE = '1'` 显式放行。
 */
export function createCatalogService({
  settingsStore,
  config = {},
  fetcher,
  allowPrivateHosts,
  allowedHosts,
  catalogCachePath,
} = {}) {
  const cacheFileOf = () => catalogCachePath || join(dshHome(), '.dsh', 'dsh-meme-catalog-cache.json')
  const ssrfAllowPrivate = () => (allowPrivateHosts !== undefined
    ? allowPrivateHosts
    : (config && config.allowPrivateRemote === true ? true : undefined))

  const doFetch = typeof fetcher === 'function'
    ? fetcher
    : (url, init) => safeFetch(url, {
        allowPrivateHosts: ssrfAllowPrivate(),
        allowedHosts,
        ...init,
      })

  let remoteDirCache = null // { at, data, source }
  let downloadCache = { at: 0, data: {}, key: '' }
  let remoteDirMeta = { source: '', cached: false, error: '' }
  let preferredMirrorPrefix = ''

  const remoteDirSetting = () => {
    const value = settingsStore ? settingsStore.read().remoteDirUrl : ''
    return typeof value === 'string' ? value.trim() : ''
  }

  const normalizedDirSetting = () => {
    const raw = remoteDirSetting()
    if (!raw || raw.toLowerCase() === 'auto') return ''
    const key = raw.toLowerCase()
    return REMOTE_DIR_PRESETS.includes(key) ? key : raw
  }

  const fallbackDirUrls = () => {
    const value = config && config.remoteDirUrl
    if (Array.isArray(value) || typeof value === 'string') return [].concat(value)
    return DEFAULT_REMOTE_DIR_URLS
  }

  const directoryGroups = () => directoryGroupsFor(normalizedDirSetting(), fallbackDirUrls())

  const remoteDirUrlList = () => {
    const out = []
    for (const group of directoryGroups()) {
      for (const u of [...group.tier0, ...group.tier1]) {
        if (!out.includes(u)) out.push(u)
      }
    }
    return out
  }

  const readCatalogCache = () => {
    try {
      const raw = readFileSync(cacheFileOf(), 'utf8')
      if (raw.length > 4 * 1024 * 1024) return null
      const parsed = JSON.parse(raw)
      if (!parsed || !Array.isArray(parsed.entries) || parsed.entries.length === 0 || !parsed.url) return null
      return parsed
    } catch {
      return null
    }
  }

  const writeCatalogCache = (source, entries, sourceUrl) => {
    try {
      const file = cacheFileOf()
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, JSON.stringify({ at: Date.now(), url: source, sourceUrl, entries }))
    } catch { /* 缓存写不进去不影响功能 */ }
  }

  /** 同一层候选并发竞速：谁先返回合法目录用谁，其余请求中止。 */
  const raceDirectoryUrls = async (cands, perAttemptTimeout = REMOTE_DIR_ATTEMPT_TIMEOUT) => {
    const errors = []
    if (!Array.isArray(cands) || cands.length === 0) return { ok: false, errors }
    const ctrl = new AbortController()
    const timeoutMs = Math.max(1000, perAttemptTimeout)
    const result = await Promise.any(cands.map(async (u) => {
      try {
        const res = await doFetch(withCacheBust(u), {
          signal: AbortSignal.any([ctrl.signal, AbortSignal.timeout(timeoutMs)]),
        })
        if (!res.ok) throw new Error('HTTP ' + res.status)
        return { ok: true, entries: await readDirectoryPayload(res), source: u }
      } catch (error) {
        errors.push(u + ' → ' + shortFetchError(error))
        throw error
      }
    })).catch(() => null)
    ctrl.abort()
    return result || { ok: false, errors }
  }

  /** 资产下载候选顺序：最近拉通目录的镜像链路排第一，其余按 `remoteMirrors` 顺序。 */
  const assetMirrors = (url) => {
    const list = remoteMirrors(url)
    if (!preferredMirrorPrefix || list.length < 2) return list
    const hit = list.find((u) => u.startsWith(preferredMirrorPrefix))
    if (!hit) return list
    return [hit, ...list.filter((u) => u !== hit)]
  }

  const fetchRemoteDirectory = async () => {
    if (remoteDirCache && Date.now() - remoteDirCache.at < DIR_MEMORY_TTL_MS) {
      remoteDirMeta = { source: remoteDirCache.source, cached: false, error: '' }
      return remoteDirCache.data
    }
    const groups = directoryGroups()
    const errors = []
    const startedAt = Date.now()
    for (const group of groups) {
      if (Date.now() - startedAt > DIR_TOTAL_BUDGET) break
      for (const tier of [group.tier0, group.tier1]) {
        const remaining = DIR_TOTAL_BUDGET - (Date.now() - startedAt)
        if (remaining <= 0) break
        const r = await raceDirectoryUrls(tier, Math.min(REMOTE_DIR_ATTEMPT_TIMEOUT, remaining))
        if (r.ok) {
          const data = { entries: r.entries, source: r.source, cached: false }
          remoteDirCache = { at: Date.now(), data, source: r.source }
          preferredMirrorPrefix = mirrorProviderPrefix(r.source) || preferredMirrorPrefix
          writeCatalogCache(r.source, r.entries, group.key)
          remoteDirMeta = { source: r.source, cached: false, error: '' }
          return data
        }
        errors.push(...r.errors)
      }
    }
    const cached = readCatalogCache()
    if (cached && groups.some((g) => g.key === (cached.sourceUrl || cached.url))) {
      remoteDirMeta = { source: cached.url, cached: true, error: errors[0] || '' }
      return { entries: cached.entries, source: cached.url, cached: true }
    }
    remoteDirMeta = { source: '', cached: false, error: errors[0] || '目录源全部不可用' }
    return null
  }

  /** 从 GitHub releases 拉取下载量（30 分钟内存缓存）。 */
  const fetchDownloadCounts = async (entries) => {
    const repos = new Set()
    for (const e of (entries || [])) {
      const m = /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/releases\/download\//.exec(String((e && e.archiveUrl) || ''))
      if (m) repos.add(m[1] + '/' + m[2])
    }
    const key = [...repos].sort().join(',')
    if (!key) return {}
    if (downloadCache.key === key && Date.now() - downloadCache.at < DOWNLOAD_CACHE_TTL_MS) {
      return downloadCache.data
    }
    const merged = {}
    for (const repo of repos) {
      try {
        const res = await doFetch('https://api.github.com/repos/' + repo + '/releases?per_page=100', {
          headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'dsh-meme' },
          signal: AbortSignal.timeout(8000),
        })
        if (!res.ok) continue
        Object.assign(merged, parseDownloadCounts(await res.json()))
      } catch { /* 拉不到就少显示一个数字 */ }
    }
    downloadCache = { at: Date.now(), data: merged, key }
    return merged
  }

  const clearCache = () => {
    remoteDirCache = null
    remoteDirMeta = { source: '', cached: false, error: '' }
    preferredMirrorPrefix = ''
  }

  const getCachedEntry = (packId) => {
    const id = String(packId || '').trim()
    if (!id) return null
    const list = (remoteDirCache && remoteDirCache.data && remoteDirCache.data.entries) ||
      (readCatalogCache() && readCatalogCache().entries) || []
    return list.find((e) => e && e.id === id) || null
  }

  return {
    remoteDirSetting,
    normalizedDirSetting,
    directoryGroups,
    remoteDirUrlList,
    raceDirectoryUrls,
    assetMirrors,
    fetchRemoteDirectory,
    fetchDownloadCounts,
    clearCache,
    getCachedEntry,
    getMeta: () => ({ ...remoteDirMeta }),
    getPreferredMirrorPrefix: () => preferredMirrorPrefix,
    setPreferredMirrorPrefix: (p) => { preferredMirrorPrefix = String(p || '') },
  }
}
