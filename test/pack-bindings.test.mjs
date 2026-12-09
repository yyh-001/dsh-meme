/**
 * 按 Provider / Model 自动绑定图库（packBindings）单元与端到端测试：
 * 1. 纯函数 matchModelPattern / normalizePackBindings / resolvePackBinding：
 *    精确模型(+Provider) > 精确模型 > 长通配 > 短通配 > 仅 Provider；
 *    override / append 模式、禁用规则跳过、失效图库安全回落全局 enabledPacks；
 * 2. apply(ctx) 端到端会话路由隔离：
 *    system-prompt/assemble 专属陪伴提示词、send_meme 与 meme_list 按 Agent 隔离抽图；
 * 3. /dsh-memes-api 读取与保存 packBindings、返回 availableModels。
 */
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'

import { apply } from '../index.js'
import {
  matchModelPattern,
  normalizePackBindings,
  resolvePackBinding,
} from '../src/server/config/pack-bindings.js'

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
)

function seedPack(dir, name, rows) {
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

function makeMockRes() {
  return {
    statusCode: 0,
    headers: {},
    chunks: [],
    writeHead(code, headers = {}) {
      this.statusCode = code
      this.headers = headers
    },
    end(chunk) {
      if (chunk !== undefined) {
        this.chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)))
      }
    },
    json() {
      return JSON.parse(Buffer.concat(this.chunks).toString('utf8'))
    },
  }
}

function makeMockReq({ method = 'GET', url = '/dsh-memes-api', host = '127.0.0.1:3082', body = null } = {}) {
  const req = new EventEmitter()
  req.method = method
  req.url = url
  req.headers = { host }
  queueMicrotask(() => {
    if (body !== null) {
      req.emit('data', Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)))
    }
    req.emit('end')
  })
  return req
}

test('pack-bindings: 优先级矩阵、通配符、override/append 与失效包回落', () => {
  assert.equal(matchModelPattern('gemini-*', 'gemini-2.5-pro', 'google'), true)
  assert.equal(matchModelPattern('google/gemini-*', 'gemini-2.5-pro', 'google'), true)
  assert.equal(matchModelPattern('GEMINI-2.5-PRO', 'gemini-2.5-pro', 'google'), true)
  assert.equal(matchModelPattern('deepseek-*', 'gemini-2.5-pro', 'google'), false)
  // 防 ReDoS：多连续通配符在长不匹配输入下仍线性完成
  const t0 = Date.now()
  assert.equal(matchModelPattern('a*a*a*a*a*a*a*a*a*a*b', 'a'.repeat(80), 'p'), false)
  assert.ok(Date.now() - t0 < 200, '多通配模式匹配不应出现指数回溯')

  const bindings = normalizePackBindings([
    { id: 'r-prov', provider: 'google', packIds: ['pack-prov'], mode: 'override' },
    { id: 'r-wild-short', model: 'gemini-*', packIds: ['pack-wild-short'], mode: 'override', companionPrompt: '短通配提示' },
    { id: 'r-wild-long', model: 'gemini-2.5-*', packIds: ['pack-wild-long'], mode: 'override', companionPrompt: '长通配提示' },
    { id: 'r-exact-model', model: 'gemini-2.5-pro', packIds: ['pack-exact-model'], mode: 'override' },
    { id: 'r-exact-combo', provider: 'google', model: 'gemini-2.5-pro', packIds: ['pack-exact-combo'], mode: 'override', companionPrompt: '精确组合提示' },
    { id: 'r-append', provider: 'openai', model: 'gpt-*', packIds: ['pack-append'], mode: 'append', companionPrompt: '追加模式提示' },
    { id: 'r-disabled', enabled: false, provider: 'google', model: 'gemini-2.5-pro', packIds: ['pack-off'] },
    { id: 'r-dead', model: 'ghost-model', packIds: ['missing-pack'], mode: 'override' },
  ])
  const all = ['global-a', 'pack-prov', 'pack-wild-short', 'pack-wild-long', 'pack-exact-model', 'pack-exact-combo', 'pack-append']

  // 1. provider + exact model > exact model
  const exactCombo = resolvePackBinding(bindings, { provider: 'google', model: 'gemini-2.5-pro' }, ['global-a'], all)
  assert.equal(exactCombo.matchedRule.id, 'r-exact-combo')
  assert.deepEqual(exactCombo.enabledPackIds, ['pack-exact-combo'])
  assert.equal(exactCombo.companionPrompt, '精确组合提示')

  // 2. 精确 model 胜过通配 model
  const exactModel = resolvePackBinding(bindings, { provider: 'openrouter', model: 'gemini-2.5-pro' }, ['global-a'], all)
  assert.equal(exactModel.matchedRule.id, 'r-exact-model')
  assert.deepEqual(exactModel.enabledPackIds, ['pack-exact-model'])

  // 3. 长通配字面字符数多于短通配
  const wildLong = resolvePackBinding(bindings, { provider: 'google', model: 'gemini-2.5-flash' }, ['global-a'], all)
  assert.equal(wildLong.matchedRule.id, 'r-wild-long')
  assert.deepEqual(wildLong.enabledPackIds, ['pack-wild-long'])
  assert.equal(wildLong.companionPrompt, '长通配提示')

  // 4. append 模式：合并全局与规则图库
  const appendHit = resolvePackBinding(bindings, { provider: 'openai', model: 'gpt-5' }, ['global-a'], all)
  assert.equal(appendHit.matchedRule.id, 'r-append')
  assert.deepEqual(appendHit.enabledPackIds, ['global-a', 'pack-append'])
  assert.equal(appendHit.companionPrompt, '追加模式提示')

  // 5. 仅 provider 匹配
  const provHit = resolvePackBinding(bindings, { provider: 'google', model: 'other-model' }, ['global-a'], all)
  assert.equal(provHit.matchedRule.id, 'r-prov')
  assert.deepEqual(provHit.enabledPackIds, ['pack-prov'])

  // 6. 规则绑定的包全被删除时，安全回落全局 enabledPacks
  const deadFallback = resolvePackBinding(bindings, { model: 'ghost-model' }, ['global-a'], all)
  assert.equal(deadFallback.matchedRule.id, 'r-dead')
  assert.deepEqual(deadFallback.enabledPackIds, ['global-a'])

  // 7. 未命中任何规则回落全局
  const none = resolvePackBinding(bindings, { provider: 'deepseek', model: 'deepseek-chat' }, ['global-a'], all)
  assert.equal(none.matchedRule, null)
  assert.deepEqual(none.enabledPackIds, ['global-a'])
})

test('端到端 apply(ctx): 会话路由隔离、send_meme / meme_list 切库与 /dsh-memes-api 读写', async () => {
  const fakeHome = mkdtempSync(join(tmpdir(), 'dsh-meme-bindings-e2e-'))
  const prevMemeHome = process.env.DSH_MEME_HOME
  process.env.DSH_MEME_HOME = fakeHome

  try {
    const dataDir = join(fakeHome, '.dsh')
    const packsDir = join(dataDir, 'meme-packs')
    seedPack(join(packsDir, 'gemini-pack'), '双子星图库', [
      { path: 'memes/happy/gem_hug.png', tag: 'happy', file_name: 'gem_hug.png', caption: '双子星抱抱贴贴', keywords: '抱抱 安慰 双子星' },
    ])
    seedPack(join(packsDir, 'ds-pack'), '默认图库', [
      { path: 'memes/happy/ds_ok.png', tag: 'happy', file_name: 'ds_ok.png', caption: '默认比心开心', keywords: '比心 开心 默认' },
    ])
    writeFileSync(join(dataDir, 'dsh-expression.json'), JSON.stringify({
      enabledPacks: ['ds-pack'],
      packBindings: [
        {
          id: 'bind-gemini',
          enabled: true,
          provider: 'google',
          model: 'gemini-*',
          packIds: ['gemini-pack'],
          mode: 'override',
          companionPrompt: '你是双子星专属提示词',
        },
      ],
    }, null, 2))

    const registeredTools = new Map()
    const routes = new Map()
    const promptHooks = []
    const disposers = []

    const services = {
      tools: {
        register(tool) {
          registeredTools.set(tool.name, tool)
          return () => registeredTools.delete(tool.name)
        },
      },
      webServer: {
        register(def) {
          routes.set(def.path, def)
          return () => routes.delete(def.path)
        },
        tapIndex() { return () => {} },
      },
      agentDefaultModel: {
        currentSelection: () => ({ provider: 'deepseek', model: 'deepseek-chat' }),
      },
      attachments: { readImage: async () => { throw new Error('unused') } },
      llm: {
        listProviders: async () => [{ id: 'google' }, { id: 'deepseek' }],
        listModels: async (pid) => (pid === 'google' ? [{ id: 'gemini-2.5-pro' }] : [{ id: 'deepseek-chat' }]),
      },
    }

    const ctx = {
      ...services,
      get: (k) => services[k],
      on(event, fn, opts) {
        if (event === 'system-prompt/assemble') promptHooks.push({ fn, opts })
        return () => {}
      },
      effect(fn) {
        const d = fn()
        if (typeof d === 'function') disposers.push(d)
      },
      provide() {},
    }

    apply(ctx, {})

    try {
      const agentGemini = { id: 'sess-gem', session: {} }
      const agentDs = { id: 'sess-ds', session: {} }

      assert.equal(promptHooks.length, 1)
      assert.equal(promptHooks[0].opts && promptHooks[0].opts.prepend, true)

      // 1. 两个会话并发触发 system-prompt/assemble，各自独立捕获路由与专属提示词
      const assembledGem = await promptHooks[0].fn({}, { agent: agentGemini }, async () => ({
        variables: { provider: 'google', model: 'gemini-2.5-pro' },
        sections: [],
      }))
      const assembledDs = await promptHooks[0].fn({}, { agent: agentDs }, async () => ({
        variables: { provider: 'deepseek', model: 'deepseek-chat' },
        sections: [],
      }))

      assert.ok(assembledGem.sections.some((s) => s.text.includes('双子星专属提示词')))
      assert.ok(!assembledDs.sections.some((s) => s.text.includes('双子星专属提示词')))

      // 2. send_meme 与 meme_list 严格按会话隔离图库
      const sendMeme = registeredTools.get('send_meme')
      const gemRes = await sendMeme.execute({ tag: 'happy', limit: 5 }, { agent: agentGemini })
      const dsRes = await sendMeme.execute({ tag: 'happy', limit: 5 }, { agent: agentDs })
      assert.ok(gemRes.message.includes('双子星抱抱贴贴'))
      assert.ok(!gemRes.message.includes('默认比心开心'))
      assert.ok(dsRes.message.includes('默认比心开心'))
      assert.ok(!dsRes.message.includes('双子星抱抱贴贴'))

      const memeList = registeredTools.get('meme_list')
      const gemList = await memeList.execute({}, { agent: agentGemini })
      const dsList = await memeList.execute({}, { agent: agentDs })
      assert.ok(gemList.message.includes('双子星抱抱贴贴'))
      assert.ok(!gemList.message.includes('默认比心开心'))
      assert.ok(dsList.message.includes('默认比心开心'))
      assert.ok(!dsList.message.includes('双子星抱抱贴贴'))

      // 3. GET / POST /dsh-memes-api 读写 packBindings 与 availableModels
      const apiRoute = routes.get('/dsh-memes-api')
      const getRes = makeMockRes()
      await apiRoute.handler(makeMockReq({ method: 'GET', url: '/dsh-memes-api?packId=all' }), getRes)
      assert.equal(getRes.statusCode, 200)
      const payload = getRes.json()
      assert.equal(payload.ok, true)
      assert.equal(payload.packBindings.length, 1)
      assert.equal('availablePresets' in payload, false)
      assert.ok(payload.availableModels.some((m) => m.provider === 'google' && m.model === 'gemini-2.5-pro'))

      const postRes = makeMockRes()
      await apiRoute.handler(makeMockReq({
        method: 'POST',
        url: '/dsh-memes-api',
        body: {
          op: 'savePackBindings',
          packBindings: [
            { id: 'saved-1', enabled: true, provider: '', model: 'gemini-*', packIds: ['gemini-pack'], mode: 'override', companionPrompt: '保存后的提示词' },
          ],
        },
      }), postRes)
      assert.equal(postRes.statusCode, 200)
      assert.equal(postRes.json().ok, true)
      const persisted = JSON.parse(readFileSync(join(dataDir, 'dsh-expression.json'), 'utf8'))
      assert.equal(persisted.packBindings.length, 1)
      assert.equal(persisted.packBindings[0].companionPrompt, '保存后的提示词')
      assert.equal('preset' in persisted.packBindings[0], false)
    } finally {
      for (const d of disposers) {
        try { d() } catch { /* ignore */ }
      }
    }
  } finally {
    if (prevMemeHome === undefined) delete process.env.DSH_MEME_HOME
    else process.env.DSH_MEME_HOME = prevMemeHome
    rmSync(fakeHome, { recursive: true, force: true })
  }
})
