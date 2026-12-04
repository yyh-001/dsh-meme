/**
 * 图片 MIME / 扩展名映射与魔数嗅探（issue #36：落盘格式以实际字节为准）。
 */

export const MIME = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
}

/** 元数据/响应头里 image/<key> 的 key → MIME */
export const IMAGE_KEY_MIME = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
}

/** MIME → 落盘扩展名（jpeg 统一 .jpg，与 MIME 表反向对应） */
export const EXT_BY_MIME = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/gif': '.gif',
  'image/webp': '.webp',
}

/**
 * 按魔数嗅探图片真实格式，识别不了返回 ''（调用方回退到元数据）。
 * @param {Buffer | Uint8Array | null | undefined} buf
 * @returns {string}
 */
export function sniffImageMime(buf) {
  if (!buf || buf.length < 3) return ''
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg'
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
      buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a) return 'image/png'
  if (buf.length >= 6 && Buffer.from(buf.buffer, buf.byteOffset, 6).toString('latin1').startsWith('GIF8')) return 'image/gif'
  if (buf.length >= 12) {
    const head = Buffer.from(buf.buffer, buf.byteOffset, 12).toString('latin1')
    if (head.startsWith('RIFF') && head.slice(8, 12) === 'WEBP') return 'image/webp'
  }
  return ''
}

/** 由 MIME 反推扩展名；不在支持列表（或嗅探失败）时返回 ''。 */
export function extByMime(mime) {
  return EXT_BY_MIME[String(mime || '').toLowerCase()] || ''
}
