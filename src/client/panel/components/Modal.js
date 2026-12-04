/**
 * 面板通用弹窗外壳。
 */
import React from 'react'

export function Modal({ title, onClose, closeDisabled = false, showCloseButton = false, style, children }) {
  const h = React.createElement
  const handleMaskClick = () => {
    if (!closeDisabled && typeof onClose === 'function') onClose()
  }
  return h('div', { className: 'meme-modal-mask', onClick: handleMaskClick },
    h('div', { className: 'meme-modal', style, onClick: (e) => e.stopPropagation() },
      showCloseButton
        ? h('div', { className: 'meme-modal-head' },
          h('h3', null, title),
          h('button', {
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
