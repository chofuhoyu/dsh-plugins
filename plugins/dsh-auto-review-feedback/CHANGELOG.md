# Changelog

## 0.7.1 — 2026-12-28

- Wrapped quoted command strings passed to wrappers such as ssh, sh -c, eval, container exec, and find -exec in nesting-aware shell formatting.
- Framed those strings in light-blue dashed boxes with gutter-aligned spacing, a clickable Code blocks explanation rail, and a default-on toggle before separator explanations.

## 0.7.0 — 2026-12-27

- Migrated to DSH `0.4.0-rc.1`: DSH packages, `@deepseek-ai/cordis` 4.3.0, `@deepseek-ai/schemastery` 3.21.x, and React 19 runtime/types; raised `engines.dsh` and peer ranges to `^0.4.0-rc.1`.
- Registered the `approval/request` observer with the explicit `{ prepend: true }` Cordis 4.3 option so it stays ahead of existing approval answerers; added real waterfall-order and higher-priority-listener degradation coverage.
- Rebuilt the client half with tsdown + lightningcss as a DSH 0.4 module artifact carrying lazy `meta().stylesheets` metadata (package-relative `src/client/styles.css`) instead of manually inserting a `<style>` element, leaving React external and the renderer in charge of install, HMR replacement, and unload cleanup.
- Migrated tests, M0 probes, and the `review-font-size` preview scenario to `@deepseek-ai/dsh-session-store`, `ctx.agents.create({ sessionId, agentOptions })` with `handle.agent`/`handle.dispose()`, workspace environments, and the 0.4 tool testkit; added coverage for approval abort, translator mount/fallback, annotation timeout/failure, followup delivery, and notify/relay service snapshots.

## Unreleased

- Added a default-on "Nested commands" switch before separator explanations. Quoted command strings keep their original line numbers and inner rows, start on their own row inside the command flow, and are framed with a thicker light-blue dashed interactive border with breathing room above and below; matching gutter gaps keep line numbers and continuation arrows aligned. A new "Code blocks" rail section explains why each string is isolated, shows the wrapper command, and locates the frame without repeating the command text. The code block cards stay light blue while annotation opinions stay yellow, and both rail sections scroll together. Turning the switch off restores the plain inline layout.
- Detected shell commands passed as quoted string arguments to wrappers such as `ssh`, `sh -c`, `eval`, `su -c`, `watch`, container `exec`, and `find -exec`; their contents now tokenize, highlight, and wrap after inner connectors with nesting-aware indentation while ordinary quoted arguments remain untouched.
- Migrated to DSH `0.4.0-rc.1`: DSH packages, `@deepseek-ai/cordis` 4.3.0, `@deepseek-ai/schemastery` 3.21.x, and React 19 runtime/types; raised `engines.dsh` and peer ranges to `^0.4.0-rc.1`.
- Registered the `approval/request` observer with the explicit `{ prepend: true }` Cordis 4.3 option so it stays ahead of existing approval answerers; added real waterfall-order and higher-priority-listener degradation coverage.
- Rebuilt the client half with tsdown + lightningcss as a DSH 0.4 module artifact carrying lazy `meta().stylesheets` metadata (package-relative `src/client/styles.css`) instead of manually inserting a `<style>` element, leaving React external and the renderer in charge of install, HMR replacement, and unload cleanup.
- Migrated tests, M0 probes, and the `review-font-size` preview scenario to `@deepseek-ai/dsh-session-store`, `ctx.agents.create({ sessionId, agentOptions })` with `handle.agent`/`handle.dispose()`, workspace environments, and the 0.4 tool testkit; added coverage for approval abort, translator mount/fallback, annotation timeout/failure, followup delivery, and notify/relay service snapshots.

## 0.6.8 — 2026-12-27

- Kept the compact Auto review card fully visible at scaled or short viewports by allowing it to use most of the conversation viewport.
- Let full-screen inspection cover a collapsed sidebar rail while keeping DSH's sidebar and New Session controls, and keep the conversation column unobstructed while the sidebar is visible.
- Animated the inspector edges with DSH's sidebar transition in both directions.

## 0.6.7 — 2026-12-26

- Matched the review card typography to DSH's original Auto review approval card: 13px body and labels, 14px actions, and a 15px title, with no smaller tier. The conversation font-size setting now nudges the body size only within 13–15px, and code stays at least as large as body copy, so the card reads comfortably on 4K screens without turning into an oversized layout.
- Kept a readable bottom inset on the reviewer reason when no disclosure footer is shown, and synchronized the same scale and spacing with the relay server's review card and annotation rail.
- Added the `review-font-size` preview scenario with fixed annotation data and no forced light theme so the full-screen right-hand annotation rail can be inspected without real model calls.

## 0.6.6 — 2026-12-25

- Updated the command inspector's soft wrapping: connectors (`&&`, `||`, `|`, `|&`, `;`, `&`) always end a visual row so chained commands read from the left edge, even when the whole command fits on one line.
- When a command segment overflows, every long and short option starts its own indented continuation row, an option stays with its immediate value, a value that fits on its own row is not split mid-token, and remaining arguments wrap at whitespace; single oversized tokens still break by grapheme. `VisualRow.indent` is presentational and leaves source offsets, copy, and annotations unchanged.

## 0.6.5 — 2026-12-25

- Documented that remote renderers consume the structured review snapshot and render their own web card; the relay no longer executes this plugin's client bundle, while `cardAsset()` remains available for compatible consumers.

## 0.6.4 — 2026-12-25

- Added the `translation(sessionId, callId, locale?)` Host service method so sibling plugins can await a pending review's translation in their own locale, and exported `TranslationView` with it.
- Documented the method and extended host integration coverage.

## 0.6.3 — 2026-12-25

- Aligned the review card with the 0.6.2 demo: the compact card now uses the amber “全屏检查” button and command row, and the full-screen inspector uses the demo window header, reason card, annotation rail with quoted fragments, note panel, and footer. Removed the stage footer, pager, connector lines, and decorative icons that the demo does not show.
- Moved the shell code panel onto the demo palette, including `#101217` in dark themes, and matched the demo line height and annotation mark geometry so highlights no longer sit inside a shallow inset.
- Kept the full-screen surface inside an explicit host (`[data-arf-overlay-host]`, or the conversation column) and read DSH's shared window safe areas to clear the macOS traffic lights and the Windows caption row; mobile payloads also honor `safe-area-inset-*`.
- The note textarea uses two rows and the reason disclosure now reads “展开” / “收起”.

## 0.6.2 — 2026-12-25

- Reworked the inline review card into a compact card with the command preview, reviewer reason, note, and decisions; the full-screen inspector now opens inside the conversation area instead of as a floating window over the whole session. The full-screen reason comes first and starts expanded, and mobile compact cards put the reason before the command.
- Reviewer reasons expand at the end of the text, fade only when they actually overflow, and scroll inside the reason card. The full-screen inspector's annotation rail keeps its own scroll region and height.
- Command annotations are now lazy: approval creation no longer starts the annotation call, the browser requests it when the full-screen inspector opens, and the `autoReviewFeedback` service exposes `annotations()` for remote renderers. The old scan beam is replaced by a loading line at the top of the full-screen body.
- Added the separator explanation switch. When enabled, shell connectors become buttons with viewport-clamped tooltips; toggling the switch redraws only the command area, leaving the annotation rail mounted and its request count unchanged.
- Added integration and client coverage for lazy annotations, on-demand host lookup, the compact/full-screen split, and rail stability while switching separator explanations.

## 0.6.1 — 2026-12-25

- Added the versioned `autoReviewFeedback` Host service (`protocol: 1`) for sibling plugins: `describe`, `submit`, `delivery`, `subscribe`, and `cardAsset`. Snapshots expose the original and parsed reviewer reason, `displayReason`, the pending shell command, translation and annotation results, and the full public configuration, including `loading` states while translation or annotations are in flight.
- The service stages notes through the same validation as the browser endpoint and publishes snapshot updates/removals, so another plugin can render or forward a pending review without duplicating parsing, translation, or note semantics.
- `cardAsset()` returns this plugin's built browser bundle with its SHA-256, allowing a remote renderer to execute the same approval card and follow future plugin releases.
- Added integration coverage for the service snapshot, live updates, note staging, delivery state, and client-bundle access.

## 0.6.0 — 2026-12-24

- Replaced the plain command preview in the Auto review card with an interactive, lossless shell inspector. Commands are syntax-colored, numbered per original physical line, and soft-wrapped only at display boundaries: connectors (`&&`, `||`, `|`, `;`) stay at the end of the visual row, oversized single tokens break internally, and every command fits without horizontal scrolling. Original newlines, whitespace, quotes, backslashes, and heredoc bodies are never rewritten; copy and the raw view keep the exact original.
- Added a plugin-side annotation pass for denied shell commands: the reviewer reason and original command are sent to a separate LLM call that may only locate and explain the existing concerns. Quotes are validated for a unique verbatim match in the original command and converted to source offsets; missing, ambiguous, overlapping, or malformed candidates are dropped. No DSH upstream change is required.
- Added the command inspector UI: highlight and pin spans, a synchronized annotation rail, hover previews that keep the clicked connector in place, click-to-pin with animated connector and scroll positioning, an entry animation with a scan beam and skeleton rail, collapsible “focus issues” rows, original-command view, copy-original, pager controls, and `prefers-reduced-motion` handling.
- Added a full-window inspector: the default card still stays within half the conversation viewport, while “Expand inspector” opens the whole card as a floating window over the session. Restore, `Esc`, and backdrop clicks return to the inline card with the pinned annotation, scroll position, and note draft preserved.
- Forwarded annotations as a structured JSON block (`version`, `start`, `end`, `quote`, `title`, `note`) in the rejected tool result alongside the existing note and reviewer-reason sections. Added `annotate`, `annotationModel`, `annotationTimeoutMs`, and `maxAnnotations` configuration with new public-config fields and the `annotations` client route.
- Preserved reviewer-reason translation/original toggling, the note composer, shortcut chords, approve/reject semantics, and fallback cards for non-shell tools. Added localized copy, new tests for shell tokenization/wrapping, annotation validation, host integration, and interactive card behavior.

## 0.5.4 — 2026-12-24

- Reworked the approval card's vertical layout so the reviewer reason and note input stay reachable without letting a long command push them out of view. The whole card footprint, including its warning strip, action row, and spacing, is now capped at half the measured conversation scrollport instead of the fixed `336px` body limit; the cap updates when that viewport changes.
- Commands are shown in full when they fit on one rendered line. Multiline or overflowing commands start as a one-line preview and expand to the complete wrapped command in an independently bounded scrolling area; expanding never hides the three-row note field or the approval actions.
- Reviewer reasons are measured against their actual rendered lines: up to three lines display in full without a disclosure button, while longer text starts at three lines and expands in its own scroll region. The note textarea is fixed at three rows and no longer user-resizable, and the reason no longer has the fixed `220px` cap that wasted the extra card height.
- Moved the note character counter onto the label row and replaced the always-visible translation privacy sentence with a focusable information icon beside the reviewer label, keeping the privacy text available through its tooltip and accessible name. The status strip, title, tool metadata, action row, and button hierarchy are unchanged.

## 0.5.3 — 2026-12-21

- Replaced the approval card's plain `Enter` / `Esc` shortcuts with platform chords: `Ctrl+Enter` allows once and `Alt+Enter` rejects on Windows and Linux, while `Cmd+Enter` allows once and `Option+Enter` rejects on macOS. Rejecting via the chord still sends the note or reviewer reason when the reject button would send feedback and otherwise rejects without forwarding. Plain `Enter` and `Esc` no longer answer an approval from the page, so ordinary chat input cannot accidentally approve a denied call.

## 0.5.2 — 2026-12-21

- Widened the approval card shortcuts from the focused card to the whole DSH window. While the card is waiting for an answer, `Enter` allows and `Esc` rejects from non-interactive page regions, and `Cmd/Ctrl+Enter` sends feedback. Editable fields, terminals, open menus or dialogs, and interactive controls keep their own keys.

## 0.5.1 — 2026-12-21

- Fixed the approval shortcut hints so each action button shows only the chord for its current action: the reject-and-send button now shows `Cmd/Ctrl+Enter` without an adjacent `Esc`, and the plain reject button shows `Esc`. `Cmd/Ctrl+Enter` no longer rejects when there is no note or reviewer reason to send, and `aria-keyshortcuts` names only the active chord.

## 0.5.0 — 2026-12-21

- Matched the official approval card's composer geometry and styling: the review card now uses the chat content width, side clearance, warning strip, body and action-row padding, reject-then-allow hierarchy, and button tokens instead of spanning into the session panel.
- Added muted shortcut keycaps inside the approval buttons: `Enter` allows, `Esc` rejects without forwarding, and `Cmd/Ctrl+Enter` sends the note or reviewer reason with the rejection from anywhere in the card. The `aria-keyshortcuts` attribute describes the same active chord.

## 0.4.0 — 2026-12-20

- Renamed the plugin from `dsh-review-relay` to `dsh-auto-review-feedback`: the plugin row id is `auto-review-feedback`, client identifiers follow the new name, and the routes moved to `/api/auto-review-feedback/*`.
- Renamed internal types and helpers from Relay to Feedback, and the card style prefix from `rr-` to `arf-`. Visible copy now uses「自动审查反馈」and `Auto review feedback`.
- Existing profile rows and overrides must move from `review-relay` to `auto-review-feedback`. The configuration fields themselves are unchanged.

## 0.3.1 — 2026-11-13

- Removed the hand-maintained README status lines. The package version, install source, and build behavior are already stated by the manifests and install sections. No functional changes.

## 0.3.0 — 2026-11-13

- Maintenance release for the `dsh-plugins` superproject: the shared release and development rules moved to the superproject's `AGENTS.md`. No functional changes.

## 0.2.1 — 2026-11-13

- Documentation-only release: both READMEs now open with the install guide — add `github:chofuhoyu/dsh-review-relay` from the Plugins page, or run the same spec with `dsh plugin --profile web add`.
- The install section is no longer buried under the rationale, and the outdated note about a private repository is gone.
- The Chinese README is the default `README.md`; English moved to `README.en.md`, and both link to each other.
- Installs now use the unpinned `github:` spec instead of a tag pin; `lib/` is still committed, so no build runs. No code changes.

## 0.2.0 — 2026-10-31

- **Default relay target is now the rejected tool result, not a synthetic user message.** The Host enriches the denied call through `tools/post-execute`; the note and reviewer reason become a text block on `tool/result`. The model sees them at tool priority and the Web UI no longer shows an extra user bubble in the main conversation.
- `delivery` defaults to `'tool-result'`. `'auto'` is a deprecated alias; `'inject'` and `'followup'` keep the legacy synthetic-user-message behavior.
- Direct final denials (`forwardOnDirectDeny: true`) use the same tool-result path by default.
- Delivery status now reports whether the tool result was enriched; the 6-second watcher and error toast are unchanged.
- The relay template no longer repeats `User rejected tool "<toolName>".` on the tool-result path; the tool result's own rejection line already states it.
- Card copy no longer promises a user message; it says the note is relayed with the rejected call.
- Added `@deepseek-ai/dsh-tools` to peer dependencies for the `PostToolDecision` / `ToolExecution` types.

## 0.1.0 — 2026-10-27

Initial release.

- Host half observes `approval/request` with a prepended listener, never answers it, and relays the reviewer reason after a rejection.
- Recognizes the shipped `0.2.1-rc.2` Auto review ask text: `Auto review denied tool "<tool>": <reason>`.
- Waits for the matching committed `tool/result` before injecting, so the message lands at a step boundary and never between a tool call and its result.
- Projects a priority-0 `conversation.composer` card with a Chinese translation, expandable original, optional note, forward checkbox, and explicit allow/reject.
- Submits the note through an authenticated `connection.fetch` route before answering the approval; a failed POST keeps the card open with retry and a plain-reject fallback.
- Exactly-once delivery keyed by `(sessionId, callId)` with a hash fallback.
- One-shot translation via the current LLM route with a bounded LRU, timeout, CJK skip, and `translator`-service fallback.
- Official-card fallback for non-review approvals, missing config, missing `callId`, and crashed cards (the plugin disposes its chain entry).
- Optional `forwardOnDirectDeny`: relays the structured reviewer reason from a final denial that never asked, without changing the tool result.
- Post-rejection delivery watcher: `GET /api/review-relay/delivery` reports pending/delivered/failed, and the client replaces the success toast with a visible error toast if injection fails within the watch window.
- No custom Session events and no `appendPluginRecord`; audit comes from existing approval and inbox events.
- zh/en locale dictionaries, strict config validation, and unit/integration/M0 probes.
