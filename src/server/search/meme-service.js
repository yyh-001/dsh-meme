/**
 * `dshMeme` 只读取图服务（`ctx.provide('dshMeme', ...)`，`contractVersion: 1`）。
 * 保持严格只读、幂等（`recordExposure: false`），与 `test/service.test.mjs` 100% 兼容。
 */
import { moodNames } from './mood.js'

export function createMemeService({ sampler }) {
  const absMemePath = (row) => {
    try { return sampler.resolveStored(row.path) } catch { return '' }
  }

  const pickFailure = (reason) => {
    let tags = []
    let tagStats = []
    try { tags = moodNames() } catch { /* ignore */ }
    try { tagStats = sampler.tagStats() } catch { /* ignore */ }
    return { ok: false, reason, tags, tagStats }
  }

  const service = {
    contractVersion: 1,

    /** 已启用的图库列表（只读元数据）。 */
    packs() {
      try {
        return sampler.enabledPacksMeta()
      } catch {
        return []
      }
    },

    /** 检索：有关键词走跨图库检索；无关键词按情绪抽。返回磁盘绝对路径。 */
    search({ query = '', tag = '', limit = 8, packId = '' } = {}) {
      const n = Math.max(1, Math.min(Number(limit) || 8, 30))
      const q = String(query || '').trim()
      const t = String(tag || '').trim().toLowerCase()
      const opts = { packId, recordExposure: false, useExposure: false }
      const rows = q
        ? sampler.search(q, n, t, opts).memes
        : sampler.sampleMood(t, '', n, opts).memes
      const memes = rows
        .map((row) => ({
          path: absMemePath(row),
          tag: row.tag,
          caption: row.caption || row.file_name || '',
          keywords: row.keywords || '',
          pack: String(row.packId || ''),
          packName: String(row.packName || row.packId || ''),
        }))
        .filter((m) => m.path)
      return { ok: true, query: q, memes }
    },

    /** 挑一张：先按关键词；没命中且给了 tag 则退回该情绪桶；全空或无命中返回 ok:false。 */
    pick({ query = '', tag = '', limit = 8, packId = '' } = {}) {
      const q = String(query || '').trim()
      const t = String(tag || '').trim().toLowerCase()
      if (!q && !t) return pickFailure('没有给关键词(query)或情绪桶(tag)')
      const direct = service.search({ query: q, tag: t, limit, packId })
      if (direct.memes.length > 0) {
        const first = direct.memes[0]
        return {
          ok: true,
          path: first.path,
          tag: first.tag,
          caption: first.caption,
          keywords: first.keywords,
          pack: first.pack,
          packName: first.packName,
        }
      }
      if (q && t) {
        const byTag = service.search({ query: '', tag: t, limit, packId })
        if (byTag.memes.length > 0) {
          const first = byTag.memes[0]
          return {
            ok: true,
            path: first.path,
            tag: first.tag,
            caption: first.caption,
            keywords: first.keywords,
            pack: first.pack,
            packName: first.packName,
          }
        }
      }
      return pickFailure(q ? `没找到「${q}」相关的图` : '没有打开的图库')
    },
  }

  return Object.freeze(service)
}
