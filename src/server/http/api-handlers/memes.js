/**
 * 管理 API — 表情条目领域处理器：
 * `recognize`, `upload`（S4 加固：8MB 上限 + 魔数嗅探）, `scanPack`（事务批写）, `update`, `delete`, `deleteTag`。
 */
import { existsSync, mkdirSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { IMAGE_EXTS, ROUTE } from '../../../shared/constants.js'
import { recognizeImageBytes } from '../../media/recognize.js'
import { MIME, extByMime, sniffImageMime } from '../../media/sniff.js'
import { movePackEntries, scanRowFor, walkPackImages } from '../../storage/pack-ops.js'
import { openIndexWriter, runInTransaction } from '../../storage/sqlite-store.js'
import { USER_PACK_ID, USER_PACK_NAME } from '../../tools/learn-meme.js'

const VALID_TAG_RE = /^[a-z0-9_-]+$/
const UPLOAD_MAX_BYTES = 8 * 1024 * 1024

export function createMemeHandlers(deps) {
  const {
    ctx,
    registry,
    activeStore,
    getAdminDb,
    listAllPacks,
    packPayload,
    writeTarget,
    ensureUserPack,
    isVolatileRoot,
    volatileNote,
    recognizeSelection,
  } = deps

  return {
    async recognize(body) {
      const fileName = String(body.fileName || '').trim()
      const data = String(body.dataBase64 || '')
      if (!data) throw new Error('缺少图片数据')
      const buf = Buffer.from(data, 'base64')
      if (buf.byteLength === 0 || buf.byteLength > UPLOAD_MAX_BYTES) {
        throw new Error('图片大小超限(≤8MB)')
      }
      const ext = fileName.includes('.') ? '.' + fileName.split('.').pop().toLowerCase() : ''
      if (!IMAGE_EXTS.includes(ext)) throw new Error('仅支持 jpg/png/gif/webp')
      const sniffed = sniffImageMime(buf)
      const sel = recognizeSelection()
      const r = await recognizeImageBytes(
        ctx.get && ctx.get('llm'),
        ctx.get && ctx.get('attachments'),
        sel,
        buf,
        sniffed || MIME[ext.slice(1)] || 'image/jpeg',
        fileName,
      )
      if (!r.tag || !VALID_TAG_RE.test(r.tag)) throw new Error('AI 未识别出有效分类,请手动选择')
      return { ok: true, tag: r.tag, caption: r.caption, keywords: r.keywords, animation: r.animation || null }
    },

    upload(body) {
      const tag = String(body.tag || '').trim().toLowerCase()
      const fileName = String(body.fileName || '').trim()
      const data = String(body.dataBase64 || '')
      const caption = String(body.caption || '').trim().slice(0, 200)
      const keywords = String(body.keywords || '').trim().slice(0, 200)
      if (!tag || !VALID_TAG_RE.test(tag)) throw new Error('tag 只能是小写字母/数字/-/_')
      const ext = fileName.includes('.') ? '.' + fileName.split('.').pop().toLowerCase() : ''
      if (!IMAGE_EXTS.includes(ext)) throw new Error('仅支持 jpg/png/gif/webp')
      if (!data) throw new Error('缺少图片数据')

      // S4 安全加固：补齐 8MB 字节上限与魔数格式校验
      const buf = Buffer.from(data, 'base64')
      if (buf.byteLength === 0 || buf.byteLength > UPLOAD_MAX_BYTES) {
        throw new Error('图片大小超限(≤8MB)')
      }
      const sniffed = sniffImageMime(buf)
      if (!sniffed) {
        throw new Error('文件内容不是有效的 jpg/png/gif/webp 图片')
      }
      const finalExt = extByMime(sniffed) || ext

      const targetRoot = writeTarget()
      const redirected = resolve(targetRoot) !== resolve(activeStore.root)
      const name = Date.now() + '_' + Math.floor(Math.random() * 1000) + finalExt
      const rel = 'memes/' + tag + '/' + name
      mkdirSync(join(targetRoot, 'memes', tag), { recursive: true })
      writeFileSync(join(targetRoot, rel), buf)

      const adminDb = !redirected ? getAdminDb() : null
      if (adminDb) {
        adminDb.prepare('INSERT INTO memes (path, tag, file_name, caption, keywords, mtime, captioned_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
          .run(rel, tag, name, caption, keywords, Date.now(), Date.now())
      } else {
        const w = openIndexWriter(targetRoot)
        try {
          w.prepare('INSERT INTO memes (path, tag, file_name, caption, keywords, mtime, captioned_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
            .run(rel, tag, name, caption, keywords, Date.now(), Date.now())
        } finally {
          try { w.close() } catch { /* 已关闭 */ }
        }
      }

      registry.invalidate(targetRoot)
      if (redirected) registry.invalidate(USER_PACK_ID)
      activeStore.refresh()

      return {
        ok: true,
        meme: {
          path: rel,
          tag,
          file_name: name,
          caption,
          keywords,
          url: ROUTE + '/' + (redirected ? USER_PACK_ID + '/' : '') + rel,
        },
        ...(redirected ? packPayload() : {}),
        message: redirected
          ? '已上传到「' + USER_PACK_NAME + '」图库:' + volatileNote(activeStore.root) + ',收藏统一存这里'
          : '',
      }
    },

    scanPack(body) {
      const wanted = String(body.packId || '').trim()
      const packs = listAllPacks(false)
      const pack = packs.find((p) => p.id === (wanted || packPayload().packId))
      if (!pack) throw new Error('图库不存在: ' + (wanted || '(当前)'))

      const snap = registry.getSnapshot(pack.path, { id: pack.id, source: pack.source, includeSize: false })
      const known = snap ? snap.rows.map((m) => m.path) : []
      const knownSet = new Set(known)
      const fresh = walkPackImages(pack.path).filter((relPath) => !knownSet.has(relPath))
      const stale = known.filter((relPath) => !existsSync(join(pack.path, relPath)))

      let relocated = 0
      if (fresh.length || stale.length) {
        const w = openIndexWriter(pack.path)
        try {
          runInTransaction(w, (tx) => {
            if (fresh.length) {
              const insert = tx.prepare('INSERT OR IGNORE INTO memes (path, tag, file_name, caption, keywords, mtime, captioned_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
              for (const relPath of fresh) {
                const row = scanRowFor(relPath)
                let mtime = Date.now()
                try { mtime = statSync(join(pack.path, relPath)).mtimeMs } catch { /* 用当前时间 */ }
                insert.run(row.path, row.tag, row.file_name, row.caption, '', mtime, null)
              }
            }
            if (stale.length) {
              const del = tx.prepare('DELETE FROM memes WHERE path = ?')
              for (const relPath of stale) del.run(relPath)
            }
          })
        } finally {
          try { w.close() } catch { /* 已关闭 */ }
        }
      }

      if (fresh.length && isVolatileRoot(pack.path)) {
        const moved = movePackEntries(pack.path, ensureUserPack(), fresh)
        relocated = moved.moved.length
        registry.invalidate(USER_PACK_ID)
      }
      registry.invalidate(pack.id)
      if (resolve(pack.path) === resolve(activeStore.root)) activeStore.refresh()

      const parts = []
      if (fresh.length) parts.push('新增 ' + fresh.length + ' 张')
      if (stale.length) parts.push('清理 ' + stale.length + ' 条失效记录(文件已改名或删除)')
      if (relocated) parts.push('已搬入「我的收藏」(' + volatileNote(pack.path) + ')')
      return {
        ok: true,
        added: fresh.length,
        pruned: stale.length,
        relocated,
        ...packPayload(),
        message: parts.length
          ? parts.join(';') + (fresh.length ? ';描述默认取文件名,可到图库里编辑' : '')
          : '没有变化:目录里的图片都已入索引,索引里的文件都还在',
      }
    },

    update(body) {
      const path = String(body.path || '')
      const row = activeStore.list().memes.find((m) => m.path === path)
      if (!row) throw new Error('未知路径: ' + path)
      const tag = body.tag != null ? String(body.tag).trim().toLowerCase() : row.tag
      if (!VALID_TAG_RE.test(tag)) throw new Error('tag 只能是小写字母/数字/-/_')
      const caption = body.caption != null ? String(body.caption).trim() : row.caption
      const keywords = body.keywords != null ? String(body.keywords).trim() : row.keywords
      getAdminDb().prepare('UPDATE memes SET tag = ?, caption = ?, keywords = ? WHERE path = ?')
        .run(tag, caption, keywords, path)
      registry.invalidate(activeStore.root)
      activeStore.refresh()
      return { ok: true }
    },

    delete(body) {
      const path = String(body.path || '')
      if (!activeStore.list().memes.some((m) => m.path === path)) throw new Error('未知路径: ' + path)
      getAdminDb().prepare('DELETE FROM memes WHERE path = ?').run(path)
      registry.invalidate(activeStore.root)
      activeStore.refresh()
      try { unlinkSync(join(activeStore.root, path)) } catch { /* 文件已不存在 */ }
      return { ok: true }
    },

    deleteTag(body) {
      const tag = String(body.tag || '').trim().toLowerCase()
      if (!tag || !VALID_TAG_RE.test(tag)) throw new Error('tag 只能是小写字母/数字/-/_')
      const n = getAdminDb().prepare('DELETE FROM memes WHERE tag = ?').run(tag).changes
      registry.invalidate(activeStore.root)
      activeStore.refresh()
      rmSync(join(activeStore.root, 'memes', tag), { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
      return { ok: true, deleted: n }
    },
  }
}
