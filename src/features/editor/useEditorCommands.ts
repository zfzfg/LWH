import { useSyncExternalStore } from 'react';
import type { EditorView } from '@codemirror/view';
import { DEFAULT_SETTINGS, SETTINGS_LIMITS } from '@/lib/backend';
import { useCommand } from '@/lib/shortcuts/command-bus';
import { revealSection } from '@/features/structure/StructureSidebar';
import { useEditorUiStore } from '@/store/editorUiStore';
import { useProjectStore } from '@/store/projectStore';
import { updateSettings, useSetting } from '@/store/settingsStore';
import {
  editorFor,
  focusSectionEditor,
  focusedEditor,
  onEditorsChanged,
} from './cm/editor-registry';
import { duplicateLineAt, moveLineBy } from './cm/line-ops';

const [MIN_FONT, MAX_FONT] = SETTINGS_LIMITS.editorFontSize;

/** Font size after a larger/smaller/actual-size step (14–32 px, plan §3.5). */
export function nextLyricsFontSize(
  current: number,
  action: 'larger' | 'smaller' | 'reset',
): number {
  if (action === 'reset') return DEFAULT_SETTINGS.editorFontSize;
  const next = current + (action === 'larger' ? 1 : -1);
  return Math.min(MAX_FONT, Math.max(MIN_FONT, next));
}

/**
 * Editor commands (S07, plan D30): find/replace, lyrics font size, section
 * jumps (⌥⌘↑/↓ · Strg+Alt+↑/↓) and „Lyrics mitlaufen lassen“.
 */
const RHYME_MODES = ['off', 'end', 'all', 'vowels'] as const;

export function useEditorCommands(): void {
  const hasSections = useProjectStore((s) => (s.project?.sections.length ?? 0) > 0);
  const fontSize = useSetting('editorFontSize');
  const follow = useEditorUiStore((s) => s.followLyrics);
  const rhymeMode = useSetting('rhymeMode');
  const panelLayout = useSetting('panelLayout');

  // Rhyme highlighting modes (S11): menu checks follow the setting.
  const setMode = (mode: (typeof RHYME_MODES)[number]) => {
    void updateSettings({ rhymeMode: mode });
  };
  useCommand(
    'view.rhymeOff',
    () => {
      setMode('off');
    },
    {
      enabled: hasSections,
      checked: rhymeMode === 'off',
    },
  );
  useCommand(
    'view.rhymeEnd',
    () => {
      setMode('end');
    },
    {
      enabled: hasSections,
      checked: rhymeMode === 'end',
    },
  );
  useCommand(
    'view.rhymeAll',
    () => {
      setMode('all');
    },
    {
      enabled: hasSections,
      checked: rhymeMode === 'all',
    },
  );
  useCommand(
    'view.rhymeVowels',
    () => {
      setMode('vowels');
    },
    {
      enabled: hasSections,
      checked: rhymeMode === 'vowels',
    },
  );
  useCommand(
    'view.rhymeModeCycle',
    () => {
      const index = RHYME_MODES.indexOf(rhymeMode);
      setMode(RHYME_MODES[(index + 1) % RHYME_MODES.length] ?? 'end');
    },
    { enabled: hasSections },
  );
  useCommand(
    'view.openRhymes',
    () => {
      void updateSettings({
        panelLayout: { ...panelLayout, inspectorVisible: true, inspectorTab: 'rhymes' },
      });
    },
    { enabled: hasSections },
  );

  useCommand(
    'edit.find',
    () => {
      useEditorUiStore.getState().openFind('find');
    },
    { enabled: hasSections },
  );
  useCommand(
    'edit.replace',
    () => {
      useEditorUiStore.getState().openFind('replace');
    },
    { enabled: hasSections },
  );

  // Line operations (S18): the focused editor is the target; from the menu
  // with no editor focused, the selected section's editor is, else a no-op.
  // While an editor is focused its CodeMirror keymap handles Alt+Arrow/Mod+D
  // and prevents the default, so the global handler in keyboard.ts skips the
  // press there – exactly one execution per keypress on either path.
  // Registered here (mounted once in Workspace) rather than in useAppCommands,
  // which must not pull the editor chunk into the start-up load (S16), and
  // rather than per SectionEditor instance, which would fight over the single
  // bus handler. The operations themselves live in cm/line-ops.ts (shared
  // leaf, no cycle back to SectionEditor).
  // Enabled exactly when a target view exists. Editor mount/unmount arrives
  // through the registry subscription (useSyncExternalStore also re-checks
  // the snapshot after subscribing, which covers editors that registered in
  // the child effects running before this hook's subscription); selection
  // changes arrive through the store read inside the snapshot.
  const selectedSectionId = useProjectStore((s) => s.selectedSectionId);
  const hasLineTarget = useSyncExternalStore(
    onEditorsChanged,
    () =>
      focusedEditor() !== null ||
      (selectedSectionId !== null && editorFor(selectedSectionId) !== undefined),
    () => false,
  );
  const runLineCommand = (run: (view: EditorView, lineIndex: number) => boolean) => {
    const selected = useProjectStore.getState().selectedSectionId;
    const view = focusedEditor()?.view ?? (selected !== null ? editorFor(selected) : undefined);
    if (!view) return;
    const lineIndex = view.state.doc.lineAt(view.state.selection.main.head).number - 1;
    run(view, lineIndex);
  };
  useCommand(
    'edit.moveLineUp',
    () => {
      runLineCommand((view, line) => moveLineBy(view, line, -1));
    },
    { enabled: hasLineTarget },
  );
  useCommand(
    'edit.moveLineDown',
    () => {
      runLineCommand((view, line) => moveLineBy(view, line, 1));
    },
    { enabled: hasLineTarget },
  );
  useCommand(
    'edit.duplicateLine',
    () => {
      runLineCommand(duplicateLineAt);
    },
    { enabled: hasLineTarget },
  );

  const setFont = (action: 'larger' | 'smaller' | 'reset') => {
    const next = nextLyricsFontSize(fontSize, action);
    if (next !== fontSize) void updateSettings({ editorFontSize: next });
  };
  useCommand(
    'view.lyricsLarger',
    () => {
      setFont('larger');
    },
    { enabled: fontSize < MAX_FONT },
  );
  useCommand(
    'view.lyricsSmaller',
    () => {
      setFont('smaller');
    },
    { enabled: fontSize > MIN_FONT },
  );
  useCommand(
    'view.lyricsActualSize',
    () => {
      setFont('reset');
    },
    { enabled: fontSize !== DEFAULT_SETTINGS.editorFontSize },
  );

  useCommand(
    'view.followLyrics',
    () => {
      useEditorUiStore.getState().setFollowLyrics(!follow);
    },
    { checked: follow },
  );

  const jump = (delta: number) => {
    const { project, selectedSectionId } = useProjectStore.getState();
    const sections = project?.sections ?? [];
    const fromId = focusedEditor()?.sectionId ?? selectedSectionId;
    const index = sections.findIndex((s) => s.id === fromId);
    const target =
      sections[index < 0 ? 0 : Math.min(sections.length - 1, Math.max(0, index + delta))];
    if (!target) return;
    useProjectStore.getState().setSelectedSection(target.id);
    // Asked for explicitly: the cursor moves into the target section (§3.9).
    focusSectionEditor(target.id, 'start');
    revealSection(target.id);
  };
  useCommand(
    'structure.previousSection',
    () => {
      jump(-1);
    },
    { enabled: hasSections },
  );
  useCommand(
    'structure.nextSection',
    () => {
      jump(1);
    },
    { enabled: hasSections },
  );
}
