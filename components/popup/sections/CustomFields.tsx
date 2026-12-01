import React from 'react';
import type { CustomField } from '@/lib/storage/types';
import { useI18n } from '@/lib/i18n';
import { CloseIcon, PlusIcon } from '@/lib/ui/icons';

interface CustomFieldsProps {
  data: CustomField[];
  onChange: (items: CustomField[]) => void;
}

export default function CustomFieldsSection({ data, onChange }: CustomFieldsProps) {
  const { t } = useI18n();

  const handleAdd = () => {
    onChange([...data, { key: '', value: '' }]);
  };

  const handleDelete = (index: number) => {
    onChange(data.filter((_, i) => i !== index));
  };

  const handleChange = (index: number, field: keyof CustomField, value: string) => {
    onChange(
      data.map((item, i) =>
        i === index ? { ...item, [field]: value } : item,
      ),
    );
  };

  return (
    <div className="space-y-3">
      {data.length === 0 ? (
        <div className="fp-card p-6 text-center text-sm text-ink2">
          {t('array.empty')}
        </div>
      ) : (
        <div className="fp-card p-4 space-y-2.5">
          {data.map((item, index) => (
            <div key={index} className="flex flex-col sm:flex-row sm:items-center gap-2">
              <input
                type="text"
                className="fp-input sm:w-2/5 shrink-0 text-sm"
                value={item.key}
                onChange={(e) => handleChange(index, 'key', e.target.value)}
                placeholder={t('custom.key')}
              />
              <div className="flex flex-1 items-center gap-2 min-w-0">
                <input
                  type="text"
                  className="fp-input flex-1 text-sm"
                  value={item.value}
                  onChange={(e) => handleChange(index, 'value', e.target.value)}
                  placeholder={t('custom.value')}
                />
                <button
                  type="button"
                  onClick={() => handleDelete(index)}
                  className="fp-focus w-8 h-8 shrink-0 inline-flex items-center justify-center rounded-full text-ink2 hover:text-danger hover:bg-danger-bg transition-colors"
                  aria-label={`${t('array.delete')}：${item.key || t('custom.key')}`}
                  title={t('array.delete')}
                >
                  <CloseIcon size={15} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <button
        type="button"
        onClick={handleAdd}
        className="fp-focus w-full py-2.5 text-sm font-medium text-ink2 border border-dashed border-line rounded-xl bg-canvas hover:border-primary hover:bg-tint/40 hover:text-link transition-colors inline-flex items-center justify-center gap-1.5"
      >
        <PlusIcon size={15} />{t('custom.add')}
      </button>
    </div>
  );
}
