import { describe, expect, it } from 'vitest';
import { appOwnedKeys, boundKeys, editorKeymap, parseCmKey } from './editor-keymap';

describe('editorKeymap', () => {
  it('parses CodeMirror key names per platform', () => {
    expect(parseCmKey('Shift-Mod-k', 'windows')).toMatchObject({
      ctrl: true,
      shift: true,
      key: 'K',
    });
    expect(parseCmKey('Mod-Alt-ArrowUp', 'macos')).toMatchObject({
      meta: true,
      alt: true,
      key: 'Up',
    });
    expect(parseCmKey('Mod--', 'linux')).toMatchObject({ ctrl: true, key: 'Minus' });
  });

  it.each(['windows', 'linux', 'macos'] as const)(
    'leaves every app-owned shortcut to the app on %s',
    (platform) => {
      const owned = appOwnedKeys(platform);
      const bound = boundKeys(editorKeymap(platform, []), platform);
      expect(bound.filter((key) => owned.has(key))).toEqual([]);
    },
  );

  it('drops the conflicting editor defaults and keeps text basics', () => {
    const windows = new Set(boundKeys(editorKeymap('windows', []), 'windows'));
    // Play/Pause, section jump, bar jump, shortcut overview, stage window, loop.
    for (const key of [
      'ctrl+Enter',
      'ctrl+alt+Up',
      'alt+Left',
      'ctrl+Slash',
      'ctrl+shift+K',
      'ctrl+L',
    ]) {
      expect(windows.has(key)).toBe(false);
    }
    // Text editing and history stay with the editor.
    for (const key of ['ctrl+Z', 'ctrl+Y', 'ctrl+A', 'Enter', 'ctrl+Left']) {
      expect(windows.has(key)).toBe(true);
    }
    // macOS keeps ⌥←/⌥→ as word-wise movement inside text.
    const mac = new Set(boundKeys(editorKeymap('macos', []), 'macos'));
    expect(mac.has('alt+Left')).toBe(true);
    expect(mac.has('meta+Enter')).toBe(false);
  });
});
