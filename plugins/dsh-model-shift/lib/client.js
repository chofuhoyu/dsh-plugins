window.__ModuleLoader__.load({
  id: 'dsh-model-shift',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useCallback, useMemo, useRef } = React
    const useLayoutEffect = React.useLayoutEffect || React.useEffect
    let ReactDOM = null
    try { ReactDOM = require('react-dom') } catch { ReactDOM = null }

    const API = '/plugins/dsh-model-shift/__ms/'
    const NS = 'dsh-model-shift'
    const WEEKDAYS = [1, 2, 3, 4, 5, 6, 0]

    const zh = {
      nav: '模型排班',
      subtitle: '在不同时段自动使用不同模型。修改后会自动保存并应用，无需手动保存。',
      refresh: '刷新',
      reload: '重新读取',
      reloadHint: '重新读取已保存的排班。',
      reloadDisabledDirty: '正在自动保存更改，请稍候再重新读取。',
      reloaded: '已重新读取已保存的排班',
      saveApply: '保存并应用',
      applyNow: '立即切换',
      applyHint: '不等到下一个时段，立即按当前规则切换已打开的会话。',
      applyDisabledDirty: '请等待自动保存完成，再立即切换。',
      pauseAuto: '暂停自动切换',
      resumeAuto: '恢复自动切换',
      resumeDisabledDirty: '请等待自动保存完成，再恢复自动切换。',
      close: '关闭',
      loadingConfig: '正在读取排班…',
      loadingStatus: '正在读取状态…',
      loadingShort: '读取中',
      responseNotJson: '响应不是 JSON（HTTP {status}）：{text}',
      missingSession: '拿不到当前会话。',
      chooseProviderModel: '先选择 Provider 和 Model。',
      noActiveRule: '当前没有可用规则',
      currentRuleNotFound: '找不到当前规则。',
      statusDisabled: '排班已关闭',
      statusPaused: '排班已暂停',
      scheduleOn: '运行中',
      scheduleOff: '已关闭',
      schedulePaused: '已暂停',
      noCurrentRule: '当前没有可用规则',
      noCurrentRuleHint: '当前没有可用规则。请启用至少一条规则。',
      nowLabel: '现在',
      overviewTitle: '自动切换',
      overviewDescOn: '到点时会自动切换到匹配的模型，已打开的会话也会同步。',
      overviewDescPaused: '自动切换已全局暂停，所有会话都不会在时段边界被切换。',
      overviewDescOff: '打开自动切换并保存后，DSH 会按下面的规则选择模型。',
      pendingSave: '自动保存中',
      currentRuleLabel: '当前规则',
      nextSwitchLabel: '下次切换',
      appliedLabel: '已应用',
      probeLabel: '探活',
      available: '可用',
      unavailable: '不可用',
      probeNotChecked: '未检查',
      probeUnverified: '未确认',
      enableSchedule: '启用自动切换',
      pause: '暂停',
      probeBeforeSwitch: '切前探活',
      probeBeforeSwitchDesc: '切换前检查目标模型是否可用；不可用时尝试备用模型。',
      contextGuard: '上下文窗口守卫',
      contextGuardDesc: '会话上下文超过目标模型窗口的 90% 时跳过切换，避免超出上限。',
      chainWindows: '时段首尾衔接',
      chainWindowsHint: '修改自定义时段时，自动把后一条规则的开始时间接到前一条结束时间。',
      officialFallback: '套餐不可用时改用官方 DeepSeek',
      officialFallbackDesc: '忙时或自定义规则选中的套餐，经 dsh-cost-meter 查询到账号不可用时，新建会话自动改用官方 DeepSeek；已打开的会话保持原样。',
      officialFallbackShort: '套餐账号不可用时，新建会话改用官方 DeepSeek。',
      officialFallbackUnavailable: '未检测到 dsh-cost-meter 的套餐数据，无法判断账号可用性。',
      officialFallbackActive: '当前套餐账号不可用，新建会话将使用 {target}。',
      officialFallbackOn: '已开启套餐账号不可用时的官方 DeepSeek 回退',
      officialFallbackOff: '已关闭套餐账号不可用时的官方 DeepSeek 回退',
      timeZone: '时区',
      tickSeconds: '巡检间隔',
      tickHint: '时段边界最多延迟这么久生效。',
      secondsUnit: '秒',
      timeZoneHint: '用于自定义规则和界面时间；DeepSeek 官方规则始终按北京时间判断。',
      advanced: '高级设置',
      advancedMeta: '时区、执行与安全选项',
      history: '运行记录',
      noRecordsShort: '暂无记录',
      lastRun: '上次执行：{time} · {rule} · {switched}/{total} 个会话已切换',
      usedFallbackSuffix: ' · 使用了备用模型',
      lastRunEmpty: '还没有执行记录。开启排班并保存后，每次切换结果会显示在这里。',
      noSessionsProcessed: '此次执行没有处理任何会话。',
      sessionCol: '会话',
      resultCol: '结果',
      reasonCol: '原因',
      switched: '已切换',
      skipped: '已跳过',
      rulesHeading: '切换规则',
      rulesOrderHint: '规则按从上到下匹配，第一条命中的生效；都未命中时使用第一条启用的规则。',
      addRule: '添加规则',
      addRuleHint: '新规则会添加到最上方并立即展开。',
      rulesRequired: '至少保留一条规则。',
      enableNeedsRule: '启用自动切换前，至少需要一条已启用的规则。',
      fixErrors: '请修正标出的 {count} 项；修正后会自动保存。',
      pleaseFixErrors: '请先修正标出的问题，修正后会自动保存。',
      allSaved: '所有更改均已自动保存',
      unsavedChanges: '正在自动保存…',
      saving: '正在保存…',
      savedActive: '已自动保存并应用，自动切换已开启',
      savedOff: '已自动保存，自动切换保持关闭',
      savedPaused: '已自动保存，自动切换仍处于暂停状态',
      savedIssue: '已自动保存并应用，但有部分会话未切换',
      saveError: '自动保存失败，请稍后重试。',
      discard: '放弃更改',
      retry: '重试',
      timeBasis: '时间依据',
      timeModeCustom: '自定义星期与时段',
      timeModePeak: 'DeepSeek 官方忙时',
      timeModeOffpeak: 'DeepSeek 官方闲时',
      timeModeCustomDesc: '按星期与时段',
      timeModePeakDesc: '工作日 09–12、14–18',
      timeModeOffpeakDesc: '其余全部时间',
      officialRuleNote: '按北京时间判断：周一至周五（不含中国法定节假日）09:00–12:00、14:00–18:00 为忙时；周末、法定节假日及其他时段为闲时。调休补班的周末仍按闲时。内置节假日表覆盖 {start}–{end} 年。',
      deepseekNow: 'DeepSeek 官方 API',
      deepseekPeak: '忙时',
      deepseekOffpeak: '闲时',
      deepseekHoliday: '{holiday}，闲时',
      deepseekWeekend: '周末，闲时',
      deepseekRegular: '工作日固定时段',
      deepseekCovered: '内置节假日表覆盖 {start}–{end} 年',
      deepseekNotCovered: '当前年份超出内置节假日表范围（{start}–{end} 年），未识别法定节假日',
      nameLabel: '名称',
      providerLabel: 'Provider',
      modelLabel: 'Model',
      effortLabel: '推理等级（可选）',
      effortPlaceholder: '留空则使用适配器默认值',
      providerPlaceholder: '选择 Provider',
      noProviders: '没有可用的 Provider',
      modelPlaceholder: '选择 Model',
      noModels: '该 Provider 下没有可用模型',
      selectProviderFirst: '请先选择 Provider',
      chooseAvailable: '请选择一个当前可用的 Provider 和 Model。',
      targetGroup: '目标模型',
      targetRequiredInline: '请选择 Provider 和 Model。',
      targetNotSet: '尚未选择模型',
      targetMissingCatalog: '当前模型目录中未找到该目标，请检查 Provider 和 Model。',
      targetMissingTag: '目标不可用',
      catalogMissingTargets: '以下规则的目标不在当前模型目录中：{targets}。请编辑规则并选择可用的模型。',
      useSuggestedTarget: '改用 {target}',
      editRule: '编辑规则',
      noCatalog: '没有检测到可用的模型。请先配置或登录至少一个 Provider，然后点击「重新读取」。',
      weekdayLabel: '重复',
      weekday1: '一',
      weekday2: '二',
      weekday3: '三',
      weekday4: '四',
      weekday5: '五',
      weekday6: '六',
      weekday0: '日',
      weekdayName1: '周一',
      weekdayName2: '周二',
      weekdayName3: '周三',
      weekdayName4: '周四',
      weekdayName5: '周五',
      weekdayName6: '周六',
      weekdayName0: '周日',
      weekdaysWorkweek: '周一至周五',
      weekdaysWeekend: '周末',
      weekdaysEveryDay: '每天',
      listSeparator: '、',
      selectAllDays: '全选',
      clearDays: '清空',
      daysRequiredShort: '至少选择一天。',
      selectWeekdaysAria: '选择星期',
      windowsLabel: '时段',
      windowsHintShort: '结束早于开始表示跨午夜，例如 23:00 → 08:00。',
      addWindow: '添加时段',
      removeWindow: '删除时段',
      removeWindowAria: '删除第 {window} 个时段',
      windowStartAria: '第 {window} 个时段的开始时间',
      windowEndAria: '第 {window} 个时段的结束时间',
      windowIncomplete: '请填写完整的开始和结束时间。',
      windowSameTime: '开始和结束时间不能相同。',
      windowsRequiredShort: '至少保留一个时段。',
      crossMidnight: '跨午夜',
      ruleSummaryNoDays: '未选择星期',
      ruleSummaryNoWindows: '未设置时段',
      moreOptions: '更多选项',
      moreOptionsMeta: '推理等级、备用模型',
      fallbackLabel: '备用模型',
      addFallback: '添加备用模型',
      fallbackHint: '主目标不可用时，按顺序尝试这里的模型；全部不可用则保持原模型。',
      fallbackCount: '{count} 个备用模型',
      fallbackIncomplete: '请补全备用模型的 Provider 和 Model，或删除这一行。',
      removeFallbackAria: '删除第 {index} 个备用模型',
      ruleNumber: '规则 {n}',
      customRuleName: '自定义规则 {n}',
      newRuleName: '新规则 {n}',
      activeNow: '此刻生效',
      needsAttention: '待完善',
      enableRuleAria: '启用规则：{name}',
      collapse: '收起',
      moveUp: '上移',
      moveDown: '下移',
      moveUpHint: '提高优先级',
      moveDownHint: '降低优先级',
      deleteRule: '删除规则',
      delete: '删除',
      ruleSummaryPeak: '官方忙时 · 工作日 09–12、14–18',
      ruleSummaryOffpeak: '官方闲时 · 其余全部时间',
      alignWindows: '对齐自定义时段',
      alignWindowsHint: '把后一条自定义规则的开始时间接到前一条的结束时间。',
      holidayNewYear: '元旦',
      holidaySpringFestival: '春节',
      holidayQingming: '清明节',
      holidayLabour: '劳动节',
      holidayDragonBoat: '端午节',
      holidayMidAutumn: '中秋节',
      holidayNational: '国庆节',
      reasonSubagent: '子代理跟随父会话，不单独切换',
      reasonManualKept: '本档内被手动改过，保留用户选择',
      reasonExplicitPin: '面板显式钉住，保留你的选择',
      reasonNoModelSelect: '会话不支持切换模型',
      reasonContextWindow: '上下文约 {tokens} tokens，超过目标窗口 {window} 的 90%',
      invalidTimeZone: '请输入有效的 IANA 时区，例如 Asia/Shanghai。',
      invalidTickSeconds: '巡检间隔需在 5–3600 秒之间。',
      badgeShift: '排班',
      badgeNoRule: '排班运行中',
      badgeManual: '排班 · 手动临时',
      badgePinned: '排班 · 本会话固定',
      manualOverrideTag: '临时手动选择',
      pinnedOverrideTag: '本会话已固定',
      scheduledTargetLabel: '排班当前目标',
      manualOverrideNote: '这是当前会话在当前时段的一次性临时覆盖；下次排班切换或新建会话会恢复自动排班。',
      pinnedOverrideNote: '已固定到本会话：到点不切换，其他会话照常。在本会话里换模型也会继续固定。',
      restoreSchedule: '恢复跟随排班',
      restoreScheduleSuccess: '已恢复跟随自动排班',
      popupNext: '下次切换：{at}',
      popupFullRules: '修改时段或模型：设置 → 模型排班',
      scopeGlobal: '全局',
      scopeSession: '仅本会话',
      currentSessionTitle: '当前会话',
      sessionModelLabel: '本会话模型',
      sessionModeFollow: '跟随排班',
      sessionModePinned: '本会话已固定',
      sessionModeManual: '临时手动选择',
      sessionModeUnavailable: '无活动会话',
      autoSwitchLabel: '自动切换',
      popScheduleOnNote: '到点自动切换所有会话；关闭开关只暂停自动切换，不会改变已选模型。',
      popSchedulePausedNote: '已全局暂停：所有会话都不会在时段边界自动切换。',
      popScheduleOffNote: '自动切换已关闭，可在设置 → 模型排班中启用。',
      sessionPinNote: '当前跟随自动排班。固定后只锁定本会话正在使用的模型，到点不切换；其他会话照常。',
      sessionFollowPausedNote: '全局自动切换已暂停，当前会话暂不自动切换。仍可单独固定本会话。',
      sessionFollowOffNote: '全局自动切换已关闭。仍可单独固定本会话的模型。',
      pinAction: '固定当前模型',
      unpinSuccess: '已取消本会话固定',
      sessionPinSuccess: '已在本会话固定当前模型',
      sessionPinUnavailable: '当前会话没有正在使用的模型，无法固定。',
      popupOffNote: '自动切换已关闭，可在「设置 → 模型排班」中启用。',
      pauseSuccess: '已暂停自动切换',
      resumeSuccess: '已恢复自动切换',
      refreshed: '状态已刷新',
      refreshFailed: '刷新失败',
      working: '处理中…',
    }

    const en = {
      nav: 'Model shift',
      subtitle: 'Use different models on a schedule. Changes are saved and applied automatically.',
      refresh: 'Refresh',
      reload: 'Reload',
      reloadHint: 'Reload the saved schedule.',
      reloadDisabledDirty: 'Changes are being saved automatically. Reload in a moment.',
      reloaded: 'Reloaded the saved schedule',
      saveApply: 'Save and apply',
      applyNow: 'Apply now',
      applyHint: 'Switch open sessions now using the current rule instead of waiting for the next window.',
      applyDisabledDirty: 'Wait for the automatic save to finish before applying now.',
      pauseAuto: 'Pause automation',
      resumeAuto: 'Resume automation',
      resumeDisabledDirty: 'Wait for the automatic save to finish before resuming automation.',
      close: 'Close',
      loadingConfig: 'Loading schedule…',
      loadingStatus: 'Loading status…',
      loadingShort: 'Loading',
      responseNotJson: 'Response was not JSON (HTTP {status}): {text}',
      missingSession: 'Current session id is unavailable.',
      chooseProviderModel: 'Choose a provider and model first.',
      noActiveRule: 'There is no active rule',
      currentRuleNotFound: 'Current rule was not found.',
      statusDisabled: 'Schedule off',
      statusPaused: 'Schedule paused',
      scheduleOn: 'Running',
      scheduleOff: 'Off',
      schedulePaused: 'Paused',
      noCurrentRule: 'No rule applies right now',
      noCurrentRuleHint: 'No rule applies right now. Enable at least one rule.',
      nowLabel: 'Now',
      overviewTitle: 'Automation',
      overviewDescOn: 'Switches to the matching model at each boundary, including sessions that are already open.',
      overviewDescPaused: 'Automation is paused globally. No session switches models at boundaries.',
      overviewDescOff: 'Turn on automation and save to let DSH choose models from the rules below.',
      pendingSave: 'Autosaving',
      currentRuleLabel: 'Current rule',
      nextSwitchLabel: 'Next switch',
      appliedLabel: 'Applied',
      probeLabel: 'Probe',
      available: 'Available',
      unavailable: 'Unavailable',
      probeNotChecked: 'Not checked',
      probeUnverified: 'Not verified',
      enableSchedule: 'Enable automation',
      pause: 'Pause',
      probeBeforeSwitch: 'Probe before switching',
      probeBeforeSwitchDesc: 'Check the target before switching and try fallback models when it is unavailable.',
      contextGuard: 'Context-window guard',
      contextGuardDesc: 'Skip a session when its context exceeds 90% of the target model’s window.',
      chainWindows: 'Chain rule windows',
      chainWindowsHint: 'When editing a custom window, make the next custom rule start where this rule ends.',
      officialFallback: 'Use official DeepSeek when the plan is unavailable',
      officialFallbackDesc: 'When dsh-cost-meter reports that the plan selected for busy hours or a custom rule is unavailable, new sessions use official DeepSeek. Open sessions stay as they are.',
      officialFallbackShort: 'When the plan account is unavailable, new sessions use official DeepSeek.',
      officialFallbackUnavailable: 'No plan data from dsh-cost-meter; account availability cannot be checked.',
      officialFallbackActive: 'The current plan account is unavailable; new sessions will use {target}.',
      officialFallbackOn: 'Enabled: new sessions fall back to official DeepSeek when the plan account is unavailable',
      officialFallbackOff: 'Disabled: new sessions keep the scheduled target when the plan account is unavailable',
      timeZone: 'Time zone',
      tickSeconds: 'Check interval',
      tickHint: 'A boundary can be applied up to this many seconds late.',
      secondsUnit: 's',
      timeZoneHint: 'Used by custom rules and displayed times. DeepSeek official rules always use Beijing time.',
      advanced: 'Advanced settings',
      advancedMeta: 'Time zone, execution and safety',
      history: 'Run history',
      noRecordsShort: 'No runs yet',
      lastRun: 'Last run: {time} · {rule} · {switched}/{total} sessions switched',
      usedFallbackSuffix: ' · used fallback',
      lastRunEmpty: 'No runs yet. Once automation is on and saved, each switch result appears here.',
      noSessionsProcessed: 'This run did not process any sessions.',
      sessionCol: 'Session',
      resultCol: 'Result',
      reasonCol: 'Reason',
      switched: 'Switched',
      skipped: 'Skipped',
      rulesHeading: 'Switch rules',
      rulesOrderHint: 'Rules are evaluated from top to bottom; the first enabled match wins. If none match, the first enabled rule is used.',
      addRule: 'Add rule',
      addRuleHint: 'A new rule is added at the top and opened for editing.',
      rulesRequired: 'Keep at least one rule.',
      enableNeedsRule: 'Enable at least one rule before turning automation on.',
      fixErrors: 'Fix the {count} marked item(s); changes will save automatically.',
      pleaseFixErrors: 'Fix the marked items; changes will save automatically.',
      allSaved: 'All changes saved automatically',
      unsavedChanges: 'Saving changes automatically…',
      saving: 'Saving…',
      savedActive: 'Saved and applied automatically. Automation is on.',
      savedOff: 'Saved automatically. Automation stays off.',
      savedPaused: 'Saved automatically. Automation stays paused.',
      savedIssue: 'Saved and applied automatically, but some sessions were not switched',
      saveError: 'Automatic save failed. Try again.',
      discard: 'Discard',
      retry: 'Retry',
      timeBasis: 'When this rule applies',
      timeModeCustom: 'Custom weekdays and windows',
      timeModePeak: 'DeepSeek official peak',
      timeModeOffpeak: 'DeepSeek official off-peak',
      timeModeCustomDesc: 'Choose weekdays and windows',
      timeModePeakDesc: 'Weekdays 09–12, 14–18',
      timeModeOffpeakDesc: 'All other times',
      officialRuleNote: 'In Beijing time, peak is Monday–Friday (except Chinese statutory holidays), 09:00–12:00 and 14:00–18:00. Weekends, holidays, and all other hours are off-peak. Weekend make-up workdays remain off-peak. The bundled holiday table covers {start}–{end}.',
      deepseekNow: 'DeepSeek official API',
      deepseekPeak: 'Peak',
      deepseekOffpeak: 'Off-peak',
      deepseekHoliday: '{holiday}, off-peak',
      deepseekWeekend: 'Weekend, off-peak',
      deepseekRegular: 'Fixed weekday hours',
      deepseekCovered: 'Holiday table covers {start}–{end}',
      deepseekNotCovered: 'Current year is outside the bundled holiday table ({start}–{end}); statutory holidays are not recognized',
      nameLabel: 'Name',
      providerLabel: 'Provider',
      modelLabel: 'Model',
      effortLabel: 'Reasoning effort (optional)',
      effortPlaceholder: 'Leave empty for the adapter default',
      providerPlaceholder: 'Choose a provider',
      noProviders: 'No providers available',
      modelPlaceholder: 'Choose a model',
      noModels: 'No models available for this provider',
      selectProviderFirst: 'Choose a provider first',
      chooseAvailable: 'Choose a currently available provider and model.',
      targetGroup: 'Target model',
      targetRequiredInline: 'Choose a provider and model.',
      targetNotSet: 'No model selected',
      targetMissingCatalog: 'This target is not in the current model catalog. Check the provider and model.',
      targetMissingTag: 'Target unavailable',
      catalogMissingTargets: 'These rules target models missing from the current catalog: {targets}. Edit them and choose available models.',
      useSuggestedTarget: 'Use {target}',
      editRule: 'Edit rule',
      noCatalog: 'No usable models were detected. Configure or sign in to at least one provider, then click “Reload”.',
      weekdayLabel: 'Repeat',
      weekday1: 'M',
      weekday2: 'T',
      weekday3: 'W',
      weekday4: 'T',
      weekday5: 'F',
      weekday6: 'S',
      weekday0: 'S',
      weekdayName1: 'Mon',
      weekdayName2: 'Tue',
      weekdayName3: 'Wed',
      weekdayName4: 'Thu',
      weekdayName5: 'Fri',
      weekdayName6: 'Sat',
      weekdayName0: 'Sun',
      weekdaysWorkweek: 'Mon–Fri',
      weekdaysWeekend: 'Weekends',
      weekdaysEveryDay: 'Every day',
      listSeparator: ', ',
      selectAllDays: 'Select all',
      clearDays: 'Clear',
      daysRequiredShort: 'Choose at least one day.',
      selectWeekdaysAria: 'Select weekdays',
      windowsLabel: 'Windows',
      windowsHintShort: 'An end before the start crosses midnight, for example 23:00 → 08:00.',
      addWindow: 'Add window',
      removeWindow: 'Remove window',
      removeWindowAria: 'Remove window {window}',
      windowStartAria: 'Start time of window {window}',
      windowEndAria: 'End time of window {window}',
      windowIncomplete: 'Enter both a start and an end time.',
      windowSameTime: 'Start and end cannot be the same.',
      windowsRequiredShort: 'Keep at least one window.',
      crossMidnight: 'Crosses midnight',
      ruleSummaryNoDays: 'No weekdays selected',
      ruleSummaryNoWindows: 'No windows set',
      moreOptions: 'More options',
      moreOptionsMeta: 'Reasoning effort, fallbacks',
      fallbackLabel: 'Fallback models',
      addFallback: 'Add fallback',
      fallbackHint: 'If the primary target is unavailable, these are tried in order. If all fail, sessions keep their current model.',
      fallbackCount: '{count} fallback model(s)',
      fallbackIncomplete: 'Complete the fallback’s provider and model, or remove the row.',
      removeFallbackAria: 'Remove fallback model {index}',
      ruleNumber: 'Rule {n}',
      customRuleName: 'Custom rule {n}',
      newRuleName: 'New rule {n}',
      activeNow: 'Active now',
      needsAttention: 'Needs attention',
      enableRuleAria: 'Enable rule: {name}',
      collapse: 'Collapse',
      moveUp: 'Move up',
      moveDown: 'Move down',
      moveUpHint: 'Increase priority',
      moveDownHint: 'Decrease priority',
      deleteRule: 'Delete rule',
      delete: 'Delete',
      ruleSummaryPeak: 'Official peak · weekdays 09–12, 14–18',
      ruleSummaryOffpeak: 'Official off-peak · all other times',
      alignWindows: 'Align custom windows',
      alignWindowsHint: 'Make each later custom rule start where the previous custom rule ends.',
      holidayNewYear: 'New Year’s Day',
      holidaySpringFestival: 'Spring Festival',
      holidayQingming: 'Qingming Festival',
      holidayLabour: 'Labour Day',
      holidayDragonBoat: 'Dragon Boat Festival',
      holidayMidAutumn: 'Mid-Autumn Festival',
      holidayNational: 'National Day',
      reasonSubagent: 'Subagents follow the parent session and are not switched separately',
      reasonManualKept: 'Manually changed in this slot; keeping the user choice',
      reasonExplicitPin: 'Pinned explicitly from the plugin panel',
      reasonNoModelSelect: 'This session does not support model switching',
      reasonContextWindow: 'About {tokens} tokens exceed 90% of the target window {window}',
      invalidTimeZone: 'Enter a valid IANA time zone, such as Asia/Shanghai.',
      invalidTickSeconds: 'The check interval must be between 5 and 3600 seconds.',
      badgeShift: 'Shift',
      badgeNoRule: 'Automation on',
      badgeManual: 'Shift · manual',
      badgePinned: 'Shift · pinned',
      manualOverrideTag: 'Temporary manual choice',
      pinnedOverrideTag: 'Pinned to this session',
      scheduledTargetLabel: 'Current scheduled target',
      manualOverrideNote: 'This is a one-off override for this session in the current window; the next switch or a new session returns to the schedule.',
      pinnedOverrideNote: 'Pinned to this session: it will not auto-switch at boundaries, and other sessions still follow the schedule. If you change models here later, the new model stays pinned.',
      restoreSchedule: 'Follow schedule again',
      restoreScheduleSuccess: 'Now following the automatic schedule',
      popupNext: 'Next switch: {at}',
      popupFullRules: 'Edit windows or models: Settings → Model shift',
      scopeGlobal: 'Global',
      scopeSession: 'This session only',
      currentSessionTitle: 'This session',
      sessionModelLabel: 'Session model',
      sessionModeFollow: 'Following schedule',
      sessionModePinned: 'Pinned to this session',
      sessionModeManual: 'Temporary manual',
      sessionModeUnavailable: 'No active session',
      autoSwitchLabel: 'Automatic switching',
      popScheduleOnNote: 'Switches every session at each boundary. Turning this off only pauses automation; it does not change the model already selected.',
      popSchedulePausedNote: 'Paused globally: no session will auto-switch at schedule boundaries.',
      popScheduleOffNote: 'Automatic switching is off. Enable it in Settings → Model shift.',
      sessionPinNote: 'This session follows the schedule. Pinning fixes the model it is currently using: it will not auto-switch at boundaries, while other sessions keep following.',
      sessionFollowPausedNote: 'Automatic switching is paused globally, so this session will not auto-switch. You can still pin this session on its own.',
      sessionFollowOffNote: 'Automatic switching is off globally. You can still pin this session’s model on its own.',
      pinAction: 'Pin current model',
      unpinSuccess: 'Unpinned this session',
      sessionPinSuccess: 'Pinned the model currently in use to this session',
      sessionPinUnavailable: 'This session has no model in use to pin.',
      popupOffNote: 'Automation is off. Enable it in Settings → Model shift.',
      pauseSuccess: 'Automation paused',
      resumeSuccess: 'Automation resumed',
      refreshed: 'Status refreshed',
      refreshFailed: 'Refresh failed',
      working: 'Working…',
    }

    function fallbackT(key, params) {
      let text = zh[key] || key
      if (params) text = text.replace(/\{(\w+)\}/g, (match, name) => name in params ? String(params[name]) : match)
      return text
    }

    const I18nContext = React.createContext(fallbackT)
    function useT() {
      return React.useContext(I18nContext) || fallbackT
    }

    const HOLIDAY_KEYS = {
      '元旦': 'holidayNewYear',
      '春节': 'holidaySpringFestival',
      '清明节': 'holidayQingming',
      '劳动节': 'holidayLabour',
      '端午节': 'holidayDragonBoat',
      '中秋节': 'holidayMidAutumn',
      '国庆节': 'holidayNational',
    }
    const REASON_KEYS = {
      '子代理跟随父会话，不单独切换': 'reasonSubagent',
      '本档内被手动改过，保留用户选择': 'reasonManualKept',
      '面板显式钉住，保留你的选择': 'reasonExplicitPin',
      '会话不支持切换模型': 'reasonNoModelSelect',
    }

    function localizedRuleLabel(rule, t) {
      if (!rule) return t('noCurrentRule')
      if (rule.id === 'deepseek-peak' && rule.label === 'DeepSeek 官方忙时') return t('timeModePeak')
      if (rule.id === 'deepseek-offpeak' && rule.label === 'DeepSeek 官方闲时') return t('timeModeOffpeak')
      return rule.label || t('ruleNumber', { n: 1 })
    }

    function localizedHoliday(name, t) {
      return name && HOLIDAY_KEYS[name] ? t(HOLIDAY_KEYS[name]) : name
    }

    function localizedReason(reason, t) {
      if (!reason) return ''
      if (REASON_KEYS[reason]) return t(REASON_KEYS[reason])
      const match = /^上下文约 (\d+) tokens，超过目标窗口 (\d+) 的 90%$/.exec(reason)
      if (match) return t('reasonContextWindow', { tokens: match[1], window: match[2] })
      return reason
    }

    async function call(method, path, body, t = fallbackT) {
      const init = { method, credentials: 'same-origin' }
      if (body !== undefined) {
        init.headers = { 'content-type': 'application/json' }
        init.body = JSON.stringify(body)
      }
      const response = await fetch(API + path, init)
      const text = await response.text()
      let data
      try {
        data = text ? JSON.parse(text) : {}
      } catch {
        throw new Error(t('responseNotJson', { status: response.status, text: text.slice(0, 120) }))
      }
      if (!response.ok || data.ok === false) throw new Error(data.error || `HTTP ${response.status}`)
      return data
    }

    function useStatus(intervalMs, sessionId) {
      const [status, setStatus] = useState(null)
      const [error, setError] = useState(null)
      const revision = useRef(0)
      const refresh = useCallback(async (options) => {
        const ticket = ++revision.current
        try {
          const params = []
          if (sessionId) params.push(`sessionId=${encodeURIComponent(String(sessionId))}`)
          if (options && options.refreshCatalog) params.push('refreshCatalog=1')
          const query = params.length ? `?${params.join('&')}` : ''
          const data = await call('GET', 'status' + query)
          if (ticket === revision.current) {
            setStatus(data)
            setError(null)
            return data
          }
          return null
        } catch (failure) {
          if (ticket === revision.current) setError(failure.message || String(failure))
          return null
        }
      }, [sessionId])
      const commitStatus = useCallback((data) => {
        revision.current += 1
        setStatus(data)
      }, [])
      useEffect(() => {
        refresh()
        if (!intervalMs) return undefined
        const id = setInterval(refresh, intervalMs)
        return () => clearInterval(id)
      }, [intervalMs, refresh])
      return { status, error, refresh, setStatus: commitStatus }
    }

    function clone(value) {
      return JSON.parse(JSON.stringify(value))
    }

    function timeText(ms, timeZone) {
      if (!ms) return '—'
      try {
        return new Intl.DateTimeFormat(undefined, {
          ...(timeZone ? { timeZone } : {}),
          month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
        }).format(new Date(ms))
      } catch {
        return new Date(ms).toLocaleString()
      }
    }

    function modeOf(rule) {
      return rule && (rule.timeMode === 'deepseek-peak' || rule.timeMode === 'deepseek-offpeak')
        ? rule.timeMode
        : 'custom'
    }

    function ruleDomId(id, suffix) {
      const base = `ms-rule-${String(id).replace(/[^a-zA-Z0-9_-]/g, '_')}`
      return suffix ? `${base}-${suffix}` : base
    }

    function formatDays(days, t) {
      const selected = new Set(Array.isArray(days) ? days : [])
      const ordered = WEEKDAYS.filter((day) => selected.has(day))
      if (ordered.length === 0) return ''
      if (ordered.length === 7) return t('weekdaysEveryDay')
      if (ordered.length === 5 && ordered.every((day) => day >= 1 && day <= 5)) return t('weekdaysWorkweek')
      if (ordered.length === 2 && ordered.includes(6) && ordered.includes(0)) return t('weekdaysWeekend')
      return ordered.map((day) => t(`weekdayName${day}`)).join(t('listSeparator'))
    }

    function windowsText(windows) {
      const list = Array.isArray(windows) ? windows : []
      return list.filter((window) => window && window.start && window.end).map((window) => `${window.start}–${window.end}`).join('、')
    }

    function scheduleSummary(rule, t) {
      const mode = modeOf(rule)
      if (mode === 'deepseek-peak') return t('ruleSummaryPeak')
      if (mode === 'deepseek-offpeak') return t('ruleSummaryOffpeak')
      const days = formatDays(rule.days, t)
      const windows = (Array.isArray(rule.windows) ? rule.windows : [])
        .filter((window) => window && window.start && window.end)
        .map((window) => `${window.start}–${window.end}`)
        .join(t('listSeparator'))
      if (!days && !windows) return t('ruleSummaryNoWindows')
      return [days || t('ruleSummaryNoDays'), windows || t('ruleSummaryNoWindows')].join(' · ')
    }

    function hhmmToMinutes(value) {
      const match = /^(\d{1,2}):(\d{2})$/.exec(String(value || ''))
      if (!match) return null
      const hour = Number(match[1])
      const minute = Number(match[2])
      if (hour > 23 || minute > 59) return null
      return hour * 60 + minute
    }

    function minutesToHHMM(minutes) {
      const total = ((minutes % 1440) + 1440) % 1440
      return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
    }

    function nextWindowAfter(windows) {
      const last = Array.isArray(windows) && windows.length ? windows[windows.length - 1] : null
      const startMin = last ? hhmmToMinutes(last.start) : null
      const endMin = last ? hhmmToMinutes(last.end) : null
      if (startMin === null || endMin === null) return { start: '09:00', end: '18:00' }
      const start = endMin
      let end = (endMin + 60) % 1440
      if (end === start) end = (end + 60) % 1440
      return { start: minutesToHHMM(start), end: minutesToHHMM(end) }
    }

    function isValidTimeZone(value) {
      if (typeof value !== 'string' || !value.trim()) return false
      try {
        new Intl.DateTimeFormat('en-US', { timeZone: value.trim() }).format()
        return true
      } catch {
        return false
      }
    }

    function emptyErrors() {
      return { global: null, timeZone: null, tickSeconds: null, rules: {} }
    }

    function ruleErrorCount(ruleErrors) {
      if (!ruleErrors) return 0
      let count = 0
      if (ruleErrors.target) count += 1
      if (ruleErrors.days) count += 1
      if (ruleErrors.windows) count += 1
      if (ruleErrors.windowErrors) count += Object.keys(ruleErrors.windowErrors).length
      if (ruleErrors.fallbacks) count += 1
      return count
    }

    function totalErrorCount(errors) {
      if (!errors) return 0
      let count = errors.global ? 1 : 0
      if (errors.timeZone) count += 1
      if (errors.tickSeconds) count += 1
      for (const rule of Object.values(errors.rules || {})) count += ruleErrorCount(rule)
      return count
    }

    function validateDraft(draft, t) {
      const errors = emptyErrors()
      if (!Array.isArray(draft.rules) || draft.rules.length === 0) errors.global = t('rulesRequired')
      else if (draft.enabled !== false && !draft.rules.some((rule) => rule.enabled !== false)) {
        errors.global = t('enableNeedsRule')
      }
      if (!isValidTimeZone(draft.timeZone)) errors.timeZone = t('invalidTimeZone')
      const tick = Number(draft.tickSeconds)
      if (!Number.isFinite(tick) || tick < 5 || tick > 3600) errors.tickSeconds = t('invalidTickSeconds')
      for (const rule of draft.rules) {
        const out = {}
        if (!rule.provider || !rule.model) out.target = t('targetRequiredInline')
        if (modeOf(rule) === 'custom') {
          if (!Array.isArray(rule.days) || rule.days.length === 0) out.days = t('daysRequiredShort')
          const windows = Array.isArray(rule.windows) ? rule.windows : []
          if (windows.length === 0) out.windows = t('windowsRequiredShort')
          else {
            const windowErrors = {}
            windows.forEach((window, index) => {
              if (!window || !window.start || !window.end) windowErrors[index] = t('windowIncomplete')
              else if (window.start === window.end) windowErrors[index] = t('windowSameTime')
            })
            if (Object.keys(windowErrors).length) out.windowErrors = windowErrors
          }
        }
        if (Array.isArray(rule.fallbacks) && rule.fallbacks.some((fallback) => !fallback.provider || !fallback.model)) {
          out.fallbacks = t('fallbackIncomplete')
        }
        if (Object.keys(out).length) errors.rules[rule.id] = out
      }
      return errors
    }

    function providerNames(catalog) {
      return (catalog || []).map((entry) => entry.provider).filter(Boolean)
    }

    function modelsOf(catalog, provider) {
      const entry = (catalog || []).find((item) => item.provider === provider)
      return entry && Array.isArray(entry.models) ? entry.models.slice() : []
    }

    function firstModelOf(catalog, provider) {
      const entry = (catalog || []).find((item) => item.provider === provider)
      return entry && entry.models.length ? entry.models[0].id : ''
    }

    function targetInCatalog(rule, catalog) {
      if (!rule.provider || !rule.model) return true
      if (!Array.isArray(catalog) || !catalog.length) return false
      const entry = catalog.find((item) => item.provider === rule.provider)
      return Boolean(entry && entry.models.some((model) => model.id === rule.model))
    }

    function suggestTargetFor(rule, catalog) {
      if (!rule || !rule.model || !catalog || !catalog.length || targetInCatalog(rule, catalog)) return null
      const sameModel = []
      for (const entry of catalog) {
        if ((entry.models || []).some((model) => model.id === rule.model)) {
          sameModel.push({ provider: entry.provider, model: rule.model })
        }
      }
      if (sameModel.length === 1) return sameModel[0]
      const sameProvider = catalog.find((entry) => entry.provider === rule.provider)
      if (sameProvider && sameProvider.models && sameProvider.models.length) {
        return { provider: sameProvider.provider, model: sameProvider.models[0].id }
      }
      return sameModel[0] || null
    }

    function modelLabelOf(catalog, selection) {
      if (!selection || !selection.provider || !selection.model) return ''
      const entry = (catalog || []).find((item) => item.provider === selection.provider)
      const model = entry && Array.isArray(entry.models)
        ? entry.models.find((item) => item.id === selection.model)
        : null
      return model && model.name ? model.name : selection.model
    }

    function selectionKeyOf(selection) {
      return selection && selection.provider && selection.model
        ? `${selection.provider}/${selection.model}`
        : ''
    }

    function looksLikeAutoLabel(rule, t) {
      if (!rule) return true
      const label = String(rule.label || '')
      if (label === 'DeepSeek 官方忙时' || label === 'DeepSeek 官方闲时') return true
      if (label === t('timeModePeak') || label === t('timeModeOffpeak') || label === t('timeModeCustom')) return true
      if (rule.id === 'deepseek-peak' || rule.id === 'deepseek-offpeak') {
        return label === 'DeepSeek 官方忙时' || label === 'DeepSeek 官方闲时'
          || label === zh.timeModePeak || label === en.timeModePeak
          || label === zh.timeModeOffpeak || label === en.timeModeOffpeak
      }
      return /^(规则|Rule|新规则|New rule|自定义规则|Custom rule)\s/.test(label)
    }

    const ICONS = {
      clock: [
        ['circle', { cx: 12, cy: 12, r: 9 }],
        ['path', { d: 'M12 7v5l3.2 2' }],
      ],
      chevronDown: [['path', { d: 'm6 9 6 6 6-6' }]],
      plus: [['path', { d: 'M12 5v14M5 12h14' }]],
      x: [['path', { d: 'M6 6l12 12M18 6 6 18' }]],
      check: [['path', { d: 'm5 12 4 4L19 6' }]],
      refresh: [
        ['path', { d: 'M20 11a8 8 0 0 0-14.2-4.6L4 8' }],
        ['path', { d: 'M4 4v4h4' }],
        ['path', { d: 'M4 13a8 8 0 0 0 14.2 4.6L20 16' }],
        ['path', { d: 'M20 20v-4h-4' }],
      ],
      pause: [['path', { d: 'M9 5v14M15 5v14' }]],
      play: [['path', { d: 'm8 5 11 7-11 7Z' }]],
      alert: [
        ['circle', { cx: 12, cy: 12, r: 9 }],
        ['path', { d: 'M12 8v5M12 16.5h.01' }],
      ],
      trash: [['path', { d: 'M4 7h16M9 7V5h6v2M7 7l1 12h8l1-12M10 11v5M14 11v5' }]],
      arrowUp: [['path', { d: 'M12 19V5M6 11l6-6 6 6' }]],
      arrowDown: [['path', { d: 'M12 5v14M6 13l6 6 6-6' }]],
      arrowRight: [['path', { d: 'M5 12h14M13 6l6 6-6 6' }]],
      sliders: [['path', { d: 'M4 7h10M18 7h2M4 17h2M10 17h10M14 5v4M10 15v4' }]],
      history: [
        ['path', { d: 'M4 12a8 8 0 1 0 2.3-5.7L4 8' }],
        ['path', { d: 'M4 4v4h4M12 8v4l3 2' }],
      ],
    }

    function Icon({ name, size = 16, className }) {
      const parts = ICONS[name] || []
      return h('svg', {
        className,
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': 'true',
        focusable: 'false',
      }, parts.map(([tag, attrs], index) => h(tag, { key: index, ...attrs })))
    }

    const ALL_CSS = `
.ms-page, .ms-pop, .ms-badge { --ms-success-ink:color-mix(in srgb, var(--dsw-alias-state-success-primary) 62%, var(--dsw-alias-label-primary)); --ms-warn-ink:color-mix(in srgb, var(--dsw-alias-state-warn-primary) 62%, var(--dsw-alias-label-primary)); }
.ms-page, .ms-pop { font-family: inherit; color: var(--dsw-alias-label-primary); -webkit-font-smoothing: antialiased; }
.ms-page { display:flex; flex-direction:column; gap:20px; width:100%; max-width:720px; min-width:0; padding:8px 0 0; box-sizing:border-box; container:ms-page / inline-size; }
.ms-page *, .ms-pop * { box-sizing:border-box; }
.ms-page-head { display:flex; align-items:flex-start; justify-content:space-between; gap:16px; }
.ms-page-title { margin:0; font-size:18px; line-height:28px; font-weight:500; }
.ms-page-intro { margin:6px 0 0; font-size:14px; line-height:22px; color:var(--dsw-alias-label-secondary); }
.ms-btn { box-sizing:border-box; display:inline-flex; align-items:center; justify-content:center; gap:6px; height:36px; padding:0 14px; border:.5px solid transparent; border-radius:var(--dsw-radius-md); background:transparent; color:var(--dsw-alias-label-primary); font:inherit; font-size:14px; line-height:22px; white-space:nowrap; cursor:pointer; transition:background 120ms ease, border-color 120ms ease, opacity 120ms ease; }
.ms-btn:hover:not(:disabled) { background:color-mix(in srgb, var(--dsw-alias-label-primary) 7%, transparent); }
.ms-btn:active:not(:disabled) { background:color-mix(in srgb, var(--dsw-alias-label-primary) 11%, transparent); }
.ms-btn:disabled { opacity:.4; cursor:not-allowed; }
.ms-btn:focus-visible, .ms-icon-btn:focus-visible, .ms-link-btn:focus-visible, .ms-rule-summary:focus-visible, .ms-fold-header:focus-visible, .ms-day-chip:focus-visible, .ms-add-rule:focus-visible { outline:2px solid var(--dsw-alias-brand-primary); outline-offset:2px; }
.ms-btn-primary { background:var(--dsw-alias-brand-primary); border-color:var(--dsw-alias-brand-primary); color:var(--dsw-alias-bg-base); font-weight:500; }
.ms-btn-primary:hover:not(:disabled) { background:color-mix(in srgb, var(--dsw-alias-brand-primary) 86%, var(--dsw-alias-bg-layer-2)); }
.ms-btn-primary:active:not(:disabled) { background:color-mix(in srgb, var(--dsw-alias-brand-primary) 78%, var(--dsw-alias-bg-layer-2)); }
.ms-btn-secondary { border-color:var(--dsw-alias-border-l2); background:transparent; }
.ms-btn-secondary:hover:not(:disabled) { background:color-mix(in srgb, var(--dsw-alias-label-primary) 6%, transparent); border-color:color-mix(in srgb, var(--dsw-alias-label-primary) 27%, transparent); }
.ms-btn-ghost { background:transparent; }
.ms-btn-danger { color:var(--dsw-alias-state-error-primary); }
.ms-btn-danger:hover:not(:disabled) { background:color-mix(in srgb, var(--dsw-alias-state-error-primary) 10%, transparent); }
.ms-btn-lg { height:42px; padding:0 18px; border-radius:var(--dsw-radius-md); font-size:14px; line-height:22px; font-weight:600; }
.ms-btn-pause { border-color:color-mix(in srgb, var(--dsw-alias-state-error-primary) 55%, transparent); background:color-mix(in srgb, var(--dsw-alias-state-error-primary) 16%, transparent); color:var(--dsw-alias-state-error-primary); }
.ms-btn-pause:hover:not(:disabled) { border-color:color-mix(in srgb, var(--dsw-alias-state-error-primary) 72%, transparent); background:color-mix(in srgb, var(--dsw-alias-state-error-primary) 24%, transparent); }
.ms-btn-pause:active:not(:disabled) { background:color-mix(in srgb, var(--dsw-alias-state-error-primary) 30%, transparent); }
.ms-btn-resume { border-color:color-mix(in srgb, var(--dsw-alias-state-success-primary) 55%, transparent); background:color-mix(in srgb, var(--dsw-alias-state-success-primary) 14%, transparent); color:var(--ms-success-ink); }
.ms-btn-resume:hover:not(:disabled) { border-color:color-mix(in srgb, var(--dsw-alias-state-success-primary) 72%, transparent); background:color-mix(in srgb, var(--dsw-alias-state-success-primary) 22%, transparent); }
.ms-btn-resume:active:not(:disabled) { background:color-mix(in srgb, var(--dsw-alias-state-success-primary) 28%, transparent); }
.ms-btn-sm { height:32px; padding:0 11px; border-radius:var(--dsw-radius-sm); font-size:13px; line-height:20px; }
.ms-btn-xs { height:28px; padding:0 9px; border-radius:var(--dsw-radius-sm); font-size:12px; line-height:18px; }
.ms-btn-icon { display:inline-flex; flex:none; align-items:center; justify-content:center; }
.ms-spin { animation:ms-spin 900ms linear infinite; }
@keyframes ms-spin { to { transform:rotate(360deg); } }
.ms-icon-btn { box-sizing:border-box; flex:none; display:inline-flex; align-items:center; justify-content:center; width:28px; height:28px; padding:0; border:0; border-radius:var(--dsw-radius-sm); background:transparent; color:var(--dsw-alias-label-secondary); cursor:pointer; transition:background 120ms ease, color 120ms ease; }
.ms-icon-btn:hover:not(:disabled) { background:color-mix(in srgb, var(--dsw-alias-label-primary) 7%, transparent); color:var(--dsw-alias-label-primary); }
.ms-icon-btn:disabled { opacity:.4; cursor:not-allowed; }
.ms-icon-btn-danger:hover:not(:disabled) { background:color-mix(in srgb, var(--dsw-alias-state-error-primary) 10%, transparent); color:var(--dsw-alias-state-error-primary); }
.ms-link-btn { padding:2px 3px; border:0; border-radius:var(--dsw-radius-xs); background:transparent; color:var(--dsw-alias-label-secondary); font:inherit; font-size:12px; line-height:18px; text-decoration:underline; text-decoration-thickness:.5px; text-underline-offset:3px; cursor:pointer; }
.ms-link-btn:hover { color:var(--dsw-alias-label-primary); }
.ms-switch { position:relative; flex:none; display:inline-block; width:36px; height:20px; padding:2px; border:0; border-radius:999px; background:var(--dsw-alias-border-l2); cursor:pointer; transition:background 140ms ease; }
.ms-switch[aria-checked="true"] { background:var(--dsw-alias-brand-primary); }
.ms-switch:disabled { opacity:.45; cursor:not-allowed; }
.ms-switch:focus-visible { outline:2px solid var(--dsw-alias-brand-primary); outline-offset:2px; }
.ms-switch-thumb { display:block; width:16px; height:16px; border-radius:50%; background:var(--dsw-alias-brand-primary); transition:transform 140ms ease, background 140ms ease; }
.ms-switch[aria-checked="true"] .ms-switch-thumb { transform:translateX(16px); background:var(--dsw-alias-bg-base); }
.ms-input, .ms-select { box-sizing:border-box; width:100%; height:36px; padding:0 10px; border:.5px solid var(--dsw-alias-border-l2); border-radius:var(--dsw-radius-md); background:var(--dsw-alias-bg-base); color:var(--dsw-alias-label-primary); font:inherit; font-size:13px; line-height:20px; min-width:0; transition:border-color 120ms ease, box-shadow 120ms ease; }
.ms-input::placeholder { color:var(--dsw-alias-label-secondary); }
.ms-input:hover, .ms-select:hover { border-color:color-mix(in srgb, var(--dsw-alias-label-primary) 28%, transparent); }
.ms-input:focus, .ms-select:focus { outline:none; border-color:var(--dsw-alias-brand-primary); box-shadow:0 0 0 2px color-mix(in srgb, var(--dsw-alias-brand-primary) 18%, transparent); }
.ms-input[aria-invalid="true"], .ms-select[aria-invalid="true"] { border-color:var(--dsw-alias-state-error-primary); }
.ms-input[aria-invalid="true"]:focus, .ms-select[aria-invalid="true"]:focus { box-shadow:0 0 0 2px color-mix(in srgb, var(--dsw-alias-state-error-primary) 18%, transparent); }
.ms-select-wrap { position:relative; display:block; width:100%; min-width:0; }
.ms-select { appearance:none; -webkit-appearance:none; padding-right:30px; text-overflow:ellipsis; cursor:pointer; }
.ms-select:disabled { opacity:.55; cursor:not-allowed; }
.ms-select-icon { position:absolute; right:10px; top:50%; display:inline-flex; align-items:center; pointer-events:none; color:var(--dsw-alias-label-secondary); transform:translateY(-50%); }
.ms-time { width:108px; padding:0 8px; font-variant-numeric:tabular-nums; }
.ms-input-affix { position:relative; display:flex; align-items:center; }
.ms-input-affix .ms-input { padding-right:32px; }
.ms-input-affix-unit { position:absolute; right:10px; font-size:12px; color:var(--dsw-alias-label-secondary); pointer-events:none; }
.ms-field { display:flex; flex-direction:column; gap:6px; min-width:0; font-size:12px; color:var(--dsw-alias-label-secondary); }
.ms-field-head { display:flex; align-items:baseline; justify-content:space-between; gap:8px; flex-wrap:wrap; }
.ms-field-label { font-size:12px; line-height:18px; font-weight:500; color:var(--dsw-alias-label-secondary); }
.ms-field-help { font-size:11px; line-height:16px; color:var(--dsw-alias-label-secondary); }
.ms-field-error { font-size:12px; line-height:18px; color:var(--dsw-alias-state-error-primary); }
.ms-field-warn { font-size:12px; line-height:18px; color:var(--ms-warn-ink); }
.ms-field-grid { display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:12px; align-items:start; }
.ms-mono { font-family:ui-monospace, SFMono-Regular, Consolas, 'Liberation Mono', Menlo, monospace; font-size:11px; line-height:18px; font-variant-numeric:tabular-nums; }
.ms-mono-inline { font-family:ui-monospace, SFMono-Regular, Consolas, 'Liberation Mono', Menlo, monospace; font-size:11px; line-height:18px; overflow-wrap:anywhere; }
.ms-tag { display:inline-flex; align-items:center; gap:5px; padding:1px 7px; border-radius:999px; font-size:11px; line-height:17px; font-weight:500; white-space:nowrap; }
.ms-tag-active { background:color-mix(in srgb, var(--dsw-alias-state-success-primary) 12%, transparent); color:var(--ms-success-ink); }
.ms-tag-neutral { background:color-mix(in srgb, var(--dsw-alias-label-primary) 7%, transparent); color:var(--dsw-alias-label-secondary); }
.ms-tag-warn { background:color-mix(in srgb, var(--dsw-alias-state-warn-primary) 13%, transparent); color:var(--ms-warn-ink); }
.ms-tag-danger { background:color-mix(in srgb, var(--dsw-alias-state-error-primary) 11%, transparent); color:var(--dsw-alias-state-error-primary); }
.ms-dot { flex:none; display:inline-block; width:6px; height:6px; border-radius:50%; background:currentColor; }
.ms-period-pill { display:inline-flex; align-items:center; gap:6px; padding:2px 8px; border-radius:999px; background:color-mix(in srgb, var(--dsw-alias-label-primary) 6%, transparent); color:var(--dsw-alias-label-secondary); font-size:11px; line-height:18px; white-space:nowrap; }
.ms-period-pill[data-period="peak"] .ms-dot { background:var(--dsw-alias-state-warn-primary); }
.ms-period-pill[data-period="offpeak"] .ms-dot { background:var(--dsw-alias-state-success-primary); }
.ms-callout { display:flex; align-items:flex-start; gap:8px; padding:10px 12px; border-radius:var(--dsw-radius-lg); font-size:12px; line-height:18px; color:var(--dsw-alias-label-primary); background:color-mix(in srgb, var(--dsw-alias-label-primary) 4%, transparent); }
.ms-callout-icon { flex:none; display:inline-flex; margin-top:1px; color:var(--dsw-alias-label-secondary); }
.ms-callout-warn { background:color-mix(in srgb, var(--dsw-alias-state-warn-primary) 10%, transparent); }
.ms-callout-warn .ms-callout-icon { color:var(--ms-warn-ink); }
.ms-callout-error { background:color-mix(in srgb, var(--dsw-alias-state-error-primary) 9%, transparent); }
.ms-callout-error .ms-callout-icon { color:var(--dsw-alias-state-error-primary); }
.ms-callout-text { flex:1; min-width:0; white-space:pre-line; overflow-wrap:anywhere; }
.ms-callout-body { flex:1; min-width:0; display:flex; flex-direction:column; align-items:flex-start; gap:8px; }
.ms-callout-body > .ms-callout-text { flex:none; width:100%; }
.ms-callout-action { flex:none; align-self:flex-start; }
.ms-loading { display:flex; align-items:center; gap:8px; padding:28px 0; font-size:13px; color:var(--dsw-alias-label-secondary); }
.ms-overview { display:flex; flex-direction:column; gap:14px; padding:16px; border:.5px solid var(--dsw-alias-border-l2); border-radius:var(--dsw-radius-xl); background:var(--dsw-alias-bg-layer-2); }
.ms-overview-head { display:flex; align-items:flex-start; justify-content:space-between; gap:16px; }
.ms-overview-heading { display:flex; align-items:center; gap:8px; flex-wrap:wrap; min-height:22px; }
.ms-overview-title { margin:0; font-size:14px; line-height:22px; font-weight:500; }
.ms-overview-switch { display:inline-flex; align-items:center; gap:8px; flex:none; padding-top:1px; font-size:12px; line-height:18px; color:var(--dsw-alias-label-secondary); white-space:nowrap; }
.ms-overview-desc { margin:0; font-size:13px; line-height:20px; color:var(--dsw-alias-label-secondary); }
.ms-overview-focus { display:grid; grid-template-columns:minmax(0, 1.35fr) minmax(0, .65fr); gap:16px; padding-top:14px; border-top:.5px solid var(--dsw-alias-border-l2); }
.ms-focus-block { min-width:0; }
.ms-focus-label { display:block; margin-bottom:4px; font-size:11px; line-height:16px; font-weight:500; color:var(--dsw-alias-label-secondary); }
.ms-focus-value { margin:0; font-size:14px; line-height:22px; font-weight:500; color:var(--dsw-alias-label-primary); overflow-wrap:anywhere; }
.ms-focus-sub { margin:2px 0 0; font-size:12px; line-height:18px; color:var(--dsw-alias-label-secondary); overflow-wrap:anywhere; }
.ms-overview-footer { display:flex; align-items:center; justify-content:space-between; gap:10px 14px; flex-wrap:wrap; }
.ms-overview-meta { display:flex; align-items:center; gap:8px 12px; flex-wrap:wrap; min-width:0; }
.ms-now-clock { display:inline-flex; align-items:center; gap:5px; font-size:11px; line-height:18px; color:var(--dsw-alias-label-secondary); white-space:nowrap; font-variant-numeric:tabular-nums; }
.ms-overview-actions { display:flex; align-items:center; gap:8px; flex-wrap:wrap; margin-left:auto; }
.ms-section { display:flex; flex-direction:column; gap:10px; min-width:0; }
.ms-section-head { display:flex; align-items:flex-start; justify-content:space-between; gap:12px; }
.ms-section-copy { min-width:0; }
.ms-section-title { margin:0; font-size:13px; line-height:22px; font-weight:500; }
.ms-section-desc { margin:2px 0 0; font-size:12px; line-height:18px; color:var(--dsw-alias-label-secondary); }
.ms-rule-list { display:flex; flex-direction:column; gap:10px; }
.ms-rule-card { border:.5px solid var(--dsw-alias-border-l2); border-radius:var(--dsw-radius-xl); background:var(--dsw-alias-bg-layer-2); overflow:hidden; transition:border-color 140ms ease, background 140ms ease; }
.ms-rule-card:hover { border-color:color-mix(in srgb, var(--dsw-alias-label-primary) 24%, transparent); }
.ms-rule-card[data-expanded="1"] { background:color-mix(in srgb, var(--dsw-alias-label-primary) 4%, var(--dsw-alias-bg-layer-2)); }
.ms-rule-card[data-active="1"] { border-color:color-mix(in srgb, var(--dsw-alias-state-success-primary) 42%, var(--dsw-alias-border-l2)); }
.ms-rule-card[data-invalid="1"] { border-color:var(--dsw-alias-state-error-primary); }
.ms-rule-head { display:flex; align-items:center; gap:10px; padding:11px 12px 11px 16px; min-width:0; }
.ms-rule-summary { flex:1; min-width:0; display:flex; flex-direction:column; gap:2px; padding:3px 0; border:0; border-radius:var(--dsw-radius-sm); background:transparent; color:inherit; font:inherit; text-align:left; cursor:pointer; }
.ms-rule-titleline { display:flex; align-items:center; gap:7px; flex-wrap:wrap; min-width:0; }
.ms-rule-name { font-size:14px; line-height:22px; font-weight:500; overflow-wrap:anywhere; }
.ms-rule-meta { display:flex; align-items:center; gap:5px; flex-wrap:wrap; min-width:0; font-size:12px; line-height:18px; color:var(--dsw-alias-label-secondary); }
.ms-rule-meta-part { overflow-wrap:anywhere; }
.ms-rule-meta-dot { opacity:.55; }
.ms-rule-chevron { flex:none; display:inline-flex; align-items:center; justify-content:center; width:28px; height:28px; color:var(--dsw-alias-label-secondary); transition:transform 160ms ease; }
.ms-rule-card[data-expanded="1"] .ms-rule-chevron { transform:rotate(180deg); }
.ms-rule-card[data-disabled="1"] .ms-rule-name, .ms-rule-card[data-disabled="1"] .ms-rule-meta { opacity:.58; }
.ms-rule-panel { padding:16px; border-top:.5px solid var(--dsw-alias-border-l2); }
.ms-editor { display:flex; flex-direction:column; gap:16px; min-width:0; }
.ms-choices { display:grid; grid-template-columns:repeat(3, minmax(0, 1fr)); gap:8px; }
.ms-choice { position:relative; display:flex; align-items:flex-start; gap:8px; min-width:0; padding:10px; border:.5px solid var(--dsw-alias-border-l2); border-radius:var(--dsw-radius-md); background:transparent; cursor:pointer; transition:border-color 120ms ease, background 120ms ease; }
.ms-choice:hover { background:color-mix(in srgb, var(--dsw-alias-label-primary) 4%, transparent); }
.ms-choice:has(input:checked) { border-color:var(--dsw-alias-brand-primary); background:color-mix(in srgb, var(--dsw-alias-brand-primary) 5%, transparent); }
.ms-choice:has(input:focus-visible) { outline:2px solid var(--dsw-alias-brand-primary); outline-offset:2px; }
.ms-choice input { position:absolute; width:1px; height:1px; margin:0; opacity:0; pointer-events:none; }
.ms-radio-mark { flex:none; display:inline-flex; align-items:center; justify-content:center; width:14px; height:14px; margin-top:2px; border:1px solid var(--dsw-alias-label-secondary); border-radius:50%; }
.ms-radio-dot { width:6px; height:6px; border-radius:50%; background:var(--dsw-alias-bg-base); opacity:0; }
.ms-choice:has(input:checked) .ms-radio-mark { border-color:var(--dsw-alias-brand-primary); background:var(--dsw-alias-brand-primary); }
.ms-choice:has(input:checked) .ms-radio-dot { opacity:1; }
.ms-choice-copy { display:flex; flex-direction:column; gap:2px; min-width:0; }
.ms-choice-title { font-size:13px; line-height:18px; font-weight:500; color:var(--dsw-alias-label-primary); }
.ms-choice-desc { font-size:11px; line-height:16px; color:var(--dsw-alias-label-secondary); }
.ms-info-note { display:flex; align-items:flex-start; gap:8px; padding:10px 12px; border-radius:var(--dsw-radius-md); background:color-mix(in srgb, var(--dsw-alias-label-primary) 4%, transparent); font-size:12px; line-height:18px; color:var(--dsw-alias-label-secondary); }
.ms-info-note-icon { flex:none; display:inline-flex; margin-top:1px; color:var(--dsw-alias-label-secondary); }
.ms-day-row { display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap; }
.ms-day-chips { display:flex; align-items:center; gap:6px; flex-wrap:wrap; }
.ms-day-chip { box-sizing:border-box; display:inline-flex; align-items:center; justify-content:center; width:36px; height:34px; padding:0; border:.5px solid var(--dsw-alias-border-l2); border-radius:var(--dsw-radius-sm); background:transparent; color:var(--dsw-alias-label-primary); font:inherit; font-size:13px; line-height:20px; font-weight:500; cursor:pointer; transition:background 120ms ease, border-color 120ms ease; }
.ms-day-chip:hover { background:color-mix(in srgb, var(--dsw-alias-label-primary) 6%, transparent); }
.ms-day-chip[aria-checked="true"] { border-color:var(--dsw-alias-brand-primary); background:var(--dsw-alias-brand-primary); color:var(--dsw-alias-bg-base); }
.ms-window-list { display:flex; flex-direction:column; align-items:flex-start; gap:8px; }
.ms-window-row { display:flex; align-items:center; gap:7px; flex-wrap:wrap; }
.ms-window-arrow { display:inline-flex; color:var(--dsw-alias-label-secondary); }
.ms-window-cross { font-size:11px; line-height:18px; color:var(--ms-warn-ink); white-space:nowrap; }
.ms-fold { padding-top:12px; border-top:.5px solid var(--dsw-alias-border-l2); }
.ms-rule-panel .ms-fold { padding-top:0; border-top:0; }
.ms-fold-toggle { display:inline-flex; align-items:center; gap:5px; padding:3px 4px; margin-left:-4px; border:0; border-radius:var(--dsw-radius-sm); background:transparent; color:var(--dsw-alias-label-secondary); font:inherit; font-size:12px; line-height:18px; font-weight:500; cursor:pointer; }
.ms-fold-toggle:hover { color:var(--dsw-alias-label-primary); background:color-mix(in srgb, var(--dsw-alias-label-primary) 6%, transparent); }
.ms-fold-toggle svg { transition:transform 160ms ease; }
.ms-fold-toggle[aria-expanded="true"] svg { transform:rotate(180deg); }
.ms-fold-meta-inline { margin-left:6px; font-size:11px; line-height:16px; font-weight:400; color:var(--dsw-alias-label-secondary); }
.ms-fold-body { display:flex; flex-direction:column; gap:12px; margin-top:12px; }
.ms-fallback-list { display:flex; flex-direction:column; gap:8px; }
.ms-fallback-row { display:grid; grid-template-columns:minmax(0, 1fr) minmax(0, 1fr) 28px; align-items:center; gap:8px; }
.ms-editor-actions { display:flex; align-items:center; justify-content:space-between; gap:8px 12px; flex-wrap:wrap; padding-top:14px; border-top:.5px solid var(--dsw-alias-border-l2); }
.ms-editor-actions-group { display:flex; align-items:center; gap:6px; flex-wrap:wrap; }
.ms-fold-card { border:.5px solid var(--dsw-alias-border-l2); border-radius:var(--dsw-radius-xl); background:var(--dsw-alias-bg-layer-2); overflow:hidden; }
.ms-fold-card:hover { border-color:color-mix(in srgb, var(--dsw-alias-label-primary) 22%, transparent); }
.ms-fold-header { display:flex; align-items:center; gap:10px; width:100%; padding:13px 16px; border:0; background:transparent; color:inherit; font:inherit; text-align:left; cursor:pointer; }
.ms-fold-header:hover { background:color-mix(in srgb, var(--dsw-alias-label-primary) 4%, transparent); }
.ms-fold-header:focus-visible { outline-offset:-3px; border-radius:var(--dsw-radius-md); }
.ms-fold-icon { flex:none; display:inline-flex; color:var(--dsw-alias-label-secondary); }
.ms-fold-title { flex:none; font-size:13px; line-height:22px; font-weight:500; }
.ms-fold-header-meta { min-width:0; margin-left:auto; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:12px; line-height:18px; color:var(--dsw-alias-label-secondary); }
.ms-fold-chevron { flex:none; display:inline-flex; color:var(--dsw-alias-label-secondary); transition:transform 160ms ease; }
.ms-fold-header[aria-expanded="true"] .ms-fold-chevron { transform:rotate(180deg); }
.ms-fold-content { display:flex; flex-direction:column; gap:16px; padding:16px; border-top:.5px solid var(--dsw-alias-border-l2); }
.ms-adv-grid { display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:12px; align-items:start; }
.ms-toggle-list { display:flex; flex-direction:column; }
.ms-toggle-row { display:flex; align-items:flex-start; justify-content:space-between; gap:16px; padding:12px 0; border-top:.5px solid var(--dsw-alias-border-l2); }
.ms-toggle-row:first-child { border-top:0; padding-top:2px; }
.ms-toggle-row:last-child { padding-bottom:0; }
.ms-toggle-copy { min-width:0; }
.ms-toggle-title { font-size:13px; line-height:20px; font-weight:500; color:var(--dsw-alias-label-primary); }
.ms-toggle-desc { margin-top:2px; font-size:12px; line-height:18px; color:var(--dsw-alias-label-secondary); }
.ms-toggle-row .ms-switch { margin-top:2px; }
.ms-adv-actions { display:flex; align-items:center; gap:10px; flex-wrap:wrap; }
.ms-history-summary { display:flex; align-items:center; gap:7px; flex-wrap:wrap; font-size:12px; line-height:20px; color:var(--dsw-alias-label-secondary); }
.ms-history-summary svg { flex:none; }
.ms-probe-line { display:flex; align-items:center; gap:7px; flex-wrap:wrap; font-size:12px; line-height:18px; color:var(--dsw-alias-label-secondary); }
.ms-probe-detail { color:var(--dsw-alias-label-secondary); overflow-wrap:anywhere; }
.ms-empty-note { margin:0; font-size:12px; line-height:18px; color:var(--dsw-alias-label-secondary); }
.ms-history-table { width:100%; border-collapse:collapse; font-size:12px; line-height:18px; }
.ms-history-table th { padding:0 8px 6px 0; text-align:left; font-size:11px; line-height:16px; font-weight:500; color:var(--dsw-alias-label-secondary); white-space:nowrap; }
.ms-history-table td { padding:8px 8px 8px 0; border-top:.5px solid var(--dsw-alias-border-l2); vertical-align:top; color:var(--dsw-alias-label-primary); }
.ms-history-table th:last-child, .ms-history-table td:last-child { padding-right:0; }
.ms-history-table td.ms-history-session { white-space:nowrap; color:var(--dsw-alias-label-secondary); }
.ms-history-reason { color:var(--dsw-alias-label-secondary); overflow-wrap:anywhere; }
.ms-savebar { position:sticky; bottom:-24px; z-index:6; display:flex; align-items:center; justify-content:space-between; gap:10px 16px; flex-wrap:wrap; margin:0 -24px -24px; padding:12px 24px; border-top:.5px solid var(--dsw-alias-border-l2); background:color-mix(in srgb, var(--dsw-alias-bg-layer-2) 94%, transparent); backdrop-filter:blur(12px); }
.ms-save-status { flex:1 1 180px; min-width:0; display:flex; align-items:center; gap:8px; font-size:12px; line-height:18px; color:var(--dsw-alias-label-secondary); }
.ms-save-status-icon { flex:none; display:inline-flex; align-items:center; justify-content:center; color:var(--dsw-alias-label-secondary); }
.ms-save-status[data-tone="success"] .ms-save-status-icon { color:var(--ms-success-ink); }
.ms-save-status[data-tone="error"] .ms-save-status-icon { color:var(--dsw-alias-state-error-primary); }
.ms-save-status[data-tone="dirty"] .ms-save-status-icon { color:var(--ms-warn-ink); }
.ms-save-status-text { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.ms-save-actions { flex:none; display:flex; align-items:center; gap:8px; margin-left:auto; }
.ms-badge { display:inline-flex; align-items:center; gap:5px; height:28px; max-width:220px; padding:0 6px 0 8px; border:0; border-radius:var(--dsw-radius-sm); background:transparent; color:var(--dsw-alias-label-secondary); font:inherit; font-size:13px; line-height:20px; white-space:nowrap; cursor:pointer; transition:background 120ms ease, color 120ms ease; }
.ms-badge:hover { background:color-mix(in srgb, var(--dsw-alias-label-primary) 7%, transparent); color:var(--dsw-alias-label-primary); }
.ms-badge:focus-visible { outline:2px solid var(--dsw-alias-brand-primary); outline-offset:2px; }
.ms-badge-dot { flex:none; width:6px; height:6px; border-radius:50%; background:var(--dsw-alias-state-idle-primary); }
.ms-badge[data-state="on"] { background:color-mix(in srgb, var(--dsw-alias-state-success-primary) 12%, transparent); color:var(--ms-success-ink); }
.ms-badge[data-state="on"]:hover { background:color-mix(in srgb, var(--dsw-alias-state-success-primary) 19%, transparent); color:var(--ms-success-ink); }
.ms-badge[data-state="on"] .ms-badge-dot { background:var(--dsw-alias-state-success-primary); }
.ms-badge[data-state="on"] .ms-badge-caret { color:currentColor; }
.ms-badge[data-state="paused"] { background:color-mix(in srgb, var(--dsw-alias-state-error-primary) 14%, transparent); color:var(--dsw-alias-state-error-primary); }
.ms-badge[data-state="paused"]:hover { background:color-mix(in srgb, var(--dsw-alias-state-error-primary) 21%, transparent); color:var(--dsw-alias-state-error-primary); }
.ms-badge[data-state="paused"] .ms-badge-dot { background:var(--dsw-alias-state-error-primary); }
.ms-badge[data-state="paused"] .ms-badge-caret { color:currentColor; }
.ms-badge[data-state="error"] { background:color-mix(in srgb, var(--dsw-alias-state-error-primary) 12%, transparent); color:var(--dsw-alias-state-error-primary); }
.ms-badge[data-state="error"]:hover { background:color-mix(in srgb, var(--dsw-alias-state-error-primary) 19%, transparent); color:var(--dsw-alias-state-error-primary); }
.ms-badge[data-state="error"] .ms-badge-dot { background:var(--dsw-alias-state-error-primary); }
.ms-badge[data-state="error"] .ms-badge-caret { color:currentColor; }
.ms-badge[data-state="manual"], .ms-badge[data-state="pinned"] { background:color-mix(in srgb, var(--dsw-alias-state-warn-primary) 14%, transparent); color:var(--ms-warn-ink); }
.ms-badge[data-state="manual"]:hover, .ms-badge[data-state="pinned"]:hover { background:color-mix(in srgb, var(--dsw-alias-state-warn-primary) 20%, transparent); color:var(--ms-warn-ink); }
.ms-badge[data-state="manual"] .ms-badge-dot, .ms-badge[data-state="pinned"] .ms-badge-dot { background:var(--dsw-alias-state-warn-primary); }
.ms-badge[data-state="manual"] .ms-badge-caret, .ms-badge[data-state="pinned"] .ms-badge-caret { color:currentColor; }
.ms-badge-label { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.ms-badge-caret { flex:none; display:inline-flex; color:var(--dsw-alias-label-secondary); transition:transform 140ms ease; }
.ms-badge[aria-expanded="true"] .ms-badge-caret { transform:rotate(180deg); }
.ms-pop { box-sizing:border-box; position:fixed; z-index:1200; width:368px; max-width:calc(100vw - 16px); max-height:calc(100vh - 16px); overflow-y:auto; overscroll-behavior:contain; padding:14px; display:flex; flex-direction:column; gap:10px; border:.5px solid var(--dsw-alias-border-l2); border-radius:var(--dsw-radius-xl); background:var(--dsw-alias-bg-layer-2); box-shadow:var(--dsw-elevation-prominent); font-size:12px; animation:ms-pop-in 140ms ease-out; }
@keyframes ms-pop-in { from { opacity:0; transform:translateY(4px) scale(.99); } to { opacity:1; transform:translateY(0) scale(1); } }
.ms-pop-head { display:flex; align-items:flex-start; gap:10px; }
.ms-pop-heading { flex:1; min-width:0; display:flex; flex-direction:column; gap:2px; }
.ms-pop-title { margin:0; font-size:14px; line-height:22px; font-weight:500; color:var(--dsw-alias-label-primary); }
.ms-pop-state { display:flex; align-items:center; gap:6px; font-size:11px; line-height:16px; color:var(--dsw-alias-label-secondary); }
.ms-pop-head-actions { flex:none; display:flex; align-items:center; gap:2px; margin:-2px -2px 0 0; }
.ms-pop-current-name { margin:0; font-size:13px; line-height:20px; font-weight:500; color:var(--dsw-alias-label-primary); overflow-wrap:anywhere; }
.ms-pop-current-target { margin:0; color:var(--dsw-alias-label-secondary); overflow-wrap:anywhere; }
.ms-pop-current-next { margin-top:3px; font-size:11px; line-height:16px; color:var(--dsw-alias-label-secondary); }
.ms-pop-card { display:flex; flex-direction:column; gap:8px; padding:11px 12px; border:.5px solid var(--dsw-alias-border-l2); border-radius:var(--dsw-radius-lg); background:color-mix(in srgb, var(--dsw-alias-label-primary) 3%, transparent); }
.ms-pop-card-session { background:transparent; }
.ms-pop-card-session[data-mode="pinned"], .ms-pop-card-session[data-mode="manual"] { border-color:color-mix(in srgb, var(--dsw-alias-state-warn-primary) 36%, transparent); background:color-mix(in srgb, var(--dsw-alias-state-warn-primary) 7%, transparent); }
.ms-pop-card-head { display:flex; align-items:center; justify-content:space-between; gap:8px; min-height:22px; }
.ms-pop-card-title { display:flex; align-items:center; gap:6px; min-width:0; }
.ms-pop-card-title-text { font-size:12px; line-height:18px; font-weight:600; color:var(--dsw-alias-label-primary); }
.ms-scope-chip { display:inline-flex; align-items:center; flex:none; height:18px; padding:0 6px; border-radius:999px; background:color-mix(in srgb, var(--dsw-alias-label-primary) 7%, transparent); color:var(--dsw-alias-label-secondary); font-size:10px; line-height:18px; font-weight:500; white-space:nowrap; }
.ms-scope-chip[data-scope="session"] { background:color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, transparent); color:var(--dsw-alias-brand-primary); }
.ms-pop-card-head > .ms-switch, .ms-pop-card-head > .ms-tag { flex:none; }
.ms-pop-rule, .ms-pop-session-model { display:flex; flex-direction:column; gap:1px; }
.ms-pop-rule { padding-top:8px; border-top:.5px solid var(--dsw-alias-border-l2); }
.ms-pop-rule .ms-focus-label, .ms-pop-session-model .ms-focus-label { margin-bottom:1px; }
.ms-pop-actions { display:flex; align-items:center; gap:8px; flex-wrap:wrap; margin-top:2px; }
.ms-pop-note { margin:0; font-size:11px; line-height:17px; color:var(--dsw-alias-label-secondary); }
.ms-pop-note-active { color:var(--ms-warn-ink); }
.ms-pop-controls { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
.ms-pop-controls .ms-btn-pause, .ms-pop-controls .ms-btn-resume { width:100%; }
.ms-pop-divider { height:.5px; background:var(--dsw-alias-border-l2); }
.ms-pop-toggle { display:flex; align-items:flex-start; justify-content:space-between; gap:12px; }
.ms-pop-toggle-text { min-width:0; display:flex; flex-direction:column; gap:3px; }
.ms-pop-toggle .ms-switch { flex:none; margin-top:1px; }
.ms-pop-section-title { margin:0; font-size:12px; line-height:18px; font-weight:500; color:var(--dsw-alias-label-primary); }
.ms-pop-form { display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:8px; }
.ms-pop-form .ms-select { height:32px; font-size:12px; border-radius:var(--dsw-radius-sm); }
.ms-pop-footer { padding-top:2px; font-size:11px; line-height:17px; color:var(--dsw-alias-label-secondary); }
.ms-pop-message { display:flex; align-items:center; gap:6px; font-size:12px; line-height:18px; color:var(--ms-success-ink); }
.ms-pop-error { display:flex; align-items:flex-start; gap:6px; font-size:12px; line-height:18px; color:var(--dsw-alias-state-error-primary); overflow-wrap:anywhere; }
@container ms-page (max-width: 520px) {
  .ms-field-grid, .ms-adv-grid { grid-template-columns:minmax(0, 1fr); }
  .ms-choices { grid-template-columns:minmax(0, 1fr); }
  .ms-overview-focus { grid-template-columns:minmax(0, 1fr); gap:12px; }
  .ms-page-head { gap:10px; }
  .ms-fold-header-meta { display:none; }
}
@container ms-page (max-width: 440px) {
  .ms-fallback-row { grid-template-columns:minmax(0, 1fr) 28px; }
  .ms-fallback-row .ms-select-wrap:first-child { grid-column:1 / 2; }
  .ms-fallback-row .ms-select-wrap:nth-child(2) { grid-column:1 / 2; }
  .ms-fallback-row .ms-icon-btn { grid-column:2; grid-row:1 / span 2; }
  .ms-savebar { padding-left:16px; padding-right:16px; }
}
@media (max-width: 520px) {
  .ms-pop-form { grid-template-columns:minmax(0, 1fr); }
}
@media (prefers-reduced-motion: reduce) {
  .ms-spin, .ms-pop, .ms-badge-caret, .ms-rule-chevron, .ms-fold-toggle svg, .ms-fold-chevron, .ms-switch, .ms-switch-thumb, .ms-btn, .ms-icon-btn, .ms-choice, .ms-day-chip, .ms-rule-card { animation:none; transition:none; }
}
`

    function Switch({ checked, onChange, label, disabled = false, title }) {
      return h('button', {
        type: 'button',
        role: 'switch',
        className: 'ms-switch',
        'aria-checked': checked ? 'true' : 'false',
        'aria-label': label,
        title,
        disabled,
        onClick: () => { if (!disabled) onChange(!checked) },
      }, h('span', { className: 'ms-switch-thumb' }))
    }

    function IconButton({ label, onClick, disabled, title, danger, children }) {
      return h('button', {
        type: 'button',
        className: `ms-icon-btn${danger ? ' ms-icon-btn-danger' : ''}`,
        'aria-label': label,
        title: title || label,
        disabled,
        onClick,
      }, children)
    }

    function SelectBox({ value, onChange, children, ariaLabel, disabled, invalid, id, title }) {
      return h('span', { className: 'ms-select-wrap' },
        h('select', {
          id,
          className: 'ms-select',
          value: value || '',
          'aria-label': ariaLabel,
          'aria-invalid': invalid ? 'true' : undefined,
          disabled,
          title,
          onChange: (event) => onChange(event.target.value),
        }, children),
        h('span', { className: 'ms-select-icon', 'aria-hidden': 'true' }, h(Icon, { name: 'chevronDown', size: 14 })))
    }

    function ProviderSelect({ value, catalog, onChange, ariaLabel, invalid, disabled }) {
      const t = useT()
      const names = providerNames(catalog)
      return h(SelectBox, {
        value,
        onChange,
        ariaLabel: ariaLabel || t('providerLabel'),
        invalid,
        disabled,
      },
        h('option', { value: '' }, names.length ? t('providerPlaceholder') : t('noProviders')),
        names.map((name) => h('option', { key: name, value: name }, name)))
    }

    function ModelSelect({ provider, value, catalog, onChange, ariaLabel, invalid, disabled }) {
      const t = useT()
      const models = modelsOf(catalog, provider)
      const unavailable = !provider || models.length === 0
      const placeholder = !provider
        ? t('selectProviderFirst')
        : models.length ? t('modelPlaceholder') : t('noModels')
      return h(SelectBox, {
        value,
        onChange,
        ariaLabel: ariaLabel || t('modelLabel'),
        invalid,
        disabled: disabled || unavailable,
      },
        h('option', { value: '' }, placeholder),
        models.map((model) => h('option', {
          key: model.id,
          value: model.id,
        }, model.name && model.name !== model.id ? `${model.name} · ${model.id}` : model.id)))
    }

    function Fold({ title, meta, children }) {
      const [open, setOpen] = useState(false)
      return h('div', { className: 'ms-fold' },
        h('button', {
          type: 'button',
          className: 'ms-fold-toggle',
          'aria-expanded': open ? 'true' : 'false',
          onClick: () => setOpen((value) => !value),
        },
          h('span', null, title),
          meta ? h('span', { className: 'ms-fold-meta-inline' }, meta) : null,
          h(Icon, { name: 'chevronDown', size: 14 })),
        open ? h('div', { className: 'ms-fold-body' }, children) : null)
    }

    function FoldSection({ id, title, icon, meta, children }) {
      const [open, setOpen] = useState(false)
      const panelId = `ms-fold-panel-${id}`
      return h('section', { className: 'ms-fold-card' },
        h('button', {
          type: 'button',
          className: 'ms-fold-header',
          'aria-expanded': open ? 'true' : 'false',
          'aria-controls': panelId,
          onClick: () => setOpen((value) => !value),
        },
          h('span', { className: 'ms-fold-icon', 'aria-hidden': 'true' }, h(Icon, { name: icon, size: 16 })),
          h('span', { className: 'ms-fold-title' }, title),
          meta ? h('span', { className: 'ms-fold-header-meta' }, meta) : null,
          h('span', { className: 'ms-fold-chevron', 'aria-hidden': 'true' }, h(Icon, { name: 'chevronDown', size: 16 }))),
        open ? h('div', { className: 'ms-fold-content', id: panelId }, children) : null)
    }

    function ToggleRow({ title, desc, checked, onChange, ariaLabel }) {
      return h('div', { className: 'ms-toggle-row' },
        h('div', { className: 'ms-toggle-copy' },
          h('div', { className: 'ms-toggle-title' }, title),
          h('div', { className: 'ms-toggle-desc' }, desc)),
        h(Switch, { checked, onChange, label: ariaLabel || title }))
    }

    function RuleEditor({ rule, index, total, catalog, errors, coverageStart, coverageEnd, onChange, onMove, onRemove, onClose }) {
      const t = useT()
      const timeMode = modeOf(rule)
      const isCustom = timeMode === 'custom'
      const days = Array.isArray(rule.days) ? rule.days : []
      const windows = Array.isArray(rule.windows) ? rule.windows : []
      const fallbacks = Array.isArray(rule.fallbacks) ? rule.fallbacks : []
      const safeErrors = errors || {}
      const change = (patch) => onChange(index, patch)
      const windowErrors = safeErrors.windowErrors || {}
      const ruleId = ruleDomId(rule.id)
      const targetMissing = Boolean(rule.provider && rule.model && !targetInCatalog(rule, catalog))

      const changeTimeMode = (nextMode) => {
        if (nextMode === timeMode) return
        const nextLabel = nextMode === 'custom'
          ? (rule.id && String(rule.id).startsWith('rule-') && rule.label ? rule.label : t('customRuleName', { n: index + 1 }))
          : t(nextMode === 'deepseek-peak' ? 'timeModePeak' : 'timeModeOffpeak')
        const patch = { timeMode: nextMode }
        if (looksLikeAutoLabel(rule, t)) patch.label = nextLabel
        if (nextMode === 'custom' && (!days.length || !windows.length)) {
          patch.days = days.length ? days : [1, 2, 3, 4, 5]
          patch.windows = windows.length ? windows : [{ start: '09:00', end: '18:00' }]
        }
        change(patch)
      }

      const toggleDay = (value) => {
        const next = days.includes(value) ? days.filter((day) => day !== value) : [...days, value].sort((a, b) => a - b)
        change({ days: next })
      }
      const setWindow = (windowIndex, patch) => {
        change({ windows: windows.map((window, i) => (i === windowIndex ? { ...window, ...patch } : window)) })
      }
      const addWindow = () => change({ windows: [...windows, nextWindowAfter(windows)] })
      const removeWindow = (windowIndex) => change({ windows: windows.filter((_, i) => i !== windowIndex) })
      const setFallback = (fallbackIndex, patch) => {
        change({ fallbacks: fallbacks.map((item, i) => (i === fallbackIndex ? { ...item, ...patch } : item)) })
      }

      return h('div', { className: 'ms-editor' },
        h('label', { className: 'ms-field' },
          h('span', { className: 'ms-field-label' }, t('nameLabel')),
          h('input', {
            className: 'ms-input',
            value: localizedRuleLabel(rule, t),
            onChange: (event) => change({ label: event.target.value }),
          })),

        h('div', { className: 'ms-field' },
          h('span', { className: 'ms-field-label' }, t('timeBasis')),
          h('div', { className: 'ms-choices', role: 'radiogroup', 'aria-label': t('timeBasis') },
            [
              ['custom', 'timeModeCustom', 'timeModeCustomDesc'],
              ['deepseek-peak', 'timeModePeak', 'timeModePeakDesc'],
              ['deepseek-offpeak', 'timeModeOffpeak', 'timeModeOffpeakDesc'],
            ].map(([mode, titleKey, descKey]) => h('label', { key: mode, className: 'ms-choice' },
              h('input', {
                type: 'radio',
                name: `${ruleId}-time-mode`,
                checked: timeMode === mode,
                onChange: () => changeTimeMode(mode),
              }),
              h('span', { className: 'ms-radio-mark', 'aria-hidden': 'true' }, h('span', { className: 'ms-radio-dot' })),
              h('span', { className: 'ms-choice-copy' },
                h('span', { className: 'ms-choice-title' }, t(titleKey)),
                h('span', { className: 'ms-choice-desc' }, t(descKey))))))),

        isCustom ? h(React.Fragment, null,
          h('div', { className: 'ms-field' },
            h('span', { className: 'ms-field-label' }, t('weekdayLabel')),
            h('div', { className: 'ms-day-row' },
              h('div', { className: 'ms-day-chips', role: 'group', 'aria-label': t('selectWeekdaysAria') },
                WEEKDAYS.map((day) => h('button', {
                  key: day,
                  type: 'button',
                  role: 'checkbox',
                  className: 'ms-day-chip',
                  'aria-checked': days.includes(day) ? 'true' : 'false',
                  'aria-label': t(`weekdayName${day}`),
                  title: t(`weekdayName${day}`),
                  onClick: () => toggleDay(day),
                }, t(`weekday${day}`)))
              ),
              h('button', {
                type: 'button',
                className: 'ms-link-btn',
                onClick: () => change({ days: days.length === 7 ? [] : [0, 1, 2, 3, 4, 5, 6] }),
              }, days.length === 7 ? t('clearDays') : t('selectAllDays'))
            ),
            safeErrors.days ? h('span', { className: 'ms-field-error' }, safeErrors.days) : null
          ),

          h('div', { className: 'ms-field' },
            h('div', { className: 'ms-field-head' },
              h('span', { className: 'ms-field-label' }, t('windowsLabel')),
              h('span', { className: 'ms-field-help' }, t('windowsHintShort'))),
            h('div', { className: 'ms-window-list' },
              windows.map((window, windowIndex) => {
                const crosses = window && window.start && window.end && window.start > window.end
                return h('div', { key: windowIndex, className: 'ms-window-row' },
                  h('input', {
                    className: 'ms-input ms-time',
                    type: 'time',
                    value: window.start || '',
                    'aria-label': t('windowStartAria', { window: windowIndex + 1 }),
                    'aria-invalid': windowErrors[windowIndex] ? 'true' : undefined,
                    onChange: (event) => setWindow(windowIndex, { start: event.target.value }),
                  }),
                  h('span', { className: 'ms-window-arrow', 'aria-hidden': 'true' }, h(Icon, { name: 'arrowRight', size: 13 })),
                  h('input', {
                    className: 'ms-input ms-time',
                    type: 'time',
                    value: window.end || '',
                    'aria-label': t('windowEndAria', { window: windowIndex + 1 }),
                    'aria-invalid': windowErrors[windowIndex] ? 'true' : undefined,
                    onChange: (event) => setWindow(windowIndex, { end: event.target.value }),
                  }),
                  crosses ? h('span', { className: 'ms-window-cross' }, t('crossMidnight')) : null,
                  h(IconButton, {
                    label: t('removeWindowAria', { window: windowIndex + 1 }),
                    danger: true,
                    disabled: windows.length <= 1,
                    onClick: () => removeWindow(windowIndex),
                  }, h(Icon, { name: 'x', size: 14 })),
                  windowErrors[windowIndex] ? h('span', { className: 'ms-field-error' }, windowErrors[windowIndex]) : null)
              }),
              h('button', { type: 'button', className: 'ms-btn ms-btn-secondary ms-btn-xs', onClick: addWindow },
                h('span', { className: 'ms-btn-icon' }, h(Icon, { name: 'plus', size: 14 })),
                t('addWindow'))),
            safeErrors.windows ? h('span', { className: 'ms-field-error' }, safeErrors.windows) : null))
          : h('div', { className: 'ms-info-note' },
              h('span', { className: 'ms-info-note-icon', 'aria-hidden': 'true' }, h(Icon, { name: 'clock', size: 14 })),
              h('span', null, t('officialRuleNote', {
                start: coverageStart,
                end: coverageEnd,
              }))),

        h('div', { className: 'ms-field' },
          h('span', { className: 'ms-field-label' }, t('targetGroup')),
          h('div', { className: 'ms-field-grid' },
            h('div', { className: 'ms-field' },
              h('span', { className: 'ms-field-label' }, t('providerLabel')),
              h(ProviderSelect, {
                value: rule.provider,
                catalog,
                invalid: Boolean(safeErrors.target),
                ariaLabel: `${t('providerLabel')} — ${localizedRuleLabel(rule, t)}`,
                onChange: (nextProvider) => change({ provider: nextProvider, model: firstModelOf(catalog, nextProvider) }),
              })),
            h('div', { className: 'ms-field' },
              h('span', { className: 'ms-field-label' }, t('modelLabel')),
              h(ModelSelect, {
                provider: rule.provider,
                value: rule.model,
                catalog,
                invalid: Boolean(safeErrors.target),
                ariaLabel: `${t('modelLabel')} — ${localizedRuleLabel(rule, t)}`,
                onChange: (nextModel) => change({ model: nextModel }),
              }))),
          safeErrors.target
            ? h('span', { className: 'ms-field-error' }, safeErrors.target)
            : targetMissing ? h('span', { className: 'ms-field-warn' }, t('targetMissingCatalog')) : null),

        h(Fold, {
          title: t('moreOptions'),
          meta: fallbacks.length ? t('fallbackCount', { count: fallbacks.length }) : t('moreOptionsMeta'),
        },
          h('label', { className: 'ms-field' },
            h('span', { className: 'ms-field-label' }, t('effortLabel')),
            h('input', {
              className: 'ms-input',
              value: rule.reasoningEffort || '',
              placeholder: t('effortPlaceholder'),
              onChange: (event) => change({ reasoningEffort: event.target.value || undefined }),
            })),
          h('div', { className: 'ms-field' },
            h('span', { className: 'ms-field-label' }, t('fallbackLabel')),
            h('div', { className: 'ms-fallback-list' },
              fallbacks.map((fallback, fallbackIndex) => h('div', { key: fallbackIndex, className: 'ms-fallback-row' },
                h(ProviderSelect, {
                  value: fallback.provider,
                  catalog,
                  invalid: !fallback.provider,
                  ariaLabel: `${t('fallbackLabel')} ${fallbackIndex + 1} ${t('providerLabel')}`,
                  onChange: (nextProvider) => setFallback(fallbackIndex, {
                    provider: nextProvider,
                    model: firstModelOf(catalog, nextProvider),
                  }),
                }),
                h(ModelSelect, {
                  provider: fallback.provider,
                  value: fallback.model,
                  catalog,
                  invalid: !fallback.model,
                  ariaLabel: `${t('fallbackLabel')} ${fallbackIndex + 1} ${t('modelLabel')}`,
                  onChange: (nextModel) => setFallback(fallbackIndex, { model: nextModel }),
                }),
                h(IconButton, {
                  label: t('removeFallbackAria', { index: fallbackIndex + 1 }),
                  danger: true,
                  onClick: () => change({ fallbacks: fallbacks.filter((_, i) => i !== fallbackIndex) }),
                }, h(Icon, { name: 'trash', size: 14 })))),
              h('button', {
                type: 'button',
                className: 'ms-btn ms-btn-secondary ms-btn-xs',
                style: { alignSelf: 'flex-start' },
                onClick: () => {
                  const provider = (fallbacks.length ? fallbacks[fallbacks.length - 1].provider : '') || rule.provider || (catalog[0] && catalog[0].provider) || ''
                  change({ fallbacks: [...fallbacks, { provider, model: firstModelOf(catalog, provider) }] })
                },
              }, h('span', { className: 'ms-btn-icon' }, h(Icon, { name: 'plus', size: 14 })), t('addFallback'))),
            safeErrors.fallbacks ? h('span', { className: 'ms-field-error' }, safeErrors.fallbacks) : null,
            h('span', { className: 'ms-field-help' }, t('fallbackHint')))),

        h('div', { className: 'ms-editor-actions' },
          h('div', { className: 'ms-editor-actions-group' },
            h('button', {
              type: 'button',
              className: 'ms-btn ms-btn-ghost ms-btn-xs',
              disabled: index === 0,
              title: t('moveUpHint'),
              onClick: () => onMove(index, -1),
            }, h('span', { className: 'ms-btn-icon' }, h(Icon, { name: 'arrowUp', size: 14 })), t('moveUp')),
            h('button', {
              type: 'button',
              className: 'ms-btn ms-btn-ghost ms-btn-xs',
              disabled: index === total - 1,
              title: t('moveDownHint'),
              onClick: () => onMove(index, 1),
            }, h('span', { className: 'ms-btn-icon' }, h(Icon, { name: 'arrowDown', size: 14 })), t('moveDown')),
            h('button', {
              type: 'button',
              className: 'ms-btn ms-btn-ghost ms-btn-xs ms-btn-danger',
              onClick: () => onRemove(index),
            }, h('span', { className: 'ms-btn-icon' }, h(Icon, { name: 'trash', size: 14 })), t('deleteRule'))),
          h('button', {
            type: 'button',
            className: 'ms-btn ms-btn-secondary ms-btn-xs',
            onClick: onClose,
          }, h('span', { className: 'ms-btn-icon' }, h(Icon, { name: 'chevronDown', size: 14 })), t('collapse'))))
    }

    function RuleCard({ rule, index, total, activeId, expanded, errors, catalog, coverageStart, coverageEnd, onToggle, onToggleEnabled, onChange, onMove, onRemove, onClose }) {
      const t = useT()
      const name = localizedRuleLabel(rule, t)
      const mode = modeOf(rule)
      const panelId = ruleDomId(rule.id)
      const errorCount = ruleErrorCount(errors)
      const hasTarget = rule.provider && rule.model
      const targetIsMissing = Boolean(hasTarget && !targetInCatalog(rule, catalog))
      const targetText = hasTarget ? `${rule.provider} / ${rule.model}` : t('targetNotSet')
      const active = activeId === rule.id && rule.enabled !== false
      const summary = scheduleSummary(rule, t)
      return h('section', {
        id: ruleDomId(rule.id, 'card'),
        className: 'ms-rule-card',
        'data-expanded': expanded ? '1' : '0',
        'data-active': active ? '1' : '0',
        'data-disabled': rule.enabled === false ? '1' : '0',
        'data-invalid': errorCount ? '1' : '0',
      },
        h('div', { className: 'ms-rule-head' },
          h(Switch, {
            checked: rule.enabled !== false,
            onChange: (next) => onToggleEnabled(index, next),
            label: t('enableRuleAria', { name }),
          }),
          h('button', {
            type: 'button',
            className: 'ms-rule-summary',
            'aria-expanded': expanded ? 'true' : 'false',
            'aria-controls': panelId,
            onClick: onToggle,
          },
            h('span', { className: 'ms-rule-titleline' },
              h('span', { className: 'ms-rule-name' }, name),
              active ? h('span', { className: 'ms-tag ms-tag-active' }, t('activeNow')) : null,
              targetIsMissing ? h('span', { className: 'ms-tag ms-tag-warn' }, t('targetMissingTag')) : null,
              errorCount ? h('span', { className: 'ms-tag ms-tag-danger' }, t('needsAttention')) : null),
            h('span', { className: 'ms-rule-meta' },
              h('span', { className: 'ms-rule-meta-part' }, summary),
              h('span', { className: 'ms-rule-meta-dot', 'aria-hidden': 'true' }, '·'),
              h('span', { className: `ms-rule-meta-part${hasTarget ? ' ms-mono-inline' : ''}` }, targetText))),
          h('span', { className: 'ms-rule-chevron', 'aria-hidden': 'true' }, h(Icon, { name: 'chevronDown', size: 16 }))),
        expanded ? h('div', { className: 'ms-rule-panel', id: panelId },
          h(RuleEditor, {
            rule, index, total, catalog, errors, coverageStart, coverageEnd,
            onChange, onMove, onRemove, onClose,
          })) : null)
    }

    function DeepSeekMeta(status, t) {
      const official = status && status.deepseek
      if (!official || !official.period) return null
      const detail = official.holiday
        ? t('deepseekHoliday', { holiday: localizedHoliday(official.holiday, t) })
        : official.weekday === 0 || official.weekday === 6
          ? t('deepseekWeekend')
          : t('deepseekRegular')
      const coverage = t(official.covered ? 'deepseekCovered' : 'deepseekNotCovered', {
        start: official.coverageStart, end: official.coverageEnd,
      })
      return { detail, coverage, period: official.period }
    }

    function Overview({ status, draft, dirty, busy, onToggleEnabled, onPauseToggle, onApplyNow }) {
      const t = useT()
      const savedState = !status.enabled ? 'off' : status.paused ? 'paused' : 'on'
      const stateLabel = savedState === 'on' ? t('scheduleOn') : savedState === 'paused' ? t('schedulePaused') : t('scheduleOff')
      const stateTag = savedState === 'on' ? 'ms-tag-active' : savedState === 'paused' ? 'ms-tag-danger' : 'ms-tag-neutral'
      const running = savedState === 'on'
      const current = status.current
      const official = DeepSeekMeta(status, t)
      const desc = savedState === 'on'
        ? (current ? t('overviewDescOn') : t('noCurrentRuleHint'))
        : savedState === 'paused' ? t('overviewDescPaused') : t('overviewDescOff')
      const applyDisabled = Boolean(busy || dirty)
      return h('section', { className: 'ms-overview' },
        h('div', { className: 'ms-overview-head' },
          h('div', { className: 'ms-overview-heading' },
            h('h3', { className: 'ms-overview-title' }, t('overviewTitle')),
            h('span', { className: `ms-tag ${stateTag}` }, h('span', { className: 'ms-dot', 'aria-hidden': 'true' }), stateLabel),
            dirty ? h('span', { className: 'ms-tag ms-tag-warn' }, t('pendingSave')) : null),
          h('div', { className: 'ms-overview-switch' },
            h('span', null, t('enableSchedule')),
            h(Switch, {
              checked: draft.enabled !== false,
              onChange: onToggleEnabled,
              label: t('enableSchedule'),
            }))),
        running && current
          ? h('div', { className: 'ms-overview-focus' },
              h('div', { className: 'ms-focus-block' },
                h('span', { className: 'ms-focus-label' }, t('currentRuleLabel')),
                h('p', { className: 'ms-focus-value' }, localizedRuleLabel(current, t)),
                h('p', { className: 'ms-focus-sub ms-mono' }, `${current.provider} / ${current.model}`)),
              h('div', { className: 'ms-focus-block' },
                h('span', { className: 'ms-focus-label' }, t('nextSwitchLabel')),
                h('p', { className: 'ms-focus-value' }, status.nextSwitchAt ? timeText(status.nextSwitchAt, status.timeZone) : t('noNextSwitch'))))
          : h('p', { className: 'ms-overview-desc' }, desc),
        h('div', { className: 'ms-overview-footer' },
          h('div', { className: 'ms-overview-meta' },
            official ? h('span', {
              className: 'ms-period-pill',
              'data-period': official.period,
              title: `${official.detail} · ${official.coverage}`,
            },
              h('span', { className: 'ms-dot', 'aria-hidden': 'true' }),
              `${t('deepseekNow')} · ${official.period === 'peak' ? t('deepseekPeak') : t('deepseekOffpeak')}`) : null,
            h('span', { className: 'ms-now-clock', title: `${status.localNow} · ${status.timeZone}` },
              h(Icon, { name: 'clock', size: 13 }),
              `${t('nowLabel')} ${String(status.localNow || '').slice(-5)} · ${status.timeZone}`)),
          h('div', { className: 'ms-overview-actions' },
            status.enabled ? h('button', {
              type: 'button',
              className: `ms-btn ms-btn-lg ${status.paused ? 'ms-btn-resume' : 'ms-btn-pause'}`,
              disabled: Boolean(busy || dirty),
              title: dirty ? t('resumeDisabledDirty') : undefined,
              onClick: onPauseToggle,
            },
              h('span', { className: 'ms-btn-icon' }, h(Icon, { name: status.paused ? 'play' : 'pause', size: 16 })),
              busy === 'pause' ? t('working') : status.paused ? t('resumeAuto') : t('pauseAuto')) : null,
            running ? h('button', {
              type: 'button',
              className: 'ms-btn ms-btn-secondary ms-btn-sm',
              disabled: applyDisabled,
              title: dirty ? t('applyDisabledDirty') : t('applyHint'),
              onClick: onApplyNow,
            },
              h('span', { className: 'ms-btn-icon' }, h(Icon, { name: busy === 'apply' ? 'refresh' : 'play', size: 14, className: busy === 'apply' ? 'ms-spin' : '' })),
              t('applyNow')) : null)),
        status.lastError ? h('div', { className: 'ms-callout ms-callout-error', role: 'alert' },
          h('span', { className: 'ms-callout-icon', 'aria-hidden': 'true' }, h(Icon, { name: 'alert', size: 15 })),
          h('span', { className: 'ms-callout-text' }, status.lastError)) : null)
    }

    function AdvancedSettings({ draft, errors, onChange, onAlign }) {
      const t = useT()
      const chainOn = draft.chainWindows !== false
      const customCount = (draft.rules || []).filter((rule) => modeOf(rule) === 'custom').length
      return h(React.Fragment, null,
        h('datalist', { id: 'ms-tz-list' },
          ['Asia/Shanghai', 'UTC', 'Asia/Tokyo', 'America/New_York', 'Europe/London']
            .map((zone) => h('option', { key: zone, value: zone }))),
        h('div', { className: 'ms-adv-grid' },
          h('label', { className: 'ms-field' },
            h('span', { className: 'ms-field-label' }, t('timeZone')),
            h('input', {
              className: 'ms-input',
              value: draft.timeZone || '',
              list: 'ms-tz-list',
              'aria-invalid': errors.timeZone ? 'true' : undefined,
              onChange: (event) => onChange({ timeZone: event.target.value }),
            }),
            errors.timeZone ? h('span', { className: 'ms-field-error' }, errors.timeZone) : null,
            h('span', { className: 'ms-field-help' }, t('timeZoneHint'))),
          h('label', { className: 'ms-field' },
            h('span', { className: 'ms-field-label' }, t('tickSeconds')),
            h('span', { className: 'ms-input-affix' },
              h('input', {
                className: 'ms-input',
                type: 'number',
                min: 5,
                max: 3600,
                value: draft.tickSeconds || 20,
                'aria-invalid': errors.tickSeconds ? 'true' : undefined,
                onChange: (event) => onChange({ tickSeconds: Number(event.target.value) }),
              }),
              h('span', { className: 'ms-input-affix-unit' }, t('secondsUnit'))),
            errors.tickSeconds ? h('span', { className: 'ms-field-error' }, errors.tickSeconds) : null,
            h('span', { className: 'ms-field-help' }, t('tickHint')))),
        h('div', { className: 'ms-toggle-list' },
          h(ToggleRow, {
            title: t('probeBeforeSwitch'),
            desc: t('probeBeforeSwitchDesc'),
            checked: draft.probeOnSwitch !== false,
            onChange: (checked) => onChange({ probeOnSwitch: checked }),
          }),
          h(ToggleRow, {
            title: t('contextGuard'),
            desc: t('contextGuardDesc'),
            checked: draft.guardContextWindow !== false,
            onChange: (checked) => onChange({ guardContextWindow: checked }),
          }),
          h(ToggleRow, {
            title: t('officialFallback'),
            desc: t('officialFallbackDesc'),
            checked: draft.officialFallback === true,
            onChange: (checked) => onChange({ officialFallback: checked }),
          }),
          h(ToggleRow, {
            title: t('chainWindows'),
            desc: t('chainWindowsHint'),
            checked: chainOn,
            onChange: (checked) => onChange({ chainWindows: checked }),
          })),
        chainOn && customCount > 1 ? h('div', { className: 'ms-adv-actions' },
          h('button', {
            type: 'button',
            className: 'ms-btn ms-btn-secondary ms-btn-xs',
            title: t('alignWindowsHint'),
            onClick: onAlign,
          }, h('span', { className: 'ms-btn-icon' }, h(Icon, { name: 'arrowDown', size: 14 })), t('alignWindows')),
          h('span', { className: 'ms-field-help' }, t('alignWindowsHint'))) : null)
    }

    function RunHistory({ status }) {
      const t = useT()
      if (!status) return null
      const lastApply = status.lastApply
      const health = status.health || { at: 0, ok: false, verified: true }
      const probed = health.at > 0
      const unverified = probed && health.ok && health.verified === false
      const probeText = !probed ? t('probeNotChecked') : unverified ? t('probeUnverified') : health.ok ? t('available') : t('unavailable')
      const probeTag = !probed ? 'ms-tag-neutral' : unverified ? 'ms-tag-warn' : health.ok ? 'ms-tag-active' : 'ms-tag-danger'
      const sessions = lastApply && Array.isArray(lastApply.sessions) ? lastApply.sessions : []
      const switched = sessions.filter((row) => row.ok).length
      return h(React.Fragment, null,
        h('div', { className: 'ms-probe-line' },
          h('span', { className: 'ms-field-label' }, t('probeLabel')),
          h('span', { className: `ms-tag ${probeTag}`, title: health.detail || '' }, probeText),
          probed && health.detail ? h('span', { className: 'ms-probe-detail' }, health.detail) : null),
        lastApply ? h('div', { className: 'ms-history-summary' },
          h(Icon, { name: 'clock', size: 14 }),
          h('span', null, t('lastRun', {
            time: timeText(lastApply.at, status.timeZone),
            rule: localizedRuleLabel({ id: lastApply.ruleId, label: lastApply.label }, t),
            switched,
            total: sessions.length,
          }) + (lastApply.usedFallback ? t('usedFallbackSuffix') : ''))) : null,
        lastApply && sessions.length
          ? h('table', { className: 'ms-history-table' },
              h('thead', null, h('tr', null,
                h('th', null, t('sessionCol')),
                h('th', null, t('resultCol')),
                h('th', null, t('reasonCol')))),
              h('tbody', null, sessions.map((row, index) => h('tr', { key: `${row.id || 'session'}-${index}` },
                h('td', { className: 'ms-history-session ms-mono', title: String(row.id || '') }, `…${String(row.id || '').slice(-8)}`),
                h('td', null, row.ok
                  ? h('span', { className: 'ms-tag ms-tag-active' }, t('switched'))
                  : h('span', { className: 'ms-tag ms-tag-neutral' }, t('skipped'))),
                h('td', { className: 'ms-history-reason' }, localizedReason(row.reason, t))))))
          : h('p', { className: 'ms-empty-note' }, lastApply ? t('noSessionsProcessed') : t('lastRunEmpty')))
    }

    function Page() {
      const t = useT()
      const { status, error: loadError, refresh, setStatus } = useStatus(30000)
      const [draft, setDraft] = useState(null)
      const [expandedId, setExpandedId] = useState(null)
      const [busy, setBusy] = useState(null)
      const [message, setMessage] = useState(null)
      const [failure, setFailure] = useState(null)
      const [errors, setErrors] = useState(emptyErrors)
      const [retryTick, setRetryTick] = useState(0)
      const editVersionRef = useRef(0)
      const failedVersionRef = useRef(-1)
      const saveTimerRef = useRef(null)
      const savingRef = useRef(false)
      const anchorRef = useRef(null)
      const latestRef = useRef(null)

      useEffect(() => {
        if (status && draft === null) setDraft(clone(status.schedule))
      }, [status, draft])

      const dirty = Boolean(draft && status && JSON.stringify(draft) !== JSON.stringify(status.schedule))
      const catalog = (status && status.catalog) || []
      const activeId = status && status.enabled && !status.paused && status.current ? status.current.id : null

      const clearFeedback = () => {
        setMessage(null)
        setFailure(null)
        setErrors(emptyErrors())
      }
      const editDraft = (updater) => {
        clearFeedback()
        editVersionRef.current += 1
        setDraft((current) => (current ? updater(current) : current))
      }
      const mutate = (fn) => editDraft(fn)
      const update = (patch) => mutate((current) => ({ ...current, ...patch }))

      const scrollParentOf = (node) => {
        if (typeof window === 'undefined' || !node) return null
        let current = node.parentElement
        while (current) {
          const style = window.getComputedStyle ? window.getComputedStyle(current) : null
          const overflow = style ? style.overflowY : ''
          if ((overflow === 'auto' || overflow === 'scroll' || overflow === 'overlay')
            && current.scrollHeight > current.clientHeight + 1) return current
          current = current.parentElement
        }
        return null
      }

      const captureRuleAnchor = (id) => {
        if (typeof document === 'undefined') return
        const card = document.getElementById(ruleDomId(id, 'card'))
        if (!card) return
        anchorRef.current = { id, top: card.getBoundingClientRect().top, scroller: scrollParentOf(card) }
      }

      // When one rule card closes and the clicked card opens, compensate for
      // the content height change above it. The clicked card stays exactly
      // where the user pointed instead of jumping up or down the page.
      useLayoutEffect(() => {
        const anchor = anchorRef.current
        if (!anchor) return
        anchorRef.current = null
        if (typeof document === 'undefined') return
        const card = document.getElementById(ruleDomId(anchor.id, 'card'))
        if (!card) return
        const delta = card.getBoundingClientRect().top - anchor.top
        if (Math.abs(delta) < 1) return
        if (anchor.scroller && anchor.scroller.isConnected) anchor.scroller.scrollTop += delta
        else if (typeof window !== 'undefined' && typeof window.scrollBy === 'function') window.scrollBy(0, delta)
      }, [expandedId])

      const lastEndOf = (rule) => {
        const windows = rule && Array.isArray(rule.windows) ? rule.windows : []
        return windows.length ? windows[windows.length - 1].end : null
      }
      const chainInto = (rules, index) => {
        const previousEnd = lastEndOf(rules[index])
        const next = rules[index + 1]
        if (!previousEnd || !next || modeOf(rules[index]) !== 'custom' || modeOf(next) !== 'custom') return
        const windows = Array.isArray(next.windows) && next.windows.length
          ? next.windows.map((window) => ({ ...window }))
          : [{ start: previousEnd, end: '08:00' }]
        windows[0] = { ...windows[0], start: previousEnd }
        rules[index + 1] = { ...next, windows }
      }
      const updateRule = (index, patch) => {
        editDraft((current) => {
          const rules = current.rules.map((rule, i) => (i === index ? { ...rule, ...patch } : rule))
          if (current.chainWindows !== false && Array.isArray(patch.windows)) chainInto(rules, index)
          return { ...current, rules }
        })
      }
      const moveRule = (index, delta) => mutate((current) => {
        const rules = [...current.rules]
        const target = index + delta
        if (target < 0 || target >= rules.length) return current
        const [rule] = rules.splice(index, 1)
        rules.splice(target, 0, rule)
        return { ...current, rules }
      })
      const alignRules = () => mutate((current) => {
        const rules = current.rules.map((rule) => ({
          ...rule,
          windows: (rule.windows || []).map((window) => ({ ...window })),
        }))
        for (let index = 1; index < rules.length; index += 1) chainInto(rules, index - 1)
        return { ...current, rules }
      })
      const addRule = () => {
        if (!draft) return
        const newRule = {
          id: `rule-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          label: t('newRuleName', { n: draft.rules.length + 1 }),
          enabled: true,
          timeMode: 'custom',
          days: [1, 2, 3, 4, 5],
          windows: [{ start: '09:00', end: '18:00' }],
          provider: '',
          model: '',
          fallbacks: [],
        }
        mutate((current) => ({ ...current, rules: [newRule, ...current.rules] }))
        setExpandedId(newRule.id)
      }
      const removeRule = (index) => {
        if (!draft) return
        const removed = draft.rules[index]
        mutate((current) => ({ ...current, rules: current.rules.filter((_, i) => i !== index) }))
        if (removed && expandedId === removed.id) setExpandedId(null)
      }
      const setExpandedAnchored = (id) => {
        const next = expandedId === id ? null : id
        if (next !== null) captureRuleAnchor(id)
        setExpandedId(next)
      }
      const toggleExpanded = (rule) => setExpandedAnchored(rule.id)
      const toggleExpandedById = (id) => setExpandedAnchored(id)

      const reload = async () => {
        if (busy || dirty) return
        setBusy('reload')
        setFailure(null)
        try {
          const data = await refresh({ refreshCatalog: true })
          if (data && data.schedule) {
            setDraft(clone(data.schedule))
            setErrors(emptyErrors())
            setMessage(t('reloaded'))
            setExpandedId((current) => {
              if (!current) return current
              return data.schedule.rules.some((rule) => rule.id === current) ? current : null
            })
          } else {
            setFailure(loadError || t('refreshFailed'))
          }
        } finally {
          setBusy(null)
        }
      }

      const retryLoad = async () => {
        setBusy('reload')
        try { await refresh({ refreshCatalog: true }) } finally { setBusy(null) }
      }

      latestRef.current = { draft, status, dirty, t }

      const retrySave = () => {
        failedVersionRef.current = -1
        setFailure(null)
        setMessage(null)
        setRetryTick((value) => value + 1)
      }

      // Real-time save: every valid edit is persisted after a short typing
      // pause. Invalid drafts stay local and show inline validation feedback;
      // a newer edit made during a request is never overwritten by its reply.
      useEffect(() => {
        if (!draft || !status || !dirty || busy) return undefined
        const version = editVersionRef.current
        if (failedVersionRef.current === version) return undefined
        const snapshot = clone(draft)
        const found = validateDraft(snapshot, t)
        const count = totalErrorCount(found)
        const timer = setTimeout(async () => {
          saveTimerRef.current = null
          if (savingRef.current || editVersionRef.current !== version) return
          if (count > 0) {
            setErrors(found)
            setMessage(null)
            setFailure(found.global || t('fixErrors', { count }))
            return
          }
          savingRef.current = true
          setBusy('save')
          setMessage(null)
          setFailure(null)
          try {
            const data = await call('POST', 'config', { schedule: snapshot }, t)
            setStatus(data)
            setErrors(emptyErrors())
            if (editVersionRef.current === version) {
              setDraft(clone(data.schedule))
              const hadIssue = Boolean(data.lastError) || (data.lastApply && Array.isArray(data.lastApply.sessions) && data.lastApply.sessions.some((row) => !row.ok))
              setMessage(hadIssue ? t('savedIssue') : !data.schedule.enabled ? t('savedOff') : data.schedule.paused ? t('savedPaused') : t('savedActive'))
            }
          } catch (error) {
            failedVersionRef.current = version
            setFailure(`${t('saveError')} ${error && error.message ? error.message : String(error)}`)
          } finally {
            savingRef.current = false
            setBusy(null)
          }
        }, 480)
        saveTimerRef.current = timer
        return () => {
          if (saveTimerRef.current === timer) {
            clearTimeout(timer)
            saveTimerRef.current = null
          }
        }
      }, [draft, status, dirty, busy, retryTick, t])

      // Leaving Settings within the debounce window must not drop the last
      // valid edit. keepalive also lets an in-progress request outlive unmount.
      useEffect(() => () => {
        if (!saveTimerRef.current) return
        clearTimeout(saveTimerRef.current)
        saveTimerRef.current = null
        const latest = latestRef.current
        if (!latest || !latest.draft || !latest.dirty) return
        if (totalErrorCount(validateDraft(latest.draft, latest.t)) > 0) return
        try {
          fetch(API + 'config', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ schedule: latest.draft }),
            keepalive: true,
          }).catch(() => {})
        } catch {
          /* best effort on navigation */
        }
      }, [])

      const togglePauseNow = async () => {
        if (busy || dirty || !status) return
        setBusy('pause')
        setFailure(null)
        setMessage(null)
        try {
          const data = await call('POST', 'pause', { paused: !status.paused }, t)
          setStatus(data)
          setDraft((current) => (current ? { ...current, paused: data.paused === true } : current))
          setMessage(data.paused ? t('pauseSuccess') : t('resumeSuccess'))
        } catch (error) {
          setFailure(error && error.message ? error.message : String(error))
        } finally {
          setBusy(null)
        }
      }

      const applyNow = async () => {
        if (busy || dirty || !status) return
        setBusy('apply')
        setFailure(null)
        setMessage(null)
        try {
          const data = await call('POST', 'apply', {}, t)
          setStatus(data)
          setMessage(t('applyNow') + ' ✓')
        } catch (error) {
          setFailure(error && error.message ? error.message : String(error))
        } finally {
          setBusy(null)
        }
      }

      const header = h('header', { className: 'ms-page-head' },
        h('div', { className: 'ms-page-heading' },
          h('h2', { className: 'ms-page-title' }, t('nav')),
          h('p', { className: 'ms-page-intro' }, t('subtitle'))),
        h('button', {
          type: 'button',
          className: 'ms-btn ms-btn-secondary ms-btn-sm',
          disabled: !status || busy || dirty,
          title: dirty ? t('reloadDisabledDirty') : t('reloadHint'),
          onClick: reload,
        },
          h('span', { className: 'ms-btn-icon' }, h(Icon, { name: busy === 'reload' ? 'refresh' : 'refresh', size: 14, className: busy === 'reload' ? 'ms-spin' : '' })),
          t('reload')))

      if (!draft) {
        return h('div', { className: 'ms-page', 'aria-busy': busy ? 'true' : 'false' },
          h('style', { dangerouslySetInnerHTML: { __html: ALL_CSS } }),
          header,
          loadError
            ? h('div', { className: 'ms-callout ms-callout-error', role: 'alert' },
                h('span', { className: 'ms-callout-icon', 'aria-hidden': 'true' }, h(Icon, { name: 'alert', size: 15 })),
                h('span', { className: 'ms-callout-text' }, loadError),
                h('button', { type: 'button', className: 'ms-btn ms-btn-secondary ms-btn-xs ms-callout-action', onClick: retryLoad, disabled: busy === 'reload' }, t('retry')))
            : h('div', { className: 'ms-loading', role: 'status' },
                h(Icon, { name: 'refresh', size: 15, className: 'ms-spin' }),
                t('loadingConfig')))
      }

      const missingTargets = catalog.length
        ? draft.rules.filter((rule) => rule.enabled !== false && rule.provider && rule.model && !targetInCatalog(rule, catalog))
          .map((rule) => ({ rule, suggestion: suggestTargetFor(rule, catalog) }))
        : []
      const notices = []
      if (!catalog.length) {
        notices.push({ key: 'catalog', tone: 'warn', text: t('noCatalog') })
      } else if (missingTargets.length) {
        const firstMissing = missingTargets[0]
        const targets = missingTargets.map(({ rule }) => `${localizedRuleLabel(rule, t)}（${rule.provider}/${rule.model}）`).join(t('listSeparator'))
        notices.push({
          key: 'targets',
          tone: 'warn',
          text: t('catalogMissingTargets', { targets }),
          action: missingTargets.length === 1 && firstMissing.suggestion
            ? {
                label: t('useSuggestedTarget', { target: `${firstMissing.suggestion.provider}/${firstMissing.suggestion.model}` }),
                onClick: () => {
                  mutate((current) => ({
                    ...current,
                    rules: current.rules.map((rule) => rule.id === firstMissing.rule.id
                      ? { ...rule, provider: firstMissing.suggestion.provider, model: firstMissing.suggestion.model }
                      : rule),
                  }))
                  setExpandedId(firstMissing.rule.id)
                },
              }
            : {
                label: t('editRule'),
                onClick: () => setExpandedId(firstMissing.rule.id),
              },
        })
      }
      if (status && Array.isArray(status.issues) && status.issues.length) {
        notices.push({ key: 'issues', tone: 'warn', text: status.issues.join('\n') })
      }
      if (loadError && status) {
        notices.push({ key: 'load', tone: 'warn', text: `${t('refreshFailed')}: ${loadError}` })
      }

      const statusTone = busy ? 'pending' : failure ? 'error' : message ? 'success' : dirty ? 'dirty' : 'clean'
      const statusText = busy
        ? (busy === 'save' ? t('saving') : t('working'))
        : failure || message || (dirty ? t('unsavedChanges') : t('allSaved'))
      const statusIcon = failure ? 'alert' : busy ? 'refresh' : message ? 'check' : dirty ? 'clock' : 'check'
      const retryAvailable = Boolean(draft && dirty && failure
        && failedVersionRef.current === editVersionRef.current
        && totalErrorCount(validateDraft(draft, t)) === 0)

      return h('div', { className: 'ms-page', 'aria-busy': busy ? 'true' : 'false' },
        h('style', { dangerouslySetInnerHTML: { __html: ALL_CSS } }),
        header,

        failure ? h('div', { className: 'ms-callout ms-callout-error', role: 'alert' },
          h('span', { className: 'ms-callout-icon', 'aria-hidden': 'true' }, h(Icon, { name: 'alert', size: 15 })),
          h('span', { className: 'ms-callout-text' }, failure)) : null,

        notices.map((notice) => h('div', { key: notice.key, className: `ms-callout ms-callout-${notice.tone}`, role: 'status' },
          h('span', { className: 'ms-callout-icon', 'aria-hidden': 'true' }, h(Icon, { name: 'alert', size: 15 })),
          h('div', { className: 'ms-callout-body' },
            h('span', { className: 'ms-callout-text' }, notice.text),
            notice.action ? h('button', {
              type: 'button',
              className: 'ms-btn ms-btn-secondary ms-btn-xs ms-callout-action',
              onClick: notice.action.onClick,
            }, notice.action.label) : null))),

        h(Overview, {
          status, draft, dirty, busy,
          onToggleEnabled: (checked) => update({ enabled: checked }),
          onPauseToggle: togglePauseNow,
          onApplyNow: applyNow,
        }),

        h('section', { className: 'ms-section' },
          h('div', { className: 'ms-section-head' },
            h('div', { className: 'ms-section-copy' },
              h('h3', { className: 'ms-section-title' }, t('rulesHeading')),
              h('p', { className: 'ms-section-desc' }, t('rulesOrderHint'))),
            h('button', {
              type: 'button',
              className: 'ms-btn ms-btn-secondary ms-btn-sm',
              title: t('addRuleHint'),
              onClick: addRule,
            }, h('span', { className: 'ms-btn-icon' }, h(Icon, { name: 'plus', size: 14 })), t('addRule'))),
          draft.rules.length
            ? h('div', { className: 'ms-rule-list' },
                draft.rules.map((rule, index) => h(RuleCard, {
                  key: rule.id || index,
                  rule, index, total: draft.rules.length,
                  activeId, expanded: expandedId === rule.id,
                  errors: errors.rules[rule.id],
                  catalog,
                  coverageStart: status && status.deepseek ? status.deepseek.coverageStart : 2026,
                  coverageEnd: status && status.deepseek ? status.deepseek.coverageEnd : 2027,
                  onToggle: () => toggleExpanded(rule),
                  onToggleEnabled: (ruleIndex, checked) => updateRule(ruleIndex, { enabled: checked }),
                  onChange: updateRule,
                  onMove: moveRule,
                  onRemove: removeRule,
                  onClose: () => toggleExpandedById(rule.id),
                })))
            : h('div', { className: 'ms-callout', role: 'status' },
                h('span', { className: 'ms-callout-icon', 'aria-hidden': 'true' }, h(Icon, { name: 'alert', size: 15 })),
                h('span', { className: 'ms-callout-text' }, t('rulesRequired')))),

        h(FoldSection, {
          id: 'advanced',
          title: t('advanced'),
          icon: 'sliders',
          meta: t('advancedMeta'),
        }, h(AdvancedSettings, {
          draft, errors,
          onChange: update,
          onAlign: alignRules,
        })),

        h(FoldSection, {
          id: 'history',
          title: t('history'),
          icon: 'history',
          meta: status && status.lastApply ? timeText(status.lastApply.at, status.timeZone) : t('noRecordsShort'),
        }, h(RunHistory, { status })),

        h('div', { className: 'ms-savebar', 'data-dirty': dirty ? '1' : '0' },
          h('div', { className: 'ms-save-status', 'data-tone': statusTone, role: failure ? 'alert' : 'status', title: statusText },
            h('span', { className: 'ms-save-status-icon', 'aria-hidden': 'true' },
              busy ? h(Icon, { name: 'refresh', size: 15, className: 'ms-spin' }) : h(Icon, { name: statusIcon, size: 15 })),
            h('span', { className: 'ms-save-status-text' }, statusText)),
          retryAvailable ? h('button', {
            type: 'button',
            className: 'ms-btn ms-btn-secondary ms-btn-sm',
            onClick: retrySave,
          }, t('retry')) : null))
    }

    function Badge(props) {
      const t = useT()
      const sessionId = props && props.sessionId ? String(props.sessionId) : ''
      const { status, error, refresh, setStatus } = useStatus(5000, sessionId)
      const selectionProjection = props && typeof props.useProjection === 'function'
        ? props.useProjection('modelSelection')
        : undefined
      const [open, setOpen] = useState(false)
      const [busy, setBusy] = useState(null)
      const [message, setMessage] = useState(null)
      const [failure, setFailure] = useState(null)
      const [pos, setPos] = useState(null)
      const btnRef = useRef(null)
      const popRef = useRef(null)

      const current = status && status.current ? status.current : null
      const catalog = (status && status.catalog) || []
      const sessionInfo = status && status.session && status.session.id === sessionId ? status.session : null
      const projectedSelection = selectionProjection && selectionProjection.next
        && selectionProjection.next.provider && selectionProjection.next.model
        ? selectionProjection.next
        : null
      const actualSelection = projectedSelection || (sessionInfo && sessionInfo.current) || null
      const actualKey = selectionKeyOf(actualSelection)
      const scheduledKey = sessionInfo && sessionInfo.target && (sessionInfo.target.key || selectionKeyOf(sessionInfo.target))
        ? (sessionInfo.target.key || selectionKeyOf(sessionInfo.target))
        : current ? selectionKeyOf(current) : ''
      const active = Boolean(status && status.enabled && !status.paused && scheduledKey)
      let override = null
      if (actualKey) {
        const pinnedConfirmed = Boolean(sessionInfo && sessionInfo.mode === 'pinned'
          && selectionKeyOf(sessionInfo.current) === actualKey)
        if (pinnedConfirmed) override = 'pinned'
        else if (active && actualKey !== scheduledKey) override = 'manual'
      }
      const actualName = actualSelection
        ? modelLabelOf(catalog, actualSelection) || `${actualSelection.provider} / ${actualSelection.model}`
        : ''

      const updatePos = useCallback(() => {
        if (!btnRef.current) return
        const margin = 8
        const viewportWidth = window.innerWidth || 1024
        const viewportHeight = window.innerHeight || 768
        const rect = btnRef.current.getBoundingClientRect()
        const width = Math.min(368, Math.max(240, viewportWidth - margin * 2))
        const left = Math.max(margin, Math.min(rect.left, viewportWidth - width - margin))
        const spaceAbove = Math.max(0, rect.top - margin * 2)
        const spaceBelow = Math.max(0, viewportHeight - rect.bottom - margin * 2)
        const openAbove = spaceAbove >= 260 || spaceAbove >= spaceBelow
        const maxHeight = Math.max(0, Math.min(openAbove ? spaceAbove : spaceBelow, viewportHeight - margin * 2))
        if (openAbove) {
          setPos({ left, bottom: Math.max(margin, viewportHeight - rect.top + margin), width, maxHeight })
        } else {
          setPos({ left, top: Math.min(rect.bottom + margin, viewportHeight - margin), width, maxHeight })
        }
      }, [])

      const openPanel = () => {
        setMessage(null)
        setFailure(null)
        setOpen(true)
        refresh()
      }

      useEffect(() => {
        if (!open) return undefined
        updatePos()
        const onResize = () => updatePos()
        window.addEventListener('resize', onResize)
        return () => window.removeEventListener('resize', onResize)
      }, [open, updatePos])

      useEffect(() => {
        if (!open) return undefined
        const popup = popRef.current
        const focusable = () => popup
          ? [...popup.querySelectorAll('button, select, input, [href], [tabindex]:not([tabindex="-1"])')].filter((node) => !node.disabled)
          : []
        const first = focusable()[0]
        if (first) first.focus()
        const onDown = (event) => {
          if (popRef.current && popRef.current.contains(event.target)) return
          if (btnRef.current && btnRef.current.contains(event.target)) return
          setOpen(false)
        }
        const onKey = (event) => {
          if (event.key === 'Escape') {
            setOpen(false)
            if (btnRef.current) btnRef.current.focus()
            return
          }
          if (event.key !== 'Tab') return
          const items = focusable()
          if (!items.length) return
          const firstItem = items[0]
          const lastItem = items[items.length - 1]
          if (event.shiftKey && document.activeElement === firstItem) {
            event.preventDefault()
            lastItem.focus()
          } else if (!event.shiftKey && document.activeElement === lastItem) {
            event.preventDefault()
            firstItem.focus()
          }
        }
        document.addEventListener('mousedown', onDown, true)
        document.addEventListener('keydown', onKey)
        return () => {
          document.removeEventListener('mousedown', onDown, true)
          document.removeEventListener('keydown', onKey)
        }
      }, [open])

      const pinCurrent = async () => {
        setBusy('session')
        setFailure(null)
        setMessage(null)
        try {
          if (!props || !props.sessionId) throw new Error(t('missingSession'))
          if (!actualSelection) throw new Error(t('sessionPinUnavailable'))
          const data = await call('POST', 'pin', { sessionId: String(props.sessionId) }, t)
          if (data && data.schedule) setStatus(data)
          else await refresh()
          setMessage(t('sessionPinSuccess'))
        } catch (error_) {
          setFailure(error_.message || String(error_))
        } finally {
          setBusy(null)
        }
      }

      const restoreSchedule = async () => {
        if (busy || !status) return
        setBusy('restore')
        setFailure(null)
        setMessage(null)
        try {
          if (!sessionId) throw new Error(t('missingSession'))
          let data
          let notice
          if (status.enabled && !status.paused) {
            const target = sessionInfo && sessionInfo.target
              ? sessionInfo.target
              : current ? { provider: current.provider, model: current.model } : null
            if (!target) throw new Error(t('noActiveRule'))
            data = await call('POST', 'select', {
              sessionId,
              provider: target.provider,
              model: target.model,
            }, t)
            notice = t('restoreScheduleSuccess')
          } else {
            // While automation is paused or off, leaving the pin must not move
            // the session to the scheduled target. Just forget the pin so the
            // session follows the schedule again once automation resumes.
            data = await call('POST', 'unpin', { sessionId }, t)
            notice = t('unpinSuccess')
          }
          if (data && data.schedule) setStatus(data)
          else await refresh()
          setMessage(notice)
        } catch (error_) {
          setFailure(error_.message || String(error_))
        } finally {
          setBusy(null)
        }
      }

      const togglePause = async () => {
        if (busy || !status) return
        setBusy('pause')
        setFailure(null)
        setMessage(null)
        try {
          const data = await call('POST', 'pause', { paused: !status.paused, sessionId }, t)
          if (data && data.schedule) setStatus(data)
          else await refresh()
          setMessage(data && data.paused ? t('pauseSuccess') : t('resumeSuccess'))
        } catch (error_) {
          setFailure(error_.message || String(error_))
        } finally {
          setBusy(null)
        }
      }

      const setOfficialFallback = async (checked) => {
        if (busy || !status || !status.schedule) return
        setBusy('fallback')
        setFailure(null)
        setMessage(null)
        try {
          const data = await call('POST', 'config', {
            schedule: { ...status.schedule, officialFallback: checked === true },
            sessionId,
          }, t)
          if (data && data.schedule) setStatus(data)
          else await refresh()
          setMessage(checked ? t('officialFallbackOn') : t('officialFallbackOff'))
        } catch (error_) {
          setFailure(error_.message || String(error_))
        } finally {
          setBusy(null)
        }
      }

      const reload = async () => {
        if (busy) return
        setBusy('refresh')
        setFailure(null)
        setMessage(null)
        try {
          const data = await refresh({ refreshCatalog: true })
          if (data) setMessage(t('refreshed'))
          else setFailure(t('refreshFailed'))
        } finally {
          setBusy(null)
        }
      }

      const savedState = !status ? 'off' : !status.enabled ? 'off' : status.paused ? 'paused' : 'on'
      const badgeState = override || (status && status.lastError ? 'error' : savedState)
      const badgeText = !status ? t('nav')
        : override === 'manual' ? t('badgeManual')
          : override === 'pinned' ? t('badgePinned')
            : !status.enabled ? t('statusDisabled')
              : status.paused ? t('statusPaused')
                : current
                  ? (modeOf(current) === 'deepseek-peak' || modeOf(current) === 'deepseek-offpeak'
                      ? `${t('badgeShift')} · ${modeOf(current) === 'deepseek-peak' ? t('deepseekPeak') : t('deepseekOffpeak')}`
                      : `${t('badgeShift')} · ${localizedRuleLabel(current, t)}`)
                  : t('badgeNoRule')
      const lines = status ? [
        override ? `${override === 'manual' ? t('manualOverrideTag') : t('pinnedOverrideTag')}: ${actualSelection.provider}/${actualSelection.model}` : '',
        current ? (override ? t('scheduledTargetLabel') : t('currentRuleLabel')) + ': ' + localizedRuleLabel(current, t) + ' (' + current.provider + '/' + current.model + ')' : t('noCurrentRule'),
        status.nextSwitchAt ? t('nextSwitchLabel') + ': ' + timeText(status.nextSwitchAt, status.timeZone) : t('noNextSwitch'),
        status.lastError || '',
      ].filter(Boolean) : [error || t('loadingShort')]

      const official = status ? DeepSeekMeta(status, t) : null
      const scheduleRunning = Boolean(status && status.enabled && !status.paused)
      const scheduleNote = !status || !status.enabled
        ? t('popScheduleOffNote')
        : status.paused ? t('popSchedulePausedNote') : t('popScheduleOnNote')
      const sessionModeLabel = !actualSelection
        ? t('sessionModeUnavailable')
        : override === 'manual' ? t('sessionModeManual') : override === 'pinned' ? t('sessionModePinned') : t('sessionModeFollow')
      const sessionNote = override === 'pinned' ? t('pinnedOverrideNote')
        : override === 'manual' ? t('manualOverrideNote')
          : !status || !status.enabled ? t('sessionFollowOffNote')
            : status.paused ? t('sessionFollowPausedNote')
              : t('sessionPinNote')
      const planFallback = status && status.planFallback ? status.planFallback : null
      const fallbackEnabled = Boolean(status && status.schedule && status.schedule.officialFallback === true)
      const fallbackMissing = Boolean(planFallback && planFallback.available === false)
      const fallbackActive = Boolean(fallbackEnabled && planFallback && planFallback.active && planFallback.fallbackTarget)
      const fallbackTargetText = fallbackActive
        ? `${planFallback.fallbackTarget.provider} / ${planFallback.fallbackTarget.model}`
        : ''
      const panelBody = !status
        ? h('div', { className: 'ms-loading' }, h(Icon, { name: 'refresh', size: 15, className: 'ms-spin' }), error || t('loadingStatus'))
        : h(React.Fragment, null,
            status.lastError ? h('div', { className: 'ms-pop-error', role: 'alert' },
              h(Icon, { name: 'alert', size: 14 }), h('span', null, status.lastError)) : null,
            h('div', { className: 'ms-pop-card ms-pop-card-schedule', 'data-running': scheduleRunning ? '1' : '0' },
              h('div', { className: 'ms-pop-card-head' },
                h('div', { className: 'ms-pop-card-title' },
                  h('span', { className: 'ms-pop-card-title-text' }, t('overviewTitle')),
                  h('span', { className: 'ms-scope-chip', 'data-scope': 'global' }, t('scopeGlobal'))),
                status.enabled ? h(Switch, {
                  checked: !status.paused,
                  disabled: Boolean(busy),
                  label: t('autoSwitchLabel'),
                  title: status.paused ? t('resumeAuto') : t('pauseAuto'),
                  onChange: togglePause,
                }) : null),
              h('p', { className: 'ms-pop-note' }, scheduleNote),
              current
                ? h('div', { className: 'ms-pop-rule' },
                    h('span', { className: 'ms-focus-label' }, t('currentRuleLabel')),
                    h('p', { className: 'ms-pop-current-name' }, localizedRuleLabel(current, t)),
                    h('p', { className: 'ms-pop-current-target ms-mono' }, `${current.provider} / ${current.model}`),
                    status.nextSwitchAt
                      ? h('span', { className: 'ms-pop-current-next' }, t('popupNext', { at: timeText(status.nextSwitchAt, status.timeZone) }))
                      : null)
                : h('p', { className: 'ms-pop-note' }, t('noCurrentRuleHint'))),
            h('div', { className: 'ms-pop-card ms-pop-card-session', 'data-mode': override || 'follow' },
              h('div', { className: 'ms-pop-card-head' },
                h('div', { className: 'ms-pop-card-title' },
                  h('span', { className: 'ms-pop-card-title-text' }, t('currentSessionTitle')),
                  h('span', { className: 'ms-scope-chip', 'data-scope': 'session' }, t('scopeSession'))),
                h('span', { className: `ms-tag ${override ? 'ms-tag-warn' : 'ms-tag-neutral'}` }, sessionModeLabel)),
              actualSelection
                ? h(React.Fragment, null,
                    h('div', { className: 'ms-pop-session-model' },
                      h('span', { className: 'ms-focus-label' }, t('sessionModelLabel')),
                      h('p', { className: 'ms-pop-current-name' }, actualName),
                      h('p', { className: 'ms-pop-current-target ms-mono' }, `${actualSelection.provider} / ${actualSelection.model}`)),
                    h('p', { className: 'ms-pop-note' }, sessionNote),
                    h('div', { className: 'ms-pop-actions' },
                      override !== 'pinned' ? h('button', {
                        type: 'button',
                        className: `ms-btn ${override ? 'ms-btn-secondary' : 'ms-btn-primary'} ms-btn-sm`,
                        disabled: Boolean(busy),
                        onClick: pinCurrent,
                      }, busy === 'session' ? t('working') : t('pinAction')) : null,
                      override ? h('button', {
                        type: 'button',
                        className: 'ms-btn ms-btn-secondary ms-btn-sm',
                        disabled: Boolean(busy) || (scheduleRunning && !scheduledKey),
                        onClick: restoreSchedule,
                      }, busy === 'restore' ? t('working') : t('restoreSchedule')) : null))
                : h('p', { className: 'ms-pop-note' }, t('sessionPinUnavailable'))),
            h('div', { className: 'ms-pop-divider' }),
            h('div', { className: 'ms-pop-toggle' },
              h('div', { className: 'ms-pop-toggle-text' },
                h('span', { className: 'ms-pop-section-title' }, t('officialFallback')),
                h('p', { className: 'ms-pop-note' }, fallbackMissing ? t('officialFallbackUnavailable') : t('officialFallbackShort')),
                fallbackTargetText
                  ? h('p', { className: 'ms-pop-note ms-pop-note-active' }, t('officialFallbackActive', { target: fallbackTargetText }))
                  : null),
              h(Switch, {
                checked: fallbackEnabled,
                disabled: Boolean(busy) || (fallbackMissing && !fallbackEnabled),
                label: t('officialFallback'),
                onChange: setOfficialFallback,
              })),
            message ? h('div', { className: 'ms-pop-message', role: 'status' }, h(Icon, { name: 'check', size: 14 }), message) : null,
            failure ? h('div', { className: 'ms-pop-error', role: 'alert' }, h(Icon, { name: 'alert', size: 14 }), h('span', null, failure)) : null,
            h('div', { className: 'ms-pop-footer' }, t('popupFullRules')))

      const panel = open ? h('div', {
        className: 'ms-pop',
        ref: popRef,
        id: 'ms-schedule-popup',
        role: 'dialog',
        'aria-label': t('nav'),
        style: pos ? {
          left: `${pos.left}px`,
          ...(pos.top !== undefined ? { top: `${pos.top}px` } : { bottom: `${pos.bottom}px` }),
          width: `${pos.width}px`,
          maxHeight: `${pos.maxHeight}px`,
        } : { left: '8px', bottom: '8px' },
      },
        h('div', { className: 'ms-pop-head' },
          h('div', { className: 'ms-pop-heading' },
            h('h2', { className: 'ms-pop-title' }, t('nav')),
            h('div', { className: 'ms-pop-state' },
              h('span', { className: `ms-tag ${savedState === 'on' ? 'ms-tag-active' : savedState === 'paused' ? 'ms-tag-danger' : 'ms-tag-neutral'}` },
                h('span', { className: 'ms-dot', 'aria-hidden': 'true' }),
                !status ? t('loadingShort') : savedState === 'on' ? t('scheduleOn') : savedState === 'paused' ? t('schedulePaused') : t('scheduleOff')),
              official ? h('span', null, `${official.period === 'peak' ? t('deepseekPeak') : t('deepseekOffpeak')}`) : null)),
          h('div', { className: 'ms-pop-head-actions' },
            h(IconButton, { label: t('refresh'), title: t('refresh'), disabled: Boolean(busy), onClick: reload },
              h(Icon, { name: 'refresh', size: 15, className: busy === 'refresh' ? 'ms-spin' : '' })),
            h(IconButton, {
              label: t('close'),
              title: t('close'),
              onClick: () => { setOpen(false); if (btnRef.current) btnRef.current.focus() },
            }, h(Icon, { name: 'x', size: 16 })))),
        h('span', { className: 'ms-sr-only', style: { position: 'absolute', width: '1px', height: '1px', overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' } }, t('nav')),
        panelBody)
        : null

      const portal = panel && ReactDOM && typeof ReactDOM.createPortal === 'function' && typeof document !== 'undefined'
        ? ReactDOM.createPortal(panel, document.body)
        : panel

      return h(React.Fragment, null,
        h('style', { dangerouslySetInnerHTML: { __html: ALL_CSS } }),
        h('button', {
          ref: btnRef,
          type: 'button',
          className: 'ms-badge',
          'data-state': badgeState,
          'aria-haspopup': 'dialog',
          'aria-expanded': open ? 'true' : 'false',
          'aria-controls': 'ms-schedule-popup',
          'aria-label': `${t('nav')} — ${badgeText}`,
          title: lines.join('\n'),
          onClick: () => { if (open) setOpen(false); else openPanel() },
        },
          h('span', { className: 'ms-badge-dot', 'aria-hidden': 'true' }),
          h('span', { className: 'ms-badge-label' }, badgeText),
          h('span', { className: 'ms-badge-caret', 'aria-hidden': 'true' }, h(Icon, { name: 'chevronDown', size: 12 }))),
        portal)
    }

    function SettingsIcon(props) {
      const size = (props && props.size) || 16
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.8,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': 'true',
        focusable: 'false',
      },
        h('path', { d: 'M4 12a8 8 0 1 0 2.3-5.7L4 8' }),
        h('path', { d: 'M4 4v4h4M12 8v4l3 2' }))
    }

    return {
      name: 'dsh-model-shift',
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), `${NS}: dictionaries`)
        const t = ctx.locale.bind(NS)
        function LocalizedPage(props) {
          return h(I18nContext.Provider, { value: (props && props.t) || t }, h(Page))
        }
        function LocalizedBadge(props) {
          return h(I18nContext.Provider, { value: (props && props.t) || t }, h(Badge, props))
        }
        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: 'model-shift',
          order: 22,
          label: () => t('nav'),
          locale: NS,
          inject: () => ({ t }),
        }, LocalizedPage))
        ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
          name: 'settings.section.icon',
          id: 'model-shift',
          order: 22,
          label: () => t('nav'),
          locale: NS,
        }, SettingsIcon))
        ctx.slots.inject('conversation.input.right', () => ctx.slots.register({
          name: 'conversation.input.right',
          id: 'model-shift-badge',
          order: 3,
          label: () => t('nav'),
          locale: NS,
          inject: () => ({ t }),
        }, LocalizedBadge))
      },
    }
  },
})
