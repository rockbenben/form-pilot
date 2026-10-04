import React, { useEffect } from 'react';
import { CheckIcon, WarnIcon, CloseIcon, BoltIcon } from '@/lib/ui/icons';

interface ToolbarToastProps {
  message: string;
  variant?: 'info' | 'success' | 'warn' | 'error';
  /** Shown on failures that the user can act on again from here. */
  actionLabel?: string;
  onAction?: () => void;
  onDismiss: () => void;
  /** ms before auto-dismissing; default 4000 */
  timeoutMs?: number;
}

const VARIANT_ICON = {
  info: BoltIcon,
  success: CheckIcon,
  warn: WarnIcon,
  error: CloseIcon,
};
const VARIANT_COLOR = {
  info: 'var(--fp-link)',
  success: 'var(--fp-filled)',
  warn: 'var(--fp-uncertain)',
  error: 'var(--fp-unrecognized)',
};

export default function ToolbarToast({
  message, variant = 'info', actionLabel, onAction, onDismiss, timeoutMs = 4000,
}: ToolbarToastProps) {
  useEffect(() => {
    // A failure is the one toast that carries a next step — clean up storage,
    // retry — so it does not close itself on a timer. Measured: the longest of
    // these sentences takes 4.9s to read in Japanese, past the 4s the timer
    // allowed, and the retry button vanished with it.
    if (variant === 'error') return;
    const id = setTimeout(onDismiss, timeoutMs);
    return () => clearTimeout(id);
  }, [variant, onDismiss, timeoutMs]);

  const Icon = VARIANT_ICON[variant];

  return (
    <div className="fp-toast" role="status" style={{ bottom: '100%', insetInlineStart: 0, marginBottom: 8 }}>
      <div className="fp-toast-row">
        <span style={{ color: VARIANT_COLOR[variant], display: 'inline-flex' }}><Icon size={15} /></span>
        <span>{message}</span>
        {actionLabel ? (
          <button className="fp-btn fp-btn-text" style={{ height: 22, padding: '0 8px' }} onClick={onAction ?? onDismiss}>
            {actionLabel}
          </button>
        ) : null}
      </div>
    </div>
  );
}
