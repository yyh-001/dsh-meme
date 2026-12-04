/**
 * 远程图库清单规范化、临时目录清理与 ZIP 原子落盘安装器。
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { IMAGE_EXTS } from '../../shared/constants.js'
import { packSlug } from '../../shared/format.js'
import { prunePackKeywords } from '../storage/pack-ops.js'
import { enabledPackIds } from '../storage/paths.js'
import { runInTransaction } from '../storage/sqlite-store.js'

export const SIDECAR_NAME = '.dsh-remote.json'
export const REMOTE_MAX_ITEMS = 500
export const PREVIEW_MAX = 60

/** 清理上次运行残留的 `.tmp-<hex>` 临时下载目录。 */
export function cleanupStaleTmpDirs(packsDir) {
  try {
    if (!packsDir || !existsSync(packsDir)) return
    for (const name of readdirSync(packsDir)) {
      if (!/\.tmp-[0-9a-f]+$/.test(name)) continue
      const p = join(packsDir, name)
      try {
        if (statSync(p).isDirectory()) rmSync(p, { recursive: true, force: true })
      } catch { /* ignore */ }
    }
  } catch { /* ignore */ }
}

/** 规范化远程清单条目：单条非法跳过并记 warning，不整体失败。 */
export function normalizeRemoteManifest(raw, fallbackId, sourceUrl) {
  const items = Array.isArray(raw && raw.memes) ? raw.memes : []
  if (items.length === 0) throw new Error('清单缺少 memes 数组或为空')
  if (items.length > REMOTE_MAX_ITEMS) throw new Error('清单超过 ' + REMOTE_MAX_ITEMS + ' 条,请拆分成多个包')

  const id = packSlug(raw.id) || packSlug(fallbackId) ||
    ('remote-' + createHash('sha1').update(String(sourceUrl || '')).digest('hex').slice(0, 8))
  const warnings = []
  const seen = new Set()
  const out = []

  for (const it of items) {
    const url = String((it && it.url) || '').trim()
    if (!/^https?:\/\//i.test(url)) {
      warnings.push('跳过非 http(s) 链接: ' + url.slice(0, 60))
      continue
    }
    const tag = packSlug(it.tag)
    if (!tag) {
      warnings.push('跳过无效分类: ' + url.slice(0, 60))
      continue
    }
    let fileName = String(it.file || '').trim().split(/[\\/]/).pop().trim()
    let ext = fileName.includes('.') ? ('.' + fileName.split('.').pop().toLowerCase()) : ''
    if (!IMAGE_EXTS.includes(ext)) {
      const m = /\.(jpe?g|png|gif|webp)(?:\?|#|$)/i.exec(url)
      ext = m ? '.' + (m[1].toLowerCase() === 'jpeg' ? 'jpg' : m[1].toLowerCase()) : '.webp'
      fileName = fileName ? fileName.replace(/\.[^.]*$/, '') + ext : ''
    }
    if (!fileName) fileName = createHash('sha1').update(url).digest('hex').slice(0, 12) + ext
    if (seen.has(tag + '/' + fileName)) {
      fileName = createHash('sha1').update(url).digest('hex').slice(0, 8) + '-' + fileName
    }
    seen.add(tag + '/' + fileName)
    out.push({
      url,
      tag,
      fileName,
      rel: 'memes/' + tag + '/' + fileName,
      caption: String((it && it.caption) || '').trim().slice(0, 200),
      keywords: String((it && it.keywords) || '').trim().slice(0, 200),
    })
  }
  if (out.length === 0) throw new Error('清单没有有效条目(检查 url/tag 字段)')
  return {
    id,
    name: String(raw.name || id).trim().slice(0, 60) || id,
    description: String(raw.description || '').trim().slice(0, 200),
    version: String(raw.version || '').trim().slice(0, 40),
    items: out,
    warnings,
  }
}

/**
 * 将已解包的 ZIP 条目原子安装到扫描目录（临时目录校验 → 关键词清洗 → 备份/切换/回滚）。
 */
export function installZipEntriesToDisk(entries, packId, sidecar, deps) {
  const {
    registry,
    settingsStore,
    activeStore,
    packsDirNow,
    activePackId,
    listAllPacks,
    reloadMemeStore,
    enablePack,
    closeAdminDb,
  } = deps

  const id = packSlug(packId)
  if (!id) throw new Error('图库 id 无效')
  if (!entries.get('index.db')) throw new Error('ZIP 里没有 index.db,不是有效的表情包包')

  const enabledBefore = enabledPackIds(settingsStore.read(), listAllPacks(), activePackId())
  const root = resolve(packsDirNow())
  const targetAbs = resolve(join(root, id))
  if (!targetAbs.startsWith(root + sep)) throw new Error('图库目录越界')
  const nonce = Math.random().toString(16).slice(2, 10)
  const stageAbs = resolve(join(root, id + '.tmp-' + nonce))
  const backupAbs = resolve(join(root, id + '.bak-' + nonce))
  if (!stageAbs.startsWith(root + sep) || !backupAbs.startsWith(root + sep)) {
    throw new Error('临时目录越界')
  }

  const files = new Map(entries)
  if (sidecar) files.set(SIDECAR_NAME, Buffer.from(JSON.stringify(sidecar, null, 2)))
  for (const [rel] of files) {
    if (!rel || /[\\/]$/.test(rel)) continue
    const full = resolve(stageAbs, rel)
    if (full === stageAbs || !full.startsWith(stageAbs + sep)) {
      throw new Error('ZIP 条目路径越界,已拒绝导入: ' + rel)
    }
  }

  mkdirSync(root, { recursive: true })
  rmSync(stageAbs, { recursive: true, force: true })
  rmSync(backupAbs, { recursive: true, force: true })
  try {
    mkdirSync(stageAbs, { recursive: true })
    for (const [rel, bytes] of files) {
      if (!rel || /[\\/]$/.test(rel)) continue
      const full = resolve(stageAbs, rel)
      mkdirSync(dirname(full), { recursive: true })
      writeFileSync(full, bytes)
    }
    const verifyDb = new DatabaseSync(join(stageAbs, 'index.db'), { readOnly: true })
    try { verifyDb.prepare('SELECT COUNT(*) AS n FROM memes').get() } finally { verifyDb.close() }

    try {
      const pruned = prunePackKeywords(join(stageAbs, 'index.db'))
      if (pruned.drop.length) {
        console.log('[dsh-expression] 图库 ' + id + ':剔除 ' + pruned.drop.length + ' 个高频关键词(改动 ' + pruned.changed + ' 条)- ' + pruned.drop.join(' '))
      }
    } catch (error) {
      console.warn('[dsh-expression] 高频关键词清洗跳过:', error instanceof Error ? error.message : String(error))
    }

    const replacingActive = resolve(activeStore.root) === targetAbs
    if (replacingActive && typeof closeAdminDb === 'function') {
      try { closeAdminDb() } catch { /* 已关闭 */ }
    }
    let backedUp = false
    try {
      if (existsSync(targetAbs)) {
        renameSync(targetAbs, backupAbs)
        backedUp = true
      }
      renameSync(stageAbs, targetAbs)
    } catch (error) {
      if (backedUp && !existsSync(targetAbs) && existsSync(backupAbs)) renameSync(backupAbs, targetAbs)
      if (replacingActive && existsSync(targetAbs)) reloadMemeStore(targetAbs, id)
      throw error
    }
    rmSync(backupAbs, { recursive: true, force: true })
    if (registry) registry.invalidate(id)
    reloadMemeStore(targetAbs, id)
    enablePack(id, enabledBefore)
    if (registry) registry.invalidate(id)
    return targetAbs
  } finally {
    rmSync(stageAbs, { recursive: true, force: true })
  }
}

/** 将清单任务收集到的 DB 操作在单个带 busy_timeout 的事务中批量提交，并顺手清洗高频关键词（B5）。 */
export function commitManifestDbOps(workDir, packId, dbOps) {
  const indexPath = join(workDir, 'index.db')
  const db = new DatabaseSync(indexPath)
  try {
    try { db.exec('PRAGMA busy_timeout = 5000') } catch { /* ignore */ }
    db.exec('CREATE TABLE IF NOT EXISTS memes (path TEXT PRIMARY KEY, tag TEXT, file_name TEXT, caption TEXT, keywords TEXT, mtime REAL, captioned_at REAL)')
    if (dbOps.length > 0) {
      runInTransaction(db, (tx) => {
        const upd = tx.prepare('UPDATE memes SET tag = ?, caption = ?, keywords = ?, mtime = ? WHERE path = ?')
        const del = tx.prepare('DELETE FROM memes WHERE path = ?')
        const ins = tx.prepare('INSERT OR REPLACE INTO memes (path, tag, file_name, caption, keywords, mtime, captioned_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        const stamp = Date.now()
        for (const op of dbOps) {
          if (op.type === 'update') {
            upd.run(op.item.tag, op.item.caption, op.item.keywords, stamp, op.item.rel)
          } else {
            if (op.removeOldPath) del.run(op.removeOldPath)
            ins.run(op.item.rel, op.item.tag, op.item.fileName, op.item.caption, op.item.keywords, stamp, stamp)
          }
        }
      })
    }
  } finally {
    db.close()
  }
  try {
    const pruned = prunePackKeywords(indexPath)
    if (pruned.drop.length) {
      console.log('[dsh-expression] 图库 ' + packId + ':剔除 ' + pruned.drop.length + ' 个高频关键词(改动 ' + pruned.changed + ' 条)- ' + pruned.drop.join(' '))
    }
  } catch (error) {
    console.warn('[dsh-expression] 高频关键词清洗跳过:', error instanceof Error ? error.message : String(error))
  }
}
