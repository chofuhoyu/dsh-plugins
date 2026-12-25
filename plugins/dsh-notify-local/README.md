# dsh-notify-local

`dsh-notify` 的本地通知渠道。它向通知中心的 `notify` 服务注册一个 id 为 `local` 的渠道，
把通知中心已经决定并发起的通知交给操作系统的通知中心显示；点击通知时打开该通知对应的
DSH 会话。通知的产生时机、过滤、去重、文案与路由仍全部由 `dsh-notify` 决定，本插件不监听
DSH 事件，也不改写通知内容。

## 平台

当前针对 macOS 27 与 Windows 11：

- **macOS 的 DSH Desktop 与 DSH Web**：页面调用 Web Notifications API，由 Electron 或浏览器
  的原生通知桥接显示通知。macOS 上使用 `UNUserNotificationCenter`（Electron 44 的当前实现）。
  点击后除了打开会话，DSH Desktop 还会通过 `dsh://open` 把主窗口带回前台。
- **Windows 的 DSH Web**：页面调用同一套 Notifications API，由当前浏览器显示系统通知。点击后
  在浏览器中打开对应会话；通知的身份是浏览器，而不是 DSH 应用。浏览器 profile 需要安全上下文
  （`http://127.0.0.1`、`http://localhost` 或 HTTPS）；用局域网明文 HTTP 打开时浏览器可能不提供
  Notifications API。
- **Windows 的 DSH Desktop**：Host 通过 Windows PowerShell 5.1 调用 Windows 内置的 WinRT
  toast API，用已安装 DSH Desktop 的 AppUserModelID（从打包清单读取，回退
  `com.deepseek.dsh`）显示原生 toast。DSH Desktop 渲染进程使用 Electron 的默认
  AppUserModelID，它可能与安装器写入开始菜单快捷方式的 AUMID 不一致，导致 Windows 静默丢弃
  toast；桌面端因此改由 Host 显示原生 toast。系统通知权限由 Windows 的“通知 → DeepSeek
  Harness”控制。

系统通知需要操作系统允许 DeepSeek Harness（桌面版）或当前浏览器发送通知。macOS 27 上旧的
`NSUserNotification` 接口已经不会为第三方应用显示横幅，因此本插件使用当前的通知接口链路。
Windows Desktop 的安装包需要提供已注册的开始菜单快捷方式；从免安装目录或源码直接启动、没有
该快捷方式的实例可能无法显示 toast，这种情况下可以改用浏览器中的 DSH Web。

通知只在有 DSH 页面连接时显示。关闭全部 DSH 页面后，通知中心没有可以接收通知的页面，
该渠道会在通知记录中记为 `no-local-client`，不会排队等待下一次打开。多个页面同时打开时，
每个通知只交给其中一个页面尝试显示：已授权、已聚焦、可见的页面优先；没有任何已授权页面时，
渠道会报告 `permission-required` 或 `permission-denied`。

macOS 上，Electron 的 `UNUserNotificationCenter` 后端有一个已知上游限制：DSH 窗口已经处于
前台时显示的系统横幅，点击回调可能不会交给通知所有者。此时通知仍会显示，但点击可能只关闭
横幅，不会跳转会话；直接在 DSH 窗口里处理即可。DSH 不在前台时的通知点击不受这个限制。
官方 DSH Desktop 使用签名并公证的应用包；Electron 42 起 macOS 通知需要带有效签名的应用包，
因此从源码以未签名模式启动的桌面开发实例可能不显示系统通知。

Windows Desktop 第一次显示通知时会做三件事：在 `127.0.0.1` 的随机端口启动点击回环服务；把
端口和随机令牌写入 `%LOCALAPPDATA%\dsh-notify-local\state.json`；在
`HKCU\Software\Classes\dsh-notify-local` 注册指向插件内 `windows-click.vbs` 的协议处理程序。
协议处理程序由 `wscript.exe` 隐藏启动，读取状态文件，把会话 id 用 POST 发回本机服务。插件
停止时会删除状态文件，但保留协议注册，因此 DSH 退出后点击遗留通知仍能通过 `dsh://open`
打开或聚焦 DSH，只是不再跳转会话。移除注册表项可用：

```powershell
reg delete "HKCU\Software\Classes\dsh-notify-local" /f
```

## 安装与启用

在 DeepSeek Harness 的「插件」页打开 Discover（索引源见
[dsh-plugins](https://github.com/chofuhoyu/dsh-plugins)），找到「本地通知」安装；也可以从
本仓库的 `plugins/dsh-notify-local` 目录安装：

```sh
dsh plugin --profile web add 'git+https://github.com/chofuhoyu/dsh-plugins.git#main&path:/plugins/dsh-notify-local'
```

安装后刷新页面，并确保同时安装并启用了 `dsh-notify` 通知中心。然后在「设置 → 本地通知」：

1. 查看系统通知权限。浏览器 profile 首次需要点击「启用通知」并允许此站点；macOS 的 DSH
   Desktop 权限由应用授予；Windows 的 DSH Desktop 在系统通知设置中控制，页面把原生通道路由
   视为可用。
2. 点击「发送测试通知」。它通过通知中心的测试入口只发送到 `local` 渠道，绕过总开关、事件
   路由和限流，并在通知记录中留下一条 `test`。
3. 在「设置 → 通知」的组装与路由表中，本地渠道会作为新的一列出现，默认接收所有事件类型。
   每个事件类型可以单独开关。

如果权限已允许但仍不显示通知，请在操作系统的通知设置中允许 DeepSeek Harness 或当前浏览器，
并确认通知没有进入系统的专注模式或勿扰模式。Windows Desktop 若已在系统通知设置中允许
DeepSeek Harness 仍无 toast，请先使用「发送测试通知」确认，并检查通知记录中的失败原因。

## 点击行为

通知携带通知中心的 `target`，其中包括会话 id。点击通知时：

macOS 与 DSH Web 中，页面的 Notification `click` 回调直接处理点击。Windows Desktop 中，点击
由协议处理程序回传到本机服务，Host 再把点击目标放进页面的长轮询。两条路径随后都：

1. 尝试聚焦当前 DSH 页面。
2. 在 DSH Desktop 中额外请求 Host 执行 `dsh://open`，让主窗口从最小化或后台恢复到前台。
3. 调用客户端 `uiWorkspace.openSession(sessionId)` 选中对应会话；如果是 subagent 会话，
   使用的仍是该会话 id，由客户端解析其持久地址。

测试通知没有会话目标，点击时只会把 DSH 页面带回前台，不改变当前会话。

## Host 契约

Host 入口向 `notify` 服务注册：

```text
id: local
label: Local
deliver(notification) -> { ok, error?, rendered? }
preview(notification) -> { title, body }
```

`deliver` 把通知中心的 `title`、`body` 和 `target` 交给一个已连接的页面，等待页面确认它已经
完成显示请求（浏览器创建通知，或 Windows 页面请求 Host 显示 toast）。页面通过
`/api/notify-local` 下的路由接入：

| 路由 | 方法 | 用途 |
| --- | --- | --- |
| `/api/notify-local/poll` | GET | 页面的长轮询，携带客户端 id、可见性、聚焦、权限和桌面标识 |
| `/api/notify-local/ack` | POST | 页面报告浏览器是否接受了通知 |
| `/api/notify-local/state` | POST | 页面在焦点或可见性变化时刷新长轮询状态 |
| `/api/notify-local/focus` | POST | DSH Desktop 页面请求把主窗口带回前台 |
| `/api/notify-local/toast` | POST | Windows Desktop 页面请求显示一条原生 toast |

所有路由都在 `/api` 下，由 Connection 的 owner peer 认证保护。渠道返回的失败原因会进入通知
记录：

- `no-local-client`：等待截止前没有页面开启长轮询
- `not-acknowledged`：通知已经交给页面，但页面没有在截止前确认
- `permission-required` / `permission-denied`：浏览器权限还没有允许或被拒绝
- `not-supported`：当前客户端或 Host 不支持所用的通知路径
- `display-failed`：浏览器拒绝创建通知
- `toast-failed`：Windows 原生 toast 没有确认显示
- `toast-setup-failed`：Windows 点击回环服务或协议处理程序无法准备
- `disposed`：渠道正在停止

长轮询在 20 秒后以 `204` 结束并由页面立即重试；通知交给页面后最多等待 5 秒确认；等待页面出现
最多 3 秒。Windows Desktop 的点击目标也经过同一个长轮询，携带 `click.target`，不需要页面确认。
Linux 不在当前支持范围内。

## 文件结构与检查

```text
index.js                 Host 入口：注册渠道与页面路由
host/local-channel.js    通知中心渠道契约与内容截断
host/notifier.js         页面长轮询、页面选择、确认与超时
host/http.js             /api/notify-local 路由与输入校验
host/focus.js            DSH Desktop 主窗口唤起
host/windows.js          Windows 原生 toast、回环点击服务与协议注册
host/windows-toast.ps1   Windows toast 显示脚本
host/windows-register.ps1 协议注册脚本
host/windows-click.ps1  协议点击转发脚本
host/windows-click.vbs  隐藏启动点击脚本的包装
client.js                轮询、Notifications API、Windows 原生路径、点击跳转与设置页
```

```sh
node plugins/dsh-notify-local/scripts/smoke.mjs
node plugins/dsh-notify-local/scripts/check-client.mjs
```

两个脚本都不依赖浏览器或额外 npm 包。`smoke.mjs` 检查 Host 渠道、长轮询、确认、选择、超时、
点击队列、焦点命令、Windows toast 桥接、PowerShell/VBS 脚本的静态契约和入口的可选服务边界；
`check-client.mjs` 检查客户端注册、文案覆盖、浏览器与 Windows 原生交付、点击跳转和未授权时的
失败确认。
