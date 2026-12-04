/**
 * 聊天气泡 `[表情: 描述]` 的多级索引与描述匹配（issue #8 / #39 / #52 + 近期选择消歧）。
 */

// 模型常把 “” 抄成 ""；匹配时折叠引号和空白。
export const foldCaption = (s) => String(s || '').trim()
  .replace(/[\u201c\u201d\u2018\u2019\u300c\u300d\u300e\u300f«»]/g, '"')
  .replace(/\s+/g, ' ')

export const looseCaption = (s) => foldCaption(s).replace(/["'\s]/g, '')

// 描述里按中英文标点切词，长词优先（两字以下太泛，不参与匹配）。
export const splitDescTokens = (s) => foldCaption(s)
  .split(/[\s,.!?;:、，。！？；：""''()（）\[\]【】《》…·～~\-]+/)
  .map((t) => t.replace(/["']/g, ''))
  .filter((t) => t.length >= 2)
  .sort((a, b) => b.length - a.length)

// 索引 key 入表（原文/折叠/紧凑三形态）。同层同 key 不隐式覆盖：先注册者优先（issue #52）。
const addIndexKey = (map, key, url) => {
  const raw = String(key || '').trim()
  if (!raw) return
  for (const form of new Set([raw, foldCaption(raw), looseCaption(raw)])) {
    if (form && !map.has(form)) map.set(form, url)
  }
}

/**
 * 双层精确索引（issue #52）：caption 层（caption/文件名/超长截断）与 keyword 层（keywords 逐词 + 整串）。
 */
export function buildMemeIndex(rows, toUrl) {
  const captions = new Map()
  const keywords = new Map()
  for (const row of rows || []) {
    const url = toUrl(row)
    addIndexKey(captions, row.caption, url)
    addIndexKey(captions, row.file_name, url)
    addIndexKey(captions, String(row.caption || '').slice(0, 80), url)
    addIndexKey(captions, String(row.caption || '').slice(0, 100), url)
    const kw = String(row.keywords || '')
    addIndexKey(keywords, kw, url)
    for (const word of kw.split(/\s+/)) addIndexKey(keywords, word, url)
  }
  return { caption: captions, keyword: keywords }
}

/**
 * 分词兜底 haystack：预计算折叠/紧凑形态 + `tokens` + `looseTokens`（避免在 matchDesc 嵌套循环中反复正则替换）。
 */
export function buildMemeSearch(rows, toUrl) {
  return (rows || []).map((row) => {
    const hay = []
    const parts = []
    for (const s of [row.caption, row.keywords, row.file_name]) {
      const f = foldCaption(s)
      if (!f) continue
      const l = looseCaption(s)
      hay.push(f, ...(l && l !== f ? [l] : []))
      parts.push(s)
    }
    const tokens = [...new Set(splitDescTokens(parts.join(' ')))]
    const looseTokens = [...new Set(tokens.map(looseCaption).filter(Boolean))]
    return { hay, tokens, looseTokens, url: toUrl(row) }
  })
}

function lookupRecentUrl(recentCaptionUrls, forms) {
  if (!recentCaptionUrls) return null
  const isMap = typeof recentCaptionUrls.get === 'function'
  const now = Date.now()
  for (const form of forms) {
    if (!form) continue
    const entry = isMap ? recentCaptionUrls.get(form) : recentCaptionUrls[form]
    if (!entry) continue
    if (typeof entry === 'string') return entry
    if (typeof entry === 'object' && entry.url) {
      if (entry.expiresAt && entry.expiresAt < now) {
        if (isMap && typeof recentCaptionUrls.delete === 'function') recentCaptionUrls.delete(form)
        continue
      }
      return entry.url
    }
  }
  return null
}

/**
 * 组合匹配：近期选中消歧（recentCaptionUrls）→ caption 精确 → keyword 精确 → 分词双向包含兜底。
 * index 兼容单层 Map 或 { caption, keyword } 双层 Map。
 */
export function matchDesc(desc, index, search, recentCaptionUrls) {
  const captionIndex = index && typeof index.get === 'function'
    ? index
    : (index && index.caption && typeof index.caption.get === 'function' ? index.caption : null)
  const keywordIndex = index && index.keyword && typeof index.keyword.get === 'function' ? index.keyword : null
  const raw = String(desc || '').trim()
  const forms = [raw, foldCaption(raw), looseCaption(raw)]

  const recentHit = lookupRecentUrl(recentCaptionUrls, forms)
  if (recentHit) return recentHit

  for (const map of [captionIndex, keywordIndex]) {
    if (!map) continue
    for (const form of forms) {
      const exact = map.get(form)
      if (exact) return exact
    }
  }

  const needles = [...new Set(splitDescTokens(desc).map(looseCaption).filter(Boolean))]
  let best = null
  let bestLength = 0
  let bestCount = 0
  for (const row of search || []) {
    let longest = 0
    let count = 0
    const rowLooseTokens = Array.isArray(row.looseTokens)
      ? row.looseTokens
      : (row.tokens || []).map(looseCaption).filter(Boolean)
    for (const needle of needles) {
      let length = row.hay.some((hay) => hay.includes(needle)) ? needle.length : 0
      for (const t of rowLooseTokens) {
        if (t && (needle.includes(t) || t.includes(needle))) {
          length = Math.max(length, Math.min(needle.length, t.length))
        }
      }
      if (length) {
        longest = Math.max(longest, length)
        count++
      }
    }
    if (longest > bestLength || (longest === bestLength && count > bestCount)) {
      best = row.url
      bestLength = longest
      bestCount = count
    }
  }
  return best
}
