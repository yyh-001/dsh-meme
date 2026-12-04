/**
 * 远程拉取 SSRF 防护（S3）：校验目标主机与每次 HTTP 重定向落点，阻断本机/私网/云元数据地址。
 *
 * 默认策略：
 * - 拒绝非 `http:` / `https:` 协议；
 * - 拒绝回环（127/8、::1、localhost）、RFC1918 私网（10/8、172.16/12、192.168/16）、
 *   链路本地与云元数据（169.254/16、fe80::/10）、CGNAT（100.64/10）、ULA（fc00::/7）、
 *   未指定/保留地址（0/8、224+/4、::）、IPv4 映射 IPv6（::ffff:127.0.0.1 / ::ffff:7f00:1）、
 *   以及 `.local` / `.localhost` / `.internal` 本地域名；
 * - 手动处理最多 `maxRedirects`（默认 5）次重定向，每一跳重新校验 `Location` 目标，
 *   防止外网 URL 302 跳往 `http://127.0.0.1` 或 `http://169.254.169.254`。
 *
 * 内网自建目录与本地测试适配（Wave 2 `downloader.js` 接线说明）：
 * - 默认按 `process.env.DSH_MEME_ALLOW_PRIVATE_REMOTE === '1'` 决定是否放行私网地址；
 * - 调用方也可按请求传入 `{ allowPrivateHosts: true }` 或 `{ allowedHosts: ['192.168.1.10'] }`
 *   （例如内网自建图库目录，或 `remote-pack.test.mjs` / `remote-mirror.test.mjs` 这类在
 *   `127.0.0.1` 起本地 HTTP fixture 的测试场景：可在测试环境设 `DSH_MEME_ALLOW_PRIVATE_REMOTE=1`
 *   或在用户显式配置私网 `remoteDirUrl` 时仅将该主机加入 `allowedHosts`）。
 */

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])

function isPrivateIpv4Octets(a, b, c, d) {
  if ([a, b, c, d].some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false
  if (a === 0) return true                          // 0.0.0.0/8 未指定
  if (a === 10) return true                         // 10.0.0.0/8 RFC1918
  if (a === 100 && b >= 64 && b <= 127) return true // 100.64.0.0/10 CGNAT
  if (a === 127) return true                        // 127.0.0.0/8 回环
  if (a === 169 && b === 254) return true           // 169.254.0.0/16 链路本地 & 云元数据
  if (a === 172 && b >= 16 && b <= 31) return true  // 172.16.0.0/12 RFC1918
  if (a === 192 && b === 0 && c === 0) return true  // 192.0.0.0/24 IETF 保留
  if (a === 192 && b === 168) return true           // 192.168.0.0/16 RFC1918
  if (a === 198 && (b === 18 || b === 19)) return true // 198.18.0.0/15 基准测试保留
  if (a >= 224) return true                         // 组播 / 保留 / 广播 255.255.255.255
  return false
}

function parseDottedIpv4(host) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host)
  if (!m) return null
  const octets = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])]
  if (octets.some((n) => n > 255)) return null
  return octets
}

/**
 * 将 IPv6 文本（可含 `::` 压缩与尾部嵌入 IPv4，如 `::ffff:127.0.0.1` 或 `::ffff:7f00:1`）
 * 展开为 8 个 16-bit 整数；不是合法 IPv6 时返回 null。
 */
function parseIpv6Groups(raw) {
  if (!raw.includes(':')) return null
  let text = raw
  // 处理尾部嵌入的 IPv4（如 ::ffff:127.0.0.1）
  const lastColon = text.lastIndexOf(':')
  const tail = text.slice(lastColon + 1)
  if (tail.includes('.')) {
    const v4 = parseDottedIpv4(tail)
    if (!v4) return null
    const hi = ((v4[0] << 8) | v4[1]).toString(16)
    const lo = ((v4[2] << 8) | v4[3]).toString(16)
    text = text.slice(0, lastColon + 1) + hi + ':' + lo
  }
  const halves = text.split('::')
  if (halves.length > 2) return null
  const parseSide = (part) => {
    if (!part) return []
    const segs = part.split(':')
    const out = []
    for (const s of segs) {
      if (!/^[0-9a-f]{1,4}$/i.test(s)) return null
      out.push(parseInt(s, 16))
    }
    return out
  }
  const left = parseSide(halves[0])
  if (!left) return null
  if (halves.length === 1) return left.length === 8 ? left : null
  const right = parseSide(halves[1])
  if (!right) return null
  const missing = 8 - left.length - right.length
  if (missing < 1) return null
  return [...left, ...new Array(missing).fill(0), ...right]
}

function isPrivateIpv6Groups(groups) {
  const allZero = groups.every((g) => g === 0)
  if (allZero) return true // ::
  if (groups.slice(0, 7).every((g) => g === 0) && groups[7] === 1) return true // ::1
  if ((groups[0] & 0xfe00) === 0xfc00) return true // fc00::/7 ULA
  if ((groups[0] & 0xffc0) === 0xfe80) return true // fe80::/10 链路本地
  if ((groups[0] & 0xff00) === 0xff00) return true // ff00::/8 组播
  // IPv4 映射(::ffff:0:0/96)、IPv4 兼容(::/96)与 NAT64(64:ff9b::/96)
  const isV4Mapped = groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff
  const isV4Compat = groups.slice(0, 6).every((g) => g === 0)
  const isNat64 = groups[0] === 0x0064 && groups[1] === 0xff9b && groups.slice(2, 6).every((g) => g === 0)
  if (isV4Mapped || isV4Compat || isNat64) {
    const a = (groups[6] >> 8) & 0xff
    const b = groups[6] & 0xff
    const c = (groups[7] >> 8) & 0xff
    const d = groups[7] & 0xff
    return isPrivateIpv4Octets(a, b, c, d)
  }
  return false
}

function canonicalHost(hostname) {
  let host = String(hostname || '').trim().toLowerCase()
  if (!host) return ''
  if (host.startsWith('[') && host.endsWith(']')) host = host.slice(1, -1)
  // 去掉 IPv6 zone id（如 fe80::1%eth0 / fe80::1%25eth0）
  const pct = host.indexOf('%')
  if (pct >= 0) host = host.slice(0, pct)
  while (host.endsWith('.')) host = host.slice(0, -1)
  return host
}

/**
 * 判断主机名/IP 字面量是否指向本机、局域网、链路本地或保留网段。
 * 同时兜底十六进制/八进制/整型/缩写 IPv4（借助 WHATWG URL 归一化）。
 */
export function isPrivateOrLoopbackHost(hostname) {
  let host = canonicalHost(hostname)
  if (!host) return true
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true
  }

  let v4 = parseDottedIpv4(host)
  if (v4) return isPrivateIpv4Octets(...v4)

  const v6 = parseIpv6Groups(host)
  if (v6) return isPrivateIpv6Groups(v6)

  // 兜底非常规 IPv4 写法（如 0x7f000001 / 2130706433 / 0177.0.0.1 / 127.1）
  if (!/\s|\//.test(host)) {
    try {
      const normalized = canonicalHost(new URL('http://' + host).hostname)
      if (normalized && normalized !== host) {
        v4 = parseDottedIpv4(normalized)
        if (v4) return isPrivateIpv4Octets(...v4)
        const v6Norm = parseIpv6Groups(normalized)
        if (v6Norm) return isPrivateIpv6Groups(v6Norm)
      }
    } catch { /* 非法主机名：下方默认按不安全/外部处理，URL 构造阶段会拒绝 */ }
  }

  return false
}

function normalizeAllowedHostSet(allowedHosts) {
  const set = new Set()
  if (!allowedHosts) return set
  const list = Array.isArray(allowedHosts) || allowedHosts instanceof Set
    ? [...allowedHosts]
    : String(allowedHosts).split(',')
  for (const item of list) {
    const h = canonicalHost(item)
    if (h) set.add(h)
  }
  return set
}

/**
 * 校验远程 URL 的协议与目标主机安全性；通过则返回解析后的 `URL` 实例，否则抛错。
 * @param {string | URL} rawUrl
 * @param {{ allowPrivateHosts?: boolean, allowedHosts?: Iterable<string> | string }} [options]
 * @returns {URL}
 */
export function assertSafeRemoteUrl(rawUrl, options = {}) {
  const text = rawUrl instanceof URL ? rawUrl.toString() : String(rawUrl || '').trim()
  let parsed
  try {
    parsed = new URL(text)
  } catch {
    throw new Error('地址无效: 需要合法的 http(s) 地址')
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('仅支持 http(s) 地址: ' + parsed.protocol)
  }
  const allowPrivate = options.allowPrivateHosts !== undefined
    ? options.allowPrivateHosts === true
    : process.env.DSH_MEME_ALLOW_PRIVATE_REMOTE === '1'
  if (allowPrivate) return parsed

  const allowed = normalizeAllowedHostSet(options.allowedHosts)
  const host = canonicalHost(parsed.hostname)
  if (allowed.has(host)) return parsed

  if (isPrivateOrLoopbackHost(host)) {
    throw new Error(`拒绝访问私网或本机地址: ${parsed.hostname}`)
  }
  return parsed
}

function stripSensitiveHeaders(headers) {
  if (!headers) return headers
  const next = new Headers(headers)
  next.delete('authorization')
  next.delete('cookie')
  return next
}

/**
 * 带 SSRF 防护的 `fetch` 包装：校验初始 URL 与每一跳重定向（`redirect: 'manual'`）。
 *
 * @param {string | URL} url
 * @param {RequestInit & {
 *   allowPrivateHosts?: boolean,
 *   allowedHosts?: Iterable<string> | string,
 *   maxRedirects?: number,
 *   timeoutMs?: number,
 *   fetchImpl?: typeof fetch,
 * }} [options]
 * @returns {Promise<Response>}
 */
export async function safeFetch(url, options = {}) {
  const {
    allowPrivateHosts,
    allowedHosts,
    maxRedirects = 5,
    timeoutMs,
    fetchImpl,
    redirect: _ignoredRedirect,
    ...baseInit
  } = options || {}

  const doFetch = typeof fetchImpl === 'function' ? fetchImpl : globalThis.fetch
  const checkOpts = { allowPrivateHosts, allowedHosts }
  let currentUrl = assertSafeRemoteUrl(url, checkOpts)

  let signal = baseInit.signal
  let timer = null
  if (Number.isFinite(timeoutMs) && timeoutMs > 0) {
    const timeoutController = new AbortController()
    timer = setTimeout(() => timeoutController.abort(new Error(`请求超时(${timeoutMs}ms)`)), timeoutMs)
    if (signal && typeof AbortSignal.any === 'function') {
      signal = AbortSignal.any([signal, timeoutController.signal])
    } else if (signal) {
      if (signal.aborted) timeoutController.abort(signal.reason)
      else signal.addEventListener('abort', () => timeoutController.abort(signal.reason), { once: true })
      signal = timeoutController.signal
    } else {
      signal = timeoutController.signal
    }
  }

  let method = baseInit.method
  let body = baseInit.body
  let headers = baseInit.headers
  const maxHops = Number.isInteger(maxRedirects) && maxRedirects >= 0 ? maxRedirects : 5

  try {
    for (let hop = 0; ; hop++) {
      const init = {
        ...baseInit,
        method,
        body,
        headers,
        signal,
        redirect: 'manual',
      }
      const res = await doFetch(currentUrl.toString(), init)
      const status = Number(res && res.status)
      const location = res && res.headers && typeof res.headers.get === 'function'
        ? res.headers.get('location')
        : null

      if (!REDIRECT_STATUSES.has(status) || !location) {
        return res
      }

      // 释放跳转响应体，避免连接泄漏
      try { if (res.body && typeof res.body.cancel === 'function') await res.body.cancel() } catch { /* ignore */ }

      if (hop >= maxHops) {
        throw new Error(`重定向次数超过上限(${maxHops})`)
      }

      const nextUrl = assertSafeRemoteUrl(new URL(location, currentUrl), checkOpts)
      // 跨源重定向时剥离敏感认证头
      if (nextUrl.origin !== currentUrl.origin) {
        headers = stripSensitiveHeaders(headers)
      }
      // 303 或 301/302 非 GET/HEAD 跳转按 HTTP 规范改用 GET 并丢弃 body
      const upperMethod = String(method || 'GET').toUpperCase()
      if (status === 303 || ((status === 301 || status === 302) && upperMethod !== 'GET' && upperMethod !== 'HEAD')) {
        method = 'GET'
        body = undefined
      }
      currentUrl = nextUrl
    }
  } finally {
    if (timer) clearTimeout(timer)
  }
}
