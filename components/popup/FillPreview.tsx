import React, { useState } from 'react';
import type { PreviewRow, FillEdit } from '@/lib/engine/fill-plan';
import { useI18n } from '@/lib/i18n';
import { CheckIcon, GlobeIcon, WarnIcon } from '@/lib/ui/icons';

interface Props {
  rows: PreviewRow[];
  host: string;
  busy: boolean;
  error?: string;
  onCancel: () => void;
  onRefresh: () => void;
  onApply: (edits: FillEdit[]) => void;
}

const checkbox = 'fp-focus size-4 shrink-0 accent-primary cursor-pointer disabled:cursor-default';

export default function FillPreview({ rows, host, busy, error, onCancel, onRefresh, onApply }: Props) {
  const { t } = useI18n();
  const [draft, setDraft] = useState(() => rows.map(({ id, value, selected, options }) => {
    const resolved = options && !options.some((opt) => opt.value === value) ? '' : value;
    return { id, value: resolved, selected: selected && !!resolved.trim() };
  }));
  const available = draft.filter((item) => item.value.trim()).length;
  const selected = draft.filter((item) => item.selected);
  const all = available > 0 && available === selected.length;
  const rescan = !!error || !rows.length;

  function update(index: number, value: string, checked: boolean) {
    setDraft((prev) => prev.map((item, i) => i === index
      ? { id: item.id, value, selected: checked && !!value.trim() }
      : item));
  }

  return (
    <main className="w-[400px] max-h-[500px] flex flex-col bg-canvas text-ink" aria-busy={busy}>
      <header className="shrink-0 border-b border-line">
        <div className="px-4 pt-3 pb-2.5">
          <div className="flex items-center justify-between gap-3">
            <h1 className="text-base font-semibold">{t('preview.title')}</h1>
            {host && (
              <span className="inline-flex items-center gap-1 min-w-0 max-w-1/2 text-xs text-ink2">
                <GlobeIcon size={14} />
                <bdi dir="ltr" className="truncate" title={host}>{host}</bdi>
              </span>
            )}
          </div>
          {rows.length > 0 && <p className="text-xs text-ink2 mt-1">{t('preview.hint')}</p>}
        </div>
        {rows.length > 0 && (
          <div className="flex items-center justify-between gap-2 px-4 bg-sunken">
            <label className="inline-flex items-center gap-2 py-2.5 text-xs font-medium cursor-pointer">
              <input
                type="checkbox"
                className={checkbox}
                disabled={busy || rescan || !available}
                checked={all}
                ref={(el) => { if (el) el.indeterminate = !!selected.length && !all; }}
                onChange={() => setDraft(draft.map((item) => ({ ...item, selected: !all && !!item.value.trim() })))}
              />
              {t('preview.all')}
            </label>
            <span className="text-xs text-ink2 tabular-nums" dir="ltr" aria-live="polite">
              <strong className="text-link">{selected.length}</strong> / {available}
            </span>
          </div>
        )}
      </header>

      <ul className="min-h-0 overflow-y-auto overscroll-contain divide-y divide-line">
        {rows.map((row, index) => {
          const { value, selected } = draft[index];
          const label = row.label || t('preview.field', { n: index + 1 });
          const options = row.kind === 'checkbox' ? [
            { value: 'true', label: t('preview.yes') },
            { value: 'false', label: t('preview.no') },
          ] : row.options;
          const current = row.kind === 'checkbox' && row.current
            ? t(row.current === 'true' ? 'preview.yes' : 'preview.no') : row.current;
          const manual = value !== row.value || !row.value;
          const saved = row.source === 'memory' || row.source === 'form';
          const control = {
            'aria-label': label,
            'aria-describedby': row.current ? `current-${row.id}` : undefined,
            className: 'fp-input min-w-0',
            autoComplete: 'off',
            disabled: busy || rescan,
            value,
            onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
              update(index, e.target.value, true),
          };
          return (
            <li key={row.id} className="px-4 py-2.5">
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label className="flex items-center gap-2 min-w-0 text-sm font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    className={checkbox}
                    checked={selected}
                    disabled={busy || rescan || !value.trim()}
                    onChange={(e) => update(index, value, e.target.checked)}
                  />
                  <bdi className="wrap-anywhere min-w-0">{label}</bdi>
                </label>
                {row.uncertain && !manual ? (
                  <span className="inline-flex gap-1 items-center shrink-0 text-xs text-warning">
                    <WarnIcon size={14} />{t('preview.check')}
                  </span>
                ) : (
                  <span className="text-xs text-ink2 shrink-0">
                    {t(manual ? 'preview.manual' : saved ? 'preview.saved' : 'preview.profile')}
                  </span>
                )}
              </div>
              <div className="ms-6">
                {options ? (
                  <select {...control}>
                    {!value && <option value="" disabled>—</option>}
                    {options.map((opt) => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
                  </select>
                ) : row.kind === 'textarea' || row.kind === 'contenteditable' || row.value.length > 80 ? (
                  <textarea {...control} dir="auto" rows={3} className="fp-input block resize-y" />
                ) : (
                  <input {...control} dir="auto" type="text" />
                )}
                {row.current && (
                  <p id={`current-${row.id}`} className="mt-1 text-xs text-ink2 truncate" title={current}>{t('preview.current', { value: current })}</p>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {!rows.length && !error && <p className="p-6 text-center text-sm text-ink2" role="status">{t('preview.empty')}</p>}
      <footer className="sticky bottom-0 bg-canvas shrink-0 border-t border-line px-4 py-3">
        {error && <p className="mb-2 text-xs text-danger" role="alert">{error}</p>}
        <div className="flex items-center gap-3">
          <button type="button" disabled={busy} className="fp-focus px-4 py-2.5 text-sm font-medium rounded-lg text-ink2 hover:bg-fill" onClick={onCancel}>
            {t('dialog.cancel')}
          </button>
          <button
            type="button"
            disabled={busy || (!rescan && !selected.length)}
            className="fp-focus flex-1 min-h-10 py-2 px-3 inline-flex items-center justify-center gap-1.5 text-sm font-semibold rounded-lg bg-primary hover:bg-primary-hover text-on-primary disabled:opacity-50"
            onClick={() => {
              if (rescan) onRefresh();
              else onApply(selected.map(({ id, value }) => ({ id, value })));
            }}
          >
            {rescan ? t('preview.refresh') : (
              <><CheckIcon />{busy ? t('popup.filling') : t('preview.apply', { n: selected.length })}</>
            )}
          </button>
        </div>
      </footer>
    </main>
  );
}
