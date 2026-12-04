/**
 * 情绪桶与细 tag 映射、口语情绪推断。
 */

/** 模型只认这 6 个情绪桶；磁盘上仍是细 tag（路径不改）。 */
export const MOODS = {
  happy: ['happy', 'like', 'meow', 'givemoney', 'color'],
  angry: ['angry', 'fool', 'baka'],
  sad: ['sad', 'sigh'],
  shy: ['shy'],
  confused: ['confused', 'surprised', 'shocked', 'see'],
  daily: ['daily', 'sleep', 'morning', 'work', 'cpu', 'reply'],
}

export const MOOD_WORDS = {
  happy: '开心 高兴 兴奋 喜欢 卖萌 可爱 比心 哈哈 欢迎 得意 好耶 满意 欢呼 点赞 撒花 贴贴 抱抱 谢谢 感谢',
  angry: '生气 愤怒 暴躁 笨蛋 傻瓜 嫌弃 逮 气死 滚 锤 打你 哼 炸毛 破防',
  sad: '难过 哭 委屈 叹气 无语 求饶 怂 晕 伤心 崩溃 裂开 绝望 眼泪 呜呜',
  shy: '害羞 腼腆 脸红 花痴 社恐 捂脸 不好意思 躲 撒娇',
  confused: '困惑 疑惑 惊讶 问号 懵 惊吓 震惊 啥 离谱 呆 吃瓜 围观 傻眼',
  daily: '困 睡觉 早上好 早安 晚安 打招呼 你好 上班 下班 摸鱼 摆烂 躺平 加班 打工 工作 熬夜 吃饭 干饭 喝水 饿 日常',
}

export const MOOD_DICT =
  'happy 开心(卖萌/可爱/喜欢) / angry 生气 / sad 难过(无语/求饶) / shy 害羞 / confused 困惑惊讶 / daily 日常(睡觉/上班/早上好)'

const MOOD_WORD_LISTS = Object.entries(MOOD_WORDS).map(([mood, words]) => [
  mood,
  words.split(/\s+/).filter(Boolean),
])

export function moodNames() {
  return Object.keys(MOODS)
}

/**
 * 展开情绪桶或细 tag。未知/自定义 tag（如 misc、anime）直接返回 [t] 供精确匹配。
 * @param {string | null | undefined} tag
 * @returns {string[] | null}
 */
export function fineTagsFor(tag) {
  const t = String(tag || '').trim().toLowerCase()
  if (!t) return null
  if (MOODS[t]) return MOODS[t]
  for (const fine of Object.values(MOODS)) {
    if (fine.includes(t)) return [t]
  }
  return [t]
}

export function moodsFromQuery(text) {
  const s = String(text || '').trim().toLowerCase()
  if (!s) return []
  const hit = []
  for (const [mood, words] of MOOD_WORD_LISTS) {
    if (words.some((w) => s.includes(w))) hit.push(mood)
  }
  return hit
}

/**
 * tag 优先；否则用 query 里的口语词推断情绪。
 * 若提供 knownTags（图库实际存在的自定义 tag 集合），未知自定义 tag 也能优雅命中。
 * @param {string | null | undefined} tag
 * @param {string | null | undefined} query
 * @param {Iterable<string> | null} [knownTags]
 * @returns {string | null}
 */
export function resolveMood(tag, query, knownTags = null) {
  const t = String(tag || '').trim().toLowerCase()
  if (t) {
    if (MOODS[t]) return t
    for (const [mood, fine] of Object.entries(MOODS)) {
      if (fine.includes(t)) return mood
    }
    const tagMoods = moodsFromQuery(t)
    if (tagMoods.length) return tagMoods[0]
    if (knownTags) {
      const set = knownTags instanceof Set ? knownTags : new Set(Array.from(knownTags, (x) => String(x || '').toLowerCase()))
      if (set.has(t)) return t
    }
  }
  const q = String(query || '').trim().toLowerCase()
  if (!q) return null
  if (MOODS[q]) return q
  for (const [mood, fine] of Object.entries(MOODS)) {
    if (fine.includes(q)) return mood
  }
  return moodsFromQuery(q)[0] || null
}
