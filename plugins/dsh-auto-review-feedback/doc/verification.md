# Verification log

- Date: 2026-10-27
- DSH: `0.2.1-rc.2` (source commit `687f282e8625c6b8d11ff58211a90524be2e4317`)
- Plugin: `dsh-review-relay@0.1.0`

A second run against `0.2.1-rc.5` with a real browser click-through is recorded
below under "Real manual click-through".

## Automated

```sh
npm run check
```

Covers 109 tests across 14 files:

- strict config defaults, unknown-key failure, regex compilation, numeric/enum/language bounds;
- review-ask parsing (multiline, quotes, colons, backticks, direct-deny and reviewer-failure negatives, localized fallback);
- fixed template block omission, verbatim preservation, and explicit truncation;
- dedup TTL/bounds and delivery keys;
- translation CJK skip, cache, in-flight dedup, timeout, provider failure, translator fallback, and disposal;
- real Auto review integration: the shipped `Auto review denied tool "<tool>": <reason>` ask is observed and relayed verbatim;
- host integration: note POST, translation endpoint, allow/no-injection, cancel/no-injection (via outcome), note-only, ordinary-approval notes, duplicate replay, direct-denial opt-in/off, cold reconstruction of the complete log via `Session.create`;
- client routing: priority-0 selector, display-reason fallback, no-`callId` decline, forward modes, and the delivery-status error toast;
- injection status: `GET /api/review-relay/delivery` reports delivered after a successful reject, and the client surfaces a failed state as an error toast;
- client API wire guards and document-relative routes;
- server-rendered card markup for review/ordinary/forced/disabled cases;
- built `lib/client.js` executed through a fake `window.__ModuleLoader__` with React as the loader baseline.

## Real profile composition

A throwaway profile was created from the shipped `web` template and the local package was installed:

```sh
DSH_HOME=... dsh --profile relay-test --from-default-profile web --dump-config
DSH_HOME=... dsh plugin --profile relay-test add /path/to/dsh-review-relay
DSH_HOME=... dsh --profile relay-test --dump-config | grep -A2 review-relay
```

Observed:

```yaml
# == dsh-review-relay
- id: review-relay
  name: dsh-review-relay
```

The profile was booted on a loopback port with `--no-open`. The served index boot graph contained the client entry:

```text
plugins/??dsh-review-relay/client.js&rev=...
```

The served bundle starts with the expected loader wrapper:

```js
window.__ModuleLoader__.load({ id: "dsh-review-relay", factory: (require) => { ... } });
```

`GET /api/review-relay/config?locale=zh-CN` returned HTTP 200 with `protocol: 1`, the configured defaults, and the recognition pattern. This verifies the bundle patch, the client module graph, and the authenticated host route in a real `0.2.1-rc.2` composition.

## GitHub distribution

A second throwaway profile installed the pushed repository over HTTPS:

```sh
dsh plugin --profile relay-gh add git+https://github.com/chofuhoyu/dsh-review-relay.git
```

The install completed, the profile composed `# == dsh-review-relay / id: review-relay / name: dsh-review-relay`, and the linked package contained the committed `lib/index.js`, `lib/client.js`, types, patch, locales, icon, and docs. The `github:` shorthand can resolve to SSH; use the `git+https://` form when the machine has no GitHub SSH configuration.

## Real manual click-through

- Date: 2026-10-31
- DSH: `0.2.1-rc.5`, installed globally; plugin linked into the `web` profile
- Permission preset **Auto** (auto review on), approval policy `ask`

```sh
npm i -g @deepseek-ai/dsh@0.2.1-rc.5
dsh plugin --profile web add /home/chofu/code/dsh-review-relay   # recorded as link:
dsh --profile web --dump-config | grep -A2 review-relay
```

`--dump-config` printed the expected `# == dsh-review-relay` / `id: review-relay` / `name: dsh-review-relay` rows, and the profile manifest gained `dsh-review-relay` under `dsh.profile.bundles`.

A single `rm -rf /tmp/dsh-review-relay-probe` call (a nonexistent path, chosen so a mis-allow would be harmless) was denied by the reviewer and the card was answered with a note rather than a plain rejection. The relayed user message arrived before the next model request and matched the fixed template: note block, verbatim English reason, and a separate `translated to zh-CN` block. The tool result still read `the user rejected tool "bash"`, and exactly one message was injected.

This exercises AC-1 (card with translation), AC-3 (note forwarded verbatim), and AC-4 (reviewer reason verbatim plus translation), on the real browser path that the automated suite drives with a test answerer.

The linked install also pins down the development loop: `npm run build` refreshes `lib/client.js` and the client-HMR watcher polls the artifact and pushes the new revision over SSE, so open pages pick it up without a restart; Host changes (`lib/index.js`, `lib/host/*.js`) need a `dsh web` restart because the profile runs with `hmr.root: []`; profile patch edits in `cordis.patch.yml` are watched and applied live.

### Still unverified

- **AC-11** allow-once: covered by tests (`does not inject when the user allows the call`), never clicked against a live denial.
- **AC-13** locale switching: dictionary-level tests only; the card has not been switched between zh and en in a real UI.
- **AC-7** ordinary approval with auto review absent: simulated by the priority selector; the real composition without `@deepseek-ai/dsh-experimental-auto-review` has not been booted.
- **AC-8** no connected client: only the "config endpoint unavailable" path is simulated; a client disconnecting mid-approval has not been observed.
- **AC-9** Host restart with a pending session: `Session.create` cold-load is tested, but a real `dsh web` restart with the plugin installed has not been replayed.
- Injection-failure toast: failures are Host-log only by design; the approval result is unaffected.

## 0.2.0 tool-result change

- Date: 2026-10-31
- Change: the default relay target moved from a synthetic `user/message` (0.1.0) to the denied call's own `tool/result`, enriched in `tools/post-execute`.

Automated verification:

```sh
npm run check
```

Result: typecheck clean; **113 tests across 14 files** pass; Host/client builds succeed; `npm run verify:client` reports the loader wrapper, factory, inject list, and priority-0 selection as valid.

The integration suite now asserts the full path:

- the denied tool result contains `Error: the user rejected tool "probe"` plus one appended block with the note, the verbatim reviewer reason, and the translation;
- the session log contains no relay `user/message` for that rejection;
- the same assertions hold after a cold `Session.create` replay;
- direct final denials, `forwardMode: always`, translation failure, Chinese reasons, duplicate call ids, note-only rejections, and ordinary-approval notes all land in the tool result;
- `delivery: 'inject'` still produces the legacy synthetic user message.

Live browser check: **pending**. The running `web` profile still has the 0.1.0 Host module loaded; Host changes need a `dsh web` restart (client changes alone are picked up by the HMR watcher). After the restart, repeat AC-3/AC-4 and confirm the note is under the rejected bash row, not a user bubble.

## Approval card alignment and shortcut hints

- Date: 2026-12-21
- Reference: installed DSH Desktop `0.3.0-rc.4`; the official `dsh-client-ui-approval` card and `dsh-client-ui-conversation` seat geometry.

The composer takeover now uses the official approval card seat (`--dsh-chat-content-width`, `--dsh-composer-side-clearance`) instead of a full-width root, and adopts the warning strip, scroll-bounded body, action row, reject-then-allow hierarchy, button tokens, and danger hover of the official card. The action buttons render muted keycaps for `Enter` allow, `Esc` reject, and the platform's `Cmd/Ctrl+Enter` send chord in the button itself; the hints are hidden from the accessible name and mirrored by `aria-keyshortcuts`.

Automated verification:

```sh
npm run check
```

Result: typecheck clean; **140 tests across 16 files** pass; Host/client builds succeed; `npm run verify:client` reports the loader wrapper, factory, inject list, and priority-0 selection as valid.

New coverage asserts the seat padding and content-width cap, the warning strip and body token contract, the action-row structure, the reject-before-allow order, the shortcut hint markup and `aria-keyshortcuts` values, and the keyboard paths (Enter allow, Escape plain reject and textarea blur, Cmd/Ctrl+Enter send from the field or the rest of the card, repeat and IME guards).

A one-off headless Chrome render of the server-rendered markup with the injected stylesheet (950px frame, simulated 680px chat width) showed the 680px card centered inside the column with the strip, note field, action row, and keycaps intact. The temporary render spec was deleted. A live DSH Web UI click-through with the right-side panel open is still pending.

## Approval shortcut hint correction

- Date: 2026-12-21
- Reference: installed DSH Desktop `0.3.0-rc.4`; the official `dsh-client-ui-approval` card uses plain `Enter` for allow and `Esc` for reject.

The reject button used to advertise two different actions at once: when a rejection would send feedback it rendered both the send chord and `Esc`, so the keycaps read as one `Cmd+Enter+Esc` chord, and `aria-keyshortcuts` named both shortcuts for a button that only sends. `Esc` actually rejects without sending, and the send chord also committed a rejection when there was nothing to send.

The reject button now advertises only its current action: the send chord while the rejection will carry a note or the forwarded reviewer reason, otherwise `Esc`. `Cmd/Ctrl+Enter` is ignored when nothing would be sent. Each hint and `aria-keyshortcuts` value describes the same single action.

Automated verification:

```sh
npm run check
```

Result: typecheck clean; **141 tests across 16 files** pass; Host/client builds succeed; `npm run verify:client` reports the loader wrapper, factory, inject list, and priority-0 selection as valid. The unit coverage asserts the one-hint-per-action markup, the send-only `aria-keyshortcuts` value, the plain-reject hint after clearing feedback, and that Cmd/Ctrl+Enter no longer answers the approval when nothing would be sent.

## DSH-wide approval shortcuts

- Date: 2026-12-21
- Reference: installed DSH Desktop `0.3.0-rc.4` and the pinned `dsh-client-shortcuts` 0.2.1-rc.2 `observeFixedInput` API.

The card used to handle `keydown` only on its own `.arf-root` subtree, so `Enter`, `Esc`, and `Cmd/Ctrl+Enter` worked only after focus entered the card. It now also subscribes to DSH's window-level fixed keyboard input while the approval is answerable. With focus outside the card it handles plain `Enter`, plain `Escape`, and the send chord only when DSH reports the page region, no open modal/menu, no composition or already-prevented input, no key repeat, and a target outside editable fields, terminals, review cards, and interactive controls. The in-card handler remains for textarea newline/blur/send rules, focused buttons, and IME handling. The official approval fixed rows stay the single `Enter`/`Esc` reference; the plugin does not register duplicate `approval.*` rows.

Automated verification:

```sh
npm run check
```

Result: typecheck clean; **166 tests across 17 files** pass; Host/client builds succeed; `npm run verify:client` reports the loader wrapper, factory, inject list, and priority-0 selection as valid. New coverage asserts the DSH-wide allow, reject, and send paths; the send-only guard; disabled/aborted state; modal, editable, terminal, control-target, composition, repeat, and prevented-input exclusions; observer disposal; and the `shortcuts` injection into the slot card. A live DSH Desktop click-through is still pending.

## Modifier-only approval shortcuts

- Date: 2026-12-21
- Reference: the approval card's previous plain `Enter` / `Esc` bindings and `dsh-client-shortcuts` 0.2.1-rc.2 fixed keyboard input.

Plain `Enter` is shared with ordinary chat and session navigation, so an unfocused page could accidentally allow a denied call. The card and the DSH-wide observer now accept only guarded chords: on Windows and Linux, `Ctrl+Enter` allows once and `Alt+Enter` rejects; on macOS, `Cmd+Enter` allows once and `Option+Enter` rejects. The reject chord follows the visible reject action: it sends the note or reviewer reason when configured, and otherwise rejects without a feedback request. Plain `Enter` and `Esc` no longer decide the approval; `Esc` still only blurs the note field, and a focused action button keeps its native `Enter` activation. Button keycaps and `aria-keyshortcuts` now advertise `Control+Enter` / `Meta+Enter` for allow and `Alt+Enter` for reject (`Ctrl`, `⌘`, `Alt`, and `⌥` keycaps on the matching platforms). The existing editable-field, terminal, modal/dialog, interactive-control, composition, repeat, prevented-input, cancellation, and unmount guards are unchanged and now tested against both chords.

Automated verification:

```sh
npm run check
```

Result: typecheck clean; **170 tests across 17 files** pass; Host/client builds succeed; `npm run verify:client` reports the loader wrapper, factory, inject list, and priority-0 selection as valid. New coverage asserts the platform-specific matching and keycaps, plain `Enter` / `Esc` no-ops, allow-without-note on the confirm chord, reject-with-feedback and plain reject on the reject chord, and the global and focused-card paths. A live DSH Desktop click-through is still pending.

## Three-line disclosure and half-viewport height budget

- Date: 2026-12-24
- Reference: installed DSH Desktop `0.3.0-rc.4` conversation seat and scrollport geometry; no CUA was used.

The fixed `336px` body and `220px` reviewer-reason limits were replaced with a measured budget: the whole `.arf-root` footprint (warning strip, metadata, command, reason, three-row note, actions, and spacing) is capped at `floor(conversationScrollportHeight / 2)`. A `ResizeObserver` on `[data-conversation-scroll]` and a window-resize listener update the CSS variable; the CSS fallback stays at the conservative old `440px` ceiling until measurement. Inside the card, the note and approval actions no longer shrink. The command and reviewer regions share only the remaining detail height; the command expands in its own bounded scrollport and the reviewer reason scrolls in its own box. The note textarea keeps `rows=3` and no longer allows manual vertical resizing.

Disclosure is based on geometry, not character counts:

- The reviewer reason has a hidden meter with the same width and typography. `exceedsLineLimit` uses the measured height and computed line height; three rendered lines stay fully visible with no button, while a fourth line shows **Show full review** with `aria-expanded` and `aria-controls`, then **Collapse review** when open. Expanding removes the clamp and retains the full text. Translation arrival or showing the original resets to the folded, measured state.
- A command with no line breaks is measured with `scrollWidth > clientWidth + 1`; it stays in full when it fits. A multiline or overflowing command gets a one-line preview with **Show full command**, and expansion renders the complete text with `white-space: pre-wrap` and `overflow-wrap: anywhere` inside a scroll container capped at `100px`.
- The note counter now shares the label row, translation status text lives in the section heading row, and the privacy sentence moved to the accessible tooltip icon beside the reviewer label. This keeps the default translated three-line case inside a `450px` footprint without reducing the title, metadata, warning strip, note rows, or action hierarchy.

Automated verification:

```sh
npm run check
```

Result: typecheck clean; **184 tests across 18 files** pass; Host/client builds succeed; `npm run verify:client` passes. The new unit suites cover the half-height rounding, exact three-line boundary, line-height fallback, command fit/overflow/multiline disclosure, full-text preservation, ARIA attributes, note rows, and both `ResizeObserver` and window-resize update paths.

Static browser verification used headless Chrome against a temporary harness with the real component and stylesheet (no CUA, harness removed after measurement), with a `900px` scrollport (`450px` limit):

- a translated three-line reason rendered at `443.80px` total footprint with a `60px` content box and `60px` scroll height, so all three lines were visible; the note textarea and primary action stayed inside the card, and the privacy icon exposed the full notice;
- a one-line command that fit produced no command button; a 420-character single-line command and a multiline command both exposed **Show full command** while the collapsed card stayed at `403.52px` or less;
- a 20-line reason collapsed to three lines (`60px` visible), expanded to the full text (`403px` scroll height) while the card stayed at `450px`, with the note and actions visible;
- expanding an 18-line command kept the total footprint at `450px` and the note and actions visible, with the reviewer reason still present in its own scrolling box; at `1000px` the expanded layout showed more of the reason, and at `1080px` it showed all three lines without scrolling.

A live DSH Desktop click-through with the rebuilt client is still pending.
