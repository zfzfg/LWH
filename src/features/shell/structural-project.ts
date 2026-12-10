import { useState } from 'react';
import type { Project, ProjectMeta, Section } from '@/lib/project/types';

function sameSections(a: readonly Section[], b: readonly Section[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  return a.every((s, i) => {
    const o = b[i];
    if (!o) return false;
    return (
      s.id === o.id &&
      s.kind === o.kind &&
      s.name === o.name &&
      s.startBar === o.startBar &&
      s.barCount === o.barCount &&
      s.barsPerLine === o.barsPerLine &&
      s.timing === o.timing
    );
  });
}

function sameMeta(a: ProjectMeta, b: ProjectMeta): boolean {
  if (a === b) return true;
  const { modifiedAt: _a, ...restA } = a;
  const { modifiedAt: _b, ...restB } = b;
  return JSON.stringify(restA) === JSON.stringify(restB);
}

/** True when only lyrics, notes or the modification time differ (S07). */
export function sameStructure(a: Project, b: Project): boolean {
  return (
    a === b ||
    (a.id === b.id &&
      a.audio === b.audio &&
      a.grid === b.grid &&
      a.orphanedLyrics === b.orphanedLyrics &&
      // Takes (S13) are structural for the timeline lanes: a new array
      // reference redraws them, typing lyrics keeps the same reference.
      a.takes === b.takes &&
      sameMeta(a.meta, b.meta) &&
      sameSections(a.sections, b.sections))
  );
}

/**
 * The project as seen by the timeline, toolbar and transport: a stable
 * reference while only text changes, so typing in the editor does not
 * re-render (or re-draw) the waveform per keystroke (S07, budget §2.5).
 */
export function useStructuralProject(project: Project): Project {
  const [stable, setStable] = useState(project);
  if (!sameStructure(stable, project)) {
    // Adjusting state during render (React docs pattern) – no extra effect pass.
    setStable(project);
    return project;
  }
  return stable;
}
