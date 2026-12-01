import React, { useCallback, useEffect, useState } from 'react';
import {
  ChevronDownIcon,
  EditIcon,
  GlobeIcon,
  PlusIcon,
  SearchIcon,
  StarIcon,
  TrashIcon,
} from '@/lib/ui/icons';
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
    <div>
      {caption && <div className="text-xs font-medium text-ink2 mb-2">{caption}</div>}
      <div className="bg-sunken border border-line rounded-lg divide-y divide-line">
        {rows.map((r, i) => (
          <div key={i} className="flex gap-3 px-3 py-2 text-xs">
            <span className="text-ink2 shrink-0 w-36 truncate font-medium" title={r.label}>
              {r.label || '—'}
            </span>
            <span className="text-ink break-all" title={r.value}>
              {truncate(displayValue(r.value), 200)}
            </span>
          </div>
        ))}
      </div>
    </div>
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
  const [query, setQuery] = useState('');
  const [drafts, setDrafts] = useState<DraftSnapshot[]>([]);
  const [memory, setMemory] = useState<Record<string, PageMemoryEntry[]>>({});
  const [formEntries, setFormEntries] = useState<Record<string, FormEntry>>({});
  const [domainPrefs, setDomainPrefs] = useState<FieldDomainPrefs>({});
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [undo, setUndo] = useState<{ label: string; restore: () => Promise<void> } | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [hereUrl, setHereUrl] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    chrome.tabs.query({ active: true, currentWindow: true })
      .then(([tab]) => {
        if (live && tab?.url) setHereUrl(normalizeUrlForDraft(tab.url));
      })
      .catch(() => { /* no tab to compare against */ });
    return () => { live = false; };
  }, []);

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
  const q = query.trim().toLowerCase();

  const draftRows = (fields: CapturedField[]) =>
    fields.map((f) => ({ label: f.label, value: f.displayValue || f.value }));

  const memoryRows = (entries: PageMemoryEntry[]) =>
    entries.map((e) => ({ label: e.signature, value: e.value }));

  const sortedFormEntries = Object.values(formEntries).sort((a, b) => {
    const ad = pickDefault(a), bd = pickDefault(b);
    if ((bd?.hitCount ?? 0) !== (ad?.hitCount ?? 0)) return (bd?.hitCount ?? 0) - (ad?.hitCount ?? 0);
    return (bd?.updatedAt ?? 0) - (ad?.updatedAt ?? 0);
  });

  const filteredDrafts = q
    ? drafts.filter((d) =>
        d.url.toLowerCase().includes(q) ||
        d.fields.some((f) => f.label.toLowerCase().includes(q) || (f.displayValue || f.value).toLowerCase().includes(q)),
      )
    : drafts;

  const memoryEntries = Object.entries(memory);
  const filteredMemory = q
    ? memoryEntries.filter(([url, entries]) =>
        url.toLowerCase().includes(q) ||
        entries.some((e) => e.signature.toLowerCase().includes(q) || e.value.toLowerCase().includes(q)),
      )
    : memoryEntries;

  const filteredFormEntries = q
    ? sortedFormEntries.filter((e) =>
        e.label.toLowerCase().includes(q) ||
        e.candidates.some((c) => (c.displayValue ?? c.value).toLowerCase().includes(q)),
      )
    : sortedFormEntries;

  const activeTotalCount =
    tab === 'drafts' ? drafts.length
      : tab === 'memory' ? memoryEntries.length
        : sortedFormEntries.length;

  return (
    <div className="text-sm">
      {undo && (
        <div className="mb-4 flex items-center justify-between gap-3 border border-line rounded-xl bg-canvas px-4 py-2.5 text-xs text-ink shadow-xs">
          <span className="truncate">{t('array.deleted', { name: undo.label })}</span>
          <button
            type="button"
            onClick={async () => { await undo.restore(); setUndo(null); refresh(); }}
            className="fp-focus shrink-0 font-semibold text-link hover:underline"
          >
            {t('dialog.undo')}
          </button>
        </div>
      )}

      {notice && (
        <div className="mb-4 rounded-xl border border-line bg-canvas px-4 py-2.5 text-xs text-ink" role="status">
          {notice}
        </div>
      )}

      {/* Segmented sub-tabs */}
      {(() => {
        const TABS: Array<{ id: SubTab; label: string; count: number }> = [
          { id: 'drafts', label: t('savedPages.drafts.title'), count: drafts.length },
          { id: 'memory', label: t('savedPages.memory.title'), count: memoryEntries.length },
          { id: 'form', label: t('savedPages.form.title'), count: sortedFormEntries.length },
        ];
        const step = (dir: number) => {
          const i = TABS.findIndex((x) => x.id === tab);
          const next = TABS[(i + dir + TABS.length) % TABS.length];
          setTab(next.id);
          document.getElementById('saved-tab-' + next.id)?.focus();
        };
        return (
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div role="tablist" className="inline-flex rounded-xl bg-fill p-1 gap-1 flex-wrap">
              {TABS.map((x) => {
                const active = tab === x.id;
                return (
                  <button
                    id={'saved-tab-' + x.id}
                    key={x.id}
                    role="tab"
                    aria-selected={active}
                    tabIndex={active ? 0 : -1}
                    onClick={() => setTab(x.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
                      if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
                    }}
                    className={`fp-focus px-3.5 py-1.5 rounded-lg text-xs transition-all inline-flex items-center gap-1.5 ${
                      active ? 'bg-canvas text-ink font-semibold shadow-xs' : 'text-ink2 hover:text-ink'
                    }`}
                  >
                    <span>{x.label}</span>
                    <span className={`px-1.5 py-0.5 rounded-full text-[11px] tabular-nums ${
                      active ? 'bg-tint text-link' : 'bg-canvas/70 text-ink3'
                    }`}>
                      {x.count}
                    </span>
                  </button>
                );
              })}
            </div>

            {tab === 'form' && sortedFormEntries.length > 0 && (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="fp-focus text-xs font-medium px-3 py-1.5 text-danger hover:bg-danger-bg border border-danger-line rounded-full transition-colors"
              >
                {t('savedPages.form.clearAll')}
              </button>
            )}
          </div>
        );
      })()}

      {activeTotalCount > 0 && (
        <div className="relative mb-4">
          <span className="pointer-events-none absolute inset-y-0 start-3 flex items-center text-ink3">
            <SearchIcon size={15} />
          </span>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('savedPages.search.placeholder')}
            className="fp-input ps-9 bg-canvas"
          />
        </div>
      )}

      {tab === 'drafts' && (
        <p className="mb-3 text-xs text-ink3">{t('savedPages.drafts.ttl')}</p>
      )}

      {tab === 'drafts' && (
        drafts.length === 0 ? (
          <div className="fp-card p-6 text-center">
            <div className="text-sm font-medium text-ink">{t('savedPages.drafts.empty')}</div>
            <p className="mt-1.5 text-xs text-ink2 max-w-md mx-auto leading-relaxed">{t('savedPages.drafts.empty.hint')}</p>
          </div>
        ) : filteredDrafts.length === 0 ? (
          <div className="fp-card p-6 text-center text-xs text-ink2">{t('savedPages.search.empty')}</div>
        ) : (
          <div className="space-y-2.5">
            {filteredDrafts.map((d) => {
              const key = `draft:${d.url}`;
              const isOpen = expanded.has(key);
              const domain = lastSeenDomain(d.url);
              return (
                <div key={d.url} className="fp-card overflow-hidden">
                  <div className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-ink3 shrink-0"><GlobeIcon size={14} /></span>
                        <span className="text-sm font-semibold text-ink truncate" title={d.url}>{domain}</span>
                        <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-fill text-ink2 tabular-nums shrink-0">
                          {d.fields.length} {t('savedPages.column.fields')}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center gap-2 text-xs text-ink2">
                        <span className="truncate" title={d.url}>{d.url}</span>
                        <span className="shrink-0 text-ink3">· {formatRelativeTime(d.savedAt, now, t)}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {hereUrl === d.url && (
                        <button
                          type="button"
                          onClick={() => restoreIntoTab(d.url)}
                          className="fp-focus rounded-full px-3 py-1 text-xs font-semibold bg-primary text-on-primary hover:bg-primary-hover transition-colors"
                        >
                          {t('savedPages.action.restore')}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => toggleExpand(key)}
                        className="fp-focus rounded-full px-3 py-1 text-xs font-medium bg-sunken hover:bg-fill text-link transition-colors"
                      >
                        {t('savedPages.action.view')}
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteDraft(d.url)}
                        className="fp-focus rounded-full px-3 py-1 text-xs font-medium hover:bg-danger-bg text-danger transition-colors"
                      >
                        {t('savedPages.action.delete')}
                      </button>
                    </div>
                  </div>

                  {isOpen && (
                    <div className="px-4 pb-4 pt-3 border-t border-line">
                      <FieldTable rows={draftRows(d.fields)} caption={t('savedPages.fields.title', { n: d.fields.length })} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )
      )}

      {tab === 'memory' && (
        memoryEntries.length === 0 ? (
          <div className="fp-card p-6 text-center">
            <div className="text-sm font-medium text-ink">{t('savedPages.memory.empty')}</div>
            <p className="mt-1.5 text-xs text-ink2 max-w-md mx-auto leading-relaxed">{t('savedPages.memory.empty.hint')}</p>
          </div>
        ) : filteredMemory.length === 0 ? (
          <div className="fp-card p-6 text-center text-xs text-ink2">{t('savedPages.search.empty')}</div>
        ) : (
          <div className="space-y-2.5">
            {filteredMemory.map(([url, entries]) => {
              const key = `memory:${url}`;
              const isOpen = expanded.has(key);
              const domain = lastSeenDomain(url);
              return (
                <div key={url} className="fp-card overflow-hidden">
                  <div className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-ink3 shrink-0"><GlobeIcon size={14} /></span>
                        <span className="text-sm font-semibold text-ink truncate" title={url}>{domain}</span>
                        <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-fill text-ink2 tabular-nums shrink-0">
                          {entries.length} {t('savedPages.column.fields')}
                        </span>
                      </div>
                      <div className="mt-1 text-xs text-ink2 truncate" title={url}>{url}</div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => toggleExpand(key)}
                        className="fp-focus rounded-full px-3 py-1 text-xs font-medium bg-sunken hover:bg-fill text-link transition-colors"
                      >
                        {t('savedPages.action.view')}
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteMemory(url)}
                        className="fp-focus rounded-full px-3 py-1 text-xs font-medium hover:bg-danger-bg text-danger transition-colors"
                      >
                        {t('savedPages.action.delete')}
                      </button>
                    </div>
                  </div>

                  {isOpen && (
                    <div className="px-4 pb-4 pt-3 border-t border-line">
                      <FieldTable rows={memoryRows(entries)} caption={t('savedPages.memory.fields.title', { n: entries.length })} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )
      )}

      {tab === 'form' && (
        sortedFormEntries.length === 0 ? (
          <div className="fp-card p-6 text-center">
            <div className="text-sm font-medium text-ink">{t('savedPages.form.empty')}</div>
            <p className="mt-1.5 text-xs text-ink2 max-w-md mx-auto leading-relaxed">{t('savedPages.form.empty.hint')}</p>
          </div>
        ) : filteredFormEntries.length === 0 ? (
          <div className="fp-card p-6 text-center text-xs text-ink2">{t('savedPages.search.empty')}</div>
        ) : (
          <div className="space-y-2.5">
            {filteredFormEntries.map((e) => {
              const key = `form:${e.signature}`;
              const isOpen = expanded.has(key);
              const def = pickDefault(e);
              const defText = def ? displayValue(def.displayValue ?? def.value) : '—';
              const domains = domainPrefs[e.signature] ?? {};
              return (
                <div key={e.signature} className="fp-card overflow-hidden">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    className="fp-focus w-full text-start px-4 py-3 flex items-center justify-between gap-3 hover:bg-sunken/70 transition-colors"
                    onClick={() => toggleExpand(key)}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold text-sm text-ink truncate" title={e.label}>{e.label || '—'}</div>
                      <div className="text-xs text-ink2 truncate mt-0.5">
                        {t('candidate.dashboard.defaultLabel', { value: truncate(defText, 60) })}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 text-xs text-ink2 shrink-0">
                      <span className="px-2 py-0.5 rounded-full bg-fill text-[11px] font-medium tabular-nums">
                        {t('candidate.dashboard.candidatesCount', { n: String(e.candidates.length) })}
                      </span>
                      {e.pinnedId && (
                        <span title={t('candidate.picker.pin')} className="inline-flex text-warning">
                          <StarIcon size={13} />
                        </span>
                      )}
                      <ChevronDownIcon
                        size={16}
                        style={{
                          color: 'var(--fp-ink2)',
                          transform: isOpen ? 'rotate(180deg)' : undefined,
                          transition: 'transform .15s ease',
                        }}
                      />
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
  t: (key: string, vars?: Record<string, string | number>) => string;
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
    <div className="border-t border-line px-4 py-3 space-y-3 bg-sunken/40">
      <div className="space-y-1.5">
        {entry.candidates.map((c) => {
          const editing = editingId === c.id;
          return (
            <div key={c.id} className="flex items-start gap-2 text-xs py-1.5 px-2.5 rounded-lg bg-canvas border border-line">
              <div className="flex-1 min-w-0">
                {editing ? (
                  <div className="space-y-1.5">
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
                      <button type="button" className="fp-focus px-2.5 py-1 rounded-full bg-primary text-on-primary font-medium" onClick={() => submitEdit(c.id)}>
                        {t('candidate.dashboard.save')}
                      </button>
                      <button type="button" className="fp-focus px-2.5 py-1 rounded-full text-ink2 hover:bg-fill" onClick={() => setEditingId(null)}>
                        {t('candidate.dashboard.cancel')}
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="text-ink font-medium break-all">
                      {c.displayValue ?? c.value}
                    </div>
                    <div className="text-ink2 mt-0.5">
                      {t('candidate.picker.lastSeen', { domain: lastSeenDomain(c.lastUrl) })} ·{' '}
                      {t('candidate.picker.hitCountLabel', { n: String(c.hitCount) })} ·{' '}
                      {formatRelativeTime(c.updatedAt, now, t)}
                    </div>
                  </>
                )}
              </div>
              {!editing && (
                <div className="flex gap-0.5 shrink-0 text-ink2">
                  <button type="button" className="fp-focus w-7 h-7 inline-flex items-center justify-center rounded-full hover:bg-fill" title={t('candidate.dashboard.editValue')} onClick={() => beginEdit(c)}><EditIcon size={14} /></button>
                  <button
                    type="button"
                    className={`fp-focus w-7 h-7 inline-flex items-center justify-center rounded-full hover:bg-fill ${entry.pinnedId === c.id ? 'text-warning' : ''}`}
                    title={entry.pinnedId === c.id ? t('candidate.picker.unpin') : t('candidate.picker.pin')}
                    onClick={() => togglePin(c.id)}
                  >
                    <StarIcon size={14} filled={entry.pinnedId === c.id} />
                  </button>
                  <button
                    type="button"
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
        <div className="space-y-1.5 bg-canvas border border-line rounded-lg p-2.5">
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
            <button type="button" className="fp-focus px-2.5 py-1 rounded-full bg-primary text-on-primary font-medium" onClick={submitAdd}>{t('candidate.dashboard.save')}</button>
            <button type="button" className="fp-focus px-2.5 py-1 rounded-full text-ink2 hover:bg-fill" onClick={() => { setAdding(false); setAddValue(''); setAddDisplayValue(''); }}>{t('candidate.dashboard.cancel')}</button>
          </div>
        </div>
      ) : (
        <button type="button" className="fp-focus text-xs font-medium text-link hover:underline inline-flex items-center gap-1" onClick={() => setAdding(true)}>
          <PlusIcon size={13} />{t('candidate.dashboard.addCandidate')}
        </button>
      )}

      {Object.keys(domains).length > 0 && (
        <div className="pt-2.5 border-t border-line">
          <div className="text-xs font-medium text-ink2 mb-1.5">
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
                    type="button"
                    className="fp-focus shrink-0 rounded-full px-2 py-0.5 text-xs text-ink2 hover:text-danger hover:bg-danger-bg transition-colors"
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
