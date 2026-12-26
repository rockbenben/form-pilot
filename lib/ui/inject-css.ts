/**
 * The stylesheet for every surface injected into a host page (toolbar, menus,
 * bubbles, picker, badge, toast). One file so the Editorial Stationery / Crisp
 * Cobalt language — tokens, radii, focus rings, dark scheme — is defined once.
 *
 * Mounted as a `<style>` inside the shadow root (see the mount files under
 * components/); `prefers-color-scheme` inside a shadow tree follows the
 * browser theme.
 */
export const INJECT_CSS = `
.fp-scope {
  --fp-surface: #ffffff;
  --fp-sunken: #f6f7f9;
  --fp-fill: #eef1f5;
  --fp-fill-hover: #e4e8ef;
  --fp-line: #e2e6ed;
  --fp-ink: #111827;
  --fp-ink-2: #4b5563;
  --fp-ink-3: #6b7280;
  --fp-primary: #2563eb;
  --fp-primary-hover: #1d4ed8;
  --fp-on-primary: #ffffff;
  --fp-link: #1d4ed8;
  --fp-tint: #eff6ff;
  --fp-success: #15803d;
  --fp-warning: #b45309;
  --fp-warn-bg: #fffbeb;
  --fp-danger: #dc2626;
  --fp-danger-bg: #fef2f2;
  --fp-shadow: 0 0 0 1px rgba(15,23,42,.08), 0 4px 14px rgba(15,23,42,.12), 0 1px 3px rgba(15,23,42,.06);
  --fp-filled: #15803d;
  --fp-uncertain: #b45309;
  --fp-empty: #2563eb;
  --fp-unrecognized: #dc2626;
  font-family: "Segoe UI Variable Text", "Segoe UI", system-ui, -apple-system, Roboto,
    "Microsoft YaHei UI", "PingFang SC", sans-serif;
  font-size: 13px;
  line-height: 1.4;
  color: var(--fp-ink);
}
@media (prefers-color-scheme: dark) {
  .fp-scope {
    --fp-surface: #222630;
    --fp-sunken: #111318;
    --fp-fill: #252a35;
    --fp-fill-hover: #2e3442;
    --fp-line: #333a49;
    --fp-ink: #f1f5f9;
    --fp-ink-2: #9ca3af;
    --fp-ink-3: #8b93a1;
    --fp-primary: #60a5fa;
    --fp-primary-hover: #93c5fd;
    --fp-on-primary: #0b1220;
    --fp-link: #60a5fa;
    --fp-tint: rgba(96, 165, 250, .15);
    --fp-success: #4ade80;
    --fp-warning: #fbbf24;
    --fp-warn-bg: rgba(251, 191, 36, .14);
    --fp-danger: #f87171;
    --fp-danger-bg: rgba(248, 113, 113, .14);
    --fp-shadow: 0 0 0 1px rgba(255,255,255,.10), 0 6px 20px rgba(0,0,0,.45), 0 2px 6px rgba(0,0,0,.30);
    --fp-filled: #4ade80;
    --fp-uncertain: #fbbf24;
    --fp-empty: #60a5fa;
    --fp-unrecognized: #f87171;
  }
}
.fp-scope button {
  font: inherit;
  color: inherit;
  border: none;
  background: none;
  padding: 0;
  cursor: pointer;
}
.fp-scope button:focus-visible,
.fp-scope a:focus-visible,
.fp-scope input:focus-visible {
  outline: 2px solid var(--fp-primary);
  outline-offset: 1px;
}
.fp-scope button:disabled:not(.fp-btn-primary):not(.fp-chip) {
  color: var(--fp-ink-3);
}
.fp-scope .fp-btn-primary:disabled,
.fp-scope .fp-chip:disabled {
  cursor: default;
}
.fp-scope .fp-chip:disabled {
  opacity: .7;
}

.fp-scope .fp-toolbar {
  display: flex;
  align-items: center;
  gap: 4px;
  background: var(--fp-surface);
  border-radius: 999px;
  box-shadow: var(--fp-shadow);
  padding: 4px 5px;
  user-select: none;
  cursor: grab;
}
.fp-scope .fp-toolbar .fp-btn {
  min-width: 0;
}
.fp-scope .fp-toolbar .fp-btn span {
  overflow: hidden;
  text-overflow: ellipsis;
}
.fp-scope .fp-toolbar .fp-icon-btn { flex: none; }
.fp-scope .fp-toolbar[data-dragging="true"] { cursor: grabbing; }
.fp-scope .fp-divider {
  width: 1px;
  height: 16px;
  background: var(--fp-line);
  margin-inline: 2px;
  flex: none;
}

.fp-scope .fp-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 28px;
  border-radius: 999px;
  padding: 0 12px;
  font-size: 13px;
  font-weight: 500;
  white-space: nowrap;
  transition: background-color .12s ease, color .12s ease;
}
.fp-scope .fp-btn-primary { background: var(--fp-primary); color: var(--fp-on-primary); }
.fp-scope .fp-btn-primary:hover:not(:disabled) { background: var(--fp-primary-hover); }
.fp-scope .fp-btn-success { background: var(--fp-fill); color: var(--fp-filled); font-weight: 600; font-variant-numeric: tabular-nums; }
.fp-scope .fp-btn-success:hover:not(:disabled) { background: var(--fp-fill-hover); }
.fp-scope .fp-btn-warn { background: var(--fp-warn-bg); color: var(--fp-warning); font-weight: 600; font-variant-numeric: tabular-nums; }
.fp-scope .fp-btn-warn:hover:not(:disabled) { background: var(--fp-fill-hover); }
.fp-scope .fp-btn-tint { background: var(--fp-tint); color: var(--fp-link); }
.fp-scope .fp-btn-tint:hover:not(:disabled) { background: var(--fp-fill-hover); }
.fp-scope .fp-btn-text { color: var(--fp-link); }
.fp-scope .fp-btn-text:hover:not(:disabled) { background: var(--fp-tint); }
.fp-scope .fp-btn-danger { color: var(--fp-danger); }
.fp-scope .fp-btn-danger:hover:not(:disabled) { background: var(--fp-danger-bg); }

.fp-scope .fp-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  border-radius: 999px;
  padding: 0 10px;
  background: var(--fp-fill);
  color: var(--fp-ink);
  font-size: 12px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.fp-scope .fp-chip-clickable:hover { background: var(--fp-fill-hover); }

.fp-scope .fp-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  color: var(--fp-ink-2);
  transition: background-color .12s ease, color .12s ease;
}
.fp-scope .fp-icon-btn:hover { background: var(--fp-fill); color: var(--fp-ink); }

.fp-scope .fp-menu {
  position: absolute;
  z-index: 2147483600;
  background: var(--fp-surface);
  border-radius: 12px;
  box-shadow: var(--fp-shadow);
  padding: 6px;
  min-width: 224px;
}
.fp-scope .fp-menu-item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-height: 32px;
  padding: 7px 10px;
  border-radius: 8px;
  text-align: start;
  font-size: 13px;
  color: var(--fp-ink);
  transition: background-color .12s ease;
}
.fp-scope .fp-menu-item:hover:not(:disabled) { background: var(--fp-fill-hover); }
.fp-scope .fp-menu-item-body {
  display: flex;
  flex-direction: column;
  min-width: 0;
  gap: 1px;
}
.fp-scope .fp-menu-item-title {
  font-size: 13px;
  font-weight: 500;
  line-height: 1.3;
}
.fp-scope .fp-menu-item-desc {
  font-size: 11px;
  color: var(--fp-ink-2);
  line-height: 1.35;
}
.fp-scope .fp-menu-sep { border-top: 1px solid var(--fp-line); margin: 4px 0; }

.fp-scope .fp-bubble {
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  width: min(300px, 100vw - 16px);
  max-height: min(380px, 100vh - 64px);
  overflow-wrap: anywhere;
  position: absolute;
  z-index: 2147483600;
  background: var(--fp-surface);
  border-radius: 12px;
  box-shadow: var(--fp-shadow);
  padding: 12px;
  color: var(--fp-ink);
}
.fp-scope .fp-bubble .fp-btn {
  min-height: 28px;
  height: auto;
  padding: 4px 10px;
  white-space: normal;
  border-radius: 12px;
}
.fp-scope .fp-bubble:focus-visible {
  outline: 2px solid var(--fp-primary);
  outline-offset: 2px;
}
.fp-scope .fp-result-list {
  min-height: 0;
  max-height: 252px;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
  margin-top: 8px;
  scroll-padding-top: 30px;
}
.fp-scope .fp-result-heading {
  position: sticky;
  top: 0;
  z-index: 1;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 8px;
  border-radius: 6px;
  background: var(--fp-sunken);
  font-size: 12px;
  line-height: 18px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.fp-scope .fp-result-list:focus-visible,
.fp-scope button.fp-result-item:focus-visible {
  outline: 2px solid var(--fp-primary);
  outline-offset: -2px;
}
.fp-scope .fp-bubble-title { font-size: 13px; font-weight: 600; }
.fp-scope .fp-result-item {
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  padding: 5px 8px;
  line-height: 18px;
  border-radius: 6px;
  font-size: 12px;
  text-align: start;
  color: var(--fp-ink-2);
  transition: background-color .12s ease, color .12s ease;
}
.fp-scope button.fp-result-item:hover {
  background: var(--fp-tint);
  color: var(--fp-link);
}
.fp-scope .fp-result-locate {
  margin-inline-start: auto;
  display: inline-flex;
  opacity: .55;
  flex: none;
}
.fp-scope button.fp-result-item:hover .fp-result-locate {
  opacity: 1;
}

.fp-scope .fp-toast {
  position: absolute;
  z-index: 2147483600;
  background: var(--fp-surface);
  border-radius: 12px;
  box-shadow: var(--fp-shadow);
  padding: 9px 12px;
  font-size: 12px;
  color: var(--fp-ink);
  max-width: 300px;
}
.fp-scope .fp-toast-row { display: flex; align-items: center; gap: 8px; }

.fp-scope .fp-picker-panel {
  position: absolute;
  z-index: 2147483600;
  width: 288px;
  background: var(--fp-surface);
  border-radius: 12px;
  box-shadow: var(--fp-shadow);
  padding: 6px 0;
  text-align: start;
}
.fp-scope .fp-picker-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 12px;
  min-height: 32px;
}
.fp-scope .fp-picker-row:hover { background: var(--fp-fill-hover); }
.fp-scope .fp-picker-main { flex: 1; min-width: 0; display: block; text-align: start; }
.fp-scope .fp-picker-value {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: var(--fp-ink);
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.fp-scope .fp-picker-sub { font-size: 12px; color: var(--fp-ink-2); padding-inline-start: 16px; }
.fp-scope .fp-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  border: 1.5px solid var(--fp-ink-3);
  flex: none;
}
.fp-scope .fp-dot-on { border: none; background: var(--fp-primary); }
.fp-scope .fp-picker-actions { display: flex; gap: 2px; opacity: 0; transition: opacity .12s ease; }
.fp-scope .fp-picker-row:hover .fp-picker-actions,
.fp-scope .fp-picker-row:focus-within .fp-picker-actions { opacity: 1; }
.fp-scope .fp-menu-compact { min-width: 172px; }
.fp-scope .fp-mini-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  color: var(--fp-ink-2);
}
.fp-scope .fp-mini-btn:hover { background: var(--fp-fill); color: var(--fp-ink); }
.fp-scope .fp-mini-warn:hover { background: var(--fp-danger-bg); color: var(--fp-danger); }
.fp-scope .fp-mini-star { color: var(--fp-warning); }
.fp-scope .fp-link-btn { color: var(--fp-link); font-size: 12px; font-weight: 500; }
.fp-scope .fp-link-btn:hover { text-decoration: underline; }
.fp-scope .fp-arrow { vertical-align: -2px; }
:host([dir="rtl"]) .fp-scope .fp-arrow, [dir="rtl"] .fp-scope .fp-arrow { transform: scaleX(-1); }
`;

/** Append the shared stylesheet to a shadow root (idempotent per root). */
export function ensureInjectStyles(root: ShadowRoot | HTMLElement) {
  if (root.querySelector('style[data-formpilot-ui]')) return;
  const style = document.createElement('style');
  style.setAttribute('data-formpilot-ui', '');
  style.textContent = INJECT_CSS;
  root.appendChild(style);
}
