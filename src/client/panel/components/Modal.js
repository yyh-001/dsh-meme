/**
 * 面板通用弹窗外壳（支持遮罩模糊、弹入动效与 Escape 关闭）。
 */
import React from 'react'

export function Modal({ title, onClose, closeDisabled = false, showCloseButton = false, style, children }) {
  const h = React.createElement
  const onCloseRef = React.useRef(onClose)
  onCloseRef.current = onClose

  React.useEffect(() => {
    if (closeDisabled) return
    if (typeof document === 'undefined' || typeof document.addEventListener !== 'function') return
    const onKeyDown = (e) => {
      if (!e || e.key !== 'Escape') return
      if (typeof e.preventDefault === 'function') e.preventDefault()
      if (typeof e.stopPropagation === 'function') e.stopPropagation()
      if (typeof onCloseRef.current === 'function') onCloseRef.current()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      if (typeof document.removeEventListener === 'function') {
        document.removeEventListener('keydown', onKeyDown)
      }
    }
  }, [closeDisabled])

  const handleMaskClick = () => {
    if (!closeDisabled && typeof onClose === 'function') onClose()
  }
  return h('div', { className: 'meme-modal-mask', onClick: handleMaskClick },
    h('div', {
      className: 'meme-modal',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-label': title || undefined,
      style,
      onClick: (e) => e.stopPropagation(),
    },
      showCloseButton
        ? h('div', { className: 'meme-modal-head' },
          h('h3', null, title),
          h('button', {
            type: 'button',
            className: 'meme-x',
            title: '关闭',
            'aria-label': '关闭',
            disabled: closeDisabled,
            onClick: () => { if (typeof onClose === 'function') onClose() },
          }, '×'),
        )
        : (title ? h('h3', null, title) : null),
      children,
    ),
  )
}
