/**
 * 统一设置项即时保存 Hook：封装乐观更新 → apiPost → applyRoot / 提示 → 失败自动回滚，
 * 消除 MemePanel 中 10 份重复的设置保存与回滚样板。
 */

export function useSettingAction({ apiPost, applyRoot, setRootNotice }) {
  return async function runSettingAction({
    payload,
    optimistic,
    rollback,
    onSuccess,
    fallbackMessage,
    errorPrefix = '保存失败: ',
    requirePacksForApplyRoot = false,
  }) {
    if (typeof optimistic === 'function') optimistic()
    try {
      const res = await apiPost(payload)
      if (res && res.ok) {
        if (!requirePacksForApplyRoot || Array.isArray(res.packs)) applyRoot(res)
        if (typeof onSuccess === 'function') onSuccess(res)
        const msg = res.message || (typeof fallbackMessage === 'function' ? fallbackMessage(res) : fallbackMessage)
        if (msg !== undefined) setRootNotice(msg)
        return true
      }
      if (typeof rollback === 'function') rollback()
      setRootNotice(errorPrefix + ((res && res.error) || ''))
      return false
    } catch (e) {
      if (typeof rollback === 'function') rollback()
      const detail = e && e.message ? e.message : String(e)
      const trimmedPrefix = errorPrefix.endsWith(': ') && !detail ? errorPrefix.slice(0, -2) : errorPrefix
      setRootNotice(trimmedPrefix + detail)
      return false
    }
  }
}
