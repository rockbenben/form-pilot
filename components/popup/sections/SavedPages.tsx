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
import {
  addCandidate,
  clearAllFormEntries as clearAllFormEntriesStore,
  clearDomainPref,
  deleteCandidate as deleteFormCandidate,
  listFieldDomainPrefs,
  listFormEntries,
  resolveCandidate,
  setFormPin,
  updateCandidate,
  type FieldCandidate,
  type FieldDomainPrefs,
  type FormEntry,
} from '@/lib/storage/candidate-store';
import { deleteDraft, listDrafts, saveDraft } from '@/lib/storage/draft-store';
import { deletePageMemory, listPageMemory, savePageMemory } from '@/lib/storage/page-memory-store';
import { useI18n, arrow, type Locale } from '@/lib/i18n';
import { formatRelativeTime } from '@/lib/capture/time-format';
import { normalizeUrlForDraft } from '@/lib/capture/url-key';
import { MULTI_VALUE_SEPARATOR } from '@/lib/capture/element-value';

type MemoryView = 'answers' | 'pages';

function truncate(s: string, n: number): string {
  return s.length > n ? `${s.slice(0, n)}…` : s;
}

function lastSeenDomain(url: string): string {
  if (!url || url === '(manual)') return url || '—';
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

function displayValue(v: string): string {
  if (!v) return '—';
  if (v.includes(MULTI_VALUE_SEPARATOR)) return v.split(MULTI_VALUE_SEPARATOR).join(' / ');
  return v;
}

function pickDefault(entry: FormEntry): FieldCandidate | null {
  return resolveCandidate(entry.candidates, entry.pinnedId, '', {});
}

interface UnifiedPageRecord {
  url: string;
  draft?: DraftSnapshot;
  memory?: PageMemoryEntry[];
  fieldCount: number;
  savedAt?: number;
}

function FieldTable({ rows }: { rows: Array<{ label: string; value: string }> }) {
  if (rows.length === 0) return null;
  return (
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
  );
}

export default function SavedPagesSection() {
  const { t, locale } = useI18n();
  const [view, setView] = useState<MemoryView>('answers');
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
      .catch(() => {});
    return () => { live = false; };
  }, []);

  const refresh = useCallback(async () => {
    const [d, m, f, dp] = await Promise.all([
      listDrafts(),
      listPageMemory(),
      listFormEntries(),
      listFieldDomainPrefs(),
    ]);
    setDrafts(d);
    setMemory(m);
    setFormEntries(f);
    setDomainPrefs(dp);
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  const toggleExpand = (key: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  };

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

  const deletePageRecord = async (rec: UnifiedPageRecord) => {
    if (rec.draft) await deleteDraft(rec.draft.url);
    if (rec.memory) await deletePageMemory(rec.url);
    setUndo({
      label: lastSeenDomain(rec.url),
      restore: async () => {
        if (rec.draft) {
          await saveDraft(rec.draft.url, rec.draft.fields);
        }
        if (rec.memory?.length) {
          const fields = rec.memory.map((e) => ({
            signature: e.signature, index: e.index, kind: e.kind, value: e.value,
          })) as unknown as CapturedField[];
          await savePageMemory(rec.url, fields);
        }
      },
    });
    refresh();
  };

  const clearAllFormEntries = async () => {
    await clearAllFormEntriesStore();
    setConfirmClear(false);
    refresh();
  };

  const now = Date.now();
  const q = query.trim().toLowerCase();

  const sortedAnswers = Object.values(formEntries).sort((a, b) => {
    const ad = pickDefault(a), bd = pickDefault(b);
    if ((bd?.hitCount ?? 0) !== (ad?.hitCount ?? 0)) return (bd?.hitCount ?? 0) - (ad?.hitCount ?? 0);
    return (bd?.updatedAt ?? 0) - (ad?.updatedAt ?? 0);
  });

  const pageMap = new Map<string, UnifiedPageRecord>();
  for (const d of drafts) {
    pageMap.set(d.url, { url: d.url, draft: d, fieldCount: d.fields.length, savedAt: d.savedAt });
  }
  for (const [url, entries] of Object.entries(memory)) {
    const existing = pageMap.get(url);
    if (existing) {
      existing.memory = entries;
      existing.fieldCount = Math.max(existing.fieldCount, entries.length);
    } else {
      pageMap.set(url, { url, memory: entries, fieldCount: entries.length });
    }
  }
  const unifiedPages = [...pageMap.values()].sort((a, b) => (b.savedAt ?? 0) - (a.savedAt ?? 0));

  const filteredAnswers = q
    ? sortedAnswers.filter((e) =>
        e.label.toLowerCase().includes(q) ||
        e.candidates.some((c) => (c.displayValue ?? c.value).toLowerCase().includes(q)),
      )
    : sortedAnswers;

  const filteredPages = q
    ? unifiedPages.filter((p) =>
        p.url.toLowerCase().includes(q) ||
        p.draft?.fields.some((f) => f.label.toLowerCase().includes(q) || (f.displayValue || f.value).toLowerCase().includes(q)) ||
        p.memory?.some((m) => m.value.toLowerCase().includes(q)),
      )
    : unifiedPages;

  const TABS: Array<{ id: MemoryView; label: string; count: number }> = [
    { id: 'answers', label: t('dashboard.saved.answers'), count: sortedAnswers.length },
    { id: 'pages', label: t('dashboard.saved.pages'), count: unifiedPages.length },
  ];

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

      <div className="flex flex-wrap items-center gap-3 mb-4">
        <div role="tablist" className="inline-flex rounded-xl bg-fill p-1 gap-1 shrink-0">
          {TABS.map((x) => {
            const active = view === x.id;
            return (
              <button
                key={x.id}
                role="tab"
                aria-selected={active}
                onClick={() => setView(x.id)}
                className={`fp-focus px-3 py-1.5 rounded-lg text-xs transition-all inline-flex items-center gap-1.5 ${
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

        {(sortedAnswers.length > 0 || unifiedPages.length > 0) && (
          <div className="relative flex-1 min-w-[180px]">
            <span className="pointer-events-none absolute inset-y-0 start-3 flex items-center text-ink3">
              <SearchIcon size={14} />
            </span>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('savedPages.search.placeholder')}
              className="fp-input ps-8 py-1.5 text-xs bg-canvas"
            />
          </div>
        )}

        {view === 'answers' && <a href="#autofill" className="fp-focus text-xs font-medium px-3 py-2 text-link bg-tint rounded-lg">
          {t('policy.title')}
        </a>}
        {view === 'answers' && sortedAnswers.length > 0 && (
          <button
            type="button"
            onClick={() => setConfirmClear(true)}
            className="fp-focus text-xs font-medium px-3 py-1.5 text-danger hover:bg-danger-bg border border-danger-line rounded-full transition-colors shrink-0"
          >
            {t('savedPages.form.clearAll')}
          </button>
        )}
      </div>

      {view === 'answers' && (
        sortedAnswers.length === 0 ? (
          <div className="fp-card p-8 text-center">
            <div className="text-sm font-medium text-ink">{t('savedPages.form.empty')}</div>
            <p className="mt-1.5 text-xs text-ink2 max-w-md mx-auto leading-relaxed">{t('savedPages.form.empty.hint')}</p>
          </div>
        ) : filteredAnswers.length === 0 ? (
          <div className="fp-card p-6 text-center text-xs text-ink2">{t('savedPages.search.empty')}</div>
        ) : (
          <div className="fp-card divide-y divide-line overflow-hidden">
            {filteredAnswers.map((e) => {
              const key = `ans:${e.signature}`;
              const isOpen = expanded.has(key);
              const def = pickDefault(e);
              const defText = def ? displayValue(def.displayValue ?? def.value) : '—';
              const domains = domainPrefs[e.signature] ?? {};
              return (
                <div key={e.signature}>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    className="fp-focus w-full text-start px-4 py-3 flex items-center justify-between gap-3 hover:bg-sunken/70 transition-colors"
                    onClick={() => toggleExpand(key)}
                  >
                    <div className="min-w-0 flex-1 flex flex-col sm:flex-row sm:items-baseline gap-0.5 sm:gap-3">
                      <span className="font-medium text-sm text-ink truncate" title={e.label}>{e.label || '—'}</span>
                      <span className="text-xs text-ink2 truncate">{truncate(defText, 64)}</span>
                    </div>
                    <div className="flex items-center gap-2 text-xs text-ink2 shrink-0">
                      {e.candidates.length > 1 && (
                        <span className="px-2 py-0.5 rounded-full bg-fill text-[11px] font-medium tabular-nums">
                          {t('candidate.dashboard.candidatesCount', { n: String(e.candidates.length) })}
                        </span>
                      )}
                      {e.pinnedId && (
                        <span title={t('candidate.picker.pin')} className="inline-flex text-warning">
                          <StarIcon size={13} />
                        </span>
                      )}
                      <ChevronDownIcon
                        size={15}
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

      {view === 'pages' && (
        unifiedPages.length === 0 ? (
          <div className="fp-card p-8 text-center">
            <div className="text-sm font-medium text-ink">{t('dashboard.saved.pages.empty')}</div>
            <p className="mt-1.5 text-xs text-ink2 max-w-md mx-auto leading-relaxed">
              {t('dashboard.saved.pages.empty.hint')}
            </p>
          </div>
        ) : filteredPages.length === 0 ? (
          <div className="fp-card p-6 text-center text-xs text-ink2">{t('savedPages.search.empty')}</div>
        ) : (
          <>
            <div className="fp-card divide-y divide-line overflow-hidden">
              {filteredPages.map((p) => {
                const key = `page:${p.url}`;
                const isOpen = expanded.has(key);
                const domain = lastSeenDomain(p.url);
                const rows = p.draft
                  ? p.draft.fields.map((f) => ({ label: f.label, value: f.displayValue || f.value }))
                  : (p.memory ?? []).map((m, idx) => ({ label: `#${idx + 1}`, value: m.value }));
                return (
                  <div key={p.url}>
                    <div className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="text-ink3 shrink-0"><GlobeIcon size={14} /></span>
                          <span className="text-sm font-semibold text-ink truncate" title={p.url}>{domain}</span>
                          <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-fill text-ink2 tabular-nums shrink-0">
                            {p.fieldCount} {t('savedPages.column.fields')}
                          </span>
                          {p.savedAt && (
                            <span className="text-xs text-ink3 shrink-0">
                              {formatRelativeTime(p.savedAt, now, t)}
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 text-xs text-ink3 truncate" title={p.url}>{p.url}</div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {p.draft && hereUrl === p.draft.url && (
                          <button
                            type="button"
                            onClick={() => restoreIntoTab(p.draft!.url)}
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
                          onClick={() => deletePageRecord(p)}
                          className="fp-focus rounded-full px-3 py-1 text-xs font-medium hover:bg-danger-bg text-danger transition-colors"
                        >
                          {t('savedPages.action.delete')}
                        </button>
                      </div>
                    </div>

                    {isOpen && (
                      <div className="px-4 pb-4 pt-3 border-t border-line bg-sunken/40">
                        <FieldTable rows={rows} />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <p className="mt-3 text-xs text-ink3">{t('savedPages.drafts.ttl')}</p>
          </>
        )
      )}

      {confirmClear && (
        <Dialog
          title={t('savedPages.clearAll.title')}
          width="w-96"
          body={<p>{t('savedPages.clearAll.body', { n: sortedAnswers.length })}</p>}
          onClose={() => setConfirmClear(false)}
          footer={(
            <DialogActions
              cancelLabel={t('dialog.cancel')}
              confirmLabel={t('savedPages.form.clearAll')}
              onCancel={() => setConfirmClear(false)}
              onConfirm={clearAllFormEntries}
            />
          )}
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
  const [adding, setAdding] = useState(false);
  const [addValue, setAddValue] = useState('');
  const [addDisplayValue, setAddDisplayValue] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  const [editDisplayValue, setEditDisplayValue] = useState('');
  const needsDisplay = entry.kind === 'radio' || entry.kind === 'select';

  const deleteCandidate = async (candidateId: string) => {
    await deleteFormCandidate(entry.signature, candidateId);
    onChanged();
  };
  const togglePin = async (candidateId: string) => {
    const next = entry.pinnedId === candidateId ? null : candidateId;
    await setFormPin(entry.signature, next);
    onChanged();
  };
  const submitAdd = async () => {
    if (!addValue && !addDisplayValue) return;
    await addCandidate(entry.signature, addValue, needsDisplay ? addDisplayValue : undefined);
    setAdding(false); setAddValue(''); setAddDisplayValue('');
    onChanged();
  };
  const beginEdit = (c: FieldCandidate) => {
    setEditingId(c.id);
    setEditValue(c.value);
    setEditDisplayValue(c.displayValue ?? '');
  };
  const submitEdit = async (candidateId: string) => {
    await updateCandidate(entry.signature, candidateId, editValue, needsDisplay ? editDisplayValue : undefined);
    setEditingId(null);
    onChanged();
  };
  const clearDomainOverride = async (domain: string) => {
    await clearDomainPref(entry.signature, domain);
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
                    <div className="text-ink3 mt-0.5">
                      {lastSeenDomain(c.lastUrl)} · {formatRelativeTime(c.updatedAt, now, t)}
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
