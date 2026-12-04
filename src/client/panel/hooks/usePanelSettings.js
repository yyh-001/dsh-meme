/**
 * 设置页状态、远程目录加载与 10 个即时设置保存动作 Hook（统一经由 useSettingAction）。
 */
import React from 'react'
import { QQ_SEND_EDGES, QQ_SEND_DEFAULT_EDGE } from '../../../shared/constants.js'
import { REMOTE_DIR_PRESET_LABELS } from '../../../shared/mirrors.js'
import { setMemeLayoutMode } from '../../api.js'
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
  const [layoutMode, setLayoutMode] = React.useState('inline')
  const [allowLan, setAllowLan] = React.useState(false)
  const [recognizeProvider, setRecognizeProvider] = React.useState('')
  const [recognizeModel, setRecognizeModel] = React.useState('')
  const recognizeSavedRef = React.useRef({ provider: '', model: '' })
  const [recognizeProviders, setRecognizeProviders] = React.useState([])
  const [recognizeDefault, setRecognizeDefault] = React.useState(null)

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
    setLayoutMode(res.layoutMode === 'stacked' ? 'stacked' : 'inline')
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

  // 10 个设置保存处理函数统一走 useSettingAction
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
    remoteDir, remoteDirLoading, remoteDirCached, remoteDirError, loadRemoteDir,
    settingsTabProps: {
      dirMode, dirDraft, setDirDraft, dirDraftTouched, dirSourceStatus,
      onPickDirMode, onSaveRemoteDirUrl: saveRemoteDirUrl,
      packsDirInput, setPacksDirInput, onSavePacksDir,
      sendMode, onPickSendMode,
      qqSendResize, qqSendEdge, qqSendResizeSupported, onToggleQqSendResize, onPickQqSendEdge,
      recognizeProvider, recognizeModel, setRecognizeModel, recognizeProviders, recognizeDefault,
      onPickRecognizeProvider, onSaveRecognizeModel,
      sendGear, onPickSendGear,
      pickerSendOnClick, pickerAttachImage, onTogglePickerSend, onTogglePickerAttach,
      layoutMode, onPickLayoutMode,
      allowLan, onToggleAllowLan,
      promptOn, companionPrompt, defaultPrompt, promptOpen, setPromptOpen, promptDraft, setPromptDraft,
      onTogglePrompt, onSaveCompanionPrompt, setRootNotice,
      agentsOpen, setAgentsOpen, agentsDraft, setAgentsDraft, agentsSaving,
      onOpenAgentsMd: openAgentsMd, onSaveAgentsMd,
    },
    packsDirInput,
    onSavePacksDir,
  }
}
