import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { denoiseRowsKeywords } from '../src/server/search/denoise.js'
import {
  ExposureTracker,
  buildCorpusStats,
  keywordTokens,
  prepareSearchRow,
  searchRows as newSearchRows,
} from '../src/server/search/search.js'
import { expandSynonyms } from '../src/server/search/synonyms.js'

const fixtureUrl = new URL('./fixtures/retrieval-golden.json', import.meta.url)
const GOLDEN = JSON.parse(readFileSync(fixtureUrl, 'utf8'))
const MEGA_PACK_ID = GOLDEN.megaPackId || 'mega-emotes'

// ---- Deterministic PRNG (mulberry32) so CI runs are 100% reproducible ----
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

// ---- Legacy v0.1 baseline searchRows (mirrors repo/scripts/bench-retrieval.mjs) ----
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

function oldRowHay(row) {
  return (
    String(row.tag || '') + ' ' +
    String(row.caption || '') + ' ' +
    String(row.keywords || '') + ' ' +
    String(row.file_name || '')
  ).toLowerCase()
}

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

// ---- Detect whether search.js natively scores v2 fields (use_when / ocr_text) ----
function detectNativeV2FieldScoring() {
  const probeRow = {
    path: 'probe.png',
    tag: 'daily',
    file_name: 'probe.png',
    caption: '',
    keywords: '',
    use_when: 'v2usewhenprobe',
    ocr_text: 'v2ocrprobe',
  }
  const byUseWhen = newSearchRows([probeRow], 'v2usewhenprobe', 1, {
    deterministic: true,
    denoise: false,
    synonyms: false,
    bigrams: false,
  })
  const byOcr = newSearchRows([probeRow], 'v2ocrprobe', 1, {
    deterministic: true,
    denoise: false,
    synonyms: false,
    bigrams: false,
  })
  return byUseWhen.memes.length === 1 && byOcr.memes.length === 1
}

const SUPPORTS_NATIVE_V2_FIELDS = detectNativeV2FieldScoring()

function buildPreparedRows(stickers, { includeCombinedV2Text = false } = {}) {
  const rows = stickers.map((s) => {
    const baseKw = Array.isArray(s.keywords) ? s.keywords.join(' ') : String(s.keywords || '')
    const keywords = includeCombinedV2Text
      ? [baseKw, s.use_when || '', s.ocr_text || ''].filter(Boolean).join(' ')
      : baseKw
    return { ...s, keywords }
  })
  const { denoised, packDropByPack, intraDropByGroup } = denoiseRowsKeywords(rows)
  for (let i = 0; i < rows.length; i++) {
    prepareSearchRow(rows[i], denoised[i])
  }
  const corpusStats = buildCorpusStats(rows)
  return { rows, corpusStats, packDropByPack, intraDropByGroup }
}

function isStrictCaptionOrSceneMatch(row, query) {
  const tokens = keywordTokens(query)
  const hay = (
    String(row.caption || '') + ' ' +
    String(row.file_name || '') + ' ' +
    String(row.ocr_text || '') + ' ' +
    String(row.use_when || '')
  ).toLowerCase()
  return tokens.some((t) => hay.includes(t))
}

function isSemanticCaptionOrSceneMatch(row, query) {
  const tokens = keywordTokens(query)
  const hay = (
    String(row.caption || '') + ' ' +
    String(row.file_name || '') + ' ' +
    String(row.ocr_text || '') + ' ' +
    String(row.use_when || '')
  ).toLowerCase()
  for (const t of tokens) {
    if (hay.includes(t)) return true
    for (const syn of expandSynonyms(t)) {
      if (hay.includes(syn)) return true
    }
  }
  return false
}

function evaluateSuite(queries, fn, { runs = 5, limit = 8 } = {}) {
  let totalQueries = 0
  let hitQueries = 0
  let colTotal = 0
  let colHits = 0
  let totalReturned = 0
  let megaPackItems = 0
  let bpReturned = 0
  let bpCaptionStrict = 0
  let bpCaptionSemantic = 0
  let bpMegaItems = 0

  const t0 = performance.now()
  for (let run = 0; run < runs; run++) {
    const rng = mulberry32(20261205 + run * 97)
    for (const item of queries) {
      totalQueries++
      const res = fn(item, limit, rng)
      const memes = res.memes || []
      if (item.group === 'colloquial') {
        colTotal++
        if (memes.length > 0) colHits++
      }
      if (memes.length === 0) continue
      hitQueries++
      totalReturned += memes.length
      for (const m of memes) {
        if (m.packId === MEGA_PACK_ID) megaPackItems++
        if (item.group === 'boilerplate') {
          bpReturned++
          if (isStrictCaptionOrSceneMatch(m, item.q)) bpCaptionStrict++
          if (isSemanticCaptionOrSceneMatch(m, item.q)) bpCaptionSemantic++
          if (m.packId === MEGA_PACK_ID) bpMegaItems++
        }
      }
    }
  }
  const elapsedMs = performance.now() - t0

  return {
    hitRate: hitQueries / Math.max(1, totalQueries),
    colloquialRecall: colHits / Math.max(1, colTotal),
    boilerplateCaptionPrecision: bpCaptionStrict / Math.max(1, bpReturned),
    boilerplateSemanticPrecision: bpCaptionSemantic / Math.max(1, bpReturned),
    megaPackShare: megaPackItems / Math.max(1, totalReturned),
    boilerplateMegaShare: bpMegaItems / Math.max(1, bpReturned),
    avgLatencyMs: elapsedMs / Math.max(1, totalQueries),
  }
}

// ---- Precompute datasets once ----
const baseRows = GOLDEN.stickers.map((s) => ({ ...s }))
const preparedNative = buildPreparedRows(GOLDEN.stickers, { includeCombinedV2Text: false })
const preparedCombinedV2 = SUPPORTS_NATIVE_V2_FIELDS
  ? preparedNative
  : buildPreparedRows(GOLDEN.stickers, { includeCombinedV2Text: true })

// Helper: uses native rows for all core queries (and for v2_fields once search.js natively supports them;
// falls back to combined-text view ONLY for v2_fields when running against pre-v2 search.js).
function runEngineForItem(item, limit, rng, extraOpts = {}) {
  const useCombined = !SUPPORTS_NATIVE_V2_FIELDS && item.group === 'v2_fields'
  const ctx = useCombined ? preparedCombinedV2 : preparedNative
  return newSearchRows(ctx.rows, item.q, limit, {
    corpusStats: ctx.corpusStats,
    rng,
    ...extraOpts,
  })
}

test('CI Golden Fixture 结构完整性与 L1 模板噪音检测', () => {
  assert.equal(GOLDEN.packs.length, 6, '应包含 6 个不同体量的合成图库')
  assert.equal(GOLDEN.stickers.length, 100, '应包含 100 条黄金测试贴纸')
  assert.equal(GOLDEN.queries.length, 25, '应包含 25 条策展评测查询')

  const countsByPack = new Map()
  for (const s of GOLDEN.stickers) {
    countsByPack.set(s.packId, (countsByPack.get(s.packId) || 0) + 1)
    assert.ok(s.caption && s.file_name && s.tag && s.packId, `贴纸字段不完整: ${s.id}`)
    assert.equal(typeof s.use_when, 'string')
    assert.equal(typeof s.ocr_text, 'string')
  }
  assert.equal(countsByPack.get(MEGA_PACK_ID), 45, '超大包应为 45 条')
  assert.equal(countsByPack.get('mid-whale'), 15)
  assert.equal(countsByPack.get('mid-cat'), 15)

  // 验证 L1 denoiseRowsKeywords 准确识别包级与同 tag 模板噪音，且保留有 caption 印证的真特征
  const megaPackDrops = preparedNative.packDropByPack[MEGA_PACK_ID] || []
  assert.ok(megaPackDrops.includes('大肥鱼') && megaPackDrops.includes('emotelab'), '应剔除超大包全库模板词')
  const megaDailyDrops = preparedNative.intraDropByGroup[`${MEGA_PACK_ID}|daily`] || []
  for (const w of ['摸鱼', '吃饭', '喝水', '围观']) {
    assert.ok(megaDailyDrops.includes(w), `应识别 mega-emotes|daily 组内模板词: ${w}`)
  }

  const drinkRow = preparedNative.rows.find((r) => r.file_name === 'drink_water.gif')
  const notifyRow = preparedNative.rows.find((r) => r.file_name === 'alert_notify.gif')
  assert.ok(drinkRow._fields.keywordTokenSet.has('喝水'), 'drink_water.gif 有 caption 印证应保留「喝水」')
  assert.ok(!drinkRow._fields.keywordTokenSet.has('摸鱼'), 'drink_water.gif 无印证应剥离「摸鱼」')
  assert.ok(!notifyRow._fields.keywordTokenSet.has('喝水'), 'alert_notify.gif 无印证应剥离「喝水」')
})

test('CI 回归门禁: Overall Recall >= 96% 且 Colloquial/Slang Recall >= 95%（显著优于旧版基线）', () => {
  const before = evaluateSuite(GOLDEN.queries, (item, limit, rng) => oldSearchRows(baseRows, item.q, limit, rng))
  const after = evaluateSuite(GOLDEN.queries, (item, limit, rng) => runEngineForItem(item, limit, rng))

  assert.ok(
    after.hitRate >= 0.96,
    `Overall Recall 低于门禁 96%: got ${(after.hitRate * 100).toFixed(1)}% (baseline ${(before.hitRate * 100).toFixed(1)}%)`
  )
  assert.ok(
    after.hitRate > before.hitRate + 0.15,
    `新版 Overall Recall 应显著高于旧版基线: new=${(after.hitRate * 100).toFixed(1)}% vs old=${(before.hitRate * 100).toFixed(1)}%`
  )
  assert.ok(
    after.colloquialRecall >= 0.95,
    `Colloquial/Slang Recall 低于门禁 95%: got ${(after.colloquialRecall * 100).toFixed(1)}% (baseline ${(before.colloquialRecall * 100).toFixed(1)}%)`
  )
  assert.ok(
    after.colloquialRecall > before.colloquialRecall + 0.5,
    `口语/网络梗召回应由同义词引擎大幅提升: new=${(after.colloquialRecall * 100).toFixed(1)}% vs old=${(before.colloquialRecall * 100).toFixed(1)}%`
  )
})

test('CI 回归门禁: Boilerplate Caption/Scene Precision >= 80%（击败模板噪音污染）', () => {
  const before = evaluateSuite(GOLDEN.queries, (item, limit, rng) => oldSearchRows(baseRows, item.q, limit, rng))
  const after = evaluateSuite(GOLDEN.queries, (item, limit, rng) => runEngineForItem(item, limit, rng))

  assert.ok(
    after.boilerplateCaptionPrecision >= 0.80,
    `Boilerplate Caption Precision 低于门禁 80%: got ${(after.boilerplateCaptionPrecision * 100).toFixed(1)}% (baseline ${(before.boilerplateCaptionPrecision * 100).toFixed(1)}%)`
  )
  assert.ok(
    after.boilerplateSemanticPrecision >= 0.80,
    `Boilerplate Scene Precision 低于门禁 80%: got ${(after.boilerplateSemanticPrecision * 100).toFixed(1)}%`
  )
  assert.ok(
    after.boilerplateCaptionPrecision > before.boilerplateCaptionPrecision + 0.25,
    `去噪后模板词查询精准度应大幅高于旧版基线: new=${(after.boilerplateCaptionPrecision * 100).toFixed(1)}% vs old=${(before.boilerplateCaptionPrecision * 100).toFixed(1)}%`
  )

  // 单包 L1 去噪隔离验证：仅检索含模板噪音的 mega-emotes 时，去噪后只命中真正喝水的 2 张，不泄漏 10 张无关日常图
  const megaOnlyPrepared = preparedNative.rows.filter((r) => r.packId === MEGA_PACK_ID)
  const megaOnlyRaw = baseRows.filter((r) => r.packId === MEGA_PACK_ID)
  const megaDrinkDenoised = newSearchRows(megaOnlyPrepared, '喝水', 8, { deterministic: true })
  const megaDrinkRaw = newSearchRows(megaOnlyRaw, '喝水', 8, { deterministic: true, denoise: false })
  assert.equal(megaDrinkDenoised.memes.length, 2, '去噪后 mega-emotes 搜「喝水」应精准只返回 2 张真正喝水图')
  assert.ok(
    megaDrinkDenoised.memes.every((m) => m.caption.includes('喝水')),
    '去噪后 mega-emotes 搜「喝水」应 100% caption 匹配'
  )
  assert.ok(
    megaDrinkRaw.memes.length > megaDrinkDenoised.memes.length,
    '不去噪时会泄漏大量被模板关键词污染的无关日常图'
  )
})

test('CI 回归门禁: Top-1 Mega-Pack Share <= 40% across Top-8（反大包垄断跨库交错）', () => {
  const before = evaluateSuite(GOLDEN.queries, (item, limit, rng) => oldSearchRows(baseRows, item.q, limit, rng))
  const after = evaluateSuite(GOLDEN.queries, (item, limit, rng) => runEngineForItem(item, limit, rng))

  assert.ok(
    after.megaPackShare <= 0.40,
    `Top-1 Mega-Pack Share 超出门禁 40%: got ${(after.megaPackShare * 100).toFixed(1)}% (baseline ${(before.megaPackShare * 100).toFixed(1)}%)`
  )
  assert.ok(
    after.boilerplateMegaShare <= 0.40,
    `模板噪音查询中 Mega-Pack 占比超出门禁 40%: got ${(after.boilerplateMegaShare * 100).toFixed(1)}%`
  )
  assert.ok(
    after.megaPackShare < before.megaPackShare,
    `反垄断交错后 Mega-Pack 占比应低于旧版基线: new=${(after.megaPackShare * 100).toFixed(1)}% vs old=${(before.megaPackShare * 100).toFixed(1)}%`
  )

  // 逐条确定性核查高召回跨库查询：Top-8 中单个超大包绝不垄断超过 40% (<= 3/8)
  for (const q of ['开心', '生气', '难过', '喝水', '吃饭', '摸鱼']) {
    const res = newSearchRows(preparedNative.rows, q, 8, {
      corpusStats: preparedNative.corpusStats,
      deterministic: true,
    })
    assert.ok(res.memes.length >= 4, `查询「${q}」应命中至少 4 张`)
    const megaCount = res.memes.filter((m) => m.packId === MEGA_PACK_ID).length
    const share = megaCount / res.memes.length
    assert.ok(
      share <= 0.40,
      `查询「${q}」Top-${res.memes.length} 中超大包占比 ${(share * 100).toFixed(1)}% (${megaCount}/${res.memes.length}) 超过 40%`
    )
  }
})

test('CI 回归门禁: L3 ExposureTracker 5 轮唯一覆盖率显著高于无状态检索', () => {
  const trackedQueries = ['开心', '生气', '难过', '害羞', '摸鱼', '喝水', '吃饭', '加班']
  const rounds = 5
  const limit = 3

  // 1) 确定性模式对比：无状态每轮复读相同 Top-3，ExposureTracker 稳定轮换冷启动候选
  const detTracker = new ExposureTracker({ windowSize: 24, recentDecay: 0.4, coldBoost: 1.15 })
  let detStatelessUnique = 0
  let detTrackedUnique = 0
  for (const q of trackedQueries) {
    const seenStateless = new Set()
    const seenTracked = new Set()
    detTracker.reset()
    for (let r = 0; r < rounds; r++) {
      const a = newSearchRows(preparedNative.rows, q, limit, {
        corpusStats: preparedNative.corpusStats,
        deterministic: true,
      })
      for (const m of a.memes) seenStateless.add(m.id)
      const b = newSearchRows(preparedNative.rows, q, limit, {
        corpusStats: preparedNative.corpusStats,
        deterministic: true,
        exposureTracker: detTracker,
        recordExposure: true,
      })
      for (const m of b.memes) seenTracked.add(m.id)
    }
    detStatelessUnique += seenStateless.size
    detTrackedUnique += seenTracked.size
  }
  assert.ok(
    detTrackedUnique >= detStatelessUnique * 1.4,
    `确定性模式下 L3 5 轮唯一覆盖率应显著提升: tracked=${detTrackedUnique} vs stateless=${detStatelessUnique}`
  )

  // 2) 生产软采样模式对比（temperature=0.28 + 固定种子 PRNG）
  const softStatelessRng = mulberry32(42)
  const softTrackedRng = mulberry32(42)
  const softTracker = new ExposureTracker({ windowSize: 24, recentDecay: 0.4, coldBoost: 1.15 })
  let softStatelessUnique = 0
  let softTrackedUnique = 0
  for (const q of trackedQueries) {
    const seenStateless = new Set()
    const seenTracked = new Set()
    softTracker.reset()
    for (let r = 0; r < rounds; r++) {
      const a = newSearchRows(preparedNative.rows, q, limit, {
        corpusStats: preparedNative.corpusStats,
        rng: softStatelessRng,
      })
      for (const m of a.memes) seenStateless.add(m.id)
      const b = newSearchRows(preparedNative.rows, q, limit, {
        corpusStats: preparedNative.corpusStats,
        exposureTracker: softTracker,
        recordExposure: true,
        rng: softTrackedRng,
      })
      for (const m of b.memes) seenTracked.add(m.id)
    }
    softStatelessUnique += seenStateless.size
    softTrackedUnique += seenTracked.size
  }
  assert.ok(
    softTrackedUnique > softStatelessUnique,
    `软采样模式下 L3 5 轮唯一覆盖率应高于无状态检索: tracked=${softTrackedUnique} vs stateless=${softStatelessUnique}`
  )
})

test('CI 回归门禁: use_when 与 ocr_text 场景/台词精准命中', () => {
  const v2Queries = GOLDEN.queries.filter((q) => q.group === 'v2_fields')
  assert.equal(v2Queries.length, 4)

  for (const item of v2Queries) {
    const res = runEngineForItem(item, 4, mulberry32(7), { deterministic: true })
    assert.ok(res.memes.length > 0, `v2 查询「${item.q}」应命中目标贴纸`)
    assert.ok(
      item.expectedIds.includes(res.memes[0].id),
      `v2 查询「${item.q}」Top-1 应命中 ${item.expectedIds.join(', ')}，实际命中 ${res.memes[0].id} (nativeV2=${SUPPORTS_NATIVE_V2_FIELDS})`
    )
  }
})

test('CI 回归门禁: 平均单次查询延迟 < 15ms', () => {
  // 预热一次消除冷启动 JIT 抖动
  for (const item of GOLDEN.queries) {
    runEngineForItem(item, 8, mulberry32(1))
  }
  const metrics = evaluateSuite(GOLDEN.queries, (item, limit, rng) => runEngineForItem(item, limit, rng), {
    runs: 5,
    limit: 8,
  })
  assert.ok(
    metrics.avgLatencyMs < 15,
    `平均查询延迟超出 15ms 门禁: got ${metrics.avgLatencyMs.toFixed(2)} ms`
  )
})
