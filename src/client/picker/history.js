/**
 * 快捷发图面板本地历史与状态记忆：
 * - `dsh-meme:recent`: 最近发送/选中的表情 LRU（最多 24 条）
 * - `dsh-meme:pinned`: 收藏的表情集合（Set）
 * - `dsh-meme:picker-tab`: 上次打开悬浮窗选中的标签页（`all` / `recent` / `pinned`）
 *
 * 所有 localStorage 读写均包裹 try/catch，并在无 localStorage 或受限测试环境下
 * 无缝退化为内存缓存，保证浏览器与 node --test 行为一致。
 */

export const RECENT_STORAGE_KEY = 'dsh-meme:recent'
export const PINNED_STORAGE_KEY = 'dsh-meme:pinned'
export const PICKER_TAB_STORAGE_KEY = 'dsh-meme:picker-tab'
export const PICKER_TABS = ['all', 'recent', 'pinned']
export const RECENT_MAX = 24

let cachedStorage = null
let memRecent = null
let memPinned = null
let memPickerTab = null

function getStorage() {
  try {
    if (typeof localStorage !== 'undefined' && localStorage
      && typeof localStorage.getItem === 'function'
      && typeof localStorage.setItem === 'function') {
      return localStorage
    }
  } catch (e) { /* 隐私模式或安全沙箱下访问 localStorage 可能抛异常 */ }
  return null
}

function syncStorageRef() {
  const storage = getStorage()
  if (storage !== cachedStorage) {
    cachedStorage = storage
    memRecent = null
    memPinned = null
    memPickerTab = null
  }
  return storage
}

export function normalizePickerTab(tab) {
  return tab === 'recent' || tab === 'pinned' ? tab : 'all'
}

export function memeHistoryKey(memeOrKey) {
  if (typeof memeOrKey === 'string') return memeOrKey.trim()
  if (!memeOrKey || typeof memeOrKey !== 'object') return ''
  return String(memeOrKey.url || memeOrKey.path || '').trim()
}

function readListFromStorage(storage, storageKey, limit) {
  if (!storage) return []
  try {
    const raw = storage.getItem(storageKey)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    const out = []
    const seen = new Set()
    for (const item of parsed) {
      const key = typeof item === 'string' ? item.trim() : ''
      if (!key || seen.has(key)) continue
      seen.add(key)
      out.push(key)
      if (limit && out.length >= limit) break
    }
    return out
  } catch (e) {
    return []
  }
}

function writeListToStorage(storage, storageKey, list) {
  if (!storage) return
  try {
    storage.setItem(storageKey, JSON.stringify(list))
  } catch (e) { /* QuotaExceeded / 只读存储静默降级 */ }
}

function ensureRecent() {
  const storage = syncStorageRef()
  if (memRecent === null) {
    memRecent = readListFromStorage(storage, RECENT_STORAGE_KEY, RECENT_MAX)
  }
  return { storage, list: memRecent }
}

function ensurePinned() {
  const storage = syncStorageRef()
  if (memPinned === null) {
    memPinned = new Set(readListFromStorage(storage, PINNED_STORAGE_KEY, 0))
  }
  return { storage, set: memPinned }
}

export function getRecentKeys() {
  return ensureRecent().list.slice()
}

export function recordRecentMeme(memeOrKey) {
  const key = memeHistoryKey(memeOrKey)
  const { storage, list } = ensureRecent()
  if (!key) return list.slice()
  const next = [key, ...list.filter((k) => k !== key)].slice(0, RECENT_MAX)
  memRecent = next
  writeListToStorage(storage, RECENT_STORAGE_KEY, next)
  return next.slice()
}

export function getPinnedKeys() {
  return [...ensurePinned().set]
}

export function isPinnedMeme(memeOrKey) {
  const key = memeHistoryKey(memeOrKey)
  if (!key) return false
  return ensurePinned().set.has(key)
}

export function togglePinnedMeme(memeOrKey) {
  const key = memeHistoryKey(memeOrKey)
  if (!key) return false
  const { storage, set } = ensurePinned()
  let pinned
  if (set.has(key)) {
    set.delete(key)
    pinned = false
  } else {
    set.add(key)
    pinned = true
  }
  writeListToStorage(storage, PINNED_STORAGE_KEY, [...set])
  return pinned
}

export function getPickerTab() {
  const storage = syncStorageRef()
  if (memPickerTab === null) {
    let stored = ''
    if (storage) {
      try {
        stored = String(storage.getItem(PICKER_TAB_STORAGE_KEY) || '')
      } catch (e) { /* 静默降级 */ }
    }
    memPickerTab = normalizePickerTab(stored)
  }
  return memPickerTab
}

export function setPickerTab(tab) {
  const storage = syncStorageRef()
  const next = normalizePickerTab(tab)
  memPickerTab = next
  if (storage) {
    try {
      storage.setItem(PICKER_TAB_STORAGE_KEY, next)
    } catch (e) { /* QuotaExceeded / 只读存储静默降级 */ }
  }
  return next
}

export function clearHistoryCache() {
  memRecent = null
  memPinned = null
  memPickerTab = null
  cachedStorage = null
}
