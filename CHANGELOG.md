# Changelog

All notable changes to `dsh-meme` are documented in this file.

## [0.2.1] - 2026-12-16

- **兼容同装的旧版表情包插件**：旧包 `dsh-expression@0.1.27` / `dsh-meme@0.1.52` 会在 `system-prompt/assemble` 中注入缺少 `order` 的同名 section，在 DSH `0.3.0-rc.x` 上触发 `session event "system/message" carries non-JSON-serializable data`、整轮对话失败。`system-prompt/assemble` 现在会清洗其它插件留下的 section：为缺失/非有限 `order` 补安全数值、剔除 `undefined` 属性、去重，并用当前设置生成的陪伴段替换旧版同名段；即使旧包仍同装（或 `promptEnabled=false`）也不会再让会话崩溃。

## [0.2.0] - 2026-12-09

A major architecture, retrieval, UI/UX, and curation milestone building on `v0.1.86` while keeping **zero third-party runtime dependencies** and strict Windows zero-file-lock compatibility.

### Highlights

- **Modular Architecture & Deterministic Client Build**
  - Refactored monolithic `index.js` (3,261 → ~232 lines, preserving all 18 exports), `memes.js` (1,185 → 70 lines, preserving all 39 exports), and `client.js` (3,990 lines → modular `src/client/` bundled deterministically via dev-only `esbuild` with `npm run check:client` CI gate).
  - Introduced `PackRegistry` zero-long-handle in-memory snapshot cache, `SettingsStore` atomic writes + mtime cache, and transactional SQLite batch writes (`PRAGMA user_version` v1 → v2 lossless migration adding `use_when`, `ocr_text`, `phash`, and `meme_embeddings`).
- **L1–L3 Retrieval Upgrade + Optional L4 Embedding Hybrid Search**
  - **L1**: Automatic per-`(pack, tag)` boilerplate template denoising (`src/server/search/denoise.js`).
  - **L2**: Multi-field weighted scoring (`caption`, `keywords`, `use_when`, `ocr_text`, `filename`), IDF weighting, 85+ colloquial Chinese synonym bridges, character 2-gram fallback, and soft Top-K cross-pack diversity.
  - **L3**: `ExposureTracker` recency decay and cold-start fairness boost.
  - **L4 (Optional, Off by Default)**: OpenAI-compatible & local Ollama/vLLM/LM Studio `/v1/embeddings` client with incremental `Float32Array` BLOB cache per pack, RRF fusion in `send_meme` (`searchAsync`), connection test & incremental sync UI, API key never echoed raw, and automatic zero-overhead fallback to L1–L3 when disabled or unreachable.
  - Added self-contained golden retrieval CI gate (`test/retrieval-ci-gate.test.mjs`) and offline benchmark (`scripts/bench-retrieval.mjs`).
- **UI/Motion Overhaul, Fast Picker UX & Bilingual i18n**
  - Upgraded both the DSH client (`MemeBoard` / `MemePanel`) and standalone `panel.html` with native `--dsw-alias-*` light/dark theme tokens, tactile spring motion, full `prefers-reduced-motion` compliance, skeleton loaders, grouped settings cards, drag-and-drop upload, and keyboard lightbox.
  - Added **All / Recent (LRU 24) / Pinned** quick-picker tabs (`★` / `Alt+Click` / `P` without accidental send) and full arrow-key grid navigation (`Arrow*` / `Home` / `End` / `Escape`) while preserving `MemeBoardGate` 0-rerender when closed.
  - Added **multi-file batch upload with concurrency-2 AI recognition queue**, **Pack Health Audit & safe auto-fix modal** (detects orphans, unindexed files, boilerplate ratio, short captions, duplicate hashes, stale vectors; never auto-deletes duplicate files), and **one-click sanitized diagnostics export**.
  - Added live **Chinese / English (`zh` / `en`) i18n** (`src/shared/i18n.js`, `locale/{zh,en}.json`).
- **Delivery, Security & Hygiene**
  - Added `dshRemote` / `remoteImage` tool-result attachment delivery (`test/remote-image.test.mjs`).
  - Hardened ZIP bomb bounds/offset validation, SSRF private-IP/redirect blocking, LAN admin-only operation gating (`LAN_ADMIN_ONLY_OPS`), `adminDb` cleanup on plugin unload, and fixed `panel.html` `sel.innerHTML` XSS.
  - Removed obsolete `cordis/` and `entry/` directories; added `.gitattributes` (LF) and GitHub Actions CI (`ci.yml` on Node 22 & 24).
  - Updated default click-to-send behavior (`pickerAttachImage` defaults to `false`, sending `[表情: caption]` marker unless raw-image attachment is explicitly enabled).
- **Issue Fixes (#82, #83, #84, #86)**
  - **#84**: Cleaned timestamp/digit/hash noise out of `file_name` matching, enforced ASCII word-boundary matching (preventing `ai` from matching `tag=daily` / `maid` and `37` from matching timestamp filenames), and tightened long-phrase bigram & synonym anchor thresholds.
  - **#83**: Enabled Windows multi-drive navigation in `browse` API & `DirBrowserModal` (drive quick-switch bar, virtual `此电脑 / This PC` root above drive roots, bare drive normalization `D:` → `D:\`).
  - **#86**: Hardened non-Web / QQBot prompt & tool instructions across all proactive gears (`off`/`auto`/`active`/`always`) to prevent `[表情: ...]` marker leakage in QQBot / `@zaofan/dsh-qqbot`, and added read-only `dshMeme.resolveCaption()` for zero-coupling outbound extensions.
  - **#82**: Added a direct **Upload Images** primary button on the Library tab and clarified `Import Pack (ZIP)`.
- **Community PRs & Final UX Polish (#87, #88, #89, #90, #92)**
  - **#87**: React-safe chat meme decorator (never detaches React `TextNode` via `replaceChild`, skips `[data-streaming="true"]` and auto-scans on stream completion, preserves non-text media containers, 4s-cooldown silent index refresh on unresolved misses).
  - **#88**: Inherit `DSH_HOME` data directory (`DSH_MEME_HOME > DSH_HOME > ~/.dsh`) and delegate HTTP auth to host `connection.requestRejection(req)` when available, with safe fallback to local `hostGuard`.
  - **#89**: Automatic per-Provider / Model pack bindings (`*` wildcard support with linear zero-ReDoS matcher, `override` / `append` modes, optional custom companion prompt, per-agent `WeakMap` session isolation, and `LAN_ADMIN_ONLY_OPS` protection for `savePackBindings`).
  - **#90**: Added `inplace` ("原地插入") chat sticker layout mode with live relayout across `inline` / `stacked` / `inplace`.
  - **#92**: Extended `learn_meme` with local `filePath` ingestion (dual path + `realpath` sensitive-directory/UNC/macOS `/private` blocking, `openSync`+`fstatSync` 1B–8MB regular-file & magic-byte validation) and optional custom user `packId`/`packName` creation while keeping default fallback to 「我的收藏」 and strictly blocking bundled/subscribed read-only packs.
  - **Quick Picker UX**: Persisted last selected tab (`All / Recent / Pinned`) across reopen & reload, added configurable **Hover Enlarged Preview** toggle (off by default to keep adjacent stickers unobstructed), and locked picker height across tab switches.

## [0.1.86] - 2026-11-23

- Bundled `.dsh/skills/dsh-meme-maintenance` skill into npm package (#76).
- Fixed first-open picker height jump 180 → 292 (#77).
- Aligned companion prompt section order with DSH `0.2.3-alpha.2` (#78) and OneBot test isolation.
