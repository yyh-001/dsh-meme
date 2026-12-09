/**
 * 表情包设置页顶层面板壳：协调图库、发现与设置三个标签页及共享弹窗。
 */
import React from 'react'
import { tagZh } from '../../shared/constants.js'
import { createTranslator } from '../../shared/i18n.js'
import { absAppPath } from '../app-base.js'
import { apiGet, apiPost } from '../api.js'
import { useRemoteJobs } from './hooks/useRemoteJobs.js'
import { useUploadMeme } from './hooks/useUploadMeme.js'
import { useBatchUpload } from './hooks/useBatchUpload.js'
import { usePanelSettings } from './hooks/usePanelSettings.js'
import { buildPackCards, downloadPackZip, readFileAsBase64 } from './pack-cards.js'
import { ConfirmDialog } from './components/ConfirmDialog.js'
import { DirBrowserModal } from './components/DirBrowserModal.js'
import { PackDialogModal, PackPreviewModal, issueFormUrl } from './components/PackModals.js'
import { LibraryTab } from './tabs/LibraryTab.js'
import { PackDetailView } from './tabs/PackDetailView.js'
import { DiscoverTab } from './tabs/DiscoverTab.js'
import { SettingsTab } from './tabs/SettingsTab.js'

export function MemePanel() {
  const h = React.createElement
  const [memes, setMemes] = React.useState([])
  const [tags, setTags] = React.useState([])
  const [total, setTotal] = React.useState(0)
  const [q, setQ] = React.useState('')
  const [tagFilter, setTagFilter] = React.useState('')
  const [notice, setNotice] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const [edit, setEdit] = React.useState(null)

  const [memeRoot, setMemeRoot] = React.useState('')
  const [packId, setPackId] = React.useState('')
  const [packs, setPacks] = React.useState([])
  const [remoteSubs, setRemoteSubs] = React.useState([])
  const [pluginVersion, setPluginVersion] = React.useState('')
  const [rootNotice, setRootNotice] = React.useState('')

  const [panelTab, setPanelTab] = React.useState('library')
  const [remoteQuery, setRemoteQuery] = React.useState('')
  const [packView, setPackView] = React.useState('')
  const [scanning, setScanning] = React.useState(false)
  const [remoteBusy, setRemoteBusy] = React.useState(false)

  const [browseOpen, setBrowseOpen] = React.useState(false)
  const [browseList, setBrowseList] = React.useState(null)
  const [browseErr, setBrowseErr] = React.useState('')
  const [packDialog, setPackDialog] = React.useState('')
  const [packDraft, setPackDraft] = React.useState({ id: '', name: '', description: '' })
  const [packSaving, setPackSaving] = React.useState(false)
  const [packTouched, setPackTouched] = React.useState({})
  const [confirmBox, setConfirmBox] = React.useState(null)
  const [previewPack, setPreviewPack] = React.useState(null)
  const [marketResult, setMarketResult] = React.useState('')
  const importFileRef = React.useRef(null)

  const applySettingsRef = React.useRef(null)
  const applyRoot = (res) => {
    if (!res || !res.ok) return
    setMemeRoot(res.memeRoot || '')
    setPackId(res.packId || '')
    setPacks(Array.isArray(res.packs) ? res.packs : [])
    setPluginVersion(res.pluginVersion || '')
    setRemoteSubs(Array.isArray(res.remoteSubs) ? res.remoteSubs : [])
    if (applySettingsRef.current) applySettingsRef.current(res)
  }

  const settings = usePanelSettings({ apiGet, apiPost, applyRoot, setRootNotice })
  applySettingsRef.current = settings.applySettingsFromRoot

  const load = async (query, tagf) => {
    setBusy(true)
    try {
      const res = await apiGet({ q: query || '', tag: tagf || '' })
      if (res && res.ok) {
        setMemes(res.memes)
        setTags(res.tags)
        setTotal(res.total)
        if (Array.isArray(res.packs)) {
          setPacks((previous) => previous.map((p) => ({
            ...p,
            count: (res.packs.find((next) => next.id === p.id) || p).count,
          })))
        }
        setNotice('')
      } else {
        setNotice('加载失败' + (res && res.error ? ': ' + res.error : ''))
      }
    } catch (error) {
      setNotice('加载失败: ' + (error && error.message ? error.message : String(error)))
    }
    setBusy(false)
  }

  const { trackJob, jobFor } = useRemoteJobs({
    apiPost,
    onNotice: setRootNotice,
    onJobDone: async () => {
      await load('', '')
      apiPost({ op: 'getMemeRoot' }).then(applyRoot).catch(() => {})
    },
  })

  const upload = useUploadMeme({ apiPost, applyRoot, load, q, tagFilter, setNotice })
  const batch = useBatchUpload({
    apiPost,
    applyRoot,
    load,
    q,
    tagFilter,
    setNotice,
    onAllUploaded: () => {
      batch.clearBatch()
      upload.closeUploadModal()
    },
  })
  const handleCloseUpload = () => {
    batch.clearBatch()
    upload.closeUploadModal()
  }
  const locale = settings.locale || 'zh'
  const t = React.useMemo(() => createTranslator(locale), [locale])

  React.useEffect(() => { apiPost({ op: 'getMemeRoot' }).then(applyRoot).catch(() => {}) }, [])
  React.useEffect(() => { load('', '') }, [])

  // B1 修复：删除未定义的 setRemoteUrl('') 调用
  const startRemote = async (manifestUrl, pid) => {
    const url = String(manifestUrl || '').trim()
    if (!url) { setRootNotice('先填远程图库清单 JSON 地址'); return }
    setRemoteBusy(true)
    try {
      const res = await apiPost({ op: 'subscribeRemote', manifestUrl: url, packId: pid || '' })
      if (res && res.ok) {
        trackJob(res)
        setRootNotice('「' + res.name + '」开始下载(' + res.total + ' 张),完成后自动切换')
      } else {
        setRootNotice('订阅失败: ' + ((res && res.error) || '未知错误'))
      }
    } catch (e) {
      setRootNotice('订阅失败: ' + (e && e.message ? e.message : String(e)))
    }
    setRemoteBusy(false)
  }

  const startArchive = async (entry) => {
    const archiveUrl = String((entry && entry.archiveUrl) || '').trim()
    if (!archiveUrl) { setRootNotice('该图库没有可下载的 ZIP 地址'); return }
    setRemoteBusy(true)
    setRootNotice('正在下载并校验「' + (entry.name || entry.id || '图库') + '」…')
    try {
      const res = await apiPost({
        op: 'installRemoteArchive', archiveUrl,
        sha256: entry.sha256 || '', packId: entry.id || '',
        name: entry.name || '', version: entry.version || '',
      })
      if (res && res.ok) {
        trackJob(res)
        setRootNotice('「' + (entry.name || entry.id || '图库') + '」开始下载安装…')
      } else {
        setRootNotice('安装失败: ' + ((res && res.error) || '未知错误'))
      }
    } catch (e) {
      setRootNotice('安装失败: ' + (e && e.message ? e.message : String(e)))
    }
    setRemoteBusy(false)
  }

  const onExportPack = async (id, name) => {
    try {
      setRootNotice('正在导出…')
      await downloadPackZip(id)
      setRootNotice('已导出「' + (name || id) + '」的 ZIP')
    } catch (error) { setRootNotice(error.message || '导出失败，请重试') }
  }

  const onTogglePack = async (id, next) => {
    try {
      const res = await apiPost({ op: 'setPackEnabled', packId: id, enabled: next })
      if (!res || !res.ok) throw new Error((res && res.error) || '操作失败')
      applyRoot(res)
      setRootNotice(res.message || '')
    } catch (error) { setRootNotice(error.message || '操作失败') }
  }

  const onDeletePack = async (id) => {
    try {
      const res = await apiPost({ op: 'deleteMemePack', packId: id })
      if (!res || !res.ok) throw new Error((res && res.error) || '删除失败')
      applyRoot(res)
      if (packView === id) setPackView('')
      setRootNotice(res.message || '已删除')
      await load('', '')
    } catch (error) { setRootNotice(error.message || '删除失败') }
  }

  const onDeletePackPrompt = (row) => {
    setRootNotice('')
    setConfirmBox({
      title: '删除图库',
      lines: [
        '确认删除图库「' + (row.name || row.packId) + '」？',
        '该图库的目录和里面的图片都会被删掉，不可恢复。',
        ...(row.packId === packId ? ['这是当前图库（编辑/上传写进的那个），删除后会自动切到别的图库。'] : []),
        ...(row.builtin ? ['这是插件自带的内置图库，升级或重装插件后它会重新出现。'] : []),
      ],
      confirmLabel: '删除',
      onConfirm: () => onDeletePack(row.packId),
    })
  }

  const onEditPack = async (id) => {
    const next = String(id || '').trim()
    if (!next) return
    try {
      if (next !== packId) {
        const res = await apiPost({ op: 'setPack', packId: next })
        if (!res || !res.ok) { setRootNotice('打开失败: ' + ((res && res.error) || '')); return }
        applyRoot(res)
      }
      setPackView(next)
      setQ('')
      setTagFilter('')
      await load('', '')
    } catch (e) { setRootNotice('打开失败') }
  }

  /** issue #82：从图库首页一键直达图片上传弹窗（优先打开「我的收藏」，兼容批量拖拽与 AI 识图）。 */
  const onQuickUploadImages = async () => {
    const userPack = packs.find((p) => p.id === 'dsh-meme-user')
    const targetId = (userPack && userPack.id) || packId || (packs[0] && packs[0].id) || ''
    if (!targetId) {
      setPackDraft({ id: 'pack-' + Date.now().toString(36), name: '', description: '' })
      setPackTouched({})
      setPackDialog('create')
      return
    }
    await onEditPack(targetId)
    upload.setUploadOpen(true)
  }

  const openPreview = async (row) => {
    const entry = row.entry || {}
    const catalogImages = [
      ...(entry.preview ? [entry.preview] : []),
      ...(Array.isArray(entry.previews) ? entry.previews : []),
    ]
    setPreviewPack({
      packId: row.packId || '', name: row.name || '', meta: row.meta || '',
      desc: row.desc || '', tags: row.tags || [],
      images: [...new Set(catalogImages)].filter(Boolean),
      total: Number(entry.count) || 0,
      loading: !!(row.downloaded && row.packId) || !!entry.manifestUrl,
    })
    if ((!row.downloaded || !row.packId) && entry.manifestUrl) {
      try {
        const res = await apiPost({ op: 'previewManifest', manifestUrl: entry.manifestUrl })
        if (res && res.ok && Array.isArray(res.urls) && res.urls.length) {
          setPreviewPack((cur) => (cur && cur.packId === row.packId
            ? { ...cur, images: res.urls, total: Number(res.total) || res.urls.length, loading: false, fromPack: true }
            : cur))
          return
        }
      } catch (e) { /* 清单读不到就用目录里的预览图 */ }
    }
    if (!row.downloaded || !row.packId) {
      setPreviewPack((cur) => (cur && cur.packId === row.packId ? { ...cur, loading: false } : cur))
      return
    }
    try {
      const res = await fetch(absAppPath('/dsh-memes-api?packId=' + encodeURIComponent(row.packId))).then((r) => r.json())
      const urls = (res && Array.isArray(res.memes)) ? res.memes.map((m) => m.url).filter(Boolean) : []
      if (urls.length) {
        setPreviewPack((cur) => (cur && cur.packId === row.packId
          ? { ...cur, images: urls.slice(0, 60), total: urls.length, loading: false, fromPack: true }
          : cur))
        return
      }
    } catch (e) { /* 读不到就用目录里的预览图 */ }
    setPreviewPack((cur) => (cur && cur.packId === row.packId ? { ...cur, loading: false } : cur))
  }

  const onScanPack = async () => {
    if (!packView || scanning) return
    setScanning(true)
    try {
      const res = await apiPost({ op: 'scanPack', packId: packView })
      setRootNotice(res && res.ok ? (res.message || '扫描完成') : '扫描失败: ' + ((res && res.error) || ''))
      if (res && res.ok) {
        if (Array.isArray(res.packs)) applyRoot(res)
        await load('', '')
      }
    } catch (e) {
      setRootNotice('扫描失败: ' + (e && e.message ? e.message : String(e)))
    } finally { setScanning(false) }
  }

  const packIdOk = /^[a-z0-9][a-z0-9_-]{0,39}$/.test(packDraft.id.trim())
  const packNameOk = packDraft.name.trim().length > 0
  const packDraftOk = packIdOk && packNameOk
  const packBad = (key) => !!packTouched[key] && !(key === 'id' ? packIdOk : packNameOk)

  const savePack = async () => {
    if (packSaving) return
    setPackSaving(true)
    setRootNotice('正在新建图库…')
    try {
      const res = await apiPost({ op: 'createMemePack', ...packDraft })
      if (!res || !res.ok) throw new Error((res && res.error) || '操作失败')
      applyRoot(res)
      await load('', '')
      setQ('')
      setTagFilter('')
      setRootNotice('图库已新建并切换，可以开始添加图片')
      setPackDialog('')
    } catch (error) { setRootNotice(error.message || '操作失败，请重试') }
    finally { setPackSaving(false) }
  }

  const submitPack = async () => {
    if (packSaving) return
    const pack = packs.find((p) => p.id === packId)
    if (!pack || !pack.count) { setRootNotice('空图库不能投稿，请先添加图片'); return }
    const params = new URLSearchParams({
      template: 'submit-pack.yml',
      title: '[投稿] ' + pack.name,
      name: pack.name,
      description: (pack.description || '') + '\n图片数量：' + pack.count + '\n图库 ID：' + pack.id,
    })
    const issueUrl = 'https://github.com/yyh-001/dsh-meme-packs/issues/new?' + params
    const issueWindow = window.open('about:blank', '_blank')
    if (issueWindow) issueWindow.opener = null
    setPackSaving(true)
    setMarketResult('')
    setRootNotice('正在导出投稿 ZIP…')
    try {
      await downloadPackZip(pack.id)
      setMarketResult(issueUrl)
      if (issueWindow && !issueWindow.closed) issueWindow.location.href = issueUrl
      setPackDialog('')
      setRootNotice('已发起 ZIP 下载。请在 GitHub 投稿页登录，拖入下载的 ZIP，补充来源和许可后提交。尚未提交或收录；如果页面未打开，请点击下方链接。')
    } catch (error) {
      if (issueWindow && !issueWindow.closed) issueWindow.close()
      setRootNotice(error.message || '导出失败，请重试')
    } finally { setPackSaving(false) }
  }

  const browseFetch = async (path) => {
    const res = await apiPost({ op: 'browse', path: path || '' })
    if (!res || !res.ok) throw new Error((res && res.error) || '读取失败')
    return {
      path: res.path || '',
      parent: res.parent || '',
      isDrivesRoot: !!res.isDrivesRoot,
      drives: Array.isArray(res.drives) ? res.drives : [],
      entries: Array.isArray(res.entries) ? res.entries : [],
      breadcrumbs: Array.isArray(res.breadcrumbs) ? res.breadcrumbs : [],
    }
  }
  const browseTo = async (path) => {
    setBrowseErr('')
    try { setBrowseList(await browseFetch(path)) }
    catch (e) { setBrowseErr('读取失败: ' + (e && e.message ? e.message : String(e))) }
  }
  const onPickDir = async () => {
    setBrowseErr('')
    setBrowseList(null)
    try { setBrowseList(await browseFetch(String(settings.packsDirInput || '').trim())) }
    catch (e) { setRootNotice('打开目录浏览器失败: ' + (e && e.message ? e.message : String(e))) }
    setBrowseOpen(true)
  }

  const onImportPack = (ev) => {
    const file = ev.target.files && ev.target.files[0]
    ev.target.value = ''
    if (!file) return
    readFileAsBase64(file)
      .then(async (b64) => {
        const name = String(file.name || '').replace(/\.zip$/i, '')
        setRootNotice('导入中…')
        try {
          const res = await apiPost({ op: 'importMemePack', dataBase64: b64, name })
          if (res && res.ok) {
            applyRoot(res)
            setRootNotice(res.message || '导入成功')
            await load(q, tagFilter)
          } else {
            setRootNotice('导入失败: ' + ((res && res.error) || ''))
          }
        } catch (e) { setRootNotice('导入失败') }
      })
      .catch(() => setRootNotice('读取文件失败'))
  }

  const doDeleteTag = async (tag) => {
    try {
      const res = await apiPost({ op: 'deleteTag', tag })
      setNotice(res && res.ok ? '已删除分类,共 ' + (res.deleted || 0) + ' 张' : '删除失败: ' + ((res && res.error) || ''))
      upload.setUpTag('')
      upload.setUpNewTag('')
      await load(q, tagFilter === tag ? '' : tagFilter)
    } catch (error) {
      setNotice('删除失败: ' + (error && error.message ? error.message : String(error)))
    }
  }
  const onDeleteTag = (tagArg) => {
    const tag = tagArg || (upload.upTag === '__new__' ? '' : String(upload.upTag || '').trim())
    if (!tag) return
    setConfirmBox({
      title: '删除分类',
      lines: ['确认删除分类「' + tagZh(tag) + ' (' + tag + ')」？', '这个分类下的表情包会一起删掉，不可恢复。'],
      confirmLabel: '删除分类',
      onConfirm: () => doDeleteTag(tag),
    })
  }

  const onSaveEdit = async () => {
    if (!edit) return
    try {
      const tag = edit.tag === '__new__' ? String(edit.newTag || '').trim().toLowerCase() : String(edit.tag || '').trim().toLowerCase()
      const res = await apiPost({
        op: 'update', path: edit.path, tag,
        caption: String(edit.caption || ''), keywords: String(edit.keywords || ''),
      })
      setNotice(res && res.ok ? '已保存' : '保存失败: ' + ((res && res.error) || ''))
      setEdit(null)
      await load(q, tagFilter)
    } catch (error) {
      setNotice('保存失败: ' + (error && error.message ? error.message : String(error)))
    }
  }

  const doDelete = async (m) => {
    try {
      const res = await apiPost({ op: 'delete', path: m.path })
      setNotice(res && res.ok ? '已删除' : '删除失败: ' + ((res && res.error) || ''))
      await load(q, tagFilter)
    } catch (error) {
      setNotice('删除失败: ' + (error && error.message ? error.message : String(error)))
    }
  }
  const onDelete = (m) => {
    setConfirmBox({
      title: '删除表情包',
      lines: ['确认删除这张表情包？', m.path, '不可恢复。'],
      confirmLabel: '删除',
      onConfirm: () => doDelete(m),
    })
  }

  const curPack = packs.find((p) => p.id === packId) || null
  const { mkQuery, discoverCards, libraryCards } = buildPackCards({
    packs, remoteDir: settings.remoteDir, remoteSubs, remoteQuery, jobFor, onTogglePack,
  })

  return h('div', { className: 'meme-panel' },
    h('div', { className: 'mk-tabs', role: 'tablist', style: { width: '100%', marginBottom: 2 } },
      h('button', {
        type: 'button',
        role: 'tab',
        'aria-selected': panelTab === 'library' ? 'true' : 'false',
        className: 'mk-tab' + (panelTab === 'library' ? ' on' : ''),
        onClick: () => setPanelTab('library'),
      }, t('tab.library'), packs.length ? h('span', { className: 'mk-tab-badge' }, '(' + packs.length + ')') : null),
      h('button', {
        type: 'button',
        role: 'tab',
        'aria-selected': panelTab === 'market' ? 'true' : 'false',
        className: 'mk-tab' + (panelTab === 'market' ? ' on' : ''),
        onClick: () => { setRootNotice(''); setPanelTab('market') },
      }, t('tab.discover'), discoverCards.length ? h('span', { className: 'mk-tab-badge' }, String(discoverCards.length)) : null),
      h('button', {
        type: 'button',
        role: 'tab',
        'aria-selected': panelTab === 'settings' ? 'true' : 'false',
        className: 'mk-tab' + (panelTab === 'settings' ? ' on' : ''),
        onClick: () => setPanelTab('settings'),
      }, t('tab.settings')),
    ),

    panelTab === 'library' ? h('div', { key: 'pane-library-' + (packView || 'list'), className: 'mk-tab-pane' },
      packView
        ? h(PackDetailView, {
          packView, curPack, total, memeRoot, memes, tags,
          q, setQ, tagFilter, setTagFilter, busy, scanning, notice,
          edit, setEdit,
          uploadOpen: upload.uploadOpen, setUploadOpen: upload.setUploadOpen,
          onCloseUpload: handleCloseUpload, onClearSingleFile: upload.clearSingleFile,
          upFile: upload.upFile, upPreview: upload.upPreview,
          upTag: upload.upTag, setUpTag: upload.setUpTag, upNewTag: upload.upNewTag, setUpNewTag: upload.setUpNewTag,
          upCaption: upload.upCaption, setUpCaption: upload.setUpCaption, upKeywords: upload.upKeywords, setUpKeywords: upload.setUpKeywords,
          uploading: upload.uploading, recognizing: upload.recognizing, fileRef: upload.fileRef,
          batch, apiPost, applyRoot, locale,
          onBack: () => { setPackView(''); setRootNotice('') },
          onLoad: load, onScanPack,
          onPickFile: upload.onPickFile, onDropFile: upload.onDropFile, onRecognize: upload.onRecognize, onConfirmUpload: upload.onConfirmUpload,
          onSaveEdit, onDelete, onDeleteTag,
        })
        : h(LibraryTab, {
          libraryCards, packId, curPack, packSaving, uploading: upload.uploading, remoteBusy, importFileRef, locale,
          onQuickUploadImages,
          onGoSettings: () => setPanelTab('settings'),
          onOpenCreatePack: () => {
            setPackDraft({ id: 'pack-' + Date.now().toString(36), name: '', description: '' })
            setPackTouched({})
            setPackDialog('create')
          },
          onImportPack, onExportPack,
          onOpenSubmitPack: () => { setRootNotice(''); setPackDialog('submit') },
          onEditPack, onDeletePackPrompt,
          onStartArchive: startArchive,
          onStartRemote: startRemote,
        }),
    ) : null,

    panelTab === 'market' ? h('div', { key: 'pane-market', className: 'mk-tab-pane' },
      h(DiscoverTab, {
        remoteQuery, setRemoteQuery, mkQuery,
        remoteDir: settings.remoteDir, remoteDirLoading: settings.remoteDirLoading,
        remoteDirCached: settings.remoteDirCached, remoteDirError: settings.remoteDirError,
        discoverCards, remoteBusy, locale,
        onReloadDir: settings.loadRemoteDir,
        onStartArchive: startArchive,
        onStartRemote: startRemote,
        onOpenPreview: openPreview,
      }),
    ) : null,

    panelTab === 'settings' ? h('div', { key: 'pane-settings', className: 'mk-tab-pane' },
      h(SettingsTab, { ...settings.settingsTabProps, packs, onPickDir }),
    ) : null,

    rootNotice ? h('div', { className: 'notice' }, rootNotice) : null,
    marketResult ? h('a', { href: marketResult, target: '_blank', rel: 'noopener noreferrer' }, '打开 GitHub 投稿页') : null,

    h('div', { className: 'meme-footer' },
      pluginVersion ? h('span', { title: '当前运行的 dsh-meme 版本(读自插件包 package.json)' }, 'v' + pluginVersion) : null,
      pluginVersion ? h('span', null, '·') : null,
      h('span', null, t('footer.like')),
      h('a', { href: 'https://github.com/yyh-001/dsh-meme', target: '_blank', rel: 'noopener noreferrer' }, t('footer.star')),
      h('span', null, '·'),
      h('a', { href: issueFormUrl(pluginVersion), target: '_blank', rel: 'noopener noreferrer' }, t('footer.feedback')),
    ),

    h(PackDialogModal, {
      packDialog, packDraft, setPackDraft, packTouched, setPackTouched,
      packSaving, packDraftOk, packBad, rootNotice,
      onClose: () => setPackDialog(''), onSavePack: savePack, onSubmitPack: submitPack,
    }),
    h(PackPreviewModal, { previewPack, onClose: () => setPreviewPack(null) }),
    h(ConfirmDialog, { confirmBox, onClose: () => setConfirmBox(null) }),
    h(DirBrowserModal, {
      open: browseOpen, browseList, browseErr, locale,
      onBrowseTo: browseTo, onSelect: (path) => settings.onSavePacksDir(path), onClose: () => setBrowseOpen(false),
    }),
  )
}
