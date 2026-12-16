/**
 * dsh-meme — DeepSeek Harness 表情包插件薄装配入口（Cordis 插件 id: `dsh-expression`）。
 *
 * 顶层保持原全部 18 个命名导出完全兼容；核心领域实现位于 `src/shared/` 与 `src/server/`。
 */
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'

import { ROUTE } from './src/shared/constants.js'
import {
  DEFAULT_REMOTE_DIR_URLS,
  GITHUB_MIRROR_PREFIXES,
  REMOTE_DIR_PRESETS,
  directoryGroupsFor,
  remoteMirrors,
} from './src/shared/mirrors.js'
import { resolvePackBinding } from './src/server/config/pack-bindings.js'
import { SettingsStore, normalizeSendMode, resolveSendGear } from './src/server/config/settings-store.js'
import { createChannelDetector } from './src/server/delivery/channel.js'
import { buildCompanionSection, sanitizeAssembledSections } from './src/server/delivery/prompt-builder.js'
import { loadSharp } from './src/server/delivery/qq-resize.js'
import { createPackPayload, registerApiRoute } from './src/server/http/api-router.js'
import { registerExportRoute } from './src/server/http/export-route.js'
import { registerImageRoute } from './src/server/http/image-route.js'
import { registerPanelRoute } from './src/server/http/panel-route.js'
import {
  addTrustedHosts,
  createScopedHostGuard,
  denyNonLoopback,
  hostIsLocalLan,
  hostIsLoopback,
  hostIsTrusted,
} from './src/server/http/security.js'
import { sniffImageMime } from './src/server/media/sniff.js'
import { createCatalogService, parseDownloadCounts } from './src/server/remote/catalog.js'
import { createRemoteDownloader } from './src/server/remote/downloader.js'
import { cleanupStaleTmpDirs, createRemoteJobManager } from './src/server/remote/job-manager.js'
import { createEmbeddingManager } from './src/server/search/embedding.js'
import { createMemeService, createMultiPackSampler, createRecentCaptionUrls } from './src/server/search/multi-pack.js'
import { ExposureTracker } from './src/server/search/search.js'
import { PackRegistry, resolveActiveRoot } from './src/server/storage/pack-registry.js'
import { dshDataDir, enabledPackIds } from './src/server/storage/paths.js'
import { MemesStore, liveStore, openIndexWriter } from './src/server/storage/sqlite-store.js'
import { createUserPackManager } from './src/server/storage/user-pack.js'
import { unzipStore, zipStore } from './src/server/storage/zip.js'
import { registerLearnMemeTool } from './src/server/tools/learn-meme.js'
import { registerMaintainTools } from './src/server/tools/maintain.js'
import { registerSendMemeChannels, registerToolWhenReady } from './src/server/tools/register.js'

export const name = 'dsh-expression'
export const inject = ['tools', 'webServer', 'agentDefaultModel', 'attachments']

export {
  DEFAULT_REMOTE_DIR_URLS,
  GITHUB_MIRROR_PREFIXES,
  REMOTE_DIR_PRESETS,
  addTrustedHosts,
  denyNonLoopback,
  directoryGroupsFor,
  hostIsLocalLan,
  hostIsLoopback,
  hostIsTrusted,
  parseDownloadCounts,
  registerToolWhenReady,
  remoteMirrors,
  sniffImageMime,
  unzipStore,
  zipStore,
}

const PLUGIN_ROOT = dirname(fileURLToPath(import.meta.url))
const PLUGIN_VERSION = (() => {
  try { return String(JSON.parse(readFileSync(join(PLUGIN_ROOT, 'package.json'), 'utf8')).version || '').trim() }
  catch { return '' }
})()

export function apply(ctx, config = {}) {
  // 在 apply() 时固定当前实例对应的数据目录（多实例并发/测试互不串扰）
  const dataDir = dshDataDir()
  const hostGuard = createScopedHostGuard(config, {
    getConnection: () => (ctx && typeof ctx.get === 'function' ? ctx.get('connection') : undefined) ?? (ctx && ctx.connection),
  })
  const settingsStore = new SettingsStore(join(dataDir, 'dsh-expression.json'))
  const registry = new PackRegistry()
  const channels = createChannelDetector(ctx, config)
  const exposureTracker = new ExposureTracker()
  const recentCaptionUrls = createRecentCaptionUrls(200)
  void loadSharp()

  const memeRoot = resolveActiveRoot(settingsStore.read(), config && config.memeRoot)
  let activeStore
  try {
    activeStore = liveStore(new MemesStore(memeRoot))
  } catch (error) {
    console.error('[dsh-expression] meme store unavailable:', error && error.message)
    return
  }

  const defaultPacks = join(dataDir, 'meme-packs')
  const packsDirNow = () => settingsStore.read().packsDir || defaultPacks
  const listAllPacks = (includeSize = true) => registry.listPacks(packsDirNow(), {
    extraRoot: activeStore.root,
    extraId: settingsStore.read().packId || '_custom',
    includeSize,
  })
  const activePackId = () => {
    const s = settingsStore.read()
    const packs = listAllPacks(false)
    return s.packId || (packs.find((p) => resolve(p.path) === resolve(activeStore.root)) || {}).id || ''
  }
  const enabledIds = () => enabledPackIds(settingsStore.read(), listAllPacks(false), activePackId())
  const enablePack = (id, enabledBefore) => {
    const before = Array.isArray(enabledBefore) ? enabledBefore : enabledIds()
    const current = enabledPackIds(settingsStore.read(), listAllPacks(false), id)
    settingsStore.write({ enabledPacks: [...new Set([...before, ...current, id])] })
  }

  const userPack = createUserPackManager({
    registry, settingsStore, activeStore, packsDirNow, activePackId, listAllPacks, pluginVersion: PLUGIN_VERSION,
  })
  userPack.migrateBundledFavorites()
  cleanupStaleTmpDirs(packsDirNow())

  // ---- 识图模型、会话级路由捕获、陪伴提示词与只读 dshMeme 服务 ----
  const defaultRecognizeSelection = () => (ctx.agentDefaultModel && typeof ctx.agentDefaultModel.currentSelection === 'function'
    ? ctx.agentDefaultModel.currentSelection() : null)
  const recognizeSelection = () => {
    const s = settingsStore.read()
    const provider = String(s.recognizeProvider || '').trim()
    const model = String(s.recognizeModel || '').trim()
    return provider && model ? { provider, model } : defaultRecognizeSelection()
  }

  /** 按 Agent 实例隔离缓存每个会话的实际 LLM 路由，避免多会话并发串用全局默认模型 */
  const agentRoutes = new WeakMap()

  const pickRoutePair = (obj) => {
    if (!obj || typeof obj !== 'object') return { provider: '', model: '' }
    const provider = String(obj.provider || obj.llmProvider || '').trim()
    const model = String(obj.model || obj.llmModel || '').trim()
    return { provider, model }
  }

  const captureAgentRoute = (agent, assembledVars = null, sessionOverride = null) => {
    const fromVars = pickRoutePair(assembledVars)
    const cached = agent && typeof agent === 'object' ? agentRoutes.get(agent) : null
    const session = (agent && agent.session) || sessionOverride || null
    let fromHeader = { provider: '', model: '' }
    try {
      const header = session && typeof session.requestHeader === 'function'
        ? session.requestHeader()
        : (session && session.header)
      fromHeader = pickRoutePair(header && header.config ? header.config : header)
    } catch { /* ignore */ }
    const fromOptions = pickRoutePair(agent && agent.options)
    const fromDefault = pickRoutePair(defaultRecognizeSelection())

    const provider = fromVars.provider || (cached && cached.provider) || fromHeader.provider || fromOptions.provider || fromDefault.provider
    const model = fromVars.model || (cached && cached.model) || fromHeader.model || fromOptions.model || fromDefault.model
    const route = { provider, model }
    if (agent && typeof agent === 'object' && (provider || model)) {
      agentRoutes.set(agent, route)
    }
    return route
  }

  const resolveAgentRouteContext = (execOrContext, assembledVars = null) => {
    const agent = execOrContext && execOrContext.agent ? execOrContext.agent : null
    const session = (agent && agent.session) || (execOrContext && execOrContext.session) || null
    const routeContext = captureAgentRoute(agent, assembledVars, session)
    const s = settingsStore.read()
    const packs = listAllPacks(false)
    const globalEnabled = enabledPackIds(s, packs, activePackId())
    const availableIds = packs.map((p) => p.id)
    const resolved = resolvePackBinding(s.packBindings, routeContext, globalEnabled, availableIds)
    return {
      routeContext,
      ...resolved,
    }
  }

  const listAvailableModels = async () => {
    try {
      const llm = ctx.get && ctx.get('llm')
      if (!llm || typeof llm.listProviders !== 'function') return []
      const providers = await llm.listProviders()
      if (!Array.isArray(providers)) return []
      const out = []
      const seen = new Set()
      for (const p of providers) {
        const pid = typeof p === 'string' ? p : String((p && p.id) || '').trim()
        if (!pid) continue
        let models = []
        try {
          if (typeof llm.listModels === 'function') {
            const res = await llm.listModels(pid)
            if (Array.isArray(res)) models = res
          }
        } catch { /* 单 provider 失败不影响其余 */ }
        for (const m of models) {
          const mid = typeof m === 'string' ? m : String((m && (m.id || m.model)) || '').trim()
          if (!mid) continue
          const key = pid + '\0' + mid
          if (seen.has(key)) continue
          seen.add(key)
          out.push({ provider: pid, model: mid })
        }
      }
      return out
    } catch {
      return []
    }
  }

  ctx.on('system-prompt/assemble', async (_assembly, context, next) => {
    const assembled = await next()
    // 本 hook 以 prepend 注册在最外层：next() 返回时已包含其它插件 push 的 section。
    // 旧版 dsh-expression/dsh-meme 会留下缺 order 的同名段；先修复/去重再追加当前段，
    // 否则宿主写 system/message 时会因 undefined 无法无损 JSON 序列化而整轮失败。
    const sections = sanitizeAssembledSections(assembled && assembled.sections)
    const s = settingsStore.read()
    const binding = resolveAgentRouteContext(context, assembled && assembled.variables)
    const section = buildCompanionSection({
      promptEnabled: s.promptEnabled !== false,
      sendMode: normalizeSendMode(s.sendMode),
      sendGear: resolveSendGear(s),
      channel: channels.imChannelOf(context?.agent?.session ?? context?.session),
      remoteRender: channels.remoteRenderLikely(),
      customPrompt: binding.companionPrompt || s.companionPrompt || '',
      deliveryOf: channels.deliveryOf,
    })
    if (section) sections.push(section)
    assembled.sections = sections
    return assembled
  }, { prepend: true })

  const embeddingManager = createEmbeddingManager({
    settingsStore,
    registry,
    packsDirNow,
    extraRoot: () => activeStore.root,
    activePackId,
  })
  const sampler = createMultiPackSampler({
    registry, settingsStore, activeStore, activePackId, packsDirNow, exposureTracker, recentCaptionUrls, embeddingManager,
  })
  if (typeof ctx.provide === 'function') {
    try { ctx.provide('dshMeme', createMemeService({ sampler })) } catch { /* 重复注册容错 */ }
  }

  // ---- WebServer 路由与可写 adminDb（B3：ctx.effect 卸载释放） ----
  const webServer = ctx.webServer ?? (ctx.get && ctx.get('webServer'))
  let urlPrefix = null
  let adminDb = null
  const closeAdminDb = () => {
    if (!adminDb) return
    try { adminDb.close() } catch { /* 已关闭 */ }
    adminDb = null
  }
  const getAdminDb = () => adminDb
  const reloadMemeStore = (dir, packId) => {
    mkdirSync(dir, { recursive: true })
    const indexPath = join(dir, 'index.db')
    if (!existsSync(indexPath)) {
      const initDb = new DatabaseSync(indexPath)
      try { initDb.exec('CREATE TABLE IF NOT EXISTS memes (path TEXT PRIMARY KEY, tag TEXT, file_name TEXT, caption TEXT, keywords TEXT, mtime REAL, captioned_at REAL)') }
      finally { initDb.close() }
    }
    const next = new MemesStore(dir)
    const nextDb = webServer ? openIndexWriter(dir) : null
    const abs = resolve(dir)
    const hit = registry.listPacks(packsDirNow(), { includeSize: false }).find((p) => resolve(p.path) === abs)
    settingsStore.write({ memeRoot: abs, packId: packId || (hit ? hit.id : '_custom') })
    closeAdminDb()
    activeStore.replace(next)
    adminDb = nextDb
    registry.invalidate(abs)
  }

  const allowLanAccess = () => settingsStore.read().allowLanAccess === true
  const allowLanAdmin = () => settingsStore.read().allowLanAdmin === true

  if (webServer) {
    registerImageRoute(ctx, webServer, { hostGuard, allowLanAccess, registry, activeStore, packsDirNow, activePackId })
    urlPrefix = ROUTE
    adminDb = openIndexWriter(activeStore.root)
    if (typeof ctx.effect === 'function') {
      ctx.effect(() => () => closeAdminDb(), 'dsh-expression: adminDb')
    }
    const catalogService = createCatalogService({
      settingsStore, config, catalogCachePath: join(dataDir, 'dsh-meme-catalog-cache.json'),
    })
    const downloader = createRemoteDownloader({ assetMirrors: catalogService.assetMirrors, config })
    const jobManager = createRemoteJobManager({
      registry, settingsStore, activeStore, packsDirNow, activePackId,
      listAllPacks: () => listAllPacks(false), reloadMemeStore, enablePack, closeAdminDb, downloader, catalogService,
    })
    const packPayload = createPackPayload({
      settingsStore, activeStore, listAllPacks, packsDirNow, catalogService, pluginVersion: PLUGIN_VERSION,
    })
    registerApiRoute(ctx, webServer, {
      ctx, hostGuard, allowLanAccess, allowLanAdmin, registry, settingsStore, activeStore, getAdminDb,
      packsDirNow, activePackId, listAllPacks, packPayload, ...userPack, recognizeSelection,
      defaultRecognizeSelection, reloadMemeStore, enablePack, catalogService, downloader, jobManager,
      recentCaptionUrls, embeddingManager, channels, pluginVersion: PLUGIN_VERSION, pluginRoot: PLUGIN_ROOT,
      listAvailableModels,
    })
    registerExportRoute(ctx, webServer, { hostGuard, allowLanAccess, activeStore, listAllPacks: () => listAllPacks(false), getAdminDb })
    const { memeSize } = registerPanelRoute(ctx, webServer, { hostGuard, allowLanAccess, config, pluginRoot: PLUGIN_ROOT })
    console.log('[dsh-expression] 管理 API: /dsh-memes-api , 管理面板: /memes-panel , 小图 CSS 已注入(' + memeSize + 'px)')
  }

  // ---- Agent 工具注册（B8：learn_meme / meme_list / meme_update 独立于 webServer） ----
  registerSendMemeChannels(ctx, {
    sampler, channels, settingsStore, packsDirNow, urlPrefix, recentCaptionUrls, exposureTracker, resolveAgentRouteContext,
  })
  registerLearnMemeTool(ctx, {
    registry, activeStore, ensureUserPack: userPack.ensureUserPack, isVolatileRoot: userPack.isVolatileRoot,
    settingsStore, packsDirNow, activePackId, listAllPacks: () => listAllPacks(false), enablePack,
    blockedDirs: [dataDir], embeddingManager,
    recognizeSelection, getAdminDb, recentCaptionUrls,
    allowPrivateHosts: config && config.allowPrivateRemote === true ? true : undefined,
  })
  registerMaintainTools(ctx, { registry, activeStore, listAllPacks: () => listAllPacks(false), enabledIds, activePackId, resolveAgentRouteContext })
}
