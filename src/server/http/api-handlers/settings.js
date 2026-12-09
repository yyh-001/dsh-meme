/**
 * 管理 API — 设置项与 AGENTS.md / 识图目录领域处理器（14 个 op）。
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { LAYOUT_MODES, SEND_GEARS, SEND_MODES } from '../../../shared/constants.js'
import { REMOTE_DIR_PRESETS } from '../../../shared/mirrors.js'
import { normalizePackBindings } from '../../config/pack-bindings.js'
import { SUPPORTED_LOCALES, normalizeQqSendEdge } from '../../config/settings-store.js'
import { sharpStatus } from '../../delivery/qq-resize.js'
import { recognizeCatalog } from '../../media/recognize.js'
import { dirSourceLabel } from '../../remote/catalog.js'
import { pluginPackageDir } from '../../storage/paths.js'

export function createSettingsHandlers(deps) {
  const {
    ctx,
    settingsStore,
    packPayload,
    catalogService,
    defaultRecognizeSelection,
    pluginRoot,
  } = deps

  const agentsMdFile = () => join(pluginRoot || pluginPackageDir(), 'AGENTS.md')

  return {
    setRemoteDirUrl(body) {
      const rawValue = typeof body.remoteDirUrl === 'string' ? body.remoteDirUrl.trim() : ''
      let value = ''
      if (rawValue && rawValue.toLowerCase() !== 'auto') {
        const key = rawValue.toLowerCase()
        if (REMOTE_DIR_PRESETS.includes(key)) {
          value = key
        } else if (/^https?:\/\//i.test(rawValue)) {
          if (rawValue.length > 500) throw new Error('目录地址过长(不超过 500 字符)')
          value = rawValue
        } else {
          throw new Error('目录源只能是「官方源/镜像源」预设,或 http(s) 链接')
        }
      }
      settingsStore.write({ remoteDirUrl: value })
      catalogService.clearCache()
      return {
        ok: true,
        ...packPayload(),
        message: value ? '已保存图库目录源:' + dirSourceLabel(value) + ',立即生效' : '已恢复自动(内置多镜像)',
      }
    },

    setCompanionPrompt(body) {
      const text = String(body.text || '').trim()
      settingsStore.write({ companionPrompt: text })
      return { ok: true, ...packPayload(), message: text ? '已保存,下一条消息生效' : '已恢复默认提示词' }
    },

    getAgentsMd() {
      const file = agentsMdFile()
      let content = ''
      try { content = readFileSync(file, 'utf8') } catch { /* 还没有这份文件 */ }
      return { ok: true, content, path: file, exists: content !== '' }
    },

    setAgentsMd(body) {
      const content = String(body.content == null ? '' : body.content)
      if (content.length > 1024 * 1024) throw new Error('内容超过 1MB 上限')
      const file = agentsMdFile()
      writeFileSync(file, content)
      return { ok: true, path: file, message: 'AGENTS.md 已保存,新开的会话生效(进行中的会话不会热刷新)' }
    },

    setPromptEnabled(body) {
      const enabled = body.enabled !== false
      settingsStore.write({ promptEnabled: enabled })
      return {
        ok: true,
        ...packPayload(),
        message: enabled ? '已开启陪伴提示词,下一条消息生效' : '已关闭陪伴提示词,下一条消息生效',
      }
    },

    setSendMode(body) {
      const mode = String(body.sendMode == null ? '' : body.sendMode).trim()
      if (!SEND_MODES.includes(mode)) throw new Error('发送方式只能是 auto / text / image')
      settingsStore.write({ sendMode: mode })
      const label = mode === 'text' ? '纯文字' : mode === 'image' ? '图片' : '自动(按渠道)'
      return { ok: true, ...packPayload(), message: '发送方式已改为「' + label + '」,下一条消息生效' }
    },

    setQqSendResize(body) {
      const enabled = body.enabled === true
      const edge = normalizeQqSendEdge(body.edge)
      const prev = settingsStore.read()
      settingsStore.write({ qqSendResize: enabled, qqSendEdge: edge })
      const supported = sharpStatus()
      const changedEdge = normalizeQqSendEdge(prev.qqSendEdge) !== edge
      const message = enabled
        ? (supported === false
            ? '已保存,但当前环境没有可用的图片缩放组件(装 dsh-im 或 sharp 后生效),实际仍按原图发送'
            : '已开启 QQ 表情尺寸缩放:QQ/IM 发图前缩到 ' + edge + 'px,Web 仍用原图')
        : (prev.qqSendResize === true
            ? '已关闭 QQ 表情尺寸缩放:按原图发送'
            : changedEdge ? 'QQ 发图长边已设为 ' + edge + 'px' : 'QQ 表情尺寸缩放保持关闭')
      return { ok: true, ...packPayload(), message }
    },

    async getRecognizeCatalog() {
      const def = typeof defaultRecognizeSelection === 'function' ? defaultRecognizeSelection() : null
      return { ok: true, ...(await recognizeCatalog(ctx.get && ctx.get('llm'), def)) }
    },

    setRecognizeModel(body) {
      const provider = String(body.provider == null ? '' : body.provider).trim()
      const model = String(body.model == null ? '' : body.model).trim()
      if ((provider && !model) || (!provider && model)) {
        throw new Error('provider 与 model 需要同时填写,或同时留空')
      }
      if (provider && !/^[A-Za-z0-9._-]{1,64}$/.test(provider)) throw new Error('provider 含非法字符')
      if (model && !/^[A-Za-z0-9._:/-]{1,120}$/.test(model)) throw new Error('model 含非法字符')
      settingsStore.write({ recognizeProvider: provider, recognizeModel: model })
      return {
        ok: true,
        ...packPayload(),
        message: provider && model
          ? '识图模型已设为 ' + provider + '/' + model + ',下次学图/上传识图生效'
          : '识图模型已重置为跟随当前默认模型',
      }
    },

    setSendGear(body) {
      const gear = String(body.gear == null ? '' : body.gear).trim()
      if (!SEND_GEARS.includes(gear)) throw new Error('主动发图档位只能是 off / auto / active / always')
      settingsStore.write({ sendGear: gear })
      const label = gear === 'off'
        ? '关闭(只在你明确要图时发)'
        : gear === 'active'
          ? '活跃(发图更频繁)'
          : gear === 'always' ? '每轮都发' : '看气氛'
      return {
        ok: true,
        ...packPayload(),
        message: '主动发图已设为「' + label + '」;请新开一个会话再聊,当前会话的提示词已固定',
      }
    },

    setPickerSendOnClick(body) {
      const enabled = body.enabled === true
      settingsStore.write({ pickerSendOnClick: enabled })
      return {
        ok: true,
        ...packPayload(),
        message: enabled
          ? '已开启:点表情直接发送'
          : '已关闭:点表情只放进输入框,按回车和文字一起发送',
      }
    },

    setPickerAttachImage(body) {
      const enabled = body.enabled === true
      settingsStore.write({ pickerAttachImage: enabled })
      return {
        ok: true,
        ...packPayload(),
        message: enabled
          ? '已开启:点表情时把原图也发给模型(不再重复插文字标记)'
          : '已关闭:点表情只发 [表情: 描述] 文字,模型看不到原图',
      }
    },

    setPickerHoverPreview(body) {
      const enabled = body.enabled !== false
      settingsStore.write({ pickerHoverPreview: enabled })
      return {
        ok: true,
        ...packPayload(),
        message: enabled
          ? '已开启:快捷选图悬浮大图预览'
          : '已关闭:快捷选图悬浮大图预览',
      }
    },

    setLayoutMode(body) {
      const mode = String(body.layoutMode == null ? '' : body.layoutMode).trim()
      if (!LAYOUT_MODES.includes(mode)) throw new Error('排布方式只能是 inline / stacked / inplace')
      settingsStore.write({ layoutMode: mode })
      const label = mode === 'stacked' ? '独占一行' : mode === 'inplace' ? '原地插入' : '并排'
      return { ok: true, ...packPayload(), message: '表情排布已改为「' + label + '」' }
    },

    setAllowLanAccess(body) {
      const enabled = body.enabled === true
      settingsStore.write({ allowLanAccess: enabled })
      return {
        ok: true,
        ...packPayload(),
        message: enabled
          ? '已允许局域网访问:手机/平板用电脑的局域网 IP 打开 DSH Web 即可看到表情包(同一 Wi-Fi;防火墙需放行该端口)'
          : '已关闭局域网访问:图库路由恢复只接受本机回环请求',
      }
    },

    setLocale(body) {
      const locale = String(body.locale == null ? '' : body.locale).trim().toLowerCase()
      if (!SUPPORTED_LOCALES.includes(locale)) {
        throw new Error('界面语言只能是 auto / zh / en')
      }
      settingsStore.write({ locale })
      const message = locale === 'en'
        ? 'Language switched to English'
        : (locale === 'zh' ? '界面语言已切换为中文' : '界面语言已设为跟随系统')
      return {
        ok: true,
        locale,
        ...packPayload(),
        message,
      }
    },

    savePackBindings(body) {
      const packBindings = normalizePackBindings(body && body.packBindings)
      settingsStore.write({ packBindings })
      return {
        ok: true,
        ...packPayload(),
        packBindings,
        message: packBindings.length > 0
          ? '已保存 ' + packBindings.length + ' 条模型图库绑定规则'
          : '已清空模型图库绑定规则,恢复使用全局启用图库',
      }
    },
  }
}
