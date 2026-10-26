import React from 'react';
import type { FillResult } from '@/lib/engine/adapters/types';
import { STATUS_COLORS } from '@/lib/ui/field-status';
import { sectionForResumePath } from '@/lib/ui/resume-section';
import { STATUS_ICON, CloseIcon } from '@/lib/ui/icons';

/** Rows per group before the list is truncated — and now says so. */
const SHOWN = 6;

interface ResultBubbleProps {
  result: FillResult;
  onClose: () => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
  /** Opens the profile section that owns the first missing answer. */
  onOpenProfile?: (section: string) => void;
}

export default function ResultBubble({ result, onClose, t, onOpenProfile }: ResultBubbleProps) {
  // Only fields FormPilot actually recognized are worth listing. An
  // `unrecognized` row is a page input that was never ours to fill — listing
  // those buried the actionable rows under noise.
  const uncertain = result.items.filter((i) => i.status === 'uncertain');
  const missing = result.items.filter((i) => i.status === 'empty');

  const Stat = ({ status, n }: { status: 'filled' | 'uncertain' | 'empty'; n: number }) => {
    const Icon = STATUS_ICON[status];
    const label = status === 'filled'
      ? t('toolbar.filled')
      : status === 'uncertain' ? t('toolbar.uncertain') : t('toolbar.empty');
    return (
      <span className="fp-stat" style={{ color: STATUS_COLORS[status] }}>
        <Icon size={14} />
        {n}
        {/* The number alone meant the label only existed in a tooltip, which
            touch and screen readers never reach. */}
        <span style={{ color: 'var(--fp-ink-2)', fontWeight: 400 }}>{label}</span>
      </span>
    );
  };

  // Two groups with their own heading, instead of one mixed list under a
  // sentence that could describe any of the three numbers above it.
  const Group = ({ status, items }: { status: 'uncertain' | 'empty'; items: FillResult['items'] }) => {
    if (!items.length) return null;
    const Icon = STATUS_ICON[status];
    const shown = items.slice(0, SHOWN);
    return (
      <div style={{ marginTop: 10 }}>
        <div className="fp-eyebrow" style={{ color: STATUS_COLORS[status] }}>
          {status === 'uncertain' ? t('toolbar.uncertain') : t('toolbar.empty')}
        </div>
        {shown.map((item, i) => (
          <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 3, fontSize: 12 }}>
            <span className="fp-muted" style={{ display: 'inline-flex' }}><Icon size={13} /></span>
            <span className="fp-muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {item.label || item.resumePath || t('toolbar.field.unknown')}
            </span>
          </div>
        ))}
        {items.length > shown.length && (
          <div className="fp-faint" style={{ marginTop: 3, fontSize: 12 }}>
            {t('bubble.more', { n: items.length - shown.length })}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="fp-bubble" style={{ bottom: '100%', insetInlineStart: 0, marginBottom: 8, minWidth: 220, maxWidth: 300 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
        <span className="fp-bubble-title">{t('toolbar.result')}</span>
        <button className="fp-icon-btn" style={{ width: 22, height: 22 }} onClick={onClose} title={t('import.close')}>
          <CloseIcon size={14} />
        </button>
      </div>

      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
        <Stat status="filled" n={result.filled} />
        <Stat status="uncertain" n={result.uncertain} />
        <Stat status="empty" n={result.empty} />
      </div>

      <Group status="uncertain" items={uncertain} />
      <Group status="empty" items={missing} />

      {result.unrecognized > 0 && (
        <div className="fp-faint" style={{ fontSize: 12, marginTop: 8 }}>
          {t('toolbar.unrecognized.note', { n: result.unrecognized })}
        </div>
      )}

      {/* A report with no next step left the reader to find the profile from a
          card floating on someone else's page. */}
      {(uncertain.length > 0 || missing.length > 0) && (
        <>
          <div className="fp-menu-sep" style={{ margin: '10px 0 6px' }} />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 4 }}>
            <button className="fp-btn fp-btn-text" onClick={onClose}>{t('dialog.dismiss')}</button>
            {missing.length > 0 && onOpenProfile && (
              <button className="fp-btn fp-btn-primary" onClick={() => onOpenProfile(sectionForResumePath(missing[0]?.resumePath ?? ''))}>
                {t('bubble.fix', { n: result.empty })}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
