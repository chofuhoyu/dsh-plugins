# dsh-always-auto

把 **自动审查（Auto review）** 变成新会话的默认权限，并移除启用它时的实验性风险确认弹窗。

本版本面向 DeepSeek Harness 0.4.0-rc.1：`engines.dsh` 为 `^0.4.0-rc.1`，设置行注册在通用的 **会话偏好（Display）** 分组，客户端关联服务键使用 `remote:permissionPresets`。

## 安装

在 DeepSeek Harness 的「插件」页打开 **Discover**（索引源见 [dsh-plugins](https://github.com/chofuhoyu/dsh-plugins)），找到本插件后安装。

也可以直接从本仓库安装到 `web` profile：

```sh
dsh plugin --profile web add 'git+https://github.com/chofuhoyu/dsh-plugins.git#main&path:/plugins/dsh-always-auto'
```

直接安装跟随本仓库的 `main` 分支，升级时需要重新执行该命令；从 Discover 安装的版本由市场索引管理。

安装后刷新 Web 页面。插件会：

1. 禁用原生的 `ui-permission` 客户端入口；
2. 插入 `always-auto` 插件入口（Host 半 + Client 半）；
3. 由 Client 半接管设置、输入框和 `/permission` 三处权限界面。

依赖 `@deepseek-ai/dsh-experimental-auto-review` bundle 必须已经安装并启用；否则权限目录里不会出现「自动审查」，本插件的新会话默认会退回普通默认权限，Host 不会报错。

本地开发时，在本仓库的 `plugins/dsh-always-auto` 目录修改后，用该目录的绝对路径安装到 profile。

## 它解决什么

DeepSeek Harness 原生的权限界面在选中「自动审查」时会弹出：

> 确认启用自动审查（实验）？

并且「设置 → 通用设置 → 会话偏好 → 权限」刻意不提供自动审查作为新会话默认值。DSH 0.4 原生新增的显式命令 `/permission auto` 已经可以直接切换且不再确认；本插件保留这个原生能力，同时继续替换三处权限界面（包括 `/permission` 弹窗的 Auto 选项和免确认）：

| 位置 | 原生行为 | 本插件 |
|---|---|---|
| 设置 → 通用设置 → 会话偏好 → 权限 | 只列已配置的 preset，且不提供 Auto 默认值 | 额外列出「自动审查」，可直接设为新会话默认；该行仍只出现一次，位于「会话偏好」分组 |
| 输入框权限选择器 | 选自动审查先弹风险确认 | 直接切换，不再确认 |
| `/permission` 命令弹窗 | 选自动审查先弹风险确认；显式 `/permission auto` 已免确认 | 弹窗中列出带 EXP 角标的自动审查并直接切换，不再确认 |
| 完全权限（Full access） | 弹风险确认 | **保持不变**，仍须勾选确认 |

自动审查打开后，每次工具调用前的审查、拒绝后的审批行为、`ask`/`never` 策略都与原生实现完全一致；本插件只改选择入口与默认值。

## 界面与原生一致

本插件的两个自定义控件不再自绘下拉菜单和弹窗，而是直接复用 Harness 自带的 UI 基础组件：

- `Menu`：下拉菜单的定位、圆角、背景、描边、悬停态、选中勾选和键盘操作全部由原生组件负责；
- `RiskConfirmation`：完全权限的风险确认弹窗与原生的标题、图标、按钮和遮罩完全一致；
- `PermissionIconReadOnlyRegular` 等权限图标和 `IconChevronDownOutlineRegular` 箭头图标：与原生权限选择器使用同一套图形；
- 行布局、选择器胶囊、输入框触发器与 EXP 角标的样式，逐条照搬原生 `PermissionRow.module.css` 和 `PermissionSelect.module.css` 的声明与主题 token。

因此设置页的权限行、输入框权限选择器在颜色、字体、间距、图标和下拉菜单外观上都与原生控件一致。

## 配置

插件自己的配置只有一个字段，由设置页的「权限」行写入，无需手工编辑：

```yaml
- id: always-auto
  name: dsh-always-auto
  config:
    defaultPreset: auto   # 留空则沿用「权限」行里选中的普通 preset
```

`defaultPreset` 是 `.volatile()` 字段：设置页保存后立即生效，不会重启插件。

## 实现要点

- **Host 半** 依赖 `permissionPresets` 的私有实现：它改写服务原型上的私有方法 `pinInitialPermission`，读取私有的 `permissionState(session)` 与 `autoAdmit` 字段，并调用私有的 `set(session, 'auto')` 写入。仅当权限投影里 `preset`、`sandbox`、`approval` 都为空且 `seeded` 为 `false` 的真正全新会话才会被改成 `auto`；恢复、fork（带 `session/end-seed`）以及已有权限事件的会话保持原值。全新子会话与普通新会话遵循同一默认值。没有找到私有 pin 点时会打印明确警告并放弃设置默认 Auto；状态读取或写入失败时会退回原始 `pinInitialPermission`；插件卸载时仅当原型上的包装仍是自己安装的那一份才恢复原实现。
- **私有接口风险**：上述 `pinInitialPermission`、`permissionState`、`autoAdmit` 和 `set` 都不是 DSH 的稳定公共 API。它们已在 DSH 0.4.0-rc.1 的源码和运行时中复核仍存在，但未来改名或语义变化可能让本插件退化为警告并无法设置默认 Auto。本插件不会为了规避这一风险而自造公共接口。
- **Client 半** 通过 slot 注册接管：
  - `settings.general.group.display.item`（复用 `id: permission`，`priority: -1` 遮蔽原生行，`order: -20`）；
  - `conversation.input.permission`（`priority: -1` 遮蔽原生单槽）；
  - `commandUi.decorate('permission')` 接管 `/permission` 弹窗的选项。
- **设置与远程依赖**：Client 注入 `remote:permissionPresets`（Cordis 关联服务键使用冒号；属性访问 `ctx.remote.permissionPresets.catalog()` 保持点号）。设置表单仍通过 `configForms.get('permission')` 和 `configForms.get('always-auto')` 读写；`configForms` 由设置服务持有其 `remote:settings` 通道，因此本插件不再额外声明 `remote:settings`，也没有扩大依赖。
- 设置页的权限行使用原生 `Menu` 与 `RiskConfirmation`；输入框选择器使用原生 `Menu`、权限图标和方向箭头，菜单向上展开并挂载到 `document.body`，与原生行为一致。
- 自动审查选项在弹窗中不带 `confirmation`；完全权限仍带原生风险确认。
- 样式只使用 `--dsw-*` 主题 token，并通过客户端模块元数据 `meta()` 的 `stylesheets` 交给 DSH 渲染器管理（`<style data-plugin="dsh-always-auto" data-path="client.js">`）。插件不再手工插入 `<style>` 标签，因此卸载、替换或 HMR 时由渲染器负责移除和更新样式。界面组件依赖 Harness 自带的 `@deepseek-ai/dsh-client-ui-primitives`，不引入额外的 npm 依赖。

## 注意

- 自动审查仍然是无沙箱的同一模型审查，属于实验性功能：可能误放行、误拒绝，并额外消耗 token。
- 本插件通过 `disabled: true` 覆盖原生 `ui-permission` 条目。DSH 0.4.0-rc.1 仍使用同一个条目 id；如果未来的 Harness 重命名该条目，本插件的 slot 注册仍会尝试以更低优先级遮蔽原生行；`/permission` 装饰注册失败时只会打印警告，不会让插件崩溃。
- 本插件不修改会话日志，不写自定义事件；`auto` 仍然通过原生 `permission/preset` 事件记录。
- 原生 `/permission auto` 命令的直接切换能力不依赖本插件；本插件保留 `/permission` 装饰是为了在弹窗中列出 Auto 并免除确认。

## 验证

离线检查（同时覆盖 Host 与 Client）：

```sh
npm ci
npm run check
```

`scripts/verify.mjs` 会在 Node `vm` 中加载浏览器半，按模块加载器的形式执行 `factory` 与 `apply`，并用一个最小 React hooks 测试夹具驱动组件，断言：

- 客户端模块元数据暴露样式表文本，`apply` 不创建旧式 DOM `<style>` 标签；
- 设置行只注册到 `settings.general.group.display.item`（不再使用 `settings.general.item`），`id`/`priority`/`order` 正确；
- 注入列表只包含 `remote:permissionPresets`，不含旧的 `remote.permissionPresets`，也不额外加入 `remote:settings`；
- 设置行选择 Auto 写入 `always-auto.defaultPreset = 'auto'`；选择普通 preset 清空 Auto 默认值并写入权限默认值；完全权限必须先勾选确认；
- 输入框选择器选择 Auto 立即提交 `/permission auto`，完全权限必须勾选确认，普通 preset 立即切换；
- `/permission` 弹窗中 Auto 无 `confirmation`，完全权限保留完整确认字段，`onSelect` 通过 `/permission auto` 提交；
- Host 半：真正全新会话 pin 为 `auto`；恢复、fork/seed、空 seed、已有权限事件、部分初始化都保持原值；未启用 Auto review 集成时退回普通默认；状态读取或写入失败安全回退；卸载恢复原始 pin，不会覆盖后来安装的包装；缺少私有 pin 点时明确警告。

在 DSH 0.4.0-rc.1（Desktop 自带 CLI）的隔离 `DSH_HOME` 中还验证了真实加载与运行：

- 启用真实 `@deepseek-ai/dsh-experimental-auto-review` 时，新会话默认 `auto`，设置命令实时修改默认权限或插件默认值后，新会话立即采用新值；
- 恢复（seeded）、真实 `sessionController.fork`、空 seed 恢复、已有权限事件都不会被覆盖为 Auto；
- 禁用 Auto review 时权限目录不含 `auto`，新会话退回权限服务的普通默认值；
- 通过 profile 补丁实时禁用/重新启用本插件时，Host 私有 pin 原型恢复原实现并在重新启用后重新安装，新会话默认值随之回退/恢复。

用户可见的最小预览场景位于 `preview/scenarios/auto-default-display-group`（不会进入发布包）。在仓库根目录运行：

```sh
npm run preview -- dsh-always-auto --scenario auto-default-display-group
```

场景会启动真实的 DSH 0.4 与真实 Auto review 集成，预置 Auto 为可写的隔离 profile 默认值，并可在「设置 → 通用设置 → 会话偏好」确认权限行位置以及三个入口的确认行为。
