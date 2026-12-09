/**
 * 快捷发图面板筛选、高度自适应、顶栏二分探测、悬浮预览反解定位与布局控制器
 * （issue #30 / #33 / #55 / #70 / #77）。
 */
import { tagZh } from '../../shared/constants.js'
import { TAG_EN } from '../../shared/i18n.js'

export const PICKER_MAX_CELLS = 240
export const PICKER_TOP_GAP = 12
export const PICKER_MAX_VH = 0.46
export const PICKER_MIN_CAP = 320
export const ANIM_END_FALLBACK_MS = 260
export const DATA_WAIT_FALLBACK_MS = 900

/** 从图片 url 反推图库 id（/dsh-memes/<packId>/...）。 */
export function packOfUrl(url) {
  const u = String(url || '')
  const at = u.indexOf('/dsh-memes/')
  if (at < 0) return ''
  const rest = u.slice(at + '/dsh-memes/'.length)
  const cut = rest.indexOf('/')
  return cut > 0 ? rest.slice(0, cut) : ''
}

/** 图库多选的范围：空数组 = 不筛（全部图库）。 */
export function pickerPackScope(memes, selPacks) {
  const rows = Array.isArray(memes) ? memes : []
  if (!selPacks || selPacks.length === 0) return rows
  return rows.filter((m) => selPacks.includes(packOfUrl(m.url)))
}

/** 情绪 chip 的可选项与计数：只列当前图库范围内真实存在的情绪，按数量降序、同数按 tag 名稳定排序。 */
export function pickerTagCounts(memes, selPacks) {
  const counts = new Map()
  for (const m of pickerPackScope(memes, selPacks)) {
    const tag = String(m.tag || '').trim()
    if (!tag) continue
    counts.set(tag, (counts.get(tag) || 0) + 1)
  }
  return [...counts]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => (b.count - a.count) || (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0))
}

/** 结果 = 文字搜索 ∩ 所选图库 ∩ 所选情绪。搜索按空格分词全命中。 */
export function pickerFilter(memes, selPacks, selTags, query) {
  let rows = pickerPackScope(memes, selPacks)
  if (selTags && selTags.length) rows = rows.filter((m) => selTags.includes(String(m.tag || '').trim()))
  const tokens = String(query || '').toLowerCase().split(/\s+/).filter(Boolean)
  if (tokens.length) {
    rows = rows.filter((m) => {
      const tag = String(m.tag || '')
      const hay = (tag + ' ' + tagZh(tag) + ' ' + (TAG_EN[tag] || '') + ' ' + (m.caption || '') + ' ' + (m.keywords || '') + ' ' + (m.file_name || '')).toLowerCase()
      return tokens.every((t) => hay.includes(t))
    })
  }
  return rows
}

/** 网格键盘导航下一个目标索引（纯函数，不越界；不支持的按键返回 -1）。 */
export function nextGridIndex(currentIndex, key, total, columns = 5) {
  const n = Math.floor(Number(total) || 0)
  if (n <= 0) return -1
  const cols = Math.max(1, Math.floor(Number(columns) || 5))
  const cur = Number.isInteger(currentIndex) && currentIndex >= 0 && currentIndex < n ? currentIndex : -1
  switch (key) {
    case 'Home':
      return 0
    case 'End':
      return n - 1
    case 'ArrowRight':
      return cur < 0 ? 0 : Math.min(n - 1, cur + 1)
    case 'ArrowLeft':
      return cur < 0 ? 0 : Math.max(0, cur - 1)
    case 'ArrowDown': {
      if (cur < 0) return 0
      const nextRowStart = (Math.floor(cur / cols) + 1) * cols
      if (nextRowStart >= n) return cur
      return Math.min(n - 1, cur + cols)
    }
    case 'ArrowUp':
      if (cur < 0) return 0
      return cur >= cols ? cur - cols : cur
    default:
      return -1
  }
}

/** 根据网格容器实测几何推算真实列数，量不到时回落 5 列。 */
export function computeGridColumns(gridEl, fallback = 5) {
  const def = Math.max(1, Math.floor(Number(fallback) || 5))
  if (!gridEl) return def
  try {
    const kids = gridEl.children
    if (kids && kids.length >= 2 && typeof kids[0].getBoundingClientRect === 'function') {
      const firstTop = kids[0].getBoundingClientRect().top
      if (Number.isFinite(firstTop)) {
        let count = 1
        while (count < kids.length) {
          const r = kids[count].getBoundingClientRect()
          if (!Number.isFinite(r.top) || Math.abs(r.top - firstTop) > 4) break
          count++
        }
        if (count >= 1 && (count < kids.length || !gridEl.clientWidth)) {
          // 若全部子项都在同一行且容器宽度更大，继续用容器宽度推算更准确；否则直接返回首行实测列数
          if (count < kids.length) return count
        }
      }
    }
    const width = Number(gridEl.clientWidth) || (typeof gridEl.getBoundingClientRect === 'function' ? Number(gridEl.getBoundingClientRect().width) : 0)
    if (width > 0) {
      // .mp-cell 76px + gap 8px, padding 2px * 2
      return Math.max(1, Math.floor((width - 4 + 8) / (76 + 8)))
    }
  } catch (e) { /* fallback */ }
  return def
}

/** 面板高度：自然高度 / 可用高度 / 视口上限三者取小，兜底最小高度。 */
export function fitPanelHeight(natural, available, floor = 180, cap = Infinity) {
  const min = Number(floor) > 0 ? Number(floor) : 180
  const nat = Math.ceil(Number(natural) || 0)
  const room = Math.floor(Number(available) || 0)
  const top = Number(cap) > 0 ? Math.floor(Number(cap)) : Infinity
  return Math.max(min, Math.min(nat || min, room || min, top))
}

/** 面板的自然高度 = 当前外框高度 + 网格隐藏溢出高度（不修改样式，防止 scrollTop 被夹到 0，issue #33）。 */
export function naturalPanelHeight(panel) {
  const outer = Math.ceil(Number(panel.getBoundingClientRect().height) || 0)
  const grid = panel.querySelector('.mp-grid')
  if (!grid) return outer
  const hidden = Number(grid.scrollHeight) - Number(grid.clientHeight)
  return outer + (hidden > 0 ? Math.ceil(hidden) : 0)
}

/** 面板高度上限：短窗口放宽到够三行（PICKER_MIN_CAP），高窗口保持 46vh（issue #70）。 */
export function pickerHeightCap(viewportHeight, available) {
  const vh = Math.max(0, Number(viewportHeight) || 0)
  if (!vh) return 0
  const room = Math.max(0, Number(available) || 0)
  return Math.max(Math.floor(vh * PICKER_MAX_VH), Math.min(room, PICKER_MIN_CAP))
}

/** measureTopLimit 临时把面板撑到的高度（按最终上限封顶，issue #70）。 */
export function topProbeHeight(bottom, viewportHeight) {
  const b = Math.max(0, Number(bottom) || 0)
  const cap = pickerHeightCap(viewportHeight, b - 16)
  return Math.max(0, Math.min(b - 16, cap))
}

/** 顶栏下沿缓存失效键：只看竖向几何，侧栏宽度变化不作废缓存（issue #70）。 */
export function fitResizeKey(viewportHeight, hostHeight) {
  const vh = Math.max(0, Math.round(Number(viewportHeight) || 0))
  const hh = Math.max(0, Math.round(Number(hostHeight) || 0))
  return vh + 'x' + hh
}

/** 面板可见起点二分探测：找第一个命中面板内部的 y（issue #33 后续）。 */
export function panelVisibleTop(top, bottom, probe) {
  const from = Math.ceil(Number(top) || 0)
  const to = Math.floor(Number(bottom) || 0)
  if (to <= from) return to
  if (probe(from)) return from
  if (!probe(to - 1)) return to
  let lo = from
  let hi = to - 1
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2)
    if (probe(mid)) hi = mid
    else lo = mid + 1
  }
  return lo
}

/** 悬浮预览位置：默认右侧 10px，放不下翻左侧，垂直按实测高度钳制（issue #30）。 */
export function previewPosition(cell, size, viewport) {
  const w = Number(size && size.width) || 176
  const hh = Number(size && size.height) || 184
  const vw = Number(viewport && viewport.width) || 0
  const vh = Number(viewport && viewport.height) || 0
  let left = cell.right + 10
  if (vw && left + w > vw - 8) left = cell.left - 10 - w
  if (left < 8) left = 8
  let top = cell.top - 2
  const maxTop = Math.max(8, vh - hh - 8)
  if (top > maxTop) top = maxTop
  if (top < 8) top = 8
  return { left: Math.round(left), top: Math.round(top) }
}

/** 把悬浮预览按实测坐标反解对准目标视口坐标（抗祖先 transform/zoom 失真，issue #55）。 */
export function alignPreviewElement(el, target, rounds) {
  const px = (v) => { const x = parseFloat(v); return Number.isFinite(x) ? x : 0 }
  const measure = () => el.getBoundingClientRect()
  const put = (x, y) => { el.style.left = x + 'px'; el.style.top = y + 'px' }
  const tx = Number(target && target.left) || 0
  const ty = Number(target && target.top) || 0
  let x = px(el.style.left)
  let y = px(el.style.top)
  let rect = measure()
  if (!((Number(rect.right) || 0) - (Number(rect.left) || 0) > 0)
    && !((Number(rect.bottom) || 0) - (Number(rect.top) || 0) > 0)) {
    return { left: x, top: y, rect }
  }
  const closeEnough = () => Math.abs(tx - rect.left) < 0.5 && Math.abs(ty - rect.top) < 0.5
  if (closeEnough()) return { left: x, top: y, rect }
  const PROBE = 32
  put(x + PROBE, y + PROBE)
  const probed = measure()
  const kx = (probed.left - rect.left) / PROBE
  const ky = (probed.top - rect.top) / PROBE
  if (!(Math.abs(kx) > 0.05) || !(Math.abs(ky) > 0.05)) {
    put(x, y)
    return { left: x, top: y, rect: measure() }
  }
  x += PROBE
  y += PROBE
  rect = probed
  const n = Number(rounds) > 0 ? Math.floor(Number(rounds)) : 2
  for (let k = 0; k < n && !closeEnough(); k++) {
    x += (tx - rect.left) / kx
    y += (ty - rect.top) / ky
    put(x, y)
    rect = measure()
  }
  return { left: x, top: y, rect }
}

/** 悬停期间格子的实时矩形（issue #70）。 */
export function liveCellRect(hover) {
  if (!hover) return null
  if (hover.cellEl) {
    try {
      return hover.cellEl.isConnected === false ? null : hover.cellEl.getBoundingClientRect()
    } catch (e) { return hover.cellRect || null }
  }
  return hover.cellRect || null
}

/** 指针是否仍停留在「当前格子 ∪ 预览框」内（4px 容差）。 */
export function inKeepZone(zones, x, y, slack = 4) {
  for (const z of zones || []) {
    if (!z || z.right <= z.left || z.bottom <= z.top) continue
    if (x >= z.left - slack && x <= z.right + slack && y >= z.top - slack && y <= z.bottom + slack) return true
  }
  return false
}

/** 表情格唯一 key（同一张图被两个图库收录时按出现次序补后缀）。 */
export function uniqueKeys(rows) {
  const seen = new Map()
  return rows.map((m) => {
    const base = String((m && (m.url || m.path)) || '')
    const n = (seen.get(base) || 0) + 1
    seen.set(base, n)
    return base + '#' + n
  })
}

/**
 * 面板几何适配与进入动画状态机控制器（issue #77 行为核心）。
 *
 * 独立于 React 渲染便于直接做确定性单元测试：
 * - `measureTopLimit`: 测量期间临时 `panel.style.pointerEvents = 'auto'`，finally 必然还原 `prevPE` 与 `prevMax`；
 * - `onClose` / `onAnimationEnd` / 260ms 兜底 / 900ms 数据兜底全部清空 `topLimit` 缓存并重测。
 */
export function createPickerLayoutController({
  getPanel,
  getViewportHeight,
  isOpen,
  isEntering,
  setEntering,
  onAfterFit,
  elementFromPoint,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
}) {
  let topLimit = null
  let animGuard = false
  let animTimer = 0
  let animWaitTimer = 0

  const probeElement = (x, y) => {
    if (typeof elementFromPoint === 'function') return elementFromPoint(x, y)
    return typeof document !== 'undefined' && typeof document.elementFromPoint === 'function'
      ? document.elementFromPoint(x, y)
      : null
  }

  const clearAnimTimer = () => {
    if (animTimer) {
      clearTimer(animTimer)
      animTimer = 0
    }
  }

  const clearWaitTimer = () => {
    if (animWaitTimer) {
      clearTimer(animWaitTimer)
      animWaitTimer = 0
    }
  }

  const resetTopLimit = () => {
    topLimit = null
  }

  const measureTopLimit = (panel, bottom, nat) => {
    const grid = typeof panel.querySelector === 'function' ? panel.querySelector('.mp-grid') : null
    const keep = grid ? grid.scrollTop : 0
    let limit = 16
    const prevMax = panel.style.maxHeight
    const prevHeight = panel.style.height
    const prevPE = panel.style.pointerEvents
    try {
      // issue #77: 首次打开在 mp-pre(pointer-events:none) 阶段测量时必须临时打开命中测试
      panel.style.pointerEvents = 'auto'
      const probeH = topProbeHeight(bottom, getViewportHeight()) + 'px'
      panel.style.maxHeight = probeH
      panel.style.height = probeH
      const box = panel.getBoundingClientRect()
      const x = Math.round(box.left + Math.min(box.width / 2, 80))
      const probe = (y) => {
        const el = probeElement(x, y)
        return !!(el && typeof panel.contains === 'function' && panel.contains(el))
      }
      const visibleTop = panelVisibleTop(box.top, bottom, probe)
      limit = Math.max(16, visibleTop > box.top ? visibleTop + PICKER_TOP_GAP : visibleTop)
    } catch (e) {
      limit = 16
    } finally {
      panel.style.pointerEvents = prevPE
      panel.style.maxHeight = prevMax
      panel.style.height = prevHeight
    }
    if (grid && grid.scrollTop !== keep) grid.scrollTop = keep
    topLimit = { limit, nat }
    return limit
  }

  const fitPanel = () => {
    try {
      const panel = getPanel()
      if (!panel) return null
      const nat = naturalPanelHeight(panel)
      const bottom = Math.floor(panel.getBoundingClientRect().bottom)
      const limit = topLimit && topLimit.nat === nat ? topLimit.limit : measureTopLimit(panel, bottom, nat)
      const avail = Math.floor(bottom - limit)
      const cap = pickerHeightCap(getViewportHeight(), avail)
      // 固定悬浮窗高度至当前视口/可用上限，切换「全部 / 最近 / 收藏」或筛选结果变少时高度不跳动
      const target = cap > 0 ? cap : nat
      const finalH = fitPanelHeight(target, avail, 180, cap)
      const want = finalH + 'px'
      if (panel.style.maxHeight !== want) panel.style.maxHeight = want
      if (panel.style.height !== want) panel.style.height = want
      if (typeof panel.setAttribute === 'function') {
        panel.setAttribute('data-meme-picker-fit', 'nat=' + nat + ' avail=' + avail + ' h=' + finalH + ' top=' + limit)
      }
      return { nat, avail, finalH, limit }
    } catch (e) {
      return null
    }
  }

  const startEnter = () => {
    if (isEntering()) return
    setEntering(true)
    animGuard = true
    clearWaitTimer()
    clearAnimTimer()
    if (!getPanel()) return
    animTimer = setTimer(() => {
      animTimer = 0
      animGuard = false
      if (!isOpen()) return
      // issue #77: 260ms 兜底必须先清缓存再重测
      topLimit = null
      fitPanel()
      if (typeof onAfterFit === 'function') onAfterFit()
    }, ANIM_END_FALLBACK_MS)
  }

  const onAnimationEnd = (closing) => {
    if (closing) return
    animGuard = false
    clearAnimTimer()
    // issue #77: animationend 必须先清缓存再重测
    topLimit = null
    fitPanel()
    if (typeof onAfterFit === 'function') onAfterFit()
  }

  const onLayoutSync = (loaded) => {
    if (!isOpen()) return
    if (animGuard) return
    fitPanel()
    if (typeof onAfterFit === 'function') onAfterFit()
    if (isEntering()) return
    if (!loaded) {
      if (getPanel() && !animWaitTimer) {
        animWaitTimer = setTimer(() => {
          animWaitTimer = 0
          if (!isOpen()) return
          // issue #77: 900ms 数据兜底也必须先清缓存再重测
          topLimit = null
          fitPanel()
          startEnter()
        }, DATA_WAIT_FALLBACK_MS)
      }
      return
    }
    startEnter()
  }

  const onClose = () => {
    setEntering(false)
    animGuard = false
    clearWaitTimer()
    clearAnimTimer()
    // issue #77: 关面板必须清空顶栏下沿缓存
    topLimit = null
  }

  const dispose = () => {
    animGuard = false
    clearWaitTimer()
    clearAnimTimer()
    topLimit = null
  }

  return {
    getTopLimit: () => topLimit,
    isAnimGuarded: () => animGuard,
    resetTopLimit,
    measureTopLimit,
    fitPanel,
    startEnter,
    onAnimationEnd,
    onLayoutSync,
    onClose,
    dispose,
  }
}
