/**
 * 客户端样式表与归属标记工具（issue #32 / #44 / #50 / #57 / #74）。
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

export const PANEL_CSS = [
  '.meme-panel{display:flex;flex-direction:column;gap:14px;padding:4px 0;font-size:13px;color:var(--dsw-alias-label-primary)}',
  '.meme-panel .row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}',
  '.meme-panel .section-title{font-size:12px;font-weight:600;color:var(--dsw-alias-label-secondary);text-transform:uppercase;letter-spacing:.04em;margin:2px 0 -4px}',
  '.meme-panel .pack-dd{position:relative;flex:1;min-width:160px}',
  '.meme-panel .pack-dd-btn{width:100%;display:flex;align-items:center;justify-content:space-between;gap:8px;text-align:left;cursor:pointer;padding:8px 12px}',
  '.meme-panel .pack-dd-btn .caret{opacity:.55;font-size:11px;flex:none}',
  '.meme-panel .pack-dd-menu{position:absolute;z-index:20;left:0;right:0;top:calc(100% + 4px);background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);border-radius:8px;box-shadow:0 8px 24px rgba(0,0,0,.18);padding:4px;max-height:240px;overflow:auto}',
  '.meme-panel .pack-dd-item{width:100%;display:flex;align-items:center;justify-content:space-between;gap:8px;text-align:left;border:none;background:transparent;padding:8px 10px;border-radius:6px;cursor:pointer}',
  '.meme-panel .pack-dd-item:hover{background:var(--dsw-alias-bg-layer-2)}',
  '.meme-panel .pack-dd-item.on{color:var(--dsw-alias-brand-primary);background:color-mix(in srgb,var(--dsw-alias-brand-primary) 12%,transparent)}',
  '.meme-panel .pack-dd-item .hint{font-size:11px;color:var(--dsw-alias-label-secondary);flex:none}',
  '.meme-panel .switch{position:relative;width:36px;height:20px;border-radius:999px;background:var(--dsw-alias-border-l1);cursor:pointer;transition:background .15s ease;flex:none;display:inline-block}',
  '.meme-panel .switch::after{content:"";position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.2);transition:transform .15s ease}',
  '.meme-panel .switch.on{background:var(--dsw-alias-brand-primary)}',
  '.meme-panel .switch.on::after{transform:translateX(16px)}',
  '.meme-panel input[type=text],.meme-panel select,.meme-panel textarea{background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);border:1px solid var(--dsw-alias-border-l1);border-radius:8px;padding:6px 10px;font-size:13px;outline:none;transition:border-color .12s ease}',
  '.meme-panel input[type=text]:focus,.meme-panel select:focus,.meme-panel textarea:focus{border-color:var(--dsw-alias-brand-primary)}',
  '.meme-panel textarea{resize:vertical;font-family:inherit}',
  '.meme-panel button{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);border:1px solid var(--dsw-alias-border-l1);border-radius:8px;padding:5px 12px;font-size:13px;cursor:pointer;transition:border-color .12s ease,background .12s ease}',
  '.meme-panel button:hover{border-color:var(--dsw-alias-brand-primary)}',
  '.meme-panel button:disabled{opacity:.5;cursor:default}',
  '.meme-panel .btn-primary{background:var(--dsw-alias-button-primary-fill);border-color:var(--dsw-alias-button-primary-fill);color:var(--dsw-alias-label-primary-foreground)}',
  '.meme-panel .btn-primary:hover{background:var(--dsw-alias-button-primary-hover);border-color:var(--dsw-alias-button-primary-hover)}',
  '.meme-panel .notice{padding:7px 12px;border-radius:8px;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1);font-size:12px;color:var(--dsw-alias-label-secondary)}',
  '.meme-panel .meme-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:12px}',
  '.meme-panel .meme-card{border:1px solid var(--dsw-alias-border-l1);border-radius:10px;overflow:hidden;background:var(--dsw-alias-bg-layer-1);display:flex;flex-direction:column;box-shadow:0 1px 3px rgba(0,0,0,.06);transition:transform .12s ease,box-shadow .12s ease}',
  '.meme-panel .meme-card:hover{transform:translateY(-2px);box-shadow:0 5px 14px rgba(0,0,0,.12)}',
  '.meme-panel .meme-thumb{width:100%;height:120px;background-size:contain;background-position:center center;background-repeat:no-repeat;background-color:var(--dsw-alias-bg-base)}',
  '.meme-modal .meme-shot{width:100%;height:220px;border-radius:8px;background-size:contain;background-position:center center;background-repeat:no-repeat;background-color:var(--dsw-alias-bg-base)}',
  '.meme-panel .meta{padding:8px 10px;display:flex;flex-direction:column;gap:5px;min-height:80px}',
  '.meme-panel .tag{display:inline-block;align-self:flex-start;font-size:11px;color:var(--dsw-alias-brand-primary);text-transform:lowercase;background:color-mix(in srgb,var(--dsw-alias-brand-primary) 12%,transparent);border-radius:999px;padding:1px 8px}',
  '.meme-panel .cap{font-size:12px;color:var(--dsw-alias-label-secondary);overflow:hidden;text-overflow:ellipsis;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}',
  '.meme-panel .acts{display:flex;gap:6px;margin-top:auto}',
  '.meme-panel .acts button{padding:3px 10px;font-size:12px;border-radius:6px}',
  '.meme-panel .acts button.danger:hover{border-color:#e5484d;color:#e5484d}',
  '.meme-panel .empty{color:var(--dsw-alias-label-secondary);padding:24px;text-align:center}',
  '.meme-modal-mask{position:fixed;inset:0;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;z-index:1000;padding:20px}',
  '.meme-modal{background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);border-radius:12px;padding:16px;width:340px;max-width:100%;box-shadow:0 10px 36px rgba(0,0,0,.35);display:flex;flex-direction:column;gap:10px}',
  '.meme-modal h3{margin:0;font-size:14px;font-weight:600}',
  '.meme-modal .field{display:flex;flex-direction:column;gap:4px}',
  '.meme-modal input[type=text],.meme-modal select,.meme-modal textarea{box-sizing:border-box;width:100%}',
  '.meme-modal .field label{font-size:11px;color:var(--dsw-alias-label-secondary)}',
  '.meme-modal .hint{font-size:11px;line-height:1.5;color:var(--dsw-alias-label-secondary)}',
  '.meme-modal .field.bad label{color:#e5484d}',
  '.meme-modal .field.bad input[type=text]{border-color:#e5484d}',
  '.meme-modal .modal-acts{display:flex;gap:8px;justify-content:flex-end;margin-top:2px}',
  '.meme-modal .modal-acts button{padding:6px 14px}',
  '.mk-tabs{display:flex;gap:18px;border-bottom:1px solid var(--dsw-alias-border-l1);width:100%}',
  '.meme-panel .mk-tab{border:none;background:transparent;cursor:pointer;font-size:13px;color:var(--dsw-alias-label-secondary);padding:4px 2px 8px;border-bottom:2px solid transparent;margin-bottom:-1px;border-radius:0;transition:color .12s}',
  '.meme-panel .mk-tab:hover{color:var(--dsw-alias-label-primary);background:transparent;border-color:transparent;border-bottom-color:transparent}',
  '.meme-panel .mk-tab.on{color:var(--dsw-alias-brand-primary);border-bottom-color:var(--dsw-alias-brand-primary);font-weight:600}',
  '.mk-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:12px;width:100%}',
  '.mk-card{border:1px solid var(--dsw-alias-border-l1);border-radius:12px;overflow:hidden;background:var(--dsw-alias-bg-layer-1);display:flex;flex-direction:column;transition:transform .12s ease,box-shadow .12s ease}',
  '.mk-card:hover{transform:translateY(-2px);box-shadow:0 5px 14px rgba(0,0,0,.12)}',
  '.mk-cover{position:relative;width:100%!important;height:136px!important;background-color:var(--dsw-alias-bg-base);display:flex;align-items:center;justify-content:center;font-size:26px;color:var(--dsw-alias-label-secondary)}',
  '.mk-cover-img{position:absolute;inset:0;background-size:cover;background-position:center 28%;background-repeat:no-repeat}',
  '.mk-cover-fallback{background:color-mix(in srgb,var(--dsw-alias-brand-primary) 8%,var(--dsw-alias-bg-layer-2))}',
  '.mk-body{padding:10px 12px 12px;display:flex;flex-direction:column;gap:6px;flex:1}',
  '.mk-title{display:flex;align-items:center;justify-content:space-between;gap:8px}',
  '.mk-name{font-size:13px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
  '.mk-meta{font-size:11px;color:var(--dsw-alias-label-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
  '.mk-desc{font-size:12px;color:var(--dsw-alias-label-secondary);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}',
  '.mk-chips{display:flex;gap:4px;flex-wrap:wrap}',
  '.mk-chip{font-size:10px;color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-layer-2);border-radius:999px;padding:1px 8px}',
  '.mk-progress-wrap{display:flex;flex-direction:column;gap:3px}',
  '.mk-progress{height:4px;border-radius:999px;background:var(--dsw-alias-bg-layer-2);overflow:hidden}',
  '.mk-progress-bar{height:100%;background:var(--dsw-alias-brand-primary);border-radius:999px;transition:width .3s ease}',
  '.mk-progress-text{font-size:10px;color:var(--dsw-alias-label-secondary)}',
  '.mk-progress-unknown{width:35%;animation:mk-slide 1.2s ease-in-out infinite}',
  '@keyframes mk-slide{0%{margin-left:0}50%{margin-left:65%}100%{margin-left:0}}',
  '.mk-acts{display:flex;flex-wrap:wrap;gap:6px;margin-top:auto}',
  '.mk-acts button{padding:3px 12px;font-size:12px;border-radius:6px}',
  '.mk-acts button.mk-danger:hover{border-color:#e5484d;color:#e5484d}',
  '.mk-empty{width:100%;color:var(--dsw-alias-label-secondary);padding:20px;text-align:center;border:1px dashed var(--dsw-alias-border-l1);border-radius:10px;font-size:12px}',
  '.mk-card-open{cursor:pointer}',
  '.meme-modal-head{display:flex;align-items:flex-start;gap:8px;margin:-4px -4px 0 0}',
  '.meme-modal-head h3{flex:1;margin:0}',
  '.meme-panel .meme-x{flex:none;border:none;background:transparent;cursor:pointer;font-size:18px;line-height:1;padding:2px 8px;border-radius:6px;color:var(--dsw-alias-label-secondary)}',
  '.meme-panel .meme-x:hover{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);border-color:transparent}',
  '.mk-preview{display:grid;grid-template-columns:repeat(auto-fill,minmax(84px,1fr));gap:6px;max-height:300px;overflow:auto;padding:2px}',
  '.mk-preview a{display:block;height:84px;border-radius:8px;border:1px solid var(--dsw-alias-border-l1);background-size:contain;background-position:center;background-repeat:no-repeat;background-color:var(--dsw-alias-bg-base)}',
  '.meme-panel .meme-footer{display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:8px;margin-top:8px;padding-top:12px;border-top:1px solid var(--dsw-alias-border-l1);font-size:12px;color:var(--dsw-alias-label-secondary)}',
  '.meme-panel .meme-footer a{color:var(--dsw-alias-brand-primary);text-decoration:none;white-space:nowrap}',
  '.meme-panel .meme-footer a:hover{text-decoration:underline}',
].join('')

// Keep `.meme-picker{...z-index:2147481000...}` and `.meme-picker .mp-hover{...z-index:2147482000...}` verbatim (issue #74).
export const PICKER_CSS = [
  '.meme-trigger{display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:8px;cursor:pointer;color:var(--dsw-alias-label-secondary);background:transparent;border:none;line-height:1;outline:none;transition:background .12s,color .12s}',
  '.meme-trigger:hover{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}',
  '.meme-trigger.active{color:var(--dsw-alias-brand-primary);background:color-mix(in srgb,var(--dsw-alias-brand-primary) 10%,transparent)}',
  '.meme-picker{position:absolute;bottom:calc(100% + 8px);left:0;box-sizing:border-box;width:min(480px,92vw);z-index:2147481000;display:flex;flex-direction:column;max-height:min(46vh,calc(100vh - 32px));font-size:12px;color:var(--dsw-alias-label-primary)}',
  '.meme-picker .mp-body{flex:1 1 auto;min-height:0;display:flex;flex-direction:column;gap:8px;padding:12px;box-sizing:border-box;background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);border-radius:14px;box-shadow:0 12px 40px rgba(0,0,0,.28);overflow:hidden;transform-origin:50% 100%;will-change:opacity,transform;backface-visibility:hidden}',
  '.meme-picker.mp-pre .mp-body{opacity:0}',
  '.meme-picker.mp-pre{pointer-events:none}',
  '.meme-picker.mp-in .mp-body{animation:mp-picker-in .16s cubic-bezier(.2,.8,.2,1)}',
  '.meme-picker.mp-out{pointer-events:none}',
  '.meme-picker.mp-out .mp-body{animation:mp-picker-out .12s ease-in forwards}',
  '@keyframes mp-picker-in{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}',
  '@keyframes mp-picker-out{from{opacity:1;transform:none}to{opacity:0;transform:translateY(6px)}}',
  '@media (prefers-reduced-motion:reduce){.meme-picker.mp-in .mp-body,.meme-picker.mp-out .mp-body{animation:none}}',
  '.meme-picker .mp-head{display:flex;gap:6px;align-items:center;flex:none}',
  '.meme-picker .mp-search{flex:1 1 auto;min-width:0;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);border:1px solid var(--dsw-alias-border-l1);border-radius:8px;padding:5px 9px;font-size:12px;outline:none;transition:border-color .12s ease}',
  '.meme-picker .mp-search:focus{border-color:var(--dsw-alias-brand-primary)}',
  '.meme-picker .mp-clear{flex:none;padding:4px 10px;border-radius:8px;border:1px solid var(--dsw-alias-border-l1);background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;font-size:11px}',
  '.meme-picker .mp-clear:hover{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-label-primary)}',
  '.meme-picker .mp-count{flex:none;font-size:11px;color:var(--dsw-alias-label-secondary);white-space:nowrap}',
  '.meme-picker .mp-toggle{flex:none}',
  '.meme-picker .mp-toggle .caret{margin-left:4px;font-size:9px;line-height:1;opacity:.75}',
  '.meme-picker .mp-filters{flex:none;display:flex;flex-direction:column;gap:6px;max-height:min(168px,32vh);overflow-y:auto}',
  '.meme-picker .mp-filter-row{display:flex;gap:4px;align-items:flex-start;flex-wrap:wrap}',
  '.meme-picker .mp-filter-label{flex:none;width:26px;font-size:11px;line-height:21px;color:var(--dsw-alias-label-secondary)}',
  '.meme-picker .mp-tag{padding:3px 10px;border-radius:999px;border:1px solid var(--dsw-alias-border-l1);cursor:pointer;background:transparent;color:var(--dsw-alias-label-secondary);font-size:11px;white-space:nowrap;flex:none;transition:background .12s,color .12s,border-color .12s}',
  '.meme-picker .mp-tag:hover{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-label-primary)}',
  '.meme-picker .mp-tag.on{background:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-bg-layer-1)}',
  '.meme-picker .mp-tag .n{opacity:.65;margin-left:3px;font-size:10px}',
  '.meme-picker .mp-grid{flex:1 1 auto;min-height:0;overflow-y:auto;overflow-x:hidden;display:flex;flex-wrap:wrap;gap:8px;padding:2px}',
  '.meme-picker .mp-cell{width:76px;height:76px;flex:0 0 76px;border:1px solid var(--dsw-alias-border-l1);border-radius:11px;overflow:hidden;cursor:pointer;background-color:var(--dsw-alias-bg-layer-2);background-size:cover;background-position:center center;background-repeat:no-repeat;padding:0;display:block;transition:border-color .12s,transform .12s,box-shadow .12s}',
  '.meme-picker .mp-cell:hover{border-color:var(--dsw-alias-brand-primary);transform:translateY(-1px);box-shadow:0 4px 12px rgba(0,0,0,.15)}',
  '.meme-picker .mp-empty{color:var(--dsw-alias-label-secondary);text-align:center;padding:28px 0}',
  '.meme-picker .mp-hover{position:fixed;z-index:2147482000;width:176px;pointer-events:none;background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);border-radius:12px;padding:8px;box-shadow:0 12px 32px rgba(0,0,0,.32);display:flex;flex-direction:column;gap:6px}',
  '.meme-picker .mp-hover-img{width:144px;height:144px;margin:0 auto;border-radius:8px;background-color:var(--dsw-alias-bg-base);background-size:contain;background-position:center center;background-repeat:no-repeat}',
  '.meme-picker .mp-hover-tag{align-self:flex-start;font-size:10px;color:var(--dsw-alias-brand-primary);background:color-mix(in srgb,var(--dsw-alias-brand-primary) 12%,transparent);border-radius:999px;padding:1px 8px}',
  '.meme-picker .mp-hover-cap{font-size:12px;line-height:1.45;max-height:3.9em;overflow:hidden;word-break:break-word}',
  '.meme-picker .mp-hover-file{font-size:10px;color:var(--dsw-alias-label-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
].join('')

export const ZOOM_CSS =
  'img[data-meme-img],[data-slot="conversation.chat.node"] img{cursor:zoom-in}'
  + INTERACTIVE_IMG_SEL.split(',')
    .map((s) => '[data-slot="conversation.chat.node"] ' + s + ' img{cursor:inherit}')
    .join('')

export const LAYOUT_CSS =
  '[data-meme-layout="stacked"]{display:flex;flex-direction:column;align-items:flex-start;gap:6px}'
  + '[data-meme-layout="stacked"][data-chat-flow-kind="user"],'
  + '[data-meme-layout="stacked"][data-chat-flow-kind="steering"]{align-items:flex-end}'
