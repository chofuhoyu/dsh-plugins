# DSH 0.4.0-rc.1 插件迁移计划

检查日期：2026-12-27

检查目标由用户确认为 **DSH 0.4.0-rc.1**。

本轮结论的证据来源：

- 当前运行的 Desktop：`Runtime.getVersion` 返回 `0.4.0-rc.1`。
- DSH 最新源码 checkout：`D:\code\deepseek-harness`，`master` 位于
  `a27af8b2726eccfcbdbffc1c79b5100248bb81bc`（2026-12-26），
  `apps/cli/package.json` 与根 `package.json` 都是 `0.4.0-rc.1`。
- 当前任务 worktree：`D:\code\dsh-plugins\.agents\worktrees\dsh-31b6233b-1fdb`，
  分支 `dsh-31b6233b-1fdb`。源码判断以这个 worktree 中的插件文件为准。
- 当前 Desktop profile 的只读插件清单：`dsh-always-auto` 0.2.0、
  `dsh-auto-review-feedback` 0.6.8、`dsh-model-shift` 0.2.5 被报告为
  `incompatible-version`；`dsh-notify` 0.1.5 与 `dsh-relay` 0.1.1 的 bundle 与 row
  均已加载。

本文是迁移计划，不是运行验证报告。本轮没有修改任何插件源码、依赖、版本或 profile，
也没有执行端到端的插件功能测试。加载层状态来自当前运行中的 DSH；功能结论来自对
插件源码与 DSH 源码的静态比对。下面把“已确定的破坏”和“必须回归验证的风险”分开写。

## 1. 摘要

### 1.1 结论总表

| 插件 | 当前版本 | 在 0.4.0-rc.1 上的加载结果 | 是否需要改 | 是否有 DSH 内置的完整替代 |
|---|---|---|---|---|
| `dsh-always-auto` | 0.2.0 | **被拒绝**：`engines.dsh` 以 `<0.3.0` 结束 | **必须改**：声明、设置页插槽、服务键；Host 私有接口保留但要复测 | 否，只有局部重叠 |
| `dsh-model-shift` | 0.2.5 | **被拒绝**：`^0.3.0-rc.4` 不匹配 0.4.x | **必须改**：更新并验证版本声明；未发现必须改的运行时调用 | 否 |
| `dsh-auto-review-feedback` | 0.6.8 | **被拒绝**：`>=0.2.1-rc.2 <0.3.0` | **必须改，工作量最大**：监听顺序、目标版本依赖、React 19、旧构建与测试 | 否 |
| `dsh-notify` | 0.1.5 | **已加载**，三个 row 都在 | **必须改**：两个前置监听器会失去顺序；补 `engines.dsh` | 否，IM bundle 不是同类替代 |
| `dsh-relay` | 0.1.1 | **已加载**，relay row 在 | **必须改**：两个前置监听器、已删除的 `workspace.path`、补 `engines.dsh` | 否；LiveShare 有大范围功能重叠，但不等价 |

**没有发现可以因为“DSH 已经内置”而直接删除的插件。** 最接近替代的是新增的
LiveShare；它适合评估未来是否收窄或退役 `dsh-relay`，但目前盖不住审批/提问远程处理、
多会话工作台、用量统计和现有中继协议。下面第 2 节逐项给出证据。

### 1.2 必须最早处理的事项

1. **`dsh-auto-review-feedback`**：先改 Host 的 `approval/request` 前置参数，再用
   0.4.0-rc.1 的包升级依赖、重建 Client 和 Host，并迁移旧测试。版本范围最后才放宽。
2. **`dsh-relay`**：改两个审批/提问监听器；把工作区路径从已删除的 `workspace.path`
   改为环境主目录；补测试夹具和版本声明。
3. **`dsh-notify`**：改两个审批/提问监听器，补版本声明与回归测试。它已经加载，
   所以不能因为插件页没有红色错误就认为没有问题。
4. **`dsh-always-auto`**：Host 的私有 pin 点仍在，但设置行仍注册在旧分组插槽，且
   仍用旧式点号服务键；修正后复核权限设置、输入框与 `/permission` 三个入口。
5. **`dsh-model-shift`**：目标 API 大多仍在，主要是版本门槛；更新声明并在
   0.4.0-rc.1 上跑完整回归，再把它标记为支持。

实施顺序应该是：**改代码 → 用目标依赖构建/类型检查 → 目标版本运行测试 → 最后放宽或
新增 `engines.dsh`**。不要先只改版本号，让未经验证的插件静默加载。

## 2. 哪些功能已经被 DSH 0.4.0-rc.1 内置

### 2.1 `dsh-always-auto`：不是完整替代，只有局部重叠

DSH 自带的 Auto review 已能在输入框、`/permission` 选择器中出现；DSH 文档还说明
显式命令 `/permission auto` 会直接切换、不再经过风险确认
（`packages/experimental/auto-review/README.md:38`）。

但同一段文档明确写着：**General settings 和 future-session defaults 不提供 Auto**。
当前 `permissionPresets.catalog()` 的 `defaultOptions` 仍只来自配置的 preset 列表，
不包含 `auto`（`packages/interaction/permission-presets/src/index.ts:313-319`）。
所以：

- “把 Auto 设为新会话默认”仍是 `dsh-always-auto` 独有的价值。
- 输入框/设置页的 Auto 选项与免确认仍是它的价值。
- **“显式 `/permission auto` 不再弹确认”已经被 DSH 原生覆盖**；这一小块不再需要插件。
- 不能删除整个插件。

### 2.2 `dsh-auto-review-feedback`：仍未被内置

DSH 0.4.0-rc.1 的 Auto review 仍只有审查与审批，不提供本插件的三件事：命令检查器
和结构化批注、用户附言、把审查意见转入工作 agent 上下文。其 README 明确说明：最终拒绝
时，模型只看到类似 `the user rejected tool "<name>"` 的结果；原始审查理由只是给用户看的
结构化错误详情，**永远不会进入主模型内容**（`packages/experimental/auto-review/README.md:118`）。
本插件用于修改被拒工具结果、把理由与附言交给模型，仍是额外能力。

DSH 0.4 新增的“辅助模型”只用于标题、时间线、翻译、Auto review 等辅助请求，不改变本
插件的批注/转交语义。

### 2.3 `dsh-notify`：没有被内置替代

`dsh-notify` 做的是：观察需要人处理的 agent 事件，按事件与渠道路由，再发送到 Bark 或
系统通知中心。DSH 0.4 中几个名字相近的功能都不是它：

- **账号通知**（`@deepseek-ai/dsh-client-ui-account-notifications`）只展示服务端下发的
  账号公告卡片，不观察 Agent 事件，也不发系统通知。
- **Desktop 更新通知**只用于提示安装并重启更新（`apps/desktop/src/update-attention.ts`）。
- **IM bundle**（`@deepseek-ai/dsh-im-bundle`）可接飞书/Lark、QQ 机器人，但它**不随安装
  包一起发布**，要单独安装；它处理聊天收发与受管会话，而且文档说明审批仍等当前 profile
  自己的审批界面（`packages/experimental/im-bundle/README.md:38`）。它不是 Bark/本地
  通知的通用 Hub，也不能远程回答审批。

结论：不能因为 DSH 有“通知”或“IM”就删掉 `dsh-notify`。若只关心在聊天软件里使用 agent，
可以另评估 IM bundle；那不是本插件的 drop-in replacement。

### 2.4 `dsh-model-shift`：排班不是 Schedule，辅助模型也不是主模型切换

- DSH 的 **Schedule 提醒**是到期向某个 Session 投递指令；文档明确说它不是执行历史，
  也不是外部通知渠道，更没有切换当前主模型（`docs/user/guide/schedule.zh.md:84-88`）。
- DSH 的 **auxiliary-model** 是标题、时间线、翻译、Auto review 的辅助请求策略，不是
  “按时间或套餐状态切换主会话模型”。
- DSH 的模型选择器可手动选模型，会自动保存默认值；它没有本插件的星期时段、DeepSeek
  官方忙闲时、备用目标、会话固定等规则。

结论：继续保留。

### 2.5 `dsh-relay`：与 LiveShare 重叠最多，但现在仍不等价

DSH 0.4.0-rc.1 **随安装包交付**实验性 LiveShare，但默认没有任何 profile 选择它；当前
profile 的插件清单也显示 `@deepseek-ai/dsh-experimental-liveshare` 为未启用。LiveShare
通过单独的 LiveShare 服务共享会话，支持 `view`、受写限制的 `write`、fork、附件上传。
它与 `dsh-relay` 的差异是关键的：

- LiveShare 的审批与结构化提问**留在 owner Host**，viewer 不能像本插件那样远程回答
  （`packages/experimental/liveshare/README.md:134`；子系统文档也写明 viewer 不能处理
  审批/提问）。
- LiveShare 只围绕共享的会话集合工作，不提供本插件的配对实例、中继管理后台、按工作区
  浏览所有会话、首页新建会话、远程切换权限/模型、用量统计和自定义中继协议。
- LiveShare 要求匹配版本的独立 Liveshare server、owner 登录与 ACL；现有
  `dsh-relay-server` 的认证与配对模型不同，不能直接混用。

结论：**不能认定 `dsh-relay` 已不再需要。** 如果未来只需要“给同事看/共同操作某几个
会话”，可以考虑改用 LiveShare 并逐步退役 `dsh-relay`；只要还需要远程审批、问答、完整
工作台或现有服务端，就继续保留。这是产品取舍，不是本次兼容性迁移能替用户做的删除决定。

`docs/user/guide/public-deployments.zh.md` 的 `--public-url` / TLS 只是把本机 Web UI 放到
反向代理之后，不是带独立身份、配对与多实例管理的中继服务，也不能替代本插件。

### 2.6 `dsh-cost-meter` 与 `dsh-volcengine-plugin`

它们只出现在市场索引与 `plugins.txt`，本仓库没有源码。当前 profile 的
`dsh-cost-meter` 1.9.131 已在 bundle 层加载；本轮没有它的源码，不能据此断言其内部功能
完全兼容，也不把它算作上述五个仓库内插件之一。`dsh-volcengine-plugin` 同样不在本轮结论内。

## 3. 跨插件的公共迁移项

### 3.1 更新/补齐 `engines.dsh`

DSH 用运行版本匹配 `engines.dsh`（带 prerelease）。对一个只在 0.4.0-rc.1 上验证过的
插件，建议声明：

```json
{
  "engines": {
    "dsh": "^0.4.0-rc.1"
  }
}
```

各插件当前值和动作：

| 插件 | 当前 `engines.dsh` | 结论 |
|---|---|---|
| `dsh-always-auto` | `>=0.2.2-rc.1 <0.3.0` | 改为 `^0.4.0-rc.1`；当前会拒绝加载 |
| `dsh-auto-review-feedback` | `>=0.2.1-rc.2 <0.3.0` | 改为 `^0.4.0-rc.1`；当前会拒绝加载 |
| `dsh-model-shift` | `^0.3.0-rc.4` | 改为 `^0.4.0-rc.1`；当前会拒绝加载 |
| `dsh-notify` | 缺失 | 验证后新增；缺失会让未来跨版本静默加载 |
| `dsh-relay` | 缺失 | 验证后新增；缺失会让未来跨版本静默加载 |

说明：

- 仅想同时保留 0.3.x 与 0.4.x 时，才考虑更宽的范围（例如在双版本测试通过后使用
  `>=0.3.0-rc.4 <0.5.0`）；不要在没有验证时报这种范围。只支持当前目标时，上面的 caret
  范围最清楚，并同时接受之后的 0.4.x 正式/预发布版本。
- `engines.dsh` 一旦存在，DSH 就以它为准，`peerDependencies` 里的 DSH 范围不再决定运行时
  兼容性。因此 `dsh-auto-review-feedback` 仍必须同步更新 peer/dev 依赖和构建产物，不能只改
  `engines.dsh`。
- 本轮不要求改 `engines.node`。`dsh-auto-review-feedback` 的旧 React 与旧 DSH 包版本则属于
  必须处理的构建依赖，见第 4.3 节。

### 3.2 第三个参数 `true` 不再是 `{ prepend: true }`

这是本轮最确定的**静默语义变更**。DSH 0.4.0-alpha.1 已移除 Cordis 对布尔第三参数的
兼容转换：`ctx.on(name, fn, true)` 不再把监听器放到链头，而是按普通顺序注册。DSH 的
审批/提问是 waterfall；如果更早的监听器直接处理请求而不调用 `next()`，排在后面的观察者
就不会运行。

涉及位置：

| 插件 | 文件 | 当前写法 | 处理 |
|---|---|---|---|
| `dsh-auto-review-feedback` | `src/host/runtime.ts:203` | `ctx.on('approval/request', this.onApproval, true)` | 改为 `{ prepend: true }`，再重建 `lib/host/runtime.js` |
| `dsh-notify` | `host/hub.js:88-89` | approval 与 user-questions 都用 `true` | 都改为 `{ prepend: true }` |
| `dsh-relay` | `host/relay.js:667-668` | approval 与 user-questions 都用 `true` | 都改为 `{ prepend: true }` |

目标写法：

```js
ctx.on('approval/request', handler, { prepend: true })
ctx.on('user-questions/request', handler, { prepend: true })
```

为什么这不是纯风格修改：

- `dsh-notify` 依赖在审批结算前累计 pending 状态，并在 `onApproval` 中先调用
  `next()` 再组装通知，以便读取 `auto-review-feedback` 的已经暂存的审查信息。
  顺序丢失后可能漏通知，或让“等待中的请求”判断不准。
- `dsh-relay` 需要尽快把待处理请求暴露给远程页面，并与本地回答赛跑；如果本地 UI 对应的
  监听器已经先认领请求，远程页面可能根本看不到这张卡。
- `dsh-auto-review-feedback` 以“prepended observer”为前提读取请求并暂存附言/批注；失去
  前置顺序可能导致自定义审批卡不接管或接管时信息尚未准备好。
- 这些插件目前仍能加载，所以测试必须在“同一 waterfall 中还有更高优先级监听器”的情况下
  验证，不能只直接调用方法或只检查监听器存在。

修复后更新各插件的 smoke/unit 测试替身：让伪造的 `ctx.on` 记录并断言第三个参数已是
`{ prepend: true }`，或者用真实 Cordis 的 waterfall 顺序测试。不要只改实现不改测试。

### 3.3 Workspace 不再有直接的 `path`

DSH 0.4.0-alpha.1 把 `workspace` 存储升到 v3，工作区拥有环境，`Workspace.path` 与
`Workspace.status()` 已删除。读取默认目录要经过环境：

```js
const registry = ctx.get('workspaceRegistry')
const directory = registry.environments.mainDirectory(workspace.defaultEnvironmentId)
```

只有 `dsh-relay` 直接读取了已删除的字段，详见第 4.5 节。`workspace` 的线上 `WorkspaceView.path`
仍然存在，所以不要误改中继服务端协议里同名的展示字段；要改的是 Host 侧从原始
`Workspace` 实体取值的地方。

### 3.4 不必改的几处

这些主题出现在升级指南或源码搜索中，但对当前五个插件的接触面没有要求，不要为了“跟版本”
做无关改动：

- **`timer` → `std:timer`**：相关插件都使用 Node 全局 `setTimeout` / `setInterval`
  或 `ctx.effect`，没有注入 Cordis `timer`，也没有读取 `ctx.timer`。
- **`agentCarrier`、`parentAgentOptionsForDelegation`、`agent/request-error`**：五个插件
  都没有使用。
- **`agentLoop.create()`**：生产代码没有使用；只有 `dsh-auto-review-feedback` 的集成测试
  与手工 probe 使用，见第 4.3 节。
- **Chat 的 `snapshot.legacy`**：`dsh-auto-review-feedback` 已改用
  `snapshot.nodes.values()`，符合 0.3 起的 keyed nodes。
- **transcript 宽度变量**：反馈卡片在 `conversation.composer` / overlay 中渲染，模型排班
  徽标在 `conversation.input.right`，都不在消息正文列；目标版本仍给这些区域提供
  `--dsh-chat-content-width` 等变量。当前样式未发现必须替换的地方。
- **LLM 类型映射 `/types`**：没有任何插件 `declare module '@deepseek-ai/dsh-llm'`。
  `createUserMessage` 等根入口运行时导入仍有效，不需要为类型合并而改源码。
- **`auxiliary-model`**：`dsh-model-shift` 不接触辅助模型；反馈插件默认显式调用当前会话
  模型；它的可选 `translationProvider: 'translator'` 所用 `maxTextChars`、`resolve`、
  `translate` 在目标 `@deepseek-ai/dsh-experimental-translator` 中仍存在。无需为插件默认
  配置改迁移；但如果 profile 曾把 translator 配成旧的 `deepseek-account` /
  `deepseek-official` 提供方，需要按 DSH 的 `auxiliary-models` 指南迁移 profile 配置。

## 4. 逐插件迁移计划

### 4.1 `dsh-always-auto` 0.2.0

**状态：硬拒绝加载，且两个客户端接口已过时；保留。**

#### 证据

- `plugins/dsh-always-auto/package.json:50-53` 的 DSH 范围以 `<0.3.0` 结束，当前直接命中
  `incompatible-version`。
- Host 半（`index.js:42-83`）通过原型改写私有方法 `pinInitialPermission`，并用
  `permissionState`、`set`、`autoAdmit`。目标源码
  `packages/interaction/permission-presets/src/index.ts:513-541` 仍有同名私有方法，且
  fresh predicate 仍是 `preset/sandbox/approval` 为空且 `!seeded`；`set()` 仍为写入入口
  （482-502）。目标是 `private` 方法，不是稳定契约，但本版本静态语义未变。
- `cordis.patch.yml:3-4` 禁用 id `ui-permission`。目标 Web 组合仍然使用同一个 id
  （`packages/bundle/web-app/cordis.patch.yml:550-551`），只是实现包改名为
  `@deepseek-ai/dsh-client-ui-permission-presets`，所以 id 仍有效。
- 客户端设置行仍注册在旧插槽 `settings.general.item`（`client.js:553-567`）。目标的
  原生权限行已注册到分组插槽
  `settings.general.group.display.item`（`packages/client/ui-permission-presets/src/client/index.ts:158-164`）。
  `settings.general.item` 仍存在，但它属于默认 Preferences 分组；由于原生 `ui-permission`
  被本插件整体禁用，不会出现两张权限卡，但本插件的权限行会落在 Preferences，而不是原生
  期望的 Display 分组。
- 客户端注入列表仍写 `remote.permissionPresets`（`client.js:627`）。目标关联服务键已改成
  `remote:permissionPresets`；当前版本仍保留点号静默兼容层，所以这不是硬失败，但属于
  应在本次一并清掉的过渡写法。
- 客户端使用的 `Menu`、`RiskConfirmation`、权限图标与 `ctx.configForms.get(...)` 在目标
  中都存在，`RiskConfirmation` 的受控 props 形状也一致。没有发现必须重写控件的原因。

#### 修改

- [ ] `client.js:553-560`：把注册/注入的 `name: 'settings.general.item'` 改为
  `name: 'settings.general.group.display.item'`，保持 `id: 'permission'` 与优先级语义。
- [ ] `client.js:627`：把 `'remote.permissionPresets'` 改为 `'remote:permissionPresets'`；
  属性访问 `ctx.remote.permissionPresets.catalog()` 不变。若实现需要设置服务，核对是否
  应同时声明 `remote:settings`，不要无条件扩大依赖。
- [ ] `scripts/verify.mjs`：更新期望的插槽名字，补断言：设置行确实注册到分组插槽；
  `/permission` 仍保留原生完整权限确认、Auto 不确认。
- [ ] `package.json:50-53`：验证后把 DSH 范围改为 `^0.4.0-rc.1`。
- [ ] README 中“依赖私有方法”和入口清单保持更新；不要把该私有接口写成稳定公共 API。

#### 验证与风险

- 全新会话在 Auto review 集成启用时默认 `auto`；恢复、fork、已有权限事件的会话不被
  覆盖；未启用 Auto review 时退回正常配置默认值。
- 设置 → 通用设置中只出现一行权限设置，位置符合 Display 分组；修改默认值即时生效。
- 输入框选择器与 `/permission` 弹窗中 Auto 免确认、Full access 仍需勾选确认。
- HMR／重载后检查原型补丁只在插件有效期间安装，卸载后能恢复。
- 该插件仍依赖私有方法，未来 DSH 改名后会退化为警告且无法设置默认 Auto；这是长期维护
  风险，不是本轮要自造公共接口的理由。原生 `/permission auto` 的直接切换能力可以保留，
  本插件的 `/permission` 装饰仍用于在弹窗中列 Auto 与免确认。

### 4.2 `dsh-model-shift` 0.2.5

**状态：仅被版本门槛拒绝；保留。**

#### 证据

- `package.json:17-20` 的 `^0.3.0-rc.4` 不匹配 0.4.x，当前加载器报告
  `incompatible-version`。
- `lib/index.js` 使用的当前接口在目标仍存在：`agents` 与 `llm` 服务、`agent/created`、
  `session/event`、`model/selection`、`agent.options`、`agent.model.select/current`、
  `agent.session.header.origin`、`ctx.agents.get/list`、`llm.listProviders/listModels/`
  `resolveModelInfo`、`agentDefaultModel.currentSelection/saveSelection`、
  `sessionController` 的路由式 JSON 接口也没有改掉。
- 它注册 `ctx.on('agent/created', async ...)` 与 `session/event` 监听，没有使用布尔第三
  参数；`agent/created` 在目标仍由 Agent 注册表发出。
- 它用 Node 全局定时器而不是 `ctx.timer`，因此不受 `std:timer` 迁移影响。
- 它不依赖 DSH 的辅助模型、Auto review、翻译或生命周期工厂实现。

#### 修改

- [ ] 在目标 `0.4.0-rc.1` 上运行现有 63 项测试，并补一个“在 0.4 上实际加载后
  `model_shift_status` 可调用、Agent 创建能切换模型”的冒烟测试；再改
  `engines.dsh` 为 `^0.4.0-rc.1`。
- [ ] 把 README 中“仅在 0.3.0-rc.4 验证 / `^0.3.0-rc.4`”等陈述改为目标版本，避免文档
  继续把旧门槛当成事实。
- [ ] 验证模型目录行为：`resolveModelInfo` 仍能看到 DeepSeek 官方、账号、火山方舟路由；
  “未配置或未登录的 Provider 不显示”仍成立。DSH 0.4 的 pi-ai 模型目录有增删与容量
  变化，插件的动态目录不应硬编码已删除模型；默认示例也要人工确认仍可用。
- [ ] 验证与 `dsh-cost-meter` 的套餐回退联动仍以可选服务方式工作；这不是本轮对
  `dsh-cost-meter` 的兼容性结论。没有 cost-meter 或查询失败时保持不切换。
- [ ] 在 Agent 自己使用排班目标、用户手动覆盖、会话固定、暂停/恢复、跨午夜、切换
  上下文守卫、探活失败回退等路径上回归；重点观察 DSH 0.4 的 Agent 创建/恢复时序有没有
  改变。

#### 风险判断

静态上没有发现必须改的源码 API，但它是少数直接调用 `agent.model.select` 写入下一次
step 选择、并监听模型选择事件来恢复默认值的插件；这类语义无法只靠类型检查保证。因此
“只改声明”必须建立在目标版本的行为测试通过之后，不能仅凭源码中方法名还在就认定兼容。

### 4.3 `dsh-auto-review-feedback` 0.6.8

**状态：硬拒绝加载；保留，且是本轮改动量最大的迁移。**

#### 已确认必须修改

1. **监听器前置参数**
   - `src/host/runtime.ts:203` 仍用 `this.ctx.on('approval/request', this.onApproval, true)`。
   - 改为 `{ prepend: true }`；`lib/host/runtime.js:113` 是构建产物，必须重新构建生成，
     不要手工修 `lib`。
2. **DSH 版本与构建依赖**
   - `package.json:65-68` 的 `engines.dsh` 与 `peerDependencies:98-105` 都停在
     `>=0.2.1-rc.2 <0.3.0`。
   - 验证并重建后把 `engines.dsh` 设为 `^0.4.0-rc.1`；把全部直接依赖的 DSH 包、
     `@deepseek-ai/cordis` 对齐到目标版本（Cordis 4.3.0，DSH 包 `0.4.0-rc.1`），
     `@deepseek-ai/schemastery` 对齐到目标 3.21.0 系列（当前是 `~3.18.5`，目标 vendor 为
     3.21.0）。`dsh-session` 的运行时代码只做类型导入，但测试的值导入必须一起迁移。
   - 更新 lockfile 与实际 `node_modules` 后，用 `npm run typecheck`、`npm test`、
     `npm run build` 检查；任何残留的类型错误按目标 API 处理，不能继续拿 0.2.1 的 `.d.ts`
     掩盖。
3. **React 19 与客户端构建**
   - devDependencies 的 React/ReactDOM 仍是 18.3.1、类型仍是 18.x
     （`package.json:123-128`）。DSH 从 0.2.3-alpha.2 起客户端只运行 React 19，浏览器模块表
     提供 React 19.3；当前源码用到的 `useRef` 等大多已有初值，但仍必须用 React 19 类型和
     测试运行时重新验证，不能由旧类型通过推断目标正确。
   - 客户端入口仍由自定义 esbuild 脚本生成，源码用 `installStyles()` 手工插入样式。DSH 已
     进入带客户端模块元信息与样式生命周期的阶段；旧式构建仍可被目标加载，但不享有新的
     样式归属/清理行为。迁移时使用与目标匹配的客户端构建管线，或明确验证现有自定义产物
     在卸载、重载、HMR 后没有遗留样式，并补上新模块元信息。产物仍应保持 React external，
     不要把 React 打进插件。
4. **接入 0.4 的构建与测试**

   | 位置 | 旧写法 | 目标写法 |
   |---|---|---|
   | `tests/integration/host-feedback.spec.ts:169` | `ctx.agentLoop.create(...)` | `ctx.agents.create({ sessionId, agentOptions })`，使用 `handle.agent`，结束时 `handle.dispose()` |
   | `tests/integration/host-feedback.spec.ts:13`、`auto-review.spec.ts:11-13`、`tests/m0/*.mjs` | 从 `@deepseek-ai/dsh-session` 值导入 `SessionStore` / `Session` | 从 `@deepseek-ai/dsh-session-store` 导入这些值；类型可继续从 `@deepseek-ai/dsh-session` 导入 |
   | `package.json` devDeps | 未声明 `@deepseek-ai/dsh-session-store` | 加声明并更新 lockfile |
   | 客户端单元/集成测试 | React 18 测试环境 | React 19 / 对应 `@types/react`、`react-dom` 与测试库 |

   `KNOWN_SESSION_EVENT_TYPES`、`SessionId` 等仍可从 `@deepseek-ai/dsh-session` 取得；
   只有被拆到 store 的值导入改包。先跑 `npm run typecheck` 找全残留，再改到测试全绿。

#### 静态兼容面：目前未发现必须重构的部分

- `approval/request`、`tools/post-execute`、`session/event` 仍存在；目标
  `ApprovalRequestEvent` 仍含 `agent`、`toolName`、`callId`、`reason`、`displayReason`，
  工具结果与 `PostToolDecision` 仍有 `accept` / `block` 与 `content`/`feedback`，可以承接
  本插件“追加文本块但保留原判定”的写法。
- 目标 Auto review 的 ask 原因仍生成 `Auto review denied tool "..."`；直接拒绝仍是
  `Auto review rejected tool "..."; its body was not executed`
  （`packages/experimental/auto-review/src/index.ts:705,718-719`）。默认正则不应因 0.4 改文案
  而失效，但仍需用真实审批测试。
- 客户端使用的 `conversation.composer` chain、`Conversation` 的 `ChatSnapshot.nodes` keyed
  nodes、tool-call 的 `root.phase === 'start'`/`argsRaw`、`chat` 的 `UseChat` 仍在目标。
  官方审批卡的 priority 仍是 1，插件以 priority 0 替换 0.3 时代的卡片方式仍然成立；
  要验证的是顺序与降级，不是假设。
- 可选 `translator` 服务在目标仍是 `maxTextChars`、`resolve({text,targetLanguage,sessionId})`、
  `translate(spec, signal)`；默认的 LLM 翻译/批注路径使用当前会话 provider/model，不受
  DSH 新的辅助模型默认值自动接管。若用户把 `translationProvider` 设为 `translator`，需要
  另行确保其 profile 的 translator 配置已按 DSH 指南迁移；这不是本插件默认配置的必要步骤。

#### 不能漏的旧兼容债

- **0.2.3 起的 `@deepseek-ai/dsh-session` 拆分**：生产源码只 `import type`，所以运行时加载
  不会因为缺少默认导出失败；但集成测试从旧包值导入 `SessionStore`、`Session`，在目标
  包上会类型错误或运行时找不到导出。`tests/m0` 的两个 probe 也会受影响。
- **0.2.2-rc.2 起的客户端模块元信息/样式所有权**：旧构建脚本未使用目标预设。目标允许
  旧产物加载，因此这不应被描述为“必然加载失败”；但在本次必须重建产物的前提下，应避免继续
  扩大旧构建方式的债务。客户端样式卸载与重载是验收项。
- 客户端包声明仍注入 `@deepseek-ai/dsh-client-ui-workspace` 等旧版本包名；目标包仍在，
  实际客户端入口用到的 `uiWorkspace.startSession` 也要在目标 0.4 中确认。

#### 验证与联动

- [ ] 更新依赖声明并重建 lockfile，在 0.4.0-rc.1 上执行 `npm ci`、类型检查、测试、
  Host/Client 构建与 `verify:client`。
- [ ] 真实 Auto review 的 ask 审批能显示自定义卡；非 Auto 的普通审批完全走官方卡；取消、
  允许一次、拒绝、超时都不改变原判定。
- [ ] 拒绝后默认 `delivery: 'tool-result'` 仅给被拒工具结果追加文本块，不产生伪造用户消息；
  `inject` / `followup` 旧路径仍可用；关闭 `forwardOnDirectDeny` 时不改变直接拒绝。
- [ ] 批注仅在打开全屏检查时触发，超时/非法输出不会阻塞审批；`notes`、`annotations`、
  `translationProvider: 'translator'` 与无 translator 的降级都测一遍。
- [ ] 与 `dsh-notify` 联合测试：审批通知仍能在卡出现后读取译文；与 `dsh-relay`
  联合测试远程审批卡仍收到结构化快照、远程提交附言/批注仍生效。
- [ ] 任何用户可见的本地审批卡行为变化都必须同步修改 `services/dsh-relay-server`
  的网页审批卡实现（本插件目录的 `AGENTS.md` 明确要求），不能只改插件就结束。

### 4.4 `dsh-notify` 0.1.5

**状态：已加载，但需要修复静默顺序问题并补版本声明；保留。**

#### 证据

- `host/hub.js:88-89` 的 `approval/request` 与 `user-questions/request` 都用第三个参数
  `true`，在 0.4.0-rc.1 会被当作普通顺序而不是 prepend。
- `package.json` 只有 Node engine（`63-65`），没有 `engines.dsh`；所以当前加载器不拦它，
  但未来跨版本也会静默加载。
- 其余使用的接口静态仍在：`approval/request` 的 `agent`、`toolName`、`callId`、`reason`、
  `displayReason`；`user-questions/request` 的 `questions`、`wait.callId`；
  `agent/status`、`agent/error`、`agent/disposed`；`ctx.agents.get/turnBoundaryOf`；
  `session.header.origin`、`sessionTitle`、`goals`、`credentials`、`configEditor`；
  `connection.fetch.register` 与三个客户端设置入口（`settings.section`、
  `settings.section.icon`、`ctx.get('uiWorkspace').openSession`）。
- DSH 0.4 的 approval / question 事件仍按 agent 作用域派发，通知中心只观察并调用
  `next()` 的实现仍可沿用。

#### 修改

- [ ] `host/hub.js:88-89`：两处第三个参数改成 `{ prepend: true }`。
- [ ] `scripts/smoke.mjs` 的假事件环境与断言要能检查 prepend，或增加真实 Cordis waterfall
  顺序测试；至少覆盖“另一个更早的监听器先看到/可能消费事件”的情况。
- [ ] 验证后给 `package.json` 增加 `"dsh": "^0.4.0-rc.1"`；保留 Node engine。
- [ ] 回归审批、自动审查、沙盒提权、结构化提问、一轮结束的空闲延迟、运行错误这六类
  触发源。重点看 `pending` 计数、去重和“批准后不再通知”的竞态没有被顺序变化破坏。
- [ ] 回归 Bark 渠道与系统通知渠道：前者不要发真实请求到生产密钥，使用脚本里的内存/
  假传输；后者在目标桌面版检查点击回会话、Windows AUMID/COM 注册仍是当前用户级，
  不依赖 DSH 0.4.0 的内部通知实现。
- [ ] 若同时启用 `dsh-auto-review-feedback`，验证审查通知能读取译文；失败时必须退回
  审查原文，审批本身不受影响。

#### 结论边界

未发现除前置监听器之外的确定 0.4.0-rc.1 代码级破坏；这不等于通知中心已经做过功能验收。
它不能由账号通知、Desktop 更新通知或 IM bundle 替代。

### 4.5 `dsh-relay` 0.1.1

**状态：已加载，但存在确定的路径 API 破坏与静默监听顺序问题；保留。**

#### 已确认必须修改

1. **前置监听器**：`host/relay.js:667-668` 的 approval/user-questions 两处 `true` 改为
   `{ prepend: true }`。它需要先于本地 UI 把请求暴露给远程页面，再与本地回答赛跑。
2. **工作区路径**：`host/relay.js:1599` 读取 `workspace.path`，目标原始 `Workspace` 已没有
   该字段，`String(undefined ?? '')` 会变成空字符串；中继首页会话目录中工作区路径将丢失，
   按路径搜索也会失效。改为：

   ```js
   const registry = this.ctx.get('workspaceRegistry')
   const directoryOf = workspace =>
     registry.environments.mainDirectory(workspace.defaultEnvironmentId)
   // ...
   path: String(directoryOf(workspace))
   ```

   如果短期还要兼容旧 DSH，可以写兼容分支：优先读
   `registry.environments?.mainDirectory?.(workspace.defaultEnvironmentId)`，仅当目标服务
   缺失时退回 `workspace.path`；**不能反过来优先继续读 workspace.path**。
3. **测试夹具**：`scripts/relay-smoke.mjs` 的工作区 stub 仍是 `{ id, title, path, sessionIds }`
   （约 `150-151` 行），需要补 `defaultEnvironmentId` 与 `environments.mainDirectory(id)`，
   否则测试会继续用旧形状掩盖生产问题。增加“没有 `workspace.path` 时 catalog 仍返回正确
   directory”的断言。
4. **版本声明**：功能验证通过后给 `package.json` 增加 `dsh: "^0.4.0-rc.1"`；保留 Node
   engine。

#### 静态兼容面

- `sessionController` 的 `list`、`create`、`selectModel`、`prompt`、`updateQueue`、`events`、
  `state`、`follow`、`observeProjections`、`projections` 在目标仍存在；创建请求仍有
  `workspaceId`，prompt 仍接收 `mode` 与 content，队列操作仍接收 `itemId` 与 action。
- `workspaceRegistry.list()`、`archivedSessionIds`、`sessionIds` 仍在；`permissionPresets`
  仍有 `catalog`、`defaultPreset`、`setPreset`，模型目录仍返回 `groups`/`failures` 形状。
- `approval/request`、`user-questions/request` 的现有字段仍可读；`ctx.on` 的修复不要
  改变它们对 `next()` 的委托语义。
- `modelController.catalog()` 在目标新增辅助任务信息，但本插件只读取原有 `groups`/`failures`
  并重新归一化，不应因新增字段崩溃；新增权限目录字段同样按原 `options`/`defaultPreset` 读取。
- 客户端仅注册 `settings.section`、`settings.section.icon`、
  `conversation.session.panel.section`，这些插槽在目标仍在。无需因为 LiveShare 新增分享
  界面就修改本插件客户端。

#### 需要重点回归、目前不能静态定性的部分

- **审批取消信号**：目标 `ApprovalRequestEvent` 现在公开有只读的 `signal`。本插件
  `isolateAnswerSignal()`（`host/relay.js:46-88`）会尝试临时替换 `request.signal`，并在结束
  时恢复；旧版本中这是为了给本地 UI 一个可撤回的视图。现在要验证：
  1. 远程先回答时，本地审批卡撤下，但工具/轮次没有被错误取消；
  2. 本地先回答时，远程卡收到撤回，结果只结算一次；
  3. 请求对象若不可写（或信号由目标正式管理），代码走安全分支后本地卡仍能关闭。
  这是与 0.4 新信号语义最相关的风险；若验证不能通过，应改为不依赖给请求对象补写
  `signal` 的隔离方案，而不是重新引入私有字段假设。
- **会话投影与历史**：目标 Session follow/projection 帧是旧插件最复杂的消费面，需要验证
  流式消息、审批、提问、标题、统计、队列、历史分页在真实会话中不丢帧/不重复；新事件
  `environment/change` 被 ViewBuilder 默认忽略是安全的，但不要假定它影响展示。
- **权限目录**：目标把 Auto 放进当前进程的 `options`，但 `defaultOptions` 只含配置预设；
  中继应只展示当前可选的权限并遵守服务端限制，不把 Auto 当默认预设写回。
- **创建会话**：`workspaceRegistry.get(workspaceId)` 与 `sessionController.create({workspaceId})`
  仍按 id 工作；目标工作区的归属不再由会话 header 的 cwd 推断，验证远程新建会话会加入
  正确工作区，且不会因为空路径就创建失败。
- **与 LiveShare 的共存**：两者可以同时安装，但不能把 LiveShare 的 viewer 或协议当成
  relay 的替代；若 profile 同时启用，验证各自的设置/会话面板入口不冲突。

#### 与通知/反馈插件的关系

`dsh-relay` 仍然独立于 `dsh-notify`：没有 notify 时配对、链接、远程工作台照常。安装
`dsh-notify` 时它只注册链接提供方；安装 `dsh-auto-review-feedback` 时它只读取可选的
`autoReviewFeedback` 快照。审批事件顺序修复后，联合回归这三者的竞态。中继服务端不是
DSH 插件，不受 0.4 package API 直接约束；若为兼容 0.4 改动本地审批卡的用户可见行为，
按反馈插件目录的约束同步更新服务端网页卡片与测试。

## 5. 升级指南覆盖记录

本轮以 `docs/upgrade-guide/v0.3.0-rc.4`、`v0.4.0-alpha.1`、`v0.4.0-alpha.2`、
`v0.4.0-alpha.3` 为主，并对旧插件欠账补查了更早仍相关的指南。用到或明确核对过的条目：

| 指南 | 对五个插件的结论 |
|---|---|
| `v0.4.0-alpha.1/cordis-event-options` | **适用**：自动反馈、通知、中继的布尔 prepend 参数必须改 |
| `v0.4.0-alpha.1/cordis-associate-colon` | **适用**：always-auto 的 `remote.permissionPresets` 应改冒号；目标暂仍兼容点号 |
| `v0.4.0-alpha.1/workspace-environment` | **适用**：relay 的 `Workspace.path` 已删除 |
| `v0.4.0-alpha.2/agent-loop-create` | **仅测试适用**：自动反馈的集成测试和 probe 要改用 `ctx.agents.create` |
| `v0.4.0-alpha.1/auxiliary-models` | **不要求改插件代码**：反馈的可选 translator 结构兼容；提醒用户迁移其 profile 旧 translator provider；model-shift 不接触该功能 |
| `v0.4.0-alpha.1/agent-carrier` | 不适用：无 `agentCarrier` 导入或分发 |
| `v0.4.0-alpha.1/workspace-client-environments` | 不适用：这些插件不消费 `workspace/follow`、`IWorkspaces` 或目录选择器接口 |
| `v0.4.0-alpha.2/cordis-std-timer` | 不适用：没有 Cordis timer 注入，只有 Node 全局定时器 |
| `v0.4.0-alpha.2/transcript-width-variables` | 不适用：反馈卡与模型排班徽标不在 Chat 消息列 |
| `v0.4.0-alpha.3/llm-type-map-declarations` | 不适用：没有对 `@deepseek-ai/dsh-llm` 根做映射声明；运行时导入不变 |
| `v0.2.3-alpha.2/react-19-client-runtime` | **旧欠账，自动反馈适用**：必须用 React 19 依赖/测试重新验证并重建 |
| `v0.2.3-alpha.2/general-settings-group-slots` | **旧欠账，always-auto 适用**：权限行应迁移到 `settings.general.group.display.item` |
| `v0.2.3-alpha.3/session-store-package` | **仅测试适用**：自动反馈的测试不要从 `dsh-session` 取 `SessionStore`/`Session` 值 |
| `v0.2.2-rc.2/client-module-metadata` | **构建现代化项，自动反馈适用**：重建时使用目标客户端构建约定，脱离旧式手工样式生命周期 |

其余 `v0.3.0-rc.4` 下与 0.4.0-alpha.1～3 下的指南按接触面筛过：涉及 compaction、CUA、Forge、
Execution Host/SSH、持久化后端、JobRegistry、消息反馈、搜索、排除的 schedule/session 接口、
`ui-sidebar-documentpreview`、标题提供方、团队默认值等主题。这些插件没有声明或调用对应
扩展点，故不要求迁移。核对方式是先搜插件是否引用被改名/删除的接口，再读目标实现；
没有仅凭“包名不同”就要求改写无关代码。

## 6. 建议执行与验收顺序

建议按插件拆成可审查的小提交，最后统一做目标版本总验收。功能分支中不手改插件版本号；
真正交付时由仓库的发布流程在合适时间处理版本号、变更日志与市场索引。

1. **准备**：在目标 worktree 确认 DSH 0.4.0-rc.1 可用；为每个插件安装或对齐目标依赖，
   记录基线测试结果。不要在这一步改 profile 的真实插件配置。
2. **自动反馈插件**：先改 Host prepend，再迁移测试/构建/依赖，重建并测试；这是最容易
   引入“看起来加载了但卡片不接管”的插件，优先做并保留与通知/中继的联合场景。
3. **中继插件**：改 prepend、workspace 环境路径、夹具，验证审批竞态与新 `signal` 语义，
   补 `engines.dsh`。
4. **通知插件**：改 prepend、测试替身、补 `engines.dsh`，回归 Bark（假发送）与本地通知。
5. **always-auto**：迁移设置页分组与远程服务键，复测私有 pin 与三个入口，更新声明。
6. **model-shift**：在目标上跑完引擎/Agent/Client/套餐回退回归后更新声明与 README。
7. **总验收**：在 0.4.0-rc.1 的 Desktop profile 或隔离预览里逐个启用/卸载，确认插件管理器
   不再报告 `incompatible-version`，Host 无错误日志，客户端无 React 19 警告，审批/提问
   不会同时弹出重复卡或漏通知；通知测试不发送真实 Bark 请求，也不产生模型费用。

完成标准至少包括：

- 五个插件的 `engines.dsh` 都覆盖 `0.4.0-rc.1`，且没有用版本豁免绕过检查。
- 三个前置监听器插件在真实 waterfall 顺序下通过审批/提问测试。
- 中继目录在目标 Workspace v3 数据上返回正确 path，有/无 `workspace.path` 的夹具都覆盖。
- 自动反馈用目标 DSH 包重新 `typecheck/test/build`，没有继续使用 0.2.1 的旧类型通过。
- 文档/README 不再声称只支持旧版本；没有用户可见变化时不要为了这份迁移计划补无关预览，
  真正改到插件界面或用户行为时按仓库规则交付预览与同步中继服务端。

## 7. 参考实现位置

DSH 源码 checkout：

- `apps/cli/package.json`：`0.4.0-rc.1`。
- `packages/interaction/permission-presets/src/index.ts`：私有 pin 点、catalog 与权限写入。
- `packages/client/ui-permission-presets/src/client/index.ts`：目标权限 UI 的服务键、分组插槽。
- `packages/client/ui-approval/src/client/index.ts`：目标审批卡 priority 与 composer chain。
- `packages/bundle/web-app/cordis.patch.yml`：`ui-permission` 行仍由 permission-presets 包提供。
- `packages/core/agent/src/runtime-types.ts`、`packages/core/agent-loop/src`：Agent 创建、
  model select、session/event 与 Agent 状态接口。
- `packages/experimental/auto-review/src/index.ts`、`README.md`：Auto review 文案、审批语义、
  拒绝理由不进入主模型。
- `packages/api/session-controller/src/index.ts`、`packages/workspace/workspace/src/index.ts`、
  `packages/api/workspace-controller/src/feed.ts`：中继使用的控制面、Workspace v3 与环境目录。
- `docs/upgrade-guide/`：上述相邻版本升级指南。

本仓库插件：

- `plugins/dsh-always-auto/`：`index.js`、`client.js`、`package.json`、`cordis.patch.yml`、`scripts/verify.mjs`
- `plugins/dsh-auto-review-feedback/`：`src/host/runtime.ts`、`src/client/index.tsx`、`src/client/panel.tsx`、`tests/`、`package.json`、`scripts/build-client.mjs`
- `plugins/dsh-model-shift/`：`lib/index.js`、`lib/client.js`、`package.json`、`test/`
- `plugins/dsh-notify/`：`host/hub.js`、`client.js`、`package.json`、`scripts/smoke.mjs`
- `plugins/dsh-relay/`：`host/relay.js`、`client.js`、`package.json`、`scripts/relay-smoke.mjs`

历史迁移记录见 [migration-to-0.3.0.md](migration-to-0.3.0.md)；它记录的是 0.3.0-rc.4 时点的
只读检查，本文不修改或覆盖它。
