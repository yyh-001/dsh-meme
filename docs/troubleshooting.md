# dsh-meme 排障手册

README 只留常用步骤；这里保留完整排查过程、命令和实现背景。

## 插件更新失败 / 更新后消失？

在市场里点「更新」时，宿主会用 pnpm 把 `node_modules/dsh-meme` 整个目录改名替换。**Windows 上只要目录里还有打开的文件，rename 就会 `EPERM`**，pnpm 只能报 `exit 1`；市场界面往往只留一行 `exit 1`，完整报错被截断，看起来像「没报错但失败了」。失败后目录可能只装了一半，再进市场会校验失败（例如提示 `ENOENT ... cordis.patch.yml`），插件列表里也找不到它。

**0.1.59 起插件侧已修（issue [#43](https://github.com/yyh-001/dsh-meme/issues/43)）**：以前的版本在启动时会一直打开内置图库的 `memes/dafeiyu-001/index.db`（管理面板还有一条常驻可写连接），这个文件就在插件包目录里 → 更新时包目录被占住，pnpm 改名必然失败（`ERR_PNPM_EPERM ... rename '..._tmp_...' -> '...dsh-meme'`）。现在图库索引只在启动时读一次进内存，上传/学图时临时打开、写完立刻关闭，内置图库激活时插件不再长期占用包内任何文件。这也解释了以前「有时成功有时失败」：激活的是 `~/.dsh/meme-packs` 里的用户图库时不占包目录，激活内置图库时才会卡住更新。

在 0.1.59 之前更新失败的用户，仍按下面三步处理：

1. **完全退出 DSH**（托盘图标退出，任务管理器里确认没有 dsh / Electron 进程），重新打开后再点一次更新。
2. 还失败，或插件已从列表消失：**退出 DSH 后**到对应 profile 目录手动更新（默认在 `~/.dsh/profiles/<profile>`；桌面版是 `desktop`，Web / CLI 常见 `web`）：

   ```bash
   cd ~/.dsh/profiles/web
   pnpm add dsh-meme@latest
   ```

   然后重新打开 DSH，在「设置 → 表情包」确认插件已启用。
3. 图库和设置都存在 `~/.dsh`（`dsh-expression.json` 等），更新或重装不会丢；仍不行可以先卸载再重装。

升到 0.1.59 之后仍更新失败，说明占用来自插件之外（宿主进程、杀毒软件或其它程序）：把 profile 目录、市场里的 `exit 1` 上下文和是否有 `ERR_PNPM_EPERM` 一并反馈给 DSH 插件市场；插件这边已确认不再占用包内文件，有一个回归测试专门模拟 pnpm 改名（`test/update-lock.test.mjs`）。

## 国内网络 / 图库市场拉不到？

图库目录和预览图托管在 GitHub 上，国内直连 `raw.githubusercontent.com` / `cdn.jsdelivr.net` 经常超时，发现页于是显示「图库目录暂不可用(检查网络或稍后重试)」。插件默认走多镜像，通常无需配置：

- **自动竞速**：目录、清单 JSON、安装 ZIP 和逐图下载都会尝试原始地址和 `ghfast.top`、`gh-proxy.com`、`ghproxy.net`、`cdn.jsdmirror.com`、`fastly.jsdelivr.net` 等镜像，取最先成功的；封面和预览图逐个候选回退，并记住能用的镜像。
- **磁盘缓存**：成功拉到的目录存到 `~/.dsh/dsh-meme-catalog-cache.json`，网络暂时不通时先用它显示，并提示「当前使用本地缓存」。
- **安装仍校验 SHA-256**：镜像只换下载通道，镜像返回的 ZIP 哈希对不上会自动换下一个，不会装进坏包。

拉不到时按顺序排查：

1. 点发现页的 **重试**；
2. 打开 **设置 → 表情包 →「设置」**，看「图库目录源」的 **当前源**，确认自定义地址没写错（地址错也会这样）；
3. 在「图库目录源」下拉框选 **镜像源**（只走国内加速节点，最稳）；还不行再选 **自定义地址**，填一个你能访问的 `catalog.json` 地址并保存，或切回 **自动**。也可以直接改 `~/.dsh/dsh-expression.json` 的 `"remoteDirUrl"`（`""`/`auto` = 自动、`official` = 官方直连、`mirror` = 国内镜像、或自定义 URL），即时生效。

自查镜像连通性（任一返回 `200` 即可）：

```bash
curl -I https://ghfast.top/https://raw.githubusercontent.com/yyh-001/dsh-meme-packs/main/catalog.json
curl -o /dev/null -w '%{http_code}\n' https://cdn.jsdmirror.com/gh/yyh-001/dsh-meme-packs@main/catalog.json
curl -o /dev/null -w '%{http_code}\n' https://gh-proxy.com/https://raw.githubusercontent.com/yyh-001/dsh-meme-packs/main/catalog.json
```

## 局域网与反向代理

插件 HTTP 接口默认只接受本机回环地址（`localhost` / `127.0.0.1` / `[::1]`）。

**手机 / 平板（局域网 IP）**：在插件设置页打开 **「局域网访问图库」**（默认关），只放行 IP 字面量（回环 / RFC1918 私有网段 / 链路本地）。记得系统防火墙放行 DSH Web 端口。

**反向代理 / 临时隧道**（浏览器 → `https://你的域名` → nginx/frp/cloudflared → `127.0.0.1:2233`）：Host 是运维自己的域名，需要显式声明可信域名（issue [#56](https://github.com/yyh-001/dsh-meme/issues/56)；默认空名单，行为完全不变）：

```bash
# 环境变量：容器/反代场景不用改 profile；逗号分隔可写多项
DSH_MEME_TRUSTED_HOSTS=feiyu.example.com,*.trycloudflare.com
```

```yaml
# 或 profile 的 cordis.patch.yml
- id: dsh-expression
  config:
    allowedHosts:
      - feiyu.example.com
      - '*.trycloudflare.com'   # Cloudflare quick tunnel：域名每次启动都变
```

匹配规则：

- 普通项是**精确主机名**匹配（大小写、端口、末尾点不敏感）；
- `*.` 开头是**后缀通配**（issue [#66](https://github.com/yyh-001/dsh-meme/issues/66)），只匹配**一级**子域：`*.trycloudflare.com` 命中 `abc.trycloudflare.com`，不命中裸 `trycloudflare.com`，也不命中 `a.b.trycloudflare.com`；比较按「`. + 后缀`」整体边界做，`evil.trycloudflare.com.attacker.net` 这类混淆不放过；
- 没写进名单的域名仍然拒绝，DNS rebinding 防线不变。

通配只用于**解析由可信平台控制**的后缀（`*.trycloudflare.com`、`*.ngrok-free.app` 等），不要对自有域名后缀开 `*`。插件本身没有鉴权，反代/隧道域名务必由代理层做登录/访问控制。

**子路径部署**（fnOS 应用中心 `/app/<id>/`、Nginx `location /dsh/` 等把 DSH 挂在二级目录下）：0.1.77 起插件会从加载自身的 `<script src>` 反推应用前缀，API 与图片请求自动带上同一前缀，无需额外配置。若升级后仍出现「图库目录暂不可用」且网络面板里请求落到站点根（如 `/dsh-memes-api` 而非 `/app/<id>/dsh-memes-api`），先确认浏览器缓存的是旧版 `client.js`，刷新或重启 DSH 后再试。

## 一键导出脱敏诊断报告（v0.2.0+）

遇到疑难问题准备开 issue 时，可以直接在 **设置 → 表情包 → 设置** 底部点击 **「复制诊断报告」**（本机回环或可信反代可访问，局域网默认返回 `403`）。报告包含插件版本、Node/OS、`sharp` 可用状态、图库与 Schema v2/向量就绪概览及渠道探测结果，已自动脱敏本机主目录用户名与全部 API Key，可直接粘贴至 issue。

## 可选 L4 Embedding 语义检索排查（v0.2.0+）

- **默认关闭、零额外成本**：未开启或未配置有效端点/模型时，检索完全走本地同步 L1–L3 引擎，不发任何外部网络请求。
- **兼容接口**：支持任意 OpenAI 兼容 `/v1/embeddings`（含本机/局域网的 Ollama、vLLM、LM Studio，例如 `http://127.0.0.1:11434/v1`）。若只需本地模型，API Key 可留空。
- **连接测试失败 / 同步卡住**：先在设置页点 **「测试连接」** 确认端点可达且返回合法向量；开启后若网络中断或接口返回 4xx/5xx，`send_meme` 会自动静默回退至 L1–L3，不影响正常发图。
- **局域网 403**：出于安全考虑，修改 Embedding 配置、测试连接、触发同步与图库体检修复均属于管理级操作，仅允许本机回环或显式配置的可信反代 Host 访问。
- **密钥隐私**：已保存的 `embeddingApiKey` 仅存储在 `~/.dsh/dsh-expression.json`，不会在前端输入框、HTTP 响应或诊断报告中明文回显；留空保存会保留原密钥，点清除才会清空。
