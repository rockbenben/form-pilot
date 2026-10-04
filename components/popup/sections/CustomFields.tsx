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
    <div>
      <div className="space-y-2">
        {data.map((item, index) => (
          <div key={index} className="flex items-center gap-2">
            <input
              type="text"
              className="fp-input w-28 shrink-0 text-xs" 
              value={item.key}
              onChange={(e) => handleChange(index, 'key', e.target.value)}
              placeholder={t('custom.key')}
            />
            <input
              type="text"
              className="fp-input flex-1 text-xs" 
              value={item.value}
              onChange={(e) => handleChange(index, 'value', e.target.value)}
              placeholder={t('custom.value')}
            />
            <button
              type="button"
              onClick={() => handleDelete(index)}
              className="fp-focus w-6 h-6 shrink-0 inline-flex items-center justify-center rounded-full text-ink2 hover:text-danger hover:bg-danger-bg transition-colors"
              aria-label={`${t('array.delete')}：${item.key || t('custom.key')}`}
              title={t('array.delete')}
            >
              <CloseIcon size={14} />
            </button>
          </div>
        ))}
      </div>
      <button
        type="button"
        onClick={handleAdd}
        className="fp-focus mt-2 w-full py-1.5 text-xs text-ink2 border border-dashed border-line rounded-lg hover:border-primary hover:text-link transition-colors inline-flex items-center justify-center gap-1.5"
      >
        <PlusIcon size={14} />{t('custom.add')}
      </button>
    </div>
  );
}
