import test from 'node:test'
import assert from 'node:assert/strict'

/**
 * issue #30 的一键发图面板三项改造(第 4 项「用户侧显示」在 client-decorate.test.mjs):
 *
 * ① 图库 / 情绪改成两排多选 chip:都不选 = 不筛;结果 = 文字搜索 ∩ 所选图库 ∩ 所选情绪;
 *    情绪选项只在当前图库范围内派生、按数量降序带计数,右侧实时显示共 N 张。
 * ② 缩略图悬浮预览:1.5 倍大图 + 情绪 + 描述,右侧放不下翻左边,垂直按实测高度钳制,
 *    「指针离开 当前格子 ∪ 预览框」才关。
 * ③ 面板高度自适应:底边贴输入框(原来的 absolute 锚点不动),上缘不越窗口顶,网格内部滚。
 *
 * 筛选/计数/定位全是纯函数(exports.__test),这里先把它们钉死,再用极简 React 跑一遍真实
 * 渲染,断言 chip 上的计数、搜索后的张数、清空按钮。
 */

let hookStack = []
let stateCells = new Map()
let refCells = new Map()
let effectCells = new Map()
let pendingEffects = []
const allocSlot = () => {
  const frame = hookStack[hookStack.length - 1]
  assert.ok(frame, 'hook 只能在组件渲染期间调用')
  return frame.key + '#' + (frame.i++)
}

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
    const same = !!(prev && prev.deps && deps && prev.deps.length === deps.length
      && deps.every((d, i) => Object.is(d, prev.deps[i])))
    if (same) return
    effectCells.set(k, { deps: deps ? deps.slice() : null, cleanup: prev ? prev.cleanup : null })
    pendingEffects.push({ key: k, fn })
  },
  useRef(v) {
    const k = allocSlot()
    if (!refCells.has(k)) refCells.set(k, { current: v })
    return refCells.get(k)
  },
  useMemo(fn) { return fn() },
  useCallback(fn) { return fn },
  useSyncExternalStore(_subscribe, get) { return get() },
}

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
globalThis.window = {
  location: { origin: 'http://localhost', href: '' },
  open: () => null,
  __ModuleLoader__: {
    load(def) {
      globalThis.__dshMeme = def.factory((name) => {
        if (name === 'react') return React
        throw new Error('unexpected require: ' + name)
      })
    },
  },
}

// ---- 两个图库 5 张图:url 带包前缀(和真实 /dsh-memes-api?packId=all 的响应一致) ----
const row = (pack, tag, caption, file, keywords) => ({
  path: 'memes/' + tag + '/' + file, tag, file_name: file, caption,
  keywords: keywords || '', url: '/dsh-memes/' + pack + '/memes/' + tag + '/' + file,
})
const rows = [
  row('p1', 'happy', '开心猫', 'a.jpg', '猫 比心'),
  row('p1', 'sad', '难过狗', 'b.jpg', ''),
  row('p1', 'happy', '开心鱼', 'c.jpg', ''),
  row('p2', 'happy', 'GPT吉祥物', 'd.jpg', ''),
  row('p2', 'daily', '摸鱼', 'e.jpg', ''),
]
const packs = [{ id: 'p1', name: '包一', count: 3 }, { id: 'p2', name: '包二', count: 2 }]

const fetched = []
// 「点图直接发送」设置随面板数据下发;每个用例自己指定开/关
let mockPickerSendOnClick = true
// 点图附图(issue #73)开关与图片字节:只有附图用例才需要
let mockPickerAttachImage = true
// 模拟旧宿主:payload 里完全不带 pickerAttachImage 字段
let mockOmitPickerAttach = false
let mockImageBlob = null
globalThis.fetch = async (url) => {
  fetched.push(String(url))
  const reply = (data) => ({ ok: true, status: 200, json: async () => data, text: async () => JSON.stringify(data) })
  if (String(url).includes('/dsh-memes-api')) {
    const data = { ok: true, packId: 'p1', packs, memes: rows, tags: [], pickerSendOnClick: mockPickerSendOnClick, pickerHoverPreview: true }
    if (!mockOmitPickerAttach) data.pickerAttachImage = mockPickerAttachImage !== false
    return reply(data)
  }
  if (String(url).includes('/dsh-memes/') && mockImageBlob) {
    return { ok: true, status: 200, blob: async () => mockImageBlob }
  }
  return reply({ ok: false, error: 'unexpected ' + url })
}

await import('../client.js')

const {
  packOfUrl, pickerTagCounts, pickerFilter, fitPanelHeight, naturalPanelHeight, pickerHeightCap, topProbeHeight, fitResizeKey, panelVisibleTop, previewPosition, alignPreviewElement, liveCellRect, inKeepZone, uniqueKeys,
} = globalThis.__dshMeme.__test

// ---------- ① 多选筛选:范围 / 计数 / 交集 ----------

test('packOfUrl 从图片 url 反推出图库 id', () => {
  assert.equal(packOfUrl('/dsh-memes/p1/memes/happy/a.jpg'), 'p1')
  assert.equal(packOfUrl('http://127.0.0.1:3999/dsh-memes/dafeiyu-001/memes/daily/x.png'), 'dafeiyu-001')
  assert.equal(packOfUrl(''), '')
  assert.equal(packOfUrl('/other/path/a.jpg'), '')
})

test('情绪计数只在所选图库范围内派生,按数量降序', () => {
  assert.deepEqual(pickerTagCounts(rows, []).map((t) => t.tag + ':' + t.count), ['happy:3', 'daily:1', 'sad:1'])
  // 同数量按 tag 名稳定排序(daily < sad)
  assert.deepEqual(pickerTagCounts(rows, ['p1']).map((t) => t.tag + ':' + t.count), ['happy:2', 'sad:1'])
  assert.deepEqual(pickerTagCounts(rows, ['p2']).map((t) => t.tag + ':' + t.count), ['daily:1', 'happy:1'])
})

test('结果 = 文字搜索 ∩ 所选图库 ∩ 所选情绪;两者都不选 = 不筛', () => {
  assert.equal(pickerFilter(rows, [], [], '').length, 5, '都不选 = 全部')
  assert.equal(pickerFilter(rows, ['p2'], [], '').length, 2, '只看所选图库')
  assert.equal(pickerFilter(rows, [], ['happy'], '').length, 3, '只看所选情绪')
  assert.equal(pickerFilter(rows, ['p1', 'p2'], ['happy'], '').length, 3, '多选图库取并集')
  assert.equal(pickerFilter(rows, ['p1'], ['happy'], '').length, 2, '图库 ∩ 情绪')
  assert.equal(pickerFilter(rows, ['p2'], ['happy'], '猫').length, 0, '三层都命中才算:「猫」只在 p1 里')
})

test('文字搜索:空格分词全命中,描述/关键词/图名都算', () => {
  assert.equal(pickerFilter(rows, [], [], '开心').length, 3, '打了「开心」= happy 桶(标签的中文显示也参与),其中两条是描述里就有')
  assert.equal(pickerFilter(rows, [], [], '开心 猫').length, 1, '多个词要全命中')
  assert.equal(pickerFilter(rows, [], [], '比心').length, 1, '关键词也参与')
  assert.equal(pickerFilter(rows, [], [], 'b.jpg').length, 1, '文件名也参与')
  assert.equal(pickerFilter(rows, [], [], '开心 不存在的词').length, 0)
})

test('格子 key:url 撞车(两个图库收同一张图)也要唯一,否则 React 协调会错乱', () => {
  // 实测现象:筛到 2 张后网格里还剩两百多个旧格子 —— key 撞车时 React 删不干净
  const dupes = [rows[0], rows[0], rows[3], rows[0]]
  const keys = uniqueKeys(dupes)
  assert.equal(new Set(keys).size, keys.length, 'key 必须唯一')
  assert.deepEqual(keys, [rows[0].url + '#1', rows[0].url + '#2', rows[3].url + '#1', rows[0].url + '#3'])
})

// ---------- ③ 面板高度自适应 ----------

test('面板高度:自然高度与可用空间取小,兜一个最小高度', () => {
  assert.equal(fitPanelHeight(1000, 400), 400, '放不下就顶到可用高度,内容在网格里滚')
  assert.equal(fitPanelHeight(300, 1000), 300, '放得下就用自然高度,不空撑')
  assert.equal(fitPanelHeight(40, 1000), 180, '太矮时兜最小高度')
  assert.equal(fitPanelHeight(0, 0), 180, '量不到就退回最小高度(JS 增强失败也不能塌)')
  assert.equal(fitPanelHeight(1000, 400, 220), 400, '最小高度可覆盖')
})

test('面板高度:视口占比上限压住「窗口多高就长多高」(用户要的半屏高)', () => {
  // 窗口 1000 高、底边 864 时可用 776,但 46% = 460 才是最终高度 —— 半屏左右既能多看图,
  // 也不会把对话整个顶掉。三者取小,cap 最小就听 cap。
  assert.equal(fitPanelHeight(3928, 776, 180, 460), 460)
  assert.equal(fitPanelHeight(300, 776, 180, 460), 300, '自然高度更小时仍然听自然高度')
  assert.equal(fitPanelHeight(3928, 240, 180, 460), 240, '可用空间更小时仍然听可用空间')
  assert.equal(fitPanelHeight(3928, 776, 180, 0), 776, 'cap 非正数视为不设上限')
  assert.equal(fitPanelHeight(3928, 776, 180, Infinity), 776, '默认不设上限')
  assert.equal(fitPanelHeight(3928, 776, 180, 90), 180, 'cap 比最小高度还小时,最小高度优先(不能塌)')
})

test('自然高度不靠撤 max-height 去量,网格的滚动位置不会被夹到顶(issue #33)', () => {
  // 复刻 bug 现场:旧 fitPanel 把 max-height 撤成 none 再量高,网格的可用高度就等于整块内容高
  // (clientHeight 424 → 5156),滚动区间归零 → 浏览器把 scrollTop 夹到 0,还原也回不来。
  // 这个假网格会在 panel.style.maxHeight 被写时照着复现那次夹取。
  const grid = { scrollHeight: 5156, clientHeight: 424, scrollTop: 3000 }
  const panel = {
    style: {},
    getBoundingClientRect: () => ({ height: 625 }),
    querySelector: (sel) => (sel === '.mp-grid' ? grid : null),
  }
  Object.defineProperty(panel.style, 'maxHeight', {
    get: () => '',
    set: () => { grid.clientHeight = grid.scrollHeight; grid.scrollTop = 0 },
  })
  // 自然高度 = 外框高度 + 网格里被藏起来的那截(5156 - 424 = 4732)
  assert.equal(naturalPanelHeight(panel), 625 + 4732)
  assert.equal(grid.scrollTop, 3000, '量高不能写样式:一写就会把滚动位置夹到顶')
  assert.equal(grid.clientHeight, 424)
  // 网格不在(加载中 / 空 / 无匹配):面板没被压,外框高度本身就是自然高度
  assert.equal(naturalPanelHeight({ getBoundingClientRect: () => ({ height: 180 }), querySelector: () => null }), 180)
})

test('面板可见起点:宿主顶栏盖住的那段不算可用高度(issue #33 后续)', () => {
  // 真机实测:窗口高 1000、面板底边 864,面板长到 848 时顶边落到 y=16;
  // 宿主自己的标题栏(min-height:76px)画在面板上面,把面板盖住 0~76 这一段,
  // 其中正是搜索框 + 筛选开关那一行 —— 用户看到的就是「顶部没了」。
  const covered = (barBottom) => (y) => y >= barBottom
  // 顶栏 76:可见起点 76(顶栏下沿);再留 12px 呼吸间距 → 可用高度 = 864 - 88 = 776
  assert.equal(panelVisibleTop(16, 864, covered(76)), 76)
  assert.equal(864 - (panelVisibleTop(16, 864, covered(76)) + 12), 776)
  // 盖住的边界落在哪就是哪(二分精确到 1px,不再被固定步长带偏)
  assert.equal(panelVisibleTop(16, 864, covered(157)), 157)
  assert.equal(panelVisibleTop(200, 864, covered(76)), 200, '顶栏没挡到面板:可见起点就是面板顶边')
  // 没被挡时不加间距 —— 否则面板会白白矮 12px 且永远长不回来
  assert.equal(864 - panelVisibleTop(200, 864, covered(76)), 664)
  // 面板被整个盖住:可见起点塌到底边 → 可用高度 0,交给 fitPanelHeight 兜最小高度,不出负数
  assert.equal(panelVisibleTop(16, 60, () => false), 60)
  assert.equal(fitPanelHeight(3928, 60 - panelVisibleTop(16, 60, () => false)), 180, '全被盖住就兜最小高度,不出负数')
  // 退化区间(底边不高于顶边)不炸
  assert.equal(panelVisibleTop(80, 60, () => true), 60)
})

// ---------- ② issue #70:侧栏开合 / 逐格悬停不再引发面板抖动 ----------

test('量顶栏时的临时高度按最终上限封顶,不把整屏格子展开', () => {
  // 窗口 900 高:最终上限 46% = 414;底边 800 时旧写法会撑到 784
  assert.equal(topProbeHeight(800, 900), 414)
  // 面板本来就矮:按自身可用高度撑,不硬拉高
  assert.equal(topProbeHeight(120, 900), 104)
  // 退化输入不炸,也不出负数
  assert.equal(topProbeHeight(0, 900), 0)
  assert.equal(topProbeHeight(800, 0), 0)
  assert.equal(topProbeHeight('', ''), 0)
})

test('短窗口高度上限放宽到够三行,不再卡死在 46vh', () => {
  // 视口 480:46vh 只有 220(约 1.5 行);可用 276 时应给到 276
  assert.equal(pickerHeightCap(480, 276), 276)
  // 可用空间比 46vh 还小时,上限不往下压;最终高度由 avail 收口
  assert.equal(fitPanelHeight(9999, 200, 180, pickerHeightCap(480, 200)), 200)
  // 窗口够高时还是 46vh 的老规则
  assert.equal(pickerHeightCap(900, 700), 414)
  // 视口量不到时不硬撑
  assert.equal(pickerHeightCap(0, 300), 0)
  // 量顶栏的临时高度也跟着放宽:短窗口撑到 320 而不是 220
  assert.equal(topProbeHeight(480, 480), 320)
})

test('resize 失效键只看竖向几何:侧栏开合(只改宽度)不会作废顶栏缓存', () => {
  // 同一个视口高度 + 宿主高度:键一样 → 不重测
  assert.equal(fitResizeKey(900, 0), fitResizeKey(900, 0))
  // 窗口变高 / 输入框变高(宿主高度变) → 键变 → 作废重测
  assert.notEqual(fitResizeKey(900, 0), fitResizeKey(901, 0))
  assert.notEqual(fitResizeKey(900, 0), fitResizeKey(900, 44))
  // 宽度根本不参与键:侧栏动画逐帧改宽度不会产生新键
  assert.equal(fitResizeKey(900, 0), '900x0')
})

test('悬停格子的位置取实时矩形,不再用 pointerenter 的快照(issue #70)', () => {
  const stale = { left: 100, top: 100, right: 176, bottom: 176 }
  const fresh = { left: 300, top: 260, right: 376, bottom: 336 }
  const cellEl = { isConnected: true, getBoundingClientRect: () => fresh }
  assert.deepEqual(liveCellRect({ meme: {}, cellEl, cellRect: stale }), fresh, '格子挪了要按现读的来')
  // 格子被过滤掉:元素不在 DOM 了 → null(调用方收掉预览),不能退回旧位置
  assert.equal(liveCellRect({ meme: {}, cellEl: { isConnected: false }, cellRect: stale }), null)
  // 没有元素(旧状态)才退回快照
  assert.deepEqual(liveCellRect({ meme: {}, cellRect: stale }), stale)
  assert.equal(liveCellRect(null), null)
})

// ---------- ② 悬浮预览定位 / 关闭时机 ----------

test('悬浮预览:默认浮在格子右侧;右侧放不下翻到左侧', () => {
  const cell = { left: 100, top: 100, right: 176, bottom: 176 }
  const size = { width: 176, height: 184 }
  assert.deepEqual(previewPosition(cell, size, { width: 900, height: 800 }), { left: 186, top: 98 })
  // 右边只剩一点:翻到左侧(100 - 10 - 176 = -86 → 再钳到 8)
  assert.deepEqual(previewPosition({ ...cell, left: 40, right: 116 }, size, { width: 300, height: 800 }), { left: 8, top: 98 })
})

test('悬浮预览:垂直按实测高度钳制,最下面一排不被裁掉', () => {
  const size = { width: 176, height: 184 }
  // 面板里最后一排:格子底边贴窗口底,预览要往上收(800 - 184 - 8 = 608)
  assert.equal(previewPosition({ left: 10, top: 700, right: 86, bottom: 776 }, size, { width: 900, height: 800 }).top, 608)
  // 窗口特别矮也不能跑到负坐标
  assert.equal(previewPosition({ left: 10, top: 700, right: 86, bottom: 776 }, size, { width: 900, height: 200 }).top, 8)
})

test('悬浮预览:换内容后变高,按新的实测高度往上收', () => {
  // 上一帧量到 184,这一帧实际 260(描述长了一截):仍要按 260 收
  assert.equal(previewPosition({ left: 10, top: 700, right: 86, bottom: 776 }, { width: 176, height: 260 }, { width: 900, height: 800 }).top, 532)
})

// ---------- ②-1 issue #55:浮层按「实测坐标 → 目标坐标」反解(不能只钳边界) ----------

// 假预览:真实矩形 = 写进去的 left/top × 祖先 zoom 的缩放 + 祖先 transform 造成的整体偏移。
// 两种失真叠在一起,就是宿主里「预览跑到窗口右下角、离格子很远」的现场。
const fakePreview = ({ width = 176, height = 184, offsetX = 0, offsetY = 0, scale = 1 }) => {
  const box = { left: 0, top: 0 }
  const el = {
    box,
    writes: 0,
    style: {
      get left() { return box.left + 'px' },
      set left(v) { box.left = parseFloat(v); el.writes++ },
      get top() { return box.top + 'px' },
      set top(v) { box.top = parseFloat(v); el.writes++ },
    },
    getBoundingClientRect() {
      const left = box.left * scale + offsetX
      const top = box.top * scale + offsetY
      return { left, top, right: left + width * scale, bottom: top + height * scale }
    },
  }
  return el
}

test('悬浮预览:祖先整体平移时按实测反解,预览仍贴着格子', () => {
  // 宿主把输入区放在带 transform 的容器里:写 505,屏幕上出现在 785(偏 280/84)
  const target = { left: 505, top: 250 }
  const el = fakePreview({ offsetX: 280, offsetY: 84 })
  el.style.left = '505px'
  el.style.top = '250px'
  alignPreviewElement(el, target, 2)
  const r = el.getBoundingClientRect()
  assert.ok(Math.abs(r.left - target.left) <= 1, '左缘要对准格子右侧,实际 ' + r.left)
  assert.ok(Math.abs(r.top - target.top) <= 1, '上缘要对准格子顶,实际 ' + r.top)
  assert.ok(el.box.left < target.left, '写进去的值要把祖先偏移减掉,实际 ' + el.box.left)
})

test('悬浮预览:祖先 zoom 缩放坐标系,反解后仍贴着格子', () => {
  const target = { left: 505, top: 250 }
  // zoom 1.25:写 505 → 屏幕 671,整体再偏移 40/30
  const el = fakePreview({ scale: 1.25, offsetX: 40, offsetY: 30 })
  el.style.left = '505px'
  el.style.top = '250px'
  const before = el.getBoundingClientRect()
  assert.ok(before.left > target.left + 100, '先确认这个坐标确实被放大了')
  alignPreviewElement(el, target, 2)
  const r = el.getBoundingClientRect()
  assert.ok(Math.abs(r.left - target.left) <= 1, '缩放坐标系下左缘也要归位:' + r.left)
  assert.ok(Math.abs(r.top - target.top) <= 1, '缩放坐标系下上缘也要归位:' + r.top)
})

test('悬浮预览:目标本来就在正确位置时不再写样式(不引入抖动)', () => {
  const target = { left: 186, top: 98 }
  const el = fakePreview({})
  el.style.left = '186px'
  el.style.top = '98px'
  const writes = el.writes
  const out = alignPreviewElement(el, target, 2)
  assert.equal(el.writes, writes, '已经对准就不该再写 left/top')
  assert.deepEqual({ left: out.left, top: out.top }, target)
})

test('悬浮预览:还没进布局(全 0 矩形)时原样退回,不炸也不乱挪', () => {
  const el = {
    style: { left: '12px', top: '34px' },
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 0, bottom: 0 }),
  }
  const out = alignPreviewElement(el, { left: 200, top: 300 }, 2)
  assert.deepEqual({ left: out.left, top: out.top }, { left: 12, top: 34 })
  assert.deepEqual(el.style, { left: '12px', top: '34px' })
})

test('停留区 = 当前格子 ∪ 预览框,带 4px 容差', () => {
  const cell = { left: 100, top: 100, right: 176, bottom: 176 }
  const preview = { left: 8, top: 300, right: 184, bottom: 484 }
  assert.equal(inKeepZone([cell, preview], 140, 140), true, '格子内')
  assert.equal(inKeepZone([cell, preview], 90, 400), true, '预览框内(从格子挪到大图不能闪掉)')
  assert.equal(inKeepZone([cell, preview], 180, 180), true, '贴边 4px 内算还在(避免抖动)')
  assert.equal(inKeepZone([cell, preview], 200, 180), false, '离开格子 ∪ 预览框就关')
  assert.equal(inKeepZone([cell, preview], 140, 250), false, '面板下半的空白区不算停留')
  assert.equal(inKeepZone([], 140, 140), false)
  assert.equal(inKeepZone([{ left: 0, top: 0, right: 0, bottom: 0 }], 0, 0), false, '退化矩形直接跳过')
})

// ---------- 渲染:chip 计数 / 共 N 张 / 清空 / 发图回归 ----------

const walk = (node, fn) => {
  if (node == null || typeof node === 'boolean') return
  if (Array.isArray(node)) { for (const n of node) walk(n, fn); return }
  if (typeof node !== 'object') return
  fn(node)
  for (const kid of node.kids || []) walk(kid, fn)
}
const textOf = (node) => {
  let out = ''
  walk(node, (n) => { for (const kid of n.kids || []) if (typeof kid === 'string' || typeof kid === 'number') out += kid + ' ' })
  return out.replace(/\s+/g, ' ').trim()
}
const evalKids = (kids, path) => (kids || []).map((kid, i) => evalTree(kid, path + '/' + i))
function evalTree(node, path) {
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
const run = (el) => { hookStack = []; return evalTree(el, 'root') }
const flush = async () => {
  for (const eff of pendingEffects.splice(0)) {
    const cell = effectCells.get(eff.key) || {}
    if (typeof cell.cleanup === 'function') cell.cleanup()
    const cleanup = eff.fn()
    cell.cleanup = typeof cleanup === 'function' ? cleanup : null
    effectCells.set(eff.key, cell)
  }
  await new Promise((ok) => setTimeout(ok, 0))
  await new Promise((ok) => setTimeout(ok, 0))
}
const byClass = (tree, cls) => {
  const out = []
  walk(tree, (n) => {
    const c = n.props && n.props.className
    if (typeof c === 'string' && c.split(/\s+/).includes(cls)) out.push(n)
  })
  return out
}
const chipWith = (tree, label) => byClass(tree, 'mp-tag').find((n) => textOf(n).includes(label))

/**
 * 把筛选区摆成想要的状态再点 chip。展开状态记在模块级(关掉面板再打开要还在),
 * 于是同一个测试文件里会互相串 —— 每个用 chip 的用例先过一道这个,别依赖执行顺序。
 */
const ensureFilters = (tree, repaint, want = true) => {
  if ((byClass(tree, 'mp-filter-row').length > 0) === want) return tree
  const tg = byClass(tree, 'mp-toggle')[0]
  assert.ok(tg, '筛选开关必须在(收起时也得有入口)')
  tg.props.onClick()
  return repaint()
}

/** 装一遍插件并打开面板,返回当前这棵树 + 重绘函数 + setDraft 记录 */
const openBoard = async ({ sendOnClick = true, attach = true, omitAttachField = false, sessionId, conversationService, actions: actionExtra } = {}) => {
  mockPickerSendOnClick = sendOnClick
  mockPickerAttachImage = attach
  mockOmitPickerAttach = omitAttachField
  hookStack = []
  stateCells = new Map()
  refCells = new Map()
  effectCells = new Map()
  pendingEffects = []
  const calls = []
  const inputActions = {
    setDraft: (text) => calls.push({ kind: 'setDraft', text }),
    submit: () => calls.push({ kind: 'submit' }),
    ...(actionExtra || {}),
  }
  const slots = {
    registered: [],
    inject(_name, fn) { fn() },
    register(meta, render) { this.registered.push({ meta, render }) },
  }
  globalThis.__dshMeme.apply({
    get: (name) => (name === 'slots' ? slots : (name === 'conversation' ? conversationService : undefined)),
    effect: () => {},
  })
  const find = (name) => slots.registered.find((r) => r.meta.name === name && r.meta.id === 'meme-picker')
  const props = {
    inputActions,
    useInput: (s) => s({ draft: '先说两句' }),
    ...(sessionId ? { sessionId } : {}),
  }

  const trigger = find('conversation.input.left')
  const buttonTree = run(trigger.render(props))
  let button = null
  walk(buttonTree, (n) => { if (!button && n.props && typeof n.props.onClick === 'function') button = n })
  button.props.onClick({ preventDefault() {}, stopPropagation() {} })

  const overlay = find('conversation.input.overlay')
  run(overlay.render(props))
  await flush()
  const repaint = () => run(overlay.render(props))
  return { board: repaint(), repaint, calls }
}

// 注意:这个用例必须排在最前 —— 面板首次渲染的默认状态(筛选收起)只在这里是原生的,
// 之后的用例会按需把筛选区展开,而展开状态是模块级记忆的。
test('打开面板拉的是全量(packId=all),默认不筛就是跨图库全部;筛选区默认收起', async () => {
  fetched.length = 0
  const { board } = await openBoard()
  assert.ok(fetched.some((u) => u.includes('packId=all')), '多选筛选/情绪计数要全量数据:' + fetched.join(' '))
  assert.equal(byClass(board, 'mp-cell').length, 5, '两个图库的图都要出来')
  assert.equal(textOf(byClass(board, 'mp-count')[0]), '共 5 张')
  // 图库一多,两排 chip 能吃掉大半个面板;默认收起,只留一个开关
  assert.equal(byClass(board, 'mp-filter-row').length, 0, '默认不铺 chip')
  assert.equal(chipWith(board, '包一'), undefined)
  assert.equal(textOf(chipWith(board, '筛选')), '筛选 ▼', '收起时要有带方向的开关')
  assert.equal(chipWith(board, '筛选').props['aria-expanded'], 'false')
})

test('表情格不挂原生 title:否则 tooltip 会压在悬浮预览上,两个提示重着显示', async () => {
  const { board } = await openBoard()
  const cells = byClass(board, 'mp-cell')
  assert.ok(cells.length > 0, '先得有格子')
  for (const c of cells) {
    assert.equal(c.props.title, undefined, '格子上不能有 title(预览里已经有描述/文件名:' + c.props.title + ')')
  }
})

test('开关动效:视觉层在 .mp-body 里,悬浮预览不跟着动画层缩放', async () => {
  const { board, repaint } = await openBoard()
  // 数据到位后才会挂进入动画:openBoard 返回的那次渲染把 fit effect 排进了队列,先跑它
  await flush()
  const tree = repaint()
  const panel = byClass(tree, 'meme-picker')[0]
  assert.ok(panel, '面板要渲染')
  assert.match(panel.props.className, /(^|\s)mp-in(\s|$)/, '数据到位、量完布局后要挂进入动画,不能停在 mp-pre')
  const body = byClass(tree, 'mp-body')
  assert.equal(body.length, 1, '面板视觉层只包一层')
  assert.equal(byClass(body[0], 'mp-grid').length, 1, '网格在动画层里')
  assert.equal(byClass(body[0], 'mp-search').length, 1, '搜索框在动画层里')
  // 悬停预览必须留在动画层外:动画层缩放/位移时,固定定位的预览不能被卷进它的坐标系
  const cell = byClass(tree, 'mp-cell')[0]
  cell.props.onPointerEnter({
    currentTarget: {
      isConnected: true,
      getBoundingClientRect: () => ({ left: 0, top: 0, right: 76, bottom: 76 }),
    },
  })
  const hovered = repaint()
  assert.equal(byClass(hovered, 'mp-hover').length, 1, '悬停后要出预览')
  assert.equal(byClass(byClass(hovered, 'mp-body')[0], 'mp-hover').length, 0, '预览不能放进 .mp-body')
})

test('筛选区:点开关展开出两排 chip,再点收起;选中状态与开关上的计数都留着', async () => {
  const { board, repaint } = await openBoard()
  let tree = ensureFilters(board, repaint, false)
  const toggle = chipWith(tree, '筛选')
  toggle.props.onClick()
  tree = repaint()
  assert.equal(byClass(tree, 'mp-filter-row').length, 2, '展开后是图库 + 情绪两排')
  assert.equal(chipWith(tree, '筛选').props['aria-expanded'], 'true')
  assert.ok(chipWith(tree, '包一'), '图库 chip 带名字')
  assert.equal(textOf(chipWith(tree, '包一')), '包一 3', 'chip 上带张数')
  assert.ok(chipWith(tree, '开心'), '情绪 chip 用中文标签')
  // 收起:chip 全部撤掉,但已经选中的筛选仍然生效,开关上还要看得出选了几个
  chipWith(tree, '包二').props.onClick()
  tree = repaint()
  chipWith(tree, '筛选').props.onClick()
  tree = repaint()
  assert.equal(byClass(tree, 'mp-filter-row').length, 0, '收起后 chip 不渲染')
  assert.equal(textOf(chipWith(tree, '筛选')), '筛选 1 ▼', '开关上显示选中的筛选个数')
  assert.equal(textOf(byClass(tree, 'mp-count')[0]), '共 2 张', '收起不等于清空筛选')
  assert.equal(byClass(tree, 'mp-cell').length, 2)
})

test('图库 chip 多选:点一下只看它,再点取消;情绪 chip 跟着重新派生', async () => {
  const { board, repaint } = await openBoard()
  let tree = ensureFilters(board, repaint)
  assert.equal(textOf(chipWith(tree, '包一')), '包一 3', 'chip 上要带张数')
  chipWith(tree, '包二').props.onClick()
  const filtered = repaint()
  assert.equal(textOf(byClass(filtered, 'mp-count')[0]), '共 2 张')
  assert.equal(byClass(filtered, 'mp-cell').length, 2)
  assert.ok(chipWith(filtered, '开心'), '包二里的 happy 要用中文标签显示')
  assert.equal(chipWith(filtered, '难过'), undefined, '包里没有的情绪不该列出来')
  // 再点一次取消 → 回到全部
  chipWith(filtered, '包二').props.onClick()
  assert.equal(textOf(byClass(repaint(), 'mp-count')[0]), '共 5 张')
})

test('情绪 chip 多选 + 搜索框:两层取交集,清空一键复位', async () => {
  const { board, repaint } = await openBoard()
  let tree = ensureFilters(board, repaint)
  chipWith(tree, '难过').props.onClick()
  tree = repaint()
  assert.equal(textOf(byClass(tree, 'mp-count')[0]), '共 1 张')
  // 搜一个跟「难过」不沾边的词 → 交集为空
  byClass(tree, 'mp-search')[0].props.onChange({ target: { value: '开心' } })
  tree = repaint()
  assert.equal(textOf(byClass(tree, 'mp-count')[0]), '共 0 张')
  assert.ok(textOf(tree).includes('没有匹配的表情包'))
  // 清空:搜索 + 两排 chip 一起复位
  const clear = byClass(tree, 'mp-clear')[0]
  assert.ok(clear, '有筛选条件时才有清空按钮')
  clear.props.onClick()
  tree = repaint()
  assert.equal(textOf(byClass(tree, 'mp-count')[0]), '共 5 张')
  assert.equal(byClass(tree, 'mp-clear').length, 0, '没有筛选条件就不显示清空')
})

test('点图行为跟随设置:开启=直接发送;关闭=只放进草稿(issue #61)', async () => {
  // 开启(默认):保持老的一键发图
  const on = await openBoard({ sendOnClick: true })
  byClass(on.board, 'mp-cell')[0].props.onClick()
  await new Promise((ok) => setTimeout(ok, 0))
  const onDraft = on.calls.filter((c) => c.kind === 'setDraft')
  assert.equal(onDraft.length, 1)
  assert.equal(onDraft[0].text, '先说两句\n[表情: 开心猫]', '草稿带上原有文字(跨图库也不变)')
  assert.ok(on.calls.some((c) => c.kind === 'submit'), '开启时点一张直接发送')

  // 关闭:只放草稿,不提交
  const off = await openBoard({ sendOnClick: false })
  byClass(off.board, 'mp-cell')[0].props.onClick()
  await new Promise((ok) => setTimeout(ok, 0))
  const offDraft = off.calls.filter((c) => c.kind === 'setDraft')
  assert.equal(offDraft.length, 1)
  assert.equal(offDraft[0].text, '先说两句\n[表情: 开心猫]')
  assert.ok(!off.calls.some((c) => c.kind === 'submit'), '关闭时不能自动提交')
})

// ---------- issue #73:点图把原图挂成附件(宿主私有 createDrafts/addAttachments) ----------

const settle = async () => { for (let i = 0; i < 6; i++) await new Promise((ok) => setTimeout(ok, 0)) }

const attachBoard = async ({ sendOnClick = true, attach = true, conversation } = {}) => {
  mockImageBlob = new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], { type: 'image/png' })
  const created = []
  const released = []
  const attached = []
  const conv = conversation || {
    createDrafts(sessionId, files, uploadImages) {
      created.push({ sessionId, files, uploadImages })
      return [{ id: 'draft-1' }]
    },
    releaseDraftAttachment(id) { released.push(id) },
  }
  const board = await openBoard({
    sendOnClick,
    attach,
    sessionId: 'sess-1',
    conversationService: conv,
    actions: { addAttachments: (ids) => { attached.push(ids); return true } },
  })
  return { ...board, created, released, attached }
}

test('issue #73 附图:createDrafts + addAttachments 成功时只发附件,不再拼文字标记', async () => {
  const on = await attachBoard({ sendOnClick: true })
  byClass(on.board, 'mp-cell')[0].props.onClick()
  await settle()
  assert.equal(on.created.length, 1, '要按当前会话建 image draft')
  assert.equal(on.created[0].sessionId, 'sess-1')
  assert.equal(on.created[0].uploadImages, false, '内联字节,不走后台上传')
  assert.equal(on.created[0].files.length, 1)
  assert.equal(on.created[0].files[0].type, 'image/png')
  assert.equal(on.created[0].files[0].name, 'a.jpg', '保留图库里的原文件名')
  assert.deepEqual(on.attached, [['draft-1']], 'draft id 要挂进输入框')
  assert.equal(on.calls.filter((c) => c.kind === 'setDraft').length, 0, '附图成功就不再插 [表情: 描述](避免同一张图显示两次)')
  assert.ok(on.calls.some((c) => c.kind === 'submit'), '仍然直接发送')
})

test('issue #73 附图:关闭「点图直接发送」时把图挂进草稿,不提交', async () => {
  const off = await attachBoard({ sendOnClick: false })
  byClass(off.board, 'mp-cell')[0].props.onClick()
  await settle()
  assert.deepEqual(off.attached, [['draft-1']])
  assert.equal(off.calls.filter((c) => c.kind === 'setDraft').length, 0)
  assert.ok(!off.calls.some((c) => c.kind === 'submit'), '草稿模式不能自动提交')
})

test('issue #73 附图:只插入模式可以连续点多张,面板不关', async () => {
  let n = 0
  const conversation = {
    createDrafts: () => [{ id: 'draft-' + (++n) }],
    releaseDraftAttachment: () => {},
  }
  const off = await attachBoard({ sendOnClick: false, conversation })
  const cells = () => byClass(off.board, 'mp-cell')
  cells()[0].props.onClick()
  await settle()
  cells()[1].props.onClick()
  await settle()
  assert.deepEqual(off.attached, [['draft-1'], ['draft-2']], '每点一张都要追加一个附件')
  assert.ok(!off.calls.some((c) => c.kind === 'submit'), '连续点多张时不能自动提交')
  const tree = off.repaint()
  assert.ok(byClass(tree, 'mp-cell').length > 0, '点完面板要留在原地,才能继续点下一张')
  assert.match(textOf(byClass(tree, 'mp-count')[0]), /已加入 2 张/, '面板上要显示已加入几张')
})

test('issue #73 附图:addAttachments 拒绝时释放 draft 并退回文字标记', async () => {
  mockImageBlob = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' })
  const released = []
  const conversation = {
    createDrafts: () => [{ id: 'draft-x' }],
    releaseDraftAttachment: (id) => released.push(id),
  }
  const board = await openBoard({
    sendOnClick: true,
    sessionId: 'sess-1',
    conversationService: conversation,
    actions: { addAttachments: () => false },
  })
  byClass(board.board, 'mp-cell')[0].props.onClick()
  await settle()
  assert.deepEqual(released, ['draft-x'], '挂不进去要把半成品 draft 释放掉')
  const drafts = board.calls.filter((c) => c.kind === 'setDraft')
  assert.equal(drafts.length, 1)
  assert.equal(drafts[0].text, '先说两句\n[表情: 开心猫]', '退回老行为,不能把点图弄坏')
  assert.ok(board.calls.some((c) => c.kind === 'submit'))
})

test('issue #73 附图:设置关闭 / 宿主没有会话服务时完全不走附件接口', async () => {
  // 设置关闭
  const off = await attachBoard({ attach: false })
  byClass(off.board, 'mp-cell')[0].props.onClick()
  await settle()
  assert.equal(off.created.length, 0, '设置关闭不建 draft')
  assert.equal(off.attached.length, 0)
  assert.equal(off.calls.filter((c) => c.kind === 'setDraft')[0].text, '先说两句\n[表情: 开心猫]')

  // 老宿主/单测环境没有 sessionId:不取图,直接文字
  mockImageBlob = new Blob([new Uint8Array([1])], { type: 'image/png' })
  const plain = await openBoard({ sendOnClick: true })
  byClass(plain.board, 'mp-cell')[0].props.onClick()
  await settle()
  assert.equal(plain.calls.filter((c) => c.kind === 'setDraft')[0].text, '先说两句\n[表情: 开心猫]')
})

test('issue #73 附图:宿主缺省该字段时默认关闭,点图只发文字标记', async () => {
  mockImageBlob = new Blob([new Uint8Array([1])], { type: 'image/png' })
  const created = []
  const conversation = {
    createDrafts(...args) { created.push(args); return [{ id: 'draft-default' }] },
    releaseDraftAttachment() {},
  }
  const board = await openBoard({
    omitAttachField: true,
    sessionId: 'sess-1',
    conversationService: conversation,
  })
  byClass(board.board, 'mp-cell')[0].props.onClick()
  await settle()
  assert.equal(created.length, 0, '默认关闭时不能建 image draft')
  const drafts = board.calls.filter((c) => c.kind === 'setDraft')
  assert.equal(drafts.length, 1)
  assert.equal(drafts[0].text, '先说两句\n[表情: 开心猫]', '只把 [表情: 描述] 放进输入框')
  assert.ok(board.calls.some((c) => c.kind === 'submit'), '点图直接发送仍然生效')
})
