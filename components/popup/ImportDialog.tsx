import React, { useRef, useState } from 'react';
import { importResume, INVALID_BACKUP_ERROR } from '@/lib/storage/resume-store';
import { extractResumeFields, toResume } from '@/lib/import/resume-extractor';
import { extractTextFromPdf } from '@/lib/import/pdf-parser';
import { extractTextFromWord, LEGACY_DOC_ERROR } from '@/lib/import/word-parser';
import { createEmptyResume } from '@/lib/storage/types';
import { useI18n } from '@/lib/i18n';
import { UploadIcon } from '@/lib/ui/icons';
import Dialog from './Dialog';

type Mode = 'json' | 'resume';

interface Props {
  onClose: () => void;
  onImported: () => void;
  defaultMode?: Mode;
}

export default function ImportDialog({ onClose, onImported, defaultMode = 'json' }: Props) {
  const { t } = useI18n();
  const [mode, setMode] = useState<Mode>(defaultMode);
  const [status, setStatus] = useState<string>('');
  const [error, setError] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const TABS: Array<{ id: Mode; label: string }> = [
    { id: 'resume', label: t('import.resume') },
    { id: 'json', label: t('import.json') },
  ];

  function resetMessages() {
    setStatus('');
    setError('');
  }

  function switchMode(next: Mode) {
    setMode(next);
    resetMessages();
  }

  function triggerFileInput() {
    resetMessages();
    fileInputRef.current?.click();
  }

  async function handleFile(file: File) {
    setLoading(true);
    resetMessages();
    try {
      if (mode === 'json') {
        await handleJsonFile(file);
      } else {
        await handleResumeFile(file);
      }
    } catch (err) {
      const raw = err instanceof Error ? err.message : '';
      setError(
        raw === INVALID_BACKUP_ERROR ? t('import.error.json')
          : raw === LEGACY_DOC_ERROR ? t('import.error.legacyDoc')
            : raw || t('import.error.format'),
      );
    } finally {
      setLoading(false);
    }
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    await handleFile(file);
  }

  async function handleJsonFile(file: File) {
    const text = await file.text();
    await importResume(text);
    setStatus(`${t('import.success.json')}: "${file.name}"`);
    onImported();
  }

  async function handleResumeFile(file: File) {
    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    const arrayBuffer = await file.arrayBuffer();

    let text = '';
    if (ext === 'pdf') {
      text = await extractTextFromPdf(arrayBuffer);
    } else if (ext === 'docx' || ext === 'doc') {
      text = await extractTextFromWord(arrayBuffer);
    } else {
      throw new Error(t('import.error.format'));
    }

    if (!text.trim()) {
      throw new Error(t('import.error.format'));
    }

    const extracted = extractResumeFields(text);
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    const resumeName = extracted.basic.name || file.name.replace(/\.[^.]+$/, '');
    const resume = toResume(extracted, id, resumeName);

    const base = createEmptyResume(id, resumeName);
    const fullResume = {
      ...base,
      basic: { ...base.basic, ...resume.basic },
      education: resume.education,
      work: resume.work,
      projects: resume.projects,
      skills: { ...base.skills, ...resume.skills },
      jobPreference: { ...base.jobPreference, ...resume.jobPreference },
    };

    await importResume(JSON.stringify(fullResume));
    setStatus(`${t('import.success.resume')}: "${file.name}"${extracted.basic.name ? ` (${extracted.basic.name})` : ''}`);
    onImported();
  }

  const acceptAttr = mode === 'json' ? '.json' : '.pdf,.doc,.docx';

  return (
    <Dialog
      title={t('import.title')}
      width="w-[420px]"
      dismissLabel={t('import.close')}
      onClose={onClose}
      footer={(
        <button
          onClick={onClose}
          className={`fp-focus px-4 py-1.5 rounded-full text-xs font-medium transition-colors ${
            status ? 'bg-primary text-on-primary hover:bg-primary-hover' : 'text-ink hover:bg-fill'
          }`}
        >
          {t('import.close')}
        </button>
      )}
    >
      <div className="p-5 flex flex-col gap-3.5">
        <div role="tablist" className="grid grid-cols-2 gap-1 rounded-xl bg-fill p-1">
          {TABS.map((x) => (
            <button
              key={x.id}
              role="tab"
              aria-selected={mode === x.id}
              tabIndex={mode === x.id ? 0 : -1}
              onClick={() => switchMode(x.id)}
              onKeyDown={(e) => {
                const i = TABS.findIndex((y) => y.id === mode);
                if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
                  e.preventDefault();
                  switchMode(TABS[(i + 1) % TABS.length].id);
                }
              }}
              className={`fp-focus py-1.5 rounded-lg text-xs font-medium transition-all ${
                mode === x.id ? 'bg-canvas text-ink shadow-xs' : 'text-ink2 hover:text-ink'
              }`}
            >
              {x.label}
            </button>
          ))}
        </div>

        <p className="text-xs text-ink2 leading-relaxed">
          {mode === 'json' ? t('import.json.hint') : t('import.resume.hint')}
        </p>

        <div
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            const file = e.dataTransfer.files?.[0];
            if (file) handleFile(file);
          }}
        >
          <button
            onClick={triggerFileInput}
            disabled={loading}
            className={`fp-focus w-full border-2 border-dashed rounded-xl py-8 px-4 text-xs font-medium flex flex-col items-center justify-center gap-2 transition-colors ${
              dragging ? 'border-primary text-link bg-tint' : 'border-line bg-sunken/60 text-ink2 hover:border-primary hover:bg-tint/40 hover:text-link'
            } ${loading ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
          >
            <span className="w-9 h-9 rounded-full bg-tint text-link inline-flex items-center justify-center">
              <UploadIcon size={18} />
            </span>
            <span>{loading ? t('import.parsing') : t('import.click')}</span>
          </button>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept={acceptAttr}
          className="hidden"
          onChange={handleFileChange}
        />

        {status && (
          <p className="text-xs text-success bg-success-bg rounded-xl px-3 py-2 break-words">
            {status}
          </p>
        )}

        {error && (
          <p className="text-xs text-danger bg-danger-bg border border-danger-line rounded-xl px-3 py-2 break-words">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}
