<p align="center">
  <img src="./docs/hero-banner-v4.jpg" alt="dsh-meme — find it, send it, learn it" width="880" />
</p>

<p align="center">
  A meme plugin for <a href="https://github.com/deepseek-ai/deepseek-harness">DeepSeek Harness</a> —<br />
  one-click sending from the composer, mood-aware AI replies, and packs you can grow or install from the marketplace.
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-meme"><img src="https://img.shields.io/npm/v/dsh-meme?label=npm&color=4D6BFE&style=flat-square" alt="npm version" /></a>
  <img src="https://img.shields.io/badge/Node-%E2%89%A522.13-4D6BFE?style=flat-square" alt="Node ≥ 22.13" />
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-4D6BFE?style=flat-square" alt="MIT" /></a>
  <br />
  <img src="https://img.shields.io/npm/dm/dsh-meme?label=downloads&color=4D6BFE&style=flat-square" alt="npm downloads" />
  <img src="https://img.shields.io/github/stars/yyh-001/dsh-meme?label=stars&color=4D6BFE&style=flat-square" alt="Stars" />
  <img src="https://img.shields.io/github/forks/yyh-001/dsh-meme?label=forks&color=4D6BFE&style=flat-square" alt="Forks" />
</p>

<p align="center">
  <samp><a href="https://yyh-001.github.io/dsh-meme/">Pack showcase</a> · <a href="https://github.com/yyh-001/dsh-meme-packs">Pack marketplace</a> · <a href="./docs/ROADMAP.md">Roadmap</a> · <a href="./CHANGELOG.md">Changelog</a> · <a href="https://github.com/yyh-001/dsh-meme/issues/new/choose">Report an issue</a> · <a href="./README.md">中文</a> · <strong>English</strong></samp>
</p>

> [!IMPORTANT]
> **dsh-meme is a DeepSeek Harness plugin, not a standalone app.**  
> Install DSH first, then add the plugin through the marketplace or CLI into a profile. It is a community open-source project, not an official DeepSeek product.

## Features

- 😊 **Fast picker & keyboard flow** — open 😊 beside the composer for **All / Recent (LRU 24) / Pinned** tabs, pack & mood filters, and full arrow-key grid navigation (`↑↓←→` / `Home` / `End` / `Esc`; pin with `★` / `Alt+Click` / `P`). Clicking sends the `[表情: caption]` marker by default (attaching the raw image for the model can be enabled in settings); turning off “Click to send” inserts at the caret instead.
- 🎭 **High-recall search & proactive memes** — built-in L1–L3 hybrid retrieval (pack boilerplate denoising, colloquial synonym bridging, cross-pack diversity & exposure fairness) plus **optional L4 Embedding semantic search** (off by default; works with OpenAI-compatible & local Ollama endpoints and falls back cleanly to L1–L3 on error). Four proactive levels (off / by mood / active / every turn) with editable prompt.
- 📱 **IM / mobile / Remote** — native image delivery via dsh-im (QQ / WeChat / Feishu), OneBot, qqbot, and DSH Remote clients; optional LAN IP access for phones (off by default, with admin operations still restricted to loopback/trusted proxies). “QQ send size” shrinks the IM copy to 200–450 px.
- 🧠 **Learn & batch upload** — upload in chat and ask the AI to save it, or drag-and-drop multiple files in the panel with a **concurrent AI recognition queue**; dropping files into a pack folder and clicking “Scan” keeps animated GIFs intact.
- 🗂️ **Organize & pack health audit** — `meme_list` / `meme_update` for AI-assisted organization, plus a **Pack Health Audit & safe auto-fix** modal (checks orphans, unindexed files, boilerplate captions, duplicate hashes, stale vectors — never auto-deletes duplicates).
- 📦 **Manage, bilingual UI & diagnostics** — independent pack switches, ZIP import/export, marketplace installs, live **Chinese / English (i18n)** switching, and one-click sanitized diagnostics export.
- 🚀 **Ready to use** — Big Fat Fish (24 images) included, **zero third-party runtime dependencies**, Node's built-in SQLite (automatic lossless migration to Schema v2); QQ resizing is optional.

## Promo video

<p align="center">
  <a href="https://www.bilibili.com/video/BV1ZWnF6EEAa">
    <img src="./docs/promo-video-cover.jpg" alt="dsh-meme promo video (Bilibili)" width="720" />
  </a>
  <br />
  <a href="https://www.bilibili.com/video/BV1ZWnF6EEAa">▶ Watch on Bilibili (56s)</a>
</p>

## Install

Requires **Node.js ≥ 22.13.0**.

| Method | How |
| --- | --- |
| Marketplace (recommended) | DSH → **Plugins → Add plugin**, enter `dsh-meme`, and install |
| CLI | `dsh plugin --profile web add dsh-meme` (replace `web` with the target profile) |

Once installed, 😊 appears beside the composer in any conversation. The old package name `dsh-expression` is deprecated; its internal plugin ID is retained for compatibility.

> **Upgrading from old versions**: if the profile still contains the legacy `dsh-expression` package (e.g. `0.1.27`) or an old `dsh-meme` (`< 0.1.86`), uninstall them before installing the latest `dsh-meme`. Those packages inject prompt sections without `order`; on DSH `0.3.0-rc.x` they make every turn fail with `session event "system/message" carries non-JSON-serializable data`. The latest `dsh-meme` also repairs/deduplicates sections left by old packages during assembly, but the legacy package is unmaintained and should be removed.

## Screenshots

<p align="center">
  <img src="./docs/chat-example.png" alt="Meme exchange: the user teases Big Fat Fish, and the AI replies with a meme" width="820" />
  <br />
  You send one, the AI replies with one
</p>

<p align="center">
  <img src="./docs/quick-picker.png" alt="Composer picker with search, pack and mood filters" width="600" />
  <br />
  Search, pack and mood filters
</p>

## Manage packs

Open **设置 (Settings) → 表情包 (Memes)**:

- **Packs (图库)** — independent enable switches, image counts & disk size, category filtering, **multi-file drag-and-drop batch upload with AI recognition queue**, and a **Pack Health** modal for auditing/safely fixing orphans and unindexed images; plus Scan, create, ZIP import/export, submit, delete and update.
- **Discover (发现)** — preview marketplace packs and install them (Release ZIPs verify SHA-256).
- **Settings (设置)** — grouped cards for scan directory, proactive memes & prompt, send mode, recognition model, **optional L4 Embedding semantic search** (connection test + incremental sync), QQ send size, layout, **UI language (zh / en)**, LAN access, `AGENTS.md`, and **one-click sanitized diagnostics**.

<details>
<summary>Settings screenshots</summary>

<p align="center">
  <img src="./docs/panel-library.png" alt="Installed packs with independent enable switches" width="631" />
</p>

<p align="center">
  <img src="./docs/panel-discover.png" alt="Discover page with marketplace pack previews" width="631" />
</p>

<p align="center">
  <img src="./docs/panel-settings.png" alt="Settings page with send mode, proactive memes and pack directory" width="631" />
</p>

</details>

The default scan directory is `~/.dsh/meme-packs`; settings live in `~/.dsh/dsh-expression.json` and survive upgrades. Send mode only affects the AI (automatic follows the channel / text-only / image requires a real send); proactive memes apply only in automatic mode and take effect in a new session; an empty recognition model follows the default; QQ send size is off by default and sends a 200–450 px IM copy while Web keeps the original.

## Troubleshooting

- **QQ renders memes as stretched photos** — turn on “QQ send size” and pick 300 px (200–450 works best). Scaling needs sharp, which dsh-im bundles; without it the original image is sent.
- **Update failed / plugin disappeared** — click **Retry** in the marketplace; if it still fails, quit DSH completely and update again, or run `pnpm add dsh-meme@latest` in the profile directory. Packs and settings live in `~/.dsh` and survive reinstalls.
- **Restrictive network / marketplace unavailable** — click **Retry**, then switch **Catalog source** to **Mirrors**.
- **Phone / LAN / reverse proxy / sub-path** — turn on **Allow LAN access** for LAN IPs; a reverse-proxy domain needs an explicit trusted host (`DSH_MEME_TRUSTED_HOSTS` or `allowedHosts`, including wildcards such as `*.trycloudflare.com`); sub-path deployments are detected automatically since 0.1.77.

See the [troubleshooting guide](https://github.com/yyh-001/dsh-meme/blob/main/docs/troubleshooting.en.md) for details.

## Share your own pack

Create a pack, add images, click **导出 (Export)** and send the ZIP; friends install it with **导入图库 (Import pack)**. To join the marketplace, click **投稿 (Submit)** and attach the ZIP with image sources and licence details. Use the plugin's exported ZIP — GitHub's “Download ZIP” is a source archive.

## Tools and extensions

| Tool | Usage |
| --- | --- |
| `send_meme` | `tag` samples a mood bucket, `query` searches captions/keywords/file names; candidates carry `path`, plus `absPath` for IM |
| `learn_meme` | Saves the latest user image by default; also accepts `attachmentId` / `imageUrl` |
| `meme_list` | Read-only listing across enabled packs by keyword/category/pack |
| `meme_update` | Change one image's category/caption/keywords (index only) |

```text
send_meme tag=happy
send_meme query="猫 比心"
meme_list tag=work
meme_update path="/home/you/.dsh/meme-packs/work/a.jpg" caption="加班到趴桌"
```

Mood buckets: `happy` / `angry` / `sad` / `shy` / `confused` / `daily`. The model should copy a candidate's `[表情: caption]` verbatim; sending rules, path conventions and the GIF-flattening caveat are in [AGENTS.md](./AGENTS.md).

### IM delivery

Through [dsh-im](https://github.com/xmanrui/dsh-im), candidates carry absolute paths and the model calls `dsh_im_return_file`; Web chats keep `[表情: caption]`. [dsh-companion](https://github.com/yyh-001/dsh-companion) also provides QQ delivery; with [dsh-qq-onebot](https://github.com/2710586329/dsh-qq) the model calls `qq_send_image(file=...)` instead, detected automatically from its session ledger with no extra setup.

### Official QQ bot

<details>
<summary>dsh-qqbot setup (expand)</summary>

For [dsh-qqbot](https://github.com/tencent-connect/dsh-qqbot) sessions, candidates carry `absPath` for `qqbot_send_file`'s `file_path`. Its path allowlist needs your pack directories:

```yaml
# the qqbot profile's cordis.patch.yml (or Settings → QQ bot)
- id: im-qqbot
  config:
    sendFile:
      extraRoots:
        - C:\Users\<you>\.dsh\meme-packs
        - C:\Users\<you>\.dsh\profiles\<profile>\node_modules\dsh-meme\memes
```

Replace `C:\Users\<you>` with `~` on Linux/macOS; include the bundled pack's path too.

If you use the community [`@zaofan/dsh-qqbot`](https://github.com/zaofan-make/dsh-qqbot) plugin, `dsh-meme` instructs the model not to emit raw `[表情: ...]` markers in QQ replies. To combine text and a sticker into a single QQ message bubble without coupling either core plugin, add a tiny outbound extension under `<dataRoot>/.qqbot-extensions/outbound/` that calls `ctx.get('dshMeme').resolveCaption(...)` and rewrites `[表情: ...]` into `[MEDIA:image|<absPath>]`.

</details>

### Read-only meme service for other plugins

Other plugins in the same process can call `ctx.get('dshMeme')` (read-only): `packs()` lists enabled packs, and `search()` / `pick()` return absolute `path`s by `query` and `tag`, with real category counts on a miss. See the [remote pack specification](./docs/remote-pack-spec.md) for custom catalogs.

## Development

The server is plain ESM with no build step; the client source under `src/client/` compiles deterministically into `client.js` using `esbuild` as a dev-only dependency (runtime dependencies remain zero). Clone the repository and run checks and tests:

```sh
git clone https://github.com/yyh-001/dsh-meme.git
cd dsh-meme
npm install          # dev-only esbuild (needed when editing src/client/)
npm run build:client # rebuild client.js after editing src/client/
npm run check:client # verify client.js matches src/client/
npm test             # Node built-in runner (includes golden retrieval CI gate)
```

Tests use Node's built-in runner (`node --test test/*.test.mjs`) and both `npm run check:client` and `npm test` should pass before release. With a `link:` install into a profile, restart DSH to pick up changes. Agent-facing conventions live in [AGENTS.md](./AGENTS.md) and the long-term roadmap in [docs/ROADMAP.md](./docs/ROADMAP.md).

## Community & feedback

- Check the [troubleshooting guide](https://github.com/yyh-001/dsh-meme/blob/main/docs/troubleshooting.en.md) first, then [open an issue](https://github.com/yyh-001/dsh-meme/issues/new/choose).
- Chat: [QQ group 1 (full)](https://qm.qq.com/q/7AD2g70HqS) · [QQ group 2 for dsh plugins](https://qm.qq.com/q/HCtId2UY4q)
- Version history: [npm](https://www.npmjs.com/package/dsh-meme?activeTab=versions).

## Related projects

- [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) — the upstream agent platform
- [dsh-im](https://github.com/xmanrui/dsh-im) — QQ / WeChat / Feishu IM bridge that delivers memes as native images
- [dsh-meme-packs](https://github.com/yyh-001/dsh-meme-packs) — downloadable packs and a machine-readable catalog
- [dsh-companion](https://github.com/yyh-001/dsh-companion) — companion-mode plugin with an optional QQ channel
- [dsh-qq-onebot](https://github.com/2710586329/dsh-qq) — OneBot 11 / NapCat QQ channel; dsh-meme detects it and sends native images
- [agent-expression](https://github.com/yyh-001/agent-expression) — a local skill with the same pack idea, for OpenClaw / Hermes / Cursor

## License

Code is licensed under [MIT](./LICENSE). Check each bundled, marketplace or third-party pack for image provenance and usage rights.
