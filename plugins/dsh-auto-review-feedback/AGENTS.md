# AGENTS.md — dsh-auto-review-feedback

本插件在 DSH 本地的审批卡片和 shell 命令显示，在本仓库 `services/dsh-relay-server` 的会话页有一份独立实现。只要本插件的本地行为发生变化，必须同步修改中继服务，不能只改本插件。

需要同步的本地行为包括：

- 审查卡片的布局、文案、快捷键、全屏检查器、批注、说明与转交交互（`src/client/command-review-card.tsx`、`src/client/locales.ts`、`src/client/review-styles.ts`、`src/client/panel.tsx`）。中继侧对应 `public/relay/assets/review-card.js`、`session.js` 和 `session.css`。
- shell 命令的分词、高亮、换行与缩进（`src/client/shell.ts`）。中继侧对应 `public/relay/assets/review-shell.js`。
- 提供给中继的审查快照、按需批注、附言和转交接口（`src/shared/types.ts`、`src/host/runtime.ts`、`src/host/service.ts`）。

同步中继时更新会话页实现、样式、浏览器冒烟测试和文档；具体位置以 `services/dsh-relay-server` 的当前布局为准。中继与插件在同一个任务 worktree 中修改和提交。
