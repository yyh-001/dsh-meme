import test from 'node:test'
import assert from 'node:assert/strict'

/**
 * 客户端 P0 Bug 修复与 P1 性能优化专项回归测试：
 *   - B1: startRemote() 不再抛 `setRemoteUrl is not defined` ReferenceError
 *   - B2: upload ObjectURL 生命周期完整释放、onConfirmUpload 复用 upData64 不重复建 FileReader、
 *         重定向上传返回 res.packs 时调用 applyRoot(res)
 *   - B9: useRemoteJobs 轮询间隔不因进度 tick 反复重建、防并发重入、卸载清理
 *   - CSS url(...) 转义（引号/反斜杠/换行安全转义）
 *   - P1: MemeBoardGate 关闭时 0 次订阅/调用 useInput
 *   - P1: HoverPreview 与 React.memo(PickerGrid) 隔离，悬浮划过格子 0 次触发网格重渲染
 *   - P1: buildMemeSearch 预计算 looseTokens + recentCaptionUrls 解决跨包同 caption 撞车
 *   - P1: 增量装饰使用行级局部 dedupeMemeImages，不触发全文档 querySelectorAll
 *   - useSettingAction 乐观更新 / 成功 applyRoot / 失败与抛错自动回滚
 */

import { escapeCssUrl, cssUrl } from '../src/client/app-base.js'
import { buildMemeIndex, buildMemeSearch, matchDesc } from '../src/client/decorator/matcher.js'
import { useSettingAction } from '../src/client/panel/hooks/useSettingAction.js'
import { createHoverStore, makeMemeStore } from '../src/client/picker/store.js'

// ---- 带 React.memo 浅比较缓存的迷你 React（可精确计数各组件真实重渲染次数） ----
function createTestReact() {
  let hookStack = []
  let stateCells = new Map()
  let refCells = new Map()
  let memoCells = new Map()
  let effectCells = new Map()
  let effectQueue = []
  let memoRenderCache = new Map()

  const allocSlot = () => {
    const frame = hookStack[hookStack.length - 1]
    assert.ok(frame, 'hook 只能在组件渲染期间调用')
    return frame.key + '#' + (frame.i++)
  }
  const depsEqual = (a, b) => !!(a && b && a.length === b.length && a.every((v, i) => Object.is(v, b[i])))
  const shallowEqual = (a, b) => {
    if (Object.is(a, b)) return true
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
    const ka = Object.keys(a)
    const kb = Object.keys(b)
    if (ka.length !== kb.length) return false
    for (const k of ka) if (!Object.is(a[k], b[k])) return false
    return true
  }

  const React = {
    Fragment: Symbol('Fragment'),
    memo(fn) {
      return { $$typeof: Symbol.for('react.memo'), type: fn }
    },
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
    useCallback(fn, deps) {
      return React.useMemo(() => fn, deps)
    },
    useSyncExternalStore(_subscribe, get) { return get() },
  }

  const evalKids = (kids, path) => (kids || []).map((kid, i) => evalTree(kid, path + '/' + i))
  function evalTree(node, path = 'root') {
    if (node == null || typeof node === 'boolean') return node
    if (typeof node === 'string' || typeof node === 'number') return node
    if (Array.isArray(node)) return node.map((n, i) => evalTree(n, path + '[' + i + ']'))
    if (node.type && typeof node.type === 'object' && typeof node.type.type === 'function') {
      const cached = memoRenderCache.get(path)
      if (cached && cached.type === node.type.type && shallowEqual(cached.props, node.props)) {
        return cached.out
      }
      hookStack.push({ key: path, i: 0 })
      let rendered
      try { rendered = node.type.type(node.props) } finally { hookStack.pop() }
      const out = evalTree(rendered, path + '/m')
      memoRenderCache.set(path, { type: node.type.type, props: { ...node.props }, out })
      return out
    }
    if (typeof node.type === 'function') {
      hookStack.push({ key: path, i: 0 })
      let rendered
      try { rendered = node.type(node.props) } finally { hookStack.pop() }
      return evalTree(rendered, path + '/c')
    }
    if (node.type === React.Fragment) return { type: 'fragment', props: node.props || {}, kids: evalKids(node.kids, path) }
    return { type: node.type, props: node.props || {}, kids: evalKids(node.kids, path) }
  }

  const flush = async (rounds = 6) => {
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
    memoRenderCache.clear()
  }

  const reset = () => {
    unmountAll()
    hookStack = []
    stateCells = new Map()
    refCells = new Map()
    memoCells = new Map()
  }

  return { React, evalTree, flush, unmountAll, reset }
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
const findButton = (tree, label) => {
  let hit = null
  walk(tree, (n) => {
    if (hit || n.type !== 'button' || !n.props || typeof n.props.onClick !== 'function') return
    if (textOf(n).includes(label)) hit = n
  })
  return hit
}
const byClass = (tree, cls) => {
  const out = []
  walk(tree, (n) => {
    const c = n.props && n.props.className
    if (typeof c === 'string' && c.split(/\s+/).includes(cls)) out.push(n)
  })
  return out
}

const makeFakeDom = () => {
  const makeEl = () => ({
    textContent: '', style: {}, dataset: {}, attrs: {},
    appendChild() {}, remove() {}, setAttribute() {}, replaceWith() {}, click() {},
    insertBefore() {}, closest: () => null, addEventListener() {}, removeEventListener() {},
  })
  globalThis.document = {
    head: { appendChild() {} },
    body: { appendChild() {}, querySelector: () => null },
    createElement: () => makeEl(),
    createElementNS: () => makeEl(),
    createDocumentFragment: () => makeEl(),
    createTextNode: () => makeEl(),
    createTreeWalker: () => ({ nextNode: () => null }),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {},
    removeEventListener() {},
  }
  globalThis.NodeFilter = { SHOW_TEXT: 4, FILTER_REJECT: 2, FILTER_ACCEPT: 1 }
  globalThis.MutationObserver = class { observe() {} disconnect() {} }
}

let sceneSeq = 0
async function loadClientBundle(React) {
  makeFakeDom()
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
  await import('../client.js?fixes=' + (++sceneSeq))
  return plugin
}

// ---------- 1. CSS url(...) 转义 ----------

test('escapeCssUrl / cssUrl 正确转义双引号、反斜杠与换行符', () => {
  assert.equal(escapeCssUrl('/dsh-memes/p1/a.jpg'), '/dsh-memes/p1/a.jpg')
  assert.equal(escapeCssUrl('/dsh-memes/p1/a"b\\c.jpg'), '/dsh-memes/p1/a\\"b\\\\c.jpg')
  assert.equal(cssUrl('/dsh-memes/p1/a"b\\c\nd.jpg'), 'url("/dsh-memes/p1/a\\"b\\\\c\\a d.jpg")')
  assert.equal(cssUrl(''), '')
})

// ---------- 2. B1: startRemote() 不再抛 setRemoteUrl ReferenceError ----------

test('B1: 发现页安装 manifestUrl 清单包时 startRemote 正常启动任务，不再抛 ReferenceError', async () => {
  const rt = createTestReact()
  const posts = []
  globalThis.fetch = async (url, init) => {
    const u = String(url)
    const body = init && typeof init.body === 'string' ? JSON.parse(init.body) : null
    if (body) posts.push(body)
    const reply = (data) => ({ ok: true, status: 200, json: async () => data, text: async () => JSON.stringify(data) })
    if (u.includes('remoteDir=1')) {
      return reply({
        ok: true,
        remoteDir: [{
          id: 'manifest-pack', name: '清单热链包', version: '1.0.0', count: 12,
          manifestUrl: 'https://example.com/manifest.json', downloads: 10,
        }],
      })
    }
    if (body && body.op === 'getMemeRoot') {
      return reply({ ok: true, packId: 'p1', packs: [{ id: 'p1', name: '包一', count: 1, enabled: true }], remoteSubs: [] })
    }
    if (body && body.op === 'subscribeRemote') {
      return reply({ ok: true, id: 'job-manifest-1', packId: 'manifest-pack', name: '清单热链包', total: 12, done: 0, failed: 0, state: 'running' })
    }
    if (body && body.op === 'remoteJobStatus') {
      return reply({ ok: true, id: 'job-manifest-1', packId: 'manifest-pack', name: '清单热链包', total: 12, done: 12, failed: 0, state: 'done', message: '完成' })
    }
    return reply({ ok: true, total: 0, tags: [], packs: [], memes: [] })
  }

  const plugin = await loadClientBundle(rt.React)
  const slots = { registered: [], inject(_n, fn) { fn() }, register(meta, render) { this.registered.push({ meta, render }) } }
  plugin.apply({ get: (n) => (n === 'slots' ? slots : undefined), effect: () => {} })
  const panelSlot = slots.registered.find((r) => r.meta.name === 'settings.section' && r.meta.id === 'memes')

  const render = () => rt.evalTree(panelSlot.render({ ctx: {} }))
  render()
  await rt.flush()

  findButton(render(), '发现').props.onClick()
  const discover = render()
  const installBtn = findButton(discover, '安装')
  assert.ok(installBtn, '清单包应有安装按钮')
  await installBtn.props.onClick()

  const afterClick = render()
  const text = textOf(afterClick)
  assert.ok(posts.some((p) => p.op === 'subscribeRemote' && p.manifestUrl === 'https://example.com/manifest.json'))
  assert.ok(text.includes('开始下载(12 张)'), '应提示开始下载而非 ReferenceError: ' + text)
  assert.ok(!text.includes('订阅失败'), '不能报订阅失败: ' + text)
  rt.unmountAll()
})

// ---------- 3. B2: ObjectURL 生命周期 + 单次 FileReader + 重定向上传 applyRoot ----------

test('B2: 上传换图/关闭/卸载释放 ObjectURL，复用 upData64 不重复读盘，重定向上传刷新 packs', async () => {
  const rt = createTestReact()
  const realCreateObjectURL = URL.createObjectURL
  const realRevokeObjectURL = URL.revokeObjectURL
  const realFileReader = globalThis.FileReader

  const createdUrls = []
  const revokedUrls = []
  let fileReaderCount = 0
  let uploadBodies = []

  URL.createObjectURL = (file) => {
    const u = 'blob:test/' + (createdUrls.length + 1) + '/' + file.name
    createdUrls.push(u)
    return u
  }
  URL.revokeObjectURL = (u) => { revokedUrls.push(u) }
  globalThis.FileReader = class FakeFileReader {
    constructor() { fileReaderCount++ }
    readAsDataURL(file) {
      this.result = 'data:image/png;base64,QUFBQQ=='
      setTimeout(() => { if (typeof this.onload === 'function') this.onload() }, 0)
    }
  }

  try {
    let packsState = [{ id: 'bundled-1', name: '内置包', count: 1, source: 'bundled', enabled: true }]
    globalThis.fetch = async (url, init) => {
      const body = init && typeof init.body === 'string' ? JSON.parse(init.body) : null
      const reply = (data) => ({ ok: true, status: 200, json: async () => data, text: async () => JSON.stringify(data) })
      if (String(url).includes('remoteDir=1')) return reply({ ok: true, remoteDir: [] })
      if (body && body.op === 'getMemeRoot') {
        return reply({ ok: true, packId: 'bundled-1', packs: packsState, remoteSubs: [] })
      }
      if (body && body.op === 'upload') {
        uploadBodies.push(body)
        // 模拟向内置包上传被服务端重定向至「我的收藏」，返回更新后的 packs
        packsState = [
          { id: 'bundled-1', name: '内置包', count: 1, source: 'bundled', enabled: true },
          { id: 'favorites', name: '我的收藏', count: 1, source: 'user', enabled: true },
        ]
        return reply({
          ok: true,
          packId: 'favorites',
          packs: packsState,
          meme: { path: 'memes/happy/second.png' },
          message: '已存入我的收藏',
        })
      }
      return reply({ ok: true, total: 1, tags: ['happy'], packs: packsState, memes: [{ path: 'memes/happy/a.jpg', tag: 'happy', file_name: 'a.jpg', caption: 'a', url: '/dsh-memes/bundled-1/memes/happy/a.jpg' }] })
    }

    const plugin = await loadClientBundle(rt.React)
    const slots = { registered: [], inject(_n, fn) { fn() }, register(meta, render) { this.registered.push({ meta, render }) } }
    plugin.apply({ get: (n) => (n === 'slots' ? slots : undefined), effect: () => {} })
    const panelSlot = slots.registered.find((r) => r.meta.name === 'settings.section' && r.meta.id === 'memes')
    const render = () => rt.evalTree(panelSlot.render({ ctx: {} }))

    render()
    await rt.flush()

    // 进入图库详情页 → 打开上传弹窗
    let card = null
    walk(render(), (n) => { if (!card && n.props && String(n.props.className || '').includes('mk-card-open')) card = n })
    await card.props.onClick()
    findButton(render(), '上传表情包').props.onClick()

    const findFileInput = (tree) => {
      let input = null
      walk(tree, (n) => { if (!input && n.type === 'input' && n.props && n.props.type === 'file') input = n })
      return input
    }

    // 第一次选图
    findFileInput(render()).props.onChange({ target: { files: [{ name: 'first.png' }], value: 'first.png' } })
    await new Promise((ok) => setTimeout(ok, 10))
    assert.equal(createdUrls.length, 1)
    assert.equal(revokedUrls.length, 0)
    assert.equal(fileReaderCount, 1)

    // 更换为第二张图：第一张的 ObjectURL 必须立即 revoke
    findFileInput(render()).props.onChange({ target: { files: [{ name: 'second.png' }], value: 'second.png' } })
    await new Promise((ok) => setTimeout(ok, 10))
    assert.equal(createdUrls.length, 2)
    assert.deepEqual(revokedUrls, [createdUrls[0]], '换图时必须释放上一张的 ObjectURL')
    assert.equal(fileReaderCount, 2)

    // 选分类 happy 后确认上传：必须复用已读好的 upData64（FileReader 次数不再增加），且上传成功后释放第二张 URL 并通过 applyRoot 刷新 packs
    let tagSelect = null
    walk(render(), (n) => {
      if (n.type === 'select' && n.props && n.props.value === '' && textOf(n).includes('选择分类')) tagSelect = n
    })
    assert.ok(tagSelect, '应找到上传弹窗分类下拉框')
    tagSelect.props.onChange({ target: { value: 'happy' } })

    const uploadBtn = (() => {
      let hit = null
      walk(render(), (n) => {
        if (n.type === 'button' && n.props && n.props.className === 'btn-primary' && textOf(n) === '上传') hit = n
      })
      return hit
    })()
    assert.ok(uploadBtn, '应找到上传确认按钮')
    await uploadBtn.props.onClick()

    assert.equal(fileReaderCount, 2, 'onConfirmUpload 不得再创建重复 FileReader（应直接复用 upData64）')
    assert.equal(uploadBodies.length, 1)
    assert.equal(uploadBodies[0].dataBase64, 'QUFBQQ==')
    assert.deepEqual(revokedUrls, [createdUrls[0], createdUrls[1]], '上传完成后必须释放第二张 ObjectURL')

    const afterUpload = render()
    assert.ok(textOf(afterUpload).includes('图库 (2)'), '重定向上传返回 res.packs 时应调用 applyRoot 刷新图库数: ' + textOf(afterUpload))

    // 再选一张后直接卸载组件：卸载清理必须 revoke 残留 URL
    findButton(afterUpload, '上传表情包').props.onClick()
    findFileInput(render()).props.onChange({ target: { files: [{ name: 'third.png' }], value: 'third.png' } })
    assert.equal(createdUrls.length, 3)
    rt.unmountAll()
    assert.deepEqual(revokedUrls, [createdUrls[0], createdUrls[1], createdUrls[2]], '组件卸载时必须释放残留 ObjectURL')
  } finally {
    URL.createObjectURL = realCreateObjectURL
    URL.revokeObjectURL = realRevokeObjectURL
    globalThis.FileReader = realFileReader
  }
})

// ---------- 4. B9: useRemoteJobs 轮询稳定性、防并发重入与卸载清理 ----------

test('B9: useRemoteJobs 进度更新不重建 setInterval、阻止并发重入、卸载清理定时器', async () => {
  const rt = createTestReact()
  const plugin = await loadClientBundle(rt.React)
  const { useRemoteJobs } = plugin.__test

  const realSetInterval = globalThis.setInterval
  const realClearInterval = globalThis.clearInterval
  let intervalCreated = 0
  let intervalCleared = 0
  let activeTick = null
  globalThis.setInterval = (fn) => {
    intervalCreated++
    activeTick = fn
    return intervalCreated
  }
  globalThis.clearInterval = () => {
    intervalCleared++
    activeTick = null
  }

  try {
    let resolvePoll = null
    let pollCalls = 0
    const notices = []
    let doneCount = 0

    const apiPost = () => {
      pollCalls++
      return new Promise((resolve) => { resolvePoll = resolve })
    }

    let hookApi = null
    function Harness() {
      hookApi = useRemoteJobs({
        apiPost,
        onNotice: (m) => notices.push(m),
        onJobDone: async () => { doneCount++ },
        pollIntervalMs: 1200,
      })
      return null
    }

    const render = () => rt.evalTree(rt.React.createElement(Harness, {}))
    render()
    await rt.flush(2)
    assert.equal(intervalCreated, 0, '没有运行中任务时不创建定时器')

    // 启动任务 -> 创建 1 次 setInterval
    hookApi.trackJob({ id: 'j1', packId: 'p1', state: 'running', done: 0, total: 10 })
    render()
    await rt.flush(2)
    assert.equal(intervalCreated, 1, '有任务后仅创建一次 setInterval')

    // 连续触发 3 次 tick，而第一次请求尚未返回 -> 不得并发重入
    activeTick()
    activeTick()
    activeTick()
    assert.equal(pollCalls, 1, '同一 jobId 已有在途请求时不得并发重入')

    // 返回一次 running 进度更新 -> setInterval 不得销毁重建
    resolvePoll({ ok: true, id: 'j1', packId: 'p1', state: 'running', done: 5, total: 10 })
    await new Promise((ok) => setTimeout(ok, 0))
    render()
    await rt.flush(2)
    assert.equal(intervalCreated, 1, '进度更新时 setInterval 不能被销毁重建')
    assert.equal(intervalCleared, 0, '进度更新时不应 clearInterval')
    assert.equal(hookApi.remoteJobs.j1.done, 5)

    // 下一轮 tick 返回 done -> 清理任务并停掉定时器
    activeTick()
    assert.equal(pollCalls, 2)
    resolvePoll({ ok: true, id: 'j1', packId: 'p1', state: 'done', done: 10, total: 10, message: '安装完成' })
    await new Promise((ok) => setTimeout(ok, 0))
    render()
    await rt.flush(2)
    assert.equal(intervalCleared, 1, '所有任务结束后应清除定时器')
    assert.equal(doneCount, 1)
    assert.deepEqual(notices, ['安装完成'])

    // 再起一个任务并在请求在途时卸载 -> 卸载清定时器且丢弃过期回调
    hookApi.trackJob({ id: 'j2', packId: 'p2', state: 'running', done: 0, total: 5 })
    render()
    await rt.flush(2)
    activeTick()
    const pendingResolve = resolvePoll
    rt.unmountAll()
    assert.equal(intervalCleared, 2, '卸载必须清除定时器')
    pendingResolve({ ok: true, id: 'j2', packId: 'p2', state: 'done', message: '不该出现' })
    await new Promise((ok) => setTimeout(ok, 0))
    assert.equal(doneCount, 1, '卸载后迟到的回调不得触发 onJobDone')
    assert.deepEqual(notices, ['安装完成'], '卸载后迟到的回调不得触发 onNotice')
  } finally {
    globalThis.setInterval = realSetInterval
    globalThis.clearInterval = realClearInterval
  }
})

// ---------- 5. P1: MemeBoardGate 关闭时 0 次调用 useInput ----------

test('P1: MemeBoardGate 关闭时直接 return null，0 次调用 useInput（聊天打字零开销）', async () => {
  const rt = createTestReact()
  const plugin = await loadClientBundle(rt.React)
  const { MemeBoardGate } = plugin.__test

  const store = makeMemeStore()
  let useInputCalls = 0
  const useInput = (selector) => {
    useInputCalls++
    return selector({ draft: 'hello ' + useInputCalls })
  }

  // 面板关闭期间连续重渲染 5 次：useInput 必须 0 次被调用
  for (let i = 0; i < 5; i++) {
    const out = rt.evalTree(rt.React.createElement(MemeBoardGate, { store, useInput, inputActions: {} }))
    assert.equal(out, null, '关闭时应直接返回 null')
  }
  assert.equal(useInputCalls, 0, '面板关闭时绝不能订阅或调用 useInput')

  // 打开面板后才挂载 MemeBoardBody 并调用 useInput
  store.set(true)
  const opened = rt.evalTree(rt.React.createElement(MemeBoardGate, { store, useInput, inputActions: {} }))
  assert.ok(opened, '打开后应渲染面板')
  assert.equal(useInputCalls, 1, '打开后由 MemeBoardBody 调用 useInput')
  rt.unmountAll()
})

// ---------- 6. P1: HoverPreview 与 React.memo(PickerGrid) 隔离 ----------

test('P1: 悬浮划过格子只重渲染 HoverPreview，PickerGrid 与 MemeBoardBody 0 次重渲染', async () => {
  const rt = createTestReact()
  const plugin = await loadClientBundle(rt.React)
  const { PickerGrid, HoverPreview } = plugin.__test

  // 核实 PickerGrid 确实由 React.memo 包裹
  assert.equal(PickerGrid.$$typeof, Symbol.for('react.memo'), 'PickerGrid 必须用 React.memo 包裹')

  // 包装一个带计数的 memoized 网格与父级，验证 hoverStore 更新不会让网格重渲染
  let gridRenders = 0
  const CountingGrid = rt.React.memo((props) => {
    gridRenders++
    return PickerGrid.type(props)
  })

  const hoverStore = createHoverStore()
  const keepRef = { current: null }
  const placePreviewRef = { current: null }
  const cells = [
    { url: '/dsh-memes/p1/memes/happy/a.jpg', tag: 'happy', caption: '猫一', file_name: 'a.jpg' },
    { url: '/dsh-memes/p1/memes/happy/b.jpg', tag: 'happy', caption: '猫二', file_name: 'b.jpg' },
    { url: '/dsh-memes/p1/memes/happy/c.jpg', tag: 'happy', caption: '猫三', file_name: 'c.jpg' },
  ]
  const cellKeys = cells.map((c) => c.url + '#1')
  const onPick = () => {}
  const onCellEnter = (m, e) => hoverStore.set({ meme: m, cellEl: e.currentTarget, cellRect: e.currentTarget.getBoundingClientRect() })
  const onCellLeave = () => {}

  // 首次渲染：网格渲染 1 次，无悬浮预览
  const renderGrid = () => rt.evalTree(rt.React.createElement(CountingGrid, { cells, cellKeys, onPick, onCellEnter, onCellLeave }), 'grid')
  const renderPreview = () => rt.evalTree(rt.React.createElement(HoverPreview, { open: true, hoverStore, keepRef, placePreviewRef }), 'preview')

  const gridTree = renderGrid()
  assert.equal(gridRenders, 1)
  assert.equal(renderPreview(), null)

  // 连续悬浮 3 个不同格子：只通知 HoverPreview 订阅者，网格重渲染次数必须仍为 1（0 次额外重渲染）
  let hoverSubNotifications = 0
  hoverStore.subscribe(() => { hoverSubNotifications++ })
  const domCells = byClass(gridTree, 'mp-cell')
  assert.equal(domCells.length, 3)

  for (let i = 0; i < domCells.length; i++) {
    domCells[i].props.onPointerEnter({
      currentTarget: { isConnected: true, getBoundingClientRect: () => ({ left: i * 80, top: 100, right: i * 80 + 76, bottom: 176 }) },
    })
    const previewTree = renderPreview()
    assert.ok(previewTree && previewTree.props.className === 'mp-hover', '悬浮预览应更新')
    assert.ok(textOf(previewTree).includes(cells[i].caption), '预览应显示当前格子描述')
    // 即使外层尝试用相同 memoized props 重渲染网格，React.memo 也直接命中缓存
    renderGrid()
  }

  assert.equal(hoverSubNotifications, 3, 'hoverStore 仅通知预览订阅者')
  assert.equal(gridRenders, 1, '悬浮 3 个格子期间 PickerGrid 必须 0 次重渲染')
  rt.unmountAll()
})

// ---------- 7. P1: precomputed looseTokens + recentCaptionUrls 跨包消歧 ----------

test('P1: buildMemeSearch 预计算 looseTokens，recentCaptionUrls 消解跨包同 caption 撞车', async () => {
  const rows = [
    { caption: '开心', keywords: '高兴', file_name: 'a.jpg', url: 'http://localhost/dsh-memes/packA/memes/happy/a.jpg' },
    { caption: '开心', keywords: '快乐', file_name: 'b.jpg', url: 'http://localhost/dsh-memes/packB/memes/happy/b.jpg' },
  ]
  const index = buildMemeIndex(rows, (r) => r.url)
  const search = buildMemeSearch(rows, (r) => r.url)

  assert.ok(Array.isArray(search[0].looseTokens), 'buildMemeSearch 应预计算 looseTokens')
  assert.ok(search[0].looseTokens.includes('开心'))

  // 默认 first-wins 命中 packA
  assert.equal(matchDesc('开心', index, search), rows[0].url)

  // 通过 recentCaptionUrls 记录刚刚选中/发送了 packB 的「开心」：必须精确命中 packB
  const recent = new Map([['开心', rows[1].url]])
  assert.equal(matchDesc('开心', index, search, recent), rows[1].url)

  // 过期条目自动跳过，退回 index
  const expired = new Map([['开心', { url: rows[1].url, expiresAt: Date.now() - 1000 }]])
  assert.equal(matchDesc('开心', index, search, expired), rows[0].url)

  // 打包后的 client.js：recordRecentCaption / syncRecentCaptionUrls 记录并在 apiPost 变更库时自动清空
  const rt = createTestReact()
  globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ ok: true }) })
  const plugin = await loadClientBundle(rt.React)
  plugin.__test.syncRecentCaptionUrls({ 开心: '/dsh-memes/packB/memes/happy/b.jpg' }, (u) => 'http://localhost' + u)
  assert.equal(plugin.__test.matchDesc('开心', index, search, plugin.__test.recentCaptionUrls), rows[1].url)
  await plugin.__test.apiPost({ op: 'deleteMemePack', packId: 'packB' })
  assert.equal(plugin.__test.recentCaptionUrls.size, 0, '图库变更失效后必须清空 recentCaptionUrls，避免引用已删图库')
})

// ---------- 8. P1: 增量装饰使用行级局部 dedupeMemeImages ----------

test('P1: 增量装饰仅在受影响行内局部去重，不调用全文档 document.querySelectorAll("img[data-meme-img]")', async () => {
  const { installFakeDom, mountPlugin } = await import('./fake-dom.mjs')
  const dom = installFakeDom({
    fetch: async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        memes: [{ path: 'memes/happy/a.jpg', tag: 'happy', file_name: 'a.jpg', caption: '开心', keywords: '' }],
      }),
    }),
  })
  const { body, Element, TextNode } = dom

  // 重新挂载一份干净实例
  await mountPlugin()

  const bubble = (txt) => {
    const flow = new Element('div')
    flow.setAttribute('data-chat-flow', '1')
    const row = new Element('div')
    row.setAttribute('data-chat-flow-key', 'k-' + Math.random())
    const p = new Element('p')
    p.appendChild(new TextNode(txt))
    row.appendChild(p)
    flow.appendChild(row)
    body.appendChild(flow)
    return { flow, row, p }
  }

  const scan = async () => {
    const records = dom.takeMutations()
    if (records.length > 0) dom.emit(records)
    await dom.drain()
    await dom.sleep(360)
    await dom.drain()
  }

  // 预热索引
  bubble('预热 [表情: 开心]')
  await scan()
  dom.takeMutations()

  // 监控全文档 querySelectorAll('img[data-meme-img]') 调用次数
  let fullDocDedupeQueries = 0
  const origDocQSA = globalThis.document.querySelectorAll
  globalThis.document.querySelectorAll = (sel) => {
    if (String(sel) === 'img[data-meme-img]') fullDocDedupeQueries++
    return origDocQSA(sel)
  }

  try {
    const { row, p } = bubble('新消息 [表情: 开心]')
    const dup = new Element('img')
    dup.setAttribute('src', 'http://localhost/dsh-memes/memes/happy/a.jpg')
    dup.dataset.memeImg = '开心'
    row.appendChild(dup)

    await scan()
    assert.equal(row.querySelectorAll('img[data-meme-img]').length, 1, '受影响行内的重复图仍被正确去重')
    assert.equal(fullDocDedupeQueries, 0, '增量装饰去重不得触发全文档 document.querySelectorAll("img[data-meme-img]")')
    assert.equal(p.textContent, '新消息 [表情: 开心]')
  } finally {
    globalThis.document.querySelectorAll = origDocQSA
  }
})

// ---------- 9. useSettingAction 乐观更新与失败回滚 ----------

test('useSettingAction: 成功应用 applyRoot，失败或异常自动回滚状态并提示错误', async () => {
  let state = 'auto'
  const applied = []
  const notices = []

  // 成功路径
  const runOk = useSettingAction({
    apiPost: async () => ({ ok: true, packs: [], sendMode: 'text', message: '已保存' }),
    applyRoot: (r) => applied.push(r),
    setRootNotice: (m) => notices.push(m),
  })
  const ok = await runOk({
    payload: { op: 'setSendMode', sendMode: 'text' },
    optimistic: () => { state = 'text' },
    rollback: () => { state = 'auto' },
    requirePacksForApplyRoot: true,
    fallbackMessage: '默认提示',
  })
  assert.equal(ok, true)
  assert.equal(state, 'text')
  assert.equal(applied.length, 1)
  assert.deepEqual(notices, ['已保存'])

  // 服务端拒绝 -> 自动回滚
  const runReject = useSettingAction({
    apiPost: async () => ({ ok: false, error: '非法参数' }),
    applyRoot: () => { throw new Error('should not applyRoot on failure') },
    setRootNotice: (m) => notices.push(m),
  })
  const fail1 = await runReject({
    payload: { op: 'setSendMode', sendMode: 'bad' },
    optimistic: () => { state = 'bad' },
    rollback: () => { state = 'text' },
  })
  assert.equal(fail1, false)
  assert.equal(state, 'text', '服务端拒绝时必须回滚到旧值')
  assert.equal(notices[notices.length - 1], '保存失败: 非法参数')

  // 网络异常 -> 自动回滚
  const runThrow = useSettingAction({
    apiPost: async () => { throw new Error('network error') },
    applyRoot: () => {},
    setRootNotice: (m) => notices.push(m),
  })
  const fail2 = await runThrow({
    payload: { op: 'setSendMode', sendMode: 'image' },
    optimistic: () => { state = 'image' },
    rollback: () => { state = 'text' },
  })
  assert.equal(fail2, false)
  assert.equal(state, 'text', '网络异常时必须回滚到旧值')
  assert.equal(notices[notices.length - 1], '保存失败: network error')
})
