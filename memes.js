/**
 * 向后兼容门面（ADR-004）：统一透传原 `memes.js` 全部 39 个公开命名导出，
 * 实际实现按领域拆分在 `src/shared/` 与 `src/server/` 下，保证外部与既有测试零破坏。
 */
export {
  DEFAULT_SEND_CHANCE,
  LAYOUT_MODES,
  SEND_MODES,
} from './src/shared/constants.js'

export {
  normalizeLayoutMode,
  normalizeSendChance,
  normalizeSendMode,
} from './src/server/config/settings-store.js'

export {
  bundledPacksDir,
  defaultMemeRoot,
  defaultPacksDir,
  dshHome,
  enabledPackIds,
  isInsidePluginPackage,
  isPackDir,
  packDeleteDir,
  pluginPackageDir,
} from './src/server/storage/paths.js'

export {
  packSizeBytes,
  readPackMeta,
  resolveActiveRoot,
  scanPacks,
} from './src/server/storage/pack-registry.js'

export {
  MemesStore,
  liveStore,
  openIndexWriter,
} from './src/server/storage/sqlite-store.js'

export {
  SCAN_IMAGE_EXTS,
  ensurePackAt,
  movePackEntries,
  pruneCommonKeywords,
  prunePackKeywords,
  scanRowFor,
  walkPackImages,
} from './src/server/storage/pack-ops.js'

export {
  moodNames,
  resolveMood,
} from './src/server/search/mood.js'

export {
  keywordTokens,
  searchRows,
} from './src/server/search/search.js'

export {
  DEFAULT_IM_DELIVERY,
  IM_CHANNEL_LABELS,
  IM_CHANNEL_PREFIXES,
  imChannelOfSession,
  imDeliveryToolOf,
} from './src/server/delivery/channel.js'

export { registerSendMemeTool } from './src/server/tools/send-meme.js'
