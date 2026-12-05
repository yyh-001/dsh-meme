/**
 * 批量多图上传与有限并发 AI 识别队列 Hook：
 * - 单张文件仍走原 useUploadMeme 流程（100% 兼容既有交互与单测）；
 * - 选中或拖入 2+ 张图片（或在队列中继续追加）时进入批量队列；
 * - 批量 AI 识别并发上限固定为 2（BATCH_RECOGNIZE_CONCURRENCY）；
 * - 统一托管所有 ObjectURL，移除单条 / 清空队列 / 关闭弹窗 / 组件卸载均完整 revokeObjectURL；
 * - 每个文件仅读盘一次（dataCacheRef 复用 base64），识别后上传不再重复 FileReader。
 */
import React from 'react'
import { readFileAsBase64 } from '../pack-cards.js'

export const BATCH_RECOGNIZE_CONCURRENCY = 2
const VALID_IMAGE_RE = /\.(jpg|jpeg|png|gif|webp)$/i
const VALID_TAG_RE = /^[a-z0-9_-]+$/

/** 有限并发执行器（保持结果索引对齐，最大并发 = limit）。 */
export async function runWithConcurrency(items, limit, worker) {
  const list = Array.isArray(items) ? items : []
  const cap = Math.max(1, Math.floor(Number(limit) || 1))
  const results = new Array(list.length)
  let nextIndex = 0
  const runWorker = async () => {
    while (nextIndex < list.length) {
      const idx = nextIndex++
      results[idx] = await worker(list[idx], idx)
    }
  }
  const poolSize = Math.min(cap, list.length)
  const workers = []
  for (let i = 0; i < poolSize; i++) workers.push(runWorker())
  await Promise.all(workers)
  return results
}

function revokeUrlSafe(url) {
  if (!url) return
  if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    try { URL.revokeObjectURL(url) } catch (e) { /* ignore */ }
  }
}

export function resolveItemTag(item) {
  if (!item) return ''
  if (item.tag === '__new__') return String(item.newTag || '').trim().toLowerCase()
  return String(item.tag || '').trim()
}

export function useBatchUpload({ apiPost, applyRoot, load, q, tagFilter, setNotice, onAllUploaded }) {
  const [items, setItems] = React.useState([])
  const [recognizing, setRecognizing] = React.useState(false)
  const [recognizeProgress, setRecognizeProgress] = React.useState({ done: 0, total: 0 })
  const [uploading, setUploading] = React.useState(false)
  const [uploadProgress, setUploadProgress] = React.useState({ done: 0, total: 0 })

  const itemsRef = React.useRef(items)
  itemsRef.current = items
  const urlsRef = React.useRef(null)
  if (!urlsRef.current) urlsRef.current = new Map()
  const dataCacheRef = React.useRef(null)
  if (!dataCacheRef.current) dataCacheRef.current = new Map()
  const seqRef = React.useRef(0)
  const genRef = React.useRef(0)
  const mountedRef = React.useRef(true)

  const latestRef = React.useRef({})
  latestRef.current = { apiPost, applyRoot, load, q, tagFilter, setNotice, onAllUploaded }

  const revokeAllUrls = () => {
    for (const url of urlsRef.current.values()) revokeUrlSafe(url)
    urlsRef.current.clear()
    dataCacheRef.current.clear()
  }

  React.useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      genRef.current++
      revokeAllUrls()
    }
  }, [])

  const patchItem = (id, updater) => {
    setItems((prev) => {
      const next = prev.map((it) => {
        if (it.id !== id) return it
        const patch = typeof updater === 'function' ? updater(it) : updater
        return { ...it, ...patch }
      })
      itemsRef.current = next
      return next
    })
  }

  const clearBatch = () => {
    genRef.current++
    revokeAllUrls()
    itemsRef.current = []
    setItems([])
    setRecognizing(false)
    setRecognizeProgress({ done: 0, total: 0 })
    setUploading(false)
    setUploadProgress({ done: 0, total: 0 })
  }

  const addFiles = (fileList, { replace = false } = {}) => {
    const raw = Array.from(fileList || []).filter(Boolean)
    const valid = []
    let rejected = 0
    for (const f of raw) {
      if (f && typeof f.name === 'string' && VALID_IMAGE_RE.test(f.name)) valid.push(f)
      else rejected++
    }
    if (valid.length === 0) {
      if (rejected > 0) latestRef.current.setNotice('仅支持 jpg/png/gif/webp')
      return { accepted: 0, rejected }
    }
    if (replace) {
      genRef.current++
      revokeAllUrls()
    }
    const created = valid.map((file) => {
      const id = 'batch-' + (++seqRef.current)
      let previewUrl = ''
      if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
        try { previewUrl = URL.createObjectURL(file) } catch (e) { previewUrl = '' }
      }
      if (previewUrl) urlsRef.current.set(id, previewUrl)
      return {
        id,
        file,
        fileName: file.name,
        previewUrl,
        status: 'pending',
        tag: '',
        newTag: '',
        caption: '',
        keywords: '',
        error: '',
        lastOp: '',
      }
    })
    setItems((prev) => {
      const next = replace ? created : prev.concat(created)
      itemsRef.current = next
      return next
    })
    if (rejected > 0) {
      latestRef.current.setNotice('已跳过 ' + rejected + ' 个不支持的文件（仅支持 jpg/png/gif/webp）')
    }
    return { accepted: created.length, rejected }
  }

  const removeItem = (id) => {
    const url = urlsRef.current.get(id)
    if (url) {
      revokeUrlSafe(url)
      urlsRef.current.delete(id)
    }
    dataCacheRef.current.delete(id)
    setItems((prev) => {
      const next = prev.filter((it) => it.id !== id)
      itemsRef.current = next
      return next
    })
  }

  const updateItem = (id, patch) => {
    patchItem(id, (cur) => {
      const merged = { ...cur, ...patch }
      const nextStatus = (cur.status === 'pending' || cur.status === 'error') && resolveItemTag(merged) && VALID_TAG_RE.test(resolveItemTag(merged))
        ? 'ready'
        : cur.status
      return { ...patch, status: patch.status || nextStatus, error: patch.error !== undefined ? patch.error : (nextStatus === 'ready' ? '' : cur.error) }
    })
  }

  const applyTagToAll = (tagValue) => {
    const t = String(tagValue || '').trim()
    if (!t || t === '__new__') return
    setItems((prev) => {
      const next = prev.map((it) => {
        if (it.status === 'uploaded' || it.status === 'uploading' || it.status === 'recognizing') return it
        return {
          ...it,
          tag: t,
          newTag: '',
          status: it.status === 'pending' || it.status === 'error' ? 'ready' : it.status,
          error: it.status === 'error' ? '' : it.error,
        }
      })
      itemsRef.current = next
      return next
    })
  }

  const ensureBase64 = (item) => {
    const cached = dataCacheRef.current.get(item.id)
    if (cached) return cached
    const promise = readFileAsBase64(item.file)
    dataCacheRef.current.set(item.id, promise)
    promise.catch(() => {
      if (dataCacheRef.current.get(item.id) === promise) dataCacheRef.current.delete(item.id)
    })
    return promise
  }

  const recognizeSingle = async (itemId, gen) => {
    const current = itemsRef.current.find((it) => it.id === itemId)
    if (!current || !mountedRef.current || gen !== genRef.current) return false
    patchItem(itemId, { status: 'recognizing', error: '', lastOp: 'recognize' })
    try {
      const b64 = await ensureBase64(current)
      if (!mountedRef.current || gen !== genRef.current) return false
      const res = await latestRef.current.apiPost({
        op: 'recognize',
        fileName: current.fileName,
        dataBase64: b64,
      })
      if (!mountedRef.current || gen !== genRef.current) return false
      if (res && res.ok) {
        patchItem(itemId, (cur) => ({
          tag: res.tag || cur.tag,
          caption: res.caption || cur.caption,
          keywords: res.keywords || cur.keywords,
          status: 'ready',
          error: '',
          lastOp: 'recognize',
        }))
        return true
      }
      patchItem(itemId, { status: 'error', error: (res && res.error) || 'AI 识别失败', lastOp: 'recognize' })
      return false
    } catch (err) {
      if (!mountedRef.current || gen !== genRef.current) return false
      patchItem(itemId, {
        status: 'error',
        error: err && err.message ? err.message : String(err),
        lastOp: 'recognize',
      })
      return false
    }
  }

  const recognizeAll = async () => {
    if (recognizing || uploading) return
    const targets = itemsRef.current.filter((it) => it.status === 'pending' || it.status === 'error')
    if (targets.length === 0) return
    const gen = genRef.current
    setRecognizing(true)
    setRecognizeProgress({ done: 0, total: targets.length })
    let done = 0
    let okCount = 0
    try {
      await runWithConcurrency(targets, BATCH_RECOGNIZE_CONCURRENCY, async (item) => {
        if (!mountedRef.current || gen !== genRef.current) return
        const ok = await recognizeSingle(item.id, gen)
        if (ok) okCount++
        done++
        if (mountedRef.current && gen === genRef.current) {
          setRecognizeProgress({ done, total: targets.length })
        }
      })
      if (mountedRef.current && gen === genRef.current) {
        const failed = targets.length - okCount
        latestRef.current.setNotice('批量 AI 识别完成: 成功 ' + okCount + ' 张' + (failed > 0 ? '，失败 ' + failed + ' 张' : ''))
      }
    } finally {
      if (mountedRef.current && gen === genRef.current) setRecognizing(false)
    }
  }

  const uploadSingle = async (itemId, gen) => {
    const current = itemsRef.current.find((it) => it.id === itemId)
    if (!current || !mountedRef.current || gen !== genRef.current) return { ok: false, res: null }
    const tag = resolveItemTag(current)
    if (!tag) {
      patchItem(itemId, { status: 'error', error: '先选择或填写分类', lastOp: 'upload' })
      return { ok: false, res: null }
    }
    if (!VALID_TAG_RE.test(tag)) {
      patchItem(itemId, { status: 'error', error: '分类只能是小写字母/数字/-/_', lastOp: 'upload' })
      return { ok: false, res: null }
    }
    patchItem(itemId, { status: 'uploading', error: '', lastOp: 'upload' })
    try {
      const b64 = await ensureBase64(current)
      if (!mountedRef.current || gen !== genRef.current) return { ok: false, res: null }
      const res = await latestRef.current.apiPost({
        op: 'upload',
        tag,
        caption: String(current.caption || '').trim(),
        keywords: String(current.keywords || '').trim(),
        fileName: current.fileName,
        dataBase64: b64,
      })
      if (!mountedRef.current || gen !== genRef.current) return { ok: false, res: null }
      if (res && res.ok) {
        patchItem(itemId, { status: 'uploaded', error: '', lastOp: 'upload' })
        return { ok: true, res }
      }
      patchItem(itemId, { status: 'error', error: (res && res.error) || '上传失败', lastOp: 'upload' })
      return { ok: false, res }
    } catch (err) {
      if (!mountedRef.current || gen !== genRef.current) return { ok: false, res: null }
      patchItem(itemId, {
        status: 'error',
        error: err && err.message ? err.message : String(err),
        lastOp: 'upload',
      })
      return { ok: false, res: null }
    }
  }

  const uploadAll = async () => {
    if (uploading || recognizing) return
    const targets = itemsRef.current.filter((it) => it.status !== 'uploaded')
    if (targets.length === 0) return
    const gen = genRef.current
    setUploading(true)
    setUploadProgress({ done: 0, total: targets.length })
    let done = 0
    let okCount = 0
    let failCount = 0
    let lastPacksRes = null
    try {
      for (const item of targets) {
        if (!mountedRef.current || gen !== genRef.current) break
        const out = await uploadSingle(item.id, gen)
        if (out.ok) {
          okCount++
          if (out.res && Array.isArray(out.res.packs)) lastPacksRes = out.res
        } else {
          failCount++
        }
        done++
        if (mountedRef.current && gen === genRef.current) {
          setUploadProgress({ done, total: targets.length })
        }
      }
      if (!mountedRef.current || gen !== genRef.current) return
      if (okCount > 0) {
        if (lastPacksRes && typeof latestRef.current.applyRoot === 'function') {
          latestRef.current.applyRoot(lastPacksRes)
        }
        if (typeof latestRef.current.load === 'function') {
          await latestRef.current.load(latestRef.current.q, latestRef.current.tagFilter)
        }
      }
      latestRef.current.setNotice(
        '批量上传完成: 成功 ' + okCount + ' 张' + (failCount > 0 ? '，失败 ' + failCount + ' 张' : ''),
      )
      if (failCount === 0 && okCount > 0 && typeof latestRef.current.onAllUploaded === 'function') {
        latestRef.current.onAllUploaded()
      }
    } finally {
      if (mountedRef.current && gen === genRef.current) setUploading(false)
    }
  }

  const retryItem = async (id) => {
    if (recognizing || uploading) return
    const item = itemsRef.current.find((it) => it.id === id)
    if (!item || item.status === 'uploaded') return
    const gen = genRef.current
    if (item.lastOp === 'upload' && resolveItemTag(item)) {
      const out = await uploadSingle(id, gen)
      if (out.ok && mountedRef.current && gen === genRef.current) {
        if (out.res && Array.isArray(out.res.packs) && typeof latestRef.current.applyRoot === 'function') {
          latestRef.current.applyRoot(out.res)
        }
        if (typeof latestRef.current.load === 'function') {
          await latestRef.current.load(latestRef.current.q, latestRef.current.tagFilter)
        }
      }
    } else {
      await recognizeSingle(id, gen)
    }
  }

  const pendingUploadCount = items.filter((it) => it.status !== 'uploaded').length
  const pendingRecognizeCount = items.filter((it) => it.status === 'pending' || it.status === 'error').length

  return {
    items,
    isBatch: items.length > 0,
    recognizing,
    recognizeProgress,
    uploading,
    uploadProgress,
    pendingUploadCount,
    pendingRecognizeCount,
    addFiles,
    removeItem,
    updateItem,
    applyTagToAll,
    recognizeAll,
    uploadAll,
    retryItem,
    clearBatch,
  }
}
