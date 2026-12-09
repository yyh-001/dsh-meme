/**
 * 管理 API — 图库与目录管理领域处理器：
 * `getMemeRoot`, `createMemePack`, `setPack`, `setPacksDir`, `setMemeRoot`,
 * `setPackEnabled`, `importMemePack`, `deleteMemePack`, `browse`。
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { packSlug } from '../../../shared/format.js'
import { fixPackHealth as runFixPackHealth, inspectPackHealth as runInspectPackHealth } from '../../storage/health.js'
import { SCAN_IMAGE_EXTS, scanRowFor } from '../../storage/pack-ops.js'
import { dshHome, enabledPackIds, isPackDir, packDeleteDir } from '../../storage/paths.js'
import { runInTransaction } from '../../storage/sqlite-store.js'
import { unzipStore } from '../../storage/zip.js'

/** Windows 虚拟「此电脑 / 驱动器列表」哨兵路径（issue #83）。 */
export const DRIVES_ROOT = '__drives__'

/**
 * 枚举 Windows 本机已挂载磁盘根目录（A:\–Z:\），跳过不可访问盘符（如空光驱）。
 * @param {(p: string) => boolean} [probeExists]
 * @returns {string[]}
 */
export function listWindowsDrives(probeExists = existsSync) {
  const drives = []
  for (let code = 65; code <= 90; code++) {
    const root = String.fromCharCode(code) + ':\\'
    try {
      if (probeExists(root)) drives.push(root)
    } catch { /* 忽略不可读取/未就绪盘符 */ }
  }
  return drives
}

/** 归一化目录输入：Windows 下把裸盘符 `D:` 补成 `D:\`，避免 resolve("D:") 落到 D 盘当前工作目录。 */
function normalizeDirInput(raw, isWin) {
  const trimmed = String(raw || '').trim()
  if (isWin && /^[A-Za-z]:$/.test(trimmed)) return trimmed + '\\'
  return trimmed
}

export function createPackHandlers(deps) {
  const {
    registry,
    settingsStore,
    activeStore,
    packsDirNow,
    activePackId,
    listAllPacks,
    packPayload,
    reloadMemeStore,
    enablePack,
    jobManager,
    embeddingManager,
    listAvailableModels = async () => [],
  } = deps

  const resolveHealthPack = (packId) => {
    const requested = String(packId || '').trim()
    if (requested) {
      const hit = listAllPacks(false).find((p) => p.id === requested)
      if (!hit) throw new Error('图库不存在: ' + requested)
      return { id: hit.id, root: hit.path }
    }
    return { id: activePackId(), root: activeStore.root }
  }

  const remoteSubs = () => {
    const subs = settingsStore.read().remoteSubs
    return Array.isArray(subs) ? subs : []
  }

  return {
    async getMemeRoot() {
      const availableModels = await Promise.resolve().then(() => listAvailableModels()).catch(() => [])
      return {
        ok: true,
        ...packPayload(),
        availableModels: Array.isArray(availableModels) ? availableModels : [],
      }
    },

    createMemePack(body) {
      const id = String(body.id || '').trim()
      const name = String(body.name || '').trim()
      if (!/^[a-z0-9][a-z0-9_-]{0,39}$/.test(id)) {
        throw new Error('ID 须为 1–40 位小写字母、数字、横线或下划线')
      }
      if (!name || name.length > 60) throw new Error('图库名称须为 1–60 字')
      if (listAllPacks(false).some((p) => p.id === id)) throw new Error('图库 ID 已存在')

      const dir = join(resolve(packsDirNow()), id)
      mkdirSync(resolve(packsDirNow()), { recursive: true })
      mkdirSync(dir)
      writeFileSync(
        join(dir, 'manifest.json'),
        JSON.stringify({ id, name, description: String(body.description || '').slice(0, 200), version: '1.0.0' }, null, 2),
      )
      const wasEnabled = enabledPackIds(settingsStore.read(), listAllPacks(false), activePackId())
      registry.invalidate(id)
      reloadMemeStore(dir, id)
      enablePack(id, wasEnabled)
      registry.invalidate(id)
      return { ok: true, ...packPayload() }
    },

    setPack(body) {
      const packId = String(body.packId || '').trim()
      if (!packId) throw new Error('未指定图库')
      const hit = listAllPacks(false).find((p) => p.id === packId)
      if (!hit) throw new Error('未知图库: ' + packId)
      reloadMemeStore(hit.path, hit.id)
      return { ok: true, ...packPayload(), message: '已切换图库,立即生效' }
    },

    setPacksDir(body) {
      const isWin = (deps.platform || process.platform) === 'win32'
      const dir = normalizeDirInput(body.packsDir, isWin)
      if (!dir || dir === DRIVES_ROOT) throw new Error('目录不能为空')
      if (isPackDir(dir)) {
        throw new Error('这个目录本身就是一个图库(里面有 index.db),请选它的上级目录;否则新装的图库会嵌在它里面')
      }
      mkdirSync(dir, { recursive: true })
      settingsStore.write({ packsDir: resolve(dir) })
      registry.invalidateAll()
      return { ok: true, ...packPayload(), message: '已更新扫描目录' }
    },

    setMemeRoot(body) {
      const dir = String(body.memeRoot || '').trim()
      if (!dir) throw new Error('目录不能为空')
      reloadMemeStore(dir)
      registry.invalidateAll()
      return { ok: true, ...packPayload(), message: '已切换图库,立即生效' }
    },

    setPackEnabled(body) {
      const target = String(body.packId || '').trim()
      const packs = listAllPacks(false)
      if (!packs.some((p) => p.id === target)) throw new Error('图库不存在: ' + target)
      const current = enabledPackIds(settingsStore.read(), packs, activePackId())
      const next = body.enabled !== false
        ? [...new Set([...current, target])]
        : current.filter((id) => id !== target)
      settingsStore.write({ enabledPacks: next })
      return {
        ok: true,
        ...packPayload(),
        message: next.includes(target) ? '已打开「' + target + '」,模型可以用它发图' : '已关闭「' + target + '」',
      }
    },

    importMemePack(body) {
      const data = String(body.dataBase64 || '')
      if (!data) throw new Error('缺少 ZIP 数据')
      const entries = unzipStore(Buffer.from(data, 'base64'))

      let name = packSlug(body.name)
      if (!name) {
        try {
          const m = JSON.parse(String(entries.get('manifest.json') || '{}'))
          name = packSlug(m.id)
        } catch { /* 无效 manifest 则走回落 */ }
      }
      name = name || 'meme-pack'

      // 纯图片 ZIP（无 index.db）：自动事务化建库
      if (!entries.get('index.db')) {
        const isImageEntry = (rel) => {
          if (!rel || /[\\/]$/.test(rel)) return false
          if (rel.split('/').some((seg) => !seg || seg.startsWith('.') || seg === '__MACOSX')) return false
          const dot = rel.lastIndexOf('.')
          const ext = dot >= 0 ? rel.slice(dot).toLowerCase() : ''
          return SCAN_IMAGE_EXTS.includes(ext)
        }
        const images = [...entries.keys()].filter(isImageEntry)
        if (images.length === 0) {
          throw new Error('ZIP 里没有 index.db,也没有可识别的图片(jpg/png/gif/webp)')
        }
        const tmpDb = join(tmpdir(), 'dsh-meme-import-' + Date.now() + '-' + Math.random().toString(16).slice(2, 8) + '.db')
        const db = new DatabaseSync(tmpDb)
        try {
          db.exec('CREATE TABLE memes (path TEXT PRIMARY KEY, tag TEXT, file_name TEXT, caption TEXT, keywords TEXT, mtime REAL, captioned_at REAL)')
          runInTransaction(db, (tx) => {
            const insert = tx.prepare('INSERT INTO memes (path, tag, file_name, caption, keywords, mtime, captioned_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
            const stamp = Date.now()
            for (const rel of images) {
              const row = scanRowFor(rel)
              insert.run(row.path, row.tag, row.file_name, row.caption, '', stamp, null)
            }
          })
        } finally {
          db.close()
        }
        try {
          entries.set('index.db', readFileSync(tmpDb))
        } finally {
          rmSync(tmpDb, { force: true })
        }
      }

      jobManager.installZipEntries(entries, name)
      return {
        ok: true,
        ...packPayload(),
        total: activeStore.list().memes.length,
        message: '导入成功,已切换到新图库',
      }
    },

    deleteMemePack(body) {
      const target = String(body.packId || '').trim()
      const packs = listAllPacks(false)
      const hit = packs.find((p) => p.id === target)
      if (!hit) throw new Error('图库不存在: ' + target)
      const dir = packDeleteDir(hit, packsDirNow())

      let switchedTo = ''
      if (resolve(hit.path) === resolve(activeStore.root)) {
        const enabled = enabledPackIds(settingsStore.read(), packs, target)
        const others = packs.filter((p) => resolve(p.path) !== resolve(hit.path))
        const next = others.find((p) => enabled.includes(p.id)) || others[0]
        if (!next) throw new Error('这是最后一个图库,删掉就没有图库可用了')
        reloadMemeStore(next.path, next.id)
        switchedTo = next.name || next.id
      }

      const settingsNow = settingsStore.read()
      const subs = remoteSubs()
      if (subs.some((s) => s && s.id === target)) {
        settingsStore.write({ remoteSubs: subs.filter((s) => s && s.id !== target) })
      }
      if (Array.isArray(settingsNow.enabledPacks)) {
        settingsStore.write({ enabledPacks: settingsNow.enabledPacks.filter((id) => id !== target) })
      }

      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
      registry.invalidate(target)
      return {
        ok: true,
        ...packPayload(),
        message: '已删除图库「' + (hit.name || target) + '」' +
          (switchedTo ? ',当前图库已切到「' + switchedTo + '」' : '') +
          (hit.source === 'bundled' ? '(内置包,升级或重装后会回来)' : ''),
      }
    },

    browse(body) {
      const isWin = (deps.platform || process.platform) === 'win32'
      const drives = isWin
        ? (typeof deps.listDrives === 'function' ? deps.listDrives() : listWindowsDrives())
        : []
      const rawInput = String((body && body.path) || '').trim()

      // issue #83：Windows 支持退回虚拟「此电脑」视图，列出全部可用盘符（C:\、D:\、E:\…）
      if (isWin && rawInput === DRIVES_ROOT) {
        return {
          ok: true,
          path: '',
          isDrivesRoot: true,
          parent: '',
          drives,
          entries: drives.map((d) => ({ name: d, path: d, isDrive: true })),
          breadcrumbs: [{ name: '此电脑', path: DRIVES_ROOT }],
        }
      }

      const normalizedInput = normalizeDirInput(rawInput, isWin)
      let dir = resolve(normalizedInput || packsDirNow())
      if (!existsSync(dir)) dir = dshHome()
      const entries = readdirSync(dir, { withFileTypes: true })
        .filter((e) => e.isDirectory())
        .map((e) => ({ name: e.name, path: join(dir, e.name) }))
        .sort((a, b) => a.name.localeCompare(b.name))
      const crumbs = []
      for (let cur = dir; ;) {
        const parent = dirname(cur)
        crumbs.unshift({ name: cur === parent ? cur : basename(cur), path: cur })
        if (cur === parent) break
        cur = parent
      }
      if (isWin && drives.length > 0) {
        crumbs.unshift({ name: '此电脑', path: DRIVES_ROOT })
      }
      const atRoot = dirname(dir) === dir
      return {
        ok: true,
        path: dir,
        isDrivesRoot: false,
        parent: atRoot ? (isWin && drives.length > 0 ? DRIVES_ROOT : '') : dirname(dir),
        drives,
        entries,
        breadcrumbs: crumbs,
      }
    },

    inspectPackHealth(body) {
      const target = resolveHealthPack(body && body.packId)
      const audit = runInspectPackHealth(target.root, target.id)
      return {
        ok: true,
        ...audit,
      }
    },

    fixPackHealth(body) {
      const target = resolveHealthPack(body && body.packId)
      const pruneBoilerplate = body.pruneBoilerplate !== false
      const removeDeadRows = body.removeDeadRows !== false
      const indexNewFiles = body.indexNewFiles === true
      const result = runFixPackHealth(target.root, {
        pruneBoilerplate,
        removeDeadRows,
        indexNewFiles,
      })
      registry.invalidate(target.id)
      registry.invalidate(target.root)
      if (resolve(target.root) === resolve(activeStore.root) && typeof activeStore.refresh === 'function') {
        activeStore.refresh()
      }
      if (embeddingManager && typeof embeddingManager.invalidatePackCache === 'function') {
        embeddingManager.invalidatePackCache(target.root)
      }
      const parts = []
      if (result.prunedKeywords > 0) parts.push('清洗噪声关键词 ' + result.prunedKeywords + ' 条')
      if (result.removedDead > 0) parts.push('移除失效记录 ' + result.removedDead + ' 条')
      if (result.indexedNew > 0) parts.push('补录未入库图片 ' + result.indexedNew + ' 张')
      const message = parts.length > 0 ? '已完成修复：' + parts.join('，') : '未发现需要自动修复的条目'
      return {
        ok: true,
        ...result,
        message,
        ...packPayload(),
      }
    },
  }
}
