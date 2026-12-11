import type { RecentProjectEntry } from '@/lib/backend/bindings';
import type { UiPlatform } from '@/lib/platform';
import { formatAccelerator, isPlainKey, parseAccelerator, type KeyLabels } from './accelerator';
import { commandDef, commandKeys, type CommandId } from './registry';

/**
 * The native menu (plan §3.2, D18) as plain data. `buildMenuModel` describes
 * the structure per platform, `resolveMenu` turns it into labelled, enabled
 * items that a backend renders (`TauriBackend` → Tauri menu API).
 */
export type PredefinedItem =
  | 'Cut'
  | 'Copy'
  | 'Paste'
  | 'SelectAll'
  | 'Minimize'
  | 'Maximize'
  | 'Fullscreen'
  | 'Hide'
  | 'HideOthers'
  | 'ShowAll'
  | 'Services'
  | 'BringAllToFront';

export type MenuRole = 'window' | 'help';

export type MenuNode =
  | { kind: 'command'; id: CommandId }
  | { kind: 'recent'; index: number; entry: RecentProjectEntry }
  | { kind: 'separator' }
  | { kind: 'predefined'; item: PredefinedItem }
  | { kind: 'submenu'; labelKey: string; items: MenuNode[]; role?: MenuRole; disabled?: boolean };

const cmd = (id: CommandId): MenuNode => ({ kind: 'command', id });
const sep: MenuNode = { kind: 'separator' };
const pre = (item: PredefinedItem): MenuNode => ({ kind: 'predefined', item });
const sub = (labelKey: string, items: MenuNode[], role?: MenuRole): MenuNode => ({
  kind: 'submenu',
  labelKey,
  items,
  ...(role ? { role } : {}),
});

/** Menu structure in standard order (macOS: App · File · Edit · View · Playback · Structure · Window · Help). */
export function buildMenuModel(
  platform: UiPlatform,
  recents: readonly RecentProjectEntry[] = [],
): MenuNode[] {
  const mac = platform === 'macos';
  // macOS needs the predefined clipboard items for ⌘C/⌘V to work in the webview at
  // all; GTK handles them fine too. On Windows they would steal Ctrl+C from the
  // webview, so they are plain commands there (plan D29).
  const clipboard: MenuNode[] =
    platform === 'windows'
      ? [cmd('edit.cut'), cmd('edit.copy'), cmd('edit.paste'), cmd('edit.selectAll')]
      : [pre('Cut'), pre('Copy'), pre('Paste'), pre('SelectAll')];

  const app = sub('menu.app', [
    cmd('app.about'),
    sep,
    cmd('app.settings'),
    sep,
    pre('Services'),
    sep,
    pre('Hide'),
    pre('HideOthers'),
    pre('ShowAll'),
    sep,
    cmd('app.quit'),
  ]);

  const recentItems: MenuNode[] =
    recents.length === 0
      ? [cmd('file.clearRecent')]
      : [
          ...recents.map((entry, index): MenuNode => ({ kind: 'recent', index, entry })),
          sep,
          cmd('file.clearRecent'),
        ];

  const file = sub('menu.file', [
    cmd('file.new'),
    cmd('file.open'),
    {
      kind: 'submenu',
      labelKey: 'menu.openRecent',
      items: recentItems,
      disabled: recents.length === 0,
    },
    sep,
    cmd('file.importBeat'),
    sep,
    ...(mac ? [cmd('file.closeWindow')] : []),
    cmd('file.save'),
    cmd('file.saveAs'),
    sep,
    cmd('file.export'),
    cmd('file.exportPackage'),
    ...(mac ? [] : [sep, cmd('app.settings'), sep, cmd('app.quit')]),
  ]);

  const edit = sub('menu.edit', [
    cmd('edit.undo'),
    cmd('edit.redo'),
    sep,
    ...clipboard,
    sep,
    cmd('edit.find'),
    cmd('edit.replace'),
    cmd('edit.wordInfo'),
    sep,
    cmd('edit.moveLineUp'),
    cmd('edit.moveLineDown'),
    cmd('edit.duplicateLine'),
  ]);

  const view = sub('menu.view', [
    cmd('view.toggleSidebar'),
    cmd('view.toggleInspector'),
    sep,
    cmd('view.zoomIn'),
    cmd('view.zoomOut'),
    cmd('view.zoomToFit'),
    cmd('view.followPlayhead'),
    sep,
    cmd('view.vocalSpace'),
    sub('menu.rhymes', [
      cmd('view.rhymeOff'),
      cmd('view.rhymeEnd'),
      cmd('view.rhymeAll'),
      cmd('view.rhymeVowels'),
      sep,
      cmd('view.rhymeModeCycle'),
      cmd('view.openRhymes'),
    ]),
    sep,
    cmd('view.lyricsLarger'),
    cmd('view.lyricsSmaller'),
    cmd('view.lyricsActualSize'),
    cmd('view.followLyrics'),
    sep,
    cmd('view.stageWindow'),
    sep,
    mac ? pre('Fullscreen') : cmd('view.fullscreen'),
  ]);

  const playback = sub('menu.playback', [
    cmd('playback.playPause'),
    cmd('playback.toStart'),
    cmd('playback.toEnd'),
    sep,
    cmd('playback.toggleLoop'),
    cmd('playback.loopSection'),
    sep,
    cmd('playback.previousBar'),
    cmd('playback.nextBar'),
    sep,
    cmd('playback.metronome'),
    cmd('playback.countIn'),
    cmd('playback.record'),
    cmd('playback.recordTiming'),
    cmd('playback.tapTiming'),
  ]);

  const structure = sub('menu.structure', [
    cmd('structure.analyze'),
    cmd('structure.editGrid'),
    cmd('structure.tapTempo'),
    sep,
    cmd('structure.splitSection'),
    cmd('structure.mergeSection'),
    cmd('structure.insertSection'),
    cmd('structure.renameSection'),
    cmd('structure.deleteSection'),
    sep,
    cmd('structure.previousSection'),
    cmd('structure.nextSection'),
  ]);

  const ai = sub('menu.ai', [cmd('ai.nextLine')]);

  const window = sub(
    'menu.window',
    mac
      ? [pre('Minimize'), pre('Maximize'), sep, pre('BringAllToFront')]
      : [cmd('window.minimize'), cmd('window.maximize')],
    'window',
  );

  const help = sub(
    'menu.help',
    [
      cmd('help.shortcuts'),
      cmd('help.userGuide'),
      sep,
      cmd('help.openLogFolder'),
      cmd('help.checkForUpdates'),
      ...(mac ? [] : [sep, cmd('app.about')]),
    ],
    'help',
  );

  return [...(mac ? [app] : []), file, edit, view, playback, structure, ai, window, help];
}

/** A rendered menu entry. */
export type MenuItemSpec =
  | {
      type: 'item';
      id: CommandId;
      text: string;
      /** Native accelerator (macOS/Linux). */
      accelerator?: string;
      enabled: boolean;
      /** Defined for toggle commands (`CheckMenuItem`). */
      checked?: boolean;
    }
  | { type: 'recent'; index: number; path: string; text: string; enabled: boolean }
  | { type: 'separator' }
  | { type: 'predefined'; item: PredefinedItem }
  | { type: 'submenu'; text: string; items: MenuItemSpec[]; role?: MenuRole; enabled: boolean };

export interface ResolveContext {
  platform: UiPlatform;
  /** Translates a label key, honouring the `mac` context (`…_mac` variants). */
  label: (key: string) => string;
  keyLabels: KeyLabels;
  isEnabled: (id: CommandId) => boolean;
  isChecked?: (id: CommandId) => boolean;
  /** Label key override from the registered handler (e.g. Show ↔ Hide Sidebar). */
  labelKeyFor: (id: CommandId) => string | undefined;
  /** Optional suffix for missing recent project files (e.g. "missing"). */
  missingLabel?: string;
}

/** Escapes `&`, which Windows menus treat as a mnemonic marker. */
function escapeMnemonic(text: string, platform: UiPlatform): string {
  return platform === 'windows' ? text.replaceAll('&', '&&') : text;
}

function resolveCommand(id: CommandId, ctx: ResolveContext): MenuItemSpec {
  const label = escapeMnemonic(ctx.label(ctx.labelKeyFor(id) ?? `commands.${id}`), ctx.platform);
  const primary = commandKeys(id, ctx.platform).find((k) => !isPlainKey(parseAccelerator(k)));
  const enabled = ctx.isEnabled(id);
  const checked = commandDef(id).toggle ? Boolean(ctx.isChecked?.(id)) : undefined;
  const checkField = checked !== undefined ? { checked } : {};
  if (!primary) {
    // Plain-key shortcuts (Space, K) are hinted on Windows only, see below.
    const plain = commandKeys(id, ctx.platform)[0];
    if (ctx.platform === 'windows' && plain) {
      const hint = formatAccelerator(parseAccelerator(plain), ctx.platform, ctx.keyLabels);
      return { type: 'item', id, text: `${label}\t${hint}`, enabled, ...checkField };
    }
    return { type: 'item', id, text: label, enabled, ...checkField };
  }
  if (ctx.platform === 'windows') {
    // Windows: the shortcut is only *shown* (text after a tab is right-aligned by
    // Win32). The webview keydown handler does the work – layout-aware and
    // without fighting WebView2 over accelerators (plan D29, R10).
    const hint = formatAccelerator(parseAccelerator(primary), ctx.platform, ctx.keyLabels);
    return { type: 'item', id, text: `${label}\t${hint}`, enabled, ...checkField };
  }
  return { type: 'item', id, text: label, accelerator: primary, enabled, ...checkField };
}

/** Turns the structure into labelled items for the current language and state. */
export function resolveMenu(nodes: MenuNode[], ctx: ResolveContext): MenuItemSpec[] {
  return nodes.map((node): MenuItemSpec => {
    switch (node.kind) {
      case 'command':
        return resolveCommand(node.id, ctx);
      case 'recent': {
        const base = node.entry.title.trim() || node.entry.path;
        const raw = node.entry.exists
          ? base
          : ctx.missingLabel
            ? `${base} (${ctx.missingLabel})`
            : `${base} (?)`;
        return {
          type: 'recent',
          index: node.index,
          path: node.entry.path,
          text: escapeMnemonic(raw, ctx.platform),
          enabled: true,
        };
      }
      case 'separator':
        return { type: 'separator' };
      case 'predefined':
        return { type: 'predefined', item: node.item };
      case 'submenu':
        return {
          type: 'submenu',
          text: escapeMnemonic(ctx.label(node.labelKey), ctx.platform),
          items: resolveMenu(node.items, ctx),
          enabled: !node.disabled,
          ...(node.role ? { role: node.role } : {}),
        };
    }
  });
}

/** Every command id that appears in a menu structure. */
export function menuCommandIds(nodes: MenuNode[]): CommandId[] {
  return nodes.flatMap((node) => {
    if (node.kind === 'command') return [node.id];
    if (node.kind === 'submenu') return menuCommandIds(node.items);
    return [];
  });
}
