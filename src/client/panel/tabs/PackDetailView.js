/**
 * 图库二级详情页：表情列表、搜索/分类筛选、扫描新增、上传弹窗与编辑弹窗。
 */
import React from 'react'
import { TAG_ZH, tagZh, tagLabel } from '../../../shared/constants.js'
import { fmtBytes } from '../../../shared/format.js'
import { absAppPath, cssUrl } from '../../app-base.js'
import { Modal } from '../components/Modal.js'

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
  const [dragOver, setDragOver] = React.useState(false)
  React.useEffect(() => { if (!uploadOpen) setDragOver(false) }, [uploadOpen])

  const editMemeUrl = edit ? (memes.find((m) => m.path === edit.path)?.url || '') : ''
  const shotBg = (url) => {
    const img = cssUrl(url)
    return img ? img + ', var(--mm-matte-check)' : 'var(--mm-matte-check)'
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
    const file = e && e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]
    if (!file) return
    if (typeof onDropFile === 'function') onDropFile(file)
    else if (typeof onPickFile === 'function') onPickFile({ target: { files: [file], value: '' } })
  }

  return h(React.Fragment, null,
    h('div', { className: 'row', style: { width: '100%' } },
      h('button', { onClick: onBack }, '← 图库列表'),
      h('span', { style: { fontSize: 12, color: 'var(--dsw-alias-label-secondary)' } },
        (curPack ? curPack.name : packView) + ' · ' + total + ' 张'
          + (curPack && curPack.size ? ' · ' + fmtBytes(curPack.size) : '')),
    ),
    memeRoot ? h('div', { style: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)', wordBreak: 'break-all' } }, memeRoot) : null,
    h('div', { className: 'row' },
      h('input', {
        type: 'text',
        placeholder: '搜索描述/关键词',
        value: q,
        onChange: (e) => setQ(e.target.value),
        onKeyDown: (e) => { if (e.key === 'Enter') onLoad(q, tagFilter) },
        style: { width: 180 },
      }),
      h('button', { className: 'btn-primary', onClick: () => setUploadOpen(true) }, '上传表情包'),
      h('select', {
        value: tagFilter,
        onChange: (e) => { setTagFilter(e.target.value); onLoad(q, e.target.value) },
      }, [
        h('option', { key: '', value: '' }, '全部分类'),
        tags.map((t) => h('option', { key: t, value: t }, tagLabel(t))),
      ]),
      h('button', { onClick: () => onLoad(q, tagFilter), disabled: busy }, '搜索'),
      h('button', {
        onClick: onScanPack,
        disabled: scanning,
        title: '把图库目录里手动拷入、还没入索引的图片收进图库。动图 GIF 建议走这条路,原始动画保留',
      }, scanning ? '扫描中…' : '扫描新增'),
    ),
    notice ? h('div', { className: 'notice' }, notice) : null,
    memes.length === 0 && !busy
      ? h('div', { className: 'empty' }, '没有匹配的表情包')
      : h('div', { className: 'meme-grid' }, memes.map((m) => h('div', { key: m.path, className: 'meme-card' },
        h('div', { className: 'meme-thumb-wrap' },
          h('div', {
            className: 'meme-thumb',
            style: { backgroundImage: cssUrl(absAppPath(m.url)) },
            title: m.caption || m.file_name,
          }),
        ),
        h('div', { className: 'meta' },
          h('div', { className: 'tag' }, tagZh(m.tag)),
          h('div', { className: 'cap' }, m.caption || m.file_name),
          m.size ? h('div', { style: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)' } }, fmtBytes(m.size)) : null,
          h('div', { className: 'acts' },
            h('button', { onClick: () => setEdit({ path: m.path, tag: m.tag, caption: m.caption || '', keywords: m.keywords || '' }) }, '编辑'),
            h('button', { className: 'danger', onClick: () => onDelete(m) }, '删除'),
          ),
        ),
      ))),
    edit ? h(Modal, {
      title: '编辑表情包',
      onClose: () => setEdit(null),
      children: [
        h('div', {
          key: 'shot',
          className: 'meme-shot',
          style: editMemeUrl ? { backgroundImage: shotBg(absAppPath(editMemeUrl)) } : undefined,
        }),
        h('div', { key: 'tag', className: 'field' },
          h('label', null, '分类'),
          h('div', { className: 'row', style: { width: '100%' } },
            h('select', { value: edit.tag, onChange: (e) => setEdit({ ...edit, tag: e.target.value }), style: { flex: 1 } },
              (tags.includes(edit.tag) ? tags : [edit.tag, ...tags]).map((t) => h('option', { key: t, value: t }, tagLabel(t))),
              h('option', { value: '__new__' }, '+ 新建分类'),
            ),
            h('button', { onClick: () => onDeleteTag(edit.tag), disabled: !edit.tag || edit.tag === '__new__', title: '删除该分类及其中所有表情包' }, '删除分类'),
          ),
          edit.tag === '__new__'
            ? h('input', { type: 'text', value: edit.newTag || '', placeholder: '新分类名,小写字母/数字/-/_', onChange: (e) => setEdit({ ...edit, newTag: e.target.value }), style: { width: '100%' } })
            : null,
        ),
        h('div', { key: 'cap', className: 'field' },
          h('label', null, '描述'),
          h('textarea', { value: edit.caption, placeholder: '如:无语', rows: 2, onChange: (e) => setEdit({ ...edit, caption: e.target.value }) }),
        ),
        h('div', { key: 'kw', className: 'field' },
          h('label', null, '关键词(空格分隔)'),
          h('input', { type: 'text', value: edit.keywords, placeholder: '搜索用', onChange: (e) => setEdit({ ...edit, keywords: e.target.value }) }),
        ),
        h('div', { key: 'acts', className: 'modal-acts' },
          h('button', { onClick: () => setEdit(null) }, '取消'),
          h('button', { className: 'btn-primary', onClick: onSaveEdit }, '保存'),
        ),
      ],
    }) : null,
    uploadOpen ? h(Modal, {
      title: '上传表情包',
      onClose: onCloseUpload,
      children: [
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
              }, '选择图片'),
              h('div', { className: 'mm-dropzone-hint' }, dragOver ? '松开鼠标即可导入图片' : '拖拽图片到这里，或点击选择'),
            ),
        ),
        h('div', { key: 'hint', style: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)', width: '100%' } },
          '支持 jpg/png/gif/webp;动图 GIF 从这里上传保留动画,从聊天发给 AI 学图会被压成单帧'),
        h('div', { key: 'file', className: 'field' },
          h('label', null, upFile ? '已选: ' + upFile.name + ' (点击更换)' : '文件'),
          h('input', { type: 'text', placeholder: upFile ? '' : '先选图片', value: '', readOnly: true, style: { display: 'none' } }),
        ),
        upFile ? h('div', { key: 'rec', className: 'row', style: { width: '100%' } },
          h('button', { className: 'btn-primary', onClick: onRecognize, disabled: recognizing }, recognizing ? 'AI 识别中…' : 'AI 识别'),
        ) : null,
        h('div', { key: 'tag', className: 'field' },
          h('label', null, '分类(必填)'),
          h('div', { className: 'row', style: { width: '100%' } },
            h('select', { value: upTag, onChange: (e) => setUpTag(e.target.value), style: { flex: 1 } },
              h('option', { value: '' }, '选择分类'),
              [...new Set([...tags, ...Object.keys(TAG_ZH)])].map((t) => h('option', { key: t, value: t }, tagLabel(t))),
              h('option', { value: '__new__' }, '+ 新建分类'),
            ),
            h('button', { onClick: () => onDeleteTag(), disabled: !upTag || upTag === '__new__', title: '删除该分类及其中所有表情包' }, '删除分类'),
          ),
          upTag === '__new__'
            ? h('input', { type: 'text', value: upNewTag, placeholder: '新分类名,小写字母/数字/-/_', onChange: (e) => setUpNewTag(e.target.value), style: { width: '100%' } })
            : null,
        ),
        h('div', { key: 'cap', className: 'field' },
          h('label', null, '描述'),
          h('textarea', { value: upCaption, placeholder: '如:无语', rows: 2, onChange: (e) => setUpCaption(e.target.value) }),
        ),
        h('div', { key: 'kw', className: 'field' },
          h('label', null, '关键词(空格分隔)'),
          h('input', { type: 'text', value: upKeywords, placeholder: '搜索用', onChange: (e) => setUpKeywords(e.target.value) }),
        ),
        h('div', { key: 'acts', className: 'modal-acts' },
          h('button', { onClick: onCloseUpload }, '取消'),
          h('button', { className: 'btn-primary', onClick: onConfirmUpload, disabled: uploading }, uploading ? '上传中…' : '上传'),
        ),
      ],
    }) : null,
    h('input', {
      ref: fileRef,
      type: 'file',
      accept: 'image/*',
      style: { display: 'none' },
      onChange: onPickFile,
    }),
  )
}
