/**
 * Tracks whether the user last used the keyboard or a pointer and mirrors it to
 * `<html data-modality>`. Menus and popovers opened from the keyboard skip their
 * animation (plan §3.7 rule 1).
 */
export function trackInputModality(root: HTMLElement = document.documentElement): () => void {
  const onKey = () => {
    root.dataset.modality = 'keyboard';
  };
  const onPointer = () => {
    root.dataset.modality = 'pointer';
  };
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('pointerdown', onPointer, true);
  return () => {
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('pointerdown', onPointer, true);
  };
}

/** Mirrors the native "reduce transparency" setting (macOS) for CSS. */
export function applyReduceTransparency(
  value: boolean | null,
  root: HTMLElement = document.documentElement,
): void {
  if (value === null) delete root.dataset.reduceTransparency;
  else root.dataset.reduceTransparency = String(value);
}

/** Whether the user asked for reduced motion (re-read on every call). */
export function prefersReducedMotion(): boolean {
  return globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
