/**
 * 图库标签页：已安装图库列表、新建图包库、导入 ZIP 图库。
 */
import React from 'react'
import { PackCard } from '../components/PackCard.js'

export function LibraryTab({
  libraryCards,
  packId,
  curPack,
  packSaving,
  uploading,
  remoteBusy,
  importFileRef,
  onOpenCreatePack,
  onImportPack,
  onExportPack,
  onOpenSubmitPack,
  onEditPack,
  onDeletePackPrompt,
  onStartArchive,
  onStartRemote,
}) {
  const h = React.createElement

  const updateBtn = (row) => h('button', {
    key: 'update',
    onClick: row.sub
      ? () => (row.sub.archiveUrl ? onStartArchive(row.sub) : onStartRemote(row.sub.url, row.sub.id))
      : () => (row.entry.archiveUrl ? onStartArchive(row.entry) : onStartRemote(row.entry.manifestUrl, row.entry.id || '')),
    disabled: remoteBusy || !!row.job,
  }, row.downloaded ? '更新' : '安装')

  return h(React.Fragment, null,
    h('div', { className: 'row', style: { width: '100%' } },
      h('button', { className: 'btn-primary', disabled: packSaving, onClick: onOpenCreatePack }, '新建图包库'),
      h('button', { disabled: uploading, onClick: () => importFileRef.current && importFileRef.current.click() }, '导入图库'),
    ),
    h('input', {
      ref: importFileRef,
      type: 'file',
      accept: '.zip,application/zip',
      style: { display: 'none' },
      onChange: onImportPack,
    }),
    libraryCards.length === 0
      ? h('div', { className: 'empty' }, '还没有图库')
      : h('div', { className: 'mk-grid' }, libraryCards.map((row) => h(PackCard, {
        key: row.key,
        row,
        onOpen: () => onEditPack(row.packId),
        acts: [
          row.downloaded
            ? h('button', { key: 'export', onClick: () => onExportPack(row.packId, row.name) }, '导出')
            : null,
          row.packId === packId && curPack && curPack.count > 0
            ? h('button', { key: 'submit', disabled: packSaving, onClick: onOpenSubmitPack }, '投稿')
            : null,
          (!row.downloaded || row.hasUpdate) ? updateBtn(row) : null,
          row.downloaded
            ? h('button', { key: 'delete', className: 'mk-danger', disabled: packSaving, onClick: () => onDeletePackPrompt(row) }, '删除')
            : null,
        ].filter(Boolean),
      }))),
  )
}
