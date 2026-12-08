/**
 * 前端表情装饰器 React 安全性与防丢正文回归测试：
 * 1. data-streaming="true" 期间绝不装饰，摘除属性后自动补扫；
 * 2. 纯表情段落装饰后原始 TextNode 保持在原 parent 内（不 replaceChild），React 后续更新/卸载均安全；
 * 3. 混合文本段落装饰后原始 TextNode 保持在原 parent 内，React 后续 commitTextUpdate 改写正文不会丢失；
 * 4. 含非表情可见媒体（如普通 img/svg）的容器不会被误隐藏；
 * 5. 未命中新表情时触发静默刷新并在新索引到达后自动补图。
 */
import assert from 'node:assert/strict'
import test from 'node:test'
import { installFakeDom, mountPlugin } from './fake-dom.mjs'

let memesPayload = [
  { path: 'memes/happy/hug.png', caption: '双子星抱抱', keywords: '抱抱' },
]
let fetchCount = 0

const dom = installFakeDom({
  fetch: async () => {
    fetchCount++
    return {
      ok: true,
      status: 200,
      json: async () => ({ ok: true, memes: memesPayload }),
    }
  },
})

await mountPlugin()
await dom.drain()

function makeChatRow({ streaming = false } = {}) {
  const row = dom.body.ownerDocument ? null : new dom.Element('div')
  row.setAttribute('data-chat-flow-key', 'msg-' + Math.random().toString(36).slice(2, 7))
  const mdRoot = new dom.Element('div')
  if (streaming) mdRoot.setAttribute('data-streaming', 'true')
  const bodyWrap = new dom.Element('div')
  mdRoot.appendChild(bodyWrap)
  row.appendChild(mdRoot)
  dom.body.appendChild(row)
  return { row, mdRoot, bodyWrap }
}

test('streaming 期间跳过装饰，data-streaming 摘除后自动补扫出图', async () => {
  dom.reset()
  const { row, mdRoot, bodyWrap } = makeChatRow({ streaming: true })
  const pText = new dom.Element('p')
  pText.appendChild(new dom.TextNode('先输出一段正文'))
  const pMeme = new dom.Element('p')
  const memeTextNode = new dom.TextNode('[表情: 双子星抱抱]')
  pMeme.appendChild(memeTextNode)
  bodyWrap.appendChild(pText)
  bodyWrap.appendChild(pMeme)

  dom.emit(dom.takeMutations())
  await dom.sleep(360)
  await dom.drain()

  // 流式期间不应插入任何表情图，原文与正文都完整保留
  assert.equal(row.querySelectorAll('img[data-meme-img]').length, 0)
  assert.equal(pMeme.style.display, undefined)

  // 流式结束：摘除 data-streaming
  mdRoot.removeAttribute('data-streaming')
  dom.emit(dom.takeMutations())
  await dom.sleep(360)
  await dom.drain()

  assert.equal(row.querySelectorAll('img[data-meme-img]').length, 1)
  assert.equal(pText.textContent, '先输出一段正文')
  assert.notEqual(pText.style.display, 'none')
  // 原始 TextNode 仍在 pMeme 内，从未被 replaceChild 拆离
  assert.equal(memeTextNode.parentElement, pMeme)
  assert.equal(memeTextNode.isConnected, true)
})

test('纯表情节点装饰后保留原 TextNode，模拟 React 后续 commitTextUpdate 正文恢复可见且 removeChild 不报错', async () => {
  dom.reset()
  const { row, bodyWrap } = makeChatRow({ streaming: false })
  const p = new dom.Element('p')
  const textNode = new dom.TextNode('[表情: 双子星抱抱]')
  p.appendChild(textNode)
  bodyWrap.appendChild(p)

  dom.emit(dom.takeMutations())
  await dom.sleep(360)
  await dom.drain()

  assert.equal(row.querySelectorAll('img[data-meme-img]').length, 1)
  assert.equal(p.style.display, 'none')
  assert.equal(textNode.parentElement, p)

  // 模拟 React commitTextUpdate 往同一个 TextNode 追加/写入正文
  textNode.nodeValue = '后续补上的重要正文'
  dom.emit(dom.takeMutations())
  await dom.sleep(360)
  await dom.drain()

  assert.equal(p.style.display, '')
  assert.equal(p.textContent, '后续补上的重要正文')

  // 模拟 React unmount 执行 parent.removeChild(textNode)
  assert.doesNotThrow(() => p.removeChild(textNode))
})

test('混合文本段落不拆离原 TextNode，模拟 React 后续更新正文完整保留且清理旧 tail', async () => {
  dom.reset()
  const { row, bodyWrap } = makeChatRow({ streaming: false })
  const p = new dom.Element('p')
  const textNode = new dom.TextNode('前面正文 [表情: 双子星抱抱] 后面正文')
  p.appendChild(textNode)
  bodyWrap.appendChild(p)

  dom.emit(dom.takeMutations())
  await dom.sleep(360)
  await dom.drain()

  assert.equal(row.querySelectorAll('img[data-meme-img]').length, 1)
  assert.equal(textNode.parentElement, p)
  assert.equal(textNode.nodeValue, '前面正文 ')
  assert.ok(p.textContent.includes('前面正文'))
  assert.ok(p.textContent.includes('后面正文'))
  assert.notEqual(p.style.display, 'none')

  // 模拟 React 把同一 TextNode 更新成新正文（不带表情）
  textNode.nodeValue = 'React 更新后的全新正文'
  dom.emit(dom.takeMutations())
  await dom.sleep(360)
  await dom.drain()

  assert.equal(p.querySelectorAll('[data-meme-tail]').length, 0)
  assert.equal(p.textContent, 'React 更新后的全新正文')
  assert.equal(textNode.parentElement, p)
})

test('含普通可见图片的容器不会被误隐藏', async () => {
  dom.reset()
  const { row, bodyWrap } = makeChatRow({ streaming: false })
  const normalImg = new dom.Element('img')
  normalImg.src = '/assets/photo.png'
  const p = new dom.Element('p')
  p.appendChild(new dom.TextNode('[表情: 双子星抱抱]'))
  bodyWrap.appendChild(normalImg)
  bodyWrap.appendChild(p)

  dom.emit(dom.takeMutations())
  await dom.sleep(360)
  await dom.drain()

  assert.equal(row.querySelectorAll('img[data-meme-img]').length, 1)
  assert.equal(p.style.display, 'none')
  assert.notEqual(bodyWrap.style.display, 'none')
})

test('未命中新表情时触发静默刷新，拉到新索引后自动补图', async () => {
  dom.reset()
  await dom.sleep(4100) // 越过未命中刷新冷却（4s）
  const beforeFetches = fetchCount
  // 模拟后台刚刚通过 learn_meme 入库了一张新表情
  memesPayload = [
    ...memesPayload,
    { path: 'memes/shy/brand_new.png', caption: '刚临时画好的猫耳害羞', keywords: '猫耳 害羞' },
  ]

  const { row, bodyWrap } = makeChatRow({ streaming: false })
  const p = new dom.Element('p')
  p.appendChild(new dom.TextNode('[表情: 刚临时画好的猫耳害羞]'))
  bodyWrap.appendChild(p)

  dom.emit(dom.takeMutations())
  await dom.sleep(380)
  await dom.drain()

  assert.ok(fetchCount > beforeFetches, '未命中时应触发一次静默索引刷新')
  assert.equal(row.querySelectorAll('img[data-meme-img]').length, 1)
})
