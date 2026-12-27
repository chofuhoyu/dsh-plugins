# dsh-worktree-row-icon

恢复会话列表行里的工作树图标：会话在自己的工作树中时，在时间标签之后、钉住标记和变更请求图标之前显示一个 13px 的 git 分支图标。

本插件面向 DeepSeek Harness 0.4.0-rc.1，`engines.dsh` 为 `^0.4.0-rc.1`。它只读取会话列表摘要里已有的 `sessionWorktree` projection，不创建工作树、不读取 Git，也不修改会话数据。

## 安装

在 DeepSeek Harness 的「插件」页打开 **Discover**（索引源见 [dsh-plugins](https://github.com/chofuhoyu/dsh-plugins)），找到本插件后安装。

也可以直接从本仓库安装到 `web` profile：

```sh
dsh plugin --profile web add 'git+https://github.com/chofuhoyu/dsh-plugins.git#main&path:/plugins/dsh-worktree-row-icon'
```

安装后刷新 Web 页面。需要启用 Forge bundle 中的工作树服务；该服务提供 `sessionWorktree` projection。服务未启用时不会显示图标，插件本身不报错，也不读取 Git 作为降级方案。

## 行为

- 会话在自己的工作树中时，在 `sidebar.session.row.trailing` 槽位注册 order 为 5 的图标，排在 Forge 变更请求图标（order 10）之前。
- 图标使用宿主主题的次级文字颜色，非交互、不可聚焦，不添加 hover tooltip；悬停会话行时由宿主隐藏行内图标。
- 会话回到项目目录后，`sessionWorktree` 变为 `null`，图标随之消失。
- 文案通过 Client locale service 提供，覆盖 zh、en、ja、es、fr、de、ru、pt。
- 不修改会话行悬停卡片、右侧「环境」面板、工作树切换或其他 UI，也不依赖 DSH 核心源码改动。

## 开发与验证

在插件目录运行：

```sh
npm test
```

预览场景位于 `preview/scenarios/worktree-row-icon/`：

```sh
npm run preview -- dsh-worktree-row-icon --scenario worktree-row-icon --no-build
```

场景会启用真实的工作树服务，并写入「在自己的工作树中」和「已回到项目目录」两条示例会话，分别验证图标出现和消失。
