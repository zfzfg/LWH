/**
 * Shared look of dropdown and context menus: native-like rows, ink highlight
 * with white text (like macOS/Windows menus), shortcuts right-aligned.
 */
export const menuContentClass =
  'z-50 min-w-44 max-w-[calc(100vw-16px)] overflow-x-hidden overflow-y-auto overscroll-contain rounded-panel border border-line bg-overlay p-1 text-body text-fg-1 shadow-overlay';

export const menuItemClass =
  'relative flex h-7 cursor-default items-center gap-2 rounded-[5px] px-2 outline-none select-none ' +
  'data-[highlighted]:bg-ink-strong data-[highlighted]:text-on-ink ' +
  'data-[disabled]:pointer-events-none data-[disabled]:opacity-45 ' +
  '[&_svg]:size-4 [&_svg]:shrink-0';

export const menuSeparatorClass = 'my-1 h-px bg-line';

export const menuLabelClass = 'px-2 py-1 text-footnote font-semibold text-fg-2';

export const menuShortcutClass =
  'ml-auto pl-6 font-mono text-caption tracking-wide text-fg-3 tabular group-data-[highlighted]:text-on-ink';
