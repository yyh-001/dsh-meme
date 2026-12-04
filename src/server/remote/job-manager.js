/**
 * 远程图库安装与更新任务管理器（Archive ZIP 与 Manifest 清单订阅统一管理）。
 *
 * 修复内容：
 * - B5：`startRemoteJob` 在 update 模式下先并发下完图片再在单个 `runInTransaction` 事务内写库
 *   （带 `busy_timeout = 5000`），结束后调用 `registry.invalidate(id)` 与 `activeStore.refresh()`；
 * - B6：`updateRemotePack` 的 archive 分支复用统一 `installArchiveBuffer` / `startArchiveJob`，
 *   支持接受新版 `archiveUrl`/`sha256` 或自动查询目录中更新版本；
 * - S1：全部解包经 `storage/zip.js` 的加固 `unzipStore`（防 ZIP Bomb 与越界头）。
 */
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import { compareVersions, fmtBytes, packSlug } from '../../shared/format.js'
import { enabledPackIds } from '../storage/paths.js'
import { unzipStore } from '../storage/zip.js'
import {
  PREVIEW_MAX,
  REMOTE_MAX_ITEMS,
  SIDECAR_NAME,
  cleanupStaleTmpDirs,
  commitManifestDbOps,
  installZipEntriesToDisk,
  normalizeRemoteManifest,
} from './installer.js'

export { PREVIEW_MAX, REMOTE_MAX_ITEMS, SIDECAR_NAME, cleanupStaleTmpDirs, normalizeRemoteManifest }
export const REMOTE_CONCURRENCY = 4

export function jobSnapshot(job) {
  return {
    id: job.id,
    packId: job.packId,
    name: job.name,
    mode: job.mode,
    total: job.total,
    done: job.done,
    failed: job.failed,
    added: job.added,
    updated: job.updated,
    state: job.state,
    message: job.message,
    errors: job.errors.slice(0, 5),
    warnings: job.warnings.slice(0, 10),
  }
}

export function createRemoteJobManager(deps) {
  const {
    registry,
    settingsStore,
    activeStore,
    packsDirNow,
    activePackId,
    listAllPacks,
    reloadMemeStore,
    enablePack,
    downloader,
    catalogService,
  } = deps

  const remoteJobs = new Map()
  let remoteJobSeq = 0

  const remoteSubs = () => {
    const subs = settingsStore.read().remoteSubs
    return Array.isArray(subs) ? subs : []
  }

  const findRunningJob = (packId, mode = null) => {
    const target = String(packId || '').trim()
    if (!target) return null
    for (const j of remoteJobs.values()) {
      if (j.state === 'running' && j.packId === target && (!mode || j.mode === mode)) return j
    }
    return null
  }

  const installZipEntries = (entries, packId, sidecar) =>
    installZipEntriesToDisk(entries, packId, sidecar, deps)

  /** 校验 + 解包 + 安装远程 ZIP 归档（任务与更新路径共用，消除 B6 重复代码）。 */
  const installArchiveBuffer = (buf, sha256, opts = {}) => {
    const entries = unzipStore(buf)
    let manifest = {}
    try { manifest = JSON.parse(String(entries.get('manifest.json') || '{}')) }
    catch { throw new Error('manifest.json 不是合法 JSON') }

    const requestedId = packSlug(opts.requestedId)
    const manifestId = packSlug(manifest.id)
    const id = requestedId || manifestId
    if (!id) throw new Error('ZIP manifest.json 缺少有效 id')
    if (requestedId && manifestId && requestedId !== manifestId) {
      throw new Error('目录 id 与 ZIP manifest id 不一致,已拒绝安装')
    }
    const displayName = String(manifest.name || opts.name || id).trim().slice(0, 60) || id
    const version = String(manifest.version || opts.version || '').trim().slice(0, 40)
    const sidecar = {
      sourceType: 'archive',
      archiveUrl: opts.archiveUrl,
      sha256,
      id,
      name: displayName,
      version,
      lastSync: Date.now(),
    }
    installZipEntries(entries, id, sidecar)
    const total = activeStore.list().memes.length
    const subs = remoteSubs().filter((s) => s && s.id !== id)
    subs.unshift({ id, archiveUrl: opts.archiveUrl, sha256, name: displayName, version, total, lastSync: Date.now() })
    settingsStore.write({ remoteSubs: subs })
    return { id, displayName, version, total, files: entries.size }
  }

  /** 启动异步 ZIP 下载安装任务（带字节进度回报）。 */
  const startArchiveJob = ({ archiveUrl, sha256, requestedId, name, version, mode = 'archive' }) => {
    const jobId = 'ra-' + Date.now().toString(36) + '-' + (++remoteJobSeq)
    const job = {
      id: jobId,
      packId: packSlug(requestedId) || '',
      name: name || '',
      mode,
      total: 0,
      done: 0,
      failed: 0,
      added: 0,
      updated: 0,
      warnings: [],
      errors: [],
      state: 'running',
      message: '开始下载…',
      startedAt: Date.now(),
    }
    remoteJobs.set(jobId, job)
    while (remoteJobs.size > 10) remoteJobs.delete(remoteJobs.keys().next().value)
    ;(async () => {
      try {
        const { buf, sha256: actual } = await downloader.fetchRemoteArchive(archiveUrl, sha256, (got, declared) => {
          job.done = got
          job.total = declared
          job.message = '下载中 ' + fmtBytes(got) + (declared ? ' / ' + fmtBytes(declared) : '')
        })
        job.total = buf.byteLength
        job.done = buf.byteLength
        job.message = '校验通过,正在解包安装…'
        const done = installArchiveBuffer(buf, actual, { archiveUrl, requestedId, name, version })
        job.packId = done.id
        job.name = done.displayName
        job.added = done.total
        job.state = 'done'
        job.message = (mode === 'update' ? '更新完成,已切换到「' : '安装完成,已切换到「') + done.displayName + '」'
      } catch (error) {
        job.state = 'error'
        job.message = error instanceof Error ? error.message : String(error)
        job.errors.push(String(job.message))
      }
    })()
    return job
  }

  /** 归档订阅更新（B6 修复）：优先采用请求或目录新版 `archiveUrl`/`sha256`，走统一异步任务。 */
  const startArchiveUpdateJob = (sub, override = {}) => {
    const catalogEntry = catalogService ? catalogService.getCachedEntry(sub.id) : null
    const catalogNewer = !!(
      catalogEntry && catalogEntry.archiveUrl &&
      (!sub.version || !catalogEntry.version || compareVersions(catalogEntry.version, sub.version) > 0 || catalogEntry.archiveUrl !== sub.archiveUrl)
    )
    const archiveUrl = String(override.archiveUrl || (catalogNewer ? catalogEntry.archiveUrl : sub.archiveUrl) || '').trim()
    let sha256 = String(override.sha256 || '').trim()
    if (!sha256) {
      if (catalogNewer && catalogEntry && catalogEntry.archiveUrl === archiveUrl) {
        sha256 = String(catalogEntry.sha256 || '').trim()
      } else if (archiveUrl === sub.archiveUrl) {
        sha256 = String(sub.sha256 || '').trim()
      }
    }
    return startArchiveJob({
      archiveUrl,
      sha256,
      requestedId: sub.id,
      name: String(override.name || (catalogEntry && catalogEntry.name) || sub.name || sub.id).trim(),
      version: String(override.version || (catalogNewer && catalogEntry ? catalogEntry.version : sub.version) || '').trim(),
      mode: 'archive',
    })
  }

  /** 启动清单订阅下载/增量更新任务（B5 修复：事务批写 + busy_timeout + 结束后 invalidate & refresh）。 */
  const startRemoteJob = (manifest, sourceUrl, mode) => {
    const jobId = 'rj-' + Date.now().toString(36) + '-' + (++remoteJobSeq)
    const job = {
      id: jobId,
      packId: manifest.id,
      name: manifest.name,
      mode,
      total: manifest.items.length,
      done: 0,
      failed: 0,
      added: 0,
      updated: 0,
      warnings: manifest.warnings.slice(0, 20),
      errors: [],
      state: 'running',
      message: '准备中…',
      startedAt: Date.now(),
    }
    remoteJobs.set(jobId, job)
    while (remoteJobs.size > 10) remoteJobs.delete(remoteJobs.keys().next().value)
    ;(async () => {
      const packsDir = resolve(packsDirNow())
      const safeId = packSlug(manifest.id)
      if (!safeId) {
        job.state = 'error'
        job.message = '远程清单缺少有效的 id,已中止(不会动本地图库)'
        return
      }
      manifest.id = safeId
      job.packId = safeId
      const finalDir = resolve(join(packsDir, safeId))
      if (!finalDir.startsWith(packsDir + sep)) {
        job.state = 'error'
        job.message = '图库目录越界,已中止'
        return
      }
      let workDir = finalDir
      let effectiveMode = mode
      if (existsSync(finalDir)) {
        let sidecar = null
        try { sidecar = JSON.parse(readFileSync(join(finalDir, SIDECAR_NAME), 'utf8')) } catch { /* ignore */ }
        if (sidecar && sidecar.manifestUrl === sourceUrl) {
          effectiveMode = 'update'
          job.mode = 'update'
        } else {
          job.state = 'error'
          job.message = '扫描目录下已存在同名图库「' + manifest.id + '」且不是本清单下载的,请先删除或换个 id'
          return
        }
      }
      const prev = {}
      if (effectiveMode === 'update') {
        try {
          const sc = JSON.parse(readFileSync(join(finalDir, SIDECAR_NAME), 'utf8'))
          if (sc && sc.manifestUrl === sourceUrl) for (const it of sc.items || []) prev[it.url] = it
        } catch { /* ignore */ }
      } else {
        workDir = resolve(join(packsDir, manifest.id + '.tmp-' + Math.random().toString(16).slice(2, 8)))
        rmSync(workDir, { recursive: true, force: true })
        mkdirSync(workDir, { recursive: true })
      }
      job.message = (effectiveMode === 'update' ? '更新中 ' : '下载中 ') + '0/' + job.total

      const dbOps = []
      const queue = manifest.items.slice()
      let active = 0
      await new Promise((allDone) => {
        const pump = () => {
          while (active < REMOTE_CONCURRENCY && queue.length) {
            const item = queue.shift()
            active++
            ;(async () => {
              const known = prev[item.url]
              if (known && known.path === item.rel && existsSync(join(workDir, item.rel))) {
                dbOps.push({ type: 'update', item })
                job.updated++
              } else {
                const buf = await downloader.fetchRemoteImage(item.url)
                mkdirSync(join(workDir, 'memes', item.tag), { recursive: true })
                writeFileSync(join(workDir, item.rel), buf)
                let removeOldPath = ''
                if (known && known.path !== item.rel) {
                  try { unlinkSync(join(workDir, known.path)) } catch { /* 已不在 */ }
                  removeOldPath = known.path
                }
                dbOps.push({ type: 'insert', item, removeOldPath })
                job.added++
              }
              job.done++
              prev[item.url] = { url: item.url, path: item.rel }
            })().catch((error) => {
              job.failed++
              if (job.errors.length < 20) {
                job.errors.push(item.url.slice(0, 80) + ' — ' + (error instanceof Error ? error.message : String(error)))
              }
            }).finally(() => {
              active--
              job.message = (effectiveMode === 'update' ? '更新中 ' : '下载中 ') + (job.done + job.failed) + '/' + job.total
              pump()
            })
          }
          if (active === 0) allDone()
        }
        pump()
      })

      commitManifestDbOps(workDir, manifest.id, dbOps)

      writeFileSync(join(workDir, SIDECAR_NAME), JSON.stringify({
        manifestUrl: sourceUrl, id: manifest.id, name: manifest.name, version: manifest.version,
        lastSync: Date.now(), items: Object.values(prev),
      }))
      if (effectiveMode === 'fresh') {
        writeFileSync(join(workDir, 'manifest.json'), JSON.stringify({
          name: manifest.name, description: manifest.description, source: sourceUrl,
        }, null, 2))
        rmSync(finalDir, { recursive: true, force: true })
        renameSync(workDir, finalDir)
      }

      const subs = remoteSubs().filter((s) => s && s.id !== manifest.id)
      subs.unshift({ id: manifest.id, url: sourceUrl, name: manifest.name, version: manifest.version, total: job.total, lastSync: Date.now() })
      settingsStore.write({ remoteSubs: subs })

      if (effectiveMode === 'fresh') {
        const enabledBefore = enabledPackIds(settingsStore.read(), listAllPacks(), activePackId())
        if (registry) registry.invalidate(manifest.id)
        reloadMemeStore(finalDir, manifest.id)
        enablePack(manifest.id, enabledBefore)
        if (registry) registry.invalidate(manifest.id)
        job.message = '完成:下载 ' + job.added + '/' + job.total + ' 张并已切换到「' + manifest.name + '」' +
          (job.failed ? '(失败 ' + job.failed + ' 张,可稍后再点一次更新补齐)' : '')
      } else {
        if (registry) registry.invalidate(manifest.id)
        if (resolve(finalDir) === resolve(activeStore.root) && typeof activeStore.refresh === 'function') {
          activeStore.refresh()
        }
        job.message = '完成:新增 ' + job.added + ' 张,刷新元数据 ' + job.updated + ' 张' + (job.failed ? ',失败 ' + job.failed + ' 张' : '')
      }
      job.state = job.failed ? 'done-with-errors' : 'done'
    })().catch((error) => {
      job.state = 'error'
      job.message = '失败: ' + (error instanceof Error ? error.message : String(error))
    })

    return job
  }

  return {
    getJob: (jobId) => remoteJobs.get(String(jobId || '').trim()) || null,
    findRunningJob,
    jobSnapshot,
    installZipEntries,
    installArchiveBuffer,
    startArchiveJob,
    startArchiveUpdateJob,
    startRemoteJob,
  }
}
