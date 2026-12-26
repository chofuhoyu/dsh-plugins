/** Demo-parity review card styles, scoped to the surfaces this plugin renders. */
export const REVIEW_STYLES = `
.arf-review-surface {
  --arf-sans: "Segoe UI Variable Text", "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei UI", "Microsoft YaHei", "Noto Sans SC", sans-serif;
  --arf-mono: "Cascadia Code", "JetBrains Mono", "SFMono-Regular", Consolas, "Liberation Mono", monospace;
  --arf-radius-lg: 18px;
  --arf-radius-md: 12px;
  --arf-radius-sm: 9px;
  --arf-main-bg: #f8f4ea;
  --arf-line: rgba(23, 38, 31, 0.1);
  --arf-line-strong: rgba(23, 38, 31, 0.18);
  --arf-text: #17261f;
  --arf-text-2: #3f4f45;
  --arf-muted: #78847c;
  --arf-faint: #9aa29c;
  --arf-accent: #ad7820;
  --arf-accent-2: #c78c2a;
  --arf-accent-contrast: #fff;
  --arf-accent-soft: #fbf0d8;
  --arf-accent-border: rgba(173, 120, 32, 0.36);
  --arf-accent-text: #8a5d14;
  --arf-card-bg: #fffdf8;
  --arf-card-bg-2: #fdf8ec;
  --arf-card-border: rgba(173, 120, 32, 0.38);
  --arf-card-shadow: 0 24px 60px -38px rgba(91, 51, 20, 0.5);
  --arf-code-bg: #f6f1e6;
  --arf-code-border: rgba(23, 38, 31, 0.1);
  --arf-input-bg: #fff;
  --arf-input-border: rgba(23, 38, 31, 0.16);
  --arf-btn-bg: #fffdf8;
  --arf-btn-border: rgba(23, 38, 31, 0.16);
  --arf-allow-bg: #3d6eac;
  --arf-allow-text: #fff;
  --arf-danger: #b5473b;
  --arf-annotation-bg: #fbf5e8;
  --arf-annotation-border: rgba(173, 120, 32, 0.28);
  --arf-break-bg: #fbf0d8;
  --arf-break-border: rgba(173, 120, 32, 0.28);
  --arf-break-text: #8a5d14;
  --arf-popover-bg: #fffdf8;
  --arf-skeleton-base: #ece5d6;
  --arf-skeleton-shine: #f7f1e3;
  --arf-scrim: rgba(23, 38, 31, 0.26);
  --arf-tok-command: #a56116;
  --arf-tok-option: #2f5f94;
  --arf-tok-string: #3c7a50;
  --arf-tok-operator: #b5473b;
  --arf-tok-variable: #6b4fa0;
  --arf-tok-comment: #8a948c;
  --arf-tok-path: #2c7772;
  --arf-tok-plain: #17261f;
  color-scheme: light;
  box-sizing: border-box;
  color: var(--arf-text);
  font-family: var(--arf-sans);
  -webkit-font-smoothing: antialiased;
}
body[data-ds-dark-theme] .arf-review-surface {
  --arf-main-bg: #111318;
  --arf-line: rgba(255, 255, 255, 0.075);
  --arf-line-strong: rgba(255, 255, 255, 0.14);
  --arf-text: #eceef2;
  --arf-text-2: #b6bcc8;
  --arf-muted: #7d8491;
  --arf-faint: #5b616d;
  --arf-accent: #f0a132;
  --arf-accent-2: #ffbd5c;
  --arf-accent-contrast: #211400;
  --arf-accent-soft: rgba(240, 161, 50, 0.12);
  --arf-accent-border: rgba(240, 161, 50, 0.34);
  --arf-accent-text: #ffcf84;
  --arf-card-bg: #181a20;
  --arf-card-bg-2: #1d2027;
  --arf-card-border: rgba(240, 161, 50, 0.34);
  --arf-card-shadow: 0 28px 70px -32px rgba(0, 0, 0, 0.78);
  --arf-code-bg: #101217;
  --arf-code-border: rgba(255, 255, 255, 0.08);
  --arf-input-bg: #111318;
  --arf-input-border: rgba(255, 255, 255, 0.12);
  --arf-btn-bg: #22252d;
  --arf-btn-border: rgba(255, 255, 255, 0.14);
  --arf-allow-bg: #4b86c6;
  --arf-allow-text: #fff;
  --arf-danger: #e2776b;
  --arf-annotation-bg: #1f2229;
  --arf-annotation-border: rgba(240, 161, 50, 0.28);
  --arf-break-bg: rgba(240, 161, 50, 0.1);
  --arf-break-border: rgba(240, 161, 50, 0.28);
  --arf-break-text: #f2bd70;
  --arf-popover-bg: #1f2229;
  --arf-skeleton-base: #242730;
  --arf-skeleton-shine: #30343f;
  --arf-scrim: rgba(4, 6, 10, 0.54);
  --arf-tok-command: #f6b24a;
  --arf-tok-option: #9ec5ff;
  --arf-tok-string: #9ed9a8;
  --arf-tok-operator: #ff9b8f;
  --arf-tok-variable: #c9b6ff;
  --arf-tok-comment: #707786;
  --arf-tok-path: #8bd3d0;
  --arf-tok-plain: #e3e6ec;
  color-scheme: dark;
}
.arf-review-surface,
.arf-review-surface *,
.arf-review-surface *::before,
.arf-review-surface *::after { box-sizing: border-box; }

.arf-root.arf-review-surface {
  --arf-footprint-max: min(440px, 50dvh);
  max-height: var(--arf-footprint-max);
  padding: 10px calc(var(--dsh-composer-side-clearance, 16px) + 16px) 18px;
}
.arf-root.arf-review-surface.arf-root--expanded { max-height: none; padding: 0; }
.arf-root.arf-review-surface.arf-root--reading { max-height: calc(var(--arf-footprint-max) * 1.68); }
.arf-root.arf-review-surface.arf-root--reading .arf-card { max-height: calc(var(--arf-footprint-max) * 1.68 - 20px); }

.arf-review-surface .arf-card {
  width: 100%;
  max-width: 920px;
  max-height: calc(var(--arf-footprint-max) - 20px);
  min-height: 0;
  overflow: hidden;
  border: 1px solid var(--arf-card-border);
  border-radius: var(--arf-radius-lg);
  background: var(--arf-card-bg);
  color: var(--arf-text);
  box-shadow: var(--arf-card-shadow);
  font-family: var(--arf-sans);
  font-size: var(--arf-font-size);
  line-height: 1.55;
}
.arf-review-surface .arf-strip {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 8px;
  min-height: 42px;
  padding: 8px 12px 8px 15px;
  border-bottom: 1px solid var(--arf-card-border);
  background: var(--arf-accent-soft);
  color: var(--arf-accent-text);
  font-size: var(--arf-font-size-secondary);
  line-height: 1.45;
}
.arf-review-surface .arf-dot {
  width: 6px;
  height: 6px;
  margin: 0 2px;
  border-radius: 50%;
  background: currentColor;
  flex: none;
}
.arf-review-surface .arf-strip-sep { color: color-mix(in srgb, currentColor 42%, transparent); }
.arf-review-surface .arf-strip-title {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.arf-review-surface .arf-body--review {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 11px;
  min-height: 0;
  overflow-x: hidden;
  overflow-y: auto;
  padding: 13px 15px 14px;
  scrollbar-width: thin;
}
.arf-review-surface .arf-body--compact { min-height: 0; }
.arf-review-surface .arf-window-body {
  position: relative;
  gap: 16px;
  padding: 16px calc(18px + env(safe-area-inset-right, 0px)) 18px calc(18px + var(--arf-chrome-inset-left, 0px) + env(safe-area-inset-left, 0px));
}

.arf-review-surface .arf-compact-command {
  display: flex;
  flex: none;
  align-items: center;
  gap: 9px;
  min-width: 0;
  padding: 7px 8px 7px 11px;
  border: 1px solid var(--arf-code-border);
  border-radius: var(--arf-radius-md);
  background: var(--arf-code-bg);
}
.arf-review-surface .arf-compact-command-label {
  flex: none;
  color: var(--arf-muted);
  font-size: var(--arf-font-size-secondary);
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}
.arf-review-surface .arf-compact-command-code {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  padding: 1px 0;
  color: var(--arf-text-2);
  font-family: var(--arf-mono);
  font-size: var(--arf-code-font-size);
  line-height: 1.5;
  text-overflow: ellipsis;
  white-space: nowrap;
  mask-image: linear-gradient(90deg, #000 calc(100% - 30px), transparent 100%);
  -webkit-mask-image: linear-gradient(90deg, #000 calc(100% - 30px), transparent 100%);
}
.arf-review-surface .arf-inspect-btn {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-height: 32px;
  padding: 0 11px;
  border: 1px solid transparent;
  border-radius: 9px;
  background: var(--arf-accent);
  color: var(--arf-accent-contrast);
  font: inherit;
  font-size: calc(var(--arf-font-size) + 1px);
  font-weight: 700;
  line-height: 1;
  white-space: nowrap;
  text-decoration: none;
  cursor: pointer;
  transition: background 0.14s ease, border-color 0.14s ease, color 0.14s ease;
}
.arf-review-surface .arf-inspect-btn:hover { background: var(--arf-accent-2); color: var(--arf-accent-contrast); }
.arf-review-surface .arf-inspect-btn:focus-visible { outline: 2px solid var(--arf-accent); outline-offset: 2px; }
.arf-review-surface .arf-inspect-btn svg { flex: none; }
.arf-review-surface .arf-icon { width: 1em; height: 1em; flex: none; }

.arf-review-surface .arf-verdict {
  position: relative;
  display: flex;
  flex: 0 0 auto;
  flex-direction: column;
  min-width: 0;
  overflow: hidden;
  border: 1px solid var(--arf-line);
  border-radius: 12px;
  background: var(--arf-card-bg-2);
}
.arf-review-surface .arf-verdict-main { display: flex; min-width: 0; flex-direction: column; }
.arf-review-surface .arf-verdict-head {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 0;
  padding: 9px 11px 0;
}
.arf-review-surface .arf-verdict-label { color: var(--arf-text-2); font-size: var(--arf-font-size); font-weight: 600; }
.arf-review-surface .arf-verdict-actions { display: flex; align-items: center; gap: 8px; margin-left: auto; }
.arf-review-surface .arf-verdict-head .arf-status { font-size: var(--arf-font-size-secondary); }
.arf-review-surface .arf-verdict-toggle {
  appearance: none;
  padding: 0;
  border: 0;
  background: none;
  color: var(--arf-accent-text);
  font: inherit;
  font-size: var(--arf-font-size);
  cursor: pointer;
}
.arf-review-surface .arf-verdict-toggle:hover { color: var(--arf-text); }
.arf-review-surface .arf-verdict-reason { position: relative; padding: 7px 11px 10px; }
.arf-review-surface .arf-verdict--overflow .arf-verdict-reason { padding-bottom: 0; }
.arf-review-surface .arf-verdict-measure {
  position: absolute;
  top: 7px;
  right: 11px;
  left: 11px;
  visibility: hidden;
  pointer-events: none;
  color: var(--arf-text-2);
  font-size: var(--arf-font-size);
  line-height: 1.55;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.arf-review-surface .arf-verdict-text {
  display: block;
  max-height: calc(3 * 1.55em);
  overflow: hidden;
  color: var(--arf-text-2);
  font-size: var(--arf-font-size);
  line-height: 1.55;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.arf-review-surface .arf-verdict-text--collapsed { max-height: calc(3 * 1.55em); overflow: hidden; }
.arf-review-surface .arf-verdict-text--expanded {
  max-height: 34vh;
  overflow-y: auto;
  padding-right: 2px;
  scrollbar-width: thin;
}
.arf-review-surface .arf-verdict--overflow:not(.arf-verdict--expanded) .arf-verdict-text {
  max-height: calc(3 * 1.55em);
  mask-image: linear-gradient(to bottom, #000 calc(100% - 17px), transparent 100%);
  -webkit-mask-image: linear-gradient(to bottom, #000 calc(100% - 17px), transparent 100%);
}
.arf-review-surface .arf-verdict-foot { display: flex; padding: 4px 11px 9px; }
.arf-review-surface .arf-verdict--overflow:not(.arf-verdict--expanded) .arf-verdict-foot {
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  padding: 14px 11px 5px;
  background: linear-gradient(to top, var(--arf-card-bg-2) 55%, transparent);
  pointer-events: none;
}
.arf-review-surface .arf-verdict--overflow:not(.arf-verdict--expanded) .arf-verdict-more { pointer-events: auto; }
.arf-review-surface .arf-verdict-more {
  align-self: flex-start;
  padding: 0;
  border: 0;
  background: none;
  color: var(--arf-accent-text);
  font: inherit;
  font-size: var(--arf-font-size);
  font-weight: 600;
  cursor: pointer;
}
.arf-review-surface .arf-verdict-more:hover { color: var(--arf-text); }

.arf-review-surface .arf-rail { display: flex; flex-direction: column; gap: 9px; min-width: 0; min-height: 0; }
.arf-review-surface .arf-rail-head {
  display: flex;
  flex: none;
  align-items: center;
  gap: 7px;
  min-height: 24px;
  color: var(--arf-text-2);
  font-size: var(--arf-font-size);
  font-weight: 650;
}
.arf-review-surface .arf-rail-count {
  display: inline-grid;
  place-items: center;
  min-width: 20px;
  height: 20px;
  padding: 0 6px;
  border-radius: 999px;
  background: var(--arf-accent-soft);
  color: var(--arf-accent-text);
  font-size: var(--arf-font-size-secondary);
  font-weight: 700;
}
.arf-review-surface .arf-rail-hint {
  margin-left: auto;
  color: var(--arf-faint);
  font-size: var(--arf-font-size-secondary);
  font-weight: 500;
  white-space: nowrap;
}
.arf-review-surface .arf-rail-list {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 8px;
  min-height: 0;
  overflow-y: auto;
  padding: 1px 2px 3px 1px;
  scrollbar-width: thin;
}
.arf-review-surface .arf-rail-state {
  padding: 10px 11px;
  border: 1px solid var(--arf-annotation-border);
  border-radius: 12px;
  background: var(--arf-annotation-bg);
  color: var(--arf-text-2);
  font-size: var(--arf-font-size);
  line-height: 1.55;
}
.arf-review-surface .arf-rail-skeleton { display: flex; flex-direction: column; gap: 8px; }
.arf-review-surface .arf-skeleton-card {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 8px;
  overflow: hidden;
  padding: 11px;
  border: 1px solid var(--arf-line);
  border-radius: 12px;
  background: var(--arf-annotation-bg);
}
.arf-review-surface .arf-skeleton-pill {
  display: block;
  width: 84px;
  height: 18px;
  border-radius: 999px;
  background: linear-gradient(90deg, var(--arf-skeleton-base) 25%, var(--arf-skeleton-shine) 37%, var(--arf-skeleton-base) 63%);
  background-size: 400% 100%;
  animation: arf-shimmer 1.35s ease infinite;
}
.arf-review-surface .arf-skeleton-line {
  display: block;
  height: 9px;
  border-radius: 5px;
  background: linear-gradient(90deg, var(--arf-skeleton-base) 25%, var(--arf-skeleton-shine) 37%, var(--arf-skeleton-base) 63%);
  background-size: 400% 100%;
  animation: arf-shimmer 1.35s ease infinite;
}
.arf-review-surface .arf-skeleton-line--30 { width: 30%; }
.arf-review-surface .arf-skeleton-line--58 { width: 58%; }
.arf-review-surface .arf-skeleton-line--72 { width: 72%; }
.arf-review-surface .arf-skeleton-line--90 { width: 90%; }

.arf-review-surface .arf-note-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  width: 100%;
  min-width: 0;
  padding: 10px 11px 11px;
  border: 1px solid var(--arf-annotation-border);
  border-radius: 12px;
  background: var(--arf-annotation-bg);
  color: var(--arf-text);
  font: inherit;
  text-align: left;
  cursor: pointer;
  animation: arf-note-in 0.22s ease both;
  transition: border-color 0.14s ease, transform 0.14s ease, background 0.14s ease;
}
.arf-review-surface .arf-note-card:hover,
.arf-review-surface .arf-note-card--hovered,
.arf-review-surface .arf-note-card--pinned {
  border-color: var(--arf-accent);
  background: color-mix(in srgb, var(--arf-annotation-bg) 86%, var(--arf-accent) 8%);
  transform: translateY(-1px);
}
.arf-review-surface .arf-note-card:focus-visible { outline: 2px solid var(--arf-accent); outline-offset: 2px; }
.arf-review-surface .arf-note-top { display: flex; align-items: center; gap: 7px; min-width: 0; }
.arf-review-surface .arf-note-num {
  display: inline-grid;
  place-items: center;
  flex: none;
  min-width: 1.55em;
  height: 1.55em;
  padding: 0 0.25em;
  border-radius: 50%;
  background: var(--arf-accent);
  color: var(--arf-accent-contrast);
  font-size: var(--arf-font-size-secondary);
  font-weight: 800;
}
.arf-review-surface .arf-note-kind {
  min-width: 0;
  overflow: hidden;
  color: var(--arf-text);
  font-size: var(--arf-font-size);
  font-weight: 650;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.arf-review-surface .arf-note-loc {
  flex: none;
  margin-left: auto;
  color: var(--arf-faint);
  font-family: var(--arf-mono);
  font-size: var(--arf-font-size-secondary);
  font-weight: 500;
}
.arf-review-surface .arf-note-body { color: var(--arf-text-2); font-size: var(--arf-font-size); line-height: 1.55; overflow-wrap: anywhere; }
.arf-review-surface .arf-note-body code {
  padding: 1px 4px;
  border-radius: 4px;
  background: color-mix(in srgb, var(--arf-text) 8%, transparent);
  color: var(--arf-text);
  font: inherit;
  font-family: var(--arf-mono);
  font-weight: 500;
}
.arf-review-surface .arf-note-quote {
  padding: 6px 8px;
  overflow: hidden;
  border: 1px solid var(--arf-code-border);
  border-radius: 8px;
  background: var(--arf-code-bg);
  color: var(--arf-text-2);
  font-family: var(--arf-mono);
  font-size: var(--arf-code-font-size);
  line-height: 1.5;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.arf-review-surface .arf-inspector {
  position: relative;
  display: grid;
  flex: 1 1 auto;
  grid-template-columns: minmax(0, 1fr) 318px;
  gap: 14px;
  align-items: stretch;
  min-width: 0;
  min-height: 96px;
  overflow: visible;
}
.arf-review-surface .arf-inspector--single { grid-template-columns: minmax(0, 1fr); }
.arf-review-surface .arf-stage {
  position: relative;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  border: 1px solid var(--arf-code-border);
  border-radius: 14px;
  background: var(--arf-code-bg);
}
.arf-review-surface .arf-stage-bar {
  display: flex;
  flex: none;
  align-items: center;
  gap: 8px;
  min-height: 24px;
  padding: 9px 10px 0;
  border: 0;
  background: transparent;
}
.arf-review-surface .arf-panel-label { color: var(--arf-text-2); font-size: var(--arf-font-size); font-weight: 650; white-space: nowrap; }
.arf-review-surface .arf-stage-tools { display: flex; flex: none; align-items: center; gap: 3px; margin-left: auto; }
.arf-review-surface .arf-explain-toggle {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--arf-muted);
  font: inherit;
  font-size: var(--arf-font-size-secondary);
  white-space: nowrap;
  cursor: pointer;
  user-select: none;
}
.arf-review-surface .arf-switch {
  position: relative;
  flex: none;
  width: 28px;
  height: 16px;
  border: 1px solid var(--arf-line-strong);
  border-radius: 999px;
  background: var(--arf-btn-bg);
  transition: background 0.14s ease, border-color 0.14s ease;
}
.arf-review-surface .arf-switch i {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: var(--arf-muted);
  transition: transform 0.14s ease, background 0.14s ease;
}
.arf-review-surface .arf-explain-toggle[aria-checked="true"] .arf-switch { border-color: var(--arf-accent); background: var(--arf-accent); }
.arf-review-surface .arf-explain-toggle[aria-checked="true"] .arf-switch i { background: var(--arf-accent-contrast); transform: translateX(12px); }
.arf-review-surface .arf-toolbtn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 3px 7px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: var(--arf-muted);
  font: inherit;
  font-size: var(--arf-font-size-secondary);
  line-height: 1.4;
  white-space: nowrap;
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease;
}
.arf-review-surface .arf-toolbtn:hover:not(:disabled) { background: var(--arf-btn-bg); color: var(--arf-text); }
.arf-review-surface .arf-toolbtn[aria-pressed="true"] { background: var(--arf-accent-soft); color: var(--arf-accent-text); }
.arf-review-surface .arf-toolbtn:disabled { opacity: 0.32; cursor: not-allowed; }
.arf-review-surface .arf-toolbtn--icon { width: 26px; height: 26px; padding: 0; }

.arf-review-surface .arf-code-viewport {
  --arf-code-line-height: calc(var(--arf-code-font-size) * 1.78);
  position: relative;
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  overflow-x: hidden;
  overflow-y: auto;
  padding: 9px 0;
  color: var(--arf-tok-plain);
  font-family: var(--arf-mono);
  font-size: var(--arf-code-font-size);
  line-height: 1.78;
  scrollbar-width: thin;
}
.arf-review-surface .arf-code-lines { min-width: 0; padding: 0; }
.arf-review-surface .arf-code-line {
  display: grid;
  grid-template-rows: 1fr;
  min-width: 0;
  opacity: 1;
  transition: grid-template-rows 0.28s ease, opacity 0.2s ease;
}
.arf-review-surface .arf-code-line--collapsed { grid-template-rows: 0fr; opacity: 0; pointer-events: none; }
.arf-review-surface .arf-code-line-clip { min-height: 0; overflow: hidden; }
.arf-review-surface .arf-code-line-inner {
  display: grid;
  grid-template-columns: 42px minmax(0, 1fr);
  gap: 0 8px;
  align-items: start;
  min-width: 0;
  min-height: 0;
  padding: 2px 10px;
}
.arf-review-surface .arf-code-gutter {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  color: var(--arf-faint);
  font-family: var(--arf-sans);
  font-size: var(--arf-font-size-secondary);
  line-height: var(--arf-code-line-height);
  user-select: none;
}
.arf-review-surface .arf-code-gutter > span { height: var(--arf-code-line-height); line-height: var(--arf-code-line-height); }
.arf-review-surface .arf-ln { font-weight: 500; }
.arf-review-surface .arf-cont { opacity: 0.7; }
.arf-review-surface .arf-code-line--annotated .arf-ln { color: var(--arf-accent-text); font-weight: 700; }
.arf-review-surface .arf-code-rows { display: flex; flex-direction: column; min-width: 0; }
.arf-review-surface .arf-code-row {
  height: var(--arf-code-line-height);
  min-width: 0;
  overflow: visible;
  white-space: pre;
}
.arf-review-surface .arf-tok { white-space: pre; }
.arf-review-surface .arf-tok-cmd { color: var(--arf-tok-command); font-weight: 650; }
.arf-review-surface .arf-tok-opt { color: var(--arf-tok-option); }
.arf-review-surface .arf-tok-str { color: var(--arf-tok-string); }
.arf-review-surface .arf-tok-op { color: var(--arf-tok-operator); font-weight: 650; }
.arf-review-surface .arf-tok-var { color: var(--arf-tok-variable); }
.arf-review-surface .arf-tok-comment { color: var(--arf-tok-comment); font-style: italic; }
.arf-review-surface .arf-raw-code {
  margin: 0;
  padding: 0 12px 4px;
  color: var(--arf-tok-plain);
  font: inherit;
  line-height: 1.78;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
  word-break: break-all;
}
.arf-review-surface .arf-fold-row {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 3px 10px 3px 0;
  color: var(--arf-faint);
  font-size: var(--arf-font-size-secondary);
  user-select: none;
  animation: arf-fade-in 0.2s ease both;
}
.arf-review-surface .arf-fold-gutter { width: 42px; flex: none; }
.arf-review-surface .arf-fold-row i {
  height: 1px;
  flex: 1;
  background: repeating-linear-gradient(90deg, var(--arf-line) 0 4px, transparent 4px 8px);
}
.arf-review-surface .arf-hit {
  position: relative;
  isolation: isolate;
  margin: 0 -2px;
  padding: 0 2px;
  border-radius: 4px;
  background: transparent;
  color: inherit;
  cursor: pointer;
  box-decoration-break: clone;
  -webkit-box-decoration-break: clone;
  transition: color 0.18s ease;
}
.arf-review-surface .arf-hit::before {
  position: absolute;
  inset: 0 -2px;
  z-index: -1;
  border-radius: 4px;
  background: color-mix(in srgb, var(--arf-accent) 17%, transparent);
  box-shadow: inset 0 -1px 0 color-mix(in srgb, var(--arf-accent) 65%, transparent);
  content: "";
  transform-origin: left center;
  animation: arf-sweep-in 0.52s cubic-bezier(0.22, 1, 0.36, 1) backwards;
  animation-delay: calc(var(--arf-order, 0) * 70ms + 60ms);
  transition: background 0.18s ease, box-shadow 0.18s ease;
}
.arf-review-surface .arf-hit--hovered::before,
.arf-review-surface .arf-hit--pinned::before {
  background: color-mix(in srgb, var(--arf-accent) 31%, transparent);
  box-shadow: inset 0 -1px 0 var(--arf-accent), 0 0 0 1px color-mix(in srgb, var(--arf-accent) 38%, transparent);
}
.arf-review-surface .arf-pin {
  display: inline-grid;
  place-items: center;
  width: 1.35em;
  height: 1.35em;
  margin: 0 2px 0 1px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: var(--arf-accent);
  color: var(--arf-accent-contrast);
  font-family: var(--arf-sans);
  font-size: var(--arf-font-size-secondary);
  font-weight: 800;
  line-height: 1;
  vertical-align: 1px;
  cursor: pointer;
  box-shadow: 0 2px 6px color-mix(in srgb, var(--arf-accent) 35%, transparent);
  transition: transform 0.16s ease, box-shadow 0.16s ease, background 0.16s ease;
}
.arf-review-surface .arf-pin:hover,
.arf-review-surface .arf-pin[aria-pressed="true"] { transform: translateY(-1px) scale(1.06); }
.arf-review-surface .arf-pin:focus-visible { outline: 2px solid var(--arf-accent); outline-offset: 2px; }
.arf-review-surface .arf-opbtn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 18px;
  height: 18px;
  margin: 0 1px;
  padding: 0 4px;
  border: 1px solid var(--arf-break-border);
  border-radius: 5px;
  background: var(--arf-break-bg);
  color: var(--arf-break-text);
  font: inherit;
  font-size: 1em;
  font-weight: 700;
  line-height: 1;
  cursor: help;
  transition: border-color 0.14s ease, background 0.14s ease, color 0.14s ease;
}
.arf-review-surface .arf-opbtn:hover,
.arf-review-surface .arf-opbtn:focus-visible,
.arf-review-surface .arf-opbtn[aria-expanded="true"] {
  border-color: var(--arf-accent);
  background: color-mix(in srgb, var(--arf-break-bg) 40%, var(--arf-accent) 22%);
  color: var(--arf-text);
  outline: none;
}
.arf-optip {
  position: fixed;
  z-index: 2147483001;
  width: max-content;
  max-width: min(300px, calc(100vw - 16px));
  padding: 10px 12px;
  border: 1px solid var(--arf-card-border);
  border-radius: 12px;
  background: var(--arf-popover-bg);
  color: var(--arf-text-2);
  box-shadow: 0 16px 44px -22px rgba(0, 0, 0, 0.65);
  font-family: var(--arf-sans);
  font-size: var(--arf-font-size);
  line-height: 1.55;
  text-align: left;
  white-space: normal;
  pointer-events: none;
  transform: translateY(-100%);
}
.arf-optip--below { transform: none; }

.arf-review-surface .arf-note { display: flex; flex: none; flex-direction: column; gap: 7px; min-width: 0; }
.arf-card--compact > .arf-note { padding: 0 15px 14px; }
.arf-overlay .arf-note {
  padding: 11px 12px;
  border: 1px solid var(--arf-line);
  border-radius: 12px;
  background: color-mix(in srgb, var(--arf-card-bg-2) 72%, transparent);
}
.arf-review-surface .arf-note-head { display: flex; align-items: baseline; gap: 12px; min-height: 18px; }
.arf-review-surface .arf-note-head .arf-label { flex: 1 1 auto; min-width: 0; }
.arf-review-surface .arf-label { color: var(--arf-text-2); font-size: var(--arf-font-size); font-weight: 600; }
.arf-review-surface .arf-textarea {
  width: 100%;
  min-height: 64px;
  resize: vertical;
  border: 1px solid var(--arf-input-border);
  border-radius: var(--arf-radius-sm);
  padding: 8px 10px;
  background: var(--arf-input-bg);
  color: var(--arf-text);
  font: inherit;
  font-size: var(--arf-font-size);
  line-height: 1.5;
}
.arf-review-surface .arf-textarea::placeholder { color: var(--arf-faint); }
.arf-review-surface .arf-textarea:focus-visible { outline: 2px solid color-mix(in srgb, var(--arf-accent) 48%, transparent); outline-offset: 1px; }
.arf-review-surface .arf-textarea:disabled { opacity: 0.6; }
.arf-review-surface .arf-counter {
  flex: none;
  color: var(--arf-faint);
  font-size: var(--arf-font-size-secondary);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.arf-review-surface .arf-counter[data-over="true"] { color: var(--arf-danger); }
.arf-review-surface .arf-action-row {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 10px;
  padding: 11px 15px 12px;
  border-top: 1px solid var(--arf-line);
}
.arf-overlay .arf-action-row {
  padding: 11px calc(18px + env(safe-area-inset-right, 0px)) calc(12px + env(safe-area-inset-bottom, 0px)) calc(18px + var(--arf-chrome-inset-left, 0px) + env(safe-area-inset-left, 0px));
}
.arf-review-surface .arf-check {
  display: flex;
  flex: 1 1 auto;
  align-items: center;
  gap: 7px;
  min-width: 0;
  color: var(--arf-text-2);
  font-size: var(--arf-font-size);
  line-height: 1.4;
  cursor: pointer;
}
.arf-review-surface .arf-check input { width: 1.15em; height: 1.15em; margin: 0; accent-color: var(--arf-accent); }
.arf-review-surface .arf-actions { display: flex; flex: none; flex-direction: row; align-items: center; gap: 8px; margin-left: auto; }
.arf-review-surface .arf-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: auto;
  width: auto;
  min-height: 34px;
  padding: 0 13px;
  border: 1px solid var(--arf-btn-border);
  border-radius: 999px;
  background: var(--arf-btn-bg);
  color: var(--arf-text-2);
  box-shadow: none;
  font: inherit;
  font-size: calc(var(--arf-font-size) + 1px);
  font-weight: 600;
  line-height: 1;
  text-decoration: none;
  white-space: nowrap;
  cursor: pointer;
  transition: transform 0.14s ease, background 0.14s ease, border-color 0.14s ease, color 0.14s ease;
}
.arf-review-surface .arf-btn:hover:not(:disabled) { border-color: var(--arf-line-strong); color: var(--arf-text); }
.arf-review-surface .arf-btn:active:not(:disabled) { transform: translateY(1px); }
.arf-review-surface .arf-btn:disabled { opacity: 0.4; cursor: not-allowed; }
.arf-review-surface .arf-btn:focus-visible { outline: 2px solid var(--arf-accent); outline-offset: 2px; }
.arf-review-surface .arf-btn-primary { border-color: transparent; background: var(--arf-allow-bg); color: var(--arf-allow-text); }
.arf-review-surface .arf-btn-primary:hover:not(:disabled) { background: var(--arf-allow-bg); color: var(--arf-allow-text); filter: brightness(1.06); }
.arf-review-surface .arf-btn-reject { color: var(--arf-text-2); }
.arf-review-surface .arf-btn-reject:hover:not(:disabled) {
  border-color: var(--arf-line-strong);
  background: var(--arf-btn-bg);
  color: var(--arf-text);
}
.arf-review-surface .arf-btn-ghost { background: transparent; color: var(--arf-text-2); }
.arf-review-surface .arf-btn-danger { color: var(--arf-danger); }
.arf-review-surface .arf-shortcut {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  color: inherit;
  font-size: var(--arf-font-size-secondary);
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
  opacity: 0.62;
}
.arf-review-surface .arf-shortcut kbd { font: inherit; }
.arf-review-surface .arf-shortcut-separator { margin: 0 1px; }
.arf-review-surface .arf-btn-primary .arf-shortcut { color: inherit; opacity: 0.7; }
.arf-review-surface .arf-error {
  display: flex;
  flex: none;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  color: var(--arf-danger);
  font-size: var(--arf-font-size);
}
.arf-review-surface .arf-status { flex: none; color: var(--arf-muted); font-size: var(--arf-font-size-secondary); }
.arf-review-surface .arf-info {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1.45em;
  height: 1.45em;
  border: 1px solid currentColor;
  border-radius: 50%;
  color: var(--arf-muted);
  cursor: help;
  font-size: var(--arf-font-size-secondary);
  font-weight: 600;
  line-height: 1;
}
.arf-review-surface .arf-info:focus-visible { outline: 2px solid var(--arf-accent); outline-offset: 1px; }
.arf-review-surface .arf-toggle {
  appearance: none;
  padding: 0;
  border: 0;
  background: none;
  color: var(--arf-accent-text);
  font: inherit;
  font-size: var(--arf-font-size);
  cursor: pointer;
}
.arf-review-surface .arf-toggle:hover { color: var(--arf-text); text-decoration: none; }

.arf-overlay.arf-review-surface {
  position: fixed;
  inset: 0;
  z-index: 2147483000;
  display: flex;
}
.arf-review-surface .arf-overlay-backdrop { position: absolute; inset: 0; background: var(--arf-main-bg); }
.arf-review-surface .arf-overlay-card {
  position: absolute;
  inset: 0;
  z-index: 1;
  display: flex;
  min-width: 0;
  min-height: 0;
}
.arf-review-surface .arf-overlay-card .arf-card {
  display: flex;
  flex: 1;
  flex-direction: column;
  width: 100%;
  height: 100%;
  max-width: none;
  max-height: none;
  border: 0;
  border-radius: 0;
  background: var(--arf-card-bg);
  box-shadow: none;
}
.arf-review-surface .arf-window-header {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 14px;
  padding: calc(15px + var(--arf-chrome-inset-top, 0px) + env(safe-area-inset-top, 0px)) calc(18px + env(safe-area-inset-right, 0px)) 13px calc(18px + var(--arf-chrome-inset-left, 0px) + env(safe-area-inset-left, 0px));
  border-bottom: 1px solid var(--arf-card-border);
  background: var(--arf-accent-soft);
}
.arf-review-surface .arf-window-kicker {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--arf-accent-text);
  font-size: var(--arf-font-size-secondary);
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}
.arf-review-surface .arf-window-title {
  margin: 3px 0 0;
  color: var(--arf-text);
  font-family: var(--arf-sans);
  font-size: var(--arf-font-size-title);
  font-weight: 650;
  line-height: 1.3;
}
.arf-review-surface .arf-window-subtitle { margin: 2px 0 0; color: var(--arf-muted); font-size: var(--arf-font-size-secondary); }
.arf-review-surface .arf-window-actions { display: flex; align-items: center; gap: 8px; margin-left: auto; }
.arf-review-surface .arf-window-reopen {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-height: 32px;
  padding: 0 11px;
  border: 1px solid var(--arf-card-border);
  border-radius: 9px;
  background: color-mix(in srgb, var(--arf-card-bg) 78%, transparent);
  color: var(--arf-text-2);
  font: inherit;
  font-size: calc(var(--arf-font-size) + 1px);
  font-weight: 600;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
  transition: background 0.14s ease, border-color 0.14s ease, color 0.14s ease;
}
.arf-review-surface .arf-window-reopen:hover {
  border-color: var(--arf-line-strong);
  background: var(--arf-card-bg);
  color: var(--arf-text);
}
.arf-review-surface .arf-window-reopen:focus-visible { outline: 2px solid var(--arf-accent); outline-offset: 2px; }
.arf-review-surface .arf-window-reopen svg { flex: none; }
.arf-review-surface .arf-window-exit {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-height: 32px;
  padding: 0 12px;
  border: 1px solid transparent;
  border-radius: 9px;
  background: var(--arf-accent);
  color: var(--arf-accent-contrast);
  font: inherit;
  font-size: calc(var(--arf-font-size) + 1px);
  font-weight: 700;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
  transition: background 0.14s ease, color 0.14s ease;
}
.arf-review-surface .arf-window-exit:hover { background: var(--arf-accent-2); color: var(--arf-accent-contrast); }
.arf-review-surface .arf-window-exit:focus-visible { outline: 2px solid var(--arf-accent); outline-offset: 2px; }
.arf-review-surface .arf-window-exit svg { flex: none; }
.arf-review-surface .arf-window-loading {
  position: absolute;
  top: 0;
  right: 0;
  left: 0;
  z-index: 5;
  height: 2px;
  content: "";
  background: linear-gradient(90deg, transparent, var(--arf-accent), transparent);
  background-size: 42% 100%;
  background-repeat: no-repeat;
  opacity: 0.7;
  animation: arf-line-run 1.2s linear infinite;
  pointer-events: none;
}
.arf-overlay .arf-inspector {
  grid-template-columns: minmax(0, 1fr) 390px;
  grid-template-rows: minmax(0, 1fr);
  flex: 1 1 auto;
  min-height: 0;
  overflow: hidden;
}
.arf-overlay .arf-rail { min-height: 0; overflow: hidden; }
.arf-overlay .arf-rail-list { min-height: 0; overflow-y: auto; }

@keyframes arf-sweep-in { from { opacity: 0.1; transform: scaleX(0.2); } to { opacity: 1; transform: scaleX(1); } }
@keyframes arf-note-in { from { opacity: 0; transform: translateY(5px); } to { opacity: 1; transform: translateY(0); } }
@keyframes arf-shimmer { to { background-position: -400% 0; } }
@keyframes arf-fade-in { from { opacity: 0; } to { opacity: 1; } }
@keyframes arf-line-run { from { background-position: -42% 0; } to { background-position: 142% 0; } }
@keyframes arf-overlay-in { from { opacity: 0; } to { opacity: 1; } }
@keyframes arf-window-in { from { opacity: 0; transform: translateY(8px) scale(0.985); } to { opacity: 1; transform: translateY(0) scale(1); } }

@media (max-width: 720px) {
  .arf-root.arf-review-surface { padding: 8px 12px 12px; }
  .arf-root.arf-review-surface.arf-root--expanded { padding: 0; }
  .arf-review-surface .arf-card { border-radius: 17px; }
  .arf-review-surface .arf-strip { min-height: 38px; gap: 6px; padding: 7px 12px; }
  .arf-review-surface .arf-body--review { gap: 9px; padding: 11px 12px 12px; }
  .arf-review-surface .arf-window-body {
    gap: 12px;
    padding: 12px calc(14px + env(safe-area-inset-right, 0px)) 14px calc(14px + var(--arf-chrome-inset-left, 0px) + env(safe-area-inset-left, 0px));
  }
  .arf-review-surface .arf-compact-command { gap: 7px; padding: 5px 5px 5px 9px; }
  .arf-review-surface .arf-compact-command-label { display: none; }
  .arf-review-surface .arf-inspect-btn { min-height: 32px; padding: 0 9px; border-radius: 8px; }
  .arf-body--compact .arf-verdict { order: -1; }
  .arf-body--compact .arf-compact-command { order: 0; }
  .arf-card--compact > .arf-note { padding: 0 12px 8px; }
  .arf-review-surface .arf-verdict-head { padding: 7px 10px 0; }
  .arf-review-surface .arf-verdict-reason { padding: 6px 10px 10px; }
  .arf-review-surface .arf-verdict-foot { padding: 2px 10px 6px; }
  .arf-review-surface .arf-textarea { min-height: 44px; padding: 7px 9px; }
  .arf-review-surface .arf-action-row { flex-wrap: wrap; gap: 8px; padding: 9px 12px 10px; }
  .arf-overlay .arf-action-row {
    padding: 9px calc(12px + env(safe-area-inset-right, 0px)) calc(10px + env(safe-area-inset-bottom, 0px)) calc(12px + var(--arf-chrome-inset-left, 0px) + env(safe-area-inset-left, 0px));
  }
  .arf-review-surface .arf-check { flex-basis: 100%; }
  .arf-review-surface .arf-actions { width: 100%; gap: 7px; margin-left: 0; }
  .arf-review-surface .arf-btn { flex: 1 1 0; min-height: 38px; padding: 0 8px; }
  .arf-review-surface .arf-shortcut { display: none; }
  .arf-review-surface .arf-window-header { gap: 10px; padding-top: calc(11px + var(--arf-chrome-inset-top, 0px) + env(safe-area-inset-top, 0px)); }
  .arf-review-surface .arf-window-title { margin-top: 2px; }
  .arf-review-surface .arf-window-reopen { min-height: 30px; padding: 0 9px; }
  .arf-review-surface .arf-window-reopen span { display: none; }
  .arf-review-surface .arf-window-exit { min-height: 30px; padding: 0 10px; }
  .arf-overlay .arf-inspector {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto auto;
    flex: none;
    gap: 12px;
  }
  .arf-review-surface .arf-stage-bar { flex-wrap: wrap; row-gap: 4px; }
  .arf-review-surface .arf-code-viewport {
    --arf-code-line-height: calc(var(--arf-code-font-size) * 1.7);
    flex: none;
    line-height: 1.7;
  }
  .arf-review-surface .arf-code-line-inner { grid-template-columns: 26px minmax(0, 1fr); gap: 0 6px; padding: 2px 7px; }
  .arf-review-surface .arf-rail { gap: 8px; }
  .arf-review-surface .arf-rail-head { min-height: 22px; }
  .arf-review-surface .arf-note-card { gap: 5px; padding: 9px 10px; }
  .arf-review-surface .arf-note-quote { overflow-wrap: anywhere; white-space: normal; }
}

@media (prefers-reduced-motion: reduce) {
  .arf-review-surface *,
  .arf-review-surface *::before,
  .arf-review-surface *::after {
    animation-duration: 0.001ms !important;
    animation-delay: 0s !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.001ms !important;
    scroll-behavior: auto !important;
  }
}
`
