type ScrollTarget = { style: { overflow: string } };
const locks = new WeakMap<ScrollTarget, { count: number; overflow: string }>();

// Nested dialogs may unmount parent first; only the last owner restores scrolling.
export function lockScroll(target: ScrollTarget) {
  const state = locks.get(target) ?? { count: 0, overflow: target.style.overflow };
  state.count++;
  locks.set(target, state);
  target.style.overflow = 'hidden';
  let released = false;
  return () => {
    if (released) return;
    released = true;
    state.count--;
    if (!state.count) {
      target.style.overflow = state.overflow;
      locks.delete(target);
    }
  };
}
