# DSH 0.3.0 migration notes

检查日期：2026-12-18

检查对象：

- DSH 源代码 checkout `/Users/ryohai/Code/deepseek-harness`，commit `9e7a0955611d0ce6ad198b8b750cbb90ee1d120b`，`apps/cli/package.json` 版本 `0.3.0-rc.4`。当前运行的 Desktop 安装包也是 `0.3.0-rc.4`。
- `dsh-plugins` 中的 `dsh-always-auto` 0.2.0、`dsh-review-relay` 0.3.1、`dsh-bark-reminder` 0.2.0。

本轮是只读的源代码静态检查；没有运行插件、测试或 DSH，也没有修改这三个插件的源码和版本声明。`dsh-search-workspace` 与 `dsh-cua-switch` 已从市场源列表和父仓库子模块注册中移除（它们的远程仓库与 tag 仍保留），本文不再记录它们。

## 版本门槛结论

DSH 判断 `engines.dsh` 时调用的是：

```ts
semver.satisfies(runtimeVersion, range, { includePrerelease: true })
```

证据：`packages/boot/app-boot/src/plugin-compatibility.ts:51-52`。

所以当前 `0.3.0-rc.4` 仍满足下列 `<0.3.0` 范围，**不会因为版本门槛被拒绝**：

- `dsh-always-auto`: `>=0.2.2-rc.1 <0.3.0`
- `dsh-review-relay`: `>=0.2.1-rc.2 <0.3.0`
- `dsh-bark-reminder`: 没有 `engines.dsh`，也没有 `@deepseek-ai/dsh*` 的 `peerDependencies`

但正式版 `0.3.0` 不再落在 `<0.3.0` 里。到时 `dsh-always-auto` 和 `dsh-review-relay` 会被版本检查拒绝；要把它们改到支持 0.3.0，必须先验证下列代码问题，再改范围。`dsh-bark-reminder` 没有门槛，届时仍会静默加载，风险更高，建议同样补上 `engines.dsh`。

`engines.dsh` 存在时只由它决定兼容性，DSH peer 范围会被忽略。因此 `dsh-review-relay` 的旧 peer 范围不是当前额外门禁，但这些声明也都停在 0.2.1，更新时应一起处理。

## dsh-always-auto

**没有发现当前源码已经删除它依赖的公开接口。** 但它依赖的是 TypeScript 的私有实现，升级后要优先复查。

已核对的实现：

- 插件 Host 端在原型上改写 `permissionPresets.pinInitialPermission`，并读取 `this.permissionState`、`this.autoAdmit`、调用 `this.set(session, 'auto')`。
- 当前 `packages/interaction/permission-presets/src/index.ts` 仍有同名方法和字段：`pinInitialPermission` 从约 513 行开始，`specOf` 在 560 行附近，Auto 的积木在 82-85 行。它们带 `private`，不是可依赖的公开 API；若后续改名、改签名或改成 JS 私有字段，插件会失效或退化为不设置 Auto。
- 当前 `catalog.defaultOptions` 仍只包含配置的 preset，不包含 `auto`，所以内置设置默认权限仍不能直接选择 Auto；这个插件仍有存在价值。
- 插件的 `cordis.patch.yml` 通过 id `ui-permission` 禁用内置权限 UI，再插入自己的 UI。当前 Web 组合的该 id 仍是客户端权限 UI（`packages/bundle/web-app/cordis.patch.yml` 约 537-538 行）；要确认以后 id 不变化、内置权限 UI 的职责没有新增必须由替代者提供的内容。
- 当前 `settings.general.item`、`configForms.get('permission')`、`useProjection('permissions')`、`conversation.input.permission` 等仍在。

待检查：

1. 在目标 DSH 上实际确认：新会话默认权限确实为 Auto；默认权限设置和非 Auto 权限路径仍正常。
2. 复核 `pinInitialPermission`、`permissionState`、`autoAdmit`、`set` 以及 `permissionPresets` 的 catalog 事件是否仍存在且语义一致。
3. 确认内置权限 UI 被禁用后没有丢失新版本新增的必需设置。
4. 验证通过后，把 `engines.dsh` 改为覆盖目标 0.3.0 的范围。

## dsh-review-relay

**没有发现当前源码删除了 Host 侧所依赖的接口。** 但它停留在 0.2.1 的依赖和自绘审批 UI 上，需要重新构建和复测。

已核对的 Host 接口：

- `approval/request`：当前类型在 `packages/interaction/user-approval/src/types.ts:79-93`，请求仍有 `agent`、`toolName`、`callId`、`reason`、`displayReason`。
- `tools/post-execute`：当前签名仍是 `(exec, result, next) => Promise<PostToolDecision>`，见 `packages/core/tools/src/events.ts`；`ToolExecutionResult.error.info.reason`、`PostToolDecision` 的 `block`/`accept` 形状仍可匹配插件用法。
- `session/event`、`Session.snapshotEvents()`、`Agent.inject/followup`、`createUserMessage`、`agent.session.requestHeader()` 及 `agent.options.provider/model` 仍在。
- 当前 Auto review 仍会产生同一种审批原因：`packages/experimental/auto-review/src/index.ts` 中的 `askUser` 仍写入 `Auto review denied tool "..."`，直接拒绝仍使用 `AUTO_REVIEW_DENIED`。

客户端仍需核对的变化：

- `dsh-review-relay` 在 `conversation.composer` chain 里用 `select` 接管审批卡，并以 `shell.overlay` 显示 toast；当前官方审批仍占用 `conversation.composer`，所以这个接管方式本身还存在。
- 当前官方审批 UI 已使用共享 Factory `conversation.approval.card`（`packages/client/ui-approval/src/client/contract/slots.ts`）。`dsh-review-relay` 仍使用自己的旧式卡片，未接入当前共享卡片，可能漏掉新版审批的展示或交互行为。这不一定是致命错误，但应把“改用共享卡片”或“明确保持独立卡片”列为兼容性验证项。
- 可在当前源码看到 `PendingApproval` 没有公开的 `signal` 属性（它只在构造器和私有字段里保存 `#signal`）。插件的 `ApprovalLike.signal` 实际为 `undefined`，因此 `ReviewPanel` 的 abort 监听不会收到信号；这并非 0.3.0 新引入，但属于现有代码的取消态风险，升级验证时要确认取消后行为。
- 插件的 `@deepseek-ai/dsh-*` devDependencies 仍钉在 `0.2.1-rc.2`；其 `@deepseek-ai/schemastery` 依赖是 `~3.18.5`（当前源码为 3.20.1），`@deepseek-ai/cordis` peer 是 `~4.0.5`（当前源码为 4.2.1）。这些版本不一定会直接导致运行时失败，但说明它没有按当前源码类型重新编译和测试过；更新时要用目标 DSH 版本重建 Host 和 Client，并重新跑其单元测试和集成测试。

待检查：

1. 重建并运行测试，特别是 `approval/request` 的拦截、`tools/post-execute` 对拒绝结果的改写、`session/event` 的最终拒绝路径。
2. 复查新版审批卡与旧自绘卡片的差异（取消、可用态、详情、键盘交互）。
3. 重新确认 `ChatSnapshot.nodes`、`tool-call` 节点和 `root.phase === 'start'` 的用法；当前官方 `ApprovalCommand` 仍使用同一形状。
4. 更新 `engines.dsh` 和 peer/dev 依赖到目标版本后，再声明支持 0.3.0。

## dsh-bark-reminder

**没有发现当前源码删除了它依赖的事件或服务。** 静态看它是三个插件中最不受 0.3.0 门槛影响的，但也因为没有版本范围而最容易被漏检。

已核对的 Host 接口：

- 事件：`approval/request`、`user-questions/request`、`agent/status`、`agent/error`、`agent/disposed` 仍存在，当前载荷仍包含它读取的 `agent`、`status`、`turn`、`step`、`error` 等字段。
- Agent 与 Session：`agent.session`、`agent.inbox.nextTurn/nextStep`、`agent.status`、`ctx.agents.get()`、`ctx.agents.turnBoundaryOf()`、`session.header.origin`、`delegationDepth` 仍存在。
- 可选服务：`sessionTitle.get(session)`、`goals.get(agent)`、`credentials.describe/resolve/set/unset`、`configEditor.edit(entry, ...)`、`connection.fetch.register(route)` 仍在。
- 客户端只依赖 React 和 `slots`/`locale` 服务，注册 `settings.section` 与 `settings.section.icon`；这些接口仍存在。

待检查：

1. 在目标 DSH 上逐项验证审批、结构化提问、Agent 完成/错误、关闭/销毁后的行为；事件名存在不等于字段语义完全一致。
2. 确认 Host 的 `ctx.fiber.entry` 仍由 Loader 提供（这是当前多个官方插件也在使用的隐式字段）。
3. 因为没有 `engines.dsh`，正式 0.3.0 不会先拒绝它；验证通过后补上 `engines.dsh`，避免后续再次静默跨大版本。

## 对下一个 agent 的检查清单

1. 先确认目标是 `0.3.0-rc.4` 还是正式 `0.3.0`；两者的版本门槛结论不同。
2. 不要只改 `engines.dsh`。先按上面三节验证私有实现、审批 Card、重建 Client、事件载荷和测试。
3. 对 `dsh-always-auto` 优先检查私有方法和 `ui-permission` 替代关系；对 `dsh-review-relay` 优先检查审批链和新版共享卡片；对 `dsh-bark-reminder` 优先补缺失的引擎声明。
4. 当前没有修改这三个插件的代码、依赖或 tag；本文件只记录静态检查结果和待验证事项，不能当作已经通过运行验证的兼容性结论。

## 参考的 DSH 升级资料

- `docs/upgrade-guide/v0.3.0-rc.2/chat-session-stats/guide.md`：ChatSnapshot.legacy 移除、keyed nodes；与 `dsh-review-relay` 的 Chat 用法有关。
- 其余升级指南已按插件使用的接口筛选；没有命中这三者的剩余相关项。静态结论不替代目标版本上的运行验证。
