/**
 * 应用内确认弹窗（替代浏览器原生 confirm）。
 */
import React from 'react'
import { Modal } from './Modal.js'

export function ConfirmDialog({ confirmBox, onClose }) {
  if (!confirmBox) return null
  const h = React.createElement
  return h(Modal, {
    title: confirmBox.title,
    onClose,
    children: [
      ...(confirmBox.lines || []).map((line, i) => h('p', { key: i }, line)),
      h('div', { key: 'acts', className: 'row', style: { marginTop: 16 } },
        h('button', {
          className: 'btn-primary',
          onClick: () => {
            const run = confirmBox.onConfirm
            onClose()
            if (run) run()
          },
        }, confirmBox.confirmLabel || '确认'),
        h('button', { onClick: onClose }, '取消'),
      ),
    ],
  })
}
