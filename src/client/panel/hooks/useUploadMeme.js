/**
 * 上传表情包弹窗状态与动作 Hook（修复 B2）：
 * - 统一管理 ObjectURL 生命周期（换图/关闭/上传完成/卸载均自动 revokeObjectURL）；
 * - 单次 FileReader 读取并复用 upData64（不再二次读盘）；
 * - 重定向上传返回 res.packs 时自动调用 applyRoot(res)。
 */
import React from 'react'
import { readFileAsBase64 } from '../pack-cards.js'

export function useUploadMeme({ apiPost, applyRoot, load, q, tagFilter, setNotice }) {
  const [uploadOpen, setUploadOpen] = React.useState(false)
  const [upTag, setUpTag] = React.useState('')
  const [upNewTag, setUpNewTag] = React.useState('')
  const [upCaption, setUpCaption] = React.useState('')
  const [upKeywords, setUpKeywords] = React.useState('')
  const [upFile, setUpFile] = React.useState(null)
  const [upData64, setUpData64] = React.useState('')
  const [upPreview, setUpPreview] = React.useState('')
  const [uploading, setUploading] = React.useState(false)
  const [recognizing, setRecognizing] = React.useState(false)

  const fileRef = React.useRef(null)
  const upPreviewRef = React.useRef('')
  const upData64Ref = React.useRef('')
  const upReadPromiseRef = React.useRef(null)
  const upPickSeqRef = React.useRef(0)

  const revokeUpPreview = () => {
    const prev = upPreviewRef.current
    upPreviewRef.current = ''
    if (prev && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      try { URL.revokeObjectURL(prev) } catch (e) { /* ignore */ }
    }
  }

  React.useEffect(() => () => revokeUpPreview(), [])

  const clearSingleFile = () => {
    revokeUpPreview()
    upData64Ref.current = ''
    upReadPromiseRef.current = null
    setUpFile(null)
    setUpData64('')
    setUpPreview('')
    setUpTag('')
    setUpNewTag('')
    setUpCaption('')
    setUpKeywords('')
  }

  const closeUploadModal = () => {
    clearSingleFile()
    setUploadOpen(false)
  }

  const acceptFile = (file) => {
    if (!file) return
    if (!/\.(jpg|jpeg|png|gif|webp)$/i.test(file.name)) {
      setNotice('仅支持 jpg/png/gif/webp')
      return
    }
    revokeUpPreview()
    const objUrl = URL.createObjectURL(file)
    upPreviewRef.current = objUrl
    upData64Ref.current = ''
    setUpFile(file)
    setUpPreview(objUrl)
    setUpData64('')
    setUpTag('')
    setUpCaption('')
    setUpKeywords('')
    const seq = ++upPickSeqRef.current
    const pending = readFileAsBase64(file).then((b64) => {
      if (upPickSeqRef.current === seq) {
        upData64Ref.current = b64
        setUpData64(b64)
      }
      return b64
    })
    upReadPromiseRef.current = pending
    pending.catch(() => {})
  }

  const onPickFile = (ev) => {
    const file = ev && ev.target && ev.target.files && ev.target.files[0]
    if (ev && ev.target) ev.target.value = ''
    acceptFile(file)
  }

  const onDropFile = (fileOrEvent) => {
    const file = fileOrEvent && fileOrEvent.dataTransfer && fileOrEvent.dataTransfer.files
      ? fileOrEvent.dataTransfer.files[0]
      : fileOrEvent
    acceptFile(file)
  }

  const onRecognize = async () => {
    if (!upFile) { setNotice('先选择图片'); return }
    const b64 = upData64 || upData64Ref.current
    if (!b64) { setNotice('图片还没读好,稍等片刻再试'); return }
    setRecognizing(true)
    try {
      const res = await apiPost({ op: 'recognize', fileName: upFile.name, dataBase64: b64 })
      if (res && res.ok) {
        setUpTag(res.tag || '')
        setUpCaption(res.caption || '')
        setUpKeywords(res.keywords || '')
        setNotice('AI 已识别: [' + (res.tag || '?') + '] ' + (res.caption || ''))
      } else {
        setNotice('AI 识别失败: ' + ((res && res.error) || '未知错误'))
      }
    } catch (error) {
      setNotice('AI 识别失败: ' + (error && error.message ? error.message : String(error)))
    }
    setRecognizing(false)
  }

  const onConfirmUpload = async () => {
    const file = upFile
    if (!file) { setNotice('先选择图片文件'); return }
    const tag = upTag === '__new__' ? String(upNewTag || '').trim().toLowerCase() : String(upTag || '').trim()
    if (!tag) { setNotice('先选择或填写分类'); return }
    if (!/^[a-z0-9_-]+$/.test(tag)) { setNotice('分类只能是小写字母/数字/-/_'); return }
    setUploading(true)
    try {
      let data = upData64 || upData64Ref.current
      if (!data) {
        data = upReadPromiseRef.current ? await upReadPromiseRef.current : await readFileAsBase64(file)
      }
      const res = await apiPost({
        op: 'upload',
        tag,
        caption: String(upCaption || '').trim(),
        keywords: String(upKeywords || '').trim(),
        fileName: file.name,
        dataBase64: data,
      })
      const message = res && res.ok && res.meme
        ? '已上传: ' + res.meme.path + (res.message ? '(' + res.message + ')' : '')
        : '上传失败: ' + ((res && res.error) || '')
      if (res && res.ok) {
        if (Array.isArray(res.packs)) applyRoot(res)
        closeUploadModal()
        await load(q, tagFilter)
      }
      setNotice(message)
    } catch (error) {
      setNotice(error && error.message === '读取文件失败'
        ? '读取文件失败'
        : '上传失败: ' + (error && error.message ? error.message : String(error)))
    } finally {
      setUploading(false)
    }
  }

  return {
    uploadOpen, setUploadOpen, closeUploadModal, clearSingleFile,
    upTag, setUpTag, upNewTag, setUpNewTag,
    upCaption, setUpCaption, upKeywords, setUpKeywords,
    upFile, upPreview, uploading, recognizing, fileRef,
    onPickFile, onDropFile, onRecognize, onConfirmUpload,
  }
}
