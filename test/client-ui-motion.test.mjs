import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

/**
 * 客户端 UI 与动效回归测试（Tactile Sticker Drawer）：
 * 覆盖：
 *   1. DSH `--dsw-alias-*` 双主题派生 token、零硬编码纯色背景与全量 `prefers-reduced-motion` 覆盖；
 *   2. 硬不变式守护（#69 / #70 / #71 / #74 / #77：`.meme-picker` 自身无 transform/animation、三层 z-index 原样）；
 *   3. 快捷面板加载骨架屏 shimmer、筛选旋转箭头、`.mp-cell` 键盘 Enter/Space 选图与聚焦预览；
 *   4. 设置页 4 张分组卡片（.mm-settings-group）与开关键盘交互；
 *   5. 面板分段标签页、PackCard `.is-enabled`、以及通用弹窗 `Escape` 键关闭；
 *   6. 上传弹窗拖拽上传区（.mm-dropzone / .is-dragover / drop）；
 *   7. 全屏看图键盘 `+`/`=`/`-`/`0` 缩放、实时缩放百分比胶囊、关闭时不吞键。
 */

import { PANEL_CSS, PICKER_CSS, ZOOM_CSS, LAYOUT_CSS } from '../src/client/styles/index.js'

const clientSource = readFileSync(new URL('../client.js', import.meta.url), 'utf8')

// ---- 带事件监听派发的轻量 React + DOM 测试框架 ----
function createUiHarness() {
  let hookStack = []
  let stateCells = new Map()
  let refCells = new Map()
  let memoCells = new Map()
  let effectCells = new Map()
  let effectQueue = []
  let docListeners = []
  let appendedStyles = []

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

  const makeEl = (tag = 'div') => ({
    tagName: String(tag).toUpperCase(),
    style: {},
    dataset: {},
    attrs: {},
    children: [],
    parentNode: null,
    textContent: '',
    src: '',
    alt: '',
    inSlot: false,
    _ls: [],
    appendChild(child) { child.parentNode = this; this.children.push(child); return child },
    removeChild(child) {
      const at = this.children.indexOf(child)
      if (at >= 0) this.children.splice(at, 1)
      child.parentNode = null
      return child
    },
    remove() { if (this.parentNode) this.parentNode.removeChild(this) },
    setAttribute(k, v) { this.attrs[k] = String(v) },
    getAttribute(k) { return k in this.attrs ? this.attrs[k] : null },
    replaceWith() {},
    click() {},
    insertBefore() {},
    addEventListener(type, fn) { this._ls.push({ type, fn }) },
    removeEventListener(type, fn) { this._ls = this._ls.filter((l) => l.fn !== fn) },
    fire(type, ev) { for (const l of this._ls.filter((x) => x.type === type)) l.fn(ev) },
    closest(sel) {
      const s = String(sel)
      if (s.includes('data-meme-img')) return 'data-meme-img' in this.attrs ? this : null
      if (s.includes('conversation.chat.node')) return this.inSlot ? {} : null
      return null
    },
  })

  const bodyEl = makeEl('body')
  const docEl = {
    body: bodyEl,
    head: { appendChild: (el) => { appendedStyles.push(el); return el } },
    documentElement: makeEl('html'),
    createElement: (tag) => makeEl(tag),
    createElementNS: (_ns, tag) => makeEl(tag),
    createDocumentFragment: () => makeEl('fragment'),
    createTextNode: (v) => ({ nodeType: 3, nodeValue: String(v || '') }),
    createTreeWalker: () => ({ nextNode: () => null }),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener(type, fn, capture) { docListeners.push({ type, fn, capture: !!capture }) },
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

  const flush = async (rounds = 4) => {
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

  let seq = 0
  const loadPlugin = async () => {
    docListeners = []
    appendedStyles = []
    bodyEl.children = []
    delete docEl.__dshMemeZoom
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
    await import('../client.js?uimotion=' + Date.now() + '-' + (++seq))
    return plugin
  }

  return {
    React, docEl, bodyEl, makeEl, fireDoc, evalTree, flush, unmountAll, loadPlugin,
    getDocListeners: () => docListeners.slice(),
    getAppendedStyles: () => appendedStyles.slice(),
  }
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

// ---------- 1. 样式 Token、双主题适配、prefers-reduced-motion 与硬不变式 ----------

test('样式表派生自 DSH --dsw-alias-* token，无硬编码亮/暗背景，且完整覆盖 prefers-reduced-motion', () => {
  for (const [name, css] of [['PANEL_CSS', PANEL_CSS], ['PICKER_CSS', PICKER_CSS]]) {
    assert.ok(css.includes('--mm-ease-spring:cubic-bezier(0.22,1,0.36,1)'), name + ' 应定义弹簧曲线 token')
    assert.ok(css.includes('--mm-ease-bounce:cubic-bezier(0.34,1.56,0.64,1)'), name + ' 应定义回弹曲线 token')
    assert.ok(css.includes('backdrop-filter:blur(18px) saturate(1.25)'), name + ' 应使用玻璃态背景模糊')
    assert.ok(css.includes('color-mix(in srgb,var(--dsw-alias-'), name + ' 应从 DSH token 经 color-mix 派生色值')
    assert.ok(css.includes(':focus-visible'), name + ' 应提供清晰的 focus-visible 聚焦环')
    assert.ok(!/background(?:-color)?:(?:#fff|#ffffff|#000|#000000|#111|#222|#f[0-9a-f]{2,5})\b/i.test(css),
      name + ' 不应硬编码仅适配单主题的纯白/纯黑背景')
  }

  // 三份含动效的样式表全部包含 prefers-reduced-motion:reduce 且显式关闭动画与过渡
  for (const [name, css] of [['PANEL_CSS', PANEL_CSS], ['PICKER_CSS', PICKER_CSS], ['ZOOM_CSS', ZOOM_CSS]]) {
    const rmMatch = css.match(/@media\s*\(prefers-reduced-motion\s*:\s*reduce\)\{[\s\S]*\}$/)
    assert.ok(rmMatch, name + ' 必须包含 @media (prefers-reduced-motion:reduce) 降级规则')
    assert.ok(rmMatch[0].includes('animation:none'), name + ' reduced-motion 应关闭 animation')
    assert.ok(rmMatch[0].includes('transition:none'), name + ' reduced-motion 应关闭 transition')
  }

  // 验证新增 keyframes 存在
  for (const kf of ['mp-picker-in', 'mp-picker-out', 'mp-filters-in', 'mp-hover-in', 'mp-shimmer']) {
    assert.ok(PICKER_CSS.includes('@keyframes ' + kf), 'PICKER_CSS 缺少关键帧 ' + kf)
  }
  for (const kf of ['mp-tab-in', 'mp-notice-in', 'mm-mask-in', 'mm-modal-in', 'mk-sheen', 'mk-slide']) {
    assert.ok(PANEL_CSS.includes('@keyframes ' + kf), 'PANEL_CSS 缺少关键帧 ' + kf)
  }
  for (const kf of ['meme-chat-in', 'mm-zoom-bg-in', 'mm-zoom-img-in']) {
    assert.ok(ZOOM_CSS.includes('@keyframes ' + kf), 'ZOOM_CSS 缺少关键帧 ' + kf)
  }
  assert.ok(LAYOUT_CSS.includes('[data-meme-layout="stacked"]'))
})

test('硬不变式守护（#69 / #70 / #71 / #74 / #77）：.meme-picker 无 transform/animation，z-index 与 loader 完整', () => {
  // #70 / #77: .meme-picker 自身声明块绝不能包含 transform 或 animation
  const pickerRule = PICKER_CSS.match(/\.meme-picker\{([^}]*)\}/)
  assert.ok(pickerRule, '应找到 .meme-picker 规则')
  assert.ok(pickerRule[1].includes('position:absolute'), '.meme-picker 保持 position:absolute')
  assert.ok(pickerRule[1].includes('bottom:calc(100% + 8px)'), '.meme-picker 保持 bottom:calc(100% + 8px)')
  assert.ok(pickerRule[1].includes('box-sizing:border-box'), '.meme-picker 保持 box-sizing:border-box')
  assert.ok(pickerRule[1].includes('z-index:2147481000'), '.meme-picker 保持 z-index:2147481000')
  assert.equal(/\btransform\s*:/.test(pickerRule[1]), false, '.meme-picker 自身绝不能带 transform（#70/#77）')
  assert.equal(/\banimation\s*:/.test(pickerRule[1]), false, '.meme-picker 自身绝不能带 animation（#70/#77）')

  // #74: .mp-hover 保持 z-index:2147482000 且自身无 transform（保证 alignPreviewElement 测量精准）
  const hoverRule = PICKER_CSS.match(/\.meme-picker \.mp-hover\{([^}]*)\}/)
  assert.ok(hoverRule, '应找到 .meme-picker .mp-hover 规则')
  assert.ok(hoverRule[1].includes('z-index:2147482000'))
  assert.equal(/\btransform\s*:/.test(hoverRule[1]), false, '.mp-hover 外壳不带 transform，动效由 .mp-hover-card 承载')

  // #69 / #71 / #74 on built client.js
  assert.ok(clientSource.includes("window.__ModuleLoader__.load({ id: 'dsh-meme', factory:"), 'client.js 保留 #69 load 字面量')
  assert.ok(clientSource.includes('z-index:2147483000'), 'client.js 保留 #74 全屏看图层级')
  assert.equal(ZOOM_CSS.includes('[data-chat-flow]'), false, 'ZOOM_CSS 不得引入 [data-chat-flow]（#44）')
})

// ---------- 2. 快捷发图面板：骨架屏 shimmer、筛选旋转箭头、键盘选图 ----------

test('快捷面板：加载中渲染 .mp-skeleton-grid 骨架屏与无障碍状态文案，加载后支持键盘 Enter/Space 选图与聚焦预览', async () => {
  const h = createUiHarness()
  let resolveFetch = null
  globalThis.fetch = async (url) => {
    if (String(url).includes('/dsh-memes-api')) {
      return new Promise((resolve) => {
        resolveFetch = () => resolve({
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            packId: 'p1',
            packs: [{ id: 'p1', name: '测试包', count: 2 }],
            memes: [
              { path: 'memes/happy/a.png', tag: 'happy', file_name: 'a.png', caption: '开心猫', keywords: '', url: '/dsh-memes/p1/memes/happy/a.png' },
              { path: 'memes/sad/b.png', tag: 'sad', file_name: 'b.png', caption: '委屈狗', keywords: '', url: '/dsh-memes/p1/memes/sad/b.png' },
            ],
            pickerSendOnClick: false,
            pickerAttachImage: false,
            pickerHoverPreview: true,
          }),
        })
      })
    }
    return { ok: true, status: 200, json: async () => ({ ok: true }) }
  }

  const plugin = await h.loadPlugin()
  const slots = { registered: [], inject(_n, fn) { fn() }, register(meta, render) { this.registered.push({ meta, render }) } }
  plugin.apply({ get: (n) => (n === 'slots' ? slots : undefined), effect: () => {} })

  const triggerSlot = slots.registered.find((r) => r.meta.name === 'conversation.input.left')
  const overlaySlot = slots.registered.find((r) => r.meta.name === 'conversation.input.overlay')
  const drafts = []
  const props = {
    inputActions: { setDraft: (t) => drafts.push(t), submit: () => {} },
    useInput: (sel) => sel({ draft: '' }),
  }

  // 点击触发按钮打开面板
  const btnTree = h.evalTree(triggerSlot.render(props))
  const triggerBtn = byClass(btnTree, 'meme-trigger')[0]
  assert.ok(triggerBtn, '应渲染 .meme-trigger 触发按钮')
  assert.equal(triggerBtn.props['aria-expanded'], 'false')
  triggerBtn.props.onClick({ preventDefault() {}, stopPropagation() {} })

  // 尚未加载完成：渲染骨架屏 .mp-skeleton-grid 与 12 个 .mp-skeleton + '加载中…'
  const loadingTree = h.evalTree(overlaySlot.render(props))
  assert.equal(byClass(loadingTree, 'mp-skeleton-grid').length, 1, '加载中应渲染 .mp-skeleton-grid')
  assert.equal(byClass(loadingTree, 'mp-skeleton').length, 12, '加载中应渲染 12 张骨架卡片')
  assert.ok(textOf(loadingTree).includes('加载中…'), '加载态应保留无障碍可读文案「加载中…」')

  // 跑挂载 effect 并放行 fetch
  await h.flush(2)
  assert.ok(resolveFetch, '应发起 /dsh-memes-api 请求')
  resolveFetch()
  await h.flush(4)

  const readyTree = h.evalTree(overlaySlot.render(props))
  assert.equal(byClass(readyTree, 'mp-skeleton-grid').length, 0, '加载完成后骨架屏应消失')

  // 筛选开关：初始无 .open，点击后挂上 .open 且展开 .mp-filters
  const toggleBtn = byClass(readyTree, 'mp-toggle')[0]
  assert.ok(toggleBtn, '应有筛选开关')
  assert.equal(toggleBtn.props.className.includes('open'), false)
  toggleBtn.props.onClick()
  const expandedTree = h.evalTree(overlaySlot.render(props))
  assert.equal(byClass(expandedTree, 'mp-toggle')[0].props.className.includes('open'), true, '展开后 .mp-toggle 应带 .open 驱动箭头旋转')
  assert.equal(byClass(expandedTree, 'mp-filters').length, 1, '展开后应渲染 .mp-filters')

  // .mp-cell 键盘聚焦 + 悬停预览卡片 + Enter/Space 选图
  const cells = byClass(expandedTree, 'mp-cell')
  assert.equal(cells.length, 2)
  assert.equal(cells[0].props.tabIndex, 0, '.mp-cell 应可通过 Tab 聚焦')
  assert.equal(cells[0].props.role, 'button')
  assert.equal(cells[0].props.title, undefined, '.mp-cell 保持不挂原生 title')

  cells[0].props.onFocus({
    currentTarget: { isConnected: true, getBoundingClientRect: () => ({ left: 10, top: 10, right: 86, bottom: 86 }) },
  })
  const focusedTree = h.evalTree(overlaySlot.render(props))
  assert.equal(byClass(focusedTree, 'mp-hover').length, 1, '聚焦 .mp-cell 应展示悬浮预览')
  assert.equal(byClass(focusedTree, 'mp-hover-card').length, 1, '悬浮预览内部由 .mp-hover-card 承载毛玻璃动效')

  // Enter 键选第一张
  let enterPrevented = false
  cells[0].props.onKeyDown({ key: 'Enter', preventDefault() { enterPrevented = true } })
  await new Promise((ok) => setTimeout(ok, 0))
  assert.equal(enterPrevented, true, 'Enter 选图应 preventDefault')
  assert.deepEqual(drafts, ['[表情: 开心猫]'], 'Enter 应触发选图写入草稿')

  // 重新打开并用 Space 键选第二张
  triggerBtn.props.onClick({ preventDefault() {}, stopPropagation() {} })
  const reopened = h.evalTree(overlaySlot.render(props))
  let spacePrevented = false
  byClass(reopened, 'mp-cell')[1].props.onKeyDown({ key: ' ', preventDefault() { spacePrevented = true } })
  await new Promise((ok) => setTimeout(ok, 0))
  assert.equal(spacePrevented, true, 'Space 选图应 preventDefault')
  assert.deepEqual(drafts, ['[表情: 开心猫]', '[表情: 委屈狗]'], 'Space 应触发选图写入草稿')

  h.unmountAll()
})

// ---------- 3. 设置页分组卡片、PackCard 高亮、弹窗 Escape 关闭与上传拖拽 ----------

test('管理面板：4 张设置分组卡片、PackCard .is-enabled、弹窗 Escape 关闭与上传区拖拽导入', async () => {
  const h = createUiHarness()
  const realCreateObjectURL = URL.createObjectURL
  const realRevokeObjectURL = URL.revokeObjectURL
  const realFileReader = globalThis.FileReader

  const createdUrls = []
  URL.createObjectURL = (f) => { const u = 'blob:drop/' + f.name; createdUrls.push(u); return u }
  URL.revokeObjectURL = () => {}
  globalThis.FileReader = class {
    readAsDataURL() {
      this.result = 'data:image/png;base64,QUFB'
      setTimeout(() => { if (typeof this.onload === 'function') this.onload() }, 0)
    }
  }

  try {
    globalThis.fetch = async (url, init) => {
      const u = String(url)
      const body = init && typeof init.body === 'string' ? JSON.parse(init.body) : null
      const reply = (data) => ({ ok: true, status: 200, json: async () => data, text: async () => JSON.stringify(data) })
      if (u.includes('remoteDir=1')) {
        return reply({
          ok: true,
          remoteDir: [{ id: 'r1', name: '远程图库', version: '1.0.0', count: 10, archiveUrl: 'https://example.com/r1.zip' }],
        })
      }
      if (body && body.op === 'getMemeRoot') {
        return reply({
          ok: true,
          memeRoot: '/packs/p1',
          packId: 'p1',
          packs: [
            { id: 'p1', name: '已启用包', count: 2, source: 'user', enabled: true, cover: '/dsh-memes/p1/memes/happy/a.png' },
            { id: 'p2', name: '未启用包', count: 1, source: 'user', enabled: false, cover: '/dsh-memes/p2/memes/happy/b.png' },
          ],
          enabledPacks: ['p1'],
          remoteSubs: [],
          sendMode: 'auto',
          sendGear: 'auto',
          pickerSendOnClick: true,
          layoutMode: 'inline',
          promptEnabled: true,
          qqSendResize: false,
          qqSendEdge: 300,
        })
      }
      if (body && body.op === 'getRecognizeCatalog') {
        return reply({ ok: true, providers: [], defaultSelection: null })
      }
      return reply({
        ok: true,
        total: 1,
        tags: ['happy'],
        packId: 'p1',
        packs: [{ id: 'p1', name: '已启用包', count: 2 }],
        memes: [{ path: 'memes/happy/a.png', tag: 'happy', file_name: 'a.png', caption: '猫猫', keywords: '', url: '/dsh-memes/p1/memes/happy/a.png' }],
      })
    }

    const plugin = await h.loadPlugin()
    const slots = { registered: [], inject(_n, fn) { fn() }, register(meta, render) { this.registered.push({ meta, render }) } }
    plugin.apply({ get: (n) => (n === 'slots' ? slots : undefined), effect: () => {} })
    const panelSlot = slots.registered.find((r) => r.meta.name === 'settings.section' && r.meta.id === 'memes')
    const render = () => h.evalTree(panelSlot.render({ ctx: {} }))

    render()
    await h.flush(4)
    const libraryTree = render()

    // 分段标签栏计数徽标与 PackCard .is-enabled
    assert.ok(byClass(libraryTree, 'mk-tab-badge').length >= 1, '标签栏应展示计数徽标')
    assert.equal(byClass(libraryTree, 'mk-tab-pane').length, 1, '标签页内容应包在 .mk-tab-pane 内实现切页淡入')
    const cards = byClass(libraryTree, 'mk-card')
    assert.equal(cards.length, 2)
    assert.equal(cards[0].props.className.includes('is-enabled'), true, '已启用图库卡片应带 .is-enabled 高亮')
    assert.equal(cards[1].props.className.includes('is-enabled'), false, '未启用图库卡片不带 .is-enabled')

    // 切到设置页，验证 4 张分组卡片及归属设置项
    findButton(libraryTree, '设置').props.onClick()
    const settingsTree = render()
    const groups = byClass(settingsTree, 'mm-settings-group')
    assert.equal(groups.length, 4, '设置页应组织为 4 张分组卡片')
    const groupText = (id) => {
      const g = groups.find((node) => node.props['data-settings-group'] === id)
      assert.ok(g, '应存在设置分组卡片 ' + id)
      assert.equal(byClass(g, 'mm-group-head').length, 1, id + ' 应包含 .mm-group-head')
      return textOf(g)
    }
    const strategyText = groupText('strategy')
    assert.ok(strategyText.includes('发图与斗图策略') && strategyText.includes('发送方式') && strategyText.includes('主动发图') && strategyText.includes('陪伴提示词'))
    const pickerText = groupText('picker')
    assert.ok(pickerText.includes('快捷发图与展示') && pickerText.includes('快捷发图') && pickerText.includes('表情排布') && pickerText.includes('QQ 发图尺寸'))
    const sourceText = groupText('source')
    assert.ok(sourceText.includes('图库源与识图') && sourceText.includes('图库目录源') && sourceText.includes('扫描目录') && sourceText.includes('识图模型'))
    const advancedText = groupText('advanced')
    assert.ok(advancedText.includes('网络与高级') && advancedText.includes('局域网访问图库') && advancedText.includes('Agent 说明'))

    // 设置页开关键盘 Space 切换校验
    const pickerSwitch = byClass(settingsTree, 'switch').find((n) => String(n.props.title || '').includes('点表情'))
    assert.ok(pickerSwitch, '应找到快捷发图开关')
    assert.equal(pickerSwitch.props.role, 'switch')
    assert.equal(pickerSwitch.props.tabIndex, 0)
    assert.equal(pickerSwitch.props['aria-checked'], 'true')
    let spacePrevented = false
    pickerSwitch.props.onKeyDown({ key: ' ', preventDefault() { spacePrevented = true } })
    assert.equal(spacePrevented, true, '开关按 Space 应 preventDefault')

    // 打开「陪伴提示词」弹窗 -> Escape 关闭
    findButton(settingsTree, '编辑提示词').props.onClick()
    let modalTree = render()
    await h.flush(2)
    assert.equal(byClass(modalTree, 'meme-modal').length, 1, '应打开弹窗')
    h.fireDoc('keydown', { key: 'Escape', preventDefault() {}, stopPropagation() {} })
    modalTree = render()
    assert.equal(byClass(modalTree, 'meme-modal').length, 0, '按 Escape 应关闭弹窗')

    // 回到图库 -> 打开「已启用包」详情页 -> 打开上传弹窗 -> 测试拖拽区与 Escape 关闭
    findButton(modalTree, '图库').props.onClick()
    const lib2 = render()
    await byClass(lib2, 'mk-card-open')[0].props.onClick()
    await h.flush(2)
    const detailTree = render()
    assert.equal(byClass(detailTree, 'meme-thumb-wrap').length, 1, '表情卡片缩略图应包在 .meme-thumb-wrap 支持悬浮微放大')

    findButton(detailTree, '上传表情包').props.onClick()
    let upTree = render()
    await h.flush(2)
    let dz = byClass(upTree, 'mm-dropzone')[0]
    assert.ok(dz, '上传弹窗应渲染 .mm-dropzone 拖拽上传区')
    assert.equal(dz.props.className.includes('is-dragover'), false)

    // dragOver -> is-dragover 激活
    dz.props.onDragOver({ preventDefault() {}, stopPropagation() {} })
    upTree = render()
    dz = byClass(upTree, 'mm-dropzone')[0]
    assert.equal(dz.props.className.includes('is-dragover'), true, '拖入悬停时应激活 .is-dragover 态')

    // 拖拽非图片文件应给出格式提示，不进入预览
    dz.props.onDrop({
      preventDefault() {},
      stopPropagation() {},
      dataTransfer: { files: [{ name: 'notes.txt' }] },
    })
    upTree = render()
    assert.ok(textOf(upTree).includes('仅支持 jpg/png/gif/webp'), '拖入非图片扩展名应提示仅支持常见图片格式')

    // drop 合法图片 -> 取消 dragover、创建预览、进入 has-file
    dz.props.onDrop({
      preventDefault() {},
      stopPropagation() {},
      dataTransfer: { files: [{ name: 'dropped.png' }] },
    })
    await new Promise((ok) => setTimeout(ok, 10))
    upTree = render()
    dz = byClass(upTree, 'mm-dropzone')[0]
    assert.equal(dz.props.className.includes('is-dragover'), false, '松手投放后应清除 .is-dragover')
    assert.equal(dz.props.className.includes('has-file'), true, '成功拖入图片后应进入 .has-file 预览态')
    assert.ok(textOf(upTree).includes('dropped.png'), '应显示拖入的文件名')
    assert.deepEqual(createdUrls, ['blob:drop/dropped.png'])

    // 上传弹窗也支持 Escape 关闭
    h.fireDoc('keydown', { key: 'Escape', preventDefault() {}, stopPropagation() {} })
    assert.equal(byClass(render(), 'meme-modal').length, 0, '上传弹窗按 Escape 应关闭')

    h.unmountAll()
  } finally {
    URL.createObjectURL = realCreateObjectURL
    URL.revokeObjectURL = realRevokeObjectURL
    globalThis.FileReader = realFileReader
  }
})

test('Modal 在 closeDisabled=true（提交保存中）时忽略 Escape，避免中断操作', async () => {
  const h = createUiHarness()
  let resolveCreate = null
  globalThis.fetch = async (url, init) => {
    const body = init && typeof init.body === 'string' ? JSON.parse(init.body) : null
    const reply = (data) => ({ ok: true, status: 200, json: async () => data, text: async () => JSON.stringify(data) })
    if (String(url).includes('remoteDir=1')) return reply({ ok: true, remoteDir: [] })
    if (body && body.op === 'getMemeRoot') return reply({ ok: true, packId: 'p1', packs: [{ id: 'p1', name: '包一', count: 1, enabled: true }], remoteSubs: [] })
    if (body && body.op === 'getRecognizeCatalog') return reply({ ok: true, providers: [], defaultSelection: null })
    if (body && body.op === 'createMemePack') {
      return new Promise((resolve) => {
        resolveCreate = () => resolve(reply({ ok: true, packId: 'new-pack', packs: [{ id: 'p1', name: '包一', count: 1, enabled: true }, { id: 'new-pack', name: '新图库', count: 0, enabled: true }], remoteSubs: [] }))
      })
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

  // 打开新建图包库弹窗并填好合法名称
  findButton(render(), '新建图包库').props.onClick()
  let tree = render()
  await h.flush(2)
  let nameInput = null
  walk(tree, (n) => { if (!nameInput && n.type === 'input' && String((n.props || {}).placeholder || '').includes('大肥鱼')) nameInput = n })
  nameInput.props.onChange({ target: { value: '新图库' } })
  tree = render()

  // 点击「创建并切换」进入 packSaving=true（closeDisabled=true），挂起请求
  const savePromise = findButton(tree, '创建并切换').props.onClick()
  tree = render()
  await h.flush(2)
  assert.equal(byClass(tree, 'meme-modal').length, 1)

  // 此时按 Escape 必须被忽略
  h.fireDoc('keydown', { key: 'Escape', preventDefault() {}, stopPropagation() {} })
  assert.equal(byClass(render(), 'meme-modal').length, 1, 'closeDisabled=true 时按 Escape 不得关闭弹窗')

  // 放行请求结束
  resolveCreate()
  await savePromise
  h.unmountAll()
})

test('Modal 遮罩：从弹窗内按下拖到遮罩上松开不关闭；按下和松开都在遮罩上才关闭', async () => {
  const h = createUiHarness()
  globalThis.fetch = async (url, init) => {
    const body = init && typeof init.body === 'string' ? JSON.parse(init.body) : null
    const reply = (data) => ({ ok: true, status: 200, json: async () => data, text: async () => JSON.stringify(data) })
    if (String(url).includes('remoteDir=1')) return reply({ ok: true, remoteDir: [] })
    if (body && body.op === 'getMemeRoot') return reply({ ok: true, packId: 'p1', packs: [{ id: 'p1', name: '包一', count: 1, enabled: true }], remoteSubs: [] })
    if (body && body.op === 'getRecognizeCatalog') return reply({ ok: true, providers: [], defaultSelection: null })
    return reply({ ok: true, total: 0, tags: [], packs: [], memes: [] })
  }

  const plugin = await h.loadPlugin()
  const slots = { registered: [], inject(_n, fn) { fn() }, register(meta, render) { this.registered.push({ meta, render }) } }
  plugin.apply({ get: (n) => (n === 'slots' ? slots : undefined), effect: () => {} })
  const panelSlot = slots.registered.find((r) => r.meta.name === 'settings.section' && r.meta.id === 'memes')
  const render = () => h.evalTree(panelSlot.render({ ctx: {} }))

  render()
  await h.flush(4)
  findButton(render(), '新建图包库').props.onClick()
  await h.flush(2)
  let tree = render()
  let mask = byClass(tree, 'meme-modal-mask')[0]
  const dialog = byClass(tree, 'meme-modal')[0]
  assert.ok(mask && dialog, '应弹出新建图包库弹窗')
  assert.equal(typeof mask.props.onMouseDown, 'function', '遮罩要记下按下发生在哪')

  // ① 在弹窗里按下（比如拖选文字），拖到遮罩上松开：浏览器会在遮罩上补 click，不能当点外面
  mask.props.onMouseDown({ target: dialog, currentTarget: mask })
  mask.props.onClick({ target: mask, currentTarget: mask })
  tree = render()
  assert.equal(byClass(tree, 'meme-modal').length, 1, '从弹窗内按下拖到外面松开不得关闭弹窗')

  // ② 按下和松开都在遮罩上：正常关闭
  mask.props.onMouseDown({ target: mask, currentTarget: mask })
  mask.props.onClick({ target: mask, currentTarget: mask })
  tree = render()
  assert.equal(byClass(tree, 'meme-modal').length, 0, '点弹窗外（按下和松开都在遮罩上）应关闭弹窗')
  h.unmountAll()
})

// ---------- 4. 全屏看图 Lightbox：缩放百分比胶囊与键盘 +/-/0/Esc ----------

test('全屏看图：缩放百分比胶囊实时更新，支持键盘 +/-/0 缩放复位，关闭时不吞键', async () => {
  const h = createUiHarness()
  const plugin = await h.loadPlugin()
  const { installMemeZoom } = plugin.__test

  const dispose = installMemeZoom(h.docEl)
  const makeEvt = (extra = {}) => {
    const e = { key: '', deltaY: 0, target: null, defaultPrevented: false, stopped: false, ...extra }
    e.preventDefault = () => { e.defaultPrevented = true }
    e.stopPropagation = () => { e.stopped = true }
    return e
  }

  // 未打开时按 + / - / 0 不应吞事件
  for (const key of ['+', '-', '0']) {
    const k = makeEvt({ key })
    h.fireDoc('keydown', k)
    assert.equal(k.defaultPrevented, false, '未打开时按键 ' + key + ' 不应被拦截')
  }

  // 点聊天图打开灯箱
  const img = h.makeEl('img')
  img.inSlot = true
  img.src = 'http://localhost/dsh-memes/p1/memes/happy/a.png'
  img.alt = '测试图'
  h.fireDoc('click', makeEvt({ target: img }))

  const box = h.bodyEl.children.find((c) => c.getAttribute('data-meme-zoom') === '1')
  assert.ok(box, '应创建灯箱容器')
  assert.equal(box.style.display, 'flex')
  const pic = box.children[0]
  assert.equal(pic.getAttribute('data-meme-zoom-img'), '1', 'children[0] 保持为 img 兼容 client-zoom.test.mjs')
  const badge = box.children.find((c) => c.getAttribute('data-meme-zoom-badge') === '1')
  assert.ok(badge, '应渲染缩放百分比胶囊 [data-meme-zoom-badge="1"]')
  assert.equal(badge.textContent, '100%')

  // 键盘 + 与 = 放大
  const kPlus = makeEvt({ key: '+' })
  h.fireDoc('keydown', kPlus)
  assert.equal(kPlus.defaultPrevented, true)
  assert.equal(pic.style.transform, 'scale(1.15)')
  assert.equal(badge.textContent, '115%')

  const kEq = makeEvt({ key: '=' })
  h.fireDoc('keydown', kEq)
  assert.equal(kEq.defaultPrevented, true)
  assert.equal(badge.textContent, '132%')

  // 键盘 - 缩小
  const kMinus = makeEvt({ key: '-' })
  h.fireDoc('keydown', kMinus)
  assert.equal(kMinus.defaultPrevented, true)
  assert.equal(badge.textContent, '115%')

  // 滚轮缩放同步更新百分比胶囊
  box.fire('wheel', makeEvt({ deltaY: -100 }))
  assert.equal(badge.textContent, '132%')

  // 键盘 0 复位到 100%
  const kZero = makeEvt({ key: '0' })
  h.fireDoc('keydown', kZero)
  assert.equal(kZero.defaultPrevented, true)
  assert.equal(pic.style.transform, 'scale(1)')
  assert.equal(badge.textContent, '100%')

  // Escape 关闭
  const kEsc = makeEvt({ key: 'Escape' })
  h.fireDoc('keydown', kEsc)
  assert.equal(box.style.display, 'none')

  // 关闭后再次按 + 不再拦截
  const afterClose = makeEvt({ key: '+' })
  h.fireDoc('keydown', afterClose)
  assert.equal(afterClose.defaultPrevented, false)

  dispose()
})
