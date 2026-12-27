# dsh-auto-review-feedback

简体中文 | [English](README.en.md)

## 安装

要求 DSH `0.4.0-rc.1` 或兼容的 `0.4.x`，并启用 Auto review 与 Web UI。插件通过 `engines.dsh` 声明该范围，并在运行时按 DSH 0.4 的客户端模块元信息与样式生命周期加载。

在 DeepSeek Harness 的「插件」页打开 **Discover**（索引源见 [dsh-plugins](https://github.com/chofuhoyu/dsh-plugins)），找到本插件后安装。

也可以直接从本仓库安装到 `web` profile：

```sh
dsh plugin --profile web add 'git+https://github.com/chofuhoyu/dsh-plugins.git#main&path:/plugins/dsh-auto-review-feedback'
```

直接安装跟随本仓库的 `main` 分支，升级时需要重新执行该命令；从 Discover 安装的版本由市场索引管理。

安装后刷新 Web 页面。插件会：

1. 监听 Auto review 的审批请求，原样返回审批结果，不改变 allow/deny；
2. 用同位置的卡片替换官方审批卡：提供无损格式化的命令检查器、按原文片段锚定的评审批注、中文译文、附言和“一并转交”；
3. 拒绝后把附言、审查意见与经过校验的结构化批注追加到被拒工具调用的 `tool/result`，模型在工具结果里读到原因和具体位置。

依赖 `@deepseek-ai/dsh-experimental-auto-review` bundle 必须已经安装并启用；否则没有 Auto review 拒绝可接管，本插件仍会加载，但普通审批完全不受影响。

本地开发时，在本仓库的 `plugins/dsh-auto-review-feedback` 目录修改后，用该目录的绝对路径安装到 profile。

把 DeepSeek Harness **Auto review** 的拒绝意见，连同你在拒绝时写下的说明，可靠地送进正在工作的 agent 上下文；对于 shell 命令，检查器会先把原命令无损地排版，再由一次独立的批注调用把评审理由落到具体命令片段上。审查意见以中文展示，原文逐字保留。

## 它解决什么

Auto review 判 deny、审批策略为 `ask` 时，官方卡片会把 reviewer 的英文意见展示给用户，但：

1. 意见不会进入工作 agent 的上下文；
2. 用户点“拒绝”后 agent 只知道 `the user rejected tool "..."`，不知道原因；
3. 用户想补一句“不要删 build/，改用 pnpm clean”，只能等拒绝后再单独发消息，和当时的上下文对不上；
4. reviewer 意见是英文，中文用户读起来费劲。
5. 命令太长或挤成一行时，只看一句“不允许”仍不知道 reviewer 指的是哪一段。

本插件只做四件事：**展示、批注、附言、转交**。它不参与 allow/deny 判定，不接管审批语义，也不修改工具参数。批注是插件侧一次只负责“定位并解释评审理由”的模型调用，不改写 reviewer 的结论。默认路径不会新建一条用户消息，而是把转交块追加到被拒工具调用的 `tool/result` 内容里。

### 为什么转交块放在工具结果里

审批结果本身没有“附言”字段：`ApprovalOutcome` 只有 `allowed-once | rejected | cancelled | unavailable`，Host 插件无法通过审批结果把附言带过去。旧实现用 `agent.inject()` 绕开这个限制，但 `inject()` 写入的是一条真正的 `user/message`，Web UI 会把它渲染成普通用户发言，模型也会按用户消息的优先级处理。

现在的默认实现改在 `tools/post-execute` 里给被拒调用补一个文本块。审批被拒仍然会产生一个工具结果，插件在它落盘前追加附言和审查意见即可。这样模型看到的是 bash / 工具结果的一部分（和 `ask_user_question` 的答案位置相同），主对话里不会再出现一条伪用户消息。需要旧行为时显式配置 `delivery: 'inject'` 或 `'followup'`。

## 使用

Auto review 判 deny 并弹出审批卡片时，本插件会用一张同位置的卡片替换官方卡片：

- **命令检查器**：只对有 `command` 字符串参数的 shell 工具启用。原命令逐字保留，按语法着色并显示每个原始物理行的行号；原换行永远是硬行，绝不合并、删除或补续行符。行内软换行总是断在 `&&` / `||` / `|` / `;` 之后，让连接符留在上一视觉行行尾，即使整条命令一行放得下也按命令分段；一个命令段过长时，长选项（`--…`）和短选项（`-…`）都会另起一行并缩进，选项与紧跟的值保持在同行，其余参数按空白换行；长 URL、长字符串等单个超长 token 才在内部按字素软断，并继续用 `↳` 续行槽标记。如果命令被包装进字符串参数（`ssh host '…'`、`sh -c '…'`、`eval '…'`、`su -c '…'`、`watch '…'`、`kubectl exec … -- sh -c '…'`、`find … -exec sh -c '…'` 等），引号里的命令也会按同一规则分词、高亮和断行，并按嵌套层级缩进；普通参数里的引号字符串不参与解析。工具栏的「内嵌命令」开关位于「解释分隔符」之前并默认开启：字符串里的命令留在原物理行和原行号下，从当前命令流中另起一行，用浅蓝色虚线框完整框住原来的引号字符串，内层断行和缩进保持原样，不做可收起卡片；虚线框上下留出间隔，并在 gutter 中用等高空位保持行号和续行箭头对齐；右侧新增「代码块」一节，只列出包装命令、框起理由和定位入口，卡片自身也是浅蓝色虚线边并可点击定位到命令中的虚线框，点击虚线框同样会选中右侧说明。代码块与表示批注意见的黄色系分开，明确只是提示；右侧「代码块」和「评审批注」共用同一个滚动区域，一起滚动。关闭开关后取消虚线框和右侧说明，恢复普通内联显示。任何命令都不需要横向滚动，复制按钮复制的是原始命令。
- **批注联动**：打开全屏检查时才发起批注调用；全屏中的评审批注栏会显示骨架屏，结果到达后高亮和批注卡落位。悬停批注或高亮只作预览；点击才锁定当前批注。可用“聚焦问题”折叠未被批注的行，或切回原始命令视图。批注栏有独立滚动区域，高度随全屏容器保持，不会把整张卡撑高。系统开启“减少动态效果”时动画降级为静态。
- **紧凑卡片与全屏检查**：默认卡片只显示一行命令预览、审查意见、说明和决定按钮，优先按内容高度完整展示，最多使用会话视口的大部分；点击“全屏检查”后在会话主区域内打开全屏检查器，可看完整的无损命令、批注栏和检查工具。全屏中审查意见在最前并默认展开，命令批注可独立滚动；按 `Esc` 或“退出全屏”回到紧凑卡片，当前批注、滚动位置和说明草稿保留。审查意见超过显示行数时在文字末尾展开/收起，只在确实溢出时显示渐隐；展开后意见在卡片内部滚动，不会留下空白行。移动端紧凑卡片把审查意见放在命令之前。
- **分隔符解释**：默认关闭；打开后 `;`、`&&`、`||`、`|`、`&`、`|&` 在命令检查器中变成按钮，悬停或点击显示解释。切换开关只重绘命令区，不重新请求或重挂批注栏。
- 审查意见默认显示中文译文，可展开英文原文；说明输入框固定两行，高度受限时输入框和操作按钮始终保留。
- 紧凑卡片上的“一并转交审查意见与批注”默认勾选；全屏批注完成后显示实际批注条数；
- “允许一次”与“拒绝并发送说明”；
- 拒绝且说明/转交都为空时，等同于普通拒绝，不转交任何内容；
- 允许一次不会提交说明，也不会转交。

卡片按 0.6.2 demo 的展示方式复刻，并跟随 DSH 明暗主题切换：琥珀色警告条和“全屏检查”按钮、独立的审查意见卡、带引用片段的批注卡，shell 代码区在暗色主题下使用 demo 的近黑表面。卡片字体沿用 DSH 原始审批卡的字号层级（正文/标签 13px、按钮 14px、标题 15px，且没有更小的字阶）；会话内容字号设置只会温和影响正文上限（最高 15px），代码字号取原生代码字号与正文的较大值。审查意见即使没有展开按钮也保留底部内边距。紧凑卡只显示一行命令预览；全屏检查在侧栏展开时只覆盖会话主区域，不遮挡侧栏；侧栏收起时铺满整个会话窗口（包括侧栏所在列），并在左上角相同的窗口控件位置保留展开侧边栏与新建会话按钮：DSH 已提供 `shell.leading` 时直接复用并置于全屏层上方，否则由检查器绘制同款按钮。桌面端读取 DSH 的窗口安全区，避让 macOS 红绿灯和 Windows 标题栏，移动端遵循 safe-area 边距。为在高度额度内优先保留评审意见和输入框，说明的字数统计放在标签同行，翻译隐私说明收进“审查意见”旁的信息图标（悬停可查看提示，键盘可聚焦，读屏会读出完整内容）。每颗按钮的键帽显示对应动作的平台组合键。审批卡片等待回答时，组合键在整个 DSH 窗口的页面区域生效，不用先点击卡片：Windows / Linux 用 `Ctrl+Enter` 允许一次、`Alt+Enter` 拒绝；macOS 用 `Cmd+Enter` 允许一次、`Opt+Enter`（⌥）拒绝。拒绝快捷键执行当前拒绝按钮的动作：有说明或勾选了转交审查意见时，提交说明或原文后再拒绝；没有可转交内容时直接拒绝。普通 `Enter` 和 `Esc` 不再确认或拒绝审批。焦点在卡片内时规则相同：说明框里 `Enter` 仍换行、`Esc` 仅退出输入框，两个组合键仍可确认或拒绝；焦点在操作按钮上时，`Enter` 只按原生行为激活该按钮。其他输入框、终端、打开的菜单或对话框，以及按钮等可操作控件保留自己的按键。

拒绝成功后，被拒工具结果会在落盘前多出一个文本块：

```text
User note:
<note>

Reviewer reason (verbatim):
<reviewer reason>

Reviewer reason (translated to <targetLanguage>):
<translation>

Review annotations (structured JSON):
{"version":1,"annotations":[{"start":11,"end":17,"quote":"build/","title":"删除目录","note":"会删除已有的构建目录。"}]}
```

工具结果自身的 `Error: the user rejected tool "<toolName>"` 已经表达了拒绝，所以不再重复。空块会被省略；reviewer 原文逐字保留（超过 `maxForwardChars` 时显式截断并标记）。批注块只在本次 shell 命令的批注成功生成且校验通过时出现；`start`/`end` 是原始命令的 UTF-16 偏移，`quote` 是原文中逐字唯一的片段，`title`/`note` 是该片段的定位标题与解释。转交块属于工具结果，展开该工具行即可看到，不会作为单独的用户消息出现在主对话里。

使用 `delivery: 'inject'` 或 `'followup'` 时，旧模板仍是一条独立的用户消息：

```text
User rejected tool "<toolName>".

User note:
<note>

Reviewer reason (verbatim):
<reviewer reason>

Reviewer reason (translated to <targetLanguage>):
<translation>
```

## 命令批注

命令批注不会修改 DSH 上游或 reviewer 的判定。审批请求出现时插件只保存待审命令和审查意见；用户打开全屏检查时，插件才读取原始 `command` 并发起一次只做定位与解释的模型调用：输入是 reviewer 的原始理由和原命令，输出是至多 `maxAnnotations` 条 `{quote, title, note}`。提示词明确要求它只负责定位 reviewer 已经提出的问题、不重新判定 allow/deny、不新增结论；批注文字直接以当前界面语言生成，不再额外走翻译。模型使用当前会话的 provider/model，可用 `annotationModel` 单独指定；超时、输出无效或找不到可唯一定位的片段时，卡片仍然保留格式化命令和整体评审意见，只是没有高亮和批注栏内容，也绝不阻塞审批。同一次审批的批注结果会被缓存，关闭再打开全屏不会再次调用模型。

为了保证高亮一定落在原文上，插件不会使用模型给出的字符下标：模型必须给出 `quote`，Host 会在原命令中 `indexOf` 并检查它只出现一次，再计算 `start`/`end`。找不到、出现多次、重叠或字段不合法的候选会被丢弃。客户端渲染的换行、续行槽、编号和颜色都只是显示层；批注位置始终是原始字符串的偏移，所以软换行不会让高亮跑偏。

0.6.0 只覆盖带字符串 `command` 的 shell 调用。文件编辑、MCP 等其他工具的参数一般足够直观，继续使用原来的理由卡片，不额外做“分析”。如果之后上游愿意提供 reviewer 原生结构化批注，再替换数据来源即可；当前方案不依赖上游改动。

## 配置

所有字段都在插件 `Config` 中，加载期校验；未知字段会直接报错，不会静默忽略。配置示例（覆盖 profile 中的 `auto-review-feedback` 行）：

```yaml
- id: auto-review-feedback
  config:
    enabled: true
    forwardMode: ask
    defaultForward: true
    targetLanguage: ui
    translate: true
    translateForForward: true
    annotate: true
    annotationTimeoutMs: 15000
    maxAnnotations: 8
    translationProvider: llm
    noteEnabled: true
    noteMaxChars: 2000
    maxForwardChars: 8000
    delivery: tool-result
```

| 字段 | 类型 | 默认 | 说明 |
|---|---|---|---|
| `enabled` | boolean | `true` | 总开关；关闭后不注册监听器和端点。 |
| `reviewerReasonPattern` | string | 见下 | 识别审查型审批的正则，必须含 `tool` / `reason` 命名组；加载时编译一次，非法即失败。 |
| `noteEnabled` | boolean | `true` | 是否显示附言输入框。 |
| `noteForNonReviewApprovals` | boolean | `false` | 普通审批是否也允许附言（不解析 reviewer 意见）。 |
| `noteMaxChars` | number | `2000` | 附言上限，1–100000。 |
| `forwardMode` | `'ask' \| 'always' \| 'never'` | `'ask'` | `ask` 显示勾选框；`always` 强制转交；`never` 不转交，附言仍可发送。 |
| `defaultForward` | boolean | `true` | `ask` 模式下勾选框默认值。 |
| `maxForwardChars` | number | `8000` | 转交原文上限，超出截断并追加 `[reviewer reason truncated at N chars]`。 |
| `targetLanguage` | string | `'ui'` | `ui` 跟随界面语言；也可显式 BCP-47，如 `zh-CN`。 |
| `translate` | boolean | `true` | 是否启用翻译（展示与转交共用）。 |
| `translateForForward` | boolean | `true` | 转交消息里是否附带译文块。 |
| `showOriginal` | boolean | `true` | 卡片是否提供“查看原文”。 |
| `annotate` | boolean | `true` | 是否为 shell 命令发起插件侧批注调用；关闭后仍显示命令检查器和完整评审意见，但没有高亮与结构化批注转交。 |
| `annotationModel` | string（可选） | 当前会话模型 | 指定批注调用使用的模型；默认沿用当前会话的 provider/model。 |
| `annotationTimeoutMs` | number | `15000` | 批注超时，100–120000；超时只放弃批注，不影响审批。 |
| `maxAnnotations` | number | `8` | 每次命令最多接受的批注数，1–24；模型多返回的部分和无法唯一定位的候选都会被丢弃。 |
| `translationProvider` | `'llm' \| 'translator' \| 'off'` | `'llm'` | `llm` 用当前会话 provider/model 做一次独立请求；`translator` 优先用宿主 `ctx.translator`，没有则降级 `llm`；`off` 关闭。 |
| `translationModel` | string（可选） | 当前会话模型 | 指定翻译模型。 |
| `translationTimeoutMs` | number | `10000` | 翻译超时，100–120000。 |
| `delivery` | `'tool-result' \| 'auto' \| 'inject' \| 'followup'` | `'tool-result'` | `tool-result` 把转交块追加到被拒工具结果（不产生用户消息）；`auto` 是兼容别名；`inject` / `followup` 是旧的合成用户消息模式。 |
| `forwardOnDirectDeny` | boolean | `false` | 直接拒绝（无 ask，如 high 风险 / `never` 策略）也把 reviewer 理由转交；这条路径没有卡片，只转原文。 |

默认识别规则（匹配 `0.4.0-rc.1` 的真实 ask 文案）：

```text
^Auto review denied tool "(?<tool>[^"]+)"(?:: (?<reason>[\s\S]+))?$
```

> 注意：`Auto review rejected tool "<tool>"; its body was not executed` 是**直接拒绝**，不是 ask；本插件不会把它误判成审查型审批。auto-review 未来改文案时，用 `reviewerReasonPattern` 跟进即可。

## 隐私与数据

- **翻译和批注都会发送数据给模型 provider。** 默认 `translationProvider: llm` 只把 **reviewer reason**（不含会话内容、不含工具参数、不含附言）用于翻译。`annotate: true` 时，另一条批注调用会把 **reviewer reason 和这一次待审工具调用的原 shell 命令** 发送给当前会话的模型 provider（或 `annotationModel`）；不会附带完整会话内容、其他工具参数或你的附言。批注调用始终走 `llm` 路线，不使用 `translator` 服务。设为 `translate: false` / `translationProvider: off` 可关闭翻译，设为 `annotate: false` 可关闭命令批注外发。
- `translationProvider: translator` 只在宿主安装并提供官方 `ctx.translator` 时使用；该服务可能走匿名 Bing / Google 端点，需你显式选择。探测不到时自动降级到 `llm`。
- 附言只存在 Host 进程内存，审批结算前使用；默认路径转交后会成为 `tool/result` 内容的一部分，旧路径则写入 `user/message`。
- 去重集合、翻译缓存、批注结果和在途请求同样只在内存，进程退出即丢。
- 插件**不写任何自定义 Session 事件**，也不调用 `appendPluginRecord`。模型可见内容来自：
  - `approval/asked.reason`（Host 已有）；
  - `approval/decided.outcome`（Host 已有）；
  - 既有的 `tool/result` 内容（默认路径在 `tools/post-execute` 中追加）；
  - `inject()` 产生的既有 `agent/inbox/spliced` / `user/message`（旧模式）。
- 批注结果只随已有的 `tool/result` 转交块进入模型上下文；不会写 Session 事件，也不会进入审批结果本身。调试日志走 Host logger，不打印 reviewer 原文、原命令或附言正文。

## 安全边界

- 插件只**观察** `approval/request`，`await next()` 后原样返回 outcome；从不返回自己的决定。
- 批注调用是只读辅助：它不是判定，也绝不改变 allow/deny；`quote` 必须在原命令中逐字且唯一出现，模型输出不会当作命令或 HTML 执行。所有批注、标题与说明都作为纯文本渲染。
- UI 不可用、配置端点不可用、正则非法、没有 `callId`、面板崩溃：都退回官方审批卡片或完全委托，绝不自动放行。
- 允许一次：不提交附言、不转交。
- 拒绝但说明/转交为空：不转交。
- 取消 / 超时 / 会话关闭：不转交。
- 转交失败：审批仍然是拒绝，写 Host 警告日志，并通过 6 秒投递状态轮询显示错误 toast。
- 跨会话：只 enrich `approval/request` 带来的同一个 agent / session 所拥有的工具结果。
- 去重：`(sessionId, callId)`；`callId` 缺失时用 `(sessionId, toolName, reason 哈希)` 兜底。

## 与其他插件协作

插件在 Host 上注册 `autoReviewFeedback` 服务（`protocol: 1`），供同一 profile 中的其他插件（`dsh-notify` 的通知文案和 `dsh-relay` 的远程审批视图）各自读取待审批的结构化数据，而不需要它们重新解析审批文案或实现翻译：

- `describe(sessionId, callId)` 返回当前快照：原始审批文案、`displayReason`、解析出的英文审查意见、待审命令、译文、批注结果与完整公共配置；批注尚未请求时为 `skipped`，请求后为 `loading` 或最终结果。
- `annotations(sessionId, callId, locale?)` 按需发起或等待该待审命令的批注，返回批注视图；远程渲染器可以按需调用它，避免在审批刚出现时提前消耗模型调用。
- `translation(sessionId, callId, locale?)` 按需发起或等待该待审批的译文，返回与卡片相同的 `TranslationView`；`dsh-notify` 在组装审查通知前用它取与推送语言一致的译文，未指定 `locale` 时沿用当前界面语言。
- `submit({ sessionId, callId, note, forward, locale })` 走与 `POST /api/auto-review-feedback/note` 相同的校验，在审批结算前登记附言与“一并转交”的选择。
- `delivery(sessionId, callId)` 返回拒绝后的转交状态；`subscribe(listener)` 在快照建立、译文或批注就绪、待审批消失时推送更新。
- `cardAsset()` 返回本插件构建出的 `lib/client.js` 及其 SHA-256，供兼容的远程渲染器按需读取；中继不使用它，而是用快照渲染自己的网页审批卡。

`dsh-notify` 和 `dsh-relay` 分别把 `autoReviewFeedback` 当作可选 Host 服务直接读取，互不转手。`dsh-notify` 让各通知渠道使用同一份译文；`dsh-relay` 把快照发给中继，中继在会话页面用自己的网页审批卡渲染，不再执行本插件的客户端代码。未安装本插件、版本过旧、翻译失败或没有快照时，通知退回审查意见原文，中继保留自己的普通审批卡，审批本身不受影响。

## 失败与降级

| 场景 | 行为 |
|---|---|
| 非审查审批 | 完全委托官方卡片。 |
| auto-review 未安装 / 文案不匹配 | 不接管、不转交。 |
| Client 未连接 / config 端点失败 | 官方卡片；没有附言可转交；`forwardMode: always` 时仍只转交审查意见。 |
| 附言 POST 失败 | 卡片保持打开，显示错误；可重试或“不带说明直接拒绝”。 |
| 翻译超时 / 失败 | 显示原文 + 提示；拒绝照常；不添加空译文块。 |
| 批注关闭 / 未找到具体片段 / 输出非法 / 超时 / 失败 | 命令检查器与整体评审意见照常显示；没有高亮和结构化批注块，不阻塞拒绝或允许。 |
| 工具没有 `command` 参数（非 shell） | 保留原来的理由卡片，不发起批注调用。 |
| 命令行内无法解析的 shell 结构 | 语法着色只是启发式显示；所有文本仍逐字来自原文，软换行不会改写成等价命令。 |
| post-execute 不可用 / 调用未结算 | 不追加；Host 警告，已知 `callId` 时 6 秒内显示错误 toast。 |
| 审批取消 / 会话关闭 | 不转交，清理状态。 |
| 重复提交 / 重放 | 按审批 id / callId 去重，恰好一次。 |
| 超长附言 / 审查意见 | 附言超限阻止提交；审查意见按配置截断并显式标记。 |
| 面板崩溃 | 主动 dispose 本插件 chain entry，链重新选举，官方 priority-1 卡片接上。 |

## 已知限制

- **不承诺让 reviewer 输出中文。** reviewer prompt 在 auto-review 包里；本插件只翻译展示和转交。
- **批注是独立的第二次模型调用，不是 reviewer 的原生输出。** 它只能定位 reviewer 已经写出的理由，可能漏掉该指出的片段或找不到可唯一定位的 `quote`；这类候选会被丢弃，不会猜测位置或改写原文。0.6.0 不修改 DSH 上游。
- **只分析 shell `command`。** 其他工具不做特殊分析，继续使用旧卡片。语法着色是显示用的轻量词法分析，不是完整 shell 解析器；heredoc 正文和续行符都会按原始行保留，但不会执行或校验命令语义。
- **`conversation.approval.detail` 子槽不能复用。** 该槽由官方 `ui-approval` entry 声明，第二个 chain entry 再声明会抛错。本插件不声明它，而是用 `useChat` 标准 prop 自己渲染关联命令；`0.4.0-rc.1` 的官方详情本来也只渲染命令，没有 diff。
- **转交失败提示有 6 秒窗口。** 卡片关闭后客户端会短轮询 `api/auto-review-feedback/delivery`；超过窗口的失败只写 Host 日志。审批结果不受影响。
- **转交块在工具结果内部。** 展开被拒工具行才能看到，不是独立对话气泡。这是刻意设计：附言的优先级低于用户回合，也不应占据主对话。
- **翻译来不及就只转原文。** 翻译在卡片出现时并行开始；用户拒绝时若译文尚未就绪，转交块只含原文块，不阻塞拒绝、不添加半截译文。
- **批注来不及就只转已就绪内容。** 批注调用在打开全屏检查时开始；用户没打开全屏就立即拒绝时，转交块只含审查意见，不阻塞拒绝、不等待迟到的批注。打开全屏后马上拒绝时，转交块可能只含已经就绪的批注。
- **没有 `callId` 的审批不接管卡片**，因为附言和翻译端点都以 `callId` 寻址；Host-only 的 `forwardMode: always` 仍可把原文匹配到同 session/tool 的下一个被拒结果。
- **旧模式需显式开启。** `delivery: 'inject'` / `'followup'` 仍会创建合成用户消息，因此仍会出现旧的主对话气泡。
- **prepend 是“在已有监听器之前”**；Cordis 4.3 要求显式写成 `{ prepend: true }`，本插件在安装时以此注册审批观察者。如果未来有插件在本插件之后再次 prepend 并短路审批链，本插件可能观察不到；此时原审批结果不受影响，官方卡片继续生效。

AC-1 … AC-14 的点击验收清单见 [doc/manual-e2e.md](doc/manual-e2e.md)。

## 开发与验证

```sh
npm install
npm run check   # typecheck + unit/integration tests + build + client bundle verify
```

- `npm run build`：Host 用 `tsc` 输出 `lib/`，Client 用 tsdown + lightningcss 输出 DSH 0.4 module-loader 闭包工厂 `lib/client.js`；卡片样式不再由 JavaScript 手工插入，而是通过模块 `meta().stylesheets`（键为包内路径 `src/client/styles.css`）交给 DSH renderer 安装、替换与卸载，React 保持为模块表 external。
- `npm run test`：单元 + 集成测试。
- `npm run verify:client`：在 Node 里按 DSH 模块加载器的方式执行 `lib/client.js`，验证 wrapper、factory、inject 列表、priority-0 选择器、React external、延迟样式元信息，以及卸载/HMR 替换后的样式清理。
- `tests/m0/`：M0 侦察探针（真实 auto-review reason、prepend/await next、step 边界、客户端坑位）。

真实组合验证（本机已跑过）：

```sh
# 1. 临时 profile 安装本地包
dsh plugin --profile feedback-test add /path/to/dsh-plugins/plugins/dsh-auto-review-feedback
# 2. 组合树里出现 auto-review-feedback 行
dsh --profile feedback-test --dump-config | grep -A2 auto-review-feedback
# 3. 启动 Web，index 的 boot graph 里有 dsh-auto-review-feedback/client.js
# 4. GET /api/auto-review-feedback/config 返回 protocol: 1
```

## 目录

```
src/index.ts          Host 插件入口（name/inject/Config/apply）
src/host/             Host：配置、识别、模板、翻译、去重、端点、投递
src/client/           Client：priority-0 卡片、附言、翻译、toast、崩溃回退
src/shared/           两端共享的纯函数与类型
cordis.patch.yml      bundle 层：插入 id=auto-review-feedback
locale/               插件市场 meta 文案（中/英）
tests/                unit / integration / m0
```

## License

MIT。见 [LICENSE](LICENSE)。
