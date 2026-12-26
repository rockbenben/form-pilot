import React, { useEffect, useRef, useState } from 'react';
import { useI18n } from '@/lib/i18n';
import { fileKind, importErrorKey, parseDocument, type DocumentDraft } from '@/lib/import/import-file';
import { countFields } from '@/lib/storage/resume-utils';
import type { Resume } from '@/lib/storage/types';
import { CheckIcon, UploadIcon } from '@/lib/ui/icons';
import Dialog from './Dialog';
import DocumentReview from './DocumentReview';
import DropImportZone from './DropImportZone';

interface Props {
  initialFile?: File;
  onClose: () => void;
  onImport: (source: File | Resume) => Promise<string | null>;
}

type Stage =
  | { kind: 'choose'; error?: string }
  | { kind: 'reading' }
  | { kind: 'backup' }
  | { kind: 'review'; draft: DocumentDraft; error?: string }
  | { kind: 'saving'; draft: DocumentDraft };

export default function ImportDialog({ initialFile, onClose, onImport }: Props) {
  const { t } = useI18n();
  const [stage, setStage] = useState<Stage>({ kind: 'choose' });
  const controller = useRef<AbortController | null>(null);
  const draft = 'draft' in stage ? stage.draft : null;
  const hasValues = draft && (countFields(draft.profile).filled > 0 ||
    draft.profile.basic.nameEn.trim() || draft.profile.basic.currentSalary.trim() ||
    Object.values(draft.profile.basic.socialLinks).some((value) => value.trim()));
  const busy = stage.kind === 'saving' || stage.kind === 'backup';

  async function load(file: File) {
    const read = new AbortController();
    controller.current = read;
    try {
      if (fileKind(file) === 'backup') {
        setStage({ kind: 'backup' });
        const error = await onImport(file);
        if (error) setStage({ kind: 'choose', error });
        else onClose();
        return;
      }
      setStage({ kind: 'reading' });
      const result = await parseDocument(file, read.signal);
      if (!read.signal.aborted) setStage({ kind: 'review', draft: result });
    } catch (err) {
      if (!read.signal.aborted) setStage({ kind: 'choose', error: t(importErrorKey(err)) });
    }
  }

  useEffect(() => {
    if (initialFile) void load(initialFile);
    return () => controller.current?.abort();
  }, [initialFile]);

  async function confirm() {
    if (stage.kind !== 'review' || !hasValues) return;
    setStage({ kind: 'saving', draft: stage.draft });
    const error = await onImport(stage.draft.profile);
    if (error) setStage({ ...stage, error });
    else onClose();
  }

  return (
    <Dialog
      title={draft ? t('import.preview') : t('import.title')}
      width={draft ? 'w-[820px]' : 'w-[440px]'}
      dismissOnBackdrop={!draft}
      dismissLabel={busy ? undefined : t('import.close')}
      onClose={() => { if (!busy) onClose(); }}
      footer={(
        <div className="flex w-full flex-wrap gap-2 items-center justify-end">
          {stage.kind === 'review' && stage.error && (
            <span className="text-xs text-danger me-auto" role="alert">{stage.error}</span>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="fp-focus px-3 py-2 rounded-lg text-sm font-medium text-ink2 hover:text-ink hover:bg-fill"
          >
            {t('dialog.cancel')}
          </button>
          {draft && (
            <button
              type="button"
              onClick={confirm}
              disabled={busy || !hasValues || !draft.profile.meta.name.trim()}
              className="fp-focus flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold bg-primary text-on-primary hover:bg-primary-hover disabled:opacity-60"
            >
              <CheckIcon size={16} />
              {busy ? t('status.saving') : t('import.confirm')}
            </button>
          )}
        </div>
      )}
    >
      {draft ? (
        <div className="min-h-0 overflow-y-auto overscroll-contain bg-sunken px-4 sm:px-6 py-4 space-y-3">
          <div className="space-y-2">
            <div className="flex flex-wrap gap-x-4 gap-y-1 items-center">
              <span className="flex items-center gap-2 text-sm font-medium text-ink min-w-0">
                <UploadIcon size={17} className="text-link" />
                <span className="truncate">{draft.fileName}</span>
              </span>
              <details className="grow open:basis-full">
                <summary className="cursor-pointer fp-focus text-xs text-link font-medium">{t('import.source')}</summary>
                <pre dir="auto" className="max-h-52 mt-2 overflow-y-auto rounded-lg bg-canvas border border-line p-3 text-xs whitespace-pre-wrap break-words font-sans text-ink2">{draft.text}</pre>
              </details>
            </div>
            <p className="text-xs text-ink2">{t('import.asNew')}</p>
          </div>
          {!hasValues && <p role="status" className="text-xs text-warning">{t('import.noFields')}</p>}
          <fieldset disabled={busy} className="min-w-0 space-y-3">
            <label className="flex gap-3 items-center text-xs font-medium text-ink2">
              {t('import.profileName')}
              <input
                className="fp-input min-w-0 flex-1"
                value={draft.profile.meta.name}
                onChange={(e) => setStage({ kind: 'review', draft: {
                  ...draft, profile: { ...draft.profile, meta: { ...draft.profile.meta, name: e.target.value } },
                } })}
              />
            </label>
            <DocumentReview profile={draft.profile} onChange={(profile) => setStage({ kind: 'review', draft: { ...draft, profile } })} />
          </fieldset>
        </div>
      ) : (
        <div className="p-5 space-y-3 overflow-y-auto">
          <p className="text-sm text-ink2 leading-relaxed">{t('dashboard.import.hint')}</p>
          <DropImportZone
            variant="dialog"
            loading={stage.kind !== 'choose'}
            title={stage.kind === 'choose' ? t('import.click') : t('import.parsing')}
            subtitle={t('popup.localOnly')}
            error={stage.kind === 'choose' ? stage.error : undefined}
            onFile={load}
          />
        </div>
      )}
    </Dialog>
  );
}
