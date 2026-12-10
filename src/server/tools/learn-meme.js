/**
 * `learn_meme` 工具：AI 自动学表情包（本地 filePath / http(s) URL / 用户附件 → 自动识图 → 落盘「我的收藏」或指定自建用户图库）。
 *
 * 安全与边界（B8 / S3 / ADR-002 / #65 / #91）：
 * - 与 `webServer` 彻底解耦，无头 / 纯 QQ 环境下同样可注册与调用；
 * - URL 下载走 `safeFetch`（SSRF 防护，阻断模型/提示注入访问内网或云元数据）；
 * - 本地 `filePath` 先做 `realpath` 符号链接解析再校验，拦截敏感系统目录与 `~/.dsh` / `dshDataDir()` 凭证目录，
 *   仅接受 1B–8MB 常规文件并经文件头魔数嗅探确认 `jpg/png/gif/webp`；
 * - 不传 `packId` 时严格默认落「我的收藏」（`dsh-meme-user`）；传 `packId` 时校验合法 slug，
 *   严格拒绝写入内置包与订阅/市场只读包，按需通过 `ensurePackAt` 新建并启用用户自建图库；
 * - 写入完成后显式 `registry.invalidate(...)` 并按需刷新 `activeStore`。
 */
import { defineTool } from '@deepseek-ai/dsh-tools'
import {
  closeSync,
  constants as fsConstants,
  fstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { basename, isAbsolute, join, relative, resolve } from 'node:path'
import { IMAGE_EXTS, ROUTE } from '../../shared/constants.js'
import { recognizeImageBytes } from '../media/recognize.js'
import { IMAGE_KEY_MIME, extByMime, sniffImageMime } from '../media/sniff.js'
import { safeFetch } from '../remote/ssrf.js'
import { ensurePackAt } from '../storage/pack-ops.js'
import { defaultPacksDir, dshDataDir, enabledPackIds } from '../storage/paths.js'
import { openIndexWriter } from '../storage/sqlite-store.js'
import { registerToolWhenReady } from './register.js'

export const USER_PACK_ID = 'dsh-meme-user'
export const USER_PACK_NAME = '我的收藏(升级不丢)'

const VALID_TAG_RE = /^[a-z0-9_-]+$/
const VALID_PACK_ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/i
const VALID_NEW_PACK_ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/
const LEARN_IMAGE_MAX = 8 * 1024 * 1024

const SENSITIVE_PATH_PATTERNS = [
  /^\/\//,
  /^\/(?:private\/)?(etc|proc|sys|dev|boot)(\/|$)/i,
  /^\/(?:private\/)?(var\/run|run\/secrets)(\/|$)/i,
  /(^|\/)(\.ssh|\.gnupg|\.aws|\.kube|\.dsh)(\/|$)/i,
  /^[a-z]:\/(windows\/system32|windows\/syswow64)(\/|$)/i,
  /(^|\/)dsh-expression\.json$/i,
]

function isSameOrInside(targetPath, baseDir) {
  if (!targetPath || !baseDir) return false
  const target = resolve(targetPath)
  const base = resolve(baseDir)
  const rel = process.platform === 'win32'
    ? relative(base.toLowerCase(), target.toLowerCase())
    : relative(base, target)
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

function collectSensitiveDirs(extraBlockedDirs = []) {
  const sysRoot = process.platform === 'win32'
    ? String(process.env.SystemRoot || process.env.WINDIR || '').trim()
    : ''
  const rawDirs = [
    dshDataDir(),
    join(homedir(), '.dsh'),
    join(homedir(), '.ssh'),
    ...(sysRoot ? [join(sysRoot, 'System32'), join(sysRoot, 'SysWOW64')] : []),
    ...(Array.isArray(extraBlockedDirs) ? extraBlockedDirs : []),
  ]
  const dirs = new Set()
  for (const dir of rawDirs) {
    const clean = String(dir || '').trim()
    if (!clean) continue
    const abs = resolve(clean)
    dirs.add(abs)
    try {
      dirs.add(realpathSync(abs))
    } catch { /* 目录尚未创建时仅保留解析后的逻辑路径 */ }
  }
  return [...dirs]
}

/** 判断路径是否落入敏感系统目录、凭证目录（如 ~/.ssh / ~/.dsh / dshDataDir()）或敏感配置文件。 */
export function isSensitiveLocalPath(p, extraBlockedDirs = []) {
  const raw = String(p || '')
  if (!raw || raw.includes('\0')) return true
  const norm = raw.replace(/\\/g, '/')
  if (SENSITIVE_PATH_PATTERNS.some((re) => re.test(norm))) return true
  const abs = resolve(raw)
  const absNorm = abs.replace(/\\/g, '/')
  if (SENSITIVE_PATH_PATTERNS.some((re) => re.test(absNorm))) return true
  for (const dir of collectSensitiveDirs(extraBlockedDirs)) {
    if (isSameOrInside(abs, dir)) return true
  }
  return false
}

/**
 * 校验并读取本地图片文件：
 * 先对输入路径与 `realpathSync` 后的真实路径双重拦截敏感目录（防 symlink 逃逸），
 * 再校验常规文件（拒绝目录/设备/FIFO）、1B–8MB 大小上限与文件头魔数（仅放行 jpg/png/gif/webp）。
 *
 * @param {string} rawPath
 * @param {{ blockedDirs?: string[] }} [options]
 * @returns {{ ok: true, buf: Buffer, mime: string, ext: string, fileName: string, realPath: string } | { ok: false, message: string }}
 */
export function readValidatedLocalImage(rawPath, options = {}) {
  const trimmed = String(rawPath || '').trim()
  if (!trimmed || trimmed.includes('\0')) {
    return { ok: false, message: 'filePath 无效' }
  }
  const blockedDirs = Array.isArray(options && options.blockedDirs) ? options.blockedDirs : []
  const abs = resolve(trimmed)
  if (isSensitiveLocalPath(trimmed, blockedDirs) || isSensitiveLocalPath(abs, blockedDirs)) {
    return { ok: false, message: '拒绝读取敏感路径: ' + abs }
  }

  let realPath
  try {
    realPath = realpathSync(abs)
  } catch {
    return { ok: false, message: '找不到本地图片文件: ' + abs }
  }
  if (isSensitiveLocalPath(realPath, blockedDirs)) {
    return { ok: false, message: '拒绝读取敏感路径(符号链接目标受限): ' + abs }
  }

  let st
  try {
    st = statSync(realPath)
  } catch {
    return { ok: false, message: '无法读取文件状态: ' + abs }
  }
  if (!st.isFile()) {
    return { ok: false, message: 'filePath 必须是常规文件(拒绝目录/设备/FIFO): ' + abs }
  }
  if (st.size < 1 || st.size > LEARN_IMAGE_MAX) {
    return { ok: false, message: '图片大小超限(需在 1B–8MB 之间)' }
  }

  let fd
  let buf
  try {
    const openFlags = process.platform === 'win32'
      ? fsConstants.O_RDONLY
      : (fsConstants.O_RDONLY | (fsConstants.O_NONBLOCK || 0))
    fd = openSync(realPath, openFlags)
    const fst = fstatSync(fd)
    if (!fst.isFile()) {
      return { ok: false, message: 'filePath 必须是常规文件(拒绝目录/设备/FIFO): ' + abs }
    }
    if (fst.size < 1 || fst.size > LEARN_IMAGE_MAX) {
      return { ok: false, message: '图片大小超限(需在 1B–8MB 之间)' }
    }
    buf = readFileSync(fd)
  } catch {
    return { ok: false, message: '无法读取本地图片文件: ' + abs }
  } finally {
    if (fd !== undefined) {
      try { closeSync(fd) } catch { /* ignore */ }
    }
  }
  if (buf.byteLength < 1 || buf.byteLength > LEARN_IMAGE_MAX) {
    return { ok: false, message: '图片大小超限(需在 1B–8MB 之间)' }
  }
  const mime = sniffImageMime(buf)
  if (!mime) {
    return { ok: false, message: '该本地文件不是有效图片(仅支持 jpg/png/gif/webp)' }
  }
  const ext = extByMime(mime) || '.png'
  return {
    ok: true,
    buf,
    mime,
    ext,
    fileName: basename(realPath) || ('meme' + ext),
    realPath,
  }
}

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
  isVolatileRoot,
  settingsStore,
  packsDirNow,
  activePackId,
  listAllPacks,
  enablePack,
  blockedDirs,
  embeddingManager,
  recognizeSelection,
  getAdminDb,
  recentCaptionUrls,
  allowPrivateHosts,
}) {
  const localBlockedDirs = Array.isArray(blockedDirs) ? blockedDirs : []
  const rememberCaptionUrl = (caption, url) => {
    if (!caption || !url || !recentCaptionUrls) return
    if (typeof recentCaptionUrls.record === 'function') recentCaptionUrls.record(caption, url)
    else if (typeof recentCaptionUrls.remember === 'function') recentCaptionUrls.remember(caption, url)
  }

  const activePackIdOf = () => {
    if (typeof activePackId === 'function') return activePackId()
    const s = settingsStore && typeof settingsStore.read === 'function' ? settingsStore.read() : {}
    if (s && s.packId) return String(s.packId)
    const packs = typeof listAllPacks === 'function' ? listAllPacks() : []
    const hit = Array.isArray(packs) && activeStore && activeStore.root
      ? packs.find((p) => p && p.path && resolve(p.path) === resolve(activeStore.root))
      : null
    return hit ? String(hit.id || '') : ''
  }

  const planTargetPack = (requestedPackId, packName) => {
    if (!requestedPackId) {
      return {
        ok: true,
        packId: USER_PACK_ID,
        packName: USER_PACK_NAME,
        useDefaultUserPack: true,
        needCreate: false,
      }
    }
    if (!VALID_PACK_ID_RE.test(requestedPackId)) {
      return {
        ok: false,
        message: 'packId 格式无效(仅允许字母/数字开头，包含字母/数字/-/_，长度 1–64)',
      }
    }
    const lowerId = requestedPackId.toLowerCase()
    if (lowerId === USER_PACK_ID) {
      return {
        ok: true,
        packId: USER_PACK_ID,
        packName: USER_PACK_NAME,
        useDefaultUserPack: true,
        needCreate: false,
      }
    }

    const existingPacks = typeof listAllPacks === 'function' ? listAllPacks() : []
    const found = Array.isArray(existingPacks)
      ? (existingPacks.find((p) => p && p.id === requestedPackId)
        || existingPacks.find((p) => p && typeof p.id === 'string' && p.id.toLowerCase() === lowerId))
      : null
    const remoteSubs = settingsStore && typeof settingsStore.read === 'function'
      ? settingsStore.read().remoteSubs
      : null
    const isRemoteSubId = Array.isArray(remoteSubs)
      && remoteSubs.some((s) => s && String(s.id || '').trim().toLowerCase() === lowerId)

    if (found) {
      const foundDir = found.path || found.root
      const readOnly = found.source === 'bundled'
        || found.builtin === true
        || found.source === 'remote'
        || isRemoteSubId
        || (typeof isVolatileRoot === 'function' && foundDir && isVolatileRoot(foundDir))
      if (readOnly) {
        return {
          ok: false,
          message: '图库「' + (found.name || found.id) + '」(' + found.id + ')是只读图库(内置或订阅/市场包),不能直接写入;请改用自定义用户图库 packId 或省略 packId 存入「我的收藏」。',
        }
      }
      if (!foundDir) {
        return { ok: false, message: '图库「' + (found.name || found.id) + '」路径无效' }
      }
      return {
        ok: true,
        packId: found.id,
        packName: found.name || found.id,
        root: foundDir,
        useDefaultUserPack: false,
        needCreate: false,
      }
    }

    if (isRemoteSubId) {
      return {
        ok: false,
        message: '图库「' + requestedPackId + '」是只读图库(内置或订阅/市场包),不能直接写入;请改用自定义用户图库 packId 或省略 packId 存入「我的收藏」。',
      }
    }
    if (!VALID_NEW_PACK_ID_RE.test(requestedPackId)) {
      return {
        ok: false,
        message: '新建图库 packId 仅允许小写字母/数字开头，包含小写字母/数字/-/_，长度 1–64',
      }
    }

    const basePacksDir = resolve(typeof packsDirNow === 'function'
      ? packsDirNow()
      : defaultPacksDir())
    const newDir = resolve(basePacksDir, requestedPackId)
    if (!isSameOrInside(newDir, basePacksDir) || newDir === basePacksDir) {
      return { ok: false, message: 'packId 路径非法' }
    }
    try {
      const realBase = realpathSync(basePacksDir)
      const realNew = realpathSync(newDir)
      if (!isSameOrInside(realNew, realBase) || realNew === realBase) {
        return { ok: false, message: 'packId 路径非法' }
      }
    } catch { /* 目录尚未创建时忽略 */ }
    if (typeof isVolatileRoot === 'function' && isVolatileRoot(newDir)) {
      return {
        ok: false,
        message: '图库「' + requestedPackId + '」是只读图库(内置或订阅/市场包),不能直接写入;请改用自定义用户图库 packId 或省略 packId 存入「我的收藏」。',
      }
    }

    const displayName = String(packName || '').trim().slice(0, 80) || requestedPackId
    return {
      ok: true,
      packId: requestedPackId,
      packName: displayName,
      root: newDir,
      useDefaultUserPack: false,
      needCreate: true,
    }
  }

  const materializeTargetPack = (plan) => {
    if (plan.useDefaultUserPack) {
      return {
        packId: USER_PACK_ID,
        packName: USER_PACK_NAME,
        root: ensureUserPack(),
        created: false,
      }
    }
    if (plan.needCreate) {
      const enabledBefore = settingsStore && typeof settingsStore.read === 'function' && typeof listAllPacks === 'function'
        ? enabledPackIds(settingsStore.read(), listAllPacks(), activePackIdOf())
        : null
      ensurePackAt(plan.root, { id: plan.packId, name: plan.packName, description: '' })
      if (registry && typeof registry.invalidate === 'function') {
        registry.invalidate(plan.packId)
        registry.invalidate(plan.root)
      }
      if (typeof enablePack === 'function') {
        if (enabledBefore) enablePack(plan.packId, enabledBefore)
        else enablePack(plan.packId)
      } else if (settingsStore && typeof settingsStore.read === 'function' && typeof settingsStore.write === 'function') {
        const s = settingsStore.read()
        const cur = Array.isArray(s.enabledPacks)
          ? [...s.enabledPacks]
          : (enabledBefore ? [...enabledBefore] : [])
        if (!cur.includes(plan.packId)) {
          cur.push(plan.packId)
          settingsStore.write({ enabledPacks: cur })
        }
      }
      return {
        packId: plan.packId,
        packName: plan.packName,
        root: plan.root,
        created: true,
      }
    }
    return {
      packId: plan.packId,
      packName: plan.packName,
      root: plan.root,
      created: false,
    }
  }

  registerToolWhenReady(ctx, 'learn_meme', () => ctx.tools.register(defineTool({
    name: 'learn_meme',
    description: '把一张图片收录进表情包图库(自动学图)。' +
      '仅当用户明确要求收藏/收录/保存这张图时使用(如「收藏这个表情」「收进图库」)。' +
      '用户发表情/发图是斗图,不是收藏请求——不要自动收录,正常回应即可。' +
      '插件会自动识别图片内容(分类/描述/关键词),tag/caption/keywords 可选且手动指定优先(传入 tag 可跳过重复识图)。' +
      '默认存入「我的收藏」图库;也可用 packId(与可选 packName)指定或新建用户自建图库(严禁写入内置包与订阅/市场只读包)。' +
      '图片来源优先级:filePath(本机图片文件) > imageUrl(http/https URL) > 对话附件(attachmentId 或最近一张用户图)。',
    parameters: {
      filePath: { type: 'string', description: '可选。本机图片文件路径(仅支持 1B–8MB 常规 jpg/png/gif/webp 文件);优先级最高' },
      attachmentId: { type: 'string', description: '可选。对话附件 id;不传 filePath/imageUrl 则收录最近一张用户图片' },
      imageUrl: { type: 'string', description: '可选。图片 http(s) URL' },
      packId: { type: 'string', description: '可选。目标用户图库 id(字母/数字/-/_);不传默认存入「我的收藏」dsh-meme-user;不存在时自动新建并启用(拒绝内置/订阅只读包)' },
      packName: { type: 'string', description: '可选。自动新建用户图库时的显示名称' },
      tag: { type: 'string', description: '手动指定分类,如 angry/happy(可选,传参可跳过自动识图)' },
      caption: { type: 'string', description: '手动指定描述(可选,默认自动识别)' },
      keywords: { type: 'string', description: '手动指定搜索关键词,空格分隔(可选,默认自动识别)' },
    },
    output: {
      schema: { type: 'json' },
      render: (_args, value) => [{ type: 'text', text: value.message }],
    },
    async execute(args, exec) {
      const filePath = typeof args.filePath === 'string' ? args.filePath.trim() : ''
      const imageUrl = typeof args.imageUrl === 'string' ? args.imageUrl.trim() : ''
      const attachmentId = typeof args.attachmentId === 'string' ? args.attachmentId.trim() : ''
      const requestedPackId = typeof args.packId === 'string' ? args.packId.trim() : ''
      const packName = typeof args.packName === 'string' ? args.packName.trim() : ''
      let tag = typeof args.tag === 'string' ? args.tag.trim().toLowerCase() : ''
      let caption = String(args.caption || '').trim().slice(0, 200)
      let keywords = String(args.keywords || '').trim().slice(0, 200)
      try {
        const targetPlan = planTargetPack(requestedPackId, packName)
        if (!targetPlan.ok) return targetPlan

        let buf
        let mime
        let fileName
        let ext
        let refName = ''

        if (filePath) {
          const loaded = readValidatedLocalImage(filePath, { blockedDirs: localBlockedDirs })
          if (!loaded.ok) return loaded
          buf = loaded.buf
          mime = loaded.mime
          ext = loaded.ext
          fileName = loaded.fileName
        } else if (imageUrl) {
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
        } else {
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

        const targetPack = materializeTargetPack(targetPlan)
        const targetRoot = targetPack.root
        const targetPackId = targetPack.packId
        const targetPackName = targetPack.packName
        const redirected = resolve(targetRoot) !== resolve(activeStore.root)
        const gifFlattened = !filePath && !imageUrl && /\.gif$/i.test(refName) && mime !== 'image/gif'
        const name = Date.now() + '_' + Math.floor(Math.random() * 1000) + ext
        const rel = 'memes/' + tag + '/' + name
        const absPath = join(targetRoot, rel)
        mkdirSync(join(targetRoot, 'memes', tag), { recursive: true })
        writeFileSync(absPath, buf)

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

        if (registry) {
          registry.invalidate(targetPackId)
          registry.invalidate(targetRoot)
          if (!redirected) registry.invalidate(activeStore.root)
        }
        if (embeddingManager && typeof embeddingManager.invalidatePackCache === 'function') {
          embeddingManager.invalidatePackCache(targetRoot)
        }
        if (typeof activeStore.refresh === 'function') activeStore.refresh()

        const url = ROUTE + '/' + (redirected ? targetPackId + '/' : '') + rel
        rememberCaptionUrl(caption, url)

        return {
          ok: true,
          path: rel,
          absPath,
          tag,
          caption,
          packId: targetPackId,
          packCreated: targetPack.created,
          url,
          message: '已收录: [' + tag + '] ' + (caption || name) +
            (auto ? ' (AI 自动识别' + (animInfo ? ',动图 ' + animInfo.frameCount + ' 帧' + (animInfo.filmstrip ? ',已抽帧给模型' : '') : '') + ')' : '') +
            ' → ' + rel +
            ';已存入「' + targetPackName + '」图库' +
            (targetPack.created ? '(新建并已启用)' : '') +
            (gifFlattened ? ';注意:这张 GIF 在聊天上传时已被压成单帧,想保留动画请用设置面板上传,或把 GIF 文件放进图库目录后点「扫描新增」' : ''),
        }
      } catch (error) {
        return { ok: false, message: '收录失败: ' + (error instanceof Error ? error.message : String(error)) }
      }
    },
  })))
}
