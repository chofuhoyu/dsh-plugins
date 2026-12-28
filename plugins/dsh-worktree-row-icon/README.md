# dsh-worktree-row-icon

恢复会话列表行里的工作树图标：会话当前工作目录位于工作树中时，在时间标签之后、钉住标记和变更请求图标之前显示一个 13px 的 git 分支图标；离开工作树后图标消失。

本插件面向 DeepSeek Harness 0.4.0-rc.1，`engines.dsh` 为 `^0.4.0-rc.1`。图标只读取会话摘要里的核心投影值：`sessionWorktree` 非空，或 `worktree` 的创建记录包含当前 `workingDirectory`。这与 DSH 0.3 Forge 行图标使用的 `forgeWorktree` 视图条件相同，都是“会话当前位于工作树内”，而不是“会话日志里出现过工作树”。Host 半边只负责启用 Client 模块，不注册投影或路由，不读取 Git，也不修改会话数据。

## 安装

在 DeepSeek Harness 的「插件」页打开 **Discover**（索引源见 [dsh-plugins](https://github.com/chofuhoyu/dsh-plugins)），找到本插件后安装。

也可以直接从本仓库安装到 `web` profile：

```sh
dsh plugin --profile web add 'git+https://github.com/chofuhoyu/dsh-plugins.git#main&path:/plugins/dsh-worktree-row-icon'
```

安装或更新后重启 DeepSeek Harness；Plugin Manager 提示需要重启时也按提示重启。需要启用 Forge bundle 中的工作树服务，由它把会话的工作树和当前目录写入核心投影。工作树服务未启用时摘要里没有这些值，图标不显示；插件本身不报错，也不读取 Git 作为降级方案。

## 行为

- 会话当前工作目录位于工作树或其子目录内时，在 `sidebar.session.row.trailing` 槽位注册 order 为 5 的图标，排在 Forge 变更请求图标（order 10）之前。会话启动于自己的工作树、模型用 `enter_worktree` 新建工作树并进入，都按同一条件显示。
- 会话回到项目目录、退出工作树或切换项目目录后，图标消失；会话摘要里历史 `worktree` 创建记录不会让图标保留。
- 仅进入已有工作树的会话不显示图标：核心 `worktree` 摘要只包含创建的检出目录，进入记录不在摘要里。`sessionWorktree`、`worktree` 或 `workingDirectory` 摘要缺失时也不显示。
- 图标使用宿主主题的次级文字颜色，非交互、不可聚焦，不添加 hover tooltip；悬停会话行时由宿主隐藏行内图标。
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

场景会启用真实的工作树服务，并写入四条示例会话：当前在自己的工作树中、当前在模型用 `enter_worktree` 新建的工作树中、曾经使用工作树后回到项目目录，以及从未使用工作树。前两行验证图标出现，后两行验证图标不显示。
