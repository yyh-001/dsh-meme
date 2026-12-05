/**
 * 图库二级详情页：表情列表、搜索/分类筛选、扫描新增、图库体检、单图/批量上传弹窗与编辑弹窗。
 */
import React from 'react'
import { TAG_ZH } from '../../../shared/constants.js'
import { createTranslator, tagDisplay, tagOptionLabel } from '../../../shared/i18n.js'
import { fmtBytes } from '../../../shared/format.js'
import { absAppPath, cssUrl } from '../../app-base.js'
import { Modal } from '../components/Modal.js'
import { PackHealthModal } from '../components/PackHealthModal.js'

const VALID_IMAGE_RE = /\.(jpg|jpeg|png|gif|webp)$/i

export function PackDetailView({
  packView,
  curPack,
  total,
  memeRoot,
  memes,
  tags,
  q,
  setQ,
  tagFilter,
  setTagFilter,
  busy,
  scanning,
  notice,
  edit,
  setEdit,
  uploadOpen,
  setUploadOpen,
  onCloseUpload,
  onClearSingleFile,
  upFile,
  upPreview,
  upTag,
  setUpTag,
  upNewTag,
  setUpNewTag,
  upCaption,
  setUpCaption,
  upKeywords,
  setUpKeywords,
  uploading,
  recognizing,
  fileRef,
  batch,
  apiPost,
  applyRoot,
  locale = 'zh',
  onBack,
  onLoad,
  onScanPack,
  onPickFile,
  onDropFile,
  onRecognize,
  onConfirmUpload,
  onSaveEdit,
  onDelete,
  onDeleteTag,
}) {
  const h = React.createElement
  const t = React.useMemo(() => createTranslator(locale), [locale])
  const [dragOver, setDragOver] = React.useState(false)
  const [healthOpen, setHealthOpen] = React.useState(false)
  React.useEffect(() => { if (!uploadOpen) setDragOver(false) }, [uploadOpen])

  const isBatchMode = !!(batch && batch.isBatch)
  const allTagOptions = React.useMemo(() => [...new Set([...(tags || []), ...Object.keys(TAG_ZH)])], [tags])

  const editMemeUrl = edit ? (memes.find((m) => m.path === edit.path)?.url || '') : ''
  const shotBg = (url) => {
    const img = cssUrl(url)
    return img ? img + ', var(--mm-matte-check)' : 'var(--mm-matte-check)'
  }

  const routeFiles = (files, rawEv) => {
    const list = Array.from(files || []).filter(Boolean)
    if (list.length === 0) return
    if (batch && isBatchMode) {
      batch.addFiles(list)
      return
    }
    if (list.length === 1) {
      if (rawEv && typeof onPickFile === 'function') {
        onPickFile(rawEv)
      } else if (typeof onDropFile === 'function') {
        onDropFile(list[0])
      } else if (typeof onPickFile === 'function') {
        onPickFile({ target: { files: [list[0]], value: '' } })
      }
      return
    }
    const valid = list.filter((f) => f && typeof f.name === 'string' && VALID_IMAGE_RE.test(f.name))
    if (valid.length <= 1) {
      const target = valid[0] || list[0]
      if (typeof onDropFile === 'function') onDropFile(target)
      else if (typeof onPickFile === 'function') onPickFile({ target: { files: [target], value: '' } })
      return
    }
    if (batch) {
      if (typeof onClearSingleFile === 'function') onClearSingleFile()
      batch.addFiles(list, { replace: true })
    }
  }

  const handleFileInputChange = (ev) => {
    const files = ev && ev.target && ev.target.files ? Array.from(ev.target.files) : []
    if (files.length <= 1 && !isBatchMode) {
      if (typeof onPickFile === 'function') onPickFile(ev)
      return
    }
    if (ev && ev.target) ev.target.value = ''
    routeFiles(files, null)
  }

  const handleDragOver = (e) => {
    if (e && typeof e.preventDefault === 'function') e.preventDefault()
    if (e && typeof e.stopPropagation === 'function') e.stopPropagation()
    if (!dragOver) setDragOver(true)
  }
  const handleDragLeave = (e) => {
    if (e && typeof e.preventDefault === 'function') e.preventDefault()
    if (e && e.currentTarget && e.relatedTarget
      && typeof e.currentTarget.contains === 'function'
      && e.currentTarget.contains(e.relatedTarget)) return
    setDragOver(false)
  }
  const handleDrop = (e) => {
    if (e && typeof e.preventDefault === 'function') e.preventDefault()
    if (e && typeof e.stopPropagation === 'function') e.stopPropagation()
    setDragOver(false)
    const files = e && e.dataTransfer && e.dataTransfer.files ? Array.from(e.dataTransfer.files) : []
    if (!files.length) return
    routeFiles(files, null)
  }

  const batchBusy = !!(batch && (batch.recognizing || batch.uploading))

  return h(React.Fragment, null,
    h('div', { className: 'row', style: { width: '100%' } },
      h('button', { onClick: onBack }, t('detail.back')),
      h('span', { style: { fontSize: 12, color: 'var(--dsw-alias-label-secondary)' } },
        (curPack ? curPack.name : packView) + ' · ' + t('detail.countUnit', { n: total })
          + (curPack && curPack.size ? ' · ' + fmtBytes(curPack.size) : '')),
    ),
    memeRoot ? h('div', { style: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)', wordBreak: 'break-all' } }, memeRoot) : null,
    h('div', { className: 'row' },
      h('input', {
        type: 'text',
        placeholder: t('detail.searchPlaceholder'),
        value: q,
        onChange: (e) => setQ(e.target.value),
        onKeyDown: (e) => { if (e.key === 'Enter') onLoad(q, tagFilter) },
        style: { width: 180 },
      }),
      h('button', { className: 'btn-primary', onClick: () => setUploadOpen(true) }, t('detail.upload')),
      h('select', {
        value: tagFilter,
        onChange: (e) => { setTagFilter(e.target.value); onLoad(q, e.target.value) },
      }, [
        h('option', { key: '', value: '' }, t('detail.allTags')),
        tags.map((tg) => h('option', { key: tg, value: tg }, tagOptionLabel(tg, locale))),
      ]),
      h('button', { onClick: () => onLoad(q, tagFilter), disabled: busy }, t('detail.search')),
      h('button', {
        onClick: onScanPack,
        disabled: scanning,
        title: locale === 'en'
          ? 'Index image files manually copied into this pack folder (preserves animated GIFs)'
          : '把图库目录里手动拷入、还没入索引的图片收进图库。动图 GIF 建议走这条路,原始动画保留',
      }, scanning ? t('detail.scanning') : t('detail.scan')),
      h('button', {
        type: 'button',
        onClick: () => setHealthOpen(true),
        title: locale === 'en'
          ? 'Audit duplicates, weak captions, boilerplate keywords, dead rows and unindexed files'
          : '检查重复文件、弱描述、模板噪音词、失效记录与未入库文件',
      }, t('detail.health')),
    ),
    notice ? h('div', { className: 'notice' }, notice) : null,
    memes.length === 0 && !busy
      ? h('div', { className: 'empty' }, t('detail.empty'))
      : h('div', { className: 'meme-grid' }, memes.map((m) => h('div', { key: m.path, className: 'meme-card' },
        h('div', { className: 'meme-thumb-wrap' },
          h('div', {
            className: 'meme-thumb',
            style: { backgroundImage: cssUrl(absAppPath(m.url)) },
            title: m.caption || m.file_name,
          }),
        ),
        h('div', { className: 'meta' },
          h('div', { className: 'tag' }, tagDisplay(m.tag, locale)),
          h('div', { className: 'cap' }, m.caption || m.file_name),
          m.size ? h('div', { style: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)' } }, fmtBytes(m.size)) : null,
          h('div', { className: 'acts' },
            h('button', { onClick: () => setEdit({ path: m.path, tag: m.tag, caption: m.caption || '', keywords: m.keywords || '' }) }, t('detail.edit')),
            h('button', { className: 'danger', onClick: () => onDelete(m) }, t('detail.delete')),
          ),
        ),
      ))),
    edit ? h(Modal, {
      title: t('detail.editTitle'),
      onClose: () => setEdit(null),
      children: [
        h('div', {
          key: 'shot',
          className: 'meme-shot',
          style: editMemeUrl ? { backgroundImage: shotBg(absAppPath(editMemeUrl)) } : undefined,
        }),
        h('div', { key: 'tag', className: 'field' },
          h('label', null, locale === 'en' ? 'Category' : '分类'),
          h('div', { className: 'row', style: { width: '100%' } },
            h('select', { value: edit.tag, onChange: (e) => setEdit({ ...edit, tag: e.target.value }), style: { flex: 1 } },
              (tags.includes(edit.tag) ? tags : [edit.tag, ...tags]).map((tg) => h('option', { key: tg, value: tg }, tagOptionLabel(tg, locale))),
              h('option', { value: '__new__' }, locale === 'en' ? '+ New Category' : '+ 新建分类'),
            ),
            h('button', { onClick: () => onDeleteTag(edit.tag), disabled: !edit.tag || edit.tag === '__new__', title: locale === 'en' ? 'Delete category and all its memes' : '删除该分类及其中所有表情包' }, locale === 'en' ? 'Delete Category' : '删除分类'),
          ),
          edit.tag === '__new__'
            ? h('input', { type: 'text', value: edit.newTag || '', placeholder: locale === 'en' ? 'New tag: lowercase letters / digits / - / _' : '新分类名,小写字母/数字/-/_', onChange: (e) => setEdit({ ...edit, newTag: e.target.value }), style: { width: '100%' } })
            : null,
        ),
        h('div', { key: 'cap', className: 'field' },
          h('label', null, locale === 'en' ? 'Caption' : '描述'),
          h('textarea', { value: edit.caption, placeholder: locale === 'en' ? 'e.g. speechless' : '如:无语', rows: 2, onChange: (e) => setEdit({ ...edit, caption: e.target.value }) }),
        ),
        h('div', { key: 'kw', className: 'field' },
          h('label', null, locale === 'en' ? 'Keywords (space separated)' : '关键词(空格分隔)'),
          h('input', { type: 'text', value: edit.keywords, placeholder: locale === 'en' ? 'For search' : '搜索用', onChange: (e) => setEdit({ ...edit, keywords: e.target.value }) }),
        ),
        h('div', { key: 'acts', className: 'modal-acts' },
          h('button', { onClick: () => setEdit(null) }, t('common.cancel')),
          h('button', { className: 'btn-primary', onClick: onSaveEdit }, t('common.save')),
        ),
      ],
    }) : null,
    uploadOpen ? h(Modal, {
      title: isBatchMode ? t('detail.uploadBatchTitle', { n: batch.items.length }) : t('detail.uploadTitle'),
      closeDisabled: batchBusy || uploading,
      style: isBatchMode ? { width: 560, maxHeight: '84vh', overflow: 'auto' } : undefined,
      onClose: onCloseUpload,
      children: isBatchMode
        ? [
          h('div', {
            key: 'batch-drop',
            className: 'mm-dropzone mm-dropzone-compact' + (dragOver ? ' is-dragover' : ''),
            role: 'button',
            tabIndex: 0,
            'aria-label': t('batch.addMore'),
            onDragEnter: handleDragOver,
            onDragOver: handleDragOver,
            onDragLeave: handleDragLeave,
            onDrop: handleDrop,
            onClick: () => { if (!batchBusy && fileRef.current) fileRef.current.click() },
            onKeyDown: (e) => {
              if (!e || (e.key !== 'Enter' && e.key !== ' ')) return
              if (typeof e.preventDefault === 'function') e.preventDefault()
              if (!batchBusy && fileRef.current) fileRef.current.click()
            },
          },
            h('div', { className: 'row', style: { width: '100%', justifyContent: 'space-between' } },
              h('span', { className: 'mm-dropzone-hint' }, dragOver ? t('batch.dropRelease') : t('batch.concurrencyNote')),
              h('div', { className: 'row', onClick: (e) => { if (e && typeof e.stopPropagation === 'function') e.stopPropagation() } },
                h('button', { type: 'button', disabled: batchBusy, onClick: () => fileRef.current && fileRef.current.click() }, t('batch.addMore')),
                h('button', { type: 'button', disabled: batchBusy, onClick: () => batch.clearBatch() }, t('batch.clearQueue')),
              ),
            ),
          ),
          h('div', { key: 'batch-bar', className: 'row mm-batch-toolbar', style: { width: '100%' } },
            h('select', {
              value: '',
              disabled: batchBusy,
              'aria-label': t('batch.defaultTag'),
              onChange: (e) => { if (e.target.value) batch.applyTagToAll(e.target.value) },
              style: { flex: 1 },
            },
              h('option', { value: '' }, t('batch.defaultTag')),
              allTagOptions.map((tg) => h('option', { key: tg, value: tg }, tagOptionLabel(tg, locale))),
            ),
            h('button', {
              type: 'button',
              disabled: batchBusy || batch.pendingRecognizeCount === 0,
              onClick: () => batch.recognizeAll(),
            }, batch.recognizing
              ? t('batch.recognizingAll', { done: batch.recognizeProgress.done, total: batch.recognizeProgress.total })
              : t('batch.recognizeAll')),
          ),
          h('div', { key: 'batch-list', className: 'mm-batch-list' },
            batch.items.map((item) => {
              const locked = item.status === 'uploaded' || item.status === 'uploading' || item.status === 'recognizing'
              return h('div', { key: item.id, className: 'mm-batch-item is-' + item.status, 'data-batch-item': item.fileName },
                h('div', {
                  className: 'mm-batch-thumb',
                  style: item.previewUrl ? { backgroundImage: shotBg(item.previewUrl) } : undefined,
                  title: item.fileName,
                }),
                h('div', { className: 'mm-batch-fields' },
                  h('div', { className: 'mm-batch-head' },
                    h('span', { className: 'mm-batch-name', title: item.fileName }, item.fileName),
                    h('span', { className: 'mm-batch-status is-' + item.status }, t('batch.status.' + item.status)),
                    item.status === 'error'
                      ? h('button', { type: 'button', className: 'mm-batch-mini', disabled: batchBusy, onClick: () => batch.retryItem(item.id) }, t('batch.retry'))
                      : null,
                    h('button', { type: 'button', className: 'mm-batch-mini', disabled: batchBusy, onClick: () => batch.removeItem(item.id) }, t('batch.remove')),
                  ),
                  item.error ? h('div', { className: 'mm-batch-err' }, item.error) : null,
                  h('div', { className: 'mm-batch-inputs' },
                    h('select', {
                      value: item.tag,
                      disabled: locked,
                      'aria-label': item.fileName + ' tag',
                      onChange: (e) => batch.updateItem(item.id, { tag: e.target.value }),
                    },
                      h('option', { value: '' }, t('batch.tagPlaceholder')),
                      allTagOptions.map((tg) => h('option', { key: tg, value: tg }, tagOptionLabel(tg, locale))),
                      h('option', { value: '__new__' }, locale === 'en' ? '+ New' : '+ 新建分类'),
                    ),
                    item.tag === '__new__'
                      ? h('input', {
                        type: 'text',
                        value: item.newTag || '',
                        disabled: locked,
                        placeholder: locale === 'en' ? 'new-tag' : '新分类名',
                        onChange: (e) => batch.updateItem(item.id, { newTag: e.target.value }),
                      })
                      : null,
                    h('input', {
                      type: 'text',
                      value: item.caption,
                      disabled: locked,
                      placeholder: t('batch.captionPlaceholder'),
                      onChange: (e) => batch.updateItem(item.id, { caption: e.target.value }),
                    }),
                    h('input', {
                      type: 'text',
                      value: item.keywords,
                      disabled: locked,
                      placeholder: t('batch.keywordsPlaceholder'),
                      onChange: (e) => batch.updateItem(item.id, { keywords: e.target.value }),
                    }),
                  ),
                ),
              )
            }),
          ),
          h('div', { key: 'batch-acts', className: 'modal-acts' },
            h('button', { type: 'button', disabled: batchBusy, onClick: onCloseUpload }, t('common.cancel')),
            h('button', {
              type: 'button',
              className: 'btn-primary',
              disabled: batchBusy || batch.pendingUploadCount === 0,
              onClick: () => batch.uploadAll(),
            }, batch.uploading
              ? t('batch.uploadingAll', { done: batch.uploadProgress.done, total: batch.uploadProgress.total })
              : t('batch.uploadAll', { n: batch.pendingUploadCount })),
          ),
        ]
        : [
          h('div', {
            key: 'dropzone',
            className: 'mm-dropzone' + (dragOver ? ' is-dragover' : '') + (upFile ? ' has-file' : ''),
            role: 'button',
            tabIndex: 0,
            'aria-label': upFile ? '已选图片，拖拽或点击更换' : '拖拽图片到这里，或点击选择图片',
            onDragEnter: handleDragOver,
            onDragOver: handleDragOver,
            onDragLeave: handleDragLeave,
            onDrop: handleDrop,
            onClick: () => fileRef.current && fileRef.current.click(),
            onKeyDown: (e) => {
              if (!e || (e.key !== 'Enter' && e.key !== ' ')) return
              if (typeof e.preventDefault === 'function') e.preventDefault()
              if (fileRef.current) fileRef.current.click()
            },
          },
            upFile
              ? h('div', {
                className: 'meme-shot',
                style: upPreview ? { backgroundImage: shotBg(upPreview) } : undefined,
                title: upFile.name,
              })
              : h(React.Fragment, null,
                h('button', {
                  type: 'button',
                  onClick: (e) => {
                    if (e && typeof e.stopPropagation === 'function') e.stopPropagation()
                    if (fileRef.current) fileRef.current.click()
                  },
                }, locale === 'en' ? 'Choose Images' : '选择图片'),
                h('div', { className: 'mm-dropzone-hint' }, dragOver ? t('batch.dropRelease') : t('batch.dropHint')),
              ),
          ),
          h('div', { key: 'hint', style: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)', width: '100%' } },
            locale === 'en'
              ? 'Supports jpg/png/gif/webp (multi-select for batch upload); animated GIFs stay animated here.'
              : '支持 jpg/png/gif/webp;动图 GIF 从这里上传保留动画,从聊天发给 AI 学图会被压成单帧'),
          h('div', { key: 'file', className: 'field' },
            h('label', null, upFile ? (locale === 'en' ? 'Selected: ' + upFile.name + ' (click to replace)' : '已选: ' + upFile.name + ' (点击更换)') : (locale === 'en' ? 'File' : '文件')),
            h('input', { type: 'text', placeholder: upFile ? '' : '先选图片', value: '', readOnly: true, style: { display: 'none' } }),
          ),
          upFile ? h('div', { key: 'rec', className: 'row', style: { width: '100%' } },
            h('button', { className: 'btn-primary', onClick: onRecognize, disabled: recognizing }, recognizing ? (locale === 'en' ? 'Recognizing…' : 'AI 识别中…') : (locale === 'en' ? 'AI Recognize' : 'AI 识别')),
          ) : null,
          h('div', { key: 'tag', className: 'field' },
            h('label', null, locale === 'en' ? 'Category (required)' : '分类(必填)'),
            h('div', { className: 'row', style: { width: '100%' } },
              h('select', { value: upTag, onChange: (e) => setUpTag(e.target.value), style: { flex: 1 } },
                h('option', { value: '' }, locale === 'en' ? 'Select category' : '选择分类'),
                allTagOptions.map((tg) => h('option', { key: tg, value: tg }, tagOptionLabel(tg, locale))),
                h('option', { value: '__new__' }, locale === 'en' ? '+ New Category' : '+ 新建分类'),
              ),
              h('button', { onClick: () => onDeleteTag(), disabled: !upTag || upTag === '__new__', title: locale === 'en' ? 'Delete category and all its memes' : '删除该分类及其中所有表情包' }, locale === 'en' ? 'Delete Category' : '删除分类'),
            ),
            upTag === '__new__'
              ? h('input', { type: 'text', value: upNewTag, placeholder: locale === 'en' ? 'New tag: lowercase letters / digits / - / _' : '新分类名,小写字母/数字/-/_', onChange: (e) => setUpNewTag(e.target.value), style: { width: '100%' } })
              : null,
          ),
          h('div', { key: 'cap', className: 'field' },
            h('label', null, locale === 'en' ? 'Caption' : '描述'),
            h('textarea', { value: upCaption, placeholder: locale === 'en' ? 'e.g. speechless' : '如:无语', rows: 2, onChange: (e) => setUpCaption(e.target.value) }),
          ),
          h('div', { key: 'kw', className: 'field' },
            h('label', null, locale === 'en' ? 'Keywords (space separated)' : '关键词(空格分隔)'),
            h('input', { type: 'text', value: upKeywords, placeholder: locale === 'en' ? 'For search' : '搜索用', onChange: (e) => setUpKeywords(e.target.value) }),
          ),
          h('div', { key: 'acts', className: 'modal-acts' },
            h('button', { onClick: onCloseUpload }, t('common.cancel')),
            h('button', { className: 'btn-primary', onClick: onConfirmUpload, disabled: uploading }, uploading ? (locale === 'en' ? 'Uploading…' : '上传中…') : (locale === 'en' ? 'Upload' : '上传')),
          ),
        ],
    }) : null,
    h(PackHealthModal, {
      open: healthOpen,
      packId: packView,
      packName: curPack ? curPack.name : packView,
      apiPost,
      applyRoot,
      onFixed: () => onLoad(q, tagFilter),
      onClose: () => setHealthOpen(false),
      locale,
    }),
    h('input', {
      ref: fileRef,
      type: 'file',
      multiple: true,
      accept: 'image/*',
      style: { display: 'none' },
      onChange: handleFileInputChange,
    }),
  )
}
