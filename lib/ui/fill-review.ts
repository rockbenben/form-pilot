import type { FillResult, FillResultItem } from '@/lib/engine/adapters/types';

interface ReviewItem extends Pick<FillResultItem, 'label' | 'resumePath'> {
  index: number;
  status: 'uncertain' | 'empty';
  canLocate: boolean;
}

export type FillSummary = Pick<FillResult, 'filled' | 'uncertain' | 'empty' | 'unrecognized'> & {
  attentionItems: ReviewItem[];
};

export function summarizeFill({ filled, uncertain, empty, unrecognized, items }: FillResult): FillSummary {
  const attentionItems: ReviewItem[] = [];
  items.forEach(({ status, label, resumePath, element }, index) => {
    if (status === 'uncertain' || status === 'empty') {
      attentionItems.push({ index, label: label || resumePath, status, resumePath, canLocate: Boolean(element) });
    }
  });
  return { filled, uncertain, empty, unrecognized, attentionItems };
}

export function groupReview(items: readonly ReviewItem[]) {
  return (['uncertain', 'empty'] as const).map((status) => ({
    status,
    title: status === 'uncertain' ? 'toolbar.uncertain' : 'toolbar.empty',
    items: items.filter((item) => item.status === status),
  })).filter((group) => group.items.length > 0);
}

export function locateField(element?: Element): boolean {
  if (!(element instanceof HTMLElement) || !element.isConnected) return false;
  element.focus({ preventScroll: true });
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  element.scrollIntoView?.({ behavior: reducedMotion ? 'instant' : 'smooth', block: 'center' });
  return true;
}
