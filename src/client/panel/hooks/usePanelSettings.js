/**
 * 设置页状态、远程目录加载、可选 L4 语义检索配置与向量同步轮询、
 * 界面语言切换、脱敏诊断报告复制，以及既有即时设置保存动作 Hook。
 */
import React from 'react'
import { QQ_SEND_EDGES, QQ_SEND_DEFAULT_EDGE } from '../../../shared/constants.js'
import { REMOTE_DIR_PRESET_LABELS } from '../../../shared/mirrors.js'
import { normalizeLocaleSetting, resolveLocale } from '../../../shared/i18n.js'
import { getPickerCache, setPickerCache, setMemeLayoutMode, setMemeLocale } from '../../api.js'
import { useSettingAction } from './useSettingAction.js'

const DIR_MODE_LABELS = { ...REMOTE_DIR_PRESET_LABELS, custom: '自定义地址' }

const dirModeOf = (setting) => {
  const value = String(setting || '').trim()
  if (!value || value.toLowerCase() === 'auto') return 'auto'
  return value === 'official' || value === 'mirror' ? value : 'custom'
}

export function usePanelSettings({ apiGet, apiPost, applyRoot, setRootNotice }) {
  const [packsDirInput, setPacksDirInput] = React.useState('')
  const [companionPrompt, setCompanionPrompt] = React.useState('')
  const [defaultPrompt, setDefaultPrompt] = React.useState('')
  const [promptOpen, setPromptOpen] = React.useState(false)
  const [promptDraft, setPromptDraft] = React.useState('')
  const [agentsOpen, setAgentsOpen] = React.useState(false)
  const [agentsDraft, setAgentsDraft] = React.useState('')
  const [agentsSaving, setAgentsSaving] = React.useState(false)

  const [remoteDir, setRemoteDir] = React.useState(null)
  const [remoteDirSource, setRemoteDirSource] = React.useState('')
  const [remoteDirCached, setRemoteDirCached] = React.useState(false)
  const [remoteDirError, setRemoteDirError] = React.useState('')
  const [remoteDirUrlSetting, setRemoteDirUrlSetting] = React.useState('')
  const [dirDraft, setDirDraft] = React.useState('')
  const dirDraftTouched = React.useRef(false)
  const [dirMode, setDirMode] = React.useState('auto')
  const [remoteDirLoading, setRemoteDirLoading] = React.useState(true)

  const [promptOn, setPromptOn] = React.useState(true)
  const [sendMode, setSendMode] = React.useState('auto')
  const [qqSendResize, setQqSendResize] = React.useState(false)
  const [qqSendEdge, setQqSendEdge] = React.useState(QQ_SEND_DEFAULT_EDGE)
  const [qqSendResizeSupported, setQqSendResizeSupported] = React.useState(true)
  const [sendGear, setSendGear] = React.useState('auto')
  const [pickerSendOnClick, setPickerSendOnClick] = React.useState(true)
  const [pickerAttachImage, setPickerAttachImage] = React.useState(false)
  const [pickerHoverPreview, setPickerHoverPreview] = React.useState(true)
  const [layoutMode, setLayoutMode] = React.useState('inline')
  const [allowLan, setAllowLan] = React.useState(false)
  const [recognizeProvider, setRecognizeProvider] = React.useState('')
  const [recognizeModel, setRecognizeModel] = React.useState('')
  const recognizeSavedRef = React.useRef({ provider: '', model: '' })
  const [recognizeProviders, setRecognizeProviders] = React.useState([])
  const [recognizeDefault, setRecognizeDefault] = React.useState(null)

  // v0.2.x: 语言偏好（auto / zh / en）
  const [localeSetting, setLocaleSetting] = React.useState('auto')
  const locale = resolveLocale(localeSetting)

  // v0.2.x: 可选 L4 语义检索（Embedding）—— 默认关闭，绝不展示原始 API Key
  const [embeddingEnabled, setEmbeddingEnabled] = React.useState(false)
  const [embeddingBaseUrl, setEmbeddingBaseUrl] = React.useState('')
  const [embeddingModel, setEmbeddingModel] = React.useState('')
  const [embeddingHasApiKey, setEmbeddingHasApiKey] = React.useState(false)
  const [embeddingApiKeyDraft, setEmbeddingApiKeyDraft] = React.useState('')
  const [embeddingClearKey, setEmbeddingClearKey] = React.useState(false)
  const [embeddingSaving, setEmbeddingSaving] = React.useState(false)
  const [embeddingTesting, setEmbeddingTesting] = React.useState(false)
  const [embeddingTestResult, setEmbeddingTestResult] = React.useState(null)
  const [embeddingJob, setEmbeddingJob] = React.useState(null)
  const embeddingSavedRef = React.useRef({ enabled: false, baseUrl: '', model: '', hasApiKey: false })
  const embeddingDraftTouchedRef = React.useRef(false)
  const embeddingJobRef = React.useRef(null)
  embeddingJobRef.current = embeddingJob
  const embeddingPollInFlightRef = React.useRef(false)

  // 按 Provider / Model 绑定图库
  const [packBindings, setPackBindings] = React.useState([])
  const [availableModels, setAvailableModels] = React.useState([])
  const [bindingsSaving, setBindingsSaving] = React.useState(false)

  // v0.2.x: 脱敏诊断报告
  const [diagnosticsBusy, setDiagnosticsBusy] = React.useState(false)
  const [diagnosticsOpen, setDiagnosticsOpen] = React.useState(false)
  const [diagnosticsText, setDiagnosticsText] = React.useState('')

  const mountedRef = React.useRef(true)
  React.useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  const applySettingsFromRoot = (res) => {
    setPromptOn(res.promptEnabled !== false)
    setSendMode(res.sendMode === 'text' || res.sendMode === 'image' ? res.sendMode : 'auto')
    setQqSendResize(res.qqSendResize === true)
    setQqSendEdge(QQ_SEND_EDGES.includes(Number(res.qqSendEdge)) ? Number(res.qqSendEdge) : QQ_SEND_DEFAULT_EDGE)
    if (res.qqSendResizeSupported === false) setQqSendResizeSupported(false)
    else if (res.qqSendResizeSupported === true) setQqSendResizeSupported(true)
    setSendGear(res.sendGear === 'off' || res.sendGear === 'active' || res.sendGear === 'always' ? res.sendGear : 'auto')
    setPickerSendOnClick(res.pickerSendOnClick !== false)
    setPickerAttachImage(res.pickerAttachImage === true)
    setPickerHoverPreview(res.pickerHoverPreview !== false)
    setLayoutMode(res.layoutMode === 'stacked' || res.layoutMode === 'inplace' ? res.layoutMode : 'inline')
    setMemeLayoutMode(res.layoutMode)
    setAllowLan(res.allowLanAccess === true)
    setRecognizeProvider(String(res.recognizeProvider || ''))
    setRecognizeModel(String(res.recognizeModel || ''))
    recognizeSavedRef.current = {
      provider: String(res.recognizeProvider || ''),
      model: String(res.recognizeModel || ''),
    }
    setPacksDirInput(res.packsDir || '')
    setCompanionPrompt(res.companionPrompt || '')
    setDefaultPrompt(res.defaultCompanionPrompt || '')
    setRemoteDirUrlSetting(String(res.remoteDirUrlSetting || ''))
    if (!dirDraftTouched.current) {
      setDirDraft(String(res.remoteDirUrlSetting || ''))
      setDirMode(dirModeOf(res.remoteDirUrlSetting))
    }
    if (Array.isArray(res.packBindings)) setPackBindings(res.packBindings)
    if (Array.isArray(res.availableModels)) setAvailableModels(res.availableModels)
    if (typeof res.locale === 'string' && res.locale) {
      const nextLoc = normalizeLocaleSetting(res.locale)
      setLocaleSetting(nextLoc)
      setMemeLocale(nextLoc)
    }
    if ('embeddingEnabled' in res || 'embeddingBaseUrl' in res || 'embeddingModel' in res || 'embeddingHasApiKey' in res) {
      const saved = {
        enabled: res.embeddingEnabled === true,
        baseUrl: String(res.embeddingBaseUrl || ''),
        model: String(res.embeddingModel || ''),
        hasApiKey: res.embeddingHasApiKey === true,
      }
      embeddingSavedRef.current = saved
      setEmbeddingHasApiKey(saved.hasApiKey)
      if (!embeddingDraftTouchedRef.current) {
        setEmbeddingEnabled(saved.enabled)
        setEmbeddingBaseUrl(saved.baseUrl)
        setEmbeddingModel(saved.model)
      }
    }
  }

  const runSettingAction = useSettingAction({ apiPost, applyRoot, setRootNotice })

  const loadRemoteDir = async () => {
    setRemoteDirLoading(true)
    try {
      const res = await apiGet({ remoteDir: 1 })
      if (!res || !res.ok) {
        setRemoteDir(null)
        setRemoteDirSource('')
        setRemoteDirCached(false)
        setRemoteDirError(String((res && res.error) || ''))
        return
      }
      setRemoteDir(Array.isArray(res.remoteDir) ? res.remoteDir : null)
      setRemoteDirSource(res.remoteDirSource || '')
      setRemoteDirCached(res.remoteDirCached === true)
      setRemoteDirError(typeof res.remoteDirError === 'string' ? res.remoteDirError : '')
      if (typeof res.remoteDirUrlSetting === 'string' && !dirDraftTouched.current) {
        setRemoteDirUrlSetting(res.remoteDirUrlSetting)
        setDirDraft(res.remoteDirUrlSetting)
        setDirMode(dirModeOf(res.remoteDirUrlSetting))
      }
    } catch (e) {
      setRemoteDir(null)
      setRemoteDirError(e && e.message ? e.message : String(e))
    } finally {
      setRemoteDirLoading(false)
    }
  }

  React.useEffect(() => {
    apiPost({ op: 'getRecognizeCatalog' }).then((res) => {
      if (!res || !res.ok) return
      setRecognizeProviders(Array.isArray(res.providers) ? res.providers : [])
      setRecognizeDefault(res.defaultSelection && res.defaultSelection.provider ? res.defaultSelection : null)
    }).catch(() => {})
  }, [])

  React.useEffect(() => { loadRemoteDir() }, [])

  // 轮询 Embedding 向量同步任务进度（防并发重入、进度更新不重建定时器、卸载清理）
  const hasRunningEmbeddingJob = !!(embeddingJob && embeddingJob.state === 'running' && embeddingJob.id)
  React.useEffect(() => {
    if (!hasRunningEmbeddingJob) return
    const poll = async () => {
      const job = embeddingJobRef.current
      if (!mountedRef.current || !job || !job.id || job.state !== 'running') return
      if (embeddingPollInFlightRef.current) return
      embeddingPollInFlightRef.current = true
      try {
        const res = await apiPost({ op: 'embeddingJobStatus', jobId: job.id })
        if (!mountedRef.current) return
        if (!res || !res.ok) {
          setEmbeddingJob((cur) => (cur ? { ...cur, state: 'error', message: (res && res.error) || '同步状态查询失败' } : null))
          return
        }
        setEmbeddingJob(res)
        if (res.state !== 'running') {
          setRootNotice(res.message || (res.state === 'error' ? '向量同步失败' : '向量同步完成'))
        }
      } catch (e) {
        /* 下一轮轮询再试 */
      } finally {
        embeddingPollInFlightRef.current = false
      }
    }
    const timer = setInterval(poll, 800)
    return () => clearInterval(timer)
  }, [hasRunningEmbeddingJob])

  const saveRemoteDirUrl = async (value) => {
    const next = String(value == null ? '' : value).trim()
    try {
      const res = await apiPost({ op: 'setRemoteDirUrl', remoteDirUrl: next })
      if (!res || !res.ok) {
        setRootNotice('保存失败: ' + ((res && res.error) || ''))
        setDirMode(dirModeOf(remoteDirUrlSetting))
        return
      }
      if (Array.isArray(res.packs)) applyRoot(res)
      dirDraftTouched.current = false
      setDirDraft(next)
      setRemoteDirUrlSetting(next)
      setDirMode(dirModeOf(next))
      setRootNotice(res.message || '已保存图库目录源')
      loadRemoteDir()
    } catch (e) {
      setRootNotice('保存失败: ' + (e && e.message ? e.message : String(e)))
      setDirMode(dirModeOf(remoteDirUrlSetting))
    }
  }

  const onPickDirMode = (mode) => {
    setDirMode(mode)
    if (mode === 'custom') {
      dirDraftTouched.current = true
      setDirDraft(remoteDirUrlSetting || '')
      return
    }
    saveRemoteDirUrl(mode === 'auto' ? '' : mode)
  }

  const dirSourceStatus = (() => {
    if (remoteDirSource) {
      let host = remoteDirSource
      try { host = new URL(remoteDirSource).host } catch (e) { /* 保留原文 */ }
      return '当前源:' + host
    }
    if (remoteDirCached) return '当前使用本地缓存'
    return '当前:' + (DIR_MODE_LABELS[dirMode] || dirMode)
  })()

  // 即时设置保存处理函数统一走 useSettingAction
  const onTogglePrompt = (next) => {
    const prev = promptOn
    return runSettingAction({
      payload: { op: 'setPromptEnabled', enabled: next },
      optimistic: () => setPromptOn(next),
      rollback: () => setPromptOn(prev),
      onSuccess: () => setPromptOn(next),
      fallbackMessage: next ? '已开启陪伴提示词' : '已关闭陪伴提示词',
      errorPrefix: '操作失败: ',
    })
  }
  const onPickSendMode = (mode) => {
    const prev = sendMode
    return runSettingAction({
      payload: { op: 'setSendMode', sendMode: mode },
      optimistic: () => setSendMode(mode),
      rollback: () => setSendMode(prev),
      requirePacksForApplyRoot: true,
      fallbackMessage: '已更新发送方式,下一条消息生效',
    })
  }
  const onToggleQqSendResize = (next) => {
    const prev = qqSendResize
    return runSettingAction({
      payload: { op: 'setQqSendResize', enabled: next, edge: qqSendEdge },
      optimistic: () => setQqSendResize(next),
      rollback: () => setQqSendResize(prev),
      fallbackMessage: '已更新 QQ 发图尺寸',
    })
  }
  const onPickQqSendEdge = (edge) => {
    const prev = qqSendEdge
    return runSettingAction({
      payload: { op: 'setQqSendResize', enabled: qqSendResize, edge },
      optimistic: () => setQqSendEdge(edge),
      rollback: () => setQqSendEdge(prev),
      fallbackMessage: '已更新 QQ 发图尺寸',
    })
  }
  const onSaveRecognizeModel = (provider, model) => {
    const prev = recognizeSavedRef.current
    return runSettingAction({
      payload: { op: 'setRecognizeModel', provider, model },
      optimistic: () => { setRecognizeProvider(provider); setRecognizeModel(model) },
      rollback: () => { setRecognizeProvider(prev.provider); setRecognizeModel(prev.model) },
      fallbackMessage: '已更新识图模型',
    })
  }
  const onPickRecognizeProvider = (provider) => {
    setRecognizeProvider(provider)
    if (!provider) { setRecognizeModel(''); return }
    const group = recognizeProviders.find((p) => p.id === provider)
    const ids = group ? group.models.map((m) => m.id) : []
    if (recognizeModel && !ids.includes(recognizeModel)) setRecognizeModel('')
  }
  const onPickSendGear = (gear) => {
    const prev = sendGear
    return runSettingAction({
      payload: { op: 'setSendGear', gear },
      optimistic: () => setSendGear(gear),
      rollback: () => setSendGear(prev),
      fallbackMessage: '已更新主动发图档位',
    })
  }
  const onTogglePickerSend = (next) => {
    const prev = pickerSendOnClick
    return runSettingAction({
      payload: { op: 'setPickerSendOnClick', enabled: next },
      optimistic: () => setPickerSendOnClick(next),
      rollback: () => setPickerSendOnClick(prev),
      fallbackMessage: next ? '已开启点图直接发送' : '已关闭点图直接发送',
    })
  }
  const onTogglePickerAttach = (next) => {
    const prev = pickerAttachImage
    return runSettingAction({
      payload: { op: 'setPickerAttachImage', enabled: next },
      optimistic: () => setPickerAttachImage(next),
      rollback: () => setPickerAttachImage(prev),
      fallbackMessage: next ? '已开启点图附图' : '已关闭点图附图',
    })
  }
  const onTogglePickerHoverPreview = (next) => {
    const prev = pickerHoverPreview
    const syncCache = (value) => {
      const cached = getPickerCache()
      if (cached) setPickerCache({ ...cached, pickerHoverPreview: value })
    }
    return runSettingAction({
      payload: { op: 'setPickerHoverPreview', enabled: next },
      optimistic: () => { setPickerHoverPreview(next); syncCache(next) },
      rollback: () => { setPickerHoverPreview(prev); syncCache(prev) },
      fallbackMessage: next ? '已开启悬浮大图预览' : '已关闭悬浮大图预览',
    })
  }
  const onPickLayoutMode = (mode) => {
    const prev = layoutMode
    return runSettingAction({
      payload: { op: 'setLayoutMode', layoutMode: mode },
      optimistic: () => setLayoutMode(mode),
      rollback: () => setLayoutMode(prev),
      requirePacksForApplyRoot: true,
      fallbackMessage: '已更新表情排布',
    })
  }
  const onToggleAllowLan = (next) => {
    const prev = allowLan
    return runSettingAction({
      payload: { op: 'setAllowLanAccess', enabled: next },
      optimistic: () => setAllowLan(next),
      rollback: () => setAllowLan(prev),
      onSuccess: () => setAllowLan(next),
      fallbackMessage: next ? '已允许局域网访问图库' : '已关闭局域网访问图库',
      errorPrefix: '操作失败: ',
    })
  }
  const onPickLocale = (nextVal) => {
    const next = normalizeLocaleSetting(nextVal)
    const prev = localeSetting
    return runSettingAction({
      payload: { op: 'setLocale', locale: next },
      optimistic: () => { setLocaleSetting(next); setMemeLocale(next) },
      rollback: () => { setLocaleSetting(prev); setMemeLocale(prev) },
      onSuccess: (res) => {
        const applied = normalizeLocaleSetting((res && res.locale) || next)
        setLocaleSetting(applied)
        setMemeLocale(applied)
      },
      requirePacksForApplyRoot: true,
      fallbackMessage: next === 'en' ? 'Language updated' : '已更新界面语言',
    })
  }

  // 可选 Embedding（L4）操作
  const saveEmbeddingPayload = async ({ enabled, baseUrl, model, apiKey, clearApiKey }) => {
    setEmbeddingSaving(true)
    try {
      const payload = {
        op: 'setEmbeddingConfig',
        enabled: !!enabled,
        baseUrl: String(baseUrl || '').trim(),
        model: String(model || '').trim(),
        apiKey: clearApiKey ? '' : String(apiKey || ''),
      }
      if (clearApiKey) payload.clearApiKey = true
      const res = await apiPost(payload)
      if (!mountedRef.current) return false
      if (!res || !res.ok) {
        setRootNotice('保存失败: ' + ((res && res.error) || ''))
        return false
      }
      const nextHasKey = typeof res.embeddingHasApiKey === 'boolean'
        ? res.embeddingHasApiKey
        : (clearApiKey ? false : (!!payload.apiKey || embeddingHasApiKey))
      embeddingDraftTouchedRef.current = false
      embeddingSavedRef.current = {
        enabled: typeof res.embeddingEnabled === 'boolean' ? res.embeddingEnabled : !!enabled,
        baseUrl: typeof res.embeddingBaseUrl === 'string' ? res.embeddingBaseUrl : payload.baseUrl,
        model: typeof res.embeddingModel === 'string' ? res.embeddingModel : payload.model,
        hasApiKey: nextHasKey,
      }
      setEmbeddingEnabled(embeddingSavedRef.current.enabled)
      setEmbeddingBaseUrl(embeddingSavedRef.current.baseUrl)
      setEmbeddingModel(embeddingSavedRef.current.model)
      setEmbeddingHasApiKey(nextHasKey)
      setEmbeddingApiKeyDraft('')
      setEmbeddingClearKey(false)
      if (Array.isArray(res.packs)) applyRoot(res)
      setRootNotice(res.message || (embeddingSavedRef.current.enabled ? '已保存语义检索配置' : '已关闭语义检索'))
      return true
    } catch (e) {
      if (mountedRef.current) setRootNotice('保存失败: ' + (e && e.message ? e.message : String(e)))
      return false
    } finally {
      if (mountedRef.current) setEmbeddingSaving(false)
    }
  }

  const onToggleEmbedding = async (next) => {
    const prev = embeddingEnabled
    setEmbeddingEnabled(next)
    setEmbeddingTestResult(null)
    if (!next) {
      if (!embeddingSavedRef.current.enabled) {
        embeddingDraftTouchedRef.current = false
        return true
      }
      const ok = await saveEmbeddingPayload({
        enabled: false,
        baseUrl: embeddingBaseUrl,
        model: embeddingModel,
        apiKey: '',
        clearApiKey: false,
      })
      if (!ok && mountedRef.current) setEmbeddingEnabled(prev)
      return ok
    }
    embeddingDraftTouchedRef.current = true
    if (embeddingBaseUrl.trim() && embeddingModel.trim()) {
      const ok = await saveEmbeddingPayload({
        enabled: true,
        baseUrl: embeddingBaseUrl,
        model: embeddingModel,
        apiKey: embeddingApiKeyDraft,
        clearApiKey: embeddingClearKey,
      })
      if (!ok && mountedRef.current) setEmbeddingEnabled(prev)
      return ok
    }
    return true
  }

  const onSaveEmbedding = () => saveEmbeddingPayload({
    enabled: embeddingEnabled,
    baseUrl: embeddingBaseUrl,
    model: embeddingModel,
    apiKey: embeddingApiKeyDraft,
    clearApiKey: embeddingClearKey,
  })

  const onTestEmbedding = async () => {
    if (embeddingTesting) return
    setEmbeddingTesting(true)
    setEmbeddingTestResult(null)
    try {
      const payload = { op: 'testEmbedding' }
      if (embeddingBaseUrl.trim()) payload.baseUrl = embeddingBaseUrl.trim()
      if (embeddingModel.trim()) payload.model = embeddingModel.trim()
      if (embeddingApiKeyDraft) payload.apiKey = embeddingApiKeyDraft
      const res = await apiPost(payload)
      if (!mountedRef.current) return
      if (res && res.ok) {
        const parts = []
        if (res.model) parts.push(res.model)
        if (res.dim) parts.push(res.dim + 'd')
        if (res.latencyMs !== undefined && res.latencyMs !== null) parts.push(res.latencyMs + 'ms')
        setEmbeddingTestResult({
          ok: true,
          text: res.message || ((locale === 'en' ? 'Connected' : '连通成功') + (parts.length ? ' · ' + parts.join(' · ') : '')),
        })
      } else {
        setEmbeddingTestResult({
          ok: false,
          text: (res && (res.error || res.message)) || (locale === 'en' ? 'Connection test failed' : '连通测试失败'),
        })
      }
    } catch (e) {
      if (mountedRef.current) {
        setEmbeddingTestResult({ ok: false, text: e && e.message ? e.message : String(e) })
      }
    } finally {
      if (mountedRef.current) setEmbeddingTesting(false)
    }
  }

  const onSyncEmbeddings = async () => {
    if (hasRunningEmbeddingJob) return
    try {
      const res = await apiPost({ op: 'syncEmbeddings' })
      if (!mountedRef.current) return
      if (!res || !res.ok) {
        setRootNotice((locale === 'en' ? 'Vector sync failed: ' : '向量同步失败: ') + ((res && res.error) || ''))
        return
      }
      setEmbeddingJob(res)
      if (res.state !== 'running') {
        setRootNotice(res.message || (locale === 'en' ? 'Vector sync finished' : '向量同步完成'))
      }
    } catch (e) {
      if (mountedRef.current) {
        setRootNotice((locale === 'en' ? 'Vector sync failed: ' : '向量同步失败: ') + (e && e.message ? e.message : String(e)))
      }
    }
  }

  const writeClipboard = async (text) => {
    try {
      const clip = (typeof navigator !== 'undefined' && navigator && navigator.clipboard)
        || (typeof window !== 'undefined' && window && window.navigator && window.navigator.clipboard)
      if (clip && typeof clip.writeText === 'function') {
        await clip.writeText(text)
        return true
      }
    } catch (e) { /* fallback to modal */ }
    return false
  }

  const onCopyDiagnostics = async () => {
    if (diagnosticsBusy) return
    setDiagnosticsBusy(true)
    try {
      const res = await apiPost({ op: 'getDiagnostics' })
      if (!mountedRef.current) return
      if (!res || !res.ok) {
        setRootNotice((locale === 'en' ? 'Diagnostics failed: ' : '获取诊断报告失败: ') + ((res && res.error) || ''))
        return
      }
      const text = typeof res.text === 'string' && res.text ? res.text : JSON.stringify(res.report || {}, null, 2)
      setDiagnosticsText(text)
      const copied = await writeClipboard(text)
      if (!mountedRef.current) return
      if (copied) {
        setRootNotice(locale === 'en' ? 'Diagnostics report copied to clipboard' : '已复制脱敏诊断报告到剪贴板')
      } else {
        setDiagnosticsOpen(true)
        setRootNotice(locale === 'en' ? 'Clipboard unavailable; please copy the redacted report from the dialog' : '无法自动写入剪贴板，请在弹窗中手动复制脱敏诊断报告')
      }
    } catch (e) {
      if (mountedRef.current) {
        setRootNotice((locale === 'en' ? 'Diagnostics failed: ' : '获取诊断报告失败: ') + (e && e.message ? e.message : String(e)))
      }
    } finally {
      if (mountedRef.current) setDiagnosticsBusy(false)
    }
  }

  const onCopyDiagnosticsText = async () => {
    if (!diagnosticsText) return
    const copied = await writeClipboard(diagnosticsText)
    setRootNotice(copied
      ? (locale === 'en' ? 'Diagnostics report copied to clipboard' : '已复制脱敏诊断报告到剪贴板')
      : (locale === 'en' ? 'Clipboard unavailable; please select and copy manually' : '剪贴板不可用，请手动全选复制'))
  }

  const onSaveCompanionPrompt = async () => {
    try {
      const res = await apiPost({ op: 'setCompanionPrompt', text: promptDraft })
      if (res && res.ok) {
        applyRoot(res)
        setPromptOpen(false)
        setRootNotice(res.message || '已保存')
      } else {
        setRootNotice('保存失败: ' + ((res && res.error) || ''))
      }
    } catch (e) { setRootNotice('保存失败') }
  }

  const openAgentsMd = async () => {
    try {
      const res = await apiPost({ op: 'getAgentsMd' })
      if (!res || !res.ok) { setRootNotice('读取失败: ' + ((res && res.error) || '')); return }
      setAgentsDraft(res.content || '')
      setAgentsOpen(true)
    } catch (e) {
      setRootNotice('读取失败: ' + (e && e.message ? e.message : String(e)))
    }
  }

  const onSaveAgentsMd = async () => {
    if (agentsSaving) return
    setAgentsSaving(true)
    try {
      const res = await apiPost({ op: 'setAgentsMd', content: agentsDraft })
      if (res && res.ok) {
        setAgentsOpen(false)
        setRootNotice(res.message || 'AGENTS.md 已保存')
      } else {
        setRootNotice('保存失败: ' + ((res && res.error) || ''))
      }
    } catch (e) {
      setRootNotice('保存失败: ' + (e && e.message ? e.message : String(e)))
    } finally {
      setAgentsSaving(false)
    }
  }

  const onSavePackBindings = async (nextBindings) => {
    if (bindingsSaving) return false
    setBindingsSaving(true)
    try {
      const res = await apiPost({ op: 'savePackBindings', packBindings: Array.isArray(nextBindings) ? nextBindings : [] })
      if (!mountedRef.current) return false
      if (!res || !res.ok) {
        setRootNotice((locale === 'en' ? 'Save failed: ' : '保存失败: ') + ((res && res.error) || ''))
        return false
      }
      if (Array.isArray(res.packBindings)) setPackBindings(res.packBindings)
      if (Array.isArray(res.packs)) applyRoot(res)
      setRootNotice(res.message || (locale === 'en' ? 'Saved model pack binding rules' : '已保存模型图库绑定规则'))
      return true
    } catch (e) {
      if (mountedRef.current) {
        setRootNotice((locale === 'en' ? 'Save failed: ' : '保存失败: ') + (e && e.message ? e.message : String(e)))
      }
      return false
    } finally {
      if (mountedRef.current) setBindingsSaving(false)
    }
  }

  const onSavePacksDir = async (dirArg) => {
    const dir = String(dirArg !== undefined ? dirArg : packsDirInput || '').trim()
    if (!dir) { setRootNotice('扫描目录不能为空'); return }
    try {
      const res = await apiPost({ op: 'setPacksDir', packsDir: dir })
      if (res && res.ok) {
        applyRoot(res)
        setRootNotice('已更新扫描目录')
      } else {
        setRootNotice('保存失败: ' + ((res && res.error) || ''))
      }
    } catch (e) { setRootNotice('保存失败') }
  }

  return {
    applySettingsFromRoot,
    locale,
    localeSetting,
    remoteDir, remoteDirLoading, remoteDirCached, remoteDirError, loadRemoteDir,
    settingsTabProps: {
      locale, localeSetting, onPickLocale,
      dirMode, dirDraft, setDirDraft, dirDraftTouched, dirSourceStatus,
      onPickDirMode, onSaveRemoteDirUrl: saveRemoteDirUrl,
      packsDirInput, setPacksDirInput, onSavePacksDir,
      sendMode, onPickSendMode,
      qqSendResize, qqSendEdge, qqSendResizeSupported, onToggleQqSendResize, onPickQqSendEdge,
      recognizeProvider, recognizeModel, setRecognizeModel, recognizeProviders, recognizeDefault,
      onPickRecognizeProvider, onSaveRecognizeModel,
      embeddingEnabled, embeddingBaseUrl,
      setEmbeddingBaseUrl: (v) => { embeddingDraftTouchedRef.current = true; setEmbeddingBaseUrl(v) },
      embeddingModel,
      setEmbeddingModel: (v) => { embeddingDraftTouchedRef.current = true; setEmbeddingModel(v) },
      embeddingHasApiKey, embeddingApiKeyDraft, setEmbeddingApiKeyDraft,
      embeddingClearKey, setEmbeddingClearKey,
      embeddingSaving, embeddingTesting, embeddingTestResult,
      embeddingJob, hasRunningEmbeddingJob,
      onToggleEmbedding, onSaveEmbedding, onTestEmbedding, onSyncEmbeddings,
      sendGear, onPickSendGear,
      pickerSendOnClick, pickerAttachImage, pickerHoverPreview,
      onTogglePickerSend, onTogglePickerAttach, onTogglePickerHoverPreview,
      layoutMode, onPickLayoutMode,
      allowLan, onToggleAllowLan,
      diagnosticsBusy, diagnosticsOpen, setDiagnosticsOpen, diagnosticsText,
      onCopyDiagnostics, onCopyDiagnosticsText,
      promptOn, companionPrompt, defaultPrompt, promptOpen, setPromptOpen, promptDraft, setPromptDraft,
      onTogglePrompt, onSaveCompanionPrompt, setRootNotice,
      agentsOpen, setAgentsOpen, agentsDraft, setAgentsDraft, agentsSaving,
      onOpenAgentsMd: openAgentsMd, onSaveAgentsMd,
      packBindings, availableModels, bindingsSaving, onSavePackBindings,
    },
    packsDirInput,
    onSavePacksDir,
  }
}
