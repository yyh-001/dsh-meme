/**
 * `learn_meme` 工具：AI 自动学表情包（用户附件或 http(s) URL → 自动识图 → 落盘「我的收藏」）。
 *
 * 相比旧版 `index.js`（B8 / S3 / ADR-002 修复）：
 * - 与 `webServer` 彻底解耦，无头 / 纯 QQ 环境下同样可注册与调用；
 * - URL 下载走 `safeFetch`（SSRF 防护，阻断模型/提示注入访问内网或云元数据）；
 * - 写入完成后显式 `registry.invalidate(...)` 并刷新 `activeStore`。
 */
import { defineTool } from '@deepseek-ai/dsh-tools'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { IMAGE_EXTS, ROUTE } from '../../shared/constants.js'
import { recognizeImageBytes } from '../media/recognize.js'
import { IMAGE_KEY_MIME, extByMime, sniffImageMime } from '../media/sniff.js'
import { safeFetch } from '../remote/ssrf.js'
import { openIndexWriter } from '../storage/sqlite-store.js'
import { registerToolWhenReady } from './register.js'

export const USER_PACK_ID = 'dsh-meme-user'
export const USER_PACK_NAME = '我的收藏(升级不丢)'

const VALID_TAG_RE = /^[a-z0-9_-]+$/
const LEARN_IMAGE_MAX = 8 * 1024 * 1024

function takeImageRefs(content, out) {
  if (!Array.isArray(content)) return
  for (const b of content) {
    if (b && b.type === 'image' && b.attachment) out.push(b.attachment)
    if (b && b.type === 'tool-result') takeImageRefs(b.content, out)
  }
}

/** 提取对话中用户发过的图片附件引用列表（默认学图取最后一张）。 */
export function userImageRefs(exec) {
  const out = []
  const agent = exec && exec.agent
  const inbox = agent && agent.inbox
  if (inbox) {
    for (const msg of [...(inbox.nextTurn || []), ...(inbox.nextStep || [])]) {
      takeImageRefs(msg && msg.content, out)
    }
  }
  const session = agent && agent.session
  if (session && typeof session.deriveMessages === 'function') {
    for (const msg of session.deriveMessages()) {
      if (msg && msg.role === 'user') takeImageRefs(msg.content, out)
    }
  }
  return out
}

/**
 * 注册 `learn_meme` 工具（不依赖 `webServer`）。
 */
export function registerLearnMemeTool(ctx, {
  registry,
  activeStore,
  ensureUserPack,
  recognizeSelection,
  getAdminDb,
  allowPrivateHosts,
}) {
  registerToolWhenReady(ctx, 'learn_meme', () => ctx.tools.register(defineTool({
    name: 'learn_meme',
    description: '把一张图片收录进表情包图库(自动学图)。' +
      '仅当用户明确要求收藏/收录/保存这张图时使用(如「收藏这个表情」「收进图库」)。' +
      '用户发表情/发图是斗图,不是收藏请求——不要自动收录,正常回应即可。' +
      '插件会自动识别图片内容(分类/描述/关键词)后存入「我的收藏」图库;tag/caption/keywords 可选,手动指定优先。' +
      '用户刚发的图片附件:直接调用即可,不必传 attachmentId(id 不会出现在 prompt 里,默认收录最近一张用户图)。也可用 attachmentId 或 http(s) imageUrl。',
    parameters: {
      attachmentId: { type: 'string', description: '可选。对话附件 id;不传则收录最近一张用户图片' },
      imageUrl: { type: 'string', description: '可选。图片 http(s) URL,与附件二选一' },
      tag: { type: 'string', description: '手动指定分类,如 angry/happy(可选,默认自动识别)' },
      caption: { type: 'string', description: '手动指定描述(可选,默认自动识别)' },
      keywords: { type: 'string', description: '手动指定搜索关键词,空格分隔(可选,默认自动识别)' },
    },
    output: {
      schema: { type: 'json' },
      render: (_args, value) => [{ type: 'text', text: value.message }],
    },
    async execute(args, exec) {
      const imageUrl = typeof args.imageUrl === 'string' ? args.imageUrl.trim() : ''
      const attachmentId = typeof args.attachmentId === 'string' ? args.attachmentId.trim() : ''
      let tag = typeof args.tag === 'string' ? args.tag.trim().toLowerCase() : ''
      let caption = String(args.caption || '').trim().slice(0, 200)
      let keywords = String(args.keywords || '').trim().slice(0, 200)
      try {
        let buf
        let mime
        let fileName
        let ext
        let refName = ''

        if (!imageUrl) {
          const refs = userImageRefs(exec)
          const ref = attachmentId
            ? refs.find((r) => String(r.attachmentId) === attachmentId)
            : refs[refs.length - 1]
          if (!ref) {
            return {
              ok: false,
              message: attachmentId
                ? '找不到附件 ' + attachmentId + '(必须是本次对话上传的图片)'
                : '对话里没有用户图片附件',
            }
          }
          const attachments = ctx.get && ctx.get('attachments')
          if (!attachments || typeof attachments.readImage !== 'function') {
            return { ok: false, message: '附件服务不可用,无法读取对话图片' }
          }
          const stored = await attachments.readImage(ref)
          buf = stored.data
          mime = sniffImageMime(buf) || String((stored.ref && stored.ref.mediaType) || '')
          ext = extByMime(mime)
          if (!ext) {
            const named = stored.ref && stored.ref.name && stored.ref.name.includes('.')
              ? '.' + stored.ref.name.split('.').pop().toLowerCase()
              : ''
            ext = IMAGE_EXTS.includes(named) ? named : '.jpg'
          }
          fileName = (stored.ref && stored.ref.name) || 'meme' + ext
          refName = String((stored.ref && stored.ref.name) || '')
        } else {
          if (!/^https?:\/\//i.test(imageUrl)) {
            return { ok: false, message: 'imageUrl 必须是 http(s) 链接' }
          }
          const res = await safeFetch(imageUrl, { timeoutMs: 15000, allowPrivateHosts })
          if (!res.ok) return { ok: false, message: '下载失败: HTTP ' + res.status }
          const ctype = String((res.headers && res.headers.get('content-type')) || '')
          const m = /image\/(jpeg|png|gif|webp)/.exec(ctype)
          const declared = m ? IMAGE_KEY_MIME[m[1]] : ''
          if (!declared) return { ok: false, message: '该 URL 不是图片(jpg/png/gif/webp)' }
          buf = Buffer.from(await res.arrayBuffer())
          if (buf.byteLength === 0 || buf.byteLength > LEARN_IMAGE_MAX) {
            return { ok: false, message: '图片大小超限(≤8MB)' }
          }
          mime = sniffImageMime(buf) || declared
          ext = extByMime(mime) || '.jpg'
          fileName = imageUrl.split('/').pop() || 'meme' + ext
        }

        if (buf.byteLength === 0 || buf.byteLength > LEARN_IMAGE_MAX) {
          return { ok: false, message: '图片大小超限(≤8MB)' }
        }

        let auto = false
        let animInfo = null
        if (!tag) {
          const sel = recognizeSelection()
          const r = await recognizeImageBytes(
            ctx.get && ctx.get('llm'),
            ctx.get && ctx.get('attachments'),
            sel,
            buf,
            mime,
            fileName,
          )
          auto = true
          animInfo = r.animation
          if (!tag) tag = r.tag
          if (!caption) caption = r.caption
          if (!keywords) keywords = r.keywords
        }
        if (!tag || !VALID_TAG_RE.test(tag)) {
          return { ok: false, message: '分类无效(tag 只能小写字母/数字/-/_),请手动指定 tag' }
        }

        const targetRoot = ensureUserPack()
        const redirected = resolve(targetRoot) !== resolve(activeStore.root)
        const gifFlattened = !imageUrl && /\.gif$/i.test(refName) && mime !== 'image/gif'
        const name = Date.now() + '_' + Math.floor(Math.random() * 1000) + ext
        const rel = 'memes/' + tag + '/' + name
        mkdirSync(join(targetRoot, 'memes', tag), { recursive: true })
        writeFileSync(join(targetRoot, rel), buf)

        const adminDb = !redirected && typeof getAdminDb === 'function' ? getAdminDb() : null
        if (adminDb) {
          adminDb.prepare('INSERT INTO memes (path, tag, file_name, caption, keywords, mtime, captioned_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
            .run(rel, tag, name, caption, keywords, Date.now(), Date.now())
        } else {
          const w = openIndexWriter(targetRoot)
          try {
            w.prepare('INSERT INTO memes (path, tag, file_name, caption, keywords, mtime, captioned_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
              .run(rel, tag, name, caption, keywords, Date.now(), Date.now())
          } finally {
            try { w.close() } catch { /* 已关闭 */ }
          }
        }

        if (registry) registry.invalidate(USER_PACK_ID)
        if (!redirected && registry) registry.invalidate(activeStore.root)
        if (typeof activeStore.refresh === 'function') activeStore.refresh()

        return {
          ok: true,
          path: rel,
          tag,
          url: ROUTE + '/' + (redirected ? USER_PACK_ID + '/' : '') + rel,
          message: '已收录: [' + tag + '] ' + (caption || name) +
            (auto ? ' (AI 自动识别' + (animInfo ? ',动图 ' + animInfo.frameCount + ' 帧' + (animInfo.filmstrip ? ',已抽帧给模型' : '') : '') + ')' : '') +
            ' → ' + rel +
            ';已存入「' + USER_PACK_NAME + '」图库' +
            (gifFlattened ? ';注意:这张 GIF 在聊天上传时已被压成单帧,想保留动画请用设置面板上传,或把 GIF 文件放进图库目录后点「扫描新增」' : ''),
        }
      } catch (error) {
        return { ok: false, message: '收录失败: ' + (error instanceof Error ? error.message : String(error)) }
      }
    },
  })))
}
