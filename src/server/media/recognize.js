/**
 * AI 视觉识图与宿主模型目录查询。
 *
 * - `recognizeImageBytes`: 调宿主多模态 LLM 识别表情包（GIF 动图自动抽帧拼胶片条），
 *   返回 `{ tag, caption, keywords, animation }`；
 * - `recognizeCatalog`: 枚举宿主所有 provider 与模型及其图片输入能力，供设置页下拉框使用。
 */
import {
  ANIM_DEFAULT_FRAMES,
  animationModelNote,
  buildAnimationFilmstrip,
  detectAnimation,
} from './anim.js'

const RECOGNIZE_PROMPT =
  '你是表情包分类助手。识别这张表情包图片,只输出 JSON(不要任何其他文字):\n' +
  '{"tag":"分类(小写英文,参考: angry生气 happy开心 sad难过 shy害羞 confused困惑 surprised惊讶 sleep睡觉 work上班 like喜欢 see看看 meow喵喵 speechless无语),选最贴切的一个",' +
  '"caption":"一句话中文描述这张图表达的情绪/梗",' +
  '"keywords":"4-6个中文搜索词,空格分隔,优先包含2-3个聊天高频口语/使用场景词(如 摸鱼 安慰 敷衍 贴贴 吃瓜 无语 破防 摆烂 社恐)"}\n'

/**
 * 识别表情包图片字节 → `{ tag, caption, keywords, animation }`。
 *
 * @param {object} llm 宿主 `ctx.get('llm')` 服务
 * @param {object} attachments 宿主 `ctx.get('attachments')` 服务
 * @param {{provider?: string, model?: string} | null} sel 使用的 provider/model
 * @param {Buffer} buf 图片原始字节
 * @param {string} mime 图片 MIME
 * @param {string} [fileName='meme'] 原始文件名
 */
export async function recognizeImageBytes(llm, attachments, sel, buf, mime, fileName = 'meme') {
  const provider = sel && sel.provider
  const model = sel && sel.model
  if (!llm || !provider || !model) throw new Error('未配置模型,无法识图')

  const info = await llm.resolveModelInfo(provider, model)
  const modalities = info && info.inputModalities
  if (!Array.isArray(modalities) || !modalities.includes('image')) {
    throw new Error('当前模型「' + model + '」不支持图片输入,无法识图')
  }

  // 先 materialize 默认配置(reasoningEffort 等),避免 stream 时配置比对不一致报错
  const base = await llm.resolveCallConfig({ provider, model, maxTokens: 4096 })
  const prepared = await llm.prepareCall(base)

  const anim = detectAnimation(buf)
  const strip = anim && anim.format === 'gif'
    ? buildAnimationFilmstrip(buf, { maxFrames: ANIM_DEFAULT_FRAMES })
    : null
  const animNote = anim ? animationModelNote(anim, strip) : ''
  const textPart = { type: 'text', text: animNote ? RECOGNIZE_PROMPT + '\n\n' + animNote : RECOGNIZE_PROMPT }

  if (!attachments || typeof attachments.saveImage !== 'function') {
    throw new Error('附件服务不可用,无法发送图片给模型识图')
  }

  let imagePart
  if (strip) {
    const rawName = fileName || 'meme'
    const dot = rawName.lastIndexOf('.')
    const baseName = dot > 0 ? rawName.slice(0, dot) : 'meme'
    imagePart = {
      type: 'image',
      attachment: await attachments.saveImage({
        data: strip.png,
        mediaType: 'image/png',
        name: baseName + '-frames.png',
      }),
    }
  } else {
    imagePart = {
      type: 'image',
      attachment: await attachments.saveImage({ data: buf, mediaType: mime, name: fileName }),
    }
  }

  let out = ''
  let reason = ''
  for await (const chunk of prepared.stream({ ...base, messages: [{ role: 'user', content: [textPart, imagePart] }] })) {
    if (chunk.type === 'text-delta') out += chunk.text
    else if (chunk.type === 'reasoning-delta') reason += chunk.text
    else if (chunk.type === 'finish' && chunk.reason && chunk.reason.kind === 'error') {
      const failure = chunk.reason.failure
      throw new Error('模型调用失败: ' + ((failure && failure.message) || JSON.stringify(failure)))
    }
  }

  // 思考型模型可能把 JSON 写在 reasoning 里,正文为空时兜底解析
  const m = /\{[\s\S]*\}/.exec(out) || /\{[\s\S]*\}/.exec(reason)
  if (!m) throw new Error('模型未返回有效 JSON')
  const parsed = JSON.parse(m[0])
  const tag = String(parsed.tag || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 20)
  const caption = String(parsed.caption || '').trim().slice(0, 200)
  const keywords = String(parsed.keywords || '').trim().slice(0, 200)
  if (!tag) throw new Error('模型未给出分类')

  return {
    tag,
    caption,
    keywords,
    animation: anim
      ? { format: anim.format, frameCount: anim.frameCount, totalMs: anim.totalMs, filmstrip: !!strip }
      : null,
  }
}

/**
 * 识图模型下拉目录:列出宿主所有 provider 与模型及其图片输入能力。
 * 单个 provider 列不出来不影响其它 provider;没有 llm 服务时返回空目录。
 *
 * @param {object | null | undefined} llm 宿主 `ctx.get('llm')`
 * @param {{provider?: string, model?: string} | null} [defaultSelection=null]
 */
export async function recognizeCatalog(llm, defaultSelection = null) {
  const listProviders = llm && typeof llm.listProviders === 'function' ? llm.listProviders() : []
  const providers = []
  for (const p of Array.isArray(listProviders) ? listProviders : []) {
    const id = String((p && p.id) || '').trim()
    if (!id) continue
    let models = []
    try {
      const list = typeof llm.listModels === 'function' ? await llm.listModels(id) : []
      models = (Array.isArray(list) ? list : [])
        .map((m) => ({
          id: String((m && m.id) || '').trim(),
          name: String((m && m.name) || (m && m.id) || '').trim(),
          // 三态:true/false = 宿主明确支持/不支持图片;null = 未知
          image: Array.isArray(m && m.inputModalities) ? m.inputModalities.includes('image') : null,
        }))
        .filter((m) => m.id)
    } catch { /* 单个 provider 目录拉不到时跳过 */ }
    if (models.length) {
      providers.push({
        id,
        name: String((p && p.name) || id).trim() || id,
        models,
      })
    }
  }
  const def = defaultSelection && defaultSelection.provider && defaultSelection.model
    ? { provider: String(defaultSelection.provider), model: String(defaultSelection.model) }
    : null
  return { providers, defaultSelection: def }
}
