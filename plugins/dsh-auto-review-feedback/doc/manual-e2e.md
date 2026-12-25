# Manual E2E checklist

Use this after installing the plugin into the Web profile. It maps the request's
AC-1 … AC-14 to observable steps. Mark each row pass/fail and keep the session
log for failures.

## Setup

1. Install:
   ```sh
   dsh plugin --profile web add 'git+https://github.com/chofuhoyu/dsh-plugins.git#main&path:/plugins/dsh-auto-review-feedback'
   ```
2. Restart the Web UI and confirm the row:
   ```sh
   dsh --profile web --dump-config | grep -A2 auto-review-feedback
   ```
3. Enable Auto review (permission preset **Auto**) and open a session.
4. Trigger a medium-risk denial, for example ask the agent to delete a
   pre-existing build directory without authorization. The reviewer should
   deny and ask.

## Acceptance steps

| # | Step | Expected |
|---|---|---|
| AC-1 | Card appears | Chinese translation visible; “Show original” reveals the English reason; note textarea present. |
| AC-2 | Reject with empty note, uncheck forwarding | No extra text in the tool result; it is still just `Error: the user rejected tool ...`; no user message. |
| AC-3 | Type “不要删 build/，改用 pnpm clean”, reject | The denied tool result contains one appended block with that note; no user message; the result remains an error. |
| AC-4 | Keep forwarding checked, reject | The appended tool-result block contains the reviewer reason verbatim (compare with `approval/asked.reason`). |
| AC-5 | Configure a very short `translationTimeoutMs` (or an invalid translation route), reject | Card stays usable; original + “translation failed”; the appended block has the original reason only. |
| AC-6 | Use a Chinese reviewer reason (custom pattern / fixture) | No translation request; the original Chinese reason is shown and forwarded. |
| AC-7 | Disable Auto review, trigger an ordinary bash approval | Official card unchanged; no plugin feedback or error. |
| AC-8 | Close all Web clients, trigger a review ask | Official/fallback path completes; approval does not hang. |
| AC-9 | After a rejection, restart Host and reopen the session | Session loads; no unknown-event error; the appended block is still in the tool result. |
| AC-10 | Replay/duplicate the same reject (or reload before answering) | At most one appended feedback block for the call. |
| AC-11 | Click Allow once | No feedback block added; note (if typed) discarded. |
| AC-12 | Reject when the agent has already gone idle | The feedback block is part of the tool result and is present when the agent next runs. |
| AC-13 | Switch UI language zh ↔ en | All card copy switches; feedback template labels stay English by contract. |
| AC-14 | Paste a note longer than `noteMaxChars` | Counter/error visible; reject action blocked for the note form; explicit “Reject without a note” remains available after a submit error. |

## Additional checks

- Open a session with the right-side panel visible: the review card stays
  centered in the chat column at the same width as the official approval card
  and never reaches into the session panel.
- Each action button shows the keycaps for its platform chord: allow shows
  `Ctrl+Enter` on Windows/Linux and `Cmd+Enter` on macOS; reject shows
  `Alt+Enter` on Windows/Linux and `Option+Enter` (⌥) on macOS, whether or not
  the current action would send feedback. While the card waits for an answer,
  click a non-interactive part of the DSH window outside the card
  (conversation text or sidebar background): plain `Enter` and `Esc` do
  nothing; `Ctrl/Cmd+Enter` allows once; `Alt/Option+Enter` performs the
  reject button's current action, sending the note or forwarded reviewer
  reason when present and otherwise rejecting without forwarding. With focus
  in the card body, the same chords apply and plain `Enter` / `Esc` do
  nothing. In the note field, `Enter` inserts a newline, `Esc` only leaves the
  field, and the two chords still allow or reject (and reject submits the
  note). A focused action button still handles plain `Enter` itself to
  activate that button.
- Leave focus in another editable field, a terminal, an open menu or dialog, or
  on another interactive control: the approval chords keep that owner's
  behavior and do not answer the review card.
- With `forwardMode: never` and an empty note, `Alt/Option+Enter` rejects
  without making a feedback request, and the reject button still shows the
  reject chord.
- Checkbox under `forwardMode: always` is checked and disabled; under `never`
  it is hidden and the note still sends.
- `noteEnabled: false` hides the textarea; the card still translates/forwards.
- `noteForNonReviewApprovals: true` shows the note card for ordinary approvals;
  no reviewer section is rendered.
- Kill the client during note submission: the card should keep an error and
  offer retry or a plain reject; approval must not hang.
- Break the panel intentionally (e.g. malformed `displayReason`): the plugin
  should dispose its chain entry and the official card should appear.
- Configure `forwardOnDirectDeny: true` and trigger a high-risk direct denial:
  the denied tool result gains a block with the structured reviewer reason (no extra user message).
- Inspect `GET /api/auto-review-feedback/delivery?sessionId=…&callId=…` after a reject:
  it should move from `pending` to `delivered`; a forced failure should show the
  error toast within the six-second watch window.
- Set `delivery: inject` (legacy) and repeat AC-3: the old standalone user
  message should appear instead of the tool-result block.

## Privacy check

With `translationProvider: llm`, only the reviewer reason (not the note, tool
arguments, or session content) is sent to the current provider. Set
`translate: false` and confirm no translation request is made. With
`translationProvider: translator`, confirm the service is installed and that
you accept its anonymous-endpoint policy.
