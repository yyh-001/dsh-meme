/**
 * 目录浏览弹窗（走插件自身 browse API，兼容 WSL、桌面端与 Windows 多盘符切换，issue #83）。
 */
import React from 'react'
import { createTranslator } from '../../../shared/i18n.js'
import { Modal } from './Modal.js'

export function DirBrowserModal({
  open,
  browseList,
  browseErr,
  locale = 'zh',
  onBrowseTo,
  onSelect,
  onClose,
}) {
  if (!open || !browseList) return null
  const h = React.createElement
  const t = createTranslator(locale)
  const isDrivesRoot = !!browseList.isDrivesRoot
  const drives = Array.isArray(browseList.drives) ? browseList.drives : []
  const curPath = String(browseList.path || '')
  const curDrivePrefix = curPath.slice(0, 3).toUpperCase()
  const canSelect = !isDrivesRoot && !!curPath

  return h(Modal, {
    title: t('dir.title'),
    style: { width: 440 },
    onClose,
    children: [
      h('div', { key: 'path', className: 'total', style: { wordBreak: 'break-all' } },
        isDrivesRoot ? t('dir.thisPcHint') : curPath),
      drives.length > 0
        ? h('div', {
          key: 'drives',
          className: 'row',
          'data-dir-drives': '1',
          style: { flexWrap: 'wrap', gap: 4, alignItems: 'center' },
        },
        h('span', { style: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)' } }, t('dir.drives')),
        drives.map((d) => {
          const active = !isDrivesRoot && curDrivePrefix === String(d).slice(0, 3).toUpperCase()
          return h('button', {
            key: d,
            type: 'button',
            className: active ? 'btn-primary' : '',
            onClick: () => onBrowseTo(d),
            style: { padding: '2px 8px', fontSize: 12 },
          }, '💾 ' + d)
        }))
        : null,
      h('div', { key: 'crumbs', className: 'row', style: { flexWrap: 'wrap', gap: 4 } },
        h('button', {
          type: 'button',
          onClick: () => { if (browseList.parent) onBrowseTo(browseList.parent) },
          disabled: !browseList.parent,
          style: { padding: '3px 8px', fontSize: 12 },
        }, t('dir.up')),
        (browseList.breadcrumbs || []).map((c, i) =>
          h('button', {
            key: c.path,
            type: 'button',
            onClick: () => onBrowseTo(c.path),
            style: { padding: '3px 8px', fontSize: 12 },
          }, (i === 0 ? (c.path === '__drives__' ? '💻 ' : '🏠 ') : '') + (c.path === '__drives__' ? t('dir.thisPc') : c.name))),
      ),
      h('div', {
        key: 'entries',
        className: 'mm-dir-list',
      },
      (browseList.entries || []).length === 0
        ? h('div', { className: 'empty' }, t('dir.empty'))
        : (browseList.entries || []).map((e) =>
          h('button', {
            key: e.path,
            type: 'button',
            onClick: () => onBrowseTo(e.path),
          }, (e.isDrive ? '💾 ' : '📁 ') + e.name))),
      browseErr ? h('div', { key: 'err', className: 'notice' }, browseErr) : null,
      h('div', { key: 'acts', className: 'modal-acts' },
        h('button', { type: 'button', onClick: onClose }, t('common.cancel')),
        h('button', {
          type: 'button',
          className: 'btn-primary',
          disabled: !canSelect,
          onClick: () => {
            if (!canSelect) return
            onSelect(curPath)
            onClose()
          },
        }, t('dir.useDir')),
      ),
    ],
  })
}
