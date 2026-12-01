import React from 'react';
import type { FillResult } from '@/lib/engine/adapters/types';
import { STATUS_COLORS } from '@/lib/ui/field-status';
import { sectionForResumePath } from '@/lib/ui/resume-section';
import { STATUS_ICON, CloseIcon, LocateIcon } from '@/lib/ui/icons';

/** Rows per group before the list is truncated. */
const SHOWN = 6;

interface ResultBubbleProps {
  result: FillResult;
  onClose: () => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
  /** Opens the profile section that owns the first missing answer. */
  onOpenProfile?: (section: string) => void;
}

function locateField(element: Element) {
  if (typeof element.scrollIntoView === 'function') {
    element.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  const focusable = element as HTMLElement;
  if (typeof focusable.focus === 'function') {
    focusable.focus({ preventScroll: true });
  }
}

export default function ResultBubble({ result, onClose, t, onOpenProfile }: ResultBubbleProps) {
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
        <span style={{ color: 'var(--fp-ink-2)', fontWeight: 400 }}>{label}</span>
      </span>
    );
  };

  const Group = ({ status, items }: { status: 'uncertain' | 'empty'; items: FillResult['items'] }) => {
    if (!items.length) return null;
    const Icon = STATUS_ICON[status];
    const shown = items.slice(0, SHOWN);
    return (
      <div style={{ marginTop: 10 }}>
        <div className="fp-eyebrow" style={{ color: STATUS_COLORS[status], marginBottom: 4 }}>
          {status === 'uncertain' ? t('toolbar.uncertain') : t('toolbar.empty')}
        </div>
        {shown.map((item, i) => {
          const text = item.label || item.resumePath || t('toolbar.field.unknown');
          if (item.element) {
            return (
              <button
                key={i}
                type="button"
                className="fp-result-item"
                title={t('bubble.locate')}
                onClick={() => locateField(item.element!)}
              >
                <span style={{ display: 'inline-flex', color: STATUS_COLORS[status], flex: 'none' }}><Icon size={13} /></span>
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{text}</span>
                <span className="fp-result-locate" aria-hidden="true"><LocateIcon size={12} /></span>
              </button>
            );
          }
          return (
            <div key={i} className="fp-result-item">
              <span style={{ display: 'inline-flex', color: STATUS_COLORS[status], flex: 'none' }}><Icon size={13} /></span>
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{text}</span>
            </div>
          );
        })}
        {items.length > shown.length && (
          <div className="fp-faint" style={{ marginTop: 4, fontSize: 12 }}>
            {t('bubble.more', { n: items.length - shown.length })}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="fp-bubble" style={{ bottom: '100%', insetInlineStart: 0, marginBottom: 8, minWidth: 240, maxWidth: 320 }}>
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

      {(uncertain.length > 0 || missing.length > 0) && (
        <>
          <div className="fp-menu-sep" style={{ margin: '10px 0 8px' }} />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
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
