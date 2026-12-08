/**
 * Provider / Model 图库绑定管理区块。
 * 支持新增、编辑、删除、启停绑定规则；支持已配置模型下拉速选 + 自由通配输入；
 * 支持多选图库、override/append 模式切换以及可选专属陪伴提示词。
 */
import React from 'react'
import { createTranslator } from '../../../shared/i18n.js'

const EMPTY_DRAFT = () => ({
  id: '',
  enabled: true,
  provider: '',
  model: '',
  packIds: [],
  mode: 'override',
  companionPrompt: '',
})

export function PackBindingsSection({
  locale = 'zh',
  packs = [],
  packBindings = [],
  availableModels = [],
  bindingsSaving = false,
  onSavePackBindings,
}) {
  const h = React.createElement
  const t = React.useMemo(() => createTranslator(locale), [locale])
  const [editingIndex, setEditingIndex] = React.useState(null) // null = 关闭, -1 = 新增, >=0 = 编辑索引
  const [draft, setDraft] = React.useState(EMPTY_DRAFT)
  const [formError, setFormError] = React.useState('')

  const packNameById = React.useMemo(() => {
    const map = new Map()
    for (const p of packs) {
      if (p && p.id) map.set(p.id, p.name || p.id)
    }
    return map
  }, [packs])

  const uniqueProviders = React.useMemo(() => {
    const set = new Set()
    for (const item of availableModels) {
      if (item && item.provider) set.add(item.provider)
    }
    return [...set]
  }, [availableModels])

  const openCreate = () => {
    setFormError('')
    setDraft({
      ...EMPTY_DRAFT(),
      id: 'bind-' + Date.now().toString(36),
    })
    setEditingIndex(-1)
  }

  const openEdit = (index) => {
    const rule = packBindings[index]
    if (!rule) return
    setFormError('')
    setDraft({
      id: rule.id || ('bind-' + Date.now().toString(36)),
      enabled: rule.enabled !== false,
      provider: String(rule.provider || ''),
      model: String(rule.model || ''),
      packIds: Array.isArray(rule.packIds) ? [...rule.packIds] : [],
      mode: rule.mode === 'append' ? 'append' : 'override',
      companionPrompt: String(rule.companionPrompt || ''),
    })
    setEditingIndex(index)
  }

  const closeEditor = () => {
    setEditingIndex(null)
    setFormError('')
  }

  const toggleDraftPack = (packId) => {
    setDraft((cur) => {
      const has = cur.packIds.includes(packId)
      return {
        ...cur,
        packIds: has ? cur.packIds.filter((id) => id !== packId) : [...cur.packIds, packId],
      }
    })
  }

  const commitList = async (nextList) => {
    if (typeof onSavePackBindings !== 'function') return false
    return !!(await onSavePackBindings(nextList))
  }

  const onSubmitDraft = async () => {
    const provider = String(draft.provider || '').trim()
    const model = String(draft.model || '').trim()
    const packIds = Array.isArray(draft.packIds) ? draft.packIds.filter(Boolean) : []
    if (!provider && !model) {
      setFormError(t('settings.bindings.errNoCondition'))
      return
    }
    if (packIds.length === 0) {
      setFormError(t('settings.bindings.errNoPacks'))
      return
    }
    setFormError('')
    const normalized = {
      id: String(draft.id || '').trim() || ('bind-' + Date.now().toString(36)),
      enabled: draft.enabled !== false,
      provider,
      model,
      packIds,
      mode: draft.mode === 'append' ? 'append' : 'override',
      companionPrompt: String(draft.companionPrompt || ''),
    }
    const nextList = [...packBindings]
    if (editingIndex === -1 || editingIndex === null) nextList.push(normalized)
    else nextList[editingIndex] = normalized
    const ok = await commitList(nextList)
    if (ok) closeEditor()
  }

  const onToggleRule = (index) => {
    const nextList = packBindings.map((r, i) => (i === index ? { ...r, enabled: r.enabled === false } : r))
    commitList(nextList)
  }

  const onDeleteRule = (index) => {
    const nextList = packBindings.filter((_, i) => i !== index)
    commitList(nextList)
    if (editingIndex === index) closeEditor()
  }

  const renderConditionBadges = (rule) => {
    const badges = []
    if (rule.provider) {
      badges.push(h('span', { key: 'provider', className: 'mm-bind-pill' },
        t('settings.bindings.badgeProvider') + ': ' + rule.provider))
    }
    if (rule.model) {
      badges.push(h('span', { key: 'model', className: 'mm-bind-pill' },
        t('settings.bindings.badgeModel') + ': ' + rule.model))
    }
    badges.push(h('span', {
      key: 'mode',
      className: 'mm-bind-pill ' + (rule.mode === 'append' ? 'mm-bind-pill-append' : 'mm-bind-pill-override'),
    }, rule.mode === 'append' ? t('settings.bindings.modeAppend') : t('settings.bindings.modeOverride')))
    if (rule.companionPrompt && String(rule.companionPrompt).trim()) {
      badges.push(h('span', { key: 'prompt', className: 'mm-bind-pill mm-bind-pill-prompt' }, t('settings.bindings.hasPrompt')))
    }
    return badges
  }

  const allSelectablePackIds = React.useMemo(() => {
    const seen = new Set()
    const list = []
    for (const p of packs) {
      if (!p || !p.id || seen.has(p.id)) continue
      seen.add(p.id)
      list.push({ id: p.id, name: p.name || p.id, missing: false })
    }
    for (const id of (draft.packIds || [])) {
      if (!id || seen.has(id)) continue
      seen.add(id)
      list.push({ id, name: id, missing: true })
    }
    return list
  }, [packs, draft.packIds])

  return h('section', { className: 'mm-bindings-card mm-group-bindings', 'data-settings-group': 'bindings' },
    h('div', { className: 'mm-group-head' },
      h('h4', { className: 'mm-group-title' }, t('settings.group.bindings.title')),
      h('span', { className: 'mm-group-desc' }, t('settings.group.bindings.desc')),
    ),
    h('div', { className: 'mm-group-body' },
      h('div', { className: 'mm-setting-item', 'data-settings-item': 'pack-bindings' },
        h('div', { className: 'row', style: { width: '100%', justifyContent: 'space-between' } },
          h('span', { className: 'mm-setting-hint', style: { width: 'auto', flex: 1 } }, t('settings.bindings.hint')),
          h('button', {
            type: 'button',
            className: 'primary',
            disabled: bindingsSaving,
            onClick: openCreate,
          }, t('settings.bindings.add')),
        ),

        packBindings.length === 0 && editingIndex === null
          ? h('div', { className: 'mm-bind-empty' }, t('settings.bindings.empty'))
          : h('div', { className: 'mm-bind-list' },
            ...packBindings.map((rule, index) => h('div', {
              key: rule.id || String(index),
              className: 'mm-bind-row' + (rule.enabled === false ? ' disabled' : ''),
            },
            h('div', { className: 'mm-bind-main' },
              h('div', { className: 'mm-bind-badges' }, ...renderConditionBadges(rule)),
              h('div', { className: 'mm-bind-packs' },
                t('settings.bindings.packsLabel') + ': ',
                (rule.packIds || []).map((id) => packNameById.get(id) || id).join(' / '),
              ),
            ),
            h('div', { className: 'mm-bind-actions' },
              h('span', {
                className: 'switch' + (rule.enabled !== false ? ' on' : ''),
                role: 'switch',
                tabIndex: 0,
                'aria-checked': rule.enabled !== false ? 'true' : 'false',
                title: rule.enabled !== false ? t('settings.bindings.disable') : t('settings.bindings.enable'),
                onClick: () => { if (!bindingsSaving) onToggleRule(index) },
                onKeyDown: (e) => {
                  if (!e || (e.key !== 'Enter' && e.key !== ' ')) return
                  if (typeof e.preventDefault === 'function') e.preventDefault()
                  if (!bindingsSaving) onToggleRule(index)
                },
              }),
              h('button', { type: 'button', disabled: bindingsSaving, onClick: () => openEdit(index) }, t('settings.bindings.edit')),
              h('button', { type: 'button', disabled: bindingsSaving, onClick: () => onDeleteRule(index) }, t('settings.bindings.delete')),
            ),
            )),
          ),

        editingIndex !== null ? h('div', { className: 'mm-bind-editor', 'data-testid': 'pack-binding-editor' },
          h('div', { className: 'mm-bind-editor-title' },
            editingIndex === -1 ? t('settings.bindings.editorNew') : t('settings.bindings.editorEdit')),

          // Provider + Model：自由输入（支持通配）+ 下拉速选
          h('div', { className: 'mm-bind-field' },
            h('label', { className: 'mm-bind-label' }, t('settings.bindings.modelLabel')),
            h('div', { className: 'row', style: { width: '100%' } },
              h('input', {
                type: 'text',
                value: draft.provider,
                onChange: (e) => setDraft((cur) => ({ ...cur, provider: e.target.value })),
                placeholder: t('settings.bindings.providerPlaceholder'),
                style: { flex: 1, minWidth: 120 },
              }),
              h('input', {
                type: 'text',
                value: draft.model,
                onChange: (e) => setDraft((cur) => ({ ...cur, model: e.target.value })),
                placeholder: t('settings.bindings.modelPlaceholder'),
                style: { flex: 1.4, minWidth: 160 },
              }),
            ),
            availableModels.length > 0 ? h('div', { className: 'row', style: { width: '100%' } },
              h('select', {
                value: '',
                'aria-label': t('settings.bindings.modelQuickPick'),
                onChange: (e) => {
                  const val = e.target.value
                  if (!val) return
                  const sep = val.indexOf('\0')
                  if (sep >= 0) {
                    const p = val.slice(0, sep)
                    const m = val.slice(sep + 1)
                    setDraft((cur) => ({ ...cur, provider: p, model: m }))
                  } else {
                    setDraft((cur) => ({ ...cur, provider: val }))
                  }
                },
                style: { flex: 1, minWidth: 200 },
              },
              h('option', { value: '' }, t('settings.bindings.modelQuickPick')),
              ...uniqueProviders.map((pid) => h('option', { key: 'p:' + pid, value: pid },
                t('settings.bindings.onlyProviderPrefix') + pid)),
              ...availableModels.map((item) => h('option', {
                key: item.provider + '\0' + item.model,
                value: item.provider + '\0' + item.model,
              }, item.provider + ' / ' + item.model)),
              ),
            ) : null,
          ),

          // 绑定图库多选
          h('div', { className: 'mm-bind-field' },
            h('label', { className: 'mm-bind-label' }, t('settings.bindings.packsPickLabel')),
            h('div', { className: 'mm-bind-pack-grid' },
              ...allSelectablePackIds.map((p) => {
                const checked = draft.packIds.includes(p.id)
                return h('label', {
                  key: p.id,
                  className: 'mm-bind-pack-chip' + (checked ? ' on' : ''),
                },
                h('input', {
                  type: 'checkbox',
                  checked,
                  onChange: () => toggleDraftPack(p.id),
                }),
                h('span', null, p.missing ? p.name + ' (' + t('settings.bindings.packMissing') + ')' : p.name),
                )
              }),
            ),
          ),

          // 生效模式
          h('div', { className: 'mm-bind-field' },
            h('label', { className: 'mm-bind-label' }, t('settings.bindings.modeLabel')),
            h('div', { className: 'row' },
              h('button', {
                type: 'button',
                className: draft.mode === 'override' ? 'primary' : '',
                onClick: () => setDraft((cur) => ({ ...cur, mode: 'override' })),
              }, t('settings.bindings.modeOverride')),
              h('button', {
                type: 'button',
                className: draft.mode === 'append' ? 'primary' : '',
                onClick: () => setDraft((cur) => ({ ...cur, mode: 'append' })),
              }, t('settings.bindings.modeAppend')),
              h('span', { className: 'mm-setting-hint', style: { width: 'auto', flex: 1 } },
                draft.mode === 'append' ? t('settings.bindings.modeAppendHint') : t('settings.bindings.modeOverrideHint')),
            ),
          ),

          // 可选专属陪伴提示词
          h('div', { className: 'mm-bind-field' },
            h('label', { className: 'mm-bind-label' }, t('settings.bindings.promptLabel')),
            h('textarea', {
              rows: 3,
              value: draft.companionPrompt,
              onChange: (e) => setDraft((cur) => ({ ...cur, companionPrompt: e.target.value })),
              placeholder: t('settings.bindings.promptPlaceholder'),
              style: { width: '100%' },
            }),
          ),

          formError ? h('div', { className: 'mm-bind-error' }, formError) : null,

          h('div', { className: 'row', style: { justifyContent: 'flex-end', width: '100%' } },
            h('button', { type: 'button', onClick: closeEditor }, t('common.cancel')),
            h('button', {
              type: 'button',
              className: 'primary',
              disabled: bindingsSaving,
              onClick: onSubmitDraft,
            }, bindingsSaving ? t('common.saving') : t('common.save')),
          ),
        ) : null,
      ),
    ),
  )
}
