/**
 * `/memes-panel` 独立管理页面路由与 `tapIndex` 小图限高样式注入。
 *
 * 注意：`tapIndex` 注入的 `<style>` 必须携带 `data-plugin="dsh-meme"`（与 `__ModuleLoader__.load({ id })` 一致），
 * 避免被其它后加载模块的 `claimStyles` 误领走并在热重载时连带移除（issue #32）。
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pluginPackageDir } from '../storage/paths.js'

export function createPanelRouteHandler({ hostGuard, allowLanAccess, pluginRoot }) {
  const panelPath = join(pluginRoot || pluginPackageDir(), 'panel.html')
  return function panelRouteHandler(req, res) {
    if (hostGuard.denyNonLoopback(req, res, allowLanAccess())) return
    try {
      const html = readFileSync(panelPath)
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
      res.end(html)
    } catch (error) {
      res.writeHead(500, { 'Content-Type': 'text/plain' })
      res.end('panel.html 缺失: ' + (error instanceof Error ? error.message : String(error)))
    }
  }
}

export function registerPanelRoute(ctx, webServer, { hostGuard, allowLanAccess, config = {}, pluginRoot }) {
  const handler = createPanelRouteHandler({ hostGuard, allowLanAccess, pluginRoot })
  ctx.effect(
    () => webServer.register({ kind: 'exact', path: '/memes-panel', handler }),
    'dsh-expression: /memes-panel 管理面板',
  )

  const memeSize = Number(config && config.memeSize) > 0 ? Number(config.memeSize) : 160
  try {
    ctx.effect(
      () => webServer.tapIndex((html) => html.replace(
        '</head>',
        '<style data-plugin="dsh-meme">img[src*="/dsh-memes/"]:not([data-meme-zoom-img]){max-width:' +
          memeSize + 'px!important;max-height:' + memeSize +
          'px!important;width:auto!important;height:auto!important;object-fit:contain;border-radius:8px}</style></head>',
      )),
      'dsh-expression: 小图 CSS',
    )
  } catch (error) {
    console.error('[dsh-expression] tapIndex 失败:', error instanceof Error ? error.message : String(error))
  }

  return { handler, memeSize }
}
