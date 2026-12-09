import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getLoopPass, resetLoopPasses, subscribeLoopPass, trackLoopPosition } from './loop-passes';

const LOOP = { startSec: 10, endSec: 20, enabled: true };

beforeEach(() => {
  resetLoopPasses();
});

describe('loop pass counter (S08)', () => {
  it('starts pass 1 on entry, increments on wrap and resets when disabled or changed', () => {
    const seen: number[] = [];
    const unsubscribe = subscribeLoopPass((pass) => {
      seen.push(pass);
    });

    // Before the loop: nothing yet.
    trackLoopPosition(4, LOOP, true);
    expect(getLoopPass()).toBe(0);

    // Enters loop while playing → pass 1.
    trackLoopPosition(10.05, LOOP, true);
    trackLoopPosition(19.9, LOOP, true);
    // Wraps back to the loop start → pass 2.
    trackLoopPosition(10.02, LOOP, true);
    // Second wrap → pass 3.
    trackLoopPosition(19.95, LOOP, true);
    trackLoopPosition(10.01, LOOP, true);
    expect(getLoopPass()).toBe(3);

    // Pausing keeps the pass count until the loop changes or turns off.
    trackLoopPosition(12, LOOP, false);
    expect(getLoopPass()).toBe(3);

    // New loop bounds reset the counter before pass 1 starts.
    trackLoopPosition(12, { startSec: 12, endSec: 24, enabled: true }, true);
    expect(getLoopPass()).toBe(1);

    // Turning the loop off resets to 0.
    trackLoopPosition(14, { ...LOOP, enabled: false }, true);
    expect(getLoopPass()).toBe(0);
    expect(seen).toEqual([1, 2, 3, 0, 1, 0]);
    unsubscribe();
  });

  it('ignores zero-length loops and notifies only on actual changes', () => {
    const spy = vi.fn();
    const unsubscribe = subscribeLoopPass(spy);
    trackLoopPosition(5, { startSec: 5, endSec: 5, enabled: true }, true);
    expect(spy).not.toHaveBeenCalled();
    trackLoopPosition(11, LOOP, true);
    trackLoopPosition(12, LOOP, true);
    expect(spy).toHaveBeenCalledTimes(1);
    unsubscribe();
  });
});
