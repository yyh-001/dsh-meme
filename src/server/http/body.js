/**
 * HTTP 请求体安全读取与 JSON 响应辅助。
 *
 * 相比旧版 `index.js` 中的 `readBody`：
 * - 超出 `maxBytes` 时立即摘除监听器并暂停/销毁底层流，避免继续消费攻击者大包；
 * - 监听 `aborted` 与 `close`，客户端中途断连时及时 reject，防止 Promise 永久挂起；
 * - 统一 `settled` 守卫，避免多次 settle。
 */

function formatLimit(bytes) {
  if (bytes >= 1024 * 1024 && bytes % (1024 * 1024) === 0) return (bytes / (1024 * 1024)) + 'MB'
  if (bytes >= 1024 && bytes % 1024 === 0) return (bytes / 1024) + 'KB'
  return bytes + 'B'
}

/**
 * 读取 HTTP 请求体为 UTF-8 字符串，带字节上限与流中断清理。
 * @param {import('node:http').IncomingMessage | import('node:events').EventEmitter} req
 * @param {number} [maxBytes=33554432] 默认 32MB
 * @returns {Promise<string>}
 */
export function readBody(req, maxBytes = 32 * 1024 * 1024) {
  const limit = Number.isFinite(maxBytes) && maxBytes > 0 ? Math.floor(maxBytes) : 32 * 1024 * 1024
  return new Promise((resolve, reject) => {
    const chunks = []
    let total = 0
    let settled = false

    const off = (event, fn) => {
      if (typeof req.off === 'function') req.off(event, fn)
      else if (typeof req.removeListener === 'function') req.removeListener(event, fn)
    }

    const cleanup = () => {
      off('data', onData)
      off('end', onEnd)
      off('error', onError)
      off('aborted', onAborted)
      off('close', onClose)
    }

    const fail = (err, destroyStream = false) => {
      if (settled) return
      settled = true
      cleanup()
      if (destroyStream) {
        try { if (typeof req.pause === 'function') req.pause() } catch { /* ignore */ }
        try { if (typeof req.destroy === 'function') req.destroy() } catch { /* ignore */ }
      }
      reject(err)
    }

    const onData = (chunk) => {
      if (settled) return
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk))
      total += buf.length
      if (total > limit) {
        fail(new Error(`请求体过大(>${formatLimit(limit)})`), true)
        return
      }
      chunks.push(buf)
    }

    const onEnd = () => {
      if (settled) return
      settled = true
      cleanup()
      resolve(Buffer.concat(chunks).toString('utf8'))
    }

    const onError = (err) => {
      fail(err instanceof Error ? err : new Error(String(err)))
    }

    const onAborted = () => {
      fail(new Error('请求已中止'))
    }

    const onClose = () => {
      // 正常结束的请求先触发 end（settled 已为 true）；未触发 end 就关闭说明对端中途断连
      if (!settled) fail(new Error('连接在请求体完成前关闭'))
    }

    req.on('data', onData)
    req.on('end', onEnd)
    req.on('error', onError)
    req.on('aborted', onAborted)
    req.on('close', onClose)
  })
}

/** 发送无缓存 UTF-8 JSON 响应。 */
export function sendJson(res, obj, status = 200) {
  const body = JSON.stringify(obj)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  res.end(body)
}
