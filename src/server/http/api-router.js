/**
 * `/dsh-memes-api` 管理 API 路由器：`Map<op, handler>` 声明式分发 + P1/ADR-003 性能优化与权限分层。
 *
 * 关键改进：
 * - 消除 485 行 `if/else if` 巨链，拆分为 memes / packs / settings / remote 四个领域处理器表；
 * - POST 按 ADR-003 执行 `hostGuard.denyAdminNonLoopback`（LAN 仅允许只读看图发图与非高危配置）；
 * - `GET ?packId=all`：
 *   1. 全程读 `PackRegistry` 内存快照（0 次 SQLite open）；
 *   2. 默认跳过 2,000+ 张图的逐个 `statSync`（除非显式 `?includeSize=1`）；
 *   3. 启用中的图库排在未启用图库之前；
 *   4. 附带 `recentCaptionUrls`（`{ [caption]: url }`）供前端在跨库同描述碰撞时精确匹配。
 */
import { statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { ROUTE } from '../../shared/constants.js'
import { normalizePackBindings } from '../config/pack-bindings.js'
import {
  normalizeLayoutMode,
  normalizeLocale,
  normalizeQqSendEdge,
  normalizeSendMode,
  publicEmbeddingPayload,
  resolveSendGear,
} from '../config/settings-store.js'
import { DEFAULT_COMPANION_PROMPT } from '../delivery/prompt-builder.js'
import { sharpStatus } from '../delivery/qq-resize.js'
import { enabledPackIds } from '../storage/paths.js'
import { createEmbeddingHandlers } from './api-handlers/embedding.js'
import { createMemeHandlers } from './api-handlers/memes.js'
import { createPackHandlers } from './api-handlers/packs.js'
import { createRemoteHandlers } from './api-handlers/remote.js'
import { createSettingsHandlers } from './api-handlers/settings.js'
import { readBody, sendJson } from './body.js'

const encPath = (rel) => String(rel || '').split('/').map(encodeURIComponent).join('/')

const sizeOf = (root, rel) => {
  try { return statSync(join(root, rel)).size } catch { return 0 }
}

const realTags = (rowsIn) => {
  const counts = new Map()
  for (const m of rowsIn) counts.set(m.tag, (counts.get(m.tag) || 0) + 1)
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([t]) => t)
}

function filterSnapshotRows(rows, tag, query) {
  let out = rows
  if (tag) {
    const target = String(tag).trim().toLowerCase()
    out = out.filter((m) => String(m.tag || '').toLowerCase() === target)
  }
  const q = query && String(query).trim().toLowerCase()
  if (q) {
    const tokens = q.split(/\s+/).filter(Boolean)
    out = out.filter((m) => {
      const f = m._fields
      const hay = f
        ? (f.tag + ' ' + f.caption + ' ' + f.keywords + (f.useWhen ? ' ' + f.useWhen : '') + (f.ocrText ? ' ' + f.ocrText : ''))
        : ((m.tag || '') + ' ' + (m.caption ?? '') + ' ' + (m.keywords ?? '') + ' ' + (m.use_when ?? '') + ' ' + (m.ocr_text ?? '')).toLowerCase()
      return tokens.some((t) => hay.includes(t))
    })
  }
  return out
}

/**
 * 构建 `/dsh-memes-api` 的全部 POST op 分发表（`Map<string, Function>`）。
 */
export function buildApiOpMap(deps) {
  const groups = [
    createMemeHandlers(deps),
    createPackHandlers(deps),
    createSettingsHandlers(deps),
    createRemoteHandlers(deps),
    createEmbeddingHandlers(deps),
  ]
  const map = new Map()
  for (const group of groups) {
    for (const [op, fn] of Object.entries(group)) {
      map.set(op, fn)
    }
  }
  return map
}

/**
 * 创建 `/dsh-memes-api` 路由处理函数。
 */
export function createApiRouteHandler(deps) {
  const {
    hostGuard,
    allowLanAccess,
    allowLanAdmin = () => false,
    registry,
    settingsStore,
    activeStore,
    listAllPacks,
    catalogService,
    recentCaptionUrls,
    listAvailableModels = async () => [],
  } = deps

  const opMap = buildApiOpMap(deps)

  const recognizeSettingsPayload = (s) => ({
    recognizeProvider: String(s.recognizeProvider || ''),
    recognizeModel: String(s.recognizeModel || ''),
  })

  return async function apiRouteHandler(req, res) {
    if (hostGuard.denyNonLoopback(req, res, allowLanAccess())) return

    if (req.method === 'GET') {
      const u = new URL(req.url || '/', 'http://localhost')
      if (u.searchParams.has('remoteDir')) {
        const dir = await catalogService.fetchRemoteDirectory()
        let counts = {}
        try { counts = await catalogService.fetchDownloadCounts(dir ? dir.entries : []) } catch { /* 少个数字 */ }
        const s = settingsStore.read()
        const meta = catalogService.getMeta()
        sendJson(res, {
          ok: true,
          remoteDir: dir ? dir.entries.map((e) => ({ ...e, downloads: counts[e.id] || 0 })) : null,
          remoteDirSource: meta.source,
          remoteDirCached: !!meta.cached,
          remoteDirError: meta.error || '',
          remoteDirUrl: catalogService.remoteDirUrlList(),
          remoteDirUrlSetting: typeof s.remoteDirUrl === 'string' ? s.remoteDirUrl : '',
        })
        return
      }

      const s = settingsStore.read()
      const includeSize = u.searchParams.get('includeSize') === '1'
      const requestedPackId = u.searchParams.get('packId')
      const isAll = requestedPackId === 'all'
      // 单库管理页需要展示包体积与单图 size；packId=all 供悬浮面板/装饰器使用，默认跳过 statSync 风暴
      const packs = listAllPacks(!isAll || includeSize)
      const activeId = s.packId ||
        ((packs.find((p) => resolve(p.path) === resolve(activeStore.root)) || {}).id || '')
      const packList = packs.map((p) => ({ id: p.id, name: p.name, count: p.count, size: p.size }))
      const remoteSubs = Array.isArray(s.remoteSubs) ? s.remoteSubs : []
      const availableModels = await Promise.resolve().then(() => listAvailableModels()).catch(() => [])
      const commonFields = {
        remoteSubs,
        remoteDirUrl: catalogService.remoteDirUrlList(),
        layoutMode: normalizeLayoutMode(s.layoutMode),
        locale: normalizeLocale(s.locale),
        pickerSendOnClick: s.pickerSendOnClick !== false,
        pickerAttachImage: s.pickerAttachImage === true,
        pickerHoverPreview: s.pickerHoverPreview !== false,
        packBindings: normalizePackBindings(s.packBindings),
        availableModels: Array.isArray(availableModels) ? availableModels : [],
        ...recognizeSettingsPayload(s),
      }

      if (isAll) {
        const enabledSet = new Set(enabledPackIds(s, packs, activeId))
        // 启用中的图库排前面，未启用排后面，让默认配图索引优先命中已启用图库
        const orderedPacks = [
          ...packs.filter((p) => enabledSet.has(p.id)),
          ...packs.filter((p) => !enabledSet.has(p.id)),
        ]
        const all = []
        for (const p of orderedPacks) {
          const snap = registry.getSnapshot(p.path, { id: p.id, source: p.source, includeSize: false })
          if (!snap) continue
          for (const m of snap.rows) {
            const item = {
              ...m,
              url: ROUTE + '/' + p.id + '/' + encPath(m.path),
              path: p.id + '/' + m.path,
            }
            if (includeSize) item.size = sizeOf(p.path, m.path)
            all.push(item)
          }
        }
        sendJson(res, {
          ok: true,
          total: all.length,
          tags: [],
          packId: activeId,
          packs: packList,
          memes: all,
          recentCaptionUrls: recentCaptionUrls ? recentCaptionUrls.toObject() : {},
          ...commonFields,
        })
        return
      }

      const packId = requestedPackId || activeId
      const pack = packs.find((p) => p.id === packId)
      const tagParam = u.searchParams.get('tag') || undefined
      const qParam = u.searchParams.get('q') || undefined
      let allRows = []
      if (pack) {
        const snap = registry.getSnapshot(pack.path, { id: pack.id, source: pack.source, includeSize: false })
        allRows = snap ? snap.rows : []
      } else {
        allRows = activeStore.list().memes
      }
      const rows = filterSnapshotRows(allRows, tagParam, qParam)
      const tags = realTags(allRows)
      const pid = pack ? pack.id : activeId
      const rowRoot = pack ? pack.path : activeStore.root
      sendJson(res, {
        ok: true,
        total: rows.length,
        tags,
        packId: pid,
        packs: packList,
        memes: rows.map((m) => ({
          ...m,
          url: ROUTE + '/' + pid + '/' + encPath(m.path),
          size: sizeOf(rowRoot, m.path),
        })),
        ...commonFields,
      })
      return
    }

    // 状态变更请求：先过 Origin 同源 CSRF 校验
    if (hostGuard.denyCrossOrigin(req, res)) return

    let body
    try {
      body = JSON.parse(await readBody(req))
    } catch {
      sendJson(res, { ok: false, error: '无效的 JSON 请求体' }, 400)
      return
    }

    const op = String((body && body.op) || '')
    // ADR-003：高危管理 op 默认仅限本机回环或显式可信反代域名（拦截局域网越权）
    if (hostGuard.denyAdminNonLoopback(req, res, op, { allowLanAdmin: allowLanAdmin() })) return

    const handler = opMap.get(op)
    if (!handler) {
      sendJson(res, { ok: false, error: '未知操作: ' + op }, 400)
      return
    }
    try {
      const result = await handler(body, req, res)
      if (result !== undefined) sendJson(res, result)
    } catch (error) {
      sendJson(res, { ok: false, error: error instanceof Error ? error.message : String(error) }, 400)
    }
  }
}

export function createPackPayload({
  settingsStore,
  activeStore,
  listAllPacks,
  packsDirNow,
  catalogService,
  pluginVersion,
}) {
  return function packPayload() {
    const s = settingsStore.read()
    const packs = listAllPacks(true)
    const pid = s.packId || (packs.find((p) => resolve(p.path) === resolve(activeStore.root)) || {}).id || ''
    const enabled = enabledPackIds(s, packs, pid)
    return {
      memeRoot: activeStore.root,
      packId: pid,
      packs: packs.map((p) => ({ ...p, cover: p.cover ? ROUTE + '/' + p.id + '/' + encPath(p.cover) : '', enabled: enabled.includes(p.id) })),
      enabledPacks: enabled,
      packsDir: packsDirNow(),
      companionPrompt: s.companionPrompt || '',
      defaultCompanionPrompt: DEFAULT_COMPANION_PROMPT,
      promptEnabled: s.promptEnabled !== false,
      sendMode: normalizeSendMode(s.sendMode),
      qqSendResize: s.qqSendResize === true,
      qqSendEdge: normalizeQqSendEdge(s.qqSendEdge),
      qqSendResizeSupported: sharpStatus(),
      sendGear: resolveSendGear(s),
      pickerSendOnClick: s.pickerSendOnClick !== false,
      pickerAttachImage: s.pickerAttachImage === true,
      pickerHoverPreview: s.pickerHoverPreview !== false,
      layoutMode: normalizeLayoutMode(s.layoutMode),
      locale: normalizeLocale(s.locale),
      allowLanAccess: s.allowLanAccess === true,
      recognizeProvider: String(s.recognizeProvider || ''),
      recognizeModel: String(s.recognizeModel || ''),
      packBindings: normalizePackBindings(s.packBindings),
      ...publicEmbeddingPayload(s),
      pluginVersion,
      remoteSubs: Array.isArray(s.remoteSubs) ? s.remoteSubs : [],
      remoteDirUrl: catalogService.remoteDirUrlList(),
      remoteDirUrlSetting: typeof s.remoteDirUrl === 'string' ? s.remoteDirUrl : '',
      configured: !!(s.memeRoot || s.packId),
    }
  }
}

export function registerApiRoute(ctx, webServer, deps) {
  const handler = createApiRouteHandler(deps)
  ctx.effect(
    () => webServer.register({ kind: 'exact', path: '/dsh-memes-api', handler }),
    'dsh-expression: /dsh-memes-api 管理 API',
  )
  return handler
}
