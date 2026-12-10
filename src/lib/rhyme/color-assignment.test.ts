import { describe, expect, it } from 'vitest';
import { RhymeColorAssignment, colorSlot } from './color-assignment';

describe('RhymeColorAssignment (S11)', () => {
  it('hands out marker colours in order of first appearance', () => {
    const assignment = new RhymeColorAssignment();
    const colors = assignment.assign('sec-1', [
      { id: 0, key: 'p:axt' },
      { id: 1, key: 'p:egen' },
      { id: 2, key: 'p:icht' },
    ]);
    expect([...colors.values()]).toEqual([0, 1, 2]);
  });

  it('keeps colours stable while typing and reuses freed slots', () => {
    const assignment = new RhymeColorAssignment();
    assignment.assign('sec-1', [
      { id: 0, key: 'p:axt' },
      { id: 1, key: 'p:egen' },
    ]);
    // Group A vanished, B survives (new id), C is new: B keeps slot 1,
    // C reuses the freed slot 0.
    const colors = assignment.assign('sec-1', [
      { id: 0, key: 'p:egen' },
      { id: 1, key: 'p:icht' },
    ]);
    expect(colors.get(0)).toBe(1);
    expect(colors.get(1)).toBe(0);
  });

  it('is independent per section and forgets on demand', () => {
    const assignment = new RhymeColorAssignment();
    assignment.assign('a', [{ id: 0, key: 'p:x' }]);
    const other = assignment.assign('b', [{ id: 0, key: 'p:x' }]);
    expect(other.get(0)).toBe(0);
    assignment.forget('a');
    const again = assignment.assign('a', [{ id: 0, key: 'p:y' }]);
    expect(again.get(0)).toBe(0);
  });

  it('maps indices beyond eight to underline variants', () => {
    expect(colorSlot(0)).toEqual({ slot: 0, variant: 0 });
    expect(colorSlot(7)).toEqual({ slot: 7, variant: 0 });
    expect(colorSlot(8)).toEqual({ slot: 0, variant: 1 });
    expect(colorSlot(17)).toEqual({ slot: 1, variant: 2 });
  });
});
