import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import {
  ChevronDownIcon,
  CloseIcon,
  DownloadIcon,
  EditIcon,
  PlusIcon,
} from '@/lib/ui/icons';
import Dialog, { DialogActions } from './Dialog';
import type { Resume } from '@/lib/storage/types';
import { useI18n } from '@/lib/i18n';
import { successorAfterDelete } from '@/lib/storage/resume-store';
import { countFields } from '@/lib/storage/resume-utils';
import { STATUS_COLORS } from '@/lib/ui/field-status';

interface ResumeSelectorProps {
  resumes: Resume[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onCreate: () => void;
  onDelete: (id: string) => void;
  onRename: (id: string, newName: string) => void;
  onExport?: () => void;
}

export default function ResumeSelector({
  resumes,
  activeId,
  onSelect,
  onCreate,
  onDelete,
  onRename,
  onExport,
}: ResumeSelectorProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<Resume | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const panelId = useId();
  const activeNameId = useId();
  const restoreFocusRef = useRef(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const active = resumes.find((r) => r.meta.id === activeId) ?? resumes[0] ?? null;
  const stats = active ? countFields(active) : null;
  const pct = stats && stats.total > 0 ? Math.round((stats.filled / stats.total) * 100) : 0;

  useEffect(() => {
    if (editingId && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [editingId]);

  useLayoutEffect(() => {
    if (!open && restoreFocusRef.current) {
      restoreFocusRef.current = false;
      triggerRef.current?.focus();
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setEditingId(null);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  function closePanel() {
    restoreFocusRef.current = true;
    setEditingId(null);
    setOpen(false);
  }

  function commitRename() {
    if (!editingId) return;
    const name = draftName.trim();
    if (name) {
      const original = resumes.find((r) => r.meta.id === editingId)?.meta.name ?? '';
      if (name !== original) onRename(editingId, name);
    }
    setEditingId(null);
  }

  function beginRename(r: Resume) {
    setEditingId(r.meta.id);
    setDraftName(r.meta.name || '');
    setPendingDelete(null);
  }

  return (
    <div
      ref={containerRef}
      className="relative"
      onKeyDown={(e) => {
        if (open && e.key === 'Escape' && !e.defaultPrevented && !e.nativeEvent.isComposing) {
          e.preventDefault();
          closePanel();
        }
      }}
    >
      {/* Active profile summary card / dropdown trigger */}
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        aria-describedby={activeNameId}
        aria-label={t('popup.switchProfile')}
        onClick={() => { if (open) closePanel(); else setOpen(true); }}
        className="fp-focus w-full rounded-xl border border-line bg-sunken/80 hover:bg-fill/70 p-3 text-start transition-colors"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[11px] font-medium text-ink2">{t('popup.currentResume')}</div>
            <div id={activeNameId} className="text-sm font-semibold text-ink truncate mt-0.5">
              {active ? (active.meta.name || t('resume.default')) : t('popup.noResume')}
            </div>
          </div>
          <span
            className="text-ink2 shrink-0 transition-transform"
            style={{ transform: open ? 'rotate(180deg)' : undefined }}
          >
            <ChevronDownIcon size={16} />
          </span>
        </div>

        {stats && (
          <div className="mt-2.5">
            <div className="flex h-1.5 gap-px rounded-full overflow-hidden bg-fill">
              {[
                { key: 'filled', n: stats.filled, color: STATUS_COLORS.filled },
                { key: 'missing', n: stats.total - stats.filled, color: STATUS_COLORS.empty },
              ].map((s) =>
                s.n === 0 ? null : (
                  <div
                    key={s.key}
                    style={{ width: `${(s.n / stats.total) * 100}%`, backgroundColor: s.color }}
                  />
                ),
              )}
            </div>
            <div className="mt-1.5 flex items-center justify-between text-[11px] text-ink2 tabular-nums">
              <span>{stats.filled}/{stats.total} {t('popup.stat.filled')}</span>
              <span className="font-semibold text-ink">{pct}%</span>
            </div>
          </div>
        )}
      </button>

      <div
        id={panelId}
        hidden={!open}
        className="absolute start-0 end-0 top-full mt-1.5 z-30 rounded-xl border border-line bg-canvas shadow-xl p-1.5"
      >
        {open && <>
          <div className="max-h-56 overflow-y-auto space-y-0.5">
            {resumes.map((r) => {
              const isActive = activeId === r.meta.id;
              const isEditing = editingId === r.meta.id;
              const rStats = countFields(r);
              return (
                <div
                  key={r.meta.id}
                  className={`group flex items-center gap-1 rounded-lg px-2 py-1.5 transition-colors ${
                    isActive ? 'bg-tint text-link' : 'hover:bg-sunken text-ink'
                  }`}
                >
                  {isEditing ? (
                    <input
                      ref={inputRef}
                      type="text"
                      aria-label={t('resume.rename')}
                      value={draftName}
                      onChange={(e) => setDraftName(e.target.value)}
                      onBlur={commitRename}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                          e.preventDefault();
                          commitRename();
                          closePanel();
                        }
                      }}
                      maxLength={40}
                      className="fp-input py-1 px-2 text-xs flex-1"
                    />
                  ) : (
                    <>
                      <button
                        type="button"
                        aria-current={isActive || undefined}
                        onClick={() => { onSelect(r.meta.id); closePanel(); }}
                        className="fp-focus flex-1 min-w-0 text-start flex items-center gap-2 py-0.5"
                      >
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            isActive ? 'bg-primary' : 'border border-ink3'
                          }`}
                        />
                        <span className={`truncate text-xs ${isActive ? 'font-semibold text-link' : 'text-ink'}`}>
                          {r.meta.name || t('resume.default')}
                        </span>
                        <span className="ms-auto text-[11px] text-ink3 tabular-nums shrink-0">
                          {rStats.filled}/{rStats.total}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => beginRename(r)}
                        title={t('resume.rename')}
                        aria-label={`${t('resume.rename')}：${r.meta.name || t('resume.default')}`}
                        className="fp-focus w-6 h-6 rounded-full inline-flex items-center justify-center text-ink2 hover:text-ink hover:bg-fill shrink-0"
                      >
                        <EditIcon size={12} />
                      </button>
                      <button
                        type="button"
                        onClick={() => { closePanel(); setPendingDelete(r); }}
                        title={t('resume.delete')}
                        aria-label={`${t('resume.delete')}：${r.meta.name || t('resume.default')}`}
                        className="fp-focus w-6 h-6 rounded-full inline-flex items-center justify-center text-ink2 hover:text-danger hover:bg-danger-bg shrink-0"
                      >
                        <CloseIcon size={12} />
                      </button>
                    </>
                  )}
                </div>
              );
            })}
          </div>

          <div className="mt-1.5 pt-1.5 border-t border-line flex items-center gap-1">
            <button
              type="button"
              onClick={() => { onCreate(); closePanel(); }}
              className="fp-focus flex-1 py-1.5 px-2.5 rounded-lg text-xs font-medium text-link hover:bg-tint transition-colors inline-flex items-center justify-center gap-1"
            >
              <PlusIcon size={13} />{t('resume.new')}
            </button>
            {onExport && active && (
              <button
                type="button"
                onClick={() => { onExport(); closePanel(); }}
                className="fp-focus py-1.5 px-2.5 rounded-lg text-xs font-medium text-ink2 hover:text-ink hover:bg-sunken transition-colors inline-flex items-center justify-center gap-1"
              >
                <DownloadIcon size={13} />{t('status.export')}
              </button>
            )}
          </div>
        </>}
      </div>

      {pendingDelete && (
        <DeleteDialog
          resume={pendingDelete}
          successor={successorAfterDelete(resumes, pendingDelete.meta.id)}
          onCancel={() => setPendingDelete(null)}
          onConfirm={() => { onDelete(pendingDelete.meta.id); setPendingDelete(null); }}
        />
      )}
    </div>
  );
}

function DeleteDialog({
  resume,
  successor,
  onCancel,
  onConfirm,
}: {
  resume: Resume;
  successor: Resume | null;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const { t } = useI18n();
  const { filled } = countFields(resume);
  const name = resume.meta.name || t('resume.default');

  return (
    <Dialog
      title={t('resume.delete.title')}
      body={(
        <>
          <p>{t('resume.delete.body', { name, filled })}</p>
          {successor ? (
            <p className="text-ink2">
              {t('resume.delete.successor', { name: successor.meta.name || t('resume.default') })}
            </p>
          ) : (
            <p className="text-warning">{t('resume.delete.last')}</p>
          )}
        </>
      )}
      onClose={onCancel}
      footer={(
        <DialogActions
          cancelLabel={t('resume.delete.cancel')}
          confirmLabel={t('resume.delete.confirmBtn')}
          onCancel={onCancel}
          onConfirm={onConfirm}
        />
      )}
    />
  );
}
