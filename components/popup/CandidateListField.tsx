// components/popup/CandidateListField.tsx
import React, { useState } from 'react';
import { StarIcon, EditIcon, TrashIcon, PlusIcon } from '@/lib/ui/icons';
import type { FieldCandidate } from '@/lib/capture/candidate';
import { useI18n, arrow } from '@/lib/i18n';

export interface CandidateListFieldProps {
  label: string;
  candidates: FieldCandidate[];
  pinnedId: string | null;
  domainPrefs: Record<string, string>;
  valueInputPlaceholder: string;
  onAdd: (value: string, label: string) => void;
  onUpdate: (id: string, value: string, label: string) => void;
  onDelete: (id: string) => void;
  onSetPin: (id: string | null) => void;
  onClearDomainPref: (domain: string) => void;
}

/** Tiebreak sort matching resolveCandidate's step 3-5 (no domain context). */
function pickDefault(candidates: FieldCandidate[], pinnedId: string | null): FieldCandidate | null {
  if (candidates.length === 0) return null;
  if (pinnedId) {
    const p = candidates.find((c) => c.id === pinnedId);
    if (p) return p;
  }
  return [...candidates].sort((a, b) => {
    if (b.hitCount !== a.hitCount) return b.hitCount - a.hitCount;
    if (b.updatedAt !== a.updatedAt) return b.updatedAt - a.updatedAt;
    return a.createdAt - b.createdAt;
  })[0];
}

export default function CandidateListField({
  label, candidates, pinnedId, domainPrefs,
  valueInputPlaceholder,
  onAdd, onUpdate, onDelete, onSetPin, onClearDomainPref,
}: CandidateListFieldProps) {
  const { t, locale } = useI18n();
  const [adding, setAdding] = useState(false);
  const [addValue, setAddValue] = useState('');
  const [addLabel, setAddLabel] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  const [editLabel, setEditLabel] = useState('');

  const def = pickDefault(candidates, pinnedId);

  const resetAdd = () => { setAdding(false); setAddValue(''); setAddLabel(''); };
  const submitAdd = () => {
    if (!addValue.trim()) return;
    onAdd(addValue.trim(), addLabel.trim());
    resetAdd();
  };
  // The rename box elsewhere in this app already commits on Enter and drops out
  // on Escape; these two forms had autoFocus and nothing else, so the keyboard
  // could get in but not leave.
  const onAddKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') { e.preventDefault(); submitAdd(); }
    if (e.key === 'Escape') { e.preventDefault(); resetAdd(); }
  };
  const onEditKey = (e: React.KeyboardEvent, id: string) => {
    if (e.key === 'Enter') { e.preventDefault(); submitEdit(id); }
    if (e.key === 'Escape') { e.preventDefault(); setEditingId(null); }
  };

  const beginEdit = (c: FieldCandidate) => {
    setEditingId(c.id);
    setEditValue(c.value);
    setEditLabel(c.label ?? '');
  };
  const submitEdit = (id: string) => {
    if (!editValue.trim()) return;
    onUpdate(id, editValue.trim(), editLabel.trim());
    setEditingId(null);
  };

  return (
    <div className="mb-3">
      <div className="flex items-center justify-between mb-1">
        <label className="text-xs text-ink2">{label}</label>
        {!adding && (
          <button
            className="fp-focus inline-flex min-h-6 items-center gap-1 rounded-full px-2 text-xs text-link hover:bg-tint hover:text-link transition-colors"
            onClick={() => setAdding(true)}
          >
            <PlusIcon size={13} />{t('profile.candidate.add')}
          </button>
        )}
      </div>

      {candidates.length === 0 && !adding && (
        <div className="text-xs text-ink2">
          {t('profile.candidate.noCandidates')}
        </div>
      )}

      {candidates.length > 0 && (
        <div className="space-y-1 bg-sunken border border-line rounded-lg p-1">
          {candidates.map((c) => {
            const isEditing = editingId === c.id;
            const isDefault = def?.id === c.id;
            const isPinned = pinnedId === c.id;
            return (
              <div key={c.id} className="flex items-start gap-2 text-xs py-1 px-1">
                {!isEditing && isDefault && (
                  // A tint chip, not naked link blue: the row is a state label,
                  // and blue-on-canvas is what this app uses for things you can
                  // click.
                  <span className="shrink-0 mt-0.5 px-1.5 py-0.5 rounded-md bg-tint text-[10px] font-semibold text-link">{t('profile.candidate.default')}</span>
                )}
                <div className="flex-1 min-w-0">
                  {isEditing ? (
                    <div className="space-y-1">
                      <input
                        className="fp-input w-full text-xs"
                        value={editValue} onChange={(e) => setEditValue(e.target.value)}
                        onKeyDown={(e) => onEditKey(e, c.id)}
                        placeholder={valueInputPlaceholder}
                      />
                      <input
                        className="fp-input w-full text-xs"
                        value={editLabel} onChange={(e) => setEditLabel(e.target.value)}
                        onKeyDown={(e) => onEditKey(e, c.id)}
                        placeholder={t('profile.candidate.labelPlaceholder')}
                      />
                      <div className="flex gap-2">
                        <button className="fp-focus text-link" onClick={() => submitEdit(c.id)}>
                          {t('profile.candidate.save')}
                        </button>
                        <button className="fp-focus text-ink2" onClick={() => setEditingId(null)}>
                          {t('profile.candidate.cancel')}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="text-ink break-all">{c.value}</div>
                      {c.label && <div className="text-ink2">{c.label}</div>}
                    </>
                  )}
                </div>
                {!isEditing && (
                  confirmingDeleteId === c.id ? (
                    <div className="flex flex-wrap items-center justify-end gap-1 shrink-0 text-xs">
                      <span className="text-ink2">{t('resume.delete.confirm')}</span>
                      <button
                        className="fp-focus rounded-full px-2 py-1 font-medium text-danger hover:bg-danger-bg"
                        onClick={() => { onDelete(c.id); setConfirmingDeleteId(null); }}
                      >
                        {t('resume.delete.confirmBtn')}
                      </button>
                      <button
                        className="fp-focus rounded-full px-2 py-1 text-ink2 hover:bg-fill"
                        onClick={() => setConfirmingDeleteId(null)}
                      >
                        {t('dialog.cancel')}
                      </button>
                    </div>
                  ) : (
                    <div className="flex gap-0.5 shrink-0 text-ink2">
                      <button
                        className="fp-focus w-7 h-7 inline-flex items-center justify-center rounded-full hover:bg-fill"
                        title={isPinned ? t('candidate.picker.unpin') : t('candidate.picker.pin')}
                        onClick={() => onSetPin(isPinned ? null : c.id)}
                      ><StarIcon size={14} filled={isPinned} /></button>
                      <button className="fp-focus w-7 h-7 inline-flex items-center justify-center rounded-full hover:bg-fill" title={t('candidate.dashboard.editValue')} onClick={() => beginEdit(c)}><EditIcon size={14} /></button>
                      <button
                        title={t('candidate.picker.delete')}
                        onClick={() => setConfirmingDeleteId(c.id)}
                        className="fp-focus w-7 h-7 inline-flex items-center justify-center rounded-full text-danger hover:bg-danger-bg"
                      ><TrashIcon size={14} /></button>
                    </div>
                  )
                )}
              </div>
            );
          })}
        </div>
      )}

      {adding && (
        <div className="mt-1 space-y-1 bg-sunken border border-line rounded-lg p-2">
          <input
            className="fp-input w-full text-xs"
            value={addValue} onChange={(e) => setAddValue(e.target.value)}
            onKeyDown={onAddKey}
            placeholder={valueInputPlaceholder}
            autoFocus
          />
          <input
            className="fp-input w-full text-xs"
            value={addLabel} onChange={(e) => setAddLabel(e.target.value)}
            onKeyDown={onAddKey}
            placeholder={t('profile.candidate.labelPlaceholder')}
          />
          <div className="flex gap-2 text-xs">
            <button className="fp-focus text-link" onClick={submitAdd}>
              {t('profile.candidate.save')}
            </button>
            <button className="fp-focus text-ink2" onClick={resetAdd}>
              {t('profile.candidate.cancel')}
            </button>
          </div>
        </div>
      )}

      {Object.keys(domainPrefs).length > 0 && (
        <div className="mt-2 pt-2 border-t border-line text-xs">
          <div className="text-ink2 mb-1">{t('candidate.dashboard.domainOverrides')}</div>
          <div className="space-y-1">
            {Object.entries(domainPrefs).map(([domain, candidateId]) => {
              const c = candidates.find((x) => x.id === candidateId);
              return (
                <div key={domain} className="flex items-center justify-between">
                  <span className="text-ink">
                    {domain} {arrow(locale)} {c ? (c.label ? `${c.value} (${c.label})` : c.value) : `(${t('candidate.domainPref.missing')})`}
                  </span>
                  <button
                    className="fp-focus shrink-0 rounded-full px-2 py-1 text-xs text-ink2 hover:text-danger hover:bg-danger-bg transition-colors"
                    onClick={() => onClearDomainPref(domain)}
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
