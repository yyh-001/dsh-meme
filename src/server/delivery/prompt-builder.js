/**
 * 陪伴模式系统提示词与 `send_meme` 发图说明的唯一事实源。
 *
 * 将原本分散在 `index.js`（system-prompt/assemble）与 `memes.js`（send_meme howToSend）
 * 中的四维策略（sendMode × sendGear × channel × remoteRender）收口到同一模块，
 * 确保系统提示与工具返回说明始终保持一致。
 */
import { normalizeSendGear, normalizeSendMode } from '../config/settings-store.js'
import { IM_CHANNEL_LABELS, imDeliveryToolOf } from './channel.js'

export const COMPANION_SECTION_NAME = 'dsh-expression:companion'

/**
 * 宿主的 AssembledSection 要求 order 为必填数字（issue #78）；
 * 取 10200 排在宿主内置末段 app:web-surface（10100）之后，斗图指令放最后。
 */
export const COMPANION_SECTION_ORDER = 10200

/**
 * 旧版插件在 `system-prompt/assemble` 里直接 push section 时常漏写 `order`
 * （例如 dsh-expression@0.1.27、dsh-meme@0.1.52）。宿主把 section 明细写进
 * `system/message.source.sections` 后，`order: undefined` 会被无损 JSON 校验拒绝，
 * 导致整轮对话失败。这里给这类遗留 section 一个位于宿主内置末段(10100)与
 * 陪伴段(10200)之间的安全位置，保证它们仍能入模而不是连坐整个会话。
 */
export const LEGACY_SECTION_FALLBACK_ORDER = 10150

/**
 * 清理 waterfall 中其它插件（尤其是同装的旧 dsh-expression）留下的 section：
 * - 删除同名 `dsh-expression:companion`：旧包/重复实例的段由本插件当前设置生成的段统一替换；
 * - 缺失或非法（非有限数字）的 `order` 补成 `LEGACY_SECTION_FALLBACK_ORDER`；
 * - 去掉值为 `undefined` 的自有属性，避免宿主无损 JSON 快照再次拒收；
 * - 同名 section 后者覆盖前者（与 Cordis 后注册优先的语义一致）；
 * - 丢弃没有合法 name/text 的损坏项，避免宿主后续排序/trim 时抛错。
 *
 * 返回新数组，不修改调用方传入的数组与对象。
 */
export function sanitizeAssembledSections(sections) {
  if (!Array.isArray(sections)) return []
  const byName = new Map()
  for (const section of sections) {
    if (!section || typeof section !== 'object') continue
    const { name, text } = section
    if (typeof name !== 'string' || name.length === 0 || typeof text !== 'string') continue
    if (name === COMPANION_SECTION_NAME) continue
    const normalized = {}
    for (const [key, value] of Object.entries(section)) {
      if (value !== undefined) normalized[key] = value
    }
    normalized.order = Number.isFinite(section.order) ? section.order : LEGACY_SECTION_FALLBACK_ORDER
    byName.set(name, normalized)
  }
  return [...byName.values()]
}

/** 非 Web / QQ 机器人渠道通用防泄露规则（issue #86）：防止模型在已发图后又把 `[表情: ...]` 抄进 QQ 正文。 */
export const NON_WEB_MARKER_GUARD =
  'QQ 机器人或其他非 Web 渠道(工具表里有 qqbot_send_file,或当前渠道另有发图/富媒体规则如 present / [MEDIA:image|...]):严禁在回复正文写 [表情: ...] 标记(非 Web 渠道不会渲染该标记,只会原样露出描述文字),把候选 absPath 原样传给对应发图工具(如 qqbot_send_file 的 file_path)或按渠道富媒体格式发出,正文只写普通文字'

// 陪伴模式提示词:模型主动斗图。设置页可编辑覆盖(settings.companionPrompt)。
export const DEFAULT_COMPANION_PROMPT = '斗图规则:氛围合适就主动发一张表情包,不用等用户开口;对方说正事时克制。\n' +
  '- 先调 send_meme 拿候选,仅在本机 Web 聊天把 [表情: 描述] 原样写进回复(必须抄候选原文,别自己编;标记里的冒号用半角英文冒号 :,别写成全角「：」);\n' +
  '- ' + NON_WEB_MARKER_GUARD + ';\n' +
  '- 发完简短,让图自己说话,不啰嗦不复述。'

/** 纯文字模式:默认提示词里教模型写 [表情:] 标记的规则要压掉,否则前端仍会配图 */
export const TEXT_MODE_RULE = '发送方式设置为「纯文字」:不要发图片。不要写 [表情: …] 或 [任何描述] 这类方括号标记,不要调用任何图片投递工具,也不要把图片路径贴进回复;想斗图就用文字接梗、吐槽、卖萌。可以用 send_meme 查候选拿描述,但不要真的把图发出去。'

/** 图片模式:在自动行为上强调「必须真发图」,不允许只描述 */
export const IMAGE_MODE_RULE = '发送方式设置为「图片」:每次用 send_meme 挑好图后都必须把图片真的发出去——Web 聊天把 [表情: 描述] 原样写进回复;IM/QQ 聊天按 send_meme 结果里的「发图」说明,把候选路径交给对应的图片投递工具。不能只写文字描述、不发图。'

/** 主动发图档位规则（用于追加在用户自定义提示词末尾） */
export const GEAR_OFF_RULE = '主动发图档位:关闭——这一轮不要主动发图,只回文字;只有用户明确要求发表情/发图/斗图时才按上面的发送方式发。'
export const GEAR_ACTIVE_RULE = '主动发图档位:活跃——发图比平时更频繁:大部分合适的回合都主动发一张表情包,只有对方明确在说正事/严肃话题时才克制。'
export const GEAR_ALWAYS_RULE = '主动发图档位:每轮都发——这一轮必须主动发一张表情包:先调 send_meme 挑贴合当前气氛的图,再按发送方式发出;不要只写文字描述,只有 send_meme 报错或没有任何候选时才允许只回文字。'

/**
 * 远程渲染(Remote 客户端/手机)的规则:[表情: 描述] 在那边没有配图器,
 * 图必须靠 send_meme(action="send", path=…) 的 image 块送到对话里。
 */
export const REMOTE_NO_MARKER_RULE = '回复正文只写普通文字:不要写 [表情: …] 或 [任何描述] 这类方括号标记(当前回复由远程客户端渲染,它没有本机的配图器,标记只会显示成一行文字),不要贴本地路径,不要写 markdown 图片。'

export const REMOTE_TOOL_IMAGE_RULE = '当前回复由远程客户端(手机/另一台设备上的 DSH 客户端)渲染,它没有本机的 [表情: 描述] 配图器:\n' +
  '- 发图走两步:先 send_meme 拿候选(每行带 path),再把挑中的那一行 path 原样传给 send_meme(action="send", path=…);图会作为附件随工具结果直接送到对话里,对端也看得见;\n' +
  '- ' + REMOTE_NO_MARKER_RULE + '\n' +
  '- 不用等用户开口授权:气氛合适就先 send_meme → send 主动发;对方说正事时克制。'

export const REMOTE_IMAGE_MODE_RULE = '发送方式设置为「图片」:每次挑好图都必须真的发出去——把挑中的 path 传给 send_meme(action="send", path=…),图会随工具结果作为附件送出。不能只写文字描述,也不要用 [表情: …] 标记。'

export function imNoInlineImageRule(label, delivery) {
  return '- 回复正文只写普通聊天的文字:不要写 [表情: …] 或 [任何描述] 这类方括号标记,不要写 markdown 图片(![]()),更不要把本地文件路径贴进回复——' + label + ' 里这些只会显示成难看的文字,图片会由 ' + delivery.name + ' 作为原生消息发出;\n'
}

export function imCompanionPrompt(channel, deliveryOf = imDeliveryToolOf) {
  const label = IM_CHANNEL_LABELS[channel] || 'IM'
  const delivery = deliveryOf(channel)
  return '斗图规则:氛围合适就主动发图,不用等用户开口;对方说正事时克制。\n' +
    '- 先调 send_meme 拿候选,把候选 path 传给 ' + delivery.name + '(' + delivery.param + '=...) 作为 ' + label + ' 原生图片发出;\n' +
    imNoInlineImageRule(label, delivery) +
    '- 发完保持简短,不解释投递过程。'
}

/** 用户自定义过提示词时不动原文,只在末尾补 IM 的投递方式 */
export function imCompanionRules(channel, deliveryOf = imDeliveryToolOf) {
  const label = IM_CHANNEL_LABELS[channel] || 'IM'
  const delivery = deliveryOf(channel)
  return '当前对话来自 ' + label + '(IM 聊天):\n' +
    '- 发图方式是先调用 send_meme 拿候选,再把挑中的候选 path(工具结果里的绝对路径)传给 ' + delivery.name + '(' + delivery.param + '=...),让它作为 ' + label + ' 原生图片消息发出;\n' +
    imNoInlineImageRule(label, delivery) +
    '- 不用等用户先授权:气氛合适就直接 send_meme → ' + delivery.name + ' 主动发;对方说正事/干活时克制。'
}

export function remoteCompanionPrompt(gear) {
  const lead = gear === 'off'
    ? '斗图规则:不主动发表情包,只回文字;只有用户明确要求发表情/发图/斗图时才发。\n'
    : gear === 'active'
      ? '斗图规则:活跃模式,大部分合适的回合都主动发一张表情包,只有对方在说正事时克制。\n'
      : gear === 'always'
        ? '斗图规则:每轮都必须主动发一张表情包,只有 send_meme 报错或没有任何候选时才只回文字。\n'
        : '斗图规则:氛围合适就主动发一张表情包,不用等用户开口;对方说正事时克制。\n'
  return lead +
    '- 发图走两步:先调 send_meme 拿候选(每行带 path),再把挑中的那一行 path 原样传给 send_meme(action="send", path=…);\n' +
    '- ' + REMOTE_NO_MARKER_RULE + '\n' +
    '- 发完简短,让图自己说话,不啰嗦不复述。'
}

export function gearPrompt(gear, channel = null, deliveryOf = imDeliveryToolOf) {
  const label = IM_CHANNEL_LABELS[channel] || 'IM'
  const delivery = deliveryOf(channel)
  if (gear === 'off') {
    return '斗图规则:不主动发表情包,只回文字;\n' +
      '- 只有用户明确要求发表情/发图/斗图时才发:先调 send_meme 拿候选;\n' +
      (channel
        ? '- 把候选 path 交给 ' + delivery.name + ' 发 ' + label + ' 原生图片,正文不要写标记/路径。\n'
        : '- 仅在本机 Web 聊天把候选的 [表情: 描述] 写进回复;' + NON_WEB_MARKER_GUARD + '。\n')
  }
  if (gear === 'active') {
    return '斗图规则:活跃模式,发图比平时更频繁:\n' +
      '- 大部分合适的回合都主动发一张表情包,接梗、吐槽、卖萌时别冷场;\n' +
      '- 先调 send_meme 挑一张贴合当前气氛的图,' +
      (channel
        ? '把候选 path 交给 ' + delivery.name + ' 发 ' + label + ' 原生图片,正文只写普通文字。\n'
        : '仅在本机 Web 聊天把候选的 [表情: 描述] 原样写进回复;' + NON_WEB_MARKER_GUARD + '。\n') +
      '- 只有对方明确在说正事/严肃话题时才克制。'
  }
  if (gear === 'always') {
    return '斗图规则:每轮都必须主动发一张表情包:\n' +
      '- 先调 send_meme 挑一张贴合当前气氛的图;\n' +
      (channel
        ? '- 把候选 path 交给 ' + delivery.name + ' 发 ' + label + ' 原生图片,正文只写普通文字。\n'
        : '- 仅在本机 Web 聊天把候选的 [表情: 描述] 原样写进回复;' + NON_WEB_MARKER_GUARD + '。\n') +
      '- 不要只写文字描述;只有 send_meme 报错或没有任何候选时才允许只回文字。'
  }
  return channel ? imCompanionPrompt(channel, deliveryOf) : DEFAULT_COMPANION_PROMPT
}

/**
 * 统一构建陪伴模式系统提示正文。
 * @param {object} [options]
 * @param {string} [options.sendMode='auto']
 * @param {string} [options.sendGear='auto']
 * @param {string | null} [options.channel=null]
 * @param {boolean} [options.remoteRender=false]
 * @param {string} [options.customPrompt='']
 * @param {(ch: string | null) => {name: string, param: string}} [options.deliveryOf]
 * @returns {string}
 */
export function buildCompanionPrompt({
  sendMode = 'auto',
  sendGear = 'auto',
  channel = null,
  remoteRender = false,
  customPrompt = '',
  deliveryOf = imDeliveryToolOf,
} = {}) {
  const mode = normalizeSendMode(sendMode)
  // 档位只在「自动」发送方式下有区别;纯文字/图片模式的语义是确定的
  const gear = mode === 'auto' ? normalizeSendGear(sendGear) : 'auto'
  const custom = typeof customPrompt === 'string' ? customPrompt : ''

  if (custom) {
    // 用户自定义提示词永远保留原文,只在末尾追加当前模式/渠道/档位的规则
    let text = custom
    if (mode === 'text') text += '\n\n' + TEXT_MODE_RULE
    else if (remoteRender) text += '\n\n' + REMOTE_TOOL_IMAGE_RULE
    else if (channel) text += '\n\n' + imCompanionRules(channel, deliveryOf)

    if (mode === 'image') text += '\n\n' + (remoteRender ? REMOTE_IMAGE_MODE_RULE : IMAGE_MODE_RULE)
    else if (gear === 'off') text += '\n\n' + GEAR_OFF_RULE
    else if (gear === 'active') text += '\n\n' + GEAR_ACTIVE_RULE
    else if (gear === 'always') text += '\n\n' + GEAR_ALWAYS_RULE
    return text
  }

  if (mode === 'text') {
    // 纯文字:默认提示词里的发图指令全部压掉(仍保留斗图语气),也不追加 IM 投递规则
    return DEFAULT_COMPANION_PROMPT + '\n\n' + TEXT_MODE_RULE
  }
  if (mode === 'image') {
    return remoteRender
      ? remoteCompanionPrompt(gear) + '\n\n' + REMOTE_IMAGE_MODE_RULE
      : (channel ? imCompanionPrompt(channel, deliveryOf) : DEFAULT_COMPANION_PROMPT) + '\n\n' + IMAGE_MODE_RULE
  }
  if (remoteRender) {
    // 远程渲染:整段换成工具出图的写法,不能再教模型写 [表情: 描述]
    return remoteCompanionPrompt(gear)
  }
  return gearPrompt(gear, channel, deliveryOf)
}

/**
 * 构建可直接 push 到 `system-prompt/assemble` 的 section（含必填 `order: 10200` 与 `interpolate: false`）。
 * `promptEnabled === false` 时返回 null。
 *
 * 设 `interpolate: false` 以兼容 DSH 0.3.0-rc.1 起对 `{{variable}}` 的严格插值校验，
 * 避免用户在自定义陪伴提示词中写入 `{{user}}` 等字面量占位符时触发未知变量抛错（issue #94）。
 */
export function buildCompanionSection(options = {}) {
  if (options.promptEnabled === false) return null
  return {
    name: COMPANION_SECTION_NAME,
    order: COMPANION_SECTION_ORDER,
    interpolate: false,
    text: buildCompanionPrompt(options),
  }
}

/**
 * 构建 `send_meme` 工具结果末尾的「发图」指导文案。
 * 与 `buildCompanionPrompt` 同源维护，覆盖 text / image / remote / im / web / direct 与关闭档组合。
 */
export function buildHowToSendHint({
  textMode = false,
  imageMode = false,
  remoteMode = false,
  imMode = false,
  webMode = false,
  chanceBlocked = false,
  imLabel = '',
  delivery = null,
} = {}) {
  if (textMode) {
    return '发图:当前发送方式是「纯文字」,不发图片——不要写 [表情: ...] 或 [任何描述] 这类方括号标记,不要调用任何图片投递工具,也不要把图片路径贴进回复;把下面某一行「描述=」的原文用进你的文字回复里,接梗/吐槽/卖萌即可。'
  }
  const chanceNote = chanceBlocked
    ? '主动发图档位为「关闭」:不要主动发表情图片,用文字接梗即可;只有用户明确要求发表情/发图/斗图时才照常发。'
    : ''
  const imageNote = imageMode ? '当前发送方式是「图片」:挑好图就必须真的发出去,不能只写文字描述。' : ''

  if (remoteMode) {
    return chanceNote + imageNote +
      (chanceBlocked ? '发图:只在用户明确要图时,' : '发图:') +
      '把挑中的那一行 path 原样传给 send_meme(action="send", path=...):图会作为附件随工具结果直接送到对话里,Remote/手机客户端也看得见。' +
      '回复正文只写普通文字:不要写 [表情: ...] 或 [任何描述] 这类方括号标记(当前回复由远程客户端渲染,标记不会变成图片),不要贴本地路径、不要写 markdown 图片,也不用解释投递过程。'
  }
  if (imMode) {
    const tool = delivery || imDeliveryToolOf(null)
    const label = imLabel || 'IM'
    return chanceNote + imageNote +
      (chanceBlocked ? '发图:只在用户明确要图时,把挑中的那一行 path 原样传给 ' : '发图:把挑中的那一行 path 原样传给 ') +
      tool.name + '(' + tool.param + '=...)' +
      '——它会作为 ' + label +
      ' 原生图片消息发出' + (chanceBlocked ? '。' : ';不用等用户要求,现在就能主动发。') +
      '回复正文只写普通文字:不要写 [表情: ...] 或 [任何描述] 这类方括号标记,不要写 markdown 图片或把本地路径贴进回复,也不用解释图片投递过程——图片会由渠道自己发出。'
  }
  if (webMode) {
    return chanceNote + imageNote +
      (chanceBlocked ? '发图:只在用户明确要图时,本机 Web 聊天把下面某一行的 [表情: ...] 整段原样写进回复' : '发图:本机 Web 聊天把下面某一行的 [表情: ...] 整段原样写进回复') +
      '(直接原样复制候选行里的 [表情: ...],或 hits[].token 字段的值——不要自己改写里面的描述,不要手动拼;可加一两句文字,不要加网址;标记里的冒号用半角 :)。候选 JSON 里的 path/library 只是出处信息,用户问「这图哪个库的/文件叫什么」可以引用;Web 发图仍然只写 [表情: 描述],不要把路径贴进回复。' +
      '重要——[表情: ...] 标记仅在本机 DSH Web 网页聊天生效:如果当前是 QQ 机器人或其他非 Web 渠道(例如工具表里有 qqbot_send_file,或 @zaofan/dsh-qqbot 等使用 present / [MEDIA:image|...] 富媒体或自有发图工具的渠道),严禁在回复正文里再写 [表情: ...] 标记(否则会在发图后额外输出一行难看的括号描述),直接把挑中候选的 absPath(绝对路径)原样交给当前渠道的发图工具(如 qqbot_send_file 的 file_path)或按渠道富媒体格式发出,正文只写正常聊天文字;若 qqbot_send_file 返回路径白名单拒绝,提示用户在 dsh-qqbot 配置的 sendFile.extraRoots 里加上图库目录(通常是 ~/.dsh/meme-packs)。'
  }
  return chanceNote + imageNote + '用 send + path 发出。'
}
