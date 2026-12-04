/**
 * 零依赖 ZIP 读写与安全防 ZIP Bomb 解包 + 异步流式导出。
 *
 * 安全加固（S1）：
 * - 单条目解压上限默认 32MB，总解压上限默认 250MB（使用 inflateRawSync maxOutputLength 硬截断）；
 * - EOCD 尾部回扫上限 65,557 字节（ZIP 规范最大注释 65,535 + EOCD 22 字节）；
 * - 中央目录、本地文件头签名与数据偏移严格边界校验。
 */
import { readFile } from 'node:fs/promises'
import { inflateRawSync } from 'node:zlib'
import { crc32 } from '../media/crc32.js'

export const DEFAULT_MAX_ENTRY_BYTES = 32 * 1024 * 1024
export const DEFAULT_MAX_TOTAL_BYTES = 250 * 1024 * 1024
export const DEFAULT_MAX_ENTRIES = 10_000
const MAX_EOCD_SCAN_BYTES = 65_557 // 65535 max comment + 22 EOCD header

function buildLocalHeader(nameBuf, crc, size) {
  const lh = Buffer.alloc(30)
  lh.writeUInt32LE(0x04034b50, 0)
  lh.writeUInt16LE(20, 4)
  lh.writeUInt16LE(0x0800, 6) // UTF-8 文件名
  lh.writeUInt16LE(0, 8) // store
  lh.writeUInt32LE(0, 10)
  lh.writeUInt32LE(crc, 14)
  lh.writeUInt32LE(size, 18)
  lh.writeUInt32LE(size, 22)
  lh.writeUInt16LE(nameBuf.length, 26)
  lh.writeUInt16LE(0, 28)
  return lh
}

function buildCentralHeader(nameBuf, crc, size, offset) {
  const ch = Buffer.alloc(46)
  ch.writeUInt32LE(0x02014b50, 0)
  ch.writeUInt16LE(20, 4)
  ch.writeUInt16LE(20, 6)
  ch.writeUInt16LE(0x0800, 8)
  ch.writeUInt16LE(0, 10)
  ch.writeUInt32LE(0, 12)
  ch.writeUInt32LE(crc, 16)
  ch.writeUInt32LE(size, 20)
  ch.writeUInt32LE(size, 24)
  ch.writeUInt16LE(nameBuf.length, 28)
  ch.writeUInt16LE(0, 30)
  ch.writeUInt16LE(0, 32)
  ch.writeUInt16LE(0, 34)
  ch.writeUInt16LE(0, 36)
  ch.writeUInt32LE(0, 38)
  ch.writeUInt32LE(offset, 42)
  return ch
}

function buildEocd(count, cdSize, offset) {
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(0, 4)
  eocd.writeUInt16LE(0, 6)
  eocd.writeUInt16LE(count, 8)
  eocd.writeUInt16LE(count, 10)
  eocd.writeUInt32LE(cdSize, 12)
  eocd.writeUInt32LE(offset, 16)
  eocd.writeUInt16LE(0, 20)
  return eocd
}

/** 打包文件列表为 ZIP（store 无压缩）：`[{ name, data }]` → Buffer */
export function zipStore(files) {
  const parts = []
  const central = []
  let offset = 0
  for (const f of files) {
    const data = Buffer.isBuffer(f.data) ? f.data : Buffer.from(f.data)
    const nameBuf = Buffer.from(f.name, 'utf8')
    const crc = crc32(data)
    const lh = buildLocalHeader(nameBuf, crc, data.length)
    parts.push(lh, nameBuf, data)
    const ch = buildCentralHeader(nameBuf, crc, data.length, offset)
    central.push(ch, nameBuf)
    offset += lh.length + nameBuf.length + data.length
  }
  const cdSize = central.reduce((s, b) => s + b.length, 0)
  const eocd = buildEocd(files.length, cdSize, offset)
  return Buffer.concat([...parts, ...central, eocd])
}

/**
 * 预先计算 store 模式 ZIP 的总字节数（用于 HTTP 导出提前写 Content-Length）。
 * @param {Array<{name: string, size: number}>} entries
 */
export function zipStoreSize(entries) {
  let total = 22
  for (const e of entries) {
    const nameLen = Buffer.byteLength(e.name, 'utf8')
    total += 30 + nameLen + e.size + 46 + nameLen
  }
  return total
}

async function writeChunk(stream, chunk) {
  if (chunk.length === 0) return
  const ok = stream.write(chunk)
  if (ok === false && typeof stream.once === 'function') {
    await new Promise((resolve, reject) => {
      const onDrain = () => { cleanup(); resolve() }
      const onError = (err) => { cleanup(); reject(err) }
      const onClose = () => { cleanup(); resolve() }
      const cleanup = () => {
        if (typeof stream.off === 'function') {
          stream.off('drain', onDrain)
          stream.off('error', onError)
          stream.off('close', onClose)
        }
      }
      stream.once('drain', onDrain)
      stream.once('error', onError)
      stream.once('close', onClose)
    })
  }
}

/**
 * 异步流式写出 ZIP（store 模式），用于 `/dsh-memes-export` 避免同步阻塞与 2× 峰值内存。
 * 每个条目可传 `{ name, data: Buffer }` 或 `{ name, filePath: string }`（逐个异步读盘后写出）。
 *
 * @param {Array<{name: string, data?: Buffer | Uint8Array, filePath?: string}>} entries
 * @param {import('node:stream').Writable | {write: Function, end?: Function}} stream
 * @param {{end?: boolean}} [options]
 * @returns {Promise<{totalBytes: number, entryCount: number}>}
 */
export async function writeZipToStream(entries, stream, { end = true } = {}) {
  const central = []
  let offset = 0
  let count = 0
  for (const entry of entries) {
    let data
    if (entry.data != null) {
      data = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data)
    } else if (entry.filePath) {
      data = await readFile(entry.filePath)
    } else {
      continue
    }
    const nameBuf = Buffer.from(entry.name, 'utf8')
    const crc = crc32(data)
    const lh = buildLocalHeader(nameBuf, crc, data.length)
    await writeChunk(stream, lh)
    await writeChunk(stream, nameBuf)
    await writeChunk(stream, data)
    central.push(buildCentralHeader(nameBuf, crc, data.length, offset), nameBuf)
    offset += lh.length + nameBuf.length + data.length
    count++
  }
  let cdSize = 0
  for (const part of central) {
    await writeChunk(stream, part)
    cdSize += part.length
  }
  const eocd = buildEocd(count, cdSize, offset)
  await writeChunk(stream, eocd)
  if (end && typeof stream.end === 'function') {
    stream.end()
  }
  return { totalBytes: offset + cdSize + eocd.length, entryCount: count }
}

/**
 * 安全解析 ZIP（支持 STORE=0 与 DEFLATE=8）：Buffer → Map<name, Buffer>。
 * 防护 ZIP Bomb、越界中央目录/本地文件头与超长尾部回扫。
 *
 * @param {Buffer} buf
 * @param {{maxEntryBytes?: number, maxTotalBytes?: number, maxEntries?: number}} [options]
 * @returns {Map<string, Buffer>}
 */
export function unzipStore(buf, options = {}) {
  if (!Buffer.isBuffer(buf) || buf.length < 22) {
    throw new Error('不是有效的 ZIP 文件')
  }
  const maxEntryBytes = Number.isFinite(options.maxEntryBytes) ? options.maxEntryBytes : DEFAULT_MAX_ENTRY_BYTES
  const maxTotalBytes = Number.isFinite(options.maxTotalBytes) ? options.maxTotalBytes : DEFAULT_MAX_TOTAL_BYTES
  const maxEntries = Number.isFinite(options.maxEntries) ? options.maxEntries : DEFAULT_MAX_ENTRIES

  const out = new Map()
  // EOCD：从尾部回扫，严格限制最多 65,557 字节
  const minScanPos = Math.max(0, buf.length - MAX_EOCD_SCAN_BYTES)
  let eocd = -1
  for (let i = buf.length - 22; i >= minScanPos; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      const commentLen = buf.readUInt16LE(i + 20)
      if (i + 22 + commentLen <= buf.length) {
        eocd = i
        break
      }
    }
  }
  if (eocd < 0) throw new Error('不是有效的 ZIP 文件')

  const count = buf.readUInt16LE(eocd + 10)
  const cdSize = buf.readUInt32LE(eocd + 12)
  const cdOffset = buf.readUInt32LE(eocd + 16)
  if (count > maxEntries) {
    throw new Error('ZIP 条目数超限（>' + maxEntries + '）')
  }
  if (cdOffset > eocd) {
    throw new Error('ZIP 中央目录越界损坏')
  }

  let pos = cdOffset
  // 部分简易打包工具会把 EOCD 的 cdSize 写成整包大小或 0；按 eocd 上界夹紧，
  // 循环内仍对每个中央目录条目的签名、边界与本地头偏移做严格校验，绝不越出 eocd。
  const cdEnd = cdSize > 0 ? Math.min(eocd, cdOffset + cdSize) : eocd
  let totalBytes = 0

  for (let n = 0; n < count; n++) {
    if (pos + 46 > cdEnd || buf.readUInt32LE(pos) !== 0x02014b50) {
      throw new Error('ZIP 中央目录损坏')
    }
    const flags = buf.readUInt16LE(pos + 8)
    const method = buf.readUInt16LE(pos + 10)
    const compSize = buf.readUInt32LE(pos + 20)
    const uncompSize = buf.readUInt32LE(pos + 24)
    const nameLen = buf.readUInt16LE(pos + 28)
    const extraLen = buf.readUInt16LE(pos + 30)
    const commentLen = buf.readUInt16LE(pos + 32)
    const localOffset = buf.readUInt32LE(pos + 42)
    const nextPos = pos + 46 + nameLen + extraLen + commentLen
    if (nextPos > cdEnd) {
      throw new Error('ZIP 中央目录条目越界')
    }
    const name = buf.toString('utf8', pos + 46, pos + 46 + nameLen)
    if (flags & 1) throw new Error('ZIP 含加密条目,不支持: ' + name)

    // 预校验声明大小（快速拒绝明显超限条目）
    if (uncompSize > maxEntryBytes || (method === 0 && compSize > maxEntryBytes)) {
      throw new Error('ZIP 单条目解压超限: ' + name)
    }
    if (totalBytes + uncompSize > maxTotalBytes || (method === 0 && totalBytes + compSize > maxTotalBytes)) {
      throw new Error('ZIP 总解压大小超限: ' + name)
    }

    // 本地文件头边界与签名校验
    if (localOffset + 30 > cdOffset || buf.readUInt32LE(localOffset) !== 0x04034b50) {
      throw new Error('ZIP 本地文件头损坏或越界: ' + name)
    }
    const lNameLen = buf.readUInt16LE(localOffset + 26)
    const lExtraLen = buf.readUInt16LE(localOffset + 28)
    const dataStart = localOffset + 30 + lNameLen + lExtraLen
    const dataEnd = dataStart + compSize
    if (dataStart > cdOffset || dataEnd > cdOffset || dataEnd < dataStart) {
      throw new Error('ZIP 条目数据越界: ' + name)
    }

    const remaining = maxTotalBytes - totalBytes
    const outputLimit = Math.min(maxEntryBytes, remaining)

    let data = null
    if (method === 0) {
      if (compSize > maxEntryBytes) throw new Error('ZIP 单条目解压超限: ' + name)
      if (compSize > remaining) throw new Error('ZIP 总解压大小超限: ' + name)
      data = Buffer.from(buf.subarray(dataStart, dataEnd))
    } else if (method === 8) {
      // Node 的 inflateRawSync 要求 maxOutputLength >= 1：当 remaining === 0 时传 1，
      // 合法 0 字节条目可顺利解压返回空 Buffer，任何 >=1 字节条目随后由精确上限校验拒绝。
      const inflateLimit = Math.max(1, outputLimit)
      try {
        data = inflateRawSync(buf.subarray(dataStart, dataEnd), { maxOutputLength: inflateLimit })
      } catch (err) {
        if (err && (err.code === 'ERR_BUFFER_TOO_LARGE' || /maxOutputLength|length/i.test(String(err.message)))) {
          throw new Error(
            (remaining < maxEntryBytes ? 'ZIP 总解压大小超限: ' : 'ZIP 单条目解压超限: ') + name,
          )
        }
        throw new Error('ZIP 解压失败: ' + name + ' (' + (err instanceof Error ? err.message : String(err)) + ')')
      }
      if (data.length > maxEntryBytes) throw new Error('ZIP 单条目解压超限: ' + name)
      if (data.length > remaining) throw new Error('ZIP 总解压大小超限: ' + name)
    } else {
      throw new Error('ZIP 使用了不支持的压缩方式(method ' + method + '): ' + name)
    }

    if (data.length > maxEntryBytes) throw new Error('ZIP 单条目解压超限: ' + name)
    totalBytes += data.length
    if (totalBytes > maxTotalBytes) throw new Error('ZIP 总解压大小超限: ' + name)

    out.set(name, data)
    pos = nextPos
  }
  return out
}
