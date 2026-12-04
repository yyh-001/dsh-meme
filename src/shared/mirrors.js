/**
 * 远程图库目录源、镜像候选生成与分层竞速规则（服务端与客户端唯一事实源）。
 */

/**
 * 内置图库目录源，按顺序试第一个能用的。
 * raw 放前面：jsDelivr 对 @main 是按仓库缓存 12h，push 后会继续吐旧内容。
 */
export const DEFAULT_REMOTE_DIR_URLS = [
  'https://raw.githubusercontent.com/yyh-001/dsh-meme-packs/main/catalog.json',
  'https://cdn.jsdelivr.net/gh/yyh-001/dsh-meme-packs@main/catalog.json',
  'https://raw.githubusercontent.com/yyh-001/dsh-meme/main/docs/remote-packs.json',
  'https://cdn.jsdelivr.net/gh/yyh-001/dsh-meme@main/docs/remote-packs.json',
]

/**
 * 图库目录源预设：
 *   '' / 'auto' = 自动（内置多镜像竞速，默认）
 *   'official'  = 只直连官方 GitHub raw
 *   'mirror'    = 只走国内加速镜像
 */
export const REMOTE_DIR_PRESETS = ['official', 'mirror']

export const REMOTE_DIR_PRESET_LABELS = {
  auto: '自动(内置多镜像)',
  official: '官方源(GitHub 直连)',
  mirror: '镜像源(国内加速)',
}

/**
 * GitHub 加速镜像前缀：原样转发 raw / release 资源，内容实时。
 * 顺序按国内实测可用性排序。
 */
export const GITHUB_MIRROR_PREFIXES = [
  'https://ghfast.top/',
  'https://gh-proxy.com/',
  'https://ghproxy.net/',
]

/** jsDelivr 家族 CDN 主机，对 @main 有 12h 仓库级缓存。 */
export const JSDELIVR_CDN_HOSTS = [
  'cdn.jsdelivr.net',
  'fastly.jsdelivr.net',
  'testingcf.jsdelivr.net',
  'gcore.jsdelivr.net',
]

export const RAW_GH_RE = /^https:\/\/raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\/([^/]+)\/(.+)$/
export const RELEASE_GH_RE = /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/releases\/download\/(.+)$/

/** jsDelivr 家族 URL → 去掉主机后的路径（如 `gh/o/r@main/p`）；不是 jsDelivr 返回 ''。 */
export function jsdelivrPath(url) {
  try {
    const u = new URL(String(url || ''))
    if (!JSDELIVR_CDN_HOSTS.includes(u.host) && u.host !== 'cdn.jsdmirror.com') return ''
    const path = u.pathname.replace(/^\/+/, '')
    return path ? path + u.search : ''
  } catch {
    return ''
  }
}

/** 给定 GitHub raw URL 的 jsDelivr 家族候选（兜底层，对 @main 有 12h 缓存）。 */
export function jsdelivrFamily(rawUrl) {
  const rawGh = RAW_GH_RE.exec(String(rawUrl || '').trim())
  if (!rawGh) return []
  const [, owner, repo, ref, path] = rawGh
  const out = JSDELIVR_CDN_HOSTS.map((host) => 'https://' + host + '/gh/' + owner + '/' + repo + '@' + ref + '/' + path)
  out.push('https://cdn.jsdmirror.com/gh/' + owner + '/' + repo + '@' + ref + '/' + path)
  return out
}

/**
 * 给远端资源 URL 生成镜像候选（国内可达性优先，去重）：
 * GitHub raw → jsdmirror / gh 加速前缀 / 原始直链 / jsDelivr 家族；
 * GitHub release → gh 加速前缀 / 原始直链；
 * 其它 URL 原样返回；空或非 http(s) 返回 []。
 * @returns {string[]}
 */
export function remoteMirrors(url) {
  const raw = String(url || '').trim()
  if (!/^https?:\/\//i.test(raw)) return []
  const out = []
  const push = (u) => { if (u && !out.includes(u)) out.push(u) }
  const rawGh = RAW_GH_RE.exec(raw)
  const relGh = RELEASE_GH_RE.exec(raw)
  const jsd = jsdelivrPath(raw)
  if (rawGh) {
    const [, owner, repo, ref, path] = rawGh
    push('https://cdn.jsdmirror.com/gh/' + owner + '/' + repo + '@' + ref + '/' + path)
    for (const prefix of GITHUB_MIRROR_PREFIXES) push(prefix + raw)
    push(raw)
    for (const host of JSDELIVR_CDN_HOSTS) push('https://' + host + '/gh/' + owner + '/' + repo + '@' + ref + '/' + path)
  } else if (relGh) {
    for (const prefix of GITHUB_MIRROR_PREFIXES) push(prefix + raw)
    push(raw)
  } else if (jsd) {
    push('https://cdn.jsdmirror.com/' + jsd)
    push(raw)
  } else {
    push(raw)
  }
  return out
}

/** 从实际请求成功的 URL 反推镜像提供方前缀（资产下载优先走已验证链路）。 */
export function mirrorProviderPrefix(url) {
  const u = String(url || '')
  for (const prefix of GITHUB_MIRROR_PREFIXES) if (u.startsWith(prefix)) return prefix
  if (u.startsWith('https://cdn.jsdmirror.com/')) return 'https://cdn.jsdmirror.com/'
  for (const host of JSDELIVR_CDN_HOSTS) if (u.startsWith('https://' + host + '/')) return 'https://' + host + '/'
  if (u.startsWith('https://raw.githubusercontent.com/')) return 'https://raw.githubusercontent.com/'
  return ''
}

/**
 * 目录源的两层候选：
 * tier0 = 原始直链 + gh 加速前缀（内容实时）；
 * tier1 = jsDelivr 家族（可能滞留旧 catalog，仅 tier0 全挂时兜底）。
 */
export function directoryTiers(url) {
  const raw = String(url || '').trim()
  const tier0 = []
  const tier1 = []
  const push = (arr, u) => { if (u && !tier0.includes(u) && !tier1.includes(u)) arr.push(u) }
  const rawGh = RAW_GH_RE.exec(raw)
  const relGh = RELEASE_GH_RE.exec(raw)
  const jsd = jsdelivrPath(raw)
  if (rawGh) {
    const [, owner, repo, ref, path] = rawGh
    push(tier0, raw)
    for (const prefix of GITHUB_MIRROR_PREFIXES) push(tier0, prefix + raw)
    for (const host of JSDELIVR_CDN_HOSTS) push(tier1, 'https://' + host + '/gh/' + owner + '/' + repo + '@' + ref + '/' + path)
    push(tier1, 'https://cdn.jsdmirror.com/gh/' + owner + '/' + repo + '@' + ref + '/' + path)
  } else if (relGh) {
    push(tier0, raw)
    for (const prefix of GITHUB_MIRROR_PREFIXES) push(tier0, prefix + raw)
  } else if (jsd) {
    push(tier0, 'https://cdn.jsdmirror.com/' + jsd)
    push(tier0, raw)
  } else {
    push(tier0, raw)
  }
  return { tier0, tier1 }
}

/**
 * 目录源设置 → 候选分组。每组 `{ key, tier0, tier1 }`。
 * @param {string} setting '' / 'auto' / 'official' / 'mirror' / 自定义 http(s) URL
 * @param {string[]|string} fallbackUrls 未设置时使用的源列表
 * @returns {{key: string, tier0: string[], tier1: string[]}[]}
 */
export function directoryGroupsFor(setting, fallbackUrls = DEFAULT_REMOTE_DIR_URLS) {
  const raw = String(setting == null ? '' : setting).trim()
  const lower = raw.toLowerCase()
  const catalog = DEFAULT_REMOTE_DIR_URLS[0]
  if (!raw || lower === 'auto') {
    return [].concat(fallbackUrls || [])
      .map((u) => String(u || '').trim())
      .filter((u) => /^https?:\/\//i.test(u))
      .map((u) => { const { tier0, tier1 } = directoryTiers(u); return { key: u, tier0, tier1 } })
  }
  if (lower === 'official') return [{ key: 'official', tier0: [catalog], tier1: [] }]
  if (lower === 'mirror') {
    return [{
      key: 'mirror',
      tier0: GITHUB_MIRROR_PREFIXES.map((p) => p + catalog),
      tier1: jsdelivrFamily(catalog),
    }]
  }
  if (/^https?:\/\//i.test(raw)) {
    const { tier0, tier1 } = directoryTiers(raw)
    return [{ key: raw, tier0, tier1 }]
  }
  return directoryGroupsFor('', fallbackUrls)
}

/**
 * 远端预览图的镜像候选（顺序与契约 §1.1 一致，国内可达性优先）：
 * jsdmirror → ghfast → gh-proxy → ghproxy → 原始 raw → cdn.jsdelivr → fastly.jsdelivr。
 * 非 GitHub raw 地址原样返回（可选通过 mapPath 补客户端 APP_BASE 前缀）。
 */
export function imageCandidates(u, mapPath) {
  const raw = String(u || '')
  const m = RAW_GH_RE.exec(raw)
  if (!m) {
    if (!raw) return []
    return [typeof mapPath === 'function' ? mapPath(raw) : raw]
  }
  const gh = m[1] + '/' + m[2] + '@' + m[3] + '/' + m[4]
  return [...new Set([
    'https://cdn.jsdmirror.com/gh/' + gh,
    ...GITHUB_MIRROR_PREFIXES.map((prefix) => prefix + raw),
    raw,
    'https://cdn.jsdelivr.net/gh/' + gh,
    'https://fastly.jsdelivr.net/gh/' + gh,
  ])]
}

/** 首候选：不需要预加载的地方（如 `<a href>`）直接用；空串返回 ''。 */
export function imageUrl(u, mapPath) {
  return imageCandidates(u, mapPath)[0] || ''
}

/** 镜像族标识：失败一次就能整族跳过。空串 = 不是镜像（本地路由/用户地址），不参与跳过。 */
export function imageProvider(u) {
  const s = String(u || '')
  if (s.indexOf('https://cdn.jsdmirror.com/') === 0) return 'jsdmirror'
  if (s.indexOf('https://ghfast.top/') === 0) return 'ghfast'
  if (s.indexOf('https://gh-proxy.com/') === 0) return 'gh-proxy'
  if (s.indexOf('https://ghproxy.net/') === 0) return 'ghproxy'
  if (s.indexOf('https://fastly.jsdelivr.net/') === 0 || s.indexOf('https://cdn.jsdelivr.net/') === 0) return 'jsdelivr'
  if (s.indexOf('https://raw.githubusercontent.com/') === 0) return 'raw'
  return ''
}
