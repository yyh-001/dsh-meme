/**
 * SQLite 索引读写层：无长读句柄（issue #43）+ 预计算 `_hay`/`_fields` + 批量写事务。
 */
import { existsSync } from 'node:fs'
import { isAbsolute, join, resolve, sep } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { denoiseRowsKeywords } from '../search/denoise.js'
import { fineTagsFor, moodNames, resolveMood } from '../search/mood.js'
import { prepareSearchRow, searchRows } from '../search/search.js'
import { defaultMemeRoot, isInsidePluginPackage } from './paths.js'
import { readMemesRows } from './migrations.js'

/** 图库索引的读取语句（内存快照与一次性读取共用）。 */
export const SELECT_ROWS = "SELECT path, tag, file_name, caption, COALESCE(keywords, '') AS keywords FROM memes"

function pickRandom(rows, n) {
  const copy = rows.slice()
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    const tmp = copy[i]
    copy[i] = copy[j]
    copy[j] = tmp
  }
  return copy.slice(0, n)
}

/**
 * 在单个 SQLite 事务（BEGIN IMMEDIATE … COMMIT / ROLLBACK）中执行批量写操作。
 * 同时兼容裸 `DatabaseSync` 与 `openIndexWriter`（包内图库自动短开短关，保证 0 长句柄）。
 *
 * @template T
 * @param {DatabaseSync | {transaction?: (fn: (db: any) => T) => T, exec: (sql: string) => void}} db
 * @param {(db: any) => T} fn
 * @returns {T}
 */
export function runInTransaction(db, fn) {
  if (db && typeof db.transaction === 'function') {
    return db.transaction(fn)
  }
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = fn(db)
    db.exec('COMMIT')
    return result
  } catch (error) {
    try { db.exec('ROLLBACK') } catch { /* 已回滚或未在事务中 */ }
    throw error
  }
}

/**
 * 图库索引（只读检索，内存快照）。
 * 构造时一次性读全表并立刻关闭连接，插件运行期不持有任何只读文件句柄（issue #43）。
 * 快照加载时同步完成 L1 去噪并挂载预计算的 `_hay` 与 `_fields`。
 */
export class MemesStore {
  constructor(root = defaultMemeRoot()) {
    this.root = resolve(root)
    if (!existsSync(join(this.root, 'index.db'))) {
      throw new Error('缺少表情包索引: ' + join(this.root, 'index.db'))
    }
    this.rows = []
    this._knownTags = new Set()
    this.refresh()
  }

  /** 一次性读全表并立即关闭连接（绝不在磁盘上留长连接，自动兼容 v1/v2 表结构）。 */
  readRows() {
    const db = new DatabaseSync(join(this.root, 'index.db'), { readOnly: true })
    let raw
    try {
      raw = readMemesRows(db)
    } finally {
      try { db.close() } catch { /* 已关闭 */ }
    }
    const { denoised } = denoiseRowsKeywords(raw)
    for (let i = 0; i < raw.length; i++) {
      prepareSearchRow(raw[i], denoised[i])
    }
    return raw
  }

  /** 写操作落盘后刷新内存快照。 */
  refresh() {
    this.rows = this.readRows()
    const tags = new Set()
    for (const row of this.rows) {
      if (row && row.tag) tags.add(String(row.tag).toLowerCase())
    }
    this._knownTags = tags
  }

  /**
   * 列表情包：tag 为情绪桶或细分类；exact = true 时按 tag 精确匹配。
   */
  list(tag, query, exact = false) {
    const rows = this.rows
    const tags = moodNames()
    let memes = rows
    if (exact && tag) {
      const target = String(tag).trim().toLowerCase()
      memes = memes.filter((m) => String(m.tag || '').toLowerCase() === target)
    } else {
      const fine = fineTagsFor(tag)
      if (fine) memes = memes.filter((m) => fine.includes(String(m.tag || '').toLowerCase()))
    }
    const q = query && String(query).trim().toLowerCase()
    if (q) {
      const tokens = q.split(/\s+/).filter(Boolean)
      memes = memes.filter((m) => {
        const f = m._fields
        const hay = f
          ? (f.tag + ' ' + f.caption + ' ' + f.keywords + (f.useWhen ? ' ' + f.useWhen : '') + (f.ocrText ? ' ' + f.ocrText : ''))
          : ((m.tag || '') + ' ' + (m.caption ?? '') + ' ' + (m.keywords ?? '') + ' ' + (m.use_when ?? '') + ' ' + (m.ocr_text ?? '')).toLowerCase()
        return tokens.some((t) => hay.includes(t))
      })
    }
    return { memes, tags }
  }

  /**
   * 关键词搜图（支持 tag 范围限定 + 升级版 L1+L2+L3 排序）。
   */
  search(query, n = 8, tag = null, options = {}) {
    const rows = this.rows
    const fine = fineTagsFor(tag)
    const scoped = fine ? rows.filter((m) => fine.includes(String(m.tag || '').toLowerCase())) : rows
    return { ...searchRows(scoped, query, n, options), tags: moodNames() }
  }

  /** 按情绪（或图库实际存在的自定义 tag）取池，随机抽 n 张。 */
  sampleMood(tag, query, n = 5) {
    const mood = resolveMood(tag, query, this._knownTags)
    if (!mood) return { mood: null, memes: [], tags: moodNames() }
    const { memes } = this.list(mood)
    return { mood, memes: pickRandom(memes, n), tags: moodNames() }
  }

  /** 把索引内相对路径或绝对路径解析为绝对路径（不允许逃出图库根）。 */
  resolveStored(stored) {
    const raw = String(stored || '')
    const target = isAbsolute(raw) ? resolve(raw) : resolve(this.root, raw)
    if (target !== this.root && !target.startsWith(this.root + sep)) {
      throw new Error('路径超出表情包目录')
    }
    if (!existsSync(target)) {
      throw new Error('文件不存在: ' + stored)
    }
    return target
  }

  /** 接口保留：只读连接已在 readRows 中立即关闭。 */
  close() {}
}

/** 热切换时工具闭包仍指向同一对象：replace 内部 store。 */
export function liveStore(store) {
  const box = {
    get root() { return box._s.root },
    get rows() { return box._s.rows },
    list(...a) { return box._s.list(...a) },
    search(...a) { return box._s.search(...a) },
    sampleMood(...a) { return box._s.sampleMood(...a) },
    resolveStored(...a) { return box._s.resolveStored(...a) },
    refresh() { if (typeof box._s.refresh === 'function') box._s.refresh() },
    replace(next) {
      const prev = box._s
      box._s = next
      if (prev && prev !== next && typeof prev.close === 'function') prev.close()
    },
  }
  box._s = store
  return box
}

/**
 * 图库索引的可写连接（管理 API 上传/删除、learn_meme 学图用）。
 *
 * - 包外用户图库：维持可写连接并配置 `busy_timeout = 5000`，支持 `transaction(fn)`；
 * - 插件包内图库（issue #43）：每条语句/每次事务短开短关，运行期绝不占包内文件。
 *
 * @param {string} root
 * @param {{packageDir?: string}} [opts]
 */
export function openIndexWriter(root, opts = {}) {
  const dir = resolve(root)
  const indexPath = join(dir, 'index.db')
  if (!isInsidePluginPackage(dir, opts.packageDir)) {
    const db = new DatabaseSync(indexPath)
    try { db.exec('PRAGMA busy_timeout = 5000') } catch { /* 忽略不支持场景 */ }
    return {
      isBundled: false,
      prepare: (...args) => db.prepare(...args),
      exec: (...args) => db.exec(...args),
      transaction: (fn) => runInTransaction(db, fn),
      close: () => { try { db.close() } catch { /* 已关闭 */ } },
    }
  }
  const withDb = (fn) => {
    const db = new DatabaseSync(indexPath)
    try {
      try { db.exec('PRAGMA busy_timeout = 5000') } catch { /* 忽略 */ }
      return fn(db)
    } finally {
      try { db.close() } catch { /* 已关闭 */ }
    }
  }
  const statement = (sql) => ({
    run: (...args) => withDb((db) => db.prepare(sql).run(...args)),
    get: (...args) => withDb((db) => db.prepare(sql).get(...args)),
    all: (...args) => withDb((db) => db.prepare(sql).all(...args)),
  })
  return {
    isBundled: true,
    prepare: statement,
    exec: (sql) => withDb((db) => db.exec(sql)),
    transaction: (fn) => withDb((db) => runInTransaction(db, fn)),
    close: () => { /* 无常驻连接 */ },
  }
}
