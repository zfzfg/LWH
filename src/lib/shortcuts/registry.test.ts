import { describe, expect, it } from 'vitest';
import de from '@/i18n/locales/de.json';
import en from '@/i18n/locales/en.json';
import { parseAccelerator } from './accelerator';
import { COMMAND_IDS, commandKeys } from './registry';

function lookup(tree: unknown, path: string): unknown {
  return path
    .split('.')
    .reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], tree);
}

describe('command registry', () => {
  it.each(COMMAND_IDS)('%s has a label in DE and EN', (id) => {
    expect(typeof lookup(de, `commands.${id}`)).toBe('string');
    expect(typeof lookup(en, `commands.${id}`)).toBe('string');
  });

  it('only uses valid accelerators', () => {
    for (const platform of ['macos', 'windows', 'linux'] as const) {
      for (const id of COMMAND_IDS) {
        for (const key of commandKeys(id, platform))
          expect(() => parseAccelerator(key)).not.toThrow();
      }
    }
  });

  it.each(['macos', 'windows'] as const)('has no conflicting shortcuts on %s', (platform) => {
    const seen = new Map<string, string>();
    for (const id of COMMAND_IDS) {
      for (const key of commandKeys(id, platform)) {
        const acc = parseAccelerator(key);
        const norm = JSON.stringify(acc);
        expect(
          seen.get(norm),
          `${key} used by ${String(seen.get(norm))} and ${id}`,
        ).toBeUndefined();
        seen.set(norm, id);
      }
    }
  });

  it('covers the base mapping of plan §3.8', () => {
    expect(commandKeys('app.settings', 'macos')).toEqual(['Cmd+Comma']);
    expect(commandKeys('view.toggleSidebar', 'windows')).toEqual(['Ctrl+B']);
    expect(commandKeys('edit.redo', 'windows')).toEqual(['Ctrl+Y', 'Ctrl+Shift+Z']);
    expect(commandKeys('view.fullscreen', 'windows')).toEqual(['F11']);
    expect(commandKeys('help.shortcuts', 'macos')).toEqual(['Cmd+Slash']);
  });

  it('binds Home/End to the transport start/end commands on every platform', () => {
    for (const platform of ['macos', 'windows', 'linux'] as const) {
      expect(commandKeys('playback.toStart', platform)).toEqual(['Home']);
      expect(commandKeys('playback.toEnd', platform)).toEqual(['End']);
    }
  });

  it('mirrors the editor line bindings per platform (S18)', () => {
    for (const platform of ['macos', 'windows', 'linux'] as const) {
      expect(commandKeys('edit.moveLineUp', platform)).toEqual(['Alt+Up']);
      expect(commandKeys('edit.moveLineDown', platform)).toEqual(['Alt+Down']);
    }
    expect(commandKeys('edit.duplicateLine', 'macos')).toEqual(['Cmd+D']);
    expect(commandKeys('edit.duplicateLine', 'windows')).toEqual(['Ctrl+D']);
    expect(commandKeys('edit.duplicateLine', 'linux')).toEqual(['Ctrl+D']);
  });
});
