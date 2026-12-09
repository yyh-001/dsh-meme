import { join } from 'node:path'
import { normalizeQqSendEdge, normalizeSendMode, resolveSendGear } from '../config/settings-store.js'
import { shouldResizeForQq } from '../delivery/channel.js'
import { resizeForQq } from '../delivery/qq-resize.js'
import { registerSendMemeTool } from './send-meme.js'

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

/**
 * 装配 `send_meme` 渠道参数（含 QQ/OneBot 缩图与主动发图门控）并按 Web / QQ / 延迟 QQ 就绪注册。
 */
export function registerSendMemeChannels(ctx, {
  sampler,
  channels,
  settingsStore,
  packsDirNow,
  urlPrefix,
  recentCaptionUrls,
  exposureTracker,
  resolveAgentRouteContext,
}) {
  const prepareSendPath = async (absPath, { channel = '', mode = '' } = {}) => {
    const s = settingsStore.read()
    if (s.qqSendResize !== true || !shouldResizeForQq(mode, channel)) return absPath
    try {
      return await resizeForQq(absPath, {
        edge: normalizeQqSendEdge(s.qqSendEdge),
        cacheDir: join(packsDirNow(), '.send-cache'),
      })
    } catch (error) {
      console.log('[dsh-expression] QQ 缩图失败,按原图发送:', error instanceof Error ? error.message : String(error))
      return absPath
    }
  }
  const sendToolOptions = () => ({
    imChannelOf: channels.imChannelOf,
    imReady: channels.hasImDelivery(),
    sendMode: () => normalizeSendMode(settingsStore.read().sendMode),
    proactiveGate: () => {
      const s = settingsStore.read()
      return resolveSendGear(s) === 'off' && normalizeSendMode(s.sendMode) === 'auto' ? false : null
    },
    prepareSendPath,
    toolImageOf: channels.toolImageOf,
    remoteRenderOf: channels.remoteRenderLikely,
    deliveryToolOf: channels.deliveryOf,
    tagStats: (overridePackIds) => sampler.tagStats(overridePackIds),
    enabledPacksMeta: (overridePackIds) => sampler.enabledPacksMeta(overridePackIds),
    recentCaptionUrls,
    exposureTracker,
    resolveAgentRouteContext,
  })
  const qq = ctx.get && ctx.get('companionQq')
  const sendImage = qq !== undefined && typeof qq.sendImage === 'function' ? (p, c) => qq.sendImage(p, c) : null
  if (sendImage || urlPrefix) {
    registerToolWhenReady(ctx, 'send_meme', () => {
      registerSendMemeTool(ctx, sampler, sendImage, urlPrefix, sendToolOptions())
      console.log(`[dsh-expression] send_meme 已注册(${sendImage ? 'QQ' : 'Web'}通道${!sendImage && channels.hasImDelivery() ? '+IM' : ''}${!sendImage && channels.onebotDelivery !== 'off' ? '+OneBot' : ''},${urlPrefix || '无路由'},远程出图=${channels.remoteImageMode})`)
    })
  } else {
    console.log('[dsh-expression] 无可用发送通道(需要 dsh-companion 的 QQ 或 webServer),未注册 send_meme')
  }
  ctx.on('companionQq/available', () => {
    if (sendImage || urlPrefix) return
    const qqNow = ctx.get && ctx.get('companionQq')
    if (qqNow !== undefined && typeof qqNow.sendImage === 'function') {
      registerToolWhenReady(ctx, 'send_meme', () => {
        registerSendMemeTool(ctx, sampler, (p, c) => qqNow.sendImage(p, c), urlPrefix, sendToolOptions())
      })
    }
  })
}
