import React, { useEffect, useRef } from 'react';
import { CloseIcon } from '@/lib/ui/icons';

export default function Dialog({
  title, body, children, footer, onClose, dismissLabel, width = 'w-80', dismissOnBackdrop = true,
}: {
  title: string;
  body?: React.ReactNode;
  /** Free-form content area (tabs, drop zones). Takes precedence over `body`. */
  children?: React.ReactNode;
  footer?: React.ReactNode;
  onClose: () => void;
  /** Shows a header close button; pass the localized close label. */
  dismissLabel?: string;
  dismissOnBackdrop?: boolean;
  width?: string;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const titleId = useRef(`dialog-${Math.random().toString(36).slice(2, 8)}`).current;

  useEffect(() => {
    const panel = panelRef.current;
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    panel?.querySelector<HTMLElement>('button')?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.isComposing) { e.preventDefault(); closeRef.current(); return; }
      if (e.key !== 'Tab' || !panel) return;
      const items = [...panel.querySelectorAll<HTMLElement>(
        'button:enabled, [href], input:enabled, select:enabled, textarea:enabled, summary, [tabindex]:not([tabindex="-1"])',
      )].filter((el) => el.getClientRects().length);
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      previous?.focus?.();
    };
  }, []);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-[2px] p-4"
      onMouseDown={(e) => { if (dismissOnBackdrop && e.target === e.currentTarget) onClose(); }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`${width} max-w-full max-h-[calc(100dvh-2rem)] flex flex-col rounded-xl border border-line bg-canvas shadow-2xl overflow-hidden`}
      >
        <div className="flex shrink-0 items-center justify-between gap-3 px-5 py-3.5 border-b border-line">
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

        {children ?? (body ? <div className="px-5 py-4 space-y-2 text-xs leading-relaxed text-ink">{body}</div> : null)}

        {footer ? <div className="px-5 py-3.5 flex shrink-0 justify-end gap-2 border-t border-line bg-sunken/60">{footer}</div> : null}
      </div>
    </div>
  );
}

/** Confirm/cancel dialog footer actions. */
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
        className="fp-focus px-3.5 py-1.5 rounded-full text-xs font-medium text-ink hover:bg-fill transition-colors"
      >
        {cancelLabel}
      </button>
      <button
        onClick={onConfirm}
        disabled={disabled}
        className={`fp-focus px-4 py-1.5 rounded-full text-xs font-medium transition-colors disabled:opacity-50 ${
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
