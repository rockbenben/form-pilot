import React, { useState } from 'react';
import { importBackupFile, importErrorKey } from '@/lib/import/import-file';
import { useI18n } from '@/lib/i18n';
import Dialog from './Dialog';
import DropImportZone from './DropImportZone';

interface Props {
  onClose: () => void;
  onImported: () => void;
}

export default function ImportDialog({ onClose, onImported }: Props) {
  const { t } = useI18n();
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleFile(file: File) {
    setLoading(true);
    setStatus('');
    setError('');
    try {
      const res = await importBackupFile(file);
      setStatus(`${t('import.success.json')}: "${res.fileName}"`);
      onImported();
    } catch (err) {
      setError(t(importErrorKey(err)));
    } finally {
      setLoading(false);
    }
  }

  return (
    <Dialog
      title={t('import.title')}
      width="w-[400px]"
      dismissLabel={t('import.close')}
      onClose={onClose}
      footer={(
        <button
          type="button"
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
        <p className="text-xs text-ink2 leading-relaxed">{t('dashboard.import.hint')}</p>
        <DropImportZone
          variant="dialog"
          loading={loading}
          title={loading ? t('import.parsing') : t('import.click')}
          error={error}
          onFile={(f) => { void handleFile(f); }}
        />
        {status && (
          <p className="text-xs text-success bg-success-bg rounded-xl px-3 py-2 break-words">{status}</p>
        )}
      </div>
    </Dialog>
  );
}
