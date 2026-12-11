import { describe, expect, it } from 'vitest';
import { translate } from '@/i18n';
import type { UiPlatform } from '@/lib/platform';
import { keyLabels } from './format';
import { buildMenuModel, menuCommandIds, resolveMenu, type MenuItemSpec } from './menu-model';
import { COMMAND_IDS, type CommandId } from './registry';

function resolve(platform: UiPlatform, enabled: CommandId[] = [], checked: CommandId[] = []) {
  return resolveMenu(buildMenuModel(platform), {
    platform,
    label: (key) => translate(key, platform === 'macos' ? { context: 'mac' } : undefined),
    keyLabels: keyLabels(),
    isEnabled: (id) => enabled.includes(id),
    isChecked: (id) => checked.includes(id),
    labelKeyFor: (id) => (id === 'view.toggleSidebar' ? 'commands.view.hideSidebar' : undefined),
  });
}

function flatten(items: MenuItemSpec[]): MenuItemSpec[] {
  return items.flatMap((item) =>
    item.type === 'submenu' ? [item, ...flatten(item.items)] : [item],
  );
}

function findItem(items: MenuItemSpec[], id: CommandId) {
  const item = flatten(items).find((i) => i.type === 'item' && i.id === id);
  if (item?.type !== 'item') throw new Error(`${id} not in menu`);
  return item;
}

const titles = (items: MenuItemSpec[]) =>
  items.map((item) => (item.type === 'submenu' ? item.text : '?'));

describe('menu model', () => {
  it('uses the standard order with an app menu on macOS only', () => {
    expect(titles(resolve('macos'))).toEqual([
      'LWH',
      'File',
      'Edit',
      'View',
      'Playback',
      'Structure',
      'AI',
      'Window',
      'Help',
    ]);
    expect(titles(resolve('windows'))[0]).toBe('File');
  });

  it('contains every command that exists on the platform', () => {
    const inMenu = new Set(menuCommandIds(buildMenuModel('windows')));
    // Window/fullscreen/close-window items are platform specific.
    for (const id of COMMAND_IDS.filter((i) => i !== 'file.closeWindow')) {
      expect(inMenu.has(id), id).toBe(true);
    }
  });

  it('disables commands without handlers instead of hiding them', () => {
    const items = resolve('windows', ['app.settings']);
    expect(findItem(items, 'file.save').enabled).toBe(false);
    expect(findItem(items, 'app.settings').enabled).toBe(true);
  });

  it('lists the line commands in Edit next to Word Details with their shortcuts (S18)', () => {
    const editIds = (platform: UiPlatform) => {
      const edit = resolve(platform).find((i) => i.type === 'submenu' && i.text === 'Edit');
      if (edit?.type !== 'submenu') throw new Error('Edit menu missing');
      return edit.items.flatMap((i) => (i.type === 'item' ? [i.id] : []));
    };
    for (const platform of ['windows', 'macos'] as const) {
      const ids = editIds(platform);
      const wordIndex = ids.indexOf('edit.wordInfo');
      expect(ids.slice(wordIndex + 1, wordIndex + 4)).toEqual([
        'edit.moveLineUp',
        'edit.moveLineDown',
        'edit.duplicateLine',
      ]);
    }
    expect(findItem(resolve('windows'), 'edit.moveLineUp').text).toBe('Move Line Up\tAlt+↑');
    expect(findItem(resolve('windows'), 'edit.moveLineDown').text).toBe('Move Line Down\tAlt+↓');
    expect(findItem(resolve('windows'), 'edit.duplicateLine').text).toBe('Duplicate Line\tCtrl+D');

    const macUp = findItem(resolve('macos'), 'edit.moveLineUp');
    expect(macUp.accelerator).toBe('Alt+Up');
    expect(macUp.text).toBe('Move Line Up');
    expect(findItem(resolve('macos'), 'edit.moveLineDown').accelerator).toBe('Alt+Down');
    expect(findItem(resolve('macos'), 'edit.duplicateLine').accelerator).toBe('Cmd+D');
  });

  it('shows shortcuts as text on Windows and as native accelerators elsewhere', () => {
    const win = findItem(resolve('windows'), 'file.importBeat');
    expect(win.accelerator).toBeUndefined();
    expect(win.text).toBe('Import Beat…\tCtrl+Shift+I');

    const mac = findItem(resolve('macos'), 'file.importBeat');
    expect(mac.accelerator).toBe('Cmd+Shift+I');
    expect(mac.text).toBe('Import Beat…');
  });

  it('never registers plain keys as native accelerators', () => {
    const item = findItem(resolve('macos'), 'playback.metronome');
    expect(item.accelerator).toBeUndefined();
    expect(findItem(resolve('macos'), 'playback.playPause').accelerator).toBe('Cmd+Enter');
  });

  it('uses predefined clipboard items on macOS and Linux, commands on Windows', () => {
    const predefined = (p: UiPlatform) =>
      flatten(resolve(p)).filter((i) => i.type === 'predefined' && i.item === 'Copy').length;
    expect(predefined('macos')).toBe(1);
    expect(predefined('linux')).toBe(1);
    expect(predefined('windows')).toBe(0);
    expect(findItem(resolve('windows'), 'edit.copy').text).toBe('Copy\tCtrl+C');
  });

  it('applies label overrides from handlers', () => {
    expect(findItem(resolve('linux'), 'view.toggleSidebar').text).toBe('Hide Sidebar');
  });

  it('uses macOS wording via the mac context', async () => {
    const { i18n } = await import('@/i18n');
    await i18n.changeLanguage('de');
    expect(findItem(resolve('macos'), 'file.save').text).toBe('Sichern');
    expect(findItem(resolve('windows'), 'file.save').text).toBe('Speichern\tStrg+S');
    expect(titles(resolve('macos'))[1]).toBe('Ablage');
    await i18n.changeLanguage('en');
  });

  it('marks the Window and Help submenus for macOS', () => {
    const roles = resolve('macos').map((item) => (item.type === 'submenu' ? item.role : undefined));
    expect(roles).toContain('window');
    expect(roles).toContain('help');
  });

  it('tracks checkmark state on toggle commands without affecting non-toggle items', () => {
    const items = resolve(
      'windows',
      ['playback.toggleLoop', 'view.followPlayhead'],
      ['playback.toggleLoop'],
    );
    expect(findItem(items, 'playback.toggleLoop').checked).toBe(true);
    expect(findItem(items, 'view.followPlayhead').checked).toBe(false);
    expect(findItem(items, 'file.save').checked).toBeUndefined();
  });

  it('populates dynamic recent-project items and disables empty submenu', () => {
    const empty = resolve('windows');
    const fileMenuEmpty = empty.find((i) => i.type === 'submenu' && i.text === 'File');
    if (fileMenuEmpty?.type !== 'submenu') throw new Error('File menu missing');
    const recentSubEmpty = fileMenuEmpty.items.find(
      (i) => i.type === 'submenu' && i.text === 'Open Recent',
    );
    expect(recentSubEmpty?.type === 'submenu' && recentSubEmpty.enabled).toBe(false);

    const populated = resolveMenu(
      buildMenuModel('windows', [
        {
          path: '/songs/alpha.lwh',
          title: 'Alpha',
          modifiedAt: '2026-12-10T00:00:00Z',
          exists: true,
        },
        {
          path: '/songs/gone.lwh',
          title: 'Gone',
          modifiedAt: '2026-12-10T00:00:00Z',
          exists: false,
        },
      ]),
      {
        platform: 'windows',
        label: (key) => translate(key),
        keyLabels: keyLabels(),
        isEnabled: (id) => id === 'file.clearRecent',
        labelKeyFor: () => undefined,
        missingLabel: 'missing',
      },
    );
    const fileMenu = populated.find((i) => i.type === 'submenu' && i.text === 'File');
    if (fileMenu?.type !== 'submenu') throw new Error('File menu missing');
    const recentSub = fileMenu.items.find((i) => i.type === 'submenu' && i.text === 'Open Recent');
    if (recentSub?.type !== 'submenu') throw new Error('Open Recent missing');
    expect(recentSub.enabled).toBe(true);
    expect(recentSub.items[0]).toMatchObject({
      type: 'recent',
      text: 'Alpha',
      path: '/songs/alpha.lwh',
    });
    expect(recentSub.items[1]).toMatchObject({
      type: 'recent',
      text: 'Gone (missing)',
      path: '/songs/gone.lwh',
    });
  });
});
