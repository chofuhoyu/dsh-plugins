---
name: ship-noclean
description: 用户调用 /ship-noclean 时，只交付当前任务并保留 worktree 与分支。交付包括先把任务分支合入本地 main 再从主检出推送 main、发布插件与索引、按需构建并推送生产镜像、按需部署到生产环境。
disable-model-invocation: true
user-invocable: true
---

# /ship-noclean：只交付，不清理

仅由用户显式调用。用户调用 `/ship-noclean`，表示授权你为**当前任务**完成交付，但明确**不授权清理**。

交付以本地 `main` 为集成分支：先在主检出的本地 `main` 合入任务分支，再从主检出把本地 `main` 推送到 `origin/main`。不要从任务 worktree 直接把任务分支推到远端 `main`。

开始前完整阅读 `.agents/skills/ship/references/deliver.md`，并按其全部适用步骤完成交付。

本次调用结束后必须保留本任务的 worktree、本地分支以及已存在的远程分支。不要阅读或执行 `.agents/skills/ship/references/cleanup.md`；即使本任务先前调用过 `/ship`，最近这次 `/ship-noclean` 也明确要求保留，不要清理。

最后汇报交付结果，并列出仍保留的 worktree 路径、分支和仓库。授权只覆盖当前任务实际涉及的仓库和对象；不要扩大到无关服务、其他分支或其他会话。审查器拒绝或任何一步失败时停下报告，不要绕过。
