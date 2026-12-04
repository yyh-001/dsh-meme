/**
 * 子路径部署前缀（issue #64）与 CSS url(...) 转义工具。
 *
 * DSH 挂在反代子路径（如 fnOS 的 /app/<id>/）下时，插件自己的 HTTP 路由
 * （/dsh-memes-api、/dsh-memes/...）必须带同一前缀，否则请求落到反代 SPA 兜底。
 */

/* global __DSH_MEME_BOOT__ */

export function detectAppBase(doc, href) {
  const strip = (p) => String(p || '').replace(/\/+$/, '')
  const fromPath = (p) => {
    const m = /^(.*?)\/plugins\//.exec(String(p || ''))
    return m ? strip(m[1]) : null
  }
  if (!doc) return ''
  try {
    const src = doc.currentScript && doc.currentScript.src
    if (src) {
      const base = fromPath(new URL(src, doc.baseURI || href).pathname)
      if (base !== null) return base
    }
  } catch (e) { /* 非浏览器 / 非脚本方式加载 */ }
  try {
    for (const el of doc.querySelectorAll('script[src]')) {
      const base = fromPath(new URL(el.src, doc.baseURI || href).pathname)
      if (base !== null) return base
    }
  } catch (e) { /* 极简 DOM 没有完整查询能力 */ }
  // 兜底：页面本身就在应用根（DSH 的会话选择走 query/hash，pathname 不会深入）
  try {
    const path = new URL(doc.baseURI).pathname
    if (path.endsWith('/')) return strip(path)
  } catch (e) { /* 无 document.baseURI */ }
  return ''
}

function resolveBootAppBase() {
  if (typeof __DSH_MEME_BOOT__ !== 'undefined' && __DSH_MEME_BOOT__) {
    return detectAppBase({
      currentScript: __DSH_MEME_BOOT__.scriptSrc ? { src: __DSH_MEME_BOOT__.scriptSrc } : null,
      baseURI: __DSH_MEME_BOOT__.baseURI,
      querySelectorAll: () => (__DSH_MEME_BOOT__.scripts || []).map((src) => ({ src })),
    }, __DSH_MEME_BOOT__.href || '')
  }
  return detectAppBase(
    typeof document === 'undefined' ? null : document,
    typeof location === 'undefined' ? '' : location.href,
  )
}

export const APP_BASE = resolveBootAppBase()

/** 站内根绝对路径补应用前缀；外部 URL、协议相对、blob:/data: 原样返回。 */
export function absAppPath(u) {
  const s = String(u == null ? '' : u)
  if (!s || s[0] !== '/' || s[1] === '/') return s
  if (!APP_BASE || s === APP_BASE || s.indexOf(APP_BASE + '/') === 0) return s
  return APP_BASE + s
}

/** 将相对图库路径拼成带 origin 与 APP_BASE 的绝对图片地址。 */
export function absMemeUrl(u, path) {
  if (u && /^https?:\/\//.test(u)) return u
  const rel = u || (path ? '/dsh-memes/' + path : '')
  try {
    return new URL(absAppPath(rel), window.location.origin).href
  } catch (e) {
    return rel
  }
}

/** 转义 CSS url("...") 内部字符，防止含双引号/反斜杠/换行的 URL 破坏样式或注入。 */
export function escapeCssUrl(u) {
  return String(u == null ? '' : u)
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r/g, '\\d ')
    .replace(/\n/g, '\\a ')
}

/** 构造安全的 CSS `url("...")` 字符串；空串返回 ''。 */
export function cssUrl(u) {
  const s = String(u == null ? '' : u)
  return s ? 'url("' + escapeCssUrl(s) + '")' : ''
}
