# Changelog

## 0.3.1 — 2026-12-29

- 输入框快捷面板把全局自动切换和当前会话固定拆成带作用范围的两张卡片：全局卡片用开关暂停或恢复所有会话的自动切换；当前会话卡片成组展示模型、跟随/固定状态以及固定或恢复跟随按钮。
- 暂停或关闭自动切换时仍保留本会话固定状态，取消固定只清除固定而不会立即切换模型；移除面板中的操作成功提示行与设置入口页脚，仅保留错误反馈。

## 0.3.0 — 2026-12-27

### Changed

- 适配 DeepSeek Harness `0.4.0-rc.1`：`engines.dsh` 改为 `^0.4.0-rc.1`，并更新 README 与插件详情中的模型目录默认示例：`volcengine` 需先配置自定义路由，内置 DeepSeek 路由提供 `deepseek-flash` 与 `deepseek-v4-pro`。
- 补全真实 DSH 0.4 CLI 的隔离集成测试、文档与状态诊断版本号；`model_shift_status`、`model_shift_apply`、Agent 创建/恢复切换与模型目录行为均在目标版本验证。

### Fixed

- 通过 `ctx.inject(['tools'])` 注册模型排班工具，避免 DSH 0.4 在 `tools` 服务挂载前激活插件时两个工具永久缺失。

## 0.2.5 — 2026-12-25

### Added

- 当当前规则的套餐目标经 dsh-cost-meter 查询到账号、订阅或凭据不可用时，新建会话可以自动改用官方 DeepSeek；开关位于输入框快捷面板和设置页高级设置，默认关闭。已打开会话保持原排班目标，切前探活已选中备用模型时不覆盖。官方目标跟随闲时规则配置的模型，Provider 优先 deepseek-account，否则 deepseek-official。
- 状态接口与 model_shift_status 工具返回 planFallback，包含映射到的套餐、查询状态与回退目标。

### Changed

- 输入框快捷面板更紧凑：去掉重复的当前模型区块与冗长说明，恢复排班按钮移到覆盖卡片标题栏，会话固定改为一行。
- 排班配置新增 officialFallback，单独切换该开关不会重新应用排班到已打开会话。

### Fixed

- 快捷面板按上下可用空间选择展开方向并限制高度，同时使用 border-box 计算尺寸，不再超出页面顶部。

## 0.2.4 — 2026-12-25

### Changed

- The composer quick panel's “Use for this session only” action now pins the model the session is actually using instead of asking for a separate model choice. A pinned session follows later model changes made in that session, stays protected across slot boundaries, and returns to the schedule when the scheduled target is chosen again or “Return to schedule now” is used.
- The pause/resume automation button is larger. Status colors are unified: red for paused, yellow for temporary manual choices or session pins, and green for normal scheduling.

### Fixed

- Pinning a session that already uses the scheduled target is now recorded instead of being discarded as if it had returned to the schedule.
- Sessions without a current model can no longer be pinned, and pinning no longer probes or selects a model on the user's behalf.

## 0.2.3 — 2026-12-21

### Changed

- Settings and the composer quick panel now build their Provider / Model choices from available routes only. A Provider is shown only when `llm.listModels()` returns models, and each model must pass the same availability probe used before scheduled switches. Empty/unconfigured Providers and models that fail the probe are omitted from both selectors.
- The legacy `volcengine-live` compatibility Provider no longer appears in either selector: its adapter deliberately advertises an empty catalog for historical sessions.
- Saved-but-unavailable targets are no longer re-added as selectable options. They remain in the saved rule with the existing unavailable warnings so they are never silently replaced.
- The quick panel rejects a selection that fails the availability probe, including one left over from a stale catalog.
- Catalog and probe results now share a 60-second lifetime instead of the catalog staying cached for five minutes. Empty results are cached too, and the Reload / refresh button forces a fresh catalog and probe pass.

### Fixed

- An empty model catalog was previously re-queried on every status request because the cache required a non-empty result. Manual reload also could not recover from a cached failure.
- Catalog probing no longer overwrites the scheduler's last probe health result.

## 0.2.2 — 2026-12-21

### Added

- The composer badge and quick panel now flag non-scheduled native model choices in amber. A native pick is identified as a temporary, one-off override for the current session and slot; a plugin-panel pin is identified as pinned to this session. The panel compares the model in use with the scheduled target and offers an immediate return to the schedule.
- Per-session status is available from `GET /plugins/dsh-model-shift/__ms/status?sessionId=…`, including the actual selection, scheduled target, and override mode.

### Changed

- Settings now save and apply valid edits automatically after a short debounce. The manual Save and Discard controls are gone; the sticky status bar reports autosaving, saved, invalid, saving, and retryable failures. Pending edits are flushed when leaving the page, and a response from an older save never overwrites newer edits.
- Opening another rule card now compensates for the collapsed card's height change, keeping the clicked card at the same viewport position.
- Fresh DeepSeek off-peak defaults prefer `deepseek-account/deepseek-flash` whenever the account provider is registered, and otherwise use `deepseek-official/deepseek-flash`.

### Fixed

- Saved schedule documents are now unwrapped from their `{ schedule, issues }` envelope when loaded. Previously the loader passed the whole document to `normalizeSchedule`, silently treated it as missing, and fell back to the sample defaults on every plugin reload (including the profile config reconciliation caused by a native model switch). This is the root cause of schedules reverting to the old `deepseek-official` sample default after choosing Pro/Flash and opening a new session.
- DSH's native model selector persists each pick as the profile's `agent-default-model`; the plugin now observes the committed selection, restores the previous default after DSH's queued write, and repairs an active schedule's stale API-key default to the account route when available. Creating a new session after switching through Pro and Flash therefore stays on the schedule instead of falling back to a missing `deepseek-official` default.
- Explicit manual overrides are tracked from session events instead of inferred solely from a stale previous target, so they expire cleanly at a slot boundary and a guard-skipped retry cannot be mistaken for a fresh manual choice. Plugin-originated selections never trigger the default-restore path.

## 0.2.1 — 2026-12-21

### Changed

- Rebuilt the settings page around a clear status-first workflow: an overview card for automation, current rule and next switch; compact expandable rule cards; and a sticky save bar with Discard / Save and apply plus explicit saved, dirty and error feedback.
- Reorganized rule editing into time basis, target model and a collapsed “More options” area for reasoning effort and fallbacks. Advanced options (time zone, interval, probing, context guard and window chaining) and run history are now separate folds instead of a long wall of controls.
- Replaced raw operational buttons with host-style controls, inline icons and token-only styling that follows DSH light and dark themes. Added a matching navigation icon for the settings entry.
- Simplified the composer quick panel: removed “Write into current rule”, added clearer session-only pinning copy, and kept global rule editing in Settings.
- Missing rule targets now show a warning on the rule card and an actionable suggestion when the catalog contains the same model under another provider.
- Save now validates the whole draft first, marks invalid fields, expands the first invalid rule and scrolls it into view. Invalid timezone, interval and fallback rows are reported instead of being silently dropped.

### Fixed

- `model_shift_status` and `model_shift_apply` now return lossless plain JSON, avoiding undefined fields in tool results.
- New rules automatically continue from the previous window end when adding a time window, and changing an auto-named rule’s time basis updates its automatic name where appropriate.

## 0.2.0 — 2026-12-21

Fork maintained by chofuhoyu, based on jackhoog/dsh-model-shift 0.1.1.

### Added

- Per-rule **time basis**: custom weekdays/windows, DeepSeek official API peak, or DeepSeek official API off-peak. Rules of all three kinds can be mixed in one ordered rule table.
- DeepSeek official API calendar for Beijing time: weekdays Monday–Friday (excluding Chinese statutory holidays), 09:00–12:00 and 14:00–18:00 are peak; other hours, weekends and statutory holidays are off-peak. Weekend make-up workdays stay off-peak.
- Bundled 2026–2027 statutory holiday table with coverage metadata and a warning outside covered years.
- English/Chinese client UI through the DSH client locale service.
- Engine and Host tests covering DeepSeek time boundaries, holidays, schedule migration, route registration, switching, fallback, and context-window guard.

### Changed

- Adapted the Host and Client bundle to DSH `0.3.0-rc.4`: synchronous `llm.listProviders()`, authenticated web route registration, current slot registration with locale injection, and current manifest metadata.
- New installs start with the schedule **disabled** and two editable DeepSeek peak/off-peak example rules. The generic scheduler remains available.
- Updated README, plugin details, and localized marketplace metadata to match the implemented behavior.

### Fixed

- Disabled rules could still win matching; matching now considers enabled rules only.
- A fresh schedule without stored rules no longer reports a false "no usable rules" warning.
- `npm test` now works on Node 24 with the native test runner.
- Removed a stale status/log path that reported a default-model write that this plugin never performs.
- Invalid stored rules now fail closed (schedule disabled) instead of enabling the sample DeepSeek routes; invalid time zones are rejected with a visible issue and deterministic Beijing fallback.
- Applies are serialized and tied to a configuration generation, so a slow probe cannot overwrite a newer config, pause, or unload. New sessions reuse a healthy fallback after the primary failed and never pick a primary known to be unavailable when all fallbacks failed.
- `nextSwitchAt` now scans at exact minute boundaries (including sub-15-minute windows and mid-minute start times) over a horizon that covers the longest bundled holiday bridge.
- Equal start/end windows are rejected consistently by validation, engine normalization, and the UI copy.
- Probe timeouts now count as unavailable so fallback behavior matches the docs; status distinguishes unchecked, verified, unverified, and unavailable probes.

### UX polish

- New rules are prepended so they are not shadowed by the bundled official peak/off-peak pair; incomplete rules are validated before Save instead of silently disappearing.
- A first-run notice explains that the schedule is off until enabled; the status card now shows Running / Off / Paused.
- Default rule labels and holiday names follow the active interface language in English mode; common Host skip reasons are localized.
- The time-zone hint clarifies that official rules always use Beijing time, and displayed switch times use the configured zone.
- Custom days/windows are retained when switching a rule to an official mode within the unsaved draft.
- The composer dialog moves focus inside, traps Tab, restores focus on Escape, and exposes labels for window/fallback controls and live status/error regions.
