/**
 * 新建/投稿图库弹窗、图库预览弹窗与 GitHub 反馈链接工具。
 */
import React from 'react'
import { Modal } from './Modal.js'
import { MemeRemoteImage, imageUrl } from './RemoteImage.js'

export function issueFormUrl(version) {
  const ua = (typeof navigator !== 'undefined' && navigator.userAgent) || ''
  const env = ua
    ? (/Windows/i.test(ua) ? 'Windows' : /Mac/i.test(ua) ? 'macOS' : /Linux/i.test(ua) ? 'Linux' : '')
      + (/(Electron\/[\d.]+)/.exec(ua) ? ' · ' + /(Electron\/[\d.]+)/.exec(ua)[1] : '')
    : ''
  const qs = new URLSearchParams({ template: 'feedback.yml' })
  if (version) qs.set('version', String(version))
  if (env) qs.set('env', env)
  return 'https://github.com/yyh-001/dsh-meme/issues/new?' + qs.toString()
}

export function PackDialogModal({
  packDialog,
  packDraft,
  setPackDraft,
  packTouched,
  setPackTouched,
  packSaving,
  packDraftOk,
  packBad,
  rootNotice,
  onClose,
  onSavePack,
  onSubmitPack,
}) {
  if (!packDialog) return null
  const h = React.createElement
  const onEnter = (e) => { if (e.key === 'Enter' && packDraftOk && !packSaving) onSavePack() }
  return h(Modal, {
    title: packDialog === 'create' ? '新建图包库' : '投稿到市场',
    showCloseButton: true,
    closeDisabled: packSaving,
    style: { width: packDialog === 'create' ? 400 : 440 },
    onClose,
    children: [
      rootNotice ? h('div', { key: 'notice', className: 'notice', role: 'status' }, rootNotice) : null,
      packDialog === 'create' ? h(React.Fragment, { key: 'body' },
        h('div', { className: 'field' + (packBad('name') ? ' bad' : '') },
          h('label', null, '图库名称'),
          h('input', {
            type: 'text', value: packDraft.name, maxLength: 60, autoFocus: true,
            placeholder: '如：大肥鱼、官方表情包1号', disabled: packSaving,
            onChange: (e) => { setPackTouched({ ...packTouched, name: true }); setPackDraft({ ...packDraft, name: e.target.value }) },
            onKeyDown: onEnter,
          }),
          packBad('name') ? h('div', { className: 'hint' }, '起个名字——图库列表和模型都用它认这套图') : null,
        ),
        h('div', { className: 'field' + (packBad('id') ? ' bad' : '') },
          h('label', null, '图库 ID'),
          h('input', {
            type: 'text', value: packDraft.id, maxLength: 40, disabled: packSaving,
            placeholder: '如：my-cat-pack',
            onChange: (e) => { setPackTouched({ ...packTouched, id: true }); setPackDraft({ ...packDraft, id: e.target.value }) },
            onKeyDown: onEnter,
          }),
          h('div', { className: 'hint' }, packBad('id')
            ? '只能用小写字母、数字、- 和 _，首字符不能是 - 或 _（1–40 位）'
            : '图库就装在这个文件夹名下；以后分享给别人时保持 ID 不变'),
        ),
        h('div', { className: 'field' },
          h('label', null, '简介 / 图片来源（可选）'),
          h('textarea', {
            value: packDraft.description, rows: 2, maxLength: 200, disabled: packSaving,
            placeholder: '如：图是谁画的、来自哪个仓库、什么许可',
            onChange: (e) => setPackDraft({ ...packDraft, description: e.target.value }),
          }),
        ),
      ) : h(React.Fragment, { key: 'body' },
        h('p', null, '自动导出当前图库 ZIP，并打开预填好的 GitHub 投稿页。'),
        h('p', null, '登录 GitHub 后，将下载的 ZIP 拖入“图库 ZIP”一栏，补充图片来源和许可，再提交。审核通过后收录到市场。'),
      ),
      h('div', { key: 'acts', className: 'modal-acts' },
        h('button', { disabled: packSaving, onClick: onClose }, '取消'),
        h('button', {
          className: 'btn-primary',
          disabled: packSaving || (packDialog === 'create' && !packDraftOk),
          title: packDialog === 'create' && !packDraftOk ? '先填图库名称和合法的图库 ID' : undefined,
          onClick: packDialog === 'create' ? onSavePack : onSubmitPack,
        }, packSaving ? '处理中…' : packDialog === 'create' ? '创建并切换' : '导出 ZIP 并打开投稿页'),
      ),
    ],
  })
}

export function PackPreviewModal({ previewPack, onClose }) {
  if (!previewPack) return null
  const h = React.createElement
  return h(Modal, {
    title: previewPack.name,
    showCloseButton: true,
    style: { width: 560, maxHeight: '82vh', overflow: 'auto' },
    onClose,
    children: [
      previewPack.meta ? h('div', { key: 'meta', style: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)' } }, previewPack.meta) : null,
      previewPack.desc ? h('p', { key: 'desc', style: { margin: 0, fontSize: 12 } }, previewPack.desc) : null,
      previewPack.tags.length
        ? h('div', { key: 'tags', className: 'mk-chips' }, previewPack.tags.map((t) => h('span', { key: t, className: 'mk-chip' }, t)))
        : null,
      previewPack.loading ? h('div', { key: 'load', className: 'notice' }, '正在读取图库图片…') : null,
      previewPack.images.length
        ? h('div', { key: 'grid', className: 'mk-preview' }, previewPack.images.map((u, i) => h('a', {
          key: u + '#' + i, href: imageUrl(u), target: '_blank', rel: 'noopener noreferrer', title: '点开原图',
        }, h(MemeRemoteImage, {
          className: 'mk-preview-cell', src: u,
          style: { width: '100%', height: '100%', backgroundSize: 'contain', backgroundPosition: 'center', backgroundRepeat: 'no-repeat' },
        }))))
        : (previewPack.loading ? null : h('div', { key: 'empty', className: 'empty' }, '这个图库没有提供预览图')),
      previewPack.images.length && previewPack.total > previewPack.images.length
        ? h('div', { key: 'more', style: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)' } },
          previewPack.fromPack
            ? '共 ' + previewPack.total + ' 张，这里显示前 ' + previewPack.images.length + ' 张'
            : '目录里提供 ' + previewPack.images.length + ' 张预览；这个图库共 ' + previewPack.total + ' 张，安装后可以看全部')
        : null,
    ],
  })
}
