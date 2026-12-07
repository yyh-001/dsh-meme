/**
 * 升级版 L1 + L2 + L3 表情包检索引擎。
 *
 * - L1 噪音抑制：使用去噪后的 keywords（剔除全库与同 (pack, tag) 组内模板词，保留有 caption/file_name 印证的词）；
 * - L2 多字段加权 + IDF + 同义词桥接 + 逐词 2-gram 软回退 + 软 Top-K 温度采样 + 跨库多样性交错；
 * - L3 曝光公平性：可选 ExposureTracker 对近期已展示/已发图衰减 (×0.4)，冷启动 0 曝光图温和加权 (×1.15)。
 *
 * 与旧版 `keywordTokens(query)` 和 `searchRows(rows, query, limit)` 100% 向后兼容。
 */
import { denoiseRowsKeywords, keywordWords } from './denoise.js'
import { expandSynonyms } from './synonyms.js'

export const FIELD_WEIGHTS = Object.freeze({
  caption: 3.0,
  ocrText: 2.6,
  fileName: 2.5,
  useWhen: 2.2,
  keywords: 1.5,
  tag: 0.8,
})

export const SYNONYM_WEIGHT = 0.55
export const BIGRAM_WEIGHT = 0.35

const PURE_ASCII_WORD_RE = /^[a-z0-9]+$/
const PURE_DIGITS_RE = /^\d+$/
const SHORT_NUMBER_TOKEN_RE = /^\d{1,2}$/
const IMAGE_EXT_RE = /\.(?:jpe?g|png|gif|webp|bmp|avif|svg)$/i
const HEX_HASH_RE = /^[0-9a-f]{8,}$/
const GENERIC_UPLOAD_NUM_RE = /^(?:img|image|pic|photo|tmp|temp|file|sticker|meme|emote|qq|wx|wechat|screenshot|unnamed)\d+$/

function isAsciiAlnumCode(code) {
  return (code >= 48 && code <= 57) || (code >= 97 && code <= 122)
}

/**
 * 清洗文件名用于检索（issue #84）：
 * 剥离扩展名，剔除时间戳（如 `1795444058263_667`）、纯数字编号、长十六进制哈希与无意义上传前缀，
 * 保留有语义的中英文词段（如 `cat-fury.jpg` → `cat fury`、`nebula.png` → `nebula`）。
 */
export function cleanFileNameForSearch(fileName) {
  const stem = String(fileName || '').trim().toLowerCase().replace(IMAGE_EXT_RE, '')
  if (!stem) return ''
  const rawParts = stem.split(/[\s._\-()[\]+]+/).filter(Boolean)
  const kept = []
  for (const part of rawParts) {
    if (PURE_DIGITS_RE.test(part)) continue
    if (HEX_HASH_RE.test(part)) continue
    if (GENERIC_UPLOAD_NUM_RE.test(part)) continue
    const cleaned = part.replace(/\d{3,}/g, ' ').trim()
    if (!cleaned) continue
    for (const sub of cleaned.split(/\s+/)) {
      if (!sub || PURE_DIGITS_RE.test(sub)) continue
      if (sub.length === 1 && /^[a-z]$/.test(sub)) continue
      kept.push(sub)
    }
  }
  return kept.join(' ')
}

/**
 * 字段匹配（issue #84）：
 * 纯 ASCII 字母/数字词元（如 `ai`、`37`、`cat`、`666`）强制要求 ASCII 词边界，
 * 避免 `ai` 误中 `daily`/`maid`/`wait`、`37` 误中 `5837`；中文与混合词元保持子串匹配。
 */
export function fieldContains(text, term) {
  if (!text || !term) return false
  if (!PURE_ASCII_WORD_RE.test(term)) return text.includes(term)
  let from = 0
  const len = term.length
  while (from <= text.length - len) {
    const idx = text.indexOf(term, from)
    if (idx < 0) return false
    const beforeOk = idx === 0 || !isAsciiAlnumCode(text.charCodeAt(idx - 1))
    const afterOk = idx + len >= text.length || !isAsciiAlnumCode(text.charCodeAt(idx + len))
    if (beforeOk && afterOk) return true
    from = idx + 1
  }
  return false
}

/** 关键词分词：空格/逗号/顿号/斜杠分隔，小写去重。 */
export function keywordTokens(query) {
  const raw = String(query || '').trim().toLowerCase()
  if (!raw) return []
  return [...new Set(raw.split(/[\s,，、;；/|]+/).filter(Boolean))]
}

/** 2-gram 中文拆词（用于 ≥3 字中文词的软匹配）。 */
export function biGrams(tokens) {
  const out = []
  const list = Array.isArray(tokens) ? tokens : [tokens]
  for (const t of list) {
    const s = String(t || '')
    if (s.length < 3 || !/[\u4e00-\u9fff]/.test(s)) continue
    for (let i = 0; i + 2 <= s.length; i++) out.push(s.slice(i, i + 2))
  }
  return [...new Set(out)]
}

/** 从一段文本里提取中文 2-gram 集合（用于跨库 CorpusStats 预计算）。 */
function extractChineseBigrams(text, targetSet) {
  const s = String(text || '')
  for (let i = 0; i + 1 < s.length; i++) {
    const c1 = s.charCodeAt(i)
    const c2 = s.charCodeAt(i + 1)
    if (c1 >= 0x4e00 && c1 <= 0x9fff && c2 >= 0x4e00 && c2 <= 0x9fff) {
      targetSet.add(s.slice(i, i + 2))
    }
  }
}

/** 构建单行预计算检索字段（支持 v2 的 `use_when` 与 `ocr_text`，v1 空字段零开销兼容）。 */
export function buildRowFields(row, denoisedKeywords) {
  const tag = String((row && row.tag) || '').toLowerCase()
  const caption = String((row && row.caption) || '').toLowerCase()
  const fileName = String((row && row.file_name) || '').toLowerCase()
  const fileNameClean = cleanFileNameForSearch(fileName)
  const useWhen = String((row && row.use_when) || '').toLowerCase()
  const ocrText = String((row && row.ocr_text) || '').toLowerCase()
  const rawKeywords = Array.isArray(row && row.keywords)
    ? row.keywords.join(' ')
    : String((row && row.keywords) || '')
  const keywords = rawKeywords.toLowerCase()
  const effectiveKeywords = (denoisedKeywords !== undefined ? String(denoisedKeywords || '') : rawKeywords).toLowerCase()
  const kwList = keywordWords(effectiveKeywords)
  const keywordTokenSet = new Set(kwList)
  const extraHay = (useWhen ? ' ' + useWhen : '') + (ocrText ? ' ' + ocrText : '')
  const hay = (tag + ' ' + caption + ' ' + keywords + ' ' + fileNameClean + extraHay).trim()
  return {
    tag,
    caption,
    fileName,
    fileNameClean,
    useWhen,
    ocrText,
    keywords,
    denoisedKeywords: effectiveKeywords,
    keywordTokens: kwList,
    keywordTokenSet,
    denoised: denoisedKeywords !== undefined,
    hay,
  }
}

/**
 * 为行对象挂载不可枚举的 `_hay` 与 `_fields` 缓存（避免污染 JSON.stringify / deepEqual）。
 */
export function prepareSearchRow(row, denoisedKeywords) {
  if (!row || typeof row !== 'object') return row
  const fields = buildRowFields(row, denoisedKeywords)
  Object.defineProperties(row, {
    _hay: { value: fields.hay, writable: true, configurable: true, enumerable: false },
    _fields: { value: fields, writable: true, configurable: true, enumerable: false },
  })
  return row
}

/**
 * 跨库 DF / IDF 语料统计（可由 PackRegistry 预计算并缓存）。
 * @param {Array<object>} rows
 */
export function buildCorpusStats(rows) {
  const list = Array.isArray(rows) ? rows : []
  const totalDocs = list.length
  const tokenDf = new Map()
  const bigramDf = new Map()

  for (const row of list) {
    const f = (row && row._fields) || buildRowFields(row)
    const seenTokens = new Set()
    const seenBigrams = new Set()

    for (const kw of f.keywordTokens) seenTokens.add(kw)
    if (f.tag) seenTokens.add(f.tag)
    for (const part of f.caption.split(/[\s,，。！？、;；:：()（）“”"'【】\[\]\-_/]+/)) {
      if (part) seenTokens.add(part)
    }
    if (f.useWhen) {
      for (const part of f.useWhen.split(/[\s,，。！？、;；:：()（）“”"'【】\[\]\-_/]+/)) {
        if (part) seenTokens.add(part)
      }
      extractChineseBigrams(f.useWhen, seenBigrams)
    }
    if (f.ocrText) {
      for (const part of f.ocrText.split(/[\s,，。！？、;；:：()（）“”"'【】\[\]\-_/]+/)) {
        if (part) seenTokens.add(part)
      }
      extractChineseBigrams(f.ocrText, seenBigrams)
    }
    extractChineseBigrams(f.caption, seenBigrams)
    extractChineseBigrams(f.fileName, seenBigrams)
    extractChineseBigrams(f.denoisedKeywords, seenBigrams)

    for (const tok of seenTokens) tokenDf.set(tok, (tokenDf.get(tok) || 0) + 1)
    for (const bg of seenBigrams) bigramDf.set(bg, (bigramDf.get(bg) || 0) + 1)
  }

  return {
    totalDocs,
    tokenDf,
    bigramDf,
    getDf(term) {
      const t = String(term || '').toLowerCase()
      if (!t) return 0
      const exact = tokenDf.get(t) || 0
      if (t.length === 2 && /[\u4e00-\u9fff]{2}/.test(t)) {
        return Math.max(exact, bigramDf.get(t) || 0)
      }
      if (exact > 0) return exact
      if (t.length >= 3 && /[\u4e00-\u9fff]/.test(t)) {
        const grams = biGrams([t])
        if (grams.length > 0) {
          let minDf = Infinity
          for (const g of grams) {
            const d = bigramDf.get(g) || 0
            if (d < minDf) minDf = d
          }
          if (Number.isFinite(minDf)) return minDf
        }
      }
      return 0
    },
    idf(term, localDf = 0) {
      const df = Math.max(localDf, this.getDf(term))
      return Math.log(1 + Math.max(1, totalDocs) / (df + 1))
    },
  }
}

function exposureKeyOf(rowOrKey) {
  if (typeof rowOrKey === 'string') return rowOrKey
  if (!rowOrKey || typeof rowOrKey !== 'object') return ''
  if (rowOrKey.id) return String(rowOrKey.id)
  const pack = String(rowOrKey.packId || rowOrKey.pack || '')
  const path = String(rowOrKey.path || '')
  if (!path) return ''
  return pack && !path.startsWith(pack + '/') ? pack + '/' + path : path
}

/**
 * L3 曝光追踪器：
 * - 近期已展示/已发送过的条目施加 `recentDecay`（默认 0.4）衰减，防止复读同一张图；
 * - 从未曝光过的冷启动条目给予 `coldBoost`（默认 1.15）温和加权，提高冷门好图浮出机会。
 */
export class ExposureTracker {
  constructor({
    windowSize = 24,
    recentTtlMs = 30 * 60 * 1000,
    recentDecay = 0.4,
    coldBoost = 1.15,
    maxTracked = 5000,
    now = () => Date.now(),
  } = {}) {
    this.windowSize = Math.max(1, Number(windowSize) || 24)
    this.recentTtlMs = Math.max(0, Number(recentTtlMs) || 0)
    this.recentDecay = Number(recentDecay) > 0 ? Number(recentDecay) : 0.4
    this.coldBoost = Number(coldBoost) > 0 ? Number(coldBoost) : 1.15
    this.maxTracked = Math.max(100, Number(maxTracked) || 5000)
    this._now = typeof now === 'function' ? now : () => Date.now()
    this._recent = [] // [{ key, at }]
    this._counts = new Map() // key -> total count
  }

  get size() {
    return this._counts.size
  }

  _pruneExpired(ts) {
    if (this.recentTtlMs > 0 && this._recent.length > 0) {
      const cutoff = ts - this.recentTtlMs
      let firstAlive = 0
      while (firstAlive < this._recent.length && this._recent[firstAlive].at < cutoff) {
        firstAlive++
      }
      if (firstAlive > 0) this._recent.splice(0, firstAlive)
    }
    if (this._recent.length > this.windowSize) {
      this._recent.splice(0, this._recent.length - this.windowSize)
    }
  }

  _recordOne(rowOrKey) {
    const key = exposureKeyOf(rowOrKey)
    if (!key) return
    const ts = this._now()
    this._pruneExpired(ts)
    this._recent.push({ key, at: ts })
    if (this._recent.length > this.windowSize) {
      this._recent.splice(0, this._recent.length - this.windowSize)
    }
    this._counts.set(key, (this._counts.get(key) || 0) + 1)
    if (this._counts.size > this.maxTracked) {
      const oldest = this._counts.keys().next().value
      if (oldest !== undefined) this._counts.delete(oldest)
    }
  }

  recordShown(rowsOrKeys) {
    if (Array.isArray(rowsOrKeys)) {
      for (const item of rowsOrKeys) this._recordOne(item)
    } else if (rowsOrKeys != null) {
      this._recordOne(rowsOrKeys)
    }
  }

  recordSent(rowOrKey) {
    this._recordOne(rowOrKey)
  }

  getCount(rowOrKey) {
    const key = exposureKeyOf(rowOrKey)
    return key ? (this._counts.get(key) || 0) : 0
  }

  isRecent(rowOrKey) {
    const key = exposureKeyOf(rowOrKey)
    if (!key) return false
    this._pruneExpired(this._now())
    for (let i = this._recent.length - 1; i >= 0; i--) {
      if (this._recent[i].key === key) return true
    }
    return false
  }

  multiplier(rowOrKey) {
    const key = exposureKeyOf(rowOrKey)
    if (!key) return 1.0
    if (this.isRecent(key)) return this.recentDecay
    const count = this._counts.get(key) || 0
    return count === 0 ? this.coldBoost : 1.0
  }

  reset() {
    this._recent = []
    this._counts.clear()
  }
}

/**
 * 计算单个词在单行多字段上的加权得分：
 * `caption(3.0) > ocr_text(2.6) > file_name(2.5) > use_when(2.2) > denoised keywords(1.5) > tag(0.8)`。
 * 采用 best-field + 0.25 其余字段印证（dis_max tie-breaker），既奖励多字段一致印证，
 * 又防止同词在 4-6 个字段重复出现把最高分抬得过高、误杀仅命中单个字段的合法候选。
 */
function scoreFieldMatch(f, term) {
  let best = 0
  let sum = 0
  const add = (w) => {
    if (w > best) best = w
    sum += w
  }
  const isPureDigits = PURE_DIGITS_RE.test(term)
  const cleanFile = f.fileNameClean !== undefined ? f.fileNameClean : cleanFileNameForSearch(f.fileName)
  if (f.caption && fieldContains(f.caption, term)) add(FIELD_WEIGHTS.caption)
  if (f.ocrText && fieldContains(f.ocrText, term)) add(FIELD_WEIGHTS.ocrText)
  if (!isPureDigits && cleanFile && fieldContains(cleanFile, term)) add(FIELD_WEIGHTS.fileName)
  if (f.useWhen && fieldContains(f.useWhen, term)) add(FIELD_WEIGHTS.useWhen)
  if (f.denoisedKeywords && fieldContains(f.denoisedKeywords, term)) {
    add(f.keywordTokenSet.has(term) ? FIELD_WEIGHTS.keywords : FIELD_WEIGHTS.keywords * 0.78)
  }
  if (f.tag && fieldContains(f.tag, term)) add(FIELD_WEIGHTS.tag)
  if (best === 0) return 0
  return best + (sum - best) * 0.25
}

/** 软 Top-K 温度加权无放回抽样 + 跨库多样性交错。 */
export function sampleWithDiversity(candidates, limit, options = {}) {
  if (candidates.length === 0 || limit <= 0) return []
  const rng = typeof options.rng === 'function' ? options.rng : Math.random
  const deterministic = options.deterministic === true || options.temperature === 0
  const temperature = deterministic ? 0 : (typeof options.temperature === 'number' ? options.temperature : 0.28)
  const bestScore = candidates[0].score || 1

  const packKeyOf = (row) => String((row && (row.packId || row.pack)) || '')
  const distinctPacks = new Set()
  for (const c of candidates) {
    const pk = packKeyOf(c.row)
    if (pk) distinctPacks.add(pk)
  }
  const diversify = options.diversify !== false && distinctPacks.size >= 2 && limit >= 2
  const maxPerPack = diversify
    ? (Number.isFinite(options.maxPerPack)
        ? Math.max(1, options.maxPerPack)
        : (limit <= 2 ? 1 : Math.max(2, Math.ceil(limit / Math.min(distinctPacks.size, 4)))))
    : limit

  // 先做多样性感知候选池截取：避免超大包占满前 48 名把小包好图挤出采样池
  const poolLimit = Math.max(limit * 6, 48)
  let working
  if (candidates.length <= poolLimit) {
    working = candidates.slice()
  } else if (diversify) {
    working = []
    const seenByPack = new Map()
    const overflow = []
    const perPackPoolCap = Math.max(limit, 8)
    for (const c of candidates) {
      const pk = packKeyOf(c.row)
      const cnt = seenByPack.get(pk) || 0
      if (cnt < perPackPoolCap) {
        working.push(c)
        seenByPack.set(pk, cnt + 1)
      } else {
        overflow.push(c)
      }
      if (working.length >= poolLimit) break
    }
    for (const c of overflow) {
      if (working.length >= poolLimit) break
      working.push(c)
    }
  } else {
    working = candidates.slice(0, poolLimit)
  }

  // 为每个候选算抽样权重（相对分数 softmax）
  const weights = working.map((c) => {
    if (deterministic) return c.score
    const rel = (c.score - bestScore) / Math.max(bestScore, 1e-6)
    return Math.exp(rel / temperature)
  })

  const picked = []
  const used = new Uint8Array(working.length)
  const packCounts = new Map()

  const pickOne = (respectPackCap) => {
    if (deterministic) {
      for (let i = 0; i < working.length; i++) {
        if (used[i]) continue
        if (respectPackCap && diversify) {
          const pk = packKeyOf(working[i].row)
          if (pk && (packCounts.get(pk) || 0) >= maxPerPack) continue
        }
        return i
      }
      return -1
    }
    let totalW = 0
    for (let i = 0; i < working.length; i++) {
      if (used[i]) continue
      if (respectPackCap && diversify) {
        const pk = packKeyOf(working[i].row)
        if (pk && (packCounts.get(pk) || 0) >= maxPerPack) continue
      }
      totalW += weights[i]
    }
    if (totalW <= 0) return -1
    let r = rng() * totalW
    let lastValid = -1
    for (let i = 0; i < working.length; i++) {
      if (used[i]) continue
      if (respectPackCap && diversify) {
        const pk = packKeyOf(working[i].row)
        if (pk && (packCounts.get(pk) || 0) >= maxPerPack) continue
      }
      lastValid = i
      r -= weights[i]
      if (r <= 0) return i
    }
    return lastValid
  }

  // Pass 1：带跨库份额上限抽样
  while (picked.length < limit) {
    const idx = pickOne(true)
    if (idx < 0) break
    used[idx] = 1
    const pk = packKeyOf(working[idx].row)
    if (pk) packCounts.set(pk, (packCounts.get(pk) || 0) + 1)
    picked.push(working[idx].row)
  }

  // Pass 2：若小图库候选不足导致未满 limit，放开单包上限补齐
  while (picked.length < limit) {
    const idx = pickOne(false)
    if (idx < 0) break
    used[idx] = 1
    picked.push(working[idx].row)
  }

  return picked
}

/**
 * L1 + L2（+ 可选 L3 曝光）词法排序阶段，返回完整命中列表与分层候选池。
 * 供 `searchRows` 与混合检索（L4 RRF 融合）共用，避免重复实现词法打分。
 */
export function rankRowsLexical(rows, query, limit = 8, options = {}) {
  const tokens = keywordTokens(query)
  if (tokens.length === 0) return { query: '', tokens: [], hits: [], pool: [] }
  const list = Array.isArray(rows) ? rows : []
  if (list.length === 0) return { query: tokens.join(' '), tokens, hits: [], pool: [] }

  // L1：若传入的行尚未由 PackRegistry 去噪，运行时自动执行去噪（小样本 <5/<8 不受影响）
  const needRuntimeDenoise = options.denoise !== false && list.some((r) => !(r && r._fields && r._fields.denoised))
  let fieldsList
  if (needRuntimeDenoise) {
    const { denoised } = denoiseRowsKeywords(list)
    fieldsList = list.map((r, idx) => (r && r._fields && r._fields.denoised ? r._fields : buildRowFields(r, denoised[idx])))
  } else {
    fieldsList = list.map((r) => (r && r._fields ? r._fields : buildRowFields(r)))
  }

  // issue #84：多词查询包含非数字语义词时，跳过 1-2 位孤立序数词元（如「五子棋 37 手输在哪」中的「37」），
  // 保留 3+ 位流行数字梗（如 666/996/233）以及单数字查询本身。
  const hasNonNumericToken = tokens.some((t) => !PURE_DIGITS_RE.test(t))
  const activeTokens = (tokens.length >= 2 && hasNonNumericToken)
    ? tokens.filter((t) => !SHORT_NUMBER_TOKEN_RE.test(t))
    : tokens
  const evalTokens = activeTokens.length > 0 ? activeTokens : tokens

  const useSynonyms = options.synonyms !== false
  const useBigrams = options.bigrams !== false
  const tokenSynonyms = evalTokens.map((t) => (useSynonyms ? expandSynonyms(t) : []))
  const tokenGrams = evalTokens.map((t) => (useBigrams ? biGrams([t]) : []))

  const directDf = new Array(evalTokens.length).fill(0)
  const expandedDf = new Array(evalTokens.length).fill(0)
  const rawHits = []

  // Pass 1：单遍扫描多字段匹配 + 同义词/2-gram 软扩展 + 统计精确 DF
  for (let rIdx = 0; rIdx < list.length; rIdx++) {
    const f = fieldsList[rIdx]
    let directHits = 0
    let synonymHits = 0
    let expandedHits = 0
    let maxGramHits = 0
    let matchedAny = false
    const perToken = new Array(evalTokens.length)

    for (let tIdx = 0; tIdx < evalTokens.length; tIdx++) {
      const t = evalTokens[tIdx]
      const directScore = scoreFieldMatch(f, t)
      if (directScore > 0) {
        directHits++
        expandedHits++
        directDf[tIdx]++
        expandedDf[tIdx]++
        perToken[tIdx] = directScore
        matchedAny = true
        continue
      }

      // 同义词扩展（×0.55）
      let bestSoft = 0
      let hitSynonym = false
      const syns = tokenSynonyms[tIdx]
      for (let sIdx = 0; sIdx < syns.length; sIdx++) {
        const syn = syns[sIdx]
        const sScore = scoreFieldMatch(f, syn)
        if (sScore > 0) {
          // 单字同义词略微降权，避免偶然单字子串抢过双字精确同义词
          const factor = syn.length === 1 ? SYNONYM_WEIGHT * 0.78 : SYNONYM_WEIGHT
          const weighted = sScore * factor
          if (weighted > bestSoft) {
            bestSoft = weighted
            hitSynonym = true
          }
        }
      }

      // 逐词 2-gram 软回退（×0.35，不等全局 0 命中）
      // issue #84：长中文词元（≥5 字，即 ≥4 个 2-gram，如「工作区写入被拒了」）要求至少命中 2 个 2-gram，
      // 防止单个偶然双字碎片把无关图拖进候选。
      const grams = tokenGrams[tIdx]
      if (grams.length > 0) {
        let bestGram = 0
        let hitGrams = 0
        for (let gIdx = 0; gIdx < grams.length; gIdx++) {
          const gScore = scoreFieldMatch(f, grams[gIdx])
          if (gScore > 0) {
            hitGrams++
            if (gScore > bestGram) bestGram = gScore
          }
        }
        const minGrams = grams.length >= 4 ? 2 : 1
        if (hitGrams >= minGrams) {
          const gramWeighted = bestGram * BIGRAM_WEIGHT * (1 + 0.25 * (hitGrams - 1))
          if (gramWeighted > bestSoft) {
            bestSoft = gramWeighted
            hitSynonym = false
          }
          if (hitGrams > maxGramHits) maxGramHits = hitGrams
        }
      }

      if (bestSoft > 0) {
        expandedHits++
        if (hitSynonym) synonymHits++
        expandedDf[tIdx]++
        perToken[tIdx] = bestSoft
        matchedAny = true
      } else {
        perToken[tIdx] = 0
      }
    }

    // issue #84：多词查询若既无直接命中也无同义词命中，仅靠单个词元里 1 个孤立 2-gram 碎片蒙到的视为噪声丢弃
    if (matchedAny && evalTokens.length >= 2 && directHits === 0 && synonymHits === 0 && expandedHits < 2 && maxGramHits < 2) {
      matchedAny = false
    }

    if (matchedAny) {
      rawHits.push({
        row: list[rIdx],
        perToken,
        directHits,
        expandedHits,
        score: 0,
      })
    }
  }

  if (rawHits.length === 0) {
    return { query: tokens.join(' '), tokens, hits: [], pool: [] }
  }

  // Pass 2：IDF 加权 + 多词覆盖度 + L3 曝光公平性
  const corpusStats = options.corpusStats || null
  const N = Math.max(list.length, corpusStats ? corpusStats.totalDocs : 0, 1)
  const idfWeights = evalTokens.map((t, i) => {
    const localDf = directDf[i] > 0 ? directDf[i] : expandedDf[i]
    const globalDf = corpusStats ? corpusStats.getDf(t) : 0
    const df = Math.max(localDf, globalDf)
    return Math.log(1 + N / (df + 1))
  })

  const tracker = options.exposureTracker || null
  for (const hit of rawHits) {
    let sum = 0
    for (let i = 0; i < evalTokens.length; i++) {
      if (hit.perToken[i] > 0) sum += hit.perToken[i] * idfWeights[i]
    }
    if (evalTokens.length > 1) {
      const effectiveCov = (hit.directHits + 0.6 * (hit.expandedHits - hit.directHits)) / evalTokens.length
      sum *= (0.45 + 0.55 * effectiveCov)
      if (hit.directHits === evalTokens.length) sum *= 1.5
      else if (hit.expandedHits === evalTokens.length) sum *= 1.2
    }
    if (tracker) {
      sum *= tracker.multiplier(hit.row)
    }
    hit.score = sum
  }

  rawHits.sort((a, b) => b.score - a.score)

  // 候选池分层：多词全命中优先（保证 2 词「猫 生气」不混入只中「猫」的开心猫），
  // 3+ 词查询在全中不足 limit 时平滑接纳 ≥N-1 词的高分候选，避免僵硬 score===best 截断
  let pool
  if (evalTokens.length >= 2) {
    const fullDirect = rawHits.filter((h) => h.directHits === evalTokens.length)
    if (fullDirect.length >= limit) {
      const floor = fullDirect[0].score * 0.25
      pool = fullDirect.filter((h) => h.score >= floor)
    } else if (fullDirect.length > 0) {
      const minExpanded = evalTokens.length === 2 ? 2 : Math.max(2, evalTokens.length - 1)
      const floor = fullDirect[0].score * 0.25
      pool = rawHits.filter((h) => h.expandedHits >= minExpanded && h.score >= floor)
    } else {
      const floor = rawHits[0].score * 0.30
      pool = rawHits.filter((h) => h.score >= floor)
    }
  } else {
    const directOnly = rawHits.filter((h) => h.directHits > 0)
    if (directOnly.length >= limit) {
      const floor = directOnly[0].score * 0.25
      pool = directOnly.filter((h) => h.score >= floor)
    } else if (directOnly.length > 0) {
      const floor = rawHits[0].score * 0.20
      pool = rawHits.filter((h) => h.directHits > 0 || h.score >= floor)
    } else {
      const floor = rawHits[0].score * 0.25
      pool = rawHits.filter((h) => h.score >= floor)
    }
  }

  return {
    query: tokens.join(' '),
    tokens,
    hits: rawHits,
    pool,
  }
}

/**
 * 关键词搜图（升级版 L1 + L2 + L3，向后兼容旧签名 `searchRows(rows, query, limit = 8)`）。
 *
 * @param {Array<object>} rows
 * @param {string} query
 * @param {number} [limit=8]
 * @param {{
 *   corpusStats?: ReturnType<typeof buildCorpusStats>,
 *   exposureTracker?: ExposureTracker,
 *   recordExposure?: boolean,
 *   denoise?: boolean,
 *   synonyms?: boolean,
 *   bigrams?: boolean,
 *   diversify?: boolean,
 *   maxPerPack?: number,
 *   temperature?: number,
 *   deterministic?: boolean,
 *   rng?: () => number,
 * }} [options]
 * @returns {{query: string, tokens: string[], memes: object[]}}
 */
export function searchRows(rows, query, limit = 8, options = {}) {
  const ranked = rankRowsLexical(rows, query, limit, options)
  if (ranked.pool.length === 0) {
    return { query: ranked.query, tokens: ranked.tokens, memes: [] }
  }

  const selected = sampleWithDiversity(ranked.pool, limit, options)
  const tracker = options.exposureTracker || null
  if (tracker && options.recordExposure === true && selected.length > 0) {
    tracker.recordShown(selected)
  }

  return {
    query: ranked.query,
    tokens: ranked.tokens,
    memes: selected,
  }
}
