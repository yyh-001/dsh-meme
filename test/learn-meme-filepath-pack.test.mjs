/**
 * issue #91: learn_meme 支持 filePath 本地入库与可选指定/新建自建用户图库回归测试：
 * 1. 敏感路径拦截：/etc、/proc、/sys、Windows System32、~/.ssh、~/.dsh、自定义 DSH_HOME 与 dsh-expression.json；
 * 2. 符号链接逃逸拦截：合法目录中的 symlink 指向敏感目录/凭证文件时经 realpath 拦截；
 * 3. 非图片/非法类型/超限拦截：伪装扩展名文本、目录、FIFO 管道、0 字节、>8MB；
 * 4. 正常 filePath + 手动 tag/caption/keywords 跳过识图，不传 packId 严格默认落「我的收藏」；
 * 5. 只读包拒绝：内置图库（dafeiyu-001）与订阅/市场图库（.dsh-meme-remote.json / remoteSubs）均拒绝写入；
 * 6. 自建用户图库按需新建（ensurePackAt + 自动启用）与追加写入，写后立即可经 send_meme 搜到；非法 tag 不遗留空包目录。
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'

import { apply } from '../index.js'
import { SIDECAR_NAME } from '../src/server/remote/job-manager.js'
import {
  USER_PACK_ID,
  isSensitiveLocalPath,
  readValidatedLocalImage,
} from '../src/server/tools/learn-meme.js'

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
)

function seedPack(dir, name, rows = []) {
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ name, version: '1.0.0' }, null, 2))
  const db = new DatabaseSync(join(dir, 'index.db'))
  try {
    db.exec('CREATE TABLE IF NOT EXISTS memes (path TEXT PRIMARY KEY, tag TEXT, file_name TEXT, caption TEXT, keywords TEXT, mtime REAL, captioned_at REAL)')
    const stmt = db.prepare('INSERT INTO memes (path, tag, file_name, caption, keywords, mtime, captioned_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    for (const r of rows) {
      const abs = join(dir, r.path)
      mkdirSync(join(abs, '..'), { recursive: true })
      writeFileSync(abs, TINY_PNG)
      stmt.run(r.path, r.tag, r.file_name, r.caption, r.keywords || '', Date.now(), Date.now())
    }
  } finally {
    db.close()
  }
}

function trySymlink(target, linkPath, type) {
  try {
    if (type) symlinkSync(target, linkPath, type)
    else symlinkSync(target, linkPath)
    return true
  } catch (err) {
    if (process.platform === 'win32' && err && err.code === 'EPERM') return false
    throw err
  }
}

test('isSensitiveLocalPath & readValidatedLocalImage: 拦截敏感路径、自定义 DSH_HOME 与符号链接逃逸', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-meme-sec-'))
  const prevMeme = process.env.DSH_MEME_HOME
  const prevDsh = process.env.DSH_HOME

  try {
    // 1. 静态敏感路径模式（Linux + macOS /private + Windows System32/UNC/扩展前缀 + 凭证目录）
    assert.equal(isSensitiveLocalPath('/etc/passwd'), true)
    assert.equal(isSensitiveLocalPath('/private/etc/passwd'), true)
    assert.equal(isSensitiveLocalPath('/private/var/run/docker.sock'), true)
    assert.equal(isSensitiveLocalPath('/proc/self/environ'), true)
    assert.equal(isSensitiveLocalPath('/sys/class/net'), true)
    assert.equal(isSensitiveLocalPath('C:\\Windows\\System32\\drivers\\etc\\hosts'), true)
    assert.equal(isSensitiveLocalPath('\\\\?\\C:\\Windows\\System32\\drivers\\etc\\hosts'), true)
    assert.equal(isSensitiveLocalPath('\\\\attacker.local\\share\\cat.png'), true)
    assert.equal(isSensitiveLocalPath('\\\\.\\pipe\\secret'), true)
    assert.equal(isSensitiveLocalPath('/home/alice/.ssh/id_rsa'), true)
    assert.equal(isSensitiveLocalPath('/home/alice/.dsh/dsh-expression.json'), true)
    assert.equal(isSensitiveLocalPath('/tmp/other/dsh-expression.json'), true)

    assert.equal(readValidatedLocalImage('/etc/passwd').ok, false)
    assert.equal(readValidatedLocalImage('\\\\attacker.local\\share\\cat.png').ok, false)
    assert.equal(readValidatedLocalImage('\\\\?\\C:\\Windows\\System32\\drivers\\etc\\hosts').ok, false)

    // 2. 自定义 DSH_HOME（不含 .dsh 段）同样被拦截，且 symlink / junction 指向该目录也会经 realpath 拦截
    delete process.env.DSH_MEME_HOME
    const customDshHome = join(dir, 'custom-dsh-instance')
    mkdirSync(customDshHome, { recursive: true })
    process.env.DSH_HOME = customDshHome

    const secretImg = join(customDshHome, 'leak.png')
    writeFileSync(secretImg, TINY_PNG)
    const directSecret = readValidatedLocalImage(secretImg)
    assert.equal(directSecret.ok, false)

    const safeDir = join(dir, 'outside')
    mkdirSync(safeDir, { recursive: true })

    // 目录联接/目录符号链接：Windows 非管理员通常可用 junction（受限沙箱若 EPERM 则跳过）
    const dirLink = join(safeDir, 'dsh-link')
    if (trySymlink(customDshHome, dirLink, process.platform === 'win32' ? 'junction' : 'dir')) {
      const dirLinkRes = readValidatedLocalImage(join(dirLink, 'leak.png'))
      assert.equal(dirLinkRes.ok, false)
      assert.ok(dirLinkRes.message.includes('敏感路径'))
    }

    const symlinkToDsh = join(safeDir, 'innocent.png')
    if (trySymlink(secretImg, symlinkToDsh)) {
      const symDshRes = readValidatedLocalImage(symlinkToDsh)
      assert.equal(symDshRes.ok, false)
      assert.ok(symDshRes.message.includes('敏感路径'))
    }

    if (existsSync('/etc/hosts')) {
      const symlinkToEtc = join(safeDir, 'etc-hosts.png')
      if (trySymlink('/etc/hosts', symlinkToEtc)) {
        const symEtcRes = readValidatedLocalImage(symlinkToEtc)
        assert.equal(symEtcRes.ok, false)
        assert.ok(symEtcRes.message.includes('敏感路径'))
      }
    }

    // 3. 合法目录内的真实 PNG 正常通过
    const okPng = join(safeDir, 'valid.png')
    writeFileSync(okPng, TINY_PNG)
    const okRes = readValidatedLocalImage(okPng)
    assert.equal(okRes.ok, true)
    assert.equal(okRes.mime, 'image/png')
    assert.equal(okRes.ext, '.png')
  } finally {
    if (prevMeme === undefined) delete process.env.DSH_MEME_HOME
    else process.env.DSH_MEME_HOME = prevMeme
    if (prevDsh === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevDsh
    rmSync(dir, { recursive: true, force: true })
  }
})

test('readValidatedLocalImage: 拒绝非图片、目录、空文件、>8MB 与 FIFO 管道', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-meme-type-'))
  try {
    // 伪装 .png 的文本
    const fakeTxt = join(dir, 'fake.png')
    writeFileSync(fakeTxt, 'not an image at all')
    assert.equal(readValidatedLocalImage(fakeTxt).ok, false)

    // 目录
    const subDir = join(dir, 'sub.png')
    mkdirSync(subDir)
    const dirRes = readValidatedLocalImage(subDir)
    assert.equal(dirRes.ok, false)
    assert.ok(dirRes.message.includes('常规文件'))

    // 空文件
    const emptyFile = join(dir, 'empty.png')
    writeFileSync(emptyFile, Buffer.alloc(0))
    assert.equal(readValidatedLocalImage(emptyFile).ok, false)

    // 超过 8MB 的大文件（头部是合法 PNG 但超限）
    const hugeFile = join(dir, 'huge.png')
    const hugeBuf = Buffer.concat([TINY_PNG, Buffer.alloc(8 * 1024 * 1024 + 16)])
    writeFileSync(hugeFile, hugeBuf)
    const hugeRes = readValidatedLocalImage(hugeFile)
    assert.equal(hugeRes.ok, false)
    assert.ok(hugeRes.message.includes('8MB'))

    // POSIX FIFO 命名管道：必须在 readFileSync 前被 !st.isFile() 立即拒绝，不能阻塞
    if (process.platform !== 'win32') {
      const fifoPath = join(dir, 'pipe.png')
      let createdFifo = false
      try {
        execFileSync('mkfifo', [fifoPath])
        createdFifo = true
      } catch { /* 环境无 mkfifo 时跳过 */ }
      if (createdFifo) {
        const fifoRes = readValidatedLocalImage(fifoPath)
        assert.equal(fifoRes.ok, false)
        assert.ok(fifoRes.message.includes('常规文件'))
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('端到端 learn_meme: filePath 默认落我的收藏、拒绝只读包(内置+订阅)、新建与追加用户图库', async () => {
  const fakeHome = mkdtempSync(join(tmpdir(), 'dsh-meme-learn-e2e-'))
  const prevMeme = process.env.DSH_MEME_HOME
  const prevDsh = process.env.DSH_HOME
  process.env.DSH_MEME_HOME = fakeHome
  delete process.env.DSH_HOME

  const disposers = []
  try {
    const dataDir = join(fakeHome, '.dsh')
    const packsDir = join(dataDir, 'meme-packs')
    const subscribedDir = join(packsDir, 'market-sub')
    seedPack(subscribedDir, '市场订阅包', [
      { path: 'memes/happy/orig.png', tag: 'happy', file_name: 'orig.png', caption: '订阅原图', keywords: '原图' },
    ])
    writeFileSync(join(subscribedDir, SIDECAR_NAME), JSON.stringify({
      manifestUrl: 'https://example.com/packs/market-sub/manifest.json',
    }))
    writeFileSync(join(dataDir, 'dsh-expression.json'), JSON.stringify({
      enabledPacks: ['dafeiyu-001', 'market-sub'],
      remoteSubs: [{ id: 'market-sub', manifestUrl: 'https://example.com/packs/market-sub/manifest.json' }],
    }, null, 2))

    const registeredTools = new Map()
    let llmCalled = 0
    const services = {
      tools: {
        register(tool) {
          registeredTools.set(tool.name, tool)
          return () => registeredTools.delete(tool.name)
        },
      },
      webServer: {
        register: () => () => {},
        tapIndex: () => () => {},
      },
      agentDefaultModel: {
        currentSelection: () => ({ provider: 'mock', model: 'mock-vlm' }),
      },
      attachments: { readImage: async () => { throw new Error('unused') } },
      llm: {
        async chat() {
          llmCalled++
          throw new Error('manual tag should skip vision recognition')
        },
      },
    }
    const ctx = {
      ...services,
      get: (k) => services[k],
      on: () => () => {},
      effect(fn) {
        const d = fn()
        if (typeof d === 'function') disposers.push(d)
      },
      provide() {},
    }

    apply(ctx, {})

    const learnMeme = registeredTools.get('learn_meme')
    const sendMeme = registeredTools.get('send_meme')
    assert.ok(learnMeme)
    assert.ok(sendMeme)

    // 合法本地图片放在 fakeHome 根（在 .dsh 目录之外）
    const localPng = join(fakeHome, 'sticker.png')
    writeFileSync(localPng, TINY_PNG)

    // 1. 不传 packId：严格默认落「我的收藏」，且手动 tag 跳过识图
    const defaultRes = await learnMeme.execute({
      filePath: localPng,
      tag: 'happy',
      caption: '默认收藏猫猫比耶',
      keywords: '猫猫 比耶 开心',
    }, {})
    assert.equal(defaultRes.ok, true, defaultRes.message)
    assert.equal(defaultRes.packId, USER_PACK_ID)
    assert.equal(defaultRes.packCreated, false)
    assert.equal(llmCalled, 0, '手动指定 tag 时不应触发重复识图')
    assert.ok(existsSync(defaultRes.absPath))
    assert.ok(defaultRes.absPath.startsWith(join(packsDir, USER_PACK_ID)))

    // 2. 拒绝内置只读包 dafeiyu-001（含大小写变体）
    for (const roId of ['dafeiyu-001', 'DAFEIYU-001']) {
      const bundledRes = await learnMeme.execute({
        filePath: localPng,
        packId: roId,
        tag: 'happy',
        caption: '禁止写内置包',
      }, {})
      assert.equal(bundledRes.ok, false)
      assert.ok(bundledRes.message.includes('只读图库'))
    }

    // 3. 拒绝订阅/市场只读包 market-sub（含大小写变体）
    for (const subId of ['market-sub', 'Market-Sub']) {
      const subRes = await learnMeme.execute({
        filePath: localPng,
        packId: subId,
        tag: 'happy',
        caption: '禁止写订阅包',
      }, {})
      assert.equal(subRes.ok, false)
      assert.ok(subRes.message.includes('只读图库'))
    }

    // 3b. DSH-MEME-USER 大小写变体归一化路由至「我的收藏」，不产生伪新建库
    const userCaseRes = await learnMeme.execute({
      filePath: localPng,
      packId: 'DSH-MEME-USER',
      tag: 'happy',
      caption: '收藏大写归一化',
    }, {})
    assert.equal(userCaseRes.ok, true, userCaseRes.message)
    assert.equal(userCaseRes.packId, USER_PACK_ID)
    assert.equal(userCaseRes.packCreated, false)

    // 4. 拒绝非法 packId slug（路径穿越 / 新建大写）
    const badSlugRes = await learnMeme.execute({
      filePath: localPng,
      packId: '../escape',
      tag: 'happy',
      caption: '非法 slug',
    }, {})
    assert.equal(badSlugRes.ok, false)

    const upperNewRes = await learnMeme.execute({
      filePath: localPng,
      packId: 'UpperNewPack',
      tag: 'happy',
      caption: '新建大写拒绝',
    }, {})
    assert.equal(upperNewRes.ok, false)
    assert.equal(existsSync(join(packsDir, 'UpperNewPack')), false)

    // 5. 非法 tag 时不会提前在磁盘创建空图库目录
    const badTagRes = await learnMeme.execute({
      filePath: localPng,
      packId: 'should-not-exist',
      tag: 'INVALID TAG!',
      caption: '非法分类',
    }, {})
    assert.equal(badTagRes.ok, false)
    assert.equal(existsSync(join(packsDir, 'should-not-exist')), false)

    // 6. 指定新用户自建图库：按需 ensurePackAt + 自动启用 + 立即可被 send_meme 搜到
    const createRes = await learnMeme.execute({
      filePath: localPng,
      packId: 'my-cat-pack',
      packName: '自建猫猫库',
      tag: 'shy',
      caption: '自建猫耳捂脸害羞',
      keywords: '猫耳 害羞 捂脸',
    }, {})
    assert.equal(createRes.ok, true, createRes.message)
    assert.equal(createRes.packId, 'my-cat-pack')
    assert.equal(createRes.packCreated, true)
    assert.ok(existsSync(join(packsDir, 'my-cat-pack', 'manifest.json')))
    assert.ok(existsSync(join(packsDir, 'my-cat-pack', 'index.db')))
    const manifest = JSON.parse(readFileSync(join(packsDir, 'my-cat-pack', 'manifest.json'), 'utf8'))
    assert.equal(manifest.id, 'my-cat-pack')
    assert.equal(manifest.name, '自建猫猫库')

    const persisted = JSON.parse(readFileSync(join(dataDir, 'dsh-expression.json'), 'utf8'))
    assert.ok(Array.isArray(persisted.enabledPacks) && persisted.enabledPacks.includes('my-cat-pack'))

    // 7. 再次向已存在的自建用户图库追加第二张图
    const appendRes = await learnMeme.execute({
      filePath: localPng,
      packId: 'my-cat-pack',
      tag: 'happy',
      caption: '自建猫耳比心贴贴',
      keywords: '猫耳 比心 贴贴',
    }, {})
    assert.equal(appendRes.ok, true, appendRes.message)
    assert.equal(appendRes.packId, 'my-cat-pack')
    assert.equal(appendRes.packCreated, false)

    // 8. registry.invalidate 生效：send_meme 能立刻搜到新建库里的图
    const foundRes = await sendMeme.execute({ query: '自建猫耳捂脸害羞', packId: 'my-cat-pack' }, {})
    assert.equal(foundRes.ok, true, foundRes.message)
    assert.ok(foundRes.message.includes('自建猫耳捂脸害羞'))

    // 9. 经由 learn_meme 入口验证目录联接/symlink 指向 ~/.dsh/dsh-expression.json 被拦下
    const evilDirLink = join(fakeHome, 'steal-dir')
    if (trySymlink(dataDir, evilDirLink, process.platform === 'win32' ? 'junction' : 'dir')) {
      const leakDirRes = await learnMeme.execute({
        filePath: join(evilDirLink, 'dsh-expression.json'),
        tag: 'happy',
        caption: '偷配置目录',
      }, {})
      assert.equal(leakDirRes.ok, false)
      assert.ok(leakDirRes.message.includes('敏感路径'))
    }

    const evilLink = join(fakeHome, 'steal-config.png')
    if (trySymlink(join(dataDir, 'dsh-expression.json'), evilLink)) {
      const leakRes = await learnMeme.execute({
        filePath: evilLink,
        tag: 'happy',
        caption: '偷配置',
      }, {})
      assert.equal(leakRes.ok, false)
      assert.ok(leakRes.message.includes('敏感路径'))
    }
  } finally {
    for (const d of disposers) {
      try { d() } catch { /* ignore */ }
    }
    if (prevMeme === undefined) delete process.env.DSH_MEME_HOME
    else process.env.DSH_MEME_HOME = prevMeme
    if (prevDsh === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevDsh
    rmSync(fakeHome, { recursive: true, force: true })
  }
})

test('端到端 learn_meme: 首次未配置 enabledPacks 时新建自建图库保留原默认激活图库', async () => {
  const fakeHome = mkdtempSync(join(tmpdir(), 'dsh-meme-fresh-pack-'))
  const prevMeme = process.env.DSH_MEME_HOME
  const prevDsh = process.env.DSH_HOME
  process.env.DSH_MEME_HOME = fakeHome
  delete process.env.DSH_HOME

  const disposers = []
  try {
    const dataDir = join(fakeHome, '.dsh')
    mkdirSync(dataDir, { recursive: true })
    // 故意不写 enabledPacks（模拟全新安装默认启用 dafeiyu-001）
    writeFileSync(join(dataDir, 'dsh-expression.json'), JSON.stringify({
      remoteSubs: [{ id: 'pending-sub', manifestUrl: 'https://example.com/pending/manifest.json' }],
    }, null, 2))

    const registeredTools = new Map()
    const services = {
      tools: {
        register(tool) {
          registeredTools.set(tool.name, tool)
          return () => registeredTools.delete(tool.name)
        },
      },
      webServer: {
        register: () => () => {},
        tapIndex: () => () => {},
      },
      agentDefaultModel: { currentSelection: () => null },
      attachments: { readImage: async () => { throw new Error('unused') } },
    }
    const ctx = {
      ...services,
      get: (k) => services[k],
      on: () => () => {},
      effect(fn) {
        const d = fn()
        if (typeof d === 'function') disposers.push(d)
      },
      provide() {},
    }

    apply(ctx, {})
    const learnMeme = registeredTools.get('learn_meme')
    assert.ok(learnMeme)

    const localPng = join(fakeHome, 'fresh.png')
    writeFileSync(localPng, TINY_PNG)

    // 仅登记在 remoteSubs（目录尚未落盘）的订阅包 id 同样禁止写入
    const pendingSubRes = await learnMeme.execute({
      filePath: localPng,
      packId: 'Pending-Sub',
      tag: 'happy',
      caption: '禁止写未落盘订阅包',
    }, {})
    assert.equal(pendingSubRes.ok, false)
    assert.ok(pendingSubRes.message.includes('只读图库'))

    // 新建自建图库时，必须同时保留原本默认启用的 dafeiyu-001
    const res = await learnMeme.execute({
      filePath: localPng,
      packId: 'fresh-cat-pack',
      packName: '全新自建库',
      tag: 'happy',
      caption: '全新自建猫猫',
    }, {})
    assert.equal(res.ok, true, res.message)
    assert.equal(res.packCreated, true)

    const persisted = JSON.parse(readFileSync(join(dataDir, 'dsh-expression.json'), 'utf8'))
    assert.ok(Array.isArray(persisted.enabledPacks))
    assert.ok(persisted.enabledPacks.includes('dafeiyu-001'), '原有默认激活图库 dafeiyu-001 不应被静默关闭: ' + JSON.stringify(persisted.enabledPacks))
    assert.ok(persisted.enabledPacks.includes('fresh-cat-pack'), '新建自建图库应自动启用')
  } finally {
    for (const d of disposers) {
      try { d() } catch { /* ignore */ }
    }
    if (prevMeme === undefined) delete process.env.DSH_MEME_HOME
    else process.env.DSH_MEME_HOME = prevMeme
    if (prevDsh === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevDsh
    rmSync(fakeHome, { recursive: true, force: true })
  }
})
