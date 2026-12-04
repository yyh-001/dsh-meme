/**
 * 图库磁盘扫描、建包、跨库搬运（事务化）与关键词清洗（事务化 + L1 组内去噪）。
 */
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { IMAGE_EXTS } from '../../shared/constants.js'
import { pruneCommonKeywords, pruneIntraTagKeywords } from '../search/denoise.js'
import { openIndexWriter, runInTransaction } from './sqlite-store.js'

export { pruneCommonKeywords, pruneIntraTagKeywords }

/** 扫描/收录认可的图片扩展名（与上传、AI 学图一致）。 */
export const SCAN_IMAGE_EXTS = [...IMAGE_EXTS]

const SCAN_TAG_RE = /^[a-z0-9_-]+$/

/**
 * 手动放进图库目录的图片 → 索引行（纯函数）。
 * 分类取路径首段目录名；首段非法或图片散在根目录归 misc；path 保持磁盘真实相对路径。
 */
export function scanRowFor(rel) {
  const posix = String(rel || '').replace(/\\/g, '/').replace(/^\/+/, '')
  const body = posix.startsWith('memes/') ? posix.slice('memes/'.length) : posix
  const segs = body.split('/').filter(Boolean)
  const file = segs[segs.length - 1] || ''
  const tag = segs.length >= 2 && SCAN_TAG_RE.test(segs[0]) ? segs[0] : 'misc'
  const dot = file.lastIndexOf('.')
  const stem = dot > 0 ? file.slice(0, dot) : file
  return { path: posix, tag, file_name: file, caption: stem.slice(0, 200) }
}

/**
 * 递归列出图库目录下的图片文件（相对 root 的 posix 路径），跳过 index.db / manifest.json / 隐藏目录。
 */
export function walkPackImages(root) {
  const out = []
  const walk = (dir, prefix) => {
    let entries = []
    try { entries = readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const e of entries) {
      if (e.name.startsWith('.') || e.name === 'manifest.json' || e.name.startsWith('index.db')) continue
      const abs = join(dir, e.name)
      const rel = prefix ? prefix + '/' + e.name : e.name
      if (e.isDirectory()) { walk(abs, rel); continue }
      if (!e.isFile()) continue
      const dot = e.name.lastIndexOf('.')
      const ext = dot >= 0 ? e.name.slice(dot).toLowerCase() : ''
      if (SCAN_IMAGE_EXTS.includes(ext)) out.push(rel)
    }
  }
  walk(resolve(root), '')
  return out.sort()
}

/**
 * 确保一个最小图库存在于 dir（manifest.json + 空 index.db），已存在则不动（幂等）。
 */
export function ensurePackAt(dir, meta) {
  mkdirSync(dir, { recursive: true })
  const indexPath = join(dir, 'index.db')
  if (!existsSync(indexPath)) {
    const db = new DatabaseSync(indexPath)
    try {
      db.exec('CREATE TABLE IF NOT EXISTS memes (path TEXT PRIMARY KEY, tag TEXT, file_name TEXT, caption TEXT, keywords TEXT, mtime REAL, captioned_at REAL)')
    } finally {
      db.close()
    }
  }
  const manifestPath = join(dir, 'manifest.json')
  if (!existsSync(manifestPath)) {
    writeFileSync(
      manifestPath,
      JSON.stringify({ id: meta.id, name: meta.name, description: String(meta.description || ''), version: '1.0.0' }, null, 2),
    )
  }
  return dir
}

/**
 * 把 src 图库里的指定条目（索引行 + 文件）搬到 dst 图库的 memes/<tag>/ 下，保持分类。
 * 索引批量写入与源删除均包裹在 SQLite 事务中（包内图库仍严格短开短关，0 长句柄）。
 * 返回 `{ moved: [{ from, to }], missing: [...] }`。
 */
export function movePackEntries(srcRoot, dstRoot, paths, opts = {}) {
  const moved = []
  const missing = []
  const list = Array.isArray(paths) ? paths : []
  if (list.length === 0) return { moved, missing }

  const srcAbs = resolve(srcRoot)
  const dstAbs = resolve(dstRoot)
  const src = openIndexWriter(srcAbs, opts)
  const dst = openIndexWriter(dstAbs, opts)
  try {
    // 1) 一次性读取源索引中待搬运条目
    const rowsByRel = new Map()
    const selectSql = 'SELECT path, tag, file_name, caption, keywords FROM memes WHERE path = ?'
    if (src.isBundled) {
      // 包内图库用单次短连接读完所有候选，避免 N 次开关库
      src.transaction((db) => {
        const stmt = db.prepare(selectSql)
        for (const rel of list) {
          const key = String(rel)
          const row = stmt.get(key)
          if (row) rowsByRel.set(key, row)
        }
      })
    } else {
      const stmt = src.prepare(selectSql)
      for (const rel of list) {
        const key = String(rel)
        const row = stmt.get(key)
        if (row) rowsByRel.set(key, row)
      }
    }

    // 2) 搬运磁盘文件并收集成功项
    const pending = []
    const now = Date.now()
    let clashSeq = 0
    for (const rawRel of list) {
      const rel = String(rawRel)
      const row = rowsByRel.get(rel)
      const from = join(srcAbs, rel)
      if (!row || !existsSync(from)) {
        missing.push(rel)
        continue
      }
      const tag = SCAN_TAG_RE.test(String(row.tag || '')) ? row.tag : 'misc'
      let name = basename(rel)
      let toRel = 'memes/' + tag + '/' + name
      if (existsSync(join(dstAbs, toRel))) {
        const dot = name.lastIndexOf('.')
        const suffix = '_' + (now + (++clashSeq))
        name = (dot > 0 ? name.slice(0, dot) : name) + suffix + (dot > 0 ? name.slice(dot) : '')
        toRel = 'memes/' + tag + '/' + name
      }
      const to = join(dstAbs, toRel)
      mkdirSync(dirname(to), { recursive: true })
      try {
        renameSync(from, to)
      } catch {
        copyFileSync(from, to)
        unlinkSync(from)
      }
      pending.push({
        from: rel,
        to: toRel,
        tag,
        name,
        caption: row.caption || '',
        keywords: row.keywords || '',
      })
    }

    // 3) 批量事务写入 dst，再批量事务删除 src（大批量搬运从 N 次 fsync 降为 1 次）
    if (pending.length > 0) {
      const stamp = Date.now()
      runInTransaction(dst, (db) => {
        const ins = db.prepare(
          'INSERT OR REPLACE INTO memes (path, tag, file_name, caption, keywords, mtime, captioned_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        )
        for (const item of pending) {
          ins.run(item.to, item.tag, item.name, item.caption, item.keywords, stamp, stamp)
        }
      })
      runInTransaction(src, (db) => {
        const del = db.prepare('DELETE FROM memes WHERE path = ?')
        for (const item of pending) {
          del.run(item.from)
        }
      })
      for (const item of pending) {
        moved.push({ from: item.from, to: item.to })
      }
    }
  } finally {
    try { src.close() } catch { /* 已关闭 */ }
    try { dst.close() } catch { /* 已关闭 */ }
  }
  return { moved, missing }
}

/**
 * 对已落盘图库执行高频关键词清洗（全库 ≥50% + 可选同 tag 组内 ≥70% 模板去噪），
 * 全部 UPDATE 包裹在单个 SQLite 事务中，大幅提升大包导入/清洗速度。
 *
 * @param {string} indexPath
 * @param {{threshold?: number, minRows?: number, intraTag?: boolean, intraTagThreshold?: number, minGroupRows?: number}} [opts]
 * @returns {{drop: string[], changed: number}}
 */
export function prunePackKeywords(indexPath, opts = {}) {
  const db = new DatabaseSync(indexPath)
  try {
    try { db.exec('PRAGMA busy_timeout = 5000') } catch { /* 忽略 */ }
    const rows = db.prepare("SELECT rowid AS rid, tag, file_name, caption, COALESCE(keywords, '') AS keywords FROM memes").all()
    const common = pruneCommonKeywords(rows, opts)

    const dropSet = new Set(common.drop)
    const finalCleaned = common.cleaned.slice()

    if (opts.intraTag !== false) {
      const workingRows = rows.map((row, i) => ({
        ...row,
        keywords: finalCleaned[i] !== null ? finalCleaned[i] : row.keywords,
      }))
      const intraThreshold = opts.intraTagThreshold !== undefined
        ? opts.intraTagThreshold
        : Math.max(0.7, Number(opts.threshold) || 0.7)
      const intra = pruneIntraTagKeywords(workingRows, {
        threshold: intraThreshold,
        minGroupRows: opts.minGroupRows ?? 5,
      })
      for (const w of intra.dropped) dropSet.add(w)
      for (let i = 0; i < rows.length; i++) {
        if (intra.cleaned[i] !== null) finalCleaned[i] = intra.cleaned[i]
      }
    }

    const drop = [...dropSet]
    let changed = 0
    for (let i = 0; i < rows.length; i++) {
      if (finalCleaned[i] !== null) changed++
    }
    if (changed === 0) return { drop, changed: 0 }

    runInTransaction(db, (txDb) => {
      const update = txDb.prepare('UPDATE memes SET keywords = ? WHERE rowid = ?')
      for (let i = 0; i < rows.length; i++) {
        if (finalCleaned[i] === null) continue
        update.run(finalCleaned[i], rows[i].rid)
      }
    })
    return { drop, changed }
  } finally {
    try { db.close() } catch { /* 已关闭 */ }
  }
}
