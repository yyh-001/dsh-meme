/**
 * 脱敏诊断报告生成器（供排障复制与 GitHub Issue 粘贴）。
 *
 * 隐私与安全红线：
 * 1. 所有用户主目录路径统一脱敏为 `~`（同时覆盖 `DSH_MEME_HOME` 与 `os.homedir()`，兼容 Windows 反斜杠与大小写）；
 * 2. Embedding / 镜像源 URL 仅输出 `scheme://host[:port]`，剥离路径参数、查询串与凭据；
 * 3. 绝不输出明文 `embeddingApiKey` 或任何 Bearer / API Key 密钥，并做兜底二次正则脱敏。
 */
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { resolve } from 'node:path'
import {
  normalizeLayoutMode,
  normalizeLocale,
  normalizeQqSendEdge,
  normalizeSendMode,
  publicEmbeddingPayload,
  resolveSendGear,
} from '../config/settings-store.js'
import { defaultPacksDir, dshHome, enabledPackIds } from '../storage/paths.js'

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function collectHomePrefixes(extraHomes = []) {
  const raw = [dshHome(), homedir(), ...(Array.isArray(extraHomes) ? extraHomes : [extraHomes])]
  const set = new Set()
  for (const item of raw) {
    const text = typeof item === 'string' ? item.trim() : ''
    if (!text || text === '~') continue
    const clean = resolve(text).replace(/[\\/]+$/, '')
    if (clean.length < 2) continue
    set.add(clean)
    const fwd = clean.replace(/\\/g, '/')
    set.add(fwd)
  }
  return [...set].sort((a, b) => b.length - a.length)
}

/**
 * 将字符串中的用户主目录前缀脱敏替换为 `~`。
 * Windows 下不区分大小写且同时兼容 `\` 与 `/` 分隔符。
 */
export function redactHomePath(value, extraHomes = []) {
  const input = String(value == null ? '' : value)
  if (!input) return ''
  const prefixes = collectHomePrefixes(extraHomes)
  if (prefixes.length === 0) return input

  const flags = process.platform === 'win32' ? 'gi' : 'g'
  let out = input
  for (const prefix of prefixes) {
    const re = new RegExp(escapeRegExp(prefix) + '(?=$|[\\\\/\\s"\',;:)\\]])', flags)
    out = out.replace(re, '~')
  }
  return out
}

/**
 * 仅保留 URL 的协议与主机端口（`protocol//host`），去除用户名密码、路径与查询参数。
 */
export function sanitizeUrlHostOnly(rawUrl) {
  const raw = typeof rawUrl === 'string' ? rawUrl.trim() : ''
  if (!raw) return ''
  try {
    const parsed = new URL(raw)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return ''
    return parsed.protocol + '//' + parsed.host
  } catch {
    return ''
  }
}

/**
 * 对文本执行密钥兜底脱敏：替换已知密钥及常见 Bearer / sk-* / query secret 模式。
 */
export function redactSecrets(text, knownSecrets = []) {
  let out = String(text == null ? '' : text)
  if (!out) return ''
  for (const secret of (Array.isArray(knownSecrets) ? knownSecrets : [knownSecrets])) {
    const s = typeof secret === 'string' ? secret.trim() : ''
    if (s.length >= 4) {
      out = out.split(s).join('[REDACTED]')
    }
  }
  out = out.replace(/Bearer\s+[A-Za-z0-9._~+/=-]{4,}/gi, 'Bearer [REDACTED]')
  out = out.replace(/\bsk-[A-Za-z0-9_-]{8,}\b/g, '[REDACTED]')
  out = out.replace(/([?&](?:api_?key|access_?token|token|secret|key|password)=)[^&\s"'<>]+/gi, '$1[REDACTED]')
  return out
}

function resolveSharpSummary(sharpStatus) {
  let raw
  try {
    raw = typeof sharpStatus === 'function' ? sharpStatus() : sharpStatus
  } catch {
    raw = undefined
  }
  if (raw === true) return 'available'
  if (raw === false) return 'unavailable'
  return 'unknown'
}

/**
 * 生成结构化诊断 JSON (`report`) 与可直接复制粘贴的脱敏纯文本摘要 (`text`)。
 *
 * @param {{
 *   pluginVersion?: string,
 *   settingsStore?: {read: () => object},
 *   registry?: import('../storage/pack-registry.js').PackRegistry,
 *   activePackId?: string | (() => string),
 *   channelDetector?: ReturnType<import('../delivery/channel.js').createChannelDetector>,
 *   sharpStatus?: boolean | undefined | (() => boolean | undefined),
 *   catalogService?: ReturnType<import('../remote/catalog.js').createCatalogService>,
 *   packsDirNow?: () => string,
 *   extraRoot?: string | null | (() => string | null),
 * }} [deps]
 * @returns {{report: object, text: string}}
 */
export function buildDiagnosticsReport({
  pluginVersion = '',
  settingsStore = null,
  registry = null,
  activePackId = '',
  channelDetector = null,
  sharpStatus = undefined,
  catalogService = null,
  packsDirNow = null,
  extraRoot = null,
} = {}) {
  const rawSettings = settingsStore && typeof settingsStore.read === 'function'
    ? (settingsStore.read() || {})
    : {}
  const knownSecrets = []
  if (typeof rawSettings.embeddingApiKey === 'string' && rawSettings.embeddingApiKey.trim()) {
    knownSecrets.push(rawSettings.embeddingApiKey.trim())
  }

  const scrub = (v) => redactSecrets(redactHomePath(v), knownSecrets)

  const resolvedPacksDir = typeof packsDirNow === 'function'
    ? packsDirNow()
    : (rawSettings.packsDir || defaultPacksDir())
  const resolvedExtraRoot = typeof extraRoot === 'function' ? extraRoot() : extraRoot
  const resolvedActiveId = typeof activePackId === 'function'
    ? String(activePackId() || '')
    : String(activePackId || rawSettings.packId || '')

  let allPacks = []
  if (registry && typeof registry.listPacks === 'function') {
    try {
      allPacks = registry.listPacks(resolvedPacksDir, {
        extraRoot: resolvedExtraRoot || null,
        extraId: resolvedActiveId || '_custom',
        includeSize: false,
      })
    } catch {
      allPacks = []
    }
  }

  const enabledIds = enabledPackIds(rawSettings, allPacks, resolvedActiveId)
  const enabledSet = new Set(enabledIds)

  const embPublic = publicEmbeddingPayload(rawSettings)
  const embedding = {
    enabled: embPublic.embeddingEnabled,
    configured: Boolean(embPublic.embeddingBaseUrl && embPublic.embeddingModel),
    host: sanitizeUrlHostOnly(embPublic.embeddingBaseUrl),
    model: embPublic.embeddingModel,
    hasApiKey: embPublic.embeddingHasApiKey,
  }

  const rawRemoteDir = catalogService && typeof catalogService.remoteDirSetting === 'function'
    ? catalogService.remoteDirSetting()
    : String(rawSettings.remoteDirUrl || '').trim()
  const dirMode = !rawRemoteDir || rawRemoteDir.toLowerCase() === 'auto'
    ? 'auto'
    : (['official', 'mirror'].includes(rawRemoteDir.toLowerCase())
        ? rawRemoteDir.toLowerCase()
        : ('custom:' + (sanitizeUrlHostOnly(rawRemoteDir) || 'invalid')))

  const rawCatalogMeta = catalogService && typeof catalogService.getMeta === 'function'
    ? catalogService.getMeta()
    : { source: '', cached: false, error: '' }
  const preferredMirror = catalogService && typeof catalogService.getPreferredMirrorPrefix === 'function'
    ? sanitizeUrlHostOnly(catalogService.getPreferredMirrorPrefix())
    : ''

  const mirror = {
    mode: dirMode,
    sourceHost: sanitizeUrlHostOnly(rawCatalogMeta.source),
    cached: Boolean(rawCatalogMeta.cached),
    preferredMirrorHost: preferredMirror,
    lastError: scrub(rawCatalogMeta.error || '').slice(0, 140),
  }

  let hasImDelivery = false
  let onebotStateExists = false
  let onebotSessionCount = 0
  let remotePeerCount = 0
  let onebotStateFile = ''
  let onebotMode = 'auto'
  let remoteImageMode = 'auto'
  if (channelDetector && typeof channelDetector === 'object') {
    try { hasImDelivery = Boolean(channelDetector.hasImDelivery && channelDetector.hasImDelivery()) } catch { /* 忽略 */ }
    onebotMode = String(channelDetector.onebotDelivery || 'auto')
    remoteImageMode = String(channelDetector.remoteImageMode || 'auto')
    if (channelDetector.onebotStateFile) {
      onebotStateFile = scrub(channelDetector.onebotStateFile)
      try { onebotStateExists = existsSync(channelDetector.onebotStateFile) } catch { onebotStateExists = false }
    }
    try {
      const ids = channelDetector.onebotSessionIds && channelDetector.onebotSessionIds()
      onebotSessionCount = ids && typeof ids.size === 'number' ? ids.size : 0
    } catch { onebotSessionCount = 0 }
    try {
      remotePeerCount = Number(channelDetector.remotePeerCount && channelDetector.remotePeerCount()) || 0
    } catch { remotePeerCount = 0 }
  }

  const sharp = resolveSharpSummary(sharpStatus)
  const recognizeModel = rawSettings.recognizeProvider && rawSettings.recognizeModel
    ? String(rawSettings.recognizeProvider) + '/' + String(rawSettings.recognizeModel)
    : 'default'

  const report = {
    generatedAt: new Date().toISOString(),
    pluginVersion: String(pluginVersion || 'unknown'),
    nodeVersion: process.version,
    platform: `${process.platform} ${process.arch}`,
    sharp,
    packs: {
      total: allPacks.length,
      enabled: enabledIds.length,
      activePackId: resolvedActiveId,
      packsDir: scrub(resolvedPacksDir),
      list: allPacks.map((p) => ({
        id: String(p.id || ''),
        count: Number(p.count) || 0,
        source: String(p.source || 'custom'),
        enabled: enabledSet.has(p.id),
        path: scrub(p.path || ''),
      })),
    },
    embedding,
    mirror,
    channels: {
      hasImDelivery,
      onebotMode,
      onebotStateExists,
      onebotStateFile,
      onebotSessionCount,
      remoteImageMode,
      remotePeerCount,
    },
    settings: {
      locale: normalizeLocale(rawSettings.locale),
      sendMode: normalizeSendMode(rawSettings.sendMode),
      sendGear: resolveSendGear(rawSettings),
      layoutMode: normalizeLayoutMode(rawSettings.layoutMode),
      qqSendResize: rawSettings.qqSendResize === true,
      qqSendEdge: normalizeQqSendEdge(rawSettings.qqSendEdge),
      allowLanAccess: rawSettings.allowLanAccess === true,
      promptEnabled: rawSettings.promptEnabled !== false,
      pickerSendOnClick: rawSettings.pickerSendOnClick === true,
      pickerAttachImage: rawSettings.pickerAttachImage === true,
      pickerHoverPreview: rawSettings.pickerHoverPreview !== false,
      recognizeModel: scrub(recognizeModel),
    },
  }

  const lines = [
    '=== dsh-meme Diagnostics (Redacted) ===',
    `Plugin: v${report.pluginVersion} | Node: ${report.nodeVersion} | OS: ${report.platform}`,
    `Sharp: ${report.sharp}`,
    `Locale: ${report.settings.locale} | SendMode: ${report.settings.sendMode} | SendGear: ${report.settings.sendGear} | Layout: ${report.settings.layoutMode}`,
    `QQ Resize: ${report.settings.qqSendResize ? `on (${report.settings.qqSendEdge}px)` : 'off'} | LAN: ${report.settings.allowLanAccess ? 'on' : 'off'} | Recognize: ${report.settings.recognizeModel}`,
    `Packs: ${report.packs.enabled} enabled / ${report.packs.total} total (active: ${report.packs.activePackId || 'none'}, dir: ${report.packs.packsDir})`,
    ...report.packs.list.map((p) => `  - [${p.enabled ? 'ON' : 'OFF'}] ${p.id} (${p.count} items, ${p.source}, ${p.path})`),
    `Embedding (L4): ${report.embedding.enabled ? 'enabled' : 'disabled'} | configured: ${report.embedding.configured ? 'yes' : 'no'} | host: ${report.embedding.host || 'none'} | model: ${report.embedding.model || 'none'} | apiKey: ${report.embedding.hasApiKey ? 'configured' : 'none'}`,
    `Mirror: mode=${report.mirror.mode} | source=${report.mirror.sourceHost || 'none'} | cached=${report.mirror.cached ? 'yes' : 'no'}${report.mirror.preferredMirrorHost ? ' | preferred=' + report.mirror.preferredMirrorHost : ''}${report.mirror.lastError ? ' | error=' + report.mirror.lastError : ''}`,
    `Channels: dsh-im=${report.channels.hasImDelivery ? 'present' : 'absent'} | onebot=${report.channels.onebotStateExists ? `present (${report.channels.onebotSessionCount} sessions)` : 'absent'} (mode=${report.channels.onebotMode}${report.channels.onebotStateFile ? ', file=' + report.channels.onebotStateFile : ''}) | remotePeers=${report.channels.remotePeerCount} (${report.channels.remoteImageMode})`,
  ]

  const text = scrub(lines.join('\n'))
  return { report, text }
}
