/**
 * 双语 i18n（中文 / English）共享模块：零外部依赖，前后端与客户端打包均可直接引用。
 *
 * - `SUPPORTED_LOCALES`: `['auto', 'zh', 'en']`
 * - `resolveLocale(setting, navLang)`: 默认回落 `'zh'`（保证测试环境与旧宿主 100% 兼容）；
 *   当 `setting === 'en'` 或浏览器语言以 `'en'` 开头时切换为 `'en'`。
 * - `TAG_EN` / `tagDisplay(tag, locale)`: 标准情绪分类中英显示。
 * - `createTranslator(locale)`: 返回 `t(key, vars)` 翻译函数，缺失键回退中文再回退原 key。
 */
import { TAG_ZH } from './constants.js'

export const SUPPORTED_LOCALES = ['auto', 'zh', 'en']

export const TAG_EN = {
  angry: 'Angry',
  happy: 'Happy',
  sad: 'Sad',
  shy: 'Shy',
  confused: 'Confused',
  daily: 'Daily',
  surprised: 'Surprised',
  sleep: 'Sleepy',
  meow: 'Meow',
  morning: 'Morning',
  work: 'Work',
  like: 'Like',
  see: 'Peek',
  reply: 'Reply',
  sigh: 'Sigh',
  baka: 'Baka',
  fool: 'Fool',
  givemoney: 'Money',
  color: 'Color',
  cpu: 'CPU',
}

function detectBrowserLang() {
  try {
    const winNav = typeof window !== 'undefined' && window && window.navigator ? window.navigator : null
    if (winNav) {
      return String(winNav.language || (Array.isArray(winNav.languages) && winNav.languages[0]) || '')
    }
    if (typeof navigator !== 'undefined' && navigator) {
      // Node.js 21+ 内置 globalThis.navigator（userAgent 以 Node.js 开头），测试环境视为无浏览器语言，默认回落 zh
      if (/^Node\.js\b/i.test(String(navigator.userAgent || ''))) return ''
      return String(navigator.language || (Array.isArray(navigator.languages) && navigator.languages[0]) || '')
    }
  } catch (e) { /* ignore */ }
  return ''
}

export function normalizeLocaleSetting(setting) {
  const v = String(setting || 'auto').trim().toLowerCase()
  if (v === 'zh' || v.startsWith('zh-') || v.startsWith('zh_')) return 'zh'
  if (v === 'en' || v.startsWith('en-') || v.startsWith('en_')) return 'en'
  return 'auto'
}

export function resolveLocale(setting = 'auto', navLang) {
  const norm = normalizeLocaleSetting(setting)
  if (norm === 'zh') return 'zh'
  if (norm === 'en') return 'en'
  const raw = navLang !== undefined ? String(navLang || '') : detectBrowserLang()
  const lower = raw.trim().toLowerCase()
  if (lower === 'en' || lower.startsWith('en-') || lower.startsWith('en_')) return 'en'
  return 'zh'
}

export function tagDisplay(tag, locale = 'zh') {
  const key = String(tag || '')
  if (!key) return ''
  const lang = resolveLocale(locale)
  if (lang === 'en') return TAG_EN[key] || key
  return TAG_ZH[key] || key
}

export function tagOptionLabel(tag, locale = 'zh') {
  const key = String(tag || '')
  if (!key) return ''
  const lang = resolveLocale(locale)
  if (lang === 'en') {
    const label = TAG_EN[key]
    if (!label) return key
    return label.toLowerCase() === key.toLowerCase() ? label : label + ' (' + key + ')'
  }
  return TAG_ZH[key] ? TAG_ZH[key] + ' (' + key + ')' : key
}

export const MESSAGES = {
  zh: {
    'tab.library': '图库',
    'tab.discover': '发现',
    'tab.settings': '设置',

    'picker.title': '表情包',
    'picker.searchPlaceholder': '搜索描述 / 关键词…',
    'picker.clear': '清空',
    'picker.filter': '筛选',
    'picker.filterExpand': '展开筛选(按图库 / 情绪挑图)',
    'picker.filterCollapse': '收起筛选',
    'picker.pack': '图库',
    'picker.mood': '情绪',
    'picker.count': '共 {n} 张',
    'picker.attached': ' · 已加入 {n} 张',
    'picker.attachedTitle': '已加入输入框,可继续点选;关闭面板后按回车一起发送',
    'picker.loading': '加载中…',
    'picker.emptyLibrary': '还没有可发的表情包',
    'picker.emptyMatch': '没有匹配的表情包',
    'picker.modeAll': '全部',
    'picker.modeRecent': '最近',
    'picker.modePinned': '收藏',
    'picker.emptyRecent': '最近还没有发过表情包',
    'picker.emptyPinned': '还没有收藏的表情包（悬停点 ★ 或按 P 收藏）',
    'picker.pin': '收藏',
    'picker.unpin': '取消收藏',
    'picker.pinHint': '悬停点 ★、Alt+点击或按 P 收藏',

    'library.uploadImages': '上传图片',
    'library.createPack': '新建图包库',
    'library.importPack': '导入图库 (ZIP)',
    'library.quickGuide': '传图入库：点「上传图片」支持拖拽多图 + AI 自动识图，或在聊天发图说「把这张图入库」；发图：点输入框旁 😊 手动发，AI 也会按聊天气氛自动斗图。',
    'library.goSettings': '调整主动发图 →',
    'library.empty': '还没有图库',
    'library.export': '导出',
    'library.submit': '投稿',
    'library.update': '更新',
    'library.install': '安装',
    'library.delete': '删除',

    'discover.searchPlaceholder': '搜索图库…',
    'discover.cachedNotice': '网络暂不可用,目录来自本地缓存,安装可能失败',
    'discover.loading': '正在拉取图库目录…',
    'discover.unavailable': '图库目录暂不可用',
    'discover.unavailableFallback': '(检查网络或稍后重试)',
    'discover.retry': '重试',
    'discover.mirrorGuide': '国内网络可在 设置 → 图库目录源 选择「镜像源」;目录地址错误也会这样',
    'discover.emptyMatch': '没有匹配的图库',
    'discover.emptyCatalog': '目录暂无内容',
    'discover.downloading': '下载中…',

    'detail.back': '← 图库列表',
    'detail.countUnit': '{n} 张',
    'detail.searchPlaceholder': '搜索描述/关键词',
    'detail.upload': '上传表情包',
    'detail.allTags': '全部分类',
    'detail.search': '搜索',
    'detail.scan': '扫描新增',
    'detail.scanning': '扫描中…',
    'detail.health': '图库体检',
    'detail.empty': '没有匹配的表情包',
    'detail.edit': '编辑',
    'detail.delete': '删除',
    'detail.editTitle': '编辑表情包',
    'detail.uploadTitle': '上传表情包',
    'detail.uploadBatchTitle': '批量上传表情包 ({n} 张)',

    'batch.dropHint': '拖拽图片到这里，或点击选择（支持多选批量上传）',
    'batch.dropRelease': '松开鼠标即可导入图片',
    'batch.addMore': '继续添加图片',
    'batch.recognizeAll': '批量 AI 识别',
    'batch.recognizingAll': '批量识别中 ({done}/{total})…',
    'batch.uploadAll': '全部上传 ({n})',
    'batch.uploadingAll': '上传中 ({done}/{total})…',
    'batch.clearQueue': '清空队列',
    'batch.status.pending': '待识别',
    'batch.status.recognizing': '识别中',
    'batch.status.ready': '就绪',
    'batch.status.uploading': '上传中',
    'batch.status.uploaded': '已上传',
    'batch.status.error': '失败',
    'batch.retry': '重试',
    'batch.remove': '移除',
    'batch.defaultTag': '一键套用分类',
    'batch.tagPlaceholder': '选择分类',
    'batch.captionPlaceholder': '描述（如：无语）',
    'batch.keywordsPlaceholder': '关键词（空格分隔）',
    'batch.concurrencyNote': 'AI 识别并发上限 2，可逐张编辑后再上传',

    'health.title': '图库体检',
    'health.loading': '正在检查图库健康状态…',
    'health.recheck': '重新体检',
    'health.fixSafe': '一键清理噪声与失效记录',
    'health.fixing': '清理中…',
    'health.includeUnindexed': '同时索引未入库图片 ({n})',
    'health.close': '关闭',
    'health.safeReminder': '安全提示：重复文件仅列出供人工核对，一键修复绝不会自动删除任何图片文件。',
    'health.allClean': '该项体检正常，暂无异常。',
    'health.summaryTotal': '共检查 {total} 条索引记录',
    'health.card.exactDuplicates': '精确重复',
    'health.card.captionDuplicates': '描述撞名',
    'health.card.weakCaptions': '弱描述',
    'health.card.boilerplateCount': '模板噪音词',
    'health.card.deadRows': '失效记录',
    'health.card.unindexedFiles': '未入库文件',
    'health.fixDone': '清理完成：裁剪噪声词 {pruned} 处，移除失效记录 {dead} 条，新入库 {indexed} 张',

    'settings.group.source.title': '图库源与识图',
    'settings.group.source.desc': '远程目录镜像、本地扫描目录与视觉识图模型',
    'settings.group.strategy.title': '发图与斗图策略',
    'settings.group.strategy.desc': '控制 AI 的发图渠道、主动频率与提示词',
    'settings.group.bindings.title': '按模型自动绑定图库',
    'settings.group.bindings.desc': '按 Provider 或模型名（支持 * 通配）自动切换图库与可选专属陪伴提示词',
    'settings.group.picker.title': '快捷发图与展示',
    'settings.group.picker.desc': '输入框选图交互、聊天气泡排版与 IM 缩图',
    'settings.group.advanced.title': '网络与高级',
    'settings.group.advanced.desc': '局域网图库访问、界面语言、诊断与 Agent 说明',

    'settings.bindings.hint': '优先级：精确模型 > 通配模型 > 仅 Provider；未命中或绑定库已删除时自动回落全局启用图库',
    'settings.bindings.add': '新增规则',
    'settings.bindings.empty': '暂无绑定规则，当前所有会话均使用全局启用图库。',
    'settings.bindings.packsLabel': '绑定图库',
    'settings.bindings.badgeProvider': 'Provider',
    'settings.bindings.badgeModel': '模型',
    'settings.bindings.modeOverride': '独占覆盖',
    'settings.bindings.modeAppend': '追加合并',
    'settings.bindings.modeOverrideHint': '命中时仅从所选图库抽图（所选库全失效时回落全局）',
    'settings.bindings.modeAppendHint': '命中时将所选图库与全局启用图库合并抽图',
    'settings.bindings.hasPrompt': '含专属提示词',
    'settings.bindings.enable': '启用规则',
    'settings.bindings.disable': '暂停规则',
    'settings.bindings.edit': '编辑',
    'settings.bindings.delete': '删除',
    'settings.bindings.editorNew': '新建绑定规则',
    'settings.bindings.editorEdit': '编辑绑定规则',
    'settings.bindings.modelLabel': 'Provider / 模型（留空 = 任意，模型支持 * 通配）',
    'settings.bindings.providerPlaceholder': 'Provider，如 google / openai',
    'settings.bindings.modelPlaceholder': '模型名，如 gemini-* / *claude*',
    'settings.bindings.modelQuickPick': '快速选择已配置模型…',
    'settings.bindings.onlyProviderPrefix': '仅按 Provider：',
    'settings.bindings.packsPickLabel': '绑定图库（可多选）',
    'settings.bindings.packMissing': '已移除',
    'settings.bindings.modeLabel': '生效模式',
    'settings.bindings.promptLabel': '专属陪伴提示词（可选，留空继承全局）',
    'settings.bindings.promptPlaceholder': '命中该规则时覆写全局陪伴提示词…',
    'settings.bindings.errNoCondition': '请至少填写 Provider 或模型中的一项条件',
    'settings.bindings.errNoPacks': '请至少选择一个图库',

    'settings.embedding.title': '可选语义检索（Embedding · L4）',
    'settings.embedding.note': '默认关闭；关闭或不可用时自动走零依赖 L1–L3 检索，支持 Ollama/vLLM/OpenAI 兼容接口',
    'settings.embedding.on': '已开启',
    'settings.embedding.off': '已关闭',
    'settings.embedding.baseUrl': '接口地址（Base URL）',
    'settings.embedding.baseUrlPlaceholder': '如 https://api.openai.com/v1 或 http://127.0.0.1:11434/v1',
    'settings.embedding.model': '向量模型（Model）',
    'settings.embedding.modelPlaceholder': '如 text-embedding-3-small 或 bge-m3',
    'settings.embedding.apiKey': 'API Key',
    'settings.embedding.apiKeySaved': '已保存密钥，留空保持不变',
    'settings.embedding.apiKeyPlaceholder': '可选（本地 Ollama/vLLM 可留空）',
    'settings.embedding.clearKey': '清除已保存密钥',
    'settings.embedding.save': '保存',
    'settings.embedding.test': '测试连通',
    'settings.embedding.testing': '测试中…',
    'settings.embedding.sync': '生成 / 增量更新向量',
    'settings.embedding.syncing': '同步中…',
    'settings.embedding.saved': '已保存语义检索配置',

    'settings.language.title': '界面语言',
    'settings.language.auto': '跟随系统',
    'settings.language.zh': '中文',
    'settings.language.en': 'English',
    'settings.language.hint': '切换表情包面板与快捷选图器的界面语言；跟随系统时按浏览器语言自动选择',

    'settings.diagnostics.title': '脱敏诊断报告',
    'settings.diagnostics.copy': '复制脱敏诊断报告',
    'settings.diagnostics.copying': '生成中…',
    'settings.diagnostics.view': '查看报告',
    'settings.diagnostics.copied': '已复制脱敏诊断报告到剪贴板',
    'settings.diagnostics.fallbackNotice': '无法自动写入剪贴板，请在弹窗中手动复制脱敏诊断报告',
    'settings.diagnostics.modalTitle': '脱敏诊断报告',
    'settings.diagnostics.hint': '自动脱敏用户路径与密钥，提交 issue 排障时可直接粘贴',

    'dir.title': '选择表情包目录',
    'dir.up': '⬆ 上一级',
    'dir.thisPc': '此电脑',
    'dir.thisPcHint': '此电脑（请选择磁盘）',
    'dir.drives': '磁盘：',
    'dir.empty': '(空目录)',
    'dir.useDir': '使用此目录',

    'footer.like': '觉得好用？',
    'footer.star': '⭐ 去 GitHub 点个 Star',
    'footer.feedback': '💬 反馈建议 / 提 issue',

    'common.cancel': '取消',
    'common.save': '保存',
    'common.saving': '保存中…',
    'common.close': '关闭',
    'common.confirm': '确认',
    'common.copy': '复制',
  },
  en: {
    'tab.library': 'Library',
    'tab.discover': 'Discover',
    'tab.settings': 'Settings',

    'picker.title': 'Memes',
    'picker.searchPlaceholder': 'Search captions / keywords…',
    'picker.clear': 'Clear',
    'picker.filter': 'Filter',
    'picker.filterExpand': 'Show filters (pack / mood)',
    'picker.filterCollapse': 'Hide filters',
    'picker.pack': 'Pack',
    'picker.mood': 'Mood',
    'picker.count': '{n} memes',
    'picker.attached': ' · {n} attached',
    'picker.attachedTitle': 'Attached to composer; keep picking or close and press Enter to send',
    'picker.loading': 'Loading…',
    'picker.emptyLibrary': 'No memes available yet',
    'picker.emptyMatch': 'No matching memes',
    'picker.modeAll': 'All',
    'picker.modeRecent': 'Recent',
    'picker.modePinned': 'Pinned',
    'picker.emptyRecent': 'No recently used memes yet',
    'picker.emptyPinned': 'No pinned memes yet (hover ★ or press P to pin)',
    'picker.pin': 'Pin',
    'picker.unpin': 'Unpin',
    'picker.pinHint': 'Hover ★, Alt+Click, or press P to pin',

    'library.uploadImages': 'Upload Images',
    'library.createPack': 'New Pack',
    'library.importPack': 'Import Pack (ZIP)',
    'library.quickGuide': 'Add stickers: click "Upload Images" for drag-and-drop batch AI tagging, or send an image in chat and ask to save it. Click 😊 to send manually, or tune AI auto-memes in Settings.',
    'library.goSettings': 'Auto-Meme Settings →',
    'library.empty': 'No packs yet',
    'library.export': 'Export',
    'library.submit': 'Submit',
    'library.update': 'Update',
    'library.install': 'Install',
    'library.delete': 'Delete',

    'discover.searchPlaceholder': 'Search packs…',
    'discover.cachedNotice': 'Offline: showing cached catalog; downloads may fail',
    'discover.loading': 'Loading pack catalog…',
    'discover.unavailable': 'Catalog unavailable',
    'discover.unavailableFallback': '(check network or retry)',
    'discover.retry': 'Retry',
    'discover.mirrorGuide': 'You can switch catalog source under Settings → Catalog Source',
    'discover.emptyMatch': 'No matching packs',
    'discover.emptyCatalog': 'Catalog is empty',
    'discover.downloading': 'Downloading…',

    'detail.back': '← Packs',
    'detail.countUnit': '{n} items',
    'detail.searchPlaceholder': 'Search caption / keywords',
    'detail.upload': 'Upload Memes',
    'detail.allTags': 'All Categories',
    'detail.search': 'Search',
    'detail.scan': 'Scan New',
    'detail.scanning': 'Scanning…',
    'detail.health': 'Pack Health',
    'detail.empty': 'No matching memes',
    'detail.edit': 'Edit',
    'detail.delete': 'Delete',
    'detail.editTitle': 'Edit Meme',
    'detail.uploadTitle': 'Upload Meme',
    'detail.uploadBatchTitle': 'Batch Upload ({n} images)',

    'batch.dropHint': 'Drop images here or click to browse (multi-select supported)',
    'batch.dropRelease': 'Release to add images',
    'batch.addMore': 'Add More',
    'batch.recognizeAll': 'Batch AI Recognize',
    'batch.recognizingAll': 'Recognizing ({done}/{total})…',
    'batch.uploadAll': 'Upload All ({n})',
    'batch.uploadingAll': 'Uploading ({done}/{total})…',
    'batch.clearQueue': 'Clear Queue',
    'batch.status.pending': 'Pending',
    'batch.status.recognizing': 'Recognizing',
    'batch.status.ready': 'Ready',
    'batch.status.uploading': 'Uploading',
    'batch.status.uploaded': 'Uploaded',
    'batch.status.error': 'Failed',
    'batch.retry': 'Retry',
    'batch.remove': 'Remove',
    'batch.defaultTag': 'Apply Category to All',
    'batch.tagPlaceholder': 'Select category',
    'batch.captionPlaceholder': 'Caption (e.g. speechless)',
    'batch.keywordsPlaceholder': 'Keywords (space separated)',
    'batch.concurrencyNote': 'AI recognition runs up to 2 at a time; edit any item before upload',

    'health.title': 'Pack Health Audit',
    'health.loading': 'Inspecting pack health…',
    'health.recheck': 'Re-check',
    'health.fixSafe': 'Clean Noise & Dead Rows',
    'health.fixing': 'Fixing…',
    'health.includeUnindexed': 'Also index unindexed files ({n})',
    'health.close': 'Close',
    'health.safeReminder': 'Safe note: duplicate files are listed for manual review only and are never auto-deleted.',
    'health.allClean': 'All clean — no issues in this category.',
    'health.summaryTotal': 'Audited {total} indexed items',
    'health.card.exactDuplicates': 'Exact Dupes',
    'health.card.captionDuplicates': 'Caption Collisions',
    'health.card.weakCaptions': 'Weak Captions',
    'health.card.boilerplateCount': 'Boilerplate Tokens',
    'health.card.deadRows': 'Dead Rows',
    'health.card.unindexedFiles': 'Unindexed Files',
    'health.fixDone': 'Done: pruned {pruned} noisy keywords, removed {dead} dead rows, indexed {indexed} files',

    'settings.group.source.title': 'Sources & Recognition',
    'settings.group.source.desc': 'Catalog mirror, local scan directory, vision model & optional embeddings',
    'settings.group.strategy.title': 'Sending Strategy',
    'settings.group.strategy.desc': 'Control AI delivery mode, frequency, and companion prompt',
    'settings.group.bindings.title': 'Model Pack Bindings',
    'settings.group.bindings.desc': 'Auto-bind sticker packs & optional companion prompt per provider or model (* wildcard)',
    'settings.group.picker.title': 'Quick Picker & Display',
    'settings.group.picker.desc': 'Composer picker behavior, chat layout, and IM resizing',
    'settings.group.advanced.title': 'Network & Advanced',
    'settings.group.advanced.desc': 'LAN access, language, redacted diagnostics, and AGENTS.md',

    'settings.bindings.hint': 'Priority: exact model > wildcard model > provider only; falls back to global packs when unmatched',
    'settings.bindings.add': 'Add Rule',
    'settings.bindings.empty': 'No binding rules yet. All sessions currently use the globally enabled packs.',
    'settings.bindings.packsLabel': 'Packs',
    'settings.bindings.badgeProvider': 'Provider',
    'settings.bindings.badgeModel': 'Model',
    'settings.bindings.modeOverride': 'Override',
    'settings.bindings.modeAppend': 'Append',
    'settings.bindings.modeOverrideHint': 'Use only selected packs on match (falls back to global if none exist)',
    'settings.bindings.modeAppendHint': 'Merge selected packs with globally enabled packs on match',
    'settings.bindings.hasPrompt': 'Custom Prompt',
    'settings.bindings.enable': 'Enable rule',
    'settings.bindings.disable': 'Disable rule',
    'settings.bindings.edit': 'Edit',
    'settings.bindings.delete': 'Delete',
    'settings.bindings.editorNew': 'New Binding Rule',
    'settings.bindings.editorEdit': 'Edit Binding Rule',
    'settings.bindings.modelLabel': 'Provider / Model (blank = any, model supports * wildcard)',
    'settings.bindings.providerPlaceholder': 'Provider, e.g. google / openai',
    'settings.bindings.modelPlaceholder': 'Model, e.g. gemini-* / *claude*',
    'settings.bindings.modelQuickPick': 'Quick-pick configured model…',
    'settings.bindings.onlyProviderPrefix': 'Provider only: ',
    'settings.bindings.packsPickLabel': 'Bound Packs (multi-select)',
    'settings.bindings.packMissing': 'missing',
    'settings.bindings.modeLabel': 'Mode',
    'settings.bindings.promptLabel': 'Custom Companion Prompt (optional, blank inherits global)',
    'settings.bindings.promptPlaceholder': 'Override companion prompt when this rule matches…',
    'settings.bindings.errNoCondition': 'Provide at least one condition: provider or model',
    'settings.bindings.errNoPacks': 'Select at least one pack',

    'settings.embedding.title': 'Optional Semantic Search (Embedding · L4)',
    'settings.embedding.note': 'Off by default; falls back to zero-dep L1–L3 search when off or unavailable. Supports Ollama/vLLM/OpenAI-compatible APIs.',
    'settings.embedding.on': 'Enabled',
    'settings.embedding.off': 'Disabled',
    'settings.embedding.baseUrl': 'Base URL',
    'settings.embedding.baseUrlPlaceholder': 'e.g. https://api.openai.com/v1 or http://127.0.0.1:11434/v1',
    'settings.embedding.model': 'Model',
    'settings.embedding.modelPlaceholder': 'e.g. text-embedding-3-small or bge-m3',
    'settings.embedding.apiKey': 'API Key',
    'settings.embedding.apiKeySaved': 'Key saved; leave blank to keep unchanged',
    'settings.embedding.apiKeyPlaceholder': 'Optional (leave blank for local Ollama/vLLM)',
    'settings.embedding.clearKey': 'Clear saved key',
    'settings.embedding.save': 'Save',
    'settings.embedding.test': 'Test Connection',
    'settings.embedding.testing': 'Testing…',
    'settings.embedding.sync': 'Build / Sync Vectors',
    'settings.embedding.syncing': 'Syncing…',
    'settings.embedding.saved': 'Saved semantic search settings',

    'settings.language.title': 'Language',
    'settings.language.auto': 'System (Auto)',
    'settings.language.zh': '中文',
    'settings.language.en': 'English',
    'settings.language.hint': 'Switch panel and quick picker UI language; Auto follows browser locale',

    'settings.diagnostics.title': 'Redacted Diagnostics',
    'settings.diagnostics.copy': 'Copy Redacted Diagnostics',
    'settings.diagnostics.copying': 'Generating…',
    'settings.diagnostics.view': 'View Report',
    'settings.diagnostics.copied': 'Diagnostics report copied to clipboard',
    'settings.diagnostics.fallbackNotice': 'Clipboard unavailable; please copy the redacted report from the dialog',
    'settings.diagnostics.modalTitle': 'Redacted Diagnostics Report',
    'settings.diagnostics.hint': 'Paths and secrets are redacted automatically for safe issue reporting',

    'dir.title': 'Select Packs Directory',
    'dir.up': '⬆ Up',
    'dir.thisPc': 'This PC',
    'dir.thisPcHint': 'This PC (select a drive)',
    'dir.drives': 'Drives:',
    'dir.empty': '(Empty folder)',
    'dir.useDir': 'Use This Folder',

    'footer.like': 'Enjoying dsh-meme?',
    'footer.star': '⭐ Star on GitHub',
    'footer.feedback': '💬 Feedback / Issue',

    'common.cancel': 'Cancel',
    'common.save': 'Save',
    'common.saving': 'Saving…',
    'common.close': 'Close',
    'common.confirm': 'Confirm',
    'common.copy': 'Copy',
  },
}

export function createTranslator(locale = 'zh') {
  const lang = resolveLocale(locale)
  const dict = MESSAGES[lang] || MESSAGES.zh
  const fallback = MESSAGES.zh
  const t = (key, vars) => {
    const template = key in dict ? dict[key] : (key in fallback ? fallback[key] : String(key))
    if (!vars || typeof vars !== 'object') return template
    return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, name) => (
      name in vars && vars[name] !== undefined && vars[name] !== null ? String(vars[name]) : match
    ))
  }
  t.locale = lang
  return t
}
