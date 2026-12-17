import { useCallback, useEffect, useRef, type RefObject } from 'react';

export function useDatePopoverFocus(
  open: boolean,
  setOpen: (open: boolean) => void,
  trigger: RefObject<HTMLButtonElement | null>,
  wrapper: RefObject<HTMLDivElement | null>,
) {
  const close = useCallback(() => {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }, [setOpen, trigger]);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      if (!wrapper.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') close();
    }
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, close, setOpen, wrapper]);

  return close;
}

export function useMobileFilterFocus(
  open: boolean,
  setOpen: (open: boolean) => void,
  trigger: RefObject<HTMLButtonElement | null>,
) {
  const sheet = useRef<HTMLDivElement>(null);
  const close = useCallback(() => {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }, [setOpen, trigger]);

  useEffect(() => {
    const dialog = sheet.current;
    if (!open || !dialog) return;

    const controls = () =>
      Array.from(
        dialog.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled)'),
      );
    controls()[0]?.focus({ preventScroll: true });

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
        return;
      }
      if (event.key !== 'Tab') return;
      const active = document.activeElement;
      const buttons = controls();
      const first = buttons[0];
      const last = buttons.at(-1);
      if (!first || !last) return;
      if (!dialog?.contains(active) || active === (event.shiftKey ? first : last)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, close]);

  return { sheet, close };
}
