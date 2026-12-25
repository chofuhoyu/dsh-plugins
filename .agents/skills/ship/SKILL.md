---
name: ship
description: 用户调用 /ship 时，交付当前任务并清理本任务的 worktree 和分支。交付包括先把任务分支合入本地 main 再从主检出推送 main、发布插件与索引、按需构建并推送生产镜像、按需部署到生产环境。
disable-model-invocation: true
user-invocable: true
---

# /ship：交付并清理

仅由用户显式调用。用户调用 `/ship`，表示授权你为**当前任务**完成交付，并在交付成功后清理本任务的 worktree 和分支。

交付以本地 `main` 为集成分支：先在主检出的本地 `main` 合入任务分支，再从主检出把本地 `main` 推送到 `origin/main`。不要从任务 worktree 直接把任务分支推到远端 `main`。

开始前完整阅读并按顺序执行：

1. `.agents/skills/ship/references/deliver.md`：合并、推送、生产镜像与生产部署。
2. `.agents/skills/ship/references/cleanup.md`：交付完成后的清理。

默认授权范围是完整交付加清理。若用户在同一条消息中明确排除了某项（例如“只交付，不清理”），遵守较窄的范围。

授权只覆盖当前任务实际涉及的仓库和对象，不覆盖无关服务、其他分支或其他会话。任何一步失败、范围不清或审查器拒绝时，停下并报告；不要扩大操作范围，也不要绕过审查或审批。交付未完整完成时不得清理。
