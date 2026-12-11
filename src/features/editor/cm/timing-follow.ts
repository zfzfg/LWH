import { MapMode, type ChangeSet, type Text } from '@codemirror/state';
import type { LineTiming } from '@/lib/project/types';

/**
 * Timing overrides move with their lines when the text changes (plan S08):
 * the start of each overridden line is mapped through the CodeMirror change
 * set. A line whose text was deleted entirely loses its override; when two
 * overrides land on one line (lines joined), the upper line's wins.
 * Two swapped neighbouring lines exchange their overrides. Returns the
 * input array unchanged when nothing moved.
 */
export function mapTimingThroughChanges(
  timing: readonly LineTiming[],
  before: Text,
  changes: ChangeSet,
  after: Text,
): readonly LineTiming[] {
  if (timing.length === 0 || changes.empty) return timing;
  // Adjacent line swaps (move line up/down): a whole-line replacement that
  // exchanges exactly two neighbouring lines. Position mapping alone cannot
  // tell the lines apart inside the replaced range (both line starts map to
  // the end of the insert, so one override would win and the other drop),
  // so swapped lines are mapped by index instead.
  const swaps = new Map<number, number>();
  changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
    const first = before.lineAt(fromA);
    if (first.from !== fromA || first.number >= before.lines) return;
    const second = before.line(first.number + 1);
    if (second.to !== toA) return;
    if (inserted.toString() !== `${second.text}\n${first.text}`) return;
    swaps.set(first.number - 1, second.number - 1);
    swaps.set(second.number - 1, first.number - 1);
  });
  const mapped = new Map<number, LineTiming>();
  let moved = false;
  for (const entry of [...timing].sort((a, b) => a.line - b.line)) {
    if (entry.line + 1 > before.lines) {
      moved = true;
      continue;
    }
    const swappedTo = swaps.get(entry.line);
    if (swappedTo !== undefined) {
      moved = true;
      if (!mapped.has(swappedTo)) {
        mapped.set(swappedTo, { line: swappedTo, startSec: entry.startSec });
      }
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
