/**
 * 远端预览图镜像候选与探测回退组件（复用 src/shared/mirrors.js，消除前后端漂移）。
 */
import React from 'react'
import {
  imageCandidates as sharedImageCandidates,
  imageUrl as sharedImageUrl,
  imageProvider,
} from '../../../shared/mirrors.js'
import { absAppPath, cssUrl } from '../../app-base.js'

export const imageCandidates = (u) => sharedImageCandidates(u, absAppPath)
export const imageUrl = (u) => sharedImageUrl(u, absAppPath)
export const coverUrl = (u) => imageUrl(u)
export { imageProvider }

// 模块级图片探测缓存（跨卡片/弹窗共享）
export const remoteImageOk = new Map()
export const remoteImageBad = new Set()
const REMOTE_IMAGE_TIMEOUT = 6000

/**
 * 远端图片背景层（封面 / 预览格）：先显示首候选，再用 new Image() 逐个探测候选，
 * 哪个加载成功切哪个；全失败保留父层首字母兜底。
 */
export function MemeRemoteImage(props) {
  const src = (props && props.src) || ''
  const candidates = imageCandidates(src)
  const initial = remoteImageOk.get(src) || candidates[0] || ''
  const [current, setCurrent] = React.useState(initial)

  React.useEffect(() => {
    setCurrent(remoteImageOk.get(src) || candidates[0] || '')
    if (candidates.length < 2 || typeof Image === 'undefined') return undefined
    let alive = true
    let timer = 0
    let probe = null
    const stop = () => {
      alive = false
      if (timer) { clearTimeout(timer); timer = 0 }
      if (probe) { probe.onload = null; probe.onerror = null; probe = null }
    }
    const queue = candidates.filter((u) => !remoteImageBad.has(imageProvider(u)))
    if (queue.length === 0) return stop
    let i = 0
    const tryNext = () => {
      if (timer) { clearTimeout(timer); timer = 0 }
      if (!alive || i >= queue.length) return
      const url = queue[i++]
      probe = new Image()
      probe.onload = () => {
        if (!alive) return
        remoteImageOk.set(src, url)
        setCurrent(url)
        stop()
      }
      probe.onerror = () => {
        if (!alive) return
        const prov = imageProvider(url)
        if (prov) remoteImageBad.add(prov)
        tryNext()
      }
      timer = setTimeout(() => {
        timer = 0
        if (!alive) return
        const prov = imageProvider(url)
        if (prov) remoteImageBad.add(prov)
        tryNext()
      }, REMOTE_IMAGE_TIMEOUT)
      probe.src = url
    }
    tryNext()
    return stop
  }, [src])

  return React.createElement('div', {
    className: (props && props.className) || '',
    style: Object.assign({}, (props && props.style) || null, current ? { backgroundImage: cssUrl(current) } : null),
  })
}
