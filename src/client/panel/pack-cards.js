/**
 * 图库卡片数据派生（已安装图库 / 发现页目录）与 ZIP 导出辅助。
 */
import { fmtBytes, fmtCount, compareVersions } from '../../shared/format.js'
import { absAppPath } from '../app-base.js'

export function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || '').split(',')[1] || '')
    reader.onerror = () => reject(new Error('读取文件失败'))
    reader.readAsDataURL(file)
  })
}

export async function downloadPackZip(id) {
  const response = await fetch(absAppPath('/dsh-memes-export?packId=' + encodeURIComponent(id)))
  if (!response.ok) throw new Error((await response.text()) || '导出失败')
  const blob = await response.blob()
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = 'dsh-meme-' + id + '.zip'
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60000)
}

export function buildPackCards({ packs, remoteDir, remoteSubs, remoteQuery, jobFor, onTogglePack }) {
  const mkQuery = String(remoteQuery || '').trim().toLowerCase()
  const mkMatch = (hay) => !mkQuery || mkQuery.split(/\s+/).filter(Boolean).every((t) => hay.includes(t))

  const localPackCards = packs.map((p) => {
    const entry = (remoteDir || []).find((e) => e.id === p.id) || null
    const sub = remoteSubs.find((s) => s.id === p.id) || null
    const isBundled = p.source === 'bundled'
    const isUserPack = p.source === 'user'
    const count = p.count || 0
    const installed = String((sub && sub.version) || p.version || '').trim()
    const hasUpdate = !!(entry && entry.version && installed && compareVersions(entry.version, installed) > 0)
    return {
      key: 'pack-' + p.id, packId: p.id,
      name: p.name || p.id, desc: '',
      cover: p.cover || null,
      meta: [
        isBundled ? '内置' : (isUserPack ? '导入' : '自定义'),
        installed ? 'v' + installed.replace(/^v/i, '') : '',
        count ? count + ' 张' : '',
        p.size ? fmtBytes(p.size) : '',
        hasUpdate ? '可更新到 v' + String(entry.version).replace(/^v/i, '') : '',
      ].filter(Boolean).join(' · '),
      tags: (entry && (entry.keywords || entry.tags)) || [],
      entry, sub,
      installed: true, job: null,
      downloaded: true,
      hasUpdate,
      builtin: isBundled,
      enabled: p.enabled === true,
      onToggle: (next) => onTogglePack(p.id, next),
      pack: p,
    }
  })

  const discoverCards = []
  for (const entry of (remoteDir || [])) {
    const pid = entry.id || ''
    const sub = remoteSubs.find((s) => s.id === pid)
      || remoteSubs.find((s) => s.url && s.url === entry.manifestUrl)
      || remoteSubs.find((s) => s.archiveUrl && s.archiveUrl === entry.archiveUrl)
      || null
    const keywords = Array.isArray(entry.keywords) ? entry.keywords : (Array.isArray(entry.tags) ? entry.tags : [])
    const author = entry.author || entry.maintainer || ''
    const hay = ((entry.name || '') + ' ' + author + ' ' + (entry.description || '') + ' ' + keywords.join(' ') + ' ' + pid).toLowerCase()
    if (!mkMatch(hay)) continue
    const local = pid ? packs.find((p) => p.id === pid) : null
    const downloaded = !!(pid && local)
    discoverCards.push({
      key: 'dir-' + (pid || entry.manifestUrl || entry.archiveUrl), packId: pid,
      name: entry.name || pid, desc: entry.description || '',
      cover: (downloaded && local.cover) ? local.cover : (entry.preview || (entry.previews || [])[0] || null),
      meta: [
        author,
        entry.version ? 'v' + String(entry.version).replace(/^v/i, '') : '',
        entry.count ? entry.count + ' 张' : '',
        entry.downloads ? '↓ ' + fmtCount(entry.downloads) : '',
      ].filter(Boolean).join(' · '),
      tags: keywords, entry, sub,
      installed: !!sub || downloaded,
      job: jobFor(pid),
      downloaded,
      downloads: Number(entry.downloads) || 0,
    })
  }
  discoverCards.sort((a, b) => (b.downloads || 0) - (a.downloads || 0))

  const libraryCards = []
  for (const c of localPackCards) {
    const hay = ((c.name || '') + ' ' + c.packId + ' ' + (c.tags || []).join(' ') + ' ' + c.meta).toLowerCase()
    if (mkMatch(hay)) libraryCards.push(c)
  }
  const seen = new Set(libraryCards.map((c) => c.packId))
  for (const s of remoteSubs) {
    if (seen.has(s.id)) continue
    const hay = ((s.name || '') + ' ' + s.id + ' ' + (s.url || s.archiveUrl || '')).toLowerCase()
    if (!mkMatch(hay)) continue
    libraryCards.push({
      key: 'sub-' + s.id, packId: s.id,
      name: s.name || s.id, desc: s.url || s.archiveUrl, cover: null,
      meta: ['未下载', s.version, s.total ? s.total + ' 张' : ''].filter(Boolean).join(' · '),
      tags: [], entry: null, sub: s,
      installed: true, job: jobFor(s.id),
      downloaded: false,
    })
  }

  return { mkQuery, discoverCards, libraryCards }
}
