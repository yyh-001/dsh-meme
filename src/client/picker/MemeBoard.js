/**
 * 输入框快捷发图面板：
 * - MemeBoardGate：只订阅 store，关闭时直接返回 null，不订阅 useLiveInput（聊天打字 0 重渲染）
 * - MemeBoardBody：打开/关闭淡出期间挂载，筛选与计数全部 useMemo 缓存
 * - PickerGrid：React.memo 包裹，悬浮预览独立到 HoverPreview（划过格子 0 网格重渲染）
 */
import React from 'react'
import { tagZh } from '../../shared/constants.js'
import { absAppPath, absMemeUrl, cssUrl } from '../app-base.js'
import {
  memeLibraryRevision,
  memeIndexListeners,
  getPickerCache,
  setPickerCache,
  recordRecentCaption,
  syncRecentCaptionUrls,
} from '../api.js'
import {
  getPickerFiltersOpen,
  setPickerFiltersOpen,
  createHoverStore,
} from './store.js'
import {
  PICKER_MAX_CELLS,
  packOfUrl,
  pickerTagCounts,
  pickerFilter,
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

function PickerGridInner({ cells, cellKeys, onPick, onCellEnter, onCellLeave, onCellBlur }) {
  const h = React.createElement
  return h('div', { className: 'mp-grid' }, cells.map((m, i) => h('div', {
    key: cellKeys[i],
    className: 'mp-cell',
    role: 'button',
    tabIndex: 0,
    'aria-label': m.caption || m.file_name || '表情包',
    // 刻意不给 title：避免原生 tooltip 压在悬浮预览之上
    onClick: (e) => onPick(m, e),
    onKeyDown: (e) => {
      if (!e || (e.key !== 'Enter' && e.key !== ' ')) return
      if (typeof e.preventDefault === 'function') e.preventDefault()
      onPick(m, e)
    },
    onPointerEnter: (e) => onCellEnter(m, e),
    onPointerLeave: onCellLeave,
    onFocus: (e) => { if (typeof onCellEnter === 'function') onCellEnter(m, e) },
    onBlur: (e) => { if (typeof onCellBlur === 'function') onCellBlur(e) },
    style: { backgroundImage: matteStickerBg(absAppPath(m.url)) },
  })))
}

export const PickerGrid = memoize(PickerGridInner)

export function HoverPreview({ open, hoverStore, keepRef, placePreviewRef }) {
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
      hover.meme.tag ? h('span', { className: 'mp-hover-tag' }, tagZh(hover.meme.tag)) : null,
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

  const [data, setData] = React.useState(() => getPickerCache() || {
    packs: [], memes: [], pickerSendOnClick: true, pickerAttachImage: false,
  })
  const [loaded, setLoaded] = React.useState(() => !!getPickerCache())
  const [attachedCount, setAttachedCount] = React.useState(0)
  const [q, setQ] = React.useState('')
  const [selPacks, setSelPacks] = React.useState([])
  const [selTags, setSelTags] = React.useState([])
  const [showFilters, setShowFilters] = React.useState(() => getPickerFiltersOpen())
  const [entering, setEntering] = React.useState(false)

  const openRef = React.useRef(open)
  openRef.current = open
  const enteringRef = React.useRef(entering)
  enteringRef.current = entering
  const panelRef = React.useRef(null)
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

  // 打开时拉全量（packId=all）
  React.useEffect(() => {
    if (!open) return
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
        }
        setPickerCache(next)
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

  // 点外部自动收起
  React.useEffect(() => {
    if (!open) return
    const onDown = (e) => {
      const t = e && e.target
      if (t && t.closest && !t.closest('.meme-picker') && !t.closest('.meme-trigger')) {
        store.set(false)
      }
    }
    document.addEventListener('pointerdown', onDown)
    return () => document.removeEventListener('pointerdown', onDown)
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
  }, [open, loaded, data, q, selPacks, selTags, showFilters])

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

  const onCellEnter = React.useCallback((m, e) => {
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

  const tagCounts = React.useMemo(() => pickerTagCounts(data.memes, selPacks), [data.memes, selPacks])
  const rows = React.useMemo(() => pickerFilter(data.memes, selPacks, selTags, q), [data.memes, selPacks, selTags, q])
  const cells = React.useMemo(() => rows.slice(0, PICKER_MAX_CELLS), [rows])
  const gridCellKeys = React.useMemo(() => uniqueKeys(cells), [cells])
  const packChips = React.useMemo(() => {
    const packCounts = new Map()
    for (const row of data.memes) {
      const pid = packOfUrl(row.url)
      if (pid) packCounts.set(pid, (packCounts.get(pid) || 0) + 1)
    }
    return data.packs
      .map((p) => ({ id: p.id, name: p.name || p.id, count: packCounts.get(p.id) || p.count || 0 }))
      .filter((p) => p.count > 0)
  }, [data.memes, data.packs])

  return h('div', {
    className: 'meme-picker' + (closing ? ' mp-out' : entering ? ' mp-in' : ' mp-pre'),
    ref: panelRef,
    'data-meme-picker': '1',
    onClick: (e) => e.stopPropagation(),
    onWheel: () => hoverStore.set(null),
  },
    h('div', {
      className: 'mp-body',
      onAnimationEnd: (e) => {
        if (e.target !== e.currentTarget) return
        layout.onAnimationEnd(closing)
      },
    },
      h('div', { className: 'mp-head' },
        h('input', {
          type: 'text', className: 'mp-search', value: q,
          placeholder: '搜索描述 / 关键词…',
          onChange: (e) => setQ(e.target.value),
          onKeyDown: (e) => { if (e.key === 'Escape') { setQ(''); if (e.currentTarget && e.currentTarget.blur) e.currentTarget.blur() } },
        }),
        hasFilter ? h('button', { type: 'button', className: 'mp-clear', onClick: clearAll }, '清空') : null,
        h('button', {
          type: 'button',
          className: 'mp-tag mp-toggle' + (showFilters ? ' open' : '') + (selCount ? ' on' : ''),
          title: showFilters ? '收起筛选' : '展开筛选(按图库 / 情绪挑图)',
          'aria-expanded': showFilters ? 'true' : 'false',
          onClick: toggleFilters,
        }, '筛选' + (selCount ? ' ' + selCount : ''), h('span', { className: 'caret', 'aria-hidden': 'true' }, '▼')),
        h('span', {
          className: 'mp-count',
          title: attachedCount > 0 ? '已加入输入框,可继续点选;关闭面板后按回车一起发送' : undefined,
        }, '共 ' + rows.length + ' 张' + (attachedCount > 0 ? ' · 已加入 ' + attachedCount + ' 张' : '')),
      ),
      showFilters
        ? h('div', { className: 'mp-filters' },
          packChips.length
            ? h('div', { className: 'mp-filter-row' },
              h('span', { className: 'mp-filter-label' }, '图库'),
              packChips.map((p) => h('button', {
                type: 'button', key: p.id,
                className: 'mp-tag' + (selPacks.includes(p.id) ? ' on' : ''),
                title: '点一下只看这个图库;再点取消。都不点 = 全部图库',
                onClick: () => toggle(selPacks, setSelPacks, p.id),
              }, p.name, h('span', { className: 'n' }, String(p.count)))),
            )
            : null,
          tagCounts.length
            ? h('div', { className: 'mp-filter-row' },
              h('span', { className: 'mp-filter-label' }, '情绪'),
              tagCounts.map((t) => h('button', {
                type: 'button', key: t.tag,
                className: 'mp-tag' + (selTags.includes(t.tag) ? ' on' : ''),
                title: '点一下只看这个情绪;再点取消。都不点 = 全部情绪',
                onClick: () => toggle(selTags, setSelTags, t.tag),
              }, tagZh(t.tag), h('span', { className: 'n' }, String(t.count)))),
            )
            : null,
        )
        : null,
      data.memes.length === 0
        ? (loaded
          ? h('div', { className: 'mp-empty' }, '还没有可发的表情包')
          : h('div', { className: 'mp-loading', role: 'status', 'aria-label': '加载中…' },
            h('div', { className: 'mp-skeleton-grid', 'aria-hidden': 'true' },
              SKELETON_CELLS.map((idx) => h('div', { key: idx, className: 'mp-skeleton' })),
            ),
            h('div', { className: 'mp-loading-text' }, '加载中…'),
          ))
        : (rows.length === 0
          ? h('div', { className: 'mp-empty' }, '没有匹配的表情包')
          : h(PickerGrid, {
            cells,
            cellKeys: gridCellKeys,
            onPick,
            onCellEnter,
            onCellLeave,
            onCellBlur,
          })),
    ),
    h(HoverPreview, { open, hoverStore, keepRef, placePreviewRef }),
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
