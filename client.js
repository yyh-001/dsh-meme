/**
 * dsh-meme — 设置页表情包管理面板与聊天气泡装饰（Client 构建产物）。
 *
 * 由 `npm run build:client` 从 `src/client/` 确定性打包生成，请勿直接手工修改本文件。
 * 注册 id 必须留在 load() 的实参对象字面量顶层（issue #69），factory 由 IIFE 提供。
 */
window.__ModuleLoader__.load({ id: 'dsh-meme', factory: (() => {
  const __DSH_MEME_BOOT__ = {
    scriptSrc: (typeof document !== 'undefined' && document && document.currentScript && document.currentScript.src) || '',
    baseURI: (typeof document !== 'undefined' && document && document.baseURI) || '',
    href: (typeof location !== 'undefined' && location && location.href) || '',
    scripts: (() => {
      try {
        if (typeof document === 'undefined' || !document || typeof document.querySelectorAll !== 'function') return []
        return Array.from(document.querySelectorAll('script[src]'), (el) => el && el.src).filter(Boolean)
      } catch (e) {
        return []
      }
    })(),
  }
  return (require) => {
    var module = { exports: {} }
    var exports = module.exports
    var __defProp = Object.defineProperty;
    var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
    var __getOwnPropNames = Object.getOwnPropertyNames;
    var __hasOwnProp = Object.prototype.hasOwnProperty;
    var __export = (target, all) => {
      for (var name in all)
        __defProp(target, name, { get: all[name], enumerable: true });
    };
    var __copyProps = (to, from, except, desc) => {
      if (from && typeof from === "object" || typeof from === "function") {
        for (let key of __getOwnPropNames(from))
          if (!__hasOwnProp.call(to, key) && key !== except)
            __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
      }
      return to;
    };
    var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

    // src/client/entry.js
    var entry_exports = {};
    __export(entry_exports, {
      __test: () => __test,
      apply: () => apply,
      inject: () => inject
    });
    module.exports = __toCommonJS(entry_exports);

    // host-react:react
    var React = require("react");
    var react_default = React;

    // src/shared/format.js
    function fmtBytes(n) {
      const x = Number(n) || 0;
      if (x <= 0) return "";
      if (x < 1024) return x + " B";
      if (x < 1024 * 1024) return Math.round(x / 102.4) / 10 + " KB";
      if (x < 1024 * 1024 * 1024) return Math.round(x / (1024 * 1024) * 10) / 10 + " MB";
      return Math.round(x / (1024 * 1024 * 1024) * 10) / 10 + " GB";
    }
    function fmtCount(n) {
      const x = Number(n) || 0;
      return x >= 1e3 ? Math.round(x / 100) / 10 + "k" : String(x);
    }
    function compareVersions(a, b) {
      const parts = (v) => String(v == null ? "" : v).trim().replace(/^v/i, "").split(/[.\-+]/).filter(Boolean);
      const pa = parts(a);
      const pb = parts(b);
      if (pa.length === 0 || pb.length === 0) return 0;
      for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
        const x = pa[i] || "0";
        const y = pb[i] || "0";
        const nx = /^\d+$/.test(x);
        const ny = /^\d+$/.test(y);
        if (nx && ny) {
          const d = Number(x) - Number(y);
          if (d !== 0) return d > 0 ? 1 : -1;
          continue;
        }
        if (nx !== ny) return nx ? 1 : -1;
        if (x !== y) return x > y ? 1 : -1;
      }
      return 0;
    }

    // src/client/app-base.js
    function detectAppBase(doc, href) {
      const strip = (p) => String(p || "").replace(/\/+$/, "");
      const fromPath = (p) => {
        const m = /^(.*?)\/plugins\//.exec(String(p || ""));
        return m ? strip(m[1]) : null;
      };
      if (!doc) return "";
      try {
        const src = doc.currentScript && doc.currentScript.src;
        if (src) {
          const base = fromPath(new URL(src, doc.baseURI || href).pathname);
          if (base !== null) return base;
        }
      } catch (e) {
      }
      try {
        for (const el of doc.querySelectorAll("script[src]")) {
          const base = fromPath(new URL(el.src, doc.baseURI || href).pathname);
          if (base !== null) return base;
        }
      } catch (e) {
      }
      try {
        const path = new URL(doc.baseURI).pathname;
        if (path.endsWith("/")) return strip(path);
      } catch (e) {
      }
      return "";
    }
    function resolveBootAppBase() {
      if (typeof __DSH_MEME_BOOT__ !== "undefined" && __DSH_MEME_BOOT__) {
        return detectAppBase({
          currentScript: __DSH_MEME_BOOT__.scriptSrc ? { src: __DSH_MEME_BOOT__.scriptSrc } : null,
          baseURI: __DSH_MEME_BOOT__.baseURI,
          querySelectorAll: () => (__DSH_MEME_BOOT__.scripts || []).map((src) => ({ src }))
        }, __DSH_MEME_BOOT__.href || "");
      }
      return detectAppBase(
        typeof document === "undefined" ? null : document,
        typeof location === "undefined" ? "" : location.href
      );
    }
    var APP_BASE = resolveBootAppBase();
    function absAppPath(u) {
      const s = String(u == null ? "" : u);
      if (!s || s[0] !== "/" || s[1] === "/") return s;
      if (!APP_BASE || s === APP_BASE || s.indexOf(APP_BASE + "/") === 0) return s;
      return APP_BASE + s;
    }
    function absMemeUrl(u, path) {
      if (u && /^https?:\/\//.test(u)) return u;
      const rel = u || (path ? "/dsh-memes/" + path : "");
      try {
        return new URL(absAppPath(rel), window.location.origin).href;
      } catch (e) {
        return rel;
      }
    }
    function escapeCssUrl(u) {
      return String(u == null ? "" : u).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\r/g, "\\d ").replace(/\n/g, "\\a ");
    }
    function cssUrl(u) {
      const s = String(u == null ? "" : u);
      return s ? 'url("' + escapeCssUrl(s) + '")' : "";
    }

    // src/client/decorator/matcher.js
    var foldCaption = (s) => String(s || "").trim().replace(/[\u201c\u201d\u2018\u2019\u300c\u300d\u300e\u300f«»]/g, '"').replace(/\s+/g, " ");
    var looseCaption = (s) => foldCaption(s).replace(/["'\s]/g, "");
    var splitDescTokens = (s) => foldCaption(s).split(/[\s,.!?;:、，。！？；：""''()（）\[\]【】《》…·～~\-]+/).map((t) => t.replace(/["']/g, "")).filter((t) => t.length >= 2).sort((a, b) => b.length - a.length);
    var addIndexKey = (map, key, url) => {
      const raw = String(key || "").trim();
      if (!raw) return;
      for (const form of /* @__PURE__ */ new Set([raw, foldCaption(raw), looseCaption(raw)])) {
        if (form && !map.has(form)) map.set(form, url);
      }
    };
    function buildMemeIndex(rows, toUrl) {
      const captions = /* @__PURE__ */ new Map();
      const keywords = /* @__PURE__ */ new Map();
      for (const row of rows || []) {
        const url = toUrl(row);
        addIndexKey(captions, row.caption, url);
        addIndexKey(captions, row.file_name, url);
        addIndexKey(captions, String(row.caption || "").slice(0, 80), url);
        addIndexKey(captions, String(row.caption || "").slice(0, 100), url);
        const kw = String(row.keywords || "");
        addIndexKey(keywords, kw, url);
        for (const word of kw.split(/\s+/)) addIndexKey(keywords, word, url);
      }
      return { caption: captions, keyword: keywords };
    }
    function buildMemeSearch(rows, toUrl) {
      return (rows || []).map((row) => {
        const hay = [];
        const parts = [];
        for (const s of [row.caption, row.keywords, row.file_name]) {
          const f = foldCaption(s);
          if (!f) continue;
          const l = looseCaption(s);
          hay.push(f, ...l && l !== f ? [l] : []);
          parts.push(s);
        }
        const tokens = [...new Set(splitDescTokens(parts.join(" ")))];
        const looseTokens = [...new Set(tokens.map(looseCaption).filter(Boolean))];
        return { hay, tokens, looseTokens, url: toUrl(row) };
      });
    }
    function lookupRecentUrl(recentCaptionUrls2, forms) {
      if (!recentCaptionUrls2) return null;
      const isMap = typeof recentCaptionUrls2.get === "function";
      const now = Date.now();
      for (const form of forms) {
        if (!form) continue;
        const entry = isMap ? recentCaptionUrls2.get(form) : recentCaptionUrls2[form];
        if (!entry) continue;
        if (typeof entry === "string") return entry;
        if (typeof entry === "object" && entry.url) {
          if (entry.expiresAt && entry.expiresAt < now) {
            if (isMap && typeof recentCaptionUrls2.delete === "function") recentCaptionUrls2.delete(form);
            continue;
          }
          return entry.url;
        }
      }
      return null;
    }
    function matchDesc(desc, index, search, recentCaptionUrls2) {
      const captionIndex = index && typeof index.get === "function" ? index : index && index.caption && typeof index.caption.get === "function" ? index.caption : null;
      const keywordIndex = index && index.keyword && typeof index.keyword.get === "function" ? index.keyword : null;
      const raw = String(desc || "").trim();
      const forms = [raw, foldCaption(raw), looseCaption(raw)];
      const recentHit = lookupRecentUrl(recentCaptionUrls2, forms);
      if (recentHit) return recentHit;
      for (const map of [captionIndex, keywordIndex]) {
        if (!map) continue;
        for (const form of forms) {
          const exact = map.get(form);
          if (exact) return exact;
        }
      }
      const needles = [...new Set(splitDescTokens(desc).map(looseCaption).filter(Boolean))];
      let best = null;
      let bestLength = 0;
      let bestCount = 0;
      for (const row of search || []) {
        let longest = 0;
        let count = 0;
        const rowLooseTokens = Array.isArray(row.looseTokens) ? row.looseTokens : (row.tokens || []).map(looseCaption).filter(Boolean);
        for (const needle of needles) {
          let length = row.hay.some((hay) => hay.includes(needle)) ? needle.length : 0;
          for (const t of rowLooseTokens) {
            if (t && (needle.includes(t) || t.includes(needle))) {
              length = Math.max(length, Math.min(needle.length, t.length));
            }
          }
          if (length) {
            longest = Math.max(longest, length);
            count++;
          }
        }
        if (longest > bestLength || longest === bestLength && count > bestCount) {
          best = row.url;
          bestLength = longest;
          bestCount = count;
        }
      }
      return best;
    }

    // src/client/api.js
    async function apiGet(params) {
      const qs = new URLSearchParams();
      if (params && params.tag) qs.set("tag", params.tag);
      if (params && params.q) qs.set("q", params.q);
      if (params && params.remoteDir) qs.set("remoteDir", "1");
      return (await fetch(absAppPath("/dsh-memes-api?" + qs.toString()))).json();
    }
    var memeLibraryRevision = 0;
    var memeIndexListeners = /* @__PURE__ */ new Set();
    var pickerCache = null;
    var getPickerCache = () => pickerCache;
    var setPickerCache = (next) => {
      pickerCache = next;
    };
    var RECENT_CAPTION_LIMIT = 64;
    var RECENT_CAPTION_TTL_MS = 2 * 60 * 1e3;
    var recentCaptionUrls = /* @__PURE__ */ new Map();
    function recordRecentCaption(caption, url, ttlMs = RECENT_CAPTION_TTL_MS) {
      const raw = String(caption || "").trim();
      const target = String(url || "").trim();
      if (!raw || !target) return;
      const now = Date.now();
      const expiresAt = ttlMs > 0 ? now + ttlMs : 0;
      const forms = /* @__PURE__ */ new Set([raw, foldCaption(raw), looseCaption(raw)]);
      for (const form of forms) {
        if (!form) continue;
        recentCaptionUrls.delete(form);
        recentCaptionUrls.set(form, { url: target, expiresAt });
      }
      while (recentCaptionUrls.size > RECENT_CAPTION_LIMIT) {
        const oldest = recentCaptionUrls.keys().next().value;
        if (oldest === void 0) break;
        recentCaptionUrls.delete(oldest);
      }
    }
    function syncRecentCaptionUrls(mapObj, toUrl) {
      if (!mapObj || typeof mapObj !== "object") return;
      for (const [caption, url] of Object.entries(mapObj)) {
        if (!caption || typeof url !== "string" || !url) continue;
        recordRecentCaption(caption, typeof toUrl === "function" ? toUrl(url) : url);
      }
    }
    var memeLayoutMode = "inline";
    var getMemeLayoutMode = () => memeLayoutMode;
    function applyMemeLayout() {
      if (typeof document === "undefined" || typeof document.querySelectorAll !== "function") return;
      for (const img of document.querySelectorAll("img[data-meme-img]")) {
        const row = img.closest("[data-time-hover-root],[data-chat-flow-key]");
        if (!row) continue;
        if (memeLayoutMode === "stacked") row.setAttribute("data-meme-layout", "stacked");
        else row.removeAttribute("data-meme-layout");
      }
    }
    function setMemeLayoutMode(mode) {
      const next = mode === "stacked" ? "stacked" : "inline";
      if (next === memeLayoutMode) return;
      memeLayoutMode = next;
      applyMemeLayout();
    }
    var completedRemoteJobs = /* @__PURE__ */ new Set();
    var memeMutationOps = /* @__PURE__ */ new Set([
      "importMemePack",
      "createMemePack",
      "deleteMemePack",
      "setPack",
      "setMemeRoot",
      "setPacksDir",
      "setPackEnabled",
      "upload",
      "update",
      "delete",
      "deleteTag",
      "scanPack"
    ]);
    function invalidateMemeLibrary() {
      memeLibraryRevision++;
      pickerCache = null;
      recentCaptionUrls.clear();
      for (const listener of memeIndexListeners) listener();
    }
    async function apiPost(payload) {
      const res = await (await fetch(absAppPath("/dsh-memes-api"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      })).json();
      if (res && res.ok) {
        const finished = res.state === "done" || res.state === "done-with-errors";
        const jobId = res.id || payload.jobId;
        if (payload.op === "remoteJobStatus" && finished && !completedRemoteJobs.has(jobId)) {
          completedRemoteJobs.add(jobId);
          invalidateMemeLibrary();
        } else if (memeMutationOps.has(payload.op) || payload.op === "updateRemotePack" && !res.state) {
          invalidateMemeLibrary();
        }
      }
      return res;
    }

    // src/client/decorator/zoom.js
    var INTERACTIVE_IMG_SEL = 'button,a,[role="button"],[role="link"],[role="menuitem"],[role="tab"],input,select,textarea,label,summary';
    function installMemeZoom(doc) {
      const d = doc || (typeof document === "undefined" ? null : document);
      if (!d || typeof d.addEventListener !== "function" || d.__dshMemeZoom) return () => {
      };
      d.__dshMemeZoom = true;
      let box = null;
      let pic = null;
      let badge = null;
      let scale = 1;
      const applyScale = (next) => {
        scale = Math.min(6, Math.max(0.4, next));
        if (pic) pic.style.transform = "scale(" + scale + ")";
        if (badge) badge.textContent = Math.round(scale * 100) + "%";
      };
      const close = () => {
        if (!box) return;
        box.style.display = "none";
        applyScale(1);
      };
      const ensure = () => {
        if (box) return box;
        box = d.createElement("div");
        box.setAttribute("data-meme-zoom", "1");
        box.setAttribute("role", "dialog");
        box.setAttribute("aria-modal", "true");
        box.setAttribute("aria-label", "图片预览");
        box.style.cssText = "position:fixed;inset:0;z-index:2147483000;display:none;align-items:center;justify-content:center;background:rgba(0,0,0,.78);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);cursor:zoom-out;padding:24px;box-sizing:border-box";
        pic = d.createElement("img");
        pic.setAttribute("data-meme-zoom-img", "1");
        pic.style.cssText = "max-width:100%;max-height:100%;border-radius:14px;box-shadow:0 20px 64px rgba(0,0,0,.55);display:block;transition:transform .14s cubic-bezier(0.22,1,0.36,1);transform-origin:center center";
        box.appendChild(pic);
        badge = d.createElement("div");
        badge.setAttribute("data-meme-zoom-badge", "1");
        badge.textContent = "100%";
        badge.style.cssText = "position:absolute;top:18px;right:20px;padding:4px 11px;border-radius:999px;background:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 84%,transparent);color:var(--dsw-alias-label-primary);border:1px solid var(--dsw-alias-border-l1);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);box-shadow:0 4px 16px rgba(0,0,0,.24);font-size:12px;font-weight:600;pointer-events:none";
        box.appendChild(badge);
        const tip = d.createElement("div");
        tip.setAttribute("data-meme-zoom-tip", "1");
        tip.textContent = "滚轮 / + - 缩放 · 0 或双击复位 · Esc 或点背景关闭";
        tip.style.cssText = "position:absolute;bottom:18px;left:50%;transform:translateX(-50%);padding:5px 14px;border-radius:999px;background:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 82%,transparent);color:var(--dsw-alias-label-secondary);border:1px solid var(--dsw-alias-border-l1);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);box-shadow:0 4px 16px rgba(0,0,0,.22);font-size:12px;white-space:nowrap;pointer-events:none";
        box.appendChild(tip);
        box.addEventListener("click", (e) => {
          if (e.target === box) close();
        });
        box.addEventListener("wheel", (e) => {
          e.preventDefault();
          applyScale(scale * (e.deltaY < 0 ? 1.15 : 0.87));
        }, { passive: false });
        box.addEventListener("dblclick", () => applyScale(1));
        (d.body || d.documentElement).appendChild(box);
        return box;
      };
      const open = (url, alt) => {
        if (!url) return;
        ensure();
        pic.src = url;
        pic.alt = alt || "";
        applyScale(1);
        box.style.display = "flex";
      };
      const onKeydown = (e) => {
        if (!e || !box || box.style.display === "none") return;
        if (e.key === "Escape") {
          if (typeof e.preventDefault === "function") e.preventDefault();
          close();
          return;
        }
        if (e.key === "+" || e.key === "=") {
          if (typeof e.preventDefault === "function") e.preventDefault();
          applyScale(scale * 1.15);
          return;
        }
        if (e.key === "-" || e.key === "_") {
          if (typeof e.preventDefault === "function") e.preventDefault();
          applyScale(scale * 0.87);
          return;
        }
        if (e.key === "0") {
          if (typeof e.preventDefault === "function") e.preventDefault();
          applyScale(1);
        }
      };
      const onClick = (e) => {
        const t = e.target;
        if (!t || t.tagName !== "IMG" || t === pic) return;
        if (!t.closest) return;
        if (!t.closest("img[data-meme-img]") && !t.closest('[data-slot="conversation.chat.node"]')) return;
        if (t.closest(INTERACTIVE_IMG_SEL)) return;
        e.preventDefault();
        e.stopPropagation();
        open(t.currentSrc || t.src, t.alt);
      };
      d.addEventListener("keydown", onKeydown, true);
      d.addEventListener("click", onClick, true);
      return () => {
        d.removeEventListener("keydown", onKeydown, true);
        d.removeEventListener("click", onClick, true);
        if (box && box.parentNode) box.parentNode.removeChild(box);
        box = null;
        pic = null;
        badge = null;
        delete d.__dshMemeZoom;
      };
    }

    // src/client/styles/index.js
    var STYLE_OWNER_ID = "dsh-meme";
    function createOwnedStyle(css) {
      const el = document.createElement("style");
      el.setAttribute("data-plugin", STYLE_OWNER_ID);
      el.textContent = css;
      document.head.appendChild(el);
      return el;
    }
    var SHARED_TOKENS = [
      "--mm-ease-spring:cubic-bezier(0.22,1,0.36,1)",
      "--mm-ease-bounce:cubic-bezier(0.34,1.56,0.64,1)",
      "--mm-glass:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 86%,transparent)",
      "--mm-card-bg:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 96%,var(--dsw-alias-bg-layer-2))",
      "--mm-subtle-bg:color-mix(in srgb,var(--dsw-alias-bg-layer-2) 74%,transparent)",
      "--mm-brand-soft:color-mix(in srgb,var(--dsw-alias-brand-primary) 12%,transparent)",
      "--mm-brand-softer:color-mix(in srgb,var(--dsw-alias-brand-primary) 7%,transparent)",
      "--mm-brand-border:color-mix(in srgb,var(--dsw-alias-brand-primary) 44%,var(--dsw-alias-border-l1))",
      "--mm-danger:var(--dsw-alias-status-danger,#e5484d)",
      "--mm-danger-soft:color-mix(in srgb,var(--mm-danger) 10%,transparent)",
      "--mm-inner-hl:inset 0 1px 0 color-mix(in srgb,var(--dsw-alias-label-primary) 7%,transparent)",
      "--mm-ring:0 0 0 2px var(--dsw-alias-bg-layer-1),0 0 0 4px color-mix(in srgb,var(--dsw-alias-brand-primary) 56%,transparent)",
      "--mm-matte-bg:color-mix(in srgb,var(--dsw-alias-bg-layer-2) 78%,var(--dsw-alias-bg-base))",
      "--mm-matte-check:repeating-conic-gradient(color-mix(in srgb,var(--dsw-alias-label-primary) 4.5%,transparent) 0% 25%,transparent 0% 50%)",
      "--mm-shadow-sm:0 1px 2px rgba(0,0,0,.05),0 2px 8px rgba(0,0,0,.05)",
      "--mm-shadow-md:0 6px 18px rgba(0,0,0,.11),0 2px 6px rgba(0,0,0,.06)",
      "--mm-shadow-lg:0 16px 42px rgba(0,0,0,.24),0 4px 12px rgba(0,0,0,.12)"
    ].join(";");
    var PANEL_CSS = [
      ".meme-panel{" + SHARED_TOKENS + ";display:flex;flex-direction:column;gap:14px;padding:4px 0;font-size:13px;color:var(--dsw-alias-label-primary)}",
      ".meme-panel .row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}",
      ".meme-panel .section-title{font-size:12px;font-weight:600;color:var(--dsw-alias-label-primary);letter-spacing:.01em;margin:0}",
      ".meme-panel .pack-dd{position:relative;flex:1;min-width:160px}",
      ".meme-panel .pack-dd-btn{width:100%;display:flex;align-items:center;justify-content:space-between;gap:8px;text-align:left;cursor:pointer;padding:8px 12px}",
      ".meme-panel .pack-dd-btn .caret{opacity:.55;font-size:11px;flex:none}",
      ".meme-panel .pack-dd-menu{position:absolute;z-index:20;left:0;right:0;top:calc(100% + 4px);background:var(--mm-glass);backdrop-filter:blur(18px) saturate(1.25);-webkit-backdrop-filter:blur(18px) saturate(1.25);border:1px solid var(--dsw-alias-border-l1);border-radius:10px;box-shadow:var(--mm-shadow-lg),var(--mm-inner-hl);padding:4px;max-height:240px;overflow:auto;scrollbar-width:thin;scrollbar-color:color-mix(in srgb,var(--dsw-alias-label-secondary) 30%,transparent) transparent}",
      ".meme-panel .pack-dd-item{width:100%;display:flex;align-items:center;justify-content:space-between;gap:8px;text-align:left;border:none;background:transparent;padding:8px 10px;border-radius:6px;cursor:pointer}",
      ".meme-panel .pack-dd-item:hover{background:var(--dsw-alias-bg-layer-2)}",
      ".meme-panel .pack-dd-item.on{color:var(--dsw-alias-brand-primary);background:var(--mm-brand-soft)}",
      ".meme-panel .pack-dd-item .hint{font-size:11px;color:var(--dsw-alias-label-secondary);flex:none}",
      // Tactile bouncy toggle switch
      ".meme-panel .switch{position:relative;width:38px;height:22px;border-radius:999px;background:color-mix(in srgb,var(--dsw-alias-border-l1) 82%,var(--dsw-alias-label-secondary));box-shadow:inset 0 1px 2px rgba(0,0,0,.14);cursor:pointer;transition:background .2s var(--mm-ease-spring),box-shadow .2s var(--mm-ease-spring);flex:none;display:inline-block;outline:none;vertical-align:middle}",
      '.meme-panel .switch::after{content:"";position:absolute;top:3px;left:3px;width:16px;height:16px;border-radius:999px;background:var(--dsw-alias-label-primary-foreground);box-shadow:0 1px 3px rgba(0,0,0,.22);transition:transform .24s var(--mm-ease-bounce),width .16s var(--mm-ease-spring)}',
      ".meme-panel .switch:active::after{width:20px}",
      ".meme-panel .switch.on{background:var(--dsw-alias-brand-primary)}",
      ".meme-panel .switch.on::after{transform:translateX(16px)}",
      ".meme-panel .switch.on:active::after{width:20px;transform:translateX(12px)}",
      ".meme-panel .switch:focus-visible{box-shadow:var(--mm-ring)}",
      // Form controls & buttons
      ".meme-panel input[type=text],.meme-panel select,.meme-panel textarea{background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);border:1px solid var(--dsw-alias-border-l1);border-radius:9px;padding:6px 10px;font-size:13px;outline:none;transition:border-color .15s var(--mm-ease-spring),box-shadow .15s var(--mm-ease-spring),background .15s var(--mm-ease-spring)}",
      ".meme-panel input[type=text]:hover,.meme-panel select:hover,.meme-panel textarea:hover{border-color:color-mix(in srgb,var(--dsw-alias-brand-primary) 34%,var(--dsw-alias-border-l1))}",
      ".meme-panel input[type=text]:focus,.meme-panel select:focus,.meme-panel textarea:focus{border-color:var(--dsw-alias-brand-primary);box-shadow:0 0 0 3px var(--mm-brand-soft)}",
      ".meme-panel input[type=text]:focus-visible,.meme-panel select:focus-visible,.meme-panel textarea:focus-visible{border-color:var(--dsw-alias-brand-primary);box-shadow:var(--mm-ring)}",
      ".meme-panel textarea{resize:vertical;font-family:inherit}",
      ".meme-panel button{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);border:1px solid var(--dsw-alias-border-l1);border-radius:9px;padding:6px 12px;font-size:13px;cursor:pointer;outline:none;transition:border-color .15s var(--mm-ease-spring),background .15s var(--mm-ease-spring),color .15s var(--mm-ease-spring),transform .12s var(--mm-ease-spring),box-shadow .15s var(--mm-ease-spring)}",
      ".meme-panel button:hover:not(:disabled){border-color:var(--mm-brand-border);background:color-mix(in srgb,var(--dsw-alias-brand-primary) 6%,var(--dsw-alias-bg-layer-2))}",
      ".meme-panel button:active:not(:disabled){transform:scale(.96)}",
      ".meme-panel button:focus-visible{box-shadow:var(--mm-ring);border-color:var(--dsw-alias-brand-primary)}",
      ".meme-panel button:disabled{opacity:.48;cursor:default}",
      ".meme-panel .btn-primary{background:var(--dsw-alias-button-primary-fill);border-color:var(--dsw-alias-button-primary-fill);color:var(--dsw-alias-label-primary-foreground);box-shadow:0 1px 2px rgba(0,0,0,.1),var(--mm-inner-hl)}",
      ".meme-panel .btn-primary:hover:not(:disabled){background:var(--dsw-alias-button-primary-hover);border-color:var(--dsw-alias-button-primary-hover);box-shadow:0 4px 12px color-mix(in srgb,var(--dsw-alias-brand-primary) 28%,transparent)}",
      // Semantic notice banner
      ".meme-panel .notice{padding:8px 12px;border-radius:10px;background:color-mix(in srgb,var(--dsw-alias-brand-primary) 8%,var(--dsw-alias-bg-layer-2));border:1px solid color-mix(in srgb,var(--dsw-alias-brand-primary) 22%,var(--dsw-alias-border-l1));border-left:3px solid var(--dsw-alias-brand-primary);font-size:12px;line-height:1.5;color:var(--dsw-alias-label-primary);animation:mp-notice-in .2s var(--mm-ease-spring)}",
      "@keyframes mp-notice-in{from{opacity:0;transform:translateY(-4px)}to{opacity:1;transform:none}}",
      // Segmented pill tabs & panel fade
      ".mk-tabs{display:inline-flex;align-items:center;gap:4px;padding:4px;border-radius:12px;background:var(--mm-subtle-bg);border:1px solid color-mix(in srgb,var(--dsw-alias-border-l1) 82%,transparent);width:100%;box-sizing:border-box}",
      ".meme-panel .mk-tab{flex:1;display:inline-flex;align-items:center;justify-content:center;gap:6px;border:1px solid transparent;background:transparent;cursor:pointer;font-size:13px;font-weight:500;color:var(--dsw-alias-label-secondary);padding:7px 12px;border-radius:8px;transition:color .16s var(--mm-ease-spring),background .16s var(--mm-ease-spring),border-color .16s var(--mm-ease-spring),box-shadow .16s var(--mm-ease-spring),transform .12s var(--mm-ease-spring)}",
      ".meme-panel .mk-tab:hover:not(.on){color:var(--dsw-alias-label-primary);background:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 52%,transparent);border-color:transparent}",
      ".meme-panel .mk-tab.on{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-1);border-color:color-mix(in srgb,var(--dsw-alias-border-l1) 85%,transparent);box-shadow:var(--mm-shadow-sm),var(--mm-inner-hl);font-weight:600}",
      ".meme-panel .mk-tab-badge{font-size:11px;font-weight:500;line-height:1.2;padding:1px 6px;border-radius:999px;background:color-mix(in srgb,var(--dsw-alias-label-secondary) 12%,transparent);color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}",
      ".meme-panel .mk-tab.on .mk-tab-badge{background:var(--mm-brand-soft);color:var(--dsw-alias-brand-primary)}",
      ".mk-tab-pane{display:flex;flex-direction:column;gap:14px;width:100%;animation:mp-tab-in .2s var(--mm-ease-spring)}",
      "@keyframes mp-tab-in{from{opacity:0;transform:translateY(5px)}to{opacity:1;transform:none}}",
      // Grouped settings cards
      ".mm-settings-groups{display:flex;flex-direction:column;gap:12px;width:100%}",
      ".mm-settings-group{background:var(--mm-card-bg);border:1px solid var(--dsw-alias-border-l1);border-radius:14px;box-shadow:var(--mm-shadow-sm),var(--mm-inner-hl);overflow:hidden;display:flex;flex-direction:column}",
      ".mm-group-strategy{order:1}",
      ".mm-group-picker{order:2}",
      ".mm-group-source{order:3}",
      ".mm-group-advanced{order:4}",
      ".mm-group-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:11px 14px;background:var(--mm-subtle-bg);border-bottom:1px solid color-mix(in srgb,var(--dsw-alias-border-l1) 75%,transparent)}",
      ".mm-group-title{margin:0;font-size:12px;font-weight:600;color:var(--dsw-alias-label-primary);letter-spacing:.02em}",
      ".mm-group-desc{font-size:11px;color:var(--dsw-alias-label-secondary)}",
      ".mm-group-body{display:flex;flex-direction:column}",
      ".mm-setting-item{display:flex;flex-direction:column;gap:8px;padding:12px 14px}",
      ".mm-setting-item + .mm-setting-item{border-top:1px solid color-mix(in srgb,var(--dsw-alias-border-l1) 62%,transparent)}",
      ".mm-setting-hint{font-size:11px;line-height:1.55;color:var(--dsw-alias-label-secondary);width:100%}",
      // Pack cards & Meme cards
      ".meme-panel .meme-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:12px}",
      ".meme-panel .meme-card{border:1px solid var(--dsw-alias-border-l1);border-radius:12px;overflow:hidden;background:var(--mm-card-bg);display:flex;flex-direction:column;box-shadow:var(--mm-shadow-sm);transition:transform .2s var(--mm-ease-spring),box-shadow .2s var(--mm-ease-spring),border-color .16s var(--mm-ease-spring)}",
      ".meme-panel .meme-card:hover{transform:translateY(-2px);border-color:var(--mm-brand-border);box-shadow:var(--mm-shadow-md)}",
      ".meme-panel .meme-thumb-wrap{width:100%;height:124px;overflow:hidden;background-color:var(--mm-matte-bg);background-image:var(--mm-matte-check);background-size:12px 12px;border-bottom:1px solid color-mix(in srgb,var(--dsw-alias-border-l1) 55%,transparent)}",
      ".meme-panel .meme-thumb{width:100%;height:100%;background-size:contain;background-position:center center;background-repeat:no-repeat;transition:transform .32s var(--mm-ease-spring);will-change:transform}",
      ".meme-panel .meme-card:hover .meme-thumb{transform:scale(1.04)}",
      ".meme-modal .meme-shot{width:100%;height:220px;border-radius:10px;background-size:contain,12px 12px;background-position:center center,0 0;background-repeat:no-repeat,repeat;background-color:var(--mm-matte-bg);border:1px solid color-mix(in srgb,var(--dsw-alias-border-l1) 70%,transparent)}",
      ".meme-panel .meta{padding:9px 10px 10px;display:flex;flex-direction:column;gap:5px;min-height:80px}",
      ".meme-panel .tag{display:inline-block;align-self:flex-start;font-size:11px;font-weight:500;color:var(--dsw-alias-brand-primary);text-transform:lowercase;background:var(--mm-brand-soft);border-radius:999px;padding:1px 8px}",
      ".meme-panel .cap{font-size:12px;line-height:1.4;color:var(--dsw-alias-label-secondary);overflow:hidden;text-overflow:ellipsis;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}",
      ".meme-panel .acts{display:flex;gap:6px;margin-top:auto;transition:opacity .16s var(--mm-ease-spring)}",
      ".meme-panel .acts button{padding:3px 10px;font-size:12px;border-radius:7px}",
      ".meme-panel .acts button.danger:hover:not(:disabled){border-color:var(--mm-danger);color:var(--mm-danger);background:var(--mm-danger-soft)}",
      ".meme-panel .empty{color:var(--dsw-alias-label-secondary);padding:24px;text-align:center}",
      ".mk-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(196px,1fr));gap:12px;width:100%}",
      ".mk-card{border:1px solid var(--dsw-alias-border-l1);border-radius:14px;overflow:hidden;background:var(--mm-card-bg);display:flex;flex-direction:column;box-shadow:var(--mm-shadow-sm);outline:none;transition:transform .2s var(--mm-ease-spring),box-shadow .2s var(--mm-ease-spring),border-color .18s var(--mm-ease-spring)}",
      ".mk-card:hover{transform:translateY(-2px);border-color:var(--mm-brand-border);box-shadow:var(--mm-shadow-md)}",
      ".mk-card.is-enabled{border-color:var(--mm-brand-border);box-shadow:0 0 0 1px color-mix(in srgb,var(--dsw-alias-brand-primary) 14%,transparent),var(--mm-shadow-sm)}",
      ".mk-card.is-enabled:hover{border-color:var(--dsw-alias-brand-primary);box-shadow:0 0 0 1px color-mix(in srgb,var(--dsw-alias-brand-primary) 26%,transparent),var(--mm-shadow-md)}",
      ".mk-card-open{cursor:pointer}",
      ".mk-card-open:focus-visible{box-shadow:var(--mm-ring);border-color:var(--dsw-alias-brand-primary)}",
      ".mk-cover{position:relative;overflow:hidden;width:100%!important;height:136px!important;background-color:var(--mm-matte-bg);display:flex;align-items:center;justify-content:center;font-size:26px;font-weight:600;color:var(--dsw-alias-label-secondary)}",
      ".mk-cover-img{position:absolute;inset:0;background-size:cover;background-position:center 28%;background-repeat:no-repeat;transition:transform .34s var(--mm-ease-spring);will-change:transform}",
      ".mk-card:hover .mk-cover-img{transform:scale(1.04)}",
      ".mk-cover-fallback{background:color-mix(in srgb,var(--dsw-alias-brand-primary) 9%,var(--dsw-alias-bg-layer-2))}",
      ".mk-body{padding:11px 12px 12px;display:flex;flex-direction:column;gap:6px;flex:1}",
      ".mk-title{display:flex;align-items:center;justify-content:space-between;gap:8px}",
      ".mk-name{font-size:13px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".mk-meta{font-size:11px;color:var(--dsw-alias-label-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".mk-desc{font-size:12px;line-height:1.45;color:var(--dsw-alias-label-secondary);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}",
      ".mk-chips{display:flex;gap:4px;flex-wrap:wrap}",
      ".mk-chip{font-size:10px;color:var(--dsw-alias-label-secondary);background:var(--mm-subtle-bg);border:1px solid color-mix(in srgb,var(--dsw-alias-border-l1) 60%,transparent);border-radius:999px;padding:1px 8px}",
      // Progress bar with sheen shimmer
      ".mk-progress-wrap{display:flex;flex-direction:column;gap:4px}",
      ".mk-progress{height:5px;border-radius:999px;background:var(--dsw-alias-bg-layer-2);overflow:hidden}",
      ".mk-progress-bar{position:relative;overflow:hidden;height:100%;background:var(--dsw-alias-brand-primary);border-radius:999px;transition:width .3s var(--mm-ease-spring)}",
      '.mk-progress-bar::after{content:"";position:absolute;inset:0;background:linear-gradient(90deg,transparent 0%,color-mix(in srgb,var(--dsw-alias-label-primary-foreground) 40%,transparent) 50%,transparent 100%);transform:translateX(-100%);animation:mk-sheen 1.5s ease-in-out infinite}',
      "@keyframes mk-sheen{0%{transform:translateX(-100%)}100%{transform:translateX(100%)}}",
      ".mk-progress-text{font-size:10px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}",
      ".mk-progress-unknown{width:35%;animation:mk-slide 1.2s ease-in-out infinite}",
      "@keyframes mk-slide{0%{margin-left:0}50%{margin-left:65%}100%{margin-left:0}}",
      ".mk-acts{display:flex;flex-wrap:wrap;gap:6px;margin-top:auto;transition:opacity .16s var(--mm-ease-spring)}",
      ".mk-acts button{padding:3px 11px;font-size:12px;border-radius:7px}",
      ".mk-acts button.mk-danger:hover:not(:disabled){border-color:var(--mm-danger);color:var(--mm-danger);background:var(--mm-danger-soft)}",
      ".mk-empty{width:100%;color:var(--dsw-alias-label-secondary);padding:24px 16px;text-align:center;border:1px dashed var(--dsw-alias-border-l1);border-radius:12px;background:var(--mm-subtle-bg);font-size:12px;box-sizing:border-box}",
      "@media (hover:hover){.mk-card .mk-acts,.meme-panel .meme-card .acts{opacity:.82}.mk-card:hover .mk-acts,.mk-card:focus-within .mk-acts,.meme-panel .meme-card:hover .acts,.meme-panel .meme-card:focus-within .acts{opacity:1}}",
      // Modals & Drag-and-drop Upload Dropzone
      ".meme-modal-mask{position:fixed;inset:0;background:rgba(0,0,0,.46);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);display:flex;align-items:center;justify-content:center;z-index:1000;padding:20px;animation:mm-mask-in .16s ease-out}",
      "@keyframes mm-mask-in{from{opacity:0}to{opacity:1}}",
      ".meme-modal{background:var(--dsw-alias-bg-layer-1);border:1px solid color-mix(in srgb,var(--dsw-alias-border-l1) 92%,transparent);border-radius:16px;padding:18px;width:360px;max-width:100%;box-shadow:var(--mm-shadow-lg),var(--mm-inner-hl);display:flex;flex-direction:column;gap:11px;animation:mm-modal-in .2s var(--mm-ease-spring)}",
      "@keyframes mm-modal-in{from{opacity:0;transform:translateY(10px) scale(.96)}to{opacity:1;transform:none}}",
      ".meme-modal h3{margin:0;font-size:15px;font-weight:600}",
      ".meme-modal p{margin:0;line-height:1.55;color:var(--dsw-alias-label-secondary)}",
      ".meme-modal .field{display:flex;flex-direction:column;gap:5px}",
      ".meme-modal input[type=text],.meme-modal select,.meme-modal textarea{box-sizing:border-box;width:100%}",
      ".meme-modal .field label{font-size:11px;font-weight:500;color:var(--dsw-alias-label-secondary)}",
      ".meme-modal .hint{font-size:11px;line-height:1.5;color:var(--dsw-alias-label-secondary)}",
      ".meme-modal .field.bad label{color:var(--mm-danger)}",
      ".meme-modal .field.bad input[type=text]{border-color:var(--mm-danger)}",
      ".meme-modal .modal-acts{display:flex;gap:8px;justify-content:flex-end;margin-top:4px}",
      ".meme-modal .modal-acts button{padding:6px 14px}",
      ".meme-modal-head{display:flex;align-items:flex-start;gap:8px;margin:-4px -4px 0 0}",
      ".meme-modal-head h3{flex:1;margin:0}",
      ".meme-panel .meme-x{flex:none;border:none;background:transparent;cursor:pointer;font-size:18px;line-height:1;padding:3px 8px;border-radius:8px;color:var(--dsw-alias-label-secondary)}",
      ".meme-panel .meme-x:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);border-color:transparent}",
      // Upload dropzone
      ".mm-dropzone{position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;padding:20px 14px;border:1.5px dashed color-mix(in srgb,var(--dsw-alias-border-l1) 80%,var(--dsw-alias-label-secondary));border-radius:12px;background:var(--mm-subtle-bg);text-align:center;cursor:pointer;outline:none;transition:border-color .18s var(--mm-ease-spring),background .18s var(--mm-ease-spring),transform .18s var(--mm-ease-spring),box-shadow .18s var(--mm-ease-spring)}",
      ".mm-dropzone:hover{border-color:var(--mm-brand-border);background:color-mix(in srgb,var(--dsw-alias-brand-primary) 5%,var(--mm-subtle-bg))}",
      ".mm-dropzone:focus-visible{box-shadow:var(--mm-ring);border-color:var(--dsw-alias-brand-primary)}",
      ".mm-dropzone.has-file{padding:8px;border-style:solid;border-color:var(--dsw-alias-border-l1)}",
      ".mm-dropzone.is-dragover{border-color:var(--dsw-alias-brand-primary);border-style:dashed;background:var(--mm-brand-soft);transform:scale(1.015);box-shadow:0 0 0 4px var(--mm-brand-softer)}",
      ".mm-dropzone-hint{font-size:11px;color:var(--dsw-alias-label-secondary);line-height:1.45}",
      // Preview grid & directory browser list
      ".mk-preview{display:grid;grid-template-columns:repeat(auto-fill,minmax(84px,1fr));gap:6px;max-height:300px;overflow:auto;padding:2px;scrollbar-width:thin;scrollbar-color:color-mix(in srgb,var(--dsw-alias-label-secondary) 30%,transparent) transparent}",
      ".mk-preview a{display:block;height:84px;border-radius:9px;border:1px solid var(--dsw-alias-border-l1);background-size:contain;background-position:center;background-repeat:no-repeat;background-color:var(--mm-matte-bg);transition:border-color .15s var(--mm-ease-spring),transform .16s var(--mm-ease-spring)}",
      ".mk-preview a:hover{border-color:var(--dsw-alias-brand-primary);transform:translateY(-1px) scale(1.03)}",
      ".mm-dir-list{height:240px;overflow-y:auto;display:flex;flex-direction:column;gap:2px;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;padding:4px;background:var(--mm-subtle-bg);scrollbar-width:thin;scrollbar-color:color-mix(in srgb,var(--dsw-alias-label-secondary) 30%,transparent) transparent}",
      ".mm-dir-list button{text-align:left;padding:6px 10px;font-size:13px;border-color:transparent;background:transparent}",
      ".mm-dir-list button:hover:not(:disabled){background:var(--dsw-alias-bg-layer-1);border-color:var(--dsw-alias-border-l1)}",
      ".mk-preview::-webkit-scrollbar,.mm-dir-list::-webkit-scrollbar,.meme-panel .pack-dd-menu::-webkit-scrollbar{width:6px;height:6px}",
      ".mk-preview::-webkit-scrollbar-track,.mm-dir-list::-webkit-scrollbar-track,.meme-panel .pack-dd-menu::-webkit-scrollbar-track{background:transparent}",
      ".mk-preview::-webkit-scrollbar-thumb,.mm-dir-list::-webkit-scrollbar-thumb,.meme-panel .pack-dd-menu::-webkit-scrollbar-thumb{background:color-mix(in srgb,var(--dsw-alias-label-secondary) 28%,transparent);border-radius:999px}",
      // Footer
      ".meme-panel .meme-footer{display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:8px;margin-top:8px;padding-top:12px;border-top:1px solid var(--dsw-alias-border-l1);font-size:12px;color:var(--dsw-alias-label-secondary)}",
      ".meme-panel .meme-footer a{color:var(--dsw-alias-brand-primary);text-decoration:none;white-space:nowrap}",
      ".meme-panel .meme-footer a:hover{text-decoration:underline}",
      // Reduced motion for panel
      "@media (prefers-reduced-motion:reduce){.meme-panel .notice,.mk-tab-pane,.meme-modal-mask,.meme-modal,.mk-progress-unknown,.mk-progress-bar::after{animation:none!important}.meme-panel .switch,.meme-panel .switch::after,.meme-panel button,.meme-panel input,.meme-panel select,.meme-panel textarea,.meme-panel .mk-tab,.mk-card,.mk-cover-img,.meme-panel .meme-card,.meme-panel .meme-thumb,.mk-progress-bar,.mk-acts,.meme-panel .acts,.mm-dropzone,.mk-preview a{transition:none!important}.mk-card:hover,.mk-card:hover .mk-cover-img,.meme-panel .meme-card:hover,.meme-panel .meme-card:hover .meme-thumb,.meme-panel button:active:not(:disabled),.mm-dropzone.is-dragover,.mk-preview a:hover{transform:none!important}}"
    ].join("");
    var PICKER_CSS = [
      ".meme-trigger{" + SHARED_TOKENS + ";display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:9px;cursor:pointer;color:var(--dsw-alias-label-secondary);background:transparent;border:none;line-height:1;outline:none;transition:background .15s var(--mm-ease-spring),color .15s var(--mm-ease-spring),transform .14s var(--mm-ease-spring),box-shadow .16s var(--mm-ease-spring)}",
      ".meme-trigger svg{display:block;transition:transform .22s var(--mm-ease-bounce)}",
      ".meme-trigger:hover{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}",
      ".meme-trigger:hover svg{transform:scale(1.12) rotate(-7deg)}",
      ".meme-trigger:active{transform:scale(.9)}",
      ".meme-trigger:focus-visible{box-shadow:var(--mm-ring)}",
      ".meme-trigger.active{color:var(--dsw-alias-brand-primary);background:var(--mm-brand-soft);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--dsw-alias-brand-primary) 34%,transparent),0 0 0 3px var(--mm-brand-softer)}",
      ".meme-trigger.active svg{transform:scale(1.06) rotate(4deg)}",
      ".meme-picker{position:absolute;bottom:calc(100% + 8px);left:0;box-sizing:border-box;width:min(480px,92vw);z-index:2147481000;display:flex;flex-direction:column;max-height:min(46vh,calc(100vh - 32px));font-size:12px;color:var(--dsw-alias-label-primary);" + SHARED_TOKENS + "}",
      ".meme-picker .mp-body{flex:1 1 auto;min-height:0;display:flex;flex-direction:column;gap:8px;padding:12px;box-sizing:border-box;background:var(--mm-glass);backdrop-filter:blur(18px) saturate(1.25);-webkit-backdrop-filter:blur(18px) saturate(1.25);border:1px solid color-mix(in srgb,var(--dsw-alias-border-l1) 92%,transparent);border-radius:16px;box-shadow:var(--mm-shadow-lg),var(--mm-inner-hl);overflow:hidden;transform-origin:50% 100%;will-change:opacity,transform;backface-visibility:hidden}",
      ".meme-picker.mp-pre .mp-body{opacity:0}",
      ".meme-picker.mp-pre{pointer-events:none}",
      ".meme-picker.mp-in .mp-body{animation:mp-picker-in .18s var(--mm-ease-spring)}",
      ".meme-picker.mp-out{pointer-events:none}",
      ".meme-picker.mp-out .mp-body{animation:mp-picker-out .12s ease-in forwards}",
      "@keyframes mp-picker-in{from{opacity:0;transform:translateY(10px) scale(.975)}to{opacity:1;transform:none}}",
      "@keyframes mp-picker-out{from{opacity:1;transform:none}to{opacity:0;transform:translateY(6px) scale(.985)}}",
      ".meme-picker .mp-head{display:flex;gap:6px;align-items:center;flex:none}",
      ".meme-picker .mp-search{flex:1 1 auto;min-width:0;background:var(--mm-subtle-bg);color:var(--dsw-alias-label-primary);border:1px solid var(--dsw-alias-border-l1);border-radius:9px;padding:5px 10px;font-size:12px;outline:none;transition:border-color .15s var(--mm-ease-spring),background .15s var(--mm-ease-spring),box-shadow .15s var(--mm-ease-spring)}",
      ".meme-picker .mp-search:focus{background:var(--dsw-alias-bg-layer-1);border-color:var(--dsw-alias-brand-primary);box-shadow:0 0 0 3px var(--mm-brand-soft)}",
      ".meme-picker .mp-search:focus-visible{box-shadow:var(--mm-ring);border-color:var(--dsw-alias-brand-primary)}",
      ".meme-picker .mp-clear{flex:none;padding:4px 10px;border-radius:9px;border:1px solid var(--dsw-alias-border-l1);background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;font-size:11px;outline:none;transition:border-color .14s var(--mm-ease-spring),color .14s var(--mm-ease-spring),background .14s var(--mm-ease-spring),transform .12s var(--mm-ease-spring)}",
      ".meme-picker .mp-clear:hover{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-label-primary);background:var(--mm-brand-softer)}",
      ".meme-picker .mp-clear:active{transform:scale(.94)}",
      ".meme-picker .mp-clear:focus-visible{box-shadow:var(--mm-ring);border-color:var(--dsw-alias-brand-primary)}",
      ".meme-picker .mp-count{flex:none;font-size:11px;color:var(--dsw-alias-label-secondary);white-space:nowrap;font-variant-numeric:tabular-nums}",
      ".meme-picker .mp-toggle{flex:none;display:inline-flex;align-items:center}",
      ".meme-picker .mp-toggle .caret{display:inline-block;margin-left:4px;font-size:9px;line-height:1;opacity:.75;transition:transform .2s var(--mm-ease-spring)}",
      ".meme-picker .mp-toggle.open .caret{transform:rotate(180deg)}",
      ".meme-picker .mp-filters{flex:none;display:flex;flex-direction:column;gap:6px;max-height:min(168px,32vh);overflow-y:auto;padding:7px 8px;border-radius:11px;background:var(--mm-subtle-bg);border:1px solid color-mix(in srgb,var(--dsw-alias-border-l1) 70%,transparent);animation:mp-filters-in .18s var(--mm-ease-spring);scrollbar-width:thin;scrollbar-color:color-mix(in srgb,var(--dsw-alias-label-secondary) 30%,transparent) transparent}",
      "@keyframes mp-filters-in{from{opacity:0;transform:translateY(-6px)}to{opacity:1;transform:none}}",
      ".meme-picker .mp-filter-row{display:flex;gap:5px;align-items:flex-start;flex-wrap:wrap}",
      ".meme-picker .mp-filter-label{flex:none;width:28px;font-size:11px;line-height:22px;color:var(--dsw-alias-label-secondary)}",
      ".meme-picker .mp-tag{padding:3px 10px;border-radius:999px;border:1px solid var(--dsw-alias-border-l1);cursor:pointer;background:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 65%,transparent);color:var(--dsw-alias-label-secondary);font-size:11px;white-space:nowrap;flex:none;outline:none;transition:background .14s var(--mm-ease-spring),color .14s var(--mm-ease-spring),border-color .14s var(--mm-ease-spring),transform .12s var(--mm-ease-spring),box-shadow .14s var(--mm-ease-spring)}",
      ".meme-picker .mp-tag:hover{border-color:var(--mm-brand-border);color:var(--dsw-alias-label-primary);background:var(--mm-brand-softer)}",
      ".meme-picker .mp-tag:active{transform:scale(.94)}",
      ".meme-picker .mp-tag:focus-visible{box-shadow:var(--mm-ring);border-color:var(--dsw-alias-brand-primary)}",
      ".meme-picker .mp-tag.on{background:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-label-primary-foreground);box-shadow:0 2px 6px color-mix(in srgb,var(--dsw-alias-brand-primary) 28%,transparent)}",
      ".meme-picker .mp-tag .n{opacity:.72;margin-left:3px;font-size:10px;font-variant-numeric:tabular-nums}",
      ".meme-picker .mp-grid{flex:1 1 auto;min-height:0;overflow-y:auto;overflow-x:hidden;display:flex;flex-wrap:wrap;gap:8px;padding:4px 2px;scrollbar-width:thin;scrollbar-color:color-mix(in srgb,var(--dsw-alias-label-secondary) 30%,transparent) transparent}",
      ".meme-picker .mp-grid::-webkit-scrollbar,.meme-picker .mp-filters::-webkit-scrollbar{width:6px;height:6px}",
      ".meme-picker .mp-grid::-webkit-scrollbar-track,.meme-picker .mp-filters::-webkit-scrollbar-track{background:transparent}",
      ".meme-picker .mp-grid::-webkit-scrollbar-thumb,.meme-picker .mp-filters::-webkit-scrollbar-thumb{background:color-mix(in srgb,var(--dsw-alias-label-secondary) 28%,transparent);border-radius:999px}",
      ".meme-picker .mp-grid::-webkit-scrollbar-thumb:hover,.meme-picker .mp-filters::-webkit-scrollbar-thumb:hover{background:color-mix(in srgb,var(--dsw-alias-label-secondary) 48%,transparent)}",
      ".meme-picker .mp-cell{position:relative;width:76px;height:76px;flex:0 0 76px;border:1px solid color-mix(in srgb,var(--dsw-alias-border-l1) 85%,transparent);border-radius:12px;overflow:hidden;cursor:pointer;background-color:var(--mm-matte-bg);background-size:cover,12px 12px;background-position:center center,0 0;background-repeat:no-repeat,repeat;box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--dsw-alias-label-primary) 4%,transparent);padding:0;display:block;outline:none;transition:border-color .15s var(--mm-ease-spring),transform .18s var(--mm-ease-spring),box-shadow .18s var(--mm-ease-spring)}",
      ".meme-picker .mp-cell:hover{border-color:var(--dsw-alias-brand-primary);transform:translateY(-2px) scale(1.04);box-shadow:var(--mm-shadow-md);z-index:1}",
      ".meme-picker .mp-cell:active{transform:scale(.92);transition-duration:70ms}",
      ".meme-picker .mp-cell:focus-visible{border-color:var(--dsw-alias-brand-primary);box-shadow:var(--mm-ring);transform:translateY(-2px) scale(1.04);z-index:1}",
      ".meme-picker .mp-empty{color:var(--dsw-alias-label-secondary);text-align:center;padding:28px 0}",
      // Loading shimmer state
      ".meme-picker .mp-loading{display:flex;flex-direction:column;gap:8px;padding:2px 0}",
      ".meme-picker .mp-skeleton-grid{display:flex;flex-wrap:wrap;gap:8px;padding:2px}",
      ".meme-picker .mp-skeleton{width:76px;height:76px;flex:0 0 76px;border-radius:12px;border:1px solid color-mix(in srgb,var(--dsw-alias-border-l1) 65%,transparent);background:linear-gradient(110deg,var(--mm-subtle-bg) 30%,color-mix(in srgb,var(--dsw-alias-label-primary) 7%,var(--mm-subtle-bg)) 50%,var(--mm-subtle-bg) 70%);background-size:220% 100%;animation:mp-shimmer 1.3s ease-in-out infinite}",
      "@keyframes mp-shimmer{0%{background-position:120% 0}100%{background-position:-100% 0}}",
      ".meme-picker .mp-loading-text{font-size:11px;color:var(--dsw-alias-label-secondary);text-align:center;padding-bottom:2px}",
      // Hover preview (keep .mp-hover un-transformed so alignPreviewElement measures exact geometry)
      ".meme-picker .mp-hover{position:fixed;z-index:2147482000;width:176px;pointer-events:none}",
      ".meme-picker .mp-hover-card{box-sizing:border-box;width:100%;background:var(--mm-glass);backdrop-filter:blur(18px) saturate(1.25);-webkit-backdrop-filter:blur(18px) saturate(1.25);border:1px solid color-mix(in srgb,var(--dsw-alias-border-l1) 92%,transparent);border-radius:14px;padding:8px;box-shadow:var(--mm-shadow-lg),var(--mm-inner-hl);display:flex;flex-direction:column;gap:6px;animation:mp-hover-in .15s var(--mm-ease-spring)}",
      "@keyframes mp-hover-in{from{opacity:0;transform:scale(.94) translateY(3px)}to{opacity:1;transform:none}}",
      ".meme-picker .mp-hover-img{width:144px;height:144px;margin:0 auto;border-radius:10px;border:1px solid color-mix(in srgb,var(--dsw-alias-border-l1) 70%,transparent);background-color:var(--mm-matte-bg);background-size:contain,12px 12px;background-position:center center,0 0;background-repeat:no-repeat,repeat}",
      ".meme-picker .mp-hover-tag{align-self:flex-start;font-size:10px;font-weight:500;color:var(--dsw-alias-brand-primary);background:var(--mm-brand-soft);border-radius:999px;padding:1px 8px}",
      ".meme-picker .mp-hover-cap{font-size:12px;font-weight:500;line-height:1.45;color:var(--dsw-alias-label-primary);max-height:3.9em;overflow:hidden;word-break:break-word}",
      ".meme-picker .mp-hover-file{font-size:10px;color:var(--dsw-alias-label-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;opacity:.85}",
      // Reduced motion for picker & trigger
      "@media (prefers-reduced-motion:reduce){.meme-picker.mp-in .mp-body,.meme-picker.mp-out .mp-body,.meme-picker .mp-filters,.meme-picker .mp-hover-card,.meme-picker .mp-skeleton{animation:none!important}.meme-trigger,.meme-trigger svg,.meme-picker .mp-search,.meme-picker .mp-clear,.meme-picker .mp-toggle .caret,.meme-picker .mp-tag,.meme-picker .mp-cell{transition:none!important}.meme-trigger:hover svg,.meme-trigger:active,.meme-trigger.active svg,.meme-picker .mp-cell:hover,.meme-picker .mp-cell:active,.meme-picker .mp-cell:focus-visible,.meme-picker .mp-tag:active,.meme-picker .mp-clear:active{transform:none!important}}"
    ].join("");
    var ZOOM_CSS = [
      'img[data-meme-img],[data-slot="conversation.chat.node"] img{cursor:zoom-in}',
      INTERACTIVE_IMG_SEL.split(",").map((s) => '[data-slot="conversation.chat.node"] ' + s + " img{cursor:inherit}").join(""),
      // Chat bubble decorated sticker entrance & subtle tactile hover
      "img[data-meme-img]{border-radius:12px;box-shadow:0 2px 10px rgba(0,0,0,.1);transition:transform .2s cubic-bezier(0.22,1,0.36,1),box-shadow .2s cubic-bezier(0.22,1,0.36,1);animation:meme-chat-in .24s cubic-bezier(0.22,1,0.36,1) both}",
      "img[data-meme-img]:hover{transform:translateY(-2px) scale(1.025);box-shadow:0 8px 22px rgba(0,0,0,.16)}",
      "@keyframes meme-chat-in{from{opacity:0;transform:translateY(4px) scale(.94)}to{opacity:1;transform:none}}",
      // Fullscreen lightbox entrance & pill badge
      '[data-meme-zoom="1"]{animation:mm-zoom-bg-in .18s ease-out}',
      '[data-meme-zoom-img="1"]{animation:mm-zoom-img-in .22s cubic-bezier(0.22,1,0.36,1)}',
      "@keyframes mm-zoom-bg-in{from{opacity:0}to{opacity:1}}",
      "@keyframes mm-zoom-img-in{from{opacity:0;scale:.92}to{opacity:1;scale:1}}",
      '[data-meme-zoom-badge="1"]{font-variant-numeric:tabular-nums;letter-spacing:.02em}',
      '@media (prefers-reduced-motion:reduce){img[data-meme-img],[data-meme-zoom="1"],[data-meme-zoom-img="1"]{animation:none!important;transition:none!important}img[data-meme-img]:hover{transform:none!important}}'
    ].join("");
    var LAYOUT_CSS = '[data-meme-layout="stacked"]{display:flex;flex-direction:column;align-items:flex-start;gap:6px}[data-meme-layout="stacked"][data-chat-flow-kind="user"],[data-meme-layout="stacked"][data-chat-flow-kind="steering"]{align-items:flex-end}';

    // src/client/decorator/observer.js
    var MEME_TEXT_RE = /\[表情\s*[:：]\s*([^\]]+)\](?:\((https?:\/\/[^\s)]+)\))?/g;
    var MEME_TEXT_TEST = /\[表情\s*[:：]\s*([^\]]+)\](?:\((https?:\/\/[^\s)]+)\))?/;
    var MEME_INDEX_TIMEOUT = 15e3;
    var MEME_INDEX_RETRY_BASE = 2e3;
    var MEME_INDEX_RETRY_MAX = 3e4;
    var SCAN_MIN_GAP = 300;
    var SCAN_MAX_WAIT = 1200;
    var MEME_NODE_TEXT = 3;
    var MEME_NODE_ELEMENT = 1;
    var MEME_PENDING_LIMIT = 2e3;
    var SMILE_SVG_PATH = "M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8zm3.5-9c.83 0 1.5-.67 1.5-1.5S16.33 8 15.5 8 14 8.67 14 9.5s.67 1.5 1.5 1.5zm-7 0c.83 0 1.5-.67 1.5-1.5S9.33 8 8.5 8 7 8.67 7 9.5 7.67 11 8.5 11zm3.5 6.5c2.33 0 4.31-1.46 5.11-3.5H6.89c.8 2.04 2.78 3.5 5.11 3.5z";
    var ghostFor = (raw) => {
      const ghost = document.createElement("span");
      ghost.setAttribute("data-meme-hidden", "1");
      ghost.style.cssText = "display:none";
      ghost.textContent = raw;
      return ghost;
    };
    var textWithoutGhosts = (el) => {
      let out = "";
      for (const child of el.childNodes) {
        if (child.nodeType === 3) {
          out += child.nodeValue || "";
          continue;
        }
        if (child.nodeType !== 1) continue;
        if (child.dataset && child.dataset.memeHidden) continue;
        out += textWithoutGhosts(child);
      }
      return out;
    };
    function dedupeMemeImages(affectedRows) {
      if (affectedRows) {
        for (const row of affectedRows) {
          if (!row || typeof row.querySelectorAll !== "function") continue;
          const seen = /* @__PURE__ */ new Set();
          for (const img of row.querySelectorAll("img[data-meme-img]")) {
            const caption = img.getAttribute("data-meme-img") || "";
            if (seen.has(caption)) {
              img.remove();
              continue;
            }
            seen.add(caption);
          }
        }
        return;
      }
      if (typeof document === "undefined" || typeof document.querySelectorAll !== "function") return;
      const seenByRow = /* @__PURE__ */ new Map();
      for (const img of document.querySelectorAll("img[data-meme-img]")) {
        const row = img.closest("[data-time-hover-root],[data-chat-flow-key]") || img.parentElement;
        if (!row) continue;
        let seen = seenByRow.get(row);
        if (!seen) seenByRow.set(row, seen = /* @__PURE__ */ new Set());
        const caption = img.getAttribute("data-meme-img") || "";
        if (seen.has(caption)) {
          img.remove();
          continue;
        }
        seen.add(caption);
      }
    }
    function decorateNavIcon() {
      const nav = document.querySelector('[role="dialog"] nav');
      if (!nav) return;
      for (const btn of nav.querySelectorAll('button[data-meme-nav="1"]')) {
        if (!btn.querySelector("svg[data-meme-nav-icon]")) delete btn.dataset.memeNav;
      }
      for (const btn of nav.querySelectorAll("button")) {
        if (btn.dataset.memeNav) continue;
        if (!btn.textContent || !btn.textContent.includes("表情包")) continue;
        const icon = btn.firstElementChild;
        if (!icon || icon.tagName === "IMG") {
          btn.dataset.memeNav = "skip";
          continue;
        }
        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        svg.setAttribute("viewBox", "0 0 24 24");
        svg.setAttribute("data-meme-nav-icon", "1");
        svg.style.cssText = "width:16px;height:16px;flex:none";
        const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
        path.setAttribute("d", SMILE_SVG_PATH);
        path.setAttribute("fill", "currentColor");
        svg.appendChild(path);
        icon.replaceWith(svg);
        btn.dataset.memeNav = "1";
      }
    }
    function installMemeDecorator(ctx) {
      let memeIndex = null;
      let memeSearch = [];
      let memeIndexLoading = false;
      let memeIndexRetryAfter = 0;
      let memeIndexAttempts = 0;
      let memeIndexWarned = false;
      let memeIndexGeneration = 0;
      let memeIndexController = null;
      let disposed = false;
      const findMemeUrl = (desc) => matchDesc(desc, memeIndex, memeSearch, recentCaptionUrls);
      const setMemeIndex = (rows) => {
        memeIndex = buildMemeIndex(rows, (row) => absMemeUrl(row.url, row.path));
        memeSearch = buildMemeSearch(rows, (row) => absMemeUrl(row.url, row.path));
        memeIndexAttempts = 0;
        memeIndexRetryAfter = 0;
        decorateMemeText();
      };
      const loadMemeIndex = () => {
        if (disposed || memeIndex || memeIndexLoading) return;
        if (Date.now() < memeIndexRetryAfter) return;
        memeIndexLoading = true;
        memeIndexAttempts++;
        const controller = typeof AbortController === "function" ? new AbortController() : null;
        memeIndexController = controller;
        const generation = memeIndexGeneration;
        const timeoutTimer = controller ? setTimeout(() => controller.abort(), MEME_INDEX_TIMEOUT) : 0;
        fetch(absAppPath("/dsh-memes-api?packId=all"), controller ? { signal: controller.signal } : void 0).then((r) => {
          if (!r.ok) throw new Error("HTTP " + r.status);
          return r.json();
        }).then((res) => {
          if (disposed || generation !== memeIndexGeneration) return;
          if (!res || !res.ok || !Array.isArray(res.memes)) throw new Error("无效的表情索引响应");
          if (typeof res.layoutMode === "string") setMemeLayoutMode(res.layoutMode);
          if (res.recentCaptionUrls && typeof res.recentCaptionUrls === "object") {
            syncRecentCaptionUrls(res.recentCaptionUrls, (u) => absMemeUrl(u));
          }
          setMemeIndex(res.memes);
        }).catch((error) => {
          if (disposed || generation !== memeIndexGeneration) return;
          const backoff = Math.min(MEME_INDEX_RETRY_MAX, MEME_INDEX_RETRY_BASE * Math.pow(2, Math.max(0, memeIndexAttempts - 1)));
          memeIndexRetryAfter = Date.now() + backoff;
          if (!memeIndexWarned) {
            memeIndexWarned = true;
            console.warn("[dsh-expression] 表情索引加载失败," + Math.round(backoff / 1e3) + "s 后自动重试:", error && error.message ? error.message : error);
          }
        }).finally(() => {
          if (timeoutTimer) clearTimeout(timeoutTimer);
          if (generation === memeIndexGeneration) {
            memeIndexLoading = false;
            memeIndexController = null;
          }
        });
      };
      const refreshMemeIndex = (rows, layoutMode) => {
        if (disposed) return;
        if (typeof layoutMode === "string" && layoutMode) setMemeLayoutMode(layoutMode);
        memeIndexGeneration++;
        if (memeIndexController) memeIndexController.abort();
        memeIndexController = null;
        memeIndexLoading = false;
        memeIndex = null;
        memeSearch = [];
        memeIndexAttempts = 0;
        memeIndexRetryAfter = 0;
        if (Array.isArray(rows)) setMemeIndex(rows);
        else loadMemeIndex();
      };
      memeIndexListeners.add(refreshMemeIndex);
      ctx.effect(() => () => {
        disposed = true;
        memeIndexGeneration++;
        memeIndexListeners.delete(refreshMemeIndex);
        if (memeIndexController) memeIndexController.abort();
      }, "dsh-expression-entry: meme index");
      const memeTextAcceptable = (node) => {
        const parent = node.parentElement;
        if (!parent) return false;
        const flowEl = parent.closest("[data-chat-flow],[data-chat-flow-key]");
        if (!flowEl) return false;
        if (parent.closest('input,textarea,[contenteditable="true"],[data-variant="think"],[data-variant="others"],pre,code')) {
          return false;
        }
        if (parent.closest("[data-meme-hidden]")) return false;
        if (parent.dataset && parent.dataset.memeDecorated) return false;
        if (parent.closest('[data-chat-flow-kind="turn-process"]')) return false;
        if (flowEl.getAttribute("data-chat-group-key") !== null) return false;
        return MEME_TEXT_TEST.test(node.nodeValue || "");
      };
      const cleanupMemeMarkers = (scope) => {
        const root = scope && scope.nodeType === 1 ? scope : null;
        const list = [];
        if (root) {
          if (root.dataset && (root.dataset.memeDecorated || root.dataset.memeEmpty)) list.push(root);
          if (typeof root.querySelectorAll === "function") {
            for (const el of root.querySelectorAll("[data-meme-decorated],[data-meme-empty]")) list.push(el);
          }
        } else if (typeof document !== "undefined" && typeof document.querySelectorAll === "function") {
          for (const el of document.querySelectorAll("[data-meme-decorated],[data-meme-empty]")) list.push(el);
        }
        const revived = [];
        for (const el of list) {
          if (!el.querySelector("img[data-meme-img],[data-meme-hidden]")) {
            if (el.dataset.memeDecorated) revived.push(el);
            delete el.dataset.memeDecorated;
          }
          if (el.dataset.memeEmpty && textWithoutGhosts(el).trim()) {
            delete el.dataset.memeEmpty;
            el.style.display = "";
          }
        }
        return revived;
      };
      const decorateMemeNodes = (nodes, forceDedupe) => {
        let decoratedAny = false;
        const affectedRows = /* @__PURE__ */ new Set();
        for (const node of nodes) {
          const parent = node.parentElement;
          if (!parent || parent.dataset.memeDecorated) continue;
          const text = node.nodeValue || "";
          MEME_TEXT_RE.lastIndex = 0;
          const matches = [];
          let m;
          while (m = MEME_TEXT_RE.exec(text)) matches.push(m);
          if (matches.length === 0) continue;
          const needsLookup = matches.some((hit) => !hit[2]);
          if (needsLookup && !memeIndex) {
            loadMemeIndex();
            continue;
          }
          parent.dataset.memeDecorated = "1";
          decoratedAny = true;
          const frag = document.createDocumentFragment();
          const imgs = [];
          let last = 0;
          for (const hit of matches) {
            if (hit.index > last) frag.appendChild(document.createTextNode(text.slice(last, hit.index)));
            const src = hit[2] || findMemeUrl(hit[1]);
            if (src) {
              const img = document.createElement("img");
              img.src = src;
              img.alt = hit[0].slice(0, 60);
              img.title = hit[0].slice(0, 60);
              img.dataset.memeImg = foldCaption(hit[1]);
              img.style.cssText = "max-width:180px;max-height:180px;border-radius:12px;display:block;margin:8px 0";
              img.loading = "lazy";
              img.decoding = "async";
              frag.appendChild(img);
              frag.appendChild(ghostFor(hit[0]));
              imgs.push(img);
            } else {
              const at = hit[0].indexOf("]") - hit[1].length;
              frag.appendChild(ghostFor(hit[0].slice(0, at)));
              frag.appendChild(document.createTextNode(hit[1]));
              frag.appendChild(ghostFor(hit[0].slice(at + hit[1].length)));
            }
            last = hit.index + hit[0].length;
          }
          if (last < text.length) frag.appendChild(document.createTextNode(text.slice(last)));
          parent.replaceChild(frag, node);
          const row = parent.closest("[data-time-hover-root],[data-chat-flow-key]");
          if (row) affectedRows.add(row);
          else affectedRows.add(parent);
          if (row && imgs.length > 0) {
            const kind = row.getAttribute("data-chat-flow-kind");
            if (kind === "user" || kind === "steering") {
              for (const img of imgs) img.style.marginLeft = "auto";
            }
            let anchor = row.querySelector('[data-slot="conversation.chat.node"]');
            while (anchor && anchor.parentElement && anchor.parentElement !== row) anchor = anchor.parentElement;
            if (!anchor || anchor === row) anchor = row.firstChild;
            for (const img of imgs) row.insertBefore(img, anchor);
            if (getMemeLayoutMode() === "stacked") row.setAttribute("data-meme-layout", "stacked");
            let el = parent;
            while (el && el !== row) {
              if (!textWithoutGhosts(el).trim()) {
                el.style.display = "none";
                el.dataset.memeEmpty = "1";
              }
              el = el.parentElement;
            }
          }
        }
        if (forceDedupe) dedupeMemeImages(null);
        else if (decoratedAny) dedupeMemeImages(affectedRows);
        return decoratedAny;
      };
      const decorateMemeText = () => {
        cleanupMemeMarkers(null);
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
          acceptNode(node) {
            return memeTextAcceptable(node) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
          }
        });
        const nodes = [];
        let n;
        while (n = walker.nextNode()) nodes.push(n);
        decorateMemeNodes(nodes, true);
      };
      let scanTimer = 0;
      let scanDeadline = 0;
      let scanning = false;
      let pendingRecords = [];
      let forceFullScan = true;
      let lastScanAt = 0;
      const collectMemeTextNodes = (node, out) => {
        if (!node) return;
        if (node.nodeType === MEME_NODE_TEXT) {
          out.push(node);
          return;
        }
        if (node.nodeType !== MEME_NODE_ELEMENT) return;
        const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
        let n;
        while (n = walker.nextNode()) out.push(n);
      };
      const unhideStale = (start) => {
        for (let el = start; el; el = el.parentElement) {
          if (el.dataset && el.dataset.memeEmpty && textWithoutGhosts(el).trim()) {
            delete el.dataset.memeEmpty;
            el.style.display = "";
          }
          if (el.matches && el.matches("[data-time-hover-root],[data-chat-flow-key]")) return;
        }
      };
      const decorateMemeIncremental = (records) => {
        const candidates = [];
        for (const record of records) {
          if (record.type === "characterData") {
            collectMemeTextNodes(record.target, candidates);
            unhideStale(record.target.parentElement || record.target);
            continue;
          }
          if (record.type !== "childList") continue;
          const target = record.target;
          if (target && target.nodeType === MEME_NODE_ELEMENT && record.removedNodes.length > 0) {
            for (const el of cleanupMemeMarkers(target)) collectMemeTextNodes(el, candidates);
          }
          for (const added of record.addedNodes) {
            collectMemeTextNodes(added, candidates);
            unhideStale(added.nodeType === MEME_NODE_ELEMENT ? added : added.parentElement);
          }
          for (const removed of record.removedNodes) {
            if (removed.nodeType !== MEME_NODE_ELEMENT) continue;
            const ours = typeof removed.matches === "function" && removed.matches("img[data-meme-img],[data-meme-hidden]");
            if (!ours) return false;
          }
        }
        const nodes = [];
        for (const node of candidates) {
          if (!node.isConnected) continue;
          if (!memeTextAcceptable(node)) continue;
          nodes.push(node);
        }
        if (nodes.length > 0) decorateMemeNodes(nodes, false);
        return true;
      };
      const runScan = () => {
        if (scanning) return;
        scanning = true;
        try {
          const records = pendingRecords;
          pendingRecords = [];
          let handled = false;
          if (!forceFullScan && records.length > 0 && records.length <= MEME_PENDING_LIMIT) {
            handled = decorateMemeIncremental(records);
          }
          if (!handled) decorateMemeText();
          forceFullScan = false;
          decorateNavIcon();
        } catch (error) {
          forceFullScan = true;
          console.warn("[dsh-expression] 表情装饰失败:", error && error.message ? error.message : error);
        } finally {
          scanning = false;
        }
      };
      const scheduleScan = () => {
        if (scanTimer !== 0) return;
        const now = Date.now();
        if (scanDeadline === 0) scanDeadline = now + SCAN_MAX_WAIT;
        const due = lastScanAt === 0 ? now : lastScanAt + SCAN_MIN_GAP;
        const wait = Math.max(0, Math.min(due, scanDeadline) - now);
        scanTimer = setTimeout(() => {
          scanTimer = 0;
          scanDeadline = 0;
          lastScanAt = Date.now();
          runScan();
        }, wait);
      };
      const observer = new MutationObserver((records) => {
        let relevant = 0;
        for (const record of records) {
          if (record.type === "characterData" || record.addedNodes.length || record.removedNodes.length) {
            pendingRecords.push(record);
            relevant++;
          }
        }
        if (relevant > 0) scheduleScan();
      });
      observer.observe(document.body, { childList: true, subtree: true, characterData: true });
      runScan();
      ctx.effect(() => () => {
        observer.disconnect();
        clearTimeout(scanTimer);
        scanTimer = 0;
        scanDeadline = 0;
        pendingRecords = [];
        lastScanAt = 0;
        forceFullScan = true;
      }, "dsh-expression-entry: meme text observer");
    }

    // src/client/picker/store.js
    var PICKER_HIDE_MS = 140;
    var pickerFiltersOpen = false;
    var getPickerFiltersOpen = () => pickerFiltersOpen;
    var setPickerFiltersOpen = (next) => {
      pickerFiltersOpen = !!next;
    };
    function makeMemeStore() {
      let open = false;
      let closing = false;
      let snapshot = { open, closing };
      let timer = 0;
      const subs = /* @__PURE__ */ new Set();
      const publish = () => {
        snapshot = { open, closing };
        subs.forEach((fn) => fn());
      };
      const cancelClose = () => {
        if (!timer) return;
        clearTimeout(timer);
        timer = 0;
      };
      const close = () => {
        cancelClose();
        open = false;
        closing = true;
        publish();
        timer = setTimeout(() => {
          timer = 0;
          if (open || !closing) return;
          closing = false;
          publish();
        }, PICKER_HIDE_MS);
      };
      const show = () => {
        cancelClose();
        if (open && !closing) return;
        open = true;
        closing = false;
        publish();
      };
      return {
        get: () => snapshot,
        set: (v) => {
          if (v) show();
          else if (open) close();
        },
        toggle: () => {
          if (open) close();
          else show();
        },
        subscribe: (fn) => {
          subs.add(fn);
          return () => subs.delete(fn);
        }
      };
    }
    function createHoverStore() {
      let hover = null;
      const subs = /* @__PURE__ */ new Set();
      return {
        get: () => hover,
        set: (next) => {
          if (hover === next) return;
          hover = next;
          subs.forEach((fn) => fn());
        },
        subscribe: (fn) => {
          subs.add(fn);
          return () => subs.delete(fn);
        }
      };
    }

    // src/shared/constants.js
    var QQ_SEND_EDGES = [200, 300, 400, 450];
    var QQ_SEND_DEFAULT_EDGE = 300;
    var TAG_ZH = {
      angry: "生气",
      happy: "开心",
      sad: "难过",
      shy: "害羞",
      confused: "困惑",
      daily: "日常",
      surprised: "惊讶",
      sleep: "睡觉",
      meow: "喵喵",
      morning: "早上好",
      work: "上班",
      like: "喜欢",
      see: "看看",
      reply: "回复",
      sigh: "叹气",
      baka: "笨蛋",
      fool: "傻瓜",
      givemoney: "给钱",
      color: "彩色",
      cpu: "CPU"
    };
    var tagZh = (t) => TAG_ZH[t] || t;
    var tagLabel = (t) => TAG_ZH[t] ? tagZh(t) + " (" + t + ")" : t;

    // src/client/picker/layout.js
    var PICKER_MAX_CELLS = 240;
    var PICKER_TOP_GAP = 12;
    var PICKER_MAX_VH = 0.46;
    var PICKER_MIN_CAP = 320;
    var ANIM_END_FALLBACK_MS = 260;
    var DATA_WAIT_FALLBACK_MS = 900;
    function packOfUrl(url) {
      const u = String(url || "");
      const at = u.indexOf("/dsh-memes/");
      if (at < 0) return "";
      const rest = u.slice(at + "/dsh-memes/".length);
      const cut = rest.indexOf("/");
      return cut > 0 ? rest.slice(0, cut) : "";
    }
    function pickerPackScope(memes, selPacks) {
      const rows = Array.isArray(memes) ? memes : [];
      if (!selPacks || selPacks.length === 0) return rows;
      return rows.filter((m) => selPacks.includes(packOfUrl(m.url)));
    }
    function pickerTagCounts(memes, selPacks) {
      const counts = /* @__PURE__ */ new Map();
      for (const m of pickerPackScope(memes, selPacks)) {
        const tag = String(m.tag || "").trim();
        if (!tag) continue;
        counts.set(tag, (counts.get(tag) || 0) + 1);
      }
      return [...counts].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count || (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0));
    }
    function pickerFilter(memes, selPacks, selTags, query) {
      let rows = pickerPackScope(memes, selPacks);
      if (selTags && selTags.length) rows = rows.filter((m) => selTags.includes(String(m.tag || "").trim()));
      const tokens = String(query || "").toLowerCase().split(/\s+/).filter(Boolean);
      if (tokens.length) {
        rows = rows.filter((m) => {
          const hay = ((m.tag || "") + " " + tagZh(m.tag || "") + " " + (m.caption || "") + " " + (m.keywords || "") + " " + (m.file_name || "")).toLowerCase();
          return tokens.every((t) => hay.includes(t));
        });
      }
      return rows;
    }
    function fitPanelHeight(natural, available, floor = 180, cap = Infinity) {
      const min = Number(floor) > 0 ? Number(floor) : 180;
      const nat = Math.ceil(Number(natural) || 0);
      const room = Math.floor(Number(available) || 0);
      const top = Number(cap) > 0 ? Math.floor(Number(cap)) : Infinity;
      return Math.max(min, Math.min(nat || min, room || min, top));
    }
    function naturalPanelHeight(panel) {
      const outer = Math.ceil(Number(panel.getBoundingClientRect().height) || 0);
      const grid = panel.querySelector(".mp-grid");
      if (!grid) return outer;
      const hidden = Number(grid.scrollHeight) - Number(grid.clientHeight);
      return outer + (hidden > 0 ? Math.ceil(hidden) : 0);
    }
    function pickerHeightCap(viewportHeight, available) {
      const vh = Math.max(0, Number(viewportHeight) || 0);
      if (!vh) return 0;
      const room = Math.max(0, Number(available) || 0);
      return Math.max(Math.floor(vh * PICKER_MAX_VH), Math.min(room, PICKER_MIN_CAP));
    }
    function topProbeHeight(bottom, viewportHeight) {
      const b = Math.max(0, Number(bottom) || 0);
      const cap = pickerHeightCap(viewportHeight, b - 16);
      return Math.max(0, Math.min(b - 16, cap));
    }
    function fitResizeKey(viewportHeight, hostHeight) {
      const vh = Math.max(0, Math.round(Number(viewportHeight) || 0));
      const hh = Math.max(0, Math.round(Number(hostHeight) || 0));
      return vh + "x" + hh;
    }
    function panelVisibleTop(top, bottom, probe) {
      const from = Math.ceil(Number(top) || 0);
      const to = Math.floor(Number(bottom) || 0);
      if (to <= from) return to;
      if (probe(from)) return from;
      if (!probe(to - 1)) return to;
      let lo = from;
      let hi = to - 1;
      while (lo < hi) {
        const mid = Math.floor((lo + hi) / 2);
        if (probe(mid)) hi = mid;
        else lo = mid + 1;
      }
      return lo;
    }
    function previewPosition(cell, size, viewport) {
      const w = Number(size && size.width) || 176;
      const hh = Number(size && size.height) || 184;
      const vw = Number(viewport && viewport.width) || 0;
      const vh = Number(viewport && viewport.height) || 0;
      let left = cell.right + 10;
      if (vw && left + w > vw - 8) left = cell.left - 10 - w;
      if (left < 8) left = 8;
      let top = cell.top - 2;
      const maxTop = Math.max(8, vh - hh - 8);
      if (top > maxTop) top = maxTop;
      if (top < 8) top = 8;
      return { left: Math.round(left), top: Math.round(top) };
    }
    function alignPreviewElement(el, target, rounds) {
      const px = (v) => {
        const x2 = parseFloat(v);
        return Number.isFinite(x2) ? x2 : 0;
      };
      const measure = () => el.getBoundingClientRect();
      const put = (x2, y2) => {
        el.style.left = x2 + "px";
        el.style.top = y2 + "px";
      };
      const tx = Number(target && target.left) || 0;
      const ty = Number(target && target.top) || 0;
      let x = px(el.style.left);
      let y = px(el.style.top);
      let rect = measure();
      if (!((Number(rect.right) || 0) - (Number(rect.left) || 0) > 0) && !((Number(rect.bottom) || 0) - (Number(rect.top) || 0) > 0)) {
        return { left: x, top: y, rect };
      }
      const closeEnough = () => Math.abs(tx - rect.left) < 0.5 && Math.abs(ty - rect.top) < 0.5;
      if (closeEnough()) return { left: x, top: y, rect };
      const PROBE = 32;
      put(x + PROBE, y + PROBE);
      const probed = measure();
      const kx = (probed.left - rect.left) / PROBE;
      const ky = (probed.top - rect.top) / PROBE;
      if (!(Math.abs(kx) > 0.05) || !(Math.abs(ky) > 0.05)) {
        put(x, y);
        return { left: x, top: y, rect: measure() };
      }
      x += PROBE;
      y += PROBE;
      rect = probed;
      const n = Number(rounds) > 0 ? Math.floor(Number(rounds)) : 2;
      for (let k = 0; k < n && !closeEnough(); k++) {
        x += (tx - rect.left) / kx;
        y += (ty - rect.top) / ky;
        put(x, y);
        rect = measure();
      }
      return { left: x, top: y, rect };
    }
    function liveCellRect(hover) {
      if (!hover) return null;
      if (hover.cellEl) {
        try {
          return hover.cellEl.isConnected === false ? null : hover.cellEl.getBoundingClientRect();
        } catch (e) {
          return hover.cellRect || null;
        }
      }
      return hover.cellRect || null;
    }
    function inKeepZone(zones, x, y, slack = 4) {
      for (const z of zones || []) {
        if (!z || z.right <= z.left || z.bottom <= z.top) continue;
        if (x >= z.left - slack && x <= z.right + slack && y >= z.top - slack && y <= z.bottom + slack) return true;
      }
      return false;
    }
    function uniqueKeys(rows) {
      const seen = /* @__PURE__ */ new Map();
      return rows.map((m) => {
        const base = String(m && (m.url || m.path) || "");
        const n = (seen.get(base) || 0) + 1;
        seen.set(base, n);
        return base + "#" + n;
      });
    }
    function createPickerLayoutController({
      getPanel,
      getViewportHeight,
      isOpen,
      isEntering,
      setEntering,
      onAfterFit,
      elementFromPoint,
      setTimer = setTimeout,
      clearTimer = clearTimeout
    }) {
      let topLimit = null;
      let animGuard = false;
      let animTimer = 0;
      let animWaitTimer = 0;
      const probeElement = (x, y) => {
        if (typeof elementFromPoint === "function") return elementFromPoint(x, y);
        return typeof document !== "undefined" && typeof document.elementFromPoint === "function" ? document.elementFromPoint(x, y) : null;
      };
      const clearAnimTimer = () => {
        if (animTimer) {
          clearTimer(animTimer);
          animTimer = 0;
        }
      };
      const clearWaitTimer = () => {
        if (animWaitTimer) {
          clearTimer(animWaitTimer);
          animWaitTimer = 0;
        }
      };
      const resetTopLimit = () => {
        topLimit = null;
      };
      const measureTopLimit = (panel, bottom, nat) => {
        const grid = typeof panel.querySelector === "function" ? panel.querySelector(".mp-grid") : null;
        const keep = grid ? grid.scrollTop : 0;
        let limit = 16;
        const prevMax = panel.style.maxHeight;
        const prevPE = panel.style.pointerEvents;
        try {
          panel.style.pointerEvents = "auto";
          panel.style.maxHeight = topProbeHeight(bottom, getViewportHeight()) + "px";
          const box = panel.getBoundingClientRect();
          const x = Math.round(box.left + Math.min(box.width / 2, 80));
          const probe = (y) => {
            const el = probeElement(x, y);
            return !!(el && typeof panel.contains === "function" && panel.contains(el));
          };
          const visibleTop = panelVisibleTop(box.top, bottom, probe);
          limit = Math.max(16, visibleTop > box.top ? visibleTop + PICKER_TOP_GAP : visibleTop);
        } catch (e) {
          limit = 16;
        } finally {
          panel.style.pointerEvents = prevPE;
          panel.style.maxHeight = prevMax;
        }
        if (grid && grid.scrollTop !== keep) grid.scrollTop = keep;
        topLimit = { limit, nat };
        return limit;
      };
      const fitPanel = () => {
        try {
          const panel = getPanel();
          if (!panel) return null;
          const nat = naturalPanelHeight(panel);
          const bottom = Math.floor(panel.getBoundingClientRect().bottom);
          const limit = topLimit && topLimit.nat === nat ? topLimit.limit : measureTopLimit(panel, bottom, nat);
          const avail = Math.floor(bottom - limit);
          const cap = pickerHeightCap(getViewportHeight(), avail);
          const finalH = fitPanelHeight(nat, avail, 180, cap);
          const want = finalH + "px";
          if (panel.style.maxHeight !== want) panel.style.maxHeight = want;
          if (typeof panel.setAttribute === "function") {
            panel.setAttribute("data-meme-picker-fit", "nat=" + nat + " avail=" + avail + " h=" + finalH + " top=" + limit);
          }
          return { nat, avail, finalH, limit };
        } catch (e) {
          return null;
        }
      };
      const startEnter = () => {
        if (isEntering()) return;
        setEntering(true);
        animGuard = true;
        clearWaitTimer();
        clearAnimTimer();
        if (!getPanel()) return;
        animTimer = setTimer(() => {
          animTimer = 0;
          animGuard = false;
          if (!isOpen()) return;
          topLimit = null;
          fitPanel();
          if (typeof onAfterFit === "function") onAfterFit();
        }, ANIM_END_FALLBACK_MS);
      };
      const onAnimationEnd = (closing) => {
        if (closing) return;
        animGuard = false;
        clearAnimTimer();
        topLimit = null;
        fitPanel();
        if (typeof onAfterFit === "function") onAfterFit();
      };
      const onLayoutSync = (loaded) => {
        if (!isOpen()) return;
        if (animGuard) return;
        fitPanel();
        if (typeof onAfterFit === "function") onAfterFit();
        if (isEntering()) return;
        if (!loaded) {
          if (getPanel() && !animWaitTimer) {
            animWaitTimer = setTimer(() => {
              animWaitTimer = 0;
              if (!isOpen()) return;
              topLimit = null;
              fitPanel();
              startEnter();
            }, DATA_WAIT_FALLBACK_MS);
          }
          return;
        }
        startEnter();
      };
      const onClose = () => {
        setEntering(false);
        animGuard = false;
        clearWaitTimer();
        clearAnimTimer();
        topLimit = null;
      };
      const dispose = () => {
        animGuard = false;
        clearWaitTimer();
        clearAnimTimer();
        topLimit = null;
      };
      return {
        getTopLimit: () => topLimit,
        isAnimGuarded: () => animGuard,
        resetTopLimit,
        measureTopLimit,
        fitPanel,
        startEnter,
        onAnimationEnd,
        onLayoutSync,
        onClose,
        dispose
      };
    }

    // src/client/picker/attach.js
    var MEME_ATTACH_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];
    var MEME_ATTACH_MAX_BYTES = 10 * 1024 * 1024;
    function memeAttachmentName(m, type) {
      const raw = String(m && (m.file_name || m.path || m.caption) || "meme");
      const base = raw.split(/[\\/]/).pop().replace(/[\\/:*?"<>|\s]+/g, "_").slice(0, 120) || "meme";
      if (/\.[A-Za-z0-9]{1,8}$/.test(base)) return base;
      const ext = type === "image/jpeg" ? "jpg" : type.split("/")[1] || "png";
      return base + "." + ext;
    }
    function memeAttachmentFile(m, blob) {
      if (!blob || typeof blob.size !== "number" || !blob.size) return null;
      const type = String(blob.type || "").split(";")[0].trim().toLowerCase();
      if (MEME_ATTACH_TYPES.indexOf(type) < 0) return null;
      if (blob.size > MEME_ATTACH_MAX_BYTES) return null;
      try {
        return new File([blob], memeAttachmentName(m, type), { type });
      } catch (e) {
        return null;
      }
    }
    function attachMemeDraft(conversation, sessionId, actions, file) {
      if (!conversation || !sessionId || !actions || !file) return false;
      if (typeof conversation.createDrafts !== "function" || typeof actions.addAttachments !== "function") return false;
      let drafts = null;
      try {
        drafts = conversation.createDrafts(sessionId, [file], false);
      } catch (e) {
        return false;
      }
      const id = drafts && drafts[0] && drafts[0].id;
      if (!id) return false;
      let added = false;
      try {
        added = actions.addAttachments([id]) === true;
      } catch (e) {
        added = false;
      }
      if (!added) {
        try {
          if (typeof conversation.releaseDraftAttachment === "function") conversation.releaseDraftAttachment(id);
        } catch (e) {
        }
        return false;
      }
      return true;
    }
    async function fetchMemeAttachment(m) {
      if (!m || !m.url || typeof fetch !== "function" || typeof File !== "function") return null;
      try {
        const res = await fetch(absAppPath(m.url), { credentials: "same-origin" });
        if (!res || !res.ok || typeof res.blob !== "function") return null;
        return memeAttachmentFile(m, await res.blob());
      } catch (e) {
        return null;
      }
    }

    // src/client/picker/MemeButton.js
    var SMILE_PATH = "M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8zm3.5-9c.83 0 1.5-.67 1.5-1.5S16.33 8 15.5 8 14 8.67 14 9.5s.67 1.5 1.5 1.5zm-7 0c.83 0 1.5-.67 1.5-1.5S9.33 8 8.5 8 7 8.67 7 9.5 7.67 11 8.5 11zm3.5 6.5c2.33 0 4.31-1.46 5.11-3.5H6.89c.8 2.04 2.78 3.5 5.11 3.5z";
    function makeMemeButton(store) {
      return function MemeButton() {
        const snap = react_default.useSyncExternalStore(store.subscribe, store.get);
        const open = !!(snap && snap.open);
        return react_default.createElement("button", {
          type: "button",
          className: open ? "meme-trigger active" : "meme-trigger",
          title: "表情包",
          "aria-label": "表情包",
          "aria-expanded": open ? "true" : "false",
          onClick: (e) => {
            e.preventDefault();
            e.stopPropagation();
            store.toggle();
          }
        }, react_default.createElement(
          "svg",
          { viewBox: "0 0 24 24", width: 20, height: 20, style: { display: "block" } },
          react_default.createElement("path", { d: SMILE_PATH, fill: "currentColor" })
        ));
      };
    }

    // src/client/picker/MemeBoard.js
    var memoize = (Component) => typeof react_default.memo === "function" ? react_default.memo(Component) : Component;
    var SKELETON_CELLS = Array.from({ length: 12 }, (_, i) => i);
    var matteStickerBg = (url) => {
      const img = cssUrl(url);
      return img ? img + ", var(--mm-matte-check)" : "var(--mm-matte-check)";
    };
    var viewportSize = (what) => {
      try {
        const root = document.documentElement;
        const v = what === "w" ? root.clientWidth : root.clientHeight;
        return v || (what === "w" ? window.innerWidth : window.innerHeight) || 0;
      } catch (e) {
        return 0;
      }
    };
    function PickerGridInner({ cells, cellKeys, onPick, onCellEnter, onCellLeave, onCellBlur }) {
      const h = react_default.createElement;
      return h("div", { className: "mp-grid" }, cells.map((m, i) => h("div", {
        key: cellKeys[i],
        className: "mp-cell",
        role: "button",
        tabIndex: 0,
        "aria-label": m.caption || m.file_name || "表情包",
        // 刻意不给 title：避免原生 tooltip 压在悬浮预览之上
        onClick: (e) => onPick(m, e),
        onKeyDown: (e) => {
          if (!e || e.key !== "Enter" && e.key !== " ") return;
          if (typeof e.preventDefault === "function") e.preventDefault();
          onPick(m, e);
        },
        onPointerEnter: (e) => onCellEnter(m, e),
        onPointerLeave: onCellLeave,
        onFocus: (e) => {
          if (typeof onCellEnter === "function") onCellEnter(m, e);
        },
        onBlur: (e) => {
          if (typeof onCellBlur === "function") onCellBlur(e);
        },
        style: { backgroundImage: matteStickerBg(absAppPath(m.url)) }
      })));
    }
    var PickerGrid = memoize(PickerGridInner);
    function HoverPreview({ open, hoverStore, keepRef, placePreviewRef }) {
      const h = react_default.createElement;
      const hover = react_default.useSyncExternalStore(hoverStore.subscribe, hoverStore.get);
      const previewRef = react_default.useRef(null);
      const placePreview = () => {
        const el = previewRef.current;
        const cellRect = liveCellRect(hover);
        if (!hover || !el || !cellRect) {
          keepRef.current = null;
          if (hover && hover.cellEl && hover.cellEl.isConnected === false) hoverStore.set(null);
          return;
        }
        try {
          const vp = { width: viewportSize("w"), height: viewportSize("h") };
          const rect = el.getBoundingClientRect();
          const pos = previewPosition(cellRect, rect, vp);
          const placed = alignPreviewElement(el, pos, 2);
          const fit = previewPosition(cellRect, placed.rect, vp);
          const final = fit.left === pos.left && fit.top === pos.top ? placed : alignPreviewElement(el, fit, 2);
          keepRef.current = [cellRect, final.rect];
        } catch (e) {
          keepRef.current = null;
        }
      };
      placePreviewRef.current = placePreview;
      const useLayout = typeof react_default.useLayoutEffect === "function" ? react_default.useLayoutEffect : react_default.useEffect;
      useLayout(() => {
        placePreview();
        if (!hover) return;
        const onMove = (e) => {
          const t = e.target;
          if (t && t.closest && t.closest(".mp-cell")) return;
          if (!inKeepZone(keepRef.current, e.clientX, e.clientY)) hoverStore.set(null);
        };
        const onLeave = () => hoverStore.set(null);
        document.addEventListener("pointermove", onMove);
        document.addEventListener("pointerleave", onLeave);
        return () => {
          document.removeEventListener("pointermove", onMove);
          document.removeEventListener("pointerleave", onLeave);
        };
      }, [hover]);
      if (!open || !hover) return null;
      return h(
        "div",
        {
          className: "mp-hover",
          ref: previewRef,
          style: {
            left: (hover.cellRect ? hover.cellRect.right + 10 : 0) + "px",
            top: (hover.cellRect ? hover.cellRect.top - 2 : 0) + "px"
          }
        },
        h(
          "div",
          { className: "mp-hover-card" },
          h("div", { className: "mp-hover-img", style: { backgroundImage: matteStickerBg(absAppPath(hover.meme.url)) } }),
          hover.meme.tag ? h("span", { className: "mp-hover-tag" }, tagZh(hover.meme.tag)) : null,
          h("div", { className: "mp-hover-cap" }, hover.meme.caption || hover.meme.file_name),
          hover.meme.caption ? h("div", { className: "mp-hover-file" }, hover.meme.file_name) : null
        )
      );
    }
    function MemeBoardBody(props) {
      const h = react_default.createElement;
      const { store, open, closing } = props;
      const actions = props.inputActions;
      const useLiveInput = typeof props.useInput === "function" ? props.useInput : (() => null);
      const inputState = useLiveInput((s) => s);
      const [data, setData] = react_default.useState(() => getPickerCache() || {
        packs: [],
        memes: [],
        pickerSendOnClick: true,
        pickerAttachImage: false
      });
      const [loaded, setLoaded] = react_default.useState(() => !!getPickerCache());
      const [attachedCount, setAttachedCount] = react_default.useState(0);
      const [q, setQ] = react_default.useState("");
      const [selPacks, setSelPacks] = react_default.useState([]);
      const [selTags, setSelTags] = react_default.useState([]);
      const [showFilters, setShowFilters] = react_default.useState(() => getPickerFiltersOpen());
      const [entering, setEntering] = react_default.useState(false);
      const openRef = react_default.useRef(open);
      openRef.current = open;
      const enteringRef = react_default.useRef(entering);
      enteringRef.current = entering;
      const panelRef = react_default.useRef(null);
      const pickingRef = react_default.useRef(false);
      const keepRef = react_default.useRef(null);
      const placePreviewRef = react_default.useRef(null);
      const hoverStoreRef = react_default.useRef(null);
      if (!hoverStoreRef.current) hoverStoreRef.current = createHoverStore();
      const hoverStore = hoverStoreRef.current;
      const latestRef = react_default.useRef({});
      latestRef.current = { data, actions, inputState, props, store };
      const layoutRef = react_default.useRef(null);
      if (!layoutRef.current) {
        layoutRef.current = createPickerLayoutController({
          getPanel: () => panelRef.current || (typeof document !== "undefined" && typeof document.querySelector === "function" ? document.querySelector(".meme-picker") : null),
          getViewportHeight: () => viewportSize("h"),
          isOpen: () => openRef.current,
          isEntering: () => enteringRef.current,
          setEntering: (v) => {
            enteringRef.current = v;
            setEntering(v);
          },
          onAfterFit: () => {
            if (placePreviewRef.current) placePreviewRef.current();
          }
        });
      }
      const layout = layoutRef.current;
      react_default.useEffect(() => () => {
        layout.dispose();
        hoverStore.set(null);
      }, []);
      react_default.useEffect(() => {
        if (!open) return;
        let alive = true;
        const revision = memeLibraryRevision;
        fetch(absAppPath("/dsh-memes-api?packId=all")).then((r) => r.json()).then((res) => {
          if (!alive || revision !== memeLibraryRevision || !res || !res.ok) return;
          const next = {
            packs: Array.isArray(res.packs) ? res.packs : [],
            memes: Array.isArray(res.memes) ? res.memes : [],
            pickerSendOnClick: res.pickerSendOnClick !== false,
            pickerAttachImage: res.pickerAttachImage === true
          };
          setPickerCache(next);
          if (res.recentCaptionUrls && typeof res.recentCaptionUrls === "object") {
            syncRecentCaptionUrls(res.recentCaptionUrls, (u) => absMemeUrl(u));
          }
          for (const listener of memeIndexListeners) listener(next.memes, res.layoutMode);
          setData(next);
          setLoaded(true);
        }).catch(() => {
        });
        return () => {
          alive = false;
        };
      }, [open]);
      react_default.useEffect(() => {
        if (!open) return;
        const onDown = (e) => {
          const t = e && e.target;
          if (t && t.closest && !t.closest(".meme-picker") && !t.closest(".meme-trigger")) {
            store.set(false);
          }
        };
        document.addEventListener("pointerdown", onDown);
        return () => document.removeEventListener("pointerdown", onDown);
      }, [open]);
      react_default.useEffect(() => {
        if (open) return;
        layout.onClose();
        hoverStore.set(null);
        setAttachedCount(0);
      }, [open]);
      const useLayout = typeof react_default.useLayoutEffect === "function" ? react_default.useLayoutEffect : react_default.useEffect;
      useLayout(() => {
        layout.onLayoutSync(loaded);
      }, [open, loaded, data, q, selPacks, selTags, showFilters]);
      react_default.useEffect(() => {
        if (!open) return;
        const win = typeof window !== "undefined" ? window : null;
        const host = panelRef.current && panelRef.current.parentElement;
        let rafId = 0;
        let lastKey = fitResizeKey(viewportSize("h"), host && host.clientHeight);
        const runFit = () => {
          rafId = 0;
          layout.fitPanel();
          if (placePreviewRef.current) placePreviewRef.current();
        };
        const scheduleFit = () => {
          if (rafId) return;
          if (win && typeof win.requestAnimationFrame === "function") {
            rafId = win.requestAnimationFrame(runFit) || 1;
          } else {
            rafId = setTimeout(runFit, 16) || 1;
          }
        };
        const onResize = () => {
          const key = fitResizeKey(viewportSize("h"), host && host.clientHeight);
          if (key !== lastKey) {
            lastKey = key;
            layout.resetTopLimit();
          }
          scheduleFit();
        };
        if (win && typeof win.addEventListener === "function") win.addEventListener("resize", onResize);
        let ro = null;
        try {
          if (typeof ResizeObserver === "function" && host) {
            ro = new ResizeObserver(onResize);
            ro.observe(host);
          }
        } catch (e) {
          ro = null;
        }
        return () => {
          if (rafId) {
            if (win && typeof win.cancelAnimationFrame === "function") win.cancelAnimationFrame(rafId);
            else clearTimeout(rafId);
          }
          if (win && typeof win.removeEventListener === "function") win.removeEventListener("resize", onResize);
          if (ro) ro.disconnect();
        };
      }, [open]);
      const onPick = react_default.useCallback(async (m) => {
        if (!m || pickingRef.current) return;
        pickingRef.current = true;
        const { data: curData, actions: curActions, inputState: curInput, props: curProps, store: curStore } = latestRef.current;
        const setText = (text) => {
          try {
            if (curActions && curActions.setDraft) curActions.setDraft(text);
          } catch (e) {
          }
        };
        const descOf = (item) => (item.caption || item.keywords || item.tag || "表情包").slice(0, 80);
        const markerOf = (item) => "[表情: " + descOf(item) + "]";
        const draftOf = () => curInput && typeof curInput.draft === "string" ? curInput.draft : "";
        const attachMeme = async (item) => {
          if (!item || curData.pickerAttachImage !== true) return false;
          try {
            if (!curProps.sessionId) return false;
            const conversation = typeof curProps.getConversation === "function" ? curProps.getConversation() : null;
            if (!conversation || typeof conversation.createDrafts !== "function") return false;
            const file = await fetchMemeAttachment(item);
            if (!file) return false;
            return attachMemeDraft(conversation, curProps.sessionId, curActions, file);
          } catch (e) {
            return false;
          }
        };
        const focusEditor = () => {
          try {
            const editor = document.querySelector('[data-composer-card] [contenteditable="true"]');
            if (editor && typeof editor.focus === "function") editor.focus();
          } catch (e) {
          }
        };
        try {
          if (curData.pickerSendOnClick !== false) {
            const cur = draftOf();
            const attached = await attachMeme(m);
            if (!attached) {
              recordRecentCaption(descOf(m), absMemeUrl(m.url, m.path));
              setText(cur.trim() ? cur + "\n" + markerOf(m) : markerOf(m));
            }
            try {
              if (curActions && curActions.submit) curActions.submit();
            } catch (e) {
            }
            curStore.set(false);
          } else {
            const attached = await attachMeme(m);
            if (attached) {
              setAttachedCount((n) => n + 1);
              return;
            }
            const desc = descOf(m);
            const marker = "[表情: " + desc + "]";
            recordRecentCaption(desc, absMemeUrl(m.url, m.path));
            let inserted = false;
            try {
              if (curActions && typeof curActions.captureInsertion === "function" && typeof curActions.insertText === "function") {
                inserted = curActions.insertText(marker, curActions.captureInsertion()) === true;
              }
            } catch (e) {
              inserted = false;
            }
            if (!inserted) {
              const cur = draftOf();
              setText(cur.trim() ? cur + "\n" + marker : marker);
            }
            curStore.set(false);
            focusEditor();
          }
        } finally {
          pickingRef.current = false;
        }
      }, []);
      const onCellEnter = react_default.useCallback((m, e) => {
        try {
          const cellEl = e.currentTarget;
          hoverStore.set({ meme: m, cellEl, cellRect: cellEl.getBoundingClientRect() });
        } catch (err) {
          hoverStore.set(null);
        }
      }, [hoverStore]);
      const onCellLeave = react_default.useCallback((e) => {
        if (!inKeepZone(keepRef.current, e.clientX, e.clientY)) hoverStore.set(null);
      }, [hoverStore]);
      const onCellBlur = react_default.useCallback(() => {
        hoverStore.set(null);
      }, [hoverStore]);
      const toggle = (list, setList, id) => setList(list.includes(id) ? list.filter((x) => x !== id) : list.concat([id]));
      const clearAll = () => {
        setQ("");
        setSelPacks([]);
        setSelTags([]);
      };
      const hasFilter = !!(q.trim() || selPacks.length || selTags.length);
      const selCount = selPacks.length + selTags.length;
      const toggleFilters = () => {
        const next = !showFilters;
        setPickerFiltersOpen(next);
        setShowFilters(next);
      };
      const tagCounts = react_default.useMemo(() => pickerTagCounts(data.memes, selPacks), [data.memes, selPacks]);
      const rows = react_default.useMemo(() => pickerFilter(data.memes, selPacks, selTags, q), [data.memes, selPacks, selTags, q]);
      const cells = react_default.useMemo(() => rows.slice(0, PICKER_MAX_CELLS), [rows]);
      const gridCellKeys = react_default.useMemo(() => uniqueKeys(cells), [cells]);
      const packChips = react_default.useMemo(() => {
        const packCounts = /* @__PURE__ */ new Map();
        for (const row of data.memes) {
          const pid = packOfUrl(row.url);
          if (pid) packCounts.set(pid, (packCounts.get(pid) || 0) + 1);
        }
        return data.packs.map((p) => ({ id: p.id, name: p.name || p.id, count: packCounts.get(p.id) || p.count || 0 })).filter((p) => p.count > 0);
      }, [data.memes, data.packs]);
      return h(
        "div",
        {
          className: "meme-picker" + (closing ? " mp-out" : entering ? " mp-in" : " mp-pre"),
          ref: panelRef,
          "data-meme-picker": "1",
          onClick: (e) => e.stopPropagation(),
          onWheel: () => hoverStore.set(null)
        },
        h(
          "div",
          {
            className: "mp-body",
            onAnimationEnd: (e) => {
              if (e.target !== e.currentTarget) return;
              layout.onAnimationEnd(closing);
            }
          },
          h(
            "div",
            { className: "mp-head" },
            h("input", {
              type: "text",
              className: "mp-search",
              value: q,
              placeholder: "搜索描述 / 关键词…",
              onChange: (e) => setQ(e.target.value),
              onKeyDown: (e) => {
                if (e.key === "Escape") {
                  setQ("");
                  if (e.currentTarget && e.currentTarget.blur) e.currentTarget.blur();
                }
              }
            }),
            hasFilter ? h("button", { type: "button", className: "mp-clear", onClick: clearAll }, "清空") : null,
            h("button", {
              type: "button",
              className: "mp-tag mp-toggle" + (showFilters ? " open" : "") + (selCount ? " on" : ""),
              title: showFilters ? "收起筛选" : "展开筛选(按图库 / 情绪挑图)",
              "aria-expanded": showFilters ? "true" : "false",
              onClick: toggleFilters
            }, "筛选" + (selCount ? " " + selCount : ""), h("span", { className: "caret", "aria-hidden": "true" }, "▼")),
            h("span", {
              className: "mp-count",
              title: attachedCount > 0 ? "已加入输入框,可继续点选;关闭面板后按回车一起发送" : void 0
            }, "共 " + rows.length + " 张" + (attachedCount > 0 ? " · 已加入 " + attachedCount + " 张" : ""))
          ),
          showFilters ? h(
            "div",
            { className: "mp-filters" },
            packChips.length ? h(
              "div",
              { className: "mp-filter-row" },
              h("span", { className: "mp-filter-label" }, "图库"),
              packChips.map((p) => h("button", {
                type: "button",
                key: p.id,
                className: "mp-tag" + (selPacks.includes(p.id) ? " on" : ""),
                title: "点一下只看这个图库;再点取消。都不点 = 全部图库",
                onClick: () => toggle(selPacks, setSelPacks, p.id)
              }, p.name, h("span", { className: "n" }, String(p.count))))
            ) : null,
            tagCounts.length ? h(
              "div",
              { className: "mp-filter-row" },
              h("span", { className: "mp-filter-label" }, "情绪"),
              tagCounts.map((t) => h("button", {
                type: "button",
                key: t.tag,
                className: "mp-tag" + (selTags.includes(t.tag) ? " on" : ""),
                title: "点一下只看这个情绪;再点取消。都不点 = 全部情绪",
                onClick: () => toggle(selTags, setSelTags, t.tag)
              }, tagZh(t.tag), h("span", { className: "n" }, String(t.count))))
            ) : null
          ) : null,
          data.memes.length === 0 ? loaded ? h("div", { className: "mp-empty" }, "还没有可发的表情包") : h(
            "div",
            { className: "mp-loading", role: "status", "aria-label": "加载中…" },
            h(
              "div",
              { className: "mp-skeleton-grid", "aria-hidden": "true" },
              SKELETON_CELLS.map((idx) => h("div", { key: idx, className: "mp-skeleton" }))
            ),
            h("div", { className: "mp-loading-text" }, "加载中…")
          ) : rows.length === 0 ? h("div", { className: "mp-empty" }, "没有匹配的表情包") : h(PickerGrid, {
            cells,
            cellKeys: gridCellKeys,
            onPick,
            onCellEnter,
            onCellLeave,
            onCellBlur
          })
        ),
        h(HoverPreview, { open, hoverStore, keepRef, placePreviewRef })
      );
    }
    function MemeBoardGate(props) {
      const store = props.store;
      const snap = react_default.useSyncExternalStore(store.subscribe, store.get);
      const open = !!(snap && snap.open);
      const closing = !!(snap && snap.closing);
      if (!open && !closing) return null;
      return react_default.createElement(MemeBoardBody, { ...props, open, closing });
    }

    // src/client/panel/hooks/useRemoteJobs.js
    function useRemoteJobs({ apiPost: apiPost2, onJobDone, onNotice, pollIntervalMs = 1200 }) {
      const [remoteJobs, setRemoteJobs] = react_default.useState({});
      const hasRunningJobs = Object.keys(remoteJobs).length > 0;
      const jobsRef = react_default.useRef(remoteJobs);
      jobsRef.current = remoteJobs;
      const inFlightRef = react_default.useRef(null);
      if (!inFlightRef.current) inFlightRef.current = /* @__PURE__ */ new Set();
      const mountedRef = react_default.useRef(true);
      const callbacksRef = react_default.useRef({ apiPost: apiPost2, onJobDone, onNotice });
      callbacksRef.current = { apiPost: apiPost2, onJobDone, onNotice };
      react_default.useEffect(() => {
        mountedRef.current = true;
        return () => {
          mountedRef.current = false;
        };
      }, []);
      const trackJob = (job) => {
        if (!job || !job.id) return;
        setRemoteJobs((cur) => ({ ...cur, [job.id]: job }));
      };
      const pollRemoteJob = async (jobId) => {
        if (!mountedRef.current || inFlightRef.current.has(jobId)) return;
        inFlightRef.current.add(jobId);
        try {
          const res = await callbacksRef.current.apiPost({ op: "remoteJobStatus", jobId });
          if (!mountedRef.current) return;
          if (!res || !res.ok) {
            setRemoteJobs((cur) => {
              if (!(jobId in cur)) return cur;
              const next = { ...cur };
              delete next[jobId];
              return next;
            });
            return;
          }
          if (res.state === "running") {
            setRemoteJobs((cur) => ({ ...cur, [jobId]: res }));
            return;
          }
          setRemoteJobs((cur) => {
            if (!(jobId in cur)) return cur;
            const next = { ...cur };
            delete next[jobId];
            return next;
          });
          if (typeof callbacksRef.current.onNotice === "function") {
            callbacksRef.current.onNotice(res.message || (res.state === "error" ? "下载失败" : "远程图库已就绪"));
          }
          if (res.state !== "error" && typeof callbacksRef.current.onJobDone === "function") {
            await callbacksRef.current.onJobDone(res);
          }
        } catch (e) {
        } finally {
          inFlightRef.current.delete(jobId);
        }
      };
      react_default.useEffect(() => {
        if (!hasRunningJobs) return;
        const timer = setInterval(() => {
          if (!mountedRef.current) return;
          for (const id of Object.keys(jobsRef.current)) {
            pollRemoteJob(id);
          }
        }, pollIntervalMs);
        return () => clearInterval(timer);
      }, [hasRunningJobs, pollIntervalMs]);
      const jobFor = (pid) => Object.values(remoteJobs).find((j) => j.packId === pid && j.state === "running");
      return { remoteJobs, hasRunningJobs, trackJob, pollRemoteJob, jobFor };
    }

    // src/client/panel/pack-cards.js
    function readFileAsBase64(file) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || "").split(",")[1] || "");
        reader.onerror = () => reject(new Error("读取文件失败"));
        reader.readAsDataURL(file);
      });
    }
    async function downloadPackZip(id) {
      const response = await fetch(absAppPath("/dsh-memes-export?packId=" + encodeURIComponent(id)));
      if (!response.ok) throw new Error(await response.text() || "导出失败");
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "dsh-meme-" + id + ".zip";
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 6e4);
    }
    function buildPackCards({ packs, remoteDir, remoteSubs, remoteQuery, jobFor, onTogglePack }) {
      const mkQuery = String(remoteQuery || "").trim().toLowerCase();
      const mkMatch = (hay) => !mkQuery || mkQuery.split(/\s+/).filter(Boolean).every((t) => hay.includes(t));
      const localPackCards = packs.map((p) => {
        const entry = (remoteDir || []).find((e) => e.id === p.id) || null;
        const sub = remoteSubs.find((s) => s.id === p.id) || null;
        const isBundled = p.source === "bundled";
        const isUserPack = p.source === "user";
        const count = p.count || 0;
        const installed = String(sub && sub.version || p.version || "").trim();
        const hasUpdate = !!(entry && entry.version && installed && compareVersions(entry.version, installed) > 0);
        return {
          key: "pack-" + p.id,
          packId: p.id,
          name: p.name || p.id,
          desc: "",
          cover: p.cover || null,
          meta: [
            isBundled ? "内置" : isUserPack ? "导入" : "自定义",
            installed ? "v" + installed.replace(/^v/i, "") : "",
            count ? count + " 张" : "",
            p.size ? fmtBytes(p.size) : "",
            hasUpdate ? "可更新到 v" + String(entry.version).replace(/^v/i, "") : ""
          ].filter(Boolean).join(" · "),
          tags: entry && (entry.keywords || entry.tags) || [],
          entry,
          sub,
          installed: true,
          job: null,
          downloaded: true,
          hasUpdate,
          builtin: isBundled,
          enabled: p.enabled === true,
          onToggle: (next) => onTogglePack(p.id, next),
          pack: p
        };
      });
      const discoverCards = [];
      for (const entry of remoteDir || []) {
        const pid = entry.id || "";
        const sub = remoteSubs.find((s) => s.id === pid) || remoteSubs.find((s) => s.url && s.url === entry.manifestUrl) || remoteSubs.find((s) => s.archiveUrl && s.archiveUrl === entry.archiveUrl) || null;
        const keywords = Array.isArray(entry.keywords) ? entry.keywords : Array.isArray(entry.tags) ? entry.tags : [];
        const author = entry.author || entry.maintainer || "";
        const hay = ((entry.name || "") + " " + author + " " + (entry.description || "") + " " + keywords.join(" ") + " " + pid).toLowerCase();
        if (!mkMatch(hay)) continue;
        const local = pid ? packs.find((p) => p.id === pid) : null;
        const downloaded = !!(pid && local);
        discoverCards.push({
          key: "dir-" + (pid || entry.manifestUrl || entry.archiveUrl),
          packId: pid,
          name: entry.name || pid,
          desc: entry.description || "",
          cover: downloaded && local.cover ? local.cover : entry.preview || (entry.previews || [])[0] || null,
          meta: [
            author,
            entry.version ? "v" + String(entry.version).replace(/^v/i, "") : "",
            entry.count ? entry.count + " 张" : "",
            entry.downloads ? "↓ " + fmtCount(entry.downloads) : ""
          ].filter(Boolean).join(" · "),
          tags: keywords,
          entry,
          sub,
          installed: !!sub || downloaded,
          job: jobFor(pid),
          downloaded,
          downloads: Number(entry.downloads) || 0
        });
      }
      discoverCards.sort((a, b) => (b.downloads || 0) - (a.downloads || 0));
      const libraryCards = [];
      for (const c of localPackCards) {
        const hay = ((c.name || "") + " " + c.packId + " " + (c.tags || []).join(" ") + " " + c.meta).toLowerCase();
        if (mkMatch(hay)) libraryCards.push(c);
      }
      const seen = new Set(libraryCards.map((c) => c.packId));
      for (const s of remoteSubs) {
        if (seen.has(s.id)) continue;
        const hay = ((s.name || "") + " " + s.id + " " + (s.url || s.archiveUrl || "")).toLowerCase();
        if (!mkMatch(hay)) continue;
        libraryCards.push({
          key: "sub-" + s.id,
          packId: s.id,
          name: s.name || s.id,
          desc: s.url || s.archiveUrl,
          cover: null,
          meta: ["未下载", s.version, s.total ? s.total + " 张" : ""].filter(Boolean).join(" · "),
          tags: [],
          entry: null,
          sub: s,
          installed: true,
          job: jobFor(s.id),
          downloaded: false
        });
      }
      return { mkQuery, discoverCards, libraryCards };
    }

    // src/client/panel/hooks/useUploadMeme.js
    function useUploadMeme({ apiPost: apiPost2, applyRoot, load, q, tagFilter, setNotice }) {
      const [uploadOpen, setUploadOpen] = react_default.useState(false);
      const [upTag, setUpTag] = react_default.useState("");
      const [upNewTag, setUpNewTag] = react_default.useState("");
      const [upCaption, setUpCaption] = react_default.useState("");
      const [upKeywords, setUpKeywords] = react_default.useState("");
      const [upFile, setUpFile] = react_default.useState(null);
      const [upData64, setUpData64] = react_default.useState("");
      const [upPreview, setUpPreview] = react_default.useState("");
      const [uploading, setUploading] = react_default.useState(false);
      const [recognizing, setRecognizing] = react_default.useState(false);
      const fileRef = react_default.useRef(null);
      const upPreviewRef = react_default.useRef("");
      const upData64Ref = react_default.useRef("");
      const upReadPromiseRef = react_default.useRef(null);
      const upPickSeqRef = react_default.useRef(0);
      const revokeUpPreview = () => {
        const prev = upPreviewRef.current;
        upPreviewRef.current = "";
        if (prev && typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
          try {
            URL.revokeObjectURL(prev);
          } catch (e) {
          }
        }
      };
      react_default.useEffect(() => () => revokeUpPreview(), []);
      const closeUploadModal = () => {
        revokeUpPreview();
        upData64Ref.current = "";
        upReadPromiseRef.current = null;
        setUploadOpen(false);
        setUpFile(null);
        setUpData64("");
        setUpPreview("");
        setUpTag("");
        setUpNewTag("");
        setUpCaption("");
        setUpKeywords("");
      };
      const acceptFile = (file) => {
        if (!file) return;
        if (!/\.(jpg|jpeg|png|gif|webp)$/i.test(file.name)) {
          setNotice("仅支持 jpg/png/gif/webp");
          return;
        }
        revokeUpPreview();
        const objUrl = URL.createObjectURL(file);
        upPreviewRef.current = objUrl;
        upData64Ref.current = "";
        setUpFile(file);
        setUpPreview(objUrl);
        setUpData64("");
        setUpTag("");
        setUpCaption("");
        setUpKeywords("");
        const seq = ++upPickSeqRef.current;
        const pending = readFileAsBase64(file).then((b64) => {
          if (upPickSeqRef.current === seq) {
            upData64Ref.current = b64;
            setUpData64(b64);
          }
          return b64;
        });
        upReadPromiseRef.current = pending;
        pending.catch(() => {
        });
      };
      const onPickFile = (ev) => {
        const file = ev && ev.target && ev.target.files && ev.target.files[0];
        if (ev && ev.target) ev.target.value = "";
        acceptFile(file);
      };
      const onDropFile = (fileOrEvent) => {
        const file = fileOrEvent && fileOrEvent.dataTransfer && fileOrEvent.dataTransfer.files ? fileOrEvent.dataTransfer.files[0] : fileOrEvent;
        acceptFile(file);
      };
      const onRecognize = async () => {
        if (!upFile) {
          setNotice("先选择图片");
          return;
        }
        const b64 = upData64 || upData64Ref.current;
        if (!b64) {
          setNotice("图片还没读好,稍等片刻再试");
          return;
        }
        setRecognizing(true);
        try {
          const res = await apiPost2({ op: "recognize", fileName: upFile.name, dataBase64: b64 });
          if (res && res.ok) {
            setUpTag(res.tag || "");
            setUpCaption(res.caption || "");
            setUpKeywords(res.keywords || "");
            setNotice("AI 已识别: [" + (res.tag || "?") + "] " + (res.caption || ""));
          } else {
            setNotice("AI 识别失败: " + (res && res.error || "未知错误"));
          }
        } catch (error) {
          setNotice("AI 识别失败: " + (error && error.message ? error.message : String(error)));
        }
        setRecognizing(false);
      };
      const onConfirmUpload = async () => {
        const file = upFile;
        if (!file) {
          setNotice("先选择图片文件");
          return;
        }
        const tag = upTag === "__new__" ? String(upNewTag || "").trim().toLowerCase() : String(upTag || "").trim();
        if (!tag) {
          setNotice("先选择或填写分类");
          return;
        }
        if (!/^[a-z0-9_-]+$/.test(tag)) {
          setNotice("分类只能是小写字母/数字/-/_");
          return;
        }
        setUploading(true);
        try {
          let data = upData64 || upData64Ref.current;
          if (!data) {
            data = upReadPromiseRef.current ? await upReadPromiseRef.current : await readFileAsBase64(file);
          }
          const res = await apiPost2({
            op: "upload",
            tag,
            caption: String(upCaption || "").trim(),
            keywords: String(upKeywords || "").trim(),
            fileName: file.name,
            dataBase64: data
          });
          const message = res && res.ok && res.meme ? "已上传: " + res.meme.path + (res.message ? "(" + res.message + ")" : "") : "上传失败: " + (res && res.error || "");
          if (res && res.ok) {
            if (Array.isArray(res.packs)) applyRoot(res);
            closeUploadModal();
            await load(q, tagFilter);
          }
          setNotice(message);
        } catch (error) {
          setNotice(error && error.message === "读取文件失败" ? "读取文件失败" : "上传失败: " + (error && error.message ? error.message : String(error)));
        } finally {
          setUploading(false);
        }
      };
      return {
        uploadOpen,
        setUploadOpen,
        closeUploadModal,
        upTag,
        setUpTag,
        upNewTag,
        setUpNewTag,
        upCaption,
        setUpCaption,
        upKeywords,
        setUpKeywords,
        upFile,
        upPreview,
        uploading,
        recognizing,
        fileRef,
        onPickFile,
        onDropFile,
        onRecognize,
        onConfirmUpload
      };
    }

    // src/shared/mirrors.js
    var REMOTE_DIR_PRESET_LABELS = {
      auto: "自动(内置多镜像)",
      official: "官方源(GitHub 直连)",
      mirror: "镜像源(国内加速)"
    };
    var GITHUB_MIRROR_PREFIXES = [
      "https://ghfast.top/",
      "https://gh-proxy.com/",
      "https://ghproxy.net/"
    ];
    var RAW_GH_RE = /^https:\/\/raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\/([^/]+)\/(.+)$/;
    function imageCandidates(u, mapPath) {
      const raw = String(u || "");
      const m = RAW_GH_RE.exec(raw);
      if (!m) {
        if (!raw) return [];
        return [typeof mapPath === "function" ? mapPath(raw) : raw];
      }
      const gh = m[1] + "/" + m[2] + "@" + m[3] + "/" + m[4];
      return [.../* @__PURE__ */ new Set([
        "https://cdn.jsdmirror.com/gh/" + gh,
        ...GITHUB_MIRROR_PREFIXES.map((prefix) => prefix + raw),
        raw,
        "https://cdn.jsdelivr.net/gh/" + gh,
        "https://fastly.jsdelivr.net/gh/" + gh
      ])];
    }
    function imageUrl(u, mapPath) {
      return imageCandidates(u, mapPath)[0] || "";
    }
    function imageProvider(u) {
      const s = String(u || "");
      if (s.indexOf("https://cdn.jsdmirror.com/") === 0) return "jsdmirror";
      if (s.indexOf("https://ghfast.top/") === 0) return "ghfast";
      if (s.indexOf("https://gh-proxy.com/") === 0) return "gh-proxy";
      if (s.indexOf("https://ghproxy.net/") === 0) return "ghproxy";
      if (s.indexOf("https://fastly.jsdelivr.net/") === 0 || s.indexOf("https://cdn.jsdelivr.net/") === 0) return "jsdelivr";
      if (s.indexOf("https://raw.githubusercontent.com/") === 0) return "raw";
      return "";
    }

    // src/client/panel/hooks/useSettingAction.js
    function useSettingAction({ apiPost: apiPost2, applyRoot, setRootNotice }) {
      return async function runSettingAction({
        payload,
        optimistic,
        rollback,
        onSuccess,
        fallbackMessage,
        errorPrefix = "保存失败: ",
        requirePacksForApplyRoot = false
      }) {
        if (typeof optimistic === "function") optimistic();
        try {
          const res = await apiPost2(payload);
          if (res && res.ok) {
            if (!requirePacksForApplyRoot || Array.isArray(res.packs)) applyRoot(res);
            if (typeof onSuccess === "function") onSuccess(res);
            const msg = res.message || (typeof fallbackMessage === "function" ? fallbackMessage(res) : fallbackMessage);
            if (msg !== void 0) setRootNotice(msg);
            return true;
          }
          if (typeof rollback === "function") rollback();
          setRootNotice(errorPrefix + (res && res.error || ""));
          return false;
        } catch (e) {
          if (typeof rollback === "function") rollback();
          const detail = e && e.message ? e.message : String(e);
          const trimmedPrefix = errorPrefix.endsWith(": ") && !detail ? errorPrefix.slice(0, -2) : errorPrefix;
          setRootNotice(trimmedPrefix + detail);
          return false;
        }
      };
    }

    // src/client/panel/hooks/usePanelSettings.js
    var DIR_MODE_LABELS = { ...REMOTE_DIR_PRESET_LABELS, custom: "自定义地址" };
    var dirModeOf = (setting) => {
      const value = String(setting || "").trim();
      if (!value || value.toLowerCase() === "auto") return "auto";
      return value === "official" || value === "mirror" ? value : "custom";
    };
    function usePanelSettings({ apiGet: apiGet2, apiPost: apiPost2, applyRoot, setRootNotice }) {
      const [packsDirInput, setPacksDirInput] = react_default.useState("");
      const [companionPrompt, setCompanionPrompt] = react_default.useState("");
      const [defaultPrompt, setDefaultPrompt] = react_default.useState("");
      const [promptOpen, setPromptOpen] = react_default.useState(false);
      const [promptDraft, setPromptDraft] = react_default.useState("");
      const [agentsOpen, setAgentsOpen] = react_default.useState(false);
      const [agentsDraft, setAgentsDraft] = react_default.useState("");
      const [agentsSaving, setAgentsSaving] = react_default.useState(false);
      const [remoteDir, setRemoteDir] = react_default.useState(null);
      const [remoteDirSource, setRemoteDirSource] = react_default.useState("");
      const [remoteDirCached, setRemoteDirCached] = react_default.useState(false);
      const [remoteDirError, setRemoteDirError] = react_default.useState("");
      const [remoteDirUrlSetting, setRemoteDirUrlSetting] = react_default.useState("");
      const [dirDraft, setDirDraft] = react_default.useState("");
      const dirDraftTouched = react_default.useRef(false);
      const [dirMode, setDirMode] = react_default.useState("auto");
      const [remoteDirLoading, setRemoteDirLoading] = react_default.useState(true);
      const [promptOn, setPromptOn] = react_default.useState(true);
      const [sendMode, setSendMode] = react_default.useState("auto");
      const [qqSendResize, setQqSendResize] = react_default.useState(false);
      const [qqSendEdge, setQqSendEdge] = react_default.useState(QQ_SEND_DEFAULT_EDGE);
      const [qqSendResizeSupported, setQqSendResizeSupported] = react_default.useState(true);
      const [sendGear, setSendGear] = react_default.useState("auto");
      const [pickerSendOnClick, setPickerSendOnClick] = react_default.useState(true);
      const [pickerAttachImage, setPickerAttachImage] = react_default.useState(false);
      const [layoutMode, setLayoutMode] = react_default.useState("inline");
      const [allowLan, setAllowLan] = react_default.useState(false);
      const [recognizeProvider, setRecognizeProvider] = react_default.useState("");
      const [recognizeModel, setRecognizeModel] = react_default.useState("");
      const recognizeSavedRef = react_default.useRef({ provider: "", model: "" });
      const [recognizeProviders, setRecognizeProviders] = react_default.useState([]);
      const [recognizeDefault, setRecognizeDefault] = react_default.useState(null);
      const applySettingsFromRoot = (res) => {
        setPromptOn(res.promptEnabled !== false);
        setSendMode(res.sendMode === "text" || res.sendMode === "image" ? res.sendMode : "auto");
        setQqSendResize(res.qqSendResize === true);
        setQqSendEdge(QQ_SEND_EDGES.includes(Number(res.qqSendEdge)) ? Number(res.qqSendEdge) : QQ_SEND_DEFAULT_EDGE);
        if (res.qqSendResizeSupported === false) setQqSendResizeSupported(false);
        else if (res.qqSendResizeSupported === true) setQqSendResizeSupported(true);
        setSendGear(res.sendGear === "off" || res.sendGear === "active" || res.sendGear === "always" ? res.sendGear : "auto");
        setPickerSendOnClick(res.pickerSendOnClick !== false);
        setPickerAttachImage(res.pickerAttachImage === true);
        setLayoutMode(res.layoutMode === "stacked" ? "stacked" : "inline");
        setMemeLayoutMode(res.layoutMode);
        setAllowLan(res.allowLanAccess === true);
        setRecognizeProvider(String(res.recognizeProvider || ""));
        setRecognizeModel(String(res.recognizeModel || ""));
        recognizeSavedRef.current = {
          provider: String(res.recognizeProvider || ""),
          model: String(res.recognizeModel || "")
        };
        setPacksDirInput(res.packsDir || "");
        setCompanionPrompt(res.companionPrompt || "");
        setDefaultPrompt(res.defaultCompanionPrompt || "");
        setRemoteDirUrlSetting(String(res.remoteDirUrlSetting || ""));
        if (!dirDraftTouched.current) {
          setDirDraft(String(res.remoteDirUrlSetting || ""));
          setDirMode(dirModeOf(res.remoteDirUrlSetting));
        }
      };
      const runSettingAction = useSettingAction({ apiPost: apiPost2, applyRoot, setRootNotice });
      const loadRemoteDir = async () => {
        setRemoteDirLoading(true);
        try {
          const res = await apiGet2({ remoteDir: 1 });
          if (!res || !res.ok) {
            setRemoteDir(null);
            setRemoteDirSource("");
            setRemoteDirCached(false);
            setRemoteDirError(String(res && res.error || ""));
            return;
          }
          setRemoteDir(Array.isArray(res.remoteDir) ? res.remoteDir : null);
          setRemoteDirSource(res.remoteDirSource || "");
          setRemoteDirCached(res.remoteDirCached === true);
          setRemoteDirError(typeof res.remoteDirError === "string" ? res.remoteDirError : "");
          if (typeof res.remoteDirUrlSetting === "string" && !dirDraftTouched.current) {
            setRemoteDirUrlSetting(res.remoteDirUrlSetting);
            setDirDraft(res.remoteDirUrlSetting);
            setDirMode(dirModeOf(res.remoteDirUrlSetting));
          }
        } catch (e) {
          setRemoteDir(null);
          setRemoteDirError(e && e.message ? e.message : String(e));
        } finally {
          setRemoteDirLoading(false);
        }
      };
      react_default.useEffect(() => {
        apiPost2({ op: "getRecognizeCatalog" }).then((res) => {
          if (!res || !res.ok) return;
          setRecognizeProviders(Array.isArray(res.providers) ? res.providers : []);
          setRecognizeDefault(res.defaultSelection && res.defaultSelection.provider ? res.defaultSelection : null);
        }).catch(() => {
        });
      }, []);
      react_default.useEffect(() => {
        loadRemoteDir();
      }, []);
      const saveRemoteDirUrl = async (value) => {
        const next = String(value == null ? "" : value).trim();
        try {
          const res = await apiPost2({ op: "setRemoteDirUrl", remoteDirUrl: next });
          if (!res || !res.ok) {
            setRootNotice("保存失败: " + (res && res.error || ""));
            setDirMode(dirModeOf(remoteDirUrlSetting));
            return;
          }
          if (Array.isArray(res.packs)) applyRoot(res);
          dirDraftTouched.current = false;
          setDirDraft(next);
          setRemoteDirUrlSetting(next);
          setDirMode(dirModeOf(next));
          setRootNotice(res.message || "已保存图库目录源");
          loadRemoteDir();
        } catch (e) {
          setRootNotice("保存失败: " + (e && e.message ? e.message : String(e)));
          setDirMode(dirModeOf(remoteDirUrlSetting));
        }
      };
      const onPickDirMode = (mode) => {
        setDirMode(mode);
        if (mode === "custom") {
          dirDraftTouched.current = true;
          setDirDraft(remoteDirUrlSetting || "");
          return;
        }
        saveRemoteDirUrl(mode === "auto" ? "" : mode);
      };
      const dirSourceStatus = (() => {
        if (remoteDirSource) {
          let host = remoteDirSource;
          try {
            host = new URL(remoteDirSource).host;
          } catch (e) {
          }
          return "当前源:" + host;
        }
        if (remoteDirCached) return "当前使用本地缓存";
        return "当前:" + (DIR_MODE_LABELS[dirMode] || dirMode);
      })();
      const onTogglePrompt = (next) => {
        const prev = promptOn;
        return runSettingAction({
          payload: { op: "setPromptEnabled", enabled: next },
          optimistic: () => setPromptOn(next),
          rollback: () => setPromptOn(prev),
          onSuccess: () => setPromptOn(next),
          fallbackMessage: next ? "已开启陪伴提示词" : "已关闭陪伴提示词",
          errorPrefix: "操作失败: "
        });
      };
      const onPickSendMode = (mode) => {
        const prev = sendMode;
        return runSettingAction({
          payload: { op: "setSendMode", sendMode: mode },
          optimistic: () => setSendMode(mode),
          rollback: () => setSendMode(prev),
          requirePacksForApplyRoot: true,
          fallbackMessage: "已更新发送方式,下一条消息生效"
        });
      };
      const onToggleQqSendResize = (next) => {
        const prev = qqSendResize;
        return runSettingAction({
          payload: { op: "setQqSendResize", enabled: next, edge: qqSendEdge },
          optimistic: () => setQqSendResize(next),
          rollback: () => setQqSendResize(prev),
          fallbackMessage: "已更新 QQ 发图尺寸"
        });
      };
      const onPickQqSendEdge = (edge) => {
        const prev = qqSendEdge;
        return runSettingAction({
          payload: { op: "setQqSendResize", enabled: qqSendResize, edge },
          optimistic: () => setQqSendEdge(edge),
          rollback: () => setQqSendEdge(prev),
          fallbackMessage: "已更新 QQ 发图尺寸"
        });
      };
      const onSaveRecognizeModel = (provider, model) => {
        const prev = recognizeSavedRef.current;
        return runSettingAction({
          payload: { op: "setRecognizeModel", provider, model },
          optimistic: () => {
            setRecognizeProvider(provider);
            setRecognizeModel(model);
          },
          rollback: () => {
            setRecognizeProvider(prev.provider);
            setRecognizeModel(prev.model);
          },
          fallbackMessage: "已更新识图模型"
        });
      };
      const onPickRecognizeProvider = (provider) => {
        setRecognizeProvider(provider);
        if (!provider) {
          setRecognizeModel("");
          return;
        }
        const group = recognizeProviders.find((p) => p.id === provider);
        const ids = group ? group.models.map((m) => m.id) : [];
        if (recognizeModel && !ids.includes(recognizeModel)) setRecognizeModel("");
      };
      const onPickSendGear = (gear) => {
        const prev = sendGear;
        return runSettingAction({
          payload: { op: "setSendGear", gear },
          optimistic: () => setSendGear(gear),
          rollback: () => setSendGear(prev),
          fallbackMessage: "已更新主动发图档位"
        });
      };
      const onTogglePickerSend = (next) => {
        const prev = pickerSendOnClick;
        return runSettingAction({
          payload: { op: "setPickerSendOnClick", enabled: next },
          optimistic: () => setPickerSendOnClick(next),
          rollback: () => setPickerSendOnClick(prev),
          fallbackMessage: next ? "已开启点图直接发送" : "已关闭点图直接发送"
        });
      };
      const onTogglePickerAttach = (next) => {
        const prev = pickerAttachImage;
        return runSettingAction({
          payload: { op: "setPickerAttachImage", enabled: next },
          optimistic: () => setPickerAttachImage(next),
          rollback: () => setPickerAttachImage(prev),
          fallbackMessage: next ? "已开启点图附图" : "已关闭点图附图"
        });
      };
      const onPickLayoutMode = (mode) => {
        const prev = layoutMode;
        return runSettingAction({
          payload: { op: "setLayoutMode", layoutMode: mode },
          optimistic: () => setLayoutMode(mode),
          rollback: () => setLayoutMode(prev),
          requirePacksForApplyRoot: true,
          fallbackMessage: "已更新表情排布"
        });
      };
      const onToggleAllowLan = (next) => {
        const prev = allowLan;
        return runSettingAction({
          payload: { op: "setAllowLanAccess", enabled: next },
          optimistic: () => setAllowLan(next),
          rollback: () => setAllowLan(prev),
          onSuccess: () => setAllowLan(next),
          fallbackMessage: next ? "已允许局域网访问图库" : "已关闭局域网访问图库",
          errorPrefix: "操作失败: "
        });
      };
      const onSaveCompanionPrompt = async () => {
        try {
          const res = await apiPost2({ op: "setCompanionPrompt", text: promptDraft });
          if (res && res.ok) {
            applyRoot(res);
            setPromptOpen(false);
            setRootNotice(res.message || "已保存");
          } else {
            setRootNotice("保存失败: " + (res && res.error || ""));
          }
        } catch (e) {
          setRootNotice("保存失败");
        }
      };
      const openAgentsMd = async () => {
        try {
          const res = await apiPost2({ op: "getAgentsMd" });
          if (!res || !res.ok) {
            setRootNotice("读取失败: " + (res && res.error || ""));
            return;
          }
          setAgentsDraft(res.content || "");
          setAgentsOpen(true);
        } catch (e) {
          setRootNotice("读取失败: " + (e && e.message ? e.message : String(e)));
        }
      };
      const onSaveAgentsMd = async () => {
        if (agentsSaving) return;
        setAgentsSaving(true);
        try {
          const res = await apiPost2({ op: "setAgentsMd", content: agentsDraft });
          if (res && res.ok) {
            setAgentsOpen(false);
            setRootNotice(res.message || "AGENTS.md 已保存");
          } else {
            setRootNotice("保存失败: " + (res && res.error || ""));
          }
        } catch (e) {
          setRootNotice("保存失败: " + (e && e.message ? e.message : String(e)));
        } finally {
          setAgentsSaving(false);
        }
      };
      const onSavePacksDir = async (dirArg) => {
        const dir = String(dirArg !== void 0 ? dirArg : packsDirInput || "").trim();
        if (!dir) {
          setRootNotice("扫描目录不能为空");
          return;
        }
        try {
          const res = await apiPost2({ op: "setPacksDir", packsDir: dir });
          if (res && res.ok) {
            applyRoot(res);
            setRootNotice("已更新扫描目录");
          } else {
            setRootNotice("保存失败: " + (res && res.error || ""));
          }
        } catch (e) {
          setRootNotice("保存失败");
        }
      };
      return {
        applySettingsFromRoot,
        remoteDir,
        remoteDirLoading,
        remoteDirCached,
        remoteDirError,
        loadRemoteDir,
        settingsTabProps: {
          dirMode,
          dirDraft,
          setDirDraft,
          dirDraftTouched,
          dirSourceStatus,
          onPickDirMode,
          onSaveRemoteDirUrl: saveRemoteDirUrl,
          packsDirInput,
          setPacksDirInput,
          onSavePacksDir,
          sendMode,
          onPickSendMode,
          qqSendResize,
          qqSendEdge,
          qqSendResizeSupported,
          onToggleQqSendResize,
          onPickQqSendEdge,
          recognizeProvider,
          recognizeModel,
          setRecognizeModel,
          recognizeProviders,
          recognizeDefault,
          onPickRecognizeProvider,
          onSaveRecognizeModel,
          sendGear,
          onPickSendGear,
          pickerSendOnClick,
          pickerAttachImage,
          onTogglePickerSend,
          onTogglePickerAttach,
          layoutMode,
          onPickLayoutMode,
          allowLan,
          onToggleAllowLan,
          promptOn,
          companionPrompt,
          defaultPrompt,
          promptOpen,
          setPromptOpen,
          promptDraft,
          setPromptDraft,
          onTogglePrompt,
          onSaveCompanionPrompt,
          setRootNotice,
          agentsOpen,
          setAgentsOpen,
          agentsDraft,
          setAgentsDraft,
          agentsSaving,
          onOpenAgentsMd: openAgentsMd,
          onSaveAgentsMd
        },
        packsDirInput,
        onSavePacksDir
      };
    }

    // src/client/panel/components/Modal.js
    function Modal({ title, onClose, closeDisabled = false, showCloseButton = false, style, children }) {
      const h = react_default.createElement;
      const onCloseRef = react_default.useRef(onClose);
      onCloseRef.current = onClose;
      react_default.useEffect(() => {
        if (closeDisabled) return;
        if (typeof document === "undefined" || typeof document.addEventListener !== "function") return;
        const onKeyDown = (e) => {
          if (!e || e.key !== "Escape") return;
          if (typeof e.preventDefault === "function") e.preventDefault();
          if (typeof e.stopPropagation === "function") e.stopPropagation();
          if (typeof onCloseRef.current === "function") onCloseRef.current();
        };
        document.addEventListener("keydown", onKeyDown);
        return () => {
          if (typeof document.removeEventListener === "function") {
            document.removeEventListener("keydown", onKeyDown);
          }
        };
      }, [closeDisabled]);
      const handleMaskClick = () => {
        if (!closeDisabled && typeof onClose === "function") onClose();
      };
      return h(
        "div",
        { className: "meme-modal-mask", onClick: handleMaskClick },
        h(
          "div",
          {
            className: "meme-modal",
            role: "dialog",
            "aria-modal": "true",
            "aria-label": title || void 0,
            style,
            onClick: (e) => e.stopPropagation()
          },
          showCloseButton ? h(
            "div",
            { className: "meme-modal-head" },
            h("h3", null, title),
            h("button", {
              type: "button",
              className: "meme-x",
              title: "关闭",
              "aria-label": "关闭",
              disabled: closeDisabled,
              onClick: () => {
                if (typeof onClose === "function") onClose();
              }
            }, "×")
          ) : title ? h("h3", null, title) : null,
          children
        )
      );
    }

    // src/client/panel/components/ConfirmDialog.js
    function ConfirmDialog({ confirmBox, onClose }) {
      if (!confirmBox) return null;
      const h = react_default.createElement;
      return h(Modal, {
        title: confirmBox.title,
        onClose,
        children: [
          ...(confirmBox.lines || []).map((line, i) => h("p", { key: i }, line)),
          h(
            "div",
            { key: "acts", className: "modal-acts" },
            h("button", { onClick: onClose }, "取消"),
            h("button", {
              className: "btn-primary",
              onClick: () => {
                const run = confirmBox.onConfirm;
                onClose();
                if (run) run();
              }
            }, confirmBox.confirmLabel || "确认")
          )
        ]
      });
    }

    // src/client/panel/components/DirBrowserModal.js
    function DirBrowserModal({ open, browseList, browseErr, onBrowseTo, onSelect, onClose }) {
      if (!open || !browseList) return null;
      const h = react_default.createElement;
      return h(Modal, {
        title: "选择表情包目录",
        style: { width: 420 },
        onClose,
        children: [
          h("div", { key: "path", className: "total", style: { wordBreak: "break-all" } }, browseList.path),
          h(
            "div",
            { key: "crumbs", className: "row", style: { flexWrap: "wrap", gap: 4 } },
            h("button", {
              onClick: () => {
                if (browseList.parent) onBrowseTo(browseList.parent);
              },
              disabled: !browseList.parent,
              style: { padding: "3px 8px", fontSize: 12 }
            }, "⬆ 上一级"),
            (browseList.breadcrumbs || []).map((c, i) => h(
              "button",
              { key: c.path, onClick: () => onBrowseTo(c.path), style: { padding: "3px 8px", fontSize: 12 } },
              (i === 0 ? "🏠 " : "") + c.name
            ))
          ),
          h(
            "div",
            {
              key: "entries",
              className: "mm-dir-list"
            },
            (browseList.entries || []).length === 0 ? h("div", { className: "empty" }, "(空目录)") : (browseList.entries || []).map((e) => h(
              "button",
              { key: e.path, onClick: () => onBrowseTo(e.path) },
              "📁 " + e.name
            ))
          ),
          browseErr ? h("div", { key: "err", className: "notice" }, browseErr) : null,
          h(
            "div",
            { key: "acts", className: "modal-acts" },
            h("button", { onClick: onClose }, "取消"),
            h("button", {
              className: "btn-primary",
              onClick: () => {
                onSelect(browseList.path);
                onClose();
              }
            }, "使用此目录")
          )
        ]
      });
    }

    // src/client/panel/components/RemoteImage.js
    var imageCandidates2 = (u) => imageCandidates(u, absAppPath);
    var imageUrl2 = (u) => imageUrl(u, absAppPath);
    var remoteImageOk = /* @__PURE__ */ new Map();
    var remoteImageBad = /* @__PURE__ */ new Set();
    var REMOTE_IMAGE_TIMEOUT = 6e3;
    function MemeRemoteImage(props) {
      const src = props && props.src || "";
      const candidates = imageCandidates2(src);
      const initial = remoteImageOk.get(src) || candidates[0] || "";
      const [current, setCurrent] = react_default.useState(initial);
      react_default.useEffect(() => {
        setCurrent(remoteImageOk.get(src) || candidates[0] || "");
        if (candidates.length < 2 || typeof Image === "undefined") return void 0;
        let alive = true;
        let timer = 0;
        let probe = null;
        const stop = () => {
          alive = false;
          if (timer) {
            clearTimeout(timer);
            timer = 0;
          }
          if (probe) {
            probe.onload = null;
            probe.onerror = null;
            probe = null;
          }
        };
        const queue = candidates.filter((u) => !remoteImageBad.has(imageProvider(u)));
        if (queue.length === 0) return stop;
        let i = 0;
        const tryNext = () => {
          if (timer) {
            clearTimeout(timer);
            timer = 0;
          }
          if (!alive || i >= queue.length) return;
          const url = queue[i++];
          probe = new Image();
          probe.onload = () => {
            if (!alive) return;
            remoteImageOk.set(src, url);
            setCurrent(url);
            stop();
          };
          probe.onerror = () => {
            if (!alive) return;
            const prov = imageProvider(url);
            if (prov) remoteImageBad.add(prov);
            tryNext();
          };
          timer = setTimeout(() => {
            timer = 0;
            if (!alive) return;
            const prov = imageProvider(url);
            if (prov) remoteImageBad.add(prov);
            tryNext();
          }, REMOTE_IMAGE_TIMEOUT);
          probe.src = url;
        };
        tryNext();
        return stop;
      }, [src]);
      return react_default.createElement("div", {
        className: props && props.className || "",
        style: Object.assign({}, props && props.style || null, current ? { backgroundImage: cssUrl(current) } : null)
      });
    }

    // src/client/panel/components/PackModals.js
    function issueFormUrl(version) {
      const ua = typeof navigator !== "undefined" && navigator.userAgent || "";
      const env = ua ? (/Windows/i.test(ua) ? "Windows" : /Mac/i.test(ua) ? "macOS" : /Linux/i.test(ua) ? "Linux" : "") + (/(Electron\/[\d.]+)/.exec(ua) ? " · " + /(Electron\/[\d.]+)/.exec(ua)[1] : "") : "";
      const qs = new URLSearchParams({ template: "feedback.yml" });
      if (version) qs.set("version", String(version));
      if (env) qs.set("env", env);
      return "https://github.com/yyh-001/dsh-meme/issues/new?" + qs.toString();
    }
    function PackDialogModal({
      packDialog,
      packDraft,
      setPackDraft,
      packTouched,
      setPackTouched,
      packSaving,
      packDraftOk,
      packBad,
      rootNotice,
      onClose,
      onSavePack,
      onSubmitPack
    }) {
      if (!packDialog) return null;
      const h = react_default.createElement;
      const onEnter = (e) => {
        if (e.key === "Enter" && packDraftOk && !packSaving) onSavePack();
      };
      return h(Modal, {
        title: packDialog === "create" ? "新建图包库" : "投稿到市场",
        showCloseButton: true,
        closeDisabled: packSaving,
        style: { width: packDialog === "create" ? 400 : 440 },
        onClose,
        children: [
          rootNotice ? h("div", { key: "notice", className: "notice", role: "status" }, rootNotice) : null,
          packDialog === "create" ? h(
            react_default.Fragment,
            { key: "body" },
            h(
              "div",
              { className: "field" + (packBad("name") ? " bad" : "") },
              h("label", null, "图库名称"),
              h("input", {
                type: "text",
                value: packDraft.name,
                maxLength: 60,
                autoFocus: true,
                placeholder: "如：大肥鱼、官方表情包1号",
                disabled: packSaving,
                onChange: (e) => {
                  setPackTouched({ ...packTouched, name: true });
                  setPackDraft({ ...packDraft, name: e.target.value });
                },
                onKeyDown: onEnter
              }),
              packBad("name") ? h("div", { className: "hint" }, "起个名字——图库列表和模型都用它认这套图") : null
            ),
            h(
              "div",
              { className: "field" + (packBad("id") ? " bad" : "") },
              h("label", null, "图库 ID"),
              h("input", {
                type: "text",
                value: packDraft.id,
                maxLength: 40,
                disabled: packSaving,
                placeholder: "如：my-cat-pack",
                onChange: (e) => {
                  setPackTouched({ ...packTouched, id: true });
                  setPackDraft({ ...packDraft, id: e.target.value });
                },
                onKeyDown: onEnter
              }),
              h("div", { className: "hint" }, packBad("id") ? "只能用小写字母、数字、- 和 _，首字符不能是 - 或 _（1–40 位）" : "图库就装在这个文件夹名下；以后分享给别人时保持 ID 不变")
            ),
            h(
              "div",
              { className: "field" },
              h("label", null, "简介 / 图片来源（可选）"),
              h("textarea", {
                value: packDraft.description,
                rows: 2,
                maxLength: 200,
                disabled: packSaving,
                placeholder: "如：图是谁画的、来自哪个仓库、什么许可",
                onChange: (e) => setPackDraft({ ...packDraft, description: e.target.value })
              })
            )
          ) : h(
            react_default.Fragment,
            { key: "body" },
            h("p", null, "自动导出当前图库 ZIP，并打开预填好的 GitHub 投稿页。"),
            h("p", null, "登录 GitHub 后，将下载的 ZIP 拖入“图库 ZIP”一栏，补充图片来源和许可，再提交。审核通过后收录到市场。")
          ),
          h(
            "div",
            { key: "acts", className: "modal-acts" },
            h("button", { disabled: packSaving, onClick: onClose }, "取消"),
            h("button", {
              className: "btn-primary",
              disabled: packSaving || packDialog === "create" && !packDraftOk,
              title: packDialog === "create" && !packDraftOk ? "先填图库名称和合法的图库 ID" : void 0,
              onClick: packDialog === "create" ? onSavePack : onSubmitPack
            }, packSaving ? "处理中…" : packDialog === "create" ? "创建并切换" : "导出 ZIP 并打开投稿页")
          )
        ]
      });
    }
    function PackPreviewModal({ previewPack, onClose }) {
      if (!previewPack) return null;
      const h = react_default.createElement;
      return h(Modal, {
        title: previewPack.name,
        showCloseButton: true,
        style: { width: 560, maxHeight: "82vh", overflow: "auto" },
        onClose,
        children: [
          previewPack.meta ? h("div", { key: "meta", style: { fontSize: 11, color: "var(--dsw-alias-label-secondary)" } }, previewPack.meta) : null,
          previewPack.desc ? h("p", { key: "desc", style: { margin: 0, fontSize: 12 } }, previewPack.desc) : null,
          previewPack.tags.length ? h("div", { key: "tags", className: "mk-chips" }, previewPack.tags.map((t) => h("span", { key: t, className: "mk-chip" }, t))) : null,
          previewPack.loading ? h("div", { key: "load", className: "notice" }, "正在读取图库图片…") : null,
          previewPack.images.length ? h("div", { key: "grid", className: "mk-preview" }, previewPack.images.map((u, i) => h("a", {
            key: u + "#" + i,
            href: imageUrl2(u),
            target: "_blank",
            rel: "noopener noreferrer",
            title: "点开原图"
          }, h(MemeRemoteImage, {
            className: "mk-preview-cell",
            src: u,
            style: { width: "100%", height: "100%", backgroundSize: "contain", backgroundPosition: "center", backgroundRepeat: "no-repeat" }
          })))) : previewPack.loading ? null : h("div", { key: "empty", className: "empty" }, "这个图库没有提供预览图"),
          previewPack.images.length && previewPack.total > previewPack.images.length ? h(
            "div",
            { key: "more", style: { fontSize: 11, color: "var(--dsw-alias-label-secondary)" } },
            previewPack.fromPack ? "共 " + previewPack.total + " 张，这里显示前 " + previewPack.images.length + " 张" : "目录里提供 " + previewPack.images.length + " 张预览；这个图库共 " + previewPack.total + " 张，安装后可以看全部"
          ) : null
        ]
      });
    }

    // src/client/panel/components/PackCard.js
    function PackCard({ row, acts, onOpen }) {
      const h = react_default.createElement;
      const job = row.job;
      const pct = job && job.total ? Math.round((job.done + job.failed) / job.total * 100) : 0;
      return h(
        "div",
        {
          className: "mk-card" + (onOpen ? " mk-card-open" : "") + (row.enabled ? " is-enabled" : ""),
          ...onOpen ? {
            tabIndex: 0,
            onClick: () => onOpen(row),
            onKeyDown: (e) => {
              if (!e || e.target !== e.currentTarget) return;
              if (e.key === "Enter" || e.key === " ") {
                if (typeof e.preventDefault === "function") e.preventDefault();
                onOpen(row);
              }
            },
            title: "点击打开"
          } : {}
        },
        row.cover ? h(
          "div",
          { className: "mk-cover" },
          (row.name || "?").slice(0, 1),
          h(MemeRemoteImage, {
            className: "mk-cover-img",
            src: row.cover,
            style: {
              backgroundImage: cssUrl(imageUrl2(row.cover)),
              backgroundSize: "cover",
              backgroundPosition: "center 28%",
              backgroundRepeat: "no-repeat"
            }
          })
        ) : h("div", { className: "mk-cover mk-cover-fallback" }, (row.name || "?").slice(0, 1)),
        h(
          "div",
          { className: "mk-body" },
          h(
            "div",
            { className: "mk-title" },
            h("span", { className: "mk-name", title: row.name }, row.name),
            row.onToggle ? h("span", {
              className: "switch" + (row.enabled ? " on" : ""),
              role: "switch",
              tabIndex: 0,
              "aria-checked": row.enabled ? "true" : "false",
              title: row.enabled ? "模型正在使用这个图库,点击关闭" : "点击打开:模型可以用这个图库发图",
              onClick: (e) => {
                if (e && typeof e.stopPropagation === "function") e.stopPropagation();
                row.onToggle(!row.enabled);
              },
              onKeyDown: (e) => {
                if (!e || e.key !== "Enter" && e.key !== " ") return;
                if (typeof e.preventDefault === "function") e.preventDefault();
                if (typeof e.stopPropagation === "function") e.stopPropagation();
                row.onToggle(!row.enabled);
              }
            }) : null
          ),
          row.meta ? h("div", { className: "mk-meta", title: row.meta }, row.meta) : null,
          row.desc ? h("div", { className: "mk-desc", title: row.desc }, row.desc) : null,
          row.tags && row.tags.length ? h("div", { className: "mk-chips" }, row.tags.slice(0, 4).map((t) => h("span", { key: t, className: "mk-chip" }, t))) : null,
          job ? h(
            "div",
            { className: "mk-progress-wrap" },
            h(
              "div",
              { className: "mk-progress" },
              job.total ? h("div", { className: "mk-progress-bar", style: { width: pct + "%" } }) : h("div", { className: "mk-progress-bar mk-progress-unknown" })
            ),
            h("span", { className: "mk-progress-text" }, (job.message || "下载中…") + (job.total ? " " + pct + "%" : ""))
          ) : null,
          h("div", { className: "mk-acts", onClick: (e) => e.stopPropagation() }, acts)
        )
      );
    }

    // src/client/panel/tabs/LibraryTab.js
    function LibraryTab({
      libraryCards,
      packId,
      curPack,
      packSaving,
      uploading,
      remoteBusy,
      importFileRef,
      onOpenCreatePack,
      onImportPack,
      onExportPack,
      onOpenSubmitPack,
      onEditPack,
      onDeletePackPrompt,
      onStartArchive,
      onStartRemote
    }) {
      const h = react_default.createElement;
      const updateBtn = (row) => h("button", {
        key: "update",
        onClick: row.sub ? () => row.sub.archiveUrl ? onStartArchive(row.sub) : onStartRemote(row.sub.url, row.sub.id) : () => row.entry.archiveUrl ? onStartArchive(row.entry) : onStartRemote(row.entry.manifestUrl, row.entry.id || ""),
        disabled: remoteBusy || !!row.job
      }, row.downloaded ? "更新" : "安装");
      return h(
        react_default.Fragment,
        null,
        h(
          "div",
          { className: "row", style: { width: "100%" } },
          h("button", { className: "btn-primary", disabled: packSaving, onClick: onOpenCreatePack }, "新建图包库"),
          h("button", { disabled: uploading, onClick: () => importFileRef.current && importFileRef.current.click() }, "导入图库")
        ),
        h("input", {
          ref: importFileRef,
          type: "file",
          accept: ".zip,application/zip",
          style: { display: "none" },
          onChange: onImportPack
        }),
        libraryCards.length === 0 ? h("div", { className: "empty" }, "还没有图库") : h("div", { className: "mk-grid" }, libraryCards.map((row) => h(PackCard, {
          key: row.key,
          row,
          onOpen: () => onEditPack(row.packId),
          acts: [
            row.downloaded ? h("button", { key: "export", onClick: () => onExportPack(row.packId, row.name) }, "导出") : null,
            row.packId === packId && curPack && curPack.count > 0 ? h("button", { key: "submit", disabled: packSaving, onClick: onOpenSubmitPack }, "投稿") : null,
            !row.downloaded || row.hasUpdate ? updateBtn(row) : null,
            row.downloaded ? h("button", { key: "delete", className: "mk-danger", disabled: packSaving, onClick: () => onDeletePackPrompt(row) }, "删除") : null
          ].filter(Boolean)
        })))
      );
    }

    // src/client/panel/tabs/PackDetailView.js
    function PackDetailView({
      packView,
      curPack,
      total,
      memeRoot,
      memes,
      tags,
      q,
      setQ,
      tagFilter,
      setTagFilter,
      busy,
      scanning,
      notice,
      edit,
      setEdit,
      uploadOpen,
      setUploadOpen,
      onCloseUpload,
      upFile,
      upPreview,
      upTag,
      setUpTag,
      upNewTag,
      setUpNewTag,
      upCaption,
      setUpCaption,
      upKeywords,
      setUpKeywords,
      uploading,
      recognizing,
      fileRef,
      onBack,
      onLoad,
      onScanPack,
      onPickFile,
      onDropFile,
      onRecognize,
      onConfirmUpload,
      onSaveEdit,
      onDelete,
      onDeleteTag
    }) {
      const h = react_default.createElement;
      const [dragOver, setDragOver] = react_default.useState(false);
      react_default.useEffect(() => {
        if (!uploadOpen) setDragOver(false);
      }, [uploadOpen]);
      const editMemeUrl = edit ? memes.find((m) => m.path === edit.path)?.url || "" : "";
      const shotBg = (url) => {
        const img = cssUrl(url);
        return img ? img + ", var(--mm-matte-check)" : "var(--mm-matte-check)";
      };
      const handleDragOver = (e) => {
        if (e && typeof e.preventDefault === "function") e.preventDefault();
        if (e && typeof e.stopPropagation === "function") e.stopPropagation();
        if (!dragOver) setDragOver(true);
      };
      const handleDragLeave = (e) => {
        if (e && typeof e.preventDefault === "function") e.preventDefault();
        if (e && e.currentTarget && e.relatedTarget && typeof e.currentTarget.contains === "function" && e.currentTarget.contains(e.relatedTarget)) return;
        setDragOver(false);
      };
      const handleDrop = (e) => {
        if (e && typeof e.preventDefault === "function") e.preventDefault();
        if (e && typeof e.stopPropagation === "function") e.stopPropagation();
        setDragOver(false);
        const file = e && e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
        if (!file) return;
        if (typeof onDropFile === "function") onDropFile(file);
        else if (typeof onPickFile === "function") onPickFile({ target: { files: [file], value: "" } });
      };
      return h(
        react_default.Fragment,
        null,
        h(
          "div",
          { className: "row", style: { width: "100%" } },
          h("button", { onClick: onBack }, "← 图库列表"),
          h(
            "span",
            { style: { fontSize: 12, color: "var(--dsw-alias-label-secondary)" } },
            (curPack ? curPack.name : packView) + " · " + total + " 张" + (curPack && curPack.size ? " · " + fmtBytes(curPack.size) : "")
          )
        ),
        memeRoot ? h("div", { style: { fontSize: 11, color: "var(--dsw-alias-label-secondary)", wordBreak: "break-all" } }, memeRoot) : null,
        h(
          "div",
          { className: "row" },
          h("input", {
            type: "text",
            placeholder: "搜索描述/关键词",
            value: q,
            onChange: (e) => setQ(e.target.value),
            onKeyDown: (e) => {
              if (e.key === "Enter") onLoad(q, tagFilter);
            },
            style: { width: 180 }
          }),
          h("button", { className: "btn-primary", onClick: () => setUploadOpen(true) }, "上传表情包"),
          h("select", {
            value: tagFilter,
            onChange: (e) => {
              setTagFilter(e.target.value);
              onLoad(q, e.target.value);
            }
          }, [
            h("option", { key: "", value: "" }, "全部分类"),
            tags.map((t) => h("option", { key: t, value: t }, tagLabel(t)))
          ]),
          h("button", { onClick: () => onLoad(q, tagFilter), disabled: busy }, "搜索"),
          h("button", {
            onClick: onScanPack,
            disabled: scanning,
            title: "把图库目录里手动拷入、还没入索引的图片收进图库。动图 GIF 建议走这条路,原始动画保留"
          }, scanning ? "扫描中…" : "扫描新增")
        ),
        notice ? h("div", { className: "notice" }, notice) : null,
        memes.length === 0 && !busy ? h("div", { className: "empty" }, "没有匹配的表情包") : h("div", { className: "meme-grid" }, memes.map((m) => h(
          "div",
          { key: m.path, className: "meme-card" },
          h(
            "div",
            { className: "meme-thumb-wrap" },
            h("div", {
              className: "meme-thumb",
              style: { backgroundImage: cssUrl(absAppPath(m.url)) },
              title: m.caption || m.file_name
            })
          ),
          h(
            "div",
            { className: "meta" },
            h("div", { className: "tag" }, tagZh(m.tag)),
            h("div", { className: "cap" }, m.caption || m.file_name),
            m.size ? h("div", { style: { fontSize: 11, color: "var(--dsw-alias-label-secondary)" } }, fmtBytes(m.size)) : null,
            h(
              "div",
              { className: "acts" },
              h("button", { onClick: () => setEdit({ path: m.path, tag: m.tag, caption: m.caption || "", keywords: m.keywords || "" }) }, "编辑"),
              h("button", { className: "danger", onClick: () => onDelete(m) }, "删除")
            )
          )
        ))),
        edit ? h(Modal, {
          title: "编辑表情包",
          onClose: () => setEdit(null),
          children: [
            h("div", {
              key: "shot",
              className: "meme-shot",
              style: editMemeUrl ? { backgroundImage: shotBg(absAppPath(editMemeUrl)) } : void 0
            }),
            h(
              "div",
              { key: "tag", className: "field" },
              h("label", null, "分类"),
              h(
                "div",
                { className: "row", style: { width: "100%" } },
                h(
                  "select",
                  { value: edit.tag, onChange: (e) => setEdit({ ...edit, tag: e.target.value }), style: { flex: 1 } },
                  (tags.includes(edit.tag) ? tags : [edit.tag, ...tags]).map((t) => h("option", { key: t, value: t }, tagLabel(t))),
                  h("option", { value: "__new__" }, "+ 新建分类")
                ),
                h("button", { onClick: () => onDeleteTag(edit.tag), disabled: !edit.tag || edit.tag === "__new__", title: "删除该分类及其中所有表情包" }, "删除分类")
              ),
              edit.tag === "__new__" ? h("input", { type: "text", value: edit.newTag || "", placeholder: "新分类名,小写字母/数字/-/_", onChange: (e) => setEdit({ ...edit, newTag: e.target.value }), style: { width: "100%" } }) : null
            ),
            h(
              "div",
              { key: "cap", className: "field" },
              h("label", null, "描述"),
              h("textarea", { value: edit.caption, placeholder: "如:无语", rows: 2, onChange: (e) => setEdit({ ...edit, caption: e.target.value }) })
            ),
            h(
              "div",
              { key: "kw", className: "field" },
              h("label", null, "关键词(空格分隔)"),
              h("input", { type: "text", value: edit.keywords, placeholder: "搜索用", onChange: (e) => setEdit({ ...edit, keywords: e.target.value }) })
            ),
            h(
              "div",
              { key: "acts", className: "modal-acts" },
              h("button", { onClick: () => setEdit(null) }, "取消"),
              h("button", { className: "btn-primary", onClick: onSaveEdit }, "保存")
            )
          ]
        }) : null,
        uploadOpen ? h(Modal, {
          title: "上传表情包",
          onClose: onCloseUpload,
          children: [
            h(
              "div",
              {
                key: "dropzone",
                className: "mm-dropzone" + (dragOver ? " is-dragover" : "") + (upFile ? " has-file" : ""),
                role: "button",
                tabIndex: 0,
                "aria-label": upFile ? "已选图片，拖拽或点击更换" : "拖拽图片到这里，或点击选择图片",
                onDragEnter: handleDragOver,
                onDragOver: handleDragOver,
                onDragLeave: handleDragLeave,
                onDrop: handleDrop,
                onClick: () => fileRef.current && fileRef.current.click(),
                onKeyDown: (e) => {
                  if (!e || e.key !== "Enter" && e.key !== " ") return;
                  if (typeof e.preventDefault === "function") e.preventDefault();
                  if (fileRef.current) fileRef.current.click();
                }
              },
              upFile ? h("div", {
                className: "meme-shot",
                style: upPreview ? { backgroundImage: shotBg(upPreview) } : void 0,
                title: upFile.name
              }) : h(
                react_default.Fragment,
                null,
                h("button", {
                  type: "button",
                  onClick: (e) => {
                    if (e && typeof e.stopPropagation === "function") e.stopPropagation();
                    if (fileRef.current) fileRef.current.click();
                  }
                }, "选择图片"),
                h("div", { className: "mm-dropzone-hint" }, dragOver ? "松开鼠标即可导入图片" : "拖拽图片到这里，或点击选择")
              )
            ),
            h(
              "div",
              { key: "hint", style: { fontSize: 11, color: "var(--dsw-alias-label-secondary)", width: "100%" } },
              "支持 jpg/png/gif/webp;动图 GIF 从这里上传保留动画,从聊天发给 AI 学图会被压成单帧"
            ),
            h(
              "div",
              { key: "file", className: "field" },
              h("label", null, upFile ? "已选: " + upFile.name + " (点击更换)" : "文件"),
              h("input", { type: "text", placeholder: upFile ? "" : "先选图片", value: "", readOnly: true, style: { display: "none" } })
            ),
            upFile ? h(
              "div",
              { key: "rec", className: "row", style: { width: "100%" } },
              h("button", { className: "btn-primary", onClick: onRecognize, disabled: recognizing }, recognizing ? "AI 识别中…" : "AI 识别")
            ) : null,
            h(
              "div",
              { key: "tag", className: "field" },
              h("label", null, "分类(必填)"),
              h(
                "div",
                { className: "row", style: { width: "100%" } },
                h(
                  "select",
                  { value: upTag, onChange: (e) => setUpTag(e.target.value), style: { flex: 1 } },
                  h("option", { value: "" }, "选择分类"),
                  [.../* @__PURE__ */ new Set([...tags, ...Object.keys(TAG_ZH)])].map((t) => h("option", { key: t, value: t }, tagLabel(t))),
                  h("option", { value: "__new__" }, "+ 新建分类")
                ),
                h("button", { onClick: () => onDeleteTag(), disabled: !upTag || upTag === "__new__", title: "删除该分类及其中所有表情包" }, "删除分类")
              ),
              upTag === "__new__" ? h("input", { type: "text", value: upNewTag, placeholder: "新分类名,小写字母/数字/-/_", onChange: (e) => setUpNewTag(e.target.value), style: { width: "100%" } }) : null
            ),
            h(
              "div",
              { key: "cap", className: "field" },
              h("label", null, "描述"),
              h("textarea", { value: upCaption, placeholder: "如:无语", rows: 2, onChange: (e) => setUpCaption(e.target.value) })
            ),
            h(
              "div",
              { key: "kw", className: "field" },
              h("label", null, "关键词(空格分隔)"),
              h("input", { type: "text", value: upKeywords, placeholder: "搜索用", onChange: (e) => setUpKeywords(e.target.value) })
            ),
            h(
              "div",
              { key: "acts", className: "modal-acts" },
              h("button", { onClick: onCloseUpload }, "取消"),
              h("button", { className: "btn-primary", onClick: onConfirmUpload, disabled: uploading }, uploading ? "上传中…" : "上传")
            )
          ]
        }) : null,
        h("input", {
          ref: fileRef,
          type: "file",
          accept: "image/*",
          style: { display: "none" },
          onChange: onPickFile
        })
      );
    }

    // src/client/panel/tabs/DiscoverTab.js
    function DiscoverTab({
      remoteQuery,
      setRemoteQuery,
      mkQuery,
      remoteDir,
      remoteDirLoading,
      remoteDirCached,
      remoteDirError,
      discoverCards,
      remoteBusy,
      onReloadDir,
      onStartArchive,
      onStartRemote,
      onOpenPreview
    }) {
      const h = react_default.createElement;
      return h(
        react_default.Fragment,
        null,
        h(
          "div",
          { className: "row", style: { width: "100%" } },
          h("input", {
            type: "text",
            value: remoteQuery,
            onChange: (e) => setRemoteQuery(e.target.value),
            placeholder: "搜索图库…",
            style: { flex: 1, minWidth: 160 }
          })
        ),
        remoteDirCached ? h(
          "div",
          { className: "notice", title: remoteDirError || void 0 },
          "网络暂不可用,目录来自本地缓存,安装可能失败"
        ) : null,
        discoverCards.length === 0 ? h(
          "div",
          { className: "mk-empty" },
          remoteDirLoading ? "正在拉取图库目录…" : remoteDir === null ? h(
            react_default.Fragment,
            null,
            h("div", null, "图库目录暂不可用" + (remoteDirError ? ":" + String(remoteDirError).slice(0, 120) : "(检查网络或稍后重试)")),
            h("button", { onClick: onReloadDir, style: { marginTop: 8 } }, "重试"),
            h(
              "div",
              { style: { marginTop: 8, fontSize: 11, lineHeight: 1.6 } },
              "国内网络可在 设置 → 图库目录源 选择「镜像源」;目录地址错误也会这样"
            )
          ) : mkQuery ? "没有匹配的图库" : h(
            react_default.Fragment,
            null,
            h("div", null, "目录暂无内容"),
            h("button", { onClick: onReloadDir, style: { marginTop: 8 } }, "重试")
          )
        ) : h("div", { className: "mk-grid" }, discoverCards.map((row) => h(PackCard, {
          key: row.key,
          row,
          onOpen: () => onOpenPreview(row),
          acts: [
            row.downloaded ? null : h("button", {
              key: "install",
              className: "btn-primary",
              onClick: () => row.entry.archiveUrl ? onStartArchive(row.entry) : onStartRemote(row.entry.manifestUrl, row.entry.id || ""),
              disabled: remoteBusy || !!row.job
            }, row.job ? "下载中…" : "安装")
          ].filter(Boolean)
        })))
      );
    }

    // src/client/panel/tabs/SettingsTab.js
    function SettingsTab({
      dirMode,
      dirDraft,
      setDirDraft,
      dirDraftTouched,
      dirSourceStatus,
      onPickDirMode,
      onSaveRemoteDirUrl,
      packsDirInput,
      setPacksDirInput,
      onPickDir,
      onSavePacksDir,
      sendMode,
      onPickSendMode,
      qqSendResize,
      qqSendEdge,
      qqSendResizeSupported,
      onToggleQqSendResize,
      onPickQqSendEdge,
      recognizeProvider,
      recognizeModel,
      setRecognizeModel,
      recognizeProviders,
      recognizeDefault,
      onPickRecognizeProvider,
      onSaveRecognizeModel,
      sendGear,
      onPickSendGear,
      pickerSendOnClick,
      pickerAttachImage,
      onTogglePickerSend,
      onTogglePickerAttach,
      layoutMode,
      onPickLayoutMode,
      allowLan,
      onToggleAllowLan,
      promptOn,
      companionPrompt,
      defaultPrompt,
      promptOpen,
      setPromptOpen,
      promptDraft,
      setPromptDraft,
      onTogglePrompt,
      onSaveCompanionPrompt,
      setRootNotice,
      agentsOpen,
      setAgentsOpen,
      agentsDraft,
      setAgentsDraft,
      agentsSaving,
      onOpenAgentsMd,
      onSaveAgentsMd
    }) {
      const h = react_default.createElement;
      const switchEl = (checked, title, onToggle) => h("span", {
        className: "switch" + (checked ? " on" : ""),
        role: "switch",
        tabIndex: 0,
        "aria-checked": checked ? "true" : "false",
        title,
        onClick: () => onToggle(!checked),
        onKeyDown: (e) => {
          if (!e || e.key !== "Enter" && e.key !== " ") return;
          if (typeof e.preventDefault === "function") e.preventDefault();
          onToggle(!checked);
        }
      });
      const recognizeProviderOptions = () => {
        const opts = [h("option", { key: "", value: "" }, recognizeDefault ? "跟随默认（" + recognizeDefault.provider + " / " + recognizeDefault.model + "）" : "跟随默认")];
        for (const p of recognizeProviders) {
          opts.push(h("option", { key: p.id, value: p.id }, p.name && p.name !== p.id ? p.name + "（" + p.id + "）" : p.id));
        }
        if (recognizeProvider && !recognizeProviders.some((p) => p.id === recognizeProvider)) {
          opts.push(h("option", { key: "saved:" + recognizeProvider, value: recognizeProvider }, recognizeProvider + "（当前不可用）"));
        }
        return opts;
      };
      const recognizeModelOptions = () => {
        const group = recognizeProviders.find((p) => p.id === recognizeProvider);
        const models = group ? group.models : [];
        const opts = [h("option", { key: "", value: "" }, recognizeProvider ? "请选择模型" : "先选 provider")];
        for (const m of models) {
          const name = m.name && m.name !== m.id ? m.name + "（" + m.id + "）" : m.id;
          const cap = m.image === true ? "支持图片 · " : m.image === false ? "不支持图片 · " : "";
          opts.push(h("option", { key: m.id, value: m.id }, cap + name));
        }
        if (recognizeModel && !models.some((m) => m.id === recognizeModel)) {
          opts.push(h("option", { key: "saved:" + recognizeModel, value: recognizeModel }, recognizeModel + "（当前不可用）"));
        }
        return opts;
      };
      return h(
        react_default.Fragment,
        null,
        promptOpen ? h(Modal, {
          title: "陪伴提示词(注入模型)",
          style: { width: 460 },
          onClose: () => setPromptOpen(false),
          children: [
            h(
              "div",
              { key: "hint", style: { fontSize: 11, color: "var(--dsw-alias-label-secondary)" } },
              "在默认提示词基础上修改,保存后下一条消息生效;留空 = 使用内置默认。"
            ),
            h("textarea", {
              key: "ta",
              value: promptDraft,
              onChange: (e) => setPromptDraft(e.target.value),
              rows: 7,
              style: {
                boxSizing: "border-box",
                width: "100%",
                minHeight: 140,
                fontFamily: "inherit",
                fontSize: 12,
                lineHeight: 1.6,
                background: "var(--dsw-alias-bg-layer-2)",
                color: "var(--dsw-alias-label-primary)",
                border: "1px solid var(--dsw-alias-border-l1)",
                borderRadius: 8,
                padding: 8
              }
            }),
            h(
              "div",
              { key: "acts", className: "modal-acts" },
              h("button", { onClick: () => {
                setPromptDraft(defaultPrompt);
                setRootNotice("已重置为默认,点击保存生效");
              } }, "恢复默认"),
              h("button", { onClick: () => setPromptOpen(false) }, "取消"),
              h("button", { className: "btn-primary", onClick: onSaveCompanionPrompt }, "保存")
            )
          ]
        }) : null,
        agentsOpen ? h(Modal, {
          title: "Agent 说明(AGENTS.md)",
          style: { width: 520 },
          onClose: () => setAgentsOpen(false),
          children: [
            h(
              "div",
              { key: "hint", style: { fontSize: 11, color: "var(--dsw-alias-label-secondary)" } },
              "工作目录在插件里的 agent 新开会话时自动读到;进行中的会话不会热刷新。市场更新插件会覆盖此文件。"
            ),
            h("textarea", {
              key: "ta",
              value: agentsDraft,
              onChange: (e) => setAgentsDraft(e.target.value),
              rows: 16,
              spellCheck: false,
              style: {
                boxSizing: "border-box",
                width: "100%",
                minHeight: 320,
                fontFamily: "ui-monospace, Consolas, monospace",
                fontSize: 12,
                lineHeight: 1.6,
                background: "var(--dsw-alias-bg-layer-2)",
                color: "var(--dsw-alias-label-primary)",
                border: "1px solid var(--dsw-alias-border-l1)",
                borderRadius: 8,
                padding: 8,
                whiteSpace: "pre",
                overflowWrap: "normal",
                overflowX: "auto"
              }
            }),
            h(
              "div",
              { key: "acts", className: "modal-acts" },
              h("button", { onClick: () => setAgentsOpen(false) }, "取消"),
              h("button", { className: "btn-primary", onClick: onSaveAgentsMd, disabled: agentsSaving }, agentsSaving ? "保存中…" : "保存")
            )
          ]
        }) : null,
        h(
          "div",
          { className: "mm-settings-groups" },
          // 视觉卡片 (3) 图库源与识图（DOM 首位，确保 dirMode 仍为首个 <select>）
          h(
            "section",
            { className: "mm-settings-group mm-group-source", "data-settings-group": "source" },
            h(
              "div",
              { className: "mm-group-head" },
              h("h4", { className: "mm-group-title" }, "图库源与识图"),
              h("span", { className: "mm-group-desc" }, "远程目录镜像、本地扫描目录与视觉识图模型")
            ),
            h(
              "div",
              { className: "mm-group-body" },
              h(
                "div",
                { className: "mm-setting-item" },
                h("div", { className: "section-title" }, "图库目录源"),
                h(
                  "div",
                  { className: "row", style: { width: "100%" } },
                  h(
                    "select",
                    {
                      value: dirMode,
                      onChange: (e) => onPickDirMode(e.target.value),
                      title: "自动 = 内置多镜像竞速;镜像源 = 只走国内加速节点;官方源 = 只直连 GitHub",
                      style: { flex: 1, minWidth: 160 }
                    },
                    h("option", { value: "auto" }, "自动(内置多镜像,推荐)"),
                    h("option", { value: "official" }, "官方源(GitHub 直连)"),
                    h("option", { value: "mirror" }, "镜像源(国内加速)"),
                    h("option", { value: "custom" }, "自定义地址…")
                  )
                ),
                dirMode === "custom" ? h(
                  "div",
                  { className: "row", style: { width: "100%" } },
                  h("input", {
                    type: "text",
                    value: dirDraft,
                    maxLength: 500,
                    placeholder: "https://…/catalog.json(自定义图库目录清单地址)",
                    onChange: (e) => {
                      dirDraftTouched.current = true;
                      setDirDraft(e.target.value);
                    },
                    onKeyDown: (e) => {
                      if (e.key === "Enter") onSaveRemoteDirUrl(dirDraft);
                    },
                    style: { flex: 1, minWidth: 160 }
                  }),
                  h("button", { className: "btn-primary", onClick: () => onSaveRemoteDirUrl(dirDraft) }, "保存")
                ) : null,
                h("div", { className: "mm-setting-hint" }, dirSourceStatus)
              ),
              h(
                "div",
                { className: "mm-setting-item" },
                h("div", { className: "section-title" }, "扫描目录"),
                h(
                  "div",
                  { className: "row", style: { width: "100%" } },
                  h("input", { type: "text", value: packsDirInput, onChange: (e) => setPacksDirInput(e.target.value), placeholder: "自动扫描含 index.db 的子文件夹", style: { flex: 1, minWidth: 160 } }),
                  h("button", { onClick: onPickDir }, "选择目录"),
                  h("button", { className: "btn-primary", onClick: () => onSavePacksDir() }, "保存")
                )
              ),
              h(
                "div",
                { className: "mm-setting-item" },
                h("div", { className: "section-title" }, "识图模型"),
                h(
                  "div",
                  { className: "row", style: { width: "100%" } },
                  h("select", {
                    value: recognizeProvider,
                    onChange: (e) => onPickRecognizeProvider(e.target.value),
                    title: "识图模型提供方(provider);「跟随默认」= 用部署的默认模型",
                    style: { flex: 1, minWidth: 0 }
                  }, recognizeProviderOptions())
                ),
                h(
                  "div",
                  { className: "row", style: { width: "100%" } },
                  h("select", {
                    value: recognizeModel,
                    onChange: (e) => setRecognizeModel(e.target.value),
                    title: "识图使用的模型;标「支持图片」的模型才能识图",
                    disabled: !recognizeProvider,
                    style: { flex: 1, minWidth: 0 }
                  }, recognizeModelOptions()),
                  h("button", {
                    className: "btn-primary",
                    onClick: () => onSaveRecognizeModel(recognizeProvider, recognizeModel),
                    style: { marginLeft: 8, flexShrink: 0 }
                  }, "保存")
                ),
                h(
                  "div",
                  { className: "mm-setting-hint" },
                  recognizeProvider && recognizeModel ? "AI 学图与上传识图使用 " + recognizeProvider + "/" + recognizeModel + ";两个都选「跟随默认」再保存即恢复默认" : recognizeProvider ? "再选一个模型后保存;标注「支持图片」的识图效果更好" : "跟随当前默认模型" + (recognizeDefault ? ": " + recognizeDefault.provider + " / " + recognizeDefault.model : "") + "。选支持图片的模型,识图更准"
                )
              )
            )
          ),
          // 视觉卡片 (1) 发图与斗图策略
          h(
            "section",
            { className: "mm-settings-group mm-group-strategy", "data-settings-group": "strategy" },
            h(
              "div",
              { className: "mm-group-head" },
              h("h4", { className: "mm-group-title" }, "发图与斗图策略"),
              h("span", { className: "mm-group-desc" }, "控制 AI 的发图渠道、主动频率与提示词")
            ),
            h(
              "div",
              { className: "mm-group-body" },
              h(
                "div",
                { className: "mm-setting-item" },
                h("div", { className: "section-title" }, "发送方式"),
                h(
                  "div",
                  { className: "row", style: { width: "100%" } },
                  h(
                    "select",
                    {
                      value: sendMode,
                      onChange: (e) => onPickSendMode(e.target.value),
                      title: "控制 AI 怎么发图:自动 = Web 配图、IM 原生图片;纯文字 = 只用文字接梗;图片 = 每次都发图",
                      style: { flex: 1, minWidth: 160 }
                    },
                    h("option", { value: "auto" }, "自动(按渠道,推荐)"),
                    h("option", { value: "text" }, "纯文字(不发图)"),
                    h("option", { value: "image" }, "图片(总是发图)")
                  )
                ),
                h(
                  "div",
                  { className: "mm-setting-hint" },
                  sendMode === "text" ? "AI 只用文字接梗,不写 [表情: 描述] 标记,也不发表情图片" : sendMode === "image" ? "AI 每次斗图都必须把图片发出来:Web 显示图片,IM 发原生图片" : "Web 聊天显示图片;QQ/微信等 IM 聊天发原生图片"
                )
              ),
              h(
                "div",
                { className: "mm-setting-item" },
                h("div", { className: "section-title" }, "主动发图"),
                h(
                  "div",
                  { className: "row", style: { width: "100%" } },
                  h(
                    "select",
                    {
                      value: sendGear,
                      onChange: (e) => onPickSendGear(e.target.value),
                      title: "三档各配一套提示词;用户明确要图时不受档位限制",
                      style: { flex: 1, minWidth: 160 }
                    },
                    h("option", { value: "off" }, "关闭（只在你明确要图时发）"),
                    h("option", { value: "auto" }, "看气氛（AI 自己判断，默认）"),
                    h("option", { value: "active" }, "活跃（发图比较频繁）"),
                    h("option", { value: "always" }, "每轮都发（强制要求）")
                  )
                ),
                h(
                  "div",
                  { className: "mm-setting-hint" },
                  (sendGear === "off" ? "不主动发图,只在你明确要求时发" : sendGear === "active" ? "大部分合适的回合都主动发一张,明显说正事时克制" : sendGear === "always" ? "每轮都由提示词要求发一张;图库完全不可用时才回文字" : "AI 按聊天气氛自己决定发不发") + ";切换后请新开一个会话再聊(当前会话的提示词已固定)"
                )
              ),
              h(
                "div",
                { className: "mm-setting-item" },
                h("div", { className: "section-title" }, "陪伴提示词"),
                h(
                  "div",
                  { className: "row" },
                  switchEl(
                    promptOn,
                    promptOn ? "点击关闭:模型不再主动斗图" : "点击开启:模型主动斗图",
                    onTogglePrompt
                  ),
                  h("span", { style: { fontSize: 12 } }, promptOn ? "已开启" : "已关闭"),
                  h("button", { onClick: () => {
                    setPromptDraft(companionPrompt || defaultPrompt);
                    setPromptOpen(true);
                  } }, "编辑提示词"),
                  h(
                    "span",
                    { style: { fontSize: 11, color: "var(--dsw-alias-label-secondary)" } },
                    companionPrompt ? "已自定义" : "使用默认"
                  )
                )
              )
            )
          ),
          // 视觉卡片 (2) 快捷发图与展示
          h(
            "section",
            { className: "mm-settings-group mm-group-picker", "data-settings-group": "picker" },
            h(
              "div",
              { className: "mm-group-head" },
              h("h4", { className: "mm-group-title" }, "快捷发图与展示"),
              h("span", { className: "mm-group-desc" }, "输入框选图交互、聊天气泡排版与 IM 缩图")
            ),
            h(
              "div",
              { className: "mm-group-body" },
              h(
                "div",
                { className: "mm-setting-item" },
                h("div", { className: "section-title" }, "快捷发图"),
                h(
                  "div",
                  { className: "row" },
                  switchEl(
                    pickerSendOnClick,
                    pickerSendOnClick ? "点击关闭:点表情只放进输入框" : "点击开启:点表情直接发送",
                    onTogglePickerSend
                  ),
                  h("span", { style: { fontSize: 12 } }, "点图直接发送")
                ),
                h(
                  "div",
                  { className: "mm-setting-hint" },
                  pickerSendOnClick ? pickerAttachImage ? "点一张立即发送原图附件;担心手滑误发可以关掉这个开关" : "点一张立即发送 [表情: 描述];担心手滑误发可以关掉这个开关" : pickerAttachImage ? "点一张把原图挂进输入框,不自动发送;可以连续点多张,关面板后按回车一起发送" : "点一张只把 [表情: 描述] 放进输入框,你打完字按回车一起发送"
                ),
                h(
                  "div",
                  { className: "row", style: { marginTop: 4 } },
                  switchEl(
                    pickerAttachImage,
                    pickerAttachImage ? "点击关闭:只发 [表情: 描述] 文字" : "点击开启:点图时把原图作为附件发给模型",
                    onTogglePickerAttach
                  ),
                  h("span", { style: { fontSize: 12 } }, pickerAttachImage ? "点图也把原图发给 AI" : "只发文字标记")
                ),
                h(
                  "div",
                  { className: "mm-setting-hint" },
                  pickerAttachImage ? "点图时把这张图挂进输入框附件,AI 能直接看到原图(消息里不再重复显示同一张标记图);关掉「点图直接发送」后可连续点多张" : "只把 [表情: 描述] 发给模型,AI 只能靠描述猜图"
                )
              ),
              h(
                "div",
                { className: "mm-setting-item" },
                h("div", { className: "section-title" }, "表情排布"),
                h(
                  "div",
                  { className: "row", style: { width: "100%" } },
                  h(
                    "select",
                    {
                      value: layoutMode,
                      onChange: (e) => onPickLayoutMode(e.target.value),
                      title: "图文同一条消息时怎么排:并排紧凑省纵向空间;独占一行正文按正常宽度铺开",
                      style: { flex: 1, minWidth: 160 }
                    },
                    h("option", { value: "inline" }, "并排(默认,紧凑)"),
                    h("option", { value: "stacked" }, "独占一行(正文铺开)")
                  )
                ),
                h(
                  "div",
                  { className: "mm-setting-hint" },
                  layoutMode === "stacked" ? "表情图独占一行在上,正文按正常宽度铺开在下" : "表情图与正文并排,短消息更紧凑"
                )
              ),
              h(
                "div",
                { className: "mm-setting-item" },
                h("div", { className: "section-title" }, "QQ 发图尺寸"),
                h(
                  "div",
                  { className: "row", style: { width: "100%" } },
                  switchEl(
                    qqSendResize,
                    qqSendResize ? "点击关闭:QQ/IM 按原图发送" : "点击开启:QQ/IM 发送前缩到表情尺寸(Web 仍用原图)",
                    onToggleQqSendResize
                  ),
                  h("span", { style: { fontSize: 12 } }, qqSendResize ? "缩到表情尺寸" : "原图发送"),
                  h(
                    "select",
                    {
                      value: qqSendEdge,
                      onChange: (e) => onPickQqSendEdge(Number(e.target.value)),
                      disabled: !qqSendResize,
                      title: "发送长边(px);QQ 经验区间 200-450,300 比较稳",
                      style: { width: 110, marginLeft: 8 }
                    },
                    QQ_SEND_EDGES.map((n) => h("option", { key: n, value: n }, n + " px"))
                  )
                ),
                h(
                  "div",
                  { className: "mm-setting-hint" },
                  qqSendResizeSupported === false ? "当前环境没有可用的图片缩放组件(装 dsh-im 或 sharp 后生效),发送仍按原图" : qqSendResize ? "QQ/IM 发图前把长边缩到 " + qqSendEdge + "px,Web 聊天仍用原图;GIF 保留动画。QQ 更容易按表情渲染,平板端不会拉伸满屏" : "保持原图发送。QQ 官方机器人没有表情类型,大图会被当图片消息;打开后缩到 200-450px 更容易被识别成表情"
                )
              )
            )
          ),
          // 视觉卡片 (4) 网络与高级
          h(
            "section",
            { className: "mm-settings-group mm-group-advanced", "data-settings-group": "advanced" },
            h(
              "div",
              { className: "mm-group-head" },
              h("h4", { className: "mm-group-title" }, "网络与高级"),
              h("span", { className: "mm-group-desc" }, "局域网图库访问与 Agent 维护说明")
            ),
            h(
              "div",
              { className: "mm-group-body" },
              h(
                "div",
                { className: "mm-setting-item" },
                h("div", { className: "section-title" }, "局域网访问图库"),
                h(
                  "div",
                  { className: "row" },
                  switchEl(
                    allowLan,
                    allowLan ? "点击关闭:图库路由恢复只接受本机请求" : "点击开启:允许手机/平板经局域网 IP 加载表情包",
                    onToggleAllowLan
                  ),
                  h("span", { style: { fontSize: 12 } }, allowLan ? "已允许" : "仅本机")
                ),
                h(
                  "div",
                  { className: "mm-setting-hint" },
                  "手机/平板用电脑的局域网 IP 打开 DSH Web 时,打开它才能加载表情包;只放行 IP 字面量(域名始终拒绝),需同一 Wi-Fi 且系统防火墙放行该端口"
                )
              ),
              h(
                "div",
                { className: "mm-setting-item" },
                h("div", { className: "section-title" }, "Agent 说明(AGENTS.md)"),
                h(
                  "div",
                  { className: "row" },
                  h("button", { onClick: onOpenAgentsMd }, "查看 / 编辑"),
                  h(
                    "span",
                    { className: "mm-setting-hint", style: { width: "auto", flex: 1 } },
                    "给维护插件/整理图库的 agent 看的操作说明,新开会话自动带上。市场更新插件会覆盖此文件;要长期生效的约定放 ~/.dsh/AGENTS.md(全局)"
                  )
                )
              )
            )
          )
        )
      );
    }

    // src/client/panel/MemePanel.js
    function MemePanel() {
      const h = react_default.createElement;
      const [memes, setMemes] = react_default.useState([]);
      const [tags, setTags] = react_default.useState([]);
      const [total, setTotal] = react_default.useState(0);
      const [q, setQ] = react_default.useState("");
      const [tagFilter, setTagFilter] = react_default.useState("");
      const [notice, setNotice] = react_default.useState("");
      const [busy, setBusy] = react_default.useState(false);
      const [edit, setEdit] = react_default.useState(null);
      const [memeRoot, setMemeRoot] = react_default.useState("");
      const [packId, setPackId] = react_default.useState("");
      const [packs, setPacks] = react_default.useState([]);
      const [remoteSubs, setRemoteSubs] = react_default.useState([]);
      const [pluginVersion, setPluginVersion] = react_default.useState("");
      const [rootNotice, setRootNotice] = react_default.useState("");
      const [panelTab, setPanelTab] = react_default.useState("library");
      const [remoteQuery, setRemoteQuery] = react_default.useState("");
      const [packView, setPackView] = react_default.useState("");
      const [scanning, setScanning] = react_default.useState(false);
      const [remoteBusy, setRemoteBusy] = react_default.useState(false);
      const [browseOpen, setBrowseOpen] = react_default.useState(false);
      const [browseList, setBrowseList] = react_default.useState(null);
      const [browseErr, setBrowseErr] = react_default.useState("");
      const [packDialog, setPackDialog] = react_default.useState("");
      const [packDraft, setPackDraft] = react_default.useState({ id: "", name: "", description: "" });
      const [packSaving, setPackSaving] = react_default.useState(false);
      const [packTouched, setPackTouched] = react_default.useState({});
      const [confirmBox, setConfirmBox] = react_default.useState(null);
      const [previewPack, setPreviewPack] = react_default.useState(null);
      const [marketResult, setMarketResult] = react_default.useState("");
      const importFileRef = react_default.useRef(null);
      const applySettingsRef = react_default.useRef(null);
      const applyRoot = (res) => {
        if (!res || !res.ok) return;
        setMemeRoot(res.memeRoot || "");
        setPackId(res.packId || "");
        setPacks(Array.isArray(res.packs) ? res.packs : []);
        setPluginVersion(res.pluginVersion || "");
        setRemoteSubs(Array.isArray(res.remoteSubs) ? res.remoteSubs : []);
        if (applySettingsRef.current) applySettingsRef.current(res);
      };
      const settings = usePanelSettings({ apiGet, apiPost, applyRoot, setRootNotice });
      applySettingsRef.current = settings.applySettingsFromRoot;
      const load = async (query, tagf) => {
        setBusy(true);
        try {
          const res = await apiGet({ q: query || "", tag: tagf || "" });
          if (res && res.ok) {
            setMemes(res.memes);
            setTags(res.tags);
            setTotal(res.total);
            if (Array.isArray(res.packs)) {
              setPacks((previous) => previous.map((p) => ({
                ...p,
                count: (res.packs.find((next) => next.id === p.id) || p).count
              })));
            }
            setNotice("");
          } else {
            setNotice("加载失败" + (res && res.error ? ": " + res.error : ""));
          }
        } catch (error) {
          setNotice("加载失败: " + (error && error.message ? error.message : String(error)));
        }
        setBusy(false);
      };
      const { trackJob, jobFor } = useRemoteJobs({
        apiPost,
        onNotice: setRootNotice,
        onJobDone: async () => {
          await load("", "");
          apiPost({ op: "getMemeRoot" }).then(applyRoot).catch(() => {
          });
        }
      });
      const upload = useUploadMeme({ apiPost, applyRoot, load, q, tagFilter, setNotice });
      react_default.useEffect(() => {
        apiPost({ op: "getMemeRoot" }).then(applyRoot).catch(() => {
        });
      }, []);
      react_default.useEffect(() => {
        load("", "");
      }, []);
      const startRemote = async (manifestUrl, pid) => {
        const url = String(manifestUrl || "").trim();
        if (!url) {
          setRootNotice("先填远程图库清单 JSON 地址");
          return;
        }
        setRemoteBusy(true);
        try {
          const res = await apiPost({ op: "subscribeRemote", manifestUrl: url, packId: pid || "" });
          if (res && res.ok) {
            trackJob(res);
            setRootNotice("「" + res.name + "」开始下载(" + res.total + " 张),完成后自动切换");
          } else {
            setRootNotice("订阅失败: " + (res && res.error || "未知错误"));
          }
        } catch (e) {
          setRootNotice("订阅失败: " + (e && e.message ? e.message : String(e)));
        }
        setRemoteBusy(false);
      };
      const startArchive = async (entry) => {
        const archiveUrl = String(entry && entry.archiveUrl || "").trim();
        if (!archiveUrl) {
          setRootNotice("该图库没有可下载的 ZIP 地址");
          return;
        }
        setRemoteBusy(true);
        setRootNotice("正在下载并校验「" + (entry.name || entry.id || "图库") + "」…");
        try {
          const res = await apiPost({
            op: "installRemoteArchive",
            archiveUrl,
            sha256: entry.sha256 || "",
            packId: entry.id || "",
            name: entry.name || "",
            version: entry.version || ""
          });
          if (res && res.ok) {
            trackJob(res);
            setRootNotice("「" + (entry.name || entry.id || "图库") + "」开始下载安装…");
          } else {
            setRootNotice("安装失败: " + (res && res.error || "未知错误"));
          }
        } catch (e) {
          setRootNotice("安装失败: " + (e && e.message ? e.message : String(e)));
        }
        setRemoteBusy(false);
      };
      const onExportPack = async (id, name) => {
        try {
          setRootNotice("正在导出…");
          await downloadPackZip(id);
          setRootNotice("已导出「" + (name || id) + "」的 ZIP");
        } catch (error) {
          setRootNotice(error.message || "导出失败，请重试");
        }
      };
      const onTogglePack = async (id, next) => {
        try {
          const res = await apiPost({ op: "setPackEnabled", packId: id, enabled: next });
          if (!res || !res.ok) throw new Error(res && res.error || "操作失败");
          applyRoot(res);
          setRootNotice(res.message || "");
        } catch (error) {
          setRootNotice(error.message || "操作失败");
        }
      };
      const onDeletePack = async (id) => {
        try {
          const res = await apiPost({ op: "deleteMemePack", packId: id });
          if (!res || !res.ok) throw new Error(res && res.error || "删除失败");
          applyRoot(res);
          if (packView === id) setPackView("");
          setRootNotice(res.message || "已删除");
          await load("", "");
        } catch (error) {
          setRootNotice(error.message || "删除失败");
        }
      };
      const onDeletePackPrompt = (row) => {
        setRootNotice("");
        setConfirmBox({
          title: "删除图库",
          lines: [
            "确认删除图库「" + (row.name || row.packId) + "」？",
            "该图库的目录和里面的图片都会被删掉，不可恢复。",
            ...row.packId === packId ? ["这是当前图库（编辑/上传写进的那个），删除后会自动切到别的图库。"] : [],
            ...row.builtin ? ["这是插件自带的内置图库，升级或重装插件后它会重新出现。"] : []
          ],
          confirmLabel: "删除",
          onConfirm: () => onDeletePack(row.packId)
        });
      };
      const onEditPack = async (id) => {
        const next = String(id || "").trim();
        if (!next) return;
        try {
          if (next !== packId) {
            const res = await apiPost({ op: "setPack", packId: next });
            if (!res || !res.ok) {
              setRootNotice("打开失败: " + (res && res.error || ""));
              return;
            }
            applyRoot(res);
          }
          setPackView(next);
          setQ("");
          setTagFilter("");
          await load("", "");
        } catch (e) {
          setRootNotice("打开失败");
        }
      };
      const openPreview = async (row) => {
        const entry = row.entry || {};
        const catalogImages = [
          ...entry.preview ? [entry.preview] : [],
          ...Array.isArray(entry.previews) ? entry.previews : []
        ];
        setPreviewPack({
          packId: row.packId || "",
          name: row.name || "",
          meta: row.meta || "",
          desc: row.desc || "",
          tags: row.tags || [],
          images: [...new Set(catalogImages)].filter(Boolean),
          total: Number(entry.count) || 0,
          loading: !!(row.downloaded && row.packId) || !!entry.manifestUrl
        });
        if ((!row.downloaded || !row.packId) && entry.manifestUrl) {
          try {
            const res = await apiPost({ op: "previewManifest", manifestUrl: entry.manifestUrl });
            if (res && res.ok && Array.isArray(res.urls) && res.urls.length) {
              setPreviewPack((cur) => cur && cur.packId === row.packId ? { ...cur, images: res.urls, total: Number(res.total) || res.urls.length, loading: false, fromPack: true } : cur);
              return;
            }
          } catch (e) {
          }
        }
        if (!row.downloaded || !row.packId) {
          setPreviewPack((cur) => cur && cur.packId === row.packId ? { ...cur, loading: false } : cur);
          return;
        }
        try {
          const res = await fetch(absAppPath("/dsh-memes-api?packId=" + encodeURIComponent(row.packId))).then((r) => r.json());
          const urls = res && Array.isArray(res.memes) ? res.memes.map((m) => m.url).filter(Boolean) : [];
          if (urls.length) {
            setPreviewPack((cur) => cur && cur.packId === row.packId ? { ...cur, images: urls.slice(0, 60), total: urls.length, loading: false, fromPack: true } : cur);
            return;
          }
        } catch (e) {
        }
        setPreviewPack((cur) => cur && cur.packId === row.packId ? { ...cur, loading: false } : cur);
      };
      const onScanPack = async () => {
        if (!packView || scanning) return;
        setScanning(true);
        try {
          const res = await apiPost({ op: "scanPack", packId: packView });
          setRootNotice(res && res.ok ? res.message || "扫描完成" : "扫描失败: " + (res && res.error || ""));
          if (res && res.ok) {
            if (Array.isArray(res.packs)) applyRoot(res);
            await load("", "");
          }
        } catch (e) {
          setRootNotice("扫描失败: " + (e && e.message ? e.message : String(e)));
        } finally {
          setScanning(false);
        }
      };
      const packIdOk = /^[a-z0-9][a-z0-9_-]{0,39}$/.test(packDraft.id.trim());
      const packNameOk = packDraft.name.trim().length > 0;
      const packDraftOk = packIdOk && packNameOk;
      const packBad = (key) => !!packTouched[key] && !(key === "id" ? packIdOk : packNameOk);
      const savePack = async () => {
        if (packSaving) return;
        setPackSaving(true);
        setRootNotice("正在新建图库…");
        try {
          const res = await apiPost({ op: "createMemePack", ...packDraft });
          if (!res || !res.ok) throw new Error(res && res.error || "操作失败");
          applyRoot(res);
          await load("", "");
          setQ("");
          setTagFilter("");
          setRootNotice("图库已新建并切换，可以开始添加图片");
          setPackDialog("");
        } catch (error) {
          setRootNotice(error.message || "操作失败，请重试");
        } finally {
          setPackSaving(false);
        }
      };
      const submitPack = async () => {
        if (packSaving) return;
        const pack = packs.find((p) => p.id === packId);
        if (!pack || !pack.count) {
          setRootNotice("空图库不能投稿，请先添加图片");
          return;
        }
        const params = new URLSearchParams({
          template: "submit-pack.yml",
          title: "[投稿] " + pack.name,
          name: pack.name,
          description: (pack.description || "") + "\n图片数量：" + pack.count + "\n图库 ID：" + pack.id
        });
        const issueUrl = "https://github.com/yyh-001/dsh-meme-packs/issues/new?" + params;
        const issueWindow = window.open("about:blank", "_blank");
        if (issueWindow) issueWindow.opener = null;
        setPackSaving(true);
        setMarketResult("");
        setRootNotice("正在导出投稿 ZIP…");
        try {
          await downloadPackZip(pack.id);
          setMarketResult(issueUrl);
          if (issueWindow && !issueWindow.closed) issueWindow.location.href = issueUrl;
          setPackDialog("");
          setRootNotice("已发起 ZIP 下载。请在 GitHub 投稿页登录，拖入下载的 ZIP，补充来源和许可后提交。尚未提交或收录；如果页面未打开，请点击下方链接。");
        } catch (error) {
          if (issueWindow && !issueWindow.closed) issueWindow.close();
          setRootNotice(error.message || "导出失败，请重试");
        } finally {
          setPackSaving(false);
        }
      };
      const browseFetch = async (path) => {
        const res = await apiPost({ op: "browse", path: path || "" });
        if (!res || !res.ok) throw new Error(res && res.error || "读取失败");
        return { path: res.path, parent: res.parent, entries: res.entries, breadcrumbs: res.breadcrumbs };
      };
      const browseTo = async (path) => {
        setBrowseErr("");
        try {
          setBrowseList(await browseFetch(path));
        } catch (e) {
          setBrowseErr("读取失败: " + (e && e.message ? e.message : String(e)));
        }
      };
      const onPickDir = async () => {
        setBrowseErr("");
        setBrowseList(null);
        try {
          setBrowseList(await browseFetch(String(settings.packsDirInput || "").trim()));
        } catch (e) {
          setRootNotice("打开目录浏览器失败: " + (e && e.message ? e.message : String(e)));
        }
        setBrowseOpen(true);
      };
      const onImportPack = (ev) => {
        const file = ev.target.files && ev.target.files[0];
        ev.target.value = "";
        if (!file) return;
        readFileAsBase64(file).then(async (b64) => {
          const name = String(file.name || "").replace(/\.zip$/i, "");
          setRootNotice("导入中…");
          try {
            const res = await apiPost({ op: "importMemePack", dataBase64: b64, name });
            if (res && res.ok) {
              applyRoot(res);
              setRootNotice(res.message || "导入成功");
              await load(q, tagFilter);
            } else {
              setRootNotice("导入失败: " + (res && res.error || ""));
            }
          } catch (e) {
            setRootNotice("导入失败");
          }
        }).catch(() => setRootNotice("读取文件失败"));
      };
      const doDeleteTag = async (tag) => {
        try {
          const res = await apiPost({ op: "deleteTag", tag });
          setNotice(res && res.ok ? "已删除分类,共 " + (res.deleted || 0) + " 张" : "删除失败: " + (res && res.error || ""));
          upload.setUpTag("");
          upload.setUpNewTag("");
          await load(q, tagFilter === tag ? "" : tagFilter);
        } catch (error) {
          setNotice("删除失败: " + (error && error.message ? error.message : String(error)));
        }
      };
      const onDeleteTag = (tagArg) => {
        const tag = tagArg || (upload.upTag === "__new__" ? "" : String(upload.upTag || "").trim());
        if (!tag) return;
        setConfirmBox({
          title: "删除分类",
          lines: ["确认删除分类「" + tagZh(tag) + " (" + tag + ")」？", "这个分类下的表情包会一起删掉，不可恢复。"],
          confirmLabel: "删除分类",
          onConfirm: () => doDeleteTag(tag)
        });
      };
      const onSaveEdit = async () => {
        if (!edit) return;
        try {
          const tag = edit.tag === "__new__" ? String(edit.newTag || "").trim().toLowerCase() : String(edit.tag || "").trim().toLowerCase();
          const res = await apiPost({
            op: "update",
            path: edit.path,
            tag,
            caption: String(edit.caption || ""),
            keywords: String(edit.keywords || "")
          });
          setNotice(res && res.ok ? "已保存" : "保存失败: " + (res && res.error || ""));
          setEdit(null);
          await load(q, tagFilter);
        } catch (error) {
          setNotice("保存失败: " + (error && error.message ? error.message : String(error)));
        }
      };
      const doDelete = async (m) => {
        try {
          const res = await apiPost({ op: "delete", path: m.path });
          setNotice(res && res.ok ? "已删除" : "删除失败: " + (res && res.error || ""));
          await load(q, tagFilter);
        } catch (error) {
          setNotice("删除失败: " + (error && error.message ? error.message : String(error)));
        }
      };
      const onDelete = (m) => {
        setConfirmBox({
          title: "删除表情包",
          lines: ["确认删除这张表情包？", m.path, "不可恢复。"],
          confirmLabel: "删除",
          onConfirm: () => doDelete(m)
        });
      };
      const curPack = packs.find((p) => p.id === packId) || null;
      const { mkQuery, discoverCards, libraryCards } = buildPackCards({
        packs,
        remoteDir: settings.remoteDir,
        remoteSubs,
        remoteQuery,
        jobFor,
        onTogglePack
      });
      return h(
        "div",
        { className: "meme-panel" },
        h(
          "div",
          { className: "mk-tabs", role: "tablist", style: { width: "100%", marginBottom: 2 } },
          h("button", {
            type: "button",
            role: "tab",
            "aria-selected": panelTab === "library" ? "true" : "false",
            className: "mk-tab" + (panelTab === "library" ? " on" : ""),
            onClick: () => setPanelTab("library")
          }, "图库", packs.length ? h("span", { className: "mk-tab-badge" }, "(" + packs.length + ")") : null),
          h("button", {
            type: "button",
            role: "tab",
            "aria-selected": panelTab === "market" ? "true" : "false",
            className: "mk-tab" + (panelTab === "market" ? " on" : ""),
            onClick: () => {
              setRootNotice("");
              setPanelTab("market");
            }
          }, "发现", discoverCards.length ? h("span", { className: "mk-tab-badge" }, String(discoverCards.length)) : null),
          h("button", {
            type: "button",
            role: "tab",
            "aria-selected": panelTab === "settings" ? "true" : "false",
            className: "mk-tab" + (panelTab === "settings" ? " on" : ""),
            onClick: () => setPanelTab("settings")
          }, "设置")
        ),
        panelTab === "library" ? h(
          "div",
          { key: "pane-library-" + (packView || "list"), className: "mk-tab-pane" },
          packView ? h(PackDetailView, {
            packView,
            curPack,
            total,
            memeRoot,
            memes,
            tags,
            q,
            setQ,
            tagFilter,
            setTagFilter,
            busy,
            scanning,
            notice,
            edit,
            setEdit,
            uploadOpen: upload.uploadOpen,
            setUploadOpen: upload.setUploadOpen,
            onCloseUpload: upload.closeUploadModal,
            upFile: upload.upFile,
            upPreview: upload.upPreview,
            upTag: upload.upTag,
            setUpTag: upload.setUpTag,
            upNewTag: upload.upNewTag,
            setUpNewTag: upload.setUpNewTag,
            upCaption: upload.upCaption,
            setUpCaption: upload.setUpCaption,
            upKeywords: upload.upKeywords,
            setUpKeywords: upload.setUpKeywords,
            uploading: upload.uploading,
            recognizing: upload.recognizing,
            fileRef: upload.fileRef,
            onBack: () => {
              setPackView("");
              setRootNotice("");
            },
            onLoad: load,
            onScanPack,
            onPickFile: upload.onPickFile,
            onDropFile: upload.onDropFile,
            onRecognize: upload.onRecognize,
            onConfirmUpload: upload.onConfirmUpload,
            onSaveEdit,
            onDelete,
            onDeleteTag
          }) : h(LibraryTab, {
            libraryCards,
            packId,
            curPack,
            packSaving,
            uploading: upload.uploading,
            remoteBusy,
            importFileRef,
            onOpenCreatePack: () => {
              setPackDraft({ id: "pack-" + Date.now().toString(36), name: "", description: "" });
              setPackTouched({});
              setPackDialog("create");
            },
            onImportPack,
            onExportPack,
            onOpenSubmitPack: () => {
              setRootNotice("");
              setPackDialog("submit");
            },
            onEditPack,
            onDeletePackPrompt,
            onStartArchive: startArchive,
            onStartRemote: startRemote
          })
        ) : null,
        panelTab === "market" ? h(
          "div",
          { key: "pane-market", className: "mk-tab-pane" },
          h(DiscoverTab, {
            remoteQuery,
            setRemoteQuery,
            mkQuery,
            remoteDir: settings.remoteDir,
            remoteDirLoading: settings.remoteDirLoading,
            remoteDirCached: settings.remoteDirCached,
            remoteDirError: settings.remoteDirError,
            discoverCards,
            remoteBusy,
            onReloadDir: settings.loadRemoteDir,
            onStartArchive: startArchive,
            onStartRemote: startRemote,
            onOpenPreview: openPreview
          })
        ) : null,
        panelTab === "settings" ? h(
          "div",
          { key: "pane-settings", className: "mk-tab-pane" },
          h(SettingsTab, { ...settings.settingsTabProps, onPickDir })
        ) : null,
        rootNotice ? h("div", { className: "notice" }, rootNotice) : null,
        marketResult ? h("a", { href: marketResult, target: "_blank", rel: "noopener noreferrer" }, "打开 GitHub 投稿页") : null,
        h(
          "div",
          { className: "meme-footer" },
          pluginVersion ? h("span", { title: "当前运行的 dsh-meme 版本(读自插件包 package.json)" }, "v" + pluginVersion) : null,
          pluginVersion ? h("span", null, "·") : null,
          h("span", null, "觉得好用？"),
          h("a", { href: "https://github.com/yyh-001/dsh-meme", target: "_blank", rel: "noopener noreferrer" }, "⭐ 去 GitHub 点个 Star"),
          h("span", null, "·"),
          h("a", { href: issueFormUrl(pluginVersion), target: "_blank", rel: "noopener noreferrer" }, "💬 反馈建议 / 提 issue")
        ),
        h(PackDialogModal, {
          packDialog,
          packDraft,
          setPackDraft,
          packTouched,
          setPackTouched,
          packSaving,
          packDraftOk,
          packBad,
          rootNotice,
          onClose: () => setPackDialog(""),
          onSavePack: savePack,
          onSubmitPack: submitPack
        }),
        h(PackPreviewModal, { previewPack, onClose: () => setPreviewPack(null) }),
        h(ConfirmDialog, { confirmBox, onClose: () => setConfirmBox(null) }),
        h(DirBrowserModal, {
          open: browseOpen,
          browseList,
          browseErr,
          onBrowseTo: browseTo,
          onSelect: (path) => settings.onSavePacksDir(path),
          onClose: () => setBrowseOpen(false)
        })
      );
    }

    // src/client/entry.js
    var inject = ["slots", "workspaces"];
    function apply(ctx) {
      const styleEl = createOwnedStyle(PANEL_CSS);
      ctx.effect(() => () => {
        styleEl.remove();
      }, "dsh-expression-entry: styles");
      const pickerStyle = createOwnedStyle(PICKER_CSS);
      ctx.effect(() => () => {
        pickerStyle.remove();
      }, "dsh-expression-entry: meme-picker styles");
      const zoomStyle = createOwnedStyle(ZOOM_CSS);
      ctx.effect(() => () => {
        zoomStyle.remove();
      }, "dsh-expression-entry: zoom styles");
      const layoutStyle = createOwnedStyle(LAYOUT_CSS);
      ctx.effect(() => () => {
        layoutStyle.remove();
      }, "dsh-expression-entry: meme layout styles");
      const disposeZoom = installMemeZoom();
      ctx.effect(() => () => {
        disposeZoom();
      }, "dsh-expression-entry: zoom overlay");
      installMemeDecorator(ctx);
      const slots = ctx.get("slots");
      if (slots === void 0) return;
      slots.inject("settings.section", () => slots.register(
        { name: "settings.section", id: "memes", order: 25, label: "表情包" },
        () => react_default.createElement(MemePanel, { ctx })
      ));
      slots.inject("plugins.bundle.config", () => slots.register(
        { name: "plugins.bundle.config", key: "dsh-meme" },
        () => react_default.createElement(MemePanel, { ctx })
      ));
      const store = makeMemeStore();
      const MemeButton = makeMemeButton(store);
      slots.inject("conversation.input.left", () => slots.register(
        { name: "conversation.input.left", id: "meme-picker", order: 5, label: "表情包" },
        () => react_default.createElement(MemeButton)
      ));
      slots.inject("conversation.input.overlay", () => slots.register(
        { name: "conversation.input.overlay", id: "meme-picker", order: 5, label: "表情包" },
        (props) => react_default.createElement(MemeBoardGate, {
          store,
          inputActions: props.inputActions,
          useInput: props.useInput,
          sessionId: props.sessionId,
          getConversation: () => ctx.get("conversation")
        })
      ));
    }
    var __test = {
      apiGet,
      apiPost,
      APP_BASE,
      absAppPath,
      detectAppBase,
      escapeCssUrl,
      cssUrl,
      foldCaption,
      looseCaption,
      splitDescTokens,
      buildMemeIndex,
      buildMemeSearch,
      matchDesc,
      compareVersions,
      recentCaptionUrls,
      recordRecentCaption,
      syncRecentCaptionUrls,
      dedupeMemeImages,
      setMemeLayoutMode,
      createOwnedStyle,
      STYLE_OWNER_ID,
      installMemeZoom,
      packOfUrl,
      pickerTagCounts,
      pickerFilter,
      fitPanelHeight,
      naturalPanelHeight,
      pickerHeightCap,
      topProbeHeight,
      fitResizeKey,
      panelVisibleTop,
      previewPosition,
      alignPreviewElement,
      liveCellRect,
      inKeepZone,
      uniqueKeys,
      createPickerLayoutController,
      MEME_ATTACH_TYPES,
      MEME_ATTACH_MAX_BYTES,
      memeAttachmentName,
      memeAttachmentFile,
      attachMemeDraft,
      fetchMemeAttachment,
      imageCandidates: imageCandidates2,
      imageUrl: imageUrl2,
      imageProvider,
      MemeRemoteImage,
      remoteImageOk,
      remoteImageBad,
      MemeBoardGate,
      MemeBoardBody,
      PickerGrid,
      HoverPreview,
      useSettingAction,
      useRemoteJobs
    };
    if (module.exports && typeof module.exports === 'object' && !(Symbol.toStringTag in module.exports)) {
      Object.defineProperty(module.exports, Symbol.toStringTag, { value: 'Module' })
    }
    return module.exports
  }
})() })
