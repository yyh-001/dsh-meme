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

    /**
     * 将 `[表情: 描述]` 标记或纯描述解析为绝对磁盘路径（只读，供 QQBot 出站扩展等图文合流改写使用，issue #86）。
     * 优先在已启用图库中做精确描述匹配，未精确命中时按归一化文本与检索兜底。
     */
    resolveCaption(captionOrMarker, { packId = '' } = {}) {
      const raw = String(captionOrMarker || '').trim()
      if (!raw) return pickFailure('缺少表情描述')
      const markerMatch = /^\[表情\s*[:：]\s*(.+?)\s*\]$/.exec(raw)
      const target = (markerMatch ? markerMatch[1] : raw).trim()
      if (!target) return pickFailure('缺少表情描述')
      const norm = (s) => String(s || '').trim().toLowerCase().replace(/[\s,，。！？、;；:：()（）“”"'【】\[\]]+/g, '')
      const targetNorm = norm(target)
      const found = service.search({ query: target, limit: 12, packId })
      if (found.memes.length > 0) {
        const exact = found.memes.find((m) => String(m.caption || '').trim() === target)
          || found.memes.find((m) => norm(m.caption) === targetNorm)
          || found.memes[0]
        return {
          ok: true,
          path: exact.path,
          tag: exact.tag,
          caption: exact.caption,
          keywords: exact.keywords,
          pack: exact.pack,
          packName: exact.packName,
        }
      }
      return pickFailure(`没找到描述为「${target}」的图`)
    },
  }

  return Object.freeze(service)
}
