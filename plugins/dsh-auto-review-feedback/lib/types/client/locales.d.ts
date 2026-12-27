/** Client locale dictionaries for the auto-review-feedback card. */
export declare const NS = "auto-review-feedback";
/** Chinese copy (the source of the key union). */
export declare const zh: {
    readonly 'dialog.aria': "自动审查反馈审批卡片";
    readonly 'title.review': "Auto review 拒绝了此调用";
    readonly 'title.plain': "需要你确认此操作";
    readonly waiting: "等待你的决定";
    readonly tool: "工具";
    readonly call: "调用 {id}";
    readonly reviewerReason: "审查意见";
    readonly approvalReason: "审批原因";
    readonly reviewerMissing: "审查意见未提供原因。";
    readonly translated: "译文";
    readonly original: "原文";
    readonly showOriginal: "查看原文";
    readonly hideOriginal: "收起原文";
    readonly expandReviewer: "展开";
    readonly collapseReviewer: "收起";
    readonly translating: "翻译中…";
    readonly translationFailed: "翻译失败，已保留原文";
    readonly translationPrivacy: "审查意见会发送给当前模型提供方进行翻译。";
    readonly noteLabel: "说明（可选，会随被拒调用转交给 agent）";
    readonly notePlaceholder: "例如：不要删 build/，改用 pnpm clean";
    readonly noteCounter: "{count} / {max}";
    readonly noteTooLong: "说明超过 {max} 字，请缩短后再提交";
    readonly forwardReviewer: "一并转交审查意见原文";
    readonly forwardForced: "审查意见原文将一并转交";
    readonly allowOnce: "允许一次";
    readonly rejectWithNote: "拒绝并发送说明";
    readonly reject: "拒绝";
    readonly submitting: "提交中…";
    readonly submitFailed: "提交失败：{message}";
    readonly retry: "重试";
    readonly rejectWithoutNote: "不带说明直接拒绝";
    readonly alreadySettled: "此审批已处理";
    readonly cancelled: "审批已取消";
    readonly closed: "已处理";
    readonly command: "命令";
    readonly expandCommand: "展开命令";
    readonly collapseCommand: "收起命令";
    readonly feedbackSent: "已拒绝，说明已转交";
    readonly deliveryFailed: "拒绝成功，但说明转交失败；请查看 Host 日志";
    readonly 'error.network': "网络错误";
    readonly 'error.noteTooLong': "说明过长";
    readonly 'error.noteDisabled': "当前配置不允许附带说明";
    readonly 'error.notPending': "审批已处理或不存在";
    readonly 'error.unknown': "未知错误";
    readonly 'review.title': "检查命令";
    readonly 'review.commandHeading': "原始命令";
    readonly 'review.annotations': "评审批注";
    readonly 'review.sortedByPosition': "按位置排序";
    readonly 'review.annotating': "评审 agent 正在定位问题";
    readonly 'review.annotationsFailed': "批注暂时无法生成，仍可查看评审意见与原始命令。";
    readonly 'review.annotationsEmpty': "评审 agent 没有圈出具体片段，请看整体评审意见。";
    readonly 'review.annotationsSkipped': "命令批注已关闭。";
    readonly 'review.focus': "聚焦问题";
    readonly 'review.showAll': "显示全部";
    readonly 'review.raw': "原始命令";
    readonly 'review.formatted': "格式化视图";
    readonly 'review.expand': "放大检查";
    readonly 'review.expandInline': "全屏检查";
    readonly 'review.exitFullscreen': "退出全屏";
    readonly 'review.openSidebar': "打开侧边栏";
    readonly 'review.newSession': "新建会话";
    readonly 'review.explainSeparators': "解释分隔符";
    readonly 'review.commandBlocks': "内嵌命令";
    readonly 'review.commandBlocksTitle': "用虚线框住字符串里的命令，并在右侧显示代码块说明";
    readonly 'review.codeBlocks': "代码块";
    readonly 'review.codeBlockTitle': "字符串命令 {index}";
    readonly 'review.codeBlockReasonRemote': "这段命令写在字符串参数里，会交给 {wrapper} 在远端或独立环境中执行，和当前命令隔离。";
    readonly 'review.codeBlockReasonShell': "这段命令写在字符串参数里，会交给 {wrapper} 在独立的 shell 进程中解析执行，和当前命令隔离。";
    readonly 'review.codeBlockReasonContainer': "这段命令写在字符串参数里，会交给 {wrapper} 在容器环境中执行，和当前命令隔离。";
    readonly 'review.codeBlockReasonGeneric': "这段命令写在字符串参数里，会交给 {wrapper} 单独解析执行，和当前命令隔离。";
    readonly 'review.codeBlockLocate': "定位到命令中的虚线框";
    readonly 'review.copy': "复制原始命令";
    readonly 'review.copyAction': "复制";
    readonly 'review.copied': "已复制原始命令";
    readonly 'review.copyFailed': "复制失败，请检查剪贴板权限";
    readonly 'review.annotationPin': "定位批注 {index}";
    readonly 'review.foldLines': "{count} 行已折叠";
    readonly 'review.inspectorAria': "命令检查器";
    readonly 'review.focusTitle': "只显示被批注的原始行";
    readonly 'review.rawTitle': "查看或退出原始命令视图";
    readonly 'review.forwardAnnotations': "一并转交评审意见和 {count} 条批注";
    readonly 'review.forwardForcedAnnotations': "评审意见和 {count} 条批注将一并转交";
    readonly 'review.forwardAnnotationsLazy': "一并转交审查意见与批注";
    readonly 'review.forwardForcedAnnotationsLazy': "审查意见与批注将一并转交";
    readonly 'review.opAria': "解释 {token}";
    readonly 'review.op.semicolon': "; 分隔前后两条命令";
    readonly 'review.op.and': "&& 前一条成功后才执行后一条";
    readonly 'review.op.or': "|| 前一条失败后才执行后一条";
    readonly 'review.op.pipe': "| 把前一条命令的输出传给后一条";
    readonly 'review.op.amp': "& 在后台执行前一条命令";
    readonly 'review.op.pipeAnd': "|& 把标准输出和标准错误一起传给下一条";
    readonly 'review.privacy': "评审意见、批注请求和翻译会发送给当前模型提供方。";
    readonly 'review.noteLabel': "补充说明（可选，会随被拒调用转交给 agent）";
    readonly 'review.rawAction': "原始视图";
};
/** Key union accepted by the card's `t` seat. */
export type AutoReviewFeedbackKey = keyof typeof zh;
/** English copy; the mapped type keeps key parity with Chinese. */
export declare const en: {
    readonly [K in AutoReviewFeedbackKey]: string;
};
declare module '@deepseek-ai/dsh-client-ui-slots' {
    interface LocaleNamespaceMap {
        /** Auto review feedback card copy. */
        'auto-review-feedback': AutoReviewFeedbackKey;
    }
}
