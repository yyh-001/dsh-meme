/**
 * 图库健康体检弹窗：
 * - 调用 `inspectPackHealth` 展示 6 类统计卡片与可切换明细列表；
 * - 提供「一键清理噪声与失效记录」（`fixPackHealth`），支持可选同时索引未入库图片；
 * - 显式提示重复文件仅列出供人工核对，绝不自动删除图片文件。
 */
import React from 'react'
import { createTranslator, tagDisplay } from '../../../shared/i18n.js'
import { Modal } from './Modal.js'

const HEALTH_CATEGORIES = [
  { key: 'exactDuplicates', statKey: 'exactDuplicates', listKey: 'exactDuplicates', labelKey: 'health.card.exactDuplicates' },
  { key: 'captionDuplicates', statKey: 'captionDuplicates', listKey: 'captionDuplicates', labelKey: 'health.card.captionDuplicates' },
  { key: 'weakCaptions', statKey: 'weakCaptions', listKey: 'weakCaptions', labelKey: 'health.card.weakCaptions' },
  { key: 'boilerplateGroups', statKey: 'boilerplateCount', listKey: 'boilerplateGroups', labelKey: 'health.card.boilerplateCount' },
  { key: 'deadRows', statKey: 'deadRows', listKey: 'deadRows', labelKey: 'health.card.deadRows' },
  { key: 'unindexedFiles', statKey: 'unindexedFiles', listKey: 'unindexedFiles', labelKey: 'health.card.unindexedFiles' },
]

function statCountOf(report, cat) {
  if (!report) return 0
  if (report.stats && typeof report.stats[cat.statKey] === 'number') return report.stats[cat.statKey]
  const list = report[cat.listKey]
  return Array.isArray(list) ? list.length : 0
}

function renderEntryText(catKey, item, locale) {
  if (typeof item === 'string') return { primary: item, secondary: '' }
  if (!item || typeof item !== 'object') return { primary: String(item || ''), secondary: '' }
  if (catKey === 'exactDuplicates') {
    const files = item.paths || item.files || item.items || []
    const labelList = Array.isArray(files)
      ? files.map((f) => (typeof f === 'string' ? f : (f && (f.path || f.file_name)) || '')).filter(Boolean)
      : []
    const hash = String(item.sha256 || item.hash || '').slice(0, 10)
    return {
      primary: labelList.join('  =  ') || (item.path || ''),
      secondary: hash ? 'SHA-256: ' + hash + '… (' + labelList.length + ')' : '',
    }
  }
  if (catKey === 'captionDuplicates') {
    const files = item.paths || item.files || item.items || []
    const labelList = Array.isArray(files)
      ? files.map((f) => (typeof f === 'string' ? f : (f && (f.path || f.file_name)) || '')).filter(Boolean)
      : []
    return {
      primary: '「' + (item.caption || '') + '」 (' + (item.count || labelList.length) + ')',
      secondary: labelList.join(' · '),
    }
  }
  if (catKey === 'weakCaptions') {
    const tag = item.tag ? '[' + tagDisplay(item.tag, locale) + '] ' : ''
    const cap = item.caption ? item.caption : (locale === 'en' ? '(empty caption)' : '（空描述）')
    const reasonMap = locale === 'en'
      ? { empty_caption: 'empty caption', short_caption: 'short caption', missing_keywords: 'missing keywords' }
      : { empty_caption: '空描述', short_caption: '描述过短', missing_keywords: '缺少关键词' }
    const reasonText = Array.isArray(item.reasons) && item.reasons.length
      ? ' · ' + item.reasons.map((r) => reasonMap[r] || r).join(' / ')
      : (item.reason ? ' · ' + item.reason : '')
    return {
      primary: tag + (item.path || item.file_name || ''),
      secondary: cap + reasonText,
    }
  }
  if (catKey === 'boilerplateGroups') {
    const tag = item.tag ? '[' + tagDisplay(item.tag, locale) + '] ' : ''
    const tokens = Array.isArray(item.words)
      ? item.words
      : (Array.isArray(item.tokens)
        ? item.tokens
        : (Array.isArray(item.keywords) ? item.keywords : (Array.isArray(item.dropped) ? item.dropped : (item.keyword ? [item.keyword] : []))))
    const affected = Number(item.affectedRows ?? item.count ?? 0)
    return {
      primary: tag + tokens.join(' / '),
      secondary: affected > 0 ? (locale === 'en' ? affected + ' rows affected' : '涉及 ' + affected + ' 条记录') : '',
    }
  }
  if (catKey === 'deadRows') {
    const tag = item.tag ? '[' + tagDisplay(item.tag, locale) + '] ' : ''
    return {
      primary: tag + (item.path || ''),
      secondary: item.caption || '',
    }
  }
  return {
    primary: item.path || item.file_name || JSON.stringify(item),
    secondary: item.tag ? tagDisplay(item.tag, locale) : '',
  }
}

export function PackHealthModal({
  open,
  packId,
  packName,
  apiPost,
  applyRoot,
  onFixed,
  onClose,
  locale = 'zh',
}) {
  const h = React.createElement
  const t = React.useMemo(() => createTranslator(locale), [locale])

  const [loading, setLoading] = React.useState(false)
  const [fixing, setFixing] = React.useState(false)
  const [error, setError] = React.useState('')
  const [notice, setNotice] = React.useState('')
  const [report, setReport] = React.useState(null)
  const [activeTab, setActiveTab] = React.useState('exactDuplicates')
  const [includeUnindexed, setIncludeUnindexed] = React.useState(false)

  const mountedRef = React.useRef(true)
  const reqSeqRef = React.useRef(0)
  React.useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  const runInspect = async ({ keepNotice = false } = {}) => {
    const seq = ++reqSeqRef.current
    setLoading(true)
    setError('')
    if (!keepNotice) setNotice('')
    try {
      const res = await apiPost({ op: 'inspectPackHealth', packId: packId || '' })
      if (!mountedRef.current || seq !== reqSeqRef.current) return
      if (!res || !res.ok) {
        setReport(null)
        setError((res && res.error) || (locale === 'en' ? 'Pack health audit failed' : '图库体检失败'))
        return
      }
      setReport(res)
      const firstHit = HEALTH_CATEGORIES.find((cat) => statCountOf(res, cat) > 0)
      if (firstHit) setActiveTab(firstHit.key)
    } catch (err) {
      if (!mountedRef.current || seq !== reqSeqRef.current) return
      setReport(null)
      setError(err && err.message ? err.message : String(err))
    } finally {
      if (mountedRef.current && seq === reqSeqRef.current) setLoading(false)
    }
  }

  React.useEffect(() => {
    if (!open) return
    setIncludeUnindexed(false)
    runInspect()
  }, [open, packId])

  if (!open) return null

  const boilerplateCount = report ? statCountOf(report, HEALTH_CATEGORIES[3]) : 0
  const deadCount = report ? statCountOf(report, HEALTH_CATEGORIES[4]) : 0
  const unindexedCount = report ? statCountOf(report, HEALTH_CATEGORIES[5]) : 0
  const canFix = !!report && (boilerplateCount > 0 || deadCount > 0 || (includeUnindexed && unindexedCount > 0))

  const runFix = async () => {
    if (fixing || loading || !canFix) return
    setFixing(true)
    setError('')
    try {
      const res = await apiPost({
        op: 'fixPackHealth',
        packId: packId || '',
        pruneBoilerplate: true,
        removeDeadRows: true,
        indexNewFiles: includeUnindexed,
      })
      if (!mountedRef.current) return
      if (!res || !res.ok) {
        setError((res && res.error) || (locale === 'en' ? 'Auto-fix failed' : '一键清理失败'))
        return
      }
      if (Array.isArray(res.packs) && typeof applyRoot === 'function') applyRoot(res)
      if (typeof onFixed === 'function') await onFixed(res)
      const msg = res.message || t('health.fixDone', {
        pruned: Number(res.prunedKeywords) || 0,
        dead: Number(res.removedDead) || 0,
        indexed: Number(res.indexedNew) || 0,
      })
      setNotice(msg)
      await runInspect({ keepNotice: true })
    } catch (err) {
      if (!mountedRef.current) return
      setError(err && err.message ? err.message : String(err))
    } finally {
      if (mountedRef.current) setFixing(false)
    }
  }

  const activeCategory = HEALTH_CATEGORIES.find((c) => c.key === activeTab) || HEALTH_CATEGORIES[0]
  const activeItems = report && Array.isArray(report[activeCategory.listKey]) ? report[activeCategory.listKey] : []
  const modalTitle = t('health.title') + (packName ? ' · ' + packName : '')

  return h(Modal, {
    title: modalTitle,
    showCloseButton: true,
    closeDisabled: fixing,
    style: { width: 580, maxHeight: '84vh', overflow: 'auto' },
    onClose,
    children: [
      report ? h('div', { key: 'meta', className: 'hint' }, t('health.summaryTotal', { total: Number(report.total) || 0 })) : null,
      notice ? h('div', { key: 'notice', className: 'notice', role: 'status' }, notice) : null,
      error ? h('div', { key: 'err', className: 'notice mm-health-err', role: 'alert' }, error) : null,
      loading && !report
        ? h('div', { key: 'loading', className: 'empty' }, t('health.loading'))
        : null,
      report ? h('div', { key: 'cards', className: 'mm-health-cards' },
        HEALTH_CATEGORIES.map((cat) => {
          const count = statCountOf(report, cat)
          const selected = activeTab === cat.key
          return h('button', {
            key: cat.key,
            type: 'button',
            className: 'mm-health-card' + (selected ? ' on' : '') + (count > 0 ? ' has-issue' : ''),
            'data-health-card': cat.key,
            'aria-pressed': selected ? 'true' : 'false',
            onClick: () => setActiveTab(cat.key),
          },
            h('span', { className: 'mm-health-num' }, String(count)),
            h('span', { className: 'mm-health-lbl' }, t(cat.labelKey)),
          )
        }),
      ) : null,
      report ? h('div', { key: 'safe', className: 'mm-health-safe' }, t('health.safeReminder')) : null,
      report ? h('div', { key: 'list', className: 'mm-health-list', 'data-health-list': activeCategory.key },
        activeItems.length === 0
          ? h('div', { className: 'mm-health-empty' }, t('health.allClean'))
          : activeItems.slice(0, 80).map((item, idx) => {
            const { primary, secondary } = renderEntryText(activeCategory.key, item, locale)
            return h('div', { key: activeCategory.key + '-' + idx, className: 'mm-health-item' },
              h('div', { className: 'mm-health-item-main' }, primary),
              secondary ? h('div', { className: 'mm-health-item-sub' }, secondary) : null,
            )
          }),
      ) : null,
      report && unindexedCount > 0 ? h('label', { key: 'inc', className: 'mm-health-check' },
        h('input', {
          type: 'checkbox',
          checked: includeUnindexed,
          disabled: fixing,
          onChange: (e) => setIncludeUnindexed(!!(e && e.target && e.target.checked)),
        }),
        h('span', null, t('health.includeUnindexed', { n: unindexedCount })),
      ) : null,
      h('div', { key: 'acts', className: 'modal-acts' },
        h('button', { type: 'button', disabled: loading || fixing, onClick: () => runInspect() }, t('health.recheck')),
        h('button', {
          type: 'button',
          className: 'btn-primary',
          disabled: loading || fixing || !canFix,
          onClick: runFix,
        }, fixing ? t('health.fixing') : t('health.fixSafe')),
        h('button', { type: 'button', disabled: fixing, onClick: onClose }, t('health.close')),
      ),
    ],
  })
}
