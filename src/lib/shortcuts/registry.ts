import type { UiPlatform } from '@/lib/platform';

/**
 * Central command and shortcut registry (plan D18, §3.8). Every command of the
 * app is listed here – including those of later steps, which stay disabled in
 * the menu until a step registers a handler (`useCommand`). Menu, keyboard
 * handler and shortcut overview all read from this list.
 *
 * Keys are Tauri accelerator strings. `mac` applies to macOS, `other` to
 * Windows and Linux; the first entry is the primary one shown in menus. Keys
 * without Ctrl/⌘/Alt (Space, K, T) only act outside text fields and never
 * become menu accelerators.
 */
export interface KeySpec {
  mac?: readonly string[];
  other?: readonly string[];
}

export type CommandCategory =
  'app' | 'file' | 'edit' | 'view' | 'playback' | 'structure' | 'ai' | 'window' | 'help';

export interface CommandDef {
  /** i18n key of the label (`commands.<id>`); `_mac` context variants are picked on macOS. */
  readonly category: CommandCategory;
  readonly keys?: KeySpec;
  /** In text fields the browser handles the key itself (undo, clipboard). */
  readonly nativeInText?: boolean;
  /** Fires repeatedly while the key is held (zoom, nudging). */
  readonly repeat?: boolean;
  /** Rendered as a native checkmark toggle item in the menu bar. */
  readonly toggle?: boolean;
  /** Step that brings the command to life (documentation for later agents). */
  readonly since: `S${number}`;
}

export const COMMANDS = {
  // App (macOS app menu; on Windows/Linux these live in File/Help)
  'app.about': { category: 'app', since: 'S15' },
  'app.settings': {
    category: 'app',
    since: 'S02',
    keys: { mac: ['Cmd+Comma'], other: ['Ctrl+Comma'] },
  },
  'app.quit': { category: 'app', since: 'S02', keys: { mac: ['Cmd+Q'], other: ['Ctrl+Q'] } },

  // File
  'file.new': { category: 'file', since: 'S09', keys: { mac: ['Cmd+N'], other: ['Ctrl+N'] } },
  'file.open': { category: 'file', since: 'S09', keys: { mac: ['Cmd+O'], other: ['Ctrl+O'] } },
  'file.importBeat': {
    category: 'file',
    since: 'S03',
    keys: { mac: ['Cmd+Shift+I'], other: ['Ctrl+Shift+I'] },
  },
  'file.save': { category: 'file', since: 'S09', keys: { mac: ['Cmd+S'], other: ['Ctrl+S'] } },
  'file.saveAs': {
    category: 'file',
    since: 'S09',
    keys: { mac: ['Cmd+Shift+S'], other: ['Ctrl+Shift+S'] },
  },
  'file.export': {
    category: 'file',
    since: 'S09',
    keys: { mac: ['Cmd+Shift+E'], other: ['Ctrl+Shift+E'] },
  },
  'file.exportPackage': { category: 'file', since: 'S09' },
  'file.clearRecent': { category: 'file', since: 'S09' },
  'file.closeWindow': { category: 'file', since: 'S02', keys: { mac: ['Cmd+W'], other: [] } },

  // Edit
  'edit.undo': {
    category: 'edit',
    since: 'S02',
    nativeInText: true,
    repeat: true,
    keys: { mac: ['Cmd+Z'], other: ['Ctrl+Z'] },
  },
  'edit.redo': {
    category: 'edit',
    since: 'S02',
    nativeInText: true,
    repeat: true,
    keys: { mac: ['Cmd+Shift+Z'], other: ['Ctrl+Y', 'Ctrl+Shift+Z'] },
  },
  'edit.cut': {
    category: 'edit',
    since: 'S02',
    nativeInText: true,
    keys: { mac: ['Cmd+X'], other: ['Ctrl+X'] },
  },
  'edit.copy': {
    category: 'edit',
    since: 'S02',
    nativeInText: true,
    keys: { mac: ['Cmd+C'], other: ['Ctrl+C'] },
  },
  'edit.paste': {
    category: 'edit',
    since: 'S02',
    nativeInText: true,
    keys: { mac: ['Cmd+V'], other: ['Ctrl+V'] },
  },
  'edit.selectAll': {
    category: 'edit',
    since: 'S02',
    nativeInText: true,
    keys: { mac: ['Cmd+A'], other: ['Ctrl+A'] },
  },
  'edit.wordInfo': {
    category: 'edit',
    since: 'S11',
    keys: { mac: ['F2'], other: ['F2'] },
  },
  // Line operations (S18): keys mirror the CodeMirror keymap in SectionEditor
  // exactly. Held-key repeats fire there (CodeMirror has no repeat guard), so
  // all three repeat here too; otherwise the unfocused (global) path would
  // behave differently from the focused-editor path.
  'edit.moveLineUp': {
    category: 'edit',
    since: 'S18',
    repeat: true,
    keys: { mac: ['Alt+Up'], other: ['Alt+Up'] },
  },
  'edit.moveLineDown': {
    category: 'edit',
    since: 'S18',
    repeat: true,
    keys: { mac: ['Alt+Down'], other: ['Alt+Down'] },
  },
  'edit.duplicateLine': {
    category: 'edit',
    since: 'S18',
    repeat: true,
    keys: { mac: ['Cmd+D'], other: ['Ctrl+D'] },
  },
  'edit.find': { category: 'edit', since: 'S07', keys: { mac: ['Cmd+F'], other: ['Ctrl+F'] } },
  'edit.replace': {
    category: 'edit',
    since: 'S07',
    keys: { mac: ['Alt+Cmd+F'], other: ['Ctrl+H'] },
  },

  // View
  'view.toggleSidebar': {
    category: 'view',
    since: 'S02',
    keys: { mac: ['Ctrl+Cmd+S'], other: ['Ctrl+B'] },
  },
  'view.toggleInspector': {
    category: 'view',
    since: 'S02',
    keys: { mac: ['Alt+Cmd+I'], other: ['Ctrl+Alt+I'] },
  },
  'view.zoomIn': {
    category: 'view',
    since: 'S04',
    repeat: true,
    keys: { mac: ['Alt+Cmd+Equal'], other: ['Ctrl+Alt+Equal'] },
  },
  'view.zoomOut': {
    category: 'view',
    since: 'S04',
    repeat: true,
    keys: { mac: ['Alt+Cmd+Minus'], other: ['Ctrl+Alt+Minus'] },
  },
  'view.zoomToFit': { category: 'view', since: 'S04' },
  'view.followPlayhead': { category: 'view', since: 'S04', toggle: true },
  'view.vocalSpace': { category: 'view', since: 'S06', toggle: true },
  'view.lyricsLarger': {
    category: 'view',
    since: 'S07',
    repeat: true,
    keys: { mac: ['Cmd+Equal'], other: ['Ctrl+Equal'] },
  },
  'view.lyricsSmaller': {
    category: 'view',
    since: 'S07',
    repeat: true,
    keys: { mac: ['Cmd+Minus'], other: ['Ctrl+Minus'] },
  },
  'view.lyricsActualSize': {
    category: 'view',
    since: 'S07',
    keys: { mac: ['Cmd+0'], other: ['Ctrl+0'] },
  },
  'view.followLyrics': { category: 'view', since: 'S07', toggle: true },
  'view.stageWindow': {
    category: 'view',
    since: 'S08',
    keys: { mac: ['Shift+Cmd+K'], other: ['Ctrl+Shift+K'] },
  },
  'view.rhymeOff': { category: 'view', since: 'S11', toggle: true },
  'view.rhymeEnd': { category: 'view', since: 'S11', toggle: true },
  'view.rhymeAll': { category: 'view', since: 'S11', toggle: true },
  'view.rhymeVowels': { category: 'view', since: 'S11', toggle: true },
  'view.rhymeModeCycle': {
    category: 'view',
    since: 'S11',
    keys: { mac: ['Shift+Cmd+R'], other: ['Ctrl+Shift+R'] },
  },
  'view.openRhymes': {
    category: 'view',
    since: 'S11',
    keys: { mac: ['Alt+Cmd+R'], other: ['Ctrl+Alt+R'] },
  },
  'view.fullscreen': {
    category: 'view',
    since: 'S02',
    keys: { mac: ['Ctrl+Cmd+F'], other: ['F11'] },
  },

  // Playback
  'playback.playPause': {
    category: 'playback',
    since: 'S03',
    keys: { mac: ['Cmd+Enter', 'Space'], other: ['Ctrl+Enter', 'Space'] },
  },
  'playback.toStart': {
    category: 'playback',
    since: 'S04',
    keys: { mac: ['Home'], other: ['Home'] },
  },
  'playback.toEnd': {
    category: 'playback',
    since: 'S17',
    keys: { mac: ['End'], other: ['End'] },
  },
  'playback.toggleLoop': {
    category: 'playback',
    since: 'S04',
    toggle: true,
    keys: { mac: ['Cmd+L'], other: ['Ctrl+L'] },
  },
  'playback.loopSection': {
    category: 'playback',
    since: 'S06',
    toggle: true,
    keys: { mac: ['Shift+Cmd+L'], other: ['Ctrl+Shift+L'] },
  },
  'playback.previousBar': {
    category: 'playback',
    since: 'S05',
    repeat: true,
    keys: { mac: ['Alt+Left'], other: ['Alt+Left'] },
  },
  'playback.nextBar': {
    category: 'playback',
    since: 'S05',
    repeat: true,
    keys: { mac: ['Alt+Right'], other: ['Alt+Right'] },
  },
  'playback.metronome': {
    category: 'playback',
    since: 'S05',
    toggle: true,
    keys: { mac: ['K'], other: ['K'] },
  },
  'playback.countIn': { category: 'playback', since: 'S08', toggle: true },
  'playback.record': {
    category: 'playback',
    since: 'S13',
    keys: { mac: ['R'], other: ['R'] },
  },
  'playback.recordTiming': { category: 'playback', since: 'S08', toggle: true },
  // While „Timing aufnehmen“ is on: J starts the next line (plan §3.8).
  'playback.tapTiming': {
    category: 'playback',
    since: 'S08',
    keys: { mac: ['J'], other: ['J'] },
  },

  // Structure
  'structure.analyze': { category: 'structure', since: 'S05' },
  'structure.editGrid': { category: 'structure', since: 'S05' },
  'structure.tapTempo': {
    category: 'structure',
    since: 'S05',
    keys: { mac: ['T'], other: ['T'] },
  },
  'structure.splitSection': { category: 'structure', since: 'S06' },
  'structure.mergeSection': { category: 'structure', since: 'S06' },
  'structure.insertSection': { category: 'structure', since: 'S06' },
  'structure.renameSection': { category: 'structure', since: 'S06' },
  'structure.deleteSection': { category: 'structure', since: 'S06' },
  'structure.previousSection': {
    category: 'structure',
    since: 'S07',
    keys: { mac: ['Alt+Cmd+Up'], other: ['Ctrl+Alt+Up'] },
  },
  'structure.nextSection': {
    category: 'structure',
    since: 'S07',
    keys: { mac: ['Alt+Cmd+Down'], other: ['Ctrl+Alt+Down'] },
  },

  // AI assistant (S12; ⌘J also works while typing in the editor)
  'ai.nextLine': {
    category: 'ai',
    since: 'S12',
    keys: { mac: ['Cmd+J'], other: ['Ctrl+J'] },
  },

  // Window (Windows/Linux; macOS uses the predefined items)
  'window.minimize': { category: 'window', since: 'S02' },
  'window.maximize': { category: 'window', since: 'S02' },

  // Help
  'help.shortcuts': {
    category: 'help',
    since: 'S02',
    keys: { mac: ['Cmd+Slash'], other: ['Ctrl+Slash'] },
  },
  'help.userGuide': { category: 'help', since: 'S16' },
  'help.openLogFolder': { category: 'help', since: 'S02' },
  'help.checkForUpdates': { category: 'help', since: 'S15' },
} as const satisfies Record<string, CommandDef>;

export type CommandId = keyof typeof COMMANDS;

export const COMMAND_IDS = Object.keys(COMMANDS) as CommandId[];

export function commandDef(id: CommandId): CommandDef {
  return COMMANDS[id];
}

/** Accelerator strings of a command on `platform` (primary first). */
export function commandKeys(id: CommandId, platform: UiPlatform): readonly string[] {
  const keys: KeySpec | undefined = commandDef(id).keys;
  return (platform === 'macos' ? keys?.mac : keys?.other) ?? [];
}
