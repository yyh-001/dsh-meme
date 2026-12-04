/**
 * 远程资源下载器：清单 JSON（≤2MB）、图库 ZIP 归档（流式进度 + SHA-256 + ≤200MB）、单张图片（≤8MB）。
 *
 * SSRF 防护（S3）：
 * - 默认全程走 `safeFetch` + `assertSafeRemoteUrl`，在发出任何网络请求前先校验 URL 协议与目标主机，
 *   并在每一跳重定向重新校验，阻止访问本机/私网/云元数据服务；
 * - 内网自建图库或本地 HTTP fixture 测试（如 `test/remote-pack.test.mjs`、`test/remote-mirror.test.mjs`、
 *   `test/issue-65.test.mjs` 在 `127.0.0.1` 启 mock 服务器）可通过显式传入 `allowPrivateHosts: true`、
 *   `config.allowPrivateRemote: true`、`allowedHosts` 或设置环境变量 `DSH_MEME_ALLOW_PRIVATE_REMOTE=1` 放行。
 */
import { createHash } from 'node:crypto'
import { remoteMirrors } from '../../shared/mirrors.js'
import { shortFetchError } from './catalog.js'
import { assertSafeRemoteUrl, safeFetch } from './ssrf.js'

export const REMOTE_MANIFEST_MAX = 2 * 1024 * 1024
export const REMOTE_IMAGE_MAX = 8 * 1024 * 1024
export const REMOTE_ARCHIVE_MAX = 200 * 1024 * 1024

/**
 * 创建远程下载器实例。
 *
 * @param {object} [options]
 * @param {(url: string) => string[]} [options.assetMirrors] 镜像候选生成函数（默认 `remoteMirrors`）
 * @param {(url: string, init?: object) => Promise<Response>} [options.fetcher] 自定义 fetch（测试注入用）
 * @param {boolean} [options.allowPrivateHosts] 是否允许访问私网/本机地址
 * @param {Iterable<string> | string} [options.allowedHosts] 允许访问的特定内网主机白名单
 * @param {object} [options.config] 插件配置（支持 `config.allowPrivateRemote === true`）
 */
export function createRemoteDownloader({
  assetMirrors = remoteMirrors,
  fetcher,
  allowPrivateHosts,
  allowedHosts,
  config = {},
} = {}) {
  const ssrfOpts = () => ({
    allowPrivateHosts: allowPrivateHosts !== undefined
      ? allowPrivateHosts
      : (config && config.allowPrivateRemote === true ? true : undefined),
    allowedHosts,
  })

  const doFetch = typeof fetcher === 'function'
    ? fetcher
    : (url, init) => safeFetch(url, { ...ssrfOpts(), ...init })

  /** 下载并解析远程清单 JSON（≤2MB，支持镜像回退）。 */
  const fetchRemoteJson = async (url) => {
    if (!/^https?:\/\//i.test(String(url || ''))) {
      throw new Error('清单地址必须是 http(s) 链接')
    }
    // 先校验原始目标，确保非 http(s) 与私网 SSRF 立即报错而不进入镜像循环
    assertSafeRemoteUrl(url, ssrfOpts())

    let lastError = ''
    for (const u of assetMirrors(url)) {
      let res
      try {
        res = await doFetch(u, { signal: AbortSignal.timeout(15000) })
      } catch (error) {
        lastError = shortFetchError(error)
        continue
      }
      if (!res.ok) {
        lastError = 'HTTP ' + res.status
        continue
      }
      let text
      try {
        text = await res.text()
      } catch (error) {
        lastError = shortFetchError(error)
        continue
      }
      // 内容层面错误不换镜像
      if (text.length > REMOTE_MANIFEST_MAX) throw new Error('清单超过 2MB,拒绝处理')
      try {
        return JSON.parse(text)
      } catch {
        throw new Error('清单不是合法 JSON')
      }
    }
    throw new Error('清单下载失败: ' + (lastError || '未知错误'))
  }

  /**
   * 流式下载远程图库 ZIP 并校验 SHA-256（≤200MB）。
   * @param {string} url
   * @param {string} [expectedSha256]
   * @param {(gotBytes: number, totalBytes: number) => void} [onProgress]
   * @returns {Promise<{buf: Buffer, sha256: string}>}
   */
  const fetchRemoteArchive = async (url, expectedSha256, onProgress) => {
    if (!/^https?:\/\//i.test(String(url || ''))) {
      throw new Error('ZIP 地址必须是 http(s) 链接')
    }
    assertSafeRemoteUrl(url, ssrfOpts())

    const expected = String(expectedSha256 || '').trim().toLowerCase()
    if (expected && !/^[0-9a-f]{64}$/.test(expected)) {
      throw new Error('SHA-256 格式无效')
    }

    let lastError = ''
    let lastWasShaMismatch = false
    for (const u of assetMirrors(url)) {
      let res
      try {
        res = await doFetch(u, { signal: AbortSignal.timeout(360000) })
      } catch (error) {
        lastError = shortFetchError(error)
        lastWasShaMismatch = false
        continue
      }
      if (!res.ok) {
        lastError = 'HTTP ' + res.status
        lastWasShaMismatch = false
        continue
      }
      const declared = Number((res.headers && res.headers.get('content-length')) || 0)
      if (declared > REMOTE_ARCHIVE_MAX) throw new Error('ZIP 超过 200MB,拒绝处理')

      const chunks = []
      let size = 0
      try {
        if (res.body && typeof res.body[Symbol.asyncIterator] === 'function') {
          for await (const chunk of res.body) {
            size += chunk.length
            if (size > REMOTE_ARCHIVE_MAX) throw new Error('ZIP 大小超限(≤200MB)')
            chunks.push(Buffer.from(chunk))
            if (onProgress) onProgress(size, declared)
          }
        } else {
          const one = Buffer.from(await res.arrayBuffer())
          size = one.byteLength
          chunks.push(one)
        }
      } catch (error) {
        if (error instanceof Error && /大小超限/.test(error.message)) throw error
        lastError = shortFetchError(error)
        lastWasShaMismatch = false
        continue
      }

      const buf = Buffer.concat(chunks)
      if (buf.byteLength === 0 || buf.byteLength > REMOTE_ARCHIVE_MAX) {
        throw new Error('ZIP 大小超限(≤200MB)')
      }
      const actual = createHash('sha256').update(buf).digest('hex')
      if (expected && actual !== expected) {
        lastError = 'SHA-256 不一致'
        lastWasShaMismatch = true
        continue
      }
      return { buf, sha256: actual }
    }

    if (lastWasShaMismatch) {
      throw new Error('ZIP SHA-256 校验失败,文件可能损坏或已被替换')
    }
    throw new Error('ZIP 下载失败: ' + (lastError || '未知错误'))
  }

  /** 下载单张远程图片（≤8MB，按镜像候选重试）。 */
  const fetchRemoteImage = async (url) => {
    assertSafeRemoteUrl(url, ssrfOpts())

    let lastError = ''
    for (const u of assetMirrors(url)) {
      try {
        const res = await doFetch(u, { signal: AbortSignal.timeout(20000) })
        if (!res.ok) {
          lastError = 'HTTP ' + res.status
          continue
        }
        const buf = Buffer.from(await res.arrayBuffer())
        if (buf.byteLength === 0 || buf.byteLength > REMOTE_IMAGE_MAX) {
          throw new Error('图片大小超限(≤8MB)')
        }
        return buf
      } catch (error) {
        if (error instanceof Error && /大小超限/.test(error.message)) throw error
        lastError = shortFetchError(error)
      }
    }
    throw new Error('下载失败: ' + (lastError || '未知错误'))
  }

  return {
    fetchRemoteJson,
    fetchRemoteArchive,
    fetchRemoteImage,
  }
}
