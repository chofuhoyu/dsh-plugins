/** Injected card styles; only host theme tokens (with conservative fallbacks). */
import { REVIEW_STYLES } from './review-styles.js'

export const STYLE_MARKER = 'dsh-auto-review-feedback'

/**
 * Typography tokens shared by every review-feedback surface. The baseline
 * matches DSH's original auto-review approval card: 13px body copy, 14px
 * actions, and a 15px title. The conversation font-size setting nudges that
 * baseline upward only gently (capped at 15px body copy) so a larger setting
 * never turns the card into an oversized layout; secondary copy stays at the
 * body size and code never falls below it. No tier drops under 13px.
 */
const FONT_TOKENS = `
.arf-root,
.arf-review-surface {
  --arf-font-size: clamp(13px, calc(var(--dsh-content-font-size, 14px) - 3px), 15px);
  --arf-font-size-secondary: var(--arf-font-size);
  --arf-code-font-size: max(var(--dsh-code-font-size, 11px), var(--arf-font-size));
  --arf-font-size-title: calc(var(--arf-font-size) + 2px);
}
`

const LEGACY_STYLES = `
.arf-root {
  --arf-footprint-max: min(440px, 50dvh);
  display: flex;
  flex-direction: column;
  align-items: center;
  width: 100%;
  max-height: var(--arf-footprint-max);
  min-height: 0;
  box-sizing: border-box;
  padding: 8px calc(var(--dsh-composer-side-clearance, 16px) + 16px) 12px;
}
.arf-card {
  display: flex;
  flex-direction: column;
  width: 100%;
  max-width: var(--dsh-chat-content-width, 880px);
  max-height: calc(var(--arf-footprint-max) - 20px);
  min-height: 0;
  box-sizing: border-box;
  overflow: hidden;
  border: 1px solid var(--dsw-alias-state-warn-secondary, #f7ad31);
  border-radius: var(--dsw-radius-xl, 20px);
  background: var(--dsw-specific-input-major, #fff);
  color: var(--dsw-alias-label-primary, #1d2129);
  box-shadow: var(--dsw-shadow-lv2, 0 4px 12px 0 rgba(0, 0, 0, 0.02), 0 2px 8px 0 rgba(0, 0, 0, 0.04));
  font-size: var(--arf-font-size);
  line-height: 1.55;
}
.arf-strip {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 16px;
  background: var(--dsw-alias-state-warn-tertiary, #fef5e7);
  color: var(--dsw-alias-state-warn-primary, #f59e0b);
  font-size: var(--arf-font-size-secondary);
  line-height: 1.4;
}
.arf-dot {
  width: 6px;
  height: 6px;
  margin: 0 2px;
  border-radius: 50%;
  background: currentColor;
  flex: none;
}
.arf-body {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  gap: 5px;
  box-sizing: border-box;
  min-height: 0;
  overflow: hidden;
  padding: 12px 16px 0;
}
.arf-body:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary, #247bbf); outline-offset: -2px; }
.arf-title { flex: none; color: var(--dsw-alias-label-primary, #1d2129); font-size: var(--arf-font-size-title); font-weight: 500; line-height: 1.6; }
.arf-meta { display: flex; flex: none; gap: 10px; flex-wrap: wrap; color: var(--dsw-alias-label-tertiary, #6b7280); font-size: var(--arf-font-size-secondary); }
.arf-tool { color: var(--dsw-alias-label-secondary, #4b5563); font-weight: 500; }
.arf-detail { display: flex; flex-direction: column; flex: 0 1 auto; gap: 5px; min-height: 0; overflow: hidden; }
.arf-section { display: flex; flex-direction: column; gap: 5px; }
.arf-section-head { display: flex; flex: none; align-items: center; flex-wrap: wrap; gap: 2px 8px; }
.arf-section-actions { display: flex; flex: none; align-items: center; flex-wrap: wrap; gap: 10px; margin-left: auto; }
.arf-label { color: var(--dsw-alias-label-secondary, #4b5563); font-weight: 500; }
.arf-reason-section { flex: 0 1 auto; min-height: 0; overflow: hidden; }
.arf-detail:has(.arf-command--expanded) .arf-reason-section { min-height: 72px; }
.arf-reason-label { display: inline-flex; align-items: center; gap: 5px; }
.arf-info {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1.45em;
  height: 1.45em;
  box-sizing: border-box;
  border: 1px solid currentColor;
  border-radius: 50%;
  color: var(--dsw-alias-label-tertiary, #6b7280);
  cursor: help;
  font-size: var(--arf-font-size-secondary);
  font-weight: 600;
  line-height: 1;
}
.arf-info:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary, #247bbf); outline-offset: 1px; }
.arf-reason {
  position: relative;
  display: flex;
  flex: 0 1 auto;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
  border: 1px solid var(--dsw-alias-border-l1, #e5e7eb);
  border-radius: 9px;
  background: var(--dsw-alias-bg-layer-2, #f7f8fa);
  padding: 10px;
}
.arf-reason-scroll { flex: 0 1 auto; min-height: 0; overflow-y: auto; }
.arf-reason-text {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  font-size: var(--arf-font-size);
  line-height: 1.55;
}
.arf-reason-text--clamped {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  overflow: hidden;
}
.arf-reason-measure {
  position: absolute;
  top: 10px;
  right: 10px;
  left: 10px;
  visibility: hidden;
  pointer-events: none;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  font-size: var(--arf-font-size);
  line-height: 1.55;
}
.arf-toggle {
  appearance: none;
  border: 0;
  padding: 0;
  background: none;
  color: var(--dsw-alias-link, #247bbf);
  cursor: pointer;
  font: inherit;
  font-size: var(--arf-font-size);
}
.arf-toggle:hover { text-decoration: underline; }
.arf-note { display: flex; flex: none; flex-direction: column; gap: 5px; }
.arf-note-head { display: flex; align-items: baseline; gap: 12px; }
.arf-note-head .arf-label { flex: 1 1 auto; min-width: 0; }
.arf-textarea {
  width: 100%;
  min-height: 72px;
  box-sizing: border-box;
  resize: none;
  border: 1px solid var(--dsw-alias-border-l2, #d8dde6);
  border-radius: 9px;
  padding: 9px 10px;
  background: var(--dsw-alias-bg-base, #fff);
  color: var(--dsw-alias-label-primary, #1d2129);
  font: inherit;
  line-height: 1.5;
}
.arf-textarea:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary, #247bbf); outline-offset: 1px; }
.arf-textarea:disabled { opacity: 0.6; }
.arf-counter { flex: none; color: var(--dsw-alias-label-tertiary, #6b7280); font-size: var(--arf-font-size-secondary); font-variant-numeric: tabular-nums; white-space: nowrap; }
.arf-counter[data-over="true"] { color: var(--dsw-alias-label-error, #d64545); }
.arf-action-row { display: flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: 10px 16px; padding: 14px 16px; }
.arf-check { display: flex; flex: 1 1 200px; min-width: 0; align-items: flex-start; gap: 8px; color: var(--dsw-alias-label-secondary, #4b5563); font-size: var(--arf-font-size); line-height: 1.5; }
.arf-check input { flex: none; width: 1.15em; height: 1.15em; margin: 2px 0 0; accent-color: var(--dsw-alias-brand-primary, #247bbf); }
.arf-actions { display: flex; align-items: center; justify-content: flex-end; flex-shrink: 0; flex-wrap: wrap; margin-left: auto; gap: 8px; }
.arf-btn {
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  height: 36px;
  appearance: none;
  border: 0;
  border-radius: var(--dsw-radius-md, 12px);
  padding: 0 14px;
  font: inherit;
  font-size: calc(var(--arf-font-size) + 1px);
  line-height: 1.4;
  color: var(--dsw-alias-label-primary, #1d2129);
  background: transparent;
  cursor: pointer;
  white-space: nowrap;
}
.arf-btn:disabled { opacity: 0.4; cursor: not-allowed; }
.arf-btn:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary, #247bbf); outline-offset: 1px; }
.arf-shortcut {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  color: var(--dsw-alias-label-tertiary, #6b7280);
  font-size: var(--arf-font-size-secondary);
  font-weight: 400;
  line-height: 1.2;
  white-space: nowrap;
}
.arf-shortcut kbd { font: inherit; }
.arf-shortcut-separator { margin: 0 1px; }
.arf-btn-primary .arf-shortcut { color: inherit; opacity: 0.7; }
.arf-btn-primary { background: var(--dsw-alias-button-primary-fill, #247bbf); color: var(--dsw-alias-label-primary-foreground, #fff); }
.arf-btn-primary:hover:not(:disabled) { background: var(--dsw-alias-button-primary-hover, #1d6aa6); }
.arf-btn-outline { border: 0.5px solid transparent; background: transparent; color: var(--dsw-alias-label-primary, #1d2129); box-shadow: inset 0 0 0 var(--dsh-hairline-width, 0.5px) var(--dsh-button-outline-color, var(--dsw-alias-border-l3, rgba(0, 0, 0, 0.12))); }
.arf-btn-outline:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover, rgba(36, 123, 191, 0.08)); }
@media (hover: hover) {
  .arf-btn-reject:hover:not(:disabled) {
    --dsh-button-outline-color: transparent;
    background: var(--dsw-alias-interactive-bg-hover-danger, rgba(214, 69, 69, 0.08));
    color: var(--dsw-alias-state-error-primary, #d64545);
  }
}
.arf-btn-ghost { background: transparent; color: var(--dsw-alias-label-secondary, #4b5563); }
.arf-btn-danger { color: var(--dsw-alias-label-error, #d64545); }
.arf-error { color: var(--dsw-alias-label-error, #d64545); font-size: var(--arf-font-size); display: flex; flex: none; align-items: center; gap: 8px; flex-wrap: wrap; }
.arf-status { flex: none; color: var(--dsw-alias-label-tertiary, #6b7280); font-size: var(--arf-font-size-secondary); }
.arf-toast {
  position: fixed;
  left: 50%;
  bottom: 28px;
  transform: translateX(-50%);
  z-index: 2147483000;
  max-width: min(420px, calc(100vw - 32px));
  padding: 10px 14px;
  border: 1px solid var(--dsw-alias-border-l2, #d8dde6);
  border-radius: 10px;
  background: var(--dsw-alias-bg-layer-1, #fff);
  color: var(--dsw-alias-label-primary, #1d2129);
  box-shadow: 0 8px 24px var(--dsw-alias-bg-mask-2, rgba(20, 30, 45, 0.16));
  font-size: var(--dsh-content-font-size, 14px);
  line-height: 1.4;
  pointer-events: none;
}
.arf-toast-error { color: var(--dsw-alias-label-error, #d64545); }
.arf-command { flex: none; min-width: 0; }
.arf-command-row { display: flex; align-items: center; gap: 8px; min-width: 0; }
.arf-command-frame {
  display: flex;
  flex: 1 1 auto;
  align-items: center;
  gap: 8px;
  min-height: 34px;
  min-width: 0;
  box-sizing: border-box;
  overflow: hidden;
  padding: 4px 10px;
  border: 1px solid var(--dsw-alias-border-l1, #e5e7eb);
  border-radius: 8px;
  background: var(--dsw-alias-markdown-code-block, #f3f4f6);
}
.arf-command-label { flex: none; color: var(--dsw-alias-label-secondary, #4b5563); font-size: var(--arf-font-size-secondary); font-weight: 500; line-height: 1.5; }
.arf-command-heading { flex: 1 1 auto; min-width: 0; }
.arf-command-code {
  flex: 1 1 auto;
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--dsw-alias-label-primary, #1d2129);
  font-family: var(--dsw-alias-font-mono, ui-monospace, SFMono-Regular, Menlo, monospace);
  font-size: var(--arf-code-font-size);
  line-height: 1.6;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.arf-command-toggle { flex: none; }
.arf-command--expanded {
  display: flex;
  flex: 1 1 100px;
  flex-direction: column;
  gap: 6px;
  min-height: 0;
  max-height: 100px;
  overflow: hidden;
}
.arf-command--expanded .arf-command-row { flex: none; padding-left: 2px; }
.arf-command-full {
  display: block;
  flex: 0 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding: 8px 10px;
  border: 1px solid var(--dsw-alias-border-l1, #e5e7eb);
  border-radius: 8px;
  background: var(--dsw-alias-markdown-code-block, #f3f4f6);
}
.arf-command-code--expanded {
  display: block;
  flex: none;
  color: var(--dsw-alias-label-primary, #1d2129);
  overflow: visible;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  text-overflow: clip;
}
@media (max-width: 560px) {
  .arf-actions { flex-direction: column; }
  .arf-btn { width: 100%; }
}

`

export const STYLES = `${FONT_TOKENS}${LEGACY_STYLES}${REVIEW_STYLES}`

export function installStyles(): () => void {
  if (typeof document === 'undefined') return () => {}
  const existing = document.querySelector(`style[data-auto-review-feedback="${STYLE_MARKER}"]`)
  if (existing !== null) return () => {}
  const style = document.createElement('style')
  style.dataset['autoReviewFeedback'] = STYLE_MARKER
  style.textContent = STYLES
  document.head.appendChild(style)
  return () => { style.remove() }
}
