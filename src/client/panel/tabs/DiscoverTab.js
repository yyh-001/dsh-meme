/**
 * 发现标签页：远程图库目录搜索、缓存/不可用/重试提示、卡片安装与预览。
 */
import React from 'react'
import { createTranslator } from '../../../shared/i18n.js'
import { PackCard } from '../components/PackCard.js'

export function DiscoverTab({
  remoteQuery,
  setRemoteQuery,
  mkQuery,
  remoteDir,
  remoteDirLoading,
  remoteDirCached,
  remoteDirError,
  discoverCards,
  remoteBusy,
  locale = 'zh',
  onReloadDir,
  onStartArchive,
  onStartRemote,
  onOpenPreview,
}) {
  const h = React.createElement
  const t = React.useMemo(() => createTranslator(locale), [locale])

  return h(React.Fragment, null,
    h('div', { className: 'row', style: { width: '100%' } },
      h('input', {
        type: 'text',
        value: remoteQuery,
        onChange: (e) => setRemoteQuery(e.target.value),
        placeholder: t('discover.searchPlaceholder'),
        style: { flex: 1, minWidth: 160 },
      }),
    ),
    remoteDirCached ? h('div', { className: 'notice', title: remoteDirError || undefined },
      t('discover.cachedNotice')) : null,
    discoverCards.length === 0
      ? h('div', { className: 'mk-empty' },
        remoteDirLoading
          ? t('discover.loading')
          : (remoteDir === null
            ? h(React.Fragment, null,
              h('div', null, t('discover.unavailable') + (remoteDirError ? ':' + String(remoteDirError).slice(0, 120) : t('discover.unavailableFallback'))),
              h('button', { onClick: onReloadDir, style: { marginTop: 8 } }, t('discover.retry')),
              h('div', { style: { marginTop: 8, fontSize: 11, lineHeight: 1.6 } }, t('discover.mirrorGuide')))
            : (mkQuery
              ? t('discover.emptyMatch')
              : h(React.Fragment, null,
                h('div', null, t('discover.emptyCatalog')),
                h('button', { onClick: onReloadDir, style: { marginTop: 8 } }, t('discover.retry'))))))
      : h('div', { className: 'mk-grid' }, discoverCards.map((row) => h(PackCard, {
        key: row.key,
        row,
        onOpen: () => onOpenPreview(row),
        acts: [
          row.downloaded ? null : h('button', {
            key: 'install',
            className: 'btn-primary',
            onClick: () => (row.entry.archiveUrl
              ? onStartArchive(row.entry)
              : onStartRemote(row.entry.manifestUrl, row.entry.id || '')),
            disabled: remoteBusy || !!row.job,
          }, row.job ? t('discover.downloading') : t('library.install')),
        ].filter(Boolean),
      }))),
  )
}
