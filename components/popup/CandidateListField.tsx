import React, { useEffect, useId, useState } from 'react';
import { StarIcon, EditIcon, TrashIcon, PlusIcon } from '@/lib/ui/icons';
import { resolveCandidate, type FieldCandidate } from '@/lib/capture/candidate';
import { useI18n, arrow } from '@/lib/i18n';

export interface CandidateListFieldProps {
  inputId?: string;
  inputMode?: 'tel' | 'email';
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

export default function CandidateListField({
  label, candidates, pinnedId, domainPrefs,
  valueInputPlaceholder, inputId, inputMode,
  onAdd, onUpdate, onDelete, onSetPin, onClearDomainPref,
}: CandidateListFieldProps) {
  const { t, locale } = useI18n();
  const generatedId = useId();
  const fieldId = inputId ?? generatedId;
  const [adding, setAdding] = useState(false);
  const [quickValue, setQuickValue] = useState('');
  const [singleValue, setSingleValue] = useState(candidates[0]?.value ?? '');
  const [addValue, setAddValue] = useState('');
  const [addLabel, setAddLabel] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  const [editLabel, setEditLabel] = useState('');

  const sole = candidates.length === 1 ? candidates[0] : null;
  const hasEditInput = candidates.length >= 2 && candidates.some(c => c.id === editingId);
  useEffect(() => {
    setSingleValue(sole?.value ?? '');
  }, [sole?.id, sole?.value]);

  const def = resolveCandidate(candidates, pinnedId, '', {});

  const submitQuick = () => {
    const trimmed = quickValue.trim();
    if (!trimmed) return;
    onAdd(trimmed, '');
    setQuickValue('');
  };

  const commitSingle = () => {
    if (!sole) return;
    const trimmed = singleValue.trim();
    if (!trimmed) {
      onDelete(sole.id);
    } else if (trimmed !== sole.value) {
      onUpdate(sole.id, trimmed, sole.label ?? '');
    }
  };

  const resetAdd = () => { setAdding(false); setAddValue(''); setAddLabel(''); };
  const submitAdd = () => {
    if (!addValue.trim()) return;
    onAdd(addValue.trim(), addLabel.trim());
    resetAdd();
  };
  const onAddKey = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Enter') { e.preventDefault(); submitAdd(); }
    if (e.key === 'Escape') { e.preventDefault(); resetAdd(); }
  };
  const onEditKey = (e: React.KeyboardEvent, id: string) => {
    if (e.nativeEvent.isComposing) return;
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
    <div className="mb-3.5 last:mb-0">
      <div className="flex items-center justify-between mb-1.5">
        <label htmlFor={fieldId} className="text-xs font-medium text-ink2">{label}</label>
        {!adding && (
          <button
            type="button"
            id={candidates.length >= 2 && !hasEditInput ? fieldId : undefined}
            className="fp-focus inline-flex min-h-6 -my-1 items-center gap-1 rounded-full px-2 text-xs font-medium text-link hover:bg-tint transition-colors"
            onClick={() => setAdding(true)}
          >
            <PlusIcon size={12} />{t('profile.candidate.add')}
          </button>
        )}
      </div>

      {candidates.length === 0 && !adding && (
        <div className="flex items-center gap-2">
          <input
            id={fieldId}
            inputMode={inputMode}
            type="text"
            className="fp-input flex-1"
            value={quickValue}
            onChange={(e) => setQuickValue(e.target.value)}
            onBlur={submitQuick}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); submitQuick(); }
            }}
            placeholder={valueInputPlaceholder}
          />
          {quickValue.trim() && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={submitQuick}
              className="fp-focus shrink-0 px-3 py-2 rounded-lg text-xs font-semibold bg-primary text-on-primary hover:bg-primary-hover transition-colors"
            >
              {t('profile.candidate.save')}
            </button>
          )}
        </div>
      )}

      {sole && !adding && (
        <input
          id={fieldId}
          inputMode={inputMode}
          type="text"
          className="fp-input"
          value={singleValue}
          onChange={(e) => setSingleValue(e.target.value)}
          onBlur={commitSingle}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); commitSingle(); }
          }}
          placeholder={valueInputPlaceholder}
        />
      )}

      {(candidates.length >= 2 || (sole && adding)) && (
        <div className="rounded-lg border border-line bg-sunken/70 divide-y divide-line">
          {candidates.map((c) => {
            const isEditing = editingId === c.id;
            const isDefault = def?.id === c.id;
            const isPinned = pinnedId === c.id;
            return (
              <div key={c.id} className="group flex items-center gap-2.5 text-xs px-3 py-2">
                {!isEditing && isDefault && (
                  <span className="shrink-0 px-2 py-0.5 rounded-full bg-tint text-[11px] font-semibold text-link">
                    {t('profile.candidate.default')}
                  </span>
                )}
                <div className="flex-1 min-w-0">
                  {isEditing ? (
                    <div className="space-y-1.5">
                      <input
                        id={adding ? undefined : fieldId}
                        aria-label={label}
                        inputMode={inputMode}
                        className="fp-input w-full text-xs"
                        value={editValue} onChange={(e) => setEditValue(e.target.value)}
                        onKeyDown={(e) => onEditKey(e, c.id)}
                        placeholder={valueInputPlaceholder}
                      />
                      <input
                        aria-label={t('profile.candidate.labelPlaceholder')}
                        className="fp-input w-full text-xs"
                        value={editLabel} onChange={(e) => setEditLabel(e.target.value)}
                        onKeyDown={(e) => onEditKey(e, c.id)}
                        placeholder={t('profile.candidate.labelPlaceholder')}
                      />
                      <div className="flex gap-2 pt-0.5">
                        <button
                          type="button"
                          className="fp-focus px-2.5 py-1 rounded-full bg-primary text-on-primary text-xs font-medium hover:bg-primary-hover"
                          onClick={() => submitEdit(c.id)}
                        >
                          {t('profile.candidate.save')}
                        </button>
                        <button
                          type="button"
                          className="fp-focus px-2.5 py-1 rounded-full text-xs text-ink2 hover:bg-fill"
                          onClick={() => setEditingId(null)}
                        >
                          {t('profile.candidate.cancel')}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-baseline gap-x-2">
                      <span className="text-sm text-ink font-medium break-all">{c.value}</span>
                      {c.label && <span className="text-xs text-ink2">{c.label}</span>}
                    </div>
                  )}
                </div>
                {!isEditing && (
                  confirmingDeleteId === c.id ? (
                    <div className="flex flex-wrap items-center justify-end gap-1 shrink-0 text-xs">
                      <span className="text-ink2">{t('resume.delete.confirm')}</span>
                      <button
                        type="button"
                        className="fp-focus rounded-full px-2 py-1 font-medium text-danger hover:bg-danger-bg"
                        onClick={() => { onDelete(c.id); setConfirmingDeleteId(null); }}
                      >
                        {t('resume.delete.confirmBtn')}
                      </button>
                      <button
                        type="button"
                        className="fp-focus rounded-full px-2 py-1 text-ink2 hover:bg-fill"
                        onClick={() => setConfirmingDeleteId(null)}
                      >
                        {t('dialog.cancel')}
                      </button>
                    </div>
                  ) : (
                    <div className="flex gap-0.5 shrink-0 text-ink2">
                      <button
                        type="button"
                        className={`fp-focus w-7 h-7 inline-flex items-center justify-center rounded-full hover:bg-fill ${isPinned ? 'text-warning' : ''}`}
                        title={isPinned ? t('candidate.picker.unpin') : t('candidate.picker.pin')}
                        onClick={() => onSetPin(isPinned ? null : c.id)}
                      ><StarIcon size={14} filled={isPinned} /></button>
                      <button
                        type="button"
                        className="fp-focus w-7 h-7 inline-flex items-center justify-center rounded-full hover:bg-fill"
                        title={t('candidate.dashboard.editValue')}
                        onClick={() => beginEdit(c)}
                      ><EditIcon size={14} /></button>
                      <button
                        type="button"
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
        <div className="mt-2 space-y-2 bg-sunken border border-line rounded-xl p-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              id={fieldId}
              inputMode={inputMode}
              className="fp-input w-full text-xs"
              value={addValue} onChange={(e) => setAddValue(e.target.value)}
              onKeyDown={onAddKey}
              placeholder={valueInputPlaceholder}
              autoFocus
            />
            <input
              aria-label={t('profile.candidate.labelPlaceholder')}
              className="fp-input w-full text-xs"
              value={addLabel} onChange={(e) => setAddLabel(e.target.value)}
              onKeyDown={onAddKey}
              placeholder={t('profile.candidate.labelPlaceholder')}
            />
          </div>
          <div className="flex gap-2 text-xs">
            <button
              type="button"
              className="fp-focus px-3 py-1 rounded-full bg-primary text-on-primary font-medium hover:bg-primary-hover"
              onClick={submitAdd}
            >
              {t('profile.candidate.save')}
            </button>
            <button
              type="button"
              className="fp-focus px-3 py-1 rounded-full text-ink2 hover:bg-fill"
              onClick={resetAdd}
            >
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
                    type="button"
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
