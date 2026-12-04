/**
 * `/dsh-memes-export` 图库 ZIP 导出路由。
 *
 * - 导出前执行 `PRAGMA wal_checkpoint(FULL)`，确保 SQLite WAL 变更完全落入 `index.db`；
 * - 真实 HTTP 响应采用异步 `fs/promises.stat` + `writeZipToStream` 流式写出（消除同步读盘阻塞与 2× 峰值内存）；
 * - 极简同步测试桩（仅 `{ writeHead, end }`）自动回退同步 `zipStore`，零破坏兼容既有回归测试。
 */
import { existsSync, readFileSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { writeZipToStream, zipStore, zipStoreSize } from '../storage/zip.js'

/** 收集待导出的相对路径清单（含 WAL checkpoint）。 */
function collectExportPlan(root, activeRoot, getAdminDb) {
  const isActive = resolve(root) === resolve(activeRoot)
  const adminDb = isActive && typeof getAdminDb === 'function' ? getAdminDb() : null
  if (adminDb) {
    try { adminDb.exec('PRAGMA wal_checkpoint(FULL)') } catch { /* ignore */ }
  }
  let paths = []
  const db = new DatabaseSync(join(root, 'index.db'))
  try {
    if (!adminDb) {
      try { db.exec('PRAGMA wal_checkpoint(FULL)') } catch { /* 只读库 */ }
    }
    paths = db.prepare('SELECT path FROM memes').all().map((r) => String(r.path))
  } finally {
    db.close()
  }
  if (paths.length === 0) throw new Error('空图库没有可导出的图片')
  return paths
}

/** 创建 `/dsh-memes-export` 路由处理函数。 */
export function createExportRouteHandler({
  hostGuard,
  allowLanAccess,
  activeStore,
  listAllPacks,
  getAdminDb,
}) {
  return function exportRouteHandler(req, res) {
    if (hostGuard.denyNonLoopback(req, res, allowLanAccess())) return
    if (req.method !== 'GET') {
      res.writeHead(405, { allow: 'GET' })
      res.end()
      return
    }

    let root
    let paths
    try {
      const wanted = new URL(req.url || '/', 'http://localhost').searchParams.get('packId')
      const target = wanted ? listAllPacks().find((p) => p.id === wanted) : null
      if (wanted && !target) throw new Error('图库不存在: ' + wanted)
      root = resolve(target ? target.path : activeStore.root)
      paths = collectExportPlan(root, activeStore.root, getAdminDb)
    } catch (error) {
      res.writeHead(500, { 'Content-Type': 'text/plain' })
      res.end('导出失败: ' + (error instanceof Error ? error.message : String(error)))
      return
    }

    const stamp = new Date().toISOString().slice(0, 10)
    const canStream = typeof res.write === 'function'

    if (!canStream) {
      try {
        const files = [{ name: 'index.db', data: readFileSync(join(root, 'index.db')) }]
        if (existsSync(join(root, 'manifest.json'))) {
          files.push({ name: 'manifest.json', data: readFileSync(join(root, 'manifest.json')) })
        }
        for (const rel of paths) {
          const full = join(root, rel)
          if (existsSync(full)) files.push({ name: rel, data: readFileSync(full) })
        }
        const zip = zipStore(files)
        res.writeHead(200, {
          'Content-Type': 'application/zip',
          'Content-Length': String(zip.byteLength),
          'Content-Disposition': 'attachment; filename="dsh-meme-pack-' + stamp + '.zip"',
        })
        res.end(zip)
      } catch (error) {
        res.writeHead(500, { 'Content-Type': 'text/plain' })
        res.end('导出失败: ' + (error instanceof Error ? error.message : String(error)))
      }
      return
    }

    return (async () => {
      try {
        const entries = []
        const sizeEntries = []
        const addFile = async (name, filePath) => {
          try {
            const st = await stat(filePath)
            if (!st.isFile()) return
            entries.push({ name, filePath })
            sizeEntries.push({ name, size: st.size })
          } catch { /* 文件缺失则跳过 */ }
        }
        await addFile('index.db', join(root, 'index.db'))
        await addFile('manifest.json', join(root, 'manifest.json'))
        for (const rel of paths) {
          await addFile(rel, join(root, rel))
        }
        const totalLength = zipStoreSize(sizeEntries)
        res.writeHead(200, {
          'Content-Type': 'application/zip',
          'Content-Length': String(totalLength),
          'Content-Disposition': 'attachment; filename="dsh-meme-pack-' + stamp + '.zip"',
        })
        await writeZipToStream(entries, res, { end: true })
      } catch (error) {
        if (!res.headersSent) {
          res.writeHead(500, { 'Content-Type': 'text/plain' })
          res.end('导出失败: ' + (error instanceof Error ? error.message : String(error)))
        } else {
          try { res.end() } catch { /* ignore */ }
        }
      }
    })()
  }
}

export function registerExportRoute(ctx, webServer, deps) {
  const handler = createExportRouteHandler(deps)
  ctx.effect(
    () => webServer.register({ kind: 'exact', path: '/dsh-memes-export', handler }),
    'dsh-expression: /dsh-memes-export 导出 ZIP',
  )
  return handler
}
