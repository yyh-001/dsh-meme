/**
 * 向后兼容门面：动图读取与胶片条合成已迁至 `src/server/media/anim.js`。
 */
export {
  ANIM_DEFAULT_FRAMES,
  decodeGifFrames,
  encodePng,
  detectAnimation,
  buildAnimationFilmstrip,
  animationModelNote,
} from './src/server/media/anim.js'
