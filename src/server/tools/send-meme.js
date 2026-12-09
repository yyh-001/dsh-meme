/**
 * `send_meme` 工具注册与执行。
 *
 * - 使用 `prompt-builder.js` 统一生成末尾发图指导文案；
 * - 新增可选 `packId` 参数（多图库启用时可在特定画风/IP 中检索）；
 * - 记录返回候选的 `(caption -> url)` 到 `recentCaptionUrls`（LRU 上限 200），供 Web 装饰器消除跨库同描述碰撞；
 * - 限制 `preparePaths`（QQ 缩图）并发度为 2，避免 8 路并发 GIF 重编码阻塞宿主事件循环。
 */
import { defineTool } from '@deepseek-ai/dsh-tools'
import { ROUTE } from '../../shared/constants.js'
import { normalizeSendMode } from '../config/settings-store.js'
import { IM_CHANNEL_LABELS, imDeliveryToolOf } from '../delivery/channel.js'
import { buildHowToSendHint } from '../delivery/prompt-builder.js'
import { MOOD_DICT } from '../search/mood.js'

const PREPARE_CONCURRENCY = 2

function clampLimit(n) {
  const x = typeof n === 'number' ? n : Number(n)
  if (!Number.isFinite(x)) return 8
  return Math.max(1, Math.min(20, Math.floor(x)))
}

/** 受限并发 map（默认并发 2，保持结果顺序不变）。 */
async function mapWithConcurrency(items, concurrency, worker) {
  const out = new Array(items.length)
  if (items.length === 0) return out
  let next = 0
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (next < items.length) {
      const idx = next++
      out[idx] = await worker(items[idx], idx)
    }
  })
  await Promise.all(runners)
  return out
}

/** 构造用于 Web 装饰器精确消歧的相对图片 URL（与 `GET ?packId=all` 同形）。 */
function memeUrlOf(row) {
  const packId = String((row && row.packId) || '').trim()
  const rawPath = String((row && row.path) || '').trim()
  if (!rawPath) return ''
  const rel = packId && rawPath.startsWith(packId + '/') ? rawPath.slice(packId.length + 1) : rawPath
  const encodedRel = rel.split('/').map(encodeURIComponent).join('/')
  return packId ? ROUTE + '/' + packId + '/' + encodedRel : ROUTE + '/' + encodedRel
}

/** 注册 `send_meme` 工具。 */
export function registerSendMemeTool(ctx, memes, sendImage, urlPrefix = null, options = {}) {
  const webMode = !sendImage && !!urlPrefix
  const imChannelOf = typeof options.imChannelOf === 'function' ? options.imChannelOf : null
  const deliveryToolOf = typeof options.deliveryToolOf === 'function'
    ? options.deliveryToolOf
    : (channel) => imDeliveryToolOf(channel)
  const imReady = options.imReady === true
  const prepareSendPath = typeof options.prepareSendPath === 'function' ? options.prepareSendPath : null
  const toolImageOf = typeof options.toolImageOf === 'function' ? options.toolImageOf : null
  const remoteRenderOf = typeof options.remoteRenderOf === 'function' ? options.remoteRenderOf : null
  const sendModeOf = typeof options.sendMode === 'function' ? options.sendMode : () => 'auto'
  const proactiveGateOf = typeof options.proactiveGate === 'function' ? options.proactiveGate : null
  const tagStatsOf = typeof options.tagStats === 'function' ? options.tagStats : () => null
  const recentCaptionUrls = options.recentCaptionUrls || (memes && memes.recentCaptionUrls) || null
  const exposureTracker = options.exposureTracker || (memes && memes.exposureTracker) || null
  const resolveAgentRouteContext = typeof options.resolveAgentRouteContext === 'function'
    ? options.resolveAgentRouteContext
    : null
  const enabledPacksOf = typeof options.enabledPacksMeta === 'function'
    ? options.enabledPacksMeta
    : (memes && typeof memes.enabledPacksMeta === 'function' ? (overridePackIds) => memes.enabledPacksMeta(overridePackIds) : () => [])

  const chanceBlockedFor = (session) => {
    if (!proactiveGateOf) return false
    try { return proactiveGateOf(session) === false } catch { return false }
  }

  const tagHint = (overridePackIds = null) => {
    try {
      const stats = tagStatsOf(overridePackIds)
      if (Array.isArray(stats) && stats.length > 0) {
        const top = stats.slice(0, 15).map((s) => s.tag + '(' + s.count + ')').join(' / ')
        return '当前启用图库里的分类(按张数): ' + top
      }
    } catch { /* 统计失败退回字典 */ }
    return '情绪字典: ' + MOOD_DICT
  }

  let enabledNote = ''
  try {
    const enabledList = enabledPacksOf()
    if (Array.isArray(enabledList) && enabledList.length > 1) {
      const brief = enabledList.slice(0, 8).map((p) => p.id + '(' + p.name + ')').join('、')
      enabledNote = '当前已启用多个图库(' + brief + '),如需限定画风可用 packId 参数指定。'
    }
  } catch { /* ignore */ }

  const parameters = {
    tag: {
      type: 'string',
      description: '情绪范围(可选): ' + MOOD_DICT + '。只给 tag = 在该情绪里随机抽;tag + query = 在该情绪里按关键词筛。',
    },
    query: {
      type: 'string',
      description: '关键词(可选,想找特定的图就用它): 按 caption/关键词/图名子串搜,比只抽情绪准。中文词,空格分隔多个(如「猫」「生气 猫」「无语」);整词没命中会自动拆词重试。没给 tag 时,搜不到也会拿它推断情绪。',
    },
    packId: {
      type: 'string',
      description: '可选。限定只在指定图库 id 中搜图/抽图(多图库启用时用于指定特定画风或角色包)。',
    },
    limit: {
      type: 'number',
      description: '本次返回几张候选(1-20,默认 8)。拿不准就多抽点;不满意再 search 换一批。',
    },
  }
  if (!webMode || toolImageOf) {
    parameters.action = {
      type: 'string',
      enum: ['search', 'send'],
      description: 'search: 按情绪或关键词取候选; send: 发送挑中的 path',
    }
    parameters.path = {
      type: 'string',
      description: 'send 时要发的图路径(来自 search 候选列表;磁盘绝对路径,也兼容旧的包前缀/相对格式)',
    }
  }

  ctx.tools.register(defineTool({
    name: 'send_meme',
    description: '发一张表情包。两种搜法:①只给 tag(情绪)→ 从该情绪里随机抽;②给 query(关键词)→ 在 caption/关键词/图名里搜,想找特定的图(「猫」「比心」「摸鱼」)就用这个;两个都给 = 在该情绪里按关键词筛,最准。' +
      '流程:给 tag/query → 系统返回若干张候选(带 caption,数量用 limit 自己定) → 看描述觉得贴就发;不满意再 search 换一批,还不行就换词/换情绪或回文字。' +
      '情绪字典: ' + MOOD_DICT + '。' +
      enabledNote +
      (webMode
        ? (imReady
            ? '发送方式看工具结果里的「发图」说明:Web 聊天把 [表情: 描述] 原样写进回复(描述抄候选原文,不要带网址;标记里的冒号用半角 :);IM/QQ 渠道把候选 path 传给对应的原生图片投递工具(dsh-im 为 dsh_im_return_file,OneBot 为 qq_send_image),不要写 [表情: ...] 标记。'
            : '发送方式看工具结果里的「发图」说明:Web 聊天把 [表情: 描述] 原样写进回复(描述必须抄候选原文,不要带网址;标记里的冒号用半角 :);如果结果说明要求用原生图片投递工具(IM/QQ 渠道),把候选 path 原样传给该工具,不要写 [表情: ...] 标记。')
        : '两步:search 看候选,再用 send + path 发出。') +
      (toolImageOf ? '远程客户端渲染时没有前端配图器:[表情: 描述] 在那边只会显示成一行文字,所以工具结果可能要求你改用 send + path,图会随工具结果直接送达。' : '') +
      '发送方式以设置里的「发送方式」下拉框为准(自动/纯文字/图片),每次结果里的「发图」说明会告诉你怎么发。' +
      '气氛对了就主动发;发完短接,让图自己说话。',
    parameters,
    output: {
      schema: { type: 'json' },
      render: (_args, value) => {
        const content = [{ type: 'text', text: String(value && value.message != null ? value.message : '') }]
        const image = value && value.image
        if (image && image.attachmentId) {
          content.push({
            type: 'image',
            attachment: {
              attachmentId: image.attachmentId,
              mediaType: image.mediaType,
              bytes: image.bytes,
              width: image.width,
              height: image.height,
              ...(image.name === undefined ? {} : { name: image.name }),
            },
          })
        }
        return content
      },
    },
    async execute(args, exec) {
      const query = typeof args.query === 'string' ? args.query.trim() : ''
      const tag = typeof args.tag === 'string' ? args.tag.trim().toLowerCase() : ''
      const packId = typeof args.packId === 'string' ? args.packId.trim() : ''
      const path = typeof args.path === 'string' ? args.path.trim() : ''
      const limit = clampLimit(args.limit)
      const sendMode = normalizeSendMode(sendModeOf())
      const textMode = sendMode === 'text'
      const imageMode = sendMode === 'image'

      let remoteDelivery = false
      if (!textMode && !sendImage && toolImageOf && remoteRenderOf) {
        try { remoteDelivery = remoteRenderOf() === true } catch { remoteDelivery = false }
      }
      const action = (webMode && !remoteDelivery) ? 'search' : (args.action === 'send' ? 'send' : 'search')
      const chanceBlocked = !textMode && !imageMode && chanceBlockedFor(exec?.agent?.session)

      if (action === 'send') {
        if (textMode) {
          return { ok: false, message: '当前发送方式是「纯文字」,不发图片;直接用文字接梗/描述即可' }
        }
        if (!path) {
          return { ok: false, message: 'send 需要 path——先 search 看候选,再挑一张发' }
        }
        let absolute
        try {
          absolute = memes.resolveStored(path)
        } catch {
          return { ok: false, message: '未知路径: ' + path + ' —— 用 search 的候选 path' }
        }
        if (prepareSendPath) {
          try {
            const prepared = await prepareSendPath(absolute, { mode: 'direct' })
            if (typeof prepared === 'string' && prepared) absolute = prepared
          } catch { /* 缩图失败按原图发送 */ }
        }
        if (sendImage) {
          try {
            sendImage(absolute)
            if (exposureTracker) exposureTracker.recordSent(path)
            return { ok: true, message: '已发送表情包', path }
          } catch (error) {
            return { ok: false, message: '发送失败: ' + (error instanceof Error ? error.message : String(error)) }
          }
        }
        if (remoteDelivery) {
          let image = null
          try { image = await toolImageOf(absolute) } catch { image = null }
          if (image) {
            if (exposureTracker) exposureTracker.recordSent(path)
            return {
              ok: true,
              mode: 'image',
              path,
              image,
              message: '表情包已经作为图片随这次工具结果发给用户了(附件形式,不依赖 [表情: 描述] 配图)。' +
                '回复正文只写普通文字:不要写 [表情: ...] 或 [任何描述] 方括号标记、不要贴本地路径、不要写 markdown 图片;一两句接梗即可。',
            }
          }
          return {
            ok: false,
            message: '这张图没能转成附件(宿主附件服务不可用,或图片格式/大小不合规):这一轮改用文字接梗。' +
              '当前回复由远程客户端渲染,不要写 [表情: ...] 标记——它在那一边不会变成图片。',
          }
        }
        if (webMode) {
          return {
            ok: false,
            message: '当前是本机 Web 聊天,不需要 send:把候选的 [表情: 描述] 原样写进回复即可,前端会配图。',
          }
        }
        return { ok: false, message: '没有可用发送通道: ' + absolute }
      }

      const imChannel = !sendImage && imChannelOf ? imChannelOf(exec?.agent?.session) : null
      const imMode = !textMode && !sendImage && !!imChannel
      const remoteMode = remoteDelivery && !imMode
      const imLabel = imMode ? (IM_CHANNEL_LABELS[imChannel] || 'IM') : ''
      const delivery = imMode ? deliveryToolOf(imChannel) : null

      const captionOf = (m) => String(m.caption || m.file_name || '').slice(0, 80)
      /** 可直接粘贴的标记:与 lines() 里的候选行逐字一致(半角冒号 + 空格,issue #80) */
      const tokenOf = (caption) => '[表情: ' + caption + ']'
      const absolutePathOf = (m) => {
        try { return memes.resolveStored(m.path) } catch { return String(m.path || '') }
      }
      const libraryOf = (m) => String(m.packName || m.packId || '')

      const preparePaths = async (rows, mode, channel) => {
        if (!prepareSendPath || textMode) return rows.map(absolutePathOf)
        return mapWithConcurrency(rows, PREPARE_CONCURRENCY, async (m) => {
          const abs = absolutePathOf(m)
          try {
            const prepared = await prepareSendPath(abs, { mode, channel: channel || '' })
            return typeof prepared === 'string' && prepared ? prepared : abs
          } catch {
            return abs
          }
        })
      }

      const recordRecentUrls = (rows) => {
        if (!recentCaptionUrls || textMode) return
        for (const m of rows) {
          const cap = captionOf(m)
          const url = memeUrlOf(m)
          if (cap && url) recentCaptionUrls.record(cap, url)
        }
      }

      const lines = (rows, paths) => rows.map((m, i) => {
        const caption = captionOf(m)
        const sendable = paths[i] || absolutePathOf(m)
        if (textMode) return (i + 1) + '. 描述=' + caption + ' | 分类=' + m.tag
        if (imMode || remoteMode) return (i + 1) + '. path=' + sendable + ' | 分类=' + m.tag + ' | 描述=' + caption
        return webMode
          ? (i + 1) + '. [表情: ' + caption + ']'
          : (i + 1) + '. path=' + absolutePathOf(m) + ' | [' + m.tag + '] ' + caption
      })

      const hits = (rows, paths) => {
        const sendable = (i) => paths[i] || absolutePathOf(rows[i])
        if (textMode) return rows.map((m) => ({ tag: m.tag, caption: captionOf(m), library: libraryOf(m) }))
        if (imMode || remoteMode) return rows.map((m, i) => ({ path: sendable(i), tag: m.tag, caption: captionOf(m), library: libraryOf(m) }))
        return webMode
          ? rows.map((m, i) => {
            const caption = captionOf(m)
            return {
              token: tokenOf(caption),
              caption,
              path: absolutePathOf(m),
              absPath: sendable(i),
              library: libraryOf(m),
            }
          })
          : rows.map((m, i) => ({ path: absolutePathOf(m), absPath: sendable(i), tag: m.tag, caption: m.caption, library: libraryOf(m) }))
      }

      const howToSend = buildHowToSendHint({
        textMode,
        imageMode,
        remoteMode,
        imMode,
        webMode,
        chanceBlocked,
        imLabel,
        delivery,
      })

      const routeBinding = resolveAgentRouteContext ? resolveAgentRouteContext(exec) : null
      const overridePackIds = !packId && routeBinding && routeBinding.matchedRule
        ? routeBinding.enabledPackIds
        : null
      const searchOpts = packId
        ? { packId }
        : (overridePackIds ? { overridePackIds } : {})
      const pathMode = (imMode || remoteMode) ? 'im' : (webMode ? 'web' : 'direct')

      let keywordMiss = ''
      if (query) {
        const found = typeof memes.searchAsync === 'function'
          ? await memes.searchAsync(query, limit, tag, searchOpts)
          : memes.search(query, limit, tag, searchOpts)
        if (found.memes.length > 0) {
          recordRecentUrls(found.memes)
          const paths = await preparePaths(found.memes, pathMode, imChannel)
          // message 排在 hits 之前(issue #80):模型先读到「发图」说明再去读候选 JSON
          return {
            ok: true,
            mode: 'keyword',
            query: found.query,
            message: '关键词「' + found.query + '」命中 ' + found.memes.length + ' 张' +
              (tag ? '(限在情绪 ' + tag + ' 里)' : '') +
              (packId ? '(限在图库 ' + packId + ' 里)' : '') +
              '。看 caption 贴就发;不满意再 search(换词或加大 limit)。' +
              howToSend + '\n' + lines(found.memes, paths).join('\n'),
            hits: hits(found.memes, paths),
            tags: found.tags,
          }
        }
        if (found.reason) return { ok: false, message: found.reason }
        keywordMiss = '关键词「' + (found.query || query) + '」没找到图(caption/关键词里没有这几个词)。'
      }

      const { mood, memes: candidates, tags, reason } = memes.sampleMood(tag, query, limit, searchOpts)
      if (!mood) {
        return {
          ok: false,
          message: reason || (keywordMiss + ' 要么换个更常见的词,要么给个情绪 tag。' + tagHint(overridePackIds)),
        }
      }
      if (candidates.length === 0) {
        return {
          ok: false,
          message: reason || (keywordMiss + '情绪「' + mood + '」下也没有图。换一个: ' + tagHint(overridePackIds)),
        }
      }
      recordRecentUrls(candidates)
      const paths = await preparePaths(candidates, pathMode, imChannel)
      // 同上:hits 放在 message 之后,「发图」说明先于候选 JSON 出现(issue #80)
      return {
        ok: true,
        mode: 'mood',
        mood,
        message: (keywordMiss ? keywordMiss + '下面按情绪抽:' : '') +
          '情绪 ' + mood + ' 随机 ' + candidates.length + ' 张。看 caption 贴就发;不满意再 search 同一 tag 换一批(可加大 limit)。' +
          howToSend + '\n' + lines(candidates, paths).join('\n'),
        hits: hits(candidates, paths),
        tags,
      }
    },
  }))
}
