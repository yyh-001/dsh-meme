/**
 * 快捷发图点图挂附件适配（issue #73）：
 * 通过宿主私有 conversation.createDrafts + inputActions.addAttachments 挂原图附件，
 * 任何一步不可用或失败时释放半成品 draft 并返回 false，让调用方退回 `[表情: 描述]` 文字标记。
 */
import { absAppPath } from '../app-base.js'

export const MEME_ATTACH_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif']
export const MEME_ATTACH_MAX_BYTES = 10 * 1024 * 1024

/** 附件文件名：保留原扩展名；没有就按 MIME 补一个。 */
export function memeAttachmentName(m, type) {
  const raw = String((m && (m.file_name || m.path || m.caption)) || 'meme')
  const base = raw.split(/[\\/]/).pop().replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 120) || 'meme'
  if (/\.[A-Za-z0-9]{1,8}$/.test(base)) return base
  const ext = type === 'image/jpeg' ? 'jpg' : (type.split('/')[1] || 'png')
  return base + '.' + ext
}

/** blob → 宿主可接受的 image File；类型/体积不合适返回 null。 */
export function memeAttachmentFile(m, blob) {
  if (!blob || typeof blob.size !== 'number' || !blob.size) return null
  const type = String(blob.type || '').split(';')[0].trim().toLowerCase()
  if (MEME_ATTACH_TYPES.indexOf(type) < 0) return null
  if (blob.size > MEME_ATTACH_MAX_BYTES) return null
  try {
    return new File([blob], memeAttachmentName(m, type), { type })
  } catch (e) {
    return null
  }
}

/** 把一张表情挂进当前输入框附件；失败时释放半成品 draft。 */
export function attachMemeDraft(conversation, sessionId, actions, file) {
  if (!conversation || !sessionId || !actions || !file) return false
  if (typeof conversation.createDrafts !== 'function' || typeof actions.addAttachments !== 'function') return false
  let drafts = null
  try {
    drafts = conversation.createDrafts(sessionId, [file], false)
  } catch (e) {
    return false
  }
  const id = drafts && drafts[0] && drafts[0].id
  if (!id) return false
  let added = false
  try {
    added = actions.addAttachments([id]) === true
  } catch (e) {
    added = false
  }
  if (!added) {
    try {
      if (typeof conversation.releaseDraftAttachment === 'function') conversation.releaseDraftAttachment(id)
    } catch (e) { /* 半成品释放失败不影响回退 */ }
    return false
  }
  return true
}

/** 取图并包成 File；跨域/404/非位图都返回 null。 */
export async function fetchMemeAttachment(m) {
  if (!m || !m.url || typeof fetch !== 'function' || typeof File !== 'function') return null
  try {
    const res = await fetch(absAppPath(m.url), { credentials: 'same-origin' })
    if (!res || !res.ok || typeof res.blob !== 'function') return null
    return memeAttachmentFile(m, await res.blob())
  } catch (e) {
    return null
  }
}
