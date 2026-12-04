import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { MOODS, fineTagsFor, moodNames, resolveMood } from '../src/server/search/mood.js'
import { expandSynonyms, synonymMapSize } from '../src/server/search/synonyms.js'
import { denoiseRowsKeywords, pruneCommonKeywords, pruneIntraTagKeywords } from '../src/server/search/denoise.js'
import {
  ExposureTracker,
  buildCorpusStats,
  keywordTokens,
  searchRows,
} from '../src/server/search/search.js'
import { MemesStore } from '../src/server/storage/sqlite-store.js'

// ---- 1. 向后兼容 test/meme-search.test.mjs 全量行为 ----

const tmpDir = mkdtempSync(join(tmpdir(), 'dsh-retrieval-test-'))
const db = new DatabaseSync(join(tmpDir, 'index.db'))
db.exec('CREATE TABLE memes (path TEXT PRIMARY KEY, tag TEXT, file_name TEXT, caption TEXT, keywords TEXT, mtime REAL, captioned_at REAL)')
const insert = db.prepare('INSERT INTO memes VALUES (?, ?, ?, ?, ?, ?, ?)')
insert.run('memes/happy/cat.jpg', 'happy', 'cat.jpg', '猫猫比心', '猫 可爱 比心', 1, 1)
insert.run('memes/happy/ok.jpg', 'happy', 'ok.jpg', '好耶', '开心 好耶', 1, 1)
insert.run('memes/angry/cat-fury.jpg', 'angry', 'cat-fury.jpg', '气鼓鼓的猫', '生气 猫 暴躁', 1, 1)
insert.run('memes/daily/sleep.jpg', 'sleep', 'sleep.jpg', '摸鱼睡觉', '摸鱼 睡觉 上班', 1, 1)
insert.run('memes/confused/why.jpg', 'confused', 'why.jpg', '一脸懵逼', '困惑 问号', 1, 1)
insert.run('memes/custom/special.jpg', 'custom_tag', 'special.jpg', '自定义分类图', '自定义', 1, 1)
db.close()

after(() => {
  try { rmSync(tmpDir, { recursive: true, force: true }) } catch { /* 忽略 */ }
})

const compatRows = [
  { path: 'memes/happy/cat.jpg', tag: 'happy', file_name: 'cat.jpg', caption: '猫猫比心', keywords: '猫 可爱 比心' },
  { path: 'memes/happy/ok.jpg', tag: 'happy', file_name: 'ok.jpg', caption: '好耶', keywords: '开心 好耶' },
  { path: 'memes/angry/cat-fury.jpg', tag: 'angry', file_name: 'cat-fury.jpg', caption: '气鼓鼓的猫', keywords: '生气 猫 暴躁' },
  { path: 'memes/daily/sleep.jpg', tag: 'sleep', file_name: 'sleep.jpg', caption: '摸鱼睡觉', keywords: '摸鱼 睡觉 上班' },
  { path: 'memes/confused/why.jpg', tag: 'confused', file_name: 'why.jpg', caption: '一脸懵逼', keywords: '困惑 问号' },
]
const pathsOf = (r) => r.memes.map((m) => m.path)

test('向后兼容: 完整通过 meme-search.test.mjs 同款断言', () => {
  assert.deepEqual(keywordTokens(' 猫, 生气、猫;CAT/猫 '), ['猫', '生气', 'cat'])
  assert.deepEqual(keywordTokens('   '), [])
  assert.deepEqual(pathsOf(searchRows(compatRows, '比心')), ['memes/happy/cat.jpg'])
  assert.deepEqual(pathsOf(searchRows(compatRows, '摸鱼')), ['memes/daily/sleep.jpg'])
  assert.deepEqual(pathsOf(searchRows(compatRows, 'cat')).sort(), ['memes/angry/cat-fury.jpg', 'memes/happy/cat.jpg'])
  assert.deepEqual(pathsOf(searchRows(compatRows, '猫 生气')), ['memes/angry/cat-fury.jpg'])
  assert.deepEqual(pathsOf(searchRows(compatRows, '生气猫')), ['memes/angry/cat-fury.jpg'])

  const miss = searchRows(compatRows, '不存在的词')
  assert.deepEqual(miss.memes, [])
  assert.deepEqual(miss.tokens, ['不存在的词'])
  assert.deepEqual(searchRows(compatRows, '   ').memes, [])

  const seen = new Set()
  for (let i = 0; i < 40; i++) seen.add(pathsOf(searchRows(compatRows, '猫', 1))[0])
  assert.equal(seen.size, 2, '同分候选多次检索应轮换出全部图')

  assert.equal(searchRows(compatRows, '猫', 1).memes.length, 1)
  assert.equal(searchRows(compatRows, '猫', 8).memes.length, 2)

  const store = new MemesStore(tmpDir)
  assert.deepEqual(pathsOf(store.search('猫', 8, 'angry')), ['memes/angry/cat-fury.jpg'])
  assert.deepEqual(pathsOf(store.search('猫', 8, 'happy')), ['memes/happy/cat.jpg'])
  assert.deepEqual(pathsOf(store.search('摸鱼', 8, 'sleep')), ['memes/daily/sleep.jpg'])
  assert.deepEqual(pathsOf(store.search('猫', 8, 'sleep')), [])
  assert.deepEqual(store.search('猫', 8).tags, ['happy', 'angry', 'sad', 'shy', 'confused', 'daily'])
  assert.equal(store.sampleMood('custom_tag', '').mood, 'custom_tag', '自定义 tag 应优雅支持抽样')
  store.close()
})

// ---- 2. mood.js 升级校验 ----

test('mood.js: shocked 归入 confused，优雅处理未知/自定义 tag 与中文情绪词', () => {
  assert.ok(MOODS.confused.includes('shocked'))
  assert.equal(resolveMood('shocked'), 'confused')
  assert.deepEqual(fineTagsFor('shocked'), ['shocked'])
  assert.ok(fineTagsFor('confused').includes('shocked'))
  assert.equal(resolveMood('开心'), 'happy')
  assert.equal(resolveMood('custom_pack_tag', '', new Set(['custom_pack_tag'])), 'custom_pack_tag')
  assert.equal(resolveMood('nonexistent', ''), null)
  assert.deepEqual(fineTagsFor('custom_pack_tag'), ['custom_pack_tag'])
  assert.deepEqual(moodNames(), ['happy', 'angry', 'sad', 'shy', 'confused', 'daily'])
})

// ---- 3. L1 同 (pack, tag) 组内模板关键词去噪 ----

test('L1 pruneIntraTagKeywords: 剥离 >=70% 同组模板噪音，保留 caption/file_name 印证词', () => {
  const rows = [
    { packId: 'emotelab', tag: 'daily', file_name: 'drink.gif', caption: '端起水杯喝水', keywords: '喝水 摸鱼 吃饭 围观 日常' },
    { packId: 'emotelab', tag: 'daily', file_name: 'alert.gif', caption: '头顶弹出通知', keywords: '通知 喝水 摸鱼 吃饭 围观 日常' },
    { packId: 'emotelab', tag: 'daily', file_name: 'book.gif', caption: '捧着书看书', keywords: '看书 喝水 摸鱼 吃饭 围观 日常' },
    { packId: 'emotelab', tag: 'daily', file_name: 'fan.gif', caption: '啪地打开折扇', keywords: '折扇 喝水 摸鱼 吃饭 围观 日常' },
    { packId: 'emotelab', tag: 'daily', file_name: 'charge.gif', caption: '插电充电中', keywords: '充电 喝水 摸鱼 吃饭 围观 日常' },
    // 小分组 (<5)：不动手
    { packId: 'small', tag: 'daily', file_name: 's1.gif', caption: '图1', keywords: '摸鱼 喝水' },
    { packId: 'small', tag: 'daily', file_name: 's2.gif', caption: '图2', keywords: '摸鱼 喝水' },
  ]
  const res = pruneIntraTagKeywords(rows, { threshold: 0.7, minGroupRows: 5 })
  assert.ok(res.dropped.includes('喝水') && res.dropped.includes('摸鱼'))
  // drink.gif 的 caption 含「喝水」→ 保留「喝水」，剥离「摸鱼 吃饭 围观 日常」
  assert.equal(res.denoised[0], '喝水')
  // alert.gif 的 caption 不含任何模板词 → 只留「通知」
  assert.equal(res.denoised[1], '通知')
  // small 组只有 2 条 (< minGroupRows) → 原样保留
  assert.equal(res.cleaned[5], null)
  assert.equal(res.denoised[5], '摸鱼 喝水')

  // 端到端检索：搜「喝水」只命中真正喝水的 drink.gif，不再被 4 张无关图淹没！
  const hit = searchRows(rows.slice(0, 5), '喝水', 8, { deterministic: true })
  assert.deepEqual(hit.memes.map((m) => m.file_name), ['drink.gif'])

  // 校验 pruneCommonKeywords 仍保持旧行为
  const common = pruneCommonKeywords(Array.from({ length: 8 }, () => ({ keywords: '大标签 特殊' })))
  assert.ok(common.drop.includes('大标签'))
  assert.ok(denoiseRowsKeywords(rows).denoised[1] === '通知')
})

// ---- 4. L2 字段加权、IDF、同义词、逐词 bigram、软 Top-K、跨库多样性 ----

test('L2 字段加权: caption (3.0) > file_name (2.5) > denoised keywords (1.5) > tag (0.8)', () => {
  const rows = [
    { path: '1.png', tag: 'coffee', file_name: 'x1.png', caption: '一张普通图', keywords: '无关' },
    { path: '2.png', tag: 'daily', file_name: 'x2.png', caption: '一张普通图', keywords: 'coffee 提神' },
    { path: '3.png', tag: 'daily', file_name: 'coffee.png', caption: '一张普通图', keywords: '提神' },
    { path: '4.png', tag: 'daily', file_name: 'x4.png', caption: '手捧热腾腾的 coffee', keywords: '提神' },
  ]
  const res = searchRows(rows, 'coffee', 4, { deterministic: true, denoise: false, synonyms: false })
  assert.deepEqual(res.memes.map((m) => m.path), ['4.png', '3.png', '2.png', '1.png'])
})

test('L2 IDF 加权: 稀有专有词权重显著高于高频泛词', () => {
  const rows = [
    ...Array.from({ length: 12 }, (_, i) => ({
      path: `common_${i}.png`,
      tag: 'happy',
      file_name: `c${i}.png`,
      caption: '开心笑',
      keywords: '开心',
    })),
    {
      path: 'rare.png',
      tag: 'daily',
      file_name: 'rare.png',
      caption: '螺旋眼转圈',
      keywords: '螺旋眼',
    },
  ]
  const stats = buildCorpusStats(rows)
  assert.ok(stats.idf('螺旋眼') > stats.idf('开心') * 2, '稀有词 IDF 应明显高于高频词')

  // 同时搜「开心 螺旋眼」且无条目全中时，命中稀有词「螺旋眼」的条目应排第一
  const res = searchRows(rows, '开心 螺旋眼', 3, { corpusStats: stats, deterministic: true, denoise: false })
  assert.equal(res.memes[0].path, 'rare.png')
})

test('L2 同义词桥接与逐词 bigram 软回退: 社恐/吃瓜/贴贴/早安/破防/emo 均可召回，直接命中高于同义词', () => {
  assert.ok(synonymMapSize() >= 150, '同义词索引词条数应充足')
  assert.ok(expandSynonyms('社恐').includes('害羞'))
  assert.ok(expandSynonyms('早安').includes('早上好'))
  assert.ok(expandSynonyms('吃瓜').includes('围观'))
  assert.ok(expandSynonyms('贴贴').includes('抱抱'))
  assert.ok(expandSynonyms('破防').includes('崩溃'))

  const rows = [
    { path: 'exact.png', tag: 'shy', file_name: 'a.png', caption: '重度社恐不想说话', keywords: '社恐' },
    { path: 'syn.png', tag: 'shy', file_name: 'b.png', caption: '害羞捂脸脸红', keywords: '害羞 捂脸' },
    { path: 'other.png', tag: 'angry', file_name: 'c.png', caption: '气鼓鼓叉腰', keywords: '生气' },
  ]
  const res = searchRows(rows, '社恐', 4, { deterministic: true, denoise: false })
  assert.equal(res.memes[0].path, 'exact.png', '直接命中必须排在同义词命中之前')
  assert.equal(res.memes[1].path, 'syn.png', '同义词命中作为软召回补位')
  assert.equal(res.memes.length, 2)

  // 0 直接命中时纯靠同义词救活（0-hit → hit）
  const synOnly = searchRows(rows.slice(1), '社恐', 4, { deterministic: true, denoise: false })
  assert.deepEqual(synOnly.memes.map((m) => m.path), ['syn.png'])

  // 逐词 bigram 软回退：不等全局 0 命中也能召回部分拆词候选
  const biRows = [
    { path: 'exact_all.png', tag: 'angry', file_name: '1.png', caption: '疯狂拍桌子', keywords: '发火' },
    { path: 'bi_hit.png', tag: 'angry', file_name: '2.png', caption: '拍桌生气', keywords: '拍桌' },
  ]
  const biRes = searchRows(biRows, '疯狂拍桌', 2, { deterministic: true, denoise: false })
  assert.equal(biRes.memes[0].path, 'exact_all.png')
  assert.equal(biRes.memes[1].path, 'bi_hit.png', '非 0 命中场景下仍可通过逐词 bigram 召回')
})

test('L2 软 Top-K + 跨库多样性交错: 大包不垄断前 8 名，小包优质图获得展示位', () => {
  const rows = [
    // 超大包 mega 有 40 张高分图
    ...Array.from({ length: 40 }, (_, i) => ({
      packId: 'mega-pack',
      path: `mega_${i}.gif`,
      tag: 'happy',
      file_name: `m${i}.gif`,
      caption: '开心庆祝撒花',
      keywords: '开心 庆祝',
    })),
    // 4 个小图库各只有 2 张图
    ...['small-1', 'small-2', 'small-3', 'small-4'].flatMap((packId) => [
      { packId, path: `${packId}_1.png`, tag: 'happy', file_name: '1.png', caption: '开心庆祝', keywords: '开心' },
      { packId, path: `${packId}_2.png`, tag: 'happy', file_name: '2.png', caption: '开心庆祝', keywords: '开心' },
    ]),
  ]
  const res = searchRows(rows, '开心', 8, { deterministic: true, denoise: false })
  assert.equal(res.memes.length, 8)
  const counts = new Map()
  for (const m of res.memes) counts.set(m.packId, (counts.get(m.packId) || 0) + 1)
  assert.ok((counts.get('mega-pack') || 0) <= 2, '5 个图库匹配时大包不应垄断超过 2/8: ' + JSON.stringify([...counts]))
  assert.ok(counts.size >= 4, '结果应至少覆盖 4 个不同图库: ' + JSON.stringify([...counts]))
})

// ---- 5. L3 ExposureTracker 曝光公平性 ----

test('L3 ExposureTracker: 0 曝光冷启动 ×1.15、近期曝光 ×0.4 衰减、滑出窗口恢复 1.0', () => {
  let fakeNow = 1_000_000
  const tracker = new ExposureTracker({
    windowSize: 3,
    recentTtlMs: 60_000,
    recentDecay: 0.4,
    coldBoost: 1.15,
    now: () => fakeNow,
  })
  const rows = [
    { packId: 'p', path: 'a.png', tag: 'happy', file_name: 'a.png', caption: '开心大笑', keywords: '开心' },
    { packId: 'p', path: 'b.png', tag: 'happy', file_name: 'b.png', caption: '开心大笑', keywords: '开心' },
    { packId: 'p', path: 'c.png', tag: 'happy', file_name: 'c.png', caption: '开心大笑', keywords: '开心' },
    { packId: 'p', path: 'd.png', tag: 'happy', file_name: 'd.png', caption: '开心大笑', keywords: '开心' },
  ]

  assert.equal(tracker.multiplier(rows[0]), 1.15, '0 曝光冷启动应得 1.15x')

  // 第 1 轮确定性抽 2 张并记录曝光
  const r1 = searchRows(rows, '开心', 2, { deterministic: true, exposureTracker: tracker, recordExposure: true })
  assert.deepEqual(r1.memes.map((m) => m.path), ['a.png', 'b.png'])
  assert.equal(tracker.multiplier(rows[0]), 0.4, '刚曝光条目应衰减至 0.4x')
  assert.equal(tracker.multiplier(rows[2]), 1.15, '未曝光条目保持 1.15x')

  // 第 2 轮：a/b 被衰减，冷启动 c/d 自然升至前 2 名！
  const r2 = searchRows(rows, '开心', 2, { deterministic: true, exposureTracker: tracker, recordExposure: true })
  assert.deepEqual(r2.memes.map((m) => m.path), ['c.png', 'd.png'])

  // 超过 TTL 后退出近期窗口，但因历史曝光过 (count > 0)，恢复为 1.0（不再享受冷启动 1.15）
  fakeNow += 120_000
  assert.equal(tracker.isRecent(rows[0]), false)
  assert.equal(tracker.multiplier(rows[0]), 1.0)

  tracker.recordSent(rows[0])
  assert.equal(tracker.multiplier(rows[0]), 0.4)
  tracker.reset()
  assert.equal(tracker.size, 0)
  assert.equal(tracker.multiplier(rows[0]), 1.15)
})
