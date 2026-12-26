import React, { useLayoutEffect, useRef, useState } from 'react';
import { useI18n } from '@/lib/i18n';
import { ChevronDownIcon, CloseIcon, PlusIcon } from '@/lib/ui/icons';

interface ArraySectionProps<T> {
  items: T[];
  onUpdate: (items: T[]) => void;
  renderItem: (item: T, onChange: (patch: Partial<T>) => void) => React.ReactNode;
  createEmpty: () => T;
  getTitle: (item: T, index: number) => string;
  getSubtitle?: (item: T) => string;
  getMeta?: (item: T) => string;
}

export default function ArraySection<T>({
  items,
  onUpdate,
  renderItem,
  createEmpty,
  getTitle,
  getSubtitle,
  getMeta,
}: ArraySectionProps<T>) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState<number | null>(items.length > 0 ? 0 : null);
  const [undo, setUndo] = useState<{ item: T; index: number } | null>(null);
  const openFields = useRef<HTMLDivElement>(null);
  const addedIndex = useRef<number | null>(null);

  useLayoutEffect(() => {
    if (expanded === null || expanded !== addedIndex.current || !openFields.current) return;
    addedIndex.current = null;
    const first = openFields.current.querySelector<HTMLElement>('input:enabled, textarea:enabled, select:enabled');
    first?.focus({ preventScroll: true });
    first?.scrollIntoView?.({ block: 'center' });
  }, [expanded, items.length]);

  const handleAdd = () => {
    const newItems = [...items, createEmpty()];
    addedIndex.current = items.length;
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
    <div className="space-y-3">
      {items.map((item, index) => {
        const isOpen = expanded === index;
        const subtitle = getSubtitle?.(item);
        const meta = getMeta?.(item);
        return (
          <div key={index} className="fp-card overflow-hidden">
            <div className="flex items-center">
              <button
                type="button"
                onClick={() => toggleExpand(index)}
                aria-expanded={isOpen}
                className="fp-focus flex-1 min-w-0 flex items-center gap-3 px-4 py-3.5 text-start hover:bg-sunken/70 transition-colors"
              >
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-semibold text-ink truncate">{getTitle(item, index)}</div>
                  {subtitle && (
                    <div className="text-xs text-ink2 truncate mt-0.5">{subtitle}</div>
                  )}
                </div>
                {meta && (
                  <span className="shrink-0 text-[11px] font-medium text-ink2 bg-fill px-2.5 py-0.5 rounded-full tabular-nums">
                    {meta}
                  </span>
                )}
                <ChevronDownIcon
                  size={16}
                  style={{
                    color: 'var(--fp-ink2)',
                    transform: isOpen ? 'rotate(180deg)' : undefined,
                    transition: 'transform .15s ease',
                  }}
                />
              </button>
              <button
                type="button"
                onClick={() => handleDelete(index)}
                aria-label={`${t('array.delete')}：${getTitle(item, index)}`}
                title={t('array.delete')}
                className="fp-focus w-9 h-9 me-1.5 inline-flex items-center justify-center rounded-full text-ink2 hover:text-danger hover:bg-danger-bg transition-colors shrink-0"
              >
                <CloseIcon size={15} />
              </button>
            </div>
            {isOpen && (
              <div ref={openFields} className="px-4 pb-4 pt-3.5 border-t border-line">
                {renderItem(item, (patch) => handleChange(index, patch))}
              </div>
            )}
          </div>
        );
      })}

      {undo && (
        <div className="flex items-center justify-between gap-3 border border-line rounded-xl bg-canvas px-4 py-2.5 text-xs text-ink shadow-xs">
          <span className="truncate">{t('array.deleted', { name: getTitle(undo.item, undo.index) })}</span>
          <button
            type="button"
            onClick={handleUndo}
            className="fp-focus shrink-0 font-semibold text-link hover:underline"
          >
            {t('dialog.undo')}
          </button>
        </div>
      )}

      <button
        type="button"
        onClick={handleAdd}
        className="fp-focus w-full py-2.5 text-sm font-semibold text-link border border-dashed border-primary/50 rounded-xl bg-tint/40 hover:border-primary hover:bg-tint transition-colors inline-flex items-center justify-center gap-1.5"
      >
        <PlusIcon size={15} />{t('array.add')}
      </button>
    </div>
  );
}
