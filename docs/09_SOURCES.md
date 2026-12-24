# 09 — 官方资料索引与核验记录

文档编制日：2026-10-17。本文件中的“已证实”仅指**公开官方文档描述**，不代表已在用户的本机 DSH 版本执行成功。

## 1. 官方项目与架构

- DSH 官方仓库：<https://github.com/deepseek-ai/deepseek-harness>
- DSH 架构说明：<https://deepseek-harness.github.io/deepseek-harness/en/reference/>
- 官方首个插件教程：<https://deepseek-harness.github.io/deepseek-harness/en/develop/basic/>
- 官方插件打包与安装：<https://deepseek-harness.github.io/deepseek-harness/en/develop/basic/publish>
- Cordis 事件系统（官方仓库源码文档）：<https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/develop/framework/events.md>

## 2. 关键事件与审批

- 官方审批 API：<https://deepseek-harness.github.io/deepseek-harness/en/reference/subsystems/approval>
- 官方结构化提问：<https://deepseek-harness.github.io/deepseek-harness/en/reference/subsystems/user-questions>
- 官方 Todo：<https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/todo.md>
- 官方 Session 事件目录：<https://deepseek-harness.github.io/deepseek-harness/en/reference/persistence-catalog>
- 官方工具目录：<https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/tool-catalog.md>

**从这些官方资料能够确认**：

- `todo/write` 整表写入，TodoItem 有 `content` 和 `status` (`pending`, `in_progress`, `completed`)；未提供每项的稳定业务 ID。
- `approval/request` 是 waterfall，`allowed-once` 是唯一放行结果，审批请求不直接重复附带工具参数，通过 `callId` 与工具调用数据关联。
- `user-questions/request` 单独处理结构化输入，不应视为审批的别名。
- 持久事件可以通过 `session/event` 的观察方式处理；详细事件回调签名需要目标源码确认。

## 3. Desktop 特性

- 官方 Desktop README：<https://github.com/deepseek-ai/deepseek-harness/blob/master/apps/desktop/README.md>
- DSH 官方架构 Desktop 部分：<https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/architecture.md>
- 社区报告的本地插件 `link:` + peerDependencies 问题（需确认版本和真实性）：<https://github.com/deepseek-ai/deepseek-harness/discussions/9494>

**已证实**：Desktop 自己管理 `$DSH_HOME/profiles/desktop`，内置 Electron Host 和插件生命周期；同其他 CLI Profiles 不完全相同。

**未证实**：当前用户 Desktop 版本是否允许 Glass 完成审批所有权接管；这里必须做 SPIKE。

## 4. Electron 官方资料

- BrowserWindow API：<https://www.electronjs.org/docs/latest/api/browser-window>
- 窗口创建选项：<https://www.electronjs.org/docs/latest/api/structures/base-window-options>

系统材质 `setBackgroundMaterial('acrylic')` 是 Windows 11 22H2+ 的 Electron API 功能；与透明无边框窗口组合是否能够表现预期效果需要实测。`setIgnoreMouseEvents` 可以开启穿透，但必须具备恢复机制。

## 5. 目标运行环境核验（Codex 本地填写）

2026-10-18 过程延迟专项：只读核对本机 `D:/DSH/resources/app.asar/dsh/node_modules/@deepseek-ai/`，相关包版本均为0.2.1-rc.2。`dsh-api-session-controller/lib/index.js:1546,1573,1604` 证实 `session/follow.request.assistantStream=true` 才返回实时帧与重连基线；1658处为线格式。`dsh-agent-loop/lib/index.js:354,1080,1156` 证实实时start/chunk/end先于/伴随持久消息提交；`dsh-llm/lib/index.js:954,1150` 证实text/reasoning delta、block-end及压缩快照格式。SHA256和本轮验证范围见 `docs/integration-matrix.md`（该轮验收记录未随仓库保存）；未读取用户凭据或修改已安装应用/Profile。

```text
检查日期：2026-10-17
OS + Build：Windows 11 家庭版 中文版 x64 / 26300
Node：PATH=24.15.0 (D:/node)；DSH bundled=24.18.1
pnpm：PATH=12.4.1；DSH bundled metadata=11.7.0
Glass Electron：44.8.0，实际启动与自动化测试通过
DSH CLI 版本：bundled `dsh.cmd`=0.2.0-rc.2；app.asar 内 `dsh-desktop-host/lib/cli.js` --version=0.2.1-rc.2（2026-10-18 实测），不在当前 PATH
DSH Desktop 版本：0.2.1-rc.2（CLI 实测；安装包文件版本未复核），D:/DSH
DSH Git SHA / tag：安装包 commit 未知；参考公开 master=1517a4dbca0a2789ff1d41ba439600f8547d23fa
运行模式：官方 Desktop 已安装；本轮使用 bundled CLI 隔离 Web Profile 测试，并以 app.asar 内 host CLI 做真实 Host 实装联调
Profile：项目 .local-dsh-probe/profiles/web（独立 DSH_HOME，不改用户原 Profile）
核心源码签名校验：PASS，安装包 JS 行为+哈希；未提供 .d.ts，本机 Session 回调实测
真实 todo 事件：PASS，官方 Runtime 的人工夹具 3→2，并已在 Glass 内实装同步（`pnpm test:live`）；非模型任务
真实 Host 认证/观察链：PASS（2026-10-18，隔离 DSH_HOME）：`/connect?interactions=answer` 302+独立 operator Cookie → `session/list` → `remote.mux` → Todo 快照，断开清理与错误 token 拒绝通过；见 docs/evidence/live-dsh/result.json。样例会话为 idle/cold 夹具，不是模型驱动 Agent。
Desktop 插件装载：BLOCKED / 未实测
Approval ownership：BLOCKED / 未注册回答者；真实 Host 上无审批投递
Structured question ownership：BLOCKED / 未注册回答者
备注/复现步骤：见 integration-matrix.md、local-source-signatures.md、evidence/dsh-web-probe.txt
```

请按可复现证据填写，不可从网页最近版本号推定用户当前的安装版本。

### 2026-10-22 首次启动修复复测

Node 24.15.0、工作区 Electron 44.8.0；本机系统 curl、tar、Windows PowerShell/WPF 实际参与隔离首次启动复测。受控下载中断/503、Range 续传、失败重试、真实 Electron 启动和销毁通过；21 文件187测试、lint/typecheck/build 通过。只读取安装版插件公开源码与缓存 manifest/version，没有修改用户 DSH Profile，也没有重新验收真实 Desktop 模型任务或审批所有权。完整方法和边界见 [首次启动恢复](first-run-recovery.md)。

### 2026-10-23 性能与轻量化复测

Windows x64，终端 Node 24.15.0 / pnpm 12.4.1；真实 Electron 44.8.0 进程返回 Node 24.22.0、主显示器 scaleFactor 1.5。桌面生产构建、类型/lint、22 文件206测试，光学/流式与隐藏生命周期验收，以及两轮 OS 私有工作集对照见 [性能与轻量化实测](performance-optimization.md)。部分 GPU/整树内存场景更高，旧 desktop-smoke 在原构建与新构建同一 Todo 断言失败；不声称全部桌面验收或整体内存优化通过。未改 DSH 安装或 Profile，DSH CLI 不在当前 PATH，未重验真实 Desktop 任务与审批所有权。

### 2026-10-23 工具过程延迟复测

只读提取本机安装版 `dsh-api-session-controller`、`dsh-api-remotes`、`dsh-agent-loop` 等公开代码，package 版本 0.2.1-rc.2；`api-session/status` 的 Agent 来源、`session/follow` 实时投递及模型顺序工具提交已从该安装包核对。源文件 SHA-256 保存在本机 `reports/process-sync/installed/sources.json`。22 文件210测试、lint/typecheck/build、工具/文本流式/隐藏生命周期验收通过；受控 Host 下订阅等待从 8,730ms 降到 19ms，工具行完整显示中位数 245ms 降到 26ms。不是用户真实 Desktop 任务对照；未改安装版或 Profile，见 [过程同步报告](process-sync-latency.md)。

### 2026-10-25 代码与交互审查

23 文件214测试、lint/typecheck/build 通过。真实 Electron 的请求草稿、特殊 ID、键盘标签、复制反馈、原生隐藏和 360 DIP 明暗布局已复测；既有 experience/motion/performance/tool-latency 与原生拖动验收通过，旧 desktop-smoke 迁移后整套通过。发现生产 CSS 压缩将独立 scale 改写到 transform，关闭 CSS 压缩后原缩放阈值验收恢复通过，JS 压缩保留。原生内存验收隐藏查询一次超时，独立复跑通过；没有据此声称整体内存改善。未重验安装版 DSH 任务或修改用户 Profile，详见 [审查报告](review-ui-2026-10-25.md)。

### 2026-11-01 鲸鱼水池独立形态

Windows x64 build 26300，终端 Node 24.15.0、pnpm 12.4.1，项目依赖 Electron 44.8.0。在 D 盘独立开发副本构建，并用独立 Electron 配置验证首次安装、旧偏好升级、一次性介绍、三种水池排版与原版视图。DSH CLI 不在当前 PATH，本轮未访问安装版源码、未重验真实模型审批、未改用户 DSH Profile。验证范围与置顶回归时序记录见 [鲸鱼水池形态](whale-pool-form.md)。

### 2026-11-07 设置、胶囊与鲸鱼外观整理

Windows x64 build 26300、Node 24.15.0、pnpm 12.4.1、Electron 44.8.0。本机 DSH Desktop 文件版本为 0.2.2-rc.1，DSH CLI 不在当前 PATH。本轮 lint、类型检查、桌面构建与 24 文件 231 项测试通过。用独立 Electron 配置和 Mock 数据核对速览拖动焦点、上下文用量提示、靠边收纳与展开、三种水池排版、鲸鱼外观和胶囊动效选择，并采集首页截图。真实模型驱动的审批和问答未在本轮验收。

### 2026-11-11 鲸鱼转向与靠边收纳

Windows x64 build 26300、Node 24.15.0、pnpm 12.4.1。使用已安装的 0.4.0 Electron 运行时、独立配置和 Mock 任务验证窗口交互。本机 DSH Desktop 文件版本为 0.2.2-rc.1，DSH CLI 不在当前 PATH。复现了轻舟向右倒游，以及鲸鱼水池开启收纳后仍无法贴边收成小球的问题。

lint、类型检查、生产构建和 24 文件 236 项测试通过。原生窗口核对清流、轻舟、水笺及右下角展开的转向，实测四边拖放收纳、点击还原及关闭动效。安装版通过 DSH 内置 `/status-bar` 重新启动并连接。

手动验证时，在「外观」中分别选择清流、轻舟和水笺，点击小鲸鱼，观察它朝游动方向转身、游到位后转回。再将原版胶囊或收起的小鲸鱼拖到工作区四边松手，检查是否收成小球、点击后能否恢复，及关闭收纳设置后是否维持原形态。将动画设为「关闭」时，仍应能收纳与恢复。

### 2026-11-12 速览拖动与小球展开

使用本机 0.4.0 Electron 和隔离 Mock 配置对照修复前后。打开原版胶囊的速览后拖动正文，确认玻璃微光跟随拖动，松手后轻微回弹至落点。将胶囊靠边收成小球，拖到桌面中间再松手，确认轮廓从落点逐步展开。关闭动效后核对直接拖动与正常点击。lint、类型检查、构建与 239 项测试通过。安装版经 `/status-bar` 重开并连上 DSH。

### 2026-11-12 提示音与水池文字避让

Windows x64 build 26300、Node 24.15.0、pnpm 12.4.1，使用本机 0.4.0 Electron 与隔离的 Mock 任务。lint、类型检查、桌面构建和 241 项测试通过。原生窗口核对五套音色的两种试听、自动提醒、静音和偏好落盘。水池检查三种排版、14 款皮肤与三种窗口大小共 141 个组合，确认鲸鱼和气泡不覆盖文字，并验证展开时序与窄窗滚动。

手测可在「设置 → 窗口 → 任务提醒」切换音色并试听。在鲸鱼水池缩小窗口后检查长标题、状态、步骤和操作按钮，再收起重开，确认鲸鱼停稳后文字才显示。

### 2026-11-12 水池拖动与贴边小鲸鱼展开

Windows x64 build 26300、Node 24.15.0、pnpm 12.4.1，使用本机 0.4.0 Electron 运行时和隔离配置。lint、类型检查、生产构建与 25 文件 245 项测试通过。原生拖动覆盖水笺、清流和轻舟，记录到水面受力、松手后回摆及停稳，窗口落点和标题相对位置稳定。也验证了精简动效和 WebGL 丢失后的 CSS 降级。

手测时打开鲸鱼水池，拖动池面后松手，观察水纹回荡。关闭靠边收纳，把普通小鲸鱼放到屏幕右边和右下角再点击。对照中，旧版展开时经过 10 个原生窗口边界，鲸鱼尺寸先后为 76、47、58 DIP。新版一次定位窗口，原地保持 76 DIP，游动时连续过渡到 58 DIP。

追加复测覆盖四条边和四个角。每处做两轮拖放，松手后约 4–41 毫秒点击同一位置。测试使用 150% 显示缩放和隔离配置。校正鼠标事件的屏幕坐标后，旧版在四边出现 2–3 DIP 的额外滑移。新版 16 次全部展开，原生窗口只扩一次，鲸鱼在扩窗前后起点偏移为 0，最后一次落点调整不超过 1 DIP。采样的 64 张 Electron 窗口合成帧中均有一个鲸鱼轮廓。lint、类型检查、生产构建和 246 项测试通过。

### 2026-11-18 提交反馈、会话与窗口修复

Windows x64 build 26300，Node 24.15.0，pnpm 12.4.1，Electron 44.8.0。通过 `D:/DSH/DeepSeek Harness.exe` 调用安装包内置的官方 DSH CLI 0.2.2-rc.3。用独立 DSH home 和 Electron 用户目录通过认证、实时通道基线、合成会话步骤及断开验证。

`pnpm test:code-ux` 在真实 Electron 中执行审查的 12 项缺陷与 3 项体验路径。验证使用可控宿主，并检查 Windows 全局快捷键、原生窗口边界和取样进程。真实模型审批及问答、官方 Desktop 插件管理页的停用流程仍待实机验收。逐项证据位于本地 `reports/2026-11-18-code-ux-fix-results.md`。

### 2026-11-18 侧边收纳与动画中断回归

在同一 Windows 构建和 Electron 版本上使用 150% 缩放与独立配置。116 条侧边路径通过，包括四边四角收纳、关动效、松手立即展开、收纳时点击还原和动画中切换视图。六次快速收起再展开共采集 176 个收起帧，鲸鱼中心始终位于窗口内。另以 Windows 原生鼠标验证轻舟左下角拖入收纳。

lint、类型检查、生产构建与 25 个文件的 254 项测试通过。16 组桌面及宿主脚本通过，覆盖前述 15 条审查路径。`pnpm test:live` 以官方 CLI 0.2.2-rc.3 验证认证、实时通道、合成 Todo 和断开。详细路径与证据位于本地 `reports/full-regression-2026-11-18/复测报告.md`。跨显示器与混合 DPI、真实模型审批与问答、官方 Desktop 插件停用仍待实机验收。

### 2026-11-18 水池任务、问答与审批回执

使用 `D:/DSH/DeepSeek Harness.exe` 内置的 0.2.2-rc.3 Web 宿主、官方 Agent 循环和本地固定模型，在独立配置中完成一轮提问、拒绝和允许一次。同一窗口依次显示三条正式回执。任务完成时庆祝一次，重新加载窗口后直接呈现完成姿态。断网时换题、同 ID 跨会话迟到回执等情况使用可控宿主复测。可交互小样与桌面实测环境见[本地接入支持矩阵](integration-matrix.md)。

### 2026-11-20 状态栏提醒、断线恢复与分包验证

Windows 上使用 Node.js 24.15.0、pnpm 12.4.1 和 Electron 44.8.0。官方 DSH 测试入口为 `D:/DSH/DeepSeek Harness.exe` 内置的 0.2.2-rc.3 Web 宿主，测试使用独立配置和本地固定模型。

- `node scripts/code-ux-acceptance.mjs follow-up` 验证跨会话请求置顶、保留当前会话、进入请求后返回、按工作目录搜索和独立启动时的连接设置回退。
- `node scripts/pool-session-acceptance.mjs` 让官方宿主加载插件并启动 Electron。提问和审批走完正式回执后，主动切断实时通道，点击“重新连接”并验证新的会话快照和原会话选择。
- 用本机 0.4.1 Electron 缓存的副本模拟升级。0.4.2 源码构建的样包中，轻量入口约 0.39 MiB，应用包约 0.43 MiB，完整包约 155.0 MiB。升级只请求应用包，复用 73 个匹配的 Electron 文件，并成功启动新窗口。

### 2026-12-25 DSH 0.3.0-rc.5 适配

Windows x64，Node 24.15.0，pnpm 12.4.1，Electron 44.8.0。本机安装的 `D:/DSH/DeepSeek Harness.exe` 文件版本 `0.3.0-rc.5`（内嵌 Electron 44.11.5），`dsh-desktop-host/lib/cli.js --version` 输出 `0.3.0-rc.5`。

- 隔离 Web Profile + 只读夹具：`pnpm test:live` 通过。`/connect?interactions=answer` 返回 302 指向 `/api/remote.mux`，`session/list` 读到夹具会话，`session/control` 基线、`$events` ready、`workspace/follow` 基线、合成 Todo（Probe A completed / Probe C in_progress）同步、断开清空、错误 token 拒绝均通过。夹具改用 rc.5 的 `ctx.sessionData.create` → `ctx.sessions.prepare`/`enter`/`announce` → `session.append`，并用 `ctx.effect` 清理。
- 真实 Agent 循环：`node scripts/pool-session-acceptance.mjs` 通过。覆盖跨会话提问与草稿保留、拒绝与允许一次的正式回执、任务完成姿态，以及主动切断实时连接后重新同步原会话。
- 插件取认证链接：rc.5 的 `connection` 服务不再提供 `authenticatedUrl`；`dsh-host-authentication-token` 改为在 `webserver/entry-url` 事件里追加带 token 的入口 URL。`packages/dsh-status-bar/lib/index.js` 新增 `authenticatedLink()`：存在 `connection.authenticatedUrl` 时沿用旧路径，否则在 `ctx.webServer` 上触发 `webserver/entry-url`，选取同源、同路径且仅含一个 `token` 参数的条目（base 取 `webApp.getAdvertisedUrl()`，缺省用 `webServer.getOrigin()`）。该逻辑已在隔离 rc.5 host 中实测拿到 token 入口。
- 只读 asar 核对：`dsh-session-store`（`sessions` 服务）、`dsh-session-data`（`sessionData.create`）、`dsh-host-authentication-token`（`webserver/entry-url`）、`dsh-client-remote-connection`（`tokenLoginUrl` 同法取链接）。
- `pnpm lint`、`pnpm typecheck`、`pnpm build`、`pnpm test`（28 个文件 278 项，含新增的插件 rc.5 取链接用例）通过。证据为本地 `reports/live-rc5/result.json` 与 `reports/live-rc5/steps.png`。
- 仍未验收：官方 Desktop 当前用户配置下的真实模型审批/问答闭环；官方插件管理页的停用流程。

### 2026-12-25 真实使用场景压力测试

新增 `scripts/usage-stress.mjs`（`pnpm test:stress`）：FakeHost 走与 DSH 0.3.0-rc.5 相同的 `/connect`、RPC、`remote.mux` 合同，拉起真实 Electron 构建。默认参数为 90 个会话（8 个持续工作 + 2 个审批/提问 + 80 个空闲）、20 秒持续负载与三种视图循环切换、20 条审批队列峰值、4000 条事件突发、断线重连与冷却阶段。

- 持续负载：20.98 秒内完成 146 次审批（73 次允许一次 / 73 次拒绝）与 51 次提问（25 次 waterfall、26 次 projection 续答），无跨会话混单，notes/activities 上限正常。
- 突发：4000 条事件 720 毫秒内同步完成（约 5,556 条/秒）；渲染帧间隔 p50 3.8ms、p95 3.9ms、最大 19.2ms；同步后 `getState` 平均 6.1ms。
- 峰值队列：20 条待确认同时存在时打开审批视图 21.7 毫秒。
- 重连：断线清空 8 毫秒，重连 25 毫秒，90 个会话与基线 Todo 恢复。
- 内存：基线 426.3MB → 稳定高水位 1235.5MB，冷却两次采样变化 -2.2MB，无持续增长。GPU 进程由 154MB 升到约 700MB 为主要部分：隔离实验里 solid 材质 15 次 morph 仅 +61MB，透明玻璃材质 15 次 +220MB，属玻璃窗口 morph 的一次性 GPU 水位，不是泄漏。另跑 60 秒浸泡 + 8000 条事件（380 次审批、121 次提问、约 5,957 条/秒）同样通过，冷却变化 +2.5MB。
- 压力测试发现并修复：审批视图在「多条提交回执 + 多项待处理队列」时溢出 400×300 视口（回执区 `max-height:42%` 且 `flex:0 0 auto`，把 `.approval-body` 压到 0，决策按钮底部被裁 29px）。已将鲸鱼水池已有的「有待处理请求时把已确认回执折叠为 details」推广到全部形态，并让回执区可收缩；复测几何为 body 50px、footer 181–254 完整可见、`scrollHeight==clientHeight==300`。压力脚本同时增加「决策按钮不得溢出审批视口」的断言。

证据为本地 `reports/usage-stress/result.json`、`result-soak-60s.json` 及截图 `peak-approval-queue.png`、`peak-burst-expanded.png`、`steady-expanded.png`、`final-peek.png`。

### 2026-12-25 Node 24.15.0 Windows 原生崩溃与修复

- 现象：`pnpm test` 偶发在 vitest 启动约 1 秒内直接退出（无 JS 异常），退出码 `0xC0000409`（栈保护快速失败）或 `0xC0000374`（堆损坏）；`pnpm exec vitest run` 亦可复现。`vitest.config.ts` 早有注释：forks pool 曾因 0xC0000409 改用 threads。
- 根因：本机 PATH 的 Node 为 **24.15.0 (win-x64)**。上游 `nodejs/node#63620` 记录 24.15.0 Windows 在回环 TCP 连接路径（libuv `uv__tcp_connect`）存在越界栈写，24.16.0 起修复；另有 `nodejs/node#56645` 的 libuv `UV_HANDLE_CLOSING` 退出崩溃在 24.20.0 才修复。项目的多份测试（FakeHost、bridge、transport 等）会在测试进程内起本机 HTTP/WS 服务并连接，命中该缺陷。
- 验证：Node 24.15.0 连跑 5 次 `pnpm test` 第 3 次崩溃（加上此前 2 次共 3 次）；换 DSH 自带 Node 24.22.3 后直接跑 vitest 4 次 + `pnpm test` 3 次全部通过（0 次崩溃）。
- 修复：把 `D:\node\node.exe` 由 24.15.0 升级为官方 24.22.3（`node-v24.22.3-win-x64.zip` SHA-256 `e612af99f626ab415ea225af6bce5c971feb448cb5cae250bb1c3fa50c5f7d9f` 校验；旧文件保留为 `D:\node\node.exe-24.15.0.bak`）。升级后连跑 `pnpm test` 3 次，均为 278 项全部通过。
- 预防：README 的 Node 前置说明已标注 Windows 上 24.15.0 的原生崩溃与推荐版本。
