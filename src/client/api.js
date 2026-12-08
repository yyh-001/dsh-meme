/**
 * 客户端 HTTP API、图库 revision 事件总线、排布模式与近期 caption 消歧状态。
 */
import { absAppPath } from './app-base.js'
import { foldCaption, looseCaption } from './decorator/matcher.js'
import { normalizeLocaleSetting } from '../shared/i18n.js'

export async function apiGet(params) {
  const qs = new URLSearchParams()
  if (params && params.tag) qs.set('tag', params.tag)
  if (params && params.q) qs.set('q', params.q)
  if (params && params.remoteDir) qs.set('remoteDir', '1')
  return (await fetch(absAppPath('/dsh-memes-api?' + qs.toString()))).json()
}

// 管理页和气泡装饰共享变更通知，避免发图面板已看到新库而气泡仍查旧索引（#39）。
export let memeLibraryRevision = 0
export const memeIndexListeners = new Set()

/** 悬浮面板上次拉到的全量数据；再次打开先拿它渲染，后台再刷新。 */
let pickerCache = null
export const getPickerCache = () => pickerCache
export const setPickerCache = (next) => { pickerCache = next }

/**
 * 近期发送/选中的 caption → URL 映射，用于跨包同 caption 撞车时在 Web 端精确落到刚选中的那张图。
 */
const RECENT_CAPTION_LIMIT = 64
const RECENT_CAPTION_TTL_MS = 2 * 60 * 1000
export const recentCaptionUrls = new Map()

export function recordRecentCaption(caption, url, ttlMs = RECENT_CAPTION_TTL_MS) {
  const raw = String(caption || '').trim()
  const target = String(url || '').trim()
  if (!raw || !target) return
  const now = Date.now()
  const expiresAt = ttlMs > 0 ? now + ttlMs : 0
  const forms = new Set([raw, foldCaption(raw), looseCaption(raw)])
  for (const form of forms) {
    if (!form) continue
    recentCaptionUrls.delete(form)
    recentCaptionUrls.set(form, { url: target, expiresAt })
  }
  while (recentCaptionUrls.size > RECENT_CAPTION_LIMIT) {
    const oldest = recentCaptionUrls.keys().next().value
    if (oldest === undefined) break
    recentCaptionUrls.delete(oldest)
  }
}

/** 合并服务端 `GET ?packId=all` 下发的 `recentCaptionUrls`（`{ [caption]: url }`）到本地消歧表。 */
export function syncRecentCaptionUrls(mapObj, toUrl) {
  if (!mapObj || typeof mapObj !== 'object') return
  for (const [caption, url] of Object.entries(mapObj)) {
    if (!caption || typeof url !== 'string' || !url) continue
    recordRecentCaption(caption, typeof toUrl === 'function' ? toUrl(url) : url)
  }
}

// 表情排布模式（issue #50 + 原地插入）：
// inline = 图与正文并排（默认）；stacked = 图独占一行在上；inplace = 按 [表情: ...] 位置原地插入。
let memeLayoutMode = 'inline'
export const memeLayoutListeners = new Set()

export const getMemeLayoutMode = () => memeLayoutMode

export function applyMemeLayout() {
  for (const fn of memeLayoutListeners) {
    try { fn(memeLayoutMode) } catch (e) { /* ignore */ }
  }
  if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return
  for (const img of document.querySelectorAll('img[data-meme-img]')) {
    const row = img.closest('[data-time-hover-root],[data-chat-flow-key]')
    if (!row) continue
    if (memeLayoutMode === 'stacked') row.setAttribute('data-meme-layout', 'stacked')
    else if (memeLayoutMode === 'inplace') row.setAttribute('data-meme-layout', 'inplace')
    else row.removeAttribute('data-meme-layout')
  }
}

export function setMemeLayoutMode(mode) {
  const next = mode === 'stacked' || mode === 'inplace' ? mode : 'inline'
  if (next === memeLayoutMode) return
  memeLayoutMode = next
  applyMemeLayout()
}

// 客户端共享界面语言偏好（auto | zh | en），管理面板与快捷选图器实时同步。
let memeLocaleSetting = 'auto'
const memeLocaleListeners = new Set()

export const getMemeLocale = () => memeLocaleSetting

export function setMemeLocale(locale) {
  const next = normalizeLocaleSetting(locale)
  if (next === memeLocaleSetting) return
  memeLocaleSetting = next
  for (const fn of memeLocaleListeners) {
    try { fn(next) } catch (e) { /* ignore */ }
  }
}

export function subscribeMemeLocale(fn) {
  if (typeof fn !== 'function') return () => {}
  memeLocaleListeners.add(fn)
  return () => memeLocaleListeners.delete(fn)
}

const completedRemoteJobs = new Set()
const memeMutationOps = new Set([
  'importMemePack', 'createMemePack', 'deleteMemePack', 'setPack', 'setMemeRoot',
  'setPacksDir', 'setPackEnabled', 'upload', 'update', 'delete', 'deleteTag', 'scanPack',
  'fixPackHealth',
])

export function invalidateMemeLibrary() {
  memeLibraryRevision++
  pickerCache = null
  recentCaptionUrls.clear()
  for (const listener of memeIndexListeners) listener()
}

export async function apiPost(payload) {
  const res = await (await fetch(absAppPath('/dsh-memes-api'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })).json()
  if (res && res.ok) {
    const finished = res.state === 'done' || res.state === 'done-with-errors'
    const jobId = res.id || payload.jobId
    if (payload.op === 'remoteJobStatus' && finished && !completedRemoteJobs.has(jobId)) {
      completedRemoteJobs.add(jobId)
      invalidateMemeLibrary()
    } else if (memeMutationOps.has(payload.op) || (payload.op === 'updateRemotePack' && !res.state)) {
      invalidateMemeLibrary()
    }
  }
  return res
}
