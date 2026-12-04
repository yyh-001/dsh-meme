/**
 * 工具注册时机兜底（issue #51）。
 *
 * dsh 0.2.1-rc.x 冷启动时，apply 同步路径里 ctx.tools 可能尚未对 agent 平面生效：
 * - 宿主有 ctx.inject：挪进 inject(['tools']) 回调，tools 服务 ACTIVE 后注册，恰好一次；
 * - 老宿主无 inject：同步注册，抛错则按指数退避重试，duplicate 视为已注册；
 * - 失败双路上报：console.error + ctx.logger.error（桌面端会收走 stdout）；
 * - 注册到 ctx.effect 的清理器会在插件卸载时取消全部待发定时器。
 *
 * @param {object} ctx 插件上下文
 * @param {string} label 工具名（日志用）
 * @param {() => void} register 真正执行注册的 thunk
 * @param {{retryBaseMs?: number, retryMax?: number}} [options] 测试注入退避参数
 */
export function registerToolWhenReady(ctx, label, register, options = {}) {
  const retryBaseMs = typeof options.retryBaseMs === 'number' ? options.retryBaseMs : 1000
  const retryMax = typeof options.retryMax === 'number' ? options.retryMax : 5
  const report = (error, attempt) => {
    const detail = error instanceof Error ? error.message : String(error)
    const text = `[dsh-expression] ${label} 注册失败(不影响 API/面板${attempt ? `,第 ${attempt} 次重试` : ''}): ${detail}`
    console.error(text)
    try {
      if (ctx.logger && typeof ctx.logger.error === 'function') ctx.logger.error(text)
    } catch { /* logger 缺席不连坐 */ }
  }
  const safeRegister = (attempt) => {
    try {
      register()
      return true
    } catch (error) {
      if (/duplicate/i.test(String((error && error.message) || error))) return true
      report(error, attempt)
      return false
    }
  }
  if (typeof ctx.inject === 'function') {
    try {
      ctx.inject(['tools'], () => { safeRegister(null) })
      return
    } catch (error) { report(error, null) /* inject 挂不上:退回同步+重试 */ }
  }
  if (safeRegister(null)) return
  // 同步注册失败:指数退避重试(1s、2s、4s…),总共 retryMax 次;每次失败都上报。
  const timers = new Set()
  if (typeof ctx.effect === 'function') {
    try {
      ctx.effect(
        () => () => { for (const t of timers) clearTimeout(t); timers.clear() },
        `dsh-expression: ${label} retry timers`,
      )
    } catch { /* effect 缺席不连坐 */ }
  }
  let attempts = 0
  const scheduleRetry = () => {
    attempts++
    const delay = retryBaseMs * Math.pow(2, attempts - 1)
    const timer = setTimeout(() => {
      timers.delete(timer)
      if (safeRegister(attempts)) return
      if (attempts < retryMax) scheduleRetry()
    }, delay)
    timers.add(timer)
  }
  scheduleRetry()
}
