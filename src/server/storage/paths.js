/**
 * 图库路径解析、插件包内外判定（issue #43）与删除安全边界（issue #23）。
 */
import { existsSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

/** 内置图库根目录：插件包内 memes/<id>/（随包分发的只有 dafeiyu-001）。 */
export function bundledPacksDir() {
  return fileURLToPath(new URL('../../../memes', import.meta.url))
}

/**
 * dsh 的 home 目录（设置/图库扫描目录的根）。
 * 用 os.homedir() 而非 process.env.HOME，Windows 下避免回落到 '.'。
 * 测试用 DSH_MEME_HOME 覆盖到临时目录。
 */
export function dshHome() {
  return process.env.DSH_MEME_HOME || homedir()
}

/**
 * DSH 插件数据根目录：
 * - 当测试显式设置 `DSH_MEME_HOME` 时，优先隔离到 `join(DSH_MEME_HOME, '.dsh')`
 *   （避免在带 `DSH_HOME` 的宿主进程内跑单测时穿透到真实线上数据目录）；
 * - 否则当环境变量 `DSH_HOME` 设置且非空时，直接返回 `DSH_HOME`（兼容 DSH 0.2.1/RC2 实例目录）；
 * - 否则回退到上游默认 `join(homedir(), '.dsh')`。
 */
export function dshDataDir() {
  const memeHome = String(process.env.DSH_MEME_HOME || '').trim()
  if (memeHome) return join(memeHome, '.dsh')
  const explicit = String(process.env.DSH_HOME || '').trim()
  return explicit || join(homedir(), '.dsh')
}

/** 内置默认图库根：随插件分发的 memes/dafeiyu-001（大肥鱼）。 */
export function defaultMemeRoot() {
  return join(bundledPacksDir(), 'dafeiyu-001')
}

/** 用户导入/自建图库的扫描目录。 */
export function defaultPacksDir() {
  return join(dshDataDir(), 'meme-packs')
}

/**
 * 本插件包自己的根目录。
 * @param {string} [fromDir] 测试用：指定插件包根，不传则按本模块位置推。
 */
export function pluginPackageDir(fromDir) {
  return fromDir ? resolve(fromDir) : resolve(bundledPacksDir(), '..')
}

/**
 * dir 是否落在插件包目录里（issue #43：包内路径上的 SQLite 连接一律不常驻）。
 * @param {string} dir
 * @param {string} [packageDir]
 */
export function isInsidePluginPackage(dir, packageDir) {
  try {
    const target = resolve(dir)
    const pkg = pluginPackageDir(packageDir)
    return target === pkg || target.startsWith(pkg + sep)
  } catch {
    return false
  }
}

/**
 * 删除图库时该删哪个目录。只认内置包路径与扫描目录子树内合法包目录，防越界误删。
 * @param {{id?: string, path?: string, source?: string}} pack
 * @param {string} packsDir
 */
export function packDeleteDir(pack, packsDir) {
  const id = String((pack && pack.id) || '').trim()
  if (!pack || !pack.path || !id) throw new Error('图库信息不完整')
  const dir = resolve(pack.path)
  if (pack.source === 'bundled') {
    if (dir !== resolve(join(bundledPacksDir(), id))) throw new Error('图库目录与预期不符,已拒绝删除')
    return dir
  }
  const root = resolve(String(packsDir || ''))
  if (!root) throw new Error('图库目录无效,已拒绝删除')
  if (dir === root) throw new Error('这个图库就是当前的「图库目录」本身,请先把它改到上级目录再删')
  if (basename(dir) === id && dir.startsWith(root + sep)) return dir
  throw new Error('图库目录与预期不符,已拒绝删除')
}

/**
 * 模型可用的图库 id 列表。
 * 没设置过 `enabledPacks` 时只算当前图库；一旦拨过开关则以显式列表为准并过滤已删除 id。
 */
export function enabledPackIds(settings = {}, packs = [], activeId = '') {
  const saved = Array.isArray(settings.enabledPacks) ? settings.enabledPacks.map(String) : null
  if (saved === null) return activeId ? [activeId] : []
  const alive = new Set(packs.map((p) => p.id))
  return saved.filter((id) => alive.has(id))
}

export function isPackDir(dir) {
  try {
    return statSync(dir).isDirectory() && existsSync(join(dir, 'index.db'))
  } catch {
    return false
  }
}
