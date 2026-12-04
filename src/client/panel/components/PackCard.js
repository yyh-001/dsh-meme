/**
 * 图库页与发现页共用的图库卡片组件。
 */
import React from 'react'
import { cssUrl } from '../../app-base.js'
import { MemeRemoteImage, imageUrl } from './RemoteImage.js'

export function PackCard({ row, acts, onOpen }) {
  const h = React.createElement
  const job = row.job
  const pct = job && job.total ? Math.round(((job.done + job.failed) / job.total) * 100) : 0
  return h('div', {
    className: 'mk-card' + (onOpen ? ' mk-card-open' : '') + (row.enabled ? ' is-enabled' : ''),
    ...(onOpen ? {
      tabIndex: 0,
      onClick: () => onOpen(row),
      onKeyDown: (e) => {
        if (!e || e.target !== e.currentTarget) return
        if (e.key === 'Enter' || e.key === ' ') {
          if (typeof e.preventDefault === 'function') e.preventDefault()
          onOpen(row)
        }
      },
      title: '点击打开',
    } : {}),
  },
    row.cover
      ? h('div', { className: 'mk-cover' },
        (row.name || '?').slice(0, 1),
        h(MemeRemoteImage, {
          className: 'mk-cover-img',
          src: row.cover,
          style: {
            backgroundImage: cssUrl(imageUrl(row.cover)),
            backgroundSize: 'cover',
            backgroundPosition: 'center 28%',
            backgroundRepeat: 'no-repeat',
          },
        }))
      : h('div', { className: 'mk-cover mk-cover-fallback' }, (row.name || '?').slice(0, 1)),
    h('div', { className: 'mk-body' },
      h('div', { className: 'mk-title' },
        h('span', { className: 'mk-name', title: row.name }, row.name),
        row.onToggle
          ? h('span', {
            className: 'switch' + (row.enabled ? ' on' : ''),
            role: 'switch',
            tabIndex: 0,
            'aria-checked': row.enabled ? 'true' : 'false',
            title: row.enabled ? '模型正在使用这个图库,点击关闭' : '点击打开:模型可以用这个图库发图',
            onClick: (e) => { if (e && typeof e.stopPropagation === 'function') e.stopPropagation(); row.onToggle(!row.enabled) },
            onKeyDown: (e) => {
              if (!e || (e.key !== 'Enter' && e.key !== ' ')) return
              if (typeof e.preventDefault === 'function') e.preventDefault()
              if (typeof e.stopPropagation === 'function') e.stopPropagation()
              row.onToggle(!row.enabled)
            },
          })
          : null,
      ),
      row.meta ? h('div', { className: 'mk-meta', title: row.meta }, row.meta) : null,
      row.desc ? h('div', { className: 'mk-desc', title: row.desc }, row.desc) : null,
      row.tags && row.tags.length
        ? h('div', { className: 'mk-chips' }, row.tags.slice(0, 4).map((t) => h('span', { key: t, className: 'mk-chip' }, t)))
        : null,
      job ? h('div', { className: 'mk-progress-wrap' },
        h('div', { className: 'mk-progress' },
          job.total
            ? h('div', { className: 'mk-progress-bar', style: { width: pct + '%' } })
            : h('div', { className: 'mk-progress-bar mk-progress-unknown' })),
        h('span', { className: 'mk-progress-text' }, (job.message || '下载中…') + (job.total ? ' ' + pct + '%' : '')),
      ) : null,
      h('div', { className: 'mk-acts', onClick: (e) => e.stopPropagation() }, acts),
    ),
  )
}
