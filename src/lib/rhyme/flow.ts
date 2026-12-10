import type { FlowTarget } from '@/lib/backend/bindings';
import { barStartSec, type Grid, type Section } from '@/lib/project/types';

/**
 * Flow meter maths (plan S11, concept 2.3): syllable density per beat and
 * per second, against the project's flow target and the warning thresholds.
 * Pure functions – the editor gutter renders the result.
 */

export type { FlowTarget };

/** Target syllables per beat of each project flow target. */
export const FLOW_TARGET_PER_BEAT: Record<FlowTarget, number> = {
  relaxed: 2,
  normal: 3,
  double: 4,
};

/** Density above this (syllables per beat) is „sehr dicht“. */
export const FLOW_DENSE_PER_BEAT = 4.5;
/** Density below this (syllables per beat) is a sparse-flow hint. */
export const FLOW_SPARSE_PER_BEAT = 1;

export type FlowLevel = 'ok' | 'sparse' | 'dense' | 'tooFast';

export interface LineFlow {
  /** Syllables of the line (ad-libs per setting). */
  syllables: number;
  /** Beats the line spans (barsPerLine × beatsPerBar). */
  beats: number;
  /** Line duration in seconds under the (possibly variable) tempo map. */
  durationSec: number;
  /** Syllables per beat. */
  perBeat: number;
  /** Syllables per second. */
  perSecond: number;
  /** Difference to the previous non-empty line's per-beat density. */
  deltaPerBeat: number | null;
  level: FlowLevel;
  /** Mini-bar fill: density relative to the dense threshold (0…1). */
  fill: number;
}

export interface FlowInput {
  /** Syllable count per non-empty line, in line order (index = line). */
  syllablesByLine: readonly (number | undefined)[];
  grid: Grid;
  section: Pick<Section, 'startBar' | 'barsPerLine'>;
  /** „Kaum rappbar“ threshold in syllables per second (setting, S11). */
  warnPerSecond: number;
}

/** Beats and seconds one line spans under the tempo map. */
export function lineSpan(
  grid: Grid,
  section: Pick<Section, 'startBar' | 'barsPerLine'>,
  lineIndex: number,
): { beats: number; durationSec: number } {
  const beats = section.barsPerLine * grid.beatsPerBar;
  const startBar = section.startBar + lineIndex * section.barsPerLine;
  const durationSec = Math.max(
    0.001,
    barStartSec(grid, startBar + section.barsPerLine) - barStartSec(grid, startBar),
  );
  return { beats, durationSec };
}

/** Density of one line (without the previous-line delta). */
export function computeLineFlow(
  syllables: number,
  grid: Grid,
  section: Pick<Section, 'startBar' | 'barsPerLine'>,
  lineIndex: number,
  warnPerSecond: number,
): LineFlow {
  const { beats, durationSec } = lineSpan(grid, section, lineIndex);
  const perBeat = beats > 0 ? syllables / beats : 0;
  const perSecond = durationSec > 0 ? syllables / durationSec : 0;
  const level: FlowLevel =
    perSecond > warnPerSecond
      ? 'tooFast'
      : perBeat > FLOW_DENSE_PER_BEAT
        ? 'dense'
        : syllables > 0 && perBeat < FLOW_SPARSE_PER_BEAT
          ? 'sparse'
          : 'ok';
  return {
    syllables,
    beats,
    durationSec,
    perBeat,
    perSecond,
    deltaPerBeat: null,
    level,
    fill: Math.min(1, perBeat / FLOW_DENSE_PER_BEAT),
  };
}

/** Flows for every line of a section; empty/unknown lines are `undefined`. */
export function computeLineFlows(input: FlowInput): Map<number, LineFlow> {
  const flows = new Map<number, LineFlow>();
  let previousPerBeat: number | null = null;
  input.syllablesByLine.forEach((syllables, lineIndex) => {
    if (syllables === undefined || syllables === 0) return;
    const flow = computeLineFlow(
      syllables,
      input.grid,
      input.section,
      lineIndex,
      input.warnPerSecond,
    );
    flow.deltaPerBeat = previousPerBeat === null ? null : flow.perBeat - previousPerBeat;
    previousPerBeat = flow.perBeat;
    flows.set(lineIndex, flow);
  });
  return flows;
}
