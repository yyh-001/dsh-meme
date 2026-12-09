/**
 * 前后端共用常量：路由、图片扩展名、发送模式/档位、排布模式、QQ 缩图尺寸、分类中文映射。
 */

export const ROUTE = '/dsh-memes'

export const IMAGE_EXTS = ['.jpg', '.jpeg', '.png', '.gif', '.webp']

export const SEND_MODES = ['auto', 'text', 'image']

export const DEFAULT_SEND_CHANCE = 30

export const SEND_GEARS = ['off', 'auto', 'active', 'always']

export const LAYOUT_MODES = ['inline', 'stacked', 'inplace']

/** 设置页可选的 QQ 发送长边；默认 300 落在 QQ 经验区间 200-450 的中间。 */
export const QQ_SEND_EDGES = [200, 300, 400, 450]
export const QQ_SEND_DEFAULT_EDGE = 300

/** 分类中文显示（仅 UI，存储/搜索仍是英文 tag）。 */
export const TAG_ZH = {
  angry: '生气',
  happy: '开心',
  sad: '难过',
  shy: '害羞',
  confused: '困惑',
  daily: '日常',
  surprised: '惊讶',
  sleep: '睡觉',
  meow: '喵喵',
  morning: '早上好',
  work: '上班',
  like: '喜欢',
  see: '看看',
  reply: '回复',
  sigh: '叹气',
  baka: '笨蛋',
  fool: '傻瓜',
  givemoney: '给钱',
  color: '彩色',
  cpu: 'CPU',
}

export const tagZh = (t) => TAG_ZH[t] || t

/** 下拉框选项文案：标准情绪给「中文 (tag)」，自定义分类直接显示原名。 */
export const tagLabel = (t) => (TAG_ZH[t] ? tagZh(t) + ' (' + t + ')' : t)
