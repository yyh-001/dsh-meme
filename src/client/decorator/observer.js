/**
 * 聊天气泡 `[表情: 描述]` 增量装饰器与侧栏图标自愈（issue #22 / #26 / #41 / #50 / #58 / #75）。
 *
 * React 兼容核心约束：
 * - 流式渲染期间（`[data-streaming="true"]`）跳过装饰，待属性摘除后再增量补扫；
 * - 绝不对真实 DOM 调用 `parent.replaceChild(frag, node)` 拆离 React 持有的原始 `TextNode`：
 *   - 纯表情节点原封不动保留 `node`，仅提图并隐藏空容器；
 *   - 混合文本/降级节点保留原 `node` 在 `parent` 中，原地改写 `node.nodeValue = prefix`，
 *     并在其后 `insertBefore` 兄弟 `[data-meme-hidden]` / `[data-meme-tail]`；
 *   - 当 React 后续通过 `commitTextUpdate` 改写原 `node.nodeValue` 时自动清理旧兄弟节点并重装饰；
 * - 隐藏空容器前检查非文本可见媒体/结构元素，防止误隐图片、SVG、代码块等；
 * - 未命中索引时带 4s 冷却静默刷新一次索引，自愈刚 `learn_meme` 入库的新表情。
 */
import { absAppPath, absMemeUrl } from '../app-base.js'
import {
  memeIndexListeners,
  memeLayoutListeners,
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
const MISS_REFRESH_COOLDOWN = 4000
const MISSED_NODES_CAP = 100

const SCAN_MIN_GAP = 300
const SCAN_MAX_WAIT = 1200
const MEME_NODE_TEXT = 3
const MEME_NODE_ELEMENT = 1
const MEME_PENDING_LIMIT = 2000

const VISIBLE_NON_TEXT_TAGS = new Set([
  'IMG',
  'SVG',
  'VIDEO',
  'AUDIO',
  'CANVAS',
  'IFRAME',
  'TABLE',
  'HR',
  'PRE',
  'CODE',
  'BUTTON',
  'INPUT',
  'TEXTAREA',
])

const SMILE_SVG_PATH = 'M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8zm3.5-9c.83 0 1.5-.67 1.5-1.5S16.33 8 15.5 8 14 8.67 14 9.5s.67 1.5 1.5 1.5zm-7 0c.83 0 1.5-.67 1.5-1.5S9.33 8 8.5 8 7 8.67 7 9.5 7.67 11 8.5 11zm3.5 6.5c2.33 0 4.31-1.46 5.11-3.5H6.89c2.04 2.78 3.5 5.11 3.5z'

const ghostFor = (raw) => {
  const ghost = document.createElement('span')
  ghost.setAttribute('data-meme-hidden', '1')
  ghost.style.cssText = 'display:none'
  ghost.textContent = raw
  return ghost
}

const tailSpanFor = (text) => {
  const span = document.createElement('span')
  span.setAttribute('data-meme-tail', '1')
  span.textContent = text
  return span
}

const nextSiblingOf = (node) => {
  if (!node) return null
  if ('nextSibling' in node) return node.nextSibling
  const parent = node.parentElement
  const kids = parent && parent.childNodes
  if (!kids) return null
  const idx = Array.prototype.indexOf.call(kids, node)
  return idx >= 0 && idx + 1 < kids.length ? kids[idx + 1] : null
}

const isElementHidden = (el) => {
  if (!el || el.nodeType !== MEME_NODE_ELEMENT) return false
  if (el.dataset && (el.dataset.memeHidden || el.dataset.memeEmpty)) return true
  if (el.style && el.style.display === 'none') return true
  return false
}

/**
 * 判断元素子树内是否仍存在可见内容（普通可见文本，或非表情装饰图的媒体/结构元素）。
 * 使用子树遍历而不依赖 `:not(...)` 选择器，兼顾浏览器性能与轻量 DOM 环境。
 */
const hasVisibleContent = (el, pureNodeByParent, excludeNode = null) => {
  if (!el || !el.childNodes) return false
  const pureEntry = el.dataset && el.dataset.memePure === '1' && pureNodeByParent
    ? pureNodeByParent.get(el)
    : null
  for (const child of el.childNodes) {
    if (child === excludeNode) continue
    if (child.nodeType === MEME_NODE_TEXT) {
      if (pureEntry && child === pureEntry.node && (child.nodeValue || '') === pureEntry.rawText) {
        continue
      }
      if ((child.nodeValue || '').trim()) return true
      continue
    }
    if (child.nodeType !== MEME_NODE_ELEMENT) continue
    if (isElementHidden(child)) continue
    if (child.dataset && child.dataset.memeImg) continue
    if (VISIBLE_NON_TEXT_TAGS.has(child.tagName)) return true
    if (hasVisibleContent(child, pureNodeByParent, excludeNode)) return true
  }
  return false
}

const stripMatches = (text, matches) => {
  let out = ''
  let last = 0
  for (const hit of matches) {
    if (hit.index > last) out += text.slice(last, hit.index)
    last = hit.index + hit[0].length
  }
  if (last < text.length) out += text.slice(last)
  return out
}

const createMemeImgElement = (src, hit) => {
  const img = document.createElement('img')
  img.src = src
  img.alt = hit[0].slice(0, 60)
  img.title = hit[0].slice(0, 60)
  img.dataset.memeImg = foldCaption(hit[1])
  img.style.cssText = 'max-width:180px;max-height:180px;border-radius:12px;display:block;margin:8px 0'
  img.loading = 'lazy'
  img.decoding = 'async'
  return img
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
  let lastMissRefreshAt = 0
  let disposed = false

  // 纯表情不改 node 模式：parentElement -> { node, rawText, imgs }
  const pureNodeByParent = new WeakMap()
  // 混合文本 / 降级不摘离 node 模式：TextNode -> { parent, expectedValue, originalText, generated, hasMiss }
  const decoratedNodeMeta = new WeakMap()
  // 表情图挂载元信息：HTMLImageElement -> { row, parent, ghost, isPure }，用于 inplace / inline / stacked 实时切换重排
  const imgPlacementMeta = new WeakMap()
  const placedImgs = new Set()
  // 记录曾发生未命中降级的原始 TextNode，方便静默刷新索引后自动补图
  const missedNodes = new Set()

  const findMemeUrl = (desc) => matchDesc(desc, memeIndex, memeSearch, recentCaptionUrls)

  const hasOwnedMemeImg = (el) => Boolean(
    el && typeof el.querySelector === 'function' && el.querySelector('img[data-meme-img]')
  )

  const unhideStale = (start) => {
    for (let el = start; el; el = el.parentElement) {
      if (el.dataset && el.dataset.memeEmpty && (hasVisibleContent(el, pureNodeByParent) || hasOwnedMemeImg(el))) {
        delete el.dataset.memeEmpty
        el.style.display = ''
      }
      if (el.matches && el.matches('[data-time-hover-root],[data-chat-flow-key]')) return
    }
  }

  const resetDecoratedNode = (node, restoreOriginal = false) => {
    if (!node) return
    const parent = node.parentElement
    const meta = decoratedNodeMeta.get(node)
    if (meta) {
      const targetParent = meta.parent || parent
      for (const gen of meta.generated) {
        if (gen && gen.parentElement) {
          gen.parentElement.removeChild(gen)
        }
        placedImgs.delete(gen)
        imgPlacementMeta.delete(gen)
      }
      if (restoreOriginal && (node.nodeValue || '') === meta.expectedValue) {
        node.nodeValue = meta.originalText
      }
      decoratedNodeMeta.delete(node)
      if (targetParent && targetParent.dataset) {
        delete targetParent.dataset.memeDecorated
        unhideStale(targetParent)
      }
    }
    if (parent && parent.dataset && parent.dataset.memePure === '1') {
      const pure = pureNodeByParent.get(parent)
      if (!pure || pure.node === node) {
        if (pure && Array.isArray(pure.imgs)) {
          for (const img of pure.imgs) {
            if (img && img.parentElement) img.parentElement.removeChild(img)
            placedImgs.delete(img)
            imgPlacementMeta.delete(img)
          }
        }
        pureNodeByParent.delete(parent)
        delete parent.dataset.memePure
        delete parent.dataset.memeDecorated
        if (parent.dataset.memeEmpty) {
          delete parent.dataset.memeEmpty
          parent.style.display = ''
        }
        unhideStale(parent.parentElement)
      }
    }
    missedNodes.delete(node)
  }

  const setMemeIndex = (rows) => {
    memeIndex = buildMemeIndex(rows, (row) => absMemeUrl(row.url, row.path))
    memeSearch = buildMemeSearch(rows, (row) => absMemeUrl(row.url, row.path))
    memeIndexAttempts = 0
    memeIndexRetryAfter = 0
    if (missedNodes.size > 0) {
      for (const node of [...missedNodes]) {
        if (node && node.isConnected) resetDecoratedNode(node, true)
        else missedNodes.delete(node)
      }
    }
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
    memeLayoutListeners.delete(relayoutAllPlacedImgs)
    placedImgs.clear()
    missedNodes.clear()
    if (memeIndexController) memeIndexController.abort()
  }, 'dsh-expression-entry: meme index')

  const memeTextAcceptable = (node) => {
    const parent = node.parentElement
    if (!parent) return false
    const flowEl = parent.closest('[data-chat-flow],[data-chat-flow-key]')
    if (!flowEl) return false
    if (parent.closest('[data-streaming="true"]')) return false
    if (parent.closest('input,textarea,[contenteditable="true"],[data-variant="think"],[data-variant="others"],pre,code')) {
      return false
    }
    if (parent.closest('[data-meme-hidden],[data-meme-tail]')) return false
    if (parent.dataset && parent.dataset.memeDecorated) return false
    if (parent.closest('[data-chat-flow-kind="turn-process"]')) return false
    if (flowEl.getAttribute('data-chat-group-key') !== null) return false
    return MEME_TEXT_TEST.test(node.nodeValue || '')
  }

  const cleanupMemeMarkers = (scope) => {
    const root = scope && scope.nodeType === 1 ? scope : null
    const list = []
    if (root) {
      if (root.dataset && (root.dataset.memeDecorated || root.dataset.memeEmpty || root.dataset.memePure)) list.push(root)
      if (typeof root.querySelectorAll === 'function') {
        for (const el of root.querySelectorAll('[data-meme-decorated],[data-meme-empty],[data-meme-pure]')) list.push(el)
      }
    } else if (typeof document !== 'undefined' && typeof document.querySelectorAll === 'function') {
      for (const el of document.querySelectorAll('[data-meme-decorated],[data-meme-empty],[data-meme-pure]')) list.push(el)
    }
    const revived = []
    for (const el of list) {
      if (el.dataset.memePure === '1') {
        const entry = pureNodeByParent.get(el)
        const intact = Boolean(entry && entry.node && entry.node.parentElement === el && (entry.node.nodeValue || '') === entry.rawText)
        if (!intact) {
          pureNodeByParent.delete(el)
          delete el.dataset.memePure
          if (el.dataset.memeDecorated) revived.push(el)
          delete el.dataset.memeDecorated
        }
      } else if (!el.querySelector('img[data-meme-img],[data-meme-hidden]')) {
        if (el.dataset.memeDecorated) revived.push(el)
        delete el.dataset.memeDecorated
      }
      if (el.dataset.memeEmpty && (hasVisibleContent(el, pureNodeByParent) || hasOwnedMemeImg(el))) {
        delete el.dataset.memeEmpty
        el.style.display = ''
      }
    }
    return revived
  }

  const findRowTopAnchor = (row) => {
    let anchor = row.querySelector('[data-slot="conversation.chat.node"]')
    while (anchor && anchor.parentElement && anchor.parentElement !== row) anchor = anchor.parentElement
    if (!anchor || anchor === row) anchor = row.firstChild
    return anchor
  }

  const hideEmptyAncestors = (parent, row) => {
    let el = parent
    while (el && el !== row) {
      if (!hasVisibleContent(el, pureNodeByParent) && !hasOwnedMemeImg(el)) {
        el.style.display = 'none'
        el.dataset.memeEmpty = '1'
      }
      el = el.parentElement
    }
  }

  const findPureEmptyRoot = (parent, row) => {
    let emptyRoot = null
    let el = parent
    while (el && el !== row) {
      if (!hasVisibleContent(el, pureNodeByParent)) {
        emptyRoot = el
        el = el.parentElement
      } else {
        break
      }
    }
    return emptyRoot
  }

  const setAutoMarginLeft = (img, enable) => {
    if (enable) img.style.marginLeft = 'auto'
    else if (img.style.marginLeft) img.style.marginLeft = ''
  }

  const mountImgsAndHideEmpty = (parent, row, entries, modeOverride) => {
    if (!entries || entries.length === 0) return
    const normalized = entries.map((item) => (
      item && item.img
        ? item
        : { img: item, ghost: null, isPure: true }
    ))
    for (const entry of normalized) {
      imgPlacementMeta.set(entry.img, {
        row,
        parent,
        ghost: entry.ghost || null,
        isPure: Boolean(entry.isPure),
      })
      placedImgs.add(entry.img)
    }
    if (!row) return

    const mode = modeOverride || getMemeLayoutMode()
    const kind = row.getAttribute('data-chat-flow-kind')
    const isUserSide = kind === 'user' || kind === 'steering'

    if (mode === 'inplace') {
      row.setAttribute('data-meme-layout', 'inplace')
      for (const { img, ghost, isPure } of normalized) {
        if (!isPure && ghost && ghost.parentElement === parent) {
          setAutoMarginLeft(img, false)
          parent.insertBefore(img, ghost)
          continue
        }
        const emptyRoot = findPureEmptyRoot(parent, row)
        if (emptyRoot && emptyRoot.parentElement) {
          const mountHost = emptyRoot.parentElement
          // 若同一空气泡内先前已挂了原地纯表情图（如连续两段纯表情无文字），一并提到 emptyRoot 外侧避免随气泡一起被隐藏
          if (typeof emptyRoot.querySelectorAll === 'function') {
            for (const existing of [...emptyRoot.querySelectorAll('img[data-meme-img]')]) {
              if (existing === img) continue
              setAutoMarginLeft(existing, isUserSide && mountHost === row)
              mountHost.insertBefore(existing, emptyRoot)
            }
          }
          setAutoMarginLeft(img, isUserSide && mountHost === row)
          mountHost.insertBefore(img, emptyRoot)
          emptyRoot.style.display = 'none'
          emptyRoot.dataset.memeEmpty = '1'
          unhideStale(mountHost)
        } else if (parent && parent.parentElement) {
          setAutoMarginLeft(img, isUserSide && parent.parentElement === row)
          parent.parentElement.insertBefore(img, parent)
          unhideStale(parent.parentElement)
        }
      }
      unhideStale(parent)
      hideEmptyAncestors(parent, row)
      return
    }

    // inline / stacked：提至行首，按模式翻 data-meme-layout
    for (const { img } of normalized) setAutoMarginLeft(img, isUserSide)
    const anchor = findRowTopAnchor(row)
    for (const { img } of normalized) row.insertBefore(img, anchor)
    if (mode === 'stacked') row.setAttribute('data-meme-layout', 'stacked')
    else row.removeAttribute('data-meme-layout')
    hideEmptyAncestors(parent, row)
  }

  const relayoutAllPlacedImgs = (mode) => {
    const groups = new Map()
    const parentsToReset = new Set()
    for (const img of [...placedImgs]) {
      if (!img || !img.isConnected) {
        placedImgs.delete(img)
        imgPlacementMeta.delete(img)
        continue
      }
      const meta = imgPlacementMeta.get(img)
      if (!meta || !meta.row || !meta.parent || !meta.parent.isConnected) continue
      parentsToReset.add(meta.parent)
      let bucket = groups.get(meta.parent)
      if (!bucket) {
        bucket = { parent: meta.parent, row: meta.row, entries: [] }
        groups.set(meta.parent, bucket)
      }
      bucket.entries.push({ img, ghost: meta.ghost, isPure: meta.isPure })
    }
    // 切换前先释放旧的空容器隐藏态，避免切回 inplace 时祖先仍被旧模式锁隐藏
    for (const p of parentsToReset) {
      let el = p
      while (el) {
        if (el.dataset && el.dataset.memeEmpty) {
          delete el.dataset.memeEmpty
          el.style.display = ''
        }
        if (el.matches && el.matches('[data-time-hover-root],[data-chat-flow-key]')) break
        el = el.parentElement
      }
    }
    for (const { parent, row, entries } of groups.values()) {
      mountImgsAndHideEmpty(parent, row, entries, mode)
    }
  }

  memeLayoutListeners.add(relayoutAllPlacedImgs)

  const decorateMemeNodes = (nodes, forceDedupe) => {
    let decoratedAny = false
    let hadUnresolvedMiss = false
    const affectedRows = new Set()

    for (const node of nodes) {
      const parent = node.parentElement
      if (!parent || parent.dataset.memeDecorated) continue
      if (parent.closest && parent.closest('[data-streaming="true"]')) continue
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

      const resolvedHits = matches.map((hit) => ({
        hit,
        src: hit[2] || findMemeUrl(hit[1]),
      }))
      const allMatched = resolvedHits.every((r) => Boolean(r.src))
      const hasLookupMiss = resolvedHits.some((r) => !r.hit[2] && !r.src)
      const row = parent.closest('[data-time-hover-root],[data-chat-flow-key]')
      if (row) affectedRows.add(row)
      else affectedRows.add(parent)

      // 兼容极简手写测试 stub（无 insertBefore，仅有 replaceChild）
      if (typeof parent.insertBefore !== 'function' && typeof parent.replaceChild === 'function') {
        parent.dataset.memeDecorated = '1'
        decoratedAny = true
        const frag = document.createDocumentFragment()
        const imgs = []
        let last = 0
        for (const { hit, src } of resolvedHits) {
          if (hit.index > last) frag.appendChild(document.createTextNode(text.slice(last, hit.index)))
          if (src) {
            const img = createMemeImgElement(src, hit)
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
        mountImgsAndHideEmpty(parent, row, imgs)
        continue
      }

      // 情况 A：纯表情文本节点（除本节点外无其它可见内容，且全命中，且位于 row 内子节点）
      // 完全不修改、不替换原始 TextNode，避免任何 React reconciliation 风险。
      const nonMemeText = stripMatches(text, matches)
      const isPureMemeNode = allMatched
        && !nonMemeText.trim()
        && row
        && parent !== row
        && !hasVisibleContent(parent, pureNodeByParent, node)

      if (isPureMemeNode) {
        parent.dataset.memeDecorated = '1'
        parent.dataset.memePure = '1'
        const imgs = resolvedHits.map(({ hit, src }) => createMemeImgElement(src, hit))
        pureNodeByParent.set(parent, { node, rawText: text, imgs })
        decoratedAny = true
        mountImgsAndHideEmpty(
          parent,
          row,
          imgs.map((img) => ({ img, ghost: null, isPure: true })),
        )
        continue
      }

      // 情况 B：混合文本 / 降级 / parent === row — 同样绝不拆离原始 TextNode！
      parent.dataset.memeDecorated = '1'
      decoratedAny = true
      const prefix = text.slice(0, matches[0].index)
      const generated = []
      const imgEntries = []
      const meta = {
        parent,
        expectedValue: prefix,
        originalText: text,
        generated,
        hasMiss: hasLookupMiss,
      }
      decoratedNodeMeta.set(node, meta)
      if (node.nodeValue !== prefix) node.nodeValue = prefix

      const insertAnchor = nextSiblingOf(node)
      const insertSibling = (el) => {
        parent.insertBefore(el, insertAnchor)
        generated.push(el)
      }

      for (let i = 0; i < resolvedHits.length; i++) {
        const { hit, src } = resolvedHits[i]
        if (src) {
          const img = createMemeImgElement(src, hit)
          const ghost = ghostFor(hit[0])
          if (!row) insertSibling(img)
          else generated.push(img)
          insertSibling(ghost)
          imgEntries.push({ img, ghost, isPure: false })
        } else {
          const at = hit[0].indexOf(']') - hit[1].length
          insertSibling(ghostFor(hit[0].slice(0, at)))
          insertSibling(tailSpanFor(hit[1]))
          insertSibling(ghostFor(hit[0].slice(at + hit[1].length)))
        }
        const segStart = hit.index + hit[0].length
        const segEnd = i + 1 < resolvedHits.length ? resolvedHits[i + 1].hit.index : text.length
        if (segEnd > segStart) {
          insertSibling(tailSpanFor(text.slice(segStart, segEnd)))
        }
      }

      if (hasLookupMiss) {
        hadUnresolvedMiss = true
        if (missedNodes.size >= MISSED_NODES_CAP) {
          const first = missedNodes.values().next().value
          if (first) missedNodes.delete(first)
        }
        missedNodes.add(node)
      }

      mountImgsAndHideEmpty(parent, row, imgEntries)
    }

    if (forceDedupe) dedupeMemeImages(null)
    else if (decoratedAny) dedupeMemeImages(affectedRows)

    if (hadUnresolvedMiss && memeIndex && !memeIndexLoading) {
      const now = Date.now()
      if (now - lastMissRefreshAt >= MISS_REFRESH_COOLDOWN) {
        lastMissRefreshAt = now
        refreshMemeIndex()
      }
    }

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

  const decorateMemeIncremental = (records) => {
    const candidates = []
    for (const record of records) {
      if (record.type === 'attributes') {
        const target = record.target
        if (target && target.nodeType === MEME_NODE_ELEMENT && target.getAttribute('data-streaming') !== 'true') {
          collectMemeTextNodes(target, candidates)
          unhideStale(target)
        }
        continue
      }
      if (record.type === 'characterData') {
        const target = record.target
        if (target && target.nodeType === MEME_NODE_TEXT) {
          const meta = decoratedNodeMeta.get(target)
          if (meta) {
            // 忽略本装饰器自己设 prefix 产生的 characterData 回声
            if ((target.nodeValue || '') === meta.expectedValue) continue
            resetDecoratedNode(target, false)
          } else {
            const p = target.parentElement
            const pure = p && p.dataset && p.dataset.memePure === '1' ? pureNodeByParent.get(p) : null
            if (pure && pure.node === target) {
              if ((target.nodeValue || '') === pure.rawText) continue
              resetDecoratedNode(target, false)
            }
          }
          collectMemeTextNodes(target, candidates)
          unhideStale(target.parentElement || target)
        }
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
        const ours = typeof removed.matches === 'function'
          && removed.matches('img[data-meme-img],[data-meme-hidden],[data-meme-tail]')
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
      if (
        record.type === 'characterData'
        || record.type === 'attributes'
        || (record.addedNodes && record.addedNodes.length)
        || (record.removedNodes && record.removedNodes.length)
      ) {
        pendingRecords.push(record)
        relevant++
      }
    }
    if (relevant > 0) scheduleScan()
  })

  observer.observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['data-streaming'],
  })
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
