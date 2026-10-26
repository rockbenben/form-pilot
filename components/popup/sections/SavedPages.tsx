import React, { useCallback, useEffect, useState } from 'react';
import { StarIcon, EditIcon, TrashIcon, PlusIcon } from '@/lib/ui/icons';
import Dialog, { DialogActions } from '../Dialog';
import type { DraftSnapshot, PageMemoryEntry, CapturedField } from '@/lib/capture/types';
import type { FormEntry, FieldCandidate } from '@/lib/storage/form-store';
import type { FieldDomainPrefs } from '@/lib/storage/domain-prefs-store';
import { useI18n, arrow, type Locale } from '@/lib/i18n';
import { formatRelativeTime } from '@/lib/capture/time-format';
import { normalizeUrlForDraft } from '@/lib/capture/url-key';
import { MULTI_VALUE_SEPARATOR } from '@/lib/capture/element-value';

type SubTab = 'drafts' | 'memory' | 'form';

function truncate(s: string, n: number): string {
  return s.length > n ? `${s.slice(0, n)}…` : s;
}

function lastSeenDomain(url: string): string {
  if (!url || url === '(manual)') return url || '—';
  try {
    const host = new URL(url).hostname;
    return host.replace(/^www\./, '');
  } catch {
    return url;
  }
}

/** Render a form-pilot value for display — unpacks multi-select separator. */
function displayValue(v: string): string {
  if (!v) return '—';
  if (v.includes(MULTI_VALUE_SEPARATOR)) return v.split(MULTI_VALUE_SEPARATOR).join(' / ');
  return v;
}

function FieldTable({ rows, caption }: { rows: Array<{ label: string; value: string }>; caption?: string }) {
  if (rows.length === 0) {
    return <div className="text-ink2 text-xs py-2">—</div>;
  }
  return (
    <>
      {caption && <div className="text-xs text-ink2 mt-1 mb-1">{caption}</div>}
      <div className="bg-sunken border border-line rounded-lg p-2 space-y-1">
        {rows.map((r, i) => (
          <div key={i} className="flex gap-2 text-xs">
            <span className="text-ink2 shrink-0 w-32 truncate" title={r.label}>
              {r.label || '—'}
            </span>
            <span className="text-ink break-all" title={r.value}>
              {truncate(displayValue(r.value), 200)}
            </span>
          </div>
        ))}
      </div>
    </>
  );
}

function pickDefault(entry: FormEntry): FieldCandidate | null {
  if (entry.candidates.length === 0) return null;
  if (entry.pinnedId) {
    const pinned = entry.candidates.find((c) => c.id === entry.pinnedId);
    if (pinned) return pinned;
  }
  return [...entry.candidates].sort((a, b) => {
    if (b.hitCount !== a.hitCount) return b.hitCount - a.hitCount;
    if (b.updatedAt !== a.updatedAt) return b.updatedAt - a.updatedAt;
    return a.createdAt - b.createdAt;
  })[0];
}

export default function SavedPagesSection() {
  const { t, locale } = useI18n();
  const [tab, setTab] = useState<SubTab>('drafts');
  const [drafts, setDrafts] = useState<DraftSnapshot[]>([]);
  const [memory, setMemory] = useState<Record<string, PageMemoryEntry[]>>({});
  const [formEntries, setFormEntries] = useState<Record<string, FormEntry>>({});
  const [domainPrefs, setDomainPrefs] = useState<FieldDomainPrefs>({});
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [undo, setUndo] = useState<{ label: string; restore: () => Promise<void> } | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  /** The page the user is looking at, in the same form drafts are keyed by. */
  const [hereUrl, setHereUrl] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    chrome.tabs.query({ active: true, currentWindow: true })
      .then(([tab]) => {
        if (live && tab?.url) setHereUrl(normalizeUrlForDraft(tab.url));
      })
      .catch(() => { /* no tab to compare against; the row simply stays plain */ });
    return () => { live = false; };
  }, []);

  /**
   * The second door. Restoring used to live only on the badge the page shows
   * once, which closed itself — miss it and the draft was readable here and
   * nowhere puttable-back.
   */
  const restoreIntoTab = async (url: string) => {
    setNotice(null);
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab?.id == null) throw new Error('no tab');
      const res = await chrome.tabs.sendMessage(tab.id, { type: 'TRIGGER_RESTORE_DRAFT', url });
      setNotice(res?.msg ? String(res.msg) : t('popup.save.error'));
    } catch {
      setNotice(t('popup.fill.error'));
    }
    refresh();
  };

  const refresh = useCallback(async () => {
    const [d, m, f, dp] = await Promise.all([
      chrome.runtime.sendMessage({ type: 'LIST_DRAFTS' }),
      chrome.runtime.sendMessage({ type: 'LIST_PAGE_MEMORY' }),
      chrome.runtime.sendMessage({ type: 'LIST_FORM_ENTRIES' }),
      chrome.runtime.sendMessage({ type: 'LIST_DOMAIN_PREFS' }),
    ]);
    // Check the shape, not just `ok`. A reply that says ok but carries the
    // wrong `data` — a handler that returned early, a build where the store
    // changed shape — used to land straight in state, and the next render
    // threw on `drafts.map`. That took the section down; the surrounding
    // error boundary now contains it, but an empty list the user can act on
    // beats a page that will not open.
    const asArray = <X,>(v: unknown): X[] => (Array.isArray(v) ? (v as X[]) : []);
    const asRecord = <X,>(v: unknown): Record<string, X> =>
      v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, X>) : {};

    setDrafts(d?.ok ? asArray<DraftSnapshot>(d.data) : []);
    setMemory(m?.ok ? asRecord<PageMemoryEntry[]>(m.data) : {});
    setFormEntries(f?.ok ? asRecord<FormEntry>(f.data) : {});
    setDomainPrefs(dp?.ok ? (asRecord(dp.data) as FieldDomainPrefs) : {});
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  const toggleExpand = (key: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  };

  // Deleting one record stays recoverable from this screen; wiping every
  // cross-site answer is not, so only that one asks first.
  const deleteDraft = async (url: string) => {
    const snapshot = drafts.find((d) => d.url === url);
    await chrome.runtime.sendMessage({ type: 'DELETE_DRAFT', url });
    if (snapshot) {
      setUndo({
        label: snapshot.url,
        restore: async () => {
          await chrome.runtime.sendMessage({ type: 'SAVE_DRAFT', url: snapshot.url, fields: snapshot.fields });
        },
      });
    }
    refresh();
  };
  const deleteMemory = async (url: string) => {
    const entries = memory[url];
    await chrome.runtime.sendMessage({ type: 'DELETE_PAGE_MEMORY', url });
    if (entries?.length) {
      setUndo({
        label: url,
        restore: async () => {
          // PageMemoryEntry only carries signature/index/kind/value, so those
          // are exactly what the store can put back.
          await chrome.runtime.sendMessage({
            type: 'SAVE_PAGE_MEMORY',
            url,
            fields: entries.map((e) => ({ signature: e.signature, index: e.index, kind: e.kind, value: e.value })) as unknown as CapturedField[],
          });
        },
      });
    }
    refresh();
  };
  const clearAllFormEntries = async () => {
    await chrome.runtime.sendMessage({ type: 'CLEAR_FORM_ENTRIES' });
    setConfirmClear(false);
    refresh();
  };

  const now = Date.now();

  const draftRows = (fields: CapturedField[]) =>
    fields.map((f) => ({ label: f.label, value: f.displayValue || f.value }));

  const memoryRows = (entries: PageMemoryEntry[]) =>
    entries.map((e) => ({ label: e.signature, value: e.value }));

  const sortedFormEntries = Object.values(formEntries).sort((a, b) => {
    const ad = pickDefault(a), bd = pickDefault(b);
    if ((bd?.hitCount ?? 0) !== (ad?.hitCount ?? 0)) return (bd?.hitCount ?? 0) - (ad?.hitCount ?? 0);
    return (bd?.updatedAt ?? 0) - (ad?.updatedAt ?? 0);
  });

  return (
    <div className="text-sm">
      {undo && (
        <div className="mb-3 flex items-center justify-between gap-3 border border-line rounded-lg bg-fill px-3 py-2 text-xs text-ink">
          <span className="truncate">{t('array.deleted', { name: undo.label })}</span>
          <button
            type="button"
            onClick={async () => { await undo.restore(); setUndo(null); refresh(); }}
            className="fp-focus shrink-0 font-medium text-link hover:underline"
          >
            {t('dialog.undo')}
          </button>
        </div>
      )}

      {notice && (
        <div className="mb-3 rounded-lg border border-line bg-fill px-3 py-2 text-xs text-ink" role="status">
          {notice}
        </div>
      )}

      {(() => {
        const TABS: Array<{ id: SubTab; label: string; count: number }> = [
          { id: 'drafts', label: t('savedPages.drafts.title'), count: drafts.length },
          { id: 'memory', label: t('savedPages.memory.title'), count: Object.keys(memory).length },
          { id: 'form', label: t('savedPages.form.title'), count: sortedFormEntries.length },
        ];
        const step = (dir: number) => {
          const i = TABS.findIndex((x) => x.id === tab);
          const next = TABS[(i + dir + TABS.length) % TABS.length];
          setTab(next.id);
          document.getElementById('saved-tab-' + next.id)?.focus();
        };
        return (
          <div role="tablist" className="flex gap-2 mb-4 flex-wrap">
            {TABS.map((x) => (
              <button
                id={'saved-tab-' + x.id}
                key={x.id}
                role="tab"
                aria-selected={tab === x.id}
                tabIndex={tab === x.id ? 0 : -1}
                onClick={() => setTab(x.id)}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
                  if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
                }}
                className={'fp-focus px-3 py-1 rounded-full ' + (tab === x.id ? 'bg-tint text-link font-medium' : 'text-ink2 hover:bg-fill')}
              >
                {x.label} ({x.count})
              </button>
            ))}
          </div>
        );
      })()}

      {tab === 'drafts' && (
        <p className="mb-3 text-xs text-ink3">{t('savedPages.drafts.ttl')}</p>
      )}

      {tab === 'drafts' && (
        drafts.length === 0 ? (
          <div className="text-ink2">
            {t('savedPages.drafts.empty')}
            <p className="mt-1 text-xs text-ink3 max-w-md leading-relaxed">{t('savedPages.drafts.empty.hint')}</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="text-xs text-ink2">
              <tr>
                <th className="text-start p-1 whitespace-nowrap">{t('savedPages.column.url')}</th>
                <th className="text-start p-1 whitespace-nowrap">{t('savedPages.column.savedAt')}</th>
                <th className="text-start p-1 whitespace-nowrap">{t('savedPages.column.fields')}</th>
                <th className="text-start p-1 whitespace-nowrap">{t('savedPages.column.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {drafts.map((d) => {
                const key = `draft:${d.url}`;
                const isOpen = expanded.has(key);
                return (
                  <React.Fragment key={d.url}>
                    <tr className="border-t border-line">
                      <td className="p-1 truncate max-w-xs" title={d.url}>{d.url}</td>
                      <td className="p-1 whitespace-nowrap">{formatRelativeTime(d.savedAt, now, t)}</td>
                      <td className="p-1 whitespace-nowrap">{d.fields.length}</td>
                      <td className="p-1 space-x-2 whitespace-nowrap">
                        {/* Only the draft that belongs to the page behind this tab
                            can go back to it; the rest stay viewable and deletable. */}
                        {hereUrl === d.url && (
                          <button
                            onClick={() => restoreIntoTab(d.url)}
                            className="fp-focus rounded-full px-2 py-1 hover:bg-tint transition-colors font-medium text-link"
                          >
                            {t('savedPages.action.restore')}
                          </button>
                        )}
                        <button
                          onClick={() => toggleExpand(key)}
                          className="fp-focus rounded-full px-2 py-1 hover:bg-tint transition-colors text-link hover:text-link"
                        >
                          {t('savedPages.action.view')}
                        </button>
                        <button
                          onClick={() => deleteDraft(d.url)}
                          className="fp-focus rounded-full px-2 py-1 hover:bg-danger-bg transition-colors text-danger hover:text-danger"
                        >
                          {t('savedPages.action.delete')}
                        </button>
                      </td>
                    </tr>
                    {isOpen && (
                      <tr>
                        <td colSpan={4} className="p-1">
                          <FieldTable rows={draftRows(d.fields)} caption={t('savedPages.fields.title', { n: d.fields.length })} />
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
          </div>
        )
      )}

      {tab === 'memory' && (
        Object.keys(memory).length === 0 ? (
          <div className="text-ink2">
            {t('savedPages.memory.empty')}
            <p className="mt-1 text-xs text-ink3 max-w-md leading-relaxed">{t('savedPages.memory.empty.hint')}</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
          <table className="w-full">
            <thead className="text-xs text-ink2">
              <tr>
                <th className="text-start p-1 whitespace-nowrap">{t('savedPages.column.url')}</th>
                <th className="text-start p-1 whitespace-nowrap">{t('savedPages.column.fields')}</th>
                <th className="text-start p-1 whitespace-nowrap">{t('savedPages.column.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(memory).map(([url, entries]) => {
                const key = `memory:${url}`;
                const isOpen = expanded.has(key);
                return (
                  <React.Fragment key={url}>
                    <tr className="border-t border-line">
                      <td className="p-1 truncate max-w-xs" title={url}>{url}</td>
                      <td className="p-1 whitespace-nowrap">{entries.length}</td>
                      <td className="p-1 space-x-2 whitespace-nowrap">
                        <button
                          onClick={() => toggleExpand(key)}
                          className="fp-focus rounded-full px-2 py-1 hover:bg-tint transition-colors text-link hover:text-link"
                        >
                          {t('savedPages.action.view')}
                        </button>
                        <button
                          onClick={() => deleteMemory(url)}
                          className="fp-focus rounded-full px-2 py-1 hover:bg-danger-bg transition-colors text-danger hover:text-danger"
                        >
                          {t('savedPages.action.delete')}
                        </button>
                      </td>
                    </tr>
                    {isOpen && (
                      <tr>
                        <td colSpan={3} className="p-1">
                          <FieldTable rows={memoryRows(entries)} caption={t('savedPages.memory.fields.title', { n: entries.length })} />
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
          </div>
        )
      )}

      {tab === 'form' && (
        sortedFormEntries.length === 0 ? (
          <div className="text-ink2">
            {t('savedPages.form.empty')}
            <p className="mt-1 text-xs text-ink3 max-w-md leading-relaxed">{t('savedPages.form.empty.hint')}</p>
          </div>
        ) : (
          <>
            <div className="flex justify-end mb-2">
              <button
                onClick={() => setConfirmClear(true)}
                className="fp-focus text-xs px-3 py-1 text-danger hover:bg-danger-bg border border-danger-line rounded-full"
              >
                {t('savedPages.form.clearAll')}
              </button>
            </div>
            <div className="space-y-2">
              {sortedFormEntries.map((e) => {
                const key = `form:${e.signature}`;
                const isOpen = expanded.has(key);
                const def = pickDefault(e);
                const defText = def ? displayValue(def.displayValue ?? def.value) : '—';
                const domains = domainPrefs[e.signature] ?? {};
                return (
                  <div key={e.signature} className="border border-line rounded-lg">
                    <button
                      className="w-full text-start p-2 flex items-center justify-between hover:bg-fill"
                      onClick={() => toggleExpand(key)}
                    >
                      <div className="min-w-0">
                        <div className="font-medium truncate" title={e.label}>{e.label || '—'}</div>
                        <div className="text-xs text-ink2 truncate">
                          {t('candidate.dashboard.defaultLabel', { value: truncate(defText, 60) })}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 text-xs text-ink2 shrink-0">
                        <span>{t('candidate.dashboard.candidatesCount', { n: String(e.candidates.length) })}</span>
                        {e.pinnedId && <span title={t('candidate.picker.pin')} className="inline-flex"><StarIcon size={13} /></span>}
                      </div>
                    </button>
                    {isOpen && (
                      <FormEntryPanel
                        entry={e}
                        domains={domains}
                        onChanged={refresh}
                        now={now}
                        t={t}
                        locale={locale}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )
      )}

      {confirmClear && (
        <Dialog
          title={t('savedPages.clearAll.title')}
          width="w-96"
          body={<p>{t('savedPages.clearAll.body', { n: sortedFormEntries.length })}</p>}
          onClose={() => setConfirmClear(false)}
          footer={<DialogActions
            cancelLabel={t('dialog.cancel')}
            confirmLabel={t('savedPages.form.clearAll')}
            onCancel={() => setConfirmClear(false)}
            onConfirm={clearAllFormEntries}
          />}
        />
      )}
    </div>
  );
}

function FormEntryPanel({
  entry, domains, onChanged, now, t, locale,
}: {
  entry: FormEntry;
  domains: Record<string, string>;
  onChanged: () => void;
  now: number;
  // Must match the app's real `t`, which substitutes numbers too —
  // formatRelativeTime passes `{ n: 5 }`. Declaring it narrower here made
  // this component reject the very function it is always handed.
  t: (key: string, vars?: Record<string, string | number>) => string;
  /** Threaded alongside `t` so `arrow(locale)` can pick the right glyph. */
  locale: Locale;
}) {
  const [adding, setAdding] = React.useState(false);
  const [addValue, setAddValue] = React.useState('');
  const [addDisplayValue, setAddDisplayValue] = React.useState('');
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [editValue, setEditValue] = React.useState('');
  const [editDisplayValue, setEditDisplayValue] = React.useState('');
  const needsDisplay = entry.kind === 'radio' || entry.kind === 'select';

  const deleteCandidate = async (candidateId: string) => {
    await chrome.runtime.sendMessage({ type: 'DELETE_FORM_CANDIDATE', signature: entry.signature, candidateId });
    onChanged();
  };
  const togglePin = async (candidateId: string) => {
    const next = entry.pinnedId === candidateId ? null : candidateId;
    await chrome.runtime.sendMessage({ type: 'SET_FORM_PIN', signature: entry.signature, candidateId: next });
    onChanged();
  };
  const submitAdd = async () => {
    if (!addValue && !addDisplayValue) return;
    await chrome.runtime.sendMessage({
      type: 'ADD_FORM_CANDIDATE',
      signature: entry.signature,
      value: addValue,
      displayValue: needsDisplay ? addDisplayValue : undefined,
    });
    setAdding(false); setAddValue(''); setAddDisplayValue('');
    onChanged();
  };
  const beginEdit = (c: FieldCandidate) => {
    setEditingId(c.id);
    setEditValue(c.value);
    setEditDisplayValue(c.displayValue ?? '');
  };
  const submitEdit = async (candidateId: string) => {
    await chrome.runtime.sendMessage({
      type: 'UPDATE_FORM_CANDIDATE',
      signature: entry.signature,
      candidateId,
      value: editValue,
      displayValue: needsDisplay ? editDisplayValue : undefined,
    });
    setEditingId(null);
    onChanged();
  };
  const clearDomainOverride = async (domain: string) => {
    await chrome.runtime.sendMessage({ type: 'CLEAR_DOMAIN_PREF', signature: entry.signature, domain });
    onChanged();
  };

  return (
    <div className="border-t border-line p-2 space-y-3">
      <div className="space-y-1">
        {entry.candidates.map((c) => {
          const editing = editingId === c.id;
          return (
            <div key={c.id} className="flex items-start gap-2 text-xs py-1">
              <div className="flex-1 min-w-0">
                {editing ? (
                  <div className="space-y-1">
                    <input
                      className="fp-input w-full text-xs"
                      value={editValue} onChange={(ev) => setEditValue(ev.target.value)}
                      placeholder={t('candidate.dashboard.valuePlaceholder')}
                    />
                    {needsDisplay && (
                      <input
                        className="fp-input w-full text-xs"
                        value={editDisplayValue} onChange={(ev) => setEditDisplayValue(ev.target.value)}
                        placeholder={t('candidate.dashboard.displayValuePlaceholder')}
                      />
                    )}
                    <div className="flex gap-2">
                      <button className="text-link" onClick={() => submitEdit(c.id)}>
                        {t('candidate.dashboard.save')}
                      </button>
                      <button className="text-ink2" onClick={() => setEditingId(null)}>
                        {t('candidate.dashboard.cancel')}
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="text-ink break-all">
                      {c.displayValue ?? c.value}
                    </div>
                    <div className="text-ink2">
                      {t('candidate.picker.lastSeen', { domain: lastSeenDomain(c.lastUrl) })} ·{' '}
                      {t('candidate.picker.hitCountLabel', { n: String(c.hitCount) })} ·{' '}
                      {formatRelativeTime(c.updatedAt, now, t)}
                    </div>
                  </>
                )}
              </div>
              {!editing && (
                <div className="flex gap-0.5 shrink-0 text-ink2">
                  <button className="fp-focus w-7 h-7 inline-flex items-center justify-center rounded-full hover:bg-fill" title={t('candidate.dashboard.editValue')} onClick={() => beginEdit(c)}><EditIcon size={14} /></button>
                  <button
                    className="fp-focus w-7 h-7 inline-flex items-center justify-center rounded-full hover:bg-fill"
                    title={entry.pinnedId === c.id ? t('candidate.picker.unpin') : t('candidate.picker.pin')}
                    onClick={() => togglePin(c.id)}
                  >
                    <StarIcon size={14} filled={entry.pinnedId === c.id} />
                  </button>
                  <button
                    title={t('candidate.picker.delete')}
                    onClick={() => deleteCandidate(c.id)}
                    className="fp-focus w-7 h-7 inline-flex items-center justify-center rounded-full text-danger hover:bg-danger-bg"
                  ><TrashIcon size={14} /></button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {adding ? (
        <div className="space-y-1">
          <input
            className="fp-input w-full text-xs"
            value={addValue} onChange={(ev) => setAddValue(ev.target.value)}
            placeholder={t('candidate.dashboard.valuePlaceholder')}
          />
          {needsDisplay && (
            <input
              className="fp-input w-full text-xs"
              value={addDisplayValue} onChange={(ev) => setAddDisplayValue(ev.target.value)}
              placeholder={t('candidate.dashboard.displayValuePlaceholder')}
            />
          )}
          <div className="flex gap-2 text-xs">
            <button className="text-link" onClick={submitAdd}>{t('candidate.dashboard.save')}</button>
            <button className="text-ink2" onClick={() => { setAdding(false); setAddValue(''); setAddDisplayValue(''); }}>{t('candidate.dashboard.cancel')}</button>
          </div>
        </div>
      ) : (
        <button className="fp-focus text-xs text-link hover:text-link inline-flex items-center gap-1" onClick={() => setAdding(true)}>
          <PlusIcon size={13} />{t('candidate.dashboard.addCandidate')}
        </button>
      )}

      {Object.keys(domains).length > 0 && (
        <div className="pt-2 border-t border-line">
          <div className="text-xs text-ink2 mb-1">
            {t('candidate.dashboard.domainOverrides')}
          </div>
          <div className="space-y-1">
            {Object.entries(domains).map(([domain, candidateId]) => {
              const cand = entry.candidates.find((c) => c.id === candidateId);
              return (
                <div key={domain} className="flex items-center justify-between text-xs">
                  <span className="text-ink">
                    {domain} {arrow(locale)} {cand ? (cand.displayValue ?? cand.value) : `(${t('candidate.domainPref.missing')})`}
                  </span>
                  <button
                    className="fp-focus shrink-0 text-xs text-ink2 hover:text-danger transition-colors"
                    onClick={() => clearDomainOverride(domain)}
                  >{t('candidate.domainPref.clear')}</button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
