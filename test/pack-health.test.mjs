import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { SettingsStore } from '../src/server/config/settings-store.js'
import { createChannelDetector } from '../src/server/delivery/channel.js'
import {
  buildDiagnosticsReport,
  redactHomePath,
  redactSecrets,
  sanitizeUrlHostOnly,
} from '../src/server/http/diagnostics.js'
import { createCatalogService } from '../src/server/remote/catalog.js'
import { ensureSchemaV2 } from '../src/server/storage/migrations.js'
import { fixPackHealth, inspectPackHealth } from '../src/server/storage/health.js'
import { ensurePackAt } from '../src/server/storage/pack-ops.js'
import { PackRegistry } from '../src/server/storage/pack-registry.js'

const tmpRoot = mkdtempSync(join(tmpdir(), 'dsh-health-diag-'))

after(() => {
  try { rmSync(tmpRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }) } catch { /* 忽略 */ }
})

function renameRoundtrip(dir) {
  const renamed = dir + '-ren'
  renameSync(dir, renamed)
  renameSync(renamed, dir)
}

function makePng(tagBytes) {
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.from(tagBytes),
  ])
}

// ---- 1. inspectPackHealth & fixPackHealth ----

test('inspectPackHealth: 准确检出精确重复、描述撞名、弱描述、同 tag 模板噪音、失效记录与未入库文件', () => {
  const packDir = join(tmpRoot, 'audit-pack')
  ensurePackAt(packDir, { id: 'audit-pack', name: '体检测试库' })

  const dupPayload = makePng('exact-duplicate-payload-0001')
  const sameSizeDiffPayload = makePng('exact-different-payload-9999') // 长度与 dupPayload 完全相同但字节不同
  assert.equal(dupPayload.byteLength, sameSizeDiffPayload.byteLength)

  const writeImg = (rel, buf) => {
    const full = join(packDir, rel)
    mkdirSync(dirname(full), { recursive: true })
    writeFileSync(full, buf)
  }

  // 2 张精确重复图 + 1 张同大小不同内容图
  writeImg('memes/happy/dup1.png', dupPayload)
  writeImg('memes/happy/dup2.png', dupPayload)
  writeImg('memes/happy/diff-same-size.png', sameSizeDiffPayload)

  // 5 张同 tag 组内模板噪音图（daily >=5，70%+ 含 摸鱼 吃饭 围观）
  writeImg('memes/daily/d1.png', makePng('d1-unique-a'))
  writeImg('memes/daily/d2.png', makePng('d2-unique-bb'))
  writeImg('memes/daily/d3.png', makePng('d3-unique-ccc'))
  writeImg('memes/daily/d4.png', makePng('d4-unique-dddd'))
  writeImg('memes/daily/d5.png', makePng('d5-unique-eeeee'))

  // 1 张磁盘存在但未入库的图片 + 1 个隐藏文件（应忽略）
  writeImg('memes/sad/unindexed.png', makePng('unindexed-disk-file'))
  writeImg('.hidden.png', makePng('hidden-should-ignore'))

  const db = new DatabaseSync(join(packDir, 'index.db'))
  try {
    ensureSchemaV2(db)
    const ins = db.prepare(
      'INSERT INTO memes (path, tag, file_name, caption, keywords, mtime, captioned_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    )
    // 精确重复 + 描述撞名（含空格与大小写差异）
    ins.run('memes/happy/dup1.png', 'happy', 'dup1.png', '开心   比心耶', '开心 比心', 1, 1)
    ins.run('memes/happy/dup2.png', 'happy', 'dup2.png', ' 开心 比心耶 ', '开心 比心', 1, 1)
    // 弱描述（<=4 字）+ 缺少关键词
    ins.run('memes/happy/diff-same-size.png', 'happy', 'diff-same-size.png', '好耶', '', 1, 1)
    // 同 tag 模板噪音（d1 的 caption 印证了「喝水」，其余不应保留）
    ins.run('memes/daily/d1.png', 'daily', 'd1.png', '端起杯子喝水中', '喝水 摸鱼 吃饭 围观', 1, 1)
    ins.run('memes/daily/d2.png', 'daily', 'd2.png', '看书认真学习中', '看书 喝水 摸鱼 吃饭 围观', 1, 1)
    ins.run('memes/daily/d3.png', 'daily', 'd3.png', '打开折扇扇风中', '折扇 喝水 摸鱼 吃饭 围观', 1, 1)
    ins.run('memes/daily/d4.png', 'daily', 'd4.png', '插电努力充电中', '充电 喝水 摸鱼 吃饭 围观', 1, 1)
    ins.run('memes/daily/d5.png', 'daily', 'd5.png', '头顶弹出新通知', '通知 喝水 摸鱼 吃饭 围观', 1, 1)
    // 失效记录（磁盘无此文件）+ 空描述
    ins.run('memes/angry/ghost.png', 'angry', 'ghost.png', '', '生气', 1, 1)
    // 给失效记录也塞一条向量，验证修复时同步清理
    db.prepare('INSERT INTO meme_embeddings (path, model, text_hash, dim, vector, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run('memes/angry/ghost.png', 'bge-m3', 'abc', 2, Buffer.alloc(8), 1)
  } finally {
    db.close()
  }

  const report = inspectPackHealth(packDir, 'audit-pack')
  assert.equal(report.packId, 'audit-pack')
  assert.equal(report.total, 9)

  // 1) 精确重复：只把 dup1 & dup2 归为一组，不误报同大小不同字节的 diff-same-size.png
  assert.equal(report.stats.exactDuplicates, 1)
  assert.deepEqual(report.exactDuplicates[0].paths, ['memes/happy/dup1.png', 'memes/happy/dup2.png'])

  // 2) 描述撞名：归一化后匹配 dup1 & dup2（不含空描述）
  assert.equal(report.stats.captionDuplicates, 1)
  assert.deepEqual(report.captionDuplicates[0].paths, ['memes/happy/dup1.png', 'memes/happy/dup2.png'])

  // 3) 弱描述 / 缺关键词：diff-same-size.png（short_caption + missing_keywords）与 ghost.png（empty_caption）
  assert.equal(report.stats.weakCaptions, 2)
  const weakDiff = report.weakCaptions.find((w) => w.path === 'memes/happy/diff-same-size.png')
  assert.ok(weakDiff && weakDiff.reasons.includes('short_caption') && weakDiff.reasons.includes('missing_keywords'))
  const weakGhost = report.weakCaptions.find((w) => w.path === 'memes/angry/ghost.png')
  assert.ok(weakGhost && weakGhost.reasons.includes('empty_caption'))

  // 4) 模板噪音词
  assert.ok(report.stats.boilerplateCount >= 4)
  assert.equal(report.boilerplateGroups.length, 1)
  assert.equal(report.boilerplateGroups[0].tag, 'daily')
  assert.ok(report.boilerplateGroups[0].words.includes('摸鱼'))
  assert.equal(report.boilerplateGroups[0].affectedRows, 5)

  // 5) 失效记录
  assert.equal(report.stats.deadRows, 1)
  assert.equal(report.deadRows[0].path, 'memes/angry/ghost.png')

  // 6) 未入库磁盘图片（忽略 .hidden.png）
  assert.equal(report.stats.unindexedFiles, 1)
  assert.deepEqual(report.unindexedFiles, ['memes/sad/unindexed.png'])

  // 只读体检后立即验证 Windows #43 零句柄锁
  renameRoundtrip(packDir)

  // ---- 安全修复（默认清理噪音 + 失效记录，绝不删除任何重复图片文件！）----
  const fix1 = fixPackHealth(packDir, {
    pruneBoilerplate: true,
    removeDeadRows: true,
    indexNewFiles: false,
  })
  assert.equal(fix1.removedDead, 1)
  assert.equal(fix1.prunedKeywords, 5)
  assert.equal(fix1.indexedNew, 0)

  // 关键安全不变量：重复图片文件与记录全部完好无损！
  assert.equal(existsSync(join(packDir, 'memes/happy/dup1.png')), true, '绝不能自动删除重复图片 1')
  assert.equal(existsSync(join(packDir, 'memes/happy/dup2.png')), true, '绝不能自动删除重复图片 2')

  // 验证 d1 的 caption 印证词「喝水」被保留，ghost 对应向量已同步清理
  const checkDb = new DatabaseSync(join(packDir, 'index.db'), { readOnly: true })
  try {
    const d1 = checkDb.prepare('SELECT keywords FROM memes WHERE path = ?').get('memes/daily/d1.png')
    const d2 = checkDb.prepare('SELECT keywords FROM memes WHERE path = ?').get('memes/daily/d2.png')
    assert.equal(d1.keywords, '喝水')
    assert.equal(d2.keywords, '看书')
    const embGhost = checkDb.prepare('SELECT 1 FROM meme_embeddings WHERE path = ?').get('memes/angry/ghost.png')
    assert.equal(embGhost, undefined, '失效记录对应的向量缓存行应同步移除')
  } finally {
    checkDb.close()
  }

  // 可选补录未入库磁盘图片
  const fix2 = fixPackHealth(packDir, {
    pruneBoilerplate: false,
    removeDeadRows: false,
    indexNewFiles: true,
  })
  assert.equal(fix2.indexedNew, 1)
  assert.equal(fix2.removedDead, 0)
  assert.equal(fix2.prunedKeywords, 0)

  // 再次体检确认问题全部清零，而重复图片依然完好供人工处理
  const afterReport = inspectPackHealth(packDir, 'audit-pack')
  assert.equal(afterReport.stats.deadRows, 0)
  assert.equal(afterReport.stats.boilerplateCount, 0)
  assert.equal(afterReport.stats.unindexedFiles, 0)
  assert.equal(afterReport.stats.exactDuplicates, 1, '重复图片只列示不删，复检仍在')

  renameRoundtrip(packDir)
})

// ---- 2. buildDiagnosticsReport 脱敏诊断报告 ----

test('buildDiagnosticsReport: 完整覆盖环境/图库/Embedding/镜像/OneBot，严格脱敏 API Key 与用户主目录', () => {
  const prevHome = process.env.DSH_MEME_HOME
  const fakeHome = join(tmpRoot, 'fake-user-home')
  const packsDir = join(fakeHome, '.dsh', 'meme-packs')
  const packDir = join(packsDir, 'my-pack')
  ensurePackAt(packDir, { id: 'my-pack', name: '我的图库' })

  // 构造一个真实存在的 OneBot session-state.json 账本
  const onebotFile = join(fakeHome, '.dsh', 'dsh-qq', 'session-state.json')
  mkdirSync(dirname(onebotFile), { recursive: true })
  writeFileSync(onebotFile, JSON.stringify({
    sessions: {
      'qq:123456:group:999999': 'sess-abc-1',
      'qq:123456:private:888888': 'sess-abc-2',
    },
  }))

  const secretKey = 'sk-super-secret-live-key-987654321'
  const settingsStore = new SettingsStore(join(fakeHome, '.dsh', 'dsh-expression.json'))
  settingsStore.write({
    packsDir,
    packId: 'my-pack',
    enabledPacks: ['my-pack'],
    locale: 'en',
    sendMode: 'image',
    sendGear: 'active',
    layoutMode: 'stacked',
    qqSendResize: true,
    qqSendEdge: 400,
    allowLanAccess: true,
    remoteDirUrl: 'https://user:mirrorpass@mirror.example.com:8443/catalog.json?token=mirrorsecret',
    embeddingEnabled: true,
    embeddingBaseUrl: 'https://embuser:embpass@emb.example.com:8443/v1?api_key=querysecret',
    embeddingApiKey: secretKey,
    embeddingModel: 'text-embedding-3-small',
  })

  process.env.DSH_MEME_HOME = fakeHome
  try {
    const registry = new PackRegistry({ bundledDir: () => join(tmpRoot, 'no-bundled-diag') })
    const fakeCtx = {
      get(name) {
        if (name === 'dshIm') return { active: true }
        if (name === 'dshRemote') return { listConnectedClients: () => [{ id: 'phone-1' }] }
        return null
      },
    }
    const channelDetector = createChannelDetector(fakeCtx, { onebotStateFile: onebotFile })
    const catalogService = createCatalogService({ settingsStore })
    catalogService.setPreferredMirrorPrefix('https://ghfast.top/https://raw.githubusercontent.com/')

    const { report, text } = buildDiagnosticsReport({
      pluginVersion: '0.2.0',
      settingsStore,
      registry,
      activePackId: 'my-pack',
      channelDetector,
      sharpStatus: () => true,
      catalogService,
      packsDirNow: () => packsDir,
    })

    // 关键字段完整性
    assert.equal(report.pluginVersion, '0.2.0')
    assert.equal(report.nodeVersion, process.version)
    assert.equal(report.sharp, 'available')
    assert.equal(report.packs.total, 1)
    assert.equal(report.packs.enabled, 1)
    assert.equal(report.packs.activePackId, 'my-pack')
    assert.equal(report.embedding.enabled, true)
    assert.equal(report.embedding.configured, true)
    assert.equal(report.embedding.host, 'https://emb.example.com:8443')
    assert.equal(report.embedding.model, 'text-embedding-3-small')
    assert.equal(report.embedding.hasApiKey, true)
    assert.equal(report.mirror.mode, 'custom:https://mirror.example.com:8443')
    assert.equal(report.mirror.preferredMirrorHost, 'https://ghfast.top')
    assert.equal(report.channels.hasImDelivery, true)
    assert.equal(report.channels.onebotStateExists, true)
    assert.equal(report.channels.onebotSessionCount, 2)
    assert.equal(report.channels.remotePeerCount, 1)
    assert.equal(report.settings.locale, 'en')

    // 严格脱敏校验：绝不泄漏任何密钥、凭据、查询参数或真实用户主目录路径！
    const serialized = JSON.stringify(report) + '\n' + text
    assert.equal(serialized.includes(secretKey), false, '诊断报告绝不能包含明文 embeddingApiKey')
    assert.equal(serialized.includes('embpass'), false, 'Embedding URL 密码必须剥离')
    assert.equal(serialized.includes('querysecret'), false, 'Embedding URL 查询参数必须剥离')
    assert.equal(serialized.includes('mirrorpass'), false, '镜像 URL 密码必须剥离')
    assert.equal(serialized.includes('mirrorsecret'), false, '镜像 URL 查询参数必须剥离')
    assert.equal(serialized.includes(fakeHome), false, 'DSH_MEME_HOME 必须脱敏为 ~')
    assert.equal(serialized.includes(homedir()), false, '系统 homedir 必须脱敏为 ~')
    assert.ok(report.packs.packsDir.startsWith('~'), 'packsDir 应以 ~ 开头: ' + report.packs.packsDir)
    assert.ok(report.packs.list[0].path.startsWith('~'), '图库路径应以 ~ 开头: ' + report.packs.list[0].path)
    assert.ok(report.channels.onebotStateFile.startsWith('~'), 'OneBot 账本路径应以 ~ 开头')
    assert.match(text, /=== dsh-meme Diagnostics \(Redacted\) ===/)
    assert.match(text, /Embedding \(L4\): enabled/)
    assert.match(text, /onebot=present \(2 sessions\)/)

    // 独立工具函数边界测试
    assert.equal(sanitizeUrlHostOnly('https://u:p@host.io:9000/a/b?k=1'), 'https://host.io:9000')
    assert.equal(sanitizeUrlHostOnly('file:///etc/passwd'), '')
    assert.equal(redactHomePath(join(fakeHome, 'foo', 'bar')).startsWith('~'), true)
    const scrubbed = redactSecrets('Bearer abcdef12345 sk-1234567890ab ?api_key=xyz999 mySecretVal', ['mySecretVal'])
    assert.equal(scrubbed.includes('abcdef12345'), false)
    assert.equal(scrubbed.includes('sk-1234567890ab'), false)
    assert.equal(scrubbed.includes('xyz999'), false)
    assert.equal(scrubbed.includes('mySecretVal'), false)
  } finally {
    if (prevHome === undefined) delete process.env.DSH_MEME_HOME
    else process.env.DSH_MEME_HOME = prevHome
  }
})
