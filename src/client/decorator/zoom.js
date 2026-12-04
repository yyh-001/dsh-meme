/**
 * 点击聊天里的图放大查看：滚轮缩放、双击复位、Esc 或点背景关闭（issue #44 / #57 / #74）。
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
  let scale = 1

  const close = () => {
    if (!box) return
    box.style.display = 'none'
    scale = 1
    pic.style.transform = 'scale(1)'
  }

  const ensure = () => {
    if (box) return box
    box = d.createElement('div')
    box.setAttribute('data-meme-zoom', '1')
    // Keep z-index:2147483000 verbatim (issue #74).
    box.style.cssText = 'position:fixed;inset:0;z-index:2147483000;display:none;align-items:center;justify-content:center;background:rgba(0,0,0,.78);backdrop-filter:blur(6px);cursor:zoom-out;padding:24px;box-sizing:border-box'
    pic = d.createElement('img')
    pic.setAttribute('data-meme-zoom-img', '1')
    pic.style.cssText = 'max-width:100%;max-height:100%;border-radius:12px;box-shadow:0 18px 60px rgba(0,0,0,.6);display:block;transition:transform .12s ease-out;transform-origin:center center'
    box.appendChild(pic)
    const tip = d.createElement('div')
    tip.textContent = '滚轮缩放 · 双击复位 · Esc 或点背景关闭'
    tip.style.cssText = 'position:absolute;bottom:18px;left:0;right:0;text-align:center;color:rgba(255,255,255,.72);font-size:12px;pointer-events:none'
    box.appendChild(tip)
    box.addEventListener('click', (e) => { if (e.target === box) close() })
    box.addEventListener('wheel', (e) => {
      e.preventDefault()
      scale = Math.min(6, Math.max(0.4, scale * (e.deltaY < 0 ? 1.15 : 0.87)))
      pic.style.transform = 'scale(' + scale + ')'
    }, { passive: false })
    box.addEventListener('dblclick', () => { scale = 1; pic.style.transform = 'scale(1)' })
    ;(d.body || d.documentElement).appendChild(box)
    return box
  }

  const open = (url, alt) => {
    if (!url) return
    ensure()
    pic.src = url
    pic.alt = alt || ''
    scale = 1
    pic.style.transform = 'scale(1)'
    box.style.display = 'flex'
  }

  const onKeydown = (e) => { if (e.key === 'Escape') close() }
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
    delete d.__dshMemeZoom
  }
}
