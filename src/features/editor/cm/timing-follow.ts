import { MapMode, type ChangeSet, type Text } from '@codemirror/state';
import type { LineTiming } from '@/lib/project/types';

/**
 * Timing overrides move with their lines when the text changes (plan S08):
 * the start of each overridden line is mapped through the CodeMirror change
 * set. A line whose text was deleted entirely loses its override; when two
 * overrides land on one line (lines joined), the upper line's wins.
 * Returns the input array unchanged when nothing moved.
 */
export function mapTimingThroughChanges(
  timing: readonly LineTiming[],
  before: Text,
  changes: ChangeSet,
  after: Text,
): readonly LineTiming[] {
  if (timing.length === 0 || changes.empty) return timing;
  const mapped = new Map<number, LineTiming>();
  let moved = false;
  for (const entry of [...timing].sort((a, b) => a.line - b.line)) {
    if (entry.line + 1 > before.lines) {
      moved = true;
      continue;
    }
    const line = before.line(entry.line + 1);
    // A line whose text was deleted (first and last character gone) drops
    // its override; so does a line removed together with its line break.
    const textGone =
      line.length > 0 &&
      changes.mapPos(line.from, 1, MapMode.TrackAfter) === null &&
      changes.mapPos(line.to, -1, MapMode.TrackBefore) === null;
    const lineGone = changes.mapPos(line.from, 1, MapMode.TrackDel) === null;
    if (textGone || lineGone) {
      moved = true;
      continue;
    }
    const pos = changes.mapPos(line.from, 1);
    const index = after.lineAt(Math.min(pos, after.length)).number - 1;
    if (index !== entry.line) moved = true;
    if (mapped.has(index)) {
      moved = true;
      continue;
    }
    mapped.set(index, { line: index, startSec: entry.startSec });
  }
  return moved ? [...mapped.values()].sort((a, b) => a.line - b.line) : timing;
}
