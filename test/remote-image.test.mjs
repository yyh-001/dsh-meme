/**
 * Remote 客户端(ds-harness-remote)工具出图能力测试。
 *
 * 背景:本机 Web 页面靠 client.js 把 [表情: 描述] 替换成 <img>;Remote 客户端(手机/另一台
 * 机器经 ds-harness-remote 连进来)没有这套前端装饰器,方括号标记只会变成裸文字。
 * 当检测到已连接的 Remote 对端(或配置 remoteImage="on")时,send_meme 改成两步:
 *   1. search 返回带 path 的候选,指导模型调 send_meme(action="send", path=...)
 *   2. send 经 toolImageOf 调用宿主 attachments.saveImage,把附件引用放进 tool/result
 *      的 image 块中随工具结果送到对话里。
 *
 * 本测试覆盖:
 * - remoteImage 配置模式(auto / on / off,含大小写与空白)
 * - remotePeerCount 兼容的 dshRemote 服务形态(listConnectedClients / connectedClients /
 *   listClients,返回数组或 { clients },以及异常回退)
 * - toolImageOf 成功(5 种图片扩展名与 mediaType / bytes / name 规范化)与降级(缺服务 /
 *   缺方法 / saveImage 抛错 / 不支持扩展名 / 文件缺失)
 * - send_meme(action="send") 与 output.render 的 image 块渲染及参数/路径校验
 * - 与 IM(dsh-im)、sendMode(text / image)、sendGear(off / auto / active / always)的协同
 * - system-prompt/assemble 的远程规则注入(默认提示词、4 档位、image/text 模式、自定义提示词、开关)
 */
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync, unlinkSync } from 'node:fs'
import { join, dirname, basename } from 'node:path'
import { tmpdir } from 'node:os'

const home = mkdtempSync(join(tmpdir(), 'dsh-meme-remote-img-'))
process.env.DSH_MEME_HOME = home
process.env.HOME = home
process.env.DSH_HOME = join(home, '.dsh')

const settingsFile = join(home, '.dsh', 'dsh-expression.json')
mkdirSync(join(home, '.dsh'), { recursive: true })
const setSettings = (patch) => writeFileSync(settingsFile, JSON.stringify(patch || {}))

const mod = await import('../index.js')
const {
  registerSendMemeTool,
  ensurePackAt,
  openIndexWriter,
  MemesStore,
} = await import('../memes.js')

const UUID = '0f8fad5b-d9cb-469f-a165-70867728950e'
const SESSION_ID = 'session-remote-image-test'

function makeSession(rpcId = UUID) {
  return {
    id: SESSION_ID,
    header: { id: SESSION_ID, cwd: home },
    snapshotEvents: () => [
      { seq: 1, type: 'turn/start', data: { turn: 0 } },
      { seq: 2, type: 'user/message', data: { source: { kind: 'user', rpcId }, content: [{ type: 'text', text: '发个表情包' }] } },
    ],
  }
}

const webSession = () => makeSession(UUID)
const imSession = (ch = 'weixin') => makeSession(ch + '-' + UUID)
const execWith = (session = webSession()) => ({ agent: { session } })

/** 造一个可控的宿主 ctx,可注入 dshRemote / attachments / dshIm 与 config */
function createHost({ config = {}, dshRemote, attachments, im = false } = {}) {
  const tools = []
  const onHandlers = {}
  const webServer = {
    host: '127.0.0.1',
    port: 3999,
    register() { return () => {} },
    tapIndex() { return () => {} },
  }
  const ctx = {
    effect(body) { return body() },
    on(name, fn) { (onHandlers[name] ||= []).push(fn) },
    get(name) {
      if (name === 'webServer') return webServer
      if (name === 'dshRemote') return typeof dshRemote === 'function' ? dshRemote() : dshRemote
      if (name === 'attachments') return typeof attachments === 'function' ? attachments() : attachments
      if (name === 'dshIm') return im ? Object.freeze({ contractVersion: 1 }) : undefined
      return undefined
    },
    tools: { register(tool) { tools.push(tool) } },
    agentDefaultModel: null,
  }
  mod.apply(ctx, config)
  const sendMeme = tools.find((t) => t.name === 'send_meme')
  const assemble = onHandlers['system-prompt/assemble']?.[0]
  assert.ok(sendMeme, '应注册 send_meme 工具')
  assert.ok(assemble, '应注册 system-prompt/assemble')
  const promptOf = async (session = webSession()) => {
    const out = await assemble({}, execWith(session), async () => ({ sections: [] }))
    return out
  }
  return { ctx, tools, sendMeme, assemble, promptOf }
}

/** 构造一个带多种扩展名图片的临时图库(含 .png/.jpg/.jpeg/.webp/.gif/.bmp 及缺失文件) */
const customPackDir = join(home, '.dsh', 'meme-packs', 'ext-pack')
ensurePackAt(customPackDir, { id: 'ext-pack', name: '扩展名测试包' })
const SAMPLE_FILES = [
  { rel: 'memes/happy/a.png', tag: 'happy', caption: '测试PNG', bytes: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]), mime: 'image/png' },
  { rel: 'memes/happy/b.jpg', tag: 'happy', caption: '测试JPG', bytes: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 2]), mime: 'image/jpeg' },
  { rel: 'memes/happy/c.JPEG', tag: 'happy', caption: '测试大写JPEG', bytes: Buffer.from([0xff, 0xd8, 0xff, 0xe1, 3]), mime: 'image/jpeg' },
  { rel: 'memes/happy/d.webp', tag: 'happy', caption: '测试WEBP', bytes: Buffer.from('RIFF\x00\x00\x00\x00WEBP'), mime: 'image/webp' },
  { rel: 'memes/happy/e.gif', tag: 'happy', caption: '测试GIF', bytes: Buffer.from('GIF89a\x01\x00\x01\x00'), mime: 'image/gif' },
  { rel: 'memes/happy/f.bmp', tag: 'happy', caption: '不支持的BMP', bytes: Buffer.from('BM\x00\x00'), mime: null },
  { rel: 'memes/happy/gone.png', tag: 'happy', caption: '磁盘已删的图', bytes: Buffer.from([0x89, 0x50, 0x4e, 0x47]), mime: 'image/png' },
  { rel: 'memes/happy/unreadable.png', tag: 'happy', caption: '读盘失败目录', dir: true, mime: 'image/png' },
]
{
  const w = openIndexWriter(customPackDir)
  try {
    const stmt = w.prepare('INSERT INTO memes (path, tag, file_name, caption, keywords, mtime, captioned_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    for (const item of SAMPLE_FILES) {
      const full = join(customPackDir, item.rel)
      if (item.dir) {
        mkdirSync(full, { recursive: true })
      } else {
        mkdirSync(dirname(full), { recursive: true })
        writeFileSync(full, item.bytes)
      }
      stmt.run(item.rel, item.tag, basename(item.rel), item.caption, item.caption, Date.now(), Date.now())
    }
  } finally {
    w.close()
  }
}
// 索引里有但磁盘已删除的文件,验证 resolveStored 的未知路径保护
unlinkSync(join(customPackDir, 'memes/happy/gone.png'))

after(() => {
  setSettings({})
  try {
    rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  } catch { /* Windows 下常驻 adminDb 可能锁住临时包目录,留给系统清理 */ }
})

// ---- 1. remoteImage 模式(auto / on / off)与 remotePeerCount ----

test('remoteImage=auto(默认):无 dshRemote 或 0 对端走本机 Web 标记,有对端时动态切远程工具出图', async () => {
  setSettings({})
  let peers = []
  const host = createHost({
    dshRemote: { listConnectedClients: () => peers },
  })

  // 0 对端 → Web 模式
  const webRes = await host.sendMeme.execute({ tag: 'happy', limit: 2 }, execWith())
  assert.equal(webRes.ok, true)
  assert.match(webRes.message, /\d+\. \[表情: /)
  assert.doesNotMatch(webRes.message, /send_meme\(action="send"/)

  // 对端连上来 → 立刻动态切到远程模式
  peers = [{ id: 'phone-1' }]
  const remoteRes = await host.sendMeme.execute({ tag: 'happy', limit: 2 }, execWith())
  assert.equal(remoteRes.ok, true)
  assert.match(remoteRes.message, /send_meme\(action="send", path=\.\.\.\)/)
  assert.match(remoteRes.message, /path=/)
  assert.doesNotMatch(remoteRes.message, /\d+\. \[表情: /, '远程候选行不能出现 [表情: ...] 标记')
  assert.match(remoteRes.message, /不要写 \[表情:/)
  assert.ok(remoteRes.hits.length > 0)
  for (const hit of remoteRes.hits) {
    assert.ok(existsSync(hit.path), '远程候选 path 必须是真实存在的绝对路径: ' + hit.path)
    assert.equal('absPath' in hit, false, '远程候选与 IM 候选形态一致,不额外挂 absPath')
  }

  // 对端断开 → 立刻回到本机 Web 模式
  peers = []
  const backRes = await host.sendMeme.execute({ tag: 'happy', limit: 2 }, execWith())
  assert.equal(backRes.ok, true)
  assert.match(backRes.message, /\d+\. \[表情: /)
  assert.doesNotMatch(backRes.message, /send_meme\(action="send"/)
})

test('remoteImage=on 强制远程出图(即使无 dshRemote);remoteImage=off 强制本机 Web(即使有对端)', async () => {
  setSettings({})
  // 支持空白与大小写规范化
  const forcedOn = createHost({ config: { remoteImage: ' ON ' }, dshRemote: undefined })
  const onSearch = await forcedOn.sendMeme.execute({ tag: 'happy', limit: 2 }, execWith())
  assert.equal(onSearch.ok, true)
  assert.match(onSearch.message, /send_meme\(action="send", path=\.\.\.\)/)
  assert.doesNotMatch(onSearch.message, /\d+\. \[表情: /)
  const onPrompt = (await forcedOn.promptOf()).sections[0].text
  assert.match(onPrompt, /send_meme\(action="send", path=…\)/)

  const forcedOff = createHost({
    config: { remoteImage: ' OFF ' },
    dshRemote: { listConnectedClients: () => [{ id: 'phone-1' }] },
  })
  const offSearch = await forcedOff.sendMeme.execute({ tag: 'happy', limit: 2 }, execWith())
  assert.equal(offSearch.ok, true)
  assert.match(offSearch.message, /\d+\. \[表情: /)
  assert.doesNotMatch(offSearch.message, /send_meme\(action="send"/)
  const offPrompt = (await forcedOff.promptOf()).sections[0].text
  assert.match(offPrompt, /\[表情:/)
  assert.doesNotMatch(offPrompt, /send_meme\(action="send"/)
})

test('remotePeerCount:兼容 listConnectedClients / connectedClients / listClients,支持数组与 {clients} 及异常回退', async () => {
  setSettings({})
  const check = async (dshRemote, expectRemote, label) => {
    const host = createHost({ dshRemote })
    const res = await host.sendMeme.execute({ tag: 'happy', limit: 1 }, execWith())
    if (expectRemote) {
      assert.match(res.message, /send_meme\(action="send"/, label + ' 应识别为远程模式')
    } else {
      assert.match(res.message, /\d+\. \[表情: /, label + ' 应回退本机 Web 模式')
    }
  }

  await check(undefined, false, '无 dshRemote 服务')
  await check(null, false, 'dshRemote 为 null')
  await check({}, false, 'dshRemote 无已知方法')
  await check({ connectedClients: () => [{ id: 'c1' }] }, true, 'connectedClients 返回非空数组')
  await check({ connectedClients: () => [] }, false, 'connectedClients 返回空数组')
  await check({ listClients: () => ({ clients: [{ id: 'c1' }, { id: 'c2' }] }) }, true, 'listClients 返回 { clients: [...] }')
  await check({ listClients: () => ({ clients: [] }) }, false, 'listClients 返回 { clients: [] }')
  await check({
    listConnectedClients() { throw new Error('boom') },
    connectedClients() { return 'not-an-array' },
    listClients() { return { clients: [{ id: 'fallback-peer' }] } },
  }, true, '前两个方法抛错/非法形态时顺延尝试下一个方法')
  await check({
    listConnectedClients() { throw new Error('err1') },
    connectedClients() { throw new Error('err2') },
    listClients() { return { clients: null } },
  }, false, '所有方法异常或非数组时安全退回 0')
})

// ---- 2. send_meme 工具定义、关键词/情绪搜索与模式优先级 ----

test('send_meme 注册 schema 与描述:Web 模式下注入 toolImageOf 时暴露 action/path 参数与远程说明', () => {
  const host = createHost()
  const props = host.sendMeme.parameters.properties
  assert.ok(props.action, '应暴露 action 参数')
  assert.deepEqual(props.action.enum, ['search', 'send'])
  assert.ok(props.path, '应暴露 path 参数')
  assert.match(host.sendMeme.description, /远程客户端渲染时没有前端配图器/)
  assert.match(host.sendMeme.description, /send \+ path/)

  // 直接调用 registerSendMemeTool 且不传 toolImageOf:旧 Web 行为不暴露 action/path
  const registered = []
  const store = new MemesStore(customPackDir)
  registerSendMemeTool(
    { tools: { register: (t) => registered.push(t) } },
    store,
    null,
    '/dsh-memes',
    {},
  )
  assert.equal(registered.length, 1)
  assert.equal(registered[0].parameters.properties.action, undefined, '无 toolImageOf 的 Web 模式不暴露 action')
  assert.equal(registered[0].parameters.properties.path, undefined, '无 toolImageOf 的 Web 模式不暴露 path')
  assert.doesNotMatch(registered[0].description, /远程客户端渲染时没有前端配图器/)
})

test('远程模式下关键词搜索分支同样给 path + send_meme(action="send") 说明', async () => {
  setSettings({})
  const host = createHost({ config: { remoteImage: 'on' } })
  const res = await host.sendMeme.execute({ query: '猫', limit: 2 }, execWith())
  assert.equal(res.ok, true)
  assert.equal(res.mode, 'keyword')
  assert.match(res.message, /send_meme\(action="send", path=\.\.\.\)/)
  assert.match(res.message, /path=/)
  assert.doesNotMatch(res.message, /\d+\. \[表情: /)
  assert.ok(res.hits.length > 0 && res.hits.every((h) => existsSync(h.path)))
})

test('IM 渠道优先于远程工具出图:dsh-im 会话即使有 Remote 对端仍走 dsh_im_return_file', async () => {
  setSettings({})
  const host = createHost({ config: { remoteImage: 'on' }, im: true })
  const res = await host.sendMeme.execute({ tag: 'happy', limit: 2 }, execWith(imSession('weixin')))
  assert.equal(res.ok, true)
  assert.match(res.message, /dsh_im_return_file/)
  assert.doesNotMatch(res.message, /send_meme\(action="send"/)
})

test('纯文字/图片/关闭档与远程出图协同', async () => {
  const savedCalls = []
  const host = createHost({
    config: { remoteImage: 'on' },
    attachments: {
      async saveImage(payload) {
        savedCalls.push(payload)
        return { attachmentId: 'att-1', mediaType: payload.mediaType, bytes: payload.data.length, width: 100, height: 100 }
      },
    },
  })

  // sendMode = text:纯文字压掉远程出图,不给 path,调用 send 也不发附件
  setSettings({ sendMode: 'text' })
  const textSearch = await host.sendMeme.execute({ tag: 'happy', limit: 2 }, execWith())
  assert.equal(textSearch.ok, true)
  assert.match(textSearch.message, /纯文字/)
  assert.doesNotMatch(textSearch.message, /send_meme\(action="send"/)
  assert.ok(textSearch.hits.every((h) => !('path' in h)))
  const textSend = await host.sendMeme.execute({ action: 'send', path: 'memes/happy/a.jpg', tag: 'happy' }, execWith())
  assert.equal(textSend.image, undefined, '纯文字模式下 action=send 不得产出 image 块')
  assert.equal(savedCalls.length, 0, '纯文字模式不得调用 attachments.saveImage')

  // sendMode = image:强制真发图 + 远程两步说明
  setSettings({ sendMode: 'image' })
  const imgSearch = await host.sendMeme.execute({ tag: 'happy', limit: 2 }, execWith())
  assert.equal(imgSearch.ok, true)
  assert.match(imgSearch.message, /当前发送方式是「图片」/)
  assert.match(imgSearch.message, /send_meme\(action="send", path=\.\.\.\)/)

  // sendGear = off(自动发送方式):提示只在用户明确要图时才用 send 发图
  setSettings({ sendMode: 'auto', sendGear: 'off' })
  const gearOff = await host.sendMeme.execute({ tag: 'happy', limit: 2 }, execWith())
  assert.equal(gearOff.ok, true)
  assert.match(gearOff.message, /主动发图档位为「关闭」/)
  assert.match(gearOff.message, /发图:只在用户明确要图时,把挑中的那一行 path 原样传给 send_meme\(action="send", path=\.\.\.\)/)

  setSettings({})
})

// ---- 3. toolImageOf 成功/降级 + send_meme(action="send") + output.render ----

test('toolImageOf 成功路径:支持 png/jpg/jpeg/webp/gif 映射,规范化附件字段并渲染 image 块', async () => {
  setSettings({})
  const calls = []
  let seq = 0
  let includeName = true
  const host = createHost({
    config: { remoteImage: 'on', memeRoot: customPackDir },
    attachments: {
      async saveImage({ data, mediaType, name }) {
        calls.push({ data, mediaType, name })
        seq += 1
        return {
          attachmentId: 'att-' + seq,
          mediaType,
          bytes: data.length,
          width: 240,
          height: 180,
          ...(includeName ? { name } : {}),
          extraSecretField: 'should-be-stripped',
        }
      },
    },
  })

  for (const item of SAMPLE_FILES.filter((x) => x.mime && !x.dir && x.rel !== 'memes/happy/gone.png')) {
    const absPath = join(customPackDir, item.rel)
    const res = await host.sendMeme.execute({ action: 'send', path: absPath }, execWith())
    assert.equal(res.ok, true, item.rel + ' 应成功转成附件: ' + res.message)
    assert.equal(res.mode, 'image')
    assert.equal(res.path, absPath)
    assert.match(res.message, /表情包已经作为图片随这次工具结果发给用户了/)
    assert.match(res.message, /不要写 \[表情:/)
    assert.equal(res.image.mediaType, item.mime, item.rel + ' mediaType 映射正确')
    assert.equal(res.image.bytes, item.bytes.length)
    assert.equal(res.image.width, 240)
    assert.equal(res.image.height, 180)
    assert.equal(res.image.name, basename(item.rel))
    assert.equal('extraSecretField' in res.image, false, '多余字段不应透传进 image 引用')

    // 验证 saveImage 收到的原始字节与磁盘一致
    const lastCall = calls[calls.length - 1]
    assert.deepEqual(lastCall.data, item.bytes)
    assert.equal(lastCall.mediaType, item.mime)
    assert.equal(lastCall.name, basename(item.rel))

    // 验证 output.render 输出 [text, image] 两块
    const blocks = host.sendMeme.output.render({ action: 'send', path: absPath }, res)
    assert.equal(blocks.length, 2)
    assert.deepEqual(blocks[0], { type: 'text', text: res.message })
    assert.deepEqual(blocks[1], {
      type: 'image',
      attachment: {
        attachmentId: res.image.attachmentId,
        mediaType: item.mime,
        bytes: item.bytes.length,
        width: 240,
        height: 180,
        name: basename(item.rel),
      },
    })
  }

  // 当 saveImage 返回的 ref 不带 name 时,image 与 render 输出均省略 name 键
  includeName = false
  const noNameRes = await host.sendMeme.execute(
    { action: 'send', path: join(customPackDir, 'memes/happy/a.png') },
    execWith(),
  )
  assert.equal(noNameRes.ok, true)
  assert.equal('name' in noNameRes.image, false, 'ref.name 为 undefined 时省略 name 键')
  const noNameBlocks = host.sendMeme.output.render({}, noNameRes)
  assert.equal(noNameBlocks.length, 2)
  assert.equal('name' in noNameBlocks[1].attachment, false, 'render 块也应省略 undefined 的 name')
})

test('toolImageOf 降级与错误处理:缺服务/缺方法/不支持扩展名/文件缺失/saveImage 抛错均安全退回文字', async () => {
  setSettings({})
  const pngPath = join(customPackDir, 'memes/happy/a.png')
  const bmpPath = join(customPackDir, 'memes/happy/f.bmp')
  const gonePath = join(customPackDir, 'memes/happy/gone.png')
  const unreadablePath = join(customPackDir, 'memes/happy/unreadable.png')

  // ① 无 attachments 服务
  const noSvc = createHost({ config: { remoteImage: 'on', memeRoot: customPackDir }, attachments: undefined })
  const r1 = await noSvc.sendMeme.execute({ action: 'send', path: pngPath }, execWith())
  assert.equal(r1.ok, false)
  assert.equal(r1.image, undefined)
  assert.match(r1.message, /没能转成附件/)
  assert.match(r1.message, /不要写 \[表情:/)
  assert.deepEqual(noSvc.sendMeme.output.render({}, r1), [{ type: 'text', text: r1.message }])

  // ② attachments.saveImage 非函数
  const badSvc = createHost({ config: { remoteImage: 'on', memeRoot: customPackDir }, attachments: {} })
  const r2 = await badSvc.sendMeme.execute({ action: 'send', path: pngPath }, execWith())
  assert.equal(r2.ok, false)
  assert.match(r2.message, /没能转成附件/)

  // ③ 不支持的扩展名(.bmp)不应调用 saveImage,直接降级
  let saveCalled = 0
  const spyHost = createHost({
    config: { remoteImage: 'on', memeRoot: customPackDir },
    attachments: {
      async saveImage() { saveCalled += 1; throw new Error('quota exceeded') },
    },
  })
  const r3 = await spyHost.sendMeme.execute({ action: 'send', path: bmpPath }, execWith())
  assert.equal(r3.ok, false)
  assert.equal(saveCalled, 0, '不支持的扩展名应在读盘/保存前直接返回 null')
  assert.match(r3.message, /没能转成附件/)

  // ④ 磁盘文件已删除:resolveStored 拒绝未知路径,不调用 saveImage
  const r4Gone = await spyHost.sendMeme.execute({ action: 'send', path: gonePath }, execWith())
  assert.equal(r4Gone.ok, false)
  assert.equal(saveCalled, 0)
  assert.match(r4Gone.message, /未知路径/)

  // ④b 路径存在但 readFileSync 失败(目录触发 EISDIR):toolImageOf 捕获并降级,不调用 saveImage
  const r4ReadErr = await spyHost.sendMeme.execute({ action: 'send', path: unreadablePath }, execWith())
  assert.equal(r4ReadErr.ok, false)
  assert.equal(saveCalled, 0, '读盘失败即降级')
  assert.match(r4ReadErr.message, /没能转成附件/)

  // ⑤ attachments.saveImage 异步拒绝(如宿主限额拒绝):安全降级不外抛
  const r5 = await spyHost.sendMeme.execute({ action: 'send', path: pngPath }, execWith())
  assert.equal(r5.ok, false)
  assert.equal(saveCalled, 1)
  assert.match(r5.message, /没能转成附件/)
})

test('send_meme(action="send") 参数校验、非远程模式防误触、以及 output.render 边界情况', async () => {
  setSettings({})
  let saveCalled = 0
  const host = createHost({
    config: { remoteImage: 'on' },
    attachments: {
      async saveImage(p) {
        saveCalled += 1
        return { attachmentId: 'att-ok', mediaType: p.mediaType, bytes: p.data.length, width: 1, height: 1 }
      },
    },
  })

  // 缺少 path
  const missingPath = await host.sendMeme.execute({ action: 'send' }, execWith())
  assert.equal(missingPath.ok, false)
  assert.match(missingPath.message, /send 需要 path/)

  // 未知路径(未入库/越界)
  const unknownPath = await host.sendMeme.execute({ action: 'send', path: '/not/in/store.png' }, execWith())
  assert.equal(unknownPath.ok, false)
  assert.match(unknownPath.message, /未知路径/)
  assert.equal(saveCalled, 0)

  // 非远程模式(remoteImage=off):即使传入 action="send" 也会按 search 处理,不会转附件
  const webOnly = createHost({
    config: { remoteImage: 'off' },
    attachments: {
      async saveImage() { saveCalled += 1; return { attachmentId: 'bad' } },
    },
  })
  const searchInstead = await webOnly.sendMeme.execute({ action: 'send', tag: 'happy', limit: 2 }, execWith())
  assert.equal(searchInstead.ok, true)
  assert.equal(searchInstead.mode, 'mood')
  assert.equal(searchInstead.image, undefined)
  assert.equal(saveCalled, 0)

  // output.render 边界:无 image / image 缺 attachmentId / message 为 null
  assert.deepEqual(host.sendMeme.output.render({}, { message: '仅文字' }), [{ type: 'text', text: '仅文字' }])
  assert.deepEqual(
    host.sendMeme.output.render({}, { message: '残缺图', image: { mediaType: 'image/png' } }),
    [{ type: 'text', text: '残缺图' }],
  )
  assert.deepEqual(host.sendMeme.output.render({}, {}), [{ type: 'text', text: '' }])
})

test('registerSendMemeTool 回调防崩:remoteRenderOf 或 toolImageOf 抛错时不炸工具执行', async () => {
  const registered = []
  const store = new MemesStore(customPackDir)
  registerSendMemeTool(
    { tools: { register: (t) => registered.push(t) } },
    store,
    null,
    '/dsh-memes',
    {
      remoteRenderOf() { throw new Error('remote check crash') },
      async toolImageOf() { return { attachmentId: 'never' } },
    },
  )
  const toolA = registered[0]
  const resA = await toolA.execute({ tag: 'happy', limit: 1 }, execWith())
  assert.equal(resA.ok, true)
  assert.match(resA.message, /\d+\. \[表情: /, 'remoteRenderOf 抛错时按 false 处理,回退本机 Web')

  const registered2 = []
  registerSendMemeTool(
    { tools: { register: (t) => registered2.push(t) } },
    store,
    null,
    '/dsh-memes',
    {
      remoteRenderOf: () => true,
      async toolImageOf() { throw new Error('save crash') },
    },
  )
  const toolB = registered2[0]
  const resB = await toolB.execute({ action: 'send', path: 'memes/happy/a.png' }, execWith())
  assert.equal(resB.ok, false)
  assert.match(resB.message, /没能转成附件/)
})

// ---- 4. system-prompt/assemble 远程规则 ----

test('system-prompt:远程模式下四档(auto/off/active/always)均注入工具出图规则并保留 order=10200', async () => {
  const host = createHost({ config: { remoteImage: 'on' } })
  const expectedLeads = {
    auto: /氛围合适就主动发一张表情包/,
    off: /不主动发表情包/,
    active: /活跃模式,大部分合适的回合都主动发一张表情包/,
    always: /每轮都必须主动发一张表情包/,
  }
  for (const [gear, leadRe] of Object.entries(expectedLeads)) {
    setSettings({ sendGear: gear })
    const out = await host.promptOf()
    const sec = out.sections.find((s) => s.name === 'dsh-expression:companion')
    assert.ok(sec, gear + ' 档应注入 companion section')
    assert.equal(sec.order, 10200, '必须带 order=10200(issue #78)')
    assert.match(sec.text, leadRe, gear + ' 档引导语匹配')
    assert.match(sec.text, /send_meme\(action="send", path=…\)/, gear + ' 档应指引两步工具出图')
    assert.match(sec.text, /不要写 \[表情: …\]/, gear + ' 档应禁止写方括号标记')
    assert.match(sec.text, /不要贴本地路径/, gear + ' 档应禁止贴本地路径')
    assert.match(sec.text, /不要写 markdown 图片/, gear + ' 档应禁止 markdown 图片')
    assert.doesNotMatch(sec.text, /原样写进回复/, gear + ' 档不得教模型把标记写进回复')
  }
  setSettings({})
})

test('system-prompt:远程模式结合 sendMode(image / text)、自定义提示词与 promptEnabled=false', async () => {
  const host = createHost({ config: { remoteImage: 'on' } })

  // sendMode = image:追加 REMOTE_IMAGE_MODE_RULE
  setSettings({ sendMode: 'image' })
  const imgSec = (await host.promptOf()).sections[0].text
  assert.match(imgSec, /发送方式设置为「图片」/)
  assert.match(imgSec, /把挑中的 path 传给 send_meme\(action="send", path=…\)/)
  assert.match(imgSec, /不要用 \[表情: …\] 标记/)

  // sendMode = text:纯文字规则优先,不追加远程工具出图指令
  setSettings({ sendMode: 'text' })
  const txtSec = (await host.promptOf()).sections[0].text
  assert.match(txtSec, /纯文字/)
  assert.match(txtSec, /不要发图片/)
  assert.doesNotMatch(txtSec, /send_meme\(action="send"/)

  // 自定义提示词 + auto + gear=always:保留原文,追加 REMOTE_TOOL_IMAGE_RULE 与 GEAR_ALWAYS_RULE
  setSettings({ companionPrompt: '自定义远程人设。', sendMode: 'auto', sendGear: 'always' })
  const customAuto = (await host.promptOf()).sections[0].text
  assert.match(customAuto, /^自定义远程人设。/)
  assert.match(customAuto, /当前回复由远程客户端/)
  assert.match(customAuto, /send_meme\(action="send", path=…\)/)
  assert.match(customAuto, /主动发图档位:每轮都发/)

  // 自定义提示词 + image:追加 REMOTE_TOOL_IMAGE_RULE + REMOTE_IMAGE_MODE_RULE
  setSettings({ companionPrompt: '自定义图片人设。', sendMode: 'image' })
  const customImg = (await host.promptOf()).sections[0].text
  assert.match(customImg, /^自定义图片人设。/)
  assert.match(customImg, /当前回复由远程客户端/)
  assert.match(customImg, /发送方式设置为「图片」/)
  assert.match(customImg, /不要用 \[表情: …\] 标记/)

  // 自定义提示词 + text:只追加 TEXT_MODE_RULE,不追加远程出图规则
  setSettings({ companionPrompt: '自定义纯文字人设。', sendMode: 'text' })
  const customText = (await host.promptOf()).sections[0].text
  assert.match(customText, /^自定义纯文字人设。/)
  assert.match(customText, /纯文字/)
  assert.doesNotMatch(customText, /当前回复由远程客户端/)

  // 关掉陪伴提示词:远程模式也不注入任何 section
  setSettings({ promptEnabled: false, sendMode: 'image' })
  const disabled = await host.promptOf()
  assert.equal(disabled.sections.length, 0)

  setSettings({})
})

test('system-prompt:auto 模式下随 dshRemote 连接状态实时切换远程/本机提示词', async () => {
  setSettings({})
  let peers = []
  const host = createHost({ dshRemote: { listConnectedClients: () => peers } })

  const localText = (await host.promptOf()).sections[0].text
  assert.match(localText, /\[表情:/)
  assert.doesNotMatch(localText, /send_meme\(action="send"/)

  peers = [{ id: 'mobile-1' }]
  const remoteText = (await host.promptOf()).sections[0].text
  assert.match(remoteText, /send_meme\(action="send", path=…\)/)
  assert.match(remoteText, /不要写 \[表情: …\]/)
})
