import { hashSignatureParts } from './doc-index';
import { isSensitiveLabel } from '@/lib/capture/sensitive';
import type { Step } from '@/lib/storage/fill-session';

const next = /^(?:下一步|上一步|继续|下一页|返回上一步|下一階段|下一頁|繼續|next|continue|previous|back|weiter|zurück|suivant|précédent|siguiente|anterior|次へ|戻る|다음|이전)(?:\s|[›»→]|$)/i;

export function stepControl(target: Element) {
  const button = target.closest('button,a,input[type=submit],input[type=button],[role=button]');
  if (!button) return false;
  const label = button.getAttribute('aria-label') || (button instanceof HTMLInputElement ? button.value : button.textContent);
  return next.test(label?.trim() ?? '') || button.matches('[rel=next],[rel=prev],[data-next-step],[data-prev-step]');
}

export function activeStep(): Step {
  const visible = (el: Element) => !el.closest('[hidden],[aria-hidden=true],[inert]') &&
    (typeof el.checkVisibility !== 'function' || el.checkVisibility());
  const find = (selector: string) => Array.from(document.querySelectorAll(selector)).find(visible);
  const marker = find('[aria-current=step],[data-current-step],[data-step].active,[data-step][aria-selected=true]');
  const panel = find('form[data-step],fieldset[data-step],[data-step]:has(input,textarea,select)');
  const heading = find('form legend,form h1,form h2,form [role=heading]') ?? find('h1,h2');
  const text = (el?: Element) => el?.textContent?.trim().replace(/\s+/g, ' ') ?? '';
  const name = text(heading);
  let id = marker?.getAttribute('data-current-step') || marker?.getAttribute('data-step') ||
    (marker && (text(marker) || marker.id)) || panel?.getAttribute('data-step');
  if (!id && /^(?:第\s*[\d一二三四五六七八九十]+\s*步|步骤|step\s*\d)/i.test(name)) id = name;
  if (!id && Array.from(document.querySelectorAll('form button,form input[type=submit],form [role=button]'))
    .some(el => visible(el) && stepControl(el))) {
    const fields = Array.from(document.querySelectorAll('form input:not([type=hidden],[type=submit],[type=button]),form textarea,form select'))
      .filter(visible).map(el => el.getAttribute('name') || el.getAttribute('aria-label') || el.id).filter(Boolean).sort().join('|');
    id = [name, fields].filter(Boolean).join('|');
  }
  const title = text(marker) || name;
  return {
    key: id ? hashSignatureParts('step', id, '') : '',
    title: title.length <= 80 && !/@|\d{6}/.test(title) && !isSensitiveLabel(title) ? title : '',
  };
}
