/**
 * 图库健康体检（只读审计）与安全事务自动修复。
 *
 * 安全红线：
 * 1. `inspectPackHealth` 严格只读，绝不写磁盘/改库，且读完立刻 `db.close()`（遵守 Windows #43）；
 * 2. `fixPackHealth` 仅在单个 SQLite 事务内执行非破坏性清理（清洗模板噪音词、删除已丢失文件的失效记录、
 *    可选补录未入库磁盘图片），**绝不删除任何图片文件或重复图片**！
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { basename, isAbsolute, join, resolve, sep } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { denoiseRowsKeywords, keywordWords, pruneIntraTagKeywords } from '../search/denoise.js'
import { hasTable, readMemesRows } from './migrations.js'
import { scanRowFor, walkPackImages } from './pack-ops.js'
import { runInTransaction } from './sqlite-store.js'

const WEAK_CAPTION_MAX_LEN = 4

function normalizeRelPath(rel) {
  return String(rel || '').replace(/\\/g, '/').replace(/^\/+/, '')
}

function resolveInsidePack(absRoot, rawPath) {
  const raw = String(rawPath || '')
  if (!raw) return null
  const full = isAbsolute(raw) ? resolve(raw) : resolve(absRoot, raw)
  if (full !== absRoot && !full.startsWith(absRoot + sep)) return null
  return full
}

function normalizeCaption(caption) {
  return String(caption || '').trim().toLowerCase().replace(/\s+/g, ' ')
}

/**
 * 对指定图库执行非破坏性健康体检（只读，0 常驻句柄）：
 * - `exactDuplicates`：磁盘字节 SHA-256 完全一致的重复图片组（先按文件大小分桶避免无谓哈希）；
 * - `captionDuplicates`：归一化描述撞名组（忽略空描述）；
 * - `weakCaptions`：空描述、<=4 字过短描述或缺少关键词的条目；
 * - `boilerplateGroups`：同 tag 组内 >=70% 模板噪音词（复用 L1 `pruneIntraTagKeywords`）；
 * - `deadRows`：索引中存在但磁盘文件缺失（或越界）的失效记录；
 * - `unindexedFiles`：磁盘存在但未入库的图片相对路径。
 *
 * @param {string} packRoot
 * @param {string} [packId]
 */
export function inspectPackHealth(packRoot, packId = '') {
  const absRoot = resolve(String(packRoot || ''))
  const id = String(packId || '').trim() || basename(absRoot)
  const indexPath = join(absRoot, 'index.db')
  if (!existsSync(indexPath)) {
    throw new Error('缺少图库索引: ' + indexPath)
  }

  let rows = []
  const db = new DatabaseSync(indexPath, { readOnly: true })
  try {
    rows = readMemesRows(db)
  } finally {
    try { db.close() } catch { /* 立即释放读句柄 #43 */ }
  }

  const deadRows = []
  const weakCaptions = []
  const indexedPaths = new Set()
  const bySize = new Map() // size -> Array<{ row, fullPath }>
  const byCaption = new Map() // normCaption -> Array<row>

  for (const row of rows) {
    const rawPath = String(row.path || '')
    const normRel = normalizeRelPath(rawPath)
    if (normRel) indexedPaths.add(normRel)

    // 1) 失效记录 & 磁盘文件大小分桶
    const fullPath = resolveInsidePack(absRoot, rawPath)
    let st = null
    if (fullPath) {
      try {
        const s = statSync(fullPath)
        if (s.isFile()) st = s
      } catch { /* 文件不存在 */ }
    }
    if (!st) {
      deadRows.push({
        path: rawPath,
        tag: String(row.tag || ''),
        caption: String(row.caption || ''),
      })
    } else {
      let bucket = bySize.get(st.size)
      if (!bucket) {
        bucket = []
        bySize.set(st.size, bucket)
      }
      bucket.push({ row, fullPath, size: st.size })
    }

    // 2) 弱描述 / 缺关键词
    const cap = String(row.caption || '').trim()
    const kw = String(row.keywords || '').trim()
    const reasons = []
    if (cap.length === 0) reasons.push('empty_caption')
    else if (cap.length <= WEAK_CAPTION_MAX_LEN) reasons.push('short_caption')
    if (kw.length === 0) reasons.push('missing_keywords')
    if (reasons.length > 0) {
      weakCaptions.push({
        path: rawPath,
        tag: String(row.tag || ''),
        caption: String(row.caption || ''),
        keywords: String(row.keywords || ''),
        reasons,
      })
    }

    // 3) 归一化描述撞名
    const normCap = normalizeCaption(row.caption)
    if (normCap) {
      let capGroup = byCaption.get(normCap)
      if (!capGroup) {
        capGroup = []
        byCaption.set(normCap, capGroup)
      }
      capGroup.push(row)
    }
  }

  // 4) 仅对同字节大小的候选文件计算 SHA-256，识别精确重复图片
  const exactDuplicates = []
  for (const [size, bucket] of bySize) {
    if (bucket.length < 2) continue
    const byHash = new Map()
    for (const item of bucket) {
      let sha256
      try {
        sha256 = createHash('sha256').update(readFileSync(item.fullPath)).digest('hex')
      } catch {
        continue
      }
      let list = byHash.get(sha256)
      if (!list) {
        list = []
        byHash.set(sha256, list)
      }
      list.push(item.row)
    }
    for (const [sha256, items] of byHash) {
      if (items.length < 2) continue
      const sorted = items.slice().sort((a, b) => String(a.path).localeCompare(String(b.path)))
      exactDuplicates.push({
        sha256,
        size,
        paths: sorted.map((r) => String(r.path)),
        items: sorted.map((r) => ({
          path: String(r.path),
          tag: String(r.tag || ''),
          caption: String(r.caption || ''),
        })),
      })
    }
  }
  exactDuplicates.sort((a, b) => a.paths[0].localeCompare(b.paths[0]))

  // 5) 描述撞名组
  const captionDuplicates = []
  for (const [normalized, items] of byCaption) {
    if (items.length < 2) continue
    const sorted = items.slice().sort((a, b) => String(a.path).localeCompare(String(b.path)))
    captionDuplicates.push({
      caption: String(sorted[0].caption || '').trim(),
      normalized,
      paths: sorted.map((r) => String(r.path)),
      items: sorted.map((r) => ({
        path: String(r.path),
        tag: String(r.tag || ''),
        caption: String(r.caption || ''),
      })),
    })
  }
  captionDuplicates.sort((a, b) => b.paths.length - a.paths.length || a.caption.localeCompare(b.caption))

  // 6) 同 tag 组内模板噪音词审计（L1 pruneIntraTagKeywords）
  const rowsWithPack = rows.map((r) => ({ ...r, packId: id }))
  const intra = pruneIntraTagKeywords(rowsWithPack, { threshold: 0.7, minGroupRows: 5 })
  const affectedByGroup = new Map()
  for (let i = 0; i < rowsWithPack.length; i++) {
    if (intra.cleaned[i] === null) continue
    const gk = id.toLowerCase() + '|' + String(rowsWithPack[i].tag || '').trim().toLowerCase()
    affectedByGroup.set(gk, (affectedByGroup.get(gk) || 0) + 1)
  }
  const boilerplateGroups = []
  for (const [groupKey, words] of Object.entries(intra.dropByGroup)) {
    const sepIdx = groupKey.indexOf('|')
    const tag = sepIdx >= 0 ? groupKey.slice(sepIdx + 1) : groupKey
    boilerplateGroups.push({
      tag,
      words,
      affectedRows: affectedByGroup.get(groupKey) || 0,
    })
  }
  boilerplateGroups.sort((a, b) => b.words.length - a.words.length || a.tag.localeCompare(b.tag))
  const boilerplateCount = boilerplateGroups.reduce((sum, g) => sum + g.words.length, 0)

  // 7) 磁盘存在但未入库的图片文件
  const diskImages = walkPackImages(absRoot)
  const unindexedFiles = diskImages.filter((rel) => !indexedPaths.has(normalizeRelPath(rel)))

  return {
    packId: id,
    total: rows.length,
    stats: {
      exactDuplicates: exactDuplicates.length,
      captionDuplicates: captionDuplicates.length,
      weakCaptions: weakCaptions.length,
      boilerplateCount,
      deadRows: deadRows.length,
      unindexedFiles: unindexedFiles.length,
    },
    exactDuplicates,
    captionDuplicates,
    weakCaptions,
    boilerplateGroups,
    deadRows,
    unindexedFiles,
  }
}

/**
 * 事务化安全自动修复：
 * - `pruneBoilerplate`（默认 true）：清洗全库高频 + 同 tag 组内模板噪音词（保留 caption/file_name 印证词）；
 * - `removeDeadRows`（默认 true）：移除磁盘文件已不存在的失效索引行（同步清理对应向量缓存行）；
 * - `indexNewFiles`（默认 false）：将磁盘未入库图片补录到 `memes` 表。
 *
 * 绝不删除任何磁盘图片文件（尤其是重复图片，仅在体检报告中列示供人工核对）。
 *
 * @param {string} packRoot
 * @param {{pruneBoilerplate?: boolean, removeDeadRows?: boolean, indexNewFiles?: boolean}} [opts]
 * @returns {{prunedKeywords: number, removedDead: number, indexedNew: number}}
 */
export function fixPackHealth(packRoot, {
  pruneBoilerplate = true,
  removeDeadRows = true,
  indexNewFiles = false,
} = {}) {
  const absRoot = resolve(String(packRoot || ''))
  const indexPath = join(absRoot, 'index.db')
  if (!existsSync(indexPath)) {
    throw new Error('缺少图库索引: ' + indexPath)
  }

  let prunedKeywords = 0
  let removedDead = 0
  let indexedNew = 0

  const db = new DatabaseSync(indexPath)
  try {
    try { db.exec('PRAGMA busy_timeout = 5000') } catch { /* 忽略 */ }

    runInTransaction(db, (tx) => {
      const allRows = tx
        .prepare("SELECT rowid AS rid, path, tag, file_name, caption, COALESCE(keywords, '') AS keywords FROM memes")
        .all()
      const hasEmbeddings = hasTable(tx, 'meme_embeddings')

      // 1) 删除失效索引行（不触碰任何磁盘文件）
      let surviving = allRows
      if (removeDeadRows) {
        const delMeme = tx.prepare('DELETE FROM memes WHERE path = ?')
        const delEmb = hasEmbeddings ? tx.prepare('DELETE FROM meme_embeddings WHERE path = ?') : null
        surviving = []
        for (const row of allRows) {
          const full = resolveInsidePack(absRoot, row.path)
          let exists = false
          if (full) {
            try { exists = statSync(full).isFile() } catch { exists = false }
          }
          if (!exists) {
            const info = delMeme.run(row.path)
            if (delEmb) delEmb.run(row.path)
            if (Number(info && info.changes) > 0) removedDead++
          } else {
            surviving.push(row)
          }
        }
      }

      // 2) 清洗全库高频 + 同 tag 组内模板噪音关键词（保留 caption/file_name 印证词）
      if (pruneBoilerplate && surviving.length > 0) {
        const { denoised } = denoiseRowsKeywords(surviving, {
          packThreshold: 0.5,
          minPackRows: 8,
          intraThreshold: 0.7,
          minGroupRows: 5,
        })
        const update = tx.prepare('UPDATE memes SET keywords = ? WHERE rowid = ?')
        for (let i = 0; i < surviving.length; i++) {
          const prevNorm = keywordWords(surviving[i].keywords).join(' ')
          const nextKw = denoised[i]
          if (nextKw === prevNorm) continue
          update.run(nextKw, surviving[i].rid)
          prunedKeywords++
        }
      }

      // 3) 可选补录磁盘未入库图片
      if (indexNewFiles) {
        const existingSet = new Set(surviving.map((r) => normalizeRelPath(r.path)))
        const diskFiles = walkPackImages(absRoot)
        const ins = tx.prepare(
          "INSERT OR IGNORE INTO memes (path, tag, file_name, caption, keywords, mtime, captioned_at) VALUES (?, ?, ?, ?, '', ?, ?)",
        )
        const now = Date.now()
        for (const rel of diskFiles) {
          const norm = normalizeRelPath(rel)
          if (existingSet.has(norm)) continue
          const entry = scanRowFor(rel)
          const info = ins.run(entry.path, entry.tag, entry.file_name, entry.caption, now, now)
          if (Number(info && info.changes) > 0) {
            indexedNew++
            existingSet.add(norm)
          }
        }
      }
    })
  } finally {
    try { db.close() } catch { /* 立即释放句柄 #43 */ }
  }

  return { prunedKeywords, removedDead, indexedNew }
}
