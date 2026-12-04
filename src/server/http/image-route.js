/**
 * `/dsh-memes/*` 图片静态路由（P1 优化）：
 * - 通过 `PackRegistry` 实现 O(1) `pathSet.has()` 白名单校验（0 次 SQLite open）；
 * - 真实 HTTP 响应采用异步 `fs/promises.stat` + `fs/promises.readFile`（零事件循环阻塞）；
 *   同时兼容仅有 `{ writeHead, end }` 的极简同步测试桩；
 * - 完整支持弱 `ETag` (`W/"<size>-<mtimeMs>"`)、`Last-Modified` 与 `If-None-Match` → `304 Not Modified`。
 */
import { readFileSync, statSync } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { ROUTE } from '../../shared/constants.js'
import { MIME } from '../media/sniff.js'

function formatEtag(st) {
  return `W/"${st.size}-${Math.trunc(st.mtimeMs)}"`
}

function etagMatches(ifNoneMatch, etag) {
  if (!ifNoneMatch) return false
  const raw = String(ifNoneMatch).trim()
  if (raw === '*') return true
  const norm = (s) => s.trim().replace(/^W\//i, '')
  const target = norm(etag)
  return raw.split(',').some((part) => norm(part) === target)
}

function sendNotFound(res, message = 'not found', utf8 = false) {
  res.writeHead(404, { 'Content-Type': utf8 ? 'text/plain; charset=utf-8' : 'text/plain' })
  res.end(message)
}

/**
 * 创建 `/dsh-memes/*` 路由处理函数（便于单测直接调用或挂载到 webServer）。
 */
export function createImageRouteHandler({
  hostGuard,
  allowLanAccess,
  registry,
  activeStore,
  packsDirNow,
  activePackId,
}) {
  return function imageRouteHandler(req, res) {
    if (hostGuard.denyNonLoopback(req, res, allowLanAccess())) return

    const rawUrl = String((req && req.url) || '').split('?')[0]
    let pathname
    try {
      pathname = decodeURIComponent(rawUrl)
    } catch {
      sendNotFound(res, 'not found', true)
      return
    }

    const raw = pathname.startsWith(ROUTE + '/') ? pathname.slice(ROUTE.length + 1) : null
    let root = activeStore.root
    let stored = raw
    let snap = null

    if (raw) {
      const slash = raw.indexOf('/')
      const first = slash > 0 ? raw.slice(0, slash) : ''
      if (first && first !== 'memes') {
        // 认出包前缀就必须命中该包，否则显式 404（issue #23）
        try {
          snap = registry.getSnapshotById(
            first,
            packsDirNow(),
            activeStore.root,
            typeof activePackId === 'function' ? activePackId() : '_custom',
          )
        } catch {
          snap = null
        }
        if (!snap) {
          sendNotFound(res, 'not found: 未知图库 ' + first, true)
          return
        }
        root = snap.meta.path
        stored = raw.slice(slash + 1)
      }
    }

    if (!snap) {
      try {
        snap = registry.getSnapshot(root, { includeSize: false })
      } catch {
        snap = null
      }
    }

    if (!stored || !snap || !snap.pathSet.has(stored)) {
      sendNotFound(res)
      return
    }

    const file = join(root, stored)
    const ext = stored.includes('.') ? stored.split('.').pop().toLowerCase() : ''
    const contentType = MIME[ext] || 'application/octet-stream'
    const ifNoneMatch = req && req.headers && (req.headers['if-none-match'] || req.headers['If-None-Match'])

    const sendWithStat = (st, bytes) => {
      const etag = formatEtag(st)
      const lastModified = new Date(st.mtimeMs).toUTCString()
      if (etagMatches(ifNoneMatch, etag)) {
        res.writeHead(304, {
          ETag: etag,
          'Last-Modified': lastModified,
          'Cache-Control': 'public, max-age=3600',
        })
        res.end()
        return
      }
      res.writeHead(200, {
        'Content-Type': contentType,
        'Content-Length': String(bytes.byteLength),
        ETag: etag,
        'Last-Modified': lastModified,
        'Cache-Control': 'public, max-age=3600',
      })
      res.end(bytes)
    }

    // 真实 HTTP ServerResponse 均有 write()，走完全异步 fs/promises（零阻塞）；
    // 极简同步单测桩只有 { writeHead, end }，保留同步读取以兼容既有同步测试。
    const canAsync = typeof res.write === 'function'
    if (!canAsync) {
      try {
        const st = statSync(file)
        const etag = formatEtag(st)
        if (etagMatches(ifNoneMatch, etag)) {
          sendWithStat(st, null)
          return
        }
        sendWithStat(st, readFileSync(file))
      } catch {
        sendNotFound(res)
      }
      return
    }

    return (async () => {
      try {
        const st = await stat(file)
        const etag = formatEtag(st)
        if (etagMatches(ifNoneMatch, etag)) {
          sendWithStat(st, null)
          return
        }
        const bytes = await readFile(file)
        sendWithStat(st, bytes)
      } catch {
        sendNotFound(res)
      }
    })()
  }
}

/** 将 `/dsh-memes` 路由注册到宿主 webServer（挂载至 ctx.effect 自动清理）。 */
export function registerImageRoute(ctx, webServer, deps) {
  const handler = createImageRouteHandler(deps)
  try {
    ctx.effect(
      () => webServer.register({ kind: 'prefix', path: ROUTE, handler }),
      'dsh-expression: /dsh-memes 图片路由',
    )
  } catch (error) {
    console.log('[dsh-expression] 路由已存在,复用:', error && error.message)
  }
  return handler
}
