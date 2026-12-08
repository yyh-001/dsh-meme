/**
 * 跨启用图库检索采样器（Multi-Pack Sampler）与 `dshMeme` 只读取图服务。
 *
 * 相比旧版 `index.js` 中的 `sampler`：
 * - 全部经 `PackRegistry` 内存快照读取（0 次额外 SQLite open，消除 `tagStats` O(P²) 与 `packInfoOf` 重复扫盘）；
 * - 支持 `packId` 可选图库范围过滤；
 * - 接入 L1 去噪行 + L2 跨库 IDF/多字段加权/同义词/跨库多样性交错 + L3 曝光公平性 `ExposureTracker`；
 * - 维护 `recentCaptionUrls` LRU 映射（上限 200），供 Web 装饰器在跨库同描述碰撞时精确匹配 `send_meme` 刚挑出的那张图。
 */
import { existsSync } from 'node:fs'
import { isAbsolute, join, resolve, sep } from 'node:path'
import { defaultPacksDir, enabledPackIds } from '../storage/paths.js'
import { fineTagsFor, moodNames, resolveMood } from './mood.js'
import { reciprocalRankFusion } from './embedding.js'
import { ExposureTracker, rankRowsLexical, sampleWithDiversity, searchRows } from './search.js'

/**
 * 创建有界 LRU `caption -> url` 映射表（默认上限 200）。
 * `send_meme` 返回候选时写入，`GET /dsh-memes-api?packId=all` 吐给客户端消除同 caption 跨库碰撞。
 */
export function createRecentCaptionUrls(maxEntries = 200) {
  const cap = Math.max(10, Number(maxEntries) || 200)
  const map = new Map()
  return {
    record(caption, url) {
      const key = String(caption || '').trim()
      const val = String(url || '').trim()
      if (!key || !val) return
      if (map.has(key)) map.delete(key)
      map.set(key, val)
      while (map.size > cap) {
        const oldest = map.keys().next().value
        if (oldest === undefined) break
        map.delete(oldest)
      }
    },
    get(caption) {
      return map.get(String(caption || '').trim()) || ''
    },
    toObject() {
      return Object.fromEntries(map.entries())
    },
    get size() {
      return map.size
    },
    clear() {
      map.clear()
    },
  }
}

/** 克隆行并保留不可枚举的 `_hay`/`_fields`，避免 `searchRows` 重复去噪与分词。 */
function cloneRowWithMeta(row, overrides) {
  const copy = { ...row, ...overrides }
  if (row && row._fields !== undefined) {
    Object.defineProperties(copy, {
      _hay: { value: row._hay, writable: true, configurable: true, enumerable: false },
      _fields: { value: row._fields, writable: true, configurable: true, enumerable: false },
    })
  }
  return copy
}

/** 带曝光公平性与跨库均衡的无放回加权抽样（供 sampleMood 使用）。 */
function weightedSampleMood(rows, n, tracker) {
  if (rows.length === 0 || n <= 0) return []
  const byPack = new Map()
  for (const row of rows) {
    const pk = String(row.packId || '')
    if (!byPack.has(pk)) byPack.set(pk, [])
    byPack.get(pk).push(row)
  }
  const distinctPacks = byPack.size
  const maxPerPack = distinctPacks >= 2 && n >= 2
    ? Math.max(1, Math.ceil(n / Math.min(distinctPacks, 4)))
    : n

  const weights = rows.map((row) => (tracker ? tracker.multiplier(row) : 1))
  const used = new Uint8Array(rows.length)
  const packCounts = new Map()
  const picked = []

  const drawOne = (respectCap) => {
    let total = 0
    for (let i = 0; i < rows.length; i++) {
      if (used[i]) continue
      if (respectCap && distinctPacks >= 2) {
        const pk = String(rows[i].packId || '')
        if ((packCounts.get(pk) || 0) >= maxPerPack) continue
      }
      total += weights[i]
    }
    if (total <= 0) return -1
    let r = Math.random() * total
    let last = -1
    for (let i = 0; i < rows.length; i++) {
      if (used[i]) continue
      if (respectCap && distinctPacks >= 2) {
        const pk = String(rows[i].packId || '')
        if ((packCounts.get(pk) || 0) >= maxPerPack) continue
      }
      last = i
      r -= weights[i]
      if (r <= 0) return i
    }
    return last
  }

  while (picked.length < n) {
    const idx = drawOne(true)
    if (idx < 0) break
    used[idx] = 1
    const pk = String(rows[idx].packId || '')
    packCounts.set(pk, (packCounts.get(pk) || 0) + 1)
    picked.push(rows[idx])
  }
  while (picked.length < n) {
    const idx = drawOne(false)
    if (idx < 0) break
    used[idx] = 1
    picked.push(rows[idx])
  }
  return picked
}

/**
 * 创建跨图库采样器（基于 `PackRegistry` 内存快照，零 O(P²) 与零冗余 SQLite open）。
 *
 * @param {object} deps
 * @param {import('../storage/pack-registry.js').PackRegistry} deps.registry
 * @param {import('../config/settings-store.js').SettingsStore} deps.settingsStore
 * @param {object} deps.activeStore liveStore(MemesStore)
 * @param {() => string} [deps.activePackId]
 * @param {() => string} [deps.packsDirNow]
 * @param {ExposureTracker} [deps.exposureTracker]
 * @param {ReturnType<typeof createRecentCaptionUrls>} [deps.recentCaptionUrls]
 * @param {ReturnType<import('./embedding.js').createEmbeddingManager>} [deps.embeddingManager]
 */
export function createMultiPackSampler({
  registry,
  settingsStore,
  activeStore,
  activePackId: activePackIdFn,
  packsDirNow: packsDirNowFn,
  exposureTracker = new ExposureTracker(),
  recentCaptionUrls = createRecentCaptionUrls(),
  embeddingManager = null,
}) {
  const getPacksDir = () => {
    if (typeof packsDirNowFn === 'function') return packsDirNowFn()
    return settingsStore.read().packsDir || defaultPacksDir()
  }

  const listAllPacksMeta = (includeSize = false) => {
    const s = settingsStore.read()
    return registry.listPacks(getPacksDir(), {
      extraRoot: activeStore ? activeStore.root : null,
      extraId: s.packId || '_custom',
      includeSize,
    })
  }

  const getActivePackId = () => {
    if (typeof activePackIdFn === 'function') return activePackIdFn()
    const s = settingsStore.read()
    const packs = listAllPacksMeta(false)
    return s.packId || (activeStore && (packs.find((p) => resolve(p.path) === resolve(activeStore.root)) || {}).id) || ''
  }

  const getEnabledIds = (packs = null) => {
    const s = settingsStore.read()
    const all = packs || listAllPacksMeta(false)
    const active = s.packId || (activeStore && (all.find((p) => resolve(p.path) === resolve(activeStore.root)) || {}).id) || ''
    return enabledPackIds(s, all, active)
  }

  /** 解析本次检索参与的图库快照列表与合并行（保持 O(P) 单遍扫描）。 */
  const collectTarget = (packIdFilter, overridePackIds = null) => {
    const packs = listAllPacksMeta(false)
    const activeId = getActivePackId()
    const wanted = String(packIdFilter || '').trim()

    let targetPacks
    if (wanted) {
      const hit = packs.find((p) => p.id === wanted)
      if (!hit) return { missingPack: wanted, packs, activeId, snaps: [], rows: [] }
      targetPacks = [hit]
    } else {
      const ids = Array.isArray(overridePackIds)
        ? overridePackIds.map((id) => String(id || '').trim()).filter(Boolean)
        : getEnabledIds(packs)
      const enabledSet = new Set(ids)
      if (enabledSet.size === 0) return { emptyEnabled: true, packs, activeId, snaps: [], rows: [] }
      targetPacks = packs.filter((p) => enabledSet.has(p.id))
      if (targetPacks.length === 0) return { emptyEnabled: true, packs, activeId, snaps: [], rows: [] }
    }

    const snaps = []
    const rows = []
    for (const p of targetPacks) {
      const snap = registry.getSnapshot(p.path, { id: p.id, source: p.source, includeSize: false })
      if (!snap) continue
      snaps.push(snap)
      const isActive = p.id === activeId
      for (const row of snap.rows) {
        rows.push(cloneRowWithMeta(row, {
          path: isActive ? row.path : p.id + '/' + row.path,
          packId: p.id,
          packName: p.name,
        }))
      }
    }
    return { packs, activeId, snaps, rows }
  }

  const sampler = {
    get root() { return activeStore.root },
    exposureTracker,
    recentCaptionUrls,
    list: (...a) => activeStore.list(...a),
    replace: (...a) => activeStore.replace(...a),
    refresh: () => { if (typeof activeStore.refresh === 'function') activeStore.refresh() },

    /** 返回当前启用图库的简要清单，供 `send_meme` 提示多库过滤。 */
    enabledPacksMeta(overridePackIds = null) {
      const packs = listAllPacksMeta(false)
      const ids = Array.isArray(overridePackIds)
        ? overridePackIds.map((id) => String(id || '').trim()).filter(Boolean)
        : getEnabledIds(packs)
      const enabled = new Set(ids)
      return packs
        .filter((p) => enabled.has(p.id))
        .map((p) => ({ id: p.id, name: p.name, count: p.count, path: p.path }))
    },

    sampleMood(tag, query, n = 8, opts = {}) {
      const target = collectTarget(opts && opts.packId, opts && opts.overridePackIds)
      const tags = moodNames()
      if (target.missingPack) {
        return { mood: null, memes: [], tags, reason: '图库不存在: ' + target.missingPack }
      }
      if (target.emptyEnabled) {
        return {
          mood: resolveMood(tag, query),
          memes: [],
          tags,
          reason: '当前没有打开任何图库，去设置页把要用的图库开关打开',
        }
      }

      const knownTags = new Set()
      for (const row of target.rows) {
        if (row && row.tag) knownTags.add(String(row.tag).toLowerCase())
      }
      const mood = resolveMood(tag, query, knownTags)
      if (!mood) return { mood: null, memes: [], tags }

      const fine = fineTagsFor(mood)
      const pool = fine
        ? target.rows.filter((r) => fine.includes(String(r.tag || '').toLowerCase()))
        : target.rows
      const picked = weightedSampleMood(pool, n, opts && opts.useExposure === false ? null : exposureTracker)
      if (exposureTracker && opts && opts.recordExposure !== false && picked.length > 0) {
        exposureTracker.recordShown(picked)
      }
      return { mood, memes: picked, tags }
    },

    search(query, n = 8, tag = null, opts = {}) {
      const target = collectTarget(opts && opts.packId, opts && opts.overridePackIds)
      const tags = moodNames()
      if (target.missingPack) {
        return { query: String(query || '').trim().toLowerCase(), tokens: [], memes: [], tags, reason: '图库不存在: ' + target.missingPack }
      }
      if (target.emptyEnabled) {
        return {
          query: String(query || '').trim().toLowerCase(),
          tokens: [],
          memes: [],
          tags,
          reason: '当前没有打开任何图库，去设置页把要用的图库开关打开',
        }
      }

      const fine = fineTagsFor(tag)
      const scoped = fine
        ? target.rows.filter((r) => fine.includes(String(r.tag || '').toLowerCase()))
        : target.rows
      const corpusStats = registry.getCorpusStats(target.snaps)
      const res = searchRows(scoped, query, n, {
        corpusStats,
        exposureTracker: opts && opts.useExposure === false ? null : exposureTracker,
        recordExposure: opts && opts.recordExposure !== undefined ? opts.recordExposure : true,
        ...opts,
      })
      return { ...res, tags }
    },

    /**
     * 可选 L4 混合检索：
     * - 未配置/关闭 `embeddingManager` 或 `semanticRank` 返回 null/空时，直接委派现有同步 `search()`（零额外开销）；
     * - 开启且有语义命中时，用 `reciprocalRankFusion` 融合 L1–L3 词法候选与 L4 余弦相似度排序，
     *   再依次施加 L3 `ExposureTracker` 曝光公平性与 L2 跨库多样性交错。
     */
    async searchAsync(query, n = 8, tag = null, opts = {}) {
      const q = String(query || '').trim()
      if (
        !q ||
        !embeddingManager ||
        typeof embeddingManager.semanticRank !== 'function' ||
        (typeof embeddingManager.isEnabled === 'function' && !embeddingManager.isEnabled()) ||
        (opts && opts.useEmbedding === false)
      ) {
        return sampler.search(query, n, tag, opts)
      }

      const target = collectTarget(opts && opts.packId, opts && opts.overridePackIds)
      const tags = moodNames()
      if (target.missingPack) {
        return { query: q.toLowerCase(), tokens: [], memes: [], tags, reason: '图库不存在: ' + target.missingPack }
      }
      if (target.emptyEnabled) {
        return {
          query: q.toLowerCase(),
          tokens: [],
          memes: [],
          tags,
          reason: '当前没有打开任何图库，去设置页把要用的图库开关打开',
        }
      }

      const fine = fineTagsFor(tag)
      const scoped = fine
        ? target.rows.filter((r) => fine.includes(String(r.tag || '').toLowerCase()))
        : target.rows
      const corpusStats = registry.getCorpusStats(target.snaps)

      const packsById = new Map()
      for (const snap of target.snaps) {
        if (snap && snap.meta && snap.meta.id && snap.meta.path) {
          packsById.set(snap.meta.id, snap.meta.path)
        }
      }

      let semanticHits = null
      try {
        semanticHits = await embeddingManager.semanticRank(q, scoped, {
          packsById,
          minScore: opts && opts.semanticMinScore,
          topK: Math.max(n * 8, 64),
        })
      } catch {
        semanticHits = null
      }

      const tracker = opts && opts.useExposure === false ? null : exposureTracker
      const recordExposure = opts && opts.recordExposure !== undefined ? opts.recordExposure : true

      // L4 不可用/无缓存向量/无命中：无缝回退纯 L1–L3
      if (!Array.isArray(semanticHits) || semanticHits.length === 0) {
        const res = searchRows(scoped, query, n, {
          corpusStats,
          exposureTracker: tracker,
          recordExposure,
          ...opts,
        })
        return { ...res, tags }
      }

      // L1–L2 纯词法排序（先不乘曝光系数，RRF 融合后再统一施加 L3 曝光与 L2 跨库多样性）
      const lexical = rankRowsLexical(scoped, query, Math.max(n * 4, 32), {
        corpusStats,
        ...opts,
        exposureTracker: null,
        recordExposure: false,
      })

      const fused = reciprocalRankFusion(lexical.pool, semanticHits, {
        k: opts && opts.rrfK !== undefined ? opts.rrfK : 60,
        semanticWeight: opts && opts.semanticWeight !== undefined ? opts.semanticWeight : 1.0,
        lexicalWeight: opts && opts.lexicalWeight !== undefined ? opts.lexicalWeight : 1.0,
      })

      if (fused.length === 0) {
        return { query: lexical.query || q.toLowerCase(), tokens: lexical.tokens, memes: [], tags, hybrid: true }
      }

      if (tracker) {
        for (const hit of fused) {
          hit.score *= tracker.multiplier(hit.row)
        }
        fused.sort((a, b) => b.score - a.score)
      }

      // RRF 分数区间较紧凑，过滤明显低分尾部并使用更锐利的默认采样温度以保持头部精度
      const fusedFloor = fused[0].score * 0.45
      const fusedPool = fused.filter((h) => h.score >= fusedFloor)
      const selected = sampleWithDiversity(fusedPool, n, {
        ...opts,
        temperature: opts && opts.temperature !== undefined ? opts.temperature : 0.06,
      })
      if (tracker && recordExposure && selected.length > 0) {
        tracker.recordShown(selected)
      }

      return {
        query: lexical.query || q.toLowerCase(),
        tokens: lexical.tokens,
        memes: selected,
        tags,
        hybrid: true,
      }
    },

    /** 单遍 O(P) 统计所有启用图库的真实 tag 分布（张数降序，issue #53）。 */
    tagStats(overridePackIds = null) {
      const packs = listAllPacksMeta(false)
      const ids = Array.isArray(overridePackIds)
        ? overridePackIds.map((id) => String(id || '').trim()).filter(Boolean)
        : getEnabledIds(packs)
      const enabled = new Set(ids)
      const counts = new Map()
      for (const p of packs) {
        if (!enabled.has(p.id)) continue
        const snap = registry.getSnapshot(p.path, { id: p.id, source: p.source, includeSize: false })
        if (!snap) continue
        for (const m of snap.rows) {
          counts.set(m.tag, (counts.get(m.tag) || 0) + 1)
        }
      }
      return [...counts.entries()]
        .map(([tag, count]) => ({ tag, count }))
        .sort((a, b) => b.count - a.count)
    },

    /** 解析绝对路径、`<packId>/<rel>` 或当前激活库相对路径为磁盘绝对路径（防逃逸）。 */
    resolveStored(stored) {
      const raw = String(stored || '')
      const packs = listAllPacksMeta(false)
      if (isAbsolute(raw)) {
        const abs = resolve(raw)
        for (const p of packs) {
          const root = resolve(p.path)
          if (abs === root || abs.startsWith(root + sep)) {
            if (!existsSync(abs)) throw new Error('文件不存在: ' + raw)
            return abs
          }
        }
        return activeStore.resolveStored(raw)
      }
      const slash = raw.indexOf('/')
      const first = slash > 0 ? raw.slice(0, slash) : ''
      if (first) {
        const hit = packs.find((p) => p.id === first)
        if (hit) {
          const root = resolve(hit.path)
          const target = resolve(join(root, raw.slice(slash + 1)))
          if (target !== root && !target.startsWith(root + sep)) {
            throw new Error('路径超出表情包目录')
          }
          if (!existsSync(target)) throw new Error('文件不存在: ' + raw)
          return target
        }
      }
      return activeStore.resolveStored(raw)
    },
  }

  return sampler
}

import { createMemeService } from './meme-service.js'
export { createMemeService }
