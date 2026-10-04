import { useId, useState } from 'react';
import React from 'react';
import { PRESENT, isPresent } from '@/lib/present-date';
import { acceptsMonthWrite, monthBoxValue, monthShows } from '@/lib/ui/month-value';
import { CloseIcon } from '@/lib/ui/icons';
import { useI18n } from '@/lib/i18n';

// ─── Base field styles ────────────────────────────────────────────────────────
// The box itself (fill, radius, placeholder colour, focus ring) is `.fp-input`
// in lib/ui/page-tokens.css — one definition for every surface, because three
// copies of the same input had drifted into three different backgrounds.

const labelBase = 'block text-xs font-medium text-ink2 mb-1';

// ─── FormField ────────────────────────────────────────────────────────────────

interface FormFieldProps {
  label: string;
  value: string | number;
  onChange: (value: string) => void;
  type?: 'text' | 'date' | 'number' | 'textarea' | 'month';
  placeholder?: string;
  rows?: number;
  /**
   * Values to offer as the user types. Rendered as a `<datalist>`, so the field
   * stays a free-text box: a suggested value is never a required one.
   */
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
    <div className="mb-3">
      {/* A field that is the only one in its group would otherwise print the
          group's heading twice. Pass an empty label to let the heading speak. */}
      {label ? <label htmlFor={fieldId} className={labelBase}>{label}</label> : null}
      {type === 'textarea' ? (
        <textarea
          id={fieldId}
          className="fp-input resize-none"
          value={value as string}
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
            value={value as string}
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

  const addTag = () => {
    const trimmed = input.trim();
    if (trimmed && !tags.includes(trimmed)) {
      onChange([...tags, trimmed]);
    }
    setInput('');
  };

  const removeTag = (index: number) => {
    onChange(tags.filter((_, i) => i !== index));
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addTag();
    }
  };

  return (
    <div className="mb-3">
      <label htmlFor={fieldId} className={labelBase}>{label}</label>
      <div className="flex flex-wrap gap-1 mb-1">
        {tags.map((tag, i) => (
          <span
            key={i}
            className="flex items-center gap-1 px-2 py-0.5 bg-tint text-link rounded-lg text-xs"
          >
            {tag}
            <button
              type="button"
              onClick={() => removeTag(i)}
              aria-label={`${t('array.delete')}：${tag}`}
              title={t('array.delete')}
              className="fp-focus w-6 h-6 inline-flex items-center justify-center rounded-full text-link hover:text-danger hover:bg-danger-bg transition-colors"
            >
              <CloseIcon size={12} />
            </button>
          </span>
        ))}
      </div>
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

/**
 * The year-month box, plus the echo of a value it cannot render.
 *
 * The importer normalises `2018.09` but not 「2018年9月」, a bare year, or
 * `Sep 2018`; a `<input type="month">` shows all of those as an empty box, so
 * the record looks like it lost its dates and the next interaction with the box
 * can write the emptiness back. The raw text is echoed under the box instead,
 * and only an explicit clear drops it — see `lib/ui/month-value.ts`.
 */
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
            className="fp-focus rounded-full px-2 py-1 text-danger hover:bg-danger-bg transition-colors"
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
    <div className="mb-3">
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

/**
 * An end date that can also say "still here".
 *
 * A plain `<input type="month">` silently drops any value that is not a real
 * month, so the PRESENT sentinel an import writes for 「…-至今」 rendered as an
 * empty box. Nothing said the value existed, and the next edit to that entry
 * wrote the empty box back over it.
 *
 * Ticking the box stores the sentinel and takes the month input away, because
 * an entry cannot be both current and ended. Unticking restores an empty month
 * input rather than a stale date, so the user states the end date rather than
 * inheriting one.
 */
export function EndDateField({ label, presentLabel, value, onChange }: EndDateFieldProps) {
  const current = isPresent(value);
  return (
    <div className="mb-3">
      <div className="flex items-baseline justify-between gap-2 mb-1">
        <label className={labelBase + ' mb-0'}>{label}</label>
        <label className="flex min-h-6 items-center gap-1.5 py-1 text-xs text-ink2 cursor-pointer">
          <input
            type="checkbox"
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

/**
 * A titled run of related fields.
 *
 * Basic Info was 21 inputs in one undifferentiated stack — identity, contact,
 * current job status, the pitch, and links all at the same weight, so finding
 * one field meant reading all of them.
 */
export function FieldGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-6">
      <h3 className="fp-caps mb-2.5 pb-1.5 border-b border-line">
        {title}
      </h3>
      {children}
    </section>
  );
}
