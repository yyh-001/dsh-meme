/**
 * QQ 发图尺寸：发送前把表情缩到 200-450px 长边。
 *
 * 优化点（相对旧版 repo/qq-resize.js）：
 * 1. 用内存索引 Map + 确定性扩展名直接 stat 替代每次调用 `readdir(dir)` 扫 200 个文件；
 * 2. sharp 探测失败不再永久锁死 null，而是引入 60s 失败重试冷却（后续安装 dsh-im/sharp 自动生效）。
 */
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { mkdir, readdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { extname, join, resolve } from 'node:path'
import { QQ_SEND_DEFAULT_EDGE, QQ_SEND_EDGES } from '../../shared/constants.js'
import { normalizeQqSendEdge } from '../config/settings-store.js'
import { defaultPacksDir, dshDataDir, dshHome } from '../storage/paths.js'

export { QQ_SEND_DEFAULT_EDGE, QQ_SEND_EDGES, normalizeQqSendEdge }

/** sharp 探测失败后的重试冷却时长（毫秒）。 */
export const SHARP_RETRY_COOLDOWN_MS = 60_000

const OUTPUT_EXTS = ['png', 'jpg', 'gif', 'webp']
const CACHE_MAP_MAX = 512

let sharpPromise = null
let sharpResolved
let sharpFailedAt = 0

/** 内存缓存索引：`${dir}\0${key}` -> 完整输出文件路径 */
const cacheIndex = new Map()

/** undefined = 还在探测；true/false = sharp 可用/不可用。 */
export function sharpStatus() {
  if (sharpResolved === undefined) return undefined
  return sharpResolved !== null
}

/**
 * 加载 sharp：优先插件自己的 node_modules，其次找 dsh-im 所在 profile 与 CWD。
 * 命中后永久缓存；探测失败在冷却期（默认 60s）后允许自动重试。
 * @param {{retryCooldownMs?: number}} [options]
 */
export function loadSharp(options = {}) {
  if (sharpResolved) return Promise.resolve(sharpResolved)
  if (sharpPromise) return sharpPromise
  const cooldownMs = typeof options.retryCooldownMs === 'number'
    ? options.retryCooldownMs
    : SHARP_RETRY_COOLDOWN_MS
  if (sharpResolved === null && Date.now() - sharpFailedAt < cooldownMs) {
    return Promise.resolve(null)
  }
  sharpPromise = (async () => {
    let found = null
    try {
      const mod = await import('sharp')
      found = mod.default || mod
    } catch { /* 插件没装 sharp，继续找 profile */ }
    if (!found) {
      for (const profilesDir of new Set([join(dshDataDir(), 'profiles'), join(dshHome(), 'profiles')])) {
        if (found) break
        try {
          for (const name of await readdir(profilesDir)) {
            try {
              const req = createRequire(join(profilesDir, name, 'package.json'))
              found = req('sharp')
              if (found) break
            } catch { /* 该 profile 没装 sharp */ }
          }
        } catch { /* 没有 profiles 目录 */ }
      }
    }
    if (!found) {
      try {
        found = createRequire(join(process.cwd(), 'package.json'))('sharp')
      } catch { /* 当前目录也没有 */ }
    }
    sharpResolved = found
    if (!found) sharpFailedAt = Date.now()
    return found
  })().finally(() => {
    sharpPromise = null
  })
  return sharpPromise
}

const warned = new Set()
function warnOnce(key, message) {
  if (warned.has(key)) return
  warned.add(key)
  console.warn('[dsh-expression] ' + message)
}

function cacheDirOf(explicit) {
  return explicit ? resolve(explicit) : join(defaultPacksDir(), '.send-cache')
}

function sourceKey(source, srcStat, edge) {
  return createHash('sha1')
    .update([source, srcStat.size, srcStat.mtimeMs, edge].join('|'))
    .digest('hex')
    .slice(0, 24)
}

function rememberCache(mapKey, filePath) {
  if (cacheIndex.has(mapKey)) cacheIndex.delete(mapKey)
  cacheIndex.set(mapKey, filePath)
  if (cacheIndex.size > CACHE_MAP_MAX) {
    const oldest = cacheIndex.keys().next().value
    if (oldest !== undefined) cacheIndex.delete(oldest)
  }
}

/** O(1) 缓存查找：先查内存 Map + 单次 stat 确认存在；冷启动时按优先扩展名直接 stat，不扫目录。 */
async function lookupCachedFile(dir, key, sourcePath) {
  const mapKey = dir + '\0' + key
  const known = cacheIndex.get(mapKey)
  if (known) {
    try {
      const st = await stat(known)
      if (st.isFile()) return known
    } catch { /* 文件被外部清理，回退重建 */ }
    cacheIndex.delete(mapKey)
  }
  const rawExt = extname(sourcePath).slice(1).toLowerCase()
  const preferred = rawExt === 'jpeg' ? 'jpg' : rawExt
  const order = OUTPUT_EXTS.includes(preferred)
    ? [preferred, ...OUTPUT_EXTS.filter((e) => e !== preferred)]
    : OUTPUT_EXTS
  for (const ext of order) {
    const candidate = join(dir, key + '.' + ext)
    try {
      const st = await stat(candidate)
      if (st.isFile()) {
        rememberCache(mapKey, candidate)
        return candidate
      }
    } catch { /* 该扩展名不存在 */ }
  }
  return null
}

/**
 * 返回可直接交给 QQ 投递的路径。已经够小、格式不支持或 sharp 不可用时
 * 原样返回 inputPath，调用方不需要区分。
 */
export async function resizeForQq(inputPath, { edge = QQ_SEND_DEFAULT_EDGE, cacheDir } = {}) {
  const source = resolve(String(inputPath || ''))
  const target = normalizeQqSendEdge(edge)
  const sharp = await loadSharp()
  if (!sharp) {
    warnOnce('sharp-missing', 'QQ 缩图不可用:没找到 sharp(装 dsh-im 或给 dsh-meme 装 sharp 后生效),按原图发送')
    return inputPath
  }

  let srcStat
  try { srcStat = await stat(source) } catch { return inputPath }
  if (!srcStat.isFile()) return inputPath

  const dir = cacheDirOf(cacheDir)
  const key = sourceKey(source, srcStat, target)
  const hit = await lookupCachedFile(dir, key, source)
  if (hit) return hit

  let buf
  try { buf = await readFile(source) } catch { return inputPath }

  try {
    const image = sharp(buf, { animated: true, limitInputPixels: 64 * 1024 * 1024 })
    const meta = await image.metadata()
    const longest = Math.max(meta.width || 0, meta.pageHeight || meta.height || 0)
    if (!longest || longest <= target) return inputPath
    const animated = (meta.pages || 1) > 1
    const pipeline = image.resize({ width: target, height: target, fit: 'inside', withoutEnlargement: true })

    let ext
    let out
    if (animated) {
      if (meta.format === 'gif') {
        ext = 'gif'
        out = await pipeline.gif({ loop: meta.loop ?? 0 }).toBuffer()
      } else if (meta.format === 'webp') {
        ext = 'webp'
        out = await pipeline.webp({ quality: 80, loop: meta.loop ?? 0 }).toBuffer()
      } else {
        warnOnce('anim-' + meta.format, 'QQ 缩图跳过不支持的动图格式 ' + meta.format + ',按原图发送')
        return inputPath
      }
    } else if (meta.format === 'gif') {
      ext = 'gif'
      out = await pipeline.gif().toBuffer()
    } else if (meta.format === 'webp') {
      ext = 'webp'
      out = await pipeline.webp({ quality: 85 }).toBuffer()
    } else if (meta.format === 'png') {
      ext = 'png'
      out = await pipeline.png({ compressionLevel: 9 }).toBuffer()
    } else if (meta.format === 'jpeg' || meta.format === 'jpg') {
      ext = 'jpg'
      out = await pipeline.jpeg({ quality: 88, mozjpeg: true }).toBuffer()
    } else {
      warnOnce('format-' + meta.format, 'QQ 缩图跳过不支持的格式 ' + meta.format + ',按原图发送')
      return inputPath
    }

    const outMeta = await sharp(out, { animated: true }).metadata()
    const outLongest = Math.max(outMeta.width || 0, outMeta.pageHeight || outMeta.height || 0)
    if (!out.length || outLongest > target || (animated && (outMeta.pages || 1) !== (meta.pages || 1))) {
      warnOnce('verify', 'QQ 缩图结果校验失败,按原图发送')
      return inputPath
    }

    await mkdir(dir, { recursive: true })
    const dest = join(dir, key + '.' + ext)
    const tmp = dest + '.tmp-' + process.pid + '-' + Date.now()
    await writeFile(tmp, out)
    await rename(tmp, dest)
    rememberCache(dir + '\0' + key, dest)
    void pruneCache(dir)
    return dest
  } catch (error) {
    warnOnce('resize-error', 'QQ 缩图失败,按原图发送: ' + (error instanceof Error ? error.message : String(error)))
    return inputPath
  }
}

let prunePromise = null
/** 缓存只留最近 200 个，同步清理内存索引中的已淘汰条目。 */
function pruneCache(dir) {
  if (prunePromise) return prunePromise
  prunePromise = (async () => {
    try {
      const names = await readdir(dir)
      if (names.length <= 200) return
      const entries = []
      for (const name of names) {
        try {
          const info = await stat(join(dir, name))
          entries.push({ name, at: info.mtimeMs })
        } catch { /* 刚被删掉 */ }
      }
      entries.sort((a, b) => a.at - b.at)
      for (const entry of entries.slice(0, Math.max(0, entries.length - 200))) {
        const abs = join(dir, entry.name)
        const dot = entry.name.indexOf('.')
        if (dot > 0) cacheIndex.delete(dir + '\0' + entry.name.slice(0, dot))
        try { await unlink(abs) } catch { /* 并发清理 */ }
      }
    } catch { /* 清理失败不影响发送 */ } finally {
      prunePromise = null
    }
  })()
  return prunePromise
}
