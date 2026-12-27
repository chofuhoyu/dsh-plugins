# dsh-auto-review-feedback

English | [简体中文](README.md)

## Install

Requires DSH `0.4.0-rc.1` (or a compatible `0.4.x`), with Auto review and the Web UI enabled. The plugin declares this range in `engines.dsh` and loads through DSH 0.4's client module metadata and stylesheet lifecycle.

In DeepSeek Harness, open **Discover** on the Plugins page (the index source is linked from [dsh-plugins](https://github.com/chofuhoyu/dsh-plugins)) and install this plugin.

You can also install it directly from this repository into the `web` profile:

```sh
dsh plugin --profile web add 'git+https://github.com/chofuhoyu/dsh-plugins.git#main&path:/plugins/dsh-auto-review-feedback'
```

A direct install follows this repository's `main` branch and must be reinstalled to upgrade; versions installed through Discover are managed by the market index.

Refresh the Web page after installing. The plugin:

1. listens to Auto review approval requests and returns the outcome unchanged, never altering allow/deny;
2. replaces the official approval card in the same seat with a lossless command inspector, reviewer annotations anchored to exact command fragments, a Chinese translation, a note, and the "forward feedback" checkbox;
3. after a rejection, appends the note, reviewer reason, and validated structured annotations to the rejected tool call's `tool/result`, so the model reads them in the tool result.

The `@deepseek-ai/dsh-experimental-auto-review` bundle must be installed and enabled; otherwise there is no Auto review denial to take over, and while the plugin still loads, ordinary approvals are untouched.

For local development, edit `plugins/dsh-auto-review-feedback` in this repository and install that directory by its absolute path.

Return DeepSeek Harness **Auto review** rejection reasons — and the note you write when rejecting — to the working agent. For shell commands the inspector first lays out the original command losslessly, then a separate plugin-side annotation call anchors the reviewer's concerns to exact command fragments. The card shows a Chinese translation; the forwarded reason stays verbatim.

## What it fixes

When Auto review denies a tool call under the `ask` policy, the official card shows the reviewer's English reason to the user, but:

1. the reason never enters the working agent's context;
2. after “Reject” the agent only sees `the user rejected tool "..."`, not why;
3. a follow-up note (“don't delete build/; use pnpm clean”) arrives too late to match the original context;
4. the reviewer reason is English.
5. On a long or densely packed command, a one-line rejection still does not show which part the reviewer objects to.

This plugin only **displays, annotates, and forwards feedback**. It does not decide allow/deny, does not answer the approval waterfall, and does not change tool arguments. On the default path it appends a feedback block to the rejected call's own tool result instead of creating a synthetic user message.

### Why the feedback lives in the tool result

An approval outcome has no “note” field: `ApprovalOutcome` is only `allowed-once | rejected | cancelled | unavailable`. The Host-side plugin therefore cannot pass the note through the approval result. The previous implementation worked around that by calling `agent.inject()`, which records a real `user/message`; the Web UI renders it as an ordinary user turn and the model treats it as user-priority input.

The current default instead enriches the denied call through `tools/post-execute`. A denied approval is still a tool result in the pipeline, so the plugin can append one text block to that result before it is committed. The model then sees the note and reviewer reason as part of the bash/tool result — the same place an `ask_user_question` answer appears — while the conversation shows no extra user bubble. `delivery: 'inject' | 'followup'` keeps the old behavior explicitly.

## Use

When Auto review denies and asks, the plugin replaces the official card in the same composer seat:

- **Command inspector**: enabled for shell tools with a string `command` argument. The original command is kept verbatim, syntax-highlighted, and numbered by physical source line. Original newlines stay hard lines; they are never joined, removed, or completed with a backslash. In-line soft wrapping always breaks after `&&`, `||`, `|`, and `;`, keeping the connector at the end of the previous visual row even when the whole command fits on one line. When a command segment overflows, every long option (`--…`) and short option (`-…`) starts its own indented row, an option stays with its immediate value, and the remaining arguments wrap at whitespace; only a single oversized token such as a long URL or string is split internally by grapheme, with a `↳` continuation gutter. If a command is wrapped in a string argument (`ssh host '…'`, `sh -c '…'`, `eval '…'`, `su -c '…'`, `watch '…'`, `kubectl exec … -- sh -c '…'`, `find … -exec sh -c '…'`, and similar wrappers), the command inside the quotes is tokenized, highlighted, and wrapped by the same rules and indented by nesting depth; quoted strings in ordinary arguments are left alone. The toolbar's "Nested commands" switch sits before "Explain separators" and defaults to on: the command string stays in its original physical line and line number, starts on its own row in the command flow, and is framed with a light-blue thicker dashed border around the original quoted string without collapsing or hiding its inner rows; the frame has breathing room above and below, with equal-height gutter gaps keeping line numbers and continuation arrows aligned. A new "Code blocks" section on the right lists only the wrapper, the reason for framing, and a locate action, and its light-blue dashed card locates the frame in the command (clicking the frame also selects the explanation). The blue code-block treatment stays distinct from the yellow annotation opinions, and the Code blocks and Reviewer annotations sections share one scroll region. Turning the switch off removes the frame and the side section and restores the plain inline layout. No command needs horizontal scrolling, and copy always copies the original command.
- **Linked annotations**: the annotation call starts only when the full-screen inspector is opened. Its rail shows skeleton cards while loading, then settles highlights and note cards. Hovering an annotation or highlight is only a preview; clicking pins it in place. “Focus issues” folds unannotated source lines, and the raw-command view stays available. The rail has its own scroll region and keeps the inspector height instead of growing the card. All motion degrades to static under reduced-motion settings.
- **Compact card and full-screen inspector**: the default card shows a one-line command preview, reviewer reason, note, and decisions, sizing to its content and using most of the conversation viewport. “Full-screen inspect” opens the complete lossless command, annotation rail, and inspector tools over the session's main area. The reviewer reason comes first and starts expanded; the annotation rail scrolls independently. `Esc` or “Exit full screen” returns to the compact card and keeps the pinned annotation, scroll position, and note draft. A long reason expands at the end of the text, fades only when it actually overflows, and scrolls inside the reason card without blank rows. On mobile the compact card places the reviewer reason before the command.
- **Separator explanations**: off by default; turning it on makes `;`, `&&`, `||`, `|`, `&`, and `|&` buttons in the command inspector, with a tooltip on hover or tap. Toggling the switch redraws only the command area; the annotation rail is neither refetched nor remounted.
- Chinese translation by default; the English original can be expanded; the note input stays at two rows, and the note and actions remain visible under the height limit;
- The compact card's “Forward the reviewer reason and annotations” is checked by default; the full-screen card shows the actual annotation count once annotations arrive;
- “Allow once” and “Reject and send note”;
- rejecting with no note and no forwarding is a plain rejection and forwards nothing;
- allowing never submits a note and never forwards feedback.

The card follows the 0.6.2 demo and tracks the DSH light/dark theme: an amber warning strip, a prominent “Full-screen inspect” button, a separate reviewer-reason card, annotation cards with their quoted fragment, and a near-black shell surface in dark mode. The card keeps DSH's original approval-card type hierarchy (13px body and labels, 14px actions, 15px title, with no smaller tier); the conversation font-size setting only nudges body copy upward within a 15px ceiling, and code uses the larger of the native code size and body copy. A reviewer reason keeps its bottom inset even when no disclosure button is shown. The compact card shows one command preview line; full-screen inspection covers only the session's main column while the sidebar is visible; when the sidebar is collapsed it fills the whole session window including the sidebar column and keeps the sidebar opener and New Session controls in their usual top-left chrome positions: it reuses and raises DSH's `shell.leading` seat when present, and otherwise draws matching buttons in the inspector. On desktop it reads DSH's window safe areas to clear the macOS traffic lights and the Windows caption row; on mobile it respects safe-area insets. To keep the reviewer reason and input visible within the height budget, the note counter sits on the same row as its label and the translation privacy notice lives in an information icon beside “Reviewer reason” (the tooltip is available on hover, the icon is keyboard-focusable, and screen readers receive the full text). Each action button shows the keycaps for its platform chord. While the approval card waits for an answer, the chords work across the page regions of the DSH window without first clicking the card: on Windows and Linux, `Ctrl+Enter` allows once and `Alt+Enter` rejects; on macOS, `Cmd+Enter` allows once and `Opt+Enter` (⌥) rejects. The reject chord performs the current reject-button action: it submits the note or reviewer reason before rejecting when there is feedback to send, and rejects directly when there is nothing to forward. Plain `Enter` and `Esc` no longer confirm or reject an approval. The same chords apply inside the card: in the note field, `Enter` still inserts a newline and `Esc` only leaves the field, while the chords still decide; when an action button is focused, `Enter` only activates that button through its native behavior. Other editable fields, terminals, open menus or dialogs, and interactive controls such as buttons keep their own keys.

After a rejection, the denied tool result gains one extra text block before it is committed:

```text
User note:
<note>

Reviewer reason (verbatim):
<reviewer reason>

Reviewer reason (translated to <targetLanguage>):
<translation>

Review annotations (structured JSON):
{"version":1,"annotations":[{"start":11,"end":17,"quote":"build/","title":"Delete directory","note":"This deletes an existing build directory."}]}
```

The tool result's own `Error: the user rejected tool "<toolName>"` line already states the decision, so it is not repeated. Empty blocks are omitted. The reviewer original is verbatim, except an explicit truncation marker when it exceeds `maxForwardChars`. The annotations block appears only when the annotation call for this shell command succeeded and passed validation. `start`/`end` are UTF-16 offsets into the original command, `quote` is a verbatim unique fragment, and `title`/`note` are its heading and explanation. The feedback is part of the tool result, so it is visible when the tool row is expanded and is not displayed as a separate user message.

With `delivery: 'inject'` or `delivery: 'followup'`, the legacy template is a standalone user message instead:

```text
User rejected tool "<toolName>".

User note:
<note>

Reviewer reason (verbatim):
<reviewer reason>

Reviewer reason (translated to <targetLanguage>):
<translation>
```

## Command annotations

Command annotations do not modify DSH upstream or the reviewer's decision. The plugin saves the pending command and reviewer reason when the approval appears; only when the user opens the full-screen inspector does it read the original `command` and start a separate locating-and-explaining model call: its input is the reviewer's original reason and the command, and its output is up to `maxAnnotations` items of `{quote, title, note}`. The prompt limits it to locating concerns the reviewer already raised: it does not re-decide allow/deny and does not add new findings. Annotation notes are generated directly in the current UI language. The call uses the current session's provider/model unless `annotationModel` is set. On timeout, invalid output, or no uniquely locatable fragments, the card still shows the formatted command and the overall reviewer reason, without highlights or annotation cards; it never blocks approval. The result for one approval is cached, so closing and reopening the inspector does not call the model again.

The model never supplies character offsets. It must return a `quote`, and the Host finds it with `indexOf` and requires exactly one occurrence before computing `start`/`end`. Missing, repeated, overlapping, or malformed candidates are dropped. Client rendering (coloring, soft wrap, continuation gutter, numbering) is presentation only; annotation positions are always source-string offsets, so wrapping cannot move a highlight.

0.6.0 covers shell calls with a string `command` argument. Other tools such as file edits and MCP calls are usually simple enough to read directly, so they keep the previous reason card and receive no extra “analysis”. If upstream later offers native structured reviewer annotations, that source can replace this adapter; the current design needs no upstream change.

## Configuration

Every knob is in the plugin `Config`; unknown fields fail at load instead of being ignored. Override the profile row:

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

| Field | Type | Default | Meaning |
|---|---|---|---|
| `enabled` | boolean | `true` | Master switch; off registers no listener or route. |
| `reviewerReasonPattern` | string | see below | Recognition regex with `tool` / `reason` named groups; compiled once at load, invalid fails loud. |
| `noteEnabled` | boolean | `true` | Show the note input. |
| `noteForNonReviewApprovals` | boolean | `false` | Opt-in notes for ordinary approvals (no reviewer parsing). |
| `noteMaxChars` | number | `2000` | Note limit, 1–100000. |
| `forwardMode` | `'ask' \| 'always' \| 'never'` | `'ask'` | `ask` shows the checkbox; `always` forces forwarding; `never` hides it, notes still send. |
| `defaultForward` | boolean | `true` | Initial checkbox state in `ask` mode. |
| `maxForwardChars` | number | `8000` | Verbatim reason limit; overflow gets an explicit `[reviewer reason truncated at N chars]` marker. |
| `targetLanguage` | string | `'ui'` | `ui` follows the UI language, or an explicit BCP-47 tag such as `zh-CN`. |
| `translate` | boolean | `true` | Enable translation for display and forwarding. |
| `translateForForward` | boolean | `true` | Include the translation block in the forwarded message. |
| `showOriginal` | boolean | `true` | Offer “Show original”. |
| `annotate` | boolean | `true` | Run the plugin-side annotation call for shell commands; when off, the inspector and full reviewer reason still appear, without highlights or a structured annotations block. |
| `annotationModel` | string (optional) | current session model | Override the model used by the annotation call. |
| `annotationTimeoutMs` | number | `15000` | Annotation deadline, 100–120000; a timeout only drops annotations and never affects approval. |
| `maxAnnotations` | number | `8` | Maximum accepted annotations per command, 1–24; extra or non-unique candidates are dropped. |
| `translationProvider` | `'llm' \| 'translator' \| 'off'` | `'llm'` | `llm` makes one independent request on the current session route; `translator` prefers host `ctx.translator` and falls back to `llm`; `off` disables. |
| `translationModel` | string (optional) | current session model | Override the translation model. |
| `translationTimeoutMs` | number | `10000` | Translation deadline, 100–120000. |
| `delivery` | `'tool-result' \| 'auto' \| 'inject' \| 'followup'` | `'tool-result'` | `tool-result` appends to the rejected tool result (no synthetic message). `auto` is a deprecated alias. `inject` / `followup` are legacy synthetic-user-message modes. |
| `forwardOnDirectDeny` | boolean | `false` | Also forward the reviewer reason for a direct denial with no ask (e.g. high risk / `never` policy). This path has no card and forwards the original only. |

Default recognition pattern for the shipped `0.4.0-rc.1` ask text:

```text
^Auto review denied tool "(?<tool>[^"]+)"(?:: (?<reason>[\s\S]+))?$
```

> `Auto review rejected tool "<tool>"; its body was not executed` is a **direct denial**, not an ask; it is deliberately not recognized. If Auto review changes its wording, update `reviewerReasonPattern`.

## Privacy and data

- **Translation and annotations send data to a model provider.** The default `llm` translation sends only the **reviewer reason** (no session content, no tool arguments, no note). With `annotate: true`, a second annotation call sends the **reviewer reason and the pending shell command** for this one tool call to the current session's model provider (or `annotationModel`); it includes no full session content, other tool arguments, or your note. Annotation always uses the `llm` route, never `translator`. Set `translate: false` / `translationProvider: off` to disable translation, or `annotate: false` to disable command-annotation forwarding.
- `translationProvider: translator` uses the optional official `ctx.translator`; it may use anonymous Bing / Google endpoints and must be selected explicitly. Missing service falls back to `llm`.
- Notes live only in Host process memory until the approval settles. Once forwarded on the default path, the note is part of the durable `tool/result` content; the legacy path stores it in a `user/message`.
- Dedup sets, translation caches, annotation results, and in-flight requests are also in memory only.
- The plugin writes **no custom Session events** and never calls `appendPluginRecord`. Model-visible content comes from existing events:
  - `approval/asked.reason`;
  - `approval/decided.outcome`;
  - the existing `tool/result` content, enriched through `tools/post-execute` (default path);
  - the existing `agent/inbox/spliced` / `user/message` produced by `inject()` (legacy modes).
- Annotation results enter model context only through the existing `tool/result` feedback block; they never become Session events and never enter the approval outcome itself. Host logs never print the reviewer reason, command, or note body.

## Safety

- The plugin only **observes** `approval/request`: it `await next()` and returns that outcome unchanged; it never returns its own outcome.
- The annotation call is read-only assistance: it is not a verdict and never changes allow/deny. Every `quote` must occur verbatim and uniquely in the command; model output is never executed as a command or HTML. All annotation titles and notes render as plain text.
- UI unavailable, config route unavailable, invalid pattern, missing `callId`, or a crashed panel all fall back to the official card or full delegation. The plugin never turns a rejection into an allow.
- Allow once: no note submitted, no feedback.
- Reject with empty note and no forwarding: no feedback.
- Cancel / timeout / session close: no feedback.
- Feedback delivery failure leaves the rejection intact, logs a Host warning, and surfaces an error toast through the 6-second delivery-status watch.
- Cross-session: only the tool result owned by the session/agent from the approval request is enriched.
- Dedup: `(sessionId, callId)`, or `(sessionId, toolName, reason hash)` when `callId` is absent.

## Host integration

The plugin registers an `autoReviewFeedback` Host service (`protocol: 1`) so sibling plugins in the same profile (`dsh-notify` for notification copy and `dsh-relay` for the remote approval view) can each read the pending review without re-parsing approval text or reimplementing translation:

- `describe(sessionId, callId)` returns the current snapshot: raw approval text, `displayReason`, the parsed reviewer reason, the pending shell command, translation and annotation results, and the complete public configuration. Annotations report `skipped` until requested, then `loading` or the final result.
- `annotations(sessionId, callId, locale?)` starts or awaits the annotation view on demand; remote renderers can call it when they need it instead of paying for an annotation call as soon as the approval appears.
- `translation(sessionId, callId, locale?)` starts or awaits the pending review's translation and returns the same `TranslationView` as the card; `dsh-notify` uses it before composing a review notification so the notification carries the translation in the notification language, and omitting `locale` follows the current UI language.
- `submit({ sessionId, callId, note, forward, locale })` applies the same validation as `POST /api/auto-review-feedback/note` and stages the note and forward choice before the approval settles.
- `delivery(sessionId, callId)` reports the post-rejection delivery state; `subscribe(listener)` publishes updates when a snapshot is created, translation or annotations become ready, or the pending approval disappears.
- `cardAsset()` returns this plugin's built `lib/client.js` and its SHA-256 for compatible remote renderers that request it; the relay does not use it and renders its own web approval card from the snapshot.

`dsh-notify` and `dsh-relay` each consume `autoReviewFeedback` directly as an optional Host service and do not hand it to each other. `dsh-notify` lets every notification channel use the same translation; `dsh-relay` sends the snapshot to the relay, which renders it with its own web approval card instead of executing this plugin's client code. When this plugin is absent, older, translation fails, or no snapshot is available, notifications fall back to the reviewer's original text and the relay keeps its plain approval card; the approval itself is unaffected.

## Degradation

| Scenario | Behavior |
|---|---|
| Ordinary approval | Official card. |
| Auto review absent / wording changed | No takeover, no feedback. |
| No client / config route fails | Official card; no note. `forwardMode: always` still forwards the reviewer reason. |
| Note POST fails | Card stays open with an error; retry or “Reject without a note”. |
| Translation timeout / failure | Original + notice; rejection works; no empty translation block. |
| Annotations disabled / no specific fragment / invalid output / timeout / failure | The command inspector and overall reviewer reason remain; there are no highlights or structured annotations block, and approval is never blocked. |
| Tool has no `command` argument (non-shell) | Keep the previous reason card; no annotation call. |
| Shell constructs the lightweight lexer cannot classify | Syntax highlighting is heuristic display; every character still comes verbatim from the source, and soft wrapping never rewrites the command. |
| Post-execute unavailable / call never settles | No enrichment; Host warning, and an error toast within 6 seconds when `callId` is known. |
| Cancellation / session close | No feedback; state cleared. |
| Duplicate submit / replay | Exactly once by approval id / callId. |
| Oversized note / reason | Note rejected; reason truncated with an explicit marker. |
| Panel crash | Dispose our chain entry; the chain re-elects the official priority-1 card. |

## Known limitations

- **The reviewer prompt is not changed.** Making Auto review itself speak Chinese needs an upstream config; this plugin only translates display and forwards feedback.
- **Annotations are a separate second model call, not native reviewer output.** They can only locate the reviewer's existing reason; they may miss a fragment or fail to find a unique `quote`. Such candidates are dropped rather than guessed. 0.6.0 does not modify DSH upstream.
- **Only shell `command` is inspected.** Other tools keep the previous card. Syntax coloring is lightweight display tokenization, not a full shell parser; heredoc bodies and continuation backslashes remain on their original lines, but the plugin neither executes nor validates command semantics.
- **`conversation.approval.detail` cannot be reused.** The official `ui-approval` entry already declares that child slot; declaring it again throws. The card uses the `useChat` standard prop to render the correlated command itself. In `0.4.0-rc.1` the official detail only renders a command (no diff).
- **The feedback is inside the tool result.** It appears when the denied tool row is expanded; it is not a first-class conversation bubble. That is intentional: the note is lower-priority context than a user turn, and it disappears from the main transcript.
- **Feedback delivery failures have a 6-second window.** After the card closes the client briefly polls `api/auto-review-feedback/delivery`; a later failure is Host-log only. The approval result is unaffected.
- **Translation must be ready to be forwarded.** Translation starts when the card appears; if the user rejects before it finishes, the result carries the verbatim reason only. Rejection is never blocked and half a translation is never attached.
- **Only ready annotations are forwarded.** The annotation call starts when the full-screen inspector opens; a rejection before opening carries only the reviewer reason, and a rejection right after opening carries only annotations already available. Rejection never waits for a late annotation.
- **Approvals without `callId` keep the official card.** Notes and translation are call-id addressed. Host-only `forwardMode: always` still forwards the reason, matched to the next rejected result for the same session/tool.
- **Legacy modes are opt-in.** `delivery: 'inject'` / `'followup'` still create a synthetic user message and therefore still show the old main-conversation bubble.
- **Prepend is best-effort.** Cordis 4.3 requires the explicit `{ prepend: true }` option; the plugin registers its approval observer with it. A future plugin that prepends after this plugin and short-circuits the approval chain could hide the request, while the original approval outcome and official card remain unaffected.

See [doc/manual-e2e.md](doc/manual-e2e.md) for the AC-1 … AC-14 click-through checklist.

## Development

```sh
npm install
npm run check   # typecheck + unit/integration tests + build + client bundle verification
```

- `npm run build`: Host via `tsc` into `lib/`; Client via tsdown + lightningcss into the DSH 0.4 module-loader closure factory `lib/client.js`. Card CSS is no longer inserted by JavaScript; it is published as deferred module `meta().stylesheets` (keyed by the package-relative `src/client/styles.css`) so the DSH renderer owns installation, replacement, and unload cleanup, while React stays an external module-table request.
- `npm run test`: unit + integration.
- `npm run verify:client`: executes `lib/client.js` in Node the way the DSH module loader does, checking the wrapper, factory, inject list, priority-0 selector, React externals, lazy stylesheet metadata, and style cleanup across HMR replacement and unload.
- `tests/m0/`: M0 reconnaissance probes (real auto-review reason, prepend/await next, step boundary, client pitfalls).

Real composition check (run locally):

```sh
# 1. install the local package into a throwaway profile
dsh plugin --profile feedback-test add /path/to/dsh-plugins/plugins/dsh-auto-review-feedback
# 2. the composed tree contains the auto-review-feedback row
dsh --profile feedback-test --dump-config | grep -A2 auto-review-feedback
# 3. boot Web; the index boot graph contains dsh-auto-review-feedback/client.js
# 4. GET /api/auto-review-feedback/config returns protocol: 1
```

## Layout

```
src/index.ts          Host entry (name/inject/Config/apply)
src/host/             Host: config, recognition, template, translation, dedup, routes, delivery
src/client/           Client: priority-0 card, note, translation, toast, crash fallback
src/shared/           Pure shared values and functions
cordis.patch.yml      Bundle layer: insert id=auto-review-feedback
locale/               Plugin-market meta copy (zh/en)
tests/                unit / integration / m0
```

## License

MIT. See [LICENSE](LICENSE).
