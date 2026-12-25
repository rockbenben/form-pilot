/**
 * The month box and the values it cannot show.
 *
 * `<input type="month">` only renders `YYYY-MM`. The importer's
 * `normaliseDate()` turns `2018.09` into that, but leaves 「2018年9月」 as
 * `2018-9月`, a bare year as `2018`, and `Sep 2018` untouched — so those stored
 * values arrive at a control that displays them as an empty box, which reads as
 * "the import lost my dates".
 *
 * The rule kept here (not in the component) so it is testable: show the raw
 * text beside the box instead of hiding it, and do not let the box's own
 * emptiness write back over a value the user never removed.
 */
const MONTH_VALUE = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Is this stored value something the picker can render? (Empty is renderable.) */
export function monthShows(value: string): boolean {
  return !value || MONTH_VALUE.test(value);
}

/** What to put in the box's `value`: nothing it cannot display. */
export function monthBoxValue(value: string): string {
  return monthShows(value) ? (value ?? '') : '';
}

/**
 * Should this write from the box reach storage?
 *
 * `stored` is what the record holds now, `next` what the box reports. An empty
 * `next` while a non-empty, unrenderable value is stored is the browser's own
 * clear affordance firing against a value the user is looking at in the echo
 * line — dropping it would be silent data loss. Every other write goes through,
 * including the explicit clear button, which passes `clearing`.
 */
export function acceptsMonthWrite(stored: string, next: string, clearing = false): boolean {
  if (next !== '') return true;
  return clearing || monthShows(stored);
}
