/**
 * 投递渠道识别与附件转换：
 * - dsh-im 渠道（通过最后一条用户消息 rpcId 前缀识别）
 * - OneBot / dsh-qq-onebot 渠道（通过 session-state.json 账本按 sessionId 反查 + 3s/mtime 缓存）
 * - Remote 客户端（通过 dshRemote 服务在线对端数量判断，支持 auto/on/off）
 * - toolImageOf：将图库本地图片存为宿主附件引用，供 send_meme(action="send") 的 image 块渲染
 * - shouldResizeForQq：统一判断是否执行 QQ 缩图（修复 B7：同时覆盖 qq 与 onebot）
 */
import { readFileSync, statSync } from 'node:fs'
import { basename, join } from 'node:path'
import { dshHome } from '../storage/paths.js'

/**
 * 已知 IM 渠道的 id(rpcId 前缀)。与 @xmanrui/dsh-im 的 channel 列表保持一致:
 * 它给每条进来的消息写 `source.rpcId = <channel>-<uuid>`(steer 消息是
 * `<channel>-steer-<uuid>`),旧版还会把 `<channel>-` 直接拼进会话 id。
 * 注意:OneBot(dsh-qq-onebot)不在这里,它靠 sessionId 反查会话账本。
 */
export const IM_CHANNEL_PREFIXES = Object.freeze([
  'weixin', 'feishu', 'dingtalk', 'wecom', 'wecomapp', 'qq', 'slack', 'telegram',
  'discord', 'whatsapp', 'imessage', 'matrix', 'email', 'office',
])

/** IM 渠道 id → 展示名(写进提示词/工具结果,让模型知道当前是哪个聊天软件)。 */
export const IM_CHANNEL_LABELS = Object.freeze({
  weixin: '微信',
  feishu: '飞书',
  dingtalk: '钉钉',
  wecom: '企业微信',
  wecomapp: '企业微信应用',
  qq: 'QQ',
  onebot: 'QQ(OneBot)',
  slack: 'Slack',
  telegram: 'Telegram',
  discord: 'Discord',
  whatsapp: 'WhatsApp',
  imessage: 'iMessage',
  matrix: 'Matrix',
  email: '邮件',
  office: 'AI Office',
})

/**
 * 渠道 → 原生图片投递工具。
 * dsh-im 系渠道统一用 dsh_im_return_file(path=...);OneBot(dsh-qq-onebot)没有
 * dsh-im 服务,图片要走它自己的 qq_send_image(file=...)。工具名/参数名可由 patch 覆盖。
 */
export const DEFAULT_IM_DELIVERY = Object.freeze({ name: 'dsh_im_return_file', param: 'path' })

export function imDeliveryToolOf(channel, onebot) {
  if (channel !== 'onebot') return DEFAULT_IM_DELIVERY
  return {
    name: String(onebot?.name || 'qq_send_image').trim() || 'qq_send_image',
    param: String(onebot?.param || 'file').trim() || 'file',
  }
}

const IM_UUID_PATTERN = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const IM_RPC_ID_RE = new RegExp('^(' + IM_CHANNEL_PREFIXES.join('|') + ')-(?:steer-)?' + IM_UUID_PATTERN + '$', 'u')
const IM_LEGACY_SESSION_ID_RE = new RegExp('^(' + IM_CHANNEL_PREFIXES.join('|') + ')-.+', 'u')

function sessionEventsOf(session) {
  const events = typeof session?.snapshotEvents === 'function'
    ? session.snapshotEvents()
    : session?.events
  return Array.isArray(events) ? events : []
}

/**
 * 判断某个会话当前这一轮是否来自 dsh-im 渠道（QQ/微信/飞书…），是则返回渠道 id。
 * 取「最后一条真实用户消息」的 rpcId 前缀；fork 会话不继承父会话渠道。
 */
export function imChannelOfSession(session) {
  if (!session || typeof session !== 'object') return null
  try {
    const header = session.header && typeof session.header === 'object' ? session.header : null
    const inherited = session.inheritedEventCount
    if (header?.parentSession && !Number.isSafeInteger(inherited)) return null
    const events = sessionEventsOf(session)
    for (let i = events.length - 1; i >= 0; i--) {
      const event = events[i]
      if (!event || event.type !== 'user/message') continue
      if (Number.isSafeInteger(inherited) && Number.isSafeInteger(event.seq) && event.seq < inherited) continue
      const source = event.data && event.data.source
      if (!source || source.kind !== 'user') continue
      const rpcId = String(source.rpcId || '')
      if (!rpcId) continue
      const hit = IM_RPC_ID_RE.exec(rpcId)
      if (hit) return hit[1]
      // 最近一条用户消息有 rpcId、但没命中 IM 前缀:这一轮来自 Web/其他来源
      return null
    }
    if (header?.parentSession) return null
    // 旧版 dsh-im 把渠道写进会话 id;新版 id 是纯 uuid,只能靠上面的 rpcId
    const id = typeof session.id === 'string'
      ? session.id
      : typeof session.sessionId === 'string' ? session.sessionId : ''
    const legacy = IM_LEGACY_SESSION_ID_RE.exec(id)
    return legacy ? legacy[1] : null
  } catch {
    // 宿主会话对象处于半初始化/已释放状态时不能连累系统提示装配
    return null
  }
}

/**
 * 发送前是否应该执行 QQ 缩图（修复 B7：同时覆盖 dsh-im 的 `qq` 与 `onebot` 渠道）。
 * - `mode === 'im'`：仅 `qq` 和 `onebot` 缩图；微信/飞书/Remote（channel 为空）保持原图；
 * - `mode === 'web'`（给 qqbot_send_file 准备的 absPath）或 `mode === 'direct'`（companionQq）：缩图。
 */
export function shouldResizeForQq(mode, channel = '') {
  if (mode === 'im') return channel === 'qq' || channel === 'onebot'
  return true
}

const IMAGE_MEDIA_TYPES = Object.freeze({
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
})

/**
 * 创建渠道与远程渲染探测器实例，封装 dsh-im / OneBot / dshRemote / attachments 检测。
 * @param {object} ctx Cordis 插件上下文
 * @param {object} [config] 插件配置
 */
export function createChannelDetector(ctx, config = {}) {
  const remoteImageMode = String(config?.remoteImage || 'auto').trim().toLowerCase()
  const onebotDelivery = String(config?.onebotDelivery || 'auto').trim().toLowerCase()
  const onebotTool = {
    name: String(config?.onebotToolName || 'qq_send_image').trim() || 'qq_send_image',
    param: String(config?.onebotFileParam || 'file').trim() || 'file',
  }

  /** dsh-im 是否在进程内(它提供 dsh_im_return_file) */
  const hasImDelivery = () => {
    try {
      const service = ctx && ctx.get && ctx.get('dshIm')
      return service !== undefined && service !== null
    } catch {
      return false
    }
  }

  /** OneBot 账本目录:优先问宿主 dshHomePath,否则回退 DSH_HOME / ~/.dsh/dsh-qq */
  const onebotHomeOf = () => {
    try {
      const p = ctx && ctx.get && ctx.get('dshHomePath')
      if (typeof p === 'function') {
        const v = p('dsh-qq')
        if (v) return String(v)
      } else if (typeof p === 'string' && p) {
        return join(p, 'dsh-qq')
      }
    } catch { /* 宿主没这个服务就走下面的默认 */ }
    return join(process.env.DSH_HOME || join(dshHome(), '.dsh'), 'dsh-qq')
  }

  const onebotStateFile = String(config?.onebotStateFile || '').trim() ||
    join(onebotHomeOf(), 'session-state.json')

  let onebotCache = { mtimeMs: -1, at: 0, ids: new Set() }

  const onebotSessionIds = () => {
    try {
      const st = statSync(onebotStateFile)
      // 3 秒内且账本没变就读缓存;新建/重置会话时靠 mtime 立刻失效。
      if (onebotCache.ids.size && onebotCache.mtimeMs === st.mtimeMs && Date.now() - onebotCache.at < 3000) {
        return onebotCache.ids
      }
      const data = JSON.parse(readFileSync(onebotStateFile, 'utf8'))
      const ids = new Set()
      for (const [key, id] of Object.entries(data?.sessions || {})) {
        if (/^qq:\d+:(?:group|private):\d+/.test(String(key)) && id) ids.add(String(id))
      }
      onebotCache = { mtimeMs: st.mtimeMs, at: Date.now(), ids }
      return ids
    } catch {
      return onebotCache.ids
    }
  }

  /** sessionId 属于某个 QQ 会话 → 这一轮(无论从 Web 还是 QQ 进来)都是 OneBot 渠道 */
  const onebotSessionOf = (session) => {
    if (onebotDelivery === 'off') return false
    const id = String(session?.header?.id ?? session?.id ?? '')
    return id ? onebotSessionIds().has(id) : false
  }

  /** 统一渠道判据:先 dsh-im(需 dshIm 在进程内),再 OneBot 账本 */
  const imChannelOf = (session) => {
    const channel = imChannelOfSession(session)
    if (channel) return hasImDelivery() ? channel : null
    return onebotSessionOf(session) ? 'onebot' : null
  }

  /** 渠道 → 原生图片投递工具 */
  const deliveryOf = (channel) => imDeliveryToolOf(channel, onebotTool)

  /** 当前连在 ds-harness-remote host 上的远程对端数量 */
  const remotePeerCount = () => {
    const service = ctx && ctx.get && ctx.get('dshRemote')
    if (service === undefined || service === null) return 0
    for (const name of ['listConnectedClients', 'connectedClients', 'listClients']) {
      try {
        const fn = service[name]
        if (typeof fn !== 'function') continue
        const value = fn.call(service)
        if (Array.isArray(value)) return value.length
        if (value && typeof value === 'object' && Array.isArray(value.clients)) return value.clients.length
      } catch { /* 形态不合预期:继续试下一个 */ }
    }
    return 0
  }

  /** 这条回复是不是由「没有本机配图器」的客户端渲染(Remote 对端/手机) */
  const remoteRenderLikely = () => {
    if (remoteImageMode === 'on') return true
    if (remoteImageMode === 'off') return false
    try { return remotePeerCount() > 0 } catch { return false }
  }

  /**
   * 把图库里的图存成宿主附件,返回 image 块的引用。
   * 附件服务不在、格式不认识或宿主限额拒绝时返回 null,调用方退回文字。
   */
  const toolImageOf = async (absPath) => {
    const attachments = ctx && ctx.get && ctx.get('attachments')
    if (!attachments || typeof attachments.saveImage !== 'function') return null
    const ext = String(absPath || '').split('.').pop().toLowerCase()
    const mediaType = IMAGE_MEDIA_TYPES[ext]
    if (!mediaType) return null
    try {
      const data = readFileSync(absPath)
      const ref = await attachments.saveImage({ data, mediaType, name: basename(absPath) })
      return {
        attachmentId: ref.attachmentId,
        mediaType: ref.mediaType,
        bytes: ref.bytes,
        width: ref.width,
        height: ref.height,
        ...(ref.name === undefined ? {} : { name: ref.name }),
      }
    } catch (error) {
      console.log('[dsh-expression] 表情包转附件失败,退回文字:', error instanceof Error ? error.message : String(error))
      return null
    }
  }

  return {
    remoteImageMode,
    onebotDelivery,
    onebotStateFile,
    hasImDelivery,
    onebotHomeOf,
    onebotSessionIds,
    onebotSessionOf,
    imChannelOf,
    deliveryOf,
    remotePeerCount,
    remoteRenderLikely,
    toolImageOf,
  }
}
