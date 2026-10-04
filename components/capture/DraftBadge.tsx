import React, { useState } from 'react';
import type { DraftSnapshot } from '@/lib/capture/types';
import { formatRelativeTime } from '@/lib/capture/time-format';
import { CloseIcon } from '@/lib/ui/icons';
import { restoredMessage } from '@/lib/ui/message-outcome';

interface DraftBadgeProps {
  snapshot: DraftSnapshot;
  t: (key: string, vars?: Record<string, string | number>) => string;
  onRestore: () => Promise<{ filled: number; total: number }>;
  onRestoreAndFill: () => Promise<{ filled: number; total: number }>;
  onIgnore: () => void;
  onDelete: () => void;
}

export default function DraftBadge({
  snapshot, t, onRestore, onRestoreAndFill, onIgnore, onDelete,
}: DraftBadgeProps) {
  const [hidden, setHidden] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  if (hidden) return null;

  const handle = async (fn: () => Promise<{ filled: number; total: number }>) => {
    const { filled, total } = await fn();
    setStatus(restoredMessage(t, filled, total));
    // This used to close the card after 2500ms. A timer was the only thing
    // standing between the user and the offer, because restoring is the one
    // action with no second door — the saved-pages list can show a draft, but
    // nothing in it puts values back on the page. The card now waits for a
    // decision, and closing it is one of the decisions.
  };

  const time = formatRelativeTime(snapshot.savedAt, Date.now(), t);

  return (
    <div
      className="fp-scope"
      /* A notice that takes neither focus nor the background is not a dialog,
         and announcing it as one handed the page's accessibility tree to a box
         with two buttons in it. */
      role="status"
      style={{
        position: 'fixed', top: 16, insetInlineEnd: 16, zIndex: 2147483647,
        maxWidth: 360, pointerEvents: 'auto',
      }}
    >
      <div className="fp-bubble" style={{ position: 'static' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <span className="fp-eyebrow">FormPilot</span>
          <button className="fp-icon-btn" style={{ width: 22, height: 22 }} onClick={() => { setHidden(true); onIgnore(); }} title={t('toolbar.close')}>
            <CloseIcon size={14} />
          </button>
        </div>
        <div style={{ margin: '2px 0 10px' }}>
          {status ?? t('capture.badge.detected', { n: snapshot.fields.length, time })}
        </div>
        {!status && (
          confirmDelete ? (
            /* Deleting a draft used to be one click from permanent, while
               DESIGN.md says a destructive action appears only in a confirm
               state. This is a readable state, not a glyph that reverts. */
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', gap: 8 }}>
              <span style={{ fontSize: 12, color: 'var(--fp-ink)' }}>{t('resume.delete.confirm')}</span>
              <button className="fp-btn fp-btn-danger" onClick={() => { setHidden(true); onDelete(); }}>
                {t('capture.badge.delete')}
              </button>
              <button className="fp-btn fp-btn-text" onClick={() => setConfirmDelete(false)}>
                {t('dialog.cancel')}
              </button>
            </div>
          ) : (
            /* Two rows: four labels in one flex row measured 477px of content
               inside a 332px card in German, and overflowed in 12 of 18
               languages. */
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 4 }}>
                <button className="fp-btn fp-btn-text" onClick={() => { setHidden(true); onIgnore(); }}>
                  {t('capture.badge.ignore')}
                </button>
                <button
                  className="fp-btn fp-btn-text"
                  style={{ color: 'var(--fp-danger)' }}
                  onClick={() => setConfirmDelete(true)}
                >
                  {t('capture.badge.delete')}
                </button>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 4 }}>
                <button className="fp-btn fp-btn-text" onClick={() => handle(onRestoreAndFill)}>
                  {t('capture.badge.restoreAndFill')}
                </button>
                <button className="fp-btn fp-btn-primary" onClick={() => handle(onRestore)}>
                  {t('capture.badge.restore')}
                </button>
              </div>
            </div>
          )
        )}
      </div>
    </div>
  );
}
