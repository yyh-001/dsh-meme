/**
 * 目录浏览弹窗（走插件自身 browse API，兼容 WSL 与桌面端）。
 */
import React from 'react'
import { Modal } from './Modal.js'

export function DirBrowserModal({ open, browseList, browseErr, onBrowseTo, onSelect, onClose }) {
  if (!open || !browseList) return null
  const h = React.createElement
  return h(Modal, {
    title: '选择表情包目录',
    style: { width: 420 },
    onClose,
    children: [
      h('div', { key: 'path', className: 'total', style: { wordBreak: 'break-all' } }, browseList.path),
      h('div', { key: 'crumbs', className: 'row', style: { flexWrap: 'wrap', gap: 4 } },
        h('button', {
          onClick: () => { if (browseList.parent) onBrowseTo(browseList.parent) },
          disabled: !browseList.parent,
          style: { padding: '3px 8px', fontSize: 12 },
        }, '⬆ 上一级'),
        (browseList.breadcrumbs || []).map((c, i) =>
          h('button', { key: c.path, onClick: () => onBrowseTo(c.path), style: { padding: '3px 8px', fontSize: 12 } },
            (i === 0 ? '🏠 ' : '') + c.name)),
      ),
      h('div', {
        key: 'entries',
        className: 'mm-dir-list',
      },
        (browseList.entries || []).length === 0
          ? h('div', { className: 'empty' }, '(空目录)')
          : (browseList.entries || []).map((e) =>
            h('button', { key: e.path, onClick: () => onBrowseTo(e.path) },
              '📁 ' + e.name)),
      ),
      browseErr ? h('div', { key: 'err', className: 'notice' }, browseErr) : null,
      h('div', { key: 'acts', className: 'modal-acts' },
        h('button', { onClick: onClose }, '取消'),
        h('button', {
          className: 'btn-primary',
          onClick: () => {
            onSelect(browseList.path)
            onClose()
          },
        }, '使用此目录'),
      ),
    ],
  })
}
