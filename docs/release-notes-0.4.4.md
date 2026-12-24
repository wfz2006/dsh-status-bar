# DSH Status Bar v0.4.4

这一版适配了 DeepSeek Harness 0.3.0-rc.5，并包含此前已撤回的 v0.4.3 的全部改动。

## DSH 0.3.0-rc.5 适配

- 新版 DSH 不再通过 `connection.authenticatedUrl()` 提供入口链接，改为在 `webserver/entry-url` 事件中返回带认证的入口地址。插件已改为从该事件获取，旧版 DSH 继续使用原路径。
- 修复了已确认回执与多条待处理请求同时出现时，审批面板溢出、决策按钮被裁切的问题。已确认回执现在在所有形态下都会折叠为可展开的详情。

## 提醒、切换和连接

- 默认跟踪所有会话的待处理请求。其他会话有新请求时，按「待处理提醒范围」和置顶、声音设置通知。点通知可以进入请求，两种外观均提供返回原会话的入口。
- 会话选择器支持搜索标题与工作目录，优先显示待处理和运行中的会话。
- 当 DSH 仍在运行时，点击「重新连接」会向插件申请新认证链接，并在同一宿主恢复原会话。独立启动时仍可粘贴认证地址。
- 修复历史读取失败后未重试、用量清空后残留旧数字，以及打开 DSH 失败无反馈的问题。

## 安装包

- `dsh-status-bar-lite.tgz` 是轻量入口。已缓存相同的 Electron 时，启动只需下载约 0.43 MiB 的应用包 `dsh-status-bar-app.tgz`。首次安装或引擎变化时会自动下载完整运行时。
- `dsh-status-bar.tgz` 是可离线使用的完整包，约 155 MiB。`dsh-glass-plugin.tgz` 保留旧文件名兼容。

`pnpm lint`、`pnpm typecheck`、`pnpm build` 和 `pnpm test`（28 个文件 278 项）通过。在隔离的官方 DSH 0.3.0-rc.5 宿主上，`pnpm test:live` 与 `node scripts/pool-session-acceptance.mjs` 通过。

## 安装到 Windows 11 x64

在装有 DSH CLI 的终端运行下面的命令，然后重启 DSH。

```powershell
dsh plugin --profile desktop add https://github.com/wfz2006/dsh-status-bar/releases/download/v0.4.4/dsh-status-bar.tgz
```

使用 Web 宿主时，把 `desktop` 换成 `web`。也可以从 npm 安装 `dsh-status-bar-plugin@0.4.4`。
