/**
 * 图库标签页：已安装图库列表、新建图包库、导入 ZIP 图库。
 */
import React from 'react'
import { createTranslator } from '../../../shared/i18n.js'
import { PackCard } from '../components/PackCard.js'

export function LibraryTab({
  libraryCards,
  packId,
  curPack,
  packSaving,
  uploading,
  remoteBusy,
  importFileRef,
  locale = 'zh',
  onQuickUploadImages,
  onOpenCreatePack,
  onImportPack,
  onGoSettings,
  onExportPack,
  onOpenSubmitPack,
  onEditPack,
  onDeletePackPrompt,
  onStartArchive,
  onStartRemote,
}) {
  const h = React.createElement
  const t = React.useMemo(() => createTranslator(locale), [locale])

  const updateBtn = (row) => h('button', {
    key: 'update',
    onClick: row.sub
      ? () => (row.sub.archiveUrl ? onStartArchive(row.sub) : onStartRemote(row.sub.url, row.sub.id))
      : () => (row.entry.archiveUrl ? onStartArchive(row.entry) : onStartRemote(row.entry.manifestUrl, row.entry.id || '')),
    disabled: remoteBusy || !!row.job,
  }, row.downloaded ? t('library.update') : t('library.install'))

  return h(React.Fragment, null,
    h('div', { className: 'row', style: { width: '100%' } },
      onQuickUploadImages
        ? h('button', {
          type: 'button',
          className: 'btn-primary',
          disabled: packSaving || uploading,
          onClick: onQuickUploadImages,
        }, t('library.uploadImages'))
        : null,
      h('button', {
        type: 'button',
        className: onQuickUploadImages ? '' : 'btn-primary',
        disabled: packSaving,
        onClick: onOpenCreatePack,
      }, t('library.createPack')),
      h('button', {
        type: 'button',
        disabled: uploading,
        onClick: () => importFileRef.current && importFileRef.current.click(),
      }, t('library.importPack')),
    ),
    h('div', { className: 'mm-quick-guide', 'data-quick-guide': '1' },
      h('span', { className: 'mm-quick-guide-text' }, t('library.quickGuide')),
      onGoSettings
        ? h('button', {
          type: 'button',
          className: 'mm-quick-guide-link',
          onClick: onGoSettings,
        }, t('library.goSettings'))
        : null,
    ),
    h('input', {
      ref: importFileRef,
      type: 'file',
      accept: '.zip,application/zip',
      style: { display: 'none' },
      onChange: onImportPack,
    }),
    libraryCards.length === 0
      ? h('div', { className: 'empty' }, t('library.empty'))
      : h('div', { className: 'mk-grid' }, libraryCards.map((row) => h(PackCard, {
        key: row.key,
        row,
        onOpen: () => onEditPack(row.packId),
        acts: [
          row.downloaded
            ? h('button', { key: 'export', onClick: () => onExportPack(row.packId, row.name) }, t('library.export'))
            : null,
          row.packId === packId && curPack && curPack.count > 0
            ? h('button', { key: 'submit', disabled: packSaving, onClick: onOpenSubmitPack }, t('library.submit'))
            : null,
          (!row.downloaded || row.hasUpdate) ? updateBtn(row) : null,
          row.downloaded
            ? h('button', { key: 'delete', className: 'mk-danger', disabled: packSaving, onClick: () => onDeletePackPrompt(row) }, t('library.delete'))
            : null,
        ].filter(Boolean),
      }))),
  )
}
