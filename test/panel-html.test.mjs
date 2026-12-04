import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const htmlPath = resolve(repoRoot, 'panel.html')
const html = readFileSync(htmlPath, 'utf8')

const scriptMatches = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)]
assert.equal(scriptMatches.length, 1, 'panel.html 应包含单个内联 <script>')
const scriptSource = scriptMatches[0][1]

const styleMatches = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)]
assert.equal(styleMatches.length, 1, 'panel.html 应包含单个内联 <style>')
const styleSource = styleMatches[0][1]

/**
 * 极简假 DOM + vm 沙箱：直接执行 panel.html 的真实内联脚本，
 * 零外部依赖验证子路径解析、XSS 安全渲染、拖拽预览上传、键盘编辑与灯箱交互。
 */
function createPanelSandbox({
  pathname = '/memes-panel',
  fetchImpl,
  confirmImpl = () => true,
  prefersDark = false,
} = {}) {
  const byId = new Map()
  const docListeners = new Map()
  const timers = []

  class MockClassList {
    constructor(el) { this.el = el; this.set = new Set() }
    _sync() { this.el._className = [...this.set].join(' ') }
    _load(str) {
      this.set = new Set(String(str || '').trim().split(/\s+/).filter(Boolean))
      this.el._className = [...this.set].join(' ')
    }
    add(...names) { for (const n of names) if (n) this.set.add(n); this._sync() }
    remove(...names) { for (const n of names) this.set.delete(n); this._sync() }
    contains(n) { return this.set.has(n) }
  }

  class MockElement {
    constructor(tag, id = '') {
      this.tagName = String(tag).toUpperCase()
      this.id = id
      this.childNodes = []
      this.parentNode = null
      this.attrs = {}
      this.listeners = new Map()
      this._className = ''
      this.classList = new MockClassList(this)
      this.style = {
        _props: {},
        setProperty(k, v) { this._props[k] = String(v) },
        getPropertyValue(k) { return this._props[k] || '' },
      }
      this._text = ''
      this.value = ''
      this.disabled = false
      this.src = ''
      this.alt = ''
      this.title = ''
      this.type = ''
      this.placeholder = ''
      this.loading = ''
      this.rows = 0
      this.onclick = null
      this.onchange = null
      if (id) byId.set(id, this)
    }
    get className() { return this._className }
    set className(v) { this.classList._load(v) }
    get textContent() {
      if (this.childNodes.length === 0) return this._text
      return this.childNodes.map((c) => c.textContent).join('')
    }
    set textContent(v) {
      for (const c of this.childNodes) c.parentNode = null
      this.childNodes = []
      this._text = v == null ? '' : String(v)
    }
    appendChild(child) {
      child.parentNode = this
      this.childNodes.push(child)
      if (child.id) byId.set(child.id, child)
      return child
    }
    append(...nodes) { for (const n of nodes) this.appendChild(n) }
    contains(node) {
      let cur = node
      while (cur) {
        if (cur === this) return true
        cur = cur.parentNode
      }
      return false
    }
    setAttribute(k, v) { this.attrs[k] = String(v) }
    getAttribute(k) { return k in this.attrs ? this.attrs[k] : null }
    removeAttribute(k) { delete this.attrs[k] }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, [])
      this.listeners.get(type).push(fn)
    }
    dispatch(type, event = {}) {
      const ev = {
        type,
        target: event.target || this,
        preventDefault() { this.defaultPrevented = true },
        defaultPrevented: false,
        ...event,
      }
      if (type === 'click' && typeof this.onclick === 'function') this.onclick(ev)
      if (type === 'change' && typeof this.onchange === 'function') this.onchange(ev)
      for (const fn of this.listeners.get(type) || []) fn(ev)
      return ev
    }
    focus() { document.activeElement = this }
    click() { this.clickedCount = (this.clickedCount || 0) + 1; this.dispatch('click') }
    findAll(pred) {
      const out = []
      const walk = (el) => {
        for (const c of el.childNodes) {
          if (pred(c)) out.push(c)
          walk(c)
        }
      }
      walk(this)
      return out
    }
  }

  // 解析 panel.html 里所有带 id="..." 的元素并预注册，确保脚本启动时所有 $('...') 命中真实 ID
  const documentElement = new MockElement('html')
  for (const m of html.matchAll(/<([a-z0-9]+)\b[^>]*\bid="([^"]+)"/gi)) {
    const [, tag, id] = m
    if (!byId.has(id)) new MockElement(tag, id)
  }

  const storage = new Map()
  const localStorage = {
    getItem: (k) => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => { storage.set(k, String(v)) },
    removeItem: (k) => { storage.delete(k) },
  }

  const document = {
    documentElement,
    activeElement: null,
    getElementById: (id) => byId.get(id) || null,
    createElement: (tag) => new MockElement(tag),
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, [])
      docListeners.get(type).push(fn)
    },
    dispatch(type, event = {}) {
      const ev = {
        type,
        target: event.target || documentElement,
        preventDefault() { this.defaultPrevented = true },
        defaultPrevented: false,
        ...event,
      }
      for (const fn of docListeners.get(type) || []) fn(ev)
      return ev
    },
  }

  class MockFileReader {
    readAsDataURL(file) {
      this.result = file._dataUrl || ('data:image/png;base64,' + Buffer.from(file._bytes || 'png').toString('base64'))
      if (typeof this.onload === 'function') this.onload()
    }
  }

  const requests = []
  const defaultFetch = async (url, init) => {
    requests.push({ url: String(url), method: (init && init.method) || 'GET', body: init && init.body ? JSON.parse(init.body) : null })
    if (fetchImpl) return fetchImpl(String(url), init, requests)
    return {
      ok: true,
      status: 200,
      json: async () => ({ ok: true, total: 0, tags: [], packId: 'default', packs: [{ id: 'default', name: '默认图库' }], memes: [] }),
    }
  }

  const sandbox = {
    document,
    location: { pathname },
    localStorage,
    URLSearchParams,
    FileReader: MockFileReader,
    fetch: defaultFetch,
    setTimeout: (fn, ms) => { const id = timers.length + 1; timers.push({ id, fn, ms, cleared: false }); return id },
    clearTimeout: (id) => { const t = timers[id - 1]; if (t) t.cleared = true },
    console,
  }
  sandbox.window = {
    confirm: confirmImpl,
    matchMedia: () => ({ matches: prefersDark }),
    location: sandbox.location,
  }
  sandbox.globalThis = sandbox

  const ctx = vm.createContext(sandbox)
  vm.runInContext(scriptSource, ctx, { filename: 'panel.html' })

  const flush = async (rounds = 2) => {
    for (let i = 0; i < rounds; i++) {
      await new Promise((resolve) => setImmediate(resolve))
    }
  }

  return { ctx, byId, document, storage, requests, timers, flush }
}

// ---- 1. 静态结构、零外链、无障碍与安全契约 ----

test('panel.html 结构完整、脚本语法有效、零外部 CDN/字体/脚本依赖', () => {
  assert.match(html, /^<!DOCTYPE html>/i)
  assert.match(html, /<html\b[^>]*lang="zh-CN"/i)
  assert.match(html, /<title>.*表情包管理.*<\/title>/)

  // 不得引用任何外链脚本、外链样式或外部字体/CDN URL
  assert.doesNotMatch(html, /<script\b[^>]*\bsrc=/i, '不得包含外部 <script src>')
  assert.doesNotMatch(html, /<link\b[^>]*\bhref=/i, '不得包含外部 <link href>')
  assert.doesNotMatch(styleSource, /@import\b/i, 'CSS 不得包含 @import')
  assert.doesNotMatch(styleSource, /url\(\s*['"]?(?:https?:)?\/\//i, 'CSS 不得引用外部 URL')
  // HTML 模板部分（不含 <script> 内 URL 协议校验正则）不得出现 http(s):// 或 // 外链
  const markupWithoutScript = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
  assert.doesNotMatch(markupWithoutScript, /https?:\/\//i, 'HTML/CSS 不得包含 http(s):// 外链')
  assert.doesNotMatch(markupWithoutScript, /(?:src|href)\s*=\s*["']\/\//i, 'HTML 不得包含协议相对外链')

  // 内联脚本必须能被 Node vm 干净编译（无语法错误）
  assert.doesNotThrow(() => new vm.Script(scriptSource, { filename: 'panel.html' }))
})

test('panel.html 保留全部必需 DOM ID、API 操作、子路径逻辑与设计规范', () => {
  const requiredIds = [
    'q', 'tagFilter', 'searchBtn', 'resetBtn', 'total',
    'upTag', 'uploadBtn', 'fileInput', 'scanBtn', 'notice', 'grid',
    'dropzone', 'uploadPreview', 'clearSearchBtn', 'lightbox', 'themeToggle',
  ]
  for (const id of requiredIds) {
    assert.match(html, new RegExp(`\\bid="${id}"`), `缺少必需 DOM ID: #${id}`)
  }

  // API 路由与全部 4 个写操作
  assert.match(scriptSource, /\/dsh-memes-api/)
  for (const op of ['upload', 'update', 'delete', 'scanPack']) {
    assert.match(scriptSource, new RegExp(`op:\\s*'${op}'`), `缺少 API op: ${op}`)
  }

  // issue #64 子路径前缀逻辑
  assert.match(scriptSource, /const APP_BASE\b/)
  assert.match(scriptSource, /function absAppPath\b/)

  // 视觉、深色模式、毛玻璃、骨架屏与减弱动态支持
  assert.match(styleSource, /@media\s*\(prefers-color-scheme:\s*dark\)/)
  assert.match(styleSource, /@media\s*\(prefers-reduced-motion:\s*reduce\)/)
  assert.match(styleSource, /backdrop-filter:\s*blur\(14px\)/)
  assert.match(styleSource, /@keyframes\s+shimmer\b/)
  assert.match(styleSource, /@keyframes\s+card-in\b/)
  assert.match(styleSource, /@keyframes\s+notice-in\b/)

  // 减弱动态下 .lightbox-nav 悬停/点击须保持垂直居中 translateY(-50%)，避免丢失位移跳动
  const reducedMotionBlock = styleSource.slice(styleSource.search(/@media\s*\(prefers-reduced-motion:\s*reduce\)/))
  assert.match(
    reducedMotionBlock,
    /\.lightbox-nav:hover:not\(:disabled\),\s*\.lightbox-nav:active:not\(:disabled\)\s*\{\s*transform:\s*translateY\(-50%\)\s*!important;\s*\}/,
    'prefers-reduced-motion 中 .lightbox-nav:hover/:active 必须保留 translateY(-50%) !important',
  )
  // 待上传预览图容器采用原生 <button type="button"> 以支持键盘 Tab / Enter / Space 放大预览
  assert.match(html, /<button\b[^>]*type="button"[^>]*\bid="previewThumbBox"/, '#previewThumbBox 应为原生 button')
})

test('安全防线：全程零 innerHTML / 危险注入 API，且移除过时 selfloom 文案', () => {
  assert.doesNotMatch(scriptSource, /\binnerHTML\b/, '脚本不得使用 innerHTML')
  assert.doesNotMatch(scriptSource, /\bouterHTML\b/, '脚本不得使用 outerHTML')
  assert.doesNotMatch(scriptSource, /\binsertAdjacentHTML\b/, '脚本不得使用 insertAdjacentHTML')
  assert.doesNotMatch(scriptSource, /\bdocument\.write\b/, '脚本不得使用 document.write')
  assert.doesNotMatch(html, /selfloom/i, '页脚不得残留过时的 selfloom 文案')
  assert.match(html, /dsh-meme/, '页脚应准确标注 dsh-meme')
})

// ---- 2. 真实脚本在 vm 沙箱中的运行时行为验证 ----

test('issue #64 子路径解析：APP_BASE 与 absAppPath 在子路径与根路径部署均正确', async () => {
  const SUB = '/app/fn-deepseek-harness'
  const subEnv = createPanelSandbox({ pathname: SUB + '/memes-panel/' })
  await subEnv.flush()

  assert.equal(vm.runInContext('APP_BASE', subEnv.ctx), SUB)
  assert.equal(subEnv.ctx.absAppPath('/dsh-memes-api'), SUB + '/dsh-memes-api')
  assert.equal(subEnv.ctx.absAppPath('/dsh-memes/p1/memes/happy/a.png'), SUB + '/dsh-memes/p1/memes/happy/a.png')
  // 幂等性：已经带前缀的不能重复拼
  assert.equal(subEnv.ctx.absAppPath(SUB + '/dsh-memes-api'), SUB + '/dsh-memes-api')
  // 相似前缀（无斜杠边界）不能误判为已有前缀
  assert.equal(subEnv.ctx.absAppPath(SUB + '-other/x'), SUB + SUB + '-other/x')
  // 外部地址、协议相对、data/blob 与空值保持原样
  assert.equal(subEnv.ctx.absAppPath('//cdn.example.com/a.png'), '//cdn.example.com/a.png')
  assert.equal(subEnv.ctx.absAppPath('https://example.com/a.png'), 'https://example.com/a.png')
  assert.equal(subEnv.ctx.absAppPath('data:image/png;base64,AA=='), 'data:image/png;base64,AA==')
  assert.equal(subEnv.ctx.absAppPath(''), '')
  assert.equal(subEnv.ctx.absAppPath(null), '')

  // 初始 load() 发出的 GET 请求落在子路径下
  assert.equal(subEnv.requests[0].url, SUB + '/dsh-memes-api')

  // 根路径部署：APP_BASE 为空串，请求保持根路径
  const rootEnv = createPanelSandbox({ pathname: '/memes-panel' })
  await rootEnv.flush()
  assert.equal(vm.runInContext('APP_BASE', rootEnv.ctx), '')
  assert.equal(rootEnv.ctx.absAppPath('/dsh-memes-api'), '/dsh-memes-api')
  assert.equal(rootEnv.requests[0].url, '/dsh-memes-api')
})

test('XSS 安全渲染：恶意 tag/caption/path 与 javascript: URL 均安全转义/拦截', async () => {
  const evilTag = '"><script>window.__xss=1</script>'
  const evilCaption = '<img src=x onerror=alert(1)>'
  const evilPath = 'memes/bad/<svg onload=alert(1)>.png'
  const SUB = '/sub'

  const env = createPanelSandbox({
    pathname: SUB + '/memes-panel',
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        total: 2,
        packId: 'p1',
        packs: [{ id: 'p1', name: '<b>测试包</b>' }],
        tags: ['happy', evilTag],
        memes: [
          { path: evilPath, tag: evilTag, file_name: 'a.png', caption: evilCaption, keywords: '"><script>', url: '/dsh-memes/p1/a.png', size: 2048 },
          { path: 'memes/happy/b.png', tag: 'happy', file_name: 'b.png', caption: '正常图', keywords: '', url: 'javascript:alert(1)', size: 512 },
        ],
      }),
    }),
  })
  await env.flush()

  // tagFilter 下拉完全通过 DOM option + textContent 构造，保留字面值且无脚本元素
  const sel = env.byId.get('tagFilter')
  assert.equal(sel.childNodes.length, 3)
  assert.equal(sel.childNodes[0].textContent, '全部分类')
  assert.equal(sel.childNodes[2].value, evilTag)
  assert.equal(sel.childNodes[2].textContent, evilTag)
  assert.equal(sel.findAll((n) => n.tagName === 'SCRIPT').length, 0)

  // 卡片渲染：文案原样进入 textContent，正常图走 absAppPath，javascript: URL 被清空
  const grid = env.byId.get('grid')
  const imgs = grid.findAll((n) => n.tagName === 'IMG')
  assert.equal(imgs.length, 2)
  assert.equal(imgs[0].src, SUB + '/dsh-memes/p1/a.png')
  assert.equal(imgs[1].src, '', 'javascript: 协议图片地址必须被 safeImageSrc 拒绝')
  const caps = grid.findAll((n) => n.classList.contains('cap'))
  assert.equal(caps[0].textContent, evilCaption)
  assert.equal(grid.findAll((n) => n.tagName === 'SCRIPT').length, 0)
  assert.equal(env.byId.get('packName').textContent, '<b>测试包</b>')
  assert.equal(env.byId.get('total').textContent, '2 张')
})

test('加载骨架屏：请求返回前先展示 shimmer skeleton，返回后替换为真实卡片', async () => {
  let resolveFetch
  const env = createPanelSandbox({
    fetchImpl: () => new Promise((r) => { resolveFetch = r }),
  })

  const grid = env.byId.get('grid')
  assert.equal(grid.getAttribute('aria-busy'), 'true')
  assert.ok(grid.childNodes.length > 0, '加载中应渲染骨架卡片')
  assert.ok(grid.childNodes.every((c) => c.classList.contains('skeleton-card')))

  resolveFetch({
    ok: true,
    status: 200,
    json: async () => ({
      ok: true,
      total: 1,
      tags: ['happy'],
      memes: [{ path: 'memes/happy/a.png', tag: 'happy', file_name: 'a.png', caption: '开心', keywords: '', url: '/dsh-memes/p1/a.png', size: 1024 }],
    }),
  })
  await env.flush()

  assert.equal(grid.getAttribute('aria-busy'), null)
  assert.equal(grid.findAll((n) => n.classList.contains('card')).length, 1)
})

test('内联编辑模式：Escape 取消编辑，Enter 提交 update 请求', async () => {
  const row = { path: 'memes/happy/a.png', tag: 'happy', file_name: 'a.png', caption: '原描述', keywords: '开心', url: '/dsh-memes/p1/a.png', size: 1024 }
  const env = createPanelSandbox({
    fetchImpl: async (_url, init) => {
      if (init && init.method === 'POST') return { ok: true, status: 200, json: async () => ({ ok: true }) }
      return { ok: true, status: 200, json: async () => ({ ok: true, total: 1, tags: ['happy'], memes: [row] }) }
    },
  })
  await env.flush()

  const grid = env.byId.get('grid')
  const findBtn = (label) => grid.findAll((n) => n.tagName === 'BUTTON' && n.textContent === label)[0]

  // 进入编辑态 → 按 Escape 取消
  findBtn('编辑').click()
  let capArea = grid.findAll((n) => n.tagName === 'TEXTAREA')[0]
  assert.ok(capArea, '点击编辑后应渲染描述 textarea')
  const beforeEscPosts = env.requests.filter((r) => r.method === 'POST').length
  capArea.dispatch('keydown', { key: 'Escape' })
  assert.equal(grid.findAll((n) => n.tagName === 'TEXTAREA').length, 0, 'Escape 应退出编辑态')
  assert.equal(env.requests.filter((r) => r.method === 'POST').length, beforeEscPosts, 'Escape 不应发 POST')

  // 再次进入编辑态 → 修改字段 → 按 Enter 保存
  findBtn('编辑').click()
  const inputs = grid.findAll((n) => n.tagName === 'INPUT')
  capArea = grid.findAll((n) => n.tagName === 'TEXTAREA')[0]
  inputs[0].value = 'Like' // tag（应自动转小写）
  capArea.value = '新描述'
  inputs[1].value = '比心 喜欢'
  capArea.dispatch('keydown', { key: 'Enter', shiftKey: false })
  await env.flush()

  const post = env.requests.find((r) => r.method === 'POST')
  assert.ok(post, 'Enter 应触发 POST update')
  assert.deepEqual(post.body, {
    op: 'update',
    path: 'memes/happy/a.png',
    tag: 'like',
    caption: '新描述',
    keywords: '比心 喜欢',
  })
  assert.equal(env.byId.get('notice').textContent, '已保存')
})

test('拖拽上传 + 实时预览确认流程，以及非法格式/超大文件校验', async () => {
  const env = createPanelSandbox({
    fetchImpl: async (_url, init) => {
      if (init && init.method === 'POST') {
        return { ok: true, status: 200, json: async () => ({ ok: true, meme: { path: 'memes/cat/demo.gif' } }) }
      }
      return { ok: true, status: 200, json: async () => ({ ok: true, total: 0, tags: [], memes: [] }) }
    },
  })
  await env.flush()

  const dropzone = env.byId.get('dropzone')
  const preview = env.byId.get('uploadPreview')

  // 拒绝非法扩展名
  dropzone.dispatch('drop', { dataTransfer: { files: [{ name: 'bad.exe', size: 128 }] } })
  assert.equal(preview.classList.contains('open'), false)
  assert.match(env.byId.get('notice').textContent, /仅支持/)

  // 拒绝超大文件 (>8MB)
  dropzone.dispatch('drop', { dataTransfer: { files: [{ name: 'huge.png', size: 9 * 1024 * 1024 }] } })
  assert.equal(preview.classList.contains('open'), false)
  assert.match(env.byId.get('notice').textContent, /超限/)

  // 合法 GIF 拖入：高亮切换 + 打开实时预览，确认前不发 POST
  dropzone.dispatch('dragenter')
  assert.equal(dropzone.classList.contains('is-dragover'), true)
  const gifDataUrl = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=='
  dropzone.dispatch('drop', {
    dataTransfer: { files: [{ name: 'cat.gif', size: 2048, _dataUrl: gifDataUrl }] },
  })
  assert.equal(dropzone.classList.contains('is-dragover'), false)
  assert.equal(preview.classList.contains('open'), true, '拖入合法图片应展开实时预览区')
  assert.equal(env.byId.get('previewImg').src, gifDataUrl)
  assert.equal(env.byId.get('previewFileName').textContent, 'cat.gif')
  assert.equal(env.byId.get('previewGifBadge').style.display, 'inline-flex')
  assert.equal(env.requests.filter((r) => r.method === 'POST').length, 0, '确认前不得提前上传')

  // 点击（或键盘触发）待上传预览图按钮可在灯箱中放大查看，再按 Esc 关闭
  env.byId.get('previewThumbBox').click()
  assert.equal(env.byId.get('lightbox').classList.contains('open'), true)
  assert.equal(env.byId.get('lightboxImg').src, gifDataUrl)
  env.document.dispatch('keydown', { key: 'Escape' })
  assert.equal(env.byId.get('lightbox').classList.contains('open'), false)

  // 填好分类与可选描述后确认上传
  env.byId.get('upTag').value = 'Cat'
  env.byId.get('upCaption').value = '蹦迪小猫'
  env.byId.get('confirmUploadBtn').click()
  await env.flush()

  const uploadReq = env.requests.find((r) => r.method === 'POST')
  assert.ok(uploadReq, '确认后应发起 POST upload')
  assert.deepEqual(uploadReq.body, {
    op: 'upload',
    tag: 'cat',
    fileName: 'cat.gif',
    dataBase64: 'R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==',
    caption: '蹦迪小猫',
  })
  assert.equal(preview.classList.contains('open'), false, '上传成功后应收起预览区')
  assert.match(env.byId.get('notice').textContent, /已上传: memes\/cat\/demo\.gif/)
})

test('点击缩略图打开灯箱、键盘缩放/切换/Esc 关闭，以及搜索清空与主题切换', async () => {
  const env = createPanelSandbox({
    fetchImpl: async (_url, init) => {
      if (init && init.method === 'POST') return { ok: true, status: 200, json: async () => ({ ok: true, message: '扫描完成' }) }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          total: 2,
          tags: ['happy', 'work'],
          memes: [
            { path: 'memes/happy/1.png', tag: 'happy', file_name: '1.png', caption: '第一张', keywords: '开心', url: '/dsh-memes/p1/1.png', size: 1024 },
            { path: 'memes/work/2.gif', tag: 'work', file_name: '2.gif', caption: '第二张', keywords: '打工', url: '/dsh-memes/p1/2.gif', size: 4096 },
          ],
        }),
      }
    },
  })
  await env.flush()

  // 点击第一张缩略图打开灯箱
  const thumbBtns = env.byId.get('grid').findAll((n) => n.classList.contains('thumb-btn'))
  assert.equal(thumbBtns.length, 2)
  thumbBtns[0].click()

  const lb = env.byId.get('lightbox')
  assert.equal(lb.classList.contains('open'), true)
  assert.equal(env.byId.get('lightboxImg').src, '/dsh-memes/p1/1.png')
  assert.equal(env.byId.get('lightboxCap').textContent, '第一张')
  assert.equal(env.byId.get('lightboxScale').textContent, '100%')

  // 键盘 + 放大、0 复位、→ 切换下一张、Esc 关闭
  env.document.dispatch('keydown', { key: '+' })
  assert.equal(env.byId.get('lightboxScale').textContent, '125%')
  env.document.dispatch('keydown', { key: '0' })
  assert.equal(env.byId.get('lightboxScale').textContent, '100%')
  env.document.dispatch('keydown', { key: 'ArrowRight' })
  assert.equal(env.byId.get('lightboxImg').src, '/dsh-memes/p1/2.gif')
  assert.equal(env.byId.get('lightboxCap').textContent, '第二张')
  env.document.dispatch('keydown', { key: 'Escape' })
  assert.equal(lb.classList.contains('open'), false)
  assert.equal(lb.getAttribute('aria-hidden'), 'true')

  // 搜索清空按钮显隐与重置
  const q = env.byId.get('q')
  const clearBtn = env.byId.get('clearSearchBtn')
  q.value = '打工'
  q.dispatch('input')
  assert.equal(clearBtn.classList.contains('visible'), true)
  clearBtn.click()
  await env.flush()
  assert.equal(q.value, '')
  assert.equal(clearBtn.classList.contains('visible'), false)

  // 扫描按钮触发 scanPack
  env.byId.get('scanBtn').click()
  await env.flush()
  const scanReq = env.requests.find((r) => r.method === 'POST' && r.body.op === 'scanPack')
  assert.ok(scanReq)
  assert.equal(env.byId.get('notice').textContent, '扫描完成')

  // 主题切换写入 data-theme 并持久化到 localStorage
  env.byId.get('themeToggle').click()
  assert.equal(env.document.documentElement.getAttribute('data-theme'), 'dark')
  assert.equal(env.storage.get('dsh-meme-panel-theme'), 'dark')
  env.byId.get('themeToggle').click()
  assert.equal(env.document.documentElement.getAttribute('data-theme'), 'light')
  assert.equal(env.storage.get('dsh-meme-panel-theme'), 'light')
})

test('经典控件兼容：searchBtn / resetBtn / fileInput / uploadBtn 与 delete 确认流', async () => {
  let allowDelete = false
  const env = createPanelSandbox({
    confirmImpl: () => allowDelete,
    fetchImpl: async (_url, init) => {
      if (init && init.method === 'POST') return { ok: true, status: 200, json: async () => ({ ok: true }) }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          total: 1,
          tags: ['happy'],
          memes: [{ path: 'memes/happy/a.png', tag: 'happy', file_name: 'a.png', caption: '开心', keywords: '', url: '/dsh-memes/p1/a.png', size: 1024 }],
        }),
      }
    },
  })
  await env.flush()

  // searchBtn & resetBtn 带参数查询与重置
  env.byId.get('q').value = '开心'
  env.byId.get('tagFilter').value = 'happy'
  env.byId.get('searchBtn').click()
  await env.flush()
  assert.equal(env.requests.at(-1).url, '/dsh-memes-api?tag=happy&q=%E5%BC%80%E5%BF%83')

  env.byId.get('resetBtn').click()
  await env.flush()
  assert.equal(env.byId.get('q').value, '')
  assert.equal(env.byId.get('tagFilter').value, '')
  assert.equal(env.requests.at(-1).url, '/dsh-memes-api')

  // 无暂存文件时 uploadBtn 打开 fileInput；通过 fileInput 选择文件进入预览后再点 uploadBtn 确认
  const fileInput = env.byId.get('fileInput')
  env.byId.get('uploadBtn').click()
  assert.equal(fileInput.clickedCount, 1)
  fileInput.dispatch('change', {
    target: { files: [{ name: 'pick.png', size: 512, _bytes: 'png' }], value: 'C:\\fakepath\\pick.png' },
  })
  assert.equal(env.byId.get('uploadPreview').classList.contains('open'), true)
  env.byId.get('upTag').value = 'happy'
  env.byId.get('uploadBtn').click()
  await env.flush()
  assert.equal(env.requests.find((r) => r.method === 'POST' && r.body.op === 'upload').body.fileName, 'pick.png')

  // delete：取消 confirm 不发请求，确认 confirm 才发 POST { op: 'delete', path }
  const findDeleteBtn = () => env.byId.get('grid').findAll((n) => n.tagName === 'BUTTON' && n.textContent === '删除')[0]
  findDeleteBtn().click()
  await env.flush()
  assert.equal(env.requests.filter((r) => r.method === 'POST' && r.body.op === 'delete').length, 0)

  allowDelete = true
  findDeleteBtn().click()
  await env.flush()
  const delReq = env.requests.find((r) => r.method === 'POST' && r.body.op === 'delete')
  assert.deepEqual(delReq.body, { op: 'delete', path: 'memes/happy/a.png' })
})
