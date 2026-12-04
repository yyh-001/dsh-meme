/**
 * 统一 IEEE 802.3 CRC32 实现（ZIP 与 PNG 编码共用，零依赖）。
 */

const CRC_TABLE = (() => {
  const table = new Int32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1)
    table[n] = c
  }
  return table
})()

/**
 * 计算 Buffer/Uint8Array 的无符号 32 位 CRC32；支持传 seed 分块增量计算。
 * @param {Uint8Array | Buffer} buf
 * @param {number} [seed=0]
 * @returns {number}
 */
export function crc32(buf, seed = 0) {
  let c = (seed ^ 0xffffffff) >>> 0
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  }
  return (c ^ 0xffffffff) >>> 0
}
