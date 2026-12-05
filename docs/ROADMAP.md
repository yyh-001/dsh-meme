# dsh-meme 产品与工程演进路线图（Roadmap）

> **文档状态**：Canonical Roadmap（已落地 `v0.2.0` 全量演进里程碑，持续面向 `v0.3.x` → `v1.0` 演进）  
> **适用范围**：核心插件仓库 [`dsh-meme`](../README.md) 及伴生生态 [`dsh-meme-packs`](https://github.com/yyh-001/dsh-meme-packs) / [`agent-expression`](https://github.com/yyh-001/agent-expression)

---

## 1. 现状基线（v0.1.x → v0.2 起点）

经历 86 个小版本迭代以及 `v0.1.86` 后的系统性重构（`e490d85..a77536a` 及同步推进的 UI/动效焕新），`dsh-meme` 已经完成从「功能验证期单文件插件」到「高可靠模块化工程基座」的跃迁，为下一阶段的产品化与生态扩张打下坚实底座：

| 维度 | 当前基线能力 | 关键量化指标 / 工程证据 |
| --- | --- | --- |
| **依赖与交付形态** | 纯 Node ≥ 22.13 原生 ESM + 内置 `node:sqlite`，**零第三方运行依赖**；`sharp` 为可选缩图能力，`esbuild` 仅作开发期客户端构建器 | 运行依赖 **0**；npm 打包产物 **146 files / 4.07 MB**（不含 `src/client/`、`test/`、`scripts/`） |
| **模块化代码架构** | 告别 3,990 行 `client.js`、3,261 行 `index.js` 与 1,185 行 `memes.js` 巨石；拆分为 `src/shared/`（3 模块）、`src/server/`（39 模块，8 大领域）、`src/client/`（28 模块 → 确定性产物 `client.js`） | [`index.js`](../index.js) 降至 **224 行**（18/18 导出兼容）；[`memes.js`](../memes.js) 降至 **70 行**（39/39 导出兼容）；CI 强门禁 `npm run check:client` |
| **存储与 I/O 性能** | [`PackRegistry`](../src/server/storage/pack-registry.js) 实现 **零长只读句柄** 内存快照缓存（ADR-002）；[`SettingsStore`](../src/server/config/settings-store.js) 支持 `mtimeMs` 缓存与原子写；[`runInTransaction`](../src/server/storage/sqlite-store.js) 事务化批写 | Windows 市场更新零 `EPERM`（[`update-lock.test.mjs`](../test/update-lock.test.mjs)）；`/dsh-memes/*` $O(1)$ 白名单 + 异步读 + `ETag/304`；`?packId=all` 消除 2,000+ 次同步 `statSync` |
| **L1+L2+L3 检索引擎** | L1 同 `(pack, tag)` 模板词去噪（[`denoise.js`](../src/server/search/denoise.js)）+ L2 多字段加权/IDF/85 组口语同义词桥接/逐词 2-gram/软 Top-K 跨库多样性（[`search.js`](../src/server/search/search.js)）+ L3 `ExposureTracker` 曝光衰减与冷启动加权 | 在 22 库 1,330 张真实图（[`bench-retrieval.mjs`](../scripts/bench-retrieval.mjs)）实测：总召回 **82.2% → 100.0%**，口语召回 **60.0% → 100.0%**，语义精准度 **47.4% → 92.4%**（严格 45.2%），大包垄断份额 **51.4% → 24.3%**，5 轮唯一曝光 **149 → 252 / 320**，平均延迟 **2.5–3.1 ms/query** |
| **多渠道投递与服务** | 统一覆盖 Web、`dsh-im`（14 个 IM 渠道）、`dsh-qq-onebot`（账本精确识别 + QQ 缩图）、`dsh-qqbot`、`dsh-companion`、`dshRemote` 远程客户端出图；提供 `ctx.provide('dshMeme')` 只读服务（[`meme-service.js`](../src/server/search/meme-service.js)） | 4 个核心工具（`send_meme` / `learn_meme` / `meme_list` / `meme_update`）在无 WebServer 的无头 profile 下独立可用；渠道识别统一收口至 [`channel.js`](../src/server/delivery/channel.js) |
| **安全防线** | ZIP Bomb 体积与偏移边界校验、SSRF 私网/重定向拦截、上传 8MB + 魔数校验、实例级 `HostGuard`、LAN 权限分层（ADR-003，[`security.js`](../src/server/http/security.js) 中 9 个高危管理 op 默认限回环/可信反代） | `adminDb` 接入 `ctx.effect` 卸载释放；[`panel.html`](../panel.html) 修复未转义 `innerHTML` |
| **UI 与动效焕新** | 全面适配 DSH `--dsw-alias-*` 亮/暗双色原生主题与 `prefers-reduced-motion`；快捷面板触感弹簧动效、骨架屏、格子键盘聚焦；设置页 4 组卡片化分组、拖拽上传、灯箱缩放徽章与快捷键；独立兜底页 `panel.html` 同步升级 | 客户端拆出 `MemeBoardGate`（关闭面板时打字 **0 重渲染**）、独立 `HoverPreview`（划过网格 **0 全表重算**） |
| **测试与上游生态** | Node 内置 test runner 驱动全量回归（含自包含检索黄金评测 CI 门禁）；GitHub Actions [`ci.yml`](../.github/workflows/ci.yml) 在 Node 22 & 24 双版本运行；上游图库仓库 [`dsh-meme-packs`](https://github.com/yyh-001/dsh-meme-packs) 已初具规模并接入去噪/体检脚本 | **515 测试用例 100% 通过**（~12.7s）；市场已收录 **22 套图库 / 1,330 张表情 / 469.2 MB**（其中前 3 套动图大包占 **376.3 MB / 80.2%**） |

---

## 2. 产品愿景与核心定位

> **核心定位**：将 `dsh-meme` 从单一的「DSH 表情包插件」，演进为 **“跨通道、零摩擦的 AI 表达与视觉共情层（Cross-Channel, Zero-Friction AI Expression & Visual Empathy Layer）”**。

在 AI 对话从“工具问答”走向“长周期陪伴与群聊协作”的过程中，文字之外的视觉反应（表情、动图、角色梗图）是建立情绪张力与人设一致性的关键介质。围绕这一愿景，产品演进锚定四大支柱：

1. **找得准（Precision & Context）**：不仅匹配字面关键词，更理解口语梗、图内台词（OCR）、对话场合（`use_when`）与语义向量，并按对话人设/群聊氛围动态调权。
2. **发得顺（Frictionless Delivery）**：人类输入与 AI 接梗都做到零摩擦——人靠键盘快捷键/常用置顶/聊天内一键收藏毫秒级发图；AI 经通道感知媒体优化器自动适配 QQ/微信/飞书/Web，告别拉伸、闪屏与超限。
3. **养得起（Effortless Curation）**：把图库维护从“高门槛手工活”变成自动化流水线——多图拖拽批量识图、pHash 去重体检、差分增量更新，让个人收藏和社区大包都能低成本持续生长。
4. **跨平台通（Open Ecosystem）**：以 `~/.dsh/meme-packs` 与开放图库协议 v2 为核心资产底座，通过标准只读服务与轻量 MCP Server，让 DSH、OpenClaw、Hermes、Cursor、Claude 等 Agent 共享同一份本地表达记忆。

### 目标系统演进全景图

```mermaid
flowchart TB
    subgraph Foundation["1. 存储与开放协议底座 (Pack Schema v2)"]
        DB["index.db + PRAGMA user_version\nuse_when / ocr_text / animated / phash"]
        EMB["可选 meme_embeddings 表\n增量向量缓存 · 零配置自动关闭"]
        DELTA["内容寻址 Delta Patch\ncontent_sha256 增量同步"]
        REG["PackRegistry 快照中心\n零长句柄 · 热重载 · 跨库统计"]
    end

    subgraph Engine["2. 混合检索与智能表达引擎"]
        L123["L1-L3 词法引擎\n去噪 + IDF + 同义词 + 曝光公平"]
        L4["L4 可选混合语义层\nBM25/L2 + Cosine RRF 融合"]
        PERSONA["会话人设与群聊氛围策略\n按会话/群定制图库权重与发图档位"]
        CREATE["可选实时轻二创\n模板动态贴字 / Krea & ComfyUI 联动"]
    end

    subgraph UX["3. 零摩擦交互与创作者工具链"]
        PICKER["极速快捷面板\n最近使用 / 置顶 / 方向键 / 斜杠唤起"]
        CURATE["批量上传队列 & 图库健康体检\npHash 查重 / 缺描述补全 / 死链清理"]
        COLLECT["聊天内一键收藏\n原图直通 AI 学图 + GIF 保真提示"]
        DISCOVER["升级版市场发现页\n多维筛选 / 合集 / 一键全部更新"]
    end

    subgraph Channels["4. 全渠道投递与跨 Agent 生态"]
        OPT["通道感知媒体优化器\nQQ/微信/飞书 GIF & WebP 帧率体积自适应"]
        DELIV["Web / dsh-im / OneBot / qqbot / Remote"]
        MCP["开放协议 v2 & 轻量 MCP Server\nDSH / OpenClaw / Cursor / Claude 共享图库"]
    end

    Foundation --> Engine
    Engine --> UX
    Engine --> Channels
    OPT --> DELIV
    REG --> MCP
```

---

## 3. 四阶段演进路线图

```mermaid
flowchart LR
    S1["阶段一 · v0.2.x\n短期 (1-2个月)\n交互极速闭环 & 检索深水区"]
    S2["阶段二 · v0.3.x\n中期 (3-6个月)\nSchema v2 & 创作者工具链"]
    S3["阶段三 · v0.4.x\n中后期 (6-9个月)\n智能表达层 & 轻二创闭环"]
    S4["阶段四 · v1.0\n长期 (9-12个月)\n跨 Agent 开放表达生态"]

    S1 --> S2
    S2 --> S3
    S3 --> S4
```

---

### 阶段一 · v0.2.x（已于 `v0.2.0` 主体落地 ✅）—— 交互极速闭环 & 检索深水区

> **落地状态**：`0.2-1`（最近/收藏/键盘网格导航）、`0.2-2`（多图批量 AI 上传 + 图库健康体检与安全修复）、`0.2-3`（可选 L4 Embedding 混合 RRF 检索，默认关闭）、`0.2-4`（`dsh-meme-packs` `--denoise`/`--enrich`/`--lint` + `lint-packs.mjs`）、中英双语 i18n、Schema v2 自动迁移器、一键脱敏诊断报告与自包含检索黄金 CI 门禁均已落地并通过 515/515 全量测试。后续 `v0.2.x` 小版本仅保留斜杠唤起快捷键等细节打磨。

**阶段目标**：把高频人工发图与养图链路打磨到极致顺手，同时将检索引擎推进至「L1–L3 零配置基线 + L4 可选混合语义」并打通上游图库质量规范。

| 编号 | 核心特性 | 关键设计要点与落点 | 验收标准 |
| --- | --- | --- | --- |
| **0.2-1** | **快捷面板极速交互** | ① 新增「最近使用（LRU Top 24）」与「置顶常用（Pinned）」持久化分区（存入 `~/.dsh/dsh-expression.json` 或独立轻量用户偏好文件）；<br>② 完善键盘全链路操作：`↑↓←→` / `Home` / `End` 网格焦点移动、`Enter`/`Space` 发送、`Esc` 收起；<br>③ 聊天输入框支持 `/` 表情触发命令或可配置快捷键（如 `Alt+E`）直接呼出并聚焦搜索框。 | 不碰鼠标可在 **< 2 秒**内完成“唤起 → 搜索/选常用 → 发送”；关闭面板时保持打字 0 重渲染。 |
| **0.2-2** | **多图批量上传 + AI 识图队列 + 图库健康体检** | ① 上传弹窗升级为多文件拖拽与选择，前端驱动有界并发队列（默认并发 2，可单张暂停/重试/修正后再批量落盘），复用 [`recognize.js`](../src/server/media/recognize.js)；<br>② 新增「图库健康体检」视图与只读诊断 API：纯 Node/可选 `sharp` 计算近似视觉哈希（dHash/pHash）查重、筛出缺 `caption`/`keywords` 或文件名直填条目、复用 [`denoise.js`](../src/server/search/denoise.js) 报告模板噪音词、一键清理索引死链。 | 一次拖入 30 张图流畅完成识图入库不卡主线程；1,300 图体检耗时 **< 1.5s**，一键补全/清理无误删风险。 |
| **0.2-3** | **L4 可选混合语义检索** | ① 复用 DSH 宿主或用户配置的 OpenAI-compatible Embedding API，在图库 `index.db` 旁路/内建 `meme_embeddings(path, model, dim, vec_blob, text_hash, updated_at)` 表（支持 Float32 或 Int8 量化存储）；<br>② 离线增量编码 `caption + keywords + use_when`，改文案自动重算；<br>③ 检索期执行 **L1–L3 词法排序 + Cosine 向量检索的 RRF（Reciprocal Rank Fusion）融合**；<br>④ **渐进增强硬约束**：未配置 Embedding 或网络不可达时零报错、零延迟无损回退至 L1–L3。 | 开启 L4 后，隐喻/长句意图查询（如「代码跑起来了不敢动」「周五提前半小时心飞了」）Top-8 语义精准度较 L1–L3 提升 **+5% 以上**，关闭时延迟与行为 0 退化。 |
| **0.2-4** | **`dsh-meme-packs` 上游打包规范与自动化去噪 CI** | 升级伴生仓库 `scripts/build-pack.mjs` 与 GitHub Actions 审包流水线：<br>① 打包前自动运行同 `(pack, tag)` 模板词去噪检查与 `caption` 质量门禁；<br>② 将 `stickers.json` 中已存在的 `useWhen` 场景词与 `text` 图内台词标准化写入 `index.db`（兼容 v1 写入 `keywords` 增强段，同时为 v2 列做好字段映射）；<br>③ 自动校验无死链、单图 ≤ 8MB、ZIP 路径合法与 `catalog.json` SHA-256 一致性。 | 新投稿与存量图库重打包 100% 过 CI 门禁；上游包进入插件前即消除 EmoteLab 类模板词污染。 |

---

### 阶段二 · v0.3.x（中期 · 3–6 个月）—— 创作者工具链 & 跨端体验

**阶段目标**：解决动图大包更新痛点、IM 渠道发送质量痛点与“看到好图随手收”的体验断点，建立可持续演进的 Pack Schema v2 标准。

| 编号 | 核心特性 | 关键设计要点与落点 | 验收标准 |
| --- | --- | --- | --- |
| **0.3-1** | **Pack Schema v2（100% 向后兼容 v1）** | ① 在 [`sqlite-store.js`](../src/server/storage/sqlite-store.js) 建立基于 `PRAGMA user_version` 的无损迁移器（v1 → v2）；<br>② `memes` 表新增可选列：`use_when`（使用场景词）、`ocr_text`（图内台词）、`animated`（0/1 + 帧数/宽高 JSON）、`phash`（64-bit 感知哈希）、`content_sha256`（内容哈希）；<br>③ `manifest.json` 标准化 `schemaVersion: 2`、`author`、`license`、`source`、`styleTags`、`animatedCount`；<br>④ 检索打分升级接入 `ocr_text`（高权重台词命中）与 `use_when`（场景词命中）。 | 所有现存 v1 旧图库与第三方 ZIP **零改造直接可读**；`PackRegistry` 读取兼容双版本且保持 0 长句柄。 |
| **0.3-2** | **增量差分图库更新（Delta Patch）与收藏保护** | 针对前 3 套动图大包合计 **376.3 MB**（单包最高 **162.8 MB**）全量重下慢且逼近 200 MB 上限的问题：<br>① 远程包发布伴生 `pack-index.json`（含各文件 `path` + `content_sha256` + `size`）；<br>② 更新时对比本地已装哈希，仅并发拉取新增/变更文件 + 新版 `index.db`（仍逐文件校验 SHA-256），未改动文件硬链接/复用；<br>③ 升级市场图库时自动检测用户手动修改过的 `caption`/`keywords` 或收藏引用，提供「保留本地标注合并」与升级前备份点，杜绝更新丢改动。 | 大包增量更新 5 张图时，下载流量从 ~160 MB 降至 **< 5 MB**（节省 > 95%）；无差分索引的旧源自动回退 Release ZIP。 |
| **0.3-3** | **聊天内「右键 / 悬浮一键收藏任意图」直通 AI 学图** | ① 在 DSH Web 消息流中的任意图片（用户上传、AI 生成、远端贴图）增加悬浮/右键「收藏到图库」按钮；<br>② 前端优先获取原始媒体 URL / 原始二进制直传 `/dsh-memes-api` 的 `learnFromUrl` / `upload` 接口，**绕过宿主附件把 GIF 压成单帧的限制**（见 [`AGENTS.md`](../AGENTS.md) §3）；若仅能取到已压平附件，弹窗明确提示保真上传方案；<br>③ 触发异步 AI 识图并展示可编辑预填卡片，一键落盘「我的收藏」（`dsh-meme-user`）。 | 聊天中看到任意静态图或动图，**2 次点击**完成识图入库并立即可在快捷面板搜索发送；动图保留动画帧。 |
| **0.3-4** | **动态表情 WebP / GIF 智能优化器** | 扩展 [`qq-resize.js`](../src/server/delivery/qq-resize.js) 为多渠道媒体适配管线：<br>① 按目标渠道预设策略（QQ/OneBot：200–450px + 整帧/防闪屏 + 12–16fps + 体积上限；微信：严格控制单图体积与帧数避免发不出/转静态；飞书/Telegram：优先保真 WebP）；<br>② `.send-cache/` 引入 LRU 容量上限与过期清理机制，防止长期使用磁盘膨胀；<br>③ 无 `sharp` 时保持优雅降级直发原图并给出清晰诊断提示。 | 常见 50fps / 5MB 高帧率动图经 QQ 与微信渠道投递时零超限、零花屏闪屏；缓存目录占用可控（默认上限 200 MB）。 |
| **0.3-5** | **市场发现页升级** | ① 扩展 `catalog.json` 标签维度（静态 / 动图 / 角色 / 画风 / 许可），发现页支持多维筛选与排序（热度/最新/体积）；<br>② 支持「编辑精选 / 主题合集」推荐卡片；<br>③ 本地已装版本与目录版本自动语义比对（复用 `compareVersions`），卡片显示「可更新 `v1.0.1 → v1.2.0`」徽章，顶部提供 **「一键全部更新」** 队列进度条。 | 用户装有 10+ 图库时，一眼看清待更新项并一键排队完成全部增量/整包升级。 |

---

### 阶段三 · v0.4.x（中后期 · 6–9 个月）—— 智能表达层 & 轻二创闭环

**阶段目标**：让 AI 的表情包表达从“全局统一配置”进化到“懂场合、懂人设、缺图还能现做”，并用自动化基准把检索与前端体验锁进防退化门禁。

| 编号 | 核心特性 | 关键设计要点与落点 | 验收标准 |
| --- | --- | --- | --- |
| **0.4-1** | **会话人设 / 群聊氛围联动** | ① 新增规则化 `SessionExpressionPolicy`：支持按 `sessionId`、IM 渠道/群 ID、或 DSH 人设标签绑定独立配置——包括发图档位（`off`/`auto`/`active`/`always`）、启用图库子集及**图库偏好权重**（如工作飞书群仅启用克制日常包且降档，二次元好友 QQ 群提高指定角色包权重）；<br>② 扩展 [`ExposureTracker`](../src/server/search/search.js) 支持按会话隔离的短期去重窗口，避免 A 群刚发过的图抑制 B 群合理使用，同时保留跨会话冷门图探索激励。 | 同一 DSH 实例下，工作群与私聊陪伴会话自动呈现截然不同的发图频率与画风，零手动切换。 |
| **0.4-2** | **实时轻二创能力（可选插件 / 本地联动）** | ① **模板动态贴字（Meme Caption Overlay）**：给标注为 `template: true`（含文字安全区坐标）的基础模板图，利用可选 `sharp` + SVG 矢量描边文字实时合成台词梗图（无需 Canvas/Puppeteer 等重依赖），生成图按哈希缓存至 `.render-cache/`；<br>② **本地生图联动（可选扩展接口）**：开放轻量化 `onMemeMiss` / 本地生图桥接协议（支持对接本地 ComfyUI / Krea 2 等工作流），在高度定制语境无合适库存时按角色设定现画并自动入库独立生成图库（默认关闭，完全由用户显式配置开启）。 | 模板贴字合成延迟 **< 150ms**、字迹清晰带黑边防背景干扰；核心包仍保持 0 运行依赖。 |
| **0.4-3** | **检索与体验回归基准 CI 门禁** | ① 在仓库内置脱敏/精选的 **黄金评测集（Golden Eval Set，~300 条代表样本 + 60 条多类查询）**，使 [`bench-retrieval.mjs`](../scripts/bench-retrieval.mjs) 无需伴生目录即可在 [`ci.yml`](../.github/workflows/ci.yml) 中每次 PR 自动执行，设硬阈值门禁（防召回、精准度、大包垄断份额、查询延迟回退）；<br>② 建立轻量前端交互/无障碍回归测试套件（覆盖键盘导航、快捷面板开关零重渲染、灯箱快捷键、双语渲染与核心 `issue-69/71/74/77` 契约）。 | 任何检索权重或分词改动提交 PR 时自动输出 Before/After 指标对比并拦截退化。 |

---

### 阶段四 · v1.0（长期 · 9–12 个月）—— 跨 Agent 开放表达生态

**阶段目标**：确立本地表情包图库的开放事实标准，打破单一宿主边界，形成创作者友好、多 Agent 互通的长青生态。

| 编号 | 核心特性 | 关键设计要点与落点 | 验收标准 |
| --- | --- | --- | --- |
| **1.0-1** | **开放图库协议 v2（统一 `dsh-meme` / `agent-expression` / MCP）** | ① 正式发布 **Open Meme Pack Spec v2**（涵盖目录布局、SQLite Schema v2、Delta 清单与远程目录规范），统一 `dsh-meme` 与 [`agent-expression`](https://github.com/yyh-001/agent-expression) 底层数据契约；<br>② 升级进程内只读服务至 `ctx.provide('dshMeme')` `contractVersion: 2`（支持场景权重、动图筛选、会话级曝光隔离）；<br>③ 提供独立轻量的可选 **MCP Server**（如 `dsh-meme-mcp` 或 CLI 子命令，基于 stdio/Streamable HTTP 暴露 `search_memes` / `pick_meme` / `list_packs` / `learn_meme`），让 **DSH / OpenClaw / Hermes / Cursor / Claude** 共同读写本机同一份 `~/.dsh/meme-packs`。 | 在 Cursor / Claude / OpenClaw 中配置 1 行 MCP 命令即可检索并调用本地 `dsh-meme` 图库，Windows 下多客户端并发读保持零文件锁冲突。 |
| **1.0-2** | **创作者 Studio CLI & 联邦多源目录** | ① 发布零核心依赖的创作者工具链（`pack init / lint / denoise / phash / diff / build`），支持一键从文件夹或 GIF 集合生成通过规范校验的 Schema v2 图库与 Delta 清单；<br>② 支持「多目录源联邦订阅」（同时挂载社区主目录 + 团队/个人私有图库源，按源独立缓存与信任策略）以及社区投稿 PR 自动审包机器人。 | 非程序背景创作者可在 5 分钟内完成一套合规动图包打包与投稿校验。 |

---

## 4. 优先级矩阵（Impact × Effort）与选型原则

### 4.1 优先级四象限矩阵

| 象限 | 策略 | 具体事项 | 对应阶段 |
| --- | --- | --- | --- |
| **高影响 × 低/中成本（Quick Wins · 立刻做）** | 优先排期、快速交付复利 | 快捷面板「最近使用 / 置顶 / 方向键导航」、`dsh-meme-packs` 上游去噪与 `useWhen`/`text` 写入 CI、检索基准纳入 PR CI 门禁、一键脱敏诊断报告导出、完整中/英双语 i18n | `v0.2.x` |
| **高影响 × 中高成本（Strategic Bets · 核心攻坚）** | 分阶段拆解、做深护城河 | 多图批量上传与识图队列 + 图库健康体检、L4 可选混合语义检索（RRF）、Pack Schema v2 + Delta Patch 增量更新、聊天内一键收藏（GIF 保真）、动态表情多渠道优化器、会话人设/群聊权重联动、开放协议 v2 & 轻量 MCP Server | `v0.2.x` – `v1.0` |
| **中影响 × 低成本（Fill-ins · 顺手补齐）** | 随迭代窗口穿插落地 | 市场发现页多维筛选与一键全部更新、`.send-cache/` LRU 自动清理、`build-pack.mjs` 与核心 ZIP 协议校验统一 | `v0.2.x` – `v0.3.x` |
| **低影响/高风险 × 高成本（Defer / Avoid · 暂缓或不做）** | 严格控制范围膨胀 | 自建云端托管账号/同步盘、内嵌重型本地 ML 运行时、赋予 AI 自动删除文件权限、内置复杂图片剪辑器 | **明确不做** |

### 4.2 工程选型铁律（做与不做）

#### 必须坚守的四条红线（Guardrails）
1. **零核心运行依赖**：`package.json#dependencies` 始终保持为空；图像处理（`sharp`）、语义向量（外部/宿主 Embedding API）、本地生图与 MCP 桥接一律采用**可选依赖 / 外部接口 / 独立伴生包**形态，确保 `dsh-meme` 主包始终轻快、秒装、无 native compile 炸弹。
2. **本地隐私优先（Local-First）**：所有图库文件、SQLite 索引、曝光偏好、向量缓存与会话策略全部留存在本机 `~/.dsh`；远程能力严格受 SSRF 校验、SHA-256 完整性校验与 LAN 权限分层保护，绝不静默上报用户私图或聊天上下文。
3. **Windows 零文件锁基因**：无论未来新增多少张表（`meme_embeddings`、FTS5 虚拟表、用户偏好），一律严格遵循 `PackRegistry` 只读即开即关、可写句柄 `ctx.effect` 释放及 [`update-lock.test.mjs`](../test/update-lock.test.mjs) 回归门禁，杜绝 Windows 更新 `EPERM` 复发。
4. **渐进增强与无损向后兼容**：不配 Embedding → L1–L3 满血可用；不装 `sharp` → 原图直发；不升级旧包 → v1 图库照常检索；无 WebServer → 无头模式 4 工具照常工作。

#### 明确「不做」（Non-Goals）
- **不做中心化云图床 / 社交社区服务**：不引入账号登录、中心服务器存储和运维负担，市场分发继续依托 GitHub Releases + 开放静态目录 + 多镜像竞速。
- **不在主包内嵌重型本地推理框架**：不捆绑 ONNX Runtime / PyTorch / Chromium，避免安装包从 4 MB 膨胀至数百 MB 及跨平台二进制地狱。
- **不放开 AI 破坏性删图权限**：坚持 [`AGENTS.md`](../AGENTS.md) 与 [`.dsh/skills/dsh-meme-maintenance/SKILL.md`](../.dsh/skills/dsh-meme-maintenance/SKILL.md) 的安全边界——AI 可查清单、改标注、提查重建议，最终删除权始终掌握在用户面板确认动作中。
- **不做无版权来源的爬虫采集器**：市场与导入流程坚持版权/许可标注透明（`license` / `source`），不内置绕过站点反爬或盗链机制的抓取器。

---

## 5. 技术债与架构演进清单

结合代码库现状盘点以下 5 项需要随版本同步消化、不可无限拖延的结构性技术债：

| 优先级 | 技术债项 | 现状诊断（代码证据） | 演进方案 | 目标版本 |
| --- | --- | --- | --- | --- |
| **P0** | **完整国际化（i18n）落差** | 仓库已提供 [`README.en.md`](../README.en.md)、[`troubleshooting.en.md`](./troubleshooting.en.md) 与 [`locale/en.json`](../locale/en.json)，但 `locale/en.json` 目前仅含 `meta.title` / `meta.description` **2 个字段**；`src/client/**`（快捷面板、设置页、发现页、弹窗）、[`constants.js`](../src/shared/constants.js)（`TAG_ZH`）及接口错误提示全部硬编码中文。 | 扩充 `locale/zh.json` 与 `locale/en.json` 覆盖全量客户端 UI 与标签字典；构建时打包轻量 `t(key)` 查表器并跟随 DSH 宿主 locale 切换；英文用户搜索同步启用英文同义词映射。 | `v0.2.x` |
| **P0** | **SQLite Schema 迁移与 FTS5 评估** | [`pack-ops.js`](../src/server/storage/pack-ops.js) 的 `ensurePackAt` 仅硬编码单次 `CREATE TABLE IF NOT EXISTS memes (...)`，无 `PRAGMA user_version` 版本迁移链；面向未来 Schema v2 列与 `meme_embeddings` 表缺乏统一升级入口。 | 建立声明式幂等迁移表（`MIGRATIONS[1..N]`），开写库时在事务内自动检测并升级 `user_version`；评估 Node ≥ 22.13 内置 `node:sqlite` 的 FTS5 支持情况，设定**自适应阈值**：< 5,000 图继续走内存快照（~2–3ms 零句柄），超万图场景可选开启 FTS5 倒排预过滤。 | `v0.2.x` – `v0.3.x` |
| **P1** | **可观测性与一键脱敏诊断导出** | 排障完全依赖用户对照 [`troubleshooting.md`](./troubleshooting.md) 手工跑 `curl`、粘贴 `dsh-expression.json`、口头描述镜像/OneBot/白名单/sharp 状态，定位成本高。 | 新增 `GET /dsh-memes-api?diagnostics=1`（仅限回环）与设置页「复制脱敏诊断报告」按钮，一键输出插件版本、Node/OS、`sharp` 状态、各镜像 RTT 探测、`PackRegistry` 命中率、已装图库概览、渠道识别状态（自动脱敏本机路径用户名、反代域名、自定义 URL 鉴权串与私图文件名）。 | `v0.2.x` |
| **P1** | **伴生仓库打包代码重复与规范漂移** | 上游 `dsh-meme-packs/scripts/build-pack.mjs` 独立拷贝了一份 `crc32` 与 `zipStore`，未复用插件侧 ZIP 安全约束，也不做模板词去噪与元数据校验。 | 在 [`remote-pack-spec.md`](./remote-pack-spec.md) 固化 Pack v2 校验清单，提供统一校验脚本/CLI，让上游打包与插件端解包共享同一套边界与去噪规则。 | `v0.2.x` – `v0.3.x` |
| **P2** | **`panel.html` 与 `MemePanel` 双端定位收敛** | [`panel.html`](../panel.html) 与 `src/client/panel/` 各自维护一套上传、编辑、筛选交互逻辑，长期演进易产生功能漂移。 | 明确 `panel.html` 为「零宿主/极速故障兜底与轻量单库管理页」，不再堆砌市场/复杂配置项，仅与 [`api-router.js`](../src/server/http/api-router.js) 保持契约同步并通过 `panel-html.test.mjs` 长期守卫。 | 持续 |

---

## 6. 关键度量指标（North Star & Engineering KPIs）

路线图每阶段发版均以可观测、可复现的指标闭环验收，拒绝“体感变好”：

### 6.1 产品北极星指标（North Star Metrics）

| 指标 | 定义 | 当前基线 | v0.2.x 目标 | v0.4.x – v1.0 目标 |
| --- | --- | --- | --- | --- |
| **AI 有效发图率** | 触发 `send_meme` 的对话轮次中，最终成功送达（无渲染失败/无通道报错）且语义贴合未被用户纠偏的比例 | 靠离线评测代理（语义精准 92.4%） | 离线语义精准 **≥ 93%**；主流渠道投递失败率 **< 1%** | 结合 L4 + 会话人设策略，语义精准 **≥ 95%**；全渠道动图保真成功率 **≥ 99%** |
| **人工快捷发图转化闭环** | 用户打开快捷面板后的平均选图发送耗时 & 常用/收藏复访率 | 仅搜索+手点筛选，无常用区与方向键 | 引入最近/置顶 + 键盘导航，P50 选图发送耗时 **≤ 2s** | 叠加聊天内一键收藏，个人「我的收藏」周活跃使用占比 **≥ 40%** |

### 6.2 检索引擎质量 KPIs（[`bench-retrieval.mjs`](../scripts/bench-retrieval.mjs) 门禁）

| 指标 | 重构前基线 | 当前基线（L1–L3） | v0.2.x（L4 可选）目标 | CI 门禁红线 |
| --- | --- | --- | --- | --- |
| **Overall Recall（总召回率）** | 82.2% | **100.0%** | **100.0%** | **≥ 99.0%** |
| **口语 / 网络梗召回率** | 60.0% | **100.0%** | **100.0%** | **≥ 98.0%** |
| **Caption/Filename 严格精准度** | 27.4% | **45.2%** | **≥ 52.0%** | **≥ 43.0%** |
| **Caption/Filename 语义精准度** | 47.4% | **92.4%** | **≥ 95.0%** | **≥ 90.0%** |
| **Top-3 动图大包垄断份额（越低越公平）** | 51.4% | **24.3%** | **≤ 24.0%** | **≤ 28.0%** |
| **单次 Top-8 平均覆盖图库数** | 3.74 | **5.91** | **≥ 5.80** | **≥ 5.00** |
| **冷门图曝光覆盖率（L3 5 轮唯一图）** | 149 / 320 (46.6%) | **252 / 320 (78.8%)** | **≥ 270 / 320 (84.4%)** | **≥ 240 / 320 (75.0%)** |
| **检索延迟（Avg / P95）** | 1.49 ms | **2.5–3.1 ms** | L1–L3 **≤ 3.5 ms**；L4 混合 **≤ 40 ms** | L1–L3 **≤ 5.0 ms** |

### 6.3 前端体验与工程交付 KPIs

| 类别 | 指标 | 当前基线 | 目标红线 |
| --- | --- | --- | --- |
| **客户端性能** | 快捷面板打开 P95 耗时（首次 / 命中内存缓存） | 无 `statSync` 风暴 + 骨架屏 | 首次 **≤ 60 ms** / 缓存态 **≤ 16 ms** |
| **客户端性能** | 聊天打字期间 `MemeBoard` 重渲染 / 划过网格全表过滤次数 | **0 次 / 0 次** | 永久保持 **0 次** |
| **服务端响应** | `/dsh-memes/*` 单图 P95 响应（首次异步读 / `304` 命中） | 0 SQLite open + 异步流/读 | 首次 **≤ 5 ms** / `304` **≤ 1 ms** |
| **包体积与依赖** | 运行时 `dependencies` 数量 / npm 发布包体积 | **0** / **4.0 MB**（140 files） | 运行依赖 **= 0** / npm 包 **≤ 4.5 MB** |
| **安装与更新可靠性** | Windows 市场热更新成功率 & 自动化测试通过率 | 473+ 测试 100% 通过 + `update-lock` 守卫 | 更新成功率 **≥ 99.9%**；Node 22/24 CI **100% 绿灯** |
| **生态带宽效率** | 市场大包（> 50 MB）增量更新流量节省率 | 整包重下（0%） | `v0.3.x` Delta Patch 上线后 **≥ 85%** |

---

## 7. 附录：关联文档与规范

- 项目总览与使用手册：[README.md](../README.md) · [README.en.md](../README.en.md)
- Agent 硬约定与渠道说明：[AGENTS.md](../AGENTS.md)
- 远程图库清单、市场目录与包体规范：[remote-pack-spec.md](./remote-pack-spec.md)
- 常见问题与排障指南：[troubleshooting.md](./troubleshooting.md) · [troubleshooting.en.md](./troubleshooting.en.md)
- 图库维护 Agent Skill：[dsh-meme-maintenance/SKILL.md](../.dsh/skills/dsh-meme-maintenance/SKILL.md)
- 离线检索评测脚本：[bench-retrieval.mjs](../scripts/bench-retrieval.mjs)
