/**
 * DSH_HOME 数据目录优先级与宿主 connection.requestRejection 鉴权委托回归测试：
 * 1. dshDataDir() 优先级：DSH_MEME_HOME > DSH_HOME > ~/.dsh；
 * 2. createScopedHostGuard() 在宿主提供 connection.requestRejection(req) 时优先委托鉴权
 *    （放行 trusted-host 公网域名、透传 401/403 拒绝），缺失时优雅回退原 hostGuard；
 * 3. apply(ctx) 端到端验证：自定义 DSH_HOME 落盘与 /dsh-memes-api 经 connection 放行/拒绝。
 */
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { apply } from '../index.js'
import { checkConnectionRejection, createScopedHostGuard } from '../src/server/http/security.js'
import { defaultPacksDir, dshDataDir } from '../src/server/storage/paths.js'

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

function makeMockReq({ method = 'GET', url = '/dsh-memes-api', host = '127.0.0.1:3082', origin = '' } = {}) {
  const req = new EventEmitter()
  req.method = method
  req.url = url
  req.headers = { host }
  if (origin) req.headers.origin = origin
  queueMicrotask(() => req.emit('end'))
  return req
}

test('dshDataDir: 严格遵循 DSH_MEME_HOME > DSH_HOME > ~/.dsh', () => {
  const prevMeme = process.env.DSH_MEME_HOME
  const prevDsh = process.env.DSH_HOME
  try {
    process.env.DSH_MEME_HOME = '/tmp/isolated-meme-home'
    process.env.DSH_HOME = '/tmp/should-not-override-test'
    assert.equal(dshDataDir(), join('/tmp/isolated-meme-home', '.dsh'))
    assert.equal(defaultPacksDir(), join('/tmp/isolated-meme-home', '.dsh', 'meme-packs'))

    delete process.env.DSH_MEME_HOME
    process.env.DSH_HOME = '/tmp/live-dsh-home'
    assert.equal(dshDataDir(), '/tmp/live-dsh-home')
    assert.equal(defaultPacksDir(), join('/tmp/live-dsh-home', 'meme-packs'))

    delete process.env.DSH_HOME
    assert.equal(dshDataDir(), join(homedir(), '.dsh'))
  } finally {
    if (prevMeme === undefined) delete process.env.DSH_MEME_HOME
    else process.env.DSH_MEME_HOME = prevMeme
    if (prevDsh === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevDsh
  }
})

test('createScopedHostGuard: 优先委托 connection.requestRejection，无服务时回退原 hostGuard', () => {
  const allowConn = {
    requestRejection: (req) => (req.headers.host === 'dsh.example.com' ? undefined : 403),
  }
  const guardWithConn = createScopedHostGuard({}, { getConnection: () => allowConn })

  const resOk = makeMockRes()
  assert.equal(guardWithConn.denyNonLoopback({ headers: { host: 'dsh.example.com' } }, resOk), false)
  assert.equal(resOk.statusCode, 0)

  const resAdminOk = makeMockRes()
  assert.equal(guardWithConn.denyAdminNonLoopback({ headers: { host: 'dsh.example.com' } }, resAdminOk, 'setLayoutMode'), false)
  assert.equal(resAdminOk.statusCode, 0)

  const resCrossOk = makeMockRes()
  assert.equal(guardWithConn.denyCrossOrigin({ headers: { host: 'dsh.example.com', origin: 'https://dsh.example.com' } }, resCrossOk), false)
  assert.equal(resCrossOk.statusCode, 0)

  const resBad = makeMockRes()
  assert.equal(guardWithConn.denyNonLoopback({ headers: { host: 'evil.example' } }, resBad), true)
  assert.equal(resBad.statusCode, 403)

  const res401 = makeMockRes()
  const authCheck = checkConnectionRejection({ requestRejection: () => 401 }, { headers: { host: 'dsh.example.com' } }, res401)
  assert.deepEqual(authCheck, { handled: true, denied: true })
  assert.equal(res401.statusCode, 401)

  const guardNoConn = createScopedHostGuard({}, { getConnection: () => null })
  assert.equal(guardNoConn.denyNonLoopback({ headers: { host: '127.0.0.1:3082' } }, makeMockRes()), false)
  const resDeny = makeMockRes()
  assert.equal(guardNoConn.denyNonLoopback({ headers: { host: 'evil.example' } }, resDeny), true)
  assert.equal(resDeny.statusCode, 403)

  // 宿主 connection.requestRejection 抛异常时回退到本地 hostGuard（不放行未信任来源）
  const guardThrow = createScopedHostGuard({}, { getConnection: () => ({ requestRejection() { throw new Error('boom') } }) })
  const resThrowDeny = makeMockRes()
  assert.equal(guardThrow.denyNonLoopback({ headers: { host: 'evil.example' } }, resThrowDeny), true)
  assert.equal(resThrowDeny.statusCode, 403)
  assert.equal(guardThrow.denyNonLoopback({ headers: { host: '127.0.0.1:3082' } }, makeMockRes()), false)
})

test('apply(ctx): 继承 DSH_HOME 并经由宿主 connection.requestRejection 鉴权 /dsh-memes-api', async () => {
  const customDshHome = mkdtempSync(join(tmpdir(), 'dsh-meme-dshhome-'))
  const prevMeme = process.env.DSH_MEME_HOME
  const prevDsh = process.env.DSH_HOME
  delete process.env.DSH_MEME_HOME
  process.env.DSH_HOME = customDshHome

  const disposers = []
  try {
    writeFileSync(join(customDshHome, 'dsh-expression.json'), JSON.stringify({ layoutMode: 'stacked' }, null, 2))

    const routes = new Map()
    const services = {
      tools: { register: () => () => {} },
      webServer: {
        register(def) {
          routes.set(def.path, def)
          return () => routes.delete(def.path)
        },
        tapIndex() { return () => {} },
      },
      connection: {
        requestRejection: (req) => (req.headers.host === 'dsh.example.com' ? undefined : 403),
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

    const apiRoute = routes.get('/dsh-memes-api')
    assert.ok(apiRoute)

    const allowedRes = makeMockRes()
    await apiRoute.handler(makeMockReq({ host: 'dsh.example.com' }), allowedRes)
    assert.equal(allowedRes.statusCode, 200)
    const payload = allowedRes.json()
    assert.equal(payload.ok, true)
    assert.equal(payload.layoutMode, 'stacked')
    assert.equal(existsSync(join(customDshHome, 'dsh-expression.json')), true)

    const blockedRes = makeMockRes()
    await apiRoute.handler(makeMockReq({ host: 'untrusted.example' }), blockedRes)
    assert.equal(blockedRes.statusCode, 403)
  } finally {
    for (const d of disposers) {
      try { d() } catch { /* ignore */ }
    }
    if (prevMeme === undefined) delete process.env.DSH_MEME_HOME
    else process.env.DSH_MEME_HOME = prevMeme
    if (prevDsh === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevDsh
    rmSync(customDshHome, { recursive: true, force: true })
  }
})
