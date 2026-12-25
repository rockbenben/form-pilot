import { useId, useState } from 'react';
import React from 'react';
import { PRESENT, isPresent } from '@/lib/present-date';
import { acceptsMonthWrite, monthBoxValue, monthShows } from '@/lib/ui/month-value';
import { CloseIcon } from '@/lib/ui/icons';
import { useI18n } from '@/lib/i18n';

const labelBase = 'block text-xs font-medium text-ink2 mb-1.5';

// ─── FormField ────────────────────────────────────────────────────────────────

interface FormFieldProps {
  label: string;
  value: string | number;
  onChange: (value: string) => void;
  type?: 'text' | 'date' | 'number' | 'textarea' | 'month';
  placeholder?: string;
  rows?: number;
  suggestions?: string[];
}

export function FormField({
  label,
  value,
  onChange,
  type = 'text',
  placeholder,
  rows = 3,
  suggestions,
}: FormFieldProps) {
  const fieldId = useId();
  const listId = useId();
  return (
    <div className="mb-3.5 last:mb-0">
      {label ? <label htmlFor={fieldId} className={labelBase}>{label}</label> : null}
      {type === 'textarea' ? (
        <textarea
          id={fieldId}
          className="fp-input resize-none"
          value={(value ?? '') as string}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          rows={rows}
        />
      ) : (
        <>
          <input
            id={fieldId}
            type={type}
            className="fp-input"
            value={(value ?? '') as string}
            onChange={(e) => onChange(e.target.value)}
            placeholder={placeholder}
            {...(suggestions?.length ? { list: listId } : {})}
          />
          {suggestions?.length ? (
            <datalist id={listId}>
              {suggestions.map((s) => <option key={s} value={s} />)}
            </datalist>
          ) : null}
        </>
      )}
    </div>
  );
}

// ─── TagListField ─────────────────────────────────────────────────────────────

interface TagListFieldProps {
  label: string;
  tags: string[];
  onChange: (tags: string[]) => void;
  placeholder?: string;
}

export function TagListField({
  label,
  tags,
  onChange,
  placeholder,
}: TagListFieldProps) {
  const { t } = useI18n();
  const fieldId = useId();
  const [input, setInput] = useState('');
  const safeTags = Array.isArray(tags) ? tags : [];

  const addTag = () => {
    const trimmed = input.trim();
    if (trimmed && !safeTags.includes(trimmed)) {
      onChange([...safeTags, trimmed]);
    }
    setInput('');
  };

  const removeTag = (index: number) => {
    onChange(safeTags.filter((_, i) => i !== index));
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addTag();
    }
  };

  return (
    <div className="mb-3.5 last:mb-0">
      <label htmlFor={fieldId} className={labelBase}>{label}</label>
      {safeTags.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mb-2">
          {safeTags.map((tag, i) => (
            <span
              key={i}
              className="inline-flex items-center gap-1 ps-2.5 pe-1 py-0.5 bg-tint text-link rounded-full text-xs font-medium"
            >
              <span>{tag}</span>
              <button
                type="button"
                onClick={() => removeTag(i)}
                aria-label={`${t('array.delete')}：${tag}`}
                title={t('array.delete')}
                className="fp-focus w-5 h-5 inline-flex items-center justify-center rounded-full text-link hover:text-danger hover:bg-danger-bg transition-colors"
              >
                <CloseIcon size={11} />
              </button>
            </span>
          ))}
        </div>
      )}
      <input
        id={fieldId}
        type="text"
        className="fp-input"
        value={input}
        onChange={(e) => setInput(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
      />
    </div>
  );
}

// ─── MonthField ───────────────────────────────────────────────────────────────

function MonthBox({ value, onChange, id }: { value: string; onChange: (v: string) => void; id?: string }) {
  const { t } = useI18n();
  const readable = monthShows(value);
  const write = (next: string, clearing = false) => {
    if (acceptsMonthWrite(value, next, clearing)) onChange(next);
  };
  return (
    <>
      <input
        id={id}
        type="month"
        className="fp-input"
        value={monthBoxValue(value)}
        onChange={(e) => write(e.target.value)}
      />
      {!readable && (
        <p className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-ink2">
          <span>{t('field.unreadableValue', { value })}</span>
          <button
            type="button"
            onClick={() => write('', true)}
            className="fp-focus rounded-full px-2 py-0.5 text-danger hover:bg-danger-bg transition-colors"
          >
            {t('field.clearStored')}
          </button>
        </p>
      )}
    </>
  );
}

interface MonthFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
}

export function MonthField({ label, value, onChange }: MonthFieldProps) {
  const fieldId = useId();
  return (
    <div className="mb-3.5 last:mb-0">
      {label ? <label htmlFor={fieldId} className={labelBase}>{label}</label> : null}
      <MonthBox value={value} onChange={onChange} id={fieldId} />
    </div>
  );
}

// ─── EndDateField ─────────────────────────────────────────────────────────────

interface EndDateFieldProps {
  label: string;
  presentLabel: string;
  value: string;
  onChange: (value: string) => void;
}

export function EndDateField({ label, presentLabel, value, onChange }: EndDateFieldProps) {
  const current = isPresent(value);
  return (
    <div className="mb-3.5 last:mb-0">
      <div className="flex items-baseline justify-between gap-2 mb-1.5">
        <label className={labelBase + ' mb-0'}>{label}</label>
        <label className="flex items-center gap-1.5 text-xs text-ink2 cursor-pointer">
          <input
            type="checkbox"
            className="fp-focus"
            checked={current}
            onChange={(e) => onChange(e.target.checked ? PRESENT : '')}
          />
          <span>{presentLabel}</span>
        </label>
      </div>
      {current ? (
        <div className="fp-input text-ink2 select-none">{presentLabel}</div>
      ) : (
        <MonthBox value={value} onChange={onChange} />
      )}
    </div>
  );
}

// ─── FieldGroup ───────────────────────────────────────────────────────────────

export function FieldGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="fp-card p-5 mb-5">
      <h3 className="text-sm font-semibold text-ink mb-4 pb-2.5 border-b border-line">
        {title}
      </h3>
      {children}
    </section>
  );
}
