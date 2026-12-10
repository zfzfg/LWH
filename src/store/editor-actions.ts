import type { FlowTarget } from '@/lib/backend/bindings';
import { replaceAllIn, type FindOptions } from '@/lib/editor/find';
import type { ProjectMeta, Section } from '@/lib/project/types';
import { useEditorUiStore } from './editorUiStore';
import { useHistoryStore } from './historyStore';
import { useProjectStore } from './projectStore';
import { applySectionEdit } from './structure-actions';

/**
 * Editor edits that go through the global history (S07, D21): bars per
 * line, orphaned lyrics, replace-all and the song info. Typing itself stays
 * in the per-section CodeMirror history.
 */

function sections(): Section[] {
  return useProjectStore.getState().project?.sections ?? [];
}

/** Sets „Zeilen pro Takt“ (½ · 1 · 2) of a section. */
export function setSectionBarsPerLine(sectionId: string, barsPerLine: 0.5 | 1 | 2): boolean {
  const target = sections().find((s) => s.id === sectionId);
  if (!target || target.barsPerLine === barsPerLine) return false;
  const next = sections().map((s) => (s.id === sectionId ? { ...s, barsPerLine } : { ...s }));
  return applySectionEdit('barsPerLine', next, { highlightSectionId: sectionId });
}

/** Lyrics with `text` appended as new lines (no blank line: that would be a rest bar). */
export function appendLyrics(lyrics: string, text: string): string {
  const addition = text.replace(/\n+$/, '');
  if (lyrics === '') return addition;
  return `${lyrics.replace(/\n+$/, '')}\n${addition}`;
}

/** Moves orphaned lyrics (by index) to the end of a section. */
export function assignOrphanToSection(orphanIndex: number, sectionId: string): boolean {
  const project = useProjectStore.getState().project;
  const orphan = project?.orphanedLyrics[orphanIndex];
  if (!project || !orphan) return false;
  if (!project.sections.some((s) => s.id === sectionId)) return false;
  const next = project.sections.map((s) =>
    s.id === sectionId ? { ...s, lyrics: appendLyrics(s.lyrics, orphan.text) } : { ...s },
  );
  return applySectionEdit('assignOrphan', next, {
    orphanedLyrics: project.orphanedLyrics.filter((_, i) => i !== orphanIndex),
    highlightSectionId: sectionId,
    selectSectionId: sectionId,
    structural: false,
  });
}

/** Discards orphaned lyrics (undoable). */
export function discardOrphan(orphanIndex: number): boolean {
  const project = useProjectStore.getState().project;
  if (!project?.orphanedLyrics[orphanIndex]) return false;
  return applySectionEdit('discardOrphan', project.sections, {
    orphanedLyrics: project.orphanedLyrics.filter((_, i) => i !== orphanIndex),
    structural: false,
  });
}

/** Replaces all matches in all sections as one undoable edit; returns the count. */
export function replaceAllLyrics(query: string, replacement: string, options: FindOptions): number {
  let total = 0;
  const next = sections().map((s) => {
    const { text, count } = replaceAllIn(s.lyrics, query, replacement, options);
    total += count;
    return count > 0 ? { ...s, lyrics: text } : { ...s };
  });
  if (total === 0) return 0;
  applySectionEdit('replaceAll', next, { structural: false });
  return total;
}

export type SongInfoPatch = Partial<
  Pick<ProjectMeta, 'title' | 'artist' | 'songLanguage' | 'mood' | 'theme' | 'keywords'>
>;

function normalizeMeta(meta: ProjectMeta): ProjectMeta {
  const optional = (value: string | undefined) => {
    const trimmed = value?.trim() ?? '';
    return trimmed === '' ? undefined : trimmed;
  };
  const { artist, mood, theme, ...rest } = meta;
  const a = optional(artist);
  const m = optional(mood);
  const th = optional(theme);
  return {
    ...rest,
    title: meta.title.trim() === '' ? meta.title : meta.title.trim(),
    keywords: meta.keywords.map((k) => k.trim()).filter((k) => k !== ''),
    ...(a ? { artist: a } : {}),
    ...(m ? { mood: m } : {}),
    ...(th ? { theme: th } : {}),
  };
}

function sameSongInfo(a: ProjectMeta, b: ProjectMeta): boolean {
  return (
    a.title === b.title &&
    a.artist === b.artist &&
    a.songLanguage === b.songLanguage &&
    a.mood === b.mood &&
    a.theme === b.theme &&
    a.keywords.join('\u0000') === b.keywords.join('\u0000')
  );
}

/** Updates the song info (title, artist, language, mood, theme, keywords) with undo. */
export function updateSongInfo(patch: SongInfoPatch): boolean {
  const project = useProjectStore.getState().project;
  if (!project) return false;
  const before = project.meta;
  const merged = normalizeMeta({ ...before, ...patch });
  // An empty title is not allowed: keep the previous one.
  if (merged.title.trim() === '') merged.title = before.title;
  if (sameSongInfo(before, merged)) return false;
  useProjectStore.getState().setMeta(merged);
  useHistoryStore.getState().push({
    undoLabelKey: 'history.undoSongInfo',
    redoLabelKey: 'history.redoSongInfo',
    undo: () => {
      useProjectStore.getState().setMeta(before);
    },
    redo: () => {
      useProjectStore.getState().setMeta(merged);
    },
  });
  return true;
}

/**
 * Sets the flow target of the open project (S11). It is saved in the `.lwh`
 * (`ui.flowTarget`), so the change marks the project as edited – it used to
 * be lost on close because nothing prompted to save it (S13b).
 */
export function setProjectFlowTarget(target: FlowTarget): void {
  if (useEditorUiStore.getState().flowTarget === target) return;
  useEditorUiStore.getState().setFlowTarget(target);
  useProjectStore.getState().markChanged();
}
