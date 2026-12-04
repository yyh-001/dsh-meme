/**
 * 易失图库识别与稳定收藏落点（「我的收藏」，issue #65）+ 启动迁移内置库后加收藏。
 */
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { SIDECAR_NAME } from '../remote/job-manager.js'
import { USER_PACK_ID, USER_PACK_NAME } from '../tools/learn-meme.js'
import { ensurePackAt, movePackEntries } from './pack-ops.js'
import { bundledPacksDir, enabledPackIds, isInsidePluginPackage } from './paths.js'

const USER_PACK_DESC =
  '上传、扫描新增与 AI 学图的默认落点;内置图库升级、订阅图库更新都会整目录替换,收藏统一存这里'

export function createUserPackManager({
  registry,
  settingsStore,
  activeStore,
  packsDirNow,
  activePackId,
  listAllPacks,
  pluginVersion,
}) {
  const isManagedPackRoot = (root) => {
    const dir = resolve(root)
    try {
      const sc = JSON.parse(readFileSync(join(dir, SIDECAR_NAME), 'utf8'))
      if (sc && (sc.manifestUrl || sc.archiveUrl)) return true
    } catch { /* 非远程包 */ }
    const subs = settingsStore.read().remoteSubs
    if (!Array.isArray(subs) || subs.length === 0) return false
    const ids = new Set(subs.filter((s) => s && s.id).map((s) => String(s.id)))
    const hit = listAllPacks(false).find((p) => resolve(p.path) === dir)
    return !!(hit && ids.has(String(hit.id)))
  }

  const volatileReason = (root) =>
    (isInsidePluginPackage(root) ? 'bundled' : (isManagedPackRoot(root) ? 'subscribed' : ''))
  const isVolatileRoot = (root) => volatileReason(root) !== ''
  const volatileNote = (root) =>
    (volatileReason(root) === 'subscribed' ? '订阅图库更新时会整目录替换' : '内置图库随插件升级会被清空')

  const ensureUserPack = () => {
    const dir = join(packsDirNow(), USER_PACK_ID)
    ensurePackAt(dir, { id: USER_PACK_ID, name: USER_PACK_NAME, description: USER_PACK_DESC })
    registry.invalidate(USER_PACK_ID)
    try {
      const packs = listAllPacks(false)
      const enabled = enabledPackIds(settingsStore.read(), packs, activePackId())
      if (packs.some((p) => p.id === USER_PACK_ID) && !enabled.includes(USER_PACK_ID)) {
        settingsStore.write({ enabledPacks: [...enabled, USER_PACK_ID] })
      }
    } catch { /* 自动启用失败不阻塞写入 */ }
    return dir
  }

  const writeTarget = () => (isVolatileRoot(activeStore.root) ? ensureUserPack() : activeStore.root)

  const migrateBundledFavorites = () => {
    try {
      const bundledRoot = join(bundledPacksDir(), 'dafeiyu-001')
      if (!existsSync(join(bundledRoot, 'index.db'))) return
      const snap = registry.getSnapshot(bundledRoot, { id: 'dafeiyu-001', source: 'bundled', includeSize: false })
      const currentPaths = snap ? snap.rows.map((m) => m.path) : []
      const baseline = settingsStore.read().bundledBaseline
      if (baseline && Array.isArray(baseline.paths)) {
        const added = currentPaths.filter((p) => !baseline.paths.includes(p))
        if (added.length) {
          const moved = movePackEntries(bundledRoot, ensureUserPack(), added)
          registry.invalidate('dafeiyu-001')
          registry.invalidate(USER_PACK_ID)
          if (moved.moved.length) {
            console.log(`[dsh-expression] 内置图库里有 ${moved.moved.length} 张后加的收藏,已搬到「${USER_PACK_NAME}」(插件目录升级会被清空)`)
          }
        }
      }
      if (!baseline || baseline.version !== pluginVersion) {
        settingsStore.write({ bundledBaseline: { version: pluginVersion, paths: currentPaths } })
      }
    } catch (error) {
      console.log('[dsh-expression] 内置图库收藏迁移失败(不影响其它功能):', error instanceof Error ? error.message : String(error))
    }
  }

  return {
    isManagedPackRoot,
    volatileReason,
    isVolatileRoot,
    volatileNote,
    ensureUserPack,
    writeTarget,
    migrateBundledFavorites,
  }
}
