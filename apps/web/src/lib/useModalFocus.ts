import { useEffect } from 'react';
import type { RefObject } from 'react';

const focusable = 'button, input:not([type="hidden"]), select, textarea, a[href], summary, [tabindex]';

export function useModalFocus(ref: RefObject<HTMLElement | null>, open: boolean, fallbackId = 'view') {
  useEffect(() => {
    const panel = ref.current;
    if (!open || !panel) return;

    const previous = document.activeElement;
    const controls = () => Array.from(panel.querySelectorAll<HTMLElement>(focusable)).filter(
      (element) => element.tabIndex >= 0 && !element.matches(':disabled') && element.getClientRects().length > 0,
    );
    const initial = panel.querySelector<HTMLElement>('[data-dialog-initial-focus]') ?? controls()[0] ?? panel;
    initial.focus({ preventScroll: true });

    const containTab = (event: KeyboardEvent) => {
      if (event.key !== 'Tab') return;
      const items = controls();
      const first = items[0];
      const last = items[items.length - 1];
      const boundary = event.shiftKey ? first : last;

      if (!first || document.activeElement === panel || document.activeElement === boundary ||
          !panel.contains(document.activeElement)) {
        event.preventDefault();
        ((event.shiftKey ? last : first) ?? panel).focus();
      }
    };

    document.addEventListener('keydown', containTab);
    return () => {
      document.removeEventListener('keydown', containTab);
      const fallback = document.getElementById(fallbackId) ?? document.getElementById('view');
      const target = previous instanceof HTMLElement && previous !== document.body &&
        previous.isConnected && previous.getClientRects().length > 0 ? previous : fallback;
      target?.focus({ preventScroll: true });
    };
  }, [ref, open, fallbackId]);
}
