/**
 * Stable marker-colour assignment for rhyme groups (plan S11, §3.4).
 *
 * Colours are handed out in the §3.4 order (index 0 = first marker). While
 * typing, a group that survives (same stable key) keeps its colour; colours
 * of vanished groups are reused first (lowest free index). With more than
 * eight groups the index keeps growing and the renderer adds underline
 * variants (`variant = floor(index / 8)`).
 */
export class RhymeColorAssignment {
  private readonly bySection = new Map<string, Map<string, number>>();

  /** Colour index per group id for one fresh analysis of a section. */
  assign(sectionId: string, groups: readonly { id: number; key: string }[]): Map<number, number> {
    const kept = this.bySection.get(sectionId) ?? new Map<string, number>();
    const presentKeys = new Set(groups.map((g) => g.key));
    const next = new Map<string, number>();
    for (const [key, index] of kept) {
      if (presentKeys.has(key)) next.set(key, index);
    }
    const used = new Set(next.values());
    const result = new Map<number, number>();
    for (const group of groups) {
      let index = next.get(group.key);
      if (index === undefined) {
        index = 0;
        while (used.has(index)) index += 1;
        used.add(index);
        next.set(group.key, index);
      }
      result.set(group.id, index);
    }
    this.bySection.set(sectionId, next);
    return result;
  }

  /** Drops all assignments of a section (project closed/changed). */
  forget(sectionId: string): void {
    this.bySection.delete(sectionId);
  }
}

/** Marker colour slot (0–7) and underline variant of a colour index. */
export function colorSlot(index: number): { slot: number; variant: number } {
  return { slot: ((index % 8) + 8) % 8, variant: Math.floor(index / 8) };
}
