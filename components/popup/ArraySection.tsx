import React, { useState } from 'react';
import { useI18n } from '@/lib/i18n';
import { ChevronDownIcon, CloseIcon, PlusIcon } from '@/lib/ui/icons';

interface ArraySectionProps<T> {
  items: T[];
  onUpdate: (items: T[]) => void;
  renderItem: (item: T, onChange: (patch: Partial<T>) => void) => React.ReactNode;
  createEmpty: () => T;
  getTitle: (item: T, index: number) => string;
}

export default function ArraySection<T>({
  items,
  onUpdate,
  renderItem,
  createEmpty,
  getTitle,
}: ArraySectionProps<T>) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState<number | null>(items.length > 0 ? 0 : null);
  // Deleting one entry stays reversible right where it happened. A confirm
  // dialog is more friction than a single row is worth, and the 「× turns into ?
  // for three seconds」 trick this file considered is a confirmation nobody could
  // read — so the row says what went away and offers 撤销.
  const [undo, setUndo] = useState<{ item: T; index: number } | null>(null);

  const handleAdd = () => {
    const newItems = [...items, createEmpty()];
    onUpdate(newItems);
    setExpanded(newItems.length - 1);
  };

  const handleDelete = (index: number) => {
    const removed = items[index];
    const newItems = items.filter((_, i) => i !== index);
    onUpdate(newItems);
    setUndo({ item: removed, index });
    if (expanded === index) {
      setExpanded(newItems.length > 0 ? Math.max(0, index - 1) : null);
    } else if (expanded !== null && expanded > index) {
      setExpanded(expanded - 1);
    }
  };

  const handleUndo = () => {
    if (!undo) return;
    const next = [...items];
    next.splice(Math.min(undo.index, next.length), 0, undo.item);
    onUpdate(next);
    setUndo(null);
  };

  const handleChange = (index: number, patch: Partial<T>) => {
    const newItems = items.map((item, i) =>
      i === index ? { ...item, ...patch } : item,
    );
    onUpdate(newItems);
  };

  const toggleExpand = (index: number) => {
    setExpanded(expanded === index ? null : index);
  };

  return (
    <div className="space-y-2">
      {items.map((item, index) => (
        <div key={index} className="border border-line rounded-lg bg-sunken">
          <div className="flex items-stretch">
            {/* The header was a div with onClick: it joined no Tab order and
                announced no expanded state, which made the whole accordion
                mouse-only. */}
            <button
              type="button"
              onClick={() => toggleExpand(index)}
              aria-expanded={expanded === index}
              className="fp-focus flex-1 min-w-0 flex items-center gap-2 px-3 py-2 text-start text-xs text-ink hover:bg-fill transition-colors"
            >
              <span className="truncate flex-1">{getTitle(item, index)}</span>
              <ChevronDownIcon
                size={16}
                style={{
                  color: 'var(--fp-ink2)',
                  transform: expanded === index ? 'rotate(180deg)' : undefined,
                }}
              />
            </button>
            <button
              type="button"
              onClick={() => handleDelete(index)}
              aria-label={`${t('array.delete')}：${getTitle(item, index)}`}
              title={t('array.delete')}
              className="fp-focus w-9 h-9 inline-flex items-center justify-center rounded-full text-ink2 hover:text-danger hover:bg-danger-bg transition-colors"
            >
              <CloseIcon size={15} />
            </button>
          </div>
          {expanded === index && (
            <div className="px-3 pb-3 pt-1 border-t border-line">
              {renderItem(item, (patch) => handleChange(index, patch))}
            </div>
          )}
        </div>
      ))}

      {undo && (
        <div className="flex items-center justify-between gap-3 border border-line rounded-lg bg-fill px-3 py-2 text-xs text-ink">
          <span className="truncate">{t('array.deleted', { name: getTitle(undo.item, undo.index) })}</span>
          <button
            type="button"
            onClick={handleUndo}
            className="fp-focus shrink-0 font-medium text-link hover:underline"
          >
            {t('dialog.undo')}
          </button>
        </div>
      )}

      <button
        type="button"
        onClick={handleAdd}
        className="fp-focus w-full py-1.5 text-xs text-ink2 border border-dashed border-line rounded-lg hover:border-primary hover:text-link transition-colors inline-flex items-center justify-center gap-1.5"
      >
        <PlusIcon size={14} />{t('array.add')}
      </button>
    </div>
  );
}
