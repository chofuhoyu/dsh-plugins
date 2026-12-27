# dsh-worktree-row-icon

恢复会话列表行里的工作树图标：会话日志记录过工作树后，在时间标签之后、钉住标记和变更请求图标之前显示一个 13px 的 git 分支图标。

本插件面向 DeepSeek Harness 0.4.0-rc.1，`engines.dsh` 为 `^0.4.0-rc.1`。Host 侧注册 `worktreeRowIcon` 投影，折叠工作树服务写入会话日志的 `plugin:worktree/created`、`plugin:worktree/entered`（以及旧版 `plugin:client-ui-forge/worktree` 的创建记录）和 `workspace-root/change`，记录日志里出现过的工作树；图标不再要求当前目录仍位于其中。Host 还注册只读的 `GET /api/worktree-row-icon`，从持久化投影缓存读取核心 `worktree` 和插件 `worktreeRowIcon` 状态，供 Client 补齐摘要里还没有该值的会话。Client 读取会话摘要里的 `worktreeRowIcon` 布尔值，摘要缺失时再用核心摘要和该路由判断。插件不创建工作树、不读取 Git，也不修改会话数据。

## 安装

在 DeepSeek Harness 的「插件」页打开 **Discover**（索引源见 [dsh-plugins](https://github.com/chofuhoyu/dsh-plugins)），找到本插件后安装。

也可以直接从本仓库安装到 `web` profile：

```sh
dsh plugin --profile web add 'git+https://github.com/chofuhoyu/dsh-plugins.git#main&path:/plugins/dsh-worktree-row-icon'
```

安装或更新后重启 DeepSeek Harness；Plugin Manager 提示需要重启时也按提示重启。Host 半边负责注册 `worktreeRowIcon` 投影，只刷新页面只会重新加载 Client 半边。需要启用 Forge bundle 中的工作树服务，由它把工作树的创建和进入记录写入会话日志，包括模型通过 `enter_worktree` 工具新建或进入的工作树。工作树服务未启用时没有这些记录，图标不显示；插件本身不报错，也不读取 Git 作为降级方案。

## 行为

- 会话日志记录了工作树后，在 `sidebar.session.row.trailing` 槽位注册 order 为 5 的图标，排在 Forge 变更请求图标（order 10）之前。启动时就创建在工作树中、模型用 `enter_worktree` 新建并进入、以及模型用 `enter_worktree` 进入已有工作树，都按同一条件显示；回到项目目录后图标仍然保留。
- Client 优先读取会话摘要里的 `worktreeRowIcon`。该投影缺失时（Host 半边还没重载，或旧会话的缓存里还没有这一行），Client 用核心摘要里的 `worktree`、`sessionWorktree` 判断，再向 Host 的只读事实路由查询持久化缓存；只进入过已有工作树、从未打开过的会话也由此显示。
- 图标使用宿主主题的次级文字颜色，非交互、不可聚焦，不添加 hover tooltip；悬停会话行时由宿主隐藏行内图标。
- `exit_worktree` 或切换项目目录不改变图标；会话日志里没有工作树记录时图标不显示。
- 文案通过 Client locale service 提供，覆盖 zh、en、ja、es、fr、de、ru、pt。
- 不修改会话行悬停卡片、右侧「环境」面板、工作树切换或其他 UI，也不依赖 DSH 核心源码改动。

## 开发与验证

在插件目录安装依赖并运行测试：

```sh
npm install
npm test
```

预览场景位于 `preview/scenarios/worktree-row-icon/`：

```sh
npm run preview -- dsh-worktree-row-icon --scenario worktree-row-icon --no-build
```

场景会启用真实的工作树服务，并写入五条示例会话：启动时就在工作树中、模型用 `enter_worktree` 工具新建并进入工作树、模型用 `enter_worktree` 工具进入已有工作树、已经退出工作树回到项目目录，以及从未使用工作树。前四行验证图标出现（包括退出后的会话），最后一行验证图标不显示。
