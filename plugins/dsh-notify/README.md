# dsh-notify

DeepSeek Harness 的通知中心。它监听 DSH 中需要人处理的事件，决定是否发起通知，生成一份统一的语义通知，再按“事件类型 × 渠道”路由给各个通知渠道，并记录每条通知是怎样组装、被哪个环节拦下或最终由各渠道发出了什么。

`dsh-notify` 是一个通知 bundle，安装后只有一个市场包，但包含三个可单独开关的组件：

| 组件 | row / 模块 | 职责 |
| --- | --- | --- |
| 通知中心 | `dsh-notify` | 监听事件、资格判断、空闲延迟、去重、文案、路由、限流、记录与预览 |
| Bark 渠道 | `dsh-notify/bark` | 只负责 Bark 设备密钥、推送参数、标题/正文模板以及发送一次 Bark 请求 |
| 本地通知渠道 | `dsh-notify/local` | 把已路由到 `local` 渠道的通知交给操作系统显示，并在点击时打开对应会话 |

在插件管理器中打开本插件的页面，可以单独关闭 Bark 或本地通知组件而不影响通知中心和其他渠道。通知中心是通用的 Hub；其他渠道（例如飞书通知）通过 `notify` 服务注册，不需要修改本插件。

## 兼容版本

当前版本在 DSH 0.4.0-rc.1 上验证，`package.json` 的 `engines.dsh` 声明为 `^0.4.0-rc.1`。通知中心以 `{ prepend: true }` 注册审批与结构化提问的 waterfall 监听器，先记录待处理请求，再通过 `next()` 委托给真正的回答者，不改变用户看到的卡片或审批结果。自动审查通知在委托返回后读取 `dsh-auto-review-feedback` 的译文；未安装该插件、翻译未完成、失败或审批已经处理时，退回审查意见原文或不再发送。

## 安装与设置

在 DeepSeek Harness 的「插件」页打开 Discover（索引源见 [dsh-plugins](https://github.com/chofuhoyu/dsh-plugins)），找到本插件安装；也可以从本仓库的 `plugins/dsh-notify` 目录安装：

```sh
dsh plugin --profile web add 'git+https://github.com/chofuhoyu/dsh-plugins.git#main&path:/plugins/dsh-notify'
```

此前单独安装的 `dsh-notify-local` 已并入本插件。如果它仍在 profile 中，请先在插件页移除旧包，再安装或更新本插件；两个包同时启用会争用同一个 `notify-local` row、`local` 渠道和页面路由。

安装后刷新 Web 页面，打开「设置 → 通知」。通知设置只有这一个一级入口，页面顶部用「通知中心」「Bark」「本地通知」三个选项卡切换通用策略、不同渠道的设置与状态；本地通知不再单独占用左侧设置导航。

1. **通知中心**：通知总开关、消息语言、是否包含子代理、结束通知延迟、去重窗口和事件路由表。事件路由的行是通知事件，列是当前已注册的渠道；每个格子可独立开关，新注册的渠道默认接收所有事件类型。组装预览和最近通知记录也在这个选项卡中。
2. **Bark**：在 Bark App 首页复制推送密钥，填写到「Bark → 设备密钥」。密钥保存在 DSH 凭据库，不会写入配置文件；没有凭据服务时退回插件配置。这里还设置 Bark 服务器地址、标题/正文模板、通知级别、铃声、分组、图标、打开方式、点击通知时的备用链接，以及每分钟限流。点击「发送测试」会向 Bark 渠道发送一条测试通知；它会绕过总开关、事件路由与限流，并在通知记录中留下一条 `test`。
3. **本地通知**：查看系统通知权限并启用通知、发送只走本地渠道的测试通知，以及查看不同平台的行为说明。通知的产生时机、路由和文案仍由「通知中心」统一决定。

如果只想使用另一个渠道，可以关闭 Bark 或本地通知组件；此时页面仍可查看和修改通知中心，对应渠道的选项卡会提示组件未启用。

## 通知的组装过程

每次事件先由通知中心处理，渠道只拿到已经成形的 `notification`：

1. **触发与资格判断**：审批、自动审查、沙盒提权、提问、一轮结束、运行错误。默认不通知子代理会话；错误停止的那一轮不会再补发结束通知。
2. **归一与去重**：同一事件在去重窗口内只触发一次；相同的审批、问题或错误由稳定键识别。
3. **等待与复核**：一轮结束默认等待 60 秒，并重新检查是否仍在运行、存在待处理的审批或提问、轮次未关闭、存在排队输入，或 armed 的活跃目标会自动继续下一轮。被这些条件拦下的“一轮结束”也会以 `pending-request`、`goal-active`、`turn-open`、`input-queued`、`duplicate-turn` 等原因出现在记录里。
4. **生成语义通知**：通知中心按事件类型和消息语言生成 `kindLabel`、`detail` 与统一的变量表；默认标题是 `[DSH] {sessionTitle}`，正文是 `detail`。这是与渠道无关的“通知是什么意思”。
5. **解析链接**：已注册的链接提供方（例如 `dsh-relay`）可以按本次通知的会话目标返回地址，放进 `notification.links`。例如 `relay` 提供方返回 `https://dsh.ryohai.fun/s/<令牌>`。提供方失败或没有地址时不影响通知。
6. **路由与渠道投递**：按路由矩阵选出渠道，并行投递，单个渠道失败、超时或被限流不会影响其他渠道。每个渠道自行决定如何呈现或使用链接：Bark 默认把中继地址作为点击目标，否则使用自己的备用链接模板；本地通知等渠道可以直接使用 `notification.target`（会话 ID、请求 ID 等）跳回对应会话，不必经过 URL。
7. **记录**：每一步的结果进入内存里的最近 50 条记录，包含通知中心语义、各渠道实际渲染的标题/正文/链接和失败原因。记录不落盘，DSH 重启后清空。

在「通知中心 → 组装预览」中选择事件类型，可以看到通知中心生成的语义内容，以及每个已注册渠道用**已保存的配置**渲染出的结果；预览不会发送任何内容。`/api/notify/status` 会被设置页轮询，用来更新最近记录和计数。

## 通知记录中的状态

- 整体状态：`delivered`（全部成功）、`partial`（有成功也有失败/被限流）、`failed`（尝试了但全部失败）、`blocked`（在路由前或渠道限流处没有尝试）。
- 整体拦截原因：`disabled`、`subagent`、`no-channel`、`route-disabled`、`duplicate`、`disposed`。
- 渠道结果：`sent`、`failed`（带 `error`）、`blocked`（如 `rate-limited`）；`no-device-key` 是 Bark 渠道的失败原因。
- 通知中心计数：`raised`、`delivered`、`partial`、`failed`、`blocked`。

## Bark 渠道模板

Bark 的标题和正文模板支持以下变量；未知变量原样保留，不适用的变量为空字符串。

`kindLabel`、`detail`、`sessionTitle`、`project`、`cwd`、`tool`、`reason`、`question`、`mode`、`error`、`time`、`host`、`turn`、`goal`

默认模板保持原有习惯：标题 `[DSH] {sessionTitle}`，正文 `{detail}`，正文不附加时间、落款或空行。消息语言（中文/英文）属于通知中心，修改它会改变 `kindLabel` 和 `detail`，已保存的模板不受影响。`useRelayLink` 开启时（默认）优先使用通知里 `links.relay.url`；关闭或没有可用中继地址时才渲染「点击打开」模板。

`{sessionTitle}` 取不到会话标题时回退为项目目录名。默认标题开头的 `[DSH]` 用于在 Bark 通知中识别来源。iOS 的分组标题固定显示 App 名称，因此 `group` 只决定哪些通知归为一组、在通知中心折叠。

默认通知图标为仓库内的 PNG（`icon.png`），可在设置中改为任意 http(s) 图片地址；Bark 在设备上缓存该地址，首次下载失败或超时会退回 Bark 默认图标。

## 本地通知渠道

本地通知组件（`dsh-notify/local`）把通知中心已经决定并发起的通知交给操作系统通知中心显示，点击通知时打开该通知对应的 DSH 会话。通知的产生时机、过滤、去重、文案与路由仍全部由通知中心决定；本组件不监听 DSH 事件，也不改写通知内容。它的设置在「设置 → 通知 → 本地通知」选项卡中，用于查看系统通知权限和发送一条只走 `local` 渠道的测试通知；切换选项卡不会停止页面上的投递循环。

### 平台

当前针对 macOS 27 与 Windows 11：

- **macOS 的 DSH Desktop 与 DSH Web**：页面调用 Web Notifications API，由 Electron 或浏览器的原生通知桥接显示通知。macOS 上使用 `UNUserNotificationCenter`（Electron 44 的当前实现）。点击后除了打开会话，DSH Desktop 还会通过 `dsh://open` 把主窗口带回前台。
- **Windows 的 DSH Web**：页面调用同一套 Notifications API，由当前浏览器显示系统通知。点击后在浏览器中打开对应会话；通知的身份是浏览器，而不是 DSH 应用。浏览器 profile 需要安全上下文（`http://127.0.0.1`、`http://localhost` 或 HTTPS）；用局域网明文 HTTP 打开时浏览器可能不提供 Notifications API。
- **Windows 的 DSH Desktop**：Host 通过 Windows PowerShell 5.1 调用 Windows 内置的 WinRT toast API，以本渠道自己的 AppUserModelID `dsh-notify-local`（在系统通知设置里显示为 **DSH Notify**）显示原生 toast。不能借用 DSH shell 的 AUMID：Windows 会把该 AUMID 的 toast 激活交给 DSH shell 自己的 COM 激活器，而它不认识本渠道发出的 toast；`activationType="protocol"` 在未打包的桌面应用上也不会可靠派发，部分 Windows 11 环境还会直接弹出“获取打开此链接的应用”。点击改由本插件注册的当前用户 COM 激活器接收。系统通知权限由 Windows 的“通知 → DSH Notify”控制。

系统通知需要操作系统允许 DSH Notify（Windows 桌面版）、DeepSeek Harness（macOS 桌面版）或当前浏览器发送通知。macOS 27 上旧的 `NSUserNotification` 接口已经不会为第三方应用显示横幅，因此本组件使用当前的通知接口链路。Windows Desktop 不需要开始菜单快捷方式：渠道会在第一次显示通知前用当前用户权限注册自己的 AUMID、图标和 COM 激活器。

通知只在有 DSH 页面连接时显示。关闭全部 DSH 页面后，通知中心没有可以接收通知的页面，该渠道会在通知记录中记为 `no-local-client`，不会排队等待下一次打开。多个页面同时打开时，每个通知只交给其中一个页面尝试显示：已授权、已聚焦、可见的页面优先；没有任何已授权页面时，渠道会报告 `permission-required` 或 `permission-denied`。

macOS 上，Electron 的 `UNUserNotificationCenter` 后端有一个已知上游限制：DSH 窗口已经处于前台时显示的系统横幅，点击回调可能不会交给通知所有者。此时通知仍会显示，但点击可能只关闭横幅，不会跳转会话；直接在 DSH 窗口里处理即可。DSH 不在前台时的通知点击不受这个限制。官方 DSH Desktop 使用签名并公证的应用包；Electron 42 起 macOS 通知需要带有效签名的应用包，因此从源码以未签名模式启动的桌面开发实例可能不显示系统通知。

Windows Desktop 第一次显示通知前会准备点击链路：创建 `%LOCALAPPDATA%\dsh-notify-local\actions` 作为点击收件箱；把包内的 `windows-activator.ps1` 复制到 `%LOCALAPPDATA%\dsh-notify-local\windows-activator.ps1`；在 `HKCU\Software\Classes\AppUserModelId\dsh-notify-local` 写入 DisplayName（`DSH Notify`）、CustomActivator 和 IconUri；在 `HKCU\Software\Classes\CLSID\{7B6E4D3A-2C5F-4E8A-9D1B-6A0C3F2E8D74}\LocalServer32` 注册当前用户的 COM 本地服务。服务通过 `conhost --headless` 隐藏启动 Windows PowerShell（没有 headless 控制台时退回 `-WindowStyle Hidden`），运行稳定的 activator 副本并把点击参数写入收件箱。Host 还会启动一份跟随自己进程的 activator 作为热服务，点击无需冷启动；Host 退出后，Windows 的 DcomLaunch 仍会按注册命令拉起 activator，空闲 10 分钟后退出。升级不会让注册命令指向被替换的插件安装目录。旧版本在 `HKCU\Software\Classes\dsh-notify-local` 留下的协议处理程序会在注册时删除，早期的 `state.json` 与回环点击服务不再使用。

组件停止时会结束热服务并停止读取收件箱，但保留 COM 注册和稳定 activator 副本，因此 DSH 退出后点击遗留通知仍会写入点击目标，由下一次运行的 Host 取走。Windows Desktop 的「设置 → 本地通知」里有「Windows 通知集成」卡片，会说明这些当前用户数据和注册项，并提供「移除注册和本地文件」按钮（移除后本地组件保持启用时，下一次通知会重新准备）。也可以手动移除注册项和状态目录：

```powershell
reg delete "HKCU\Software\Classes\AppUserModelId\dsh-notify-local" /f
reg delete "HKCU\Software\Classes\CLSID\{7B6E4D3A-2C5F-4E8A-9D1B-6A0C3F2E8D74}" /f
Remove-Item "$env:LOCALAPPDATA\dsh-notify-local" -Recurse -Force
```

预览和测试可以用 `DSH_NOTIFY_LOCAL_STATE_DIR` 覆盖这个状态目录；预览会把它指向隔离 DSH home 下的 `notify-local`，不会读写当前用户真实的收件箱。

### 点击行为

通知携带通知中心的 `target`，其中包括会话 id。点击通知时：

macOS 与 DSH Web 中，页面的 Notification `click` 回调直接处理点击。Windows Desktop 中，toast 使用后台激活，Windows 把 `launch` 里的 URI 交给 AUMID 注册的 COM 激活器；activator 把参数原子写入收件箱，Host 读取文件、把点击目标放进页面的长轮询并抬起主窗口。两条路径随后都：

1. 尝试聚焦当前 DSH 页面。
2. 在 DSH Desktop 中额外请求 Host 执行 `dsh://open`，让主窗口从最小化或后台恢复到前台。
3. 调用客户端 `uiWorkspace.openSession(sessionId)` 选中对应会话；如果是 subagent 会话，使用的仍是该会话 id，由客户端解析其持久地址。

测试通知没有会话目标，点击时只会把 DSH 页面带回前台，不改变当前会话。

### Host 路由与失败原因

本地通知的 Host 入口向 `notify` 服务注册 id 为 `local` 的渠道。页面通过 `/api/notify-local` 下的路由接入：

| 路由 | 方法 | 用途 |
| --- | --- | --- |
| `/api/notify-local/poll` | GET | 页面的长轮询，携带客户端 id、可见性、聚焦、权限和桌面标识 |
| `/api/notify-local/ack` | POST | 页面报告浏览器是否接受了通知 |
| `/api/notify-local/state` | POST | 页面在焦点或可见性变化时刷新长轮询状态 |
| `/api/notify-local/focus` | POST | DSH Desktop 页面请求把主窗口带回前台 |
| `/api/notify-local/toast` | POST | Windows Desktop 页面请求显示一条原生 toast |
| `/api/notify-local/windows-cleanup` | POST | Windows Desktop 设置页移除当前用户的 COM 注册、收件箱和 activator 文件 |

所有路由都在 `/api` 下，由 Connection 的 owner peer 认证保护。渠道返回的失败原因会进入通知记录：

- `no-local-client`：等待截止前没有页面开启长轮询
- `not-acknowledged`：通知已经交给页面，但页面没有在截止前确认
- `permission-required` / `permission-denied`：浏览器权限还没有允许或被拒绝
- `not-supported`：当前客户端或 Host 不支持所用的通知路径
- `display-failed`：浏览器拒绝创建通知
- `toast-failed`：Windows 原生 toast 没有确认显示
- `toast-setup-failed`：Windows 点击收件箱、COM 激活器或当前用户注册无法准备
- `disposed`：组件正在停止

长轮询在 20 秒后以 `204` 结束并由页面立即重试；通知交给页面后最多等待 5 秒确认；等待页面出现最多 3 秒。Windows Desktop 的点击目标也经过同一个长轮询，携带 `click.target`，不需要页面确认。Linux 不在当前支持范围内。页面只在当前 Hub 的 `notify` 服务包含 `local` 渠道时运行投递循环；关闭 `notify-local` 组件后，循环会在下一次轮询发现路由不存在时停止，并在页面重新聚焦时再次检查，不会持续请求。

## 凭据与环境变量

- Bark 推送密钥的凭据名是 `DSH_NOTIFY_BARK_DEVICE_KEY`；也可以设置同名环境变量。环境变量存在时页面只读。
- 旧版 Bark 插件的配置与凭据**不会自动迁移**；本插件使用自己的 row 配置，请在设置页重新填写并按需重新配对中继。
- 通知中心的记录、待处理请求、去重与限流状态都只在内存中，重启后重新开始。

## Host 服务与渠道契约

通知中心在自己的 Host 插件上下文里提供 `notify` 服务（`ctx.provide('notify', service)`），当前协议为 1：

```text
registerChannel({ id, label, maxPerMinute, deliver(notification), preview?(notification) }) -> disposer
registerLinkProvider({ id, label, linkFor(notification) -> { url, label? } | undefined }) -> disposer
channels() -> [{ id, label, maxPerMinute }]
routes() -> { channels, routes, providers }
preview(kind?, overrides?) -> Promise<preview document>
```

`id` 必须是小写字母、数字和连字符。`deliver` 返回 `{ ok, error?, rendered?: { title?, body?, url? } }`；返回的 `rendered` 会写入通知记录。`maxPerMinute` 由通知中心在渠道维度执行。渠道自己的配置属于该渠道的 plugin row，Hub 不读取它。Bark 和本地通知组件都通过 `ctx.inject(['notify'], ...)` 注册，所以它们可以先于或晚于 Hub 激活。

**客户端渠道**接入 Host 侧的同一个 `notify` 服务，点击后自行调用 DSH 客户端能力打开会话；通知中心不生成 `dsh://` 链接，也不认识任何具体渠道或中继插件。本地通知组件就在本包内，使用本包唯一的客户端模块；其他外部渠道可以继续通过这个接口注册。

「通知」设置页顶部的渠道选项卡只对应本 bundle 内置的 Bark 与本地通知渠道：Bark 的选项卡管理 Bark 自己的投递设置，本地通知的选项卡管理权限与测试。其他插件注册的渠道仍然自动出现在「通知中心 → 事件路由」的列中，它们自己的设置页由各自插件提供；通知中心不读取或代管渠道配置。

## 自动审查文案

如果安装了 `dsh-auto-review-feedback`，通知中心对自动审查事件通过它提供的可选 `autoReviewFeedback` Host 服务读取当前语言下的审查译文；未安装、不支持或翻译未完成时退回审查意见原文。等待翻译期间审批若已处理则不再发通知。该服务是可选能力，不安装也不影响审批通知。

## 文件结构与检查

```text
index.js              通知中心 Host 入口
bark.js               Bark 渠道组件 Host 入口
local.js              本地通知组件 Host 入口
host/hub.js           事件监听、组装、路由、限流、记录
host/notify-config.js Hub 配置与路由校验
host/bark-channel.js  Bark 渠道实现
host/bark-config.js   Bark 渠道配置校验
host/bark.js          Bark HTTP 传输
host/local/           本地通知组件：渠道、长轮询、焦点、Windows toast 与脚本
host/messages.js      语义文案、标题/正文模板与示例变量
host/http.js          /api/notify 与 /api/bark 的设置路由
bark/locale/          Bark 组件行的显示元数据
local/locale/         本地通知组件行的显示元数据
local/icon.svg        本地通知组件行的图标
client.js             统一设置页（顶部选项卡：通知中心、Bark、本地通知）
```

```sh
node plugins/dsh-notify/scripts/smoke.mjs
node plugins/dsh-notify/scripts/smoke-local.mjs
node plugins/dsh-notify/scripts/check-client.mjs
node plugins/dsh-notify/scripts/check-client-local.mjs

# 可运行预览：通知设置页的渠道选项卡
npm run preview -- dsh-notify --scenario notification-settings-tabs
```

这些脚本不依赖浏览器或额外 npm 包，也不访问网络或读取真实 DSH profile、Bark 密钥：Bark 投递在内存中模拟，本地通知只使用隔离的临时状态目录与假的进程调用。中继服务器和远程会话网页由 [`dsh-relay`](../dsh-relay/README.md) 插件与独立部署的 [dsh-relay-server](https://github.com/chofuhoyu/dsh-plugins/tree/main/services/dsh-relay-server) 提供。
