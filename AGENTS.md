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

## 日常开发一个插件

以下为默认流程。用户明确说正在「多线程」「并行开发」或有多个会话同时开发时，改用下一节的 worktree 规则。

```sh
cd plugins/dsh-bark
git switch main

# 修改代码，运行该插件自己的检查
node scripts/check-client.mjs
node scripts/smoke.mjs

git add <改动的文件>
git diff --staged
git commit -m "[fix] ..."
git push origin main
```

然后回到父仓库，让索引跟上子模块的新提交：

```sh
cd ../..
./scripts/check-submodules.sh
DSH_REPO=/path/to/deepseek-harness ./scripts/build-index.sh

git add plugins/dsh-bark index.json
git diff --staged
git commit -m "[meta] Refresh the dsh-bark pin and the index"
git push
```

父仓库的提交只记录子模块的 gitlink 和生成的索引。插件代码始终在子模块仓库里提交。

## 多线程开发（worktree 模式）

每个功能在它涉及的每个独立仓库中各建一个 linked worktree。不要给 `dsh-plugins` 这个 superproject 建 worktree：Git 对 superproject 的 multiple checkout 与 submodule 的支持不完整。

Worktree 放在与本仓库同级的 `Code/` 目录下，目录名为 `<插件仓库目录名>-<feature>`，例如 `dsh-bark-blocker-focus`、`dsh-auto-review-feedback-approval-card-layout`、`dsh-bark-reminder-relay-blocker-focus`。`<feature>` 用小写 kebab-case；同一需求跨仓库时使用相同的 feature 名。分支名沿用仓库习惯（如 `feat/<feature>`），同一分支只能出现在一个 worktree。

从远端最新的 `main` 创建：

```sh
git -C ~/Code/dsh-plugins/plugins/dsh-bark fetch origin
git -C ~/Code/dsh-plugins/plugins/dsh-bark worktree add \
  ~/Code/dsh-bark-<feature> -b feat/<feature> origin/main
```

relay 等独立仓库在对应仓库执行同样的操作。创建后必须检查 `rev-parse --is-inside-work-tree` 为 `true`，且 `rev-parse --show-toplevel` 等于新 worktree 目录；不对就停止，不写任何文件。Submodule 的 gitdir 在 superproject 的 `.git/modules/` 下，配置变化可能让顶层路径解析错误。不要启用 `extensions.worktreeConfig`。`git worktree list` 对 submodule 主 worktree 的路径显示可能不准确，路径校验以 `rev-parse --show-toplevel` 为准。

只在新建的 worktree 里工作。不要在 `plugins/<name>` 的共享 checkout 切换分支、pull、merge 或编辑；不要动其他会话的 worktree 及其分支。`node_modules` 等未跟踪依赖不会随 worktree 共享，在 worktree 里按项目所需重新安装。

完成后在该 worktree 内先同步最新 `main` 并解决冲突：

```sh
git fetch origin
git merge origin/main
```

冲突要逐处判断，同时保留 `origin/main` 上其他会话已合并的功能和本功能的改动；不要整文件选择 ours/theirs，不要 reset 或丢弃别人的提交。解决后重跑相关检查并提交。

**每完成一个功能并合并进 main，就发布一个新版本。** 在解决完冲突后的树上读取最新 `package.json` 的 `x.y.z`：默认只把 `z` 加一；只有用户明确要求时才升 `y`（并把 `z` 归零），`x` 同理。版本号以先成功推送 `main` 的会话为准，后来者要重新读取 main 上的版本，再取下一个 `z`。按「发布一个插件」更新版本和 CHANGELOG、提交 `[release] Bump ...`、创建附注 tag，然后把 main 和 tag 一起原子推送：

```sh
git push --atomic origin HEAD:main v<x.y.z>
```

`push` 被拒绝（non-fast-forward 或版本/tag 已被抢先）说明 main 又前进了：重新 `fetch`、`merge origin/main`、跑检查，按最新 main 的版本重新取号并重做本地的发布提交和 tag，再推。还没成功推送的本地 tag 可以删除重打；已推送的 tag 永不移动。不要对 main force push，也不要 rebase 已推送的分支。

发布成功后，把该插件的 gitlink 和重新生成的 `index.json` 更新到父仓库 `main`：先在插件的主 checkout 运行 `git fetch origin` 和 `git merge --ff-only origin/main` 同步 main，再运行 `./scripts/check-submodules.sh` 和 `DSH_REPO=/path/to/deepseek-harness ./scripts/build-index.sh`，把该插件的 gitlink 和 `index.json` 放进父仓库 `[meta]` 提交并推送。父仓库推送被拒绝就 fetch、合并最新 `origin/main`、重新生成索引再推；如果插件的 main 已经前进，gitlink 跟随它最新的 main，不能回退。

只有 worktree 干净且已确认合并、发布并更新父仓库后才删除：先 `git worktree remove <worktree 路径>`（不加 `--force`），再 `git branch -d <branch>`。跨仓库的功能要把各仓库都发布成功并更新父仓库后再清理；未合并或未提交的 worktree 不删。

## 发布一个插件

每完成一个功能并合并到 main 就发一版。版本号默认只把最后一位 `z` 加一；只有用户明确要求时才升 `y`（并把 `z` 归零），`x` 同理。

1. 在子模块里修改 `package.json` 的 `version`；有 CHANGELOG 的仓库同步更新。
2. 提交版本变更，主题用 `[release] Bump <name> to <version>`。
3. 在该提交上创建附注 tag `v<version>`，并推送分支和 tag：

   ```sh
   git tag -a v0.1.6 -m v0.1.6
   git push origin main v0.1.6
   ```

4. 确认 tag 指向声明该版本的提交，且 `package.json` 的版本与 tag 一致。
5. 回到父仓库，运行 `./scripts/check-submodules.sh`，再运行 `./scripts/build-index.sh`。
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
- 先提交并推送子模块，再提交父仓库的 gitlink；父仓库不能记录远端不存在的 SHA。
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
