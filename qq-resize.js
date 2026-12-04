/**
 * 向后兼容门面：QQ 发图缩图模块已迁至 `src/server/delivery/qq-resize.js`。
 */
export {
  QQ_SEND_EDGES,
  QQ_SEND_DEFAULT_EDGE,
  SHARP_RETRY_COOLDOWN_MS,
  normalizeQqSendEdge,
  sharpStatus,
  loadSharp,
  resizeForQq,
} from './src/server/delivery/qq-resize.js'
