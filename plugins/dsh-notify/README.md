# dsh-notify

DeepSeek Harness 的通知中心。它监听 DSH 中需要人处理的事件，决定是否发起通知，生成一份统一的语义通知，再按“事件类型 × 渠道”路由给各个通知渠道，并记录每条通知是怎样组装、被哪个环节拦下或最终由各渠道发出了什么。

`dsh-notify` 是一个通知 bundle，安装后只有一个市场包，但包含两个可单独开关的组件：

| 组件 | row / 模块 | 职责 |
| --- | --- | --- |
| 通知中心 | `dsh-notify` | 监听事件、资格判断、空闲延迟、去重、文案、路由、限流、记录与预览 |
| Bark 渠道 | `dsh-notify/bark` | 只负责 Bark 设备密钥、推送参数、标题/正文模板以及发送一次 Bark 请求 |

在插件管理器中打开本插件的页面，可以单独关闭 Bark 组件而不影响通知中心本身。通知中心是通用的 Hub；其他渠道（例如飞书通知）通过 `notify` 服务注册，不需要修改本插件。同仓库的 [dsh-notify-local](../dsh-notify-local/README.md) 通过这个接口提供本地系统通知渠道。

## 安装与设置

在 DeepSeek Harness 的「插件」页打开 Discover（索引源见 [dsh-plugins](https://github.com/chofuhoyu/dsh-plugins)），找到本插件安装；也可以从本仓库的 `plugins/dsh-notify` 目录安装：

```sh
dsh plugin --profile web add 'git+https://github.com/chofuhoyu/dsh-plugins.git#main&path:/plugins/dsh-notify'
```

安装后刷新 Web 页面，打开「设置 → 通知」：

1. **事件路由**：表格的行是通知事件，列是当前已注册的渠道；每个格子可独立开关。新注册的渠道默认接收所有事件类型。
2. **总开关与策略**：通知总开关、消息语言、是否包含子代理、结束通知延迟、去重窗口。这些策略属于通知中心，对所有渠道生效。
3. **Bark 渠道**：在 Bark App 首页复制推送密钥，填写到「通知 → 设备密钥」。密钥保存在 DSH 凭据库，不会写入配置文件；没有凭据服务时退回插件配置。还可设置 Bark 服务器地址、标题/正文模板、通知级别、铃声、分组、图标、打开方式、点击通知时的备用链接，以及每分钟限流。
4. 点击「发送测试」向 Bark 渠道发送一条测试通知；它会绕过总开关、事件路由与限流，并在通知记录中留下一条 `test`。

如果只想使用另一个渠道，可以关闭 Bark 组件；此时页面仍可查看和修改通知中心，但 Bark 设置区会提示组件未启用。

## 通知的组装过程

每次事件先由通知中心处理，渠道只拿到已经成形的 `notification`：

1. **触发与资格判断**：审批、自动审查、沙盒提权、提问、一轮结束、运行错误。默认不通知子代理会话；错误停止的那一轮不会再补发结束通知。
2. **归一与去重**：同一事件在去重窗口内只触发一次；相同的审批、问题或错误由稳定键识别。
3. **等待与复核**：一轮结束默认等待 60 秒，并重新检查是否仍在运行、存在待处理的审批或提问、轮次未关闭、存在排队输入，或 armed 的活跃目标会自动继续下一轮。被这些条件拦下的“一轮结束”也会以 `pending-request`、`goal-active`、`turn-open`、`input-queued`、`duplicate-turn` 等原因出现在记录里。
4. **生成语义通知**：通知中心按事件类型和消息语言生成 `kindLabel`、`detail` 与统一的变量表；默认标题是 `[DSH] {sessionTitle}`，正文是 `detail`。这是与渠道无关的“通知是什么意思”。
5. **解析链接**：已注册的链接提供方（例如 `dsh-relay`）可以按本次通知的会话目标返回地址，放进 `notification.links`。例如 `relay` 提供方返回 `https://dsh.ryohai.fun/s/<令牌>`。提供方失败或没有地址时不影响通知。
6. **路由与渠道投递**：按路由矩阵选出渠道，并行投递，单个渠道失败、超时或被限流不会影响其他渠道。每个渠道自行决定如何呈现或使用链接：Bark 默认把中继地址作为点击目标，否则使用自己的备用链接模板；本地通知等渠道可以直接使用 `notification.target`（会话 ID、请求 ID 等）跳回对应会话，不必经过 URL。
7. **记录**：每一步的结果进入内存里的最近 50 条记录，包含通知中心语义、各渠道实际渲染的标题/正文/链接和失败原因。记录不落盘，DSH 重启后清空。

在「组装预览」中选择事件类型，可以看到通知中心生成的语义内容，以及每个已注册渠道用**已保存的配置**渲染出的结果；预览不会发送任何内容。`/api/notify/status` 会被设置页轮询，用来更新最近记录和计数。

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

`id` 必须是小写字母、数字和连字符。`deliver` 返回 `{ ok, error?, rendered?: { title?, body?, url? } }`；返回的 `rendered` 会写入通知记录。`maxPerMinute` 由通知中心在渠道维度执行。渠道自己的配置属于该渠道的 plugin row，Hub 不读取它。Bark 组件通过 `ctx.inject(['notify'], ...)` 注册，所以它可以先于或晚于 Hub 激活。

**客户端渠道**（例如 [dsh-notify-local](../dsh-notify-local/README.md) 提供的本地通知）不在本包内实现。它们接入 Host 侧的同一个 `notify` 服务，点击后自行调用 DSH 客户端能力打开会话；通知中心不生成 `dsh://` 链接，也不认识任何具体渠道或中继插件。

## 自动审查文案

如果安装了 `dsh-auto-review-feedback`，通知中心对自动审查事件通过它提供的可选 `autoReviewFeedback` Host 服务读取当前语言下的审查译文；未安装、不支持或翻译未完成时退回审查意见原文。等待翻译期间审批若已处理则不再发通知。该服务是可选能力，不安装也不影响审批通知。

## 文件结构与检查

```text
index.js              通知中心 Host 入口
bark.js               Bark 渠道组件 Host 入口
host/hub.js           事件监听、组装、路由、限流、记录
host/notify-config.js Hub 配置与路由校验
host/bark-channel.js  Bark 渠道实现
host/bark-config.js   Bark 渠道配置校验
host/bark.js          Bark HTTP 传输
host/messages.js      语义文案、标题/正文模板与示例变量
host/http.js          /api/notify 与 /api/bark 的设置路由
client.js             设置页（通知中心 + Bark 渠道）
```

```sh
node plugins/dsh-notify/scripts/smoke.mjs
node plugins/dsh-notify/scripts/check-client.mjs
```

这两个脚本不依赖浏览器或额外 npm 包。中继服务器和远程会话网页由独立的 [`dsh-relay`](../dsh-relay/README.md) 插件与 `dsh-relay-server` 服务提供。
