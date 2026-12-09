/**
 * 客户端样式表与归属标记工具（issue #32 / #44 / #50 / #57 / #74）。
 *
 * 视觉与动效体系（Tactile Sticker Drawer）：
 * - 所有表面、边线、高亮与交互色调全部从 DSH `--dsw-alias-*` token 经 `color-mix(in srgb, ...)` 派生，
 *   原生适配 Light / Dark 双主题。
 * - 所有动画与过渡完整覆盖 `@media (prefers-reduced-motion: reduce)`。
 * - 严格保留 #70 / #74 / #77 硬不变式：`.meme-picker` 自身永不加 `transform` 或 `animation`，
 *   三个层级 z-index 字面量保持原样。
 */
import { INTERACTIVE_IMG_SEL } from '../decorator/zoom.js'

// 归属 id：必须等于模块注册 id（loader entry 名 = dsh-meme），宿主按同一个 id 摘标签。
export const STYLE_OWNER_ID = 'dsh-meme'

/**
 * 建一个归属本插件的 <style>，防止被宿主 claimStyles 错认给其它模块（issue #32）。
 */
export function createOwnedStyle(css) {
  const el = document.createElement('style')
  el.setAttribute('data-plugin', STYLE_OWNER_ID)
  el.textContent = css
  document.head.appendChild(el)
  return el
}

const SHARED_TOKENS = [
  '--mm-ease-spring:cubic-bezier(0.22,1,0.36,1)',
  '--mm-ease-bounce:cubic-bezier(0.34,1.56,0.64,1)',
  '--mm-glass:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 86%,transparent)',
  '--mm-card-bg:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 96%,var(--dsw-alias-bg-layer-2))',
  '--mm-subtle-bg:color-mix(in srgb,var(--dsw-alias-bg-layer-2) 74%,transparent)',
  '--mm-brand-soft:color-mix(in srgb,var(--dsw-alias-brand-primary) 12%,transparent)',
  '--mm-brand-softer:color-mix(in srgb,var(--dsw-alias-brand-primary) 7%,transparent)',
  '--mm-brand-border:color-mix(in srgb,var(--dsw-alias-brand-primary) 44%,var(--dsw-alias-border-l1))',
  '--mm-danger:var(--dsw-alias-status-danger,#e5484d)',
  '--mm-danger-soft:color-mix(in srgb,var(--mm-danger) 10%,transparent)',
  '--mm-inner-hl:inset 0 1px 0 color-mix(in srgb,var(--dsw-alias-label-primary) 7%,transparent)',
  '--mm-ring:0 0 0 2px var(--dsw-alias-bg-layer-1),0 0 0 4px color-mix(in srgb,var(--dsw-alias-brand-primary) 56%,transparent)',
  '--mm-matte-bg:color-mix(in srgb,var(--dsw-alias-bg-layer-2) 78%,var(--dsw-alias-bg-base))',
  '--mm-matte-check:repeating-conic-gradient(color-mix(in srgb,var(--dsw-alias-label-primary) 4.5%,transparent) 0% 25%,transparent 0% 50%)',
  '--mm-shadow-sm:0 1px 2px rgba(0,0,0,.05),0 2px 8px rgba(0,0,0,.05)',
  '--mm-shadow-md:0 6px 18px rgba(0,0,0,.11),0 2px 6px rgba(0,0,0,.06)',
  '--mm-shadow-lg:0 16px 42px rgba(0,0,0,.24),0 4px 12px rgba(0,0,0,.12)',
].join(';')

export const PANEL_CSS = [
  '.meme-panel{' + SHARED_TOKENS + ';display:flex;flex-direction:column;gap:14px;padding:4px 0;font-size:13px;color:var(--dsw-alias-label-primary)}',
  '.meme-panel .row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}',
  '.meme-panel .section-title{font-size:12px;font-weight:600;color:var(--dsw-alias-label-primary);letter-spacing:.01em;margin:0}',
  '.meme-panel .pack-dd{position:relative;flex:1;min-width:160px}',
  '.meme-panel .pack-dd-btn{width:100%;display:flex;align-items:center;justify-content:space-between;gap:8px;text-align:left;cursor:pointer;padding:8px 12px}',
  '.meme-panel .pack-dd-btn .caret{opacity:.55;font-size:11px;flex:none}',
  '.meme-panel .pack-dd-menu{position:absolute;z-index:20;left:0;right:0;top:calc(100% + 4px);background:var(--mm-glass);backdrop-filter:blur(18px) saturate(1.25);-webkit-backdrop-filter:blur(18px) saturate(1.25);border:1px solid var(--dsw-alias-border-l1);border-radius:10px;box-shadow:var(--mm-shadow-lg),var(--mm-inner-hl);padding:4px;max-height:240px;overflow:auto;scrollbar-width:thin;scrollbar-color:color-mix(in srgb,var(--dsw-alias-label-secondary) 30%,transparent) transparent}',
  '.meme-panel .pack-dd-item{width:100%;display:flex;align-items:center;justify-content:space-between;gap:8px;text-align:left;border:none;background:transparent;padding:8px 10px;border-radius:6px;cursor:pointer}',
  '.meme-panel .pack-dd-item:hover{background:var(--dsw-alias-bg-layer-2)}',
  '.meme-panel .pack-dd-item.on{color:var(--dsw-alias-brand-primary);background:var(--mm-brand-soft)}',
  '.meme-panel .pack-dd-item .hint{font-size:11px;color:var(--dsw-alias-label-secondary);flex:none}',

  // Tactile bouncy toggle switch
  '.meme-panel .switch{position:relative;width:38px;height:22px;border-radius:999px;background:color-mix(in srgb,var(--dsw-alias-border-l1) 82%,var(--dsw-alias-label-secondary));box-shadow:inset 0 1px 2px rgba(0,0,0,.14);cursor:pointer;transition:background .2s var(--mm-ease-spring),box-shadow .2s var(--mm-ease-spring);flex:none;display:inline-block;outline:none;vertical-align:middle}',
  '.meme-panel .switch::after{content:"";position:absolute;top:3px;left:3px;width:16px;height:16px;border-radius:999px;background:var(--dsw-alias-label-primary-foreground);box-shadow:0 1px 3px rgba(0,0,0,.22);transition:transform .24s var(--mm-ease-bounce),width .16s var(--mm-ease-spring)}',
  '.meme-panel .switch:active::after{width:20px}',
  '.meme-panel .switch.on{background:var(--dsw-alias-brand-primary)}',
  '.meme-panel .switch.on::after{transform:translateX(16px)}',
  '.meme-panel .switch.on:active::after{width:20px;transform:translateX(12px)}',
  '.meme-panel .switch:focus-visible{box-shadow:var(--mm-ring)}',

  // Form controls & buttons
  '.meme-panel input[type=text],.meme-panel input[type=password],.meme-panel select,.meme-panel textarea{background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);border:1px solid var(--dsw-alias-border-l1);border-radius:9px;padding:6px 10px;font-size:13px;outline:none;transition:border-color .15s var(--mm-ease-spring),box-shadow .15s var(--mm-ease-spring),background .15s var(--mm-ease-spring)}',
  '.meme-panel input[type=text]:hover,.meme-panel input[type=password]:hover,.meme-panel select:hover,.meme-panel textarea:hover{border-color:color-mix(in srgb,var(--dsw-alias-brand-primary) 34%,var(--dsw-alias-border-l1))}',
  '.meme-panel input[type=text]:focus,.meme-panel input[type=password]:focus,.meme-panel select:focus,.meme-panel textarea:focus{border-color:var(--dsw-alias-brand-primary);box-shadow:0 0 0 3px var(--mm-brand-soft)}',
  '.meme-panel input[type=text]:focus-visible,.meme-panel input[type=password]:focus-visible,.meme-panel select:focus-visible,.meme-panel textarea:focus-visible{border-color:var(--dsw-alias-brand-primary);box-shadow:var(--mm-ring)}',
  '.meme-panel textarea{resize:vertical;font-family:inherit}',
  '.meme-panel button{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);border:1px solid var(--dsw-alias-border-l1);border-radius:9px;padding:6px 12px;font-size:13px;cursor:pointer;outline:none;transition:border-color .15s var(--mm-ease-spring),background .15s var(--mm-ease-spring),color .15s var(--mm-ease-spring),transform .12s var(--mm-ease-spring),box-shadow .15s var(--mm-ease-spring)}',
  '.meme-panel button:hover:not(:disabled){border-color:var(--mm-brand-border);background:color-mix(in srgb,var(--dsw-alias-brand-primary) 6%,var(--dsw-alias-bg-layer-2))}',
  '.meme-panel button:active:not(:disabled){transform:scale(.96)}',
  '.meme-panel button:focus-visible{box-shadow:var(--mm-ring);border-color:var(--dsw-alias-brand-primary)}',
  '.meme-panel button:disabled{opacity:.48;cursor:default}',
  '.meme-panel .btn-primary{background:var(--dsw-alias-button-primary-fill);border-color:var(--dsw-alias-button-primary-fill);color:var(--dsw-alias-label-primary-foreground);box-shadow:0 1px 2px rgba(0,0,0,.1),var(--mm-inner-hl)}',
  '.meme-panel .btn-primary:hover:not(:disabled){background:var(--dsw-alias-button-primary-hover);border-color:var(--dsw-alias-button-primary-hover);box-shadow:0 4px 12px color-mix(in srgb,var(--dsw-alias-brand-primary) 28%,transparent)}',

  // Semantic notice banner
  '.meme-panel .notice{padding:8px 12px;border-radius:10px;background:color-mix(in srgb,var(--dsw-alias-brand-primary) 8%,var(--dsw-alias-bg-layer-2));border:1px solid color-mix(in srgb,var(--dsw-alias-brand-primary) 22%,var(--dsw-alias-border-l1));border-left:3px solid var(--dsw-alias-brand-primary);font-size:12px;line-height:1.5;color:var(--dsw-alias-label-primary);animation:mp-notice-in .2s var(--mm-ease-spring)}',
  '@keyframes mp-notice-in{from{opacity:0;transform:translateY(-4px)}to{opacity:1;transform:none}}',

  // Segmented pill tabs & panel fade
  '.mk-tabs{display:inline-flex;align-items:center;gap:4px;padding:4px;border-radius:12px;background:var(--mm-subtle-bg);border:1px solid color-mix(in srgb,var(--dsw-alias-border-l1) 82%,transparent);width:100%;box-sizing:border-box}',
  '.meme-panel .mk-tab{flex:1;display:inline-flex;align-items:center;justify-content:center;gap:6px;border:1px solid transparent;background:transparent;cursor:pointer;font-size:13px;font-weight:500;color:var(--dsw-alias-label-secondary);padding:7px 12px;border-radius:8px;transition:color .16s var(--mm-ease-spring),background .16s var(--mm-ease-spring),border-color .16s var(--mm-ease-spring),box-shadow .16s var(--mm-ease-spring),transform .12s var(--mm-ease-spring)}',
  '.meme-panel .mk-tab:hover:not(.on){color:var(--dsw-alias-label-primary);background:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 52%,transparent);border-color:transparent}',
  '.meme-panel .mk-tab.on{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-1);border-color:color-mix(in srgb,var(--dsw-alias-border-l1) 85%,transparent);box-shadow:var(--mm-shadow-sm),var(--mm-inner-hl);font-weight:600}',
  '.meme-panel .mk-tab-badge{font-size:11px;font-weight:500;line-height:1.2;padding:1px 6px;border-radius:999px;background:color-mix(in srgb,var(--dsw-alias-label-secondary) 12%,transparent);color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}',
  '.meme-panel .mk-tab.on .mk-tab-badge{background:var(--mm-brand-soft);color:var(--dsw-alias-brand-primary)}',
  '.mk-tab-pane{display:flex;flex-direction:column;gap:14px;width:100%;animation:mp-tab-in .2s var(--mm-ease-spring)}',
  '@keyframes mp-tab-in{from{opacity:0;transform:translateY(5px)}to{opacity:1;transform:none}}',

  // Grouped settings cards
  '.mm-settings-groups{display:flex;flex-direction:column;gap:12px;width:100%}',
  '.mm-settings-group,.mm-bindings-card{background:var(--mm-card-bg);border:1px solid var(--dsw-alias-border-l1);border-radius:14px;box-shadow:var(--mm-shadow-sm),var(--mm-inner-hl);overflow:hidden;display:flex;flex-direction:column}',
  '.mm-group-strategy{order:1}',
  '.mm-group-bindings{order:2}',
  '.mm-group-picker{order:3}',
  '.mm-group-source{order:4}',
  '.mm-group-advanced{order:5}',
  '.mm-bind-empty{font-size:12px;color:var(--dsw-alias-label-secondary);padding:10px 12px;border:1px dashed var(--dsw-alias-border-l1);border-radius:8px;width:100%;box-sizing:border-box}',
  '.mm-bind-list{display:flex;flex-direction:column;gap:8px;width:100%}',
  '.mm-bind-row{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:10px 12px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--mm-subtle-bg)}',
  '.mm-bind-row.disabled{opacity:.58}',
  '.mm-bind-main{display:flex;flex-direction:column;gap:6px;flex:1;min-width:200px}',
  '.mm-bind-badges{display:flex;flex-wrap:wrap;gap:6px}',
  '.mm-bind-pill{display:inline-flex;align-items:center;padding:2px 8px;border-radius:999px;font-size:11px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary)}',
  '.mm-bind-pill-override{border-color:color-mix(in srgb,var(--mm-accent) 45%,var(--dsw-alias-border-l1));color:var(--mm-accent)}',
  '.mm-bind-pill-append{border-color:color-mix(in srgb,var(--dsw-alias-label-secondary) 45%,var(--dsw-alias-border-l1))}',
  '.mm-bind-pill-prompt{border-color:color-mix(in srgb,var(--mm-accent) 35%,var(--dsw-alias-border-l1))}',
  '.mm-bind-packs{font-size:12px;color:var(--dsw-alias-label-secondary);word-break:break-word}',
  '.mm-bind-actions{display:flex;align-items:center;gap:6px;flex-shrink:0}',
  '.mm-bind-editor{display:flex;flex-direction:column;gap:10px;width:100%;box-sizing:border-box;padding:12px;border:1px solid color-mix(in srgb,var(--mm-accent) 40%,var(--dsw-alias-border-l1));border-radius:10px;background:var(--mm-subtle-bg)}',
  '.mm-bind-editor-title{font-size:12px;font-weight:600;color:var(--dsw-alias-label-primary)}',
  '.mm-bind-field{display:flex;flex-direction:column;gap:5px;width:100%}',
  '.mm-bind-label{font-size:11px;color:var(--dsw-alias-label-secondary)}',
  '.mm-bind-pack-grid{display:flex;flex-wrap:wrap;gap:6px}',
  '.mm-bind-pack-chip{display:inline-flex;align-items:center;gap:5px;padding:4px 9px;border-radius:8px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);font-size:12px;cursor:pointer;user-select:none}',
  '.mm-bind-pack-chip.on{border-color:var(--mm-accent);color:var(--mm-accent)}',
  '.mm-bind-error{font-size:12px;color:var(--dsw-alias-state-danger,#dc2626)}',
  '.mm-group-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:11px 14px;background:var(--mm-subtle-bg);border-bottom:1px solid color-mix(in srgb,var(--dsw-alias-border-l1) 75%,transparent)}',
  '.mm-group-title{margin:0;font-size:12px;font-weight:600;color:var(--dsw-alias-label-primary);letter-spacing:.02em}',
  '.mm-group-desc{font-size:11px;color:var(--dsw-alias-label-secondary)}',
  '.mm-group-body{display:flex;flex-direction:column}',
  '.mm-setting-item{display:flex;flex-direction:column;gap:8px;padding:12px 14px}',
  '.mm-setting-item + .mm-setting-item{border-top:1px solid color-mix(in srgb,var(--dsw-alias-border-l1) 62%,transparent)}',
  '.mm-setting-hint{font-size:11px;line-height:1.55;color:var(--dsw-alias-label-secondary);width:100%}',

  // Pack cards & Meme cards
  '.meme-panel .meme-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:12px}',
  '.meme-panel .meme-card{border:1px solid var(--dsw-alias-border-l1);border-radius:12px;overflow:hidden;background:var(--mm-card-bg);display:flex;flex-direction:column;box-shadow:var(--mm-shadow-sm);transition:transform .2s var(--mm-ease-spring),box-shadow .2s var(--mm-ease-spring),border-color .16s var(--mm-ease-spring)}',
  '.meme-panel .meme-card:hover{transform:translateY(-2px);border-color:var(--mm-brand-border);box-shadow:var(--mm-shadow-md)}',
  '.meme-panel .meme-thumb-wrap{width:100%;height:124px;overflow:hidden;background-color:var(--mm-matte-bg);background-image:var(--mm-matte-check);background-size:12px 12px;border-bottom:1px solid color-mix(in srgb,var(--dsw-alias-border-l1) 55%,transparent)}',
  '.meme-panel .meme-thumb{width:100%;height:100%;background-size:contain;background-position:center center;background-repeat:no-repeat;transition:transform .32s var(--mm-ease-spring);will-change:transform}',
  '.meme-panel .meme-card:hover .meme-thumb{transform:scale(1.04)}',
  '.meme-modal .meme-shot{width:100%;height:220px;border-radius:10px;background-size:contain,12px 12px;background-position:center center,0 0;background-repeat:no-repeat,repeat;background-color:var(--mm-matte-bg);border:1px solid color-mix(in srgb,var(--dsw-alias-border-l1) 70%,transparent)}',
  '.meme-panel .meta{padding:9px 10px 10px;display:flex;flex-direction:column;gap:5px;min-height:80px}',
  '.meme-panel .tag{display:inline-block;align-self:flex-start;font-size:11px;font-weight:500;color:var(--dsw-alias-brand-primary);text-transform:lowercase;background:var(--mm-brand-soft);border-radius:999px;padding:1px 8px}',
  '.meme-panel .cap{font-size:12px;line-height:1.4;color:var(--dsw-alias-label-secondary);overflow:hidden;text-overflow:ellipsis;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}',
  '.meme-panel .acts{display:flex;gap:6px;margin-top:auto;transition:opacity .16s var(--mm-ease-spring)}',
  '.meme-panel .acts button{padding:3px 10px;font-size:12px;border-radius:7px}',
  '.meme-panel .acts button.danger:hover:not(:disabled){border-color:var(--mm-danger);color:var(--mm-danger);background:var(--mm-danger-soft)}',
  '.meme-panel .empty{color:var(--dsw-alias-label-secondary);padding:24px;text-align:center}',

  '.mk-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(196px,1fr));gap:12px;width:100%}',
  '.mk-card{border:1px solid var(--dsw-alias-border-l1);border-radius:14px;overflow:hidden;background:var(--mm-card-bg);display:flex;flex-direction:column;box-shadow:var(--mm-shadow-sm);outline:none;transition:transform .2s var(--mm-ease-spring),box-shadow .2s var(--mm-ease-spring),border-color .18s var(--mm-ease-spring)}',
  '.mk-card:hover{transform:translateY(-2px);border-color:var(--mm-brand-border);box-shadow:var(--mm-shadow-md)}',
  '.mk-card.is-enabled{border-color:var(--mm-brand-border);box-shadow:0 0 0 1px color-mix(in srgb,var(--dsw-alias-brand-primary) 14%,transparent),var(--mm-shadow-sm)}',
  '.mk-card.is-enabled:hover{border-color:var(--dsw-alias-brand-primary);box-shadow:0 0 0 1px color-mix(in srgb,var(--dsw-alias-brand-primary) 26%,transparent),var(--mm-shadow-md)}',
  '.mk-card-open{cursor:pointer}',
  '.mk-card-open:focus-visible{box-shadow:var(--mm-ring);border-color:var(--dsw-alias-brand-primary)}',
  '.mk-cover{position:relative;overflow:hidden;width:100%!important;height:136px!important;background-color:var(--mm-matte-bg);display:flex;align-items:center;justify-content:center;font-size:26px;font-weight:600;color:var(--dsw-alias-label-secondary)}',
  '.mk-cover-img{position:absolute;inset:0;background-size:cover;background-position:center 28%;background-repeat:no-repeat;transition:transform .34s var(--mm-ease-spring);will-change:transform}',
  '.mk-card:hover .mk-cover-img{transform:scale(1.04)}',
  '.mk-cover-fallback{background:color-mix(in srgb,var(--dsw-alias-brand-primary) 9%,var(--dsw-alias-bg-layer-2))}',
  '.mk-body{padding:11px 12px 12px;display:flex;flex-direction:column;gap:6px;flex:1}',
  '.mk-title{display:flex;align-items:center;justify-content:space-between;gap:8px}',
  '.mk-name{font-size:13px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
  '.mk-meta{font-size:11px;color:var(--dsw-alias-label-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
  '.mk-desc{font-size:12px;line-height:1.45;color:var(--dsw-alias-label-secondary);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}',
  '.mk-chips{display:flex;gap:4px;flex-wrap:wrap}',
  '.mk-chip{font-size:10px;color:var(--dsw-alias-label-secondary);background:var(--mm-subtle-bg);border:1px solid color-mix(in srgb,var(--dsw-alias-border-l1) 60%,transparent);border-radius:999px;padding:1px 8px}',

  // Progress bar with sheen shimmer
  '.mk-progress-wrap{display:flex;flex-direction:column;gap:4px}',
  '.mk-progress{height:5px;border-radius:999px;background:var(--dsw-alias-bg-layer-2);overflow:hidden}',
  '.mk-progress-bar{position:relative;overflow:hidden;height:100%;background:var(--dsw-alias-brand-primary);border-radius:999px;transition:width .3s var(--mm-ease-spring)}',
  '.mk-progress-bar::after{content:"";position:absolute;inset:0;background:linear-gradient(90deg,transparent 0%,color-mix(in srgb,var(--dsw-alias-label-primary-foreground) 40%,transparent) 50%,transparent 100%);transform:translateX(-100%);animation:mk-sheen 1.5s ease-in-out infinite}',
  '@keyframes mk-sheen{0%{transform:translateX(-100%)}100%{transform:translateX(100%)}}',
  '.mk-progress-text{font-size:10px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}',
  '.mk-progress-unknown{width:35%;animation:mk-slide 1.2s ease-in-out infinite}',
  '@keyframes mk-slide{0%{margin-left:0}50%{margin-left:65%}100%{margin-left:0}}',
  '.mk-acts{display:flex;flex-wrap:wrap;gap:6px;margin-top:auto;transition:opacity .16s var(--mm-ease-spring)}',
  '.mk-acts button{padding:3px 11px;font-size:12px;border-radius:7px}',
  '.mk-acts button.mk-danger:hover:not(:disabled){border-color:var(--mm-danger);color:var(--mm-danger);background:var(--mm-danger-soft)}',
  '.mk-empty{width:100%;color:var(--dsw-alias-label-secondary);padding:24px 16px;text-align:center;border:1px dashed var(--dsw-alias-border-l1);border-radius:12px;background:var(--mm-subtle-bg);font-size:12px;box-sizing:border-box}',
  '@media (hover:hover){.mk-card .mk-acts,.meme-panel .meme-card .acts{opacity:.82}.mk-card:hover .mk-acts,.mk-card:focus-within .mk-acts,.meme-panel .meme-card:hover .acts,.meme-panel .meme-card:focus-within .acts{opacity:1}}',

  // Modals & Drag-and-drop Upload Dropzone
  '.meme-modal-mask{position:fixed;inset:0;background:rgba(0,0,0,.46);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);display:flex;align-items:center;justify-content:center;z-index:1000;padding:20px;animation:mm-mask-in .16s ease-out}',
  '@keyframes mm-mask-in{from{opacity:0}to{opacity:1}}',
  '.meme-modal{background:var(--dsw-alias-bg-layer-1);border:1px solid color-mix(in srgb,var(--dsw-alias-border-l1) 92%,transparent);border-radius:16px;padding:18px;width:360px;max-width:100%;box-shadow:var(--mm-shadow-lg),var(--mm-inner-hl);display:flex;flex-direction:column;gap:11px;animation:mm-modal-in .2s var(--mm-ease-spring)}',
  '@keyframes mm-modal-in{from{opacity:0;transform:translateY(10px) scale(.96)}to{opacity:1;transform:none}}',
  '.meme-modal h3{margin:0;font-size:15px;font-weight:600}',
  '.meme-modal p{margin:0;line-height:1.55;color:var(--dsw-alias-label-secondary)}',
  '.meme-modal .field{display:flex;flex-direction:column;gap:5px}',
  '.meme-modal input[type=text],.meme-modal input[type=password],.meme-modal select,.meme-modal textarea{box-sizing:border-box;width:100%}',
  '.meme-modal .field label{font-size:11px;font-weight:500;color:var(--dsw-alias-label-secondary)}',
  '.meme-modal .hint{font-size:11px;line-height:1.5;color:var(--dsw-alias-label-secondary)}',
  '.meme-modal .field.bad label{color:var(--mm-danger)}',
  '.meme-modal .field.bad input[type=text]{border-color:var(--mm-danger)}',
  '.meme-modal .modal-acts{display:flex;gap:8px;justify-content:flex-end;margin-top:4px}',
  '.meme-modal .modal-acts button{padding:6px 14px}',
  '.meme-modal-head{display:flex;align-items:flex-start;gap:8px;margin:-4px -4px 0 0}',
  '.meme-modal-head h3{flex:1;margin:0}',
  '.meme-panel .meme-x{flex:none;border:none;background:transparent;cursor:pointer;font-size:18px;line-height:1;padding:3px 8px;border-radius:8px;color:var(--dsw-alias-label-secondary)}',
  '.meme-panel .meme-x:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);border-color:transparent}',

  // Upload dropzone
  '.mm-dropzone{position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;padding:20px 14px;border:1.5px dashed color-mix(in srgb,var(--dsw-alias-border-l1) 80%,var(--dsw-alias-label-secondary));border-radius:12px;background:var(--mm-subtle-bg);text-align:center;cursor:pointer;outline:none;transition:border-color .18s var(--mm-ease-spring),background .18s var(--mm-ease-spring),transform .18s var(--mm-ease-spring),box-shadow .18s var(--mm-ease-spring)}',
  '.mm-dropzone:hover{border-color:var(--mm-brand-border);background:color-mix(in srgb,var(--dsw-alias-brand-primary) 5%,var(--mm-subtle-bg))}',
  '.mm-dropzone:focus-visible{box-shadow:var(--mm-ring);border-color:var(--dsw-alias-brand-primary)}',
  '.mm-dropzone.has-file{padding:8px;border-style:solid;border-color:var(--dsw-alias-border-l1)}',
  '.mm-dropzone.is-dragover{border-color:var(--dsw-alias-brand-primary);border-style:dashed;background:var(--mm-brand-soft);transform:scale(1.015);box-shadow:0 0 0 4px var(--mm-brand-softer)}',
  '.mm-dropzone-compact{padding:10px 12px;text-align:left}',
  '.mm-dropzone-hint{font-size:11px;color:var(--dsw-alias-label-secondary);line-height:1.45}',

  // Batch upload queue
  '.mm-batch-toolbar{align-items:center}',
  '.mm-batch-list{display:flex;flex-direction:column;gap:8px;max-height:320px;overflow-y:auto;padding-right:2px;scrollbar-width:thin;scrollbar-color:color-mix(in srgb,var(--dsw-alias-label-secondary) 30%,transparent) transparent}',
  '.mm-batch-item{display:flex;gap:10px;padding:8px;border:1px solid var(--dsw-alias-border-l1);border-radius:11px;background:var(--mm-card-bg);transition:border-color .15s var(--mm-ease-spring),background .15s var(--mm-ease-spring)}',
  '.mm-batch-item.is-uploaded{opacity:.72;border-color:color-mix(in srgb,var(--dsw-alias-brand-primary) 36%,var(--dsw-alias-border-l1))}',
  '.mm-batch-item.is-error{border-color:color-mix(in srgb,var(--mm-danger) 55%,var(--dsw-alias-border-l1));background:color-mix(in srgb,var(--mm-danger) 4%,var(--mm-card-bg))}',
  '.mm-batch-thumb{width:64px;height:64px;flex:none;border-radius:9px;background-color:var(--mm-matte-bg);background-size:contain,10px 10px;background-position:center center,0 0;background-repeat:no-repeat,repeat;border:1px solid color-mix(in srgb,var(--dsw-alias-border-l1) 70%,transparent)}',
  '.mm-batch-fields{flex:1;min-width:0;display:flex;flex-direction:column;gap:6px}',
  '.mm-batch-head{display:flex;align-items:center;gap:6px;flex-wrap:wrap}',
  '.mm-batch-name{flex:1;min-width:0;font-size:12px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
  '.mm-batch-status{flex:none;font-size:10px;font-weight:600;padding:1px 7px;border-radius:999px;background:var(--mm-subtle-bg);color:var(--dsw-alias-label-secondary);border:1px solid color-mix(in srgb,var(--dsw-alias-border-l1) 70%,transparent)}',
  '.mm-batch-status.is-recognizing,.mm-batch-status.is-uploading{background:var(--mm-brand-soft);color:var(--dsw-alias-brand-primary);border-color:var(--mm-brand-border)}',
  '.mm-batch-status.is-ready,.mm-batch-status.is-uploaded{background:color-mix(in srgb,var(--dsw-alias-brand-primary) 16%,transparent);color:var(--dsw-alias-brand-primary);border-color:var(--mm-brand-border)}',
  '.mm-batch-status.is-error{background:var(--mm-danger-soft);color:var(--mm-danger);border-color:color-mix(in srgb,var(--mm-danger) 42%,transparent)}',
  '.meme-panel .mm-batch-mini{padding:2px 8px;font-size:11px;border-radius:7px}',
  '.mm-batch-err{font-size:11px;color:var(--mm-danger);line-height:1.4}',
  '.mm-batch-inputs{display:grid;grid-template-columns:1fr 1fr;gap:6px}',
  '.mm-batch-inputs input,.mm-batch-inputs select{padding:4px 8px;font-size:12px}',

  // Pack Health Audit Modal
  '.mm-health-cards{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}',
  '.meme-panel .mm-health-card{display:flex;flex-direction:column;align-items:flex-start;gap:2px;padding:9px 11px;border-radius:11px;background:var(--mm-subtle-bg);border:1px solid var(--dsw-alias-border-l1);text-align:left;transition:border-color .15s var(--mm-ease-spring),background .15s var(--mm-ease-spring),box-shadow .15s var(--mm-ease-spring)}',
  '.meme-panel .mm-health-card.has-issue{border-color:color-mix(in srgb,var(--mm-danger) 38%,var(--dsw-alias-border-l1));background:color-mix(in srgb,var(--mm-danger) 5%,var(--mm-subtle-bg))}',
  '.meme-panel .mm-health-card.on{border-color:var(--dsw-alias-brand-primary);background:var(--mm-brand-soft);box-shadow:0 0 0 2px var(--mm-brand-softer)}',
  '.mm-health-num{font-size:18px;font-weight:700;line-height:1.15;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-primary)}',
  '.mm-health-card.has-issue .mm-health-num{color:var(--mm-danger)}',
  '.mm-health-card.on .mm-health-num{color:var(--dsw-alias-brand-primary)}',
  '.mm-health-lbl{font-size:11px;color:var(--dsw-alias-label-secondary)}',
  '.mm-health-safe{font-size:11px;line-height:1.5;padding:7px 10px;border-radius:9px;background:var(--mm-subtle-bg);border:1px solid color-mix(in srgb,var(--dsw-alias-border-l1) 75%,transparent);color:var(--dsw-alias-label-secondary)}',
  '.mm-health-list{display:flex;flex-direction:column;gap:6px;max-height:220px;overflow-y:auto;padding:8px;border:1px solid var(--dsw-alias-border-l1);border-radius:11px;background:var(--mm-subtle-bg);scrollbar-width:thin;scrollbar-color:color-mix(in srgb,var(--dsw-alias-label-secondary) 30%,transparent) transparent}',
  '.mm-health-item{display:flex;flex-direction:column;gap:2px;padding:6px 8px;border-radius:8px;background:var(--mm-card-bg);border:1px solid color-mix(in srgb,var(--dsw-alias-border-l1) 65%,transparent)}',
  '.mm-health-item-main{font-size:12px;font-weight:500;color:var(--dsw-alias-label-primary);word-break:break-all}',
  '.mm-health-item-sub{font-size:11px;color:var(--dsw-alias-label-secondary);word-break:break-all}',
  '.mm-health-empty{font-size:12px;color:var(--dsw-alias-label-secondary);text-align:center;padding:18px 8px}',
  '.mm-health-check{display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--dsw-alias-label-primary);cursor:pointer}',
  '.meme-panel .notice.mm-health-err{border-left-color:var(--mm-danger);border-color:color-mix(in srgb,var(--mm-danger) 36%,var(--dsw-alias-border-l1));background:var(--mm-danger-soft)}',

  // Optional Embedding (L4) settings subsection
  '.mm-embed-panel{display:flex;flex-direction:column;gap:8px;padding:10px 12px;border-radius:11px;background:var(--mm-subtle-bg);border:1px solid color-mix(in srgb,var(--dsw-alias-border-l1) 75%,transparent)}',
  '.mm-embed-field{display:flex;flex-direction:column;gap:4px}',
  '.mm-embed-field label{font-size:11px;font-weight:500;color:var(--dsw-alias-label-secondary)}',
  '.mm-embed-field input[type=text],.mm-embed-field input[type=password]{width:100%;box-sizing:border-box}',
  '.mm-embed-clear{display:inline-flex;align-items:center;gap:4px;font-size:11px;color:var(--dsw-alias-label-secondary);cursor:pointer;white-space:nowrap}',
  '.mm-embed-status{font-size:11px;line-height:1.45;padding:6px 9px;border-radius:8px;border:1px solid var(--dsw-alias-border-l1)}',
  '.mm-embed-status.is-ok{background:var(--mm-brand-softer);border-color:var(--mm-brand-border);color:var(--dsw-alias-label-primary)}',
  '.mm-embed-status.is-err{background:var(--mm-danger-soft);border-color:color-mix(in srgb,var(--mm-danger) 42%,transparent);color:var(--mm-danger)}',
  '.mm-embed-progress{margin-top:2px}',

  // Preview grid & directory browser list
  '.mk-preview{display:grid;grid-template-columns:repeat(auto-fill,minmax(84px,1fr));gap:6px;max-height:300px;overflow:auto;padding:2px;scrollbar-width:thin;scrollbar-color:color-mix(in srgb,var(--dsw-alias-label-secondary) 30%,transparent) transparent}',
  '.mk-preview a{display:block;height:84px;border-radius:9px;border:1px solid var(--dsw-alias-border-l1);background-size:contain;background-position:center;background-repeat:no-repeat;background-color:var(--mm-matte-bg);transition:border-color .15s var(--mm-ease-spring),transform .16s var(--mm-ease-spring)}',
  '.mk-preview a:hover{border-color:var(--dsw-alias-brand-primary);transform:translateY(-1px) scale(1.03)}',
  '.mm-dir-list{height:240px;overflow-y:auto;display:flex;flex-direction:column;gap:2px;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;padding:4px;background:var(--mm-subtle-bg);scrollbar-width:thin;scrollbar-color:color-mix(in srgb,var(--dsw-alias-label-secondary) 30%,transparent) transparent}',
  '.mm-dir-list button{text-align:left;padding:6px 10px;font-size:13px;border-color:transparent;background:transparent}',
  '.mm-dir-list button:hover:not(:disabled){background:var(--dsw-alias-bg-layer-1);border-color:var(--dsw-alias-border-l1)}',
  '.mk-preview::-webkit-scrollbar,.mm-dir-list::-webkit-scrollbar,.meme-panel .pack-dd-menu::-webkit-scrollbar{width:6px;height:6px}',
  '.mk-preview::-webkit-scrollbar-track,.mm-dir-list::-webkit-scrollbar-track,.meme-panel .pack-dd-menu::-webkit-scrollbar-track{background:transparent}',
  '.mk-preview::-webkit-scrollbar-thumb,.mm-dir-list::-webkit-scrollbar-thumb,.meme-panel .pack-dd-menu::-webkit-scrollbar-thumb{background:color-mix(in srgb,var(--dsw-alias-label-secondary) 28%,transparent);border-radius:999px}',

  // Library quick-start guide bar (issue #82)
  '.mm-quick-guide{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;width:100%;box-sizing:border-box;padding:8px 11px;border-radius:10px;background:var(--mm-subtle-bg);border:1px solid color-mix(in srgb,var(--dsw-alias-border-l1) 75%,transparent);font-size:11.5px;line-height:1.5;color:var(--dsw-alias-label-secondary)}',
  '.mm-quick-guide-text{flex:1 1 240px;min-width:0}',
  '.meme-panel .mm-quick-guide-link{flex:none;padding:3px 9px;font-size:11.5px;border-radius:999px;border-color:var(--mm-brand-border);background:var(--mm-brand-softer);color:var(--dsw-alias-brand-primary)}',
  '.meme-panel .mm-quick-guide-link:hover:not(:disabled){background:var(--mm-brand-soft);border-color:var(--dsw-alias-brand-primary)}',

  // Footer
  '.meme-panel .meme-footer{display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:8px;margin-top:8px;padding-top:12px;border-top:1px solid var(--dsw-alias-border-l1);font-size:12px;color:var(--dsw-alias-label-secondary)}',
  '.meme-panel .meme-footer a{color:var(--dsw-alias-brand-primary);text-decoration:none;white-space:nowrap}',
  '.meme-panel .meme-footer a:hover{text-decoration:underline}',

  // Reduced motion for panel
  '@media (prefers-reduced-motion:reduce){.meme-panel .notice,.mk-tab-pane,.meme-modal-mask,.meme-modal,.mk-progress-unknown,.mk-progress-bar::after{animation:none!important}.meme-panel .switch,.meme-panel .switch::after,.meme-panel button,.meme-panel input,.meme-panel select,.meme-panel textarea,.meme-panel .mk-tab,.mk-card,.mk-cover-img,.meme-panel .meme-card,.meme-panel .meme-thumb,.mk-progress-bar,.mk-acts,.meme-panel .acts,.mm-dropzone,.mk-preview a,.mm-batch-item,.meme-panel .mm-health-card{transition:none!important}.mk-card:hover,.mk-card:hover .mk-cover-img,.meme-panel .meme-card:hover,.meme-panel .meme-card:hover .meme-thumb,.meme-panel button:active:not(:disabled),.mm-dropzone.is-dragover,.mk-preview a:hover{transform:none!important}}',
].join('')

// Keep `.meme-picker{...z-index:2147481000...}` and `.meme-picker .mp-hover{...z-index:2147482000...}` verbatim (issue #74).
// NEVER put `transform` or `animation` on `.meme-picker` itself (issue #70 / #77).
export const PICKER_CSS = [
  '.meme-trigger{' + SHARED_TOKENS + ';display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:9px;cursor:pointer;color:var(--dsw-alias-label-secondary);background:transparent;border:none;line-height:1;outline:none;transition:background .15s var(--mm-ease-spring),color .15s var(--mm-ease-spring),transform .14s var(--mm-ease-spring),box-shadow .16s var(--mm-ease-spring)}',
  '.meme-trigger svg{display:block;transition:transform .22s var(--mm-ease-bounce)}',
  '.meme-trigger:hover{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}',
  '.meme-trigger:hover svg{transform:scale(1.12) rotate(-7deg)}',
  '.meme-trigger:active{transform:scale(.9)}',
  '.meme-trigger:focus-visible{box-shadow:var(--mm-ring)}',
  '.meme-trigger.active{color:var(--dsw-alias-brand-primary);background:var(--mm-brand-soft);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--dsw-alias-brand-primary) 34%,transparent),0 0 0 3px var(--mm-brand-softer)}',
  '.meme-trigger.active svg{transform:scale(1.06) rotate(4deg)}',

  '.meme-picker{position:absolute;bottom:calc(100% + 8px);left:0;box-sizing:border-box;width:min(480px,92vw);z-index:2147481000;display:flex;flex-direction:column;height:min(46vh,calc(100vh - 32px));max-height:min(46vh,calc(100vh - 32px));font-size:12px;color:var(--dsw-alias-label-primary);' + SHARED_TOKENS + '}',
  '.meme-picker .mp-body{flex:1 1 auto;min-height:0;display:flex;flex-direction:column;gap:8px;padding:12px;box-sizing:border-box;background:var(--mm-glass);backdrop-filter:blur(18px) saturate(1.25);-webkit-backdrop-filter:blur(18px) saturate(1.25);border:1px solid color-mix(in srgb,var(--dsw-alias-border-l1) 92%,transparent);border-radius:16px;box-shadow:var(--mm-shadow-lg),var(--mm-inner-hl);overflow:hidden;transform-origin:50% 100%;will-change:opacity,transform;backface-visibility:hidden}',
  '.meme-picker.mp-pre .mp-body{opacity:0}',
  '.meme-picker.mp-pre{pointer-events:none}',
  '.meme-picker.mp-in .mp-body{animation:mp-picker-in .18s var(--mm-ease-spring)}',
  '.meme-picker.mp-out{pointer-events:none}',
  '.meme-picker.mp-out .mp-body{animation:mp-picker-out .12s ease-in forwards}',
  '@keyframes mp-picker-in{from{opacity:0;transform:translateY(10px) scale(.975)}to{opacity:1;transform:none}}',
  '@keyframes mp-picker-out{from{opacity:1;transform:none}to{opacity:0;transform:translateY(6px) scale(.985)}}',

  '.meme-picker .mp-modes{flex:none;display:inline-flex;align-items:center;gap:4px;padding:3px;border-radius:10px;background:var(--mm-subtle-bg);border:1px solid color-mix(in srgb,var(--dsw-alias-border-l1) 75%,transparent)}',
  '.meme-picker .mp-mode{flex:1;display:inline-flex;align-items:center;justify-content:center;gap:4px;padding:4px 8px;border-radius:7px;border:1px solid transparent;background:transparent;color:var(--dsw-alias-label-secondary);font-size:11px;font-weight:500;cursor:pointer;outline:none;transition:background .15s var(--mm-ease-spring),color .15s var(--mm-ease-spring),border-color .15s var(--mm-ease-spring),box-shadow .15s var(--mm-ease-spring),transform .12s var(--mm-ease-spring)}',
  '.meme-picker .mp-mode:hover:not(.on){color:var(--dsw-alias-label-primary);background:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 52%,transparent)}',
  '.meme-picker .mp-mode:active{transform:scale(.95)}',
  '.meme-picker .mp-mode:focus-visible{box-shadow:var(--mm-ring);border-color:var(--dsw-alias-brand-primary)}',
  '.meme-picker .mp-mode.on{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-1);border-color:color-mix(in srgb,var(--dsw-alias-border-l1) 85%,transparent);box-shadow:var(--mm-shadow-sm);font-weight:600}',
  '.meme-picker .mp-mode .n{font-size:10px;opacity:.75;font-variant-numeric:tabular-nums}',
  '.meme-picker .mp-mode.on .n{color:var(--dsw-alias-brand-primary);opacity:1}',

  '.meme-picker .mp-head{display:flex;gap:6px;align-items:center;flex:none}',
  '.meme-picker .mp-search{flex:1 1 auto;min-width:0;background:var(--mm-subtle-bg);color:var(--dsw-alias-label-primary);border:1px solid var(--dsw-alias-border-l1);border-radius:9px;padding:5px 10px;font-size:12px;outline:none;transition:border-color .15s var(--mm-ease-spring),background .15s var(--mm-ease-spring),box-shadow .15s var(--mm-ease-spring)}',
  '.meme-picker .mp-search:focus{background:var(--dsw-alias-bg-layer-1);border-color:var(--dsw-alias-brand-primary);box-shadow:0 0 0 3px var(--mm-brand-soft)}',
  '.meme-picker .mp-search:focus-visible{box-shadow:var(--mm-ring);border-color:var(--dsw-alias-brand-primary)}',
  '.meme-picker .mp-clear{flex:none;padding:4px 10px;border-radius:9px;border:1px solid var(--dsw-alias-border-l1);background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;font-size:11px;outline:none;transition:border-color .14s var(--mm-ease-spring),color .14s var(--mm-ease-spring),background .14s var(--mm-ease-spring),transform .12s var(--mm-ease-spring)}',
  '.meme-picker .mp-clear:hover{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-label-primary);background:var(--mm-brand-softer)}',
  '.meme-picker .mp-clear:active{transform:scale(.94)}',
  '.meme-picker .mp-clear:focus-visible{box-shadow:var(--mm-ring);border-color:var(--dsw-alias-brand-primary)}',
  '.meme-picker .mp-count{flex:none;font-size:11px;color:var(--dsw-alias-label-secondary);white-space:nowrap;font-variant-numeric:tabular-nums}',

  '.meme-picker .mp-toggle{flex:none;display:inline-flex;align-items:center}',
  '.meme-picker .mp-toggle .caret{display:inline-block;margin-left:4px;font-size:9px;line-height:1;opacity:.75;transition:transform .2s var(--mm-ease-spring)}',
  '.meme-picker .mp-toggle.open .caret{transform:rotate(180deg)}',
  '.meme-picker .mp-filters{flex:none;display:flex;flex-direction:column;gap:6px;max-height:min(168px,32vh);overflow-y:auto;padding:7px 8px;border-radius:11px;background:var(--mm-subtle-bg);border:1px solid color-mix(in srgb,var(--dsw-alias-border-l1) 70%,transparent);animation:mp-filters-in .18s var(--mm-ease-spring);scrollbar-width:thin;scrollbar-color:color-mix(in srgb,var(--dsw-alias-label-secondary) 30%,transparent) transparent}',
  '@keyframes mp-filters-in{from{opacity:0;transform:translateY(-6px)}to{opacity:1;transform:none}}',
  '.meme-picker .mp-filter-row{display:flex;gap:5px;align-items:flex-start;flex-wrap:wrap}',
  '.meme-picker .mp-filter-label{flex:none;width:28px;font-size:11px;line-height:22px;color:var(--dsw-alias-label-secondary)}',
  '.meme-picker .mp-tag{padding:3px 10px;border-radius:999px;border:1px solid var(--dsw-alias-border-l1);cursor:pointer;background:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 65%,transparent);color:var(--dsw-alias-label-secondary);font-size:11px;white-space:nowrap;flex:none;outline:none;transition:background .14s var(--mm-ease-spring),color .14s var(--mm-ease-spring),border-color .14s var(--mm-ease-spring),transform .12s var(--mm-ease-spring),box-shadow .14s var(--mm-ease-spring)}',
  '.meme-picker .mp-tag:hover{border-color:var(--mm-brand-border);color:var(--dsw-alias-label-primary);background:var(--mm-brand-softer)}',
  '.meme-picker .mp-tag:active{transform:scale(.94)}',
  '.meme-picker .mp-tag:focus-visible{box-shadow:var(--mm-ring);border-color:var(--dsw-alias-brand-primary)}',
  '.meme-picker .mp-tag.on{background:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-label-primary-foreground);box-shadow:0 2px 6px color-mix(in srgb,var(--dsw-alias-brand-primary) 28%,transparent)}',
  '.meme-picker .mp-tag .n{opacity:.72;margin-left:3px;font-size:10px;font-variant-numeric:tabular-nums}',

  '.meme-picker .mp-grid{flex:1 1 auto;min-height:0;overflow-y:auto;overflow-x:hidden;display:flex;flex-wrap:wrap;align-content:flex-start;gap:8px;padding:4px 2px;scrollbar-width:thin;scrollbar-color:color-mix(in srgb,var(--dsw-alias-label-secondary) 30%,transparent) transparent}',
  '.meme-picker .mp-grid::-webkit-scrollbar,.meme-picker .mp-filters::-webkit-scrollbar{width:6px;height:6px}',
  '.meme-picker .mp-grid::-webkit-scrollbar-track,.meme-picker .mp-filters::-webkit-scrollbar-track{background:transparent}',
  '.meme-picker .mp-grid::-webkit-scrollbar-thumb,.meme-picker .mp-filters::-webkit-scrollbar-thumb{background:color-mix(in srgb,var(--dsw-alias-label-secondary) 28%,transparent);border-radius:999px}',
  '.meme-picker .mp-grid::-webkit-scrollbar-thumb:hover,.meme-picker .mp-filters::-webkit-scrollbar-thumb:hover{background:color-mix(in srgb,var(--dsw-alias-label-secondary) 48%,transparent)}',

  '.meme-picker .mp-cell{position:relative;width:76px;height:76px;flex:0 0 76px;border:1px solid color-mix(in srgb,var(--dsw-alias-border-l1) 85%,transparent);border-radius:12px;overflow:hidden;cursor:pointer;background-color:var(--mm-matte-bg);background-size:cover,12px 12px;background-position:center center,0 0;background-repeat:no-repeat,repeat;box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--dsw-alias-label-primary) 4%,transparent);padding:0;display:block;outline:none;transition:border-color .15s var(--mm-ease-spring),transform .18s var(--mm-ease-spring),box-shadow .18s var(--mm-ease-spring)}',
  '.meme-picker .mp-cell:hover{border-color:var(--dsw-alias-brand-primary);transform:translateY(-2px) scale(1.04);box-shadow:var(--mm-shadow-md);z-index:1}',
  '.meme-picker .mp-cell:active{transform:scale(.92);transition-duration:70ms}',
  '.meme-picker .mp-cell:focus-visible{border-color:var(--dsw-alias-brand-primary);box-shadow:var(--mm-ring);transform:translateY(-2px) scale(1.04);z-index:1}',
  '.meme-picker .mp-pin{position:absolute;top:4px;right:4px;width:20px;height:20px;border-radius:999px;display:inline-flex;align-items:center;justify-content:center;font-size:11px;line-height:1;color:var(--dsw-alias-label-secondary);background:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 82%,transparent);border:1px solid color-mix(in srgb,var(--dsw-alias-border-l1) 80%,transparent);opacity:0;cursor:pointer;transition:opacity .14s var(--mm-ease-spring),transform .14s var(--mm-ease-spring),background .14s var(--mm-ease-spring),color .14s var(--mm-ease-spring)}',
  '.meme-picker .mp-cell:hover .mp-pin,.meme-picker .mp-cell:focus-visible .mp-pin,.meme-picker .mp-pin.on{opacity:1}',
  '.meme-picker .mp-pin:hover{transform:scale(1.1);border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary)}',
  '.meme-picker .mp-pin.on{background:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-label-primary-foreground);box-shadow:0 1px 4px color-mix(in srgb,var(--dsw-alias-brand-primary) 35%,transparent)}',
  '@media (hover:none){.meme-picker .mp-pin{opacity:.78}}',
  '.meme-picker .mp-empty{flex:1 1 auto;display:flex;align-items:center;justify-content:center;color:var(--dsw-alias-label-secondary);text-align:center;padding:28px 0}',

  // Loading shimmer state
  '.meme-picker .mp-loading{flex:1 1 auto;min-height:0;display:flex;flex-direction:column;gap:8px;padding:2px 0}',
  '.meme-picker .mp-skeleton-grid{display:flex;flex-wrap:wrap;gap:8px;padding:2px}',
  '.meme-picker .mp-skeleton{width:76px;height:76px;flex:0 0 76px;border-radius:12px;border:1px solid color-mix(in srgb,var(--dsw-alias-border-l1) 65%,transparent);background:linear-gradient(110deg,var(--mm-subtle-bg) 30%,color-mix(in srgb,var(--dsw-alias-label-primary) 7%,var(--mm-subtle-bg)) 50%,var(--mm-subtle-bg) 70%);background-size:220% 100%;animation:mp-shimmer 1.3s ease-in-out infinite}',
  '@keyframes mp-shimmer{0%{background-position:120% 0}100%{background-position:-100% 0}}',
  '.meme-picker .mp-loading-text{font-size:11px;color:var(--dsw-alias-label-secondary);text-align:center;padding-bottom:2px}',

  // Hover preview (keep .mp-hover un-transformed so alignPreviewElement measures exact geometry)
  '.meme-picker .mp-hover{position:fixed;z-index:2147482000;width:176px;pointer-events:none}',
  '.meme-picker .mp-hover-card{box-sizing:border-box;width:100%;background:var(--mm-glass);backdrop-filter:blur(18px) saturate(1.25);-webkit-backdrop-filter:blur(18px) saturate(1.25);border:1px solid color-mix(in srgb,var(--dsw-alias-border-l1) 92%,transparent);border-radius:14px;padding:8px;box-shadow:var(--mm-shadow-lg),var(--mm-inner-hl);display:flex;flex-direction:column;gap:6px;animation:mp-hover-in .15s var(--mm-ease-spring)}',
  '@keyframes mp-hover-in{from{opacity:0;transform:scale(.94) translateY(3px)}to{opacity:1;transform:none}}',
  '.meme-picker .mp-hover-img{width:144px;height:144px;margin:0 auto;border-radius:10px;border:1px solid color-mix(in srgb,var(--dsw-alias-border-l1) 70%,transparent);background-color:var(--mm-matte-bg);background-size:contain,12px 12px;background-position:center center,0 0;background-repeat:no-repeat,repeat}',
  '.meme-picker .mp-hover-tag{align-self:flex-start;font-size:10px;font-weight:500;color:var(--dsw-alias-brand-primary);background:var(--mm-brand-soft);border-radius:999px;padding:1px 8px}',
  '.meme-picker .mp-hover-cap{font-size:12px;font-weight:500;line-height:1.45;color:var(--dsw-alias-label-primary);max-height:3.9em;overflow:hidden;word-break:break-word}',
  '.meme-picker .mp-hover-file{font-size:10px;color:var(--dsw-alias-label-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;opacity:.85}',

  // Reduced motion for picker & trigger
  '@media (prefers-reduced-motion:reduce){.meme-picker.mp-in .mp-body,.meme-picker.mp-out .mp-body,.meme-picker .mp-filters,.meme-picker .mp-hover-card,.meme-picker .mp-skeleton{animation:none!important}.meme-trigger,.meme-trigger svg,.meme-picker .mp-mode,.meme-picker .mp-search,.meme-picker .mp-clear,.meme-picker .mp-toggle .caret,.meme-picker .mp-tag,.meme-picker .mp-cell,.meme-picker .mp-pin{transition:none!important}.meme-trigger:hover svg,.meme-trigger:active,.meme-trigger.active svg,.meme-picker .mp-mode:active,.meme-picker .mp-cell:hover,.meme-picker .mp-cell:active,.meme-picker .mp-cell:focus-visible,.meme-picker .mp-pin:hover,.meme-picker .mp-tag:active,.meme-picker .mp-clear:active{transform:none!important}}',
].join('')

export const ZOOM_CSS = [
  'img[data-meme-img],[data-slot="conversation.chat.node"] img{cursor:zoom-in}',
  INTERACTIVE_IMG_SEL.split(',')
    .map((s) => '[data-slot="conversation.chat.node"] ' + s + ' img{cursor:inherit}')
    .join(''),
  // Chat bubble decorated sticker entrance & subtle tactile hover
  'img[data-meme-img]{border-radius:12px;box-shadow:0 2px 10px rgba(0,0,0,.1);transition:transform .2s cubic-bezier(0.22,1,0.36,1),box-shadow .2s cubic-bezier(0.22,1,0.36,1);animation:meme-chat-in .24s cubic-bezier(0.22,1,0.36,1) both}',
  'img[data-meme-img]:hover{transform:translateY(-2px) scale(1.025);box-shadow:0 8px 22px rgba(0,0,0,.16)}',
  '@keyframes meme-chat-in{from{opacity:0;transform:translateY(4px) scale(.94)}to{opacity:1;transform:none}}',
  // Fullscreen lightbox entrance & pill badge
  '[data-meme-zoom="1"]{animation:mm-zoom-bg-in .18s ease-out}',
  '[data-meme-zoom-img="1"]{animation:mm-zoom-img-in .22s cubic-bezier(0.22,1,0.36,1)}',
  '@keyframes mm-zoom-bg-in{from{opacity:0}to{opacity:1}}',
  '@keyframes mm-zoom-img-in{from{opacity:0;scale:.92}to{opacity:1;scale:1}}',
  '[data-meme-zoom-badge="1"]{font-variant-numeric:tabular-nums;letter-spacing:.02em}',
  '@media (prefers-reduced-motion:reduce){img[data-meme-img],[data-meme-zoom="1"],[data-meme-zoom-img="1"]{animation:none!important;transition:none!important}img[data-meme-img]:hover{transform:none!important}}',
].join('')

export const LAYOUT_CSS =
  '[data-meme-layout="stacked"]{display:flex;flex-direction:column;align-items:flex-start;gap:6px}'
  + '[data-meme-layout="stacked"][data-chat-flow-kind="user"],'
  + '[data-meme-layout="stacked"][data-chat-flow-kind="steering"]{align-items:flex-end}'
