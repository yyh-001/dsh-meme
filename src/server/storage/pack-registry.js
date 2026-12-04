/**
 * PackRegistry：图库快照与白名单缓存中心（ADR-002）。
 *
 * 核心性质：
 * 1. 严格零长只读句柄（issue #43）：每次加载快照读完立刻 `db.close()`，Windows 升级永不 EPERM；
 * 2. 基于 `index.db` / `manifest.json` 的 `mtimeMs + size` 自动热重载，支持显式 `invalidate(packId)`；
 * 3. O(1) `pathSet` / `byPath` 供 `/dsh-memes/*` 图片路由零 SQLite open 校验；
 * 4. 快照构建时自动完成 L1 模板关键词去噪，并缓存跨图库 DF/IDF 语料统计供 L2 检索使用；
 * 5. 短 TTL 目录扫描缓存（默认 2s）消除并发请求下的重复磁盘遍历与 O(P²) 扫描。
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { denoiseRowsKeywords } from '../search/denoise.js'
import { buildCorpusStats, prepareSearchRow } from '../search/search.js'
import { walkPackImages } from './pack-ops.js'
import { bundledPacksDir, defaultMemeRoot, defaultPacksDir, isPackDir } from './paths.js'
import { SELECT_ROWS } from './sqlite-store.js'

const packSizeCache = new Map()

/**
 * 图库总大小（只算图片文件，不含 index.db/manifest）。
 * 按目录 mtime + TTL 缓存。
 */
export function packSizeBytes(dir, ttlMs = 60_000) {
  const abs = resolve(dir)
  let mtimeMs = 0
  try { mtimeMs = statSync(abs).mtimeMs } catch { return 0 }
  const now = Date.now()
  const hit = packSizeCache.get(abs)
  if (hit && hit.mtimeMs === mtimeMs && now - hit.checkedAt < ttlMs) return hit.bytes
  let bytes = 0
  for (const rel of walkPackImages(abs)) {
    try { bytes += statSync(join(abs, rel)).size } catch { /* 文件刚被删/被占用 */ }
  }
  packSizeCache.set(abs, { bytes, checkedAt: now, mtimeMs })
  return bytes
}

function statSafe(filePath) {
  try {
    const st = statSync(filePath)
    return { mtimeMs: st.mtimeMs, size: st.size }
  } catch {
    return null
  }
}

/**
 * 从内存行选出图库封面（与旧 SQL `ORDER BY (tag = 'happy') DESC, path ASC LIMIT 1` 完全一致）。
 */
function pickCoverPath(rows) {
  let best = null
  let bestIsHappy = false
  for (const row of rows) {
    if (!row || !row.path) continue
    const p = String(row.path)
    const happy = row.tag === 'happy'
    if (best === null) {
      best = p
      bestIsHappy = happy
      continue
    }
    if (happy !== bestIsHappy) {
      if (happy) {
        best = p
        bestIsHappy = true
      }
      continue
    }
    if (p < best) best = p
  }
  return best || ''
}

export class PackRegistry {
  /**
   * @param {{dirTtlMs?: number, sizeTtlMs?: number, bundledDir?: () => string, now?: () => number}} [options]
   */
  constructor(options = {}) {
    this.dirTtlMs = typeof options.dirTtlMs === 'number' ? options.dirTtlMs : 2000
    this.sizeTtlMs = typeof options.sizeTtlMs === 'number' ? options.sizeTtlMs : 60_000
    this._bundledDir = typeof options.bundledDir === 'function' ? options.bundledDir : bundledPacksDir
    this._now = typeof options.now === 'function' ? options.now : () => Date.now()

    /** @type {Map<string, object>} resolvedDir -> PackSnapshot */
    this._snapshots = new Map()
    /** @type {Map<string, {at: number, entries: Array<{dir: string, id: string, source: string}>}>} */
    this._dirCache = new Map()
    /** @type {Map<string, ReturnType<typeof buildCorpusStats>>} */
    this._corpusCache = new Map()

    /** 诊断计数（方便测试验证缓存命中与 0 SQLite open） */
    this.stats = {
      dbOpens: 0,
      cacheHits: 0,
      dirScans: 0,
    }
  }

  /**
   * 获取指定图库目录的 `PackSnapshot`（基于 index.db + manifest.json 的 mtimeMs/size 自动校验）。
   * 若磁盘无变化则返回缓存快照（0 SQLite open）；变化则立刻短开读全表并关库。
   *
   * @param {string} dir
   * @param {{id?: string, source?: string, includeSize?: boolean}} [opts]
   */
  getSnapshot(dir, { id, source = 'custom', includeSize = false } = {}) {
    const abs = resolve(dir)
    const indexPath = join(abs, 'index.db')
    const dbSt = statSafe(indexPath)
    if (!dbSt) {
      this._snapshots.delete(abs)
      return null
    }
    const manifestPath = join(abs, 'manifest.json')
    const mfSt = statSafe(manifestPath)
    const mfMtime = mfSt ? mfSt.mtimeMs : -1
    const mfSize = mfSt ? mfSt.size : -1

    const existing = this._snapshots.get(abs)
    const now = this._now()
    if (
      existing &&
      existing.dbMtimeMs === dbSt.mtimeMs &&
      existing.dbSize === dbSt.size &&
      existing.manifestMtimeMs === mfMtime &&
      existing.manifestSize === mfSize
    ) {
      existing.checkedAt = now
      // 保留调用方提供的最新 id/source 元信息（如从 custom 识别为 user/bundled）
      if (id && existing.meta.id !== id) existing.meta.id = id
      if (source && existing.meta.source === 'custom' && source !== 'custom') existing.meta.source = source
      if (includeSize && existing.meta.size == null) {
        existing.meta.size = packSizeBytes(abs, this.sizeTtlMs)
      }
      this.stats.cacheHits++
      return existing
    }

    const packId = id || basename(abs)
    let name = packId
    let description = ''
    let version = ''
    if (mfSt) {
      try {
        const m = JSON.parse(readFileSync(manifestPath, 'utf8'))
        if (m && m.name) name = String(m.name)
        if (m && m.description) description = String(m.description)
        if (m && m.version) version = String(m.version)
      } catch { /* 无效 manifest 仍允许当图库使用 */ }
    }

    let rawRows = []
    this.stats.dbOpens++
    const db = new DatabaseSync(indexPath, { readOnly: true })
    try {
      rawRows = db.prepare(SELECT_ROWS).all()
    } catch {
      rawRows = []
    } finally {
      try { db.close() } catch { /* 立即释放句柄，遵守 #43 */ }
    }

    const rows = rawRows.map((row) => ({
      ...row,
      packId,
      packName: name,
    }))
    const denoisedResult = denoiseRowsKeywords(rows)
    const pathSet = new Set()
    const byPath = new Map()
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i]
      prepareSearchRow(row, denoisedResult.denoised[i])
      const p = String(row.path || '')
      if (p) {
        pathSet.add(p)
        byPath.set(p, row)
      }
    }

    const meta = {
      id: packId,
      name,
      description,
      version,
      count: rows.length,
      cover: pickCoverPath(rows),
      size: includeSize ? packSizeBytes(abs, this.sizeTtlMs) : null,
      path: abs,
      source,
    }

    const snapshot = {
      meta,
      rows,
      pathSet,
      byPath,
      dbMtimeMs: dbSt.mtimeMs,
      dbSize: dbSt.size,
      manifestMtimeMs: mfMtime,
      manifestSize: mfSize,
      boilerplate: {
        packWide: denoisedResult.packDropByPack[packId.toLowerCase()] || [],
        intraTag: denoisedResult.intraDropByGroup,
      },
      checkedAt: now,
    }

    this._snapshots.set(abs, snapshot)
    this._corpusCache.clear()
    return snapshot
  }

  /**
   * 扫描内置目录 + 用户目录，返回去重后的包目录列表（带短 TTL 缓存，容忍 issue #23 嵌套包）。
   * @param {string} [packsDir]
   * @returns {Array<{dir: string, id: string, source: string}>}
   */
  discoverPacks(packsDir = defaultPacksDir()) {
    const key = resolve(String(packsDir || defaultPacksDir()))
    const now = this._now()
    const cached = this._dirCache.get(key)
    if (cached && now - cached.at < this.dirTtlMs) {
      return cached.entries
    }
    this.stats.dirScans++
    const byId = new Map()
    const addPack = (dir, id, source) => {
      if (!id || byId.has(id)) return
      byId.set(id, { dir: resolve(dir), id, source })
    }
    const addFrom = (parent, source) => {
      if (!parent || !existsSync(parent)) return
      if (isPackDir(parent)) addPack(parent, basename(parent), source)
      let names
      try { names = readdirSync(parent) } catch { return }
      for (const name of names) {
        const dir = join(parent, name)
        if (!isPackDir(dir)) continue
        addPack(dir, name, source)
        let subs
        try { subs = readdirSync(dir) } catch { continue }
        for (const sub of subs) {
          const subdir = join(dir, sub)
          if (!isPackDir(subdir)) continue
          addPack(subdir, sub, source)
        }
      }
    }
    addFrom(this._bundledDir(), 'bundled')
    addFrom(packsDir, 'user')
    const entries = [...byId.values()]
    this._dirCache.set(key, { at: now, entries })
    return entries
  }

  /**
   * 列出所有可用图库元数据（可选合并 custom extraRoot）。
   */
  listPacks(packsDir = defaultPacksDir(), { extraRoot = null, extraId = '_custom', includeSize = true } = {}) {
    const discovered = this.discoverPacks(packsDir)
    const packs = []
    for (const entry of discovered) {
      const snap = this.getSnapshot(entry.dir, { id: entry.id, source: entry.source, includeSize })
      if (!snap) continue
      packs.push({
        ...snap.meta,
        size: includeSize ? (snap.meta.size ?? packSizeBytes(entry.dir, this.sizeTtlMs)) : (snap.meta.size ?? 0),
      })
    }
    if (extraRoot) {
      const rootAbs = resolve(extraRoot)
      if (!packs.some((p) => resolve(p.path) === rootAbs)) {
        const snap = this.getSnapshot(rootAbs, { id: extraId || '_custom', source: 'custom', includeSize })
        if (snap) {
          packs.unshift({
            ...snap.meta,
            size: includeSize ? (snap.meta.size ?? packSizeBytes(rootAbs, this.sizeTtlMs)) : (snap.meta.size ?? 0),
          })
        }
      }
    }
    return packs
  }

  /** 按 packId 取快照（不计算文件总大小，适合图片路由和跨库检索热路径）。 */
  getSnapshotById(packId, packsDir = defaultPacksDir(), extraRoot = null, extraId = '_custom') {
    const id = String(packId || '').trim()
    if (!id) return null
    const discovered = this.discoverPacks(packsDir)
    const hit = discovered.find((e) => e.id === id)
    if (hit) return this.getSnapshot(hit.dir, { id: hit.id, source: hit.source, includeSize: false })
    if (extraRoot) {
      const customId = String(extraId || '_custom').trim() || '_custom'
      if (id === customId || basename(resolve(extraRoot)) === id) {
        return this.getSnapshot(extraRoot, { id, source: 'custom', includeSize: false })
      }
    }
    return null
  }

  /** 图片路由 O(1) 白名单校验：零 SQLite open。 */
  hasPath(packDir, relPath) {
    const snap = this.getSnapshot(packDir, { includeSize: false })
    return !!(snap && snap.pathSet.has(String(relPath || '')))
  }

  /**
   * 预计算并缓存跨图库 DF / IDF 语料统计（按参与图库的 path+mtime+count 签名缓存）。
   * @param {Array<string | object>} snapshotsOrDirs
   */
  getCorpusStats(snapshotsOrDirs) {
    const snaps = []
    for (const item of snapshotsOrDirs || []) {
      if (!item) continue
      const snap = typeof item === 'string' ? this.getSnapshot(item, { includeSize: false }) : item
      if (snap && Array.isArray(snap.rows)) snaps.push(snap)
    }
    const sig = snaps
      .map((s) => `${s.meta.path}:${s.dbMtimeMs}:${s.dbSize}:${s.rows.length}`)
      .sort()
      .join('|')
    const cached = this._corpusCache.get(sig)
    if (cached) return cached
    const merged = []
    for (const s of snaps) {
      for (const row of s.rows) merged.push(row)
    }
    const stats = buildCorpusStats(merged)
    if (this._corpusCache.size > 16) this._corpusCache.clear()
    this._corpusCache.set(sig, stats)
    return stats
  }

  /** 显式失效指定图库（支持按 packId 或目录路径失效）。 */
  invalidate(packIdOrDir) {
    if (!packIdOrDir) {
      this.invalidateAll()
      return
    }
    const target = String(packIdOrDir).trim()
    const abs = resolve(target)
    for (const [dir, snap] of this._snapshots) {
      if (dir === abs || (snap && snap.meta && snap.meta.id === target)) {
        this._snapshots.delete(dir)
        packSizeCache.delete(dir)
      }
    }
    this._dirCache.clear()
    this._corpusCache.clear()
  }

  /** 清空全部快照、目录列表缓存与语料统计缓存。 */
  invalidateAll() {
    this._snapshots.clear()
    this._dirCache.clear()
    this._corpusCache.clear()
    packSizeCache.clear()
  }
}

// ---- 向后兼容的模块级快捷函数 ----

const defaultRegistry = new PackRegistry()

export function readPackMeta(dir, id = basename(dir), source = 'custom') {
  const snap = defaultRegistry.getSnapshot(dir, { id, source, includeSize: true })
  if (snap) return { ...snap.meta, size: snap.meta.size ?? packSizeBytes(dir) }
  return {
    id,
    name: id,
    description: '',
    version: '',
    count: 0,
    cover: '',
    size: packSizeBytes(dir),
    path: resolve(dir),
    source,
  }
}

export function scanPacks(packsDir = defaultPacksDir()) {
  // 独立调用 scanPacks 时清一次短 TTL 目录缓存，保证新建/删除目录后测试立即可见
  defaultRegistry._dirCache.clear()
  return defaultRegistry.listPacks(packsDir, { includeSize: true })
}

export function resolveActiveRoot(settings = {}, configRoot) {
  const packs = scanPacks(settings.packsDir || defaultPacksDir())
  const packId = String(settings.packId || '').trim()
  if (packId && packId !== '_custom') {
    const hit = packs.find((p) => p.id === packId)
    if (hit) return hit.path
  }
  if (settings.memeRoot && isPackDir(settings.memeRoot)) return settings.memeRoot
  if (configRoot && isPackDir(configRoot)) return configRoot
  return defaultMemeRoot()
}
