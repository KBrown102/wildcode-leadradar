# WildCode 获客雷达（WildCodeLeadRadar）

WildCode 桌面工具系列的新成员（与 WildCode 工具箱、WildCode 桌面壁纸、WildCode 桌面整理同一套图标家族与界面风格）。图标是深墨圆角底板 + 金色花括号 + 白色雷达环 + 珊瑚红扫描扇面与目标光点；界面主色为品牌金 `#E8C56B`，珊瑚红只保留在图标和雷达光点里。

把获客流程做成能本地跑的桌面工作台：多源接入 → 消息泵 → AI 需求识别 → 线索收件箱 → 人工触达 → 每日简报；另带「平台搜索」屏，继承获客雷达 1.0 / 2.0 的平台扫描器、扩词、打分与开场白。数据全部存在本机，不上传。

- 官网：https://leadradar.wildcode.cn
- 桌面壳：Electron 45.8.2（无边框窗口、自绘窗口按钮、右下角系统托盘；内置本地 HTTP 服务，端口 47890 起）
- 后端：Node（无第三方依赖，`node:sqlite` 读抖音群消息库）
- 前端：原生 HTML/CSS/JS，无构建步骤
- 版本：3.2.0

## v3.2.0 更新

- 加入自动更新（electron-updater + GitHub Release）：安装版启动 30 秒后静默检查一次新版本，之后每 24 小时检查一次，同一天不重复检查；发现新版本后可下载并在设置页重启安装。
- 设置页新增「版本与更新」：显示当前版本、更新状态、发布说明，提供检查更新、下载更新、重启安装、打开发布页按钮。
- 托盘右键菜单新增「检查更新」，发现新版本会把主窗口调到前面并跳到设置页；已是最新或检查失败用气泡提示。
- 开发态、便携版不执行自动更新，设置页会显示对应说明并保留打开发布页入口。
- 打包生成的 `latest.yml` 随 Release 上传，供已安装的客户端读取版本与校验文件。

## v3.1.0 更新

- 平台搜索数据源可手动添加 / 删除：内置 6 个平台删除后从列表隐藏、可随时恢复；新增 BOSS直聘 / 猎聘 / 智联招聘 / 豆瓣 / 微博 模板与空白自定义（搜索地址里用 `{kw}` 当关键词占位符）。新增平台直接出现在「平台搜索」里，可选、可登录、可扫描；删除平台不删已经抓到的线索。
- BOSS直聘用职位卡片专用抽取规则，其余按通用结果链接抽取；遇到登录墙或安全验证会停在「要过验证」，让用户手动处理后再扫。
- 扫描器每次扫描现读 `data/webscan/platforms.json`，加删数据源不用重启。
- 去掉 HUD 双界面模式，统一为单工作台界面；总览雷达、平台扫描态势雷达和统计图表保留。
- 修复已保存的设置项读取时被默认值覆盖的问题。

## 怎么拿到和启动

| 方式 | 操作 | 说明 |
| --- | --- | --- |
| 安装版（推荐） | 运行 `WildCode-LeadRadar-Setup-3.3.0.exe` | 按向导安装（可改目录），生成桌面和开始菜单快捷方式；**点关闭会收进右下角托盘**，同步与消息泵继续后台跑，从托盘菜单退出 |
| 便携版 | 直接双击 `WildCode-LeadRadar-3.3.0-portable.exe` | 免安装；首次启动会自解压，比安装版慢一点 |
| 源码 · 桌面窗口 | 双击 `启动获客雷达.bat` | 需要目录里有 `node_modules\electron\dist\electron.exe`；窗口标题「WildCode 获客雷达」 |
| 源码 · 浏览器模式 | 双击 `浏览器方式启动.bat` | 起本地服务，就绪后自动用默认浏览器打开 `http://127.0.0.1:47890` |
| 源码 · 命令行 | `npm install` 后 `npm start` / `node server/index.mjs` | 调试用；`npm start` 走 Electron |

同一时间只允许一个桌面窗口实例；再次双击会把已开的窗口提到前面。打包版和源码版的数据目录相互独立（见「数据与隐私」）。

### 右下角托盘与后台运行

桌面窗口运行时右下角托盘就是产品本身的应用图标（`assets/app.ico`，内含 16–256 多尺寸，和窗口、快捷方式、exe 用同一张图，与 WildCode 其他桌面工具的托盘做法一致）。

- **单击托盘图标**：窗口开着且在最前 → 收进托盘；否则 → 把窗口调出来并聚焦。
- **点窗口的关闭按钮 / Alt+F4**：默认收进托盘，不退出，本地服务和消息泵继续跑；首次收起会弹一次系统气泡提示。
- **右键托盘菜单**：
  - 显示主窗口 / 隐藏到托盘（按当前状态变）
  - 打开页面 → 总览 / 多源接入 / 平台搜索 / 消息泵 / AI 需求识别 / 线索收件箱 / 人工触达 / 每日简报 / 环境与工具 / 设置（点了自动显示窗口并跳过去）
  - 立即同步抖音群
  - 关闭窗口时最小化到托盘（勾选开关，默认开；取消后点关闭就是直接退出，保存在数据目录 `tray.json`）
  - 开机自动启动（勾选开关；安装版和便携版可用，源码 `npm start` 状态下灰掉，因为注册的是 electron.exe）
  - 检查更新（发现新版本时把窗口调到前面并打开设置页；已是最新或检查失败用气泡提示）
  - 退出 WildCode 获客雷达（真正停掉服务和托盘）
- **悬停提示**：显示 `WildCode 获客雷达 · 线索 N · 候选 N · 消息 N`，每 30 秒从 `/api/overview` 刷新一次，正在同步时追加「正在同步」。
- Windows 11 默认会把新应用的托盘图标收进 `^` 溢出区，想让它直接常驻任务栏，在「设置 → 个性化 → 任务栏 → 其他系统托盘图标」里把 WildCode 获客雷达打开即可。

## 十个屏分别干什么

左侧栏分两组：**获客流程**（8 个屏）+ **系统**（环境与工具、设置）；侧栏底部常驻最后同步时间、当前判定引擎和「立即同步抖音群」。

1. **总览**：顶部是「全域雷达」——Canvas 2D 圆形扫描雷达，待机慢扫、同步时切高速并补回波，光点按来源上色；四角叠放消息/候选/线索/监听的等宽读数，点「立即同步」当场转起来。右侧四张图：近 14 天消息趋势（总量 + 候选叠柱）、判定得分分布（五档直方图）、线索跟进构成（环形图）、平台搜索线索（按平台横条）。再往下是六个环节的流程条（可点）、来源状态、今日简报预览、高意向线索入口。
2. **多源接入**：抖音群（内置 DouyinDataReview）+ 微信群（WeFlow 本地服务）+ QQ 群（导出 txt 导入）+ **数据源管理**。抖音群和微信群都可逐群暂停/恢复监听，并显示每个群已导入多少条、最近活跃时间。数据源管理里列出所有平台搜索数据源（默认贴吧 / B站 / 知乎 / 小红书 / 抖音 / X），可以手动添加、删除：点「添加数据源」有 BOSS直聘 / 猎聘 / 智联招聘 / 豆瓣 / 微博 模板或空白自定义，填名称 + 搜索地址模板（`{kw}` 代表关键词）即可；新增后直接出现在「平台搜索」里可选、可登录、可扫描（BOSS直聘用专用抽取规则，其它按通用链接抽取）。删掉内置平台只是从列表隐藏，下面有「恢复」按钮；删掉平台不会删已抓到的线索。平台搜索页顶部也有「平台数据源」条，可直接一键添加预设、打开添加表单，在扫描器每行末尾点「屏蔽 / 删除」，或点「管理 / 恢复平台」恢复已屏蔽的内置平台。
3. **平台搜索**：顶部是「扫描态势」雷达卡——扫描时雷达高速转，每抓一条线索按平台颜色打一个光点（≥80 分带亮圈扩散），旁边是当前目标、按平台 × 搜索词估算的进度条、各平台实时状态与命中数、本轮平台产出横条和得分分布直方图；光点与柱状图随扫描实时长出来，结束后保留。下面沿用获客雷达 1.0 的扫描器：用本机 Chrome / Edge（专用 profile，端口 9222）打开已启用平台的公开搜索页，只读标题、链接、作者、时间，不发消息、不碰私信。顶部「平台数据源」条可一键添加 BOSS直聘 / 猎聘 / 智联招聘 / 豆瓣 / 微博 或自定义搜索地址；扫描器每行末尾有「屏蔽 / 删除」，不想用的平台当场从列表移除，内置平台可随时恢复，已有线索保留。输入一句话自动按 1.0 的规则扩出最多 8 组搜索词，选平台和页数开扫；线索按 1.0 的 scoreOf 打分（28–97），带三套开场白、状态流转、备注、导出 CSV。扫描器脚本在 `tools/scanner/scan.js`（端口 18766，工作台自动拉起，每次扫描现读 `data/webscan/platforms.json`，加/删平台不用重启）。
4. **消息泵**：已入库/候选/丢弃统计、粗筛漏斗占比条（候选 / 丢弃 / 待粗筛）+ 近 14 天进入消息趋势、按来源/关键词过滤、实时消息流（每条标出命中理由或丢弃原因）；可手打一条消息立刻走完粗筛 + 打分。
5. **AI 需求识别**：左边粗筛候选（分数、分档、引擎），右边判定详情：置信度分档（默认 ≥0.6 硬需求 / 0.3–0.6 软信号 / <0.3 噪声）、一句话概括、预算/时间/联系方式、建议开场白。可一键用模型判，或一键用规则重算。
6. **线索收件箱**：硬需求和软信号进同一张表，按状态/类型/关键词过滤；右侧看群里前后 10 分钟上下文、抽取字段、可编辑开场白、快捷改状态。
7. **人工触达**：待私聊 / 跟进中 / 已结束三栏；复制昵称、群名、开场白、需求原话；三条按线索自动填好的话术模板（问需求 / 给参照 / 给区间）；记一笔、状态按钮、超 48 小时没回标红提醒。工作台不主动私信任何人。
8. **每日简报**：按当天数据生成，只把前 3 条高意向放最上面，可复制文本发微信/飞书，可重新生成、看历史日期。
9. **环境与工具**：运行环境检查、数据源工具（DouyinDataReview / WeFlow / QQ 导入 / Scrapling）与目录，见下一节。
10. **设置**：界面外观（主题 / 强调色）、模型配置、通用设置（阈值、同步、群监控关键词），见下一节。

## 环境与工具页

只放「缺什么环境、缺什么工具、装在哪」：检测、下载、部署与目录入口。

| 组件 | 能做什么 |
| --- | --- |
| **DouyinDataReview v1.57.0**（抖音群采集器） | **已随产品内置**在 `tools\DouyinDataReview\`：不用下载安装，点「启动采集器」直接跑内置 exe。显示内置/运行中/已登录、群消息库条数与群数，可打开下载目录和数据目录。首次使用在采集器窗口里登录抖音、打开「接收聊天」 |
| Electron / Node / Python | 检测版本并给出缺项指引；Node 缺失时平台扫描器改用内置 Electron 的 Node 模式启动 |
| **Scrapling**（网页抓取库） | 一键 `pip install -U scrapling`（清华源），日志实时回显 |
| **WeFlow-Lite v1.7.0**（微信群读取） | 一键下载（gh 代理镜像 → GitHub 官方）、校验 SHA-256、静默安装、启动；页内 4 步引导 + 地址/访问令牌输入；安装包缓存在 `tools\downloads`。**不随产品打包**：WeFlow-Lite 是 CC BY-NC-SA 4.0（非商用）协议，不能随 WildCode 产品分发 |
| **QQ 群 · 导出记录导入** | QQ NT 本地库 `nt_msg.db` 只做探测（加密未适配）。在 QQ 里「聊天记录 → 导出消息记录 → txt」后选文件或粘贴、填群名导入，导入后直接进粗筛 + 打分 |
| 目录 | 显示程序目录 / 数据目录 / 工具下载目录，可一键打开 data、tools、下载目录 |

## 设置页

从原来的「环境与工具」里拆出来，只放要调的参数。

| 分组 | 能做什么 |
| --- | --- |
| 外观 | 五套主题卡（岩灰/暮海/松风/砂野/墨笺，移植自 WildCode 桌面壁纸）即时预览 + 任意强调色 + 保存到 `settings.json` |
| 模型配置 | OpenAI 兼容接口：baseUrl / 模型名 / API Key / 单次上限 / 超时；快捷填充 DeepSeek、通义、火山方舟、本地 Ollama；可「测试连接」。未启用时用启发式规则兜底 |
| 通用设置 | 回溯天数、硬/软阈值（改完立即重算分档）、自动同步间隔、群监控关键词 |
| 版本与更新 | 当前版本、更新状态、检查更新 / 下载更新 / 重启安装 / 打开发布页；安装版默认走配置的下载源，检查失败会自动切 GitHub Releases 重试；开发态和便携版显示不支持说明 |

## 数据与隐私

这个工具会读到你真实的群聊，仓库和公开分发包里**不包含任何抓取到的数据**：

- 源码仓库的 `.gitignore` 排除了 `data/`（消息、线索、检索记录、快照、含模型 Key 的设置）、`截图*/`、`tools/downloads/`、`tools/DouyinDataReview/`（第三方二进制）；项目里没有、也不要提交任何 API Key、访问令牌、Cookie 或登录态。
- 安装版 / 便携版的数据放在 `%APPDATA%\WildCode 获客雷达\data`（卸载不删除）；源码版放在项目 `data/`。
- 抖音登录态和群消息库在 `%APPDATA%\内容数据工作台`（DouyinDataReview 自己管理），不随项目或安装包走。
- 平台扫描器用独立的浏览器 profile（`%LOCALAPPDATA%\LeadRadar\profile`），不碰你日常浏览器的登录态；要复用本机 Chrome 登录态需在平台搜索屏手动点「导入本机 Chrome 登录态」。
- 除你自己配置的模型接口（以及下载外部工具时的 GitHub / 镜像请求）外，不向任何服务器上传数据。

**数据从哪来**

- 抖音群：读 `%APPDATA%\内容数据工作台\collector\group-history\messages.sqlite`。每次同步先复制快照再读，不跟正在写的应用抢锁；按消息 id 去重，只导入最近「回溯天数」（默认 30）天且处于「监听中」的群。采集器没运行时也能同步它上次落盘的群消息；要收新消息需采集器常驻并开着「接收聊天」。这条链路走抖音私信接口，只读不发，仍有账号风控可能。
- 微信群：先探 WeFlow `http://127.0.0.1:5031/api/v1/health`（免鉴权），通了再带 `Authorization: Bearer <访问令牌>` 调 `/api/v1/sessions` 取群清单、`/api/v1/messages` 翻最近「回溯天数」天。只保留群会话、只取纯文本（baseType=1），按 `wx:<群id>:<localId>` 去重；新群按群监控关键词自动判断是否监听。旧 chatlog 后端（5030）保留为兜底。
- QQ 群：导入的 txt 以 `p=qq` 进 `messages.jsonl`，与抖音/微信消息走同一个消息泵。
- 工作台自己的数据：`settings.json`（设置，含模型 Key，明文，只在本机）、`messages.jsonl`（消息 + 粗筛 + 判定）、`leads.json`（线索与跟进）、`sources.json` / `reports.json`（群清单、每日简报）、`webscan/leads.json` 与 `webscan/runs.json`（平台搜索线索与批次）、`.cache/`（抖音库快照，可随时删）。备份/迁移拷走 `data/` 即可。

## 判定是怎么工作的

1. **规则粗筛**（`server/scoring.mjs`）：非文本、过短、纯链接、群公告/系统提示、揽客词且非问句、纯水群直接丢；命中需求词或「问句 + 技术词」进候选。
2. **启发式打分**：按外包/预算/报价/第一人称诉求/技术词/紧急度加权，揽客、答非所问、卖东西的降权；顺手抽预算、时间、联系方式，拼一句概括和开场白。它不理解语境，只做兜底。
3. **模型判定**：启用后，同步完自动判新候选（每次最多 `maxPerRun` 条），也可在 AI 需求识别页手动点「用模型判定」。输出同样六个字段（分数/类型/概括/预算时间联系方式/开场白），分档按阈值配置为准。

## 打包与发布

前置：Node 18+（推荐 22+），`npm install`（会装 Electron 和 electron-builder；国内网络可在命令前设 `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/` 和 `ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/`）。

- 双击 `打版.bat`，或命令行 `npm run dist`：在 `release/` 下生成两个产物
  - `WildCode-LeadRadar-Setup-3.3.0.exe`：NSIS 安装版（x64，可选安装目录，桌面 + 开始菜单快捷方式，卸载保留数据）
  - `WildCode-LeadRadar-3.3.0-portable.exe`：便携版（x64，双击即用）
- 只解包不压安装包：`npm run pack`（产物在 `release/win-unpacked`，方便本地验证）。
- 打包配置在 `electron-builder.json`：关闭 asar（保持真实文件，`server/*.mjs` 动态 import 和 `tools` 下的 exe/脚本可直接 spawn）；打包内容只含程序文件，外加 `tools/scanner` 和 `tools/DouyinDataReview`；**不含** `data/`、`截图*/`、`tools/downloads`。
- 内置的 DouyinDataReview 有 466 MB 左右，所以安装包/便携版体积在数百 MB 量级，属预期。
- 发布前核对版本号：`package.json` 的 `version` 同时决定产物文件名和程序内显示的版本。
- 自动更新配置在 `electron-builder.json` 的 `publish` 段（generic provider，指向阿里云下载 OSS 桶 `https://wildcode-downloads.oss-cn-chengdu.aliyuncs.com/leadradar/`），打包时会生成 `resources/app-update.yml` 和 `release/latest.yml`。发 Release 时除了安装版、便携版和 blockmap，必须把 `latest.yml` 一起上传，已安装客户端才能发现新版本。
- 检查更新失败时，`main.js` 会用 generic provider 自动切到 GitHub Releases 的 `https://github.com/KBrown102/wildcode-leadradar/releases/latest/download/` 重试（读取同目录 latest.yml，下载也在该地址），所以 OSS 临时不可用或账号被停用时仍能检查更新；Release 里的资产名必须与 latest.yml 一致。
- 官网下载按钮和自动更新都走阿里云下载专用 OSS 桶（`wildcode-downloads/leadradar/`）：发版时把安装版、便携版、blockmap、`latest.yml` 和 `SHA256SUMS-<version>.txt` 同名上传一份，保持与 Release 一致；官网 `site/index.html` 的下载链接指向 OSS，`.github/workflows/check-site-release.yml` 同时接受 GitHub 或 OSS 链接。
- 当前未配置代码签名，Windows SmartScreen 首次运行可能提示未知发布者，选「仍要运行」即可。

## 已知限制与注意

- 微信群（WeFlow）：工作台侧的探测、令牌、群筛选、同步链路已就绪，但 WeFlow-Lite v1.7.0 在部分机器上首次「连接服务」会等数分钟并报启动超时（错误码 824095720099140），属于 WeFlow 自身问题；等它能进主界面并在「设置 → API 服务」启动服务、把访问令牌填进环境页即可同步。另外 WeFlow-Lite 的 CC BY-NC-SA 4.0 协议（非商用）限制了它随产品分发。
- 微信群（chatlog）：官方 2025-10 已停止分发，只作为兜底后端保留。
- QQ 群：QQ NT 的 `nt_msg.db` 是 SQLCipher 加密的，QQ 官方没开读取接口，社区抠密钥的工具要 hook 登录进程、有风控/封号风险，工作台不做；可行路径是导出 txt 导入，一次一个群，范围取决于本机 QQ 保留的历史记录。
- 评论区、搜索引擎、飞书推送仍为占位，没有假装能用。
- 从别的盘拷贝整个项目后，若 Electron 报 `Sandboxed processes cannot read ...`，在项目目录执行一次：`icacls "node_modules\electron\dist" /grant *S-1-15-2-1:(OI)(CI)(RX) /T`。
- 窗口内 F5 刷新、Ctrl+Shift+I 开发者工具；自检用无头截图参数：`LR_SHOT=路径 LR_SHOT_VIEW=v7`，可选 `LR_SHOT_THEME=sea` 和 `LR_SHOT_JS=脚本`。

## 目录结构

```
wildcode-leadradar\
├─ 启动获客雷达.bat        桌面窗口启动（GBK + CRLF）
├─ 浏览器方式启动.bat      浏览器模式启动
├─ 打版.bat                打安装版 + 便携版（GBK + CRLF）
├─ electron-builder.json   打包配置（nsis + portable，x64）
├─ main.js                 Electron 主进程（无边框窗口、托盘与托盘菜单、窗口 IPC、起服务，AUMID com.wildcode.leadradar）
├─ preload.js              只暴露窗口控制与托盘指令回调 lrShell（contextBridge）
├─ package.json
├─ assets\                 图标源图与成品：app_icon.svg / app_icon_1024|512|256.png / app.ico（窗口与托盘共用）/ icon_sizes_preview.png
├─ server\
│  ├─ index.mjs            HTTP 接口 + 静态资源 + 定时同步
│  ├─ store.mjs            data/ 读写、线索状态机、统计
│  ├─ scoring.mjs          粗筛规则 + 启发式打分 + 字段抽取
│  ├─ llm.mjs              OpenAI 兼容模型判定 / 连接测试
│  ├─ pipeline.mjs         同步 → 粗筛 → 打分 → 线索 → 简报
│  ├─ webscan.mjs          平台搜索：扫描器管理、扩词、打分、开场白、线索库、CSV
│  ├─ platforms.mjs        平台搜索数据源注册表：内置平台 + 自定义添加/删除，落盘 data/webscan/platforms.json
│  ├─ tools.mjs            环境检查、下载安装任务队列
│  └─ sources\             douyin.mjs / wechat.mjs（WeFlow + chatlog）/ qq.mjs（探测 + txt 导入）
├─ web\
│  ├─ index.html           外壳：背景层 + 侧边栏 + 内容区 + 窗口按钮条
│  ├─ theme.js             WildCode 五套主题 + 强调色推导
│  ├─ hud.js               无依赖雷达（Canvas 2D）与图表（SVG：趋势柱/横条/直方图/环形），文件名沿用
│  ├─ themes\              rock / sea / pine / sand / paper 五张背景素材
│  ├─ app.css              暗色 token 体系 + 各屏样式
│  └─ app.js               路由、各屏渲染与交互
├─ tools\
│  ├─ DouyinDataReview\    内置的抖音群采集器（随产品分发；仓库不含，从原安装目录或发行页获取）
│  ├─ downloads\           外部工具安装包缓存（仓库不含）
│  └─ scanner\scan.js      平台扫描器（端口 18766，由 webscan.mjs 自动拉起）
└─ release\                打包产物（仓库不含）
```

## 第三方组件

- DouyinDataReview v1.57.0（MIT，https://github.com/ZhangYukwiver/DouyinDataReview ）：内置于 `tools\DouyinDataReview`，原版二进制未修改，声明见该目录 `THIRD-PARTY-NOTICE.md`。
- WeFlow-Lite v1.7.0（CC BY-NC-SA 4.0）：不随产品分发，由用户在「环境与工具」页自行下载安装。

## 许可

本仓库源码公开可见，仅供查看、学习与评估；未经 WildCode 书面许可，不得商用、二次分发或修改后发布。详见 [LICENSE](LICENSE)。第三方组件按其自身许可证执行，见上方「第三方组件」。
