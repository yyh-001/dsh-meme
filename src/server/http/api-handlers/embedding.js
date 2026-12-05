/**
 * 管理 API — 可选 L4 Embedding（语义检索）与脱敏诊断报告处理器（5 个 op）：
 * `setEmbeddingConfig`, `testEmbedding`, `syncEmbeddings`, `embeddingJobStatus`, `getDiagnostics`。
 */
import { normalizeEmbeddingBaseUrl } from '../../config/settings-store.js'
import { sharpStatus } from '../../delivery/qq-resize.js'
import { createEmbeddingManager, resolveEmbeddingsEndpoint } from '../../search/embedding.js'
import { buildDiagnosticsReport } from '../diagnostics.js'

export function createEmbeddingHandlers(deps) {
  const {
    settingsStore,
    registry,
    activeStore,
    packsDirNow,
    activePackId,
    packPayload,
    catalogService,
    channels,
    pluginVersion,
  } = deps

  let fallbackManager = null
  const getEmbeddingManager = () => {
    if (deps.embeddingManager) return deps.embeddingManager
    if (!fallbackManager) {
      fallbackManager = createEmbeddingManager({
        settingsStore,
        registry,
        packsDirNow,
        extraRoot: () => activeStore && activeStore.root,
        activePackId,
      })
    }
    return fallbackManager
  }

  return {
    setEmbeddingConfig(body) {
      const prev = settingsStore.read()
      const enabled = body.enabled === true
      const rawBaseUrl = typeof body.baseUrl === 'string' ? body.baseUrl.trim() : ''
      const model = typeof body.model === 'string' ? body.model.trim() : ''

      let baseUrl = ''
      if (rawBaseUrl) {
        resolveEmbeddingsEndpoint(rawBaseUrl)
        baseUrl = normalizeEmbeddingBaseUrl(rawBaseUrl)
        if (!baseUrl) throw new Error('Embedding Base URL 无效（仅支持 http:// 或 https://）')
      }
      if (model.length > 200) throw new Error('Embedding 模型名称过长（不超过 200 字符）')
      if (enabled && (!baseUrl || !model)) {
        throw new Error('开启可选语义检索需要先填写有效的 Base URL 与模型名称')
      }

      let nextApiKey = typeof prev.embeddingApiKey === 'string' ? prev.embeddingApiKey.trim() : ''
      if (body.clearApiKey === true) {
        nextApiKey = ''
      } else if (typeof body.apiKey === 'string' && body.apiKey.trim()) {
        nextApiKey = body.apiKey.trim().slice(0, 512)
      }

      settingsStore.write({
        embeddingEnabled: enabled,
        embeddingBaseUrl: baseUrl,
        embeddingApiKey: nextApiKey,
        embeddingModel: model,
      })
      const mgr = getEmbeddingManager()
      if (mgr && typeof mgr.clearQueryCache === 'function') mgr.clearQueryCache()

      return {
        ok: true,
        ...packPayload(),
        message: enabled
          ? '已保存并开启可选语义检索（L4），建议点击「生成 / 增量更新向量」构建向量索引'
          : '已保存语义检索配置（当前关闭，检索自动走零依赖 L1–L3）',
      }
    },

    async testEmbedding(body) {
      const mgr = getEmbeddingManager()
      const res = await mgr.testConnection(body && typeof body === 'object' ? body : {})
      return {
        ok: res.ok === true,
        dim: res.dim || 0,
        latencyMs: res.latencyMs || 0,
        model: res.model || '',
        message: res.message || '',
        ...(res.ok ? {} : { error: res.message || '连通测试失败' }),
      }
    },

    syncEmbeddings(body) {
      const mgr = getEmbeddingManager()
      const packId = typeof (body && body.packId) === 'string' ? body.packId.trim() : ''
      const job = mgr.startSyncJob(packId || undefined)
      return {
        ok: true,
        ...job,
      }
    },

    embeddingJobStatus(body) {
      const jobId = String((body && body.jobId) || '').trim()
      if (!jobId) throw new Error('缺少 jobId')
      const mgr = getEmbeddingManager()
      const status = mgr.getJobStatus(jobId)
      if (!status) throw new Error('向量同步任务不存在或已过期: ' + jobId)
      return {
        ok: true,
        ...status,
      }
    },

    getDiagnostics() {
      const { report, text } = buildDiagnosticsReport({
        pluginVersion,
        settingsStore,
        registry,
        activePackId,
        channelDetector: channels,
        sharpStatus,
        catalogService,
        packsDirNow,
        extraRoot: () => activeStore && activeStore.root,
      })
      return {
        ok: true,
        report,
        text,
      }
    },
  }
}
