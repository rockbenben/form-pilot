import React, { useState } from 'react';
import type { DraftSnapshot } from '@/lib/capture/types';
import { formatRelativeTime } from '@/lib/capture/time-format';
import { BoltIcon, CloseIcon } from '@/lib/ui/icons';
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
  };

  const time = formatRelativeTime(snapshot.savedAt, Date.now(), t);

  return (
    <div
      className="fp-scope"
      role="status"
      style={{
        position: 'fixed', top: 16, insetInlineEnd: 16, zIndex: 2147483647,
        maxWidth: 360, pointerEvents: 'auto',
      }}
    >
      <div className="fp-bubble" style={{ position: 'static' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 600, color: 'var(--fp-ink)' }}>
            <span
              aria-hidden="true"
              style={{
                width: 18, height: 18, borderRadius: 5,
                background: 'var(--fp-primary)', color: 'var(--fp-on-primary)',
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
              }}
            >
              <BoltIcon size={11} />
            </span>
            FormPilot
          </span>
          <button className="fp-icon-btn" style={{ width: 22, height: 22 }} onClick={() => { setHidden(true); onIgnore(); }} title={t('toolbar.close')}>
            <CloseIcon size={14} />
          </button>
        </div>
        <div style={{ margin: '8px 0 12px', fontSize: 13, lineHeight: 1.45 }}>
          {status ?? t('capture.badge.detected', { n: snapshot.fields.length, time })}
        </div>
        {!status && (
          confirmDelete ? (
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
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 6 }}>
                <button className="fp-btn fp-btn-tint" onClick={() => handle(onRestoreAndFill)}>
                  {t('capture.badge.restoreAndFill')}
                </button>
                <button className="fp-btn fp-btn-primary" onClick={() => handle(onRestore)}>
                  {t('capture.badge.restore')}
                </button>
              </div>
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
            </div>
          )
        )}
      </div>
    </div>
  );
}
