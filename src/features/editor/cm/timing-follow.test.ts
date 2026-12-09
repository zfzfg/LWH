import { ChangeSet, Text } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { mapTimingThroughChanges } from './timing-follow';

const doc = Text.of(['eins', 'zwei', 'drei', 'vier']);
const timing = [
  { line: 1, startSec: 4 },
  { line: 3, startSec: 9 },
];

function apply(spec: { from: number; to?: number; insert?: string }) {
  const changes = ChangeSet.of(spec, doc.length);
  return mapTimingThroughChanges(timing, doc, changes, changes.apply(doc));
}

describe('mapTimingThroughChanges', () => {
  it('keeps overrides when a line is edited in place', () => {
    expect(apply({ from: 6, insert: 'x' })).toBe(timing);
    // Typing at the very start of the overridden line stays on it.
    expect(apply({ from: 5, insert: 'yo ' })).toBe(timing);
  });

  it('moves overrides down when a line is inserted above', () => {
    expect(apply({ from: 0, insert: 'neu\n' })).toEqual([
      { line: 2, startSec: 4 },
      { line: 4, startSec: 9 },
    ]);
    // Enter at the start of „zwei“ pushes its text (and override) down.
    expect(apply({ from: 5, insert: '\n' })).toEqual([
      { line: 2, startSec: 4 },
      { line: 4, startSec: 9 },
    ]);
  });

  it('moves overrides up when a line above is removed', () => {
    // Delete „eins\n“.
    expect(apply({ from: 0, to: 5 })).toEqual([
      { line: 0, startSec: 4 },
      { line: 2, startSec: 9 },
    ]);
  });

  it('drops the override of a deleted line', () => {
    // Delete „\nzwei“ (the line and its break).
    expect(apply({ from: 4, to: 9 })).toEqual([{ line: 2, startSec: 9 }]);
    // Delete the text of „zwei“ only.
    expect(apply({ from: 5, to: 9 })).toEqual([{ line: 3, startSec: 9 }]);
  });

  it('keeps the upper override when lines are joined', () => {
    const both = [
      { line: 2, startSec: 6 },
      { line: 3, startSec: 9 },
    ];
    // Join „drei“ and „vier“ (delete the break between them).
    const changes = ChangeSet.of({ from: 14, to: 15 }, doc.length);
    expect(mapTimingThroughChanges(both, doc, changes, changes.apply(doc))).toEqual([
      { line: 2, startSec: 6 },
    ]);
  });
});
