import { describe, expect, it } from 'vitest';
import type { Grid, Section } from '@/lib/project/types';
import expectedJson from '../../../crates/lwh-core/tests/fixtures/timing/parity_expected.json';
import inputJson from '../../../crates/lwh-core/tests/fixtures/timing/parity_input.json';
import { buildTimingMap } from './timing-engine';

/**
 * Parity between the karaoke timing engine and `lwh-core::timing` (LRC
 * export, S13b): both sides compute the same shared fixture and must match
 * `parity_expected.json` (Rust: `tests/timing_parity.rs`).
 */
interface ExpectedLine {
  sectionIndex: number;
  line: number;
  startSec: number;
  endSec: number;
  rest: boolean;
  override: boolean;
}

function compute(grid: Grid, sections: Section[]): ExpectedLine[] {
  return buildTimingMap(grid, sections).lines.map((l) => ({
    sectionIndex: l.sectionIndex,
    line: l.line,
    startSec: Number(l.startSec.toFixed(9)),
    endSec: Number(l.endSec.toFixed(9)),
    rest: l.rest,
    override: l.override,
  }));
}

describe('timing parity with lwh-core (S13b)', () => {
  const input = inputJson as unknown as { grids: Record<string, Grid>; sections: Section[] };

  it('matches the shared expected timing for constant tempo and a tempo map', () => {
    const actual = Object.fromEntries(
      Object.entries(input.grids).map(([name, grid]) => [name, compute(grid, input.sections)]),
    );
    const expected = expectedJson as Record<string, ExpectedLine[]>;
    for (const name of Object.keys(input.grids)) {
      const lines = actual[name] ?? [];
      const want = expected[name] ?? [];
      expect(lines.map((l) => [l.sectionIndex, l.line, l.rest, l.override])).toEqual(
        want.map((l) => [l.sectionIndex, l.line, l.rest, l.override]),
      );
      lines.forEach((l, i) => {
        expect(l.startSec).toBeCloseTo(want[i]?.startSec ?? NaN, 9);
        expect(l.endSec).toBeCloseTo(want[i]?.endSec ?? NaN, 9);
      });
    }
  });
});
