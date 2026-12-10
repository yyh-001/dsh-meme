# AGENTS.md — dsh-meme 硬约定

面向在 DSH 里对 dsh-meme 干活的 agent。只放**必须提前在场**的约定和坑;维护操作手册在 `.dsh/skills/dsh-meme-maintenance/SKILL.md`(整理图库/查重/批量改时先读它);人类视角见 README.md。

## 1. 发图说明看工具结果里的「发图」说明

「发送方式」(自动/纯文字/图片)× 渠道(Web / dsh-im 的 QQ、微信 / companion QQ / **QQ 官方机器人**)的组合每次都可能不同,`send_meme` 每次执行都会在结果里给「发图」说明——**以那段说明为准,不要凭记忆**。候选 JSON 里的 `path`/`library` 只是出处信息(用户问「这图哪来的」可以引用),`absPath` 是绝对路径(给 qqbot_send_file 用)。

- **Web 聊天**:`hits` 每项都带现成可复制的 `token` 字段(`[表情: 描述]`,与候选行逐字一致),直接原样用,别自己改写描述或手拼标记;不要把路径贴进回复。
- **dsh-im 的 IM 会话**:候选行带 `path=`,原样传给 `dsh_im_return_file`。
- **OneBot(dsh-qq-onebot)会话**:按 dsh-qq-onebot 自己的判据认人——读它的会话账本(宿主 `dshHomePath` 指向的 `dsh-qq/session-state.json`),把 `sessions` 里的 sessionId 与当前 `sessionId` 做**精确字符串比对**,在表里就判定为 OneBot 渠道(不计算、不推导);**在 Web 里给这个 QQ 会话发消息也一样**,因为它认的是 sessionId 而非消息来源。候选行带 `path=`,把绝对路径原样传给 `qq_send_image(file=...)`,不要写 `[表情:]` 标记。工具名/参数名可用 patch 的 `onebotToolName` / `onebotFileParam` 覆盖,账本路径用 `onebotStateFile` 覆盖,`onebotDelivery: off` 可关闭整个渠道。
- **QQ 官方机器人 / 第三方 QQBot（`dsh-qqbot` / `@zaofan/dsh-qqbot`）**:`[表情: 描述]` 标记**仅在本机 Web 聊天生效**。工具表里有 `qqbot_send_file` 时，不要写 `[表情: ...]` 标记——把挑中候选的 **`absPath` 绝对路径传给 `qqbot_send_file` 的 `file_path`**，正文只写普通文字（被路径白名单拒收时提示用户在 `sendFile.extraRoots` 加入图库目录，通常 `~/.dsh/meme-packs`）。若渠道为 `@zaofan/dsh-qqbot` 等自带发图工具或 `[MEDIA:image|...]` 富媒体语法的插件，同样**严禁在正文复述 `[表情: ...]` 标记**，按该渠道规则使用候选 `absPath` 发出。
- **QQ 发图尺寸**:设置页打开后,IM 的 `path` 和 Web 的 `absPath` 已经是缩到 200-450px 的发送副本(在图库目录的 `.send-cache/` 下),照常原样传给 `dsh_im_return_file` / `qqbot_send_file`,不要再自己缩图或改回图库原图。Web 候选的 `path` 仍是原图出处。没装 sharp 时按原图发送。

## 2. path 约定

候选/清单里的 `path` 现在是**磁盘绝对路径**(issue #59),可以直接交给 `read_image` 等通用文件工具;`/dsh-memes/...` 是插件的 HTTP 路由,不是文件路径,别原样当文件用。`meme_update`、两步模式的 `send`、`dsh_im_return_file` 都接受绝对路径,也仍兼容旧的「激活库相对路径 / 其它库 `packId/` 前缀」格式。`absPath` 是真正要投递的副本(开了 QQ 缩图时可能指向 `.send-cache/`),与 `path` 的原图出处是两件事。

## 3. GIF 的坑(宿主行为,无法还原)

聊天附件通道会把 GIF **压成单帧**再给工具。`learn_meme` 结果若提示「已被压成单帧」,告知用户保真路径:管理面板上传,或把 GIF 文件放进图库目录后面板点「扫描新增」。

## 4. 收藏落点

上传、扫描新增与 AI 学图默认落「我的收藏」稳定图库(`~/.dsh/meme-packs/dsh-meme-user`,自动启用);`learn_meme` 也支持通过 `packId`/`packName` 存入或按需新建用户自建图库。上传时当前图库是内置包(插件目录)或订阅/市场安装的图库会自动重定向到「我的收藏」,`learn_meme` 也会拒绝写入内置包或订阅/市场包——前者插件升级清空、后者订阅更新会整目录替换;这两种图库从此只读。

## 5. 工具速查

| 工具 | 一句话 |
| --- | --- |
| `send_meme` | 抽候选 + 发图(说明看结果里的「发图」提示) |
| `learn_meme` | 收录新图(本地 `filePath`/URL/附件),默认存「我的收藏」,可选写入自建用户图库;GIF 附件会被压平,见上 |
| `meme_list` | 只读清单,跨启用图库,可筛 |
| `meme_update` | 改 tag/caption/keywords,只改索引 |
| 删除 | 只在管理面板,agent 不删 |
