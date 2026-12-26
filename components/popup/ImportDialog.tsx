import React, { useState } from 'react';
import { useI18n } from '@/lib/i18n';
import Dialog from './Dialog';
import DropImportZone from './DropImportZone';

interface Props {
  onClose: () => void;
  onImport: (file: File) => Promise<string | null>;
}

export default function ImportDialog({ onClose, onImport }: Props) {
  const { t } = useI18n();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleFile(file: File) {
    setLoading(true);
    setError('');
    try {
      const message = await onImport(file);
      if (message) setError(message);
      else onClose();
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
          className="fp-focus px-4 py-1.5 rounded-full text-xs font-medium text-ink hover:bg-fill transition-colors"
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
      </div>
    </Dialog>
  );
}
