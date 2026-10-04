import { useEffect } from 'react';

/**
 * Keyboard behaviour Chrome's own menus have: Escape closes and hands focus
 * back to the button that opened it, Up/Down walk the items.
 *
 * Every injected surface lives in a shadow root, so the listener sits on the
 * window (keydown is composed and reaches it) and focus moves inside the same
 * root. `getOpener` defaults to the toggle that says it is expanded, which is
 * how both menus find their button without threading refs through the mount.
 */
export function useMenuKeys(
  root: React.MutableRefObject<HTMLElement | null>,
  onClose: () => void,
  getOpener?: () => HTMLElement | null,
): void {
  useEffect(() => {
    const findOpener = getOpener
      ?? (() => {
        const el = root.current;
        const scope = (el?.getRootNode?.() ?? document) as ShadowRoot | Document;
        return scope.querySelector<HTMLElement>('[aria-expanded="true"]');
      });

    const onKey = (e: KeyboardEvent) => {
      const el = root.current;
      if (!el) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        findOpener()?.focus();
        return;
      }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      const items = [...el.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])')];
      if (!items.length) return;
      e.preventDefault();
      const scope = (el.getRootNode?.() ?? document) as ShadowRoot | Document;
      const active = scope.activeElement as HTMLElement | null;
      const i = active ? items.indexOf(active) : -1;
      const next = e.key === 'ArrowDown'
        ? items[(i + 1) % items.length]
        : items[(i - 1 + items.length) % items.length];
      next.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [root, onClose, getOpener]);
}
