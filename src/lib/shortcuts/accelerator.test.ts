import { describe, expect, it } from 'vitest';
import {
  eventKeyName,
  formatAccelerator,
  isPlainKey,
  matchesAccelerator,
  parseAccelerator,
  type KeyLabels,
} from './accelerator';

const DE: KeyLabels = {
  ctrl: 'Strg',
  alt: 'Alt',
  shift: 'Umschalt',
  meta: 'Win',
  space: 'Leertaste',
  enter: 'Eingabe',
  escape: 'Esc',
  delete: 'Entf',
};

function key(init: Partial<KeyboardEvent> & { key: string }) {
  return {
    code: '',
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    ...init,
  } as KeyboardEvent;
}

describe('parseAccelerator', () => {
  it('reads modifiers and key', () => {
    expect(parseAccelerator('Cmd+Shift+I')).toEqual({
      meta: true,
      ctrl: false,
      alt: false,
      shift: true,
      key: 'I',
    });
    expect(parseAccelerator('Ctrl+Alt+Equal').alt).toBe(true);
  });

  it('rejects unknown modifiers', () => {
    expect(() => parseAccelerator('Hyper+K')).toThrow(/unknown modifier/);
  });
});

describe('matchesAccelerator', () => {
  it('matches letters by their printed character (QWERTZ-safe)', () => {
    // German layout: the key labelled Z sends code KeyY.
    expect(
      matchesAccelerator(
        key({ key: 'z', code: 'KeyY', ctrlKey: true }),
        parseAccelerator('Ctrl+Z'),
      ),
    ).toBe(true);
  });

  it('requires exact modifiers', () => {
    const acc = parseAccelerator('Ctrl+S');
    expect(matchesAccelerator(key({ key: 's', ctrlKey: true, shiftKey: true }), acc)).toBe(false);
    expect(matchesAccelerator(key({ key: 's', metaKey: true }), acc)).toBe(false);
  });

  it('ignores Shift for punctuation typed with Shift on some layouts', () => {
    // "/" is Shift+7 on German keyboards.
    expect(
      matchesAccelerator(
        key({ key: '/', ctrlKey: true, shiftKey: true }),
        parseAccelerator('Ctrl+Slash'),
      ),
    ).toBe(true);
    expect(
      matchesAccelerator(key({ key: '+', ctrlKey: true }), parseAccelerator('Ctrl+Equal')),
    ).toBe(true);
  });

  it('falls back to the physical key when ⌥ changes the character on macOS', () => {
    expect(
      matchesAccelerator(
        key({ key: 'ˆ', code: 'KeyI', altKey: true, metaKey: true }),
        parseAccelerator('Alt+Cmd+I'),
      ),
    ).toBe(true);
  });

  it('maps special keys', () => {
    expect(eventKeyName(key({ key: ' ' }))).toBe('Space');
    expect(eventKeyName(key({ key: 'ArrowLeft' }))).toBe('Left');
    expect(eventKeyName(key({ key: 'F11' }))).toBe('F11');
  });
});

describe('formatAccelerator', () => {
  it('uses macOS symbols in the order ⌃⌥⇧⌘', () => {
    expect(formatAccelerator(parseAccelerator('Cmd+Shift+I'), 'macos', DE)).toBe('⇧⌘I');
    expect(formatAccelerator(parseAccelerator('Ctrl+Cmd+S'), 'macos', DE)).toBe('⌃⌘S');
    expect(formatAccelerator(parseAccelerator('Alt+Cmd+Equal'), 'macos', DE)).toBe('⌥⌘=');
    expect(formatAccelerator(parseAccelerator('Cmd+Enter'), 'macos', DE)).toBe('⌘↩');
  });

  it('spells out modifiers on Windows/Linux in the UI language', () => {
    expect(formatAccelerator(parseAccelerator('Ctrl+Shift+I'), 'windows', DE)).toBe(
      'Strg+Umschalt+I',
    );
    expect(formatAccelerator(parseAccelerator('Ctrl+Alt+Down'), 'linux', DE)).toBe('Strg+Alt+↓');
    expect(formatAccelerator(parseAccelerator('Space'), 'windows', DE)).toBe('Leertaste');
  });
});

describe('isPlainKey', () => {
  it('treats unmodified keys as text, function keys as shortcuts', () => {
    expect(isPlainKey(parseAccelerator('K'))).toBe(true);
    expect(isPlainKey(parseAccelerator('Space'))).toBe(true);
    expect(isPlainKey(parseAccelerator('F11'))).toBe(false);
    expect(isPlainKey(parseAccelerator('Ctrl+K'))).toBe(false);
  });
});
