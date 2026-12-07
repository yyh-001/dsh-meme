/**
 * Issue #84 回归测试：
 * - 时间戳/纯数字/哈希文件名不产生假匹配（「五子棋 37 手输在哪」不命中 `179544405837.jpg`）；
 * - 纯 ASCII 词元强制词边界（「鱼八股 这评论一股 AI 味」中的 `ai` 不误中 `tag=daily`、`maid.jpg`、`wait`）；
 * - 长中文词元单 2-gram 碎片与多词单碎片噪声不触发假匹配（「沙箱权限 工作区写入被拒了」不误中无关「工作」图）；
 * - 同时完整保留合法文件名检索（`cat`、`nebula`）、独立数字梗（`666`）、独立 `AI` 词与短中文 2-gram（`生气猫`）。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  cleanFileNameForSearch,
  fieldContains,
  searchRows,
} from '../src/server/search/search.js'

const sampleRows = [
  {
    path: 'memes/happy/179544405837.jpg',
    tag: 'happy',
    file_name: '179544405837.jpg',
    caption: '周五周五 敲锣打鼓',
    keywords: '周五 放假 开心',
  },
  {
    path: 'memes/daily/maid_1795444058263_667.jpg',
    tag: 'daily',
    file_name: 'maid_1795444058263_667.jpg',
    caption: 'token 交给妈妈保管',
    keywords: '日常 钱包 保管',
  },
  {
    path: 'memes/work/1795444099999_001.png',
    tag: 'work',
    file_name: '1795444099999_001.png',
    caption: '上班工作好累，趴在桌上',
    keywords: '加班 打工',
  },
  {
    path: 'memes/confused/9a8b7c6d5e4f3a2b.webp',
    tag: 'confused',
    file_name: '9a8b7c6d5e4f3a2b.webp',
    caption: '你在哪里呀，一脸问号',
    keywords: '困惑 迷茫',
  },
  {
    path: 'memes/happy/cat-fury.jpg',
    tag: 'angry',
    file_name: 'cat-fury.jpg',
    caption: '气鼓鼓的猫',
    keywords: '生气 猫 暴躁',
  },
  {
    path: 'memes/daily/666_praise.png',
    tag: 'happy',
    file_name: '666_praise.png',
    caption: '太666了竖起大拇指',
    keywords: '点赞 厉害 666',
  },
  {
    path: 'memes/daily/ai_girl.png',
    tag: 'daily',
    file_name: 'ai_girl.png',
    caption: 'AI 娘化表情，眨眼卖萌',
    keywords: 'ai 拟人 可爱',
  },
]

test('#84 cleanFileNameForSearch: 剥离扩展名、时间戳、纯数字与十六进制哈希，保留语义词', () => {
  assert.equal(cleanFileNameForSearch('1795444058263_667.jpg'), '')
  assert.equal(cleanFileNameForSearch('179544405837.jpg'), '')
  assert.equal(cleanFileNameForSearch('9a8b7c6d5e4f3a2b.webp'), '')
  assert.equal(cleanFileNameForSearch('img179544405837.png'), '')
  assert.equal(cleanFileNameForSearch('cat-fury.jpg'), 'cat fury')
  assert.equal(cleanFileNameForSearch('nebula.png'), 'nebula')
  assert.equal(cleanFileNameForSearch('maid_1795444058263_667.jpg'), 'maid')
  assert.equal(cleanFileNameForSearch('加班179544405837.png'), '加班')
})

test('#84 fieldContains: 纯 ASCII 词元按词边界匹配，避免子串假命中', () => {
  assert.equal(fieldContains('daily', 'ai'), false)
  assert.equal(fieldContains('maid', 'ai'), false)
  assert.equal(fieldContains('waiting', 'ai'), false)
  assert.equal(fieldContains('179544405837', '37'), false)
  assert.equal(fieldContains('ai 娘化表情', 'ai'), true)
  assert.equal(fieldContains('我的ai助手', 'ai'), true)
  assert.equal(fieldContains('cat fury', 'cat'), true)
  assert.equal(fieldContains('太666了', '666'), true)
})

test('#84 复现用例 1: 「五子棋 37 手输在哪」不因数字 37 命中时间戳文件名或单 2-gram', () => {
  const res = searchRows(sampleRows, '五子棋 37 手输在哪', 8, { deterministic: true })
  assert.deepEqual(res.memes, [])
  assert.deepEqual(res.tokens, ['五子棋', '37', '手输在哪'])
})

test('#84 复现用例 2: 「鱼八股 这评论一股 AI 味」中的 ai 不误中 daily/maid，仅命中真正含独立 AI 的图', () => {
  const noAiRows = sampleRows.filter((r) => r.file_name !== 'ai_girl.png')
  const miss = searchRows(noAiRows, '鱼八股 这评论一股 AI 味', 8, { deterministic: true })
  assert.deepEqual(miss.memes, [], '不含独立 AI 图时不应被 tag=daily 或 maid_... 假命中')

  const hit = searchRows(sampleRows, '鱼八股 这评论一股 AI 味', 8, { deterministic: true })
  assert.deepEqual(hit.memes.map((m) => m.file_name), ['ai_girl.png'])
})

test('#84 复现用例 3: 「沙箱权限 工作区写入被拒了」不因长词单 2-gram「工作」误中上班图', () => {
  const res = searchRows(sampleRows, '沙箱权限 工作区写入被拒了', 8, { deterministic: true })
  assert.deepEqual(res.memes, [])
})

test('#84 保留合法检索: 有意义文件名(cat)、数字梗(666)、短词 2-gram(生气猫)与扩展名不误中', () => {
  assert.deepEqual(searchRows(sampleRows, 'cat', 8, { deterministic: true }).memes.map((m) => m.file_name), ['cat-fury.jpg'])
  assert.deepEqual(searchRows(sampleRows, '666', 8, { deterministic: true }).memes.map((m) => m.file_name), ['666_praise.png'])
  assert.deepEqual(searchRows(sampleRows, '生气猫', 8, { deterministic: true }).memes.map((m) => m.file_name), ['cat-fury.jpg'])
  assert.deepEqual(searchRows(sampleRows, 'jpg', 8, { deterministic: true }).memes, [], '扩展名 jpg 不应命中所有 jpg 文件')
  assert.deepEqual(searchRows(sampleRows, '5837', 8, { deterministic: true }).memes, [], '时间戳片段 5837 不应命中文件')
})
