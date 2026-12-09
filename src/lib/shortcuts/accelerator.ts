import type { UiPlatform } from '@/lib/platform';

/**
 * Shortcuts are written as Tauri accelerator strings ("Cmd+Shift+I",
 * "Ctrl+Alt+Equal"), so the same value feeds the native menu, the keydown
 * handler and the shortcut overview (plan D18).
 */
export interface Accelerator {
  meta: boolean;
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  /** Canonical key name, e.g. `I`, `Comma`, `Left`, `Space`, `F11`. */
  key: string;
}

const MODIFIERS: Record<string, keyof Omit<Accelerator, 'key'>> = {
  cmd: 'meta',
  command: 'meta',
  super: 'meta',
  meta: 'meta',
  ctrl: 'ctrl',
  control: 'ctrl',
  alt: 'alt',
  option: 'alt',
  shift: 'shift',
};

/** Keys whose `KeyboardEvent.key` differs from the canonical name. */
const EVENT_KEY_TO_NAME: Record<string, string> = {
  ',': 'Comma',
  '.': 'Period',
  '/': 'Slash',
  '=': 'Equal',
  '+': 'Equal',
  '-': 'Minus',
  ' ': 'Space',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  Esc: 'Escape',
  Del: 'Delete',
};

/** Punctuation is typed with Shift on many layouts ("/" is ⇧7 on German keyboards). */
const SHIFT_INSENSITIVE = new Set(['Comma', 'Period', 'Slash', 'Equal', 'Minus']);

export function parseAccelerator(text: string): Accelerator {
  const parts = text.split('+').map((p) => p.trim());
  const key = parts.pop();
  if (!key) throw new Error(`empty accelerator: "${text}"`);
  const acc: Accelerator = { meta: false, ctrl: false, alt: false, shift: false, key };
  for (const part of parts) {
    const modifier = MODIFIERS[part.toLowerCase()];
    if (!modifier) throw new Error(`unknown modifier "${part}" in "${text}"`);
    acc[modifier] = true;
  }
  return acc;
}

/** Canonical key name of a keyboard event. */
export function eventKeyName(event: Pick<KeyboardEvent, 'key' | 'code'>): string {
  const mapped = EVENT_KEY_TO_NAME[event.key];
  if (mapped) return mapped;
  if (event.key.length === 1) return event.key.toUpperCase();
  return event.key;
}

type KeyEventLike = Pick<
  KeyboardEvent,
  'key' | 'code' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey'
>;

/** Whether `event` triggers `acc` (layout-aware: letters by their printed character). */
export function matchesAccelerator(event: KeyEventLike, acc: Accelerator): boolean {
  if (event.metaKey !== acc.meta || event.ctrlKey !== acc.ctrl || event.altKey !== acc.alt) {
    return false;
  }
  if (!SHIFT_INSENSITIVE.has(acc.key) && event.shiftKey !== acc.shift) return false;
  if (eventKeyName(event) === acc.key) return true;
  // ⌥ turns letters into other characters on macOS (⌥I = ˆ); fall back to the
  // physical key for letters and digits in that case.
  if (event.altKey && /^[A-Z0-9]$/.test(acc.key)) {
    return event.code === `Key${acc.key}` || event.code === `Digit${acc.key}`;
  }
  return false;
}

/** Labels for modifier and special keys, from i18n (`keys.*`). */
export interface KeyLabels {
  ctrl: string;
  alt: string;
  shift: string;
  meta: string;
  space: string;
  enter: string;
  escape: string;
  delete: string;
}

const MAC_SYMBOLS: Record<string, string> = {
  Comma: ',',
  Period: '.',
  Slash: '/',
  Equal: '=',
  Minus: '−',
  Left: '←',
  Right: '→',
  Up: '↑',
  Down: '↓',
  Enter: '↩',
  Escape: '⎋',
  Delete: '⌫',
  Home: '↖',
  End: '↘',
};

const OTHER_SYMBOLS: Record<string, string> = {
  Comma: ',',
  Period: '.',
  Slash: '/',
  Equal: '=',
  Minus: '−',
  Left: '←',
  Right: '→',
  Up: '↑',
  Down: '↓',
};

function keyLabel(key: string, platform: UiPlatform, labels: KeyLabels): string {
  if (key === 'Space') return labels.space;
  if (platform !== 'macos') {
    if (key === 'Enter') return labels.enter;
    if (key === 'Escape') return labels.escape;
    if (key === 'Delete') return labels.delete;
    return OTHER_SYMBOLS[key] ?? key;
  }
  return MAC_SYMBOLS[key] ?? key;
}

/**
 * Human-readable shortcut: macOS "⇧⌘I" (modifier order ⌃⌥⇧⌘, plan §3.8),
 * Windows/Linux "Strg+Umschalt+I" / "Ctrl+Shift+I".
 */
export function formatAccelerator(acc: Accelerator, platform: UiPlatform, labels: KeyLabels) {
  const key = keyLabel(acc.key, platform, labels);
  if (platform === 'macos') {
    return `${acc.ctrl ? '⌃' : ''}${acc.alt ? '⌥' : ''}${acc.shift ? '⇧' : ''}${acc.meta ? '⌘' : ''}${key}`;
  }
  const parts = [
    acc.ctrl && labels.ctrl,
    acc.meta && labels.meta,
    acc.alt && labels.alt,
    acc.shift && labels.shift,
    key,
  ];
  return parts.filter(Boolean).join('+');
}

/** Function keys (F1–F24) act like modified shortcuts. */
function isFunctionKey(key: string): boolean {
  return /^F\d{1,2}$/.test(key);
}

/**
 * Plain keys (Space, K, T, Shift+letter) are typed text: they only act outside
 * text fields and never become menu accelerators.
 */
export function isPlainKey(acc: Accelerator): boolean {
  return !acc.meta && !acc.ctrl && !acc.alt && !isFunctionKey(acc.key);
}
