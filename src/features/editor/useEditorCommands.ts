import { DEFAULT_SETTINGS, SETTINGS_LIMITS } from '@/lib/backend';
import { useCommand } from '@/lib/shortcuts/command-bus';
import { revealSection } from '@/features/structure/StructureSidebar';
import { useEditorUiStore } from '@/store/editorUiStore';
import { useProjectStore } from '@/store/projectStore';
import { updateSettings, useSetting } from '@/store/settingsStore';
import { focusSectionEditor, focusedEditor } from './cm/editor-registry';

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
export function useEditorCommands(): void {
  const hasSections = useProjectStore((s) => (s.project?.sections.length ?? 0) > 0);
  const fontSize = useSetting('editorFontSize');
  const follow = useEditorUiStore((s) => s.followLyrics);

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
