import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

/**
 * v0.2.x 客户端 UX 升级全链路回归测试：
 *   1. 双语 i18n（src/shared/i18n.js、locale/{zh,en}.json、默认回落 zh、面板与选图器实时切换）；
 *   2. 快捷选图器（Recent LRU max 24 / Pinned Set / localStorage 异常降级 / ★ 与 Alt+Click 与 P 键收藏不误发 /
 *      全部·最近·收藏模式 / 全键盘网格导航 Arrow*·Home·End·Escape / 关闭时 0 次调用 useInput）；
 *   3. 批量多图上传队列（multiple input + 多文件拖拽 / 并发上限 2 的批量 AI 识别 / 失败重试 /
 *      逐条编辑与全部上传 / 移除·关闭·卸载 100% revokeObjectURL）；
 *   4. 图库健康体检弹窗（6 张统计卡 / 详情切换 / 安全不删重图提示 / 一键清理噪声与失效记录 / 旧宿主降级）；
 *   5. 可选 L4 Embedding 设置（默认关闭 / 绝不回显明文 API Key / 保存清空草稿 / 测试连通 / 向量同步轮询进度条）
 *      与脱敏诊断报告复制（clipboard 成功 + 不可用时兜底弹窗）。
 */

import {
  SUPPORTED_LOCALES,
  TAG_EN,
  resolveLocale,
  tagDisplay,
  createTranslator,
} from '../src/shared/i18n.js'
import {
  RECENT_STORAGE_KEY,
  PINNED_STORAGE_KEY,
  PICKER_TAB_STORAGE_KEY,
  RECENT_MAX,
  getRecentKeys,
  recordRecentMeme,
  getPinnedKeys,
  togglePinnedMeme,
  isPinnedMeme,
  getPickerTab,
  setPickerTab,
  clearHistoryCache,
} from '../src/client/picker/history.js'
import { nextGridIndex, computeGridColumns } from '../src/client/picker/layout.js'

// ---- 带 React.memo / effect / document 事件派发的测试框架 ----
function createHarness() {
  let hookStack = []
  let stateCells = new Map()
  let refCells = new Map()
  let memoCells = new Map()
  let effectCells = new Map()
  let effectQueue = []
  let docListeners = []

  const allocSlot = () => {
    const frame = hookStack[hookStack.length - 1]
    assert.ok(frame, 'hook 只能在组件渲染期间调用')
    return frame.key + '#' + (frame.i++)
  }
  const depsEqual = (a, b) => !!(a && b && a.length === b.length && a.every((v, i) => Object.is(v, b[i])))

  const React = {
    Fragment: Symbol('Fragment'),
    memo: (fn) => ({ $$typeof: Symbol.for('react.memo'), type: fn }),
    createElement: (type, props, ...kids) => ({ type, props: props || {}, kids: kids.flat(Infinity) }),
    useState(initial) {
      const k = allocSlot()
      if (!stateCells.has(k)) stateCells.set(k, typeof initial === 'function' ? initial() : initial)
      return [stateCells.get(k), (v) => { stateCells.set(k, typeof v === 'function' ? v(stateCells.get(k)) : v) }]
    },
    useEffect(fn, deps) {
      const k = allocSlot()
      const prev = effectCells.get(k)
      if (prev && depsEqual(prev.deps, deps)) return
      effectCells.set(k, { deps: deps ? deps.slice() : null, cleanup: prev ? prev.cleanup : null })
      effectQueue.push({ key: k, fn })
    },
    useLayoutEffect(fn, deps) { return React.useEffect(fn, deps) },
    useRef(v) {
      const k = allocSlot()
      if (!refCells.has(k)) refCells.set(k, { current: v })
      return refCells.get(k)
    },
    useMemo(fn, deps) {
      const k = allocSlot()
      const prev = memoCells.get(k)
      if (prev && depsEqual(prev.deps, deps)) return prev.value
      const value = fn()
      memoCells.set(k, { deps: deps ? deps.slice() : null, value })
      return value
    },
    useCallback(fn, deps) { return React.useMemo(() => fn, deps) },
    useSyncExternalStore(_sub, get) { return get() },
  }

  const makeEl = () => ({
    textContent: '',
    style: {},
    dataset: {},
    attrs: {},
    appendChild() {},
    remove() {},
    setAttribute(k, v) { this.attrs[k] = String(v) },
    getAttribute(k) { return k in this.attrs ? this.attrs[k] : null },
    replaceWith() {},
    click() {},
    insertBefore() {},
    closest: () => null,
    addEventListener() {},
    removeEventListener() {},
  })

  const docEl = {
    head: { appendChild() {} },
    body: { appendChild() {}, querySelector: () => null },
    documentElement: { clientWidth: 1024, clientHeight: 800 },
    createElement: () => makeEl(),
    createElementNS: () => makeEl(),
    createDocumentFragment: () => makeEl(),
    createTextNode: () => makeEl(),
    createTreeWalker: () => ({ nextNode: () => null }),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener(type, fn) { docListeners.push({ type, fn }) },
    removeEventListener(type, fn) { docListeners = docListeners.filter((l) => !(l.type === type && l.fn === fn)) },
  }

  const fireDoc = (type, ev) => {
    for (const l of docListeners.filter((x) => x.type === type).slice()) l.fn(ev)
  }

  const evalKids = (kids, path) => (kids || []).map((kid, i) => evalTree(kid, path + '/' + i))
  function evalTree(node, path = 'root') {
    if (node == null || typeof node === 'boolean') return node
    if (typeof node === 'string' || typeof node === 'number') return node
    if (Array.isArray(node)) return node.map((n, i) => evalTree(n, path + '[' + i + ']'))
    const fn = typeof node.type === 'function'
      ? node.type
      : (node.type && typeof node.type === 'object' && typeof node.type.type === 'function' ? node.type.type : null)
    if (fn) {
      hookStack.push({ key: path, i: 0 })
      let out
      try { out = fn(node.props) } finally { hookStack.pop() }
      return evalTree(out, path + '/c')
    }
    if (node.type === React.Fragment) return { type: 'fragment', props: node.props || {}, kids: evalKids(node.kids, path) }
    return { type: node.type, props: node.props || {}, kids: evalKids(node.kids, path) }
  }

  const flush = async (rounds = 5) => {
    for (let r = 0; r < rounds; r++) {
      const batch = effectQueue.splice(0)
      for (const eff of batch) {
        const cell = effectCells.get(eff.key) || {}
        if (typeof cell.cleanup === 'function') cell.cleanup()
        const cleanup = eff.fn()
        cell.cleanup = typeof cleanup === 'function' ? cleanup : null
        effectCells.set(eff.key, cell)
      }
      await new Promise((ok) => setTimeout(ok, 0))
    }
  }

  const unmountAll = () => {
    for (const cell of effectCells.values()) {
      if (typeof cell.cleanup === 'function') cell.cleanup()
    }
    effectCells.clear()
    effectQueue = []
  }

  let loadSeq = 0
  const loadPlugin = async () => {
    docListeners = []
    globalThis.document = docEl
    globalThis.NodeFilter = { SHOW_TEXT: 4, FILTER_REJECT: 2, FILTER_ACCEPT: 1 }
    globalThis.MutationObserver = class { observe() {} disconnect() {} }
    let plugin = null
    globalThis.window = {
      location: { origin: 'http://localhost', href: '' },
      open: () => null,
      __ModuleLoader__: {
        load(def) {
          plugin = def.factory((name) => {
            if (name === 'react') return React
            throw new Error('unexpected require: ' + name)
          })
        },
      },
    }
    await import('../client.js?v02=' + Date.now() + '-' + (++loadSeq))
    return plugin
  }

  return { React, docEl, fireDoc, evalTree, flush, unmountAll, loadPlugin }
}

const walk = (node, fn) => {
  if (node == null || typeof node === 'boolean') return
  if (Array.isArray(node)) { for (const n of node) walk(n, fn); return }
  if (typeof node !== 'object') return
  fn(node)
  for (const kid of node.kids || []) walk(kid, fn)
}
const textOf = (node) => {
  const out = []
  walk(node, (n) => {
    for (const kid of n.kids || []) {
      if (typeof kid === 'string' || typeof kid === 'number') out.push(String(kid))
    }
  })
  return out.join(' ').replace(/\s+/g, ' ').trim()
}
const byClass = (tree, cls) => {
  const out = []
  walk(tree, (n) => {
    const c = n.props && n.props.className
    if (typeof c === 'string' && c.split(/\s+/).includes(cls)) out.push(n)
  })
  return out
}
const findButton = (tree, label) => {
  let hit = null
  walk(tree, (n) => {
    if (hit || n.type !== 'button' || !n.props || typeof n.props.onClick !== 'function') return
    if (textOf(n).includes(label)) hit = n
  })
  return hit
}

function createMemoryStorage() {
  const map = new Map()
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)) },
    removeItem: (k) => { map.delete(k) },
    clear: () => { map.clear() },
    _map: map,
  }
}

// ---------- 1. 双语 i18n 与 locale JSON 不变式 ----------

test('i18n: resolveLocale 默认回落 zh，支持 auto/en/zh 与标签中英翻译', () => {
  assert.deepEqual(SUPPORTED_LOCALES, ['auto', 'zh', 'en'])
  assert.equal(resolveLocale(), 'zh', '缺省时必须回落 zh（保既有中文单测）')
  assert.equal(resolveLocale('auto', ''), 'zh')
  assert.equal(resolveLocale('auto', 'zh-CN'), 'zh')
  assert.equal(resolveLocale('auto', 'en-US'), 'en')
  assert.equal(resolveLocale('auto', 'en'), 'en')
  assert.equal(resolveLocale('en', 'zh-CN'), 'en', '显式 en 优先于浏览器中文')
  assert.equal(resolveLocale('zh', 'en-US'), 'zh', '显式 zh 优先于浏览器英文')

  assert.equal(TAG_EN.happy, 'Happy')
  assert.equal(TAG_EN.sleep, 'Sleepy')
  assert.equal(tagDisplay('happy', 'zh'), '开心')
  assert.equal(tagDisplay('happy', 'en'), 'Happy')
  assert.equal(tagDisplay('custom_tag', 'en'), 'custom_tag')

  const tZh = createTranslator('zh')
  const tEn = createTranslator('en')
  assert.equal(tZh('picker.count', { n: 5 }), '共 5 张')
  assert.equal(tEn('picker.count', { n: 5 }), '5 memes')
  assert.equal(tEn('unknown.key'), 'unknown.key')

  // locale/{zh,en}.json 保留原始 meta.title 与 meta.description 且附加 ui 词典
  const zhJson = JSON.parse(readFileSync(new URL('../locale/zh.json', import.meta.url), 'utf8'))
  const enJson = JSON.parse(readFileSync(new URL('../locale/en.json', import.meta.url), 'utf8'))
  assert.equal(zhJson.meta.title, '表情包')
  assert.equal(enJson.meta.title, 'Memes')
  assert.ok(zhJson.ui && zhJson.ui.tabs && zhJson.ui.tabs.settings === '设置')
  assert.ok(enJson.ui && enJson.ui.tabs && enJson.ui.tabs.settings === 'Settings')
})

// ---------- 2. 快捷选图器 Recent LRU / Pinned / localStorage 降级 ----------

test('history.js: Recent LRU 上限 24、Pinned 开关与 localStorage 异常降级', () => {
  const prevStorage = globalThis.localStorage
  try {
    const mockStorage = createMemoryStorage()
    globalThis.localStorage = mockStorage
    clearHistoryCache()

    // 插入 30 条，只保留最近 24 条且最新在前
    for (let i = 1; i <= 30; i++) {
      recordRecentMeme({ url: '/dsh-memes/p1/memes/happy/' + i + '.png' })
    }
    const recent = getRecentKeys()
    assert.equal(recent.length, RECENT_MAX)
    assert.equal(recent[0], '/dsh-memes/p1/memes/happy/30.png')
    assert.equal(recent[23], '/dsh-memes/p1/memes/happy/7.png')

    // 重复发送旧项会将其置顶且不增加总数
    recordRecentMeme('/dsh-memes/p1/memes/happy/10.png')
    const afterRevisit = getRecentKeys()
    assert.equal(afterRevisit.length, RECENT_MAX)
    assert.equal(afterRevisit[0], '/dsh-memes/p1/memes/happy/10.png')
    assert.equal(JSON.parse(mockStorage.getItem(RECENT_STORAGE_KEY))[0], '/dsh-memes/p1/memes/happy/10.png')

    // 收藏切换与持久化
    const m = { url: '/dsh-memes/p1/memes/happy/10.png' }
    assert.equal(isPinnedMeme(m), false)
    assert.equal(togglePinnedMeme(m), true)
    assert.equal(isPinnedMeme(m), true)
    assert.deepEqual(getPinnedKeys(), [m.url])
    assert.deepEqual(JSON.parse(mockStorage.getItem(PINNED_STORAGE_KEY)), [m.url])
    assert.equal(togglePinnedMeme(m), false)
    assert.equal(isPinnedMeme(m), false)

    // 悬浮窗上次选中的 tab 记忆（合法值持久，非法值回落 all）
    assert.equal(getPickerTab(), 'all')
    assert.equal(setPickerTab('pinned'), 'pinned')
    assert.equal(mockStorage.getItem(PICKER_TAB_STORAGE_KEY), 'pinned')
    clearHistoryCache()
    assert.equal(getPickerTab(), 'pinned', '重新读取 localStorage 应恢复上次选中的 tab')
    assert.equal(setPickerTab('recent'), 'recent')
    assert.equal(setPickerTab('unknown-tab'), 'all')

    // localStorage 抛错时安全退化为内存缓存，不崩溃
    globalThis.localStorage = {
      getItem() { throw new Error('SecurityError') },
      setItem() { throw new Error('QuotaExceededError') },
    }
    clearHistoryCache()
    recordRecentMeme('/dsh-memes/p1/memes/happy/mem.png')
    assert.deepEqual(getRecentKeys(), ['/dsh-memes/p1/memes/happy/mem.png'])
    assert.equal(togglePinnedMeme('/dsh-memes/p1/memes/happy/mem.png'), true)
    assert.equal(isPinnedMeme('/dsh-memes/p1/memes/happy/mem.png'), true)
    setPickerTab('pinned')
    assert.equal(getPickerTab(), 'pinned', 'localStorage 不可用时内存缓存仍记住上次 tab')
  } finally {
    if (prevStorage === undefined) delete globalThis.localStorage
    else globalThis.localStorage = prevStorage
    clearHistoryCache()
  }
})

// ---------- 3. 网格键盘导航纯函数 + MemeBoard 渲染交互 ----------

test('nextGridIndex & computeGridColumns: 方向键/Home/End 精准不越界且按容器宽度推算列数', () => {
  // 7 张图 5 列：行 0 = 0..4，行 1 = 5..6
  assert.equal(nextGridIndex(0, 'ArrowRight', 7, 5), 1)
  assert.equal(nextGridIndex(6, 'ArrowRight', 7, 5), 6)
  assert.equal(nextGridIndex(0, 'ArrowLeft', 7, 5), 0)
  assert.equal(nextGridIndex(5, 'ArrowLeft', 7, 5), 4)
  assert.equal(nextGridIndex(1, 'ArrowDown', 7, 5), 6)
  assert.equal(nextGridIndex(3, 'ArrowDown', 7, 5), 6, '第二行不足时夹到末格')
  assert.equal(nextGridIndex(5, 'ArrowDown', 7, 5), 5, '已在末行时下移不乱跳')
  assert.equal(nextGridIndex(6, 'ArrowUp', 7, 5), 1)
  assert.equal(nextGridIndex(2, 'ArrowUp', 7, 5), 2, '已在首行时上移不乱跳')
  assert.equal(nextGridIndex(4, 'Home', 7, 5), 0)
  assert.equal(nextGridIndex(1, 'End', 7, 5), 6)
  assert.equal(nextGridIndex(-1, 'ArrowDown', 7, 5), 0)
  assert.equal(nextGridIndex(0, 'ArrowDown', 0, 5), -1)
  assert.equal(nextGridIndex(0, 'KeyA', 7, 5), -1)

  // computeGridColumns: 实测首行 top + 容器 clientWidth + fallback 5
  assert.equal(computeGridColumns(null), 5)
  assert.equal(computeGridColumns({ clientWidth: 448 }), 5)
  assert.equal(computeGridColumns({ clientWidth: 340 }), 4)
  assert.equal(computeGridColumns({
    children: [
      { getBoundingClientRect: () => ({ top: 10 }) },
      { getBoundingClientRect: () => ({ top: 10 }) },
      { getBoundingClientRect: () => ({ top: 10 }) },
      { getBoundingClientRect: () => ({ top: 94 }) },
    ],
  }), 3)
})

test('MemeBoard: 全部/最近/收藏模式、★/Alt+Click/P 收藏不误发、键盘网格导航与 Escape 闭环', async () => {
  const prevStorage = globalThis.localStorage
  globalThis.localStorage = createMemoryStorage()
  const h = createHarness()

  try {
    const sampleMemes = Array.from({ length: 7 }, (_, i) => ({
      path: 'memes/happy/m' + i + '.png',
      tag: i % 2 === 0 ? 'happy' : 'sad',
      file_name: 'm' + i + '.png',
      caption: '表情' + i,
      keywords: '',
      url: '/dsh-memes/p1/memes/happy/m' + i + '.png',
    }))
    globalThis.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        packId: 'p1',
        packs: [{ id: 'p1', name: '测试库', count: sampleMemes.length }],
        memes: sampleMemes,
        pickerSendOnClick: false,
        pickerAttachImage: false,
      }),
    })

    const plugin = await h.loadPlugin()
    plugin.__test.clearHistoryCache()
    const slots = { registered: [], inject(_n, fn) { fn() }, register(meta, render) { this.registered.push({ meta, render }) } }
    plugin.apply({ get: (n) => (n === 'slots' ? slots : undefined), effect: () => {} })

    const triggerSlot = slots.registered.find((r) => r.meta.name === 'conversation.input.left')
    const overlaySlot = slots.registered.find((r) => r.meta.name === 'conversation.input.overlay')
    const drafts = []
    let useInputCount = 0
    const props = {
      inputActions: { setDraft: (t) => drafts.push(t), submit: () => {} },
      useInput: (sel) => { useInputCount++; return sel({ draft: '' }) },
    }

    // 关闭态：MemeBoardGate 0 次调用 useInput
    assert.equal(h.evalTree(overlaySlot.render(props)), null)
    assert.equal(useInputCount, 0)

    // 打开面板并加载数据
    const triggerTree = h.evalTree(triggerSlot.render(props))
    byClass(triggerTree, 'meme-trigger')[0].props.onClick({ preventDefault() {}, stopPropagation() {} })
    h.evalTree(overlaySlot.render(props))
    await h.flush(4)

    let tree = h.evalTree(overlaySlot.render(props))
    const modes = byClass(tree, 'mp-mode')
    assert.equal(modes.length, 3, '应有 全部 / 最近 / 收藏 三个模式胶囊')
    assert.ok(textOf(modes[0]).includes('全部') && modes[0].props.className.includes('on'))
    assert.equal(byClass(tree, 'mp-cell').length, 7)

    // 点击第 2 张的 ★ 按钮收藏：必须 stopPropagation 且不发送表情
    const cells = byClass(tree, 'mp-cell')
    const pinBtn = byClass(cells[1], 'mp-pin')[0]
    assert.ok(pinBtn, '格子内应渲染 ★ 收藏按钮')
    let pinStopped = false
    pinBtn.props.onClick({ preventDefault() {}, stopPropagation() { pinStopped = true } })
    assert.equal(pinStopped, true)
    assert.equal(drafts.length, 0, '点 ★ 收藏绝不能误发表情')

    // Alt+Click 第 3 张也应切换收藏而不发送
    cells[2].props.onClick({ altKey: true, preventDefault() {}, stopPropagation() {} })
    assert.equal(drafts.length, 0, 'Alt+Click 收藏绝不能误发表情')

    // 按 P 键收藏第 4 张
    cells[3].props.onKeyDown({ key: 'p', preventDefault() {}, stopPropagation() {} })
    assert.equal(drafts.length, 0, '按 P 键收藏绝不能误发表情')

    tree = h.evalTree(overlaySlot.render(props))
    assert.ok(textOf(byClass(tree, 'mp-mode')[2]).includes('3'), '收藏模式胶囊应显示计数 3')

    // 切到「收藏」模式：只显示 3 张收藏表情
    byClass(tree, 'mp-mode')[2].props.onClick()
    tree = h.evalTree(overlaySlot.render(props))
    assert.equal(byClass(tree, 'mp-cell').length, 3)

    // 切回「全部」，发送第 5 张并自动记入「最近」
    byClass(tree, 'mp-mode')[0].props.onClick()
    tree = h.evalTree(overlaySlot.render(props))
    await byClass(tree, 'mp-cell')[4].props.onClick()
    await new Promise((ok) => setTimeout(ok, 0))
    assert.deepEqual(drafts, ['[表情: 表情4]'])

    // 重新打开后切到「最近」模式，确认刚才发送的表情排首位
    byClass(h.evalTree(triggerSlot.render(props)), 'meme-trigger')[0].props.onClick({ preventDefault() {}, stopPropagation() {} })
    await h.flush(2)
    tree = h.evalTree(overlaySlot.render(props))
    assert.ok(textOf(byClass(tree, 'mp-mode')[1]).includes('1'), '最近模式胶囊应显示计数 1')
    byClass(tree, 'mp-mode')[1].props.onClick()
    tree = h.evalTree(overlaySlot.render(props))
    assert.equal(byClass(tree, 'mp-cell').length, 1)
    assert.equal(byClass(tree, 'mp-cell')[0].props['aria-label'], '表情4')

    // 切回「全部」，测试键盘网格导航（ArrowDown from search -> ArrowRight -> ArrowDown -> Home -> End）
    byClass(tree, 'mp-mode')[0].props.onClick()
    tree = h.evalTree(overlaySlot.render(props))

    const focusedIndices = []
    const mockCellEls = Array.from({ length: 7 }, (_, i) => ({
      isConnected: true,
      focus() { focusedIndices.push(i) },
      getBoundingClientRect: () => ({ left: (i % 5) * 84, top: Math.floor(i / 5) * 84, right: (i % 5) * 84 + 76, bottom: Math.floor(i / 5) * 84 + 76 }),
    }))
    const mockGridEl = { clientWidth: 448, children: mockCellEls }
    for (const el of mockCellEls) el.parentElement = mockGridEl

    // 从搜索框按 ArrowDown -> 跳到首个格子（索引 0）并展示悬浮预览
    h.docEl.querySelector = () => null
    const navCells = byClass(tree, 'mp-cell')
    // 通过 ref 回调把假格子挂进 cellRefsRef，让 .mp-search ArrowDown 能直接定位首个格子
    if (typeof navCells[0].props.ref === 'function') navCells[0].props.ref(mockCellEls[0])
    byClass(tree, 'mp-search')[0].props.onKeyDown({ key: 'ArrowDown', preventDefault() {}, stopPropagation() {} })
    assert.deepEqual(focusedIndices, [0], '搜索框按 ArrowDown 应跳到首个格子')
    let hoveredTree = h.evalTree(overlaySlot.render(props))
    assert.ok(textOf(byClass(hoveredTree, 'mp-hover')[0]).includes('表情0'), '搜索框 ArrowDown 后悬浮预览应展示首个格子')

    // 从格子 0 按 ArrowRight -> 聚焦格子 1 并刷新悬浮预览
    navCells[0].props.onKeyDown({ key: 'ArrowRight', currentTarget: mockCellEls[0], preventDefault() {}, stopPropagation() {} })
    assert.deepEqual(focusedIndices, [0, 1])
    hoveredTree = h.evalTree(overlaySlot.render(props))
    assert.ok(textOf(byClass(hoveredTree, 'mp-hover')[0]).includes('表情1'), '方向键导航后悬浮预览应跟随更新到 表情1')

    // 从格子 1 按 ArrowDown（5 列）-> 跳到格子 6
    navCells[1].props.onKeyDown({ key: 'ArrowDown', currentTarget: mockCellEls[1], preventDefault() {}, stopPropagation() {} })
    assert.deepEqual(focusedIndices, [0, 1, 6])
    hoveredTree = h.evalTree(overlaySlot.render(props))
    assert.ok(textOf(byClass(hoveredTree, 'mp-hover')[0]).includes('表情6'))

    // Home -> 0，End -> 6
    navCells[6].props.onKeyDown({ key: 'Home', currentTarget: mockCellEls[6], preventDefault() {}, stopPropagation() {} })
    navCells[0].props.onKeyDown({ key: 'End', currentTarget: mockCellEls[0], preventDefault() {}, stopPropagation() {} })
    assert.deepEqual(focusedIndices, [0, 1, 6, 0, 6])

    // 搜索框按 Escape：非空先清空，空再关闭
    byClass(tree, 'mp-search')[0].props.onChange({ target: { value: '表情1' } })
    tree = h.evalTree(overlaySlot.render(props))
    assert.equal(byClass(tree, 'mp-search')[0].props.value, '表情1')
    byClass(tree, 'mp-search')[0].props.onKeyDown({ key: 'Escape', preventDefault() {}, stopPropagation() {} })
    tree = h.evalTree(overlaySlot.render(props))
    assert.equal(byClass(tree, 'mp-search')[0].props.value, '', '非空搜索框按 Escape 应先清空搜索词')
    assert.equal(byClass(tree, 'meme-picker')[0].props.className.includes('mp-out'), false, '清空搜索词时面板仍保持打开')

    byClass(tree, 'mp-search')[0].props.onKeyDown({ key: 'Escape', preventDefault() {}, stopPropagation() {} })
    tree = h.evalTree(overlaySlot.render(props))
    assert.equal(byClass(tree, 'meme-picker')[0].props.className.includes('mp-out'), true, '搜索框为空后再按 Escape 应关闭面板')

    // 再次打开切到「收藏」tab → 彻底关闭卸载 → 再次打开应记住「收藏」tab（跨关闭与刷新）
    byClass(h.evalTree(triggerSlot.render(props)), 'meme-trigger')[0].props.onClick({ preventDefault() {}, stopPropagation() {} })
    await h.flush(2)
    tree = h.evalTree(overlaySlot.render(props))
    byClass(tree, 'mp-mode')[2].props.onClick()
    tree = h.evalTree(overlaySlot.render(props))
    assert.equal(byClass(tree, 'mp-mode')[2].props['aria-selected'], 'true')
    assert.equal(globalThis.localStorage.getItem(PICKER_TAB_STORAGE_KEY), 'pinned')

    // 关闭并等待超过 PICKER_HIDE_MS（140ms）彻底卸载 MemeBoardBody
    byClass(h.evalTree(triggerSlot.render(props)), 'meme-trigger')[0].props.onClick({ preventDefault() {}, stopPropagation() {} })
    await new Promise((ok) => setTimeout(ok, 180))
    assert.equal(h.evalTree(overlaySlot.render(props)), null, '完全关闭后 MemeBoardBody 应卸载')

    // 模拟刷新清内存缓存，再次打开悬浮窗应自动恢复「收藏」tab 且只展示 3 张收藏表情
    plugin.__test.clearHistoryCache()
    byClass(h.evalTree(triggerSlot.render(props)), 'meme-trigger')[0].props.onClick({ preventDefault() {}, stopPropagation() {} })
    await h.flush(2)
    tree = h.evalTree(overlaySlot.render(props))
    assert.equal(byClass(tree, 'mp-mode')[2].props['aria-selected'], 'true', '重新打开悬浮窗应记住上次的「收藏」tab')
    assert.equal(byClass(tree, 'mp-cell').length, 3, '恢复「收藏」tab 后应直接展示收藏表情')

    // 关闭悬浮大图预览（pickerHoverPreview: false）后，划过格子不再弹出 .mp-hover
    globalThis.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, packs: [{ id: 'p1', name: '测试库', count: sampleMemes.length }], memes: sampleMemes, pickerSendOnClick: false, pickerHoverPreview: false }),
    })
    byClass(h.evalTree(triggerSlot.render(props)), 'meme-trigger')[0].props.onClick({ preventDefault() {}, stopPropagation() {} })
    h.evalTree(overlaySlot.render(props))
    await new Promise((ok) => setTimeout(ok, 180))
    assert.equal(h.evalTree(overlaySlot.render(props)), null)
    byClass(h.evalTree(triggerSlot.render(props)), 'meme-trigger')[0].props.onClick({ preventDefault() {}, stopPropagation() {} })
    h.evalTree(overlaySlot.render(props))
    await h.flush(3)
    tree = h.evalTree(overlaySlot.render(props))
    const cell0 = byClass(tree, 'mp-cell')[0]
    cell0.props.onPointerEnter({ currentTarget: mockCellEls[0] })
    const noHoverTree = h.evalTree(overlaySlot.render(props))
    assert.equal(byClass(noHoverTree, 'mp-hover').length, 0, '关闭悬浮大图预览后划过表情不应弹出 .mp-hover')

    h.unmountAll()
  } finally {
    if (prevStorage === undefined) delete globalThis.localStorage
    else globalThis.localStorage = prevStorage
    clearHistoryCache()
  }
})

// ---------- 4. 批量多图上传队列（并发上限 2 AI 识别 + ObjectURL 全量释放） ----------

test('runWithConcurrency: 严格将并发度限制在 2 以内并保持结果顺序', async () => {
  const h = createHarness()
  const plugin = await h.loadPlugin()
  const { runWithConcurrency, BATCH_RECOGNIZE_CONCURRENCY } = plugin.__test
  assert.equal(BATCH_RECOGNIZE_CONCURRENCY, 2)
  let active = 0
  let maxActive = 0
  const out = await runWithConcurrency([10, 20, 30, 40, 50], 2, async (v) => {
    active++
    if (active > maxActive) maxActive = active
    await new Promise((ok) => setTimeout(ok, 8))
    active--
    return v * 2
  })
  assert.equal(maxActive, 2, '最大并发必须精确限制为 2')
  assert.deepEqual(out, [20, 40, 60, 80, 100])
})

test('批量上传队列: 多选文件进入队列、并发 2 AI 识别、单条移除/全部上传与 ObjectURL 零泄漏', async () => {
  const h = createHarness()
  const realCreateObjectURL = URL.createObjectURL
  const realRevokeObjectURL = URL.revokeObjectURL
  const realFileReader = globalThis.FileReader

  const createdUrls = []
  const revokedUrls = []
  URL.createObjectURL = (file) => {
    const u = 'blob:batch/' + (createdUrls.length + 1) + '/' + file.name
    createdUrls.push(u)
    return u
  }
  URL.revokeObjectURL = (u) => { revokedUrls.push(u) }
  globalThis.FileReader = class FakeReader {
    readAsDataURL() {
      this.result = 'data:image/png;base64,QUFB'
      setTimeout(() => { if (typeof this.onload === 'function') this.onload() }, 0)
    }
  }

  let recognizeActive = 0
  let recognizeMaxActive = 0
  const uploadedFiles = []
  const recognizeDeferred = []

  try {
    globalThis.fetch = async (url, init) => {
      const body = init && typeof init.body === 'string' ? JSON.parse(init.body) : null
      const reply = (data) => ({ ok: true, status: 200, json: async () => data, text: async () => JSON.stringify(data) })
      if (String(url).includes('remoteDir=1')) return reply({ ok: true, remoteDir: [] })
      if (body && body.op === 'getMemeRoot') {
        return reply({
          ok: true,
          memeRoot: '/packs/p1',
          packId: 'p1',
          packs: [{ id: 'p1', name: '主图库', count: 1, source: 'user', enabled: true }],
          remoteSubs: [],
        })
      }
      if (body && body.op === 'getRecognizeCatalog') return reply({ ok: true, providers: [], defaultSelection: null })
      if (body && body.op === 'recognize') {
        recognizeActive++
        if (recognizeActive > recognizeMaxActive) recognizeMaxActive = recognizeActive
        return new Promise((resolve) => {
          recognizeDeferred.push(() => {
            recognizeActive--
            if (body.fileName === 'c.png') {
              resolve(reply({ ok: false, error: '模型繁忙' }))
            } else {
              resolve(reply({ ok: true, tag: 'happy', caption: '识别-' + body.fileName, keywords: '猫' }))
            }
          })
        })
      }
      if (body && body.op === 'upload') {
        uploadedFiles.push({ fileName: body.fileName, tag: body.tag, caption: body.caption })
        return reply({
          ok: true,
          packId: 'p1',
          packs: [{ id: 'p1', name: '主图库', count: 1 + uploadedFiles.length, source: 'user', enabled: true }],
          meme: { path: 'memes/' + body.tag + '/' + body.fileName },
        })
      }
      return reply({ ok: true, total: 1, tags: ['happy'], packs: [{ id: 'p1', name: '主图库', count: 1 }], memes: [] })
    }

    const plugin = await h.loadPlugin()
    const slots = { registered: [], inject(_n, fn) { fn() }, register(meta, render) { this.registered.push({ meta, render }) } }
    plugin.apply({ get: (n) => (n === 'slots' ? slots : undefined), effect: () => {} })
    const panelSlot = slots.registered.find((r) => r.meta.name === 'settings.section' && r.meta.id === 'memes')
    const render = () => h.evalTree(panelSlot.render({ ctx: {} }))

    render()
    await h.flush(4)

    // 进入图库详情页并打开上传弹窗
    await byClass(render(), 'mk-card-open')[0].props.onClick()
    await h.flush(2)
    findButton(render(), '上传表情包').props.onClick()
    let tree = render()

    // 验证 <input type="file"> 开启了 multiple
    let fileInput = null
    walk(tree, (n) => { if (!fileInput && n.type === 'input' && n.props && n.props.type === 'file') fileInput = n })
    assert.ok(fileInput && fileInput.props.multiple === true, '文件输入框必须支持 multiple 多选')

    // 一次拖入 4 张合法图片 + 1 个非法文件
    const dz = byClass(tree, 'mm-dropzone')[0]
    dz.props.onDrop({
      preventDefault() {},
      stopPropagation() {},
      dataTransfer: { files: [{ name: 'a.png' }, { name: 'b.png' }, { name: 'c.png' }, { name: 'd.png' }, { name: 'bad.txt' }] },
    })
    tree = render()
    assert.equal(createdUrls.length, 4, '应为 4 张合法图片创建 ObjectURL')
    assert.equal(byClass(tree, 'mm-batch-item').length, 4, '批量队列应显示 4 条条目')

    // 移除第 4 条（d.png）-> 立即释放它的 ObjectURL
    const item4 = byClass(tree, 'mm-batch-item')[3]
    findButton(item4, '移除').props.onClick()
    tree = render()
    assert.equal(byClass(tree, 'mm-batch-item').length, 3)
    assert.deepEqual(revokedUrls, [createdUrls[3]], '移除单条必须立即 revokeObjectURL')

    // 发起「批量 AI 识别」：3 张图并发度不能超过 2
    const recPromise = findButton(tree, '批量 AI 识别').props.onClick()
    await new Promise((ok) => setTimeout(ok, 15))
    assert.equal(recognizeDeferred.length, 2, '同时在途的 recognize 请求不能超过 2 个')
    assert.equal(recognizeMaxActive, 2)

    // 放行前 2 个 -> 第 3 个开始
    recognizeDeferred.shift()()
    recognizeDeferred.shift()()
    await new Promise((ok) => setTimeout(ok, 15))
    assert.equal(recognizeDeferred.length, 1, '前两张完成后应立即补上第 3 张')
    recognizeDeferred.shift()()
    await recPromise

    tree = render()
    assert.equal(recognizeMaxActive, 2, '全过程最大并发严格为 2')
    const itemsAfterRec = byClass(tree, 'mm-batch-item')
    assert.ok(textOf(itemsAfterRec[0]).includes('就绪'))
    assert.ok(textOf(itemsAfterRec[1]).includes('就绪'))
    assert.ok(textOf(itemsAfterRec[2]).includes('失败') && textOf(itemsAfterRec[2]).includes('模型繁忙'))

    // 为失败的 c.png 手动补选分类后点击「全部上传 (3)」
    let cSelect = null
    walk(itemsAfterRec[2], (n) => { if (!cSelect && n.type === 'select') cSelect = n })
    cSelect.props.onChange({ target: { value: 'sad' } })
    tree = render()
    const uploadAllBtn = findButton(tree, '全部上传 (3)')
    assert.ok(uploadAllBtn, '应显示「全部上传 (3)」按钮')
    await uploadAllBtn.props.onClick()
    await h.flush(2)

    assert.equal(uploadedFiles.length, 3, '全部 3 张图都应完成上传')
    assert.deepEqual(uploadedFiles.map((f) => f.fileName), ['a.png', 'b.png', 'c.png'])
    assert.equal(uploadedFiles[0].caption, '识别-a.png')
    assert.equal(uploadedFiles[2].tag, 'sad')
    // 全部上传成功后自动关闭弹窗并释放剩余全部 ObjectURL
    assert.equal(byClass(render(), 'meme-modal').length, 0, '全部上传完成后应关闭上传弹窗')
    assert.equal(revokedUrls.length, 4, '全部 4 个 ObjectURL 必须 100% 释放')

    // 再次批量选图后直接卸载组件 -> 残留 ObjectURL 也必须 100% 释放
    findButton(render(), '上传表情包').props.onClick()
    let reopened = render()
    let reopenInput = null
    walk(reopened, (n) => { if (!reopenInput && n.type === 'input' && n.props && n.props.type === 'file') reopenInput = n })
    reopenInput.props.onChange({ target: { files: [{ name: 'e.png' }, { name: 'f.png' }], value: '' } })
    render()
    assert.equal(createdUrls.length, 6)
    h.unmountAll()
    assert.equal(revokedUrls.length, 6, '卸载时必须释放所有批量队列残留 ObjectURL')
  } finally {
    URL.createObjectURL = realCreateObjectURL
    URL.revokeObjectURL = realRevokeObjectURL
    globalThis.FileReader = realFileReader
  }
})

// ---------- 5. 图库健康体检弹窗（PackHealthModal） ----------

test('PackHealthModal: 图库体检 6 类统计、安全提示、一键清理噪声与失效记录', async () => {
  const h = createHarness()
  const posts = []
  let fixed = false

  globalThis.fetch = async (url, init) => {
    const body = init && typeof init.body === 'string' ? JSON.parse(init.body) : null
    if (body) posts.push(body)
    const reply = (data) => ({ ok: true, status: 200, json: async () => data, text: async () => JSON.stringify(data) })
    if (String(url).includes('remoteDir=1')) return reply({ ok: true, remoteDir: [] })
    if (body && body.op === 'getMemeRoot') {
      return reply({
        ok: true,
        memeRoot: '/packs/p1',
        packId: 'p1',
        packs: [{ id: 'p1', name: '待检图库', count: 12, source: 'user', enabled: true }],
        remoteSubs: [],
      })
    }
    if (body && body.op === 'getRecognizeCatalog') return reply({ ok: true, providers: [], defaultSelection: null })
    if (body && body.op === 'inspectPackHealth') {
      return reply({
        ok: true,
        packId: body.packId,
        total: 12,
        stats: fixed
          ? { exactDuplicates: 1, captionDuplicates: 1, weakCaptions: 1, boilerplateCount: 0, deadRows: 0, unindexedFiles: 0 }
          : { exactDuplicates: 1, captionDuplicates: 1, weakCaptions: 1, boilerplateCount: 3, deadRows: 2, unindexedFiles: 1 },
        exactDuplicates: [{ sha256: 'abcdef1234567890', paths: ['memes/happy/a.png', 'memes/happy/a_copy.png'] }],
        captionDuplicates: [{ caption: '无语', paths: ['memes/sad/1.png', 'memes/sad/2.png'] }],
        weakCaptions: [{ path: 'memes/daily/x.png', tag: 'daily', caption: '', reasons: ['empty_caption', 'missing_keywords'] }],
        boilerplateGroups: fixed ? [] : [{ tag: 'happy', words: ['可爱', '萌'], affectedRows: 3 }],
        deadRows: fixed ? [] : [{ path: 'memes/sad/gone.png', tag: 'sad' }],
        unindexedFiles: fixed ? [] : ['memes/happy/new.gif'],
      })
    }
    if (body && body.op === 'fixPackHealth') {
      fixed = true
      return reply({
        ok: true,
        prunedKeywords: 3,
        removedDead: 2,
        indexedNew: body.indexNewFiles ? 1 : 0,
        message: '已清理 3 条噪声词并移除 2 条失效记录',
        packs: [{ id: 'p1', name: '待检图库', count: 10, source: 'user', enabled: true }],
      })
    }
    return reply({ ok: true, total: 12, tags: ['happy'], packs: [{ id: 'p1', name: '待检图库', count: 12 }], memes: [] })
  }

  const plugin = await h.loadPlugin()
  const slots = { registered: [], inject(_n, fn) { fn() }, register(meta, render) { this.registered.push({ meta, render }) } }
  plugin.apply({ get: (n) => (n === 'slots' ? slots : undefined), effect: () => {} })
  const panelSlot = slots.registered.find((r) => r.meta.name === 'settings.section' && r.meta.id === 'memes')
  const render = () => h.evalTree(panelSlot.render({ ctx: {} }))

  render()
  await h.flush(4)

  // 进入详情页，点击「图库体检」
  await byClass(render(), 'mk-card-open')[0].props.onClick()
  await h.flush(2)
  const healthBtn = findButton(render(), '图库体检')
  assert.ok(healthBtn, 'PackDetailView 工具栏应有「图库体检」按钮')
  healthBtn.props.onClick()
  render()
  await h.flush(4)

  let tree = render()
  assert.ok(posts.some((p) => p.op === 'inspectPackHealth' && p.packId === 'p1'))
  const cards = byClass(tree, 'mm-health-card')
  assert.equal(cards.length, 6, '应展示 6 张体检汇总卡片')
  const modalText = textOf(byClass(tree, 'meme-modal')[0])
  assert.ok(modalText.includes('精确重复') && modalText.includes('描述撞名') && modalText.includes('模板噪音词'))
  assert.ok(modalText.includes('绝不会自动删除任何图片文件'), '必须明确提示重复文件不会被自动删除')
  assert.ok(modalText.includes('a_copy.png'), '默认明细列表应列出重复文件路径')

  // 切换到「模板噪音词」卡片查看明细
  cards[3].props.onClick()
  tree = render()
  assert.ok(textOf(byClass(tree, 'mm-health-list')[0]).includes('可爱 / 萌'))

  // 勾选「同时索引未入库图片」并点击「一键清理噪声与失效记录」
  let checkBox = null
  walk(tree, (n) => { if (!checkBox && n.type === 'input' && n.props && n.props.type === 'checkbox') checkBox = n })
  assert.ok(checkBox, '有未入库文件时应提供勾选框')
  checkBox.props.onChange({ target: { checked: true } })
  tree = render()

  await findButton(tree, '一键清理噪声与失效记录').props.onClick()
  await h.flush(4)
  tree = render()

  const fixCall = posts.find((p) => p.op === 'fixPackHealth')
  assert.deepEqual(fixCall, {
    op: 'fixPackHealth',
    packId: 'p1',
    pruneBoilerplate: true,
    removeDeadRows: true,
    indexNewFiles: true,
  })
  assert.ok(textOf(byClass(tree, 'meme-modal')[0]).includes('已清理 3 条噪声词并移除 2 条失效记录'))
  assert.equal(textOf(byClass(tree, 'mm-health-card')[3]).includes('0'), true, '清理后模板噪音词计数应刷新为 0')
  h.unmountAll()
})

// ---------- 6. 可选 L4 Embedding 设置 + 向量同步轮询 + 诊断报告复制 + 中英切换 ----------

test('SettingsTab: Embedding 默认关闭/不暴露明文 API Key/测试连通/同步进度轮询 + 诊断复制 + 语言切换', async () => {
  const h = createHarness()
  const posts = []
  const realSetInterval = globalThis.setInterval
  const realClearInterval = globalThis.clearInterval
  let pollFn = null
  let intervalsCleared = 0
  globalThis.setInterval = (fn) => { pollFn = fn; return 77 }
  globalThis.clearInterval = () => { intervalsCleared++; pollFn = null }

  const prevNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  let clipboardCopied = ''
  let clipboardFail = false

  let embedState = {
    embeddingEnabled: false,
    embeddingBaseUrl: 'http://127.0.0.1:11434/v1',
    embeddingModel: 'bge-m3',
    embeddingHasApiKey: true,
  }
  let savedLocale = 'auto'
  let jobPolls = 0

  try {
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        userAgent: 'Node.js/24',
        language: 'zh-CN',
        clipboard: {
          async writeText(txt) {
            if (clipboardFail) throw new Error('denied')
            clipboardCopied = txt
          },
        },
      },
    })

    globalThis.fetch = async (url, init) => {
      const body = init && typeof init.body === 'string' ? JSON.parse(init.body) : null
      if (body) posts.push(body)
      const reply = (data) => ({ ok: true, status: 200, json: async () => data, text: async () => JSON.stringify(data) })
      if (String(url).includes('remoteDir=1')) return reply({ ok: true, remoteDir: [] })
      if (body && body.op === 'getMemeRoot') {
        return reply({
          ok: true,
          memeRoot: '/packs/p1',
          packId: 'p1',
          packs: [{ id: 'p1', name: '图库A', count: 5, source: 'user', enabled: true }],
          remoteSubs: [],
          locale: savedLocale,
          ...embedState,
        })
      }
      if (body && body.op === 'getRecognizeCatalog') return reply({ ok: true, providers: [], defaultSelection: null })
      if (body && body.op === 'setEmbeddingConfig') {
        embedState = {
          embeddingEnabled: !!body.enabled,
          embeddingBaseUrl: body.baseUrl,
          embeddingModel: body.model,
          embeddingHasApiKey: body.clearApiKey ? false : (!!body.apiKey || embedState.embeddingHasApiKey),
        }
        return reply({
          ok: true,
          packs: [{ id: 'p1', name: '图库A', count: 5, source: 'user', enabled: true }],
          message: '语义检索配置已保存',
          ...embedState,
        })
      }
      if (body && body.op === 'testEmbedding') {
        return reply({ ok: true, dim: 1024, latencyMs: 42, model: body.model || 'bge-m3', message: 'Embedding 连通成功 (1024d · 42ms)' })
      }
      if (body && body.op === 'syncEmbeddings') {
        return reply({ ok: true, id: 'ej-1', state: 'running', total: 10, done: 0, embedded: 0, skipped: 0, failed: 0, message: '向量同步中' })
      }
      if (body && body.op === 'embeddingJobStatus') {
        jobPolls++
        if (jobPolls === 1) {
          return reply({ ok: true, id: 'ej-1', state: 'running', total: 10, done: 5, embedded: 4, skipped: 1, failed: 0, message: '向量同步中' })
        }
        return reply({ ok: true, id: 'ej-1', state: 'done', total: 10, done: 10, embedded: 9, skipped: 1, failed: 0, message: '向量同步完成' })
      }
      if (body && body.op === 'getDiagnostics') {
        return reply({ ok: true, report: { version: '0.2.0', embeddingEnabled: true }, text: 'dsh-meme v0.2.0\npath: ~/.dsh/memes\nkey: [REDACTED]' })
      }
      if (body && body.op === 'setLocale') {
        savedLocale = body.locale
        return reply({ ok: true, locale: savedLocale, message: 'Language updated' })
      }
      return reply({ ok: true, total: 0, tags: [], packs: [], memes: [] })
    }

    const plugin = await h.loadPlugin()
    const slots = { registered: [], inject(_n, fn) { fn() }, register(meta, render) { this.registered.push({ meta, render }) } }
    plugin.apply({ get: (n) => (n === 'slots' ? slots : undefined), effect: () => {} })
    const panelSlot = slots.registered.find((r) => r.meta.name === 'settings.section' && r.meta.id === 'memes')
    const render = () => h.evalTree(panelSlot.render({ ctx: {} }))

    render()
    await h.flush(4)

    // 切到设置页
    findButton(render(), '设置').props.onClick()
    let tree = render()

    // 验证 4 张分组卡片且首个 <select> 仍是 dirMode（不破坏旧测试）
    assert.equal(byClass(tree, 'mm-settings-group').length, 4)
    let firstSelect = null
    walk(tree, (n) => { if (!firstSelect && n.type === 'select') firstSelect = n })
    assert.equal(firstSelect.props.value, 'auto', '首个 select 必须保持为 dirMode')

    // Embedding 默认关闭，不渲染详细输入框
    const embedSection = byClass(tree, 'mm-embed-section')[0]
    assert.ok(embedSection, '图库源与识图卡片内应包含可选语义检索小节')
    assert.ok(textOf(embedSection).includes('默认关闭'))
    assert.equal(byClass(embedSection, 'mm-embed-panel').length, 0)

    // 打开 Embedding 开关 -> 展开配置项；API Key 框必须为空值且提示「已保存密钥，留空保持不变」
    const embedSwitch = byClass(embedSection, 'switch')[0]
    await embedSwitch.props.onClick()
    tree = render()
    const embedPanel = byClass(tree, 'mm-embed-panel')[0]
    assert.ok(embedPanel, '开启后应展开 Embedding 配置面板')

    let keyInput = null
    walk(embedPanel, (n) => { if (!keyInput && n.type === 'input' && n.props && n.props.type === 'password') keyInput = n })
    assert.ok(keyInput, 'API Key 必须使用 password 输入框')
    assert.equal(keyInput.props.value, '', '绝不能回显服务端原始密钥')
    assert.ok(keyInput.props.placeholder.includes('已保存密钥，留空保持不变'))

    // 输入新密钥并保存 -> 保存后草稿清空回 ''
    keyInput.props.onChange({ target: { value: 'sk-secret-new-key' } })
    tree = render()
    await findButton(byClass(tree, 'mm-embed-panel')[0], '保存').props.onClick()
    tree = render()
    const saveCall = posts.filter((p) => p.op === 'setEmbeddingConfig').slice(-1)[0]
    assert.equal(saveCall.apiKey, 'sk-secret-new-key')
    let keyInputAfter = null
    walk(byClass(tree, 'mm-embed-panel')[0], (n) => { if (!keyInputAfter && n.type === 'input' && n.props && n.props.type === 'password') keyInputAfter = n })
    assert.equal(keyInputAfter.props.value, '', '保存成功后必须立即清空本地密钥草稿')

    // 测试连通
    await findButton(byClass(tree, 'mm-embed-panel')[0], '测试连通').props.onClick()
    tree = render()
    assert.ok(textOf(byClass(tree, 'mm-embed-status')[0]).includes('1024d'))

    // 触发向量同步并轮询进度至 done
    await findButton(byClass(tree, 'mm-embed-panel')[0], '生成 / 增量更新向量').props.onClick()
    render()
    await h.flush(2)
    assert.equal(typeof pollFn, 'function', '运行中同步任务应启动轮询定时器')

    await pollFn()
    tree = render()
    assert.ok(textOf(byClass(tree, 'mm-embed-progress')[0]).includes('5/10'), '应实时展示同步进度 5/10')

    await pollFn()
    tree = render()
    await h.flush(2)
    assert.ok(textOf(byClass(tree, 'mm-embed-progress')[0]).includes('10/10'))
    assert.ok(intervalsCleared >= 1, '同步完成后必须清除轮询定时器')

    // 复制脱敏诊断报告：剪贴板成功路径
    await findButton(tree, '复制脱敏诊断报告').props.onClick()
    tree = render()
    assert.ok(clipboardCopied.includes('[REDACTED]'), '应将脱敏报告写入剪贴板')
    assert.ok(textOf(tree).includes('已复制脱敏诊断报告'))

    // 剪贴板不可用时：弹出兜底 Modal 展示脱敏报告
    clipboardFail = true
    await findButton(tree, '复制脱敏诊断报告').props.onClick()
    tree = render()
    const diagModal = byClass(tree, 'meme-modal')[0]
    assert.ok(diagModal, '剪贴板写入失败时应弹出兜底弹窗展示诊断报告')
    assert.ok(textOf(diagModal).includes('脱敏诊断报告'))
    let diagTa = null
    walk(diagModal, (n) => { if (!diagTa && n.type === 'textarea') diagTa = n })
    assert.ok(diagTa && diagTa.props.readOnly === true && diagTa.props.value.includes('[REDACTED]'))
    findButton(diagModal, '关闭').props.onClick()
    tree = render()

    // 语言选择器切到 English -> 立即发 setLocale 且标签页切换为英文
    let langSelect = null
    walk(tree, (n) => {
      if (!langSelect && n.type === 'select' && n.props && String(n.props['aria-label'] || '').includes('语言')) langSelect = n
    })
    assert.ok(langSelect, '网络与高级卡片内应有语言选择器')
    await langSelect.props.onChange({ target: { value: 'en' } })
    tree = render()
    assert.ok(posts.some((p) => p.op === 'setLocale' && p.locale === 'en'))
    const tabLabels = byClass(tree, 'mk-tab').map((b) => textOf(b))
    assert.ok(tabLabels[0].includes('Library') && tabLabels[1].includes('Discover') && tabLabels[2].includes('Settings'),
      '切换 English 后顶栏标签应立即变英文: ' + tabLabels.join(' | '))

    // 勾选「清除已保存密钥」后保存 -> 发送 clearApiKey: true 且清空 hasApiKey 状态
    let clearCheck = null
    walk(byClass(tree, 'mm-embed-panel')[0], (n) => {
      if (!clearCheck && n.type === 'input' && n.props && n.props.type === 'checkbox') clearCheck = n
    })
    assert.ok(clearCheck, '已保存密钥时应展示清除密钥复选框')
    clearCheck.props.onChange({ target: { checked: true } })
    tree = render()
    await findButton(byClass(tree, 'mm-embed-panel')[0], 'Save').props.onClick()
    tree = render()
    const clearCall = posts.filter((p) => p.op === 'setEmbeddingConfig').slice(-1)[0]
    assert.equal(clearCall.clearApiKey, true)
    assert.equal(clearCall.apiKey, '')

    // 关闭 Embedding 开关 -> 立即持久化 enabled: false 并收起详细配置
    await byClass(byClass(tree, 'mm-embed-section')[0], 'switch')[0].props.onClick()
    tree = render()
    const offCall = posts.filter((p) => p.op === 'setEmbeddingConfig').slice(-1)[0]
    assert.equal(offCall.enabled, false)
    assert.equal(byClass(tree, 'mm-embed-panel').length, 0)

    h.unmountAll()
  } finally {
    globalThis.setInterval = realSetInterval
    globalThis.clearInterval = realClearInterval
    if (prevNavigator) Object.defineProperty(globalThis, 'navigator', prevNavigator)
  }
})

// ---------- 7. 旧宿主优雅降级 & 选图器英文双语渲染 ----------

test('旧宿主降级与双语联动: 缺省新字段安全回退，旧宿主不支持体检优雅提示，选图器同步切换英文', async () => {
  const h = createHarness()
  globalThis.fetch = async (url, init) => {
    const u = String(url)
    const body = init && typeof init.body === 'string' ? JSON.parse(init.body) : null
    const reply = (data) => ({ ok: true, status: 200, json: async () => data, text: async () => JSON.stringify(data) })
    if (u.includes('packId=all')) {
      return reply({
        ok: true,
        packId: 'p1',
        locale: 'en',
        packs: [{ id: 'p1', name: 'Cat Pack', count: 2 }],
        memes: [
          { path: 'memes/happy/a.png', tag: 'happy', file_name: 'a.png', caption: 'Happy Cat', keywords: '', url: '/dsh-memes/p1/memes/happy/a.png' },
          { path: 'memes/sleep/b.png', tag: 'sleep', file_name: 'b.png', caption: 'Sleepy Dog', keywords: '', url: '/dsh-memes/p1/memes/sleep/b.png' },
        ],
        pickerSendOnClick: false,
      })
    }
    if (u.includes('remoteDir=1')) return reply({ ok: true, remoteDir: [] })
    if (body && body.op === 'getMemeRoot') {
      // 旧宿主：不返回 locale 和任何 embedding* 字段
      return reply({ ok: true, packId: 'p1', packs: [{ id: 'p1', name: '旧库', count: 1, enabled: true }], remoteSubs: [] })
    }
    if (body && body.op === 'getRecognizeCatalog') return reply({ ok: true, providers: [], defaultSelection: null })
    if (body && body.op === 'inspectPackHealth') return reply({ ok: false, error: 'unknown op' })
    return reply({ ok: true, total: 1, tags: ['happy'], packs: [{ id: 'p1', name: '旧库', count: 1 }], memes: [] })
  }

  const plugin = await h.loadPlugin()
  const slots = { registered: [], inject(_n, fn) { fn() }, register(meta, render) { this.registered.push({ meta, render }) } }
  plugin.apply({ get: (n) => (n === 'slots' ? slots : undefined), effect: () => {} })

  // 1) 旧宿主管理面板：缺省字段不崩溃，打开图库体检优雅展示错误提示
  const panelSlot = slots.registered.find((r) => r.meta.name === 'settings.section' && r.meta.id === 'memes')
  const renderPanel = () => h.evalTree(panelSlot.render({ ctx: {} }))
  renderPanel()
  await h.flush(4)
  await byClass(renderPanel(), 'mk-card-open')[0].props.onClick()
  await h.flush(2)
  findButton(renderPanel(), '图库体检').props.onClick()
  renderPanel()
  await h.flush(4)
  assert.ok(textOf(byClass(renderPanel(), 'meme-modal')[0]).includes('unknown op'), '旧宿主返回 unknown op 时应在弹窗内优雅报错')

  // 2) 选图器收到 locale: 'en' 时立即渲染英文模式胶囊、筛选文案与英文情绪标签
  const triggerSlot = slots.registered.find((r) => r.meta.name === 'conversation.input.left')
  const overlaySlot = slots.registered.find((r) => r.meta.name === 'conversation.input.overlay')
  const props = { inputActions: { setDraft() {}, submit() {} }, useInput: (sel) => sel({ draft: '' }) }
  byClass(h.evalTree(triggerSlot.render(props)), 'meme-trigger')[0].props.onClick({ preventDefault() {}, stopPropagation() {} })
  h.evalTree(overlaySlot.render(props))
  await h.flush(4)
  let pickerTree = h.evalTree(overlaySlot.render(props))
  const modeTexts = byClass(pickerTree, 'mp-mode').map((m) => textOf(m))
  assert.ok(modeTexts[0].includes('All') && modeTexts[1].includes('Recent') && modeTexts[2].includes('Pinned'),
    '英文模式下选图器模式胶囊应显示 All/Recent/Pinned: ' + modeTexts.join(' | '))
  assert.ok(textOf(byClass(pickerTree, 'mp-count')[0]).includes('2 memes'))

  // 展开筛选并检查英文情绪名（Happy / Sleepy）
  byClass(pickerTree, 'mp-toggle')[0].props.onClick()
  pickerTree = h.evalTree(overlaySlot.render(props))
  const filterText = textOf(byClass(pickerTree, 'mp-filters')[0])
  assert.ok(filterText.includes('Happy') && filterText.includes('Sleepy'), '英文筛选区应显示英文情绪标签: ' + filterText)

  h.unmountAll()
})
