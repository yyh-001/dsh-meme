/**
 * Issue #82 & #83 客户端端到端回归测试（直接加载构建产物 client.js）：
 * - #82：图库首页提供直达「上传图片」主按钮（一键进入图库详情并拉起上传弹窗）、明确「导入图库 (ZIP)」
 *   以及传图/自动发图引导条（「调整主动发图 →」一键切到设置页）；
 * - #83：设置页点击「选择目录」打开目录弹窗后，展示 Windows 多盘符快速切换条（C:\ / D:\ / E:\），
 *   退回「此电脑」虚拟根时禁用「使用此目录」，点击 D:\ 切换到非 C 盘目录并可正常保存。
 */
import test from 'node:test'
import assert from 'node:assert/strict'

function createHarness() {
  let hookStack = []
  const stateCells = new Map()
  const refCells = new Map()
  const memoCells = new Map()
  const effectCells = new Map()
  let effectQueue = []

  const allocSlot = () => {
    const frame = hookStack[hookStack.length - 1]
    assert.ok(frame)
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
      return [
        stateCells.get(k),
        (next) => {
          const prev = stateCells.get(k)
          stateCells.set(k, typeof next === 'function' ? next(prev) : next)
        },
      ]
    },
    useRef(initial) {
      const k = allocSlot()
      if (!refCells.has(k)) refCells.set(k, { current: initial })
      return refCells.get(k)
    },
    useMemo(fn, deps) {
      const k = allocSlot()
      const prev = memoCells.get(k)
      if (prev && depsEqual(prev.deps, deps)) return prev.val
      const val = fn()
      memoCells.set(k, { deps, val })
      return val
    },
    useCallback(fn, deps) {
      return React.useMemo(() => fn, deps)
    },
    useEffect(fn, deps) {
      const k = allocSlot()
      const prev = effectCells.get(k)
      if (!prev || !depsEqual(prev.deps, deps)) {
        effectCells.set(k, { deps, cleanup: prev ? prev.cleanup : null })
        effectQueue.push({ key: k, fn })
      }
    },
  }

  const evalTree = (node, path = 'root') => {
    if (node == null || typeof node === 'boolean' || typeof node === 'string' || typeof node === 'number') return node
    if (Array.isArray(node)) return node.map((c, i) => evalTree(c, path + '.' + i))
    if (node.type === React.Fragment) {
      return { type: React.Fragment, props: node.props, kids: (node.kids || []).map((c, i) => evalTree(c, path + '.f' + i)) }
    }
    const fn = typeof node.type === 'function'
      ? node.type
      : (node.type && node.type.$$typeof === Symbol.for('react.memo') ? node.type.type : null)
    if (fn) {
      const key = path + '/' + (fn.name || 'Comp') + (node.props && node.props.key != null ? ':' + node.props.key : '')
      hookStack.push({ key, i: 0 })
      try {
        const props = { ...(node.props || {}) }
        if (node.kids && node.kids.length > 0) props.children = node.kids.length === 1 ? node.kids[0] : node.kids
        const rendered = fn(props)
        return evalTree(rendered, key)
      } finally {
        hookStack.pop()
      }
    }
    return {
      type: node.type,
      props: node.props || {},
      kids: (node.kids || []).map((c, i) => evalTree(c, path + '.' + i)),
    }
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

  let seq = 0
  const loadPlugin = async () => {
    const docEl = {
      head: { appendChild() {} },
      body: { appendChild() {}, querySelectorAll: () => [] },
      documentElement: { clientWidth: 1280, clientHeight: 800 },
      querySelector: () => null,
      querySelectorAll: () => [],
      getElementById: () => null,
      createTreeWalker: () => ({ nextNode: () => null }),
      createElement: () => ({ style: {}, setAttribute() {}, appendChild() {}, remove() {} }),
      addEventListener() {},
      removeEventListener() {},
    }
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
    await import('../client.js?i8283=' + Date.now() + '-' + (++seq))
    return plugin
  }

  return { React, evalTree, flush, unmountAll, loadPlugin }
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
    if (!hit && n.type === 'button' && textOf(n).includes(label)) hit = n
  })
  return hit
}

function mountPanel(plugin) {
  let renderFn = null
  const slots = {
    inject(name, cb) { if (name === 'settings.section') cb() },
    register(def, fn) { if (def && def.name === 'settings.section') renderFn = fn; return () => {} },
  }
  const disposers = []
  const ctx = {
    effect: (fn) => { const d = fn(); if (typeof d === 'function') disposers.push(d); return () => {} },
    get: (k) => (k === 'slots' ? slots : undefined),
  }
  plugin.apply(ctx)
  assert.ok(renderFn, 'MemePanel should be registered via settings.section slot')
  return { renderRoot: renderFn, dispose: () => { for (const d of disposers) { try { d() } catch {} } } }
}

test('#82 & #83 客户端联动: 首页直达上传图片/引导切设置 + Windows 多盘符目录浏览', async () => {
  const harness = createHarness()
  const posted = []
  const savedDirs = []
  const prevFetch = globalThis.fetch
  const rootPayload = {
    ok: true,
    pluginVersion: '0.2.0',
    memeRoot: 'C:\\Users\\demo\\.dsh\\meme-packs\\dsh-meme-user',
    packId: 'dsh-meme-user',
    packsDir: 'C:\\Users\\demo\\.dsh\\meme-packs',
    locale: 'zh',
    packs: [
      { id: 'dafeiyu-001', name: '大肥鱼', count: 24, enabled: true, source: 'bundled', path: 'C:\\plugin\\memes\\dafeiyu-001' },
      { id: 'dsh-meme-user', name: '我的收藏', count: 2, enabled: true, source: 'user', path: 'C:\\Users\\demo\\.dsh\\meme-packs\\dsh-meme-user' },
    ],
    enabledPacks: ['dafeiyu-001', 'dsh-meme-user'],
    remoteSubs: [],
  }

  globalThis.fetch = async (url, init) => {
    const u = String(url)
    const reply = (obj) => ({ ok: true, status: 200, json: async () => obj, text: async () => JSON.stringify(obj) })
    if (!init || !init.method || init.method === 'GET') {
      return reply({
        ok: true,
        total: 2,
        tags: ['happy'],
        memes: [{ path: 'memes/happy/a.png', tag: 'happy', file_name: 'a.png', caption: '开心', keywords: '开心', url: '/dsh-memes/dsh-meme-user/memes/happy/a.png' }],
        packs: rootPayload.packs,
      })
    }
    const body = JSON.parse(init.body || '{}')
    posted.push(body)
    if (body.op === 'getMemeRoot' || body.op === 'setPack') return reply(rootPayload)
    if (body.op === 'getRecognizeCatalog') return reply({ ok: true, providers: [], defaultSelection: null })
    if (body.op === 'remoteCatalog') return reply({ ok: true, packs: [] })
    if (body.op === 'browse') {
      if (body.path === '__drives__') {
        return reply({
          ok: true,
          path: '',
          isDrivesRoot: true,
          parent: '',
          drives: ['C:\\', 'D:\\', 'E:\\'],
          entries: [
            { name: 'C:\\', path: 'C:\\', isDrive: true },
            { name: 'D:\\', path: 'D:\\', isDrive: true },
            { name: 'E:\\', path: 'E:\\', isDrive: true },
          ],
          breadcrumbs: [{ name: '此电脑', path: '__drives__' }],
        })
      }
      if (String(body.path || '').toUpperCase().startsWith('D:\\')) {
        return reply({
          ok: true,
          path: 'D:\\MyMemes',
          isDrivesRoot: false,
          parent: 'D:\\',
          drives: ['C:\\', 'D:\\', 'E:\\'],
          entries: [{ name: 'pack-a', path: 'D:\\MyMemes\\pack-a' }],
          breadcrumbs: [
            { name: '此电脑', path: '__drives__' },
            { name: 'D:\\', path: 'D:\\' },
            { name: 'MyMemes', path: 'D:\\MyMemes' },
          ],
        })
      }
      return reply({
        ok: true,
        path: 'C:\\',
        isDrivesRoot: false,
        parent: '__drives__',
        drives: ['C:\\', 'D:\\', 'E:\\'],
        entries: [{ name: 'Users', path: 'C:\\Users' }],
        breadcrumbs: [
          { name: '此电脑', path: '__drives__' },
          { name: 'C:\\', path: 'C:\\' },
        ],
      })
    }
    if (body.op === 'setPacksDir') {
      savedDirs.push(body.packsDir)
      return reply({ ...rootPayload, packsDir: body.packsDir, message: '已更新扫描目录' })
    }
    return reply({ ok: true, ...rootPayload })
  }

  let mounted = null
  try {
    const plugin = await harness.loadPlugin()
    mounted = mountPanel(plugin)
    const { renderRoot } = mounted
    let tree = harness.evalTree(renderRoot())
    await harness.flush()
    tree = harness.evalTree(renderRoot())

    // --- #82: 图库首页展示「上传图片」「新建图包库」「导入图库 (ZIP)」与快捷引导 ---
    const uploadBtn = findButton(tree, '上传图片')
    const createBtn = findButton(tree, '新建图包库')
    const importZipBtn = findButton(tree, '导入图库 (ZIP)')
    const goSettingsBtn = findButton(tree, '调整主动发图')
    assert.ok(uploadBtn, '图库首页应提供直达「上传图片」按钮 (#82)')
    assert.ok(createBtn, '保留「新建图包库」按钮')
    assert.ok(importZipBtn, '导入按钮明确标明 ZIP (#82)')
    assert.ok(goSettingsBtn, '引导条应提供一键跳至主动发图设置 (#82)')
    assert.match(textOf(tree), /把这张图入库/, '引导条应告知聊天学图与自动斗图方式')

    // 点击「上传图片」直接进入图库详情并弹出上传弹窗
    await uploadBtn.props.onClick()
    await harness.flush()
    tree = harness.evalTree(renderRoot())
    assert.match(textOf(tree), /拖拽图片到这里/, '点击首页「上传图片」应直接弹出单/批量上传弹窗')

    // 返回图库列表，再点击「调整主动发图 →」切至设置页
    findButton(tree, '← 图库列表').props.onClick()
    await harness.flush()
    tree = harness.evalTree(renderRoot())
    findButton(tree, '调整主动发图').props.onClick()
    await harness.flush()
    tree = harness.evalTree(renderRoot())

    // --- #83: 设置页打开目录浏览器，可切换非 C 盘（D:\）并在「此电脑」禁用「使用此目录」 ---
    const pickDirBtn = findButton(tree, '选择目录')
    assert.ok(pickDirBtn, '设置页应有「选择目录」按钮')
    await pickDirBtn.props.onClick()
    await harness.flush()
    tree = harness.evalTree(renderRoot())

    const driveDBtn = findButton(tree, 'D:\\')
    assert.ok(driveDBtn, '目录弹窗应渲染 Windows 盘符快捷切换按钮 D:\\ (#83)')

    // 点「⬆ 上一级」从 C:\ 进入「此电脑」虚拟根
    await findButton(tree, '上一级').props.onClick()
    await harness.flush()
    tree = harness.evalTree(renderRoot())
    assert.match(textOf(tree), /此电脑（请选择磁盘）/)
    assert.equal(findButton(tree, '使用此目录').props.disabled, true, '位于「此电脑」根时不能误点保存空路径')

    // 点 D:\ 进入 D 盘目录并点击「使用此目录」保存
    await findButton(tree, 'D:\\').props.onClick()
    await harness.flush()
    tree = harness.evalTree(renderRoot())
    const useDirBtn = findButton(tree, '使用此目录')
    assert.equal(useDirBtn.props.disabled, false)
    await useDirBtn.props.onClick()
    await harness.flush()
    assert.deepEqual(savedDirs, ['D:\\MyMemes'], '应成功将非 C 盘目录保存到 setPacksDir')
  } finally {
    if (mounted) mounted.dispose()
    harness.unmountAll()
    globalThis.fetch = prevFetch
  }
})
