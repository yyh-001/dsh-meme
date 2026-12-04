/**
 * 快捷发图面板开关 store（open/closing 相位状态机）、筛选展开记忆与独立悬浮预览 store。
 */

export const PICKER_HIDE_MS = 140

let pickerFiltersOpen = false
export const getPickerFiltersOpen = () => pickerFiltersOpen
export const setPickerFiltersOpen = (next) => { pickerFiltersOpen = !!next }

/**
 * 面板开关状态：关面板时先进入 closing（留在 DOM 播淡出），PICKER_HIDE_MS 后才真正卸载。
 * 快照对象缓存复用，满足 useSyncExternalStore 的 Object.is 要求。
 */
export function makeMemeStore() {
  let open = false
  let closing = false
  let snapshot = { open, closing }
  let timer = 0
  const subs = new Set()

  const publish = () => {
    snapshot = { open, closing }
    subs.forEach((fn) => fn())
  }
  const cancelClose = () => {
    if (!timer) return
    clearTimeout(timer)
    timer = 0
  }
  const close = () => {
    cancelClose()
    open = false
    closing = true
    publish()
    timer = setTimeout(() => {
      timer = 0
      if (open || !closing) return
      closing = false
      publish()
    }, PICKER_HIDE_MS)
  }
  const show = () => {
    cancelClose()
    if (open && !closing) return
    open = true
    closing = false
    publish()
  }

  return {
    get: () => snapshot,
    set: (v) => { if (v) show(); else if (open) close() },
    toggle: () => { if (open) close(); else show() },
    subscribe: (fn) => { subs.add(fn); return () => subs.delete(fn) },
  }
}

/**
 * 独立于 MemeBoardBody 与 PickerGrid 的悬浮预览 store：
 * 鼠标划过网格格子只通知 HoverPreview 重渲染，网格本身 0 重渲染。
 */
export function createHoverStore() {
  let hover = null
  const subs = new Set()
  return {
    get: () => hover,
    set: (next) => {
      if (hover === next) return
      hover = next
      subs.forEach((fn) => fn())
    },
    subscribe: (fn) => {
      subs.add(fn)
      return () => subs.delete(fn)
    },
  }
}
