/**
 * 旧版表情包插件共存兼容：dsh-expression@0.1.27 / dsh-meme@0.1.52 曾在
 * `system-prompt/assemble` 中 push 不带 `order` 的 section，宿主 0.3.0-rc.x 把
 * section 元数据写进 system/message 后会因 `order: undefined` 拒绝整条事件。
 *
 * 新版 dsh-meme 的 assemble hook 以 prepend 注册在最外层，必须在 `await next()`
 * 之后清洗其它插件留下的 section：修复非有限 order、去掉 undefined 属性、去重，
 * 并用当前设置生成的陪伴段替换旧版的同名段。
 */
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import {
  COMPANION_SECTION_NAME,
  COMPANION_SECTION_ORDER,
  DEFAULT_COMPANION_PROMPT,
  LEGACY_SECTION_FALLBACK_ORDER,
  sanitizeAssembledSections,
} from '../src/server/delivery/prompt-builder.js'

const home = mkdtempSync(join(tmpdir(), 'dsh-meme-prompt-sanitize-'))
process.env.DSH_MEME_HOME = home
process.env.HOME = home
const settingsFile = join(home, '.dsh', 'dsh-expression.json')
mkdirSync(join(home, '.dsh'), { recursive: true })
const setSettings = (patch) => writeFileSync(settingsFile, JSON.stringify(patch || {}))
setSettings({})

const UUID = '0f8fad5b-d9cb-469f-a165-70867728950e'
const makeSession = () => ({
  id: 'session-legacy-section-' + UUID,
  header: { id: 'session-legacy-section-' + UUID, cwd: home },
  snapshotEvents: () => [
    { seq: 1, type: 'turn/start', data: { turn: 0 } },
    { seq: 2, type: 'user/message', data: { source: { kind: 'user', rpcId: UUID }, content: [{ type: 'text', text: '在吗' }] } },
  ],
})

function createHost() {
  const onHandlers = {}
  const webServer = { host: '127.0.0.1', port: 3998, register() {}, tapIndex() {} }
  const ctx = {
    effect(body) { return body() },
    on(name, fn) { (onHandlers[name] ||= []).push(fn) },
    get(name) {
      if (name === 'webServer') return webServer
      if (name === 'dshIm') return Object.freeze({ contractVersion: 1 })
      return undefined
    },
    tools: { register() {} },
    agentDefaultModel: null,
  }
  return { ctx, onHandlers }
}

const host = createHost()
const mod = await import('../index.js')
mod.apply(host.ctx, {})
const assemble = host.onHandlers['system-prompt/assemble']?.[0]
assert.ok(assemble, '应注册 system-prompt/assemble')

/**
 * 宿主 admission 的 appendSection 会新建 `{ name, order: section.order, ... }`；
 * section 缺 order 时这里就出现自有属性 `order: undefined`，JSON.stringify 会丢掉它，
 * 因此无损往返比较会失败。用这个形状模拟真正触发报错的 system/message 数据。
 */
function assertHostSystemMessageSerializable(assembled) {
  const message = {
    role: 'system',
    source: {
      kind: 'system-prompt',
      sections: assembled.sections.map((section) => ({
        name: section.name,
        order: section.order,
        state: 'active',
        contentIndex: 0,
      })),
    },
  }
  assert.deepEqual(JSON.parse(JSON.stringify(message)), message, '宿主写入的 system/message 必须可无损 JSON 往返')
}

/** 模拟 prepend 的外层 hook：next() 内部的旧插件向 sections 追加坏段。 */
async function assembleWithLegacy(legacySections, nextSections = []) {
  return assemble({}, { session: makeSession() }, async () => {
    const assembled = { sections: [...nextSections, ...legacySections], contexts: [], variables: {} }
    return assembled
  })
}

after(() => {
  setSettings({})
  rmSync(home, { recursive: true, force: true })
})

test('sanitizeAssembledSections: 修复非有限 order、去掉 undefined、去重并保留正常段', () => {
  const normal = { name: 'plugin:normal', order: 42, text: 'normal' }
  const input = [
    normal,
    { name: 'plugin:missing-order', text: 'missing' },
    { name: 'plugin:nan-order', order: Number.NaN, text: 'nan' },
    { name: 'plugin:infinity-order', order: Number.POSITIVE_INFINITY, text: 'infinity' },
    { name: 'plugin:string-order', order: '99', text: 'string' },
    { name: 'plugin:explicit-undefined', order: 7, text: 'undef', replacement: undefined, interpolate: undefined },
    { name: 'plugin:dup', order: 1, text: 'first' },
    { name: 'plugin:dup', order: 2, text: 'second' },
    { name: COMPANION_SECTION_NAME, text: '旧版陪伴提示词' },
    null,
    { name: '', order: 1, text: 'empty name' },
    { name: 'plugin:no-text', order: 1 },
  ]
  const snapshot = structuredClone(input)
  const out = sanitizeAssembledSections(input)
  assert.deepEqual(input, snapshot, '不应修改传入数组')
  assert.deepEqual(out.map((s) => s.name), [
    'plugin:normal',
    'plugin:missing-order',
    'plugin:nan-order',
    'plugin:infinity-order',
    'plugin:string-order',
    'plugin:explicit-undefined',
    'plugin:dup',
  ])
  assert.equal(out[0].order, 42)
  for (const idx of [1, 2, 3, 4]) assert.equal(out[idx].order, LEGACY_SECTION_FALLBACK_ORDER)
  assert.equal(LEGACY_SECTION_FALLBACK_ORDER, 10150)
  assert.ok(LEGACY_SECTION_FALLBACK_ORDER > 10100 && LEGACY_SECTION_FALLBACK_ORDER < COMPANION_SECTION_ORDER)
  assert.deepEqual(out.find((s) => s.name === 'plugin:explicit-undefined'), { name: 'plugin:explicit-undefined', order: 7, text: 'undef' })
  assert.deepEqual(out.find((s) => s.name === 'plugin:dup'), { name: 'plugin:dup', order: 2, text: 'second' })
  assert.ok(!out.some((s) => s.name === COMPANION_SECTION_NAME), '旧版同名陪伴段应删除，由当前插件重建')
  assert.deepEqual(JSON.parse(JSON.stringify(out)), out, '清洗后的 sections 必须可无损 JSON 往返')
})

test('sanitizeAssembledSections: 非数组输入安全返回空数组', () => {
  for (const value of [undefined, null, {}, 'x', 1]) assert.deepEqual(sanitizeAssembledSections(value), [])
})

test('共存旧 dsh-expression/dsh-meme：缺 order 的旧陪伴段被当前段替换，整体可无损 JSON 往返', async () => {
  setSettings({ companionPrompt: '当前版本生成的陪伴提示词' })
  const out = await assembleWithLegacy([
    { name: 'other:valid', order: 500, text: '正常第三方段' },
    { name: 'other:no-order', text: '其它同样漏写 order 的旧插件' },
    // dsh-expression@0.1.27 / dsh-meme@0.1.52 的真实形状：{ name, text }，没有 order
    { name: COMPANION_SECTION_NAME, text: '旧版斗图规则' },
    { name: COMPANION_SECTION_NAME, text: '旧版斗图规则 2' },
  ])

  const companions = out.sections.filter((s) => s.name === COMPANION_SECTION_NAME)
  assert.equal(companions.length, 1, '同名陪伴段只能剩下一段，否则宿主会报 duplicate assembled prompt section')
  assert.equal(companions[0].order, COMPANION_SECTION_ORDER)
  assert.equal(companions[0].interpolate, false)
  assert.equal(companions[0].text, '当前版本生成的陪伴提示词', '必须由当前版本设置重建，不能被旧包提示词覆盖')

  const repaired = out.sections.find((s) => s.name === 'other:no-order')
  assert.ok(repaired, '其它旧插件的正常文本应保留')
  assert.equal(repaired.order, LEGACY_SECTION_FALLBACK_ORDER)
  assert.equal(repaired.text, '其它同样漏写 order 的旧插件')
  assert.deepEqual(out.sections.find((s) => s.name === 'other:valid'), { name: 'other:valid', order: 500, text: '正常第三方段' })
  assert.deepEqual(JSON.parse(JSON.stringify(out)), out, '组装结果必须能通过宿主等价的无损 JSON 校验')
  assertHostSystemMessageSerializable(out)
})

test('共存旧包 + promptEnabled=false：旧包的陪伴段也被清掉，不留坏段也不注入新段', async () => {
  setSettings({ promptEnabled: false })
  const out = await assembleWithLegacy([
    { name: 'other:no-order', text: '另一个需要修复的段' },
    { name: COMPANION_SECTION_NAME, text: '旧版仍在偷偷注入的陪伴提示词' },
  ])
  assert.equal(out.sections.some((s) => s.name === COMPANION_SECTION_NAME), false, '关闭陪伴模式后旧包的同名段也不应残留')
  assert.equal(out.sections.find((s) => s.name === 'other:no-order').order, LEGACY_SECTION_FALLBACK_ORDER)
  assert.deepEqual(JSON.parse(JSON.stringify(out)), out)
  assertHostSystemMessageSerializable(out)
})

test('默认设置下仍注入当前陪伴段且整份组装结果无损 JSON 往返', async () => {
  setSettings({})
  const out = await assembleWithLegacy([{ name: COMPANION_SECTION_NAME, text: 'legacy' }], [
    { name: 'other:normal', order: 101, text: '普通段' },
  ])
  const companion = out.sections.find((s) => s.name === COMPANION_SECTION_NAME)
  assert.ok(companion)
  assert.equal(companion.text, DEFAULT_COMPANION_PROMPT)
  assert.equal(companion.order, COMPANION_SECTION_ORDER)
  assert.ok(Array.isArray(out.sections))
  assert.deepEqual(JSON.parse(JSON.stringify(out)), out)
  assertHostSystemMessageSerializable(out)
})
