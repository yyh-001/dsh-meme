/**
 * 发现标签页：远程图库目录搜索、缓存/不可用/重试提示、卡片安装与预览。
 */
import React from 'react'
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
  onReloadDir,
  onStartArchive,
  onStartRemote,
  onOpenPreview,
}) {
  const h = React.createElement

  return h(React.Fragment, null,
    h('div', { className: 'row', style: { width: '100%' } },
      h('input', {
        type: 'text',
        value: remoteQuery,
        onChange: (e) => setRemoteQuery(e.target.value),
        placeholder: '搜索图库…',
        style: { flex: 1, minWidth: 160 },
      }),
    ),
    remoteDirCached ? h('div', { className: 'notice', title: remoteDirError || undefined },
      '网络暂不可用,目录来自本地缓存,安装可能失败') : null,
    discoverCards.length === 0
      ? h('div', { className: 'mk-empty' },
        remoteDirLoading
          ? '正在拉取图库目录…'
          : (remoteDir === null
            ? h(React.Fragment, null,
              h('div', null, '图库目录暂不可用' + (remoteDirError ? ':' + String(remoteDirError).slice(0, 120) : '(检查网络或稍后重试)')),
              h('button', { onClick: onReloadDir, style: { marginTop: 8 } }, '重试'),
              h('div', { style: { marginTop: 8, fontSize: 11, lineHeight: 1.6 } },
                '国内网络可在 设置 → 图库目录源 选择「镜像源」;目录地址错误也会这样'))
            : (mkQuery
              ? '没有匹配的图库'
              : h(React.Fragment, null,
                h('div', null, '目录暂无内容'),
                h('button', { onClick: onReloadDir, style: { marginTop: 8 } }, '重试')))))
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
          }, row.job ? '下载中…' : '安装'),
        ].filter(Boolean),
      }))),
  )
}
