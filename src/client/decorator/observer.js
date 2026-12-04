/**
 * 聊天气泡 `[表情: 描述]` 增量装饰器与侧栏图标自愈（issue #22 / #26 / #41 / #50 / #58 / #75）。
 */
import { absAppPath, absMemeUrl } from '../app-base.js'
import {
  memeIndexListeners,
  getMemeLayoutMode,
  setMemeLayoutMode,
  recentCaptionUrls,
  syncRecentCaptionUrls,
} from '../api.js'
import { foldCaption, buildMemeIndex, buildMemeSearch, matchDesc } from './matcher.js'

// 冒号兼容全角（issue #75）；acceptNode 必须使用不带 g 的 MEME_TEXT_TEST，避免 lastIndex 污染。
const MEME_TEXT_RE = /\[表情\s*[:：]\s*([^\]]+)\](?:\((https?:\/\/[^\s)]+)\))?/g
const MEME_TEXT_TEST = /\[表情\s*[:：]\s*([^\]]+)\](?:\((https?:\/\/[^\s)]+)\))?/

const MEME_INDEX_TIMEOUT = 15000
const MEME_INDEX_RETRY_BASE = 2000
const MEME_INDEX_RETRY_MAX = 30000

const SCAN_MIN_GAP = 300
const SCAN_MAX_WAIT = 1200
const MEME_NODE_TEXT = 3
const MEME_NODE_ELEMENT = 1
const MEME_PENDING_LIMIT = 2000

const SMILE_SVG_PATH = 'M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8zm3.5-9c.83 0 1.5-.67 1.5-1.5S16.33 8 15.5 8 14 8.67 14 9.5s.67 1.5 1.5 1.5zm-7 0c.83 0 1.5-.67 1.5-1.5S9.33 8 8.5 8 7 8.67 7 9.5 7.67 11 8.5 11zm3.5 6.5c2.33 0 4.31-1.46 5.11-3.5H6.89c.8 2.04 2.78 3.5 5.11 3.5z'

const ghostFor = (raw) => {
  const ghost = document.createElement('span')
  ghost.setAttribute('data-meme-hidden', '1')
  ghost.style.cssText = 'display:none'
  ghost.textContent = raw
  return ghost
}

const textWithoutGhosts = (el) => {
  let out = ''
  for (const child of el.childNodes) {
    if (child.nodeType === 3) { out += child.nodeValue || ''; continue }
    if (child.nodeType !== 1) continue
    if (child.dataset && child.dataset.memeHidden) continue
    out += textWithoutGhosts(child)
  }
  return out
}

/**
 * 按「消息行 + 描述」幂等去重：
 * - 增量扫描传入 `affectedRows` 时仅扫描受影响行，避免每次增量装饰都全文档 `querySelectorAll`；
 * - 全量扫描传入 `null`/`undefined` 时扫描整个文档。
 */
export function dedupeMemeImages(affectedRows) {
  if (affectedRows) {
    for (const row of affectedRows) {
      if (!row || typeof row.querySelectorAll !== 'function') continue
      const seen = new Set()
      for (const img of row.querySelectorAll('img[data-meme-img]')) {
        const caption = img.getAttribute('data-meme-img') || ''
        if (seen.has(caption)) { img.remove(); continue }
        seen.add(caption)
      }
    }
    return
  }
  if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return
  const seenByRow = new Map()
  for (const img of document.querySelectorAll('img[data-meme-img]')) {
    const row = img.closest('[data-time-hover-root],[data-chat-flow-key]') || img.parentElement
    if (!row) continue
    let seen = seenByRow.get(row)
    if (!seen) seenByRow.set(row, seen = new Set())
    const caption = img.getAttribute('data-meme-img') || ''
    if (seen.has(caption)) { img.remove(); continue }
    seen.add(caption)
  }
}

/** 设置侧边栏「表情包」行的齿轮图标替换成笑脸（含重渲染自愈，issue #26）。 */
export function decorateNavIcon() {
  const nav = document.querySelector('[role="dialog"] nav')
  if (!nav) return
  for (const btn of nav.querySelectorAll('button[data-meme-nav="1"]')) {
    if (!btn.querySelector('svg[data-meme-nav-icon]')) delete btn.dataset.memeNav
  }
  for (const btn of nav.querySelectorAll('button')) {
    if (btn.dataset.memeNav) continue
    if (!btn.textContent || !btn.textContent.includes('表情包')) continue
    const icon = btn.firstElementChild
    if (!icon || icon.tagName === 'IMG') { btn.dataset.memeNav = 'skip'; continue }
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    svg.setAttribute('viewBox', '0 0 24 24')
    svg.setAttribute('data-meme-nav-icon', '1')
    svg.style.cssText = 'width:16px;height:16px;flex:none'
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
    path.setAttribute('d', SMILE_SVG_PATH)
    path.setAttribute('fill', 'currentColor')
    svg.appendChild(path)
    icon.replaceWith(svg)
    btn.dataset.memeNav = '1'
  }
}

/**
 * 安装聊天气泡装饰器与增量 MutationObserver，并通过 ctx.effect 注册卸载清理器。
 */
export function installMemeDecorator(ctx) {
  let memeIndex = null
  let memeSearch = []
  let memeIndexLoading = false
  let memeIndexRetryAfter = 0
  let memeIndexAttempts = 0
  let memeIndexWarned = false
  let memeIndexGeneration = 0
  let memeIndexController = null
  let disposed = false

  const findMemeUrl = (desc) => matchDesc(desc, memeIndex, memeSearch, recentCaptionUrls)

  const setMemeIndex = (rows) => {
    memeIndex = buildMemeIndex(rows, (row) => absMemeUrl(row.url, row.path))
    memeSearch = buildMemeSearch(rows, (row) => absMemeUrl(row.url, row.path))
    memeIndexAttempts = 0
    memeIndexRetryAfter = 0
    decorateMemeText()
  }

  const loadMemeIndex = () => {
    if (disposed || memeIndex || memeIndexLoading) return
    if (Date.now() < memeIndexRetryAfter) return
    memeIndexLoading = true
    memeIndexAttempts++
    const controller = typeof AbortController === 'function' ? new AbortController() : null
    memeIndexController = controller
    const generation = memeIndexGeneration
    const timeoutTimer = controller ? setTimeout(() => controller.abort(), MEME_INDEX_TIMEOUT) : 0
    fetch(absAppPath('/dsh-memes-api?packId=all'), controller ? { signal: controller.signal } : undefined)
      .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json() })
      .then((res) => {
        if (disposed || generation !== memeIndexGeneration) return
        if (!res || !res.ok || !Array.isArray(res.memes)) throw new Error('无效的表情索引响应')
        if (typeof res.layoutMode === 'string') setMemeLayoutMode(res.layoutMode)
        if (res.recentCaptionUrls && typeof res.recentCaptionUrls === 'object') {
          syncRecentCaptionUrls(res.recentCaptionUrls, (u) => absMemeUrl(u))
        }
        setMemeIndex(res.memes)
      })
      .catch((error) => {
        if (disposed || generation !== memeIndexGeneration) return
        const backoff = Math.min(MEME_INDEX_RETRY_MAX, MEME_INDEX_RETRY_BASE * Math.pow(2, Math.max(0, memeIndexAttempts - 1)))
        memeIndexRetryAfter = Date.now() + backoff
        if (!memeIndexWarned) {
          memeIndexWarned = true
          console.warn('[dsh-expression] 表情索引加载失败,' + Math.round(backoff / 1000) + 's 后自动重试:', error && error.message ? error.message : error)
        }
      })
      .finally(() => {
        if (timeoutTimer) clearTimeout(timeoutTimer)
        if (generation === memeIndexGeneration) {
          memeIndexLoading = false
          memeIndexController = null
        }
      })
  }

  const refreshMemeIndex = (rows, layoutMode) => {
    if (disposed) return
    if (typeof layoutMode === 'string' && layoutMode) setMemeLayoutMode(layoutMode)
    memeIndexGeneration++
    if (memeIndexController) memeIndexController.abort()
    memeIndexController = null
    memeIndexLoading = false
    memeIndex = null
    memeSearch = []
    memeIndexAttempts = 0
    memeIndexRetryAfter = 0
    if (Array.isArray(rows)) setMemeIndex(rows)
    else loadMemeIndex()
  }

  memeIndexListeners.add(refreshMemeIndex)
  ctx.effect(() => () => {
    disposed = true
    memeIndexGeneration++
    memeIndexListeners.delete(refreshMemeIndex)
    if (memeIndexController) memeIndexController.abort()
  }, 'dsh-expression-entry: meme index')

  const memeTextAcceptable = (node) => {
    const parent = node.parentElement
    if (!parent) return false
    const flowEl = parent.closest('[data-chat-flow],[data-chat-flow-key]')
    if (!flowEl) return false
    if (parent.closest('input,textarea,[contenteditable="true"],[data-variant="think"],[data-variant="others"],pre,code')) {
      return false
    }
    if (parent.closest('[data-meme-hidden]')) return false
    if (parent.dataset && parent.dataset.memeDecorated) return false
    if (parent.closest('[data-chat-flow-kind="turn-process"]')) return false
    if (flowEl.getAttribute('data-chat-group-key') !== null) return false
    return MEME_TEXT_TEST.test(node.nodeValue || '')
  }

  const cleanupMemeMarkers = (scope) => {
    const root = scope && scope.nodeType === 1 ? scope : null
    const list = []
    if (root) {
      if (root.dataset && (root.dataset.memeDecorated || root.dataset.memeEmpty)) list.push(root)
      if (typeof root.querySelectorAll === 'function') {
        for (const el of root.querySelectorAll('[data-meme-decorated],[data-meme-empty]')) list.push(el)
      }
    } else if (typeof document !== 'undefined' && typeof document.querySelectorAll === 'function') {
      for (const el of document.querySelectorAll('[data-meme-decorated],[data-meme-empty]')) list.push(el)
    }
    const revived = []
    for (const el of list) {
      if (!el.querySelector('img[data-meme-img],[data-meme-hidden]')) {
        if (el.dataset.memeDecorated) revived.push(el)
        delete el.dataset.memeDecorated
      }
      if (el.dataset.memeEmpty && textWithoutGhosts(el).trim()) {
        delete el.dataset.memeEmpty
        el.style.display = ''
      }
    }
    return revived
  }

  const decorateMemeNodes = (nodes, forceDedupe) => {
    let decoratedAny = false
    const affectedRows = new Set()
    for (const node of nodes) {
      const parent = node.parentElement
      if (!parent || parent.dataset.memeDecorated) continue
      const text = node.nodeValue || ''
      MEME_TEXT_RE.lastIndex = 0
      const matches = []
      let m
      while ((m = MEME_TEXT_RE.exec(text))) matches.push(m)
      if (matches.length === 0) continue
      const needsLookup = matches.some((hit) => !hit[2])
      if (needsLookup && !memeIndex) {
        loadMemeIndex()
        continue
      }
      parent.dataset.memeDecorated = '1'
      decoratedAny = true
      const frag = document.createDocumentFragment()
      const imgs = []
      let last = 0
      for (const hit of matches) {
        if (hit.index > last) frag.appendChild(document.createTextNode(text.slice(last, hit.index)))
        const src = hit[2] || findMemeUrl(hit[1])
        if (src) {
          const img = document.createElement('img')
          img.src = src
          img.alt = hit[0].slice(0, 60)
          img.title = hit[0].slice(0, 60)
          img.dataset.memeImg = foldCaption(hit[1])
          img.style.cssText = 'max-width:180px;max-height:180px;border-radius:10px;display:block;margin:8px 0'
          img.loading = 'lazy'
          img.decoding = 'async'
          frag.appendChild(img)
          frag.appendChild(ghostFor(hit[0]))
          imgs.push(img)
        } else {
          const at = hit[0].indexOf(']') - hit[1].length
          frag.appendChild(ghostFor(hit[0].slice(0, at)))
          frag.appendChild(document.createTextNode(hit[1]))
          frag.appendChild(ghostFor(hit[0].slice(at + hit[1].length)))
        }
        last = hit.index + hit[0].length
      }
      if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)))
      parent.replaceChild(frag, node)
      const row = parent.closest('[data-time-hover-root],[data-chat-flow-key]')
      if (row) affectedRows.add(row)
      else affectedRows.add(parent)
      if (row && imgs.length > 0) {
        const kind = row.getAttribute('data-chat-flow-kind')
        if (kind === 'user' || kind === 'steering') {
          for (const img of imgs) img.style.marginLeft = 'auto'
        }
        let anchor = row.querySelector('[data-slot="conversation.chat.node"]')
        while (anchor && anchor.parentElement && anchor.parentElement !== row) anchor = anchor.parentElement
        if (!anchor || anchor === row) anchor = row.firstChild
        for (const img of imgs) row.insertBefore(img, anchor)
        if (getMemeLayoutMode() === 'stacked') row.setAttribute('data-meme-layout', 'stacked')
        let el = parent
        while (el && el !== row) {
          if (!textWithoutGhosts(el).trim()) {
            el.style.display = 'none'
            el.dataset.memeEmpty = '1'
          }
          el = el.parentElement
        }
      }
    }
    if (forceDedupe) dedupeMemeImages(null)
    else if (decoratedAny) dedupeMemeImages(affectedRows)
    return decoratedAny
  }

  const decorateMemeText = () => {
    cleanupMemeMarkers(null)
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        return memeTextAcceptable(node) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT
      },
    })
    const nodes = []
    let n
    while ((n = walker.nextNode())) nodes.push(n)
    decorateMemeNodes(nodes, true)
  }

  let scanTimer = 0
  let scanDeadline = 0
  let scanning = false
  let pendingRecords = []
  let forceFullScan = true
  let lastScanAt = 0

  const collectMemeTextNodes = (node, out) => {
    if (!node) return
    if (node.nodeType === MEME_NODE_TEXT) { out.push(node); return }
    if (node.nodeType !== MEME_NODE_ELEMENT) return
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT)
    let n
    while ((n = walker.nextNode())) out.push(n)
  }

  const unhideStale = (start) => {
    for (let el = start; el; el = el.parentElement) {
      if (el.dataset && el.dataset.memeEmpty && textWithoutGhosts(el).trim()) {
        delete el.dataset.memeEmpty
        el.style.display = ''
      }
      if (el.matches && el.matches('[data-time-hover-root],[data-chat-flow-key]')) return
    }
  }

  const decorateMemeIncremental = (records) => {
    const candidates = []
    for (const record of records) {
      if (record.type === 'characterData') {
        collectMemeTextNodes(record.target, candidates)
        unhideStale(record.target.parentElement || record.target)
        continue
      }
      if (record.type !== 'childList') continue
      const target = record.target
      if (target && target.nodeType === MEME_NODE_ELEMENT && record.removedNodes.length > 0) {
        for (const el of cleanupMemeMarkers(target)) collectMemeTextNodes(el, candidates)
      }
      for (const added of record.addedNodes) {
        collectMemeTextNodes(added, candidates)
        unhideStale(added.nodeType === MEME_NODE_ELEMENT ? added : added.parentElement)
      }
      for (const removed of record.removedNodes) {
        if (removed.nodeType !== MEME_NODE_ELEMENT) continue
        const ours = typeof removed.matches === 'function' && removed.matches('img[data-meme-img],[data-meme-hidden]')
        if (!ours) return false
      }
    }
    const nodes = []
    for (const node of candidates) {
      if (!node.isConnected) continue
      if (!memeTextAcceptable(node)) continue
      nodes.push(node)
    }
    if (nodes.length > 0) decorateMemeNodes(nodes, false)
    return true
  }

  const runScan = () => {
    if (scanning) return
    scanning = true
    try {
      const records = pendingRecords
      pendingRecords = []
      let handled = false
      if (!forceFullScan && records.length > 0 && records.length <= MEME_PENDING_LIMIT) {
        handled = decorateMemeIncremental(records)
      }
      if (!handled) decorateMemeText()
      forceFullScan = false
      decorateNavIcon()
    } catch (error) {
      forceFullScan = true
      console.warn('[dsh-expression] 表情装饰失败:', error && error.message ? error.message : error)
    } finally {
      scanning = false
    }
  }

  const scheduleScan = () => {
    if (scanTimer !== 0) return
    const now = Date.now()
    if (scanDeadline === 0) scanDeadline = now + SCAN_MAX_WAIT
    const due = lastScanAt === 0 ? now : lastScanAt + SCAN_MIN_GAP
    const wait = Math.max(0, Math.min(due, scanDeadline) - now)
    scanTimer = setTimeout(() => {
      scanTimer = 0
      scanDeadline = 0
      lastScanAt = Date.now()
      runScan()
    }, wait)
  }

  const observer = new MutationObserver((records) => {
    let relevant = 0
    for (const record of records) {
      if (record.type === 'characterData' || record.addedNodes.length || record.removedNodes.length) {
        pendingRecords.push(record)
        relevant++
      }
    }
    if (relevant > 0) scheduleScan()
  })

  observer.observe(document.body, { childList: true, subtree: true, characterData: true })
  runScan()

  ctx.effect(() => () => {
    observer.disconnect()
    clearTimeout(scanTimer)
    scanTimer = 0
    scanDeadline = 0
    pendingRecords = []
    lastScanAt = 0
    forceFullScan = true
  }, 'dsh-expression-entry: meme text observer')
}
