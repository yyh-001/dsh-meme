/**
 * 管理 API — 远程市场与订阅任务领域处理器（5 个 op）：
 * `installRemoteArchive`, `subscribeRemote`, `previewManifest`, `remoteJobStatus`, `updateRemotePack`。
 */
import { packSlug } from '../../../shared/format.js'
import { PREVIEW_MAX, jobSnapshot, normalizeRemoteManifest } from '../../remote/job-manager.js'

export function createRemoteHandlers(deps) {
  const { settingsStore, downloader, jobManager } = deps

  const remoteSubs = () => {
    const subs = settingsStore.read().remoteSubs
    return Array.isArray(subs) ? subs : []
  }

  return {
    installRemoteArchive(body) {
      const archiveUrl = String(body.archiveUrl || '').trim()
      const wanted = packSlug(body.packId)
      const running = wanted ? jobManager.findRunningJob(wanted, 'archive') : null
      if (running) {
        return { ok: true, ...jobSnapshot(running), running: true, message: '该图库已在下载中' }
      }
      const job = jobManager.startArchiveJob({
        archiveUrl,
        sha256: body.sha256,
        requestedId: body.packId,
        name: body.name,
        version: body.version,
      })
      return { ok: true, ...jobSnapshot(job) }
    },

    async subscribeRemote(body) {
      const manifestUrl = String(body.manifestUrl || '').trim()
      const rawManifest = await downloader.fetchRemoteJson(manifestUrl)
      const manifest = normalizeRemoteManifest(rawManifest, String(body.packId || '').trim(), manifestUrl)
      const running = jobManager.findRunningJob(manifest.id)
      if (running) {
        return { ok: true, ...jobSnapshot(running), running: true, message: '该图库已在下载中' }
      }
      const job = jobManager.startRemoteJob(manifest, manifestUrl, 'fresh')
      return { ok: true, ...jobSnapshot(job) }
    },

    async previewManifest(body) {
      const manifestUrl = String(body.manifestUrl || '').trim()
      const raw = await downloader.fetchRemoteJson(manifestUrl)
      const manifest = normalizeRemoteManifest(raw, '', manifestUrl)
      return {
        ok: true,
        total: manifest.items.length,
        urls: manifest.items.slice(0, PREVIEW_MAX).map((m) => m.url),
      }
    },

    remoteJobStatus(body) {
      const job = jobManager.getJob(body.jobId)
      if (!job) throw new Error('未知任务: ' + String(body.jobId || ''))
      return { ok: true, ...jobSnapshot(job) }
    },

    async updateRemotePack(body) {
      const id = String(body.id || '').trim()
      const sub = remoteSubs().find((s) => s && s.id === id)
      if (!sub) throw new Error('未找到订阅: ' + id)

      // B6 修复：archive 订阅走统一异步任务并自动参考目录最新 archiveUrl/sha256（不阻塞 HTTP）
      if (sub.archiveUrl) {
        const running = jobManager.findRunningJob(id, 'archive')
        if (running) {
          return { ok: true, ...jobSnapshot(running), running: true, message: '该图库已在更新中' }
        }
        const job = jobManager.startArchiveUpdateJob(sub, {
          archiveUrl: body.archiveUrl,
          sha256: body.sha256,
          version: body.version,
          name: body.name,
        })
        return { ok: true, ...jobSnapshot(job) }
      }

      if (!sub.url) throw new Error('订阅缺少更新地址: ' + id)
      const rawManifest = await downloader.fetchRemoteJson(sub.url)
      const manifest = normalizeRemoteManifest(rawManifest, id, sub.url)
      manifest.id = id
      const running = jobManager.findRunningJob(id)
      if (running) {
        return { ok: true, ...jobSnapshot(running), running: true, message: '该图库已在更新中' }
      }
      const job = jobManager.startRemoteJob(manifest, sub.url, 'update')
      return { ok: true, ...jobSnapshot(job) }
    },
  }
}
