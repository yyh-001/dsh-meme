/**
 * HTTP 安全层（实例级 HostGuard、ADR-003 局域网分权、Origin 同源）、
 * readBody 流安全清理、以及远程拉取 SSRF 防护单元测试。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { createServer } from 'node:http'

import {
  createHostGuard,
  LAN_ADMIN_ONLY_OPS,
  isLanAdminOnlyOp,
  isSameOrigin,
  denyCrossOrigin,
  hostNameOf,
  addTrustedHosts,
  hostIsTrusted,
  hostIsLoopback,
  hostIsLocalLan,
  denyNonLoopback,
  denyAdminNonLoopback,
} from '../src/server/http/security.js'
import { readBody, sendJson } from '../src/server/http/body.js'
import { isPrivateOrLoopbackHost, assertSafeRemoteUrl, safeFetch } from '../src/server/remote/ssrf.js'

const makeReq = (host, origin) => ({
  headers: {
    ...(host === undefined ? {} : { host }),
    ...(origin === undefined ? {} : { origin }),
  },
})

const makeRes = () => ({
  statusCode: null,
  headers: null,
  body: '',
  writeHead(status, headers) {
    this.statusCode = status
    this.headers = headers
  },
  end(chunk) {
    if (chunk !== undefined) this.body += String(chunk)
  },
})

// ---- 1. createHostGuard 实例隔离与白名单 ----

test('createHostGuard:实例之间完全隔离,不互相污染(B4)', () => {
  const g1 = createHostGuard()
  const g2 = createHostGuard()

  g1.addTrustedHosts(['proxy-a.example.com', 'https://*.a.trycloudflare.com/path'])
  assert.equal(g1.hostIsTrusted(makeReq('proxy-a.example.com:443')), true)
  assert.equal(g1.hostIsTrusted(makeReq('foo.a.trycloudflare.com')), true)

  // g2 与默认模块守卫不受 g1 影响
  assert.equal(g2.hostIsTrusted(makeReq('proxy-a.example.com')), false)
  assert.equal(g2.hostIsTrusted(makeReq('foo.a.trycloudflare.com')), false)
  assert.equal(hostIsTrusted(makeReq('proxy-a.example.com')), false)
})

test('createHostGuard:精确项、一级后缀通配、非法通配与回环/LAN 判定一致', () => {
  const g = createHostGuard()
  g.addTrustedHosts('env.example.com:8443,*.trycloudflare.com,*,**.bad.example.com,a.*.example.com,[::2]')

  assert.equal(g.hostIsTrusted(makeReq('ENV.EXAMPLE.COM.')), true)
  assert.equal(g.hostIsTrusted(makeReq('[::2]:2233')), true)
  assert.equal(g.hostIsTrusted(makeReq('abc.trycloudflare.com:443')), true)
  assert.equal(g.hostIsTrusted(makeReq('trycloudflare.com')), false, '通配不匹配裸后缀')
  assert.equal(g.hostIsTrusted(makeReq('a.b.trycloudflare.com')), false, '通配不匹配多级子域')
  assert.equal(g.hostIsTrusted(makeReq('evil-trycloudflare.com')), false, '前缀混淆不匹配')
  assert.equal(g.hostIsTrusted(makeReq('*.trycloudflare.com')), false, '字面量 * 不匹配')
  assert.equal(g.hostIsTrusted(makeReq('x.bad.example.com')), false, '非法通配被忽略')

  assert.equal(hostNameOf('https://Trail.Example.com:8443/foo/bar'), 'trail.example.com')
  assert.equal(g.hostIsLoopback(makeReq('127.0.0.1:3999')), true)
  assert.equal(g.hostIsLoopback(makeReq('localhost')), true)
  assert.equal(g.hostIsLoopback(makeReq('[::1]:3999')), true)
  assert.equal(g.hostIsLoopback(makeReq(undefined)), true)
  assert.equal(g.hostIsLoopback(makeReq('192.168.1.50:3999')), false)

  assert.equal(g.hostIsLocalLan(makeReq('192.168.1.50:3999')), true)
  assert.equal(g.hostIsLocalLan(makeReq('10.0.0.2')), true)
  assert.equal(g.hostIsLocalLan(makeReq('172.16.0.1')), true)
  assert.equal(g.hostIsLocalLan(makeReq('172.32.0.1')), false)
  assert.equal(g.hostIsLocalLan(makeReq('[fe80::1]:3999')), true)
  assert.equal(g.hostIsLocalLan(makeReq('[fd00::1]:3999')), true)
  assert.equal(g.hostIsLocalLan(makeReq('8.8.8.8:3999')), false)
  assert.equal(g.hostIsLocalLan(makeReq('evil.com:3999')), false)
})

test('ADR-003 局域网分权:LAN 允许只读/非高危 op,默认拦截高危管理 op(403),回环与可信反代放行', () => {
  const g = createHostGuard()
  g.addTrustedHosts(['proxy.example.org', '*.trycloudflare.com'])

  const lanReq = makeReq('192.168.1.50:3999')
  const loopReq = makeReq('127.0.0.1:3999')
  const proxyReq = makeReq('proxy.example.org')
  const tunnelReq = makeReq('abc.trycloudflare.com')
  const evilReq = makeReq('evil.example.com')

  // allowLan=true 时普通只读/基础入口放行 LAN IP,但拒绝域名
  assert.equal(g.denyNonLoopback(lanReq, makeRes(), true), false)
  const evilRes = makeRes()
  assert.equal(g.denyNonLoopback(evilReq, evilRes, true), true)
  assert.equal(evilRes.statusCode, 403)
  assert.match(evilRes.body, /允许局域网访问图库/)
  assert.match(evilRes.body, /DSH_MEME_TRUSTED_HOSTS/)

  // 全部高危管理 op 在 LAN IP 下被 denyAdminNonLoopback 拦截
  const expectedAdminOps = [
    'browse', 'setAgentsMd', 'setPacksDir', 'setMemeRoot',
    'deleteMemePack', 'importMemePack', 'createMemePack', 'delete', 'deleteTag',
    'savePackBindings',
  ]
  for (const op of expectedAdminOps) {
    assert.equal(LAN_ADMIN_ONLY_OPS.has(op), true, op + ' 应在 LAN_ADMIN_ONLY_OPS 中')
    assert.equal(isLanAdminOnlyOp(op), true)

    const lanAdminRes = makeRes()
    assert.equal(g.denyAdminNonLoopback(lanReq, lanAdminRes, op), true, 'LAN 不得执行 ' + op)
    assert.equal(lanAdminRes.statusCode, 403)
    assert.match(lanAdminRes.body, new RegExp(op))

    // 回环与显式可信反代域名放行
    assert.equal(g.denyAdminNonLoopback(loopReq, makeRes(), op), false, '回环应允许 ' + op)
    assert.equal(g.denyAdminNonLoopback(proxyReq, makeRes(), op), false, '可信反代应允许 ' + op)
    assert.equal(g.denyAdminNonLoopback(tunnelReq, makeRes(), op), false, '通配可信反代应允许 ' + op)

    // 显式 allowLanAdmin=true 才放行 LAN IP,但仍拦截未信任域名
    assert.equal(g.denyAdminNonLoopback(lanReq, makeRes(), op, { allowLanAdmin: true }), false)
    assert.equal(g.denyAdminNonLoopback(evilReq, makeRes(), op, { allowLanAdmin: true }), true)
  }

  // 非高危 op（读根信息/排布/发图偏好）在 LAN IP 下不被管理闸门拦截
  for (const op of ['getMemeRoot', 'setLayoutMode', 'setPickerSendOnClick', 'setSendMode', 'remoteJobStatus']) {
    assert.equal(isLanAdminOnlyOp(op), false)
    assert.equal(g.denyAdminNonLoopback(lanReq, makeRes(), op), false, '非高危 op 应放行: ' + op)
  }

  // 不传 op 时按管理端点直接校验
  const rawRes = makeRes()
  assert.equal(g.denyAdminNonLoopback(lanReq, rawRes), true)
  assert.equal(rawRes.statusCode, 403)
  assert.equal(g.denyAdminNonLoopback(loopReq, makeRes()), false)
})

test('isSameOrigin & denyCrossOrigin & 模块级兼容导出', () => {
  assert.equal(isSameOrigin(makeReq('127.0.0.1:3999')), true, '无 Origin 放行')
  assert.equal(isSameOrigin(makeReq('127.0.0.1:3999', 'http://127.0.0.1:3999')), true)
  assert.equal(isSameOrigin(makeReq('Conf.Example.Org', 'https://conf.example.org')), true)
  assert.equal(isSameOrigin(makeReq('127.0.0.1:3999', 'http://evil.example.com')), false)
  assert.equal(isSameOrigin(makeReq('127.0.0.1:3999', 'not-a-url')), false)

  const res = makeRes()
  assert.equal(denyCrossOrigin(makeReq('127.0.0.1:3999', 'https://evil.example'), res), true)
  assert.equal(res.statusCode, 403)
  assert.match(res.body, /跨站请求被拒绝/)
  assert.equal(denyCrossOrigin(makeReq('127.0.0.1:3999', 'http://127.0.0.1:3999'), makeRes()), false)

  // 模块级默认守卫兼容导出
  addTrustedHosts('module-compat.example.test')
  assert.equal(hostIsTrusted(makeReq('module-compat.example.test')), true)
  assert.equal(hostIsLoopback(makeReq('localhost:3999')), true)
  assert.equal(hostIsLocalLan(makeReq('192.168.0.1:3999')), true)
  assert.equal(denyNonLoopback(makeReq('module-compat.example.test'), makeRes()), false)
  assert.equal(denyAdminNonLoopback(makeReq('192.168.0.1:3999'), makeRes(), 'browse'), true)
})

// ---- 2. readBody & sendJson ----

test('readBody:正常拼接多块 UTF-8 与 sendJson 输出格式', async () => {
  const req = new EventEmitter()
  const p = readBody(req, 1024)
  const full = Buffer.from(JSON.stringify({ msg: '你好表情包' }), 'utf8')
  // 故意从多字节 UTF-8 字符中间切开
  req.emit('data', full.subarray(0, 10))
  req.emit('data', full.subarray(10))
  req.emit('end')
  req.emit('close') // end 后再触发 close 不得干扰已 resolve 的 Promise
  const text = await p
  assert.deepEqual(JSON.parse(text), { msg: '你好表情包' })

  const res = makeRes()
  sendJson(res, { ok: true, count: 2 }, 201)
  assert.equal(res.statusCode, 201)
  assert.equal(res.headers['Content-Type'], 'application/json; charset=utf-8')
  assert.equal(res.headers['Cache-Control'], 'no-store')
  assert.deepEqual(JSON.parse(res.body), { ok: true, count: 2 })
})

test('readBody:超限时立即摘除监听、pause+destroy 流并 reject', async () => {
  const req = new EventEmitter()
  let paused = false
  let destroyed = false
  req.pause = () => { paused = true }
  req.destroy = () => { destroyed = true }

  const p = readBody(req, 16)
  req.emit('data', Buffer.alloc(10, 0x61))
  req.emit('data', Buffer.alloc(10, 0x62))
  await assert.rejects(p, /请求体过大\(>16B\)/)
  assert.equal(paused, true, '超限应暂停读取')
  assert.equal(destroyed, true, '超限应销毁流')
  assert.equal(req.listenerCount('data'), 0, '超限后应清理 data 监听器')
  assert.equal(req.listenerCount('close'), 0, '超限后应清理 close 监听器')
  assert.equal(req.listenerCount('aborted'), 0, '超限后应清理 aborted 监听器')
})

test('readBody:aborted / 提前 close / error 均及时 reject 且不挂起', async () => {
  const reqAbort = new EventEmitter()
  const pAbort = readBody(reqAbort, 1024)
  reqAbort.emit('data', Buffer.from('partial'))
  reqAbort.emit('aborted')
  await assert.rejects(pAbort, /中止/)
  assert.equal(reqAbort.listenerCount('data'), 0)

  const reqClose = new EventEmitter()
  const pClose = readBody(reqClose, 1024)
  reqClose.emit('data', Buffer.from('partial'))
  reqClose.emit('close')
  await assert.rejects(pClose, /关闭/)
  assert.equal(reqClose.listenerCount('close'), 0)

  const reqErr = new EventEmitter()
  const pErr = readBody(reqErr, 1024)
  reqErr.emit('error', new Error('socket reset'))
  await assert.rejects(pErr, /socket reset/)
})

// ---- 3. ssrf.js ----

test('isPrivateOrLoopbackHost:拦截回环/私网/云元数据/IPv6 映射/本地域名,放行公网地址', () => {
  const blocked = [
    '',
    'localhost',
    'LOCALHOST.',
    'sub.localhost',
    'printer.local',
    'metadata.google.internal',
    '0.0.0.0',
    '127.0.0.1',
    '127.255.255.254',
    '127.1',
    '0x7f000001',
    '2130706433',
    '10.0.0.1',
    '100.64.0.1',
    '169.254.169.254',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.1',
    '224.0.0.1',
    '255.255.255.255',
    '::',
    '::1',
    '[::1]',
    '0:0:0:0:0:0:0:1',
    'fc00::1',
    'fd12:3456::1',
    'fe80::1',
    '[fe80::1%eth0]',
    'ff02::1',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
    '[::ffff:a9fe:a9fe]',
    '::ffff:10.0.0.5',
    '::ffff:192.168.1.8',
  ]
  for (const h of blocked) {
    assert.equal(isPrivateOrLoopbackHost(h), true, '应拦截私网/本机主机: ' + JSON.stringify(h))
  }

  const allowed = [
    'github.com',
    'raw.githubusercontent.com',
    'cdn.jsdelivr.net',
    '8.8.8.8',
    '1.1.1.1',
    '172.32.0.1',
    '100.128.0.1',
    '192.169.0.1',
    '2606:4700:4700::1111',
    '::ffff:8.8.8.8',
  ]
  for (const h of allowed) {
    assert.equal(isPrivateOrLoopbackHost(h), false, '不应误伤公网主机: ' + h)
  }
})

test('assertSafeRemoteUrl:校验协议、私网阻断、allowPrivateHosts 与 allowedHosts 例外', () => {
  assert.throws(() => assertSafeRemoteUrl('file:///etc/passwd'), /http\(s\)/)
  assert.throws(() => assertSafeRemoteUrl('ftp://example.com/a.zip'), /http\(s\)/)
  assert.throws(() => assertSafeRemoteUrl('not a url'), /http\(s\)/)
  assert.throws(() => assertSafeRemoteUrl('http://127.0.0.1:8080/secret'), /私网或本机/)
  assert.throws(() => assertSafeRemoteUrl('http://169.254.169.254/latest/meta-data/'), /私网或本机/)
  assert.throws(() => assertSafeRemoteUrl('http://[::ffff:127.0.0.1]/admin'), /私网或本机/)

  // 公网地址通过
  assert.equal(assertSafeRemoteUrl('https://raw.githubusercontent.com/org/repo/main/catalog.json').hostname, 'raw.githubusercontent.com')

  // allowPrivateHosts 放行
  assert.equal(assertSafeRemoteUrl('http://127.0.0.1:3999/catalog.json', { allowPrivateHosts: true }).hostname, '127.0.0.1')

  // allowedHosts 仅放行显式白名单内网主机
  assert.equal(
    assertSafeRemoteUrl('http://192.168.1.10:8080/catalog.json', { allowedHosts: ['192.168.1.10'] }).hostname,
    '192.168.1.10',
  )
  assert.throws(
    () => assertSafeRemoteUrl('http://192.168.1.11:8080/catalog.json', { allowedHosts: ['192.168.1.10'] }),
    /私网或本机/,
  )

  // 环境变量 DSH_MEME_ALLOW_PRIVATE_REMOTE=1 生效
  const prev = process.env.DSH_MEME_ALLOW_PRIVATE_REMOTE
  process.env.DSH_MEME_ALLOW_PRIVATE_REMOTE = '1'
  try {
    assert.equal(assertSafeRemoteUrl('http://127.0.0.1:3999/ok').hostname, '127.0.0.1')
    // 显式传 false 优先级高于环境变量
    assert.throws(() => assertSafeRemoteUrl('http://127.0.0.1:3999/ok', { allowPrivateHosts: false }), /私网或本机/)
  } finally {
    if (prev === undefined) delete process.env.DSH_MEME_ALLOW_PRIVATE_REMOTE
    else process.env.DSH_MEME_ALLOW_PRIVATE_REMOTE = prev
  }
})

test('safeFetch:阻断私网直连与公网→localhost/元数据重定向,放行合法公网重定向并限制跳数', async () => {
  // ① 直连私网:发请求前即拦截,fetchImpl 0 次调用
  let calls = 0
  await assert.rejects(
    safeFetch('http://127.0.0.1:9999/internal', {
      allowPrivateHosts: false,
      fetchImpl: async () => { calls++; return new Response('nope') },
    }),
    /私网或本机/,
  )
  assert.equal(calls, 0)

  // ② 公网 302 跳转回 localhost / 169.254.169.254 / file://:在发起第二跳前阻断
  for (const evilTarget of [
    'http://127.0.0.1:3999/dsh-memes-api',
    'http://169.254.169.254/latest/meta-data/',
    'http://[::ffff:127.0.0.1]/secret',
    'file:///etc/passwd',
  ]) {
    const seen = []
    await assert.rejects(
      safeFetch('https://public.example.com/start', {
        allowPrivateHosts: false,
        fetchImpl: async (u, init) => {
          seen.push({ u, redirect: init.redirect })
          return new Response('', { status: 302, headers: { location: evilTarget } })
        },
      }),
      /私网或本机|http\(s\)/,
    )
    assert.equal(seen.length, 1, '不得向被阻断的重定向目标发起请求: ' + evilTarget)
    assert.equal(seen[0].redirect, 'manual', '底层 fetch 必须强制 redirect=manual')
  }

  // ③ 合法公网多跳重定向（含相对 Location、跨源剥离 Authorization、303 转 GET）
  const reqLog = []
  const okRes = await safeFetch('https://a.example.com/start', {
    method: 'POST',
    body: 'payload',
    headers: { Authorization: 'Bearer secret', 'X-Trace': '1' },
    allowPrivateHosts: false,
    fetchImpl: async (u, init) => {
      const h = new Headers(init.headers)
      reqLog.push({ u, method: init.method, body: init.body, auth: h.get('authorization'), trace: h.get('x-trace') })
      if (u === 'https://a.example.com/start') {
        return new Response('', { status: 303, headers: { location: '/same-origin' } })
      }
      if (u === 'https://a.example.com/same-origin') {
        return new Response('', { status: 302, headers: { location: 'https://cdn.example.net/final.png' } })
      }
      return new Response('ok-body', { status: 200 })
    },
  })
  assert.equal(okRes.status, 200)
  assert.equal(await okRes.text(), 'ok-body')
  assert.equal(reqLog.length, 3)
  assert.equal(reqLog[1].method, 'GET', '303 重定向应切换为 GET')
  assert.equal(reqLog[1].body, undefined)
  assert.equal(reqLog[1].auth, 'Bearer secret', '同源重定向保留 Authorization')
  assert.equal(reqLog[2].auth, null, '跨源重定向应剥离 Authorization')
  assert.equal(reqLog[2].trace, '1')

  // ④ 超过 maxRedirects 限制抛错
  await assert.rejects(
    safeFetch('https://loop.example.com/0', {
      allowPrivateHosts: false,
      maxRedirects: 2,
      fetchImpl: async (u) => {
        const n = Number(u.split('/').pop()) + 1
        return new Response('', { status: 302, headers: { location: 'https://loop.example.com/' + n } })
      },
    }),
    /重定向次数超过上限\(2\)/,
  )
})

test('safeFetch:真实本地 HTTP fixture 验证 allowPrivateHosts 开关与重定向跟随', async () => {
  const srv = createServer((req, res) => {
    if (req.url === '/redir') {
      res.writeHead(302, { Location: '/ok' })
      res.end()
      return
    }
    res.writeHead(200, { 'Content-Type': 'text/plain' })
    res.end('fixture-ok')
  })
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok))
  const url = `http://127.0.0.1:${srv.address().port}/redir`
  try {
    await assert.rejects(safeFetch(url, { allowPrivateHosts: false }), /私网或本机/)
    const res = await safeFetch(url, { allowPrivateHosts: true, timeoutMs: 5000 })
    assert.equal(res.status, 200)
    assert.equal(await res.text(), 'fixture-ok')
  } finally {
    srv.close()
  }
})
