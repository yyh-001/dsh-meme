import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deflateRawSync } from 'node:zlib'
import { crc32 } from '../src/server/media/crc32.js'
import {
  DEFAULT_MAX_ENTRY_BYTES,
  DEFAULT_MAX_TOTAL_BYTES,
  unzipStore,
  writeZipToStream,
  zipStore,
  zipStoreSize,
} from '../src/server/storage/zip.js'

const tmpDir = mkdtempSync(join(tmpdir(), 'dsh-zip-sec-'))
after(() => {
  try { rmSync(tmpDir, { recursive: true, force: true }) } catch { /* 忽略 */ }
})

/** 构造带指定压缩方式（0=STORE, 8=DEFLATE）及可选伪造头字段的 ZIP，供安全测试使用。 */
function buildCustomZip(entries, { trailingBytes = 0 } = {}) {
  const parts = []
  const central = []
  let offset = 0
  for (const e of entries) {
    const nameBuf = Buffer.from(e.name, 'utf8')
    const raw = Buffer.isBuffer(e.data) ? e.data : Buffer.from(e.data)
    const method = e.method ?? 0
    const comp = method === 8 ? deflateRawSync(raw, { level: 9 }) : raw
    const declaredCompSize = e.declaredCompSize ?? comp.length
    const declaredUncompSize = e.declaredUncompSize ?? raw.length
    const flags = e.flags ?? 0x0800
    const crc = crc32(raw)

    const lh = Buffer.alloc(30)
    lh.writeUInt32LE(e.localSig ?? 0x04034b50, 0)
    lh.writeUInt16LE(20, 4)
    lh.writeUInt16LE(flags, 6)
    lh.writeUInt16LE(method, 8)
    lh.writeUInt32LE(0, 10)
    lh.writeUInt32LE(crc, 14)
    lh.writeUInt32LE(declaredCompSize, 18)
    lh.writeUInt32LE(declaredUncompSize, 22)
    lh.writeUInt16LE(nameBuf.length, 26)
    lh.writeUInt16LE(0, 28)
    parts.push(lh, nameBuf, comp)

    const ch = Buffer.alloc(46)
    ch.writeUInt32LE(e.centralSig ?? 0x02014b50, 0)
    ch.writeUInt16LE(20, 4)
    ch.writeUInt16LE(20, 6)
    ch.writeUInt16LE(flags, 8)
    ch.writeUInt16LE(method, 10)
    ch.writeUInt32LE(0, 12)
    ch.writeUInt32LE(crc, 16)
    ch.writeUInt32LE(declaredCompSize, 20)
    ch.writeUInt32LE(declaredUncompSize, 24)
    ch.writeUInt16LE(nameBuf.length, 28)
    ch.writeUInt16LE(0, 30)
    ch.writeUInt16LE(0, 32)
    ch.writeUInt16LE(0, 34)
    ch.writeUInt16LE(0, 36)
    ch.writeUInt32LE(0, 38)
    ch.writeUInt32LE(e.localOffset ?? offset, 42)
    central.push(ch, nameBuf)
    offset += lh.length + nameBuf.length + comp.length
  }
  const cdSize = central.reduce((s, b) => s + b.length, 0)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(0, 4)
  eocd.writeUInt16LE(0, 6)
  eocd.writeUInt16LE(entries.length, 8)
  eocd.writeUInt16LE(entries.length, 10)
  eocd.writeUInt32LE(cdSize, 12)
  eocd.writeUInt32LE(offset, 16)
  eocd.writeUInt16LE(0, 20)
  const trail = trailingBytes > 0 ? Buffer.alloc(trailingBytes, 0x41) : Buffer.alloc(0)
  return Buffer.concat([...parts, ...central, eocd, trail])
}

test('zipStore + unzipStore: STORE 与 DEFLATE 合法往返（含中文 UTF-8 路径）', () => {
  assert.equal(DEFAULT_MAX_ENTRY_BYTES, 32 * 1024 * 1024)
  assert.equal(DEFAULT_MAX_TOTAL_BYTES, 250 * 1024 * 1024)

  const files = [
    { name: 'manifest.json', data: Buffer.from('{"id":"demo","name":"表情包"}', 'utf8') },
    { name: 'memes/happy/大肥鱼.png', data: Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]) },
  ]
  const stored = zipStore(files)
  const outStore = unzipStore(stored)
  assert.equal(outStore.size, 2)
  assert.equal(outStore.get('manifest.json').toString('utf8'), '{"id":"demo","name":"表情包"}')
  assert.deepEqual(outStore.get('memes/happy/大肥鱼.png'), files[1].data)

  const deflated = buildCustomZip([
    { name: 'manifest.json', data: Buffer.from('hello deflate '.repeat(200), 'utf8'), method: 8 },
    { name: 'memes/sad/哭.txt', data: Buffer.from('呜呜呜', 'utf8'), method: 8 },
  ])
  const outDeflate = unzipStore(deflated)
  assert.equal(outDeflate.size, 2)
  assert.equal(outDeflate.get('manifest.json').toString('utf8'), 'hello deflate '.repeat(200))
  assert.equal(outDeflate.get('memes/sad/哭.txt').toString('utf8'), '呜呜呜')
})

test('writeZipToStream: 异步流式导出（混合 Buffer 与磁盘文件）且与 zipStore 逐字节一致', async () => {
  const diskFile = join(tmpDir, 'sample.bin')
  const diskBytes = Buffer.from('disk-file-payload-1234567890')
  writeFileSync(diskFile, diskBytes)

  const memBytes = Buffer.from('{"id":"stream-pack"}')
  const entries = [
    { name: 'manifest.json', data: memBytes },
    { name: 'memes/daily/图.bin', filePath: diskFile },
  ]
  const expectedSize = zipStoreSize([
    { name: 'manifest.json', size: memBytes.length },
    { name: 'memes/daily/图.bin', size: diskBytes.length },
  ])

  const chunks = []
  let ended = false
  const fakeStream = Object.assign(new EventEmitter(), {
    write(chunk) {
      chunks.push(Buffer.from(chunk))
      // 模拟一次背压 drain，确保背压等待逻辑正确
      if (chunks.length === 2) {
        setImmediate(() => fakeStream.emit('drain'))
        return false
      }
      return true
    },
    end() { ended = true },
  })

  const res = await writeZipToStream(entries, fakeStream)
  assert.equal(ended, true)
  assert.equal(res.entryCount, 2)
  assert.equal(res.totalBytes, expectedSize)

  const streamed = Buffer.concat(chunks)
  const syncBuf = zipStore([
    { name: 'manifest.json', data: memBytes },
    { name: 'memes/daily/图.bin', data: diskBytes },
  ])
  assert.deepEqual(streamed, syncBuf, '流式 ZIP 应与 zipStore 逐字节一致')
  assert.equal(unzipStore(streamed).get('memes/daily/图.bin').toString(), diskBytes.toString())
})

test('S1 防 ZIP Bomb: 单条目 DEFLATE 炸弹（即便伪造 uncompSize=10）被 maxOutputLength 拦下', () => {
  // 2MB 全零数据压缩后仅 ~2KB；故意把中央目录声明的 uncompSize 伪造成 10，考验 inflateRawSync 硬限制
  const bombPayload = Buffer.alloc(2 * 1024 * 1024, 0)
  const zip = buildCustomZip([
    { name: 'bomb.txt', data: bombPayload, method: 8, declaredUncompSize: 10 },
  ])
  assert.ok(zip.length < 16 * 1024, '压缩后体积很小（典型 ZIP Bomb）')
  assert.throws(
    () => unzipStore(zip, { maxEntryBytes: 64 * 1024, maxTotalBytes: 256 * 1024 }),
    /单条目解压超限|总解压大小超限/,
  )
})

test('S1 防 ZIP Bomb: 多条目累计超出 maxTotalBytes 被拒绝', () => {
  const chunk = Buffer.alloc(40 * 1024, 0x61) // 每条目 40KB < maxEntryBytes(64KB)
  const zip = buildCustomZip([
    { name: 'a.txt', data: chunk, method: 8, declaredUncompSize: 1 },
    { name: 'b.txt', data: chunk, method: 8, declaredUncompSize: 1 },
    { name: 'c.txt', data: chunk, method: 8, declaredUncompSize: 1 },
  ])
  assert.throws(
    () => unzipStore(zip, { maxEntryBytes: 64 * 1024, maxTotalBytes: 100 * 1024 }),
    /总解压大小超限/,
  )
})

test('S1 边界: totalBytes 恰好等于 maxTotalBytes 时合法 0 字节 DEFLATE 条目通过，非空条目准确报总超限', () => {
  const exactPayload = Buffer.alloc(1024, 0x78)
  // 1) 正好用完预算后跟一个 0 字节 DEFLATE 空文件/目录条目 → 应通过，不抛 ERR_OUT_OF_RANGE
  const withEmpty = buildCustomZip([
    { name: 'full.bin', data: exactPayload, method: 8 },
    { name: 'empty.txt', data: Buffer.alloc(0), method: 8 },
  ])
  const parsed = unzipStore(withEmpty, { maxEntryBytes: 2048, maxTotalBytes: 1024 })
  assert.equal(parsed.get('full.bin').length, 1024)
  assert.equal(parsed.get('empty.txt').length, 0)

  // 2) 用完预算后跟一个伪造 uncompSize=0 但实际 1 字节的 DEFLATE 条目 → 必须报总超限
  const withOneExtra = buildCustomZip([
    { name: 'full.bin', data: exactPayload, method: 8 },
    { name: 'sneaky1.bin', data: Buffer.from('A'), method: 8, declaredUncompSize: 0 },
  ])
  assert.throws(
    () => unzipStore(withOneExtra, { maxEntryBytes: 2048, maxTotalBytes: 1024 }),
    /总解压大小超限/,
  )

  // 3) 用完预算后跟一个伪造 uncompSize=0 但实际 10KB 的 DEFLATE 条目 → 同样报总超限
  const withManyExtra = buildCustomZip([
    { name: 'full.bin', data: exactPayload, method: 8 },
    { name: 'sneaky10k.bin', data: Buffer.alloc(10 * 1024, 0x42), method: 8, declaredUncompSize: 0 },
  ])
  assert.throws(
    () => unzipStore(withManyExtra, { maxEntryBytes: 64 * 1024, maxTotalBytes: 1024 }),
    /总解压大小超限/,
  )
})

test('S1 畸形与越界 ZIP 头校验: EOCD 回扫上限、中央目录/本地头越界、加密条目、未知压缩方式', () => {
  // 1. EOCD 距尾部超过 65,557 字节 → 拒绝（防巨型文件尾部全量回扫 DoS）
  const tooFarEocd = buildCustomZip(
    [{ name: 'a.txt', data: Buffer.from('ok') }],
    { trailingBytes: 70_000 },
  )
  assert.throws(() => unzipStore(tooFarEocd), /不是有效的 ZIP 文件/)

  // 2. 本地文件头偏移越界
  const badLocalOffset = buildCustomZip([
    { name: 'a.txt', data: Buffer.from('ok'), localOffset: 99999 },
  ])
  assert.throws(() => unzipStore(badLocalOffset), /本地文件头损坏或越界/)

  // 3. 本地文件头签名损坏
  const badLocalSig = buildCustomZip([
    { name: 'a.txt', data: Buffer.from('ok'), localSig: 0xdeadbeef },
  ])
  assert.throws(() => unzipStore(badLocalSig), /本地文件头损坏或越界/)

  // 4. 加密条目拒绝
  const encrypted = buildCustomZip([
    { name: 'secret.txt', data: Buffer.from('secret'), flags: 0x0801 },
  ])
  assert.throws(() => unzipStore(encrypted), /加密条目/)

  // 5. 不支持的压缩方式拒绝
  const badMethod = buildCustomZip([
    { name: 'zstd.txt', data: Buffer.from('abc'), method: 93 },
  ])
  assert.throws(() => unzipStore(badMethod), /不支持的压缩方式/)

  // 6. 中央目录偏移篡改越界
  const badCd = zipStore([{ name: 'a.txt', data: Buffer.from('hi') }])
  badCd.writeUInt32LE(badCd.length + 100, badCd.length - 6)
  assert.throws(() => unzipStore(badCd), /中央目录越界/)
})
