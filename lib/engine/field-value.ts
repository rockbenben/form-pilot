import { readElementValue } from '@/lib/capture/element-value';
import { widget } from './widget';

// Draft serialization uses machine codes, but matching needs the displayed
// answer of the whole widget, even when a different radio owns the selection.
export function fieldValue(el: Element): string {
  return widget(el)?.value ?? readElementValue(el);
}
