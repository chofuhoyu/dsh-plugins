# 交付流程（`/ship` 与 `/ship-noclean` 共用）

本文件只描述流程，授权来自用户在当次任务中的明确指令。以下步骤适用于 `/ship` 和 `/ship-noclean`。`/ship-noclean` 只执行交付；清理只属于 `/ship`。

交付以本地 `main` 为集成分支：任务 worktree 检出任务分支，功能、整合和版本提交都基于任务 worktree 生成；主检出只用于快进本地 `main`、做只读确认并从主检出推送。不要在主检出直接编辑文件或运行会改写工作树、受跟踪产物的检查、build。不要从任务 worktree 直接执行 `git push origin HEAD:main` 把任务分支推到远端 `main`。

提交历史保留 merge 过程，不 rebase 功能提交：在任务 worktree 用 `git merge main` 整合最新的 `main` 状态。`main` 只通过快进前进，所以它可能领先或落后于 `origin/main`；本地 `main` 领先是其他并行 ship 的在途状态，不是需要停止或清理的异常。

## 1. 确定授权范围

- 只交付当前任务涉及的仓库。先确认当前分支、工作区和本任务的改动；关联仓库只有在本任务确实改动了它、按生产部署规则需要更新它、或使用了它的任务 worktree 时才算在内，不要顺带发布所有关联项目。
- 生产镜像只为受本任务影响且确有生产部署的组件构建。生产部署只在本次任务更新了生产镜像，或改动了生产部署声明时执行。当前对应关系是：
  - `dsh-plugins`：通过索引发布插件；其中 `services/dsh-relay-server/` 有生产镜像 `ccr.ccs.tencentyun.com/ryohai/dsh-relay-server`，从已合入本仓库 `main` 的提交构建。
  - `chofuhoyu/server`：声明式部署仓库。GitHub `main` 的 `k3s/manifests/` 是权威部署声明；私有 Gitee 仓库 `rankrev/server` 只作为 `tencent` 的生产拉取镜像；`tencent` 上的 Flux 从 Gitee 调和到 K3s。中继镜像更新后，在 dsh-plugins 任务 worktree 运行 `node scripts/release-service.mjs dsh-relay-server --source <完整 main 提交> --server-repo <server 仓库主检出>`，由脚本在 server 仓库锁内生成服务 pin 的 `[release] Pin ...` 提交、推送 GitHub 并同步 Gitee；不要手工编辑服务镜像 pin。本任务若改了 server 的非镜像声明，仍按普通仓库流程合并、推送。K3s 迁移完成前，生产仍按该仓库 README 的 Compose 流程执行，本 skill 不自动部署。
- 只为实际改动且进入生产镜像的组件构建镜像；只有文档、测试或仓库说明改动时不重建镜像、不部署生产环境。无法判断是否受影响时停下询问。
- 用户若在调用 skill 时附加了“不部署”“只推送”等限制，以用户的明确限制为准。

## 2. 完成提交与检查

1. 查看每个相关仓库的 `git status` 和 diff。尚未提交的改动必须能明确判断属于当前任务；只暂存任务文件，查看 `git diff --staged` 后再提交。范围不明或混有无关改动时停下询问。
2. 提交主题使用 `[scope] English imperative sentence`，正文说明改了什么、为什么改。不要把 `git add` 与 `git commit` 合成一步，不要用 `git commit -a` 或 `git add -f`。
3. 运行受影响仓库和插件或服务自己的检查（从其 `package.json`、脚本或 README 确认适用命令）。检查、测试和 build 都在**任务 worktree**进行；如果检查会重写受跟踪的构建产物，确认这些产物要么属于当前改动并已提交，要么已恢复，不要把脏工作树带去交付。中继服务改动在 `services/dsh-relay-server` 运行 `npm test`、`npm run preview:check`，并验证 Docker 构建上下文只包含服务目录。检查失败就停下报告，不要为了让检查通过而删改无关功能或跳过检查。
4. 共享主检出只做快进、只读确认和推送。不要在主检出运行 build、生成产物、测试或其他可能改写工作树的命令；合并后的源码树与任务 worktree 中已测提交相同，不需要在主检出重新检查。
5. 最终交付前工作区必须干净，不得用提交、跳过 hook 或忽略文件的方式掩盖未完成工作。

## 3. 同步 main 并检查业务兼容性

对每个要交付的仓库执行：

1. 在任务 worktree `git fetch origin`，确认当前在任务分支上，记录当前提交和任务 worktree。同时查看本地 `main`：若它落后于 `origin/main`，可在主检出用 `git -C <主检出> merge --ff-only origin/main` 让它跟上；若它领先于 `origin/main`，保留这些在途提交，不要 reset、回退或清理；若两者已经分叉，停下报告。
2. 查看当前本地 `main` 自本任务分叉以来新增的所有提交和 diff，包括本地 `main` 上尚未推送的在途提交。除了 Git 的文本冲突，还要逐个判断双方业务逻辑能否共存：是否改变同一配置的语义或默认值、相互抵消、重复入口或互相破坏。Git 不报冲突不代表可以自动合并。
3. 能共存时，在任务 worktree 把当前本地 `main` 整合进任务分支（`git merge main`），同时保留双方功能和改动，保留 merge 提交，不 rebase。不能共存时停下，说明双方改动与冲突点并询问用户；不要擅自覆盖、回退、删除或禁用另一方的功能。
4. 解决文本冲突要逐处判断。不要整文件选择 ours/theirs，不要 reset、丢弃其他提交或强推。整合或解决冲突后在任务 worktree 重跑相关检查，并提交必要的整合结果。
5. 关联项目使用同名任务分支和它自己的 worktree；兼容性整合只在任务 worktree 里做。交付阶段的合入与推送在第 5 节于各仓库自己的主检出完成，不要改动其他任务的 worktree。
6. 在交付前若本地 `main` 又前进，回到第 2 步重新查看新增提交并整合；不要假设开始检查时的 `main` 仍是最新。

## 4. 由脚本生成插件版本

仅对本任务改动、且需要发布的 `dsh-plugins` 插件执行。插件版本号**不在功能分支里手工修改**：版本号、版本文件、`[release]` 提交和插件发布 tag 由 `scripts/release-plugin.mjs` 在交付时生成。脚本可一次接收一个或多个插件，并在同一个 release commit 中发布它们；它通过公共 Git 目录里的短锁串行取号，不需要 ship 级互斥锁。

1. 确认任务分支干净，已经包含当前本地 `main`，相关检查已经在任务 worktree 通过。任务分支如果已经手改了某个插件的版本，先把它恢复成 `main` 里的版本并在任务分支提交修正；否则脚本会拒绝发布。
2. 在任务 worktree 调用脚本。单插件发布：

   ```sh
   node scripts/release-plugin.mjs <插件目录名> --note "<一条变更说明>" [--note "..."]
   ```

   多插件一次发布：

   ```sh
   node scripts/release-plugin.mjs dsh-a dsh-b --part minor --notes-dir <说明目录>
   ```

   存在 `plugins/<name>/CHANGELOG.md` 时必须给出该插件的发布说明；单插件模式用 `--note` 或 `--notes-file`，没有 CHANGELOG 的插件可用 `--message` 写清本次发布内容。多插件模式必须用 `--notes-dir <dir>`，且 `<dir>/<插件目录名>.md` 对每个所列插件都存在且非空；多插件模式不接受 `--note`/`--notes-file`，`--message` 只作为可选正文开头。`--part` 应用于本次全部插件。默认只把版本号最后一段 `z` 加一；只有用户明确要求时才用 `--part minor` 升 `y`（并把 `z` 归零），`--part major` 同理。
3. 脚本在一个很短的跨 worktree 锁内完成：确认任务工作树干净、主检出在 `main`、主检出干净且没有未完成的 Git 操作、当前本地 `main` 是任务分支的祖先；从当前本地 `main` 读取每个插件版本；检查每个 `<package-name>@<version>` tag 在本地和 `origin` 都不存在；在已测任务提交之上生成一个独立的 release commit（只改本次所列插件的 `package.json`、存在时的 `package-lock.json` 和 `CHANGELOG.md`）。单插件主题固定为 `[release] Bump <name> to <version>`，多插件主题固定为 `[release] Bump <count> plugins`，多插件正文列出每个插件的旧/新版本和说明。随后把本地 `main` 快进到这个 release commit，再从主检出 `git push origin main`；`main` 推送成功后，为每个本次发布的插件在 release commit 上创建并推送 tag。tag 只在 `main` 推送成功后创建和推送；多插件 release 为每个插件各建一个 tag。它不改写功能提交，也不 rebase。
4. 如果脚本报告本地 `main` 不是任务分支祖先或快进失败：说明 `main` 又前进了。回到第 3 节，在任务 worktree 把最新 `main` 合并进任务分支、重跑检查，再调用脚本；脚本没有把失败的 release commit 挂到 `main`。如果脚本报告 release commit 已经在本地 `main`、但 push 失败：**不要再次取号或重复 bump**，先按脚本的提示处理远端分叉并推送这个已有的 release commit；该次没有创建或推送 tag，推送 release commit 后再创建并推送它的 tag。如果 `main` 已推送但 tag 创建或推送失败：**也不要再次取号或重复 bump**，按脚本列出的 tag 名和失败原因把缺少的 tag 补创建或补推到该 release commit，确认本次发布 tag 都在 `origin` 上之前不要生成索引。如果脚本报告 tag 已存在于本地或 `origin`：先查清该 tag 指向，不要删除已推送 tag、改写 tag 或绕过冲突并强行取号，停下报告。
5. 成功后，在任务 worktree 执行 `git merge --ff-only main` 取回 release commit 和本地 tag，使任务分支包含它；然后再继续索引刷新或后续交付步骤。不要用这一步制造新的 merge 提交。
6. 一次任务涉及多个插件时，把所有要发布的插件放在同一次脚本调用中，生成一个共同的 release commit；成功后把任务分支快进到 `main`，最后统一刷新一次索引。不要对已随先前 release commit 进入 `main` 但尚未取号的插件再次逐个调用脚本。不要给未改动的插件发版；只改根仓库文档、脚本或 skill 的任务不需要调用脚本，也不需要升插件版本。
7. 中继服务不适用上述插件取号规则；服务版本在服务自己的发布提交中维护，生产镜像仍以提交号标识，服务不创建发布 tag。

## 5. 在本地 main 快进任务分支，再推送 main

没有插件版本变化的提交（例如索引、根文档、脚本、service 改动），以及没有发布脚本的关联项目，由交付流程在任务 worktree 完成检查和整合后，在主检出快进本地 `main` 并推送。插件发布已经由第 4 节的脚本完成；之后的索引等提交仍按本节快进和推送。

1. 确认要交付的任务分支干净、包含当前本地 `main`（必要时在任务 worktree 执行 `git merge main` 或在冲突后提交整合结果），且相关检查已经在任务 worktree 的这个最终提交上通过。不要在共享主检出重跑 build 或检查。
2. 定位该仓库的主检出（`git worktree list` 中本地 `main` 所在路径）。确认主检出当前检出的就是本地 `main`，`git -C <主检出> status --porcelain` 为空，且没有进行中的 merge / rebase / cherry-pick。若主检出不在 `main` 或有未提交状态，停下报告；不要切分支、stash、reset 或覆盖它。
3. 在主检出 `git -C <主检出> fetch origin`。若本地 `main` 落后于 `origin/main`，用 `git -C <主检出> merge --ff-only origin/main` 让它跟上；若本地 `main` 超前于 `origin/main`，保留这些在途提交。确认要交付的任务分支包含当前本地 `main`（`git -C <主检出> merge-base --is-ancestor main <任务分支>`）；如果不包含，回到任务 worktree 按第 3 节把最新 `main`（包括本地在途提交和远端新提交）合并进任务分支、重做兼容性检查并重跑测试，再继续。
4. 在本地 `main` 上快进任务分支：

   ```sh
   git -C <主检出> merge --ff-only <任务分支>
   ```

   这是把任务分支真正合入本地 `main` 的步骤，必须快进完成，不得 force、reset、rebase 或强行合并。如果因为本地 `main` 被其他并行 ship 又推进了而不能快进，这不是异常：回到任务 worktree 把最新 `main` 合并进任务分支、在 worktree 重跑检查，再重试。只有主检出脏、状态无法解释或合并后有无法共存的冲突时才停下报告；不要覆盖本地 `main`。合并后确认主检出仍在 `main`、工作区干净，且本地 `main` 的 `HEAD` 指向任务分支上已经验证过的提交。
5. 主检出不做 build 或检查；它只确认 `HEAD` 就是任务 worktree 里已测的提交，工作区干净。
6. 从主检出推送本地 `main`：

   ```sh
   git -C <主检出> push origin main
   ```

   不要从任务 worktree 推送，不要使用 `git push origin HEAD:main`、`--force` 或其它强制更新。成功后确认本次交付的提交已经包含在 `origin/main`。其他并行 ship 可能继续推进本地 `main`，使它暂时领先于 `origin/main`；这是正常在途状态，不要 reset、回退或据此判定交付失败。交付完成后由 `/ship` 清理或由 `/ship-noclean` 保留任务 worktree 和分支。
7. 推送被拒绝（远端 `main` 又前进）时，不要硬推或 rebase：回到任务 worktree 重新 fetch，按第 3 节把最新 `main` 合入任务分支、检查业务兼容性、重跑测试；然后重新执行第 4–6 步，让本地 `main` 快进到更新后的任务分支再推送。如果被拒的是第 4 节脚本已经生成的 release commit 之后的索引提交，不要再次取版本号，只需重新生成索引；如果脚本在 push release commit 时就被拒，按第 4 节第 4 条的提示处理，不要重复 bump。不要对任何远端分支强制更新。
8. 对仍需推送的关联项目分别重复以上流程；没有任务改动的仓库不要推。

## 6. 刷新市场索引

只要本次交付改变了 `plugins/`、`plugins.txt` 或插件版本，就必须在代码和版本提交已经从本地 `main` 推送到 `origin/main`、并且本次发布的插件 tag 已经推送到 `origin` 后刷新索引。只修改 `services/dsh-relay-server/`、根文档或脚本时不要刷新索引；中继服务通过镜像发布并部署。索引同样在任务 worktree 的任务分支上提交，再按第 5 节合入本地 `main` 并从主检出推送。

1. 在干净的 `dsh-plugins` 任务 worktree 运行 `./scripts/check-repo.sh`。它失败就停下，不要绕过。该检查只忽略仅改 `index.json`/`icons/` 的未推送提交和只整合已推送 `main` 内容的 merge 提交；其他未推送提交（源码、版本、文档、脚本等）仍会让检查失败。因此合并最新 `main` 后可以重新运行检查和生成器；不要为了通过检查而重置或丢弃未推送源码。若检查仅因任务分支没有 upstream 而失败，可在本地 `main` 推送成功后把任务分支的 upstream 指向已推送的 `origin/main`（`git branch --set-upstream-to=origin/main`）再重跑；不要绕过检查。
2. 用实际的 DeepSeek Harness 源码检出设置 `DSH_REPO`，在任务 worktree 运行 `DSH_REPO=<源码检出> ./scripts/build-index.sh`。生成器读取远端默认分支和 tag，所以必须在第 5 节 `main` 推送和发布 tag 推送都成功之后运行。
3. 查看生成结果和 diff。只暂存生成器写出的 `index.json`，以及随它生成的 `icons/`（如有）；不要手工编辑索引内容，不要把缓存或未跟踪构建文件加入提交。
4. 在任务 worktree 把索引单独提交到任务分支，例如主题 `[index] Refresh the market index`，正文说明刷新原因；检查暂存 diff 后再按第 5 节把包含索引提交的任务分支快进本地 `main`，在本地 `main` 上做只读确认并从主检出 `git -C <主检出> push origin main`。如果这一期间 `main` 又包含新的版本或索引提交，先整合并在任务 worktree 重新生成索引再推送，不要推过期的生成物。重新生成后若 `index.json` 没有变化，不要创建空提交，直接按第 5 节推送已整合最新 `main` 的任务分支。
5. 生成失败时不要提交不完整的索引。索引推送被拒绝时不要硬推：在任务 worktree 重新 fetch 并把最新 `main` 合并进任务分支，重新运行检查与生成器，提交更新后的索引后再按第 5 节重试。检查会忽略本次索引刷新留下的未推送 `[index]` 和只整合已推送 `main` 内容的 merge，因此这条恢复路径可用；不要用推送旧索引、绕过检查或 reset 未推送源码来绕过。如果另一路 ship 已经推送了包含本次发布版本的索引，重新生成后可能没有 diff；此时不要创建空提交，直接按第 5 节推送包含最新 `main` 的任务分支。如果索引没有成功刷新，交付尚未完成。

如果索引没有成功刷新，交付尚未完成：报告已经完成的 Git 推送和未完成部分，不得进入清理。

## 7. 构建并推送生产镜像

仅在第 5 节相应仓库的任务分支已经合入本地 `main` 并推送到 `origin/main` 后执行，且只针对受影响的组件。镜像必须来自已合入 `main` 并推送到 `origin/main` 的提交；不得从任务分支上未合并的代码、脏工作区或随手修改的构建上下文构建。

当前 relay 的流程：

1. 确认 `services/dsh-relay-server/` 的改动已经随 `dsh-plugins` 任务分支合入本地 `main` 并推送到 `origin/main`，镜像要构建的提交在 `origin/main` 的历史中，且相关检出干净。只有服务的运行时源码、生产依赖或 Dockerfile 改变时才执行；仅改文档、测试、预览或脚本时跳过本节。
2. 使用 `services/dsh-relay-server/README.md` 约定的镜像名和不可变提交标签（当前为 `-amd64` 后缀的短提交号，对应 `ccr.ccs.tencentyun.com/ryohai/dsh-relay-server:<短提交号>-amd64`），以 `services/dsh-relay-server/` 为构建上下文、在该目录的 Dockerfile 构建 `linux/amd64` 镜像。构建前确认同名标签不会覆盖不同提交的镜像；无法确认时停下询问。不要用仓库根目录作为构建上下文。
3. 本机是 Windows 或 WSL 时使用 `docker`，macOS 使用 `container` CLI，按该 CLI 的方式构建并推送同一镜像引用。不要因为本机 CLI 不同而修改服务器侧命令或凭据配置。若缺少本地 registry 登录，请用户自行登录；不要读取、打印或提交凭据、`.env` 或其它机密。
4. 只有 `push` 成功才算完成。记录实际推送的镜像名、不可变标签、可获得的 digest，以及构建所用的**完整 dsh-plugins main 提交**；第 8 节的服务发布脚本要用这个提交校验候选镜像来源。失败时停下并报告，不要清理 worktree。

镜像推送成功后，如果本次任务需要更新生产环境，继续执行第 8 节；否则直接进入第 9 节。不要删除、回滚或重打已有镜像标签。

## 8. 部署生产环境

只在本次任务需要更新生产环境时执行：第 7 节推送了新的中继镜像，或本任务改动了 `chofuhoyu/server` 的声明。部署使用的镜像和声明必须已经合入并推送到各自仓库的 `origin/main`。

### 8.1 先确认 K3s/Flux 迁移已经完成

本节的自动部署只适用于已经按 `chofuhoyu/server` 的 `doc/migrate-to-k3s.md` 完成迁移的 `tencent`。在修改生产声明或同步 Gitee 之前执行：

```bash
ssh tencent 'systemctl is-active --quiet k3s && kubectl -n flux-system get kustomization server >/dev/null'
```

命令失败时停止并报告：K3s/Flux 迁移尚未完成，不要运行旧的 `deploy.zsh`/`deploy.ps1`，也不要手工改服务器上的声明；按部署仓库的迁移文档处理。迁移完成前，生产仍以 Compose 声明为准，本 skill 不负责自动部署。

### 8.2 服务镜像发布：使用 `scripts/release-service.mjs`

1. 第 7 节推送了新镜像后，记录构建所用的完整 dsh-plugins main 提交，作为下面的 `--source`；不能用短标签或旧提交。
2. 如果本任务还修改了 `chofuhoyu/server` 的非镜像声明（K3s 配置、其他文件等），先用与当前任务相同的分支名创建或使用该仓库的任务 worktree，按第 3–5 节的普通仓库流程把这些声明合入本地 `main` 并推送到 GitHub `origin/main`。不要改服务的 `image` 行；`release-service.mjs` 会生成服务 pin。若同时有服务镜像发布，不要手工同步 Gitee，脚本会在同一个 server main 上完成同步。
3. 在干净的 dsh-plugins 任务 worktree 运行：

   ```bash
   node scripts/release-service.mjs dsh-relay-server \
     --source <第 7 节记录的完整提交> \
     --server-repo <server 仓库主检出>
   ```

   脚本在 `chofuhoyu/server` 仓库公共目录的 `release-service.lock` 锁内执行：

   - 校验 `--source` 就是当前 GitHub `origin/main`，且任务分支的提交已经进入 `origin/main`；否则拒绝，避免把旧镜像或缺提交的镜像 pin 到生产。
   - 校验 server `main` 与 GitHub `origin/main` 同步（落后时只快进；dirty 或领先时停止）。
   - 校验当前 server pin 的源提交是候选源提交的祖先，并校验 `services/dsh-relay-server` 自当前 pin 以来有变化；拒绝降级和没有服务变化的重复发布。
   - 在 server `main` 生成 `[release] Pin dsh-relay-server to <短提交号>` 提交，记录完整 source、服务版本和镜像标签；不编辑 server 任务 worktree。
   - 推送 server `main` 到 GitHub，再只通过 SSH 把同一个提交同步到 Gitee `rankrev/server` 并校验 SHA；不 force push，不使用 HTTP 认证。

   脚本输出 server release commit 和 GitHub/Gitee 校验结果。确认 Gitee 与 GitHub 的 SHA 都等于该提交。
4. 如果脚本报告候选源提交不是当前 `origin/main`（main 在构建后前进），回到任务 worktree 把最新 `main` 合并进任务分支、重跑检查、推送 GitHub，并重新构建/推送镜像，然后重新运行脚本；不要用旧镜像继续。若脚本因 server main 不干净、落后/领先或 Gitee 拒绝而失败，停下并报告，不要手工改 pin，也不要 force push。
5. 服务发布只走这个脚本；不要手工编辑 `k3s/manifests/apps/dsh-relay-server/deployment.yaml` 的 `image` 行。脚本成功后继续 8.4。

### 8.3 没有新的服务镜像时：同步 server 声明

如果本任务只修改了 `chofuhoyu/server` 的声明而没有新的中继镜像，先用同名任务 worktree 按普通仓库流程提交、合入本地 `main` 并推送到 GitHub `origin/main`，再在 server 主检出执行：

```bash
git -C <server 主检出> fetch --quiet origin main
sha="$(git -C <server 主检出> rev-parse FETCH_HEAD)"
git -C <server 主检出> push git@gitee.com:rankrev/server.git "$sha:refs/heads/main"
remote="$(git -C <server 主检出> ls-remote git@gitee.com:rankrev/server.git refs/heads/main | awk 'NR == 1 {print $1}')"
test "$remote" = "$sha"
```

- 只通过 SSH 推送 `main`，不使用 `--force`，不使用 HTTP 认证。
- `rankrev/server` 是私有、仅生产用的 Gitee 镜像，不是权威源或备份；本地不得用它 `fetch`/`pull`，也不得把它的内容当作发布依据。
- 如果 push 被拒绝或 `remote` 与 `sha` 不一致，停下并报告；Gitee 的 `main` 可能不是 GitHub `main` 的后代。不要 force push。
- 如果本任务同时有服务镜像发布，已在 8.2 通过脚本完成同步，不要再执行本节。

### 8.4 触发并等待 Flux 调和

```bash
ssh tencent 'flux reconcile source git server'
ssh tencent 'flux reconcile kustomization server --with-source'
ssh tencent 'kubectl -n flux-system get kustomization server'
ssh tencent 'kubectl -n apps rollout status deployment/dsh-relay-server --timeout=300s'
```

确认 `GitRepository/server` 读取的提交和 `Kustomization/server` 的 `lastAppliedRevision` 都是本次 server `main` 的提交（8.2 脚本输出的 release commit，或 8.3 中同步的 `sha`），且 `Kustomization` 为 Ready。Flux 每个调和周期也会自动检查 Gitee；这里显式触发是为了立即验证。

### 8.5 验证服务

```bash
ssh tencent 'kubectl -n apps get deployment dsh-relay-server -o jsonpath="{.spec.template.spec.containers[0].image}"'
curl -fsS https://dsh.ryohai.fun/healthz
```

确认运行的镜像标签是本次固定的提交号，并检查 `kubectl -n apps get pods`、日志和公开健康检查；如果本次也改了博客，再验证 `https://www.ryohai.fun/`。部署或验证失败时停下并报告已完成和未完成的步骤，不要清理 worktree。

### 8.6 不要做

- 不要在 `tencent` 上手工修改 Deployment、Service 或 Ingress 来替代部署仓库提交；Flux 会覆盖它们。
- 不要手工编辑 server 仓库的 `k3s/manifests/apps/dsh-relay-server/deployment.yaml` 镜像 pin；日常服务镜像发布只通过 `scripts/release-service.mjs`，紧急回退按部署仓库迁移文档的显式 `git revert` 流程执行。
- 不要用 `scp` 上传部署仓库，不要运行旧的 `deploy.zsh`/`deploy.ps1`。
- 不要把 Gitee 当作日常 Git 远端、备份或权威历史；只在本节的生产同步中使用它，且只同步 `main`。

## 9. 完成与汇报

只有所有适用步骤都成功，交付才算完成：

- 每个相关仓库的任务分支已经包含在本地 `main` 中，且代码和版本提交已从本地 `main` 推送到对应仓库的 `origin/main`；主检出在 `main` 且工作区干净；若其他并行 ship 正在途，允许本地 `main` 暂时领先于 `origin/main`，但本次任务的提交必须已包含在两者中；插件版本提交由第 4 节脚本生成并快进进入 `main`，功能提交未被改写；
- 本次发布的插件 `<package-name>@<version>` tag 已创建并推送到 `origin`，且指向对应的 release commit；
- `dsh-plugins` 的索引已刷新，索引提交已随任务分支合入本地 `main` 并推送到 `origin/main`（仅当本次改变了 `plugins/`、`plugins.txt` 或插件版本时需要）；
- 受影响组件的生产镜像已成功推送（如果有）；
- 需要部署时，受影响服务的 server pin 已由 `scripts/release-service.mjs` 生成并推送到 GitHub `origin/main`（或纯 server 声明变更已按普通仓库流程推送），同一 commit 已同步到 Gitee 生产镜像并验证 SHA，Flux 已从 Gitee 调和成功，受影响服务的运行镜像与健康检查验证通过；
- 工作区干净，没有未完成或未合并的任务改动。

完成后，`/ship-noclean` 停下并报告。`/ship` 只有在上述条件全部满足后，才继续按 `.agents/skills/ship/references/cleanup.md` 清理。

汇报至少包含：涉及的仓库与提交、任务分支合入本地 `main` 的结果（主检出路径、合入提交、本地 `main` 与 `origin/main` 是否一致）、推送结果、发布或被改动的插件与服务版本、插件 tag、索引提交（如有）、镜像引用与 digest（如有）、服务 pin 的 dsh-plugins 源提交、server release commit、Gitee 生产镜像的 SHA、Flux 应用的 revision、实际部署的镜像标签与验证结果、清理结果（或 `/ship-noclean` 保留的 worktree 与分支），以及任何未完成或被阻塞的事项。不要声称做过未实际成功的操作。

如果自动审查器或审批拒绝工具调用，停下并报告原因；不要换工具、改编码或拆分命令来绕开同一拒绝。授权表述不清时，请用户在当前任务中重新明确动作、目标与范围。
