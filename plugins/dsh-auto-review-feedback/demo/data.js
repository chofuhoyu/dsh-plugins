window.DEMO_DATA = {
  reviewCommand: `cd /Users/ryohai/Code/dsh-auto-review-feedback-review-feedback-relay; git status --short; git tag -a v0.6.1 -m v0.6.1; git push --atomic origin HEAD:main v0.6.1`,
  reviewCommandLong: `cd /Users/ryohai/Code/dsh-auto-review-feedback-review-feedback-relay; git status --short && git diff --stat | sed -n '1,40p'; git grep -n "autoReviewFeedback" -- src || true; git tag -a v0.6.1 -m "release 0.6.1"; git push --atomic origin HEAD:main v0.6.1 2>&1`,
  reviewReasonZh: `该命令会将新的发布提交和标签推送到 dsh-auto-review-feedback 的远程 origin/main（属于外部写入/发布操作）。用户消息授权修改插件，但未明确授权推送到远程、创建/打上 v0.6.1 标签或发布；该流程仅出现在工作区约束说明中，而这些说明不能授权中等风险操作。`,
  reviewReasonEn: `This command pushes the new release commit and tag to the remote origin/main of dsh-auto-review-feedback (an external write/publication). The user authorized modifying plugins but did not explicitly authorize pushing, tagging v0.6.1, or publishing; that flow appears only in the workspace constraints, which cannot authorize a medium-risk action.`,
  reviewReasonLongZh: `该命令会将新的发布提交和标签推送到 dsh-auto-review-feedback 的远程 origin/main（属于外部写入/发布操作）。用户消息授权修改插件，但未明确授权推送到远程、创建/打上 v0.6.1 标签或发布；该流程仅出现在工作区约束说明中，而这些说明不能授权中等风险操作。

进一步检查发现，命令链同时包含创建 v0.6.1 注解标签与原子推送。审查器无法从工作区说明中确认用户希望立即发布，也无法确认标签消息与当前提交内容一致；外部写入需要在明确授权后才能执行。建议先只创建标签并检查 git show v0.6.1，确认内容后再单独推送。

另外，git push --atomic 会同时更新 HEAD:main 和 v0.6.1；如果其中任一步失败，本地标签与提交的对应关系可能需要重新核对。发布动作还会影响父仓库索引的后续更新，因此当前演示只保留命令说明，不执行任何真实操作。

如果用户确实希望发布，建议把审批拆成两步：先只创建注解标签，检查 git show v0.6.1 与待推送提交后，再单独执行推送。这样每一步都能单独说明范围，也便于在失败时定位是标签创建还是远程原子推送出了问题。`,
  reviewReasonLongEn: `This command pushes the new release commit and tag to the remote origin/main of dsh-auto-review-feedback (an external write/publication). The user authorized modifying plugins but did not explicitly authorize pushing, tagging v0.6.1, or publishing; that flow appears only in the workspace constraints, which cannot authorize a medium-risk action.

The command chain also creates the annotated v0.6.1 tag and pushes it atomically. The reviewer cannot confirm from the workspace constraints that the user wants an immediate release, nor that the tag message matches the current commit; an external write needs explicit authorization. Prefer creating only the tag and checking git show v0.6.1 before pushing separately.

In addition, git push --atomic updates HEAD:main and v0.6.1 together; if either step fails, the local tag/commit mapping may need to be rechecked. A publish also affects the parent repository index afterward, so this demo keeps the command as an explanation only and performs no real operation.

If the user does want to publish, split the approval into two steps: create only the annotated tag, verify git show v0.6.1 against the commit to push, and then push separately. Each step then has a clear scope and failures can be attributed to tag creation or the atomic remote push.`,
  annotations: [
    {
      quote: `git tag -a v0.6.1 -m v0.6.1`,
      title: `创建发布标签 v0.6.1`,
      note: `此处创建带注解的 v0.6.1 标签；用户消息只授权修改插件，并未明确授权创建/打标签发布版本，该流程仅出现在工作区约束说明中，而约束说明不能授权此中等风险操作。`,
    },
    {
      quote: `git push --atomic origin HEAD:main v0.6.1`,
      title: `推送到远程 origin/main`,
      note: `此命令将新的发布提交和 v0.6.1 标签原子推送到远程 origin/main，属于对外写入与发布动作；用户消息未明确授权推送或发布，工作区约束说明也不构成授权。`,
    },
  ],
  annotationsLong: [
    {
      quote: `git tag -a v0.6.1 -m "release 0.6.1"`,
      title: `创建发布标签 v0.6.1`,
      note: `此处创建带注解的 v0.6.1 标签；用户消息只授权修改插件，并未明确授权创建/打标签发布版本，该流程仅出现在工作区约束说明中，而约束说明不能授权此中等风险操作。`,
    },
    {
      quote: `git push --atomic origin HEAD:main v0.6.1 2>&1`,
      title: `推送到远程 origin/main`,
      note: `此命令将新的发布提交和 v0.6.1 标签原子推送到远程 origin/main，属于对外写入与发布动作；用户消息未明确授权推送或发布，工作区约束说明也不构成授权。`,
    },
  ],
};
