const SENSITIVE_PATTERNS: RegExp[] = [
  /id.?card/i,
  /身份证/,
  /bank.?card/i,     // covers bankcard, bank-card, bank_card, bankCard
  /银行卡/,
  /captcha/i,
  /(?:^|[\s_-])(?:otp|cvv|cvc|ssn)(?:$|[\s_-])/i,
  /one[\s_-]*time[\s_-]*(?:code|password)|verification[\s_-]*code|credit[\s_-]*card|card[\s_-]*(?:number|security)|安全码|动态码/i,
  /verify.?code/i,
  /验证码/,
  /password/i,
  /密码/,
  /\bpin\b/i,
];

export const MAX_FIELD_SIZE = 50 * 1024;    // single field value limit
export const MAX_TOTAL_SIZE = 500 * 1024;   // whole-page snapshot limit

/**
 * Returns true if the label/name/placeholder/aria-label text matches any
 * sensitive pattern. Empty/whitespace input returns false.
 */
export function isSensitiveLabel(text: string): boolean {
  if (!text || !text.trim()) return false;
  return SENSITIVE_PATTERNS.some((re) => re.test(text));
}

export function hasProtectedAutocomplete(el: Element): boolean {
  const autocomplete = el.getAttribute('autocomplete') ?? '';
  return /\b(?:one-time-code|cc-\w+|current-password|new-password)\b/i.test(autocomplete);
}

/** Explicit browser credential/payment hints are protected even with label filtering off. */
export function isProtectedControl(el: Element, skipSensitive: boolean, ...labels: (string | null | undefined)[]): boolean {
  if (el.matches('input[type=password],input[type=hidden],input[type=file]') || hasProtectedAutocomplete(el)) return true;
  return skipSensitive && isSensitiveLabel([
    ...labels, el.id, ...['name', 'aria-label', 'placeholder', 'title'].map(k => el.getAttribute(k)),
  ].join(' '));
}
