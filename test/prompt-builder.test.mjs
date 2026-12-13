/**
 * 投递渠道探测器（channel.js）、统一提示词构建器（prompt-builder.js）与工具注册器（tools/register.js）测试。
 */
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import {
  IM_CHANNEL_PREFIXES,
  IM_CHANNEL_LABELS,
  DEFAULT_IM_DELIVERY,
  imDeliveryToolOf,
  imChannelOfSession,
  shouldResizeForQq,
  createChannelDetector,
} from '../src/server/delivery/channel.js'
import {
  COMPANION_SECTION_NAME,
  COMPANION_SECTION_ORDER,
  DEFAULT_COMPANION_PROMPT,
  buildCompanionPrompt,
  buildCompanionSection,
  buildHowToSendHint,
} from '../src/server/delivery/prompt-builder.js'
import { registerToolWhenReady } from '../src/server/tools/register.js'

const home = mkdtempSync(join(tmpdir(), 'dsh-meme-prompt-builder-'))
const UUID = '0f8fad5b-d9cb-469f-a165-70867728950e'
const QQ_SESSION_ID = '22109686-120f-9f40-d05e-4efce7f6c7df'

const makeSession = (rpcId, id = 'session-test-1') => ({
  id,
  header: { id, cwd: home },
  snapshotEvents: () => [
    { seq: 1, type: 'turn/start', data: { turn: 0 } },
    {
      seq: 2,
      type: 'user/message',
      data: {
        source: rpcId ? { kind: 'user', rpcId } : { kind: 'user' },
        content: [{ type: 'text', text: '在吗' }],
      },
    },
  ],
})

after(() => {
  rmSync(home, { recursive: true, force: true })
})

// ---- 1. shouldResizeForQq (B7 修复) & 渠道纯函数 ----

test('shouldResizeForQq:覆盖 qq 与 onebot(修复 B7),跳过微信/飞书/Remote,保留 web 与 direct', () => {
  assert.equal(shouldResizeForQq('im', 'qq'), true, 'dsh-im QQ 应缩图')
  assert.equal(shouldResizeForQq('im', 'onebot'), true, 'OneBot 同样是 QQ 应缩图(B7)')
  assert.equal(shouldResizeForQq('im', 'weixin'), false, '微信保持原图')
  assert.equal(shouldResizeForQq('im', 'feishu'), false, '飞书保持原图')
  assert.equal(shouldResizeForQq('im', ''), false, 'Remote 渲染(channel 为空)保持原图')
  assert.equal(shouldResizeForQq('im', null), false)
  assert.equal(shouldResizeForQq('web', ''), true, 'Web absPath(qqbot_send_file) 应缩图')
  assert.equal(shouldResizeForQq('direct', ''), true, 'companionQq 直发应缩图')
})

test('imChannelOfSession & imDeliveryToolOf:兼容 dsh-im 前缀、steer、legacy id、fork 边界与 OneBot 覆盖', () => {
  assert.ok(IM_CHANNEL_PREFIXES.includes('weixin'))
  assert.equal(IM_CHANNEL_LABELS.onebot, 'QQ(OneBot)')
  assert.deepEqual(imDeliveryToolOf('weixin'), DEFAULT_IM_DELIVERY)
  assert.deepEqual(imDeliveryToolOf('onebot'), { name: 'qq_send_image', param: 'file' })
  assert.deepEqual(
    imDeliveryToolOf('onebot', { name: 'qqbot_send_file', param: 'file_path' }),
    { name: 'qqbot_send_file', param: 'file_path' },
  )

  assert.equal(imChannelOfSession(makeSession('weixin-' + UUID)), 'weixin')
  assert.equal(imChannelOfSession(makeSession('qq-steer-' + UUID)), 'qq')
  assert.equal(imChannelOfSession(makeSession(UUID)), null)
  assert.equal(imChannelOfSession({ id: 'feishu-' + UUID, snapshotEvents: () => [] }), 'feishu')

  // fork 会话不继承父会话渠道
  assert.equal(imChannelOfSession({
    id: 'fork-1',
    header: { parentSession: 'parent-1' },
    snapshotEvents: () => [
      { seq: 1, type: 'user/message', data: { source: { kind: 'user', rpcId: 'qq-' + UUID } } },
    ],
  }), null)
})

// ---- 2. createChannelDetector ----

test('createChannelDetector:整合 dshIm / OneBot 账本 / dshRemote / toolImageOf', async () => {
  const qqHome = join(home, 'qq-home')
  mkdirSync(qqHome, { recursive: true })
  const stateFile = join(qqHome, 'session-state.json')
  writeFileSync(stateFile, JSON.stringify({
    sessions: { 'qq:10001:group:20002@iso': QQ_SESSION_ID },
  }))

  const pngFile = join(home, 'sample.png')
  const bmpFile = join(home, 'sample.bmp')
  const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 9])
  writeFileSync(pngFile, pngBytes)
  writeFileSync(bmpFile, Buffer.from('BM00'))

  let peers = []
  let savedPayload = null
  let shouldFailSave = false
  let hasDshIm = true

  const ctx = {
    get(name) {
      if (name === 'dshIm') return hasDshIm ? Object.freeze({ contractVersion: 1 }) : undefined
      if (name === 'dshHomePath') return (sub) => join(home, sub === 'dsh-qq' ? 'qq-home' : sub)
      if (name === 'dshRemote') {
        return {
          listConnectedClients() { throw new Error('not supported') },
          listClients: () => ({ clients: peers }),
        }
      }
      if (name === 'attachments') {
        return {
          async saveImage(payload) {
            savedPayload = payload
            if (shouldFailSave) throw new Error('limit reached')
            return { attachmentId: 'att-99', mediaType: payload.mediaType, bytes: payload.data.length, width: 64, height: 64 }
          },
        }
      }
      return undefined
    },
  }

  const detector = createChannelDetector(ctx, {
    onebotToolName: 'qqbot_send_file',
    onebotFileParam: 'file_path',
  })

  // IM 识别与优先级
  assert.equal(detector.hasImDelivery(), true)
  assert.equal(detector.imChannelOf(makeSession('weixin-' + UUID, QQ_SESSION_ID)), 'weixin', 'dsh-im 优先于 OneBot 账本')
  assert.equal(detector.imChannelOf(makeSession('', QQ_SESSION_ID)), 'onebot', 'OneBot 账本命中')
  assert.equal(detector.imChannelOf(makeSession(UUID, QQ_SESSION_ID)), 'onebot', 'Web 发给 QQ 会话仍算 OneBot')
  assert.equal(detector.imChannelOf(makeSession(UUID, 'other-web-session')), null)
  assert.deepEqual(detector.deliveryOf('onebot'), { name: 'qqbot_send_file', param: 'file_path' })
  assert.deepEqual(detector.deliveryOf('weixin'), DEFAULT_IM_DELIVERY)

  // 无 dshIm 时 dsh-im 前缀不误报
  hasDshIm = false
  assert.equal(detector.imChannelOf(makeSession('weixin-' + UUID, 'other')), null)

  // Remote 对端动态探测
  assert.equal(detector.remotePeerCount(), 0)
  assert.equal(detector.remoteRenderLikely(), false)
  peers = [{ id: 'phone-a' }, { id: 'phone-b' }]
  assert.equal(detector.remotePeerCount(), 2)
  assert.equal(detector.remoteRenderLikely(), true)

  // toolImageOf 成功（省略 undefined name）与降级
  const ref = await detector.toolImageOf(pngFile)
  assert.deepEqual(ref, { attachmentId: 'att-99', mediaType: 'image/png', bytes: pngBytes.length, width: 64, height: 64 })
  assert.equal('name' in ref, false)
  assert.deepEqual(savedPayload.data, pngBytes)
  assert.equal(savedPayload.name, 'sample.png')

  assert.equal(await detector.toolImageOf(bmpFile), null, '不支持的扩展名返回 null')
  shouldFailSave = true
  assert.equal(await detector.toolImageOf(pngFile), null, 'saveImage 异常返回 null')

  // remoteImage=on/off 与 onebotDelivery=off 覆盖
  const forced = createChannelDetector(ctx, { remoteImage: 'off', onebotDelivery: 'off' })
  assert.equal(forced.remoteRenderLikely(), false)
  assert.equal(forced.onebotSessionOf(makeSession('', QQ_SESSION_ID)), false)
  const forcedOn = createChannelDetector({ get: () => undefined }, { remoteImage: 'on' })
  assert.equal(forcedOn.remoteRenderLikely(), true)
})

// ---- 3. buildCompanionPrompt & buildCompanionSection & buildHowToSendHint ----

test('buildCompanionSection:含必填 order=10200 且无损 JSON 往返,关闭时返回 null(issue #78)', () => {
  assert.equal(COMPANION_SECTION_NAME, 'dsh-expression:companion')
  assert.equal(COMPANION_SECTION_ORDER, 10200)
  assert.equal(buildCompanionSection({ promptEnabled: false }), null)

  const sec = buildCompanionSection({ sendMode: 'auto', sendGear: 'auto', channel: null })
  assert.equal(sec.name, COMPANION_SECTION_NAME)
  assert.equal(sec.order, 10200)
  assert.equal(sec.interpolate, false)
  assert.equal(sec.text, DEFAULT_COMPANION_PROMPT)
  assert.deepEqual(JSON.parse(JSON.stringify(sec)), sec)
})

test('buildCompanionPrompt:覆盖 Web / IM / OneBot / Remote × auto/text/image × 四档 × 自定义提示词', () => {
  // Web 4 档
  assert.match(buildCompanionPrompt({ sendGear: 'auto' }), /氛围合适就主动发一张表情包/)
  assert.match(buildCompanionPrompt({ sendGear: 'off' }), /不主动发表情包/)
  assert.match(buildCompanionPrompt({ sendGear: 'active' }), /活跃模式,发图比平时更频繁/)
  assert.match(buildCompanionPrompt({ sendGear: 'always' }), /每轮都必须主动发一张表情包/)

  // IM & OneBot
  const wx = buildCompanionPrompt({ channel: 'weixin' })
  assert.match(wx, /dsh_im_return_file\(path=\.\.\.\)/)
  assert.match(wx, /微信/)
  const ob = buildCompanionPrompt({
    channel: 'onebot',
    deliveryOf: (ch) => imDeliveryToolOf(ch, { name: 'qq_send_image', param: 'file' }),
  })
  assert.match(ob, /qq_send_image\(file=\.\.\.\)/)
  assert.match(ob, /QQ\(OneBot\)/)

  // 纯文字模式压掉发图与档位
  const txt = buildCompanionPrompt({ sendMode: 'text', sendGear: 'always', channel: 'weixin', remoteRender: true })
  assert.match(txt, /纯文字/)
  assert.match(txt, /不要发图片/)
  assert.doesNotMatch(txt, /dsh_im_return_file/)
  assert.doesNotMatch(txt, /send_meme\(action="send"/)

  // 图片模式（Web / IM / Remote）
  const imgWeb = buildCompanionPrompt({ sendMode: 'image', sendGear: 'off' })
  assert.match(imgWeb, /真的发出去/)
  assert.doesNotMatch(imgWeb, /不主动发表情包/)
  const imgRemote = buildCompanionPrompt({ sendMode: 'image', remoteRender: true })
  assert.match(imgRemote, /send_meme\(action="send", path=…\)/)
  assert.match(imgRemote, /不要用 \[表情: …\] 标记/)

  // Remote 四档
  for (const [gear, re] of [
    ['auto', /氛围合适就主动发一张表情包/],
    ['off', /不主动发表情包/],
    ['active', /活跃模式/],
    ['always', /每轮都必须主动发一张表情包/],
  ]) {
    const p = buildCompanionPrompt({ sendMode: 'auto', sendGear: gear, remoteRender: true })
    assert.match(p, re)
    assert.match(p, /send_meme\(action="send", path=…\)/)
    assert.doesNotMatch(p, /原样写进回复/)
  }

  // 自定义提示词保留原文并按模式追加规则
  const customIm = buildCompanionPrompt({ customPrompt: '自定义规则。', channel: 'telegram', sendGear: 'active' })
  assert.match(customIm, /^自定义规则。/)
  assert.match(customIm, /dsh_im_return_file/)
  assert.match(customIm, /Telegram/)
  assert.match(customIm, /主动发图档位:活跃/)

  const customRemote = buildCompanionPrompt({ customPrompt: '自定义远程。', remoteRender: true, sendMode: 'image' })
  assert.match(customRemote, /^自定义远程。/)
  assert.match(customRemote, /当前回复由远程客户端/)
  assert.match(customRemote, /不要用 \[表情: …\] 标记/)
})

test('buildHowToSendHint:与工具结果文案逐一对齐', () => {
  assert.match(buildHowToSendHint({ textMode: true }), /纯文字/)
  assert.match(
    buildHowToSendHint({ remoteMode: true, chanceBlocked: true }),
    /主动发图档位为「关闭」.*只在用户明确要图时,把挑中的那一行 path 原样传给 send_meme\(action="send", path=\.\.\.\)/,
  )
  assert.match(
    buildHowToSendHint({ imMode: true, imLabel: 'QQ(OneBot)', delivery: { name: 'qq_send_image', param: 'file' } }),
    /qq_send_image\(file=\.\.\.\)——它会作为 QQ\(OneBot\) 原生图片消息发出;不用等用户要求,现在就能主动发/,
  )
  assert.match(
    buildHowToSendHint({ webMode: true, imageMode: true }),
    /当前发送方式是「图片」.*把下面某一行的 \[表情: \.\.\.\] 整段原样写进回复.*qqbot_send_file/,
  )
  assert.equal(buildHowToSendHint({}), '用 send + path 发出。')
})

// ---- 4. registerToolWhenReady ----

test('registerToolWhenReady:支持 inject 回调、退避重试、duplicate 幂等与卸载清理', async () => {
  const injected = []
  let regCount = 0
  registerToolWhenReady(
    { inject(deps, cb) { injected.push({ deps, cb }) }, logger: { error() {} } },
    'send_meme',
    () => { regCount++ },
  )
  assert.equal(regCount, 0)
  assert.deepEqual(injected[0].deps, ['tools'])
  injected[0].cb()
  assert.equal(regCount, 1)

  // 退避重试 + 卸载清理
  let tries = 0
  let dispose = null
  registerToolWhenReady(
    {
      effect(body) { dispose = body(); return dispose },
      logger: { error() {} },
    },
    'learn_meme',
    () => {
      tries++
      if (tries < 2) throw new Error('not ready')
    },
    { retryBaseMs: 10, retryMax: 3 },
  )
  assert.equal(tries, 1)
  await new Promise((r) => setTimeout(r, 40))
  assert.equal(tries, 2)
  assert.equal(typeof dispose, 'function')
  dispose()

  // duplicate 视为已注册不重试
  let dupCalls = 0
  const errors = []
  registerToolWhenReady(
    { logger: { error: (m) => errors.push(m) } },
    'send_meme',
    () => { dupCalls++; throw new Error('duplicate tool') },
    { retryBaseMs: 5 },
  )
  await new Promise((r) => setTimeout(r, 25))
  assert.equal(dupCalls, 1)
  assert.equal(errors.length, 0)
})
