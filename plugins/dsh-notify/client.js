/**
 * Browser half of the dsh-notify bundle. One settings page owns the hub and
 * its bundled channels: top-level tabs switch between hub policy/routing and
 * the Bark and local channel settings. The local delivery loop remains
 * mounted independently of the selected tab. The client talks to the Host
 * over the authenticated `/api/notify`, `/api/bark`, and `/api/notify-local`
 * routes.
 */

window.__ModuleLoader__.load({
  id: 'dsh-notify',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } = React

    /** Locale namespace owned by this plugin. */
    const NS = 'notify'

    /** Route prefix the Host registers; relative to the page document. */
    const API = 'api/notify'
    const BARK_API = 'api/bark'

    /** Quiet period after an edit before the page writes the configuration. */
    const AUTO_SAVE_DELAY_MS = 600

    /** Backoff between retries while the Host restarts through a write. */
    const SAVE_RETRY_DELAYS_MS = [250, 500, 1000]

    /** Template placeholders offered by the page; must match `host/messages.js`. */
    const VARIABLES = [
      'kindLabel', 'detail', 'sessionTitle', 'project', 'cwd',
      'tool', 'reason', 'question', 'mode', 'error',
      'time', 'host', 'turn', 'goal',
    ]

    /** Event families routed by the hub, in the same order as hosting code. */
    const KINDS = ['approval', 'review', 'escalation', 'question', 'idle', 'error']

    /** Copy for the page itself. */
    const en = {
      nav: 'Notifications',
      title: 'Notification settings',
      intro: 'Set when DSH notifies you, then configure how each channel delivers the notification. Use the tabs to switch between hub-wide settings and channel-specific settings.',
      'tabs.label': 'Notification settings sections',
      'tab.hub': 'Hub',
      'tab.bark': 'Bark',
      'tab.local': 'Local notifications',
      'load.failed': 'Unable to load the settings',
      'load.retry': 'Retry',
      'status.enabled': 'Hub enabled',
      'status.disabled': 'Hub disabled',
      'status.keyConfigured': 'Device key configured',
      'status.keyMissing': 'No device key',
      'basic.title': 'Bark channel',
      'basic.enabled': 'Enable notifications',
      'basic.enabledDesc': 'When disabled, the hub raises nothing; every setting remains editable.',
      'server.label': 'Bark server',
      'server.desc': 'The public server is used by default; set your own address for a self-hosted bark-server.',
      'server.placeholder': 'https://api.day.app',
      'key.title': 'Device key',
      'key.label': 'Push key',
      'key.desc': 'Copy the push key from the Bark app home screen and paste it here. The key is stored in the DSH credential store and is never written to the configuration file.',
      'key.placeholder': 'Paste the Bark push key',
      'key.placeholderConfigured': 'Configured; enter a new key to replace it',
      'key.save': 'Save key',
      'key.saving': 'Saving…',
      'key.clear': 'Clear',
      'key.clearConfirm': 'Click again to confirm',
      'key.saved': 'Device key saved',
      'key.cleared': 'Device key removed',
      'key.savedFallback': 'The credential store rejected the write, so the key was saved in the plugin configuration instead.',
      'key.clearedFallback': 'The key was removed, but the credential store rejected the cleanup:',
      'key.sourceEnv': 'from the environment',
      'key.sourceStored': 'from the credential store',
      'key.sourceConfig': 'from the plugin configuration',
      'key.sourceNone': 'not configured',
      'key.descConfig': 'This profile has no credential store, so the key is stored in the plugin configuration. It is readable only by this profile.',
      'key.refHint': 'Credential name',
      'key.envHint': 'Alternatively, set the same environment variable and restart DSH.',
      'key.missing': 'No device key is configured, so notifications will not be sent.',
      'key.readonly': 'The key is provided by the environment and cannot be changed here.',
      'key.invalid': 'The key must be a single continuous value without spaces.',
      'key.looksLikePath': 'This input appears to be a file path, not a Bark push key. Paste the push key from the Bark app home screen.',
      'key.failed': 'Unable to save the key',
      'test.title': 'Test notification',
      'test.desc': 'Send a notification with the current settings to confirm delivery.',
      'test.button': 'Send test',
      'test.sending': 'Sending…',
      'test.success': 'Test notification sent; check your iPhone.',
      'test.failed': 'Delivery failed',
      'test.noKey': 'Configure the device key first.',
      'triggers.title': 'Event routing',
      'triggers.desc': 'Choose independently which event families reach each channel. Channels missing from the table start with every event enabled.',
      'triggers.event': 'Event',
      'trigger.approval': 'Other approvals',
      'trigger.approvalDesc': 'A tool call is waiting for your approval.',
      'trigger.review': 'Auto review feedback',
      'trigger.reviewDesc': 'Auto review denied a call and left the decision to you.',
      'trigger.escalation': 'Sandbox escalation',
      'trigger.escalationDesc': 'The model requests a wider sandbox mode.',
      'trigger.question': 'Questions and plans',
      'trigger.questionDesc': 'The agent is waiting for your answer.',
      'trigger.idle': 'Turn finished',
      'trigger.idleDesc': 'A run ended and will not continue on its own.',
      'trigger.error': 'Run errors',
      'trigger.errorDesc': 'A session stopped because of an error.',
      'trigger.subagents': 'Include subagents',
      'trigger.subagentsDesc': 'Also notify for subagent sessions; typically noisy, so it is disabled by default.',
      'idle.delay': 'Finished notification delay',
      'idle.delayDesc': 'Wait for this duration after the session becomes idle before notifying, so an answer currently being typed does not trigger a notification.',
      'idle.seconds': 's',
      'content.title': 'Bark message templates',
      'content.desc': 'The hub supplies the semantic variables below; Bark decides how its title and body look. Empty fields use the default copy.',
      'content.titleLabel': 'Title',
      'content.bodyLabel': 'Body',
      'content.vars': 'Insert a variable',
      'content.varsTarget': 'Inserting into',
      'content.targetTitle': 'Title',
      'content.targetBody': 'Body',
      'content.varsHint': 'Click the title or body first, then a variable. It lands at the caret and can be undone with ⌘Z or Ctrl+Z. Hover or focus a variable for its description and example.',
      'content.varsNote': 'Variables render empty when they do not apply; unknown names are kept as typed.',
      'content.example': 'Example',
      'content.preview': 'Preview',
      'content.reset': 'Restore defaults',
      'content.locale': 'Message language',
      'content.localeDesc': 'Language of event labels and generated details; saved templates are unchanged.',
      'content.langZh': '中文',
      'content.langEn': 'English',
      'var.kindLabel': 'Event label',
      'var.kindLabelDesc': 'The event label for this notification; it follows the message language.',
      'var.kindLabelExample': 'Auto review declined a step',
      'var.detail': 'Generated detail',
      'var.detailDesc': 'The generated detail with the tool, reason, or question; this is the default body.',
      'var.detailExample': 'Auto review did not approve bash; your decision is required.\nDrops stale rows from the production database',
      'var.sessionTitle': 'Session title',
      'var.sessionTitleDesc': 'The session title, falling back to the project folder name.',
      'var.sessionTitleExample': 'Refactor the login flow',
      'var.project': 'Project',
      'var.projectDesc': 'Name of the project folder for this session.',
      'var.projectExample': 'dsh-notify',
      'var.cwd': 'Working directory',
      'var.cwdDesc': 'Full working directory of the session.',
      'var.cwdExample': '/Users/you/Code/dsh-notify',
      'var.tool': 'Tool',
      'var.toolDesc': 'Name of the tool that triggered the notification.',
      'var.toolExample': 'bash',
      'var.reason': 'Reason',
      'var.reasonDesc': 'Approval reason, auto-review note, or escalation explanation.',
      'var.reasonExample': 'Drops stale rows from the production database',
      'var.question': 'Question',
      'var.questionDesc': 'The first pending question.',
      'var.questionExample': 'Which database should the migration use?',
      'var.mode': 'Sandbox mode',
      'var.modeDesc': 'The sandbox mode the model requested.',
      'var.modeExample': 'danger-full-access',
      'var.error': 'Error',
      'var.errorDesc': 'The error that stopped the session.',
      'var.errorExample': 'Model request failed after three retries',
      'var.time': 'Time',
      'var.timeDesc': 'Local time when the notification was rendered; unused by default.',
      'var.timeExample': '2026-11-13 13:54',
      'var.host': 'Host name',
      'var.hostDesc': 'Name of the machine running DSH.',
      'var.hostExample': 'MacBook-Pro',
      'var.turn': 'Turn',
      'var.turnDesc': 'Current turn number.',
      'var.turnExample': '4',
      'var.goal': 'Goal',
      'var.goalDesc': 'Text of the associated goal.',
      'var.goalExample': 'Ship the notification hub',
      'style.title': 'Bark notification style',
      'style.level': 'Interruption level',
      'style.levelDesc': 'Normal delivers as usual. Time sensitive can break through Focus. Quiet only adds the notification to Notification Center. Critical ignores mute and Do Not Disturb.',
      'style.sound': 'Sound',
      'style.soundDesc': 'A Bark sound name such as minuet; leave empty to use the app default.',
      'style.group': 'Group',
      'style.groupDesc': 'Notifications in the same group are stacked in Notification Center. iOS always labels the group with the app name (Bark) and provides no way to rename it; this setting only controls which notifications are grouped.',
      'style.icon': 'Icon',
      'style.iconDesc': 'PNG or JPEG image URL. Defaults to the project icon, replacing the Bark icon. Requires iOS 15 or later.',
      'style.url': 'Open on tap',
      'style.urlDesc': 'Fallback link to open when the notification is tapped; variables are supported. It is used when no relay session link is available or relay links are disabled.',
      'style.call': 'Ring for 30 seconds',
      'style.callDesc': 'Rings for 30 seconds; intended for urgent matters.',
      'style.archive': 'Save to history',
      'style.archiveDesc': 'Keep this notification in the Bark history.',
      'placeholder.optional': 'Optional',
      'limits.title': 'Bark rate limit',
      'limits.dedupe': 'Duplicate window',
      'limits.dedupeDesc': 'Repeated notifications for the same event within this window are dropped.',
      'limits.rate': 'Per-minute limit',
      'limits.rateDesc': 'Notifications beyond the limit are dropped and logged once.',
      'unit.seconds': 's',
      'unit.perMinute': 'notifications',
      'save.saving': 'Saving…',
      'save.pending': 'Saving automatically…',
      'save.failed': 'Unable to save',
      'save.invalid': 'Invalid setting',
      'save.clean': 'All changes saved',
      'recent.title': 'Recent notifications',
      'recent.desc': 'Retained for this DSH run only.',
      'recent.empty': 'No notifications sent yet.',
      'recent.ok': 'sent',
      'recent.fail': 'failed',
      'recent.sent': 'sent',
      'recent.failed': 'failed',
      'recent.skipped': 'skipped',
      'kind.approval': 'Approval',
      'kind.review': 'Auto review',
      'kind.escalation': 'Escalation',
      'kind.question': 'Question',
      'kind.idle': 'Turn finished',
      'kind.error': 'Error',
      'kind.test': 'Test',
      'level.active': 'Normal',
      'level.timeSensitive': 'Time sensitive',
      'level.passive': 'Quiet',
      'level.critical': 'Critical',
      'invalid.server': 'The Bark server must be an http or https URL.',
      'invalid.icon': 'The icon must be an http or https URL.',
      'invalid.template': 'Templates are limited to 4000 characters.',
      'invalid.number': 'Check the numeric fields.',
      'hub.title': 'Hub policy',
      'hub.desc': 'The hub decides whether an occurrence should be raised, shapes one semantic notification, then hands each channel its own view. A channel only renders and sends.',
      'hub.noChannels': 'No channel component is active. Enable the Bark or local notification component on this plugin’s page in the plugin manager; other channels can register themselves later.',
      'hub.preview.title': 'Assembly preview',
      'hub.preview.desc': 'A sample occurrence rendered from the saved configuration. Nothing is sent.',
      'hub.preview.kind': 'Sample event',
      'hub.preview.semantic': 'Hub semantics',
      'hub.preview.channel': 'Channel view',
      'hub.preview.empty': 'No channel rendered this preview.',
      'hub.preview.loading': 'Rendering preview…',
      'hub.preview.failed': 'Unable to render preview',
      'hub.records.title': 'Notification traces',
      'hub.records.desc': 'Each raised occurrence and what every channel received. Memory only; cleared when DSH restarts.',
      'hub.records.empty': 'Nothing has been raised yet.',
      'hub.records.raised': 'Raised',
      'hub.records.delivered': 'Delivered',
      'hub.records.partial': 'Partial',
      'hub.records.failed': 'Failed',
      'hub.records.blocked': 'Not sent',
      'hub.records.link': 'Link',
      'hub.records.noContent': 'No content was rendered.',
      'hub.reason.disabled': 'Notifications are switched off',
      'hub.reason.subagent': 'Subagent session (filtered)',
      'hub.reason.no-channel': 'No channel available',
      'hub.reason.route-disabled': 'Every channel is switched off for this event',
      'hub.reason.duplicate': 'Duplicate inside the dedupe window',
      'hub.reason.disposed': 'The hub is stopping',
      'hub.reason.rate-limited': 'Channel rate limit reached',
      'hub.reason.no-device-key': 'Bark device key is missing',
      'hub.reason.pending-request': 'Waiting: an approval or question is still pending',
      'hub.reason.goal-active': 'Waiting: the active goal will continue by itself',
      'hub.reason.turn-open': 'Waiting: the turn is still open',
      'hub.reason.input-queued': 'Waiting: input is already queued',
      'hub.reason.duplicate-turn': 'This turn was already announced',
      'bark.useRelay': 'Prefer relay session link',
      'bark.useRelayDesc': 'When an installed link provider (for example DSH Relay) offers an address for this session, open it on tap. Otherwise the tap URL below is used.',
      'bark.disabledTitle': 'Bark channel is off',
      'bark.disabledDesc': 'The notification hub is running, but the Bark channel component is not active. Enable it on the dsh-notify plugin page to push notifications to your iPhone.',
    }

    /** Chinese page copy. */
    const zh = {
      nav: '通知',
      title: '通知设置',
      intro: '统一设置 DSH 何时通知你，再按渠道配置通知如何发送。上方选项卡用于切换通知中心策略和各渠道自己的设置。',
      'tabs.label': '通知设置分区',
      'tab.hub': '通知中心',
      'tab.bark': 'Bark',
      'tab.local': '本地通知',
      'load.failed': '无法读取设置',
      'load.retry': '重试',
      'status.enabled': '通知总开关已开启',
      'status.disabled': '通知总开关已关闭',
      'status.keyConfigured': '设备密钥已配置',
      'status.keyMissing': '尚未配置设备密钥',
      'basic.title': 'Bark 渠道',
      'basic.enabled': '启用通知',
      'basic.enabledDesc': '关闭后通知中心不再发起任何通知，设置页仍可正常使用。',
      'server.label': 'Bark 服务器',
      'server.desc': '默认使用官方服务器；自建 bark-server 可填写自己的地址。',
      'server.placeholder': 'https://api.day.app',
      'key.title': '设备密钥',
      'key.label': '推送密钥',
      'key.desc': '在 Bark App 首页复制推送 key 后粘贴至此。密钥保存在 DSH 凭据库中，不会写入配置文件。',
      'key.placeholder': '粘贴 Bark 推送 key',
      'key.placeholderConfigured': '已配置，输入新密钥可替换',
      'key.save': '保存密钥',
      'key.saving': '保存中…',
      'key.clear': '清除',
      'key.clearConfirm': '再次点击确认',
      'key.saved': '设备密钥已保存',
      'key.cleared': '设备密钥已清除',
      'key.savedFallback': '凭据库拒绝了写入，密钥已改存至插件配置。',
      'key.clearedFallback': '密钥已清除，但凭据库未能完成清理：',
      'key.sourceEnv': '来自环境变量',
      'key.sourceStored': '来自凭据库',
      'key.sourceConfig': '来自插件配置',
      'key.sourceNone': '未配置',
      'key.descConfig': '当前 profile 没有可用的凭据服务，密钥将保存在插件配置中，仅当前 profile 可读取。',
      'key.refHint': '凭据名',
      'key.envHint': '也可设置同名环境变量，然后重启 DSH。',
      'key.missing': '尚未配置设备密钥，通知不会发送。',
      'key.readonly': '密钥来自环境变量，无法在此修改。',
      'key.invalid': '密钥必须为连续字符，不能包含空格。',
      'key.looksLikePath': '该输入疑似为文件路径，而非 Bark 推送 key。请粘贴 Bark App 首页复制的推送 key。',
      'key.failed': '密钥保存失败',
      'test.title': '测试通知',
      'test.desc': '使用当前设置发送一条通知，确认手机可以接收。',
      'test.button': '发送测试',
      'test.sending': '发送中…',
      'test.success': '测试通知已发送，请查看 iPhone。',
      'test.failed': '发送失败',
      'test.noKey': '请先配置设备密钥。',
      'triggers.title': '事件路由',
      'triggers.desc': '按事件类型与渠道分别决定是否送达。未出现在表中的新渠道默认接收全部事件类型。',
      'triggers.event': '事件',
      'trigger.approval': '其他确认请求',
      'trigger.approvalDesc': '工具调用正在等待你的确认。',
      'trigger.review': '自动审查意见',
      'trigger.reviewDesc': '自动审查拒绝一次调用，需要你决定是否放行。',
      'trigger.escalation': '沙盒权限申请',
      'trigger.escalationDesc': '模型申请更宽的沙盒模式。',
      'trigger.question': '提问与计划确认',
      'trigger.questionDesc': 'agent 正在使用提问工具，等待你的回答。',
      'trigger.idle': '一轮结束',
      'trigger.idleDesc': '一轮工作结束，且不会自动继续。',
      'trigger.error': '运行出错',
      'trigger.errorDesc': '会话因错误停止。',
      'trigger.subagents': '包含子代理',
      'trigger.subagentsDesc': '子代理等待确认或结束时也通知；通常较为频繁，默认关闭。',
      'idle.delay': '结束通知延迟',
      'idle.delayDesc': '会话空闲达到该时长后发送通知，避免在输入过程中被打断。',
      'idle.seconds': '秒',
      'content.title': 'Bark 消息模板',
      'content.desc': '通知中心提供下方这些语义变量，Bark 渠道决定标题和正文如何呈现；留空时使用默认文案。',
      'content.titleLabel': '标题',
      'content.bodyLabel': '正文',
      'content.vars': '插入变量',
      'content.varsTarget': '插入到',
      'content.targetTitle': '标题',
      'content.targetBody': '正文',
      'content.varsHint': '先点击标题或正文，再点变量；会插入到光标处，可用 ⌘Z 或 Ctrl+Z 撤销。悬停或聚焦变量可查看说明与示例。',
      'content.varsNote': '变量在不适用的场景中为空；未知变量会原样保留。',
      'content.example': '示例',
      'content.preview': '预览',
      'content.reset': '恢复默认',
      'content.locale': '消息语言',
      'content.localeDesc': '通知中心生成场景名称和说明所用语言；已保存的模板不受影响。',
      'content.langZh': '中文',
      'content.langEn': 'English',
      'var.kindLabel': '场景名称',
      'var.kindLabelDesc': '本次通知的场景名称，随消息语言变化。',
      'var.kindLabelExample': '自动审查拦下了一项操作',
      'var.detail': '自动说明',
      'var.detailDesc': '自动生成的完整说明，包含工具名、理由或问题；默认正文就是它。',
      'var.detailExample': '自动审查未放行 bash，需要你决定是否继续。\n删除生产库里的旧数据',
      'var.sessionTitle': '会话标题',
      'var.sessionTitleDesc': '会话标题；无法获取时回退为项目目录名。',
      'var.sessionTitleExample': '重构登录流程',
      'var.project': '项目名',
      'var.projectDesc': '会话所属项目目录的名称。',
      'var.projectExample': 'dsh-notify',
      'var.cwd': '工作目录',
      'var.cwdDesc': '会话的完整工作目录。',
      'var.cwdExample': '/Users/you/Code/dsh-notify',
      'var.tool': '工具名',
      'var.toolDesc': '触发通知的工具名。',
      'var.toolExample': 'bash',
      'var.reason': '原因',
      'var.reasonDesc': '审批理由、自动审查意见或提权说明。',
      'var.reasonExample': '删除生产库里的旧数据',
      'var.question': '问题',
      'var.questionDesc': '第一个待回答的问题。',
      'var.questionExample': '迁移要使用哪个数据库？',
      'var.mode': '沙盒模式',
      'var.modeDesc': '模型申请的沙盒模式。',
      'var.modeExample': 'danger-full-access',
      'var.error': '错误',
      'var.errorDesc': '导致会话停止的错误信息。',
      'var.errorExample': '模型请求连续三次失败',
      'var.time': '时间',
      'var.timeDesc': '生成通知时的本地时间；默认模板不使用。',
      'var.timeExample': '2026-11-13 13:54',
      'var.host': '主机名',
      'var.hostDesc': '运行 DSH 的机器名。',
      'var.hostExample': 'MacBook-Pro',
      'var.turn': '轮次',
      'var.turnDesc': '当前轮次编号。',
      'var.turnExample': '4',
      'var.goal': '目标',
      'var.goalDesc': '关联目标的文本。',
      'var.goalExample': '完成通知中心',
      'style.title': 'Bark 通知样式',
      'style.level': '通知级别',
      'style.levelDesc': '普通：正常通知；时效性：可穿透专注模式；静默：仅加入通知中心；紧急：忽略静音与勿扰。',
      'style.sound': '铃声',
      'style.soundDesc': 'Bark 铃声名称（如 minuet）；留空则使用 App 默认铃声。',
      'style.group': '通知分组',
      'style.groupDesc': '同一分组的通知会在通知中心折叠显示。iOS 的分组标题固定显示 App 名称（Bark），无法修改；该设置仅决定哪些通知归为一组。',
      'style.icon': '图标',
      'style.iconDesc': 'PNG 或 JPEG 图片地址。默认使用项目图标替换 Bark 图标。需要 iOS 15 或更高版本。',
      'style.url': '点击打开',
      'style.urlDesc': '没有可用的中继会话链接，或关闭了中继链接时，点击通知打开的备用链接，支持变量；留空则仅打开 Bark。',
      'style.call': '持续响铃',
      'style.callDesc': '持续响铃 30 秒，适用于需要立即处理的事项。',
      'style.archive': '保存到历史',
      'style.archiveDesc': '在 Bark App 的历史记录中保留此通知。',
      'placeholder.optional': '可选',
      'limits.title': 'Bark 渠道限流',
      'limits.dedupe': '去重窗口',
      'limits.dedupeDesc': '同一事件在该时间窗口内的重复通知将被丢弃。',
      'limits.rate': '每分钟上限',
      'limits.rateDesc': '超出上限的通知将被丢弃，并在日志中记录一条警告。',
      'unit.seconds': '秒',
      'unit.perMinute': '条',
      'save.saving': '保存中…',
      'save.pending': '正在自动保存…',
      'save.failed': '保存失败',
      'save.invalid': '设置无效',
      'save.clean': '所有修改已保存',
      'recent.title': '最近推送',
      'recent.desc': '仅在本次 DSH 运行期间保留。',
      'recent.empty': '尚未发送过通知。',
      'recent.ok': '成功',
      'recent.fail': '失败',
      'recent.sent': '已发送',
      'recent.failed': '失败',
      'recent.skipped': '已跳过',
      'kind.approval': '确认',
      'kind.review': '自动审查',
      'kind.escalation': '权限申请',
      'kind.question': '提问',
      'kind.idle': '一轮结束',
      'kind.error': '出错',
      'kind.test': '测试',
      'level.active': '普通',
      'level.timeSensitive': '时效性',
      'level.passive': '静默',
      'level.critical': '紧急',
      'invalid.server': 'Bark 服务器必须是 http 或 https 地址。',
      'invalid.icon': '图标必须是 http 或 https 地址。',
      'invalid.template': '模板最多 4000 个字符。',
      'invalid.number': '请检查数字字段。',
      'hub.title': '通知中心策略',
      'hub.desc': '通知中心决定一次事件是否需要通知，生成一份语义通知，再交给各渠道各自呈现。渠道只负责渲染与发送。',
      'hub.noChannels': '没有启用的通知渠道组件。请在插件管理器中打开本插件的页面并启用 Bark 或本地通知组件；以后也可以接入其他渠道。',
      'hub.preview.title': '组装预览',
      'hub.preview.desc': '按已保存的配置渲染一条示例通知，不会发送。',
      'hub.preview.kind': '示例事件',
      'hub.preview.semantic': '通知中心语义',
      'hub.preview.channel': '渠道呈现',
      'hub.preview.empty': '没有渠道渲染出这条预览。',
      'hub.preview.loading': '正在渲染预览…',
      'hub.preview.failed': '预览渲染失败',
      'hub.records.title': '通知记录',
      'hub.records.desc': '每次通知由哪个事件触发、各渠道最终收到的内容。仅保存在内存中，DSH 重启后清空。',
      'hub.records.empty': '尚未发起过通知。',
      'hub.records.raised': '已触发',
      'hub.records.delivered': '已送达',
      'hub.records.partial': '部分送达',
      'hub.records.failed': '失败',
      'hub.records.blocked': '未发送',
      'hub.records.link': '链接',
      'hub.records.noContent': '没有渲染出内容。',
      'hub.reason.disabled': '通知总开关已关闭',
      'hub.reason.subagent': '子代理会话（已过滤）',
      'hub.reason.no-channel': '没有可用的渠道',
      'hub.reason.route-disabled': '所有渠道都关闭了此类事件',
      'hub.reason.duplicate': '在去重窗口内重复',
      'hub.reason.disposed': '通知中心正在停止',
      'hub.reason.rate-limited': '渠道触发限流',
      'hub.reason.no-device-key': '未配置 Bark 设备密钥',
      'hub.reason.pending-request': '等待中：还有审批或提问未处理',
      'hub.reason.goal-active': '等待中：活跃目标会自动继续',
      'hub.reason.turn-open': '等待中：本轮尚未关闭',
      'hub.reason.input-queued': '等待中：还有排队的输入',
      'hub.reason.duplicate-turn': '这一轮已经通知过',
      'bark.useRelay': '优先使用中继会话链接',
      'bark.useRelayDesc': '已安装的链接提供方（例如 DSH 中继）能为该会话提供地址时，点击通知直接打开；否则使用下方的备用链接模板。',
      'bark.disabledTitle': 'Bark 渠道未启用',
      'bark.disabledDesc': '通知中心正在运行，但 Bark 渠道组件没有启用。请到 dsh-notify 插件页面启用它，才能向 iPhone 推送通知。',
    }

    /** Page styles; every color resolves through a theme token. */
    const CSS = `
.bark-page { display:flex; flex-direction:column; gap:14px; max-width:720px; padding:2px 0 0; color:var(--dsw-alias-label-primary); }
.bark-header { display:flex; align-items:flex-start; justify-content:space-between; gap:16px; }
.bark-header-copy { display:flex; flex-direction:column; gap:4px; min-width:0; }
.bark-title { margin:0; font-size:16px; line-height:24px; font-weight:500; }
.bark-intro { margin:0; font-size:14px; line-height:22px; color:var(--dsw-alias-label-tertiary); }
.bark-pills { display:flex; flex-wrap:wrap; gap:8px; margin-top:6px; }
.bark-pill { display:inline-flex; align-items:center; gap:6px; padding:2px 10px; border-radius:999px; border:0.5px solid var(--dsw-alias-border-l2); font-size:12px; line-height:18px; color:var(--dsw-alias-label-secondary); }
.bark-pill::before { content:''; width:6px; height:6px; border-radius:50%; background:currentColor; opacity:.8; }
.bark-pill.ok { color:var(--dsw-alias-state-success-primary); }
.bark-pill.warn { color:var(--dsw-alias-state-warn-primary); }
.bark-pill.muted { color:var(--dsw-alias-label-tertiary); }
.notify-tabs { display:flex; align-items:flex-end; gap:18px; padding:0 2px; border-bottom:0.5px solid var(--dsw-alias-border-l2); overflow-x:auto; scrollbar-width:none; }
.notify-tabs::-webkit-scrollbar { display:none; }
.notify-tab { position:relative; flex:none; display:inline-flex; align-items:center; height:34px; padding:0 2px; border:none; border-radius:0; background:transparent; color:var(--dsw-alias-label-secondary); font-family:inherit; font-size:13px; line-height:20px; font-weight:400; white-space:nowrap; cursor:pointer; }
.notify-tab:hover { color:var(--dsw-alias-label-primary); }
.notify-tab[aria-selected='true'] { color:var(--dsw-alias-label-primary); font-weight:500; }
.notify-tab[aria-selected='true']::after { content:''; position:absolute; right:0; bottom:-0.5px; left:0; height:2px; border-radius:2px 2px 0 0; background:var(--dsw-alias-brand-primary); }
.notify-tab:focus-visible { outline:2px solid var(--dsw-alias-state-business-primary); outline-offset:2px; border-radius:var(--dsw-radius-sm); }
.notify-tab-panel { display:flex; flex-direction:column; gap:14px; min-width:0; }
.notify-tab-panel[hidden] { display:none; }
.bark-card { border:0.5px solid var(--dsw-alias-settings-card-stroke); background:var(--dsw-alias-settings-card-fill); border-radius:var(--dsw-radius-xl); padding:0 16px; }
.bark-card-head { padding:14px 0 2px; }
.bark-card-title { margin:0; font-size:14px; line-height:20px; font-weight:500; }
.bark-card-desc { margin:2px 0 0; font-size:12px; line-height:18px; color:var(--dsw-alias-label-secondary); }
.bark-row { display:flex; align-items:center; justify-content:space-between; gap:20px; padding:12px 0; border-bottom:0.5px solid var(--dsw-alias-border-l1); }
.bark-row:last-child { border-bottom:none; }
.bark-row-stack { flex-direction:column; align-items:stretch; gap:8px; }
.bark-row-copy { flex:1; min-width:0; }
.bark-row-label { font-size:14px; line-height:20px; }
.bark-row-desc { margin-top:2px; font-size:12px; line-height:18px; color:var(--dsw-alias-label-secondary); }
.bark-row-detail { margin-top:6px; min-width:0; }
.bark-row-control { flex:0 0 auto; display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
.bark-row-stack .bark-row-control { flex:1 1 auto; flex-direction:column; align-items:stretch; gap:8px; }
.bark-row-stack .bark-input, .bark-row-stack .bark-select { width:100%; }
.bark-actions { display:flex; flex-wrap:wrap; align-items:center; justify-content:flex-end; gap:8px; }
.bark-input, .bark-select, .bark-textarea { box-sizing:border-box; border:0.5px solid var(--dsw-alias-border-l4); border-radius:var(--dsw-radius-md); background:var(--dsw-alias-bg-layer-1); color:var(--dsw-alias-label-primary); font-family:inherit; font-size:13px; line-height:20px; padding:6px 10px; min-height:32px; }
.bark-input { width:280px; max-width:100%; }
.bark-input-small { width:92px; text-align:right; }
.bark-select { width:190px; max-width:100%; }
.bark-textarea { width:100%; resize:vertical; min-height:76px; }
.bark-input:focus-visible, .bark-select:focus-visible, .bark-textarea:focus-visible { outline:2px solid var(--dsw-alias-state-business-primary); outline-offset:0; border-color:transparent; }
.bark-input::placeholder, .bark-textarea::placeholder { color:var(--dsw-alias-label-dimmed); }
.bark-tiles { display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:8px; padding:12px 0; }
.bark-tile { display:flex; align-items:flex-start; justify-content:space-between; gap:12px; padding:10px 12px; border:0.5px solid var(--dsw-alias-border-l2); border-radius:var(--dsw-radius-md); }
.bark-tile-copy { min-width:0; }
.bark-tile-label { font-size:13px; line-height:19px; }
.bark-tile-desc { margin-top:2px; font-size:12px; line-height:17px; color:var(--dsw-alias-label-secondary); }
.bark-vars { padding:12px 0; border-bottom:0.5px solid var(--dsw-alias-border-l1); }
.bark-vars-head { display:flex; align-items:baseline; justify-content:space-between; gap:12px; flex-wrap:wrap; }
.bark-vars-title { font-size:13px; line-height:19px; }
.bark-vars-target { font-size:12px; line-height:18px; color:var(--dsw-alias-label-tertiary); }
.bark-vars-target strong { font-weight:500; color:var(--dsw-alias-label-secondary); }
.bark-chips { display:flex; flex-wrap:wrap; gap:6px; margin-top:8px; }
.bark-chip { border:0.5px solid var(--dsw-alias-border-l2); border-radius:999px; background:transparent; color:var(--dsw-alias-label-secondary); font-family:inherit; font-size:12px; line-height:18px; padding:2px 9px; cursor:pointer; }
.bark-chip:hover { background:var(--dsw-alias-interactive-bg-hover); color:var(--dsw-alias-label-primary); }
.bark-chip[data-active='true'] { border-color:var(--dsw-alias-state-business-primary); color:var(--dsw-alias-label-primary); }
.bark-chip:focus-visible { outline:2px solid var(--dsw-alias-state-business-primary); outline-offset:1px; }
.bark-var { display:inline-flex; }
.bark-var-card { position:fixed; z-index:80; box-sizing:border-box; width:280px; max-width:calc(100vw - 16px); display:flex; flex-direction:column; gap:6px; padding:10px 12px; border:0.5px solid var(--dsw-alias-border-l3); border-radius:var(--dsw-radius-lg); background:var(--dsw-alias-settings-card-fill); box-shadow:var(--dsw-shadow-lv2); pointer-events:none; }
.bark-var-card-head { display:flex; align-items:baseline; justify-content:space-between; gap:8px; }
.bark-var-card-name { font-size:13px; line-height:19px; font-weight:500; color:var(--dsw-alias-label-primary); }
.bark-var-card-desc { margin:0; font-size:12px; line-height:18px; color:var(--dsw-alias-label-secondary); }
.bark-var-example { display:flex; flex-direction:column; gap:2px; padding:6px 8px; border:0.5px solid var(--dsw-alias-border-l2); border-radius:var(--dsw-radius-md); background:var(--dsw-alias-bg-layer-1); }
.bark-var-example-label { font-size:11px; line-height:16px; color:var(--dsw-alias-label-tertiary); }
.bark-var-example-value { font-size:12px; line-height:18px; white-space:pre-wrap; word-break:break-word; color:var(--dsw-alias-label-primary); }
.bark-visually-hidden { position:absolute; width:1px; height:1px; margin:-1px; padding:0; overflow:hidden; clip:rect(0 0 0 0); white-space:nowrap; border:0; }
.bark-vars-note { margin-top:6px; }
.bark-content-tail { padding:12px 0; }
.bark-content-actions { display:flex; justify-content:flex-end; margin-top:8px; }
.bark-preview { padding:10px 12px; border:0.5px dashed var(--dsw-alias-border-l3); border-radius:var(--dsw-radius-md); background:var(--dsw-alias-bg-layer-1); }
.bark-preview-label { font-size:12px; line-height:18px; color:var(--dsw-alias-label-tertiary); margin-bottom:6px; }
.bark-preview-title { font-size:14px; line-height:20px; font-weight:500; }
.bark-preview-body { margin:6px 0 0; font-family:inherit; font-size:13px; line-height:20px; white-space:pre-wrap; word-break:break-word; color:var(--dsw-alias-label-secondary); }
.bark-switch { position:relative; flex:0 0 auto; width:36px; height:20px; padding:2px; border:0; border-radius:999px; background:var(--dsw-alias-border-l3); cursor:pointer; }
.bark-switch[aria-checked='true'] { background:var(--dsw-alias-brand-primary); }
.bark-switch:disabled { opacity:.5; cursor:default; }
.bark-switch:focus-visible { outline:2px solid var(--dsw-alias-state-business-primary); outline-offset:2px; }
.bark-switch-thumb { display:block; width:16px; height:16px; border-radius:50%; background:var(--dsw-alias-label-primary-foreground); transition:transform 120ms ease; }
.bark-switch[aria-checked='true'] .bark-switch-thumb { transform:translateX(16px); }
.bark-btn { box-sizing:border-box; display:inline-flex; align-items:center; justify-content:center; height:32px; padding:0 12px; border:none; border-radius:var(--dsw-radius-md); background:transparent; color:var(--dsw-alias-label-primary); font-family:inherit; font-size:13px; line-height:20px; text-align:center; vertical-align:middle; cursor:pointer; }
.bark-btn:hover:not(:disabled) { background:var(--dsw-alias-interactive-bg-hover); }
.bark-btn:disabled { opacity:.4; cursor:not-allowed; }
.bark-btn.danger { color:var(--dsw-alias-state-error-primary); }
.bark-btn.small { height:28px; padding:0 10px; font-size:12px; }
.bark-btn-swap { display:inline-grid; align-items:center; justify-items:center; }
.bark-btn-swap > span { grid-area:1 / 1; white-space:nowrap; }
.bark-btn-swap .bark-btn-label-hidden { visibility:hidden; }
.bark-notice { font-size:12px; line-height:18px; white-space:pre-wrap; overflow-wrap:anywhere; }
.bark-notice.success { color:var(--dsw-alias-state-success-primary); }
.bark-notice.warn { color:var(--dsw-alias-state-warn-primary); }
.bark-notice.error { color:var(--dsw-alias-state-error-primary); }
.bark-hint { font-size:12px; line-height:18px; color:var(--dsw-alias-label-tertiary); }
.bark-warn { color:var(--dsw-alias-state-warn-primary); }
.bark-code { font-family:var(--dsw-alias-font-mono, ui-monospace, SFMono-Regular, monospace); font-size:12px; }
.bark-footer { display:flex; align-items:center; gap:12px; padding-top:12px; border-top:0.5px solid var(--dsw-alias-border-l1); }
.bark-recent { list-style:none; margin:0; padding:0; }
.bark-recent-item { display:flex; align-items:baseline; gap:10px; padding:6px 0; border-bottom:0.5px solid var(--dsw-alias-border-l1); font-size:12px; line-height:18px; }
.bark-recent-item:last-child { border-bottom:none; }
.bark-recent-time { color:var(--dsw-alias-label-tertiary); font-variant-numeric:tabular-nums; }
.bark-recent-kind { color:var(--dsw-alias-label-primary); }
.bark-recent-ok { color:var(--dsw-alias-state-success-primary); }
.bark-recent-fail { color:var(--dsw-alias-state-error-primary); }
.bark-recent-error { color:var(--dsw-alias-label-secondary); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.bark-recent-counts { display:flex; flex-wrap:wrap; gap:12px; margin:8px 0 0; font-size:12px; line-height:18px; color:var(--dsw-alias-label-tertiary); }
.bark-loading { padding:12px 0; font-size:14px; line-height:22px; color:var(--dsw-alias-label-secondary); }
.bark-error-box { border:0.5px solid var(--dsw-alias-state-error-primary); border-radius:var(--dsw-radius-md); padding:12px; font-size:13px; line-height:20px; white-space:pre-wrap; }
.bark-error-box .bark-btn { margin-top:8px; }
.bark-btn-link { color:var(--dsw-alias-label-primary); text-decoration:none; }
.notify-matrix { display:flex; flex-direction:column; margin:10px 0 2px; }
.notify-matrix-row { display:flex; align-items:center; gap:8px; min-height:40px; padding:4px 0; border-bottom:0.5px solid var(--dsw-alias-border-l1); }
.notify-matrix-row:last-child { border-bottom:none; }
.notify-matrix-row.notify-matrix-head { min-height:28px; color:var(--dsw-alias-label-tertiary); font-size:12px; }
.notify-matrix-label { flex:1; min-width:0; font-size:13px; line-height:19px; }
.notify-matrix-channel { width:72px; flex:none; text-align:center; font-size:12px; line-height:18px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.notify-matrix-cell { width:72px; flex:none; display:flex; align-items:center; justify-content:center; }
.notify-preview { display:flex; flex-direction:column; gap:10px; padding-top:8px; }
.notify-preview-block { display:flex; flex-direction:column; gap:4px; padding:10px 12px; border:0.5px solid var(--dsw-alias-border-l2); border-radius:var(--dsw-radius-md); }
.notify-preview-label { font-size:12px; line-height:18px; color:var(--dsw-alias-label-tertiary); }
.notify-preview-title { font-size:13px; line-height:20px; font-weight:500; }
.notify-preview-url { font-size:12px; line-height:18px; word-break:break-all; }
.notify-traces { list-style:none; margin:0; padding:0; }
.notify-trace { padding:10px 0; border-bottom:0.5px solid var(--dsw-alias-border-l1); font-size:12px; line-height:18px; }
.notify-trace:last-child { border-bottom:none; }
.notify-trace-head { display:flex; flex-wrap:wrap; align-items:baseline; gap:8px; }
.notify-trace-time { color:var(--dsw-alias-label-tertiary); font-variant-numeric:tabular-nums; }
.notify-trace-kind { color:var(--dsw-alias-label-primary); font-weight:500; }
.notify-trace-session { color:var(--dsw-alias-label-secondary); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; min-width:0; flex:1; }
.notify-trace-status { color:var(--dsw-alias-label-secondary); }
.notify-trace-status.sent { color:var(--dsw-alias-state-success-primary); }
.notify-trace-status.failed { color:var(--dsw-alias-state-error-primary); }
.notify-trace-channel { margin:6px 0 0 12px; padding-left:10px; border-left:2px solid var(--dsw-alias-border-l2); }
.notify-trace-channel-head { display:flex; flex-wrap:wrap; gap:6px; color:var(--dsw-alias-label-secondary); }
.notify-trace-channel-title { color:var(--dsw-alias-label-primary); font-weight:500; }
.notify-trace-channel-body { margin:2px 0 0; white-space:pre-wrap; word-break:break-word; font:inherit; color:var(--dsw-alias-label-secondary); }
.notify-trace-channel-url { word-break:break-all; color:var(--dsw-alias-label-tertiary); }
.notify-hint-box { padding:10px 12px; border:0.5px solid var(--dsw-alias-border-l2); border-radius:var(--dsw-radius-md); color:var(--dsw-alias-label-secondary); font-size:13px; line-height:20px; }
.notify-counts { display:flex; flex-wrap:wrap; gap:12px; margin:8px 0 0; font-size:12px; line-height:18px; color:var(--dsw-alias-label-tertiary); }
@media (max-width: 620px) {
  .bark-tiles { grid-template-columns:1fr; }
  .bark-row { align-items:flex-start; flex-direction:column; gap:8px; }
  .bark-row-control { width:100%; }
  .bark-input, .bark-select { width:100%; }
  .bark-footer { align-items:flex-start; flex-direction:column; }
}
`

    /**
     * Call one Host route below `/api/notify` or `/api/bark`.
     * @param {string} url - relative routes path.
     * @param {{ method?: string, body?: unknown, timeout?: number }} [options] - request options.
     * @returns {Promise<any>} decoded response.
     */
    async function request(url, { method = 'GET', body, timeout = 15_000 } = {}) {
      const response = await fetch(url, {
        method,
        headers: body === undefined
          ? { accept: 'application/json' }
          : { accept: 'application/json', 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
        cache: 'no-store',
        signal: AbortSignal.timeout(timeout),
      })
      let payload
      try {
        payload = await response.json()
      } catch {
        payload = undefined
      }
      if (!response.ok) {
        const error = new Error(payload?.message ?? `HTTP ${response.status}`)
        error.code = payload?.code
        error.status = response.status
        error.payload = payload
        throw error
      }
      return payload
    }
    const api = (path, options) => request(`${API}/${path}`, options)
    const barkApi = (path, options) => request(`${BARK_API}/${path}`, options)

    /** Wait between save retries while the Host entry restarts. */
    function delay(ms) {
      return new Promise(resolve => setTimeout(resolve, ms))
    }

    /** Copy the per-channel routing table into plain, complete form state. */
    function cloneRoutes(routes) {
      return Object.fromEntries(Object.entries(routes ?? {}).map(([channelId, values]) => [
        channelId,
        Object.fromEntries(Object.entries(values ?? {}).map(([kind, enabled]) => [kind, enabled !== false])),
      ]))
    }

    /** Convert the hub and Bark documents into one editable form state. */
    function toForm(hubConfig, barkConfig) {
      const hub = hubConfig ?? {}
      const bark = barkConfig ?? {}
      return {
        enabled: hub.enabled === true,
        server: typeof bark.server === 'string' ? bark.server : '',
        messageLocale: hub.messageLocale === 'en' ? 'en' : 'zh',
        routes: cloneRoutes(hub.routes),
        notifySubagents: hub.notifySubagents === true,
        idleDelaySeconds: String(Math.round((Number(hub.idleDelayMs) || 0) / 1000)),
        titleTemplate: typeof bark.titleTemplate === 'string' ? bark.titleTemplate : '',
        bodyTemplate: typeof bark.bodyTemplate === 'string' ? bark.bodyTemplate : '',
        level: typeof bark.level === 'string' ? bark.level : 'active',
        sound: typeof bark.sound === 'string' ? bark.sound : '',
        group: typeof bark.group === 'string' ? bark.group : '',
        icon: typeof bark.icon === 'string' ? bark.icon : '',
        urlTemplate: typeof bark.urlTemplate === 'string' ? bark.urlTemplate : '',
        useRelayLink: bark.useRelayLink !== false,
        call: bark.call === true,
        isArchive: bark.isArchive !== false,
        dedupeSeconds: String(Math.round((Number(hub.dedupeWindowMs) || 0) / 1000)),
        maxPerMinute: String(Number(bark.maxPerMinute) || 12),
      }
    }

    /** Clamp one numeric form field. */
    function numberInRange(value, fallback, min, max) {
      const parsed = Number(value)
      if (!Number.isFinite(parsed)) return fallback
      return Math.min(max, Math.max(min, parsed))
    }

    /** Convert the hub fields of editable state into the hub configuration shape. */
    function toNotifyConfig(form) {
      return {
        enabled: form.enabled,
        messageLocale: form.messageLocale,
        routes: cloneRoutes(form.routes),
        notifySubagents: form.notifySubagents,
        idleDelayMs: Math.round(numberInRange(form.idleDelaySeconds, 60, 0, 600) * 1000),
        dedupeWindowMs: Math.round(numberInRange(form.dedupeSeconds, 3, 0, 600) * 1000),
      }
    }

    /** Convert the Bark channel fields of editable state into its configuration shape. */
    function toBarkConfig(form) {
      return {
        server: form.server.trim(),
        titleTemplate: form.titleTemplate,
        bodyTemplate: form.bodyTemplate,
        level: form.level,
        sound: form.sound.trim(),
        group: form.group.trim(),
        icon: form.icon.trim(),
        urlTemplate: form.urlTemplate,
        useRelayLink: form.useRelayLink,
        call: form.call,
        isArchive: form.isArchive,
        maxPerMinute: Math.round(numberInRange(form.maxPerMinute, 12, 1, 120)),
      }
    }

    /** Compare two form states by value. */
    function sameForm(left, right) {
      return JSON.stringify(left) === JSON.stringify(right)
    }

    /** Compare two form states by the configuration they would store. */
    function sameConfig(left, right) {
      return JSON.stringify(toNotifyConfig(left)) === JSON.stringify(toNotifyConfig(right))
        && JSON.stringify(toBarkConfig(left)) === JSON.stringify(toBarkConfig(right))
    }

    /**
     * Write one configuration, retrying while the restart it triggers is in
     * flight: the Host answers before persisting, then re-registers its routes.
     * A rejected setting is final and is not retried.
     * @param {string} base - route base (`api/notify` or `api/bark`).
     * @param {object} config - validated configuration.
     * @returns {Promise<any>} the Host response.
     */
    async function submitConfig(base, config) {
      let lastError
      for (let attempt = 0; attempt <= SAVE_RETRY_DELAYS_MS.length; attempt += 1) {
        try {
          return await request(`${base}/config`, { method: 'POST', body: { config } })
        } catch (error) {
          lastError = error
          const status = error?.status
          const transient = status === undefined || status === 404 || status >= 500
          if (!transient || attempt === SAVE_RETRY_DELAYS_MS.length) throw error
          await delay(SAVE_RETRY_DELAYS_MS[attempt])
        }
      }
      throw lastError
    }

    /** Localize the clock of one recent delivery. */
    function formatClock(epoch) {
      if (!Number.isFinite(epoch)) return ''
      const date = new Date(epoch)
      const pad = value => String(value).padStart(2, '0')
      return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
    }

    /** Validate the editable form before it reaches the Host. */
    function validateForm(form, t) {
      const server = form.server.trim()
      try {
        const parsed = new URL(server)
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return t('invalid.server')
      } catch {
        return t('invalid.server')
      }
      const icon = form.icon.trim()
      if (icon !== '') {
        try {
          const parsed = new URL(icon)
          if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return t('invalid.icon')
        } catch {
          return t('invalid.icon')
        }
      }
      if (form.titleTemplate.length > 4000 || form.bodyTemplate.length > 4000) return t('invalid.template')
      return undefined
    }

    /** One labelled settings row. */
    function Row({ label, description, children, stack = false, detail, busy = false }) {
      return h('div', { className: stack ? 'bark-row bark-row-stack' : 'bark-row' },
        h('div', { className: 'bark-row-copy' },
          h('div', { className: 'bark-row-label' }, label),
          description !== undefined ? h('div', { className: 'bark-row-desc' }, description) : null,
          detail === undefined
            ? null
            : h('div', { className: 'bark-row-detail', 'aria-busy': busy ? 'true' : undefined }, detail)),
        h('div', { className: 'bark-row-control' }, children))
    }

    /** One card section with a heading. */
    function Card({ title, description, children }) {
      return h('section', { className: 'bark-card' },
        h('div', { className: 'bark-card-head' },
          h('h3', { className: 'bark-card-title' }, title),
          description !== undefined ? h('p', { className: 'bark-card-desc' }, description) : null),
        children)
    }

    /** Accessible on/off switch. */
    function Switch({ checked, label, disabled = false, onChange }) {
      return h('button', {
        type: 'button',
        role: 'switch',
        'aria-checked': checked ? 'true' : 'false',
        'aria-label': label,
        className: 'bark-switch',
        disabled,
        onClick: () => { onChange(!checked) },
      }, h('span', { className: 'bark-switch-thumb' }))
    }

    /** One template variable chip; clicking it inserts, hovering opens a sample. */
    function VariableChip({ name, label, description, example, exampleLabel, active, onOpen, onClose, onInsert }) {
      const buttonRef = useRef(null)
      const token = `{${name}}`
      const descriptionId = `bark-var-desc-${name}`
      const open = useCallback(() => {
        if (buttonRef.current !== null) onOpen(name, buttonRef.current)
      }, [name, onOpen])

      return h('div', {
        className: 'bark-var',
        onMouseEnter: open,
        onMouseLeave: () => onClose(name),
      },
      h('button', {
        ref: buttonRef,
        type: 'button',
        className: 'bark-chip',
        'data-active': active ? 'true' : undefined,
        'aria-describedby': descriptionId,
        onMouseDown: event => event.preventDefault(),
        onFocus: open,
        onBlur: () => onClose(name),
        onClick: () => {
          onInsert(name)
          onClose(name)
        },
      }, label),
      h('span', {
        id: descriptionId,
        className: 'bark-visually-hidden',
      }, `${label} (${token}). ${description} ${exampleLabel}: ${example}`))
    }

    /** One inline notice line. */
    function Notice({ kind = 'success', children }) {
      return h('div', { className: `bark-notice ${kind}`, role: 'status' }, children)
    }

    /**
     * Hub-wide policy that applies before a channel is selected. Per-channel
     * delivery settings live in that channel's own tab.
     */
    function NotifyHubPolicyCard({ form, update, t }) {
      return h(Card, { title: t('hub.title'), description: t('hub.desc') },
        h(Row, { label: t('basic.enabled'), description: t('basic.enabledDesc') },
          h(Switch, {
            checked: form.enabled,
            label: t('basic.enabled'),
            onChange: value => update({ enabled: value }),
          })),
        h(Row, { label: t('content.locale'), description: t('content.localeDesc') },
          h('select', {
            className: 'bark-select',
            value: form.messageLocale,
            'aria-label': t('content.locale'),
            onChange: event => update({ messageLocale: event.target.value }),
          },
          h('option', { value: 'zh' }, t('content.langZh')),
          h('option', { value: 'en' }, t('content.langEn')))),
        h(Row, { label: t('trigger.subagents'), description: t('trigger.subagentsDesc') },
          h(Switch, {
            checked: form.notifySubagents,
            label: t('trigger.subagents'),
            onChange: value => update({ notifySubagents: value }),
          })),
        h(Row, { label: t('idle.delay'), description: t('idle.delayDesc') },
          h('input', {
            className: 'bark-input bark-input-small',
            type: 'number',
            min: 0,
            max: 600,
            step: 1,
            value: form.idleDelaySeconds,
            'aria-label': t('idle.delay'),
            onChange: event => update({ idleDelaySeconds: event.target.value }),
          }),
          h('span', { className: 'bark-hint' }, t('idle.seconds'))),
        h(Row, { label: t('limits.dedupe'), description: t('limits.dedupeDesc') },
          h('input', {
            className: 'bark-input bark-input-small',
            type: 'number',
            min: 0,
            max: 600,
            step: 1,
            value: form.dedupeSeconds,
            'aria-label': t('limits.dedupe'),
            onChange: event => update({ dedupeSeconds: event.target.value }),
          }),
          h('span', { className: 'bark-hint' }, t('unit.seconds'))))
    }

    /**
     * Event-by-channel routing matrix. The channel columns come from the
     * host's live registry, so a channel added by another component appears
     * here without a client change.
     */
    function NotifyRoutingCard({ form, update, channels, t }) {
      const setRoute = (channelId, kind, value) => update({
        routes: {
          ...form.routes,
          [channelId]: { ...(form.routes?.[channelId] ?? {}), [kind]: value },
        },
      })
      return h(Card, { title: t('triggers.title'), description: t('triggers.desc') },
        channels.length === 0
          ? h('div', { className: 'notify-hint-box' }, t('hub.noChannels'))
          : h('div', { className: 'notify-matrix' },
            h('div', { className: 'notify-matrix-row notify-matrix-head' },
              h('span', { className: 'notify-matrix-label' }, t('triggers.event')),
              ...channels.map(channel => h('span', { key: channel.id, className: 'notify-matrix-channel', title: channel.label }, channel.label))),
            ...KINDS.map(kind => h('div', { key: kind, className: 'notify-matrix-row' },
              h('span', { className: 'notify-matrix-label', title: t(`trigger.${kind}Desc`) }, t(`trigger.${kind}`)),
              ...channels.map(channel => h('span', { key: channel.id, className: 'notify-matrix-cell' },
                h(Switch, {
                  checked: form.routes?.[channel.id]?.[kind] !== false,
                  label: `${channel.label}: ${t(`trigger.${kind}`)}`,
                  onChange: value => setRoute(channel.id, kind, value),
                })))))))
    }

    /** Preview the semantic notification and every channel's current view. */
    function HubPreviewCard({ t, refreshKey }) {
      const [kind, setKind] = useState('review')
      const [preview, setPreview] = useState(undefined)
      const [error, setError] = useState(undefined)
      useEffect(() => {
        let cancelled = false
        setPreview(undefined)
        setError(undefined)
        api('preview', { method: 'POST', body: { kind } }).then((result) => {
          if (!cancelled) setPreview(result)
        }).catch((caught) => {
          if (!cancelled) setError(caught.message)
        })
        return () => { cancelled = true }
      }, [kind, refreshKey])
      return h(Card, { title: t('hub.preview.title'), description: t('hub.preview.desc') },
        h(Row, { label: t('hub.preview.kind') },
          h('select', {
            className: 'bark-select',
            value: kind,
            'aria-label': t('hub.preview.kind'),
            onChange: event => setKind(event.target.value),
          }, ...KINDS.map(item => h('option', { key: item, value: item }, t(`kind.${item}`))))),
        error === undefined ? null : h(Notice, { kind: 'error' }, `${t('hub.preview.failed')}\n${error}`),
        preview === undefined
          ? (error === undefined ? h('div', { className: 'bark-loading' }, t('hub.preview.loading')) : null)
          : h('div', { className: 'notify-preview' },
            h('div', { className: 'notify-preview-block' },
              h('div', { className: 'notify-preview-label' }, t('hub.preview.semantic')),
              h('div', { className: 'notify-preview-title' }, preview.notification.title),
              h('pre', { className: 'bark-preview-body' }, preview.notification.body)),
            ...preview.channels.map(channel => h('div', { key: channel.id, className: 'notify-preview-block' },
              h('div', { className: 'notify-preview-label' }, `${t('hub.preview.channel')} · ${channel.label}`),
              channel.ok !== true
                ? h('div', { className: 'bark-warn' }, channel.error ?? t('hub.records.noContent'))
                : h(React.Fragment, null,
                  h('div', { className: 'notify-preview-title' }, channel.title ?? ''),
                  h('pre', { className: 'bark-preview-body' }, channel.body ?? ''),
                  channel.url ? h('div', { className: 'notify-preview-url' }, `${t('hub.records.link')}: ${channel.url}`) : null))),
            preview.channels.length === 0 ? h('div', { className: 'bark-hint' }, t('hub.preview.empty')) : null))
    }

    /** Recent in-memory traces: gate decisions, per-channel rendering, outcomes. */
    function TraceList({ status, t }) {
      const recent = Array.isArray(status?.recent) ? status.recent : []
      const counters = status?.counters ?? {}
      const reasonText = (reason) => {
        if (typeof reason !== 'string' || reason === '') return ''
        const key = `hub.reason.${reason}`
        const text = t(key)
        return text === key ? reason : text
      }
      const statusLabel = (value) => {
        if (value === 'delivered') return t('hub.records.delivered')
        if (value === 'partial') return t('hub.records.partial')
        if (value === 'failed') return t('hub.records.failed')
        return t('hub.records.blocked')
      }
      return h(Card, { title: t('hub.records.title'), description: t('hub.records.desc') },
        h('div', { className: 'bark-recent-counts notify-counts' },
          ...['raised', 'delivered', 'partial', 'failed', 'blocked'].map(key => h('span', { key }, `${t(`hub.records.${key}`)} ${Number(counters[key]) || 0}`))),
        recent.length === 0
          ? h('div', { className: 'bark-recent-item' }, h('span', { className: 'bark-hint' }, t('hub.records.empty')))
          : h('ul', { className: 'notify-traces' },
            ...recent.slice(0, 20).map((trace, index) => h('li', { key: trace.id ?? `${trace.at}-${index}`, className: 'notify-trace' },
              h('div', { className: 'notify-trace-head' },
                h('span', { className: 'notify-trace-time' }, formatClock(trace.at)),
                h('span', { className: 'notify-trace-kind' }, t(`kind.${trace.kind}`)),
                h('span', { className: `notify-trace-status ${trace.status}` }, statusLabel(trace.status)),
                trace.sessionTitle ? h('span', { className: 'notify-trace-session' }, trace.sessionTitle) : null),
              trace.reason ? h('div', { className: 'bark-hint' }, reasonText(trace.reason)) : null,
              ...(Array.isArray(trace.channels) ? trace.channels : []).map(channel => h('div', { key: channel.id, className: 'notify-trace-channel' },
                h('div', { className: 'notify-trace-channel-head' },
                  h('span', { className: 'notify-trace-channel-title' }, channel.label ?? channel.id),
                  h('span', { className: `notify-trace-status ${channel.status === 'sent' ? 'sent' : channel.status === 'failed' ? 'failed' : 'blocked'}` },
                    channel.status === 'sent' ? t('recent.ok') : channel.status === 'failed' ? t('recent.fail') : t('hub.records.blocked')),
                  channel.reason ? h('span', null, reasonText(channel.reason)) : null,
                  channel.error ? h('span', { className: 'bark-warn' }, channel.error) : null),
                channel.title ? h('div', { className: 'notify-trace-channel-title' }, channel.title) : null,
                channel.body ? h('pre', { className: 'notify-trace-channel-body' }, channel.body) : null,
                channel.url ? h('div', { className: 'notify-trace-channel-url' }, `${t('hub.records.link')}: ${channel.url}`) : null))))) )
    }

    /** The settings page. */
    function NotifyPage(props) {
      const t = props.t
      const [phase, setPhase] = useState('loading')
      const [loadError, setLoadError] = useState(undefined)
      const [data, setData] = useState(undefined)
      const [form, setForm] = useState(undefined)
      const [savedForm, setSavedForm] = useState(undefined)
      const [keyDraft, setKeyDraft] = useState('')
      const [keyBusy, setKeyBusy] = useState(false)
      const [keyNotice, setKeyNotice] = useState(undefined)
      const [clearArmed, setClearArmed] = useState(false)
      const [saving, setSaving] = useState(false)
      const [notice, setNotice] = useState(undefined)
      const [testing, setTesting] = useState(false)
      const [testResult, setTestResult] = useState(undefined)
      const [preview, setPreview] = useState(undefined)
      const [insertTarget, setInsertTarget] = useState('body')
      const [variableHint, setVariableHint] = useState(undefined)
      const [activeTab, setActiveTab] = useState('hub')
      const tabsId = useId()
      const tabRefs = useRef({})
      const titleRef = useRef(null)
      const bodyRef = useRef(null)
      const variableCardRef = useRef(null)
      // The last title/body field to hold a caret, used when the click happens
      // while focus sits somewhere else in the page.
      const lastFieldRef = useRef(null)
      const selectionRef = useRef({ title: null, body: null })
      const insertTargetRef = useRef(insertTarget)
      // Mirrors of the editable state for the debounced writer and for the
      // write still owed when the section unmounts.
      const formRef = useRef(form)
      const savedFormRef = useRef(savedForm)
      const savingRef = useRef(false)
      const failedFormRef = useRef(undefined)
      const mountedRef = useRef(true)
      const barkAvailableRef = useRef(false)
      formRef.current = form
      savedFormRef.current = savedForm
      insertTargetRef.current = insertTarget
      barkAvailableRef.current = data?.bark !== null && data?.bark !== undefined

      const load = useCallback(async (options) => {
        const keepForm = options === true
        setPhase(current => current === 'ready' ? current : 'loading')
        try {
          const next = await api('config')
          let bark = null
          try {
            bark = await barkApi('config')
          } catch (error) {
            // The Bark component is a separate row; its routes vanish when a
            // user switches that component off. The hub page still loads.
            if (error?.status !== 404) throw error
          }
          const merged = {
            hub: { config: next.config, defaults: next.defaults },
            bark,
            status: next.status,
            key: bark?.key ?? { configured: false, source: null, writable: true },
            deviceKeyRef: bark?.deviceKeyRef ?? 'DSH_NOTIFY_BARK_DEVICE_KEY',
            variables: bark?.variables ?? VARIABLES,
            barkDefaults: bark?.defaults ?? {},
          }
          setData(merged)
          barkAvailableRef.current = bark !== null
          if (!keepForm) {
            const nextForm = toForm(next.config, bark?.config)
            setForm(nextForm)
            setSavedForm(nextForm)
          }
          setLoadError(undefined)
          setPhase('ready')
        } catch (error) {
          setLoadError(error)
          setPhase('error')
        }
      }, [])

      useEffect(() => { void load() }, [load])

      // Traces and counters update while the page is open; the form is never
      // replaced by polling, so an unsaved edit is not lost.
      const pageReady = phase === 'ready'
      useEffect(() => {
        if (!pageReady) return undefined
        let cancelled = false
        const timer = setInterval(() => {
          api('status').then((result) => {
            if (!cancelled) setData(current => (current === undefined ? current : { ...current, status: result.status }))
          }).catch(() => {})
        }, 2200)
        return () => { cancelled = true; clearInterval(timer) }
      }, [pageReady])

      // The preview follows the templates and the push language, not the rest
      // of the form, so typing in an unrelated field costs no request.
      const previewTitle = form === undefined ? '' : form.titleTemplate
      const previewBody = form === undefined ? '' : form.bodyTemplate
      const previewLocale = form === undefined ? 'zh' : form.messageLocale
      // The Host composes the preview with the hub's saved message language;
      // refresh once a hub save has adopted the edited language.
      const previewSavedLocale = data?.hub?.config?.messageLocale
      useEffect(() => {
        if (form === undefined || data?.bark === null || data?.bark === undefined) return undefined
        let cancelled = false
        const timer = setTimeout(() => {
          barkApi('preview', {
            method: 'POST',
            body: { titleTemplate: previewTitle, bodyTemplate: previewBody },
          }).then((result) => {
            if (!cancelled) setPreview(result)
          }).catch(() => {})
        }, 260)
        return () => {
          cancelled = true
          clearTimeout(timer)
        }
      }, [previewTitle, previewBody, previewLocale, previewSavedLocale, form === undefined, data?.bark === null || data?.bark === undefined])

      // A two-step clear keeps a stray click from deleting the credential.
      useEffect(() => {
        if (!clearArmed) return undefined
        const timer = setTimeout(() => setClearArmed(false), 4000)
        return () => clearTimeout(timer)
      }, [clearArmed])

      const update = useCallback((patch) => {
        setForm(current => (current === undefined ? current : { ...current, ...patch }))
        setNotice(undefined)
      }, [])

      const rememberSelection = useCallback((field) => {
        const element = field === 'title' ? titleRef.current : bodyRef.current
        if (element === null || typeof element.selectionStart !== 'number') return
        selectionRef.current[field] = {
          start: element.selectionStart,
          end: typeof element.selectionEnd === 'number' ? element.selectionEnd : element.selectionStart,
        }
      }, [])

      const focusVariableTarget = useCallback((field) => {
        lastFieldRef.current = field
        setInsertTarget(field)
        rememberSelection(field)
      }, [rememberSelection])

      // Insert at the caret through the browser's own editing command so the
      // change lands on the native undo stack; React then adopts the DOM value.
      const insertVariable = useCallback((name) => {
        const current = formRef.current
        if (current === undefined) return
        const active = document.activeElement
        const field = active === titleRef.current
          ? 'title'
          : active === bodyRef.current
            ? 'body'
            : insertTargetRef.current
        const element = field === 'title' ? titleRef.current : bodyRef.current
        if (element === null) return
        const previous = field === 'title' ? current.titleTemplate : current.bodyTemplate
        const lastField = lastFieldRef.current
        if (active !== element) {
          const remembered = lastField === field ? selectionRef.current[field] : null
          const start = Math.min(remembered === null ? previous.length : remembered.start, previous.length)
          const end = Math.min(Math.max(remembered === null ? start : remembered.end, start), previous.length)
          element.focus()
          try {
            // Restore the caret the field last held; a field that never held
            // focus gets the token appended instead of landing at offset zero.
            element.setSelectionRange(start, end)
          } catch {
            // Not a text control; nothing to place.
          }
        }
        const token = `{${name}}`
        let inserted = false
        try {
          inserted = document.execCommand('insertText', false, token) === true
        } catch {
          inserted = false
        }
        let next = element.value
        // A successful replacement can leave the value unchanged when the
        // selected text already equals the token; branch on the command result,
        // not on the value, or that click would insert a second copy.
        if (inserted !== true && next === previous) {
          // The editing command is unavailable or refused; insert directly.
          // Only this fallback loses the native undo entry.
          const start = typeof element.selectionStart === 'number' ? element.selectionStart : previous.length
          const end = typeof element.selectionEnd === 'number' ? element.selectionEnd : start
          element.setRangeText(token, start, end, 'end')
          next = element.value
        }
        if (next !== previous) {
          update(field === 'title' ? { titleTemplate: next } : { bodyTemplate: next })
        }
        rememberSelection(field)
      }, [update, rememberSelection])

      const openVariableHint = useCallback((name, element) => {
        const rect = element.getBoundingClientRect()
        const viewportWidth = document.documentElement.clientWidth
        const width = Math.min(280, viewportWidth - 16)
        const left = Math.min(
          Math.max(8, rect.left + rect.width / 2 - width / 2),
          Math.max(8, viewportWidth - width - 8),
        )
        setVariableHint({
          name,
          width,
          left,
          top: 0,
          measured: false,
          anchorTop: rect.top,
          anchorBottom: rect.bottom,
        })
      }, [])

      const closeVariableHint = useCallback((name) => {
        setVariableHint((current) => {
          if (current === undefined) return current
          if (name !== undefined && current.name !== name) return current
          return undefined
        })
      }, [])

      // The card is measured before paint so a tall card flips below its chip
      // instead of running off the top of the viewport.
      useLayoutEffect(() => {
        const card = variableCardRef.current
        if (variableHint === undefined || variableHint.measured || card === null) return
        const height = card.offsetHeight
        const viewportHeight = document.documentElement.clientHeight
        const aboveSpace = variableHint.anchorTop - 8
        const belowSpace = viewportHeight - variableHint.anchorBottom - 8
        const below = aboveSpace < height && belowSpace >= aboveSpace
        const top = below
          ? Math.min(variableHint.anchorBottom + 8, Math.max(8, viewportHeight - height - 8))
          : Math.max(8, variableHint.anchorTop - height - 8)
        setVariableHint((current) => (current === undefined || current.measured
          ? current
          : { ...current, top, measured: true }))
      }, [variableHint])

      const variableHintOpen = variableHint !== undefined
      useEffect(() => {
        if (!variableHintOpen) return undefined
        const dismiss = () => setVariableHint(undefined)
        const onKeyDown = (event) => {
          if (event.key === 'Escape') dismiss()
        }
        window.addEventListener('scroll', dismiss, true)
        window.addEventListener('resize', dismiss)
        window.addEventListener('keydown', onKeyDown)
        return () => {
          window.removeEventListener('scroll', dismiss, true)
          window.removeEventListener('resize', dismiss)
          window.removeEventListener('keydown', onKeyDown)
        }
      }, [variableHintOpen])

      const saveKey = useCallback(async (clear) => {
        const candidate = keyDraft.trim()
        // The credential store keeps the submitted string verbatim; a path
        // here is a pasted value, not a reference, and can never authenticate.
        if (clear !== true && (/[\\/]/.test(candidate) || candidate.startsWith('~') || candidate.startsWith('.'))) {
          setKeyNotice({ kind: 'error', text: t('key.looksLikePath') })
          return
        }
        setKeyBusy(true)
        setKeyNotice(undefined)
        try {
          const result = clear === true
            ? await barkApi('key', { method: 'POST', body: { clear: true } })
            : await barkApi('key', { method: 'POST', body: { key: keyDraft.trim() } })
          setData(current => (current === undefined ? current : {
            ...current,
            key: result.key,
            bark: current.bark === null || current.bark === undefined ? current.bark : { ...current.bark, key: result.key },
          }))
          setKeyDraft('')
          setClearArmed(false)
          const fallbackReason = result.fallbackReason
          const fallback = fallbackReason === undefined
            ? ''
            : `\n${clear === true ? t('key.clearedFallback') : t('key.savedFallback')}\n${fallbackReason}`
          setKeyNotice({ kind: fallbackReason === undefined ? 'success' : 'warn', text: `${clear === true ? t('key.cleared') : t('key.saved')}${fallback}` })
        } catch (error) {
          const text = error.code === 'invalid-key'
            ? t('key.invalid')
            : `${t('key.failed')}\n${error.message}`
          setKeyNotice({ kind: 'error', text })
        } finally {
          setKeyBusy(false)
        }
      }, [keyDraft, t])

      const runTest = useCallback(async () => {
        setTesting(true)
        // Keep the previous result mounted while the next attempt is in
        // flight; clearing it collapses the row and makes the page jump.
        try {
          await api('test', { method: 'POST', body: { channelId: 'bark' }, timeout: 20_000 })
          setTestResult({ ok: true })
          setNotice(undefined)
        } catch (error) {
          setTestResult({
            ok: false,
            error: error.code === 'no-device-key' ? t('test.noKey') : `${t('test.failed')}\n${error.message}`,
          })
        } finally {
          setTesting(false)
          try {
            const next = await api('status')
            setData(current => (current === undefined ? current : { ...current, status: next.status }))
          } catch {
            // The status refresh is cosmetic; the test result already stands.
          }
        }
      }, [t])

      const save = useCallback(async () => {
        if (savingRef.current) return
        const submitted = formRef.current
        const saved = savedFormRef.current
        if (submitted === undefined || saved === undefined) return
        if (sameForm(submitted, saved)) return
        if (failedFormRef.current !== undefined && sameForm(submitted, failedFormRef.current)) return
        // Whitespace or numeric formatting that normalizes to the stored
        // configuration needs no write and no restart.
        if (sameConfig(submitted, saved)) {
          savedFormRef.current = submitted
          setSavedForm(submitted)
          return
        }
        const hubChanged = JSON.stringify(toNotifyConfig(submitted)) !== JSON.stringify(toNotifyConfig(saved))
        const barkAvailable = barkAvailableRef.current
        const barkChanged = barkAvailable && JSON.stringify(toBarkConfig(submitted)) !== JSON.stringify(toBarkConfig(saved))
        if (!hubChanged && !barkChanged) {
          savedFormRef.current = submitted
          setSavedForm(submitted)
          return
        }
        if (barkChanged) {
          const invalid = validateForm(submitted, t)
          if (invalid !== undefined) {
            failedFormRef.current = submitted
            setNotice({ kind: 'error', text: invalid })
            return
          }
        }
        savingRef.current = true
        setSaving(true)
        setNotice(undefined)
        try {
          if (barkChanged) {
            const result = await submitConfig(BARK_API, toBarkConfig(submitted))
            if (result?.config !== undefined) {
              setData(current => (current === undefined || current.bark === null || current.bark === undefined
                ? current
                : { ...current, bark: { ...current.bark, config: result.config } }))
            }
          }
          if (hubChanged) {
            const result = await submitConfig(API, toNotifyConfig(submitted))
            if (result?.config !== undefined) {
              setData(current => (current === undefined ? current : {
                ...current,
                hub: { ...current.hub, config: result.config },
              }))
            }
          }
          savedFormRef.current = submitted
          setSavedForm(submitted)
          failedFormRef.current = undefined
          await load(true)
        } catch (error) {
          // Keep the failed draft from retrying on every render; the next edit
          // clears the guard and tries again.
          failedFormRef.current = submitted
          const details = error.payload?.errors
          const detail = Array.isArray(details) && details.length > 0
            ? `${t('save.invalid')}\n${details[0].field} ${details[0].message}`
            : `${t('save.failed')}\n${error.message}`
          setNotice({ kind: 'error', text: detail })
        } finally {
          savingRef.current = false
          setSaving(false)
          // A section that unmounted while this write was in flight still owes
          // the edit that arrived after the submitted one.
          if (!mountedRef.current) void saveRef.current()
        }
      }, [t, load])

      // Every edit writes itself after a short quiet period, matching the
      // instant-save convention of the other settings sections.
      useEffect(() => {
        if (form === undefined || savedForm === undefined) return undefined
        if (saving || sameConfig(form, savedForm)) return undefined
        if (failedFormRef.current !== undefined && sameForm(form, failedFormRef.current)) return undefined
        const timer = setTimeout(() => { void save() }, AUTO_SAVE_DELAY_MS)
        return () => clearTimeout(timer)
      }, [form, savedForm, saving, save])

      // Leaving the section still writes the last edit; a write already in
      // flight covers the change it was given.
      const saveRef = useRef(save)
      saveRef.current = save
      useEffect(() => {
        mountedRef.current = true
        return () => {
          mountedRef.current = false
          if (savingRef.current) return
          const submitted = formRef.current
          const saved = savedFormRef.current
          if (submitted === undefined || saved === undefined) return
          if (sameConfig(submitted, saved)) return
          if (failedFormRef.current !== undefined && sameForm(submitted, failedFormRef.current)) return
          void saveRef.current()
        }
      }, [])

      if (phase === 'loading') {
        return h('div', { className: 'bark-page' },
          h('style', { dangerouslySetInnerHTML: { __html: CSS } }),
          h('div', { className: 'bark-loading' }, t('title'), '…'))
      }

      if (phase === 'error' || form === undefined || data === undefined) {
        return h('div', { className: 'bark-page' },
          h('style', { dangerouslySetInnerHTML: { __html: CSS } }),
          h('div', { className: 'bark-error-box' },
            h('div', null, `${t('load.failed')}${loadError === undefined ? '' : `\n${loadError.message}`}`),
            h('button', { type: 'button', className: 'bark-btn small', onClick: () => { void load() } }, t('load.retry'))))
      }

      const dirty = savedForm !== undefined && !sameConfig(form, savedForm)
      const key = data.key ?? { configured: false, source: null, writable: true }
      const barkReady = data.bark !== null && data.bark !== undefined
      const savedKey = savedForm === undefined ? '' : JSON.stringify({ hub: toNotifyConfig(savedForm), bark: toBarkConfig(savedForm) })
      const keySource = key.source === 'env'
        ? t('key.sourceEnv')
        : key.source === 'config' ? t('key.sourceConfig') : key.configured ? t('key.sourceStored') : t('key.sourceNone')
      const keyReadonly = key.configured && key.writable === false
      const keyDescription = key.store === 'config' ? t('key.descConfig') : t('key.desc')
      const channels = data.status?.channels ?? []
      const localAvailable = channels.some(channel => channel.id === 'local')
      const tabs = [
        { id: 'hub', label: t('tab.hub') },
        { id: 'bark', label: t('tab.bark') },
        { id: 'local', label: t('tab.local') },
      ]
      const selectTab = (id) => {
        setActiveTab(id)
        setVariableHint(undefined)
      }
      const onTabKeyDown = (event, index) => {
        let nextIndex
        if (event.key === 'ArrowRight') nextIndex = (index + 1) % tabs.length
        else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + tabs.length) % tabs.length
        else if (event.key === 'Home') nextIndex = 0
        else if (event.key === 'End') nextIndex = tabs.length - 1
        else return
        event.preventDefault()
        const next = tabs[nextIndex]
        selectTab(next.id)
        if (typeof tabRefs.current[next.id]?.focus === 'function') tabRefs.current[next.id].focus()
      }
      const tabId = id => `${tabsId}-tab-${id}`
      const panelId = id => `${tabsId}-panel-${id}`

      return h('div', { className: 'bark-page' },
        h('style', { dangerouslySetInnerHTML: { __html: CSS } }),

        h('header', { className: 'bark-header' },
          h('div', { className: 'bark-header-copy' },
            h('h2', { className: 'bark-title' }, t('title')),
            h('p', { className: 'bark-intro' }, t('intro')),
            h('div', { className: 'bark-pills' },
              h('span', { className: `bark-pill ${data.hub.config.enabled ? 'ok' : 'muted'}` },
                data.hub.config.enabled ? t('status.enabled') : t('status.disabled'))))),

        h('div', {
          className: 'notify-tabs',
          role: 'tablist',
          'aria-label': t('tabs.label'),
        }, ...tabs.map((tab, index) => h('button', {
          key: tab.id,
          ref: node => { tabRefs.current[tab.id] = node },
          type: 'button',
          role: 'tab',
          id: tabId(tab.id),
          className: 'notify-tab',
          'data-notify-tab': tab.id,
          'aria-selected': activeTab === tab.id ? 'true' : 'false',
          'aria-controls': panelId(tab.id),
          tabIndex: activeTab === tab.id ? 0 : -1,
          onClick: () => { selectTab(tab.id) },
          onKeyDown: event => { onTabKeyDown(event, index) },
        }, tab.label))),

        notice === undefined ? null : h(Notice, { kind: notice.kind }, notice.text),

        h('div', {
          className: 'notify-tab-panel',
          role: 'tabpanel',
          id: panelId('hub'),
          'aria-labelledby': tabId('hub'),
          'data-notify-panel': 'hub',
          hidden: activeTab !== 'hub',
        },
        h(NotifyHubPolicyCard, { form, update, t }),
        h(NotifyRoutingCard, { form, update, channels, t }),
        h(HubPreviewCard, { t, refreshKey: savedKey }),
        h(TraceList, { status: data.status, t })),

        h('div', {
          className: 'notify-tab-panel',
          role: 'tabpanel',
          id: panelId('bark'),
          'aria-labelledby': tabId('bark'),
          'data-notify-panel': 'bark',
          hidden: activeTab !== 'bark',
        },
        ...(barkReady ? [
        h(Card, { title: t('basic.title') },
          h(Row, { label: t('server.label'), description: t('server.desc') },
            h('input', {
              className: 'bark-input',
              type: 'url',
              inputMode: 'url',
              spellCheck: false,
              value: form.server,
              placeholder: t('server.placeholder'),
              'aria-label': t('server.label'),
              onChange: event => update({ server: event.target.value }),
            }))),

        h(Card, { title: t('key.title'), description: keyDescription },
          h('div', { className: 'bark-row' },
            h('div', { className: 'bark-row-copy' },
              h('div', { className: key.configured ? 'bark-row-label' : 'bark-row-label bark-warn' },
                key.configured ? t('status.keyConfigured') : t('key.missing')),
              h('div', { className: 'bark-row-desc' },
                h('div', null, key.configured ? keySource : `${t('key.refHint')} ${data.deviceKeyRef ?? 'DSH_NOTIFY_BARK_DEVICE_KEY'}`),
                key.configured && key.source !== 'config' && key.source !== 'env'
                  ? h('div', null, `${t('key.refHint')} ${data.deviceKeyRef ?? 'DSH_NOTIFY_BARK_DEVICE_KEY'}`)
                  : null,
                key.configured ? null : h('div', null, t('key.envHint'))),
              keyReadonly ? h('div', { className: 'bark-hint' }, t('key.readonly')) : null)),
          h(Row, { label: t('key.label'), stack: true },
            h('input', {
              className: 'bark-input',
              type: 'password',
              autoComplete: 'off',
              spellCheck: false,
              value: keyDraft,
              disabled: keyReadonly || keyBusy,
              placeholder: key.configured ? t('key.placeholderConfigured') : t('key.placeholder'),
              'aria-label': t('key.label'),
              onChange: event => setKeyDraft(event.target.value),
            }),
            h('div', { className: 'bark-actions' },
              keyNotice === undefined ? null : h(Notice, { kind: keyNotice.kind }, keyNotice.text),
              h('button', {
                type: 'button',
                className: 'bark-btn small',
                disabled: keyReadonly || keyBusy || keyDraft.trim() === '',
                onClick: () => { void saveKey(false) },
              }, keyBusy ? t('key.saving') : t('key.save')),
              key.configured && !keyReadonly
                ? h('button', {
                  type: 'button',
                  className: 'bark-btn small danger',
                  disabled: keyBusy,
                  onClick: () => {
                    if (clearArmed) void saveKey(true)
                    else setClearArmed(true)
                  },
                }, clearArmed ? t('key.clearConfirm') : t('key.clear'))
                : null)),
          h(Row, {
            label: t('test.title'),
            description: t('test.desc'),
            detail: testResult === undefined
              ? undefined
              : testResult.ok
                ? h(Notice, { kind: 'success' }, t('test.success'))
                : h(Notice, { kind: 'error' }, testResult.error),
            busy: testing,
          },
            h('button', {
              type: 'button',
              className: 'bark-btn small',
              disabled: testing || !key.configured,
              'aria-busy': testing ? 'true' : undefined,
              onClick: () => { void runTest() },
            }, h('span', { className: 'bark-btn-swap' },
              h('span', {
                className: testing ? 'bark-btn-label-hidden' : undefined,
                'aria-hidden': testing ? 'true' : undefined,
              }, t('test.button')),
              h('span', {
                className: testing ? undefined : 'bark-btn-label-hidden',
                'aria-hidden': testing ? undefined : 'true',
              }, t('test.sending')))))),

        h(Card, { title: t('content.title'), description: t('content.desc') },
          h(Row, { label: t('content.titleLabel'), stack: true },
            h('input', {
              className: 'bark-input',
              type: 'text',
              value: form.titleTemplate,
              ref: titleRef,
              'aria-label': t('content.titleLabel'),
              onFocus: () => focusVariableTarget('title'),
              onSelect: () => rememberSelection('title'),
              onChange: event => update({ titleTemplate: event.target.value }),
            })),
          h(Row, { label: t('content.bodyLabel'), stack: true },
            h('textarea', {
              className: 'bark-textarea',
              rows: 3,
              value: form.bodyTemplate,
              ref: bodyRef,
              'aria-label': t('content.bodyLabel'),
              onFocus: () => focusVariableTarget('body'),
              onSelect: () => rememberSelection('body'),
              onChange: event => update({ bodyTemplate: event.target.value }),
            })),
          h('div', { className: 'bark-vars' },
            h('div', { className: 'bark-vars-head' },
              h('span', { className: 'bark-vars-title' }, t('content.vars')),
              h('span', { className: 'bark-vars-target', role: 'status', 'aria-live': 'polite' },
                `${t('content.varsTarget')} `,
                h('strong', null, insertTarget === 'title' ? t('content.targetTitle') : t('content.targetBody')))),
            h('div', { className: 'bark-hint bark-vars-note' }, t('content.varsHint')),
            h('div', { className: 'bark-chips' },
              ...VARIABLES.map(name => h(VariableChip, {
                key: name,
                name,
                label: t(`var.${name}`),
                description: t(`var.${name}Desc`),
                example: t(`var.${name}Example`),
                exampleLabel: t('content.example'),
                active: variableHint?.name === name,
                onOpen: openVariableHint,
                onClose: closeVariableHint,
                onInsert: insertVariable,
              }))),
            h('div', { className: 'bark-hint bark-vars-note' }, t('content.varsNote'))),
          h('div', { className: 'bark-content-tail' },
            h('div', { className: 'bark-preview' },
              h('div', { className: 'bark-preview-label' }, t('content.preview')),
              h('div', { className: 'bark-preview-title' }, preview?.title ?? ''),
              h('pre', { className: 'bark-preview-body' }, preview?.body ?? '')),
            h('div', { className: 'bark-content-actions' },
              h('button', {
                type: 'button',
                className: 'bark-btn small',
                onClick: () => update({
                  titleTemplate: data.barkDefaults.titleTemplate,
                  bodyTemplate: data.barkDefaults.bodyTemplate,
                }),
              }, t('content.reset'))))),

        h(Card, { title: t('style.title') },
          h(Row, { label: t('style.level'), description: t('style.levelDesc') },
            h('select', {
              className: 'bark-select',
              value: form.level,
              'aria-label': t('style.level'),
              onChange: event => update({ level: event.target.value }),
            },
            h('option', { value: 'active' }, t('level.active')),
            h('option', { value: 'timeSensitive' }, t('level.timeSensitive')),
            h('option', { value: 'passive' }, t('level.passive')),
            h('option', { value: 'critical' }, t('level.critical')))),
          h(Row, { label: t('style.sound'), description: t('style.soundDesc') },
            h('input', {
              className: 'bark-input',
              type: 'text',
              value: form.sound,
              placeholder: 'minuet',
              'aria-label': t('style.sound'),
              onChange: event => update({ sound: event.target.value }),
            })),
          h(Row, { label: t('style.group'), description: t('style.groupDesc') },
            h('input', {
              className: 'bark-input',
              type: 'text',
              value: form.group,
              placeholder: 'DSH',
              'aria-label': t('style.group'),
              onChange: event => update({ group: event.target.value }),
            })),
          h(Row, { label: t('style.icon'), description: t('style.iconDesc') },
            h('input', {
              className: 'bark-input',
              type: 'url',
              inputMode: 'url',
              value: form.icon,
              placeholder: t('placeholder.optional'),
              'aria-label': t('style.icon'),
              onChange: event => update({ icon: event.target.value }),
            })),
          h(Row, { label: t('bark.useRelay'), description: t('bark.useRelayDesc') },
            h(Switch, {
              checked: form.useRelayLink,
              label: t('bark.useRelay'),
              onChange: value => update({ useRelayLink: value }),
            })),
          h(Row, { label: t('style.url'), description: t('style.urlDesc') },
            h('input', {
              className: 'bark-input',
              type: 'text',
              value: form.urlTemplate,
              placeholder: t('placeholder.optional'),
              'aria-label': t('style.url'),
              onChange: event => update({ urlTemplate: event.target.value }),
            })),
          h(Row, { label: t('style.call'), description: t('style.callDesc') },
            h(Switch, {
              checked: form.call,
              label: t('style.call'),
              onChange: value => update({ call: value }),
            })),
          h(Row, { label: t('style.archive'), description: t('style.archiveDesc') },
            h(Switch, {
              checked: form.isArchive,
              label: t('style.archive'),
              onChange: value => update({ isArchive: value }),
            }))),

        h(Card, { title: t('limits.title') },
          h(Row, { label: t('limits.rate'), description: t('limits.rateDesc') },
            h('input', {
              className: 'bark-input bark-input-small',
              type: 'number',
              min: 1,
              max: 120,
              step: 1,
              value: form.maxPerMinute,
              'aria-label': t('limits.rate'),
              onChange: event => update({ maxPerMinute: event.target.value }),
            }),
            h('span', { className: 'bark-hint' }, t('unit.perMinute')))),

        ] : [h(Card, { title: t('bark.disabledTitle') }, h('div', { className: 'notify-hint-box' }, t('bark.disabledDesc')))])),

        h('div', {
          className: 'notify-tab-panel',
          role: 'tabpanel',
          id: panelId('local'),
          'aria-labelledby': tabId('local'),
          'data-notify-panel': 'local',
          hidden: activeTab !== 'local',
        },
        h(localClient.Section, { available: localAvailable })),

        h('div', { className: 'bark-footer' },
          notice !== undefined
            ? h(Notice, { kind: notice.kind }, notice.text)
            : h('span', { className: 'bark-hint' },
              saving ? t('save.saving') : dirty ? t('save.pending') : t('save.clean'))),

        variableHint === undefined ? null : h('div', {
          ref: variableCardRef,
          className: 'bark-var-card',
          'aria-hidden': 'true',
          style: {
            width: `${variableHint.width}px`,
            left: `${variableHint.left}px`,
            top: `${variableHint.top}px`,
            visibility: variableHint.measured ? 'visible' : 'hidden',
          },
        },
        h('div', { className: 'bark-var-card-head' },
          h('span', { className: 'bark-var-card-name' }, t(`var.${variableHint.name}`)),
          h('code', { className: 'bark-code' }, `{${variableHint.name}}`)),
        h('p', { className: 'bark-var-card-desc' }, t(`var.${variableHint.name}Desc`)),
        h('div', { className: 'bark-var-example' },
          h('span', { className: 'bark-var-example-label' }, t('content.example')),
          h('span', { className: 'bark-var-example-value' }, t(`var.${variableHint.name}Example`)))))
    }

    /** Nav glyph for the settings section. */
    function BellIcon() {
      return h('svg', {
        viewBox: '0 0 24 24',
        width: 16,
        height: 16,
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.7,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
      },
      h('path', { d: 'M6 9a6 6 0 1 1 12 0c0 3.1.7 4.7 1.5 5.9.4.7 0 1.6-.9 1.6H5.4c-.8 0-1.3-.9-.9-1.6C5.3 13.7 6 12.1 6 9Z' }),
      h('path', { d: 'M10 19a2 2 0 0 0 4 0' }))
    }

    // Local notification channel component. It keeps its own dictionary and
    // delivery loop while sharing this client module and the hub settings page.
    function createLocalClient() {
      const React = require('react')
      const h = React.createElement
      const { useEffect, useState } = React

      /** Locale namespace owned by this plugin. */
      const NS = 'notifyLocal'

      /** Route prefix the Host registers; relative to the page document. */
      const API = 'api/notify-local'
      const HUB_API = 'api/notify'

      /** Retry backoff while the Host route is unavailable. */
      const RETRY_MIN_MS = 500
      const RETRY_MAX_MS = 10_000

      /** Settings test deadline; the channel waits for the page to acknowledge. */
      const TEST_TIMEOUT_MS = 30_000

      /** Windows native toast setup may start PowerShell on the first delivery. */
      const TOAST_TIMEOUT_MS = 20_000

      /** Deadline for the small state, acknowledgement, and focus requests. */
      const REQUEST_TIMEOUT_MS = 10_000

      /** Copy for the page itself. */
      const en = {
        title: 'Local notifications',
        intro: 'Show DSH notifications through the operating system and open the waiting session when one is clicked. The timing and text come from the notification hub.',
        'disabled.title': 'Local notifications are off',
        'disabled.desc': 'The notification hub is running, but the local notification component is not active. Enable it on the dsh-notify plugin page to show system notifications.',
        'permission.label': 'System notification permission',
        'permission.desc': 'DSH must be allowed to show notifications. In a browser, allow them for this site when prompted.',
        'permission.granted': 'Allowed',
        'permission.default': 'Not enabled',
        'permission.denied': 'Blocked',
        'permission.unsupported': 'Unavailable',
        enable: 'Enable notifications',
        enabling: 'Requesting permission…',
        'request.failed': 'Could not request notification permission.',
        'openState.default': 'Notifications are not enabled. Allow them for this site, then try again.',
        'openState.denied': 'Notifications are blocked for this site. Allow them in the browser site settings, then reload the page.',
        'openState.unsupported': 'System notifications are not available in this client.',
        'test.title': 'Test delivery',
        'test.desc': 'Send a test through dsh-notify and this channel. A connected DSH page shows the notification.',
        'test.send': 'Send test notification',
        'test.sending': 'Sending…',
        'test.success': 'The test notification was handed to the system notification API.',
        'test.failed': 'Test notification failed',
        'test.hubMissing': 'dsh-notify is not available in this profile. Install and enable the notification hub first.',
        'test.error.no-channel': 'The notification hub has no local channel.',
        'test.error.no-local-client': 'No open DSH page can show the notification.',
        'test.error.not-acknowledged': 'The page did not confirm the notification.',
        'test.error.permission-required': 'Notification permission has not been granted.',
        'test.error.permission-denied': 'Notification permission is blocked.',
        'test.error.not-supported': 'This client does not support system notifications.',
        'test.error.display-failed': 'The browser rejected the notification.',
        'test.error.delivery-failed': 'The channel could not deliver the notification.',
        'test.error.disposed': 'The local notification channel is shutting down.',
        'test.error.toast-failed': 'The Windows toast failed to display.',
        'test.error.toast-setup-failed': 'The Windows toast click bridge could not be prepared.',
        'windows.title': 'Windows notification integration',
        'windows.desc': 'Windows Desktop sends notifications as DSH Notify. The first notification registers a per-user COM activator under HKCU and keeps its helper script and click inbox in %LOCALAPPDATA%\\dsh-notify-local. Nothing is installed system-wide or for other users.',
        'windows.removeLabel': 'Remove Windows notification integration',
        'windows.removeDesc': 'Deletes the DSH Notify registration and %LOCALAPPDATA%\\dsh-notify-local. The next Windows notification prepares them again while the local channel is enabled.',
        'windows.remove': 'Remove registration and files',
        'windows.removing': 'Removing…',
        'windows.removed': 'Windows notification registration and local files were removed. They will be prepared again on the next Windows notification.',
        'windows.failed': 'Could not remove the Windows notification registration or files.',
        'route.title': 'Routing and behaviour',
        'route.desc': 'Choose which events reach the local channel in Settings → Notifications. Clicking a notification opens that session.',
        'route.click': 'The click opens the session in the DSH page that displayed the notification. In DSH Desktop the window is brought back to the front as well.',
        'route.os': 'If the system still hides notifications, allow DSH Notify (Windows Desktop), or DeepSeek Harness (macOS Desktop) / the current browser, in the system notification settings.',
        'route.frontmost': 'On macOS, a banner shown while the DSH window is already in front may not deliver its click to the page; handle the waiting item directly in DSH in that case.',
      }

      const zh = {
        title: '本地通知',
        intro: '通过操作系统通知中心显示 DSH 通知，点击通知会打开对应的会话。通知的产生时机和文案仍由通知中心决定。',
        'disabled.title': '本地通知未启用',
        'disabled.desc': '通知中心正在运行，但本地通知组件没有启用。请到 dsh-notify 插件页面启用它，才能通过系统通知显示消息。',
        'permission.label': '系统通知权限',
        'permission.desc': '需要允许 DSH 发送通知。在浏览器中，请在提示时允许此站点发送通知。',
        'permission.granted': '已允许',
        'permission.default': '尚未启用',
        'permission.denied': '已阻止',
        'permission.unsupported': '不可用',
        enable: '启用通知',
        enabling: '正在请求权限…',
        'request.failed': '无法请求通知权限。',
        'openState.default': '通知尚未启用。请允许此站点发送通知，然后重试。',
        'openState.denied': '此站点已被阻止发送通知。请在浏览器站点设置中允许通知，然后刷新页面。',
        'openState.unsupported': '当前客户端不支持系统通知。',
        'test.title': '测试投递',
        'test.desc': '通过 dsh-notify 和本地渠道发送一条测试通知。通知由已连接的 DSH 页面显示。',
        'test.send': '发送测试通知',
        'test.sending': '正在发送…',
        'test.success': '测试通知已交给系统通知接口。',
        'test.failed': '测试通知失败',
        'test.hubMissing': '当前 profile 没有可用的 dsh-notify。请先安装并启用通知中心。',
        'test.error.no-channel': '通知中心没有本地渠道。',
        'test.error.no-local-client': '没有打开的 DSH 页面可以显示通知。',
        'test.error.not-acknowledged': '页面没有确认收到通知。',
        'test.error.permission-required': '尚未授予通知权限。',
        'test.error.permission-denied': '通知权限已被阻止。',
        'test.error.not-supported': '当前客户端不支持系统通知。',
        'test.error.display-failed': '浏览器拒绝了这条通知。',
        'test.error.delivery-failed': '渠道无法投递通知。',
        'test.error.disposed': '本地通知渠道正在停止。',
        'test.error.toast-failed': 'Windows 原生通知显示失败。',
        'test.error.toast-setup-failed': 'Windows 通知点击桥接无法准备。',
        'windows.title': 'Windows 通知集成',
        'windows.desc': 'Windows 桌面版以 DSH Notify 身份发送通知。第一次通知时会为当前用户注册 COM 激活器（HKCU），并把辅助脚本和点击收件箱放在 %LOCALAPPDATA%\\dsh-notify-local。不会做系统级安装。',
        'windows.removeLabel': '移除 Windows 通知集成',
        'windows.removeDesc': '删除 DSH Notify 的注册项和 %LOCALAPPDATA%\\dsh-notify-local。本地通知组件保持启用时，下一次 Windows 通知会重新准备这些内容。',
        'windows.remove': '移除注册和本地文件',
        'windows.removing': '正在移除…',
        'windows.removed': '已移除 Windows 通知注册和本地文件；下一次 Windows 通知时会重新准备。',
        'windows.failed': '无法移除 Windows 通知注册或本地文件。',
        'route.title': '路由与行为',
        'route.desc': '在「设置 → 通知」中选择哪些事件发送到本地渠道。点击通知会打开对应会话。',
        'route.click': '点击通知会在显示它的 DSH 页面中打开对应会话；桌面版还会把窗口带回前台。',
        'route.os': '如果系统仍不显示通知，请在系统通知设置中允许 DSH Notify（Windows 桌面版），或 DeepSeek Harness（macOS 桌面版）/ 当前浏览器。',
        'route.frontmost': 'macOS 在 DSH 窗口已处于前台时显示的系统横幅可能不会把点击交给页面；这种情况下请直接在 DSH 窗口中处理。',
      }

      /** Page styles; every color resolves through a theme token. */
      const CSS = `
  .notify-local-page { display:flex; flex-direction:column; gap:14px; max-width:720px; padding:2px 0 0; color:var(--dsw-alias-label-primary); }
  .notify-local-header { display:flex; align-items:flex-start; justify-content:space-between; gap:16px; }
  .notify-local-header-copy { display:flex; flex-direction:column; gap:4px; min-width:0; }
  .notify-local-title { margin:0; font-size:16px; line-height:24px; font-weight:500; }
  .notify-local-intro { margin:0; font-size:14px; line-height:22px; color:var(--dsw-alias-label-tertiary); }
  .notify-local-pills { display:flex; flex-wrap:wrap; gap:8px; margin-top:6px; }
  .notify-local-pill { display:inline-flex; align-items:center; gap:6px; padding:2px 10px; border-radius:999px; border:0.5px solid var(--dsw-alias-border-l2); font-size:12px; line-height:18px; color:var(--dsw-alias-label-secondary); }
  .notify-local-pill::before { content:''; width:6px; height:6px; border-radius:50%; background:currentColor; opacity:.8; }
  .notify-local-pill.ok { color:var(--dsw-alias-state-success-primary); }
  .notify-local-pill.warn { color:var(--dsw-alias-state-warn-primary); }
  .notify-local-pill.muted { color:var(--dsw-alias-label-tertiary); }
  .notify-local-card { border:0.5px solid var(--dsw-alias-settings-card-stroke); background:var(--dsw-alias-settings-card-fill); border-radius:var(--dsw-radius-xl); padding:0 16px; }
  .notify-local-card-head { padding:14px 0 2px; }
  .notify-local-card-title { margin:0; font-size:14px; line-height:20px; font-weight:500; }
  .notify-local-card-desc { margin:2px 0 0; font-size:12px; line-height:18px; color:var(--dsw-alias-label-secondary); }
  .notify-local-row { display:flex; align-items:center; justify-content:space-between; gap:20px; padding:12px 0; border-bottom:0.5px solid var(--dsw-alias-border-l1); }
  .notify-local-row:last-child { border-bottom:none; }
  .notify-local-row-copy { flex:1; min-width:0; }
  .notify-local-row-label { font-size:14px; line-height:20px; }
  .notify-local-row-desc { margin-top:2px; font-size:12px; line-height:18px; color:var(--dsw-alias-label-secondary); }
  .notify-local-row-control { flex:0 0 auto; display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
  .notify-local-btn { box-sizing:border-box; display:inline-flex; align-items:center; justify-content:center; height:32px; padding:0 12px; border:none; border-radius:var(--dsw-radius-md); background:transparent; color:var(--dsw-alias-label-primary); font-family:inherit; font-size:13px; line-height:20px; text-align:center; vertical-align:middle; cursor:pointer; }
  .notify-local-btn:hover:not(:disabled) { background:var(--dsw-alias-interactive-bg-hover); }
  .notify-local-btn:disabled { opacity:.4; cursor:not-allowed; }
  .notify-local-notice { font-size:12px; line-height:18px; white-space:pre-wrap; padding-bottom:12px; }
  .notify-local-notice.success { color:var(--dsw-alias-state-success-primary); }
  .notify-local-notice.warn { color:var(--dsw-alias-state-warn-primary); }
  .notify-local-notice.error { color:var(--dsw-alias-state-error-primary); }
  .notify-local-hint { margin:0; font-size:12px; line-height:18px; color:var(--dsw-alias-label-secondary); }
  .notify-local-hint + .notify-local-hint { margin-top:6px; }
  .notify-local-tail { padding:12px 0; display:flex; flex-direction:column; gap:6px; }
  `

      /** One settings row. */
      function Row({ label, description, children }) {
        return h('div', { className: 'notify-local-row' },
          h('div', { className: 'notify-local-row-copy' },
            h('div', { className: 'notify-local-row-label' }, label),
            description !== undefined ? h('div', { className: 'notify-local-row-desc' }, description) : null),
          h('div', { className: 'notify-local-row-control' }, children))
      }

      /** One card section with a heading. */
      function Card({ title, description, children }) {
        return h('section', { className: 'notify-local-card' },
          h('div', { className: 'notify-local-card-head' },
            h('h3', { className: 'notify-local-card-title' }, title),
            description !== undefined ? h('p', { className: 'notify-local-card-desc' }, description) : null),
          children)
      }

      /** One inline notice line. */
      function Notice({ kind = 'success', children }) {
        return h('div', { className: `notify-local-notice ${kind}`, role: 'status' }, children)
      }

      /** The current Notifications API constructor, when the client has one. */
      function notificationApi() {
        try {
          return typeof Notification === 'function' ? Notification : undefined
        } catch {
          return undefined
        }
      }

      /** Permission state in the shape the Host and the page understand. */
      function readPermission() {
        const api = notificationApi()
        if (api === undefined) return 'unsupported'
        if (api.permission === 'granted' || api.permission === 'denied' || api.permission === 'default') return api.permission
        return 'default'
      }

      /** Ask the browser for notification permission; resolve the effective state. */
      async function requestNativePermission() {
        const api = notificationApi()
        if (api === undefined) return 'unsupported'
        try {
          const pending = api.requestPermission()
          if (pending !== undefined && typeof pending.then === 'function') await pending
        } catch {
          // The browser may refuse to prompt outside a user gesture.
        }
        return readPermission()
      }

      /** Stable identity for this page's long-polls. */
      function createClientId() {
        try {
          const id = globalThis.crypto?.randomUUID?.()
          if (typeof id === 'string' && id !== '') return id
        } catch {
          // Fall through to the timestamp-based identity.
        }
        return `local-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
      }

      const CLIENT_ID = createClientId()
      /** Locale translator bound by apply; the section renders inside the hub page. */
      let translate

      /** Whether this page is the DSH Desktop application. */
      function isDesktop() {
        try {
          if (window?.dshDesktop?.protocolVersion === 1) return true
          return window?.location?.protocol === 'dsh-app:'
        } catch {
          return false
        }
      }

      /** Whether this page runs on Windows. */
      function isWindows() {
        try {
          const navigator = window?.navigator
          if (navigator === undefined) return false
          const platform = navigator.userAgentData?.platform ?? navigator.platform ?? ''
          if (typeof platform === 'string' && /^Win/i.test(platform)) return true
          return typeof navigator.userAgent === 'string' && /Windows/i.test(navigator.userAgent)
        } catch {
          return false
        }
      }

      /** Windows Desktop uses the Host toast bridge instead of renderer notifications. */
      function usesNativeDesktop() {
        return isDesktop() && isWindows()
      }

      /** The permission that matters for the path this page will actually use. */
      function effectivePermission() {
        return usesNativeDesktop() ? 'granted' : readPermission()
      }

      /** Visibility, focus, permission, and desktop facts sent with every poll. */
      function clientState() {
        let visible = true
        let focused = false
        try { visible = document.visibilityState === 'visible' } catch {}
        try { focused = document.hasFocus?.() === true } catch {}
        return { visible, focused, permission: effectivePermission(), desktop: isDesktop() }
      }

      /** Query string carrying the page state to the long-poll route. */
      function stateQuery(clientId, state) {
        return [
          `client=${encodeURIComponent(clientId)}`,
          `visible=${state.visible ? 1 : 0}`,
          `focused=${state.focused ? 1 : 0}`,
          `permission=${encodeURIComponent(state.permission)}`,
          `desktop=${state.desktop ? 1 : 0}`,
        ].join('&')
      }

      /** POST one small JSON document to a local channel route. */
      async function postJson(path, body, signal) {
        const response = await fetch(`${API}/${path}`, {
          method: 'POST',
          headers: { accept: 'application/json', 'content-type': 'application/json' },
          body: JSON.stringify(body),
          cache: 'no-store',
          ...(signal === undefined ? {} : { signal }),
        })
        let payload
        try {
          payload = await response.json()
        } catch {
          payload = undefined
        }
        if (!response.ok) {
          const error = new Error(payload?.message ?? `HTTP ${response.status}`)
          error.code = payload?.code
          error.status = response.status
          throw error
        }
        return payload
      }

      /** Push the current page state so an open long-poll ranks correctly. */
      function sendState() {
        void postJson('state', { client: CLIENT_ID, ...clientState() }, requestTimeout()).catch(() => {})
      }

      /** Tell the Host that one delivery was accepted or rejected by the browser. */
      function acknowledge(id, result) {
        return postJson('ack', {
          client: CLIENT_ID,
          id,
          ok: result.ok === true,
          ...(result.ok === true ? {} : { error: result.error }),
        }, requestTimeout()).catch(() => undefined)
      }

      /** Ask DSH Desktop to bring its primary window forward. */
      function requestFocus() {
        void postJson('focus', { desktop: true }, requestTimeout()).catch(() => {})
      }

      /** Abort one short request when the carrier stops answering. */
      function requestTimeout() {
        return typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(REQUEST_TIMEOUT_MS) : undefined
      }

      /** Navigate the DSH page to the notification's session. */
      function openTargetSession(ctx, target) {
        const sessionId = typeof target?.sessionId === 'string' ? target.sessionId : ''
        if (sessionId === '') return
        const workspace = typeof ctx.get === 'function' ? ctx.get('uiWorkspace') : undefined
        if (workspace === undefined || workspace === null || typeof workspace.openSession !== 'function') return
        try {
          workspace.openSession(sessionId)
        } catch (error) {
          console.warn('notify-local: could not open the notified session', error)
        }
      }

      /** Notifications currently held so their click handlers stay reachable. */
      const activeNotifications = new Set()

      /** Open the session from a native toast click and bring the window forward. */
      function handleClickTarget(ctx, target) {
        try { window.focus?.() } catch {}
        if (isDesktop()) requestFocus()
        openTargetSession(ctx, target)
      }

      /** Ask the Host Windows bridge to display one native toast. */
      async function showNativeToast(notification) {
        try {
          const result = await postJson('toast', {
            id: typeof notification.id === 'string' ? notification.id : '',
            title: typeof notification.title === 'string' ? notification.title : 'DSH',
            body: typeof notification.body === 'string' ? notification.body : '',
            target: notification.target,
          }, typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(TOAST_TIMEOUT_MS) : undefined)
          if (result?.ok === true) return { ok: true }
          return {
            ok: false,
            error: typeof result?.error === 'string' && result.error !== '' ? result.error : 'toast-failed',
          }
        } catch (error) {
          return { ok: false, error: error?.status === 404 ? 'not-supported' : 'toast-failed' }
        }
      }

      /**
       * Create one native notification and install its click handler.
       * @param {object} ctx - Client plugin context.
       * @param {{ id: string, notification: object }} delivery - Host delivery.
       * @returns {Promise<{ ok: boolean, error?: string }>} whether the browser accepted it.
       */
      async function showNotification(ctx, delivery) {
        const notification = delivery?.notification !== null && typeof delivery?.notification === 'object'
          ? delivery.notification
          : {}
        if (usesNativeDesktop()) return showNativeToast(notification)
        const api = notificationApi()
        if (api === undefined) return { ok: false, error: 'not-supported' }
        if (api.permission !== 'granted') {
          return { ok: false, error: api.permission === 'denied' ? 'permission-denied' : 'permission-required' }
        }
        let instance
        try {
          instance = new api(
            typeof notification.title === 'string' && notification.title !== '' ? notification.title : 'DSH',
            {
              body: typeof notification.body === 'string' ? notification.body : '',
              tag: typeof notification.id === 'string' && notification.id !== '' ? notification.id : String(delivery?.id ?? ''),
            },
          )
        } catch {
          return { ok: false, error: 'display-failed' }
        }
        activeNotifications.add(instance)
        const cleanup = () => { activeNotifications.delete(instance) }
        instance.onclick = () => {
          cleanup()
          try { instance.close?.() } catch {}
          try { window.focus?.() } catch {}
          if (isDesktop()) requestFocus()
          openTargetSession(ctx, notification.target)
        }
        instance.onclose = cleanup
        instance.onerror = cleanup
        return { ok: true }
      }

      /**
       * Long-poll the Host and turn each delivery into a native notification.
       * @param {object} ctx - Client plugin context.
       * @param {() => void} [onUnavailable] - Called when the Host no longer serves the channel.
       * @returns {() => void} disposer that aborts the poll and removes listeners.
       */
      function startDelivery(ctx, onUnavailable) {
        let disposed = false
        let controller
        let retryTimer
        let wakeRetry
        let retryDelay = RETRY_MIN_MS

        const stop = () => {
          if (disposed) return
          disposed = true
          controller?.abort()
          if (retryTimer !== undefined) clearTimeout(retryTimer)
          retryTimer = undefined
          const wake = wakeRetry
          wakeRetry = undefined
          wake?.()
        }

        const onStateChange = () => {
          if (!disposed) sendState()
        }

        const removeStateListeners = () => {
          try {
            window.removeEventListener('focus', onStateChange)
            window.removeEventListener('blur', onStateChange)
            document.removeEventListener('visibilitychange', onStateChange)
          } catch {}
        }

        const cleanup = () => {
          stop()
          removeStateListeners()
        }

        const wait = ms => new Promise((resolve) => {
          wakeRetry = resolve
          retryTimer = setTimeout(() => {
            retryTimer = undefined
            wakeRetry = undefined
            resolve()
          }, ms)
        })

        const loop = async () => {
          while (!disposed) {
            controller = new AbortController()
            try {
              const state = clientState()
              const response = await fetch(`${API}/poll?${stateQuery(CLIENT_ID, state)}`, {
                method: 'GET',
                headers: { accept: 'application/json' },
                cache: 'no-store',
                signal: controller.signal,
              })
              if (disposed) return
              if (response.status === 204) {
                retryDelay = RETRY_MIN_MS
                continue
              }
              if (!response.ok) {
                if (response.status === 404) {
                  cleanup()
                  onUnavailable?.()
                  return
                }
                throw new Error(`notify-local poll failed with HTTP ${response.status}`)
              }
              const delivery = await response.json()
              retryDelay = RETRY_MIN_MS
              if (delivery?.click !== undefined) {
                if (delivery.click !== null && typeof delivery.click === 'object') handleClickTarget(ctx, delivery.click)
                continue
              }
              if (delivery === null || typeof delivery !== 'object' || typeof delivery.id !== 'string') continue
              const result = await showNotification(ctx, delivery)
              await acknowledge(delivery.id, result)
            } catch {
              if (disposed) return
              await wait(retryDelay)
              retryDelay = Math.min(retryDelay * 2, RETRY_MAX_MS)
            }
          }
        }

        try {
          window.addEventListener('focus', onStateChange)
          window.addEventListener('blur', onStateChange)
          document.addEventListener('visibilitychange', onStateChange)
        } catch {
          // A headless test or an unusual carrier still gets the poll loop.
        }
        void loop()
        return cleanup
      }

      /**
       * Ask the hub whether its local channel is active. An unanswered check is
       * not a reason to suppress delivery: the poll itself reports a missing route.
       * @returns {Promise<boolean | undefined>} active state, or undefined when unknown.
       */
      async function localChannelAvailable() {
        try {
          const response = await fetch(`${HUB_API}/status`, {
            method: 'GET',
            headers: { accept: 'application/json' },
            cache: 'no-store',
            ...(typeof AbortSignal.timeout === 'function'
              ? { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) }
              : {}),
          })
          if (!response.ok) return undefined
          const payload = await response.json()
          const channels = payload?.status?.channels
          if (!Array.isArray(channels)) return undefined
          return channels.some(channel => channel?.id === 'local')
        } catch {
          return undefined
        }
      }

      /**
       * Run the delivery loop only while the bundled local component is active.
       * The hub status is checked on mount and when an inactive page regains
       * focus, so a component that is switched off does not keep polling.
       * @param {object} ctx - Client plugin context.
       * @returns {() => void} disposer that stops the loop and its checks.
       */
      function startDeliverySupervisor(ctx) {
        let disposed = false
        let stopDelivery
        let checking = false

        const sync = async () => {
          if (disposed || checking || stopDelivery !== undefined) return
          checking = true
          let available
          try {
            available = await localChannelAvailable()
          } finally {
            checking = false
          }
          if (disposed || stopDelivery !== undefined || available === false) return
          stopDelivery = startDelivery(ctx, () => { stopDelivery = undefined })
        }

        const onStateChange = () => { void sync() }
        try {
          window.addEventListener('focus', onStateChange)
          document.addEventListener('visibilitychange', onStateChange)
        } catch {}
        void sync()

        return () => {
          disposed = true
          stopDelivery?.()
          stopDelivery = undefined
          try {
            window.removeEventListener('focus', onStateChange)
            document.removeEventListener('visibilitychange', onStateChange)
          } catch {}
        }
      }

      /** POST a test request through the notification hub. */
      async function requestTestNotification() {
        const signal = typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(TEST_TIMEOUT_MS) : undefined
        const response = await fetch('api/notify/test', {
          method: 'POST',
          headers: { accept: 'application/json', 'content-type': 'application/json' },
          body: JSON.stringify({ channelId: 'local' }),
          cache: 'no-store',
          ...(signal === undefined ? {} : { signal }),
        })
        let payload
        try {
          payload = await response.json()
        } catch {
          payload = undefined
        }
        if (!response.ok) {
          const error = new Error(payload?.message ?? `HTTP ${response.status}`)
          error.code = payload?.code
          error.status = response.status
          throw error
        }
        return payload
      }

      /** Localize one known hub test failure. */
      function testErrorText(error, t) {
        if (error?.status === 404) return t('test.hubMissing')
        switch (error?.message) {
          case 'no-channel': return t('test.error.no-channel')
          case 'no-local-client': return t('test.error.no-local-client')
          case 'not-acknowledged': return t('test.error.not-acknowledged')
          case 'permission-required': return t('test.error.permission-required')
          case 'permission-denied': return t('test.error.permission-denied')
          case 'not-supported': return t('test.error.not-supported')
          case 'display-failed': return t('test.error.display-failed')
          case 'delivery-failed': return t('test.error.delivery-failed')
          case 'disposed': return t('test.error.disposed')
          case 'toast-failed': return t('test.error.toast-failed')
          case 'toast-setup-failed': return t('test.error.toast-setup-failed')
          default: return typeof error?.message === 'string' ? error.message : t('test.error.delivery-failed')
        }
      }

      /** The local notification tab inside the dsh-notify settings page. */
      function LocalNotificationsSection({ available = true }) {
        const t = translate
        const [permission, setPermission] = useState(effectivePermission())
        const [requesting, setRequesting] = useState(false)
        const [testing, setTesting] = useState(false)
        const [notice, setNotice] = useState(undefined)
        const [removingWindows, setRemovingWindows] = useState(false)
        const [windowsNotice, setWindowsNotice] = useState(undefined)

        useEffect(() => {
          const refresh = () => { setPermission(effectivePermission()) }
          try {
            window.addEventListener('focus', refresh)
            document.addEventListener('visibilitychange', refresh)
          } catch {}
          return () => {
            try {
              window.removeEventListener('focus', refresh)
              document.removeEventListener('visibilitychange', refresh)
            } catch {}
          }
        }, [])

        const enable = async () => {
          setRequesting(true)
          setNotice(undefined)
          try {
            const next = await requestNativePermission()
            setPermission(effectivePermission())
            sendState()
            if (next === 'denied') setNotice({ kind: 'warn', text: t('openState.denied') })
            else if (next === 'unsupported') setNotice({ kind: 'warn', text: t('openState.unsupported') })
            else if (next === 'default') setNotice({ kind: 'warn', text: t('openState.default') })
          } catch {
            setNotice({ kind: 'error', text: t('request.failed') })
          } finally {
            setRequesting(false)
          }
        }

        const runTest = async () => {
          setTesting(true)
          setNotice(undefined)
          try {
            await postJson('state', { client: CLIENT_ID, ...clientState() }, requestTimeout()).catch(() => {})
            await requestTestNotification()
            setNotice({ kind: 'success', text: t('test.success') })
          } catch (error) {
            setNotice({ kind: 'error', text: `${t('test.failed')}: ${testErrorText(error, t)}` })
          } finally {
            setTesting(false)
          }
        }

        const removeWindowsIntegration = async () => {
          setRemovingWindows(true)
          setWindowsNotice(undefined)
          try {
            const result = await postJson('windows-cleanup', {}, requestTimeout())
            if (result?.ok !== true) throw new Error(result?.error ?? 'cleanup-failed')
            setWindowsNotice({ kind: 'success', text: t('windows.removed') })
          } catch {
            setWindowsNotice({ kind: 'error', text: t('windows.failed') })
          } finally {
            setRemovingWindows(false)
          }
        }

        const supported = permission !== 'unsupported'
        const granted = permission === 'granted'
        const permissionLabel = granted
          ? t('permission.granted')
          : permission === 'denied'
            ? t('permission.denied')
            : permission === 'unsupported'
              ? t('permission.unsupported')
              : t('permission.default')
        const permissionClass = granted ? 'ok' : permission === 'denied' ? 'warn' : 'muted'

        return h('div', { className: 'notify-local-page' },
          h('style', { dangerouslySetInnerHTML: { __html: CSS } }),
          h('header', { className: 'notify-local-header' },
            h('div', { className: 'notify-local-header-copy' },
              h('h2', { className: 'notify-local-title' }, t('title')),
              h('p', { className: 'notify-local-intro' }, t('intro')),
              h('div', { className: 'notify-local-pills' },
                h('span', { className: `notify-local-pill ${permissionClass}` }, permissionLabel)))),
          available
            ? null
            : h(Card, { title: t('disabled.title') },
              h('div', { className: 'notify-local-tail' }, h(Notice, { kind: 'warn' }, t('disabled.desc')))),
          h(Card, { title: t('permission.label'), description: t('permission.desc') },
            h(Row, { label: t('permission.label') },
              permission === 'default'
                ? h('button', { type: 'button', className: 'notify-local-btn', disabled: requesting, onClick: () => { void enable() } },
                  requesting ? t('enabling') : t('enable'))
                : h('span', { className: 'notify-local-pill ' + permissionClass }, permissionLabel)),
            permission === 'denied' ? h(Notice, { kind: 'warn' }, t('openState.denied')) : null,
            !supported ? h(Notice, { kind: 'warn' }, t('openState.unsupported')) : null),
          h(Card, { title: t('test.title'), description: t('test.desc') },
            h(Row, { label: t('test.title') },
              h('button', { type: 'button', className: 'notify-local-btn', disabled: testing || !available, onClick: () => { void runTest() } },
                testing ? t('test.sending') : t('test.send'))),
            notice === undefined ? null : h(Notice, { kind: notice.kind }, notice.text)),
          usesNativeDesktop()
            ? h(Card, { title: t('windows.title'), description: t('windows.desc') },
              h(Row, { label: t('windows.removeLabel'), description: t('windows.removeDesc') },
                h('button', {
                  type: 'button',
                  className: 'notify-local-btn',
                  disabled: removingWindows,
                  onClick: () => { void removeWindowsIntegration() },
                }, removingWindows ? t('windows.removing') : t('windows.remove'))),
              windowsNotice === undefined ? null : h(Notice, { kind: windowsNotice.kind }, windowsNotice.text))
            : null,
          h(Card, { title: t('route.title') },
            h('div', { className: 'notify-local-tail' },
              h('p', { className: 'notify-local-hint' }, t('route.desc')),
              h('p', { className: 'notify-local-hint' }, t('route.click')),
              h('p', { className: 'notify-local-hint' }, t('route.os')),
              h('p', { className: 'notify-local-hint' }, t('route.frontmost')))))
      }

      /**
       * Mount the delivery loop independently of the selected settings tab.
       * @param {object} ctx - Client plugin context.
       */
      function apply(ctx) {
        translate = ctx.locale.bind(NS)
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'notify-local: dictionaries')
        ctx.effect(() => startDeliverySupervisor(ctx), 'notify-local: delivery loop')
      }

      return { apply, Section: LocalNotificationsSection }
    }

    /**
     * Mount the single notification settings page and its navigation icon.
     * @param {object} ctx - Client plugin context.
     */
    function applyNotify(ctx) {
      const t = ctx.locale.bind(NS)
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'notify: dictionaries')
      ctx.effect(() => ctx.slots.inject('settings.section', () => ctx.slots.register({
        name: 'settings.section',
        id: 'notify',
        order: 26,
        label: () => t('nav'),
        locale: NS,
      }, NotifyPage)), 'notify: settings page')
      ctx.effect(() => ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
        name: 'settings.section.icon',
        id: 'notify',
      }, BellIcon)), 'notify: settings icon')
    }


    const localClient = createLocalClient()

    /** Mount the notification hub and the bundled local channel component. */
    function apply(ctx) {
      applyNotify(ctx)
      localClient.apply(ctx)
    }

    return { inject: ['slots', 'locale'], apply }
  },
})
