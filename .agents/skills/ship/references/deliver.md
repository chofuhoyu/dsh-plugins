# 交付流程（`/ship` 与 `/ship-noclean` 共用）

本文件只描述流程，授权来自用户在当次任务中的明确指令。以下步骤适用于 `/ship` 和 `/ship-noclean`。`/ship-noclean` 只执行交付；清理只属于 `/ship`。

交付以本地 `main` 为集成分支：任务 worktree 只是检出任务分支，所有新提交都在任务分支上完成；主检出只用于把任务分支合入本地 `main`、运行合并后的检查并从主检出推送。不要在主检出直接编辑或提交文件，也不要从任务 worktree 直接执行 `git push origin HEAD:main` 把任务分支推到远端 `main`。

## 1. 确定授权范围

- 只交付当前任务涉及的仓库。先确认当前分支、工作区和本任务的改动；关联仓库只有在本任务确实改动了它、按生产部署规则需要更新它、或使用了它的任务 worktree 时才算在内，不要顺带发布所有关联项目。
- 生产镜像只为受本任务影响且确有生产部署的组件构建。生产部署只在本次任务更新了生产镜像，或改动了生产部署声明时执行。当前对应关系是：
  - `dsh-plugins`：通过索引发布插件；其中 `services/dsh-relay-server/` 有生产镜像 `ccr.ccs.tencentyun.com/ryohai/dsh-relay-server`，从已合入本仓库 `main` 的提交构建。
  - `chofuhoyu/server`：声明式部署仓库，把 Compose 声明和固定镜像标签应用到 `tencent`。中继镜像更新后，在该仓库把 `stacks/dsh-relay-server/compose.yaml` 的镜像标签固定到新的中继提交、合入并推送其 `main`，再执行部署；本任务若改了它，同样按普通仓库合并、推送并部署。
- 只为实际改动且进入生产镜像的组件构建镜像；只有文档、测试或仓库说明改动时不重建镜像、不部署生产环境。无法判断是否受影响时停下询问。
- 用户若在调用 skill 时附加了“不部署”“只推送”等限制，以用户的明确限制为准。

## 2. 完成提交与检查

1. 查看每个相关仓库的 `git status` 和 diff。尚未提交的改动必须能明确判断属于当前任务；只暂存任务文件，查看 `git diff --staged` 后再提交。范围不明或混有无关改动时停下询问。
2. 提交主题使用 `[scope] English imperative sentence`，正文说明改了什么、为什么改。不要把 `git add` 与 `git commit` 合成一步，不要用 `git commit -a` 或 `git add -f`。
3. 运行受影响仓库和插件或服务自己的检查（从其 `package.json`、脚本或 README 确认适用命令）。中继服务改动在 `services/dsh-relay-server` 运行 `npm test`、`npm run preview:check`，并验证 Docker 构建上下文只包含服务目录。检查失败就停下报告，不要为了让检查通过而删改无关功能或跳过检查。
4. 最终交付前工作区必须干净，不得用提交、跳过 hook 或忽略文件的方式掩盖未完成工作。

## 3. 同步 main 并检查业务兼容性

对每个要交付的仓库执行：

1. `git fetch origin`，确认当前在任务分支上，记录当前提交和任务 worktree。
2. 查看 `origin/main` 自本任务分叉以来新增的提交和 diff。除了 Git 的文本冲突，还要逐个判断双方业务逻辑能否共存：是否改变同一配置的语义或默认值、相互抵消、重复入口或互相破坏。Git 不报冲突不代表可以自动合并。
3. 能共存时，把 `origin/main` 整合进当前任务分支（如 `git merge origin/main`），同时保留双方功能和改动。不能共存时停下，说明双方改动与冲突点并询问用户；不要擅自覆盖、回退、删除或禁用另一方的功能。
4. 解决文本冲突要逐处判断。不要整文件选择 ours/theirs，不要 reset、丢弃其他提交或强推。整合或解决冲突后重跑相关检查，并提交必要的整合结果。
5. 关联项目使用同名任务分支和它自己的 worktree；兼容性整合只在任务 worktree 里做。交付阶段的合入与推送在第 5 节于各仓库自己的主检出完成，不要改动其他任务的 worktree。

## 4. 准备插件版本

仅对本任务改动、且需要发布的 `dsh-plugins` 插件执行。从已经同步到的**最新 `main` 版本**取号，不看任务开始时的旧版本。

- 默认只把版本号最后一段 `z` 加一。只有用户明确要求时才升 `y`（并把 `z` 归零）；`x` 同理。
- 修改 `plugins/<name>/package.json` 的 `version`；存在 `plugins/<name>/CHANGELOG.md` 时同步增加对应版本条目。日期使用实际日期，风格与现有条目一致。
- 每个插件单独提交版本变更，主题固定为 `[release] Bump <name> to <version>`，正文说明版本变化。
- 不要为仅更新根仓库文档、脚本或 skill 的任务升插件版本。
- 中继服务不适用上述插件取号规则；服务版本在服务自己的发布提交中维护，生产镜像仍以提交号标识。
- 若 `origin/main` 又有前进，重新同步并读取最新版本重新取号；不要重复给已经按最新 main 发过版的插件再升一版。

## 5. 在本地 main 合入任务分支，再推送 main

对每个要交付的仓库，在主检出完成本地合并和推送；任务 worktree 只用于在任务分支上开发、整合与提交。

1. 确认任务分支干净、已经包含最新 `origin/main`，且相关测试通过。
2. 定位该仓库的主检出（`git worktree list` 中本地 `main` 所在路径）。确认主检出当前检出的就是本地 `main`，`git -C <主检出> status --porcelain` 为空，且没有进行中的 merge / rebase / cherry-pick。若主检出不在 `main` 或带有不属于本任务的状态，停下报告；不要切分支、stash 或覆盖它。
3. 在主检出 `git -C <主检出> fetch origin`，确认最新 `origin/main` 已经在任务分支历史中（`git -C <主检出> merge-base --is-ancestor origin/main <任务分支>`）。若远端自第 3 节后又有新提交，回到任务 worktree 按第 3 节把最新 `origin/main` 合入任务分支、重做兼容性检查、重跑测试，必要时重新取版本号并提交，再继续。
4. 在本地 `main` 上合入任务分支：

   ```sh
   git -C <主检出> merge --ff-only <任务分支>
   ```

   这是把任务分支真正合入本地 `main` 的步骤，必须快进完成，不得 force、reset、rebase 或强行合并。若不能快进（例如本地 `main` 混入了本任务以外尚未推送的提交），停下报告，不要覆盖本地 `main`。合并后确认主检出仍在 `main`、工作区干净，且本地 `main` 的 `HEAD` 指向任务分支的提交。
5. 在合入后的本地 `main` 上（主检出）重跑相关检查，范围与第 2 节相同；失败就停下报告，不要推送。
6. 从主检出推送本地 `main`：

   ```sh
   git -C <主检出> push origin main
   ```

   不要从任务 worktree 推送，不要使用 `git push origin HEAD:main`、`--force` 或其它强制更新。成功后本地 `main` 与 `origin/main` 指向同一提交；交付完成后由 `/ship` 清理或由 `/ship-noclean` 保留任务 worktree 和分支。
7. 推送被拒绝（远端 `main` 又前进）时，不要硬推或 rebase：回到任务 worktree 重新 fetch，按第 3 节把最新 `origin/main` 合入任务分支、检查业务兼容性、重跑测试，必要时重新取版本号；然后重新执行第 4–6 步，让本地 `main` 快进到更新后的任务分支再推送。不要对任何远端分支强制更新。
8. 对仍需推送的关联项目分别重复以上流程；没有任务改动的仓库不要推。

## 6. 刷新市场索引

只要本次交付改变了 `plugins/`、`plugins.txt` 或插件版本，就必须在代码和版本提交已经从本地 `main` 推送到 `origin/main` 后刷新索引。只修改 `services/dsh-relay-server/`、根文档或脚本时不要刷新索引；中继服务通过镜像发布并部署。索引同样在任务 worktree 的任务分支上提交，再按第 5 节合入本地 `main` 并从主检出推送。

1. 在干净的 `dsh-plugins` 任务 worktree 运行 `./scripts/check-repo.sh`。它失败就停下，不要绕过。若检查仅因任务分支没有 upstream 而失败，可在本地 `main` 推送成功后把任务分支的 upstream 指向已推送的 `origin/main`（`git branch --set-upstream-to=origin/main`）再重跑；不要绕过检查。
2. 用实际的 DeepSeek Harness 源码检出设置 `DSH_REPO`，在任务 worktree 运行 `DSH_REPO=<源码检出> ./scripts/build-index.sh`。生成器读取远端默认分支，所以必须在第 5 节推送成功之后运行。
3. 查看生成结果和 diff。只暂存生成器写出的 `index.json`，以及随它生成的 `icons/`（如有）；不要手工编辑索引内容，不要把缓存或未跟踪构建文件加入提交。
4. 在任务 worktree 把索引单独提交到任务分支，例如主题 `[index] Refresh the market index`，正文说明刷新原因；检查暂存 diff 后再按第 5 节把包含索引提交的任务分支合入本地 `main`，在本地 `main` 上检查并从主检出 `git -C <主检出> push origin main`。
5. 生成失败时不要提交不完整的索引。索引推送被拒绝时不要硬推：停下报告远端的新提交和本地未推送提交，按第 5 节重新核对、集成，并重新运行检查与生成器后再重试。

如果索引没有成功刷新，交付尚未完成：报告已经完成的 Git 推送和未完成部分，不得进入清理。

## 7. 构建并推送生产镜像

仅在第 5 节相应仓库的任务分支已经合入本地 `main` 并推送到 `origin/main` 后执行，且只针对受影响的组件。镜像必须来自已合入 `main` 并推送到 `origin/main` 的提交；不得从任务分支上未合并的代码、脏工作区或随手修改的构建上下文构建。

当前 relay 的流程：

1. 确认 `services/dsh-relay-server/` 的改动已经随 `dsh-plugins` 任务分支合入本地 `main` 并推送到 `origin/main`，镜像要构建的提交在 `origin/main` 的历史中，且相关检出干净。只有服务的运行时源码、生产依赖或 Dockerfile 改变时才执行；仅改文档、测试、预览或脚本时跳过本节。
2. 使用 `services/dsh-relay-server/README.md` 约定的镜像名和不可变提交标签（当前为 `-amd64` 后缀的短提交号，对应 `ccr.ccs.tencentyun.com/ryohai/dsh-relay-server:<短提交号>-amd64`），以 `services/dsh-relay-server/` 为构建上下文、在该目录的 Dockerfile 构建 `linux/amd64` 镜像。构建前确认同名标签不会覆盖不同提交的镜像；无法确认时停下询问。不要用仓库根目录作为构建上下文。
3. 本机是 Windows 或 WSL 时使用 `docker`，macOS 使用 `container` CLI，按该 CLI 的方式构建并推送同一镜像引用。不要因为本机 CLI 不同而修改服务器侧命令或凭据配置。若缺少本地 registry 登录，请用户自行登录；不要读取、打印或提交凭据、`.env` 或其它机密。
4. 只有 `push` 成功才算完成。记录实际推送的镜像名、不可变标签，以及可获得的 digest；失败时停下并报告，不要清理 worktree。

镜像推送成功后，如果本次任务需要更新生产环境，继续执行第 8 节；否则直接进入第 9 节。不要删除、回滚或重打已有镜像标签。

## 8. 部署生产环境

只在本次任务需要更新生产环境时执行：第 7 节推送了新的中继镜像，或本任务改动了 `chofuhoyu/server` 的声明。部署使用的镜像和声明必须已经合入并推送到各自仓库的 `origin/main`。

1. 第 7 节推送了新镜像时，在 `chofuhoyu/server` 把 `stacks/dsh-relay-server/compose.yaml` 的 `image` 固定为 `ccr.ccs.tencentyun.com/ryohai/dsh-relay-server:<dsh-plugins 提交号>-amd64`，提交号使用第 5 节合入并推送的提交。不要使用可变标签。使用与当前任务相同的分支名创建或使用该仓库的任务 worktree，把改动提交到任务分支，再按第 3–5 节的普通仓库流程合入本地 `main` 并推送到 `origin/main`；不要直接在主检出编辑。
2. 确认部署仓库的主检出在本地 `main`、工作区干净，并与 `origin/main` 一致。按该仓库 README 的部署流程执行部署；当前流程为运行 `deploy.ps1`，它从已推送的 `main` 导出声明，经 `scp` 上传到 `tencent` 后通过 `ssh` 执行 `docker compose pull` 与 `up -d --remove-orphans --wait`。当前主机没有 PowerShell 时，按同一脚本的步骤使用 `git archive`、`scp` 和 `ssh tencent 'bash /home/ubuntu/.server-deploy.sh'` 执行等价部署。不要手工修改服务器上的声明文件来替代部署仓库的提交。
3. 部署过程中按需使用 SSH/SCP、远程 `docker compose`、服务重启，以及服务器文件、配置或 `.env` 的修改；只操作本次任务涉及的组件和对象。不要输出、打印或提交凭据与机密。远端数据或 volume 的清理只在当前任务明确需要时执行，并先确认目标卷不是其它服务正在使用的卷。
4. 部署后按部署仓库 README 验证受影响服务：查看 `docker compose ps` 和日志，确认运行的镜像标签为本次固定值，并请求公开健康检查（中继为 `curl -fsS https://dsh.ryohai.fun/healthz`）。部署失败或验证失败时停下并报告已完成和未完成的步骤，不要清理 worktree。

## 9. 完成与汇报

只有所有适用步骤都成功，交付才算完成：

- 每个相关仓库的任务分支已经合入本地 `main`，且代码和版本提交已从本地 `main` 推送到对应仓库的 `origin/main`；本地 `main` 与 `origin/main` 指向同一提交，主检出在 `main` 且工作区干净；
- `dsh-plugins` 的索引已刷新，索引提交已随任务分支合入本地 `main` 并推送到 `origin/main`（仅当本次改变了 `plugins/`、`plugins.txt` 或插件版本时需要）；
- 受影响组件的生产镜像已成功推送（如果有）；
- 需要部署时，部署仓库的声明已合入本地 `main` 并推送到 `origin/main`，部署流程已成功执行，受影响服务的运行镜像与健康检查验证通过；
- 工作区干净，没有未完成或未合并的任务改动。

完成后，`/ship-noclean` 停下并报告。`/ship` 只有在上述条件全部满足后，才继续按 `.agents/skills/ship/references/cleanup.md` 清理。

汇报至少包含：涉及的仓库与提交、任务分支合入本地 `main` 的结果（主检出路径、合入提交、本地 `main` 与 `origin/main` 是否一致）、推送结果、发布或被改动的插件与服务版本、索引提交（如有）、镜像引用与 digest（如有）、部署仓库的提交与实际部署结果（部署的镜像标签、验证结果）、清理结果（或 `/ship-noclean` 保留的 worktree 与分支），以及任何未完成或被阻塞的事项。不要声称做过未实际成功的操作。

如果自动审查器或审批拒绝工具调用，停下并报告原因；不要换工具、改编码或拆分命令来绕开同一拒绝。授权表述不清时，请用户在当前任务中重新明确动作、目标与范围。
