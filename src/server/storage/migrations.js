/**
 * SQLite 图库索引非破坏性 Schema 迁移（v1 → v2）与只读列嗅探。
 *
 * 核心原则：
 * 1. 只读路径（`readTableColumns` / `buildSelectMemesSql` / `readMemesRows`）绝不执行写操作，
 *    可安全打开内置只读图库与 v1 旧库，并遵守 Windows 0 长句柄约束（issue #43）；
 * 2. 写路径显式调用 `ensureSchemaV2(db)`，在单个 SQLite 事务内增量补齐 v2 字段
 *    （`use_when` / `ocr_text` / `phash`）并创建 `meme_embeddings` 表，同时设置 `PRAGMA user_version = 2`；
 * 3. 全程零第三方依赖，兼容裸 `DatabaseSync` 与 `openIndexWriter` 包装对象。
 */

export const SCHEMA_VERSION = 2

const SAFE_IDENT_RE = /^[A-Za-z_][A-Za-z0-9_]*$/

const V2_MEME_COLUMNS = Object.freeze([
  { name: 'use_when', sql: "ALTER TABLE memes ADD COLUMN use_when TEXT NOT NULL DEFAULT ''" },
  { name: 'ocr_text', sql: "ALTER TABLE memes ADD COLUMN ocr_text TEXT NOT NULL DEFAULT ''" },
  { name: 'phash', sql: "ALTER TABLE memes ADD COLUMN phash TEXT NOT NULL DEFAULT ''" },
])

const CREATE_MEMES_V2_SQL = `CREATE TABLE IF NOT EXISTS memes (
  path TEXT PRIMARY KEY,
  tag TEXT,
  file_name TEXT,
  caption TEXT,
  keywords TEXT,
  mtime REAL,
  captioned_at REAL,
  use_when TEXT NOT NULL DEFAULT '',
  ocr_text TEXT NOT NULL DEFAULT '',
  phash TEXT NOT NULL DEFAULT ''
)`

const CREATE_EMBEDDINGS_SQL = `CREATE TABLE IF NOT EXISTS meme_embeddings (
  path TEXT PRIMARY KEY,
  model TEXT NOT NULL,
  text_hash TEXT NOT NULL,
  dim INTEGER NOT NULL,
  vector BLOB NOT NULL,
  updated_at REAL
)`

const CREATE_EMBEDDINGS_MODEL_IDX_SQL =
  'CREATE INDEX IF NOT EXISTS idx_meme_embeddings_model ON meme_embeddings (model)'

function assertSafeIdentifier(name) {
  const s = String(name || '').trim()
  if (!SAFE_IDENT_RE.test(s)) {
    throw new Error('非法的 SQLite 表名: ' + s)
  }
  return s
}

/**
 * 读取指定表的全部列名集合（严格只读，可用于 readOnly 连接与 v1/v2 兼容判定）。
 * 若表不存在，返回空 `Set`。
 *
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} table
 * @returns {Set<string>}
 */
export function readTableColumns(db, table) {
  const safe = assertSafeIdentifier(table)
  const rows = db.prepare('PRAGMA table_info(' + safe + ')').all()
  const cols = new Set()
  for (const row of rows) {
    if (row && row.name) cols.add(String(row.name))
  }
  return cols
}

/**
 * 读取当前数据库的 `PRAGMA user_version`（只读）。
 *
 * @param {import('node:sqlite').DatabaseSync} db
 * @returns {number}
 */
export function readSchemaVersion(db) {
  const row = db.prepare('PRAGMA user_version').get()
  const v = row && typeof row.user_version === 'number' ? row.user_version : Number(row && row.user_version)
  return Number.isFinite(v) ? v : 0
}

/**
 * 检查指定表是否存在（只读）。
 *
 * @param {import('node:sqlite').DatabaseSync} db
 * @param {string} table
 * @returns {boolean}
 */
export function hasTable(db, table) {
  const safe = assertSafeIdentifier(table)
  const row = db.prepare("SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = ?").get(safe)
  return Boolean(row && row.ok)
}

/**
 * 根据 `memes` 表当前实际存在的列，构造兼容 v1 与 v2 的只读 SELECT SQL。
 * v1 库缺失的 `use_when` / `ocr_text` 自动以 `''` 补齐，不触发任何写入。
 *
 * @param {import('node:sqlite').DatabaseSync} db
 * @returns {string}
 */
export function buildSelectMemesSql(db) {
  const cols = readTableColumns(db, 'memes')
  const useWhenExpr = cols.has('use_when') ? "COALESCE(use_when, '') AS use_when" : "'' AS use_when"
  const ocrTextExpr = cols.has('ocr_text') ? "COALESCE(ocr_text, '') AS ocr_text" : "'' AS ocr_text"
  return (
    "SELECT path, tag, file_name, caption, COALESCE(keywords, '') AS keywords, " +
    useWhenExpr +
    ', ' +
    ocrTextExpr +
    ' FROM memes'
  )
}

/**
 * 在只读连接上安全读取全部 `memes` 行（自动兼容 v1 与 v2 表结构，无 `memes` 表时返回空数组）。
 *
 * @param {import('node:sqlite').DatabaseSync} db
 * @returns {Array<object>}
 */
export function readMemesRows(db) {
  const cols = readTableColumns(db, 'memes')
  if (cols.size === 0) return []
  const useWhenExpr = cols.has('use_when') ? "COALESCE(use_when, '') AS use_when" : "'' AS use_when"
  const ocrTextExpr = cols.has('ocr_text') ? "COALESCE(ocr_text, '') AS ocr_text" : "'' AS ocr_text"
  const sql =
    "SELECT path, tag, file_name, caption, COALESCE(keywords, '') AS keywords, " +
    useWhenExpr +
    ', ' +
    ocrTextExpr +
    ' FROM memes'
  return db.prepare(sql).all()
}

function runTx(db, fn) {
  if (db && typeof db.transaction === 'function') {
    return db.transaction(fn)
  }
  db.exec('BEGIN IMMEDIATE')
  try {
    const out = fn(db)
    db.exec('COMMIT')
    return out
  } catch (error) {
    try { db.exec('ROLLBACK') } catch { /* 已回滚或不在事务中 */ }
    throw error
  }
}

function needsMigration(db) {
  const version = readSchemaVersion(db)
  const cols = readTableColumns(db, 'memes')
  const embeddingsExists = hasTable(db, 'meme_embeddings')
  const missingCols = cols.size === 0
    ? V2_MEME_COLUMNS.map((c) => c.name)
    : V2_MEME_COLUMNS.filter((c) => !cols.has(c.name)).map((c) => c.name)
  return {
    version,
    cols,
    embeddingsExists,
    missingCols,
    needed: version < SCHEMA_VERSION || cols.size === 0 || missingCols.length > 0 || !embeddingsExists,
  }
}

/**
 * 非破坏性升级数据库到 Schema v2：
 * - 在单个事务中为 `memes` 补齐缺失的 `use_when` / `ocr_text` / `phash` 列（默认空串）；
 * - 创建 `meme_embeddings` 表与 `model` 索引；
 * - 设置 `PRAGMA user_version = 2`。
 *
 * 切勿在只读连接或只读检索路径上调用；仅在需要写入 v2 列或向量表时由写路径显式调用。
 *
 * @param {import('node:sqlite').DatabaseSync | {transaction: (fn: (db: any) => any) => any, prepare?: Function, isBundled?: boolean}} db
 * @returns {{migrated: boolean, fromVersion: number, toVersion: number, addedColumns: string[]}}
 */
export function ensureSchemaV2(db) {
  // 对裸 DatabaseSync 或长连接 writer 先只读快检：已满足 v2 且表结构完整时零写事务
  if (db && !db.isBundled && typeof db.prepare === 'function') {
    const check = needsMigration(db)
    if (!check.needed) {
      return {
        migrated: false,
        fromVersion: check.version,
        toVersion: check.version,
        addedColumns: [],
      }
    }
  }

  return runTx(db, (tx) => {
    const check = needsMigration(tx)
    if (!check.needed) {
      return {
        migrated: false,
        fromVersion: check.version,
        toVersion: check.version,
        addedColumns: [],
      }
    }

    const addedColumns = []
    if (check.cols.size === 0) {
      tx.exec(CREATE_MEMES_V2_SQL)
      for (const col of V2_MEME_COLUMNS) addedColumns.push(col.name)
    } else {
      for (const col of V2_MEME_COLUMNS) {
        if (!check.cols.has(col.name)) {
          tx.exec(col.sql)
          addedColumns.push(col.name)
        }
      }
    }

    tx.exec(CREATE_EMBEDDINGS_SQL)
    tx.exec(CREATE_EMBEDDINGS_MODEL_IDX_SQL)

    if (check.version < SCHEMA_VERSION) {
      tx.exec('PRAGMA user_version = ' + SCHEMA_VERSION)
    }

    return {
      migrated: true,
      fromVersion: check.version,
      toVersion: Math.max(check.version, SCHEMA_VERSION),
      addedColumns,
    }
  })
}
