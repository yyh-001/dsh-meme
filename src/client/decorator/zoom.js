/**
 * 点击聊天里的图放大查看：滚轮与键盘（+/-/0）缩放、缩放百分比胶囊、双击复位、Esc 或点背景关闭（issue #44 / #57 / #74）。
 */

export const INTERACTIVE_IMG_SEL = 'button,a,[role="button"],[role="link"],[role="menuitem"],[role="tab"],input,select,textarea,label,summary'

/**
 * @param {Document} [doc] 测试注入用；缺省取全局 document
 * @returns {() => void} 卸载：摘监听、摘遮罩
 */
export function installMemeZoom(doc) {
  const d = doc || (typeof document === 'undefined' ? null : document)
  if (!d || typeof d.addEventListener !== 'function' || d.__dshMemeZoom) return () => {}
  d.__dshMemeZoom = true

  let box = null
  let pic = null
  let badge = null
  let scale = 1
  // 按下是否落在遮罩背景上：在图片上按下拖到背景松开时，浏览器会在共同祖先（遮罩）上补 click，
  // 只有按下和松开都在背景上才关（和选文字拖出去不关是同一个道理）。
  let downOnBox = false

  const applyScale = (next) => {
    scale = Math.min(6, Math.max(0.4, next))
    if (pic) pic.style.transform = 'scale(' + scale + ')'
    if (badge) badge.textContent = Math.round(scale * 100) + '%'
  }

  const close = () => {
    if (!box) return
    box.style.display = 'none'
    applyScale(1)
  }

  const ensure = () => {
    if (box) return box
    box = d.createElement('div')
    box.setAttribute('data-meme-zoom', '1')
    box.setAttribute('role', 'dialog')
    box.setAttribute('aria-modal', 'true')
    box.setAttribute('aria-label', '图片预览')
    // Keep z-index:2147483000 verbatim (issue #74).
    box.style.cssText = 'position:fixed;inset:0;z-index:2147483000;display:none;align-items:center;justify-content:center;background:rgba(0,0,0,.78);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);cursor:zoom-out;padding:24px;box-sizing:border-box'

    // Keep pic as box.children[0] (verified by client-zoom.test.mjs).
    pic = d.createElement('img')
    pic.setAttribute('data-meme-zoom-img', '1')
    pic.style.cssText = 'max-width:100%;max-height:100%;border-radius:14px;box-shadow:0 20px 64px rgba(0,0,0,.55);display:block;transition:transform .14s cubic-bezier(0.22,1,0.36,1);transform-origin:center center'
    box.appendChild(pic)

    badge = d.createElement('div')
    badge.setAttribute('data-meme-zoom-badge', '1')
    badge.textContent = '100%'
    badge.style.cssText = 'position:absolute;top:18px;right:20px;padding:4px 11px;border-radius:999px;background:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 84%,transparent);color:var(--dsw-alias-label-primary);border:1px solid var(--dsw-alias-border-l1);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);box-shadow:0 4px 16px rgba(0,0,0,.24);font-size:12px;font-weight:600;pointer-events:none'
    box.appendChild(badge)

    const tip = d.createElement('div')
    tip.setAttribute('data-meme-zoom-tip', '1')
    tip.textContent = '滚轮 / + - 缩放 · 0 或双击复位 · Esc 或点背景关闭'
    tip.style.cssText = 'position:absolute;bottom:18px;left:50%;transform:translateX(-50%);padding:5px 14px;border-radius:999px;background:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 82%,transparent);color:var(--dsw-alias-label-secondary);border:1px solid var(--dsw-alias-border-l1);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);box-shadow:0 4px 16px rgba(0,0,0,.22);font-size:12px;white-space:nowrap;pointer-events:none'
    box.appendChild(tip)

    box.addEventListener('mousedown', (e) => { downOnBox = e.target === box })
    box.addEventListener('click', (e) => {
      const startedOnBox = downOnBox
      downOnBox = false
      if (startedOnBox && e.target === box) close()
    })
    box.addEventListener('wheel', (e) => {
      e.preventDefault()
      applyScale(scale * (e.deltaY < 0 ? 1.15 : 0.87))
    }, { passive: false })
    box.addEventListener('dblclick', () => applyScale(1))
    ;(d.body || d.documentElement).appendChild(box)
    return box
  }

  const open = (url, alt) => {
    if (!url) return
    ensure()
    pic.src = url
    pic.alt = alt || ''
    applyScale(1)
    box.style.display = 'flex'
  }

  const onKeydown = (e) => {
    if (!e || !box || box.style.display === 'none') return
    if (e.key === 'Escape') {
      if (typeof e.preventDefault === 'function') e.preventDefault()
      close()
      return
    }
    if (e.key === '+' || e.key === '=') {
      if (typeof e.preventDefault === 'function') e.preventDefault()
      applyScale(scale * 1.15)
      return
    }
    if (e.key === '-' || e.key === '_') {
      if (typeof e.preventDefault === 'function') e.preventDefault()
      applyScale(scale * 0.87)
      return
    }
    if (e.key === '0') {
      if (typeof e.preventDefault === 'function') e.preventDefault()
      applyScale(1)
    }
  }

  const onClick = (e) => {
    const t = e.target
    if (!t || t.tagName !== 'IMG' || t === pic) return
    if (!t.closest) return
    if (!t.closest('img[data-meme-img]') && !t.closest('[data-slot="conversation.chat.node"]')) return
    if (t.closest(INTERACTIVE_IMG_SEL)) return
    e.preventDefault()
    e.stopPropagation()
    open(t.currentSrc || t.src, t.alt)
  }

  d.addEventListener('keydown', onKeydown, true)
  d.addEventListener('click', onClick, true)

  return () => {
    d.removeEventListener('keydown', onKeydown, true)
    d.removeEventListener('click', onClick, true)
    if (box && box.parentNode) box.parentNode.removeChild(box)
    box = null
    pic = null
    badge = null
    delete d.__dshMemeZoom
  }
}
