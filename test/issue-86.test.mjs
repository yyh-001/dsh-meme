/**
 * Issue #86 回归测试：
 * - 所有档位（auto / off / active / always）及 send_meme webMode 指导均明确约束：
 *   `[表情: ...]` 仅在本机 Web 聊天有效，QQ 机器人 / `@zaofan/dsh-qqbot` 等非 Web 渠道严禁在正文输出 `[表情: ...]` 标记；
 * - 只读服务 `dshMeme.resolveCaption` 可将 `[表情: 描述]` 标记或纯描述直接解析为绝对路径，
 *   支持外部出站扩展（如 `@zaofan/dsh-qqbot` 的 `[MEDIA:image|<path>]`）零耦合合流改写。
 */
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, existsSync, rmSync } from 'node:fs'
import { join, isAbsolute } from 'node:path'
import { tmpdir } from 'node:os'
import {
  NON_WEB_MARKER_GUARD,
  buildCompanionPrompt,
  buildHowToSendHint,
} from '../src/server/delivery/prompt-builder.js'

const home = mkdtempSync(join(tmpdir(), 'dsh-meme-issue86-'))
process.env.DSH_MEME_HOME = home
process.env.HOME = home

const mod = await import('../index.js')
const services = new Map()
const ctx = {
  effect(fn) { return fn() },
  on() { return () => {} },
  get(name) { return services.get(name) },
  provide(name, svc) { services.set(name, svc) },
  tools: { register() {} },
  agentDefaultModel: null,
}
mod.apply(ctx, {})
const dshMeme = services.get('dshMeme')

after(() => {
  rmSync(home, { recursive: true, force: true })
})

test('#86 prompt-builder: 所有主动档位(off/auto/active/always)均包含非 Web/QQBot 禁写标记约束', () => {
  assert.match(NON_WEB_MARKER_GUARD, /严禁在回复正文写 \[表情: \.\.\.\] 标记/)
  for (const gear of ['off', 'auto', 'active', 'always']) {
    const prompt = buildCompanionPrompt({ sendMode: 'auto', sendGear: gear })
    assert.match(prompt, /仅在本机 Web 聊天/, gear + ' 档应明确 [表情: ...] 仅限 Web')
    assert.match(prompt, /严禁在回复正文写 \[表情: \.\.\.\] 标记/, gear + ' 档应禁止非 Web/QQBot 输出标记')
    assert.match(prompt, /qqbot_send_file/, gear + ' 档应包含 qqbot 路径说明')
  }
})

test('#86 buildHowToSendHint(webMode): 明确告知 QQ 机器人与 @zaofan/dsh-qqbot 严禁残留 [表情: ...] 标记', () => {
  const hint = buildHowToSendHint({ webMode: true })
  assert.match(hint, /\[表情: \.\.\.\] 标记仅在本机 DSH Web 网页聊天生效/)
  assert.match(hint, /@zaofan\/dsh-qqbot/)
  assert.match(hint, /严禁在回复正文里再写 \[表情: \.\.\.\] 标记/)
  assert.match(hint, /absPath/)
})

test('#86 dshMeme.resolveCaption: 支持解析 [表情: 描述] 标记与纯描述为绝对路径（供出站扩展改写）', () => {
  assert.ok(dshMeme && typeof dshMeme.resolveCaption === 'function')
  // 取内置图库里一张真实图的描述
  const list = dshMeme.search({ query: '摸鱼', limit: 3 })
  assert.ok(list.memes.length > 0)
  const sample = list.memes[0]

  // 1) 完整半角标记
  const byHalf = dshMeme.resolveCaption(`[表情: ${sample.caption}]`)
  assert.equal(byHalf.ok, true)
  assert.ok(isAbsolute(byHalf.path) && existsSync(byHalf.path))
  assert.equal(byHalf.caption, sample.caption)

  // 2) 全角冒号标记
  const byFull = dshMeme.resolveCaption(`[表情：${sample.caption}]`)
  assert.equal(byFull.ok, true)
  assert.equal(byFull.path, byHalf.path)

  // 3) 纯描述文本
  const byPlain = dshMeme.resolveCaption(sample.caption)
  assert.equal(byPlain.ok, true)
  assert.equal(byPlain.path, byHalf.path)

  // 4) 空值 / 不存在的描述安全返回 ok:false
  assert.equal(dshMeme.resolveCaption('').ok, false)
  assert.equal(dshMeme.resolveCaption('[表情: 完全不存在的一段乱码xyz987]').ok, false)
})
