/**
 * 离线检索评测脚本：在真实 1,330 张表情包（22 个图库，`dsh-meme-packs/stickers.json`）上
 * 对比旧版 `searchRows`（repo/memes.js 基线算法）与新版 L1+L2+L3 检索引擎。
 *
 * 运行方式：node scripts/bench-retrieval.mjs
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { denoiseRowsKeywords } from '../src/server/search/denoise.js'
import {
  ExposureTracker,
  buildCorpusStats,
  keywordTokens,
  prepareSearchRow,
  searchRows as newSearchRows,
} from '../src/server/search/search.js'
import { expandSynonyms } from '../src/server/search/synonyms.js'

const __dirname = fileURLToPath(new URL('.', import.meta.url))
const stickersPath = resolve(__dirname, '..', '..', 'dsh-meme-packs', 'stickers.json')

const rawData = JSON.parse(readFileSync(stickersPath, 'utf8'))
const rawStickers = rawData.stickers || []

// 构造与真实 SQLite 索引一致的行结构（keywords 还原为空格分隔字符串，贴近 index.db 形态）
const baseRows = rawStickers.map((s) => ({
  id: s.id,
  packId: s.pack,
  packName: (rawData.packs && rawData.packs[s.pack] && rawData.packs[s.pack].name) || s.pack,
  path: s.path,
  tag: s.tag,
  file_name: s.path.split('/').pop() || s.file || '',
  caption: s.caption || s.name || '',
  keywords: Array.isArray(s.keywords) ? s.keywords.join(' ') : String(s.keywords || ''),
}))

// 为新版准备经过 PackRegistry 同款 L1 去噪与预计算字段的行 + 跨库 CorpusStats
const newRows = baseRows.map((r) => ({ ...r }))
const { denoised } = denoiseRowsKeywords(newRows)
for (let i = 0; i < newRows.length; i++) {
  prepareSearchRow(newRows[i], denoised[i])
}
const corpusStats = buildCorpusStats(newRows)

// ---- 旧版 searchRows 精确复刻（来自 repo/memes.js:394-429，使用确定性 PRNG 以便可复现评测） ----
function mulberry32(seed) {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function oldPickRandom(rows, n, rng) {
  const copy = rows.slice()
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    const tmp = copy[i]
    copy[i] = copy[j]
    copy[j] = tmp
  }
  return copy.slice(0, n)
}

function oldBiGrams(tokens) {
  const out = []
  for (const t of tokens) {
    if (t.length < 3 || !/[\u4e00-\u9fff]/.test(t)) continue
    for (let i = 0; i + 2 <= t.length; i++) out.push(t.slice(i, i + 2))
  }
  return [...new Set(out)]
}

const oldRowHay = (row) => (
  (row.tag || '') + ' ' + (row.caption || '') + ' ' + (row.keywords || '') + ' ' + (row.file_name || '')
).toLowerCase()

function oldSearchRows(rows, query, limit = 8, rng = Math.random) {
  const tokens = keywordTokens(query)
  if (tokens.length === 0) return { query: '', tokens: [], memes: [] }
  const scan = (words) => {
    const hits = []
    for (const row of rows) {
      const hay = oldRowHay(row)
      let score = 0
      for (const w of words) if (hay.includes(w)) score++
      if (score > 0) hits.push({ row, score })
    }
    return hits
  }
  let hits = scan(tokens)
  if (hits.length === 0) {
    const grams = oldBiGrams(tokens)
    if (grams.length) hits = scan(grams)
  }
  if (hits.length === 0) return { query: tokens.join(' '), tokens, memes: [] }
  const best = Math.max(...hits.map((h) => h.score))
  return {
    query: tokens.join(' '),
    tokens,
    memes: oldPickRandom(hits.filter((h) => h.score === best).map((h) => h.row), limit, rng),
  }
}

// ---- 评测查询集（覆盖口语/网络梗、被模板噪音污染的高频词、多词组合、精准画面词） ----
const QUERIES = [
  // A. 口语 / 场景意图（测试同义词召回与 0 命中消除）
  { q: '早安', group: 'colloquial' },
  { q: '晚安', group: 'colloquial' },
  { q: '谢谢', group: 'colloquial' },
  { q: '社恐', group: 'colloquial' },
  { q: '破防', group: 'colloquial' },
  { q: '吃瓜', group: 'colloquial' },
  { q: '贴贴', group: 'colloquial' },
  { q: '牛马', group: 'colloquial' },
  { q: '社死', group: 'colloquial' },
  { q: '润了', group: 'colloquial' },
  { q: 'emo', group: 'colloquial' },
  { q: 'awsl', group: 'colloquial' },
  { q: '666', group: 'colloquial' },
  { q: 'xswl', group: 'colloquial' },
  { q: 'yyds', group: 'colloquial' },
  { q: '哈哈', group: 'colloquial' },
  { q: '加油', group: 'colloquial' },
  { q: '对不起', group: 'colloquial' },
  { q: '滑跪', group: 'colloquial' },
  { q: '冲鸭', group: 'colloquial' },

  // B. 模板噪音重灾区（测试 L1 同 tag 模板去噪 + caption 精准度 + 打破大包垄断）
  { q: '摸鱼', group: 'boilerplate' },
  { q: '吃饭', group: 'boilerplate' },
  { q: '喝水', group: 'boilerplate' },
  { q: '围观', group: 'boilerplate' },
  { q: '加班', group: 'boilerplate' },
  { q: '摆烂', group: 'boilerplate' },
  { q: '红包', group: 'boilerplate' },
  { q: '打赏', group: 'boilerplate' },
  { q: '捂脸', group: 'boilerplate' },
  { q: '气鼓鼓', group: 'boilerplate' },
  { q: '炸毛', group: 'boilerplate' },
  { q: '委屈', group: 'boilerplate' },
  { q: '比心', group: 'boilerplate' },
  { q: '点赞', group: 'boilerplate' },
  { q: '问号', group: 'boilerplate' },

  // C. 多词组合 & 精准描述（测试软 Top-K、IDF 加权、多词召回与逐词 2-gram）
  { q: '生气 叉腰', group: 'multi' },
  { q: '熬夜 加班 崩溃', group: 'multi' },
  { q: '开心 撒花 庆祝', group: 'multi' },
  { q: '害羞 脸红 躲', group: 'multi' },
  { q: '困惑 问号 思考', group: 'multi' },
  { q: '震惊 傻眼', group: 'multi' },
  { q: '委屈 眼泪 哭', group: 'multi' },
  { q: '困 睡觉 打哈欠', group: 'multi' },
  { q: '猫耳 卖萌', group: 'multi' },
  { q: '敲键盘 写代码', group: 'multi' },
]

const MEGA_PACKS = new Set(['dafeiyu-2-emotes', 'deepseek-chan-emotes', 'dafeiyu-blue-emotes'])

function isCaptionOrFileMatch(row, query) {
  const tokens = keywordTokens(query)
  const hay = (String(row.caption || '') + ' ' + String(row.file_name || '')).toLowerCase()
  for (const t of tokens) {
    if (hay.includes(t)) return true
    for (const s of expandSynonyms(t)) {
      if (hay.includes(s)) return true
    }
  }
  return false
}

function isStrictCaptionOrFileMatch(row, query) {
  const tokens = keywordTokens(query)
  const hay = (String(row.caption || '') + ' ' + String(row.file_name || '')).toLowerCase()
  return tokens.some((t) => hay.includes(t))
}

function evaluate(label, fn, runs = 5, limit = 8) {
  let totalQueries = 0
  let hitQueries = 0
  let zeroHitQueries = 0
  let totalReturned = 0
  let captionFileStrictHits = 0
  let captionFileSemanticHits = 0
  let megaPackItems = 0
  let sumMaxSinglePackShare = 0
  let sumDistinctPacks = 0
  let sumResultCount = 0

  let bpReturned = 0
  let bpStrictCaption = 0
  let bpSemanticCaption = 0
  let bpMegaItems = 0

  let colTotal = 0
  let colHits = 0

  const t0 = performance.now()
  for (let run = 0; run < runs; run++) {
    const rng = mulberry32(20261205 + run * 97)
    for (const item of QUERIES) {
      totalQueries++
      const res = fn(item.q, limit, rng)
      const memes = res.memes || []
      if (item.group === 'colloquial') {
        colTotal++
        if (memes.length > 0) colHits++
      }
      if (memes.length === 0) {
        zeroHitQueries++
        continue
      }
      hitQueries++
      sumResultCount += memes.length
      totalReturned += memes.length

      const packCounts = new Map()
      for (const m of memes) {
        const pk = m.packId || ''
        packCounts.set(pk, (packCounts.get(pk) || 0) + 1)
        if (MEGA_PACKS.has(pk)) megaPackItems++
        const strict = isStrictCaptionOrFileMatch(m, item.q)
        const semantic = isCaptionOrFileMatch(m, item.q)
        if (strict) captionFileStrictHits++
        if (semantic) captionFileSemanticHits++
        if (item.group === 'boilerplate') {
          bpReturned++
          if (strict) bpStrictCaption++
          if (semantic) bpSemanticCaption++
          if (MEGA_PACKS.has(pk)) bpMegaItems++
        }
      }
      const maxOne = Math.max(...packCounts.values())
      sumMaxSinglePackShare += maxOne / memes.length
      sumDistinctPacks += packCounts.size
    }
  }
  const elapsedMs = performance.now() - t0

  return {
    label,
    hitRate: hitQueries / totalQueries,
    zeroHitRate: zeroHitQueries / totalQueries,
    colloquialRecall: colHits / colTotal,
    avgReturned: sumResultCount / Math.max(1, hitQueries),
    captionStrictPrecision: captionFileStrictHits / Math.max(1, totalReturned),
    captionSemanticPrecision: captionFileSemanticHits / Math.max(1, totalReturned),
    boilerplateCaptionPrecision: bpStrictCaption / Math.max(1, bpReturned),
    boilerplateSemanticPrecision: bpSemanticCaption / Math.max(1, bpReturned),
    megaPackShare: megaPackItems / Math.max(1, totalReturned),
    boilerplateMegaShare: bpMegaItems / Math.max(1, bpReturned),
    avgMaxPackShare: sumMaxSinglePackShare / Math.max(1, hitQueries),
    avgDistinctPacks: sumDistinctPacks / Math.max(1, hitQueries),
    avgLatencyMs: elapsedMs / totalQueries,
  }
}

// L3 多轮曝光公平性测试：同一批高召回词连搜 5 轮，隔离对比 无 ExposureTracker vs 有 ExposureTracker
function evaluateExposureFairness(rounds = 5, limit = 8) {
  const testQueries = ['开心', '生气', '难过', '害羞', '委屈', '无语', '可爱', '震惊']
  const noTrackerRng = mulberry32(42)
  const withTrackerRng = mulberry32(42)
  const tracker = new ExposureTracker({ windowSize: 40, recentDecay: 0.4, coldBoost: 1.15 })
  let withoutTrackerUnique = 0
  let withTrackerUnique = 0
  const maxPossible = testQueries.length * rounds * limit

  for (const q of testQueries) {
    const seenA = new Set()
    const seenB = new Set()
    tracker.reset()
    for (let r = 0; r < rounds; r++) {
      const a = newSearchRows(newRows, q, limit, { corpusStats, rng: noTrackerRng })
      for (const m of a.memes) seenA.add(m.id)
      const b = newSearchRows(newRows, q, limit, {
        corpusStats,
        exposureTracker: tracker,
        recordExposure: true,
        rng: withTrackerRng,
      })
      for (const m of b.memes) seenB.add(m.id)
    }
    withoutTrackerUnique += seenA.size
    withTrackerUnique += seenB.size
  }
  return { withoutTrackerUnique, withTrackerUnique, maxPossible }
}

const pct = (v) => (v * 100).toFixed(1) + '%'

const before = evaluate('OLD searchRows', (q, limit, rng) => oldSearchRows(baseRows, q, limit, rng))
const after = evaluate('NEW L1+L2+L3', (q, limit, rng) => newSearchRows(newRows, q, limit, { corpusStats, rng }))
const l3 = evaluateExposureFairness()

console.log('========================================================================')
console.log(`dsh-meme Retrieval Benchmark (${baseRows.length} real stickers across ${Object.keys(rawData.packs).length} packs, ${QUERIES.length} queries × 5 runs)`)
console.log('========================================================================')
console.table([
  {
    Metric: 'Overall Recall (Hit Rate)',
    Before: pct(before.hitRate),
    After: pct(after.hitRate),
  },
  {
    Metric: 'Zero-Hit Rate (lower better)',
    Before: pct(before.zeroHitRate),
    After: pct(after.zeroHitRate),
  },
  {
    Metric: 'Colloquial / Slang Recall (20 queries)',
    Before: pct(before.colloquialRecall),
    After: pct(after.colloquialRecall),
  },
  {
    Metric: 'Caption/Filename Precision (Strict)',
    Before: pct(before.captionStrictPrecision),
    After: pct(after.captionStrictPrecision),
  },
  {
    Metric: 'Caption/Filename Precision (Semantic)',
    Before: pct(before.captionSemanticPrecision),
    After: pct(after.captionSemanticPrecision),
  },
  {
    Metric: 'Boilerplate Queries Caption Precision',
    Before: pct(before.boilerplateCaptionPrecision),
    After: pct(after.boilerplateCaptionPrecision),
  },
  {
    Metric: 'Boilerplate Queries Semantic Precision',
    Before: pct(before.boilerplateSemanticPrecision),
    After: pct(after.boilerplateSemanticPrecision),
  },
  {
    Metric: 'Top-3 Mega-Pack Share (lower fairer)',
    Before: pct(before.megaPackShare),
    After: pct(after.megaPackShare),
  },
  {
    Metric: 'Boilerplate Mega-Pack Share (lower fairer)',
    Before: pct(before.boilerplateMegaShare),
    After: pct(after.boilerplateMegaShare),
  },
  {
    Metric: 'Avg Max Single-Pack Share / Query',
    Before: pct(before.avgMaxPackShare),
    After: pct(after.avgMaxPackShare),
  },
  {
    Metric: 'Avg Distinct Packs per Top-8',
    Before: before.avgDistinctPacks.toFixed(2),
    After: after.avgDistinctPacks.toFixed(2),
  },
  {
    Metric: 'Avg Returned Memes per Hit Query',
    Before: before.avgReturned.toFixed(2),
    After: after.avgReturned.toFixed(2),
  },
  {
    Metric: 'L3 5-Round Unique (No-Tracker vs Tracker)',
    Before: `${l3.withoutTrackerUnique} / ${l3.maxPossible}`,
    After: `${l3.withTrackerUnique} / ${l3.maxPossible}`,
  },
  {
    Metric: 'Avg Latency (ms / query)',
    Before: before.avgLatencyMs.toFixed(2) + ' ms',
    After: after.avgLatencyMs.toFixed(2) + ' ms',
  },
])

// 打印几个代表性查询的 Top-4 对比，直观检验质量
console.log('\n--- Qualitative Spot-Check (Top 4 per Query) ---')
for (const sampleQ of ['摸鱼', '喝水', '社恐', '早安', '熬夜 加班 崩溃']) {
  const o = oldSearchRows(baseRows, sampleQ, 4, mulberry32(7))
  const n = newSearchRows(newRows, sampleQ, 4, { corpusStats, deterministic: true })
  console.log(`\nQuery: 「${sampleQ}」`)
  console.log('  OLD:', o.memes.length ? o.memes.map((m) => `[${m.packId}] ${m.caption}`).join(' | ') : '(0 hits)')
  console.log('  NEW:', n.memes.length ? n.memes.map((m) => `[${m.packId}] ${m.caption}`).join(' | ') : '(0 hits)')
}
