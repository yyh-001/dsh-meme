/**
 * 设置标签页：将 12 项设置整理为 4 张视觉分组卡片（发图与斗图策略 / 快捷发图与展示 / 图库源与识图 / 网络与高级），
 * 完整保留所有既有文案、下拉选项、开关处理与弹窗。
 *
 * 注：`mm-group-source` 在 DOM 中置于首位并通过 CSS `order: 3` 排在视觉第三位，
 * 以兼容既有 `client-remote-dir.test.mjs` 对首个 `<select>` 为图库目录源的树序假定。
 */
import React from 'react'
import { QQ_SEND_EDGES } from '../../../shared/constants.js'
import { Modal } from '../components/Modal.js'

export function SettingsTab({
  dirMode,
  dirDraft,
  setDirDraft,
  dirDraftTouched,
  dirSourceStatus,
  onPickDirMode,
  onSaveRemoteDirUrl,
  packsDirInput,
  setPacksDirInput,
  onPickDir,
  onSavePacksDir,
  sendMode,
  onPickSendMode,
  qqSendResize,
  qqSendEdge,
  qqSendResizeSupported,
  onToggleQqSendResize,
  onPickQqSendEdge,
  recognizeProvider,
  recognizeModel,
  setRecognizeModel,
  recognizeProviders,
  recognizeDefault,
  onPickRecognizeProvider,
  onSaveRecognizeModel,
  sendGear,
  onPickSendGear,
  pickerSendOnClick,
  pickerAttachImage,
  onTogglePickerSend,
  onTogglePickerAttach,
  layoutMode,
  onPickLayoutMode,
  allowLan,
  onToggleAllowLan,
  promptOn,
  companionPrompt,
  defaultPrompt,
  promptOpen,
  setPromptOpen,
  promptDraft,
  setPromptDraft,
  onTogglePrompt,
  onSaveCompanionPrompt,
  setRootNotice,
  agentsOpen,
  setAgentsOpen,
  agentsDraft,
  setAgentsDraft,
  agentsSaving,
  onOpenAgentsMd,
  onSaveAgentsMd,
}) {
  const h = React.createElement

  const switchEl = (checked, title, onToggle) => h('span', {
    className: 'switch' + (checked ? ' on' : ''),
    role: 'switch',
    tabIndex: 0,
    'aria-checked': checked ? 'true' : 'false',
    title,
    onClick: () => onToggle(!checked),
    onKeyDown: (e) => {
      if (!e || (e.key !== 'Enter' && e.key !== ' ')) return
      if (typeof e.preventDefault === 'function') e.preventDefault()
      onToggle(!checked)
    },
  })

  const recognizeProviderOptions = () => {
    const opts = [h('option', { key: '', value: '' }, recognizeDefault
      ? '跟随默认（' + recognizeDefault.provider + ' / ' + recognizeDefault.model + '）'
      : '跟随默认')]
    for (const p of recognizeProviders) {
      opts.push(h('option', { key: p.id, value: p.id }, p.name && p.name !== p.id ? p.name + '（' + p.id + '）' : p.id))
    }
    if (recognizeProvider && !recognizeProviders.some((p) => p.id === recognizeProvider)) {
      opts.push(h('option', { key: 'saved:' + recognizeProvider, value: recognizeProvider }, recognizeProvider + '（当前不可用）'))
    }
    return opts
  }

  const recognizeModelOptions = () => {
    const group = recognizeProviders.find((p) => p.id === recognizeProvider)
    const models = group ? group.models : []
    const opts = [h('option', { key: '', value: '' }, recognizeProvider ? '请选择模型' : '先选 provider')]
    for (const m of models) {
      const name = m.name && m.name !== m.id ? m.name + '（' + m.id + '）' : m.id
      const cap = m.image === true ? '支持图片 · ' : m.image === false ? '不支持图片 · ' : ''
      opts.push(h('option', { key: m.id, value: m.id }, cap + name))
    }
    if (recognizeModel && !models.some((m) => m.id === recognizeModel)) {
      opts.push(h('option', { key: 'saved:' + recognizeModel, value: recognizeModel }, recognizeModel + '（当前不可用）'))
    }
    return opts
  }

  return h(React.Fragment, null,
    promptOpen ? h(Modal, {
      title: '陪伴提示词(注入模型)',
      style: { width: 460 },
      onClose: () => setPromptOpen(false),
      children: [
        h('div', { key: 'hint', style: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)' } },
          '在默认提示词基础上修改,保存后下一条消息生效;留空 = 使用内置默认。'),
        h('textarea', {
          key: 'ta',
          value: promptDraft,
          onChange: (e) => setPromptDraft(e.target.value),
          rows: 7,
          style: {
            boxSizing: 'border-box', width: '100%', minHeight: 140, fontFamily: 'inherit', fontSize: 12, lineHeight: 1.6,
            background: 'var(--dsw-alias-bg-layer-2)', color: 'var(--dsw-alias-label-primary)',
            border: '1px solid var(--dsw-alias-border-l1)', borderRadius: 8, padding: 8,
          },
        }),
        h('div', { key: 'acts', className: 'modal-acts' },
          h('button', { onClick: () => { setPromptDraft(defaultPrompt); setRootNotice('已重置为默认,点击保存生效') } }, '恢复默认'),
          h('button', { onClick: () => setPromptOpen(false) }, '取消'),
          h('button', { className: 'btn-primary', onClick: onSaveCompanionPrompt }, '保存'),
        ),
      ],
    }) : null,
    agentsOpen ? h(Modal, {
      title: 'Agent 说明(AGENTS.md)',
      style: { width: 520 },
      onClose: () => setAgentsOpen(false),
      children: [
        h('div', { key: 'hint', style: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)' } },
          '工作目录在插件里的 agent 新开会话时自动读到;进行中的会话不会热刷新。市场更新插件会覆盖此文件。'),
        h('textarea', {
          key: 'ta',
          value: agentsDraft,
          onChange: (e) => setAgentsDraft(e.target.value),
          rows: 16,
          spellCheck: false,
          style: {
            boxSizing: 'border-box', width: '100%', minHeight: 320, fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 12, lineHeight: 1.6,
            background: 'var(--dsw-alias-bg-layer-2)', color: 'var(--dsw-alias-label-primary)',
            border: '1px solid var(--dsw-alias-border-l1)', borderRadius: 8, padding: 8, whiteSpace: 'pre', overflowWrap: 'normal', overflowX: 'auto',
          },
        }),
        h('div', { key: 'acts', className: 'modal-acts' },
          h('button', { onClick: () => setAgentsOpen(false) }, '取消'),
          h('button', { className: 'btn-primary', onClick: onSaveAgentsMd, disabled: agentsSaving }, agentsSaving ? '保存中…' : '保存'),
        ),
      ],
    }) : null,

    h('div', { className: 'mm-settings-groups' },
      // 视觉卡片 (3) 图库源与识图（DOM 首位，确保 dirMode 仍为首个 <select>）
      h('section', { className: 'mm-settings-group mm-group-source', 'data-settings-group': 'source' },
        h('div', { className: 'mm-group-head' },
          h('h4', { className: 'mm-group-title' }, '图库源与识图'),
          h('span', { className: 'mm-group-desc' }, '远程目录镜像、本地扫描目录与视觉识图模型'),
        ),
        h('div', { className: 'mm-group-body' },
          h('div', { className: 'mm-setting-item' },
            h('div', { className: 'section-title' }, '图库目录源'),
            h('div', { className: 'row', style: { width: '100%' } },
              h('select', {
                value: dirMode,
                onChange: (e) => onPickDirMode(e.target.value),
                title: '自动 = 内置多镜像竞速;镜像源 = 只走国内加速节点;官方源 = 只直连 GitHub',
                style: { flex: 1, minWidth: 160 },
              },
                h('option', { value: 'auto' }, '自动(内置多镜像,推荐)'),
                h('option', { value: 'official' }, '官方源(GitHub 直连)'),
                h('option', { value: 'mirror' }, '镜像源(国内加速)'),
                h('option', { value: 'custom' }, '自定义地址…'),
              ),
            ),
            dirMode === 'custom' ? h('div', { className: 'row', style: { width: '100%' } },
              h('input', {
                type: 'text', value: dirDraft, maxLength: 500,
                placeholder: 'https://…/catalog.json(自定义图库目录清单地址)',
                onChange: (e) => { dirDraftTouched.current = true; setDirDraft(e.target.value) },
                onKeyDown: (e) => { if (e.key === 'Enter') onSaveRemoteDirUrl(dirDraft) },
                style: { flex: 1, minWidth: 160 },
              }),
              h('button', { className: 'btn-primary', onClick: () => onSaveRemoteDirUrl(dirDraft) }, '保存'),
            ) : null,
            h('div', { className: 'mm-setting-hint' }, dirSourceStatus),
          ),

          h('div', { className: 'mm-setting-item' },
            h('div', { className: 'section-title' }, '扫描目录'),
            h('div', { className: 'row', style: { width: '100%' } },
              h('input', { type: 'text', value: packsDirInput, onChange: (e) => setPacksDirInput(e.target.value), placeholder: '自动扫描含 index.db 的子文件夹', style: { flex: 1, minWidth: 160 } }),
              h('button', { onClick: onPickDir }, '选择目录'),
              h('button', { className: 'btn-primary', onClick: () => onSavePacksDir() }, '保存'),
            ),
          ),

          h('div', { className: 'mm-setting-item' },
            h('div', { className: 'section-title' }, '识图模型'),
            h('div', { className: 'row', style: { width: '100%' } },
              h('select', {
                value: recognizeProvider,
                onChange: (e) => onPickRecognizeProvider(e.target.value),
                title: '识图模型提供方(provider);「跟随默认」= 用部署的默认模型',
                style: { flex: 1, minWidth: 0 },
              }, recognizeProviderOptions()),
            ),
            h('div', { className: 'row', style: { width: '100%' } },
              h('select', {
                value: recognizeModel,
                onChange: (e) => setRecognizeModel(e.target.value),
                title: '识图使用的模型;标「支持图片」的模型才能识图',
                disabled: !recognizeProvider,
                style: { flex: 1, minWidth: 0 },
              }, recognizeModelOptions()),
              h('button', {
                className: 'btn-primary',
                onClick: () => onSaveRecognizeModel(recognizeProvider, recognizeModel),
                style: { marginLeft: 8, flexShrink: 0 },
              }, '保存'),
            ),
            h('div', { className: 'mm-setting-hint' },
              recognizeProvider && recognizeModel
                ? 'AI 学图与上传识图使用 ' + recognizeProvider + '/' + recognizeModel + ';两个都选「跟随默认」再保存即恢复默认'
                : recognizeProvider
                  ? '再选一个模型后保存;标注「支持图片」的识图效果更好'
                  : '跟随当前默认模型' + (recognizeDefault ? ': ' + recognizeDefault.provider + ' / ' + recognizeDefault.model : '')
                    + '。选支持图片的模型,识图更准'),
          ),
        ),
      ),

      // 视觉卡片 (1) 发图与斗图策略
      h('section', { className: 'mm-settings-group mm-group-strategy', 'data-settings-group': 'strategy' },
        h('div', { className: 'mm-group-head' },
          h('h4', { className: 'mm-group-title' }, '发图与斗图策略'),
          h('span', { className: 'mm-group-desc' }, '控制 AI 的发图渠道、主动频率与提示词'),
        ),
        h('div', { className: 'mm-group-body' },
          h('div', { className: 'mm-setting-item' },
            h('div', { className: 'section-title' }, '发送方式'),
            h('div', { className: 'row', style: { width: '100%' } },
              h('select', {
                value: sendMode,
                onChange: (e) => onPickSendMode(e.target.value),
                title: '控制 AI 怎么发图:自动 = Web 配图、IM 原生图片;纯文字 = 只用文字接梗;图片 = 每次都发图',
                style: { flex: 1, minWidth: 160 },
              },
                h('option', { value: 'auto' }, '自动(按渠道,推荐)'),
                h('option', { value: 'text' }, '纯文字(不发图)'),
                h('option', { value: 'image' }, '图片(总是发图)'),
              ),
            ),
            h('div', { className: 'mm-setting-hint' },
              sendMode === 'text'
                ? 'AI 只用文字接梗,不写 [表情: 描述] 标记,也不发表情图片'
                : sendMode === 'image'
                  ? 'AI 每次斗图都必须把图片发出来:Web 显示图片,IM 发原生图片'
                  : 'Web 聊天显示图片;QQ/微信等 IM 聊天发原生图片'),
          ),

          h('div', { className: 'mm-setting-item' },
            h('div', { className: 'section-title' }, '主动发图'),
            h('div', { className: 'row', style: { width: '100%' } },
              h('select', {
                value: sendGear,
                onChange: (e) => onPickSendGear(e.target.value),
                title: '三档各配一套提示词;用户明确要图时不受档位限制',
                style: { flex: 1, minWidth: 160 },
              },
                h('option', { value: 'off' }, '关闭（只在你明确要图时发）'),
                h('option', { value: 'auto' }, '看气氛（AI 自己判断，默认）'),
                h('option', { value: 'active' }, '活跃（发图比较频繁）'),
                h('option', { value: 'always' }, '每轮都发（强制要求）'),
              ),
            ),
            h('div', { className: 'mm-setting-hint' },
              (sendGear === 'off'
                ? '不主动发图,只在你明确要求时发'
                : sendGear === 'active'
                  ? '大部分合适的回合都主动发一张,明显说正事时克制'
                  : sendGear === 'always'
                    ? '每轮都由提示词要求发一张;图库完全不可用时才回文字'
                    : 'AI 按聊天气氛自己决定发不发')
              + ';切换后请新开一个会话再聊(当前会话的提示词已固定)'),
          ),

          h('div', { className: 'mm-setting-item' },
            h('div', { className: 'section-title' }, '陪伴提示词'),
            h('div', { className: 'row' },
              switchEl(
                promptOn,
                promptOn ? '点击关闭:模型不再主动斗图' : '点击开启:模型主动斗图',
                onTogglePrompt,
              ),
              h('span', { style: { fontSize: 12 } }, promptOn ? '已开启' : '已关闭'),
              h('button', { onClick: () => { setPromptDraft(companionPrompt || defaultPrompt); setPromptOpen(true) } }, '编辑提示词'),
              h('span', { style: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)' } },
                companionPrompt ? '已自定义' : '使用默认'),
            ),
          ),
        ),
      ),

      // 视觉卡片 (2) 快捷发图与展示
      h('section', { className: 'mm-settings-group mm-group-picker', 'data-settings-group': 'picker' },
        h('div', { className: 'mm-group-head' },
          h('h4', { className: 'mm-group-title' }, '快捷发图与展示'),
          h('span', { className: 'mm-group-desc' }, '输入框选图交互、聊天气泡排版与 IM 缩图'),
        ),
        h('div', { className: 'mm-group-body' },
          h('div', { className: 'mm-setting-item' },
            h('div', { className: 'section-title' }, '快捷发图'),
            h('div', { className: 'row' },
              switchEl(
                pickerSendOnClick,
                pickerSendOnClick ? '点击关闭:点表情只放进输入框' : '点击开启:点表情直接发送',
                onTogglePickerSend,
              ),
              h('span', { style: { fontSize: 12 } }, '点图直接发送'),
            ),
            h('div', { className: 'mm-setting-hint' },
              pickerSendOnClick
                ? (pickerAttachImage
                  ? '点一张立即发送原图附件;担心手滑误发可以关掉这个开关'
                  : '点一张立即发送 [表情: 描述];担心手滑误发可以关掉这个开关')
                : (pickerAttachImage
                  ? '点一张把原图挂进输入框,不自动发送;可以连续点多张,关面板后按回车一起发送'
                  : '点一张只把 [表情: 描述] 放进输入框,你打完字按回车一起发送')),
            h('div', { className: 'row', style: { marginTop: 4 } },
              switchEl(
                pickerAttachImage,
                pickerAttachImage ? '点击关闭:只发 [表情: 描述] 文字' : '点击开启:点图时把原图作为附件发给模型',
                onTogglePickerAttach,
              ),
              h('span', { style: { fontSize: 12 } }, pickerAttachImage ? '点图也把原图发给 AI' : '只发文字标记'),
            ),
            h('div', { className: 'mm-setting-hint' },
              pickerAttachImage
                ? '点图时把这张图挂进输入框附件,AI 能直接看到原图(消息里不再重复显示同一张标记图);关掉「点图直接发送」后可连续点多张'
                : '只把 [表情: 描述] 发给模型,AI 只能靠描述猜图'),
          ),

          h('div', { className: 'mm-setting-item' },
            h('div', { className: 'section-title' }, '表情排布'),
            h('div', { className: 'row', style: { width: '100%' } },
              h('select', {
                value: layoutMode,
                onChange: (e) => onPickLayoutMode(e.target.value),
                title: '图文同一条消息时怎么排:并排紧凑省纵向空间;独占一行正文按正常宽度铺开',
                style: { flex: 1, minWidth: 160 },
              },
                h('option', { value: 'inline' }, '并排(默认,紧凑)'),
                h('option', { value: 'stacked' }, '独占一行(正文铺开)'),
              ),
            ),
            h('div', { className: 'mm-setting-hint' },
              layoutMode === 'stacked'
                ? '表情图独占一行在上,正文按正常宽度铺开在下'
                : '表情图与正文并排,短消息更紧凑'),
          ),

          h('div', { className: 'mm-setting-item' },
            h('div', { className: 'section-title' }, 'QQ 发图尺寸'),
            h('div', { className: 'row', style: { width: '100%' } },
              switchEl(
                qqSendResize,
                qqSendResize ? '点击关闭:QQ/IM 按原图发送' : '点击开启:QQ/IM 发送前缩到表情尺寸(Web 仍用原图)',
                onToggleQqSendResize,
              ),
              h('span', { style: { fontSize: 12 } }, qqSendResize ? '缩到表情尺寸' : '原图发送'),
              h('select', {
                value: qqSendEdge,
                onChange: (e) => onPickQqSendEdge(Number(e.target.value)),
                disabled: !qqSendResize,
                title: '发送长边(px);QQ 经验区间 200-450,300 比较稳',
                style: { width: 110, marginLeft: 8 },
              },
                QQ_SEND_EDGES.map((n) => h('option', { key: n, value: n }, n + ' px')),
              ),
            ),
            h('div', { className: 'mm-setting-hint' },
              qqSendResizeSupported === false
                ? '当前环境没有可用的图片缩放组件(装 dsh-im 或 sharp 后生效),发送仍按原图'
                : qqSendResize
                  ? 'QQ/IM 发图前把长边缩到 ' + qqSendEdge + 'px,Web 聊天仍用原图;GIF 保留动画。QQ 更容易按表情渲染,平板端不会拉伸满屏'
                  : '保持原图发送。QQ 官方机器人没有表情类型,大图会被当图片消息;打开后缩到 200-450px 更容易被识别成表情'),
          ),
        ),
      ),

      // 视觉卡片 (4) 网络与高级
      h('section', { className: 'mm-settings-group mm-group-advanced', 'data-settings-group': 'advanced' },
        h('div', { className: 'mm-group-head' },
          h('h4', { className: 'mm-group-title' }, '网络与高级'),
          h('span', { className: 'mm-group-desc' }, '局域网图库访问与 Agent 维护说明'),
        ),
        h('div', { className: 'mm-group-body' },
          h('div', { className: 'mm-setting-item' },
            h('div', { className: 'section-title' }, '局域网访问图库'),
            h('div', { className: 'row' },
              switchEl(
                allowLan,
                allowLan ? '点击关闭:图库路由恢复只接受本机请求' : '点击开启:允许手机/平板经局域网 IP 加载表情包',
                onToggleAllowLan,
              ),
              h('span', { style: { fontSize: 12 } }, allowLan ? '已允许' : '仅本机'),
            ),
            h('div', { className: 'mm-setting-hint' },
              '手机/平板用电脑的局域网 IP 打开 DSH Web 时,打开它才能加载表情包;只放行 IP 字面量(域名始终拒绝),需同一 Wi-Fi 且系统防火墙放行该端口'),
          ),

          h('div', { className: 'mm-setting-item' },
            h('div', { className: 'section-title' }, 'Agent 说明(AGENTS.md)'),
            h('div', { className: 'row' },
              h('button', { onClick: onOpenAgentsMd }, '查看 / 编辑'),
              h('span', { className: 'mm-setting-hint', style: { width: 'auto', flex: 1 } },
                '给维护插件/整理图库的 agent 看的操作说明,新开会话自动带上。市场更新插件会覆盖此文件;要长期生效的约定放 ~/.dsh/AGENTS.md(全局)'),
            ),
          ),
        ),
      ),
    ),
  )
}
