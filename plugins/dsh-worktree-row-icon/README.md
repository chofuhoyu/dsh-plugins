# dsh-worktree-row-icon

恢复会话列表行里的工作树图标：会话当前工作目录位于其日志记录的工作树中时，在时间标签之后、钉住标记和变更请求图标之前显示一个 13px 的 git 分支图标。

本插件面向 DeepSeek Harness 0.4.0-rc.1，`engines.dsh` 为 `^0.4.0-rc.1`。Host 侧注册 `worktreeRowIcon` 投影，折叠工作树服务写入会话日志的 `plugin:worktree/created`、`plugin:worktree/entered`（以及旧版 `plugin:client-ui-forge/worktree` 的创建记录）和 `workspace-root/change`，判断当前目录是否落在已记录的工作树路径下。Client 只读取会话列表摘要里的 `worktreeRowIcon` 布尔值；插件不创建工作树、不读取 Git，也不修改会话数据。

## 安装

在 DeepSeek Harness 的「插件」页打开 **Discover**（索引源见 [dsh-plugins](https://github.com/chofuhoyu/dsh-plugins)），找到本插件后安装。

也可以直接从本仓库安装到 `web` profile：

```sh
dsh plugin --profile web add 'git+https://github.com/chofuhoyu/dsh-plugins.git#main&path:/plugins/dsh-worktree-row-icon'
```

安装或更新后重启 DeepSeek Harness；Plugin Manager 提示需要重启时也按提示重启。Host 半边负责注册 `worktreeRowIcon` 投影，只刷新页面只会重新加载 Client 半边。需要启用 Forge bundle 中的工作树服务，由它把工作树的创建和进入记录写入会话日志，包括模型通过 `enter_worktree` 工具新建或进入的工作树。工作树服务未启用时没有这些记录，图标不显示；插件本身不报错，也不读取 Git 作为降级方案。

## 行为

- 会话日志记录了工作树，且当前目录位于该工作树或其子目录下时，在 `sidebar.session.row.trailing` 槽位注册 order 为 5 的图标，排在 Forge 变更请求图标（order 10）之前。启动时就创建在工作树中、模型用 `enter_worktree` 新建并进入、以及模型用 `enter_worktree` 进入已有工作树，都按同一条件显示。
- Client 优先读取会话摘要里的 `worktreeRowIcon`。该投影缺失时（Host 半边还没重载，或旧会话的缓存里还没有这一行），Client 用核心摘要里的 `worktree`、`sessionWorktree` 与 `workingDirectory` 判断已创建和启动时创建的工作树；通过 `enter_worktree` 进入的已有工作树仍依赖 Host 投影。
- 图标使用宿主主题的次级文字颜色，非交互、不可聚焦，不添加 hover tooltip；悬停会话行时由宿主隐藏行内图标。
- 会话用 `exit_worktree` 返回或切回项目目录后，当前目录不再落在任何已记录的工作树路径下，图标随之消失。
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

场景会启用真实的工作树服务，并写入四条示例会话：启动时就在工作树中、模型用 `enter_worktree` 工具新建并进入工作树、模型用 `enter_worktree` 工具进入已有工作树，以及已经退出工作树回到项目目录。前三行验证图标出现，最后一行验证图标消失。
