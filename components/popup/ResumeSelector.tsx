import React, { useEffect, useRef, useState } from 'react';
import { EditIcon, CloseIcon, PlusIcon } from '@/lib/ui/icons';
import Dialog, { DialogActions } from './Dialog';
import type { Resume } from '@/lib/storage/types';
import { useI18n } from '@/lib/i18n';
import { successorAfterDelete } from '@/lib/storage/resume-store';
import { countFields } from '@/lib/storage/resume-utils';

interface ResumeSelectorProps {
  resumes: Resume[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onCreate: () => void;
  onDelete: (id: string) => void;
  onRename: (id: string, newName: string) => void;
}

export default function ResumeSelector({
  resumes,
  activeId,
  onSelect,
  onCreate,
  onDelete,
  onRename,
}: ResumeSelectorProps) {
  const { t } = useI18n();
  const [pendingDelete, setPendingDelete] = useState<Resume | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (editingId && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [editingId]);


  /**
   * Relies on React firing the previous input's onBlur → commit → setState
   * BEFORE the next event (dblclick/click) that triggers beginRename. The
   * blur handler commits A's edit and clears editingId; by the time
   * beginRename runs, the state is already flushed.
   */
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

  function cancelRename() {
    setEditingId(null);
  }

  return (
    // The strip used to carry its own border-b while sitting inside a header that
    // already had one, and its chips wrapped into a second row — two baselines and
    // a two-row header for what is one line of controls.
    <div className="flex items-center gap-1 min-w-0 overflow-x-auto">
      {resumes.map((r) => {
        const isActive = activeId === r.meta.id;
        const isEditing = editingId === r.meta.id;
        return (
          <div
            key={r.meta.id}
            className={`flex items-center gap-0.5 rounded-full h-7 whitespace-nowrap transition-colors
              ${isActive
                ? 'bg-primary-hover text-on-primary'
                : 'bg-fill text-ink2 hover:bg-fill-hover hover:text-ink'
              }`}
          >
            {isEditing ? (
              <input
                ref={inputRef}
                type="text"
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                onBlur={commitRename}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') { e.preventDefault(); commitRename(); }
                  if (e.key === 'Escape') { e.preventDefault(); cancelRename(); }
                }}
                maxLength={40}
                className="px-2 py-1 text-xs bg-sunken text-ink border border-primary rounded-lg outline-none w-32"
              />
            ) : (
              <>
                <button
                  onClick={() => onSelect(r.meta.id)}
                  onDoubleClick={() => beginRename(r)}
                  title={t('resume.hint')}
                  className="fp-focus px-3 h-7 text-xs"
                >
                  {r.meta.name || t('resume.default')}
                </button>
                <button
                  onClick={(e) => { e.stopPropagation(); beginRename(r); }}
                  title={t('resume.rename')}
                  aria-label={`${t('resume.rename')}：${r.meta.name || t('resume.default')}`}
                  className={`fp-focus w-7 h-7 inline-flex items-center justify-center transition-opacity
                    ${isActive ? 'text-on-primary opacity-80 hover:opacity-100' : 'text-ink2 hover:text-ink hover:bg-fill'}`}
                >
                  <EditIcon size={14} />
                </button>
                <button
                  onClick={(e) => { e.stopPropagation(); setPendingDelete(r); }}
                  aria-label={`${t('resume.delete')}：${r.meta.name || t('resume.default')}`}
                  className={`fp-focus w-7 h-7 inline-flex items-center justify-center me-1 transition-opacity
                    ${isActive ? 'text-on-primary opacity-80 hover:opacity-100' : 'text-ink2 hover:text-danger hover:bg-danger-bg'}`}
                  title={t('resume.delete')}
                >
                  <CloseIcon size={14} />
                </button>
              </>
            )}
          </div>
        );
      })}
      <button
        onClick={onCreate}
        className="fp-focus px-3 h-7 text-xs rounded-full bg-fill text-ink2 hover:bg-fill-hover hover:text-link whitespace-nowrap transition-colors inline-flex items-center"
      >
        <PlusIcon size={13} />{t('resume.new')}
      </button>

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

/**
 * Deleting a profile destroys work the user cannot get back, so it asks in
 * words rather than by mode-switching a 12px 「×」 into a 「?」 that silently
 * reverted after three seconds — a confirmation nobody could read, on a
 * control nobody could aim at, next to the rename pencil.
 *
 * It names the profile, says how much is in it, and names the profile that
 * takes over, because deleting the active one switches you somewhere else and
 * that used to happen with nothing on screen saying so.
 */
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
