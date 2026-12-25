# AGENTS.md — dsh-plugins

本仓库（下称 monorepo）是 DSH 插件市场的索引仓库，同时是各插件仓库的开发 Git submodule superproject。
参与开发的插件仍然是独立的 Git 仓库，以 git submodule 的形式挂在 `plugins/<name>`。
本仓库不存放插件源码；新插件也不允许直接建成 `plugins/<name>` 的普通目录。只从 npm
registry 安装的市场条目不需要 submodule。

## 目录与职责

| 路径 | 作用 |
|---|---|
| `index.json` | 插件市场索引，由脚本生成，不手工编辑。 |
| `plugins.txt` | 索引的源列表，每行一个 npm 包名或插件仓库的 HTTPS URL；永远不写本仓库的 URL。 |
| `scripts/build-index.sh` | 用 DSH 的参考生成器重新生成 `index.json`。 |
| `scripts/check-submodules.sh` | 生成索引前的检查：子模块是否干净、是否已推送、是否都列在 `plugins.txt`。 |
| `scripts/add-plugin.sh` | 把一个新的独立插件仓库加入为 submodule，并写入 `plugins.txt`。 |
| `plugins/<name>/` | 插件仓库，代码、测试、tag、README 都在这里。 |

索引安装的是每个插件包或插件仓库，不是本 monorepo。Git 源的 `source.url` 指向
`plugins.txt` 中的插件仓库，`source.path` 为空；npm 源的 `source.type` 为 `npm`。
本仓库的 submodule 只服务于开发工作区。

## 关联项目

当前仓库的关联项目：

| 关联项目 | 关系 | 仓库 |
|---|---|---|
| `dsh-bark-relay` | `dsh-bark` 的配套后端，有生产环境 | <https://github.com/chofuhoyu/dsh-bark-relay> |
| `chofuhoyu/server` | `dsh-bark-relay` 的部署仓库 | <https://github.com/chofuhoyu/server> |

关联项目是独立仓库，不在本仓库的 submodule 中。本文其他位置提到关联项目时，以本表为准。

## 准备开发环境

新 clone：

```sh
git clone --recurse-submodules git@github.com:chofuhoyu/dsh-plugins.git
cd dsh-plugins
./scripts/check-submodules.sh
```

已有的 clone：

```sh
git submodule update --init --recursive
```

父仓库可以用相对 URL 解析子模块地址：SSH clone 会继续用 SSH，HTTPS clone 会继续用 HTTPS。

## 术语约定

- **合并**：把当前任务的改动合入相关仓库的 `main` 分支。父仓库 `dsh-plugins` 和插件仓库都适用；插件的合并按「发布一个插件」的发布流程完成。
- **推送**：把本地提交、分支或 tag 推送到 `origin`。
- **清理**：删除任务创建的 worktree，以及该任务的本地分支和远程分支；不删除 `main` 和已发布的 tag。清理前必须已经按用户的明确要求完成相关改动的合并和推送。

三个词各自独立；只说“合并”不表示同时推送或清理，反之亦然。

合并、推送、清理都只有在用户在当次任务中明确要求时才执行；发布流程包含推送，同样只在用户明确要求发布或推送时执行。用户没有明确要求时，完成修改、检查和提交后停下，不要自行执行这些动作。各流程示例中的 `git push`、合并和清理命令只是步骤示意，不代表默认授权。

**合并前要检查业务逻辑是否兼容。** 用户保证同一时间只有一个任务被要求合并，但 `main`
不会停在任务开始时的状态：被要求合并时，`main` 上可能已经合入了其他会话的改动。所以
合并不只是执行 `git merge`。除了解决 Git 报出的文本冲突，还要对照 `main` 上自本任务
分叉以来新增的提交，逐个判断本功能的业务逻辑能否与那些功能共存——例如两者是否改变同一
配置的语义、同一默认值、相互抵消的行为或重复的入口。Git 不报冲突也不代表可以自动合并。
能共存就保留双方功能一起整合；不能共存就停下，向用户说明双方改动和冲突点，询问如何
处理，不要擅自覆盖、回退或删除另一方的功能。

## 任务范围

如果此次要求只涉及关联项目（见「关联项目」一节）的修改，与本仓库内的内容无关，要先向用户说明实际需要修改的仓库，不要默认在 `dsh-plugins` 创建 worktree 或改动本仓库。需要修改关联项目时，按「关联项目的 worktree」一节处理。

## 日常开发一个插件

以下为默认流程：用户没有手动开启 worktree 功能（例如在 DSH 中勾选“新建工作树”），也没有显式要求使用 worktree 时，按本节流程开发。用户手动开启 worktree、显式要求使用 worktree，或明确说正在「多线程」「并行开发」、有多个会话同时开发时，改用下一节的 worktree 规则。

```sh
cd plugins/dsh-bark
git switch main

# 修改代码，运行该插件自己的检查
node scripts/check-client.mjs
node scripts/smoke.mjs

git add <改动的文件>
git diff --staged
git commit -m "[fix] ..."
```

提交后停下；只有用户明确要求推送时才继续。推送插件并让父仓库索引跟上：

```sh
git push origin main

cd ../..
./scripts/check-submodules.sh
DSH_REPO=/path/to/deepseek-harness ./scripts/build-index.sh

git add plugins/dsh-bark index.json
git diff --staged
git commit -m "[meta] Refresh the dsh-bark pin and the index"
git push
```

父仓库的提交只记录子模块的 gitlink 和生成的索引。插件代码始终在子模块仓库里提交。

## 并行开发（DSH worktree 模式）

并行开发时，一个任务使用一个独立会话和它自己的 worktree。通过 DSH 的“新建工作树”从 `dsh-plugins` 工作区创建；DSH 默认把 superproject worktree 放在 `.agents/worktrees/<name>`，并为它新建一个分支。一个并行任务必须有自己独立的 worktree；fork 会话默认继承父会话的工作目录，不能当作独立任务的开头。不要在 `plugins/<name>` 里再建 linked worktree。

worktree 的创建与退出都是需要向用户汇报的重要事项。无论 worktree 是用户已经通过 DSH 的“新建工作树”功能创建，还是用户要求你在当前会话中创建，创建、进入、退出或清理时都要向用户说明仓库、worktree 路径、分支，以及是否还有未提交或未合并的改动。

进入 worktree 后先初始化 submodule：

```sh
git submodule update --init --recursive
```

未初始化时 `plugins/<name>` 是空目录，`git submodule status` 以 `-` 开头，这是正常状态；`scripts/check-submodules.sh` 会因此失败。每个 worktree 会得到各插件仓库自己的克隆，`plugins/<name>` 有自己的 HEAD 和 index；网络用于从插件远端获取仓库。父仓库记录的插件提交仍需先推送到插件远端。

对每个要修改的插件，在这个 worktree 的克隆里从远端最新的 `main` 新建与当前 DSH worktree 分支同名的分支：

```sh
branch=$(git branch --show-current)
git -C plugins/dsh-bark fetch origin
git -C plugins/dsh-bark switch -c "$branch" origin/main
```

同一需求涉及多个插件时使用相同的分支名（即当前 DSH worktree 的分支名）；同一插件的远端分支同一时间只应由一个任务推进。父仓库 worktree 分支由 DSH 创建；插件分支属于各插件仓库，与父仓库分支同名但相互独立，不要把插件提交放进父仓库的 worktree 分支。插件分支建好后，需要同步时在该分支内 `fetch`/`merge origin/main`；不要再对这个插件运行 `git submodule update`，它会按父仓库记录的提交重新检出并把分支切到 detached HEAD。

### 关联项目的 worktree

任务在 worktree 中开发使用关联项目的插件时，关联项目（见「关联项目」一节）也必须创建自己的 worktree，不能直接修改它的主检出。

关联项目的 worktree 分支名应与本地项目的分支名相同，即当前 DSH worktree 的分支名；worktree 放在关联项目仓库自己的 `.agents/worktrees/<分支名>`，与 DSH 默认位置一致。以下命令中的 `<关联项目路径>` 指该关联项目在本地的 checkout 路径：

```sh
branch=$(git branch --show-current)
git -C <关联项目路径> fetch origin
git -C <关联项目路径> worktree add ".agents/worktrees/$branch" -b "$branch" origin/main
```

关联项目的 worktree 同样按「并行开发（DSH worktree 模式）」的汇报要求，在创建、进入、退出和清理时告知用户仓库、路径、分支与未合并改动。

只在关联项目的 worktree 中修改、检查和提交，不要动它的主检出或其他任务的 worktree。任务清理时一并删除关联项目的 worktree 及其分支；清理前先确认该仓库的改动已经按用户的明确要求合并并推送到 `main`。

只在当前 worktree 的插件分支里改代码和测试；不要切换、拉取或编辑主检出的 `plugins/<name>`，也不要动其他会话的 worktree 及其分支。`node_modules`、未跟踪文件和构建缓存不会在 worktree 之间共享，按项目所需重新安装。

修改并运行该插件自己的检查后，在该分支内提交：

```sh
git -C plugins/dsh-bark add <改动的文件>
git -C plugins/dsh-bark diff --staged
git -C plugins/dsh-bark commit -m "[fix] ..."
```

完成后，在每个改动过的插件分支里同步最新 `main` 并解决冲突：

```sh
git -C plugins/dsh-bark fetch origin
git -C plugins/dsh-bark merge origin/main
```

冲突要逐处判断，同时保留 `origin/main` 上其他会话已合并的功能和本功能的改动；不要整文件选择 ours/theirs，不要 reset 或丢弃别人的提交。这里不只是解决 Git 标记的文本冲突：按「术语约定」，还要检查本功能与 `origin/main` 上新增功能在业务逻辑上能否共存，不能共存时先询问用户。解决后重跑相关检查并提交。

**用户明确要求合并推送时，每完成一个功能并合并进 main，就发布一个新版本。** 在解决完冲突后的树上读取最新 `package.json` 的 `x.y.z`：默认只把 `z` 加一；只有用户明确要求时才升 `y`（并把 `z` 归零），`x` 同理。版本号以先成功推送 `main` 的会话为准，后来者要重新读取 main 上的版本，再取下一个 `z`。按「发布一个插件」更新版本和 CHANGELOG、提交 `[release] Bump ...`、创建附注 tag，然后把 main 和 tag 一起原子推送：

```sh
git -C plugins/dsh-bark push --atomic origin HEAD:main v<x.y.z>
```

`push` 被拒绝（non-fast-forward 或版本/tag 已被抢先）说明 main 又前进了：重新 `fetch`、`merge origin/main`、跑检查，按最新 main 的版本重新取号并重做本地的发布提交和 tag，再推。还没成功推送的本地 tag 可以删除重打；已推送的 tag 永不移动。不要对 main force push，也不要 rebase 已推送的分支。

发布成功后，在父仓库主检出（`dsh-plugins` 的主工作目录，不是当前 DSH worktree）更新父仓库 `main`：先在该主检出的插件 checkout 运行 `git fetch origin` 和 `git merge --ff-only origin/main`，再运行 `./scripts/check-submodules.sh` 和 `DSH_REPO=/path/to/deepseek-harness ./scripts/build-index.sh`，把该插件的 gitlink 和 `index.json` 放进父仓库 `[meta]` 提交并推送。父仓库推送被拒绝就 fetch、合并最新 `origin/main`、重新生成索引再推；如果插件的 main 已经前进，gitlink 跟随它最新的 main，不能回退。插件提交通过各自的 `main` 发布，不经过父 worktree 分支传递；如果任务还修改了父仓库自身文件（例如 `AGENTS.md`、`scripts`、`plugins.txt`），在 worktree 的父仓库分支提交；只有用户明确要求时，才将该分支合入 `dsh-plugins` 的 `main`。合并和推送分别按用户的明确要求执行，互不包含。

只有确认当前任务涉及的插件分支都已合并并发布、父仓库 `main` 的 gitlink 和索引已更新、父 worktree 分支上的父仓库改动已合并，且 worktree 内没有未提交改动后，才清理这个 worktree。初始化过 submodule 的 worktree 在 DSH 归档时会被保留；Git 也会拒绝不带 force 的 `git worktree remove`。手动清理时在父仓库主检出执行 `git worktree remove --force <worktree 路径>`，再运行 `git branch -d <父 worktree 分支>`；不要对还有未提交工作的 worktree 使用 `--force`。该任务已推送到 `origin` 的分支也要按术语约定删除。

DSH 不使用 `extensions.worktreeConfig` 或 `extensions.submodulePathConfig`；不要手动启用它们，也不要在插件克隆里再建 linked worktree。

## 生产环境

有生产环境的关联项目（见「关联项目」一节），生产部署只能使用已经合并进对应仓库 `main` 的提交。开发按当时适用的流程进行；改动还在任务分支上时，只有用户明确要求合并，才按项目流程合并进 `main`；部署配置的改动也只有在用户明确要求合并后，才合并进部署仓库的 `main`。

用户明确要求“合并+推送”一个带关联项目的任务时，这次推送同时包含把相关 git 提交推送到远程，以及从已合并进 `main` 的提交构建生产镜像并推送到生产环境。合并到 `main` 后即自动获得这次镜像推送的授权，不需要再单独要求部署；镜像必须来自 `main` 上已经合并的提交。

构建生产镜像时按本机系统选择容器 CLI：Windows 或 WSL 使用 `docker`，macOS 使用 `container` CLI。两种工具只负责在本机构建并推送镜像；服务器上的运行和部署仍使用 Docker Compose，不因本机使用 `container` 而改变服务器侧命令或凭据配置。

还在任务分支（尚未合并进 `main`）上的功能，即使测试已经通过，也不得提前构建并推送到生产环境，不能让生产环境运行未合并的代码。只有用户明确要求时才可以跳过合并；这时先向用户说明当前分支、尚未合并的状态以及会影响的生产环境，并只做用户指定范围内的推送。

## 发布一个插件

用户明确要求发布时，每完成一个功能并合并到 main 就发一版。版本号默认只把最后一位 `z` 加一；只有用户明确要求时才升 `y`（并把 `z` 归零），`x` 同理。

1. 在子模块里修改 `package.json` 的 `version`；有 CHANGELOG 的仓库同步更新。
2. 提交版本变更，主题用 `[release] Bump <name> to <version>`。
3. 在该提交上创建附注 tag `v<version>`，并推送分支和 tag：

   ```sh
   git tag -a v0.1.6 -m v0.1.6
   git push origin main v0.1.6
   ```

4. 确认 tag 指向声明该版本的提交，且 `package.json` 的版本与 tag 一致。
5. 回到父仓库主检出，运行 `./scripts/check-submodules.sh`，再运行 `./scripts/build-index.sh`。
6. 把子模块 gitlink 和 `index.json` 放在同一个父仓库提交里：

   ```sh
   git add plugins/dsh-bark index.json
   git commit -m "[meta] Pin dsh-bark 0.1.6 and refresh the index"
   git push
   ```

已发布的 tag 永不移动、永不删除；版本写错就发新版本。市场索引按 tag 和默认分支的当前版本
枚举，没有 tag 的旧版本会在下一次发版后从索引里消失。

同一个会话里发布多个插件时，分别在各自子模块里提交、打 tag、推送，最后统一生成一次索引，
把全部 gitlink 和 `index.json` 放进一个父仓库提交。

## 新增一个插件

参与本仓库 submodule 开发的新插件必须是独立仓库，而不是本仓库里的普通目录。

1. 在 GitHub 新建一个独立仓库，放 `package.json`、`cordis.patch.yml`、README、图标、
   locale 和测试；`package.json` 必须声明 `dsh.bundle`。
2. 在该仓库发布第一个版本并推送 `v<version>` tag。
3. 回到本仓库，添加 submodule 和索引源：

   ```sh
   ./scripts/add-plugin.sh ../dsh-new-plugin.git
   ```

   脚本会：
   - 在 `plugins/dsh-new-plugin` 添加 submodule；
   - 把该仓库的 HTTPS URL 追加到 `plugins.txt`；
   - 检查它确实是一个 `dsh.bundle` 包；
   - 不自动提交。

4. 检查并生成索引：

   ```sh
   ./scripts/check-submodules.sh
   DSH_REPO=/path/to/deepseek-harness ./scripts/build-index.sh
   ```

5. 提交父仓库：

   ```sh
   git add .gitmodules plugins/dsh-new-plugin plugins.txt index.json
   git diff --staged
   git commit -m "[meta] Add dsh-new-plugin to the market"
   git push
   ```

如果新仓库不在同一个 GitHub owner 下，不要用相对地址（它会按本仓库的 owner 解析）；
直接传 HTTPS 或 GitHub SSH URL 即可，或者手工确认 `plugins.txt` 里的 URL。

### 仅从 npm 安装的插件

只从 npm registry 安装、不参与本仓库开发的插件，直接在 `plugins.txt` 追加 npm 包名并
重新生成 `index.json`，不需要 submodule 或 `.gitmodules` 条目。包必须已发布、不是
private 或 deprecated，并在 `package.json` 声明 `dsh.bundle.patch`。

生成器默认读取 `https://registry.npmjs.org/`；其他 registry 需要用 `--registry <url>`
指定。当前 `scripts/build-index.sh` 使用默认 registry，要长期维护其他 registry 的包，
需要先让脚本透传该参数。

## 脚本

### `scripts/check-submodules.sh`

在生成索引前运行。它会逐个 fetch 子模块的 `origin`，检查：

- 工作区是否有未提交的改动；
- 当前分支是否有未推送的提交；
- 是否处于 detached HEAD；
- `plugins.txt` 是否包含这个插件仓库。

任何一项失败都会以非零状态退出。不要绕过它去生成索引。

### `scripts/build-index.sh`

```sh
DSH_REPO=/path/to/deepseek-harness ./scripts/build-index.sh
```

`DSH_REPO` 指向 DeepSeek Harness 源码 checkout，生成器不在 npm 包里。脚本读取
`plugins.txt`，写入 `index.json`。`index.json` 是生成物，不手工编辑；提交前看一遍 diff。

生成器读的是远端默认分支和 tag，所以必须先把子模块提交和 tag 推到远端，再生成索引。

### `scripts/add-plugin.sh`

```sh
./scripts/add-plugin.sh <git-url> [name]
```

`name` 省略时取仓库名的最后一段（去掉 `.git`）。支持 HTTPS、GitHub SSH 和相对地址；
相对地址按本仓库 origin 的 owner 解析，GitHub SSH 地址保留它自己的 owner，两者都会转换成
HTTPS 写入 `plugins.txt`，因为 Git 源在索引中必须使用 HTTPS URL。

## 提交规则

- 提交信息主题行：`[scope] English imperative sentence`，正文说明改了什么、为什么改。
- 父仓库常用 scope：`[meta]` 子模块 pin 和布局，`[index]` 只改索引，`[docs]` 文档，
  `[scripts]` 工具脚本。
- 插件仓库自己的提交沿用该仓库的习惯；发布提交用 `[release] Bump ...`。
- `git add` 和 `git commit` 分开执行，提交前看 `git diff --staged`；不要 `git commit -a`。
- 用户明确要求推送时，先提交并推送子模块，再提交父仓库的 gitlink；父仓库不能记录远端不存在的 SHA。
- 不要用 `git add -f` 绕过 `.gitignore`。
- 旧仓库和旧 tag 不删除；插件迁移或归档时保留历史，旧安装 spec 仍然可用。

## 子模块的边界

- `git grep`、`git log -S` 在父仓库不会进入子模块；用
  `git submodule foreach 'git grep ...'`，或在对应子模块里执行。
- 父仓库的 `git status` 会显示 `modified: plugins/<name> (new commits)`，这是正常的
  gitlink 变化，不是插件文件被父仓库跟踪。
- `git clone` 不带 `--recurse-submodules` 只会得到空的 `plugins/<name>` 目录。
- 父仓库 pin 的是开发快照，索引 `source.commit` 是发布提交；两者可以不同。子模块在 tag
  之后又有文档提交时，父 pin 会比索引里的发布提交更新，这是预期行为。
