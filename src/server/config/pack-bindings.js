/**
 * 按 Provider / Model 自动绑定图库与专属陪伴提示词的纯函数匹配引擎。
 *
 * 规则结构（持久化在 `dsh-expression.json` 的 `packBindings` 字段）：
 * ```js
 * {
 *   id: string,
 *   enabled: boolean,
 *   provider: string,        // LLM provider id（空串 = 任意）
 *   model: string,           // 模型名，支持精确与 `*` 通配（空串 = 任意）
 *   packIds: string[],       // 绑定的图库 id 列表
 *   mode: 'override' | 'append', // 默认 'override'
 *   companionPrompt: string, // 可选：命中时覆写的专属陪伴提示词
 * }
 * ```
 */

function cleanStr(value, maxLen = 200) {
  return String(value == null ? '' : value).trim().slice(0, maxLen)
}

/** 线性时间 `*` 通配匹配（双指针回溯，无正则 ReDoS 风险）。 */
function globMatch(pattern, text) {
  let pi = 0
  let ti = 0
  let starIdx = -1
  let matchIdx = 0
  while (ti < text.length) {
    if (pi < pattern.length && pattern[pi] === text[ti]) {
      pi++
      ti++
    } else if (pi < pattern.length && pattern[pi] === '*') {
      starIdx = pi++
      matchIdx = ti
    } else if (starIdx !== -1) {
      pi = starIdx + 1
      ti = ++matchIdx
    } else {
      return false
    }
  }
  while (pi < pattern.length && pattern[pi] === '*') pi++
  return pi === pattern.length
}

/**
 * 规范化 `packBindings` 配置数组，确保每条规则结构合法且 id 唯一。
 * 保留 `enabled: false` 等用户暂存规则，匹配阶段再过滤无效项。
 */
export function normalizePackBindings(raw) {
  if (!Array.isArray(raw)) return []
  const seenIds = new Set()
  const out = []
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i]
    if (!item || typeof item !== 'object') continue
    let id = cleanStr(item.id, 80)
    if (!id || seenIds.has(id)) {
      let seq = i + 1
      do {
        id = 'bind_' + seq++
      } while (seenIds.has(id))
    }
    seenIds.add(id)

    const packIds = Array.isArray(item.packIds)
      ? [...new Set(item.packIds.map((p) => cleanStr(p, 120)).filter(Boolean))]
      : []

    out.push({
      id,
      enabled: item.enabled !== false,
      provider: cleanStr(item.provider, 120),
      model: cleanStr(item.model, 160),
      packIds,
      mode: item.mode === 'append' ? 'append' : 'override',
      companionPrompt: String(item.companionPrompt == null ? '' : item.companionPrompt).trim().slice(0, 4000),
    })
  }
  return out
}

/**
 * 判断 `model`（或 `${provider}/${model}`）是否命中模型模式 `pattern`。
 * 大小写不敏感；支持精确匹配和 `*` 通配（如 `gemini-*`、`*claude*`）。
 */
export function matchModelPattern(pattern, model, provider = '') {
  const pat = cleanStr(pattern, 160).toLowerCase()
  if (!pat) return false
  const m = cleanStr(model, 160).toLowerCase()
  const p = cleanStr(provider, 120).toLowerCase()
  const candidates = []
  if (m) candidates.push(m)
  if (p && m) candidates.push(p + '/' + m)
  if (candidates.length === 0) return false

  if (!pat.includes('*')) {
    return candidates.includes(pat)
  }
  return candidates.some((cand) => globMatch(pat, cand))
}

/**
 * 计算规则的优先级键（按数组字典序降序比较，同分按列表下标升序）。
 *
 * 优先级顺序：
 * 1. 精确 model（无 `*`，含 provider 优于不含 provider）
 * 2. 通配 model（按非通配字面字符数降序，再看是否含 provider）
 * 3. 仅 provider
 */
function priorityKeyOf(rule) {
  const hasProvider = rule.provider.length > 0
  const hasModel = rule.model.length > 0
  const isExactModel = hasModel && !rule.model.includes('*')
  const literalChars = hasModel ? rule.model.replace(/\*/g, '').length : 0

  if (isExactModel) {
    return [4, hasProvider ? 1 : 0, literalChars]
  }
  if (hasModel) {
    return [3, literalChars, hasProvider ? 1 : 0]
  }
  if (hasProvider) {
    return [2, 0, 0]
  }
  return [0, 0, 0]
}

function comparePriorityKeys(a, b) {
  const len = Math.max(a.length, b.length)
  for (let i = 0; i < len; i++) {
    const diff = (b[i] || 0) - (a[i] || 0)
    if (diff !== 0) return diff
  }
  return 0
}

/**
 * 解析当前会话路由命中的图库绑定规则、最终可用图库列表与专属陪伴提示词。
 *
 * @param {Array<object>} bindings
 * @param {{provider?: string, model?: string}} [routeContext]
 * @param {string[]} [globalEnabledPackIds]
 * @param {string[] | null} [availablePackIds]
 * @returns {{ matchedRule: object | null, enabledPackIds: string[], companionPrompt: string }}
 */
export function resolvePackBinding(
  bindings,
  routeContext = {},
  globalEnabledPackIds = [],
  availablePackIds = null,
) {
  const rules = normalizePackBindings(bindings)
  const availableSet = Array.isArray(availablePackIds)
    ? new Set(availablePackIds.map((id) => String(id || '').trim()).filter(Boolean))
    : null
  const filterAvailable = (ids) => {
    const uniq = [...new Set((Array.isArray(ids) ? ids : []).map((id) => String(id || '').trim()).filter(Boolean))]
    return availableSet ? uniq.filter((id) => availableSet.has(id)) : uniq
  }

  const globalList = filterAvailable(globalEnabledPackIds)
  const routeProvider = cleanStr(routeContext && routeContext.provider, 120)
  const routeModel = cleanStr(routeContext && routeContext.model, 160)

  const candidates = []
  for (let index = 0; index < rules.length; index++) {
    const rule = rules[index]
    if (!rule.enabled) continue
    if (rule.packIds.length === 0) continue
    if (!rule.provider && !rule.model) continue

    if (rule.provider && (!routeProvider || rule.provider.toLowerCase() !== routeProvider.toLowerCase())) {
      continue
    }
    if (rule.model && !matchModelPattern(rule.model, routeModel, routeProvider)) {
      continue
    }

    candidates.push({ rule, index, key: priorityKeyOf(rule) })
  }

  if (candidates.length === 0) {
    return {
      matchedRule: null,
      enabledPackIds: globalList,
      companionPrompt: '',
    }
  }

  candidates.sort((a, b) => comparePriorityKeys(a.key, b.key) || (a.index - b.index))
  const matchedRule = candidates[0].rule
  const validRulePacks = filterAvailable(matchedRule.packIds)

  let enabledPackIds
  if (matchedRule.mode === 'append') {
    enabledPackIds = [...new Set([...globalList, ...validRulePacks])]
  } else {
    enabledPackIds = validRulePacks.length > 0 ? validRulePacks : globalList
  }

  return {
    matchedRule,
    enabledPackIds,
    companionPrompt: matchedRule.companionPrompt || '',
  }
}
