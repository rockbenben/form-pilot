import React, { useEffect, useRef } from 'react';
import { CloseIcon } from '@/lib/ui/icons';

/**
 * The one dialog shell.
 *
 * The profile-delete box already did this properly — `role=dialog`, a label,
 * focus landing on the first control, Escape closing it, focus handed back on
 * the way out. The import box and the clear-all confirmation did none of it:
 * focus stayed on the page behind and Escape did nothing. Rather than three
 * half-dialogs that each forget a different piece, they share this one.
 */
export default function Dialog({
  title, body, children, footer, onClose, dismissLabel, width = 'w-80',
}: {
  title: string;
  body?: React.ReactNode;
  /** Free-form content area (tabs, drop zones). Takes precedence over `body`. */
  children?: React.ReactNode;
  footer?: React.ReactNode;
  onClose: () => void;
  /** Shows a header ×; pass the localised 「关闭」. */
  dismissLabel?: string;
  width?: string;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useRef(`dialog-${Math.random().toString(36).slice(2, 8)}`).current;

  useEffect(() => {
    const panel = panelRef.current;
    const previous = document.activeElement as HTMLElement | null;
    panel?.querySelector<HTMLElement>('button')?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); onClose(); return; }
      if (e.key !== 'Tab' || !panel) return;
      const items = [...panel.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')];
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      previous?.focus?.();
    };
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`${width} max-w-full rounded-lg border border-line bg-sunken shadow-xl overflow-hidden`}
      >
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-line">
          <h2 id={titleId} className="text-sm font-semibold text-ink">{title}</h2>
          {dismissLabel ? (
            <button
              onClick={onClose}
              aria-label={dismissLabel}
              className="fp-focus w-7 h-7 -me-1 inline-flex items-center justify-center rounded-full text-ink2 hover:text-ink hover:bg-fill transition-colors"
            >
              <CloseIcon size={15} />
            </button>
          ) : null}
        </div>

        {children ?? (body ? <div className="px-4 py-3 space-y-2 text-xs leading-relaxed text-ink">{body}</div> : null)}

        {footer ? <div className="px-4 py-3 flex justify-end gap-2 border-t border-line">{footer}</div> : null}
      </div>
    </div>
  );
}

/** The two buttons every confirm/cancel dialog ends with, in Chrome's order. */
export function DialogActions({
  cancelLabel, confirmLabel, onConfirm, onCancel, confirmIsDanger = true, disabled,
}: {
  cancelLabel: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  confirmIsDanger?: boolean;
  disabled?: boolean;
}) {
  return (
    <>
      <button
        onClick={onCancel}
        className="fp-focus px-3 py-1.5 rounded-full text-xs text-ink hover:bg-fill transition-colors"
      >
        {cancelLabel}
      </button>
      <button
        onClick={onConfirm}
        disabled={disabled}
        className={`fp-focus px-3 py-1.5 rounded-full text-xs font-medium transition-colors disabled:opacity-50 ${
          confirmIsDanger
            ? 'bg-danger text-on-primary hover:bg-danger/90'
            : 'bg-primary text-on-primary hover:bg-primary-hover'
        }`}
      >
        {confirmLabel}
      </button>
    </>
  );
}
