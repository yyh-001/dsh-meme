/**
 * 图库维护工具（issue #53 / B8 修复）：`meme_list` 与 `meme_update`。
 *
 * - 与 `webServer` 解耦，无头 / 纯 QQ 环境下同样可注册；
 * - 读取改走 `PackRegistry` 内存快照（0 次冗余 SQLite open）；
 * - `meme_update` 写入后立即 `registry.invalidate(pack.id)` 与按需刷新 `activeStore`。
 */
import { defineTool } from '@deepseek-ai/dsh-tools'
import { resolve, sep } from 'node:path'
import { fineTagsFor } from '../search/mood.js'
import { openIndexWriter } from '../storage/sqlite-store.js'
import { registerToolWhenReady } from './register.js'

const VALID_TAG_RE = /^[a-z0-9_-]+$/

/**
 * 将 `meme_list`/`send_meme` 中的 path（磁盘绝对路径、`<packId>/<rel>` 或激活库相对路径）
 * 定位为 `{ pack, rel }`。
 */
export function locateMemePath(input, packs, activePackId) {
  const raw = String(input || '').trim()
  if (!raw) return null
  const list = Array.isArray(packs) ? packs : []
  const abs = resolve(raw)
  for (const p of list) {
    const root = resolve(p.path)
    if (abs === root || abs.startsWith(root + sep)) {
      return { pack: p, rel: abs.slice(root.length + 1).replace(/\\/g, '/') }
    }
  }
  const slash = raw.indexOf('/')
  const first = slash > 0 ? raw.slice(0, slash) : ''
  if (first) {
    const hit = list.find((p) => p.id === first)
    if (hit) return { pack: hit, rel: raw.slice(slash + 1) }
  }
  const active = list.find((p) => p.id === activePackId)
  return active ? { pack: active, rel: raw } : null
}

/**
 * 注册 `meme_list` 与 `meme_update` 维护工具（不依赖 `webServer`）。
 */
export function registerMaintainTools(ctx, {
  registry,
  activeStore,
  listAllPacks,
  enabledIds,
  activePackId,
  resolveAgentRouteContext,
}) {
  registerToolWhenReady(ctx, 'meme_list', () => ctx.tools.register(defineTool({
    name: 'meme_list',
    description: '列出图库里的表情包清单(只读,维护用):按关键词/分类/图库筛选,每张带 所属图库、分类、描述、关键词、path。path 是磁盘绝对路径,可直接交给 read_image 等通用文件工具;`/dsh-memes/...` 是插件的 HTTP 路由,不是文件路径。找重复图、核对错分类、整理描述时用;发给用户看图请用 send_meme。改元数据用 meme_update。',
    parameters: {
      q: { type: 'string', description: '关键词(可选,空格分隔多个全命中):按 描述/关键词/文件名 子串筛' },
      tag: { type: 'string', description: '分类(可选,如 happy)' },
      packId: { type: 'string', description: '只看某个图库(可选,图库 id;不填 = 所有启用中的图库)' },
      limit: { type: 'number', description: '最多返回几张(默认 20,最大 100;清单长就分批看)' },
    },
    output: {
      schema: { type: 'json' },
      render: (_args, value) => [{ type: 'text', text: value.message }],
    },
    execute(args, exec) {
      const q = typeof args.q === 'string' ? args.q.trim().toLowerCase() : ''
      const tag = typeof args.tag === 'string' ? args.tag.trim().toLowerCase() : ''
      const packId = typeof args.packId === 'string' ? args.packId.trim() : ''
      const limit = Math.max(1, Math.min(100, Math.floor(Number(args.limit) || 20)))

      const allPacks = listAllPacks()
      const routeBinding = !packId && typeof resolveAgentRouteContext === 'function'
        ? resolveAgentRouteContext(exec)
        : null
      const effectiveEnabled = routeBinding && routeBinding.matchedRule
        ? routeBinding.enabledPackIds
        : enabledIds()
      const enabledSet = packId ? null : new Set(effectiveEnabled)
      const packs = allPacks.filter((p) => (packId ? p.id === packId : enabledSet.has(p.id)))
      if (packId && packs.length === 0) return { ok: false, message: '图库不存在: ' + packId }

      const fine = tag ? fineTagsFor(tag) : null
      const qTokens = q ? q.split(/\s+/).filter(Boolean) : []
      const matched = []
      let total = 0

      for (const p of packs) {
        const snap = registry.getSnapshot(p.path, { id: p.id, source: p.source, includeSize: false })
        if (!snap) continue
        for (const m of snap.rows) {
          if (fine && !fine.includes(String(m.tag || '').toLowerCase())) continue
          total++
          if (qTokens.length === 0) {
            matched.push({ pack: p, m })
            continue
          }
          const hay = ((m.caption || '') + ' ' + (m.keywords || '') + ' ' + (m.file_name || '')).toLowerCase()
          if (qTokens.every((t) => hay.includes(t))) matched.push({ pack: p, m })
        }
      }

      const rows = matched.slice(0, limit).map(({ pack: p, m }) => ({
        library: p.name + '(' + p.id + ')',
        tag: m.tag,
        caption: m.caption || m.file_name,
        keywords: m.keywords || '',
        path: resolve(p.path, m.path),
      }))
      const lines = rows.map((r, i) => (i + 1) + '. [' + r.tag + '] ' + r.caption + ' | 库=' + r.library + ' | path=' + r.path)
      return {
        ok: true,
        total,
        shown: rows.length,
        rows,
        message: (packId ? '图库 ' + packId : '启用中的图库') + ' 共 ' + total + ' 张' +
          (q || tag ? ',筛中 ' + matched.length : '') +
          (matched.length > rows.length ? ',本次列出前 ' + rows.length + ' 张(要全量就加 limit 或换更细的筛)' : '') +
          '。改描述/分类用 meme_update。\n' + (lines.length ? lines.join('\n') : '(没有匹配的图)'),
      }
    },
  })))

  registerToolWhenReady(ctx, 'meme_update', () => ctx.tools.register(defineTool({
    name: 'meme_update',
    description: '修改图库里一张表情包的元数据:分类/描述/关键词任选,至少给一项。只改索引不改图片文件。path 用 meme_list 或 send_meme 候选里的原样。',
    parameters: {
      path: { type: 'string', description: '要改的那张图的 path(meme_list/send_meme 候选里的原样)' },
      tag: { type: 'string', description: '新分类(可选,小写字母/数字/-/_)' },
      caption: { type: 'string', description: '新描述(可选,一句话中文)' },
      keywords: { type: 'string', description: '新关键词(可选,空格分隔)' },
    },
    output: {
      schema: { type: 'json' },
      render: (_args, value) => [{ type: 'text', text: value.message }],
    },
    execute(args) {
      const path = String(args.path || '').trim()
      const tag = args.tag != null ? String(args.tag).trim().toLowerCase() : null
      const caption = args.caption != null ? String(args.caption).trim().slice(0, 200) : null
      const keywords = args.keywords != null ? String(args.keywords).trim().slice(0, 200) : null
      if (!path) return { ok: false, message: '缺少 path——先用 meme_list 找到那张图' }
      if (tag == null && caption == null && keywords == null) {
        return { ok: false, message: '至少给一项要改的字段(tag/caption/keywords)' }
      }
      if (tag != null && !VALID_TAG_RE.test(tag)) {
        return { ok: false, message: 'tag 只能是小写字母/数字/-/_' }
      }

      const located = locateMemePath(path, listAllPacks(), activePackId())
      if (!located) return { ok: false, message: '找不到这张图: ' + path + '(path 用 meme_list/send_meme 候选里的原样)' }

      const snap = registry.getSnapshot(located.pack.path, { id: located.pack.id, source: located.pack.source, includeSize: false })
      const row = snap && snap.byPath.get(located.rel)
      if (!row) return { ok: false, message: '索引里没有这张图: ' + path }

      const nextTag = tag ?? row.tag
      const nextCaption = caption ?? (row.caption || '')
      const nextKeywords = keywords ?? (row.keywords || '')
      const w = openIndexWriter(located.pack.path)
      try {
        w.prepare('UPDATE memes SET tag = ?, caption = ?, keywords = ? WHERE path = ?')
          .run(nextTag, nextCaption, nextKeywords, located.rel)
      } finally {
        try { w.close() } catch { /* 已关闭 */ }
      }

      registry.invalidate(located.pack.id)
      if (resolve(located.pack.path) === resolve(activeStore.root) && typeof activeStore.refresh === 'function') {
        activeStore.refresh()
      }
      return {
        ok: true,
        path,
        tag: nextTag,
        caption: nextCaption,
        keywords: nextKeywords,
        message: '已更新: [' + nextTag + '] ' + nextCaption + (nextKeywords ? '(关键词: ' + nextKeywords + ')' : ''),
      }
    },
  })))
}
