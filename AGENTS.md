# AGENTS.md — dsh-plugins

本仓库（下称 monorepo）同时是 DSH 插件市场的索引仓库和插件源码仓库。
参与开发的插件直接放在 `plugins/<name>`，市场索引、脚本和仓库规则都在根目录。
只从 npm registry 安装的市场条目没有源码目录。

## 目录与职责

| 路径 | 作用 |
|---|---|
| `index.json` | 插件市场索引，由脚本生成，不手工编辑。 |
| `plugins.txt` | 索引的源列表，每行一个 npm 包名或 HTTPS URL；Git 源只列本仓库 URL 一次。 |
| `scripts/build-index.sh` | 用 DSH 的参考生成器重新生成 `index.json`。 |
| `scripts/check-repo.sh` | 生成索引前的检查：Git 状态、`plugins.txt`、插件包清单和仓库结构。 |
| `plugins/<name>/` | 插件源码、测试、README 和 locale 等；每个目录是一个独立 npm 包。 |

索引安装的是每个插件包，不是本 monorepo。Git 源的 `source.url` 指向本仓库的 HTTPS URL，
`source.path` 是 `plugins/<name>`；npm 源的 `source.type` 为 `npm`。

## 关联项目

当前仓库的关联项目：

| 关联项目 | 关系 | 仓库 |
|---|---|---|
| `dsh-bark-relay` | `dsh-bark` 的配套后端，有生产环境 | <https://github.com/chofuhoyu/dsh-bark-relay> |
| `chofuhoyu/server` | `dsh-bark-relay` 的部署仓库 | <https://github.com/chofuhoyu/server> |

关联项目是独立仓库，不在本仓库中。本文其他位置提到关联项目时，以本表为准。

## 准备开发环境

```sh
git clone git@github.com:chofuhoyu/dsh-plugins.git
cd dsh-plugins
./scripts/check-repo.sh
```

插件源码随仓库一起检出。已有的 clone 直接更新即可。

## 术语约定

- **合并**：把当前任务的改动合入相关仓库的 `main` 分支。本仓库和关联项目仓库都适用。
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

在 `plugins/<name>` 直接修改代码和测试，运行该插件自己的检查，然后在本仓库根目录提交：

```sh
# 以 plugins/dsh-bark 为例
node plugins/dsh-bark/scripts/check-client.mjs
node plugins/dsh-bark/scripts/smoke.mjs

git add plugins/dsh-bark/<改动的文件>
git diff --staged
git commit -m "[fix] ..."
```

提交后停下；只有用户明确要求推送时才继续。用户明确要求推送时，先推送包含插件代码的 `main`，再生成并提交索引：

```sh
git push
./scripts/check-repo.sh
DSH_REPO=/path/to/deepseek-harness ./scripts/build-index.sh
git add index.json
git commit -m "[index] Refresh the market index"
git push
```

生成器读取远端默认分支，所以必须先推送 `main`，再运行检查脚本和生成器。`index.json` 只由生成器写入；生成失败时不要提交不完整的索引。

## 并行开发（DSH worktree 模式）

并行开发时，一个任务使用一个独立会话和它自己的 worktree。通过 DSH 的“新建工作树”从 `dsh-plugins` 工作区创建；DSH 默认把仓库 worktree 放在 `.agents/worktrees/<name>`，并为它新建一个分支。一个并行任务必须有自己独立的 worktree；fork 会话默认继承父会话的工作目录，不能当作独立任务的开头。不要在 `plugins/<name>` 里再建 linked worktree。

worktree 的创建与退出都是需要向用户汇报的重要事项。无论 worktree 是用户已经通过 DSH 的“新建工作树”功能创建，还是用户要求你在当前会话中创建，创建、进入、退出或清理时都要向用户说明仓库、worktree 路径、分支，以及是否还有未提交或未合并的改动。

进入 worktree 后，`plugins/<name>` 就是当前分支里的普通目录。同一需求涉及多个插件时，都在当前 worktree 分支里修改和提交，不需要为插件另建分支。

只在当前 worktree 的分支里修改插件代码和测试；不要切换、拉取或编辑主检出的 `plugins/<name>`，也不要动其他会话的 worktree 及其分支。`node_modules`、未跟踪文件和构建缓存不会在 worktree 之间共享，按项目所需重新安装。

修改并运行插件自己的检查后，在当前分支提交：

```sh
git add plugins/dsh-bark/<改动的文件>
git diff --staged
git commit -m "[fix] ..."
```

完成后，在当前分支同步最新 `main` 并解决冲突：

```sh
git fetch origin
git merge origin/main
```

冲突要逐处判断，同时保留 `origin/main` 上其他会话已合并的功能和本功能的改动；不要整文件选择 ours/theirs，不要 reset 或丢弃别人的提交。这里不只是解决 Git 标记的文本冲突：按「术语约定」，还要检查本功能与 `origin/main` 上新增功能在业务逻辑上能否共存，不能共存时先询问用户。解决后重跑相关检查并提交。

**用户明确要求合并推送时，每完成一个功能并合并进 `main`，就发布一个新版本。** 在当前分支按「发布一个插件」为改动的插件更新版本和 `CHANGELOG.md`、提交 `[release]` 版本变更，然后把当前分支合入 `main` 并推送。推送 `main` 后按「发布一个插件」运行检查脚本和生成器，提交并推送索引。`main` 又前进时，重新同步并按最新 `main` 的版本取号；不要对 `main` force push，也不要 rebase 已推送的分支。

只有确认当前分支已按用户的明确要求合并并推送到 `main`、索引已更新并推送，且 worktree 内没有未提交改动后，才清理这个 worktree。手动清理时在主检出执行 `git worktree remove <worktree 路径>`，再运行 `git branch -d <分支>`；有未提交工作时不要使用 `--force`。该任务已推送到 `origin` 的分支也要按术语约定删除。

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

## 生产环境

有生产环境的关联项目（见「关联项目」一节），生产部署只能使用已经合并进对应仓库 `main` 的提交。开发按当时适用的流程进行；改动还在任务分支上时，只有用户明确要求合并，才按项目流程合并进 `main`；部署配置的改动也只有在用户明确要求合并后，才合并进部署仓库的 `main`。

用户明确要求“合并+推送”一个带关联项目的任务时，这次推送同时包含把相关 git 提交推送到远程，以及从已合并进 `main` 的提交构建生产镜像并推送到生产环境。合并到 `main` 后即自动获得这次镜像推送的授权，不需要再单独要求部署；镜像必须来自 `main` 上已经合并的提交。

构建生产镜像时按本机系统选择容器 CLI：Windows 或 WSL 使用 `docker`，macOS 使用 `container` CLI。两种工具只负责在本机构建并推送镜像；服务器上的运行和部署仍使用 Docker Compose，不因本机使用 `container` 而改变服务器侧命令或凭据配置。

还在任务分支（尚未合并进 `main`）上的功能，即使测试已经通过，也不得提前构建并推送到生产环境，不能让生产环境运行未合并的代码。只有用户明确要求时才可以跳过合并；这时先向用户说明当前分支、尚未合并的状态以及会影响的生产环境，并只做用户指定范围内的推送。

## 发布一个插件

用户明确要求发布时，每完成一个功能并合并到 `main` 就发一版。版本号默认只把最后一位 `z` 加一；只有用户明确要求时才升 `y`（并把 `z` 归零），`x` 同理。

1. 在 `plugins/<name>/package.json` 修改 `version`；有 `CHANGELOG.md` 的插件同步更新。
2. 提交版本变更，主题用 `[release] Bump <name> to <version>`。
3. 推送 `main`。
4. 运行 `./scripts/check-repo.sh` 和 `DSH_REPO=/path/to/deepseek-harness ./scripts/build-index.sh`。
5. 把重新生成的 `index.json` 单独提交，例如 `[index] Refresh the market index`，然后推送 `main`。

本仓库不创建发布 tag；索引按默认分支的当前版本枚举。生成器读远端默认分支，所以推送版本提交之后再生成索引。`index.json` 的 `source.commit` 通常指向这次的版本提交，而不是紧接着的索引提交；不要手工修改它。

同一个会话里发布多个插件时，分别提交每个插件的 `[release]` 版本变更，推送 `main` 后统一生成一次索引，把 `index.json` 提交并推送。

版本提交推送被拒绝（`main` 又前进了）时，重新 fetch、合并最新 `origin/main`，读取最新版本重新取号，重新提交版本变更；索引提交推送被拒绝时，重新 fetch、合并并重新生成索引再提交。不要对 `main` force push，也不要 rebase 已推送的分支。

## 新增一个插件

参与本仓库开发的插件直接放在 `plugins/<name>`，作为本仓库的普通目录维护，不新建独立仓库。

1. 创建 `plugins/<name>/`，放 `package.json`、`cordis.patch.yml`、README、图标、locale 和测试。`package.json` 必须声明 `dsh.bundle.patch`，有 `name`、`version`，不设 `"private": true`，并带指向本仓库的 `repository` 和 `directory`。
2. 在根仓库提交这些文件；生成器会自动在 `plugins/*` 中发现这个 bundle 包，不需要修改 `plugins.txt` 来添加单个插件仓库。
3. 发布时按「发布一个插件」更新版本并生成索引。

### 仅从 npm 安装的插件

只从 npm registry 安装、不参与本仓库源码开发的插件，直接在 `plugins.txt` 追加 npm 包名并重新生成 `index.json`，不需要 `plugins/<name>` 目录。包必须已发布、不是 private 或 deprecated，并在 `package.json` 声明 `dsh.bundle.patch`。

生成器默认读取 `https://registry.npmjs.org/`；其他 registry 需要用 `--registry <url>` 指定。当前 `scripts/build-index.sh` 使用默认 registry，要长期维护其他 registry 的包，需要先让脚本透传该参数。

## 脚本

### `scripts/check-repo.sh`

在生成索引前运行。它会先 fetch `origin`，然后检查：

- `.gitmodules` 不存在，仓库中没有 Git 子模块条目；
- 插件目录里没有自己的 `.git`；
- 当前在分支上，配置了 upstream，且没有未推送的提交；
- 工作区没有未提交的改动；
- `plugins.txt` 恰好包含本仓库的 HTTPS URL 一次，没有其他 Git 仓库 URL；
- 所有 `plugins/*/package.json` 都有唯一的包名和非空版本，不是 private，并声明了 `dsh.bundle.patch`。

任何一项失败都会以非零状态退出。不要绕过它去生成索引。

### `scripts/build-index.sh`

```sh
DSH_REPO=/path/to/deepseek-harness ./scripts/build-index.sh
```

`DSH_REPO` 指向 DeepSeek Harness 源码 checkout，生成器不在 npm 包里。脚本读取 `plugins.txt`，写入 `index.json`。`index.json` 是生成物，不手工编辑；提交前看一遍 diff。

生成器读的是远端默认分支和 tag，所以必须先把包含插件代码的 `main` 推送到远端，再生成索引。本仓库不创建发布 tag；生成器把默认分支 HEAD 当作每个包的当前发布提交，任何一次推送后重新生成索引，未改动的插件也会把 `source.commit` 和 `publishTimestamp` 更新到该 HEAD。

## 提交规则

- 提交信息主题行：`[scope] English imperative sentence`，正文说明改了什么、为什么改。
- 常用 scope：`[meta]` 仓库布局与插件元数据，`[index]` 只改索引，`[docs]` 文档，`[scripts]` 工具脚本；插件代码沿用 `[fix]`、`[feat]`、`[docs]` 等插件习惯，发布提交用 `[release] Bump <name> to <version>`。
- `git add` 和 `git commit` 分开执行，提交前看 `git diff --staged`；不要 `git commit -a`。
- 用户明确要求推送时，先推送包含插件代码和版本变更的 `main`，再生成并提交索引；不要手工编辑 `index.json`。
- 不要用 `git add -f` 绕过 `.gitignore`。
- 旧插件仓库和旧 tag 保留作历史归档，不删除；新版本只在本仓库发布。

## 插件的边界

- `plugins/<name>` 是独立 npm 包，保留自己的 `package.json`、`package-lock.json` 和 npm 开发方式；不引入 npm/pnpm workspace，也不把锁文件迁到 workspace。
- 插件目录随本仓库一起跟踪，`node_modules`、构建缓存和其他被忽略文件不提交。
- 市场按 `source.url` 加 `source.path` 安装每个插件；根仓库本身不是安装对象。
- 插件可以脱离本仓库单独从目录安装；不要引入 `workspace:` 运行时依赖。
