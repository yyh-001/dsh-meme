/**
 * L1 关键词去噪：全库高频词清洗（向后兼容 issue #30）+ 同 (pack, tag) 组内模板噪音清洗。
 *
 * 真实数据诊断：EmoteLab 等批量导入图库会给同 tag 下的每一张图打上相同的模板词
 * （如 daily 组 67/67 张全带「摸鱼 吃饭 喝水 围观」），因为单 tag 占比不到全库 50%，
 * 旧版全库 50% 清洗漏掉了这些噪音。`pruneIntraTagKeywords` 针对每个 (pack, tag) 分组
 * 识别 ≥70% 的模板词，并在该词未出现在条目自身 caption/file_name 中时剥离。
 */

/** keywords 的分词（保留原大小写，便于落盘写回；同时兼容数组输入）。 */
export function keywordWords(input) {
  if (Array.isArray(input)) {
    return input.flatMap((item) => String(item || '').split(/[\s,，、;；/|]+/)).filter(Boolean)
  }
  return String(input || '').split(/[\s,，、;；/|]+/).filter(Boolean)
}

/**
 * 全库高频关键词清洗（与旧版 memes.js 完全向后兼容）。
 * 出现在 ≥threshold（默认 50%）条目里的词对检索零信息量，仅在 total >= minRows 时执行。
 *
 * @param {Array<{keywords?: string | string[]}>} rows
 * @param {{threshold?: number, minRows?: number}} [opts]
 * @returns {{total: number, drop: string[], cleaned: (string|null)[]}}
 */
export function pruneCommonKeywords(rows, { threshold = 0.5, minRows = 8 } = {}) {
  const list = Array.isArray(rows) ? rows : []
  const total = list.length
  const none = list.map(() => null)
  if (total < minRows) return { total, drop: [], cleaned: none }
  const words = list.map((row) => keywordWords(row && row.keywords))
  const counts = new Map()
  for (const toks of words) {
    for (const w of new Set(toks.map((t) => t.toLowerCase()))) {
      counts.set(w, (counts.get(w) || 0) + 1)
    }
  }
  const floor = Math.max(2, Math.ceil(total * threshold))
  const drop = [...counts].filter(([, n]) => n >= floor).map(([w]) => w)
  if (drop.length === 0) return { total, drop: [], cleaned: none }
  const dropSet = new Set(drop)
  return {
    total,
    drop,
    cleaned: words.map((toks) => {
      const keep = toks.filter((w) => !dropSet.has(w.toLowerCase()))
      return keep.length === toks.length ? null : keep.join(' ')
    }),
  }
}

/**
 * 同 (pack, tag) 分组内模板关键词去噪（L1 核心）。
 * 某关键词在同一 (pack, tag) 分组（组大小 >= minGroupRows）内出现在 >= threshold（默认 70%）
 * 的条目里，且该词未出现在当前条目的 caption 或 file_name 中时，判定为模板噪音并剥离。
 * 若该词确实出现在 caption 或 file_name 中，则予以保留，不误伤真正匹配的条目。
 *
 * @param {Array<{packId?: string, pack?: string, tag?: string, caption?: string, file_name?: string, keywords?: string | string[]}>} rows
 * @param {{threshold?: number, minGroupRows?: number}} [opts]
 * @returns {{
 *   total: number,
 *   dropByGroup: Record<string, string[]>,
 *   dropped: string[],
 *   cleaned: (string | null)[],
 *   denoised: string[]
 * }}
 */
export function pruneIntraTagKeywords(rows, { threshold = 0.7, minGroupRows = 5 } = {}) {
  const list = Array.isArray(rows) ? rows : []
  const total = list.length
  const wordsByRow = list.map((row) => keywordWords(row && row.keywords))
  const groups = new Map()

  for (let i = 0; i < total; i++) {
    const row = list[i] || {}
    const packKey = String(row.packId || row.pack || '_default').trim().toLowerCase()
    const tagKey = String(row.tag || '').trim().toLowerCase()
    const groupKey = packKey + '|' + tagKey
    let bucket = groups.get(groupKey)
    if (!bucket) {
      bucket = []
      groups.set(groupKey, bucket)
    }
    bucket.push(i)
  }

  const dropByGroup = {}
  const groupDropSets = new Map()
  const droppedAll = new Set()

  for (const [groupKey, indices] of groups) {
    if (indices.length < minGroupRows) continue
    const counts = new Map()
    for (const idx of indices) {
      for (const w of new Set(wordsByRow[idx].map((t) => t.toLowerCase()))) {
        counts.set(w, (counts.get(w) || 0) + 1)
      }
    }
    const floor = Math.max(2, Math.ceil(indices.length * threshold))
    const drops = []
    for (const [w, n] of counts) {
      if (n >= floor) {
        drops.push(w)
        droppedAll.add(w)
      }
    }
    if (drops.length > 0) {
      drops.sort()
      dropByGroup[groupKey] = drops
      groupDropSets.set(groupKey, new Set(drops))
    }
  }

  const cleaned = new Array(total).fill(null)
  const denoised = new Array(total)

  for (let i = 0; i < total; i++) {
    const row = list[i] || {}
    const toks = wordsByRow[i]
    const packKey = String(row.packId || row.pack || '_default').trim().toLowerCase()
    const tagKey = String(row.tag || '').trim().toLowerCase()
    const dropSet = groupDropSets.get(packKey + '|' + tagKey)
    if (!dropSet) {
      denoised[i] = toks.join(' ')
      continue
    }
    const evidence = (String(row.caption || '') + ' ' + String(row.file_name || '')).toLowerCase()
    const keep = toks.filter((w) => {
      const wl = w.toLowerCase()
      if (!dropSet.has(wl)) return true
      // caption 或文件名明确印证该词 → 保留真特征，不误删
      return evidence.includes(wl)
    })
    const joined = keep.join(' ')
    denoised[i] = joined
    if (keep.length !== toks.length) cleaned[i] = joined
  }

  return {
    total,
    dropByGroup,
    dropped: [...droppedAll].sort(),
    cleaned,
    denoised,
  }
}

/**
 * 运行时组合去噪（供 PackRegistry 快照与跨库检索共用）：
 * 同时剥离包级高频模板词（≥50%，≥8 条）和同 (pack, tag) 组内模板词（≥70%，≥5 条），
 * 且始终保留在条目 caption / file_name 中有印证的词，不修改原始 row.keywords。
 *
 * @param {Array<object>} rows
 * @param {{packThreshold?: number, minPackRows?: number, intraThreshold?: number, minGroupRows?: number}} [opts]
 * @returns {{denoised: string[], packDropByPack: Record<string, string[]>, intraDropByGroup: Record<string, string[]>}}
 */
export function denoiseRowsKeywords(rows, {
  packThreshold = 0.5,
  minPackRows = 8,
  intraThreshold = 0.7,
  minGroupRows = 5,
} = {}) {
  const list = Array.isArray(rows) ? rows : []
  const total = list.length
  const wordsByRow = list.map((row) => keywordWords(row && row.keywords))

  // 1) 按 pack 分组算包级模板词（避免跨多个大/小包混算稀释掉某包独有角色标签）
  const byPack = new Map()
  for (let i = 0; i < total; i++) {
    const row = list[i] || {}
    const packKey = String(row.packId || row.pack || '_default').trim().toLowerCase()
    let bucket = byPack.get(packKey)
    if (!bucket) {
      bucket = []
      byPack.set(packKey, bucket)
    }
    bucket.push(i)
  }

  const packDropByPack = {}
  const packDropSets = new Map()
  for (const [packKey, indices] of byPack) {
    if (indices.length < minPackRows) continue
    const counts = new Map()
    for (const idx of indices) {
      for (const w of new Set(wordsByRow[idx].map((t) => t.toLowerCase()))) {
        counts.set(w, (counts.get(w) || 0) + 1)
      }
    }
    const floor = Math.max(2, Math.ceil(indices.length * packThreshold))
    const drops = []
    for (const [w, n] of counts) {
      if (n >= floor) drops.push(w)
    }
    if (drops.length > 0) {
      drops.sort()
      packDropByPack[packKey] = drops
      packDropSets.set(packKey, new Set(drops))
    }
  }

  // 2) 按 (pack, tag) 组内去噪
  const intra = pruneIntraTagKeywords(list, { threshold: intraThreshold, minGroupRows })

  // 3) 合并两层去噪，同样尊重 caption/file_name 印证
  const denoised = new Array(total)
  for (let i = 0; i < total; i++) {
    const row = list[i] || {}
    const packKey = String(row.packId || row.pack || '_default').trim().toLowerCase()
    const tagKey = String(row.tag || '').trim().toLowerCase()
    const pDrop = packDropSets.get(packKey)
    const gDrop = intra.dropByGroup[packKey + '|' + tagKey] ? new Set(intra.dropByGroup[packKey + '|' + tagKey]) : null
    if (!pDrop && !gDrop) {
      denoised[i] = wordsByRow[i].join(' ')
      continue
    }
    const evidence = (String(row.caption || '') + ' ' + String(row.file_name || '')).toLowerCase()
    const keep = wordsByRow[i].filter((w) => {
      const wl = w.toLowerCase()
      const isNoise = (pDrop && pDrop.has(wl)) || (gDrop && gDrop.has(wl))
      if (!isNoise) return true
      return evidence.includes(wl)
    })
    denoised[i] = keep.join(' ')
  }

  return {
    denoised,
    packDropByPack,
    intraDropByGroup: intra.dropByGroup,
  }
}
