# 清理流程（仅 `/ship`）

只有用户显式调用 `/ship` 且没有在当次指令中排除清理时才执行本文件。用户调用 `/ship-noclean`、只要求推送，或当前用户指令收窄/撤回了清理时，绝不执行本文件。

## 清理前提

全部适用条件必须满足，否则不要删除任何对象：

- `deliver.md` 的交付已经完整成功：每个相关仓库的任务分支已合入本地 `main`，本次任务的提交已从主检出推送到 `origin/main`；`dsh-plugins` 索引已刷新，索引提交已随任务分支合入本地 `main` 并推送（如有推进）；受影响生产镜像已推送（如有）；需要部署时，服务 pin 已由 `scripts/release-service.mjs` 生成并推送 GitHub（或 server 的非镜像声明已按普通流程推送），同一 commit 已同步到 Gitee 生产镜像并验证 SHA，Flux 已从 Gitee 调和成功且生产环境验证通过；相关 worktree 没有未提交改动。其他并行 ship 可以让本地 `main` 暂时领先于 `origin/main`，这不妨碍本次任务清理，只要本次任务的提交已经进入 `origin/main`。
- 当前任务的授权仍有效，且用户没有明确要求保留 worktree。`/ship` 默认包含清理；`/ship-noclean` 明确不包含。

## 只删除本任务的对象

目标是当前任务使用或创建的：

1. `dsh-plugins` 当前任务 worktree 及其任务分支。
2. 本任务在关联项目创建并使用的同名任务分支 worktree（位于该仓库自己的 `.agents/worktrees/<分支名>`）及其本地分支。
3. 以上任务分支已经推送到 `origin` 时，对应的远程任务分支。

先记录当前 worktree 的绝对路径、分支名及每个关联仓库自己的主检出路径。只操作这些精确对象，不要按前缀、通配符或目录扫描批量删除。

**永远不要删除**：`main`、已发布 tag、旧插件仓库、主检出、其他会话的 worktree 或分支、不属于本任务但同名的预先存在分支、镜像或 registry 标签、服务器数据。

## 逐个清理

对每个目标仓库：

1. `git fetch origin`，确认任务分支已经完整合入本地 `main` 和 `origin/main`（`git -C <主检出> merge-base --is-ancestor <分支> main` 与 `git -C <主检出> merge-base --is-ancestor <分支> origin/main` 都成功），worktree 干净，并再次确认 `main` 不是目标。`dsh-plugins` 的主检出应停留在本地 `main`、工作区干净；本地 `main` 可以因其他并行 ship 在途而领先于 `origin/main`，不要 reset、回退或清理这些在途提交。
2. 如果远程存在同名任务分支，确认它指向本次任务已交付的提交；若它不是本任务的，停下报告，不要删。
3. **从该仓库的主检出或其它不在待删目录内的位置**执行删除，不要在待删 worktree 的目录里运行 `git worktree remove`。用 `git -C <主检出> worktree remove <worktree 路径>`，不要加 `--force`。
4. 删除本地任务分支：`git -C <主检出> branch -d <分支>`，不要用 `-D`。任务分支已经合入本地 `main`，正常应能直接删除；若仍被拒绝，停下报告，不要强制删除。
5. 若远程任务分支存在，使用非强制的 `git push origin --delete <分支>` 删除。没有远程任务分支就跳过并注明。不要删除任何 tag。
6. 用 `git worktree list`、`git branch --list <分支>`、`git ls-remote --heads origin <分支>` 和 `git -C <主检出> status --short --branch` 核实目标已不存在，本次任务的提交仍在本地 `main` 和 `origin/main` 中，且其它 worktree、分支、tag 未受影响。本地 `main` 暂时领先于 `origin/main` 是其他并行 ship 的在途状态，不是清理失败。

先清理关联项目的目标，最后清理当前 `dsh-plugins` worktree，避免当前工作目录提前消失。若某个对象删除失败，停下并报告哪些已删除、哪些仍保留及原因；不要用更强的删除方式继续。

## 汇报

向用户逐项说明已删除的仓库、worktree 路径、本地分支、远程分支，以及保留的 `main`、tag 或其它未删除对象。清理后仍存在的任务 worktree 或分支必须明确列出原因。
