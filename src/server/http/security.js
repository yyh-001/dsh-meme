/**
 * HTTP 来源校验、实例级 Host 白名单与局域网权限分层（ADR-003）。
 *
 * - 只信浏览器按真实连接目标填写的 Host 头，防 DNS rebinding（issue #54/#56/#66）；
 * - `createHostGuard()` 将可信域名集合改为实例级，避免跨 `apply()` 污染（B4），
 *   同时保留模块级默认导出供旧调用方/单测无缝兼容；
 * - 局域网访问（`allowLanAccess`）按安全级别分权：只读发图/配图路由允许 LAN IP，
 *   文件系统浏览、写入 AGENTS.md、删除/导入图库等高危管理操作默认仅限本机回环或
 *   显式声明的可信反代域名（除非显式开启 `allowLanAdmin`）。
 */

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1'])

/**
 * 仅允许本机回环（或显式可信反代域名 / 显式 allowLanAdmin）执行的高危管理 op。
 * 开启「允许局域网访问图库」时，手机端仍可使用只读看图、索引加载与非破坏性配置，
 * 但无法经局域网枚举宿主机磁盘、覆写插件文件或删库（ADR-003）。
 */
export const LAN_ADMIN_ONLY_OPS = new Set([
  'browse',
  'setAgentsMd',
  'setPacksDir',
  'setMemeRoot',
  'deleteMemePack',
  'importMemePack',
  'createMemePack',
  'delete',
  'deleteTag',
  'setEmbeddingConfig',
  'testEmbedding',
  'syncEmbeddings',
  'inspectPackHealth',
  'fixPackHealth',
  'getDiagnostics',
  'savePackBindings',
])

export function isLanAdminOnlyOp(op) {
  return LAN_ADMIN_ONLY_OPS.has(String(op || ''))
}

/**
 * 归一化 Host/白名单项:小写、去掉误写的 scheme 与路径、去掉端口、去掉末尾点。
 * IPv6 字面量保留方括号(如 `[::1]`),裸 IPv6 请按 URL 习惯加括号。
 */
export function hostNameOf(value) {
  let text = String(value || '').trim().toLowerCase()
  if (!text) return ''
  text = text.replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
  const slash = text.indexOf('/')
  if (slash >= 0) text = text.slice(0, slash)
  const name = text.startsWith('[') ? text.slice(0, text.indexOf(']') + 1) : text.split(':')[0]
  return name.endsWith('.') ? name.slice(0, -1) : name
}

/** 私有网段 IPv4(10/8、172.16/12、192.168/16、169.254/16、127/8) */
const isPrivateV4 = (ip) => {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip)
  if (!m) return false
  const [a, b] = [Number(m[1]), Number(m[2])]
  if (m.some((_, i) => i > 0 && Number(m[i]) > 255)) return false
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254) || a === 127
}

/**
 * 校验状态变更请求的 Origin 与 Host 是否同源（CSRF 防护）。
 * 缺失 Origin 的本地脚本/curl 请求放行（保持兼容），不同源或非法 URL 返回 false。
 */
export function isSameOrigin(req) {
  const origin = req && req.headers && req.headers.origin
  if (!origin) return true
  try {
    const o = new URL(origin)
    return o.host.toLowerCase() === String((req.headers && req.headers.host) || '').trim().toLowerCase()
  } catch {
    return false
  }
}

/** 不同源时回 403 并返回 true，调用方直接 return。 */
export function denyCrossOrigin(req, res) {
  if (isSameOrigin(req)) return false
  const body = JSON.stringify({ ok: false, error: '跨站请求被拒绝' })
  res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(body)
  return true
}

/**
 * 创建实例级 Host 守卫。每个 `apply()` 实例独享自己的可信域名集合，热重载/卸载互不串扰。
 */
export function createHostGuard() {
  const trustedHosts = new Set()
  const trustedSuffixes = new Set()

  /**
   * 追加可信 Host(反代部署,issue #56)。value 支持逗号分隔字符串或数组;
   * 端口/大小写/末尾点不敏感。`*.example.com` 是后缀通配(issue #66),只匹配一级
   * 子域;其余项照旧按精确主机名匹配。含 `*` 但不是合法 `*.` 前缀的项直接忽略。
   */
  function addTrustedHosts(value) {
    const list = Array.isArray(value) ? value : String(value || '').split(',')
    for (const item of list) {
      const name = hostNameOf(item)
      if (!name) continue
      if (name.startsWith('*.')) {
        const suffix = name.slice(2)
        // 后缀自身不能再带 * 或空标签;通配只支持一级子域,`**.` 之类一律不认。
        if (suffix && !suffix.includes('*') && !suffix.startsWith('.') && !suffix.endsWith('.')) {
          trustedSuffixes.add(suffix)
        }
        continue
      }
      if (name.includes('*')) continue
      trustedHosts.add(name)
    }
    return trustedHosts
  }

  function hostMatchesTrustedSuffix(name) {
    for (const suffix of trustedSuffixes) {
      const tail = '.' + suffix
      if (!name.endsWith(tail)) continue
      const label = name.slice(0, -tail.length)
      // 一级子域:`a.trycloudflare.com` 命中;`trycloudflare.com`(裸后缀)、
      // `a.b.trycloudflare.com`(多级)、`evil-trycloudflare.com` 都不命中。
      if (label && !label.includes('.') && !label.includes('*')) return true
    }
    return false
  }

  /** 请求的 Host 是否在显式可信名单里(默认空名单 → 永远 false)。 */
  function hostIsTrusted(req) {
    const raw = String((req && req.headers && req.headers.host) || '')
    if (!raw) return false
    const name = hostNameOf(raw)
    return trustedHosts.has(name) || hostMatchesTrustedSuffix(name)
  }

  /**
   * 请求是不是从本机回环地址来的。
   * 没有 Host 头时返回 true:HTTP/1.0 与本机 socket 直连都可能不带这个头,
   * 不是浏览器页面发的、构不成 rebinding;而浏览器一定会带上 Host。
   */
  function hostIsLoopback(req) {
    const raw = String((req && req.headers && req.headers.host) || '')
    if (!raw) return true
    return LOOPBACK_HOSTS.has(hostNameOf(raw))
  }

  /**
   * 请求的 Host 是不是本机/局域网 IP 字面量(issue #54:手机通过局域网 IP 访问 DSH Web)。
   * 只认 IP 字面量 + localhost,不认域名——DNS rebinding 时 Host 是攻击者的域名,照样落选。
   */
  function hostIsLocalLan(req) {
    const raw = String((req && req.headers && req.headers.host) || '')
    if (!raw) return true
    const name = hostNameOf(raw)
    if (LOOPBACK_HOSTS.has(name)) return true
    if (name.startsWith('[')) {
      // [::1] / [fe80::x%eth0] / [fd..] / [fc..]
      const v6 = name.slice(1, -1)
      return v6 === '::1' || /^fe[89ab]/i.test(v6) || /^f[cd]/i.test(v6)
    }
    return isPrivateV4(name)
  }

  /**
   * 不是允许的来源就自己回 403 并返回 true,调用方直接 return。
   */
  function denyNonLoopback(req, res, allowLan = false) {
    if (hostIsLoopback(req)) return false
    if (hostIsTrusted(req)) return false
    if (allowLan && hostIsLocalLan(req)) return false
    const body = JSON.stringify({
      ok: false,
      error: '拒绝: 只接受本机(回环地址)请求。手机/局域网访问请在设置页打开「允许局域网访问图库」;反向代理域名请用 DSH_MEME_TRUSTED_HOSTS 或插件配置 allowedHosts 显式声明。',
    })
    res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
    res.end(body)
    return true
  }

  /**
   * ADR-003 局域网管理操作分权拦截。
   * - 传入 `op` 时：非 `LAN_ADMIN_ONLY_OPS` 直接放行（返回 false）；
   * - 未传 `op`（undefined）时：视为高危管理端点直接执行校验；
   * - 回环地址、显式可信反代域名、或显式开启 `allowLanAdmin` 的局域网 IP 放行；
   * - 其余局域网/非回环来源回 403 并返回 true。
   */
  function denyAdminNonLoopback(req, res, op = undefined, { allowLanAdmin = false } = {}) {
    if (op !== undefined && !LAN_ADMIN_ONLY_OPS.has(String(op || ''))) return false
    if (hostIsLoopback(req)) return false
    if (hostIsTrusted(req)) return false
    if (allowLanAdmin && hostIsLocalLan(req)) return false
    const label = op ? `「${op}」` : '该管理接口'
    const body = JSON.stringify({
      ok: false,
      error: `拒绝: 管理操作${label}仅允许本机回环或显式配置的反代域名调用；开启「允许局域网访问图库」仅放行看图/发图，不含高危宿主管理权限。`,
    })
    res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
    res.end(body)
    return true
  }

  return {
    addTrustedHosts,
    hostIsTrusted,
    hostIsLoopback,
    hostIsLocalLan,
    denyNonLoopback,
    denyAdminNonLoopback,
    isSameOrigin,
    denyCrossOrigin,
  }
}

// 模块级默认守卫：向后兼容原有顶层导出（addTrustedHosts / hostIsTrusted / hostIsLoopback / hostIsLocalLan / denyNonLoopback）
const defaultGuard = createHostGuard()

export const addTrustedHosts = (value) => defaultGuard.addTrustedHosts(value)
export const hostIsTrusted = (req) => defaultGuard.hostIsTrusted(req)
export const hostIsLoopback = (req) => defaultGuard.hostIsLoopback(req)
export const hostIsLocalLan = (req) => defaultGuard.hostIsLocalLan(req)
export const denyNonLoopback = (req, res, allowLan = false) => defaultGuard.denyNonLoopback(req, res, allowLan)
export const denyAdminNonLoopback = (req, res, op = undefined, options = {}) =>
  defaultGuard.denyAdminNonLoopback(req, res, op, options)

/**
 * 若宿主提供了 `connection.requestRejection(req)`（DSH 0.2.1+，支持 `--trusted-host` 等策略），
 * 优先委托给宿主鉴权：返回 `401`/`403` 时以 JSON 拒绝，返回 `undefined` 时放行；
 * 当宿主无 `connection` 服务时返回 `{ handled: false }`，交由调用方回退原有 hostGuard 校验。
 */
export function checkConnectionRejection(connection, req, res) {
  if (!connection || typeof connection.requestRejection !== 'function') {
    return { handled: false, denied: false }
  }
  let status
  try {
    status = connection.requestRejection(req)
  } catch {
    // 宿主连接鉴权异常时回退到本地更严格的 hostGuard，避免崩溃或绕过校验
    return { handled: false, denied: false }
  }
  if (!status) return { handled: true, denied: false }
  const code = Number(status) || 403
  const error = code === 401
    ? '未授权: 请通过宿主鉴权后再访问此接口。'
    : '拒绝: 宿主连接策略拒绝了此 Host 或 Origin 的请求。'
  const body = JSON.stringify({ ok: false, error })
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(body)
  return { handled: true, denied: true }
}

/** 组合实例级 HostGuard 与模块默认守卫：不污染全局（B4），同时兼容外部 `addTrustedHosts()` 与宿主 `connection.requestRejection`。 */
export function createScopedHostGuard(config, options = {}) {
  const own = createHostGuard()
  own.addTrustedHosts(process.env.DSH_MEME_TRUSTED_HOSTS)
  own.addTrustedHosts(config && config.allowedHosts)
  const resolveConnection = () => {
    if (options && typeof options.getConnection === 'function') {
      try { return options.getConnection() } catch { return null }
    }
    return (options && options.connection) || null
  }
  const trusted = (req) => own.hostIsTrusted(req) || defaultGuard.hostIsTrusted(req)
  return {
    ...own,
    hostIsTrusted: trusted,
    denyNonLoopback(req, res, allowLan = false) {
      const conn = checkConnectionRejection(resolveConnection(), req, res)
      if (conn.handled) return conn.denied
      if (own.hostIsLoopback(req) || trusted(req) || (allowLan && own.hostIsLocalLan(req))) return false
      return own.denyNonLoopback(req, res, false)
    },
    denyAdminNonLoopback(req, res, op, opts) {
      const conn = checkConnectionRejection(resolveConnection(), req, res)
      if (conn.handled) return conn.denied
      if (trusted(req)) return false
      return own.denyAdminNonLoopback(req, res, op, opts)
    },
    denyCrossOrigin(req, res) {
      const conn = checkConnectionRejection(resolveConnection(), req, res)
      if (conn.handled) return conn.denied
      return denyCrossOrigin(req, res)
    },
  }
}
