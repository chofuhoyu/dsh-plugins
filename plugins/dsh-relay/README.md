# dsh-relay

把本地 DeepSeek Harness 会话安全地接到独立部署的 [dsh-relay-server](https://github.com/chofuhoyu/dsh-plugins/tree/main/services/dsh-relay-server) 上：在任意浏览器里查看实时会话历史、处理审批与带选项的提问、继续发送文字、图片和文件，也可以从会话首页发现工作区、进入已有会话或新建会话。

`dsh-relay` 只是一个 DSH 中继客户端插件。它**不是通知插件**，也不依赖通知中心：不安装 `dsh-notify` 时，配对、远程会话、会话链接、设置页和会话面板都照常工作。安装了 `dsh-notify` 时，中继通过通知中心的可选“链接提供方”接口提供会话地址，让 Bark 等渠道的通知可以一键打开远程会话；中继本身不发送通知。

## 安装

本插件兼容 DeepSeek Harness `0.4.0-rc.1` 及之后的 `0.4.x`（`engines.dsh: ^0.4.0-rc.1`）；不再支持更早的 DSH 版本。

在 DeepSeek Harness 的「插件」页打开 Discover（索引源见 [dsh-plugins](https://github.com/chofuhoyu/dsh-plugins)），找到 `DSH 中继` 安装；也可以从本仓库安装：

```sh
dsh plugin --profile web add 'git+https://github.com/chofuhoyu/dsh-plugins.git#main&path:/plugins/dsh-relay'
```

安装后刷新页面。插件会在「设置 → DSH 中继」提供配对页，并在每个会话的侧边「会话面板」中增加 DSH Relay 区块。

## 配对与使用

默认中继服务器是 `https://dsh.ryohai.fun`。

1. 打开管理后台 `https://dsh.ryohai.fun/`。首次使用按页面引导完成管理员账号 `chofu` 的通行密钥注册；登录后进入统一工作台。会话首页可按名称或路径搜索工作区，左侧栏把实例的全部会话按最近更新从新到旧排列。
2. 在管理后台的「连接密钥」生成一次性密钥并填写实例名称。
3. 在 DSH 的「设置 → DSH 中继」填写中继地址与连接密钥，点击「配对并连接」。实例名称来自连接密钥，无需在插件里重复填写；之后在后台重命名实例会同步回插件。
4. 插件在本机生成 Ed25519 私钥并保存在 DSH 凭据库，中继只登记公钥和实例 ID。每个 DSH profile 是独立实例，实例 ID 是 26 位 ULID，不带前缀。
5. 每个会话的「会话面板 → DSH Relay」显示连接状态、实例名称和当前会话链接，可打开、复制或重置。收到通知时点击链接会打开同一个会话页面；无论从首页还是会话深链进入，都要求先使用通行密钥登录。

配对信息与链接元数据随 profile 重启保留；缺少 DSH 凭据服务时无法配对，私钥不会退回明文配置。中继离线或网络失败时会保留最后的会话链接缓存、安排重连，并在会话面板显示「重连中」，不会在面板里同时显示“已连接”和请求错误。中继不可用不会影响 DSH 本地使用。

### 会话链接

每条实际会话链接形如：

```text
https://dsh.ryohai.fun/s/<26 位 Crockford Base32 令牌>
```

令牌是 128 位 CSPRNG 随机数的 Crockford Base32 编码（字母表 `0123456789ABCDEFGHJKMNPQRSTVWXYZ`，不含 I、L、O、U，没有连字符或下划线）。手动输入时大小写不敏感，并按 Crockford 约定把 `O` 当作 `0`、`I`/`L` 当作 `1`。链接只做服务端查找，不编码实例 ID 或会话 ID；它也不充当访问凭证，未登录打开会跳到登录页，登录后回到该会话。

重置链接会立即让旧令牌和旧页面失效，之后的通知使用新链接；也可以在管理后台重置或停用链接。旧版本 `bark.ryohai.fun/relay/<令牌>` 的链接、旧格式令牌和旧登录状态都不再有效，不提供兼容跳转；旧配对凭据的引用名也已改成 `DSH_RELAY_<slot>_PRIVATE_KEY` / `DSH_RELAY_<slot>_INSTANCE_ID`，需要重新生成连接密钥配对。服务端新版本使用空数据目录重新开始。

### 远程会话工作台

中继服务端把收到的会话视图开放成统一网页工作台，具体页面能力（消息渲染、待审批卡、提问、文件上传、任务队列、统计面板等）由 `services/dsh-relay-server` 的 README 说明。插件这边负责：

- 通过 WebSocket 把当前实例的会话目录、历史、实时视图、审批与提问、统计投影、上传等协议发给中继，并把网页操作转成 DSH 服务调用；
- 在连接成功时为新会话取得稳定链接，离线时使用缓存链接；
- 在会话面板中展示连接和链接状态，不依赖通知插件。

会话目录里的工作区路径来自 DSH 工作区 v3 的默认环境（`workspaceRegistry.environments.mainDirectory(workspace.defaultEnvironmentId)`）；只有旧版 registry 缺少该能力时才回退读取旧的 `workspace.path`。会话目录同时附带插件所在用户的 `homeDirectory`，中继据此把家目录下的工作区路径显示为 `~`。新建会话仍按 `workspaceId` 交给 DSH，由目标版本把会话挂到对应工作区的主目录。

实例加载了 DSH 工作树服务时，`createOptions` 会附带 `worktree: { available: true }`。中继创建页据此显示「新建工作树」选项；勾选后插件通过 DSH 工作树服务对新会话调用 `worktrees.inspectSource` 与 `worktrees.request`，由工作树插件在首次发送消息时从工作区当前分支创建并进入新的 Git 工作树，插件本身不执行 Git 或工作树逻辑。工作区不是 Git 检出、会话权限为只读，或工作区及其 Git 目录不在可写范围时，插件在创建会话后返回 `apply_failed` 并说明原因。

会话视图同时带上当前审查模式和实例可用的权限预设；网页通过 `session.permission` 请求切换时，插件调用 DSH 的 `permissionPresets.setPreset`，只切换这个会话，随后把新的视图推给中继。自动审查选项只在实例加载了自动审查集成时出现。

远程的审批、提问与消息操作与 DSH 本地并行，先到先得：插件以 `{ prepend: true }` 注册监听器，先于本地界面观察请求。网页先回答时向 DSH 原生待回答界面传递一个隔离的取消信号，只撤回卡片，不中止已经开始的工具或轮次；本地先回答或 DSH 撤回请求时则撤回中继页面上的请求，请求只结算一次。若请求对象不可写，插件跳过信号隔离并保持原有信号，远程回答仍正常生效，本地卡片可由本地回答关闭。

### 自动审查反馈

安装 `dsh-auto-review-feedback` 时，`dsh-relay` 把它的 `autoReviewFeedback` 作为可选 Host 服务直接使用：中继的结构化审查快照（原文、本地化译文、审查意见、待审命令、批注状态与公共配置）随待审批一起发给中继，网页端用自己的审批卡展示，不执行对方的浏览器代码。批注与附言通过同一服务的校验与交付接口处理。未安装、版本不支持或失败时退回普通审批卡；中继不通知、不读通知中心的文案。

### 与通知中心集成

如果当前 profile 同时启用了 `dsh-notify`，本插件只向它的 `notify` 服务注册一个链接提供方：

```text
id: relay
linkFor(notification) -> { url } | undefined
```

普通通知按 `notification.target.sessionId` 请求该会话的链接，测试通知返回中继状态页地址。是否使用这个地址由通知渠道自己决定（Bark 渠道可用 `useRelayLink` 关闭）。`dsh-relay` 不导入或读取通知中心的配置，也没有 `dsh-notify` 的硬依赖；`notify` 服务不存在时不注册提供方。

### 中继服务器

中继服务源码在本仓库的 [services/dsh-relay-server](https://github.com/chofuhoyu/dsh-plugins/tree/main/services/dsh-relay-server)（原 `chofuhoyu/dsh-relay-server`，旧仓库保留归档）。它包含中继服务、管理员通行密钥、实例与连接密钥管理、会话工作台和公开状态页。重新部署后首次需要在服务目录运行 `npm run cli -- bootstrap` 获取一次性初始化码，然后在 `https://dsh.ryohai.fun/` 完成新域名的管理员通行密钥注册；旧域名下的通行密钥和登录状态不能沿用。

## 配置项

插件 row 配置（由设置页写入）：`relayUrl`（默认 `https://dsh.ryohai.fun`）、`relayEnabled`、`relayLabel`、`relaySlot`（凭据命名空间，不会展示在页面上）。

## 文件结构与检查

```text
index.js              Host 入口：中继桥、可选链接提供方、设置路由
host/relay.js         配对、连接、会话流、待处理请求与远程操作
host/relay-view.js    会话视图和消息投影
host/relay-stats.js   用量、上下文与统计投影
host/review.js        autoReviewFeedback 结构校验
host/config.js        中继配置默认值与校验
host/http.js          /api/relay 设置路由
client.js             设置页与原生会话面板区块
```

```sh
node plugins/dsh-relay/scripts/relay-smoke.mjs
node plugins/dsh-relay/scripts/check-client.mjs
```

这两个脚本不依赖浏览器或额外 npm 包。`relay-smoke.mjs` 覆盖 DSH 0.4 的 prepend 监听顺序、审批/提问取消信号竞态与不可写请求、Workspace v3 目录解析及旧 registry 回退、会话投影/历史、权限目录和新建会话；`check-client.mjs` 同时校验设置页与会话面板入口不与 LiveShare 的插槽冲突。
