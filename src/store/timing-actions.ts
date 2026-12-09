import { create } from 'zustand';
import { lineStartSec } from '@/lib/editor/line-timing';
import type { Section } from '@/lib/project/types';
import {
  buildTimingMap,
  clampIntoSection,
  nudgedLineStart,
  sectionTimedLines,
  withLineOverride,
} from '@/lib/timing/timing-engine';
import { getPlaybackPosition } from './audioStore';
import { useProjectStore } from './projectStore';
import { applySectionEdit } from './structure-actions';

/**
 * Timing overrides (plan S08): tap-to-sync („Timing aufnehmen“), fine tuning
 * by ± 1/16 bar and clearing a section. Overrides are absolute line starts in
 * `section.timing`; the timing engine keeps them inside their section.
 */

/** A line addressed in the song. */
export interface LineRef {
  sectionId: string;
  line: number;
}

interface TimingSyncState {
  /** „Timing aufnehmen“ is on. */
  active: boolean;
  /** The line the next tap (J) will start, `null` when all lines are done. */
  target: LineRef | null;
  /** Taps since the mode started (0 → no history entry on stop). */
  taps: number;
}

export const useTimingSyncStore = create<TimingSyncState>(() => ({
  active: false,
  target: null,
  taps: 0,
}));

/** Sections before the recording started (one undo step for the whole take). */
let sectionsBeforeSync: Section[] | null = null;

function sections(): Section[] {
  return useProjectStore.getState().project?.sections ?? [];
}

function cloneSections(list: readonly Section[]): Section[] {
  return list.map((s) => ({ ...s, timing: s.timing.map((t) => ({ ...t })) }));
}

/** The first sung (non-rest) line starting at or after `sec`, in song order. */
export function firstSungLineFrom(sec: number): LineRef | null {
  const project = useProjectStore.getState().project;
  if (!project) return null;
  const map = buildTimingMap(project.grid, project.sections);
  const line = map.lines.find((l) => !l.rest && l.startSec >= sec - 0.05);
  return line ? { sectionId: line.sectionId, line: line.line } : null;
}

/** The sung line after `ref` (crossing into later sections), or `null`. */
export function nextSungLine(ref: LineRef): LineRef | null {
  const project = useProjectStore.getState().project;
  if (!project?.grid) return null;
  const index = project.sections.findIndex((s) => s.id === ref.sectionId);
  for (let i = Math.max(0, index); i < project.sections.length; i++) {
    const section = project.sections[i];
    if (!section) continue;
    const next = sectionTimedLines(project.grid, section, i).find(
      (l) => !l.rest && (i > index || l.line > ref.line),
    );
    if (next) return { sectionId: next.sectionId, line: next.line };
  }
  return null;
}

/** Starts „Timing aufnehmen“ at the playhead; `false` when there is nothing to time. */
export function startTimingSync(): boolean {
  const project = useProjectStore.getState().project;
  if (!project?.grid || useTimingSyncStore.getState().active) return false;
  sectionsBeforeSync = cloneSections(project.sections);
  useTimingSyncStore.setState({
    active: true,
    target: firstSungLineFrom(getPlaybackPosition()),
    taps: 0,
  });
  return true;
}

/**
 * Sets the start of the target line to `sec` (the playhead) and moves on to
 * the next sung line. Live edit; {@link stopTimingSync} books the take.
 */
export function tapTiming(sec: number = getPlaybackPosition()): boolean {
  const state = useTimingSyncStore.getState();
  const project = useProjectStore.getState().project;
  if (!state.active || !state.target || !project?.grid) return false;
  const { sectionId, line } = state.target;
  const section = project.sections.find((s) => s.id === sectionId);
  if (!section) return false;
  const timing = withLineOverride(project.grid, section, line, sec);
  useProjectStore
    .getState()
    .setSections(project.sections.map((s) => (s.id === sectionId ? { ...s, timing } : s)));
  useTimingSyncStore.setState({
    target: nextSungLine(state.target),
    taps: state.taps + 1,
  });
  return true;
}

/** Ends „Timing aufnehmen“; all taps become one undo step („Timing aufnehmen“). */
export function stopTimingSync(): void {
  const state = useTimingSyncStore.getState();
  if (!state.active) return;
  const before = sectionsBeforeSync;
  sectionsBeforeSync = null;
  useTimingSyncStore.setState({ active: false, target: null, taps: 0 });
  if (!before || state.taps === 0) return;
  const after = cloneSections(sections());
  // Back to the state before the take, then apply the take as one edit.
  useProjectStore.getState().setSections(before);
  applySectionEdit('recordTiming', after, { structural: false });
}

/** Forgets a running take without booking it (project closed/replaced). */
export function resetTimingSync(): void {
  sectionsBeforeSync = null;
  useTimingSyncStore.setState({ active: false, target: null, taps: 0 });
}

/** Removes all timing overrides of a section (undoable). */
export function clearSectionTiming(sectionId: string): boolean {
  const target = sections().find((s) => s.id === sectionId);
  if (!target || target.timing.length === 0) return false;
  const next = sections().map((s) => (s.id === sectionId ? { ...s, timing: [] } : { ...s }));
  return applySectionEdit('clearTiming', next, {
    highlightSectionId: sectionId,
    structural: false,
  });
}

/** Removes the override of one line (undoable). */
export function removeLineOverride(sectionId: string, line: number): boolean {
  const target = sections().find((s) => s.id === sectionId);
  if (!target?.timing.some((t) => t.line === line)) return false;
  const next = sections().map((s) =>
    s.id === sectionId ? { ...s, timing: s.timing.filter((t) => t.line !== line) } : { ...s },
  );
  return applySectionEdit('removeLineTiming', next, { structural: false });
}

/**
 * Moves the start of a line by `sixteenths` sixteenth bars and stores it as
 * an override (undoable). Stays between the neighbouring lines and inside
 * the section.
 */
export function nudgeLineTiming(sectionId: string, line: number, sixteenths: number): boolean {
  const project = useProjectStore.getState().project;
  const grid = project?.grid;
  const section = project?.sections.find((s) => s.id === sectionId);
  if (!grid || !section) return false;
  const timed = sectionTimedLines(grid, section);
  const entry = timed.find((l) => l.line === line);
  const current = entry?.startSec ?? lineStartSec(grid, section, line);
  const lower = timed.filter((l) => l.line < line).at(-1)?.startSec ?? -Infinity;
  const upper = timed.find((l) => l.line > line)?.startSec ?? Infinity;
  const minSec = Number.isFinite(lower) ? lower + 0.001 : -Infinity;
  const maxSec = Number.isFinite(upper) ? upper - 0.001 : Infinity;
  if (minSec > maxSec) return false;
  const moved = clampIntoSection(grid, section, nudgedLineStart(grid, current, sixteenths));
  const startSec = Math.min(Math.max(moved, minSec), maxSec);
  if (Math.abs(startSec - current) < 1e-6) return false;
  const timing = [...section.timing.filter((t) => t.line !== line), { line, startSec }].sort(
    (a, b) => a.line - b.line,
  );
  const next = project.sections.map((s) => (s.id === sectionId ? { ...s, timing } : { ...s }));
  return applySectionEdit('nudgeTiming', next, { structural: false });
}
