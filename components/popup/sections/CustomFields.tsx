import React, { useLayoutEffect, useRef } from 'react';
import type { CustomField } from '@/lib/storage/types';
import { useI18n } from '@/lib/i18n';
import { CloseIcon, PlusIcon } from '@/lib/ui/icons';

interface CustomFieldsProps {
  data: CustomField[];
  onChange: (items: CustomField[]) => void;
}

export default function CustomFieldsSection({ data, onChange }: CustomFieldsProps) {
  const { t } = useI18n();

  const rows = data.length ? data : [{ key: '', value: '' }];
  const newKey = useRef<HTMLInputElement>(null);
  const focusNext = useRef(false);
  useLayoutEffect(() => {
    if (!focusNext.current) return;
    focusNext.current = false;
    newKey.current?.focus();
  }, [data.length]);

  const handleAdd = () => {
    focusNext.current = true;
    onChange([...data, { key: '', value: '' }]);
  };

  const handleDelete = (index: number) => {
    onChange(data.filter((_, i) => i !== index));
  };

  const handleChange = (index: number, field: keyof CustomField, value: string) => {
    onChange(
      rows.map((item, i) =>
        i === index ? { ...item, [field]: value } : item,
      ),
    );
  };

  return (
    <div className="space-y-3">
      <div className="fp-card p-4 space-y-2.5">
        <p className="text-xs text-ink2">{t('custom.description')}</p>
        {rows.map((item, index) => (
          <div key={index} className="grid sm:grid-cols-[2fr_3fr] gap-2">
            <input
              type="text"
              className="fp-input min-w-0 text-sm"
              ref={index === rows.length - 1 ? newKey : undefined}
              value={item.key}
              onChange={(e) => handleChange(index, 'key', e.target.value)}
              aria-label={t('custom.key')}
              placeholder={t('custom.key')}
            />
            <div className="flex items-center gap-2 min-w-0">
              <input
                type="text"
                className="fp-input min-w-0 flex-1 text-sm"
                value={item.value}
                onChange={(e) => handleChange(index, 'value', e.target.value)}
                aria-label={t('custom.value')}
                placeholder={t('custom.value')}
              />
              <button
                type="button"
                disabled={!data.length}
                onClick={() => handleDelete(index)}
                className="fp-focus disabled:invisible w-8 h-8 shrink-0 inline-flex items-center justify-center rounded-full text-ink2 hover:text-danger hover:bg-danger-bg transition-colors"
                aria-label={`${t('array.delete')}：${item.key || t('custom.key')}`}
                title={t('array.delete')}
              >
                <CloseIcon size={15} />
              </button>
            </div>
          </div>
        ))}
      </div>

      <button
        type="button"
        disabled={!data.length}
        onClick={handleAdd}
        className="fp-focus disabled:hidden w-full py-2.5 text-sm font-medium text-ink2 border border-dashed border-line rounded-xl bg-canvas hover:border-primary hover:bg-tint/40 hover:text-link transition-colors inline-flex items-center justify-center gap-1.5"
      >
        <PlusIcon size={15} />{t('custom.add')}
      </button>
    </div>
  );
}
