/**
 * Issue #83 回归测试：Windows 下目录浏览器支持切换 C 盘以外的磁盘（D:\、E:\…）。
 */
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { createPackHandlers, DRIVES_ROOT, listWindowsDrives } from '../src/server/http/api-handlers/packs.js'

const tmpRoot = mkdtempSync(join(tmpdir(), 'dsh-meme-issue83-'))
const subDir = join(tmpRoot, 'alpha')
mkdirSync(subDir, { recursive: true })

after(() => {
  rmSync(tmpRoot, { recursive: true, force: true })
})

function makeHandlers({ platform = 'win32', drives = ['C:\\', 'D:\\', 'E:\\'] } = {}) {
  const written = []
  const handlers = createPackHandlers({
    platform,
    listDrives: () => drives,
    registry: { invalidate() {}, invalidateAll() {} },
    settingsStore: { read: () => ({}), write: (patch) => written.push(patch) },
    activeStore: { root: tmpRoot, list: () => ({ memes: [] }) },
    packsDirNow: () => tmpRoot,
    activePackId: () => 'dafeiyu-001',
    listAllPacks: () => [],
    packPayload: () => ({ packs: [], packsDir: tmpRoot }),
    reloadMemeStore() {},
    enablePack() {},
    jobManager: {},
  })
  return { handlers, written }
}

test('#83 listWindowsDrives: 枚举 A–Z 盘符并容错跳过异常盘符', () => {
  const found = listWindowsDrives((root) => {
    if (root === 'B:\\') throw new Error('device not ready')
    return root === 'C:\\' || root === 'D:\\' || root === 'F:\\'
  })
  assert.deepEqual(found, ['C:\\', 'D:\\', 'F:\\'])
})

test('#83 browse(Windows): 返回全部可用盘符、面包屑带「此电脑」，盘符根 parent 指向 __drives__', () => {
  const { handlers } = makeHandlers({ platform: 'win32', drives: ['C:\\', 'D:\\', 'E:\\'] })

  // 1) 普通目录包含 drives 列表与「此电脑」首段面包屑
  const cur = handlers.browse({ path: tmpRoot })
  assert.equal(cur.ok, true)
  assert.equal(cur.isDrivesRoot, false)
  assert.deepEqual(cur.drives, ['C:\\', 'D:\\', 'E:\\'])
  assert.equal(cur.breadcrumbs[0].path, DRIVES_ROOT)
  assert.equal(cur.breadcrumbs[0].name, '此电脑')
  assert.ok(cur.entries.some((e) => e.name === 'alpha'))

  // 2) 进入虚拟「此电脑」视图，列出所有磁盘（含非 C 盘）
  const rootView = handlers.browse({ path: DRIVES_ROOT })
  assert.equal(rootView.ok, true)
  assert.equal(rootView.isDrivesRoot, true)
  assert.equal(rootView.path, '')
  assert.equal(rootView.parent, '')
  assert.deepEqual(rootView.entries.map((e) => e.path), ['C:\\', 'D:\\', 'E:\\'])
  assert.ok(rootView.entries.every((e) => e.isDrive === true))

  // 3) 到达实际盘符根（如 C:\）时，parent 为 __drives__，不再被锁死在当前盘
  let rootDir = tmpRoot
  while (dirname(rootDir) !== rootDir) rootDir = dirname(rootDir)
  const atDriveRoot = handlers.browse({ path: rootDir })
  assert.equal(atDriveRoot.ok, true)
  assert.equal(atDriveRoot.parent, DRIVES_ROOT, '盘符根的上一级必须指向 __drives__ 才能切到其他盘')
})

test('#83 browse(POSIX): 非 Windows 平台不注入虚拟盘符根，保持原行为', () => {
  const { handlers } = makeHandlers({ platform: 'linux', drives: [] })
  const cur = handlers.browse({ path: tmpRoot })
  assert.equal(cur.ok, true)
  assert.deepEqual(cur.drives, [])
  assert.notEqual(cur.breadcrumbs[0].path, DRIVES_ROOT)
})

test('#83 setPacksDir: 拒绝将虚拟 __drives__ 保存为扫描目录，支持正常目录写入', () => {
  const { handlers, written } = makeHandlers({ platform: 'win32' })
  assert.throws(() => handlers.setPacksDir({ packsDir: DRIVES_ROOT }), /目录不能为空/)

  const target = join(tmpRoot, 'custom-packs-dir')
  const res = handlers.setPacksDir({ packsDir: target })
  assert.equal(res.ok, true)
  assert.equal(written.length, 1)
  assert.equal(written[0].packsDir, target)
})
