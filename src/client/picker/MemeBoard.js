/**
 * 输入框快捷发图面板：
 * - MemeBoardGate：只订阅 store，关闭时直接返回 null，不订阅 useLiveInput（聊天打字 0 重渲染）
 * - MemeBoardBody：打开/关闭淡出期间挂载，支持 全部/最近/收藏 模式、收藏星标与全键盘网格导航
 * - PickerGrid：React.memo 包裹，悬浮预览独立到 HoverPreview（划过格子 0 网格重渲染）
 */
import React from 'react'
import { createTranslator, tagDisplay, resolveLocale } from '../../shared/i18n.js'
import { absAppPath, absMemeUrl, cssUrl } from '../app-base.js'
import {
  memeLibraryRevision,
  memeIndexListeners,
  getPickerCache,
  setPickerCache,
  recordRecentCaption,
  syncRecentCaptionUrls,
  getMemeLocale,
  setMemeLocale,
  subscribeMemeLocale,
} from '../api.js'
import {
  getPickerFiltersOpen,
  setPickerFiltersOpen,
  createHoverStore,
} from './store.js'
import {
  memeHistoryKey,
  getRecentKeys,
  recordRecentMeme,
  getPinnedKeys,
  togglePinnedMeme,
  getPickerTab,
  setPickerTab,
} from './history.js'
import {
  PICKER_MAX_CELLS,
  packOfUrl,
  pickerTagCounts,
  pickerFilter,
  nextGridIndex,
  computeGridColumns,
  fitResizeKey,
  previewPosition,
  alignPreviewElement,
  liveCellRect,
  inKeepZone,
  uniqueKeys,
  createPickerLayoutController,
} from './layout.js'
import { attachMemeDraft, fetchMemeAttachment } from './attach.js'

const memoize = (Component) => (typeof React.memo === 'function' ? React.memo(Component) : Component)
const SKELETON_CELLS = Array.from({ length: 12 }, (_, i) => i)

const matteStickerBg = (url) => {
  const img = cssUrl(url)
  return img ? img + ', var(--mm-matte-check)' : 'var(--mm-matte-check)'
}

const viewportSize = (what) => {
  try {
    const root = document.documentElement
    const v = what === 'w' ? root.clientWidth : root.clientHeight
    return v || (what === 'w' ? window.innerWidth : window.innerHeight) || 0
  } catch (e) {
    return 0
  }
}

function PickerGridInner({
  cells,
  cellKeys,
  pinnedSet,
  onPick,
  onTogglePin,
  onCellEnter,
  onCellLeave,
  onCellBlur,
  onCellKeyDown,
  gridRef,
  cellRefsRef,
  pinLabel,
  unpinLabel,
  fallbackAriaLabel,
}) {
  const h = React.createElement
  const canPin = typeof onTogglePin === 'function'
  if (cellRefsRef && Array.isArray(cellRefsRef.current)) {
    cellRefsRef.current.length = cells.length
  }
  return h('div', {
    className: 'mp-grid',
    ref: gridRef || undefined,
    role: 'grid',
  }, cells.map((m, i) => {
    const histKey = memeHistoryKey(m)
    const isPinned = !!(pinnedSet && histKey && pinnedSet.has(histKey))
    return h('div', {
      key: cellKeys[i],
      ref: cellRefsRef ? (el) => { cellRefsRef.current[i] = el } : undefined,
      className: 'mp-cell' + (isPinned ? ' is-pinned' : ''),
      role: 'button',
      tabIndex: 0,
      'data-cell-index': String(i),
      'aria-label': m.caption || m.file_name || fallbackAriaLabel || '表情包',
      // 刻意不给 title：避免原生 tooltip 压在悬浮预览之上
      onClick: (e) => {
        if (e && e.altKey && canPin) {
          if (typeof e.preventDefault === 'function') e.preventDefault()
          if (typeof e.stopPropagation === 'function') e.stopPropagation()
          onTogglePin(m)
          return
        }
        onPick(m, e)
      },
      onKeyDown: (e) => {
        if (typeof onCellKeyDown === 'function') {
          onCellKeyDown(i, m, e)
          return
        }
        if (!e || (e.key !== 'Enter' && e.key !== ' ')) return
        if (typeof e.preventDefault === 'function') e.preventDefault()
        onPick(m, e)
      },
      onPointerEnter: (e) => onCellEnter(m, e),
      onPointerLeave: onCellLeave,
      onFocus: (e) => { if (typeof onCellEnter === 'function') onCellEnter(m, e) },
      onBlur: (e) => { if (typeof onCellBlur === 'function') onCellBlur(e) },
      style: { backgroundImage: matteStickerBg(absAppPath(m.url)) },
    },
    canPin
      ? h('span', {
        className: 'mp-pin' + (isPinned ? ' on' : ''),
        role: 'button',
        tabIndex: -1,
        'aria-label': isPinned ? (unpinLabel || '取消收藏') : (pinLabel || '收藏'),
        'aria-pressed': isPinned ? 'true' : 'false',
        onPointerDown: (e) => { if (e && typeof e.stopPropagation === 'function') e.stopPropagation() },
        onClick: (e) => {
          if (e && typeof e.preventDefault === 'function') e.preventDefault()
          if (e && typeof e.stopPropagation === 'function') e.stopPropagation()
          onTogglePin(m)
        },
      }, '★')
      : null)
  }))
}

export const PickerGrid = memoize(PickerGridInner)

export function HoverPreview({ open, hoverStore, keepRef, placePreviewRef, locale = 'zh' }) {
  const h = React.createElement
  const hover = React.useSyncExternalStore(hoverStore.subscribe, hoverStore.get)
  const previewRef = React.useRef(null)

  const placePreview = () => {
    const el = previewRef.current
    const cellRect = liveCellRect(hover)
    if (!hover || !el || !cellRect) {
      keepRef.current = null
      if (hover && hover.cellEl && hover.cellEl.isConnected === false) hoverStore.set(null)
      return
    }
    try {
      const vp = { width: viewportSize('w'), height: viewportSize('h') }
      const rect = el.getBoundingClientRect()
      const pos = previewPosition(cellRect, rect, vp)
      const placed = alignPreviewElement(el, pos, 2)
      const fit = previewPosition(cellRect, placed.rect, vp)
      const final = (fit.left === pos.left && fit.top === pos.top) ? placed : alignPreviewElement(el, fit, 2)
      keepRef.current = [cellRect, final.rect]
    } catch (e) {
      keepRef.current = null
    }
  }
  placePreviewRef.current = placePreview

  const useLayout = typeof React.useLayoutEffect === 'function' ? React.useLayoutEffect : React.useEffect
  useLayout(() => {
    placePreview()
    if (!hover) return
    const onMove = (e) => {
      const t = e.target
      if (t && t.closest && t.closest('.mp-cell')) return
      if (!inKeepZone(keepRef.current, e.clientX, e.clientY)) hoverStore.set(null)
    }
    const onLeave = () => hoverStore.set(null)
    document.addEventListener('pointermove', onMove)
    document.addEventListener('pointerleave', onLeave)
    return () => {
      document.removeEventListener('pointermove', onMove)
      document.removeEventListener('pointerleave', onLeave)
    }
  }, [hover])

  if (!open || !hover) return null
  return h('div', {
    className: 'mp-hover',
    ref: previewRef,
    style: {
      left: (hover.cellRect ? hover.cellRect.right + 10 : 0) + 'px',
      top: (hover.cellRect ? hover.cellRect.top - 2 : 0) + 'px',
    },
  },
    h('div', { className: 'mp-hover-card' },
      h('div', { className: 'mp-hover-img', style: { backgroundImage: matteStickerBg(absAppPath(hover.meme.url)) } }),
      hover.meme.tag ? h('span', { className: 'mp-hover-tag' }, tagDisplay(hover.meme.tag, locale)) : null,
      h('div', { className: 'mp-hover-cap' }, hover.meme.caption || hover.meme.file_name),
      hover.meme.caption ? h('div', { className: 'mp-hover-file' }, hover.meme.file_name) : null,
    ),
  )
}

export function MemeBoardBody(props) {
  const h = React.createElement
  const { store, open, closing } = props
  const actions = props.inputActions
  const useLiveInput = typeof props.useInput === 'function' ? props.useInput : (() => null)
  const inputState = useLiveInput((s) => s)

  const localeSetting = React.useSyncExternalStore(subscribeMemeLocale, getMemeLocale)
  const locale = resolveLocale(localeSetting)
  const t = React.useMemo(() => createTranslator(locale), [locale])

  const [data, setData] = React.useState(() => getPickerCache() || {
    packs: [], memes: [], pickerSendOnClick: true, pickerAttachImage: false, pickerHoverPreview: true,
  })
  const [loaded, setLoaded] = React.useState(() => !!getPickerCache())
  const [attachedCount, setAttachedCount] = React.useState(0)
  const [mode, setModeState] = React.useState(() => getPickerTab())
  const setMode = React.useCallback((next) => {
    setModeState(setPickerTab(next))
  }, [])
  const [q, setQ] = React.useState('')
  const [selPacks, setSelPacks] = React.useState([])
  const [selTags, setSelTags] = React.useState([])
  const [showFilters, setShowFilters] = React.useState(() => getPickerFiltersOpen())
  const [entering, setEntering] = React.useState(false)
  const [recentKeys, setRecentKeys] = React.useState(() => getRecentKeys())
  const [pinnedKeys, setPinnedKeys] = React.useState(() => getPinnedKeys())

  const openRef = React.useRef(open)
  openRef.current = open
  const enteringRef = React.useRef(entering)
  enteringRef.current = entering
  const qRef = React.useRef(q)
  qRef.current = q
  const panelRef = React.useRef(null)
  const gridRef = React.useRef(null)
  const cellRefsRef = React.useRef([])
  const pickingRef = React.useRef(false)
  const keepRef = React.useRef(null)
  const placePreviewRef = React.useRef(null)
  const hoverStoreRef = React.useRef(null)
  if (!hoverStoreRef.current) hoverStoreRef.current = createHoverStore()
  const hoverStore = hoverStoreRef.current

  const latestRef = React.useRef({})
  latestRef.current = { data, actions, inputState, props, store }

  const layoutRef = React.useRef(null)
  if (!layoutRef.current) {
    layoutRef.current = createPickerLayoutController({
      getPanel: () => panelRef.current
        || (typeof document !== 'undefined' && typeof document.querySelector === 'function'
          ? document.querySelector('.meme-picker')
          : null),
      getViewportHeight: () => viewportSize('h'),
      isOpen: () => openRef.current,
      isEntering: () => enteringRef.current,
      setEntering: (v) => {
        enteringRef.current = v
        setEntering(v)
      },
      onAfterFit: () => {
        if (placePreviewRef.current) placePreviewRef.current()
      },
    })
  }
  const layout = layoutRef.current

  // 卸载清理挂起定时器
  React.useEffect(() => () => {
    layout.dispose()
    hoverStore.set(null)
  }, [])

  // 打开时同步本地历史/上次选中的标签页并拉全量（packId=all）
  React.useEffect(() => {
    if (!open) return
    setRecentKeys(getRecentKeys())
    setPinnedKeys(getPinnedKeys())
    setModeState(getPickerTab())
    let alive = true
    const revision = memeLibraryRevision
    fetch(absAppPath('/dsh-memes-api?packId=all'))
      .then((r) => r.json())
      .then((res) => {
        if (!alive || revision !== memeLibraryRevision || !res || !res.ok) return
        const next = {
          packs: Array.isArray(res.packs) ? res.packs : [],
          memes: Array.isArray(res.memes) ? res.memes : [],
          pickerSendOnClick: res.pickerSendOnClick !== false,
          pickerAttachImage: res.pickerAttachImage === true,
          pickerHoverPreview: res.pickerHoverPreview !== false,
        }
        setPickerCache(next)
        if (typeof res.locale === 'string' && res.locale) setMemeLocale(res.locale)
        if (res.recentCaptionUrls && typeof res.recentCaptionUrls === 'object') {
          syncRecentCaptionUrls(res.recentCaptionUrls, (u) => absMemeUrl(u))
        }
        for (const listener of memeIndexListeners) listener(next.memes, res.layoutMode)
        setData(next)
        setLoaded(true)
      })
      .catch(() => {})
    return () => { alive = false }
  }, [open])

  // 点外部自动收起 & 全局 Escape 关闭（仅打开时监听）
  React.useEffect(() => {
    if (!open) return
    const onDown = (e) => {
      const tEl = e && e.target
      if (tEl && tEl.closest && !tEl.closest('.meme-picker') && !tEl.closest('.meme-trigger')) {
        store.set(false)
      }
    }
    const onKey = (e) => {
      if (!e || e.key !== 'Escape' || e.defaultPrevented) return
      if (typeof e.preventDefault === 'function') e.preventDefault()
      if (typeof e.stopPropagation === 'function') e.stopPropagation()
      if (qRef.current) {
        setQ('')
      } else {
        store.set(false)
      }
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  // 关面板：复位进入动画/测量守卫/顶栏缓存（issue #77），并收掉悬浮预览
  React.useEffect(() => {
    if (open) return
    layout.onClose()
    hoverStore.set(null)
    setAttachedCount(0)
  }, [open])

  const useLayout = typeof React.useLayoutEffect === 'function' ? React.useLayoutEffect : React.useEffect
  useLayout(() => {
    layout.onLayoutSync(loaded)
  }, [open, loaded, data, mode, q, selPacks, selTags, showFilters])

  React.useEffect(() => {
    if (!open) return
    const win = typeof window !== 'undefined' ? window : null
    const host = panelRef.current && panelRef.current.parentElement
    let rafId = 0
    let lastKey = fitResizeKey(viewportSize('h'), host && host.clientHeight)
    const runFit = () => {
      rafId = 0
      layout.fitPanel()
      if (placePreviewRef.current) placePreviewRef.current()
    }
    const scheduleFit = () => {
      if (rafId) return
      if (win && typeof win.requestAnimationFrame === 'function') {
        rafId = win.requestAnimationFrame(runFit) || 1
      } else {
        rafId = setTimeout(runFit, 16) || 1
      }
    }
    const onResize = () => {
      const key = fitResizeKey(viewportSize('h'), host && host.clientHeight)
      if (key !== lastKey) {
        lastKey = key
        layout.resetTopLimit()
      }
      scheduleFit()
    }
    if (win && typeof win.addEventListener === 'function') win.addEventListener('resize', onResize)
    let ro = null
    try {
      if (typeof ResizeObserver === 'function' && host) {
        ro = new ResizeObserver(onResize)
        ro.observe(host)
      }
    } catch (e) { ro = null }
    return () => {
      if (rafId) {
        if (win && typeof win.cancelAnimationFrame === 'function') win.cancelAnimationFrame(rafId)
        else clearTimeout(rafId)
      }
      if (win && typeof win.removeEventListener === 'function') win.removeEventListener('resize', onResize)
      if (ro) ro.disconnect()
    }
  }, [open])

  const onClosePicker = React.useCallback(() => {
    latestRef.current.store.set(false)
  }, [])

  const onTogglePin = React.useCallback((m) => {
    if (!m) return
    togglePinnedMeme(m)
    setPinnedKeys(getPinnedKeys())
  }, [])

  const onPick = React.useCallback(async (m) => {
    if (!m || pickingRef.current) return
    pickingRef.current = true
    const { data: curData, actions: curActions, inputState: curInput, props: curProps, store: curStore } = latestRef.current
    const setText = (text) => { try { if (curActions && curActions.setDraft) curActions.setDraft(text) } catch (e) {} }
    const descOf = (item) => (item.caption || item.keywords || item.tag || '表情包').slice(0, 80)
    const markerOf = (item) => '[表情: ' + descOf(item) + ']'
    const draftOf = () => (curInput && typeof curInput.draft === 'string' ? curInput.draft : '')
    const attachMeme = async (item) => {
      if (!item || curData.pickerAttachImage !== true) return false
      try {
        if (!curProps.sessionId) return false
        const conversation = typeof curProps.getConversation === 'function' ? curProps.getConversation() : null
        if (!conversation || typeof conversation.createDrafts !== 'function') return false
        const file = await fetchMemeAttachment(item)
        if (!file) return false
        return attachMemeDraft(conversation, curProps.sessionId, curActions, file)
      } catch (e) { return false }
    }
    const focusEditor = () => {
      try {
        const editor = document.querySelector('[data-composer-card] [contenteditable="true"]')
        if (editor && typeof editor.focus === 'function') editor.focus()
      } catch (e) { /* 纯增强 */ }
    }
    try {
      setRecentKeys(recordRecentMeme(m))
      if (curData.pickerSendOnClick !== false) {
        const cur = draftOf()
        const attached = await attachMeme(m)
        if (!attached) {
          recordRecentCaption(descOf(m), absMemeUrl(m.url, m.path))
          setText(cur.trim() ? cur + '\n' + markerOf(m) : markerOf(m))
        }
        try { if (curActions && curActions.submit) curActions.submit() } catch (e) {}
        curStore.set(false)
      } else {
        const attached = await attachMeme(m)
        if (attached) {
          setAttachedCount((n) => n + 1)
          return
        }
        const desc = descOf(m)
        const marker = '[表情: ' + desc + ']'
        recordRecentCaption(desc, absMemeUrl(m.url, m.path))
        let inserted = false
        try {
          if (curActions && typeof curActions.captureInsertion === 'function' && typeof curActions.insertText === 'function') {
            inserted = curActions.insertText(marker, curActions.captureInsertion()) === true
          }
        } catch (e) { inserted = false }
        if (!inserted) {
          const cur = draftOf()
          setText(cur.trim() ? cur + '\n' + marker : marker)
        }
        curStore.set(false)
        focusEditor()
      }
    } finally {
      pickingRef.current = false
    }
  }, [])

  const hoverPreviewEnabled = data.pickerHoverPreview !== false
  const hoverPreviewEnabledRef = React.useRef(hoverPreviewEnabled)
  hoverPreviewEnabledRef.current = hoverPreviewEnabled

  React.useEffect(() => {
    if (!hoverPreviewEnabled) hoverStore.set(null)
  }, [hoverPreviewEnabled, hoverStore])

  const onCellEnter = React.useCallback((m, e) => {
    if (!hoverPreviewEnabledRef.current) {
      hoverStore.set(null)
      return
    }
    try {
      const cellEl = e.currentTarget
      hoverStore.set({ meme: m, cellEl, cellRect: cellEl.getBoundingClientRect() })
    } catch (err) {
      hoverStore.set(null)
    }
  }, [hoverStore])

  const onCellLeave = React.useCallback((e) => {
    if (!inKeepZone(keepRef.current, e.clientX, e.clientY)) hoverStore.set(null)
  }, [hoverStore])

  const onCellBlur = React.useCallback(() => {
    hoverStore.set(null)
  }, [hoverStore])

  const toggle = (list, setList, id) => setList(list.includes(id) ? list.filter((x) => x !== id) : list.concat([id]))
  const clearAll = () => { setQ(''); setSelPacks([]); setSelTags([]) }
  const hasFilter = !!(q.trim() || selPacks.length || selTags.length)
  const selCount = selPacks.length + selTags.length
  const toggleFilters = () => {
    const next = !showFilters
    setPickerFiltersOpen(next)
    setShowFilters(next)
  }

  const memeByKey = React.useMemo(() => {
    const map = new Map()
    for (const m of data.memes) {
      const k = memeHistoryKey(m)
      if (k && !map.has(k)) map.set(k, m)
    }
    return map
  }, [data.memes])

  const recentMemes = React.useMemo(() => {
    const out = []
    for (const k of recentKeys) {
      const hit = memeByKey.get(k)
      if (hit) out.push(hit)
    }
    return out
  }, [recentKeys, memeByKey])

  const pinnedMemes = React.useMemo(() => {
    const out = []
    for (const k of pinnedKeys) {
      const hit = memeByKey.get(k)
      if (hit) out.push(hit)
    }
    return out
  }, [pinnedKeys, memeByKey])

  const pinnedSet = React.useMemo(() => new Set(pinnedKeys), [pinnedKeys])
  const modeBase = mode === 'recent' ? recentMemes : (mode === 'pinned' ? pinnedMemes : data.memes)

  const tagCounts = React.useMemo(() => pickerTagCounts(modeBase, selPacks), [modeBase, selPacks])
  const rows = React.useMemo(() => pickerFilter(modeBase, selPacks, selTags, q), [modeBase, selPacks, selTags, q])
  const cells = React.useMemo(() => rows.slice(0, PICKER_MAX_CELLS), [rows])
  const gridCellKeys = React.useMemo(() => uniqueKeys(cells), [cells])
  const packChips = React.useMemo(() => {
    const packCounts = new Map()
    for (const row of modeBase) {
      const pid = packOfUrl(row.url)
      if (pid) packCounts.set(pid, (packCounts.get(pid) || 0) + 1)
    }
    return data.packs
      .map((p) => ({ id: p.id, name: p.name || p.id, count: packCounts.get(p.id) || (mode === 'all' ? (p.count || 0) : 0) }))
      .filter((p) => p.count > 0)
  }, [modeBase, data.packs, mode])

  const focusCellAt = React.useCallback((index, fallbackGridEl) => {
    if (index < 0 || index >= cells.length) return false
    const gridEl = gridRef.current || fallbackGridEl
      || (panelRef.current && typeof panelRef.current.querySelector === 'function' ? panelRef.current.querySelector('.mp-grid') : null)
    const targetEl = (cellRefsRef.current && cellRefsRef.current[index])
      || (gridEl && gridEl.children && gridEl.children[index])
      || null
    if (!targetEl) return false
    try {
      if (typeof targetEl.focus === 'function') targetEl.focus()
    } catch (e) { /* ignore */ }
    if (typeof targetEl.getBoundingClientRect === 'function') {
      onCellEnter(cells[index], { currentTarget: targetEl })
    }
    return true
  }, [cells, onCellEnter])

  const onCellKeyDown = React.useCallback((index, meme, e) => {
    if (!e) return
    const key = e.key
    if (key === 'Enter' || key === ' ') {
      if (typeof e.preventDefault === 'function') e.preventDefault()
      onPick(meme, e)
      return
    }
    if (key === 'p' || key === 'P') {
      if (typeof e.preventDefault === 'function') e.preventDefault()
      if (typeof e.stopPropagation === 'function') e.stopPropagation()
      onTogglePin(meme)
      return
    }
    if (key === 'Escape') {
      if (typeof e.preventDefault === 'function') e.preventDefault()
      if (typeof e.stopPropagation === 'function') e.stopPropagation()
      onClosePicker()
      return
    }
    const gridEl = gridRef.current || (e.currentTarget && e.currentTarget.parentElement) || null
    const cols = computeGridColumns(gridEl, 5)
    const nextIdx = nextGridIndex(index, key, cells.length, cols)
    if (nextIdx >= 0) {
      if (typeof e.preventDefault === 'function') e.preventDefault()
      if (typeof e.stopPropagation === 'function') e.stopPropagation()
      focusCellAt(nextIdx, gridEl)
    }
  }, [cells.length, onPick, onTogglePin, onClosePicker, focusCellAt])

  const emptyText = mode === 'recent' && recentMemes.length === 0
    ? t('picker.emptyRecent')
    : mode === 'pinned' && pinnedMemes.length === 0
      ? t('picker.emptyPinned')
      : t('picker.emptyMatch')

  return h('div', {
    className: 'meme-picker' + (closing ? ' mp-out' : entering ? ' mp-in' : ' mp-pre'),
    ref: panelRef,
    'data-meme-picker': '1',
    onClick: (e) => e.stopPropagation(),
    onWheel: () => hoverStore.set(null),
    onKeyDown: (e) => {
      if (!e || e.key !== 'Escape') return
      if (typeof e.preventDefault === 'function') e.preventDefault()
      if (typeof e.stopPropagation === 'function') e.stopPropagation()
      if (q) setQ('')
      else store.set(false)
    },
  },
    h('div', {
      className: 'mp-body',
      onAnimationEnd: (e) => {
        if (e.target !== e.currentTarget) return
        layout.onAnimationEnd(closing)
      },
    },
      h('div', { className: 'mp-modes', role: 'tablist', 'aria-label': t('picker.title') },
        h('button', {
          type: 'button',
          role: 'tab',
          'aria-selected': mode === 'all' ? 'true' : 'false',
          className: 'mp-mode' + (mode === 'all' ? ' on' : ''),
          onClick: () => setMode('all'),
        }, t('picker.modeAll'), data.memes.length > 0 ? h('span', { className: 'n' }, String(data.memes.length)) : null),
        h('button', {
          type: 'button',
          role: 'tab',
          'aria-selected': mode === 'recent' ? 'true' : 'false',
          className: 'mp-mode' + (mode === 'recent' ? ' on' : ''),
          onClick: () => setMode('recent'),
        }, t('picker.modeRecent'), recentMemes.length > 0 ? h('span', { className: 'n' }, String(recentMemes.length)) : null),
        h('button', {
          type: 'button',
          role: 'tab',
          'aria-selected': mode === 'pinned' ? 'true' : 'false',
          className: 'mp-mode' + (mode === 'pinned' ? ' on' : ''),
          onClick: () => setMode('pinned'),
        }, t('picker.modePinned'), pinnedMemes.length > 0 ? h('span', { className: 'n' }, String(pinnedMemes.length)) : null),
      ),
      h('div', { className: 'mp-head' },
        h('input', {
          type: 'text', className: 'mp-search', value: q,
          placeholder: t('picker.searchPlaceholder'),
          onChange: (e) => setQ(e.target.value),
          onKeyDown: (e) => {
            if (!e) return
            if (e.key === 'ArrowDown' && cells.length > 0) {
              if (typeof e.preventDefault === 'function') e.preventDefault()
              if (typeof e.stopPropagation === 'function') e.stopPropagation()
              focusCellAt(0)
              return
            }
            if (e.key === 'Escape') {
              if (typeof e.preventDefault === 'function') e.preventDefault()
              if (typeof e.stopPropagation === 'function') e.stopPropagation()
              if (q) {
                setQ('')
              } else {
                if (e.currentTarget && typeof e.currentTarget.blur === 'function') e.currentTarget.blur()
                store.set(false)
              }
            }
          },
        }),
        hasFilter ? h('button', { type: 'button', className: 'mp-clear', onClick: clearAll }, t('picker.clear')) : null,
        h('button', {
          type: 'button',
          className: 'mp-tag mp-toggle' + (showFilters ? ' open' : '') + (selCount ? ' on' : ''),
          title: showFilters ? t('picker.filterCollapse') : t('picker.filterExpand'),
          'aria-expanded': showFilters ? 'true' : 'false',
          onClick: toggleFilters,
        }, t('picker.filter') + (selCount ? ' ' + selCount : ''), h('span', { className: 'caret', 'aria-hidden': 'true' }, '▼')),
        h('span', {
          className: 'mp-count',
          title: attachedCount > 0 ? t('picker.attachedTitle') : undefined,
        }, t('picker.count', { n: rows.length }) + (attachedCount > 0 ? t('picker.attached', { n: attachedCount }) : '')),
      ),
      showFilters
        ? h('div', { className: 'mp-filters' },
          packChips.length
            ? h('div', { className: 'mp-filter-row' },
              h('span', { className: 'mp-filter-label' }, t('picker.pack')),
              packChips.map((p) => h('button', {
                type: 'button', key: p.id,
                className: 'mp-tag' + (selPacks.includes(p.id) ? ' on' : ''),
                title: locale === 'en' ? 'Click to filter this pack; click again to clear' : '点一下只看这个图库;再点取消。都不点 = 全部图库',
                onClick: () => toggle(selPacks, setSelPacks, p.id),
              }, p.name, h('span', { className: 'n' }, String(p.count)))),
            )
            : null,
          tagCounts.length
            ? h('div', { className: 'mp-filter-row' },
              h('span', { className: 'mp-filter-label' }, t('picker.mood')),
              tagCounts.map((tg) => h('button', {
                type: 'button', key: tg.tag,
                className: 'mp-tag' + (selTags.includes(tg.tag) ? ' on' : ''),
                title: locale === 'en' ? 'Click to filter this mood; click again to clear' : '点一下只看这个情绪;再点取消。都不点 = 全部情绪',
                onClick: () => toggle(selTags, setSelTags, tg.tag),
              }, tagDisplay(tg.tag, locale), h('span', { className: 'n' }, String(tg.count)))),
            )
            : null,
        )
        : null,
      data.memes.length === 0
        ? (loaded
          ? h('div', { className: 'mp-empty' }, t('picker.emptyLibrary'))
          : h('div', { className: 'mp-loading', role: 'status', 'aria-label': t('picker.loading') },
            h('div', { className: 'mp-skeleton-grid', 'aria-hidden': 'true' },
              SKELETON_CELLS.map((idx) => h('div', { key: idx, className: 'mp-skeleton' })),
            ),
            h('div', { className: 'mp-loading-text' }, t('picker.loading')),
          ))
        : (rows.length === 0
          ? h('div', { className: 'mp-empty' }, emptyText)
          : h(PickerGrid, {
            cells,
            cellKeys: gridCellKeys,
            pinnedSet,
            onPick,
            onTogglePin,
            onCellEnter,
            onCellLeave,
            onCellBlur,
            onCellKeyDown,
            gridRef,
            cellRefsRef,
            pinLabel: t('picker.pin'),
            unpinLabel: t('picker.unpin'),
            fallbackAriaLabel: t('picker.title'),
          })),
    ),
    h(HoverPreview, { open: open && hoverPreviewEnabled, hoverStore, keepRef, placePreviewRef, locale }),
  )
}

/**
 * 外层门控组件：只订阅 store，关闭状态下直接 return null，完全不订阅宿主 useInput，
 * 聊天打字对面板造成 0 重渲染开销。
 */
export function MemeBoardGate(props) {
  const store = props.store
  const snap = React.useSyncExternalStore(store.subscribe, store.get)
  const open = !!(snap && snap.open)
  const closing = !!(snap && snap.closing)
  if (!open && !closing) return null
  return React.createElement(MemeBoardBody, { ...props, open, closing })
}

export { MemeBoardGate as MemeBoard }
