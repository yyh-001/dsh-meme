/**
 * 通用格式化、版本号比较与图库 ID 归一化（前后端共用）。
 */

/** 文件大小显示（图库卡片/表情卡片用，一位小数；≤0 返回 ''）。 */
export function fmtBytes(n) {
  const x = Number(n) || 0
  if (x <= 0) return ''
  if (x < 1024) return x + ' B'
  if (x < 1024 * 1024) return (Math.round(x / 102.4) / 10) + ' KB'
  if (x < 1024 * 1024 * 1024) return (Math.round(x / (1024 * 1024) * 10) / 10) + ' MB'
  return (Math.round(x / (1024 * 1024 * 1024) * 10) / 10) + ' GB'
}

/** 下载进度字节显示（如 `128KB` / `2.4MB`）。 */
export function fmtProgressBytes(n) {
  const x = Number(n) || 0
  return x >= 1048576 ? (x / 1048576).toFixed(1) + 'MB' : Math.max(1, Math.round(x / 1024)) + 'KB'
}

/** 下载量显示：上千折成 `1.2k`。 */
export function fmtCount(n) {
  const x = Number(n) || 0
  return x >= 1000 ? (Math.round(x / 100) / 10) + 'k' : String(x)
}

/**
 * 比较版本号：按 `.` `-` `+` 切段，纯数字段按数值比，长度不足补 0。
 * 非数字段退化成字符串比较；任一侧为空返回 0（无法判断 = 不算有更新）。
 * @returns {number} 1 / 0 / -1
 */
export function compareVersions(a, b) {
  const parts = (v) => String(v == null ? '' : v).trim().replace(/^v/i, '').split(/[.\-+]/).filter(Boolean)
  const pa = parts(a)
  const pb = parts(b)
  if (pa.length === 0 || pb.length === 0) return 0
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] || '0'
    const y = pb[i] || '0'
    const nx = /^\d+$/.test(x)
    const ny = /^\d+$/.test(y)
    if (nx && ny) {
      const d = Number(x) - Number(y)
      if (d !== 0) return d > 0 ? 1 : -1
      continue
    }
    // 一边数字一边非数字：非数字那段是预发布后缀（1.2.0-beta），比不带后缀的旧
    if (nx !== ny) return nx ? 1 : -1
    if (x !== y) return x > y ? 1 : -1
  }
  return 0
}

/** 图库 ID 归一化：小写字母/数字/下划线/连字符，去首尾 `-`，最长 40。 */
export function packSlug(s) {
  return String(s || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').replace(/^-+|-+$/g, '').slice(0, 40)
}
