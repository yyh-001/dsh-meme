import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createPickerLayoutController } from '../src/client/picker/layout.js'

/**
 * issue #77 行为回归测试：
 * 首次打开选图面板时高度被压到 180px，切一次筛选（或关掉再开）才恢复。
 *
 * 直接驱动提取出的 `createPickerLayoutController`（并核验打包后的 `client.js` 导出一致），
 * 用真实模拟面板 + 受 `pointerEvents` 影响的 `elementFromPoint` + 可控定时器，
 * 端到端验证：
 *   1. `measureTopLimit` 在 `mp-pre(pointer-events:none)` 期间临时恢复 `pointerEvents = 'auto'`，
 *      且无论正常返回还是抛错，`finally` 都还原 `pointerEvents` 与 `maxHeight`；
 *   2. 关闭面板（`onClose`）清空 `topLimit` 缓存，重开时即使自然高度 `nat` 不变也会重测；
 *   3. 进入动画结束（`onAnimationEnd`）与 260ms 兜底定时器都清空 `topLimit` 后重测；
 *   4. 900ms 数据兜底定时器也清空 `topLimit` 后重测并触发进入动画。
 */

function createMockTimers() {
  let nextId = 1
  const pending = new Map()
  return {
    setTimer(fn, ms) {
      const id = nextId++
      pending.set(id, { id, fn, ms })
      return id
    },
    clearTimer(id) {
      pending.delete(id)
    },
    list() {
      return [...pending.values()]
    },
    fireByDelay(ms) {
      const hit = [...pending.values()].find((t) => t.ms === ms)
      assert.ok(hit, `expected pending timer with delay ${ms}ms, got: ${[...pending.values()].map((t) => t.ms).join(',')}`)
      pending.delete(hit.id)
      hit.fn()
    },
  }
}

function createMockPanel({ bottom = 860, naturalHeight = 600, initialHeight = 180, pointerEvents = 'none' } = {}) {
  const attrs = {}
  const grid = { scrollHeight: naturalHeight, clientHeight: initialHeight, scrollTop: 120 }
  const panel = {
    attrs,
    style: { maxHeight: initialHeight + 'px', pointerEvents },
    getBoundingClientRect() {
      const curH = parseFloat(this.style.maxHeight) || initialHeight
      return { left: 20, width: 480, top: bottom - curH, bottom, height: curH }
    },
    querySelector(sel) {
      return sel === '.mp-grid' ? grid : null
    },
    contains(el) {
      return el === panel
    },
    setAttribute(k, v) {
      attrs[k] = String(v)
    },
    grid,
  }
  return panel
}

test('issue #77: measureTopLimit 在 mp-pre 期间临时恢复 pointerEvents=auto 并在 finally 还原', () => {
  const panel = createMockPanel({ bottom: 860, naturalHeight: 600, initialHeight: 180, pointerEvents: 'none' })
  const seenPointerEvents = []

  const ctrl = createPickerLayoutController({
    getPanel: () => panel,
    getViewportHeight: () => 900,
    isOpen: () => true,
    isEntering: () => false,
    setEntering: () => {},
    elementFromPoint(_x, y) {
      seenPointerEvents.push(panel.style.pointerEvents)
      // 模拟真实浏览器：若没有临时设为 auto，mp-pre 的 pointer-events:none 会让命中测试完全跳过面板
      if (panel.style.pointerEvents !== 'auto') return null
      // 宿主顶栏占 0..76px；y >= 76 命中面板
      return y >= 76 ? panel : { tagName: 'HEADER' }
    },
  })

  const limit = ctrl.measureTopLimit(panel, 860, 600)
  assert.ok(seenPointerEvents.length > 0, '应执行命中探测')
  assert.ok(seenPointerEvents.every((pe) => pe === 'auto'), '探测期间 panel.style.pointerEvents 必须为 auto')
  assert.equal(panel.style.pointerEvents, 'none', '测完必须还原 pointerEvents')
  assert.equal(panel.style.maxHeight, '180px', '测完必须还原 maxHeight')
  assert.equal(panel.grid.scrollTop, 120, '测完必须保持网格 scrollTop 不被夹掉')
  // 面板探测高度 414 -> box.top = 860 - 414 = 446 > 76，没被顶栏挡住，可见起点即 box.top=446
  assert.equal(limit, 446)

  // 即使 elementFromPoint 抛错，finally 也必须还原 pointerEvents 与 maxHeight
  const throwingCtrl = createPickerLayoutController({
    getPanel: () => panel,
    getViewportHeight: () => 900,
    isOpen: () => true,
    isEntering: () => false,
    setEntering: () => {},
    elementFromPoint() {
      assert.equal(panel.style.pointerEvents, 'auto')
      throw new Error('probe failed')
    },
  })
  const fallbackLimit = throwingCtrl.measureTopLimit(panel, 860, 600)
  assert.equal(fallbackLimit, 16, '抛错时退回默认边距 16')
  assert.equal(panel.style.pointerEvents, 'none', '抛错后仍必须还原 pointerEvents')
  assert.equal(panel.style.maxHeight, '180px', '抛错后仍必须还原 maxHeight')
})

test('issue #77: 关闭面板时清空 topLimit 缓存，重开后不能复用上次的坏值', () => {
  const panel = createMockPanel({ bottom: 860, naturalHeight: 600, initialHeight: 180, pointerEvents: '' })
  let open = true
  let entering = false
  let occluded = true // 首次打开时整个被遮挡 -> limit 塌到底边 860 -> 面板被压成 180px

  const timers = createMockTimers()
  const ctrl = createPickerLayoutController({
    getPanel: () => panel,
    getViewportHeight: () => 900,
    isOpen: () => open,
    isEntering: () => entering,
    setEntering: (v) => { entering = v },
    elementFromPoint: (_x, y) => (occluded ? null : (y >= 76 ? panel : null)),
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
  })

  const first = ctrl.fitPanel()
  assert.equal(first.finalH, 180, '首次全遮挡被兜底压到 180px')
  assert.equal(panel.style.maxHeight, '180px')
  assert.ok(ctrl.getTopLimit() && ctrl.getTopLimit().limit === 860 + 12, '坏的 topLimit 暂时被缓存')

  // 遮挡解除但自然高度 nat 仍为 600；如果不清缓存，fitPanel 会继续复用 872 导致卡在 180px
  occluded = false
  const cachedStillBad = ctrl.fitPanel()
  assert.equal(cachedStillBad.finalH, 180, '未清缓存时同 nat 确实会复用旧值（复现 issue #77 前提）')

  // 关面板：必须清空 topLimit 缓存与定时器
  open = false
  ctrl.onClose()
  assert.equal(ctrl.getTopLimit(), null, 'onClose 必须清空 topLimit 缓存')
  assert.equal(entering, false)

  // 重开后同 nat 重测：恢复正常高度 414px（900 * 0.46）
  open = true
  const reopened = ctrl.fitPanel()
  assert.equal(reopened.finalH, 414, '重开后应重测并恢复正常高度 414px')
  assert.equal(panel.style.maxHeight, '414px')
})

test('issue #77: onAnimationEnd 与 260ms 兜底定时器都必须清空 topLimit 后重测', () => {
  for (const mode of ['animationend', 'timeout-260']) {
    const panel = createMockPanel({ bottom: 860, naturalHeight: 600, initialHeight: 180, pointerEvents: '' })
    let open = true
    let entering = false
    let occluded = true
    let afterFitCalls = 0
    const timers = createMockTimers()

    const ctrl = createPickerLayoutController({
      getPanel: () => panel,
      getViewportHeight: () => 900,
      isOpen: () => open,
      isEntering: () => entering,
      setEntering: (v) => { entering = v },
      onAfterFit: () => { afterFitCalls++ },
      elementFromPoint: (_x, y) => (occluded ? null : (y >= 76 ? panel : null)),
      setTimer: timers.setTimer,
      clearTimer: timers.clearTimer,
    })

    // 首次同步：数据已就绪，但量到坏值 180px 并启动进入动画（挂上 260ms 兜底）
    ctrl.onLayoutSync(true)
    assert.equal(panel.style.maxHeight, '180px')
    assert.equal(entering, true)
    assert.equal(ctrl.isAnimGuarded(), true)

    // 动画结束后遮挡消除（例如 transform 结束）
    occluded = false
    const beforeAfterFit = afterFitCalls
    if (mode === 'animationend') {
      ctrl.onAnimationEnd(false)
      assert.equal(timers.list().length, 0, 'animationend 后应清掉 260ms 兜底定时器')
    } else {
      timers.fireByDelay(260)
    }

    assert.equal(ctrl.isAnimGuarded(), false, mode + ' 后必须解除动画守卫')
    assert.equal(panel.style.maxHeight, '414px', mode + ' 必须清空坏缓存并重测到正常高度 414px')
    assert.equal(afterFitCalls, beforeAfterFit + 1, mode + ' 后应重放预览回调')
  }
})

test('issue #77: 900ms 数据兜底定时器也必须清空 topLimit 后重测并启动进入动画', () => {
  const panel = createMockPanel({ bottom: 860, naturalHeight: 600, initialHeight: 180, pointerEvents: '' })
  let open = true
  let entering = false
  let occluded = true
  const timers = createMockTimers()

  const ctrl = createPickerLayoutController({
    getPanel: () => panel,
    getViewportHeight: () => 900,
    isOpen: () => open,
    isEntering: () => entering,
    setEntering: (v) => { entering = v },
    elementFromPoint: (_x, y) => (occluded ? null : (y >= 76 ? panel : null)),
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
  })

  // 数据未就绪（loaded=false）：量到坏值并挂 900ms 数据兜底
  ctrl.onLayoutSync(false)
  assert.equal(panel.style.maxHeight, '180px')
  assert.equal(entering, false, 'loaded=false 时暂不启动进入动画')

  occluded = false
  timers.fireByDelay(900)
  assert.equal(panel.style.maxHeight, '414px', '900ms 兜底必须先清缓存再 fitPanel，恢复 414px')
  assert.equal(entering, true, '900ms 兜底后应触发 startEnter()')
  assert.ok(timers.list().some((t) => t.ms === 260), 'startEnter() 应继续挂上 260ms 动画结束兜底')
})

test('issue #77: 打包产物 client.js 暴露同一布局控制器并保留行为', async () => {
  const prevWindow = globalThis.window
  let plugin = null
  globalThis.window = {
    location: { origin: 'http://localhost', href: '' },
    __ModuleLoader__: {
      load(def) {
        plugin = def.factory((name) => {
          if (name === 'react') return {}
          throw new Error('unexpected require: ' + name)
        })
      },
    },
  }
  try {
    await import('../client.js?issue77=' + Date.now())
  } finally {
    if (prevWindow === undefined) delete globalThis.window
    else globalThis.window = prevWindow
  }
  assert.equal(typeof plugin.__test.createPickerLayoutController, 'function')
})

test('切换 tab（多图 -> 少图/空态）时悬浮窗高度保持稳定不跳动', () => {
  const panel = createMockPanel({ bottom: 860, naturalHeight: 600, initialHeight: 180, pointerEvents: '' })
  const ctrl = createPickerLayoutController({
    getPanel: () => panel,
    getViewportHeight: () => 900,
    isOpen: () => true,
    isEntering: () => true,
    setEntering: () => {},
    elementFromPoint: (_x, y) => (y >= 76 ? panel : null),
  })

  // 全部 tab（大量表情，自然高度 600）
  const full = ctrl.fitPanel()
  assert.equal(full.finalH, 414)
  assert.equal(panel.style.height, '414px')
  assert.equal(panel.style.maxHeight, '414px')

  // 切到「最近/收藏」tab（仅有 1 张表情或空态，自然高度骤降到 180）
  panel.grid.scrollHeight = 180
  panel.grid.clientHeight = 180
  const sparse = ctrl.fitPanel()
  assert.equal(sparse.finalH, 414, '切换少图 tab 时悬浮窗高度应保持不变')
  assert.equal(panel.style.height, '414px')
  assert.equal(panel.style.maxHeight, '414px')
})
