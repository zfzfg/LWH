import { describe, expect, it, vi } from 'vitest';
import { AudioClock } from './audio-clock';

function createFakeRaf() {
  let nextId = 1;
  const callbacks = new Map<number, (ts: number) => void>();
  const requestFrame = vi.fn((cb: (ts: number) => void) => {
    const id = nextId++;
    callbacks.set(id, cb);
    return id;
  });
  const cancelFrame = vi.fn((id: number) => {
    callbacks.delete(id);
  });
  const flush = (ts = 0) => {
    const batch = Array.from(callbacks.entries());
    callbacks.clear();
    for (const [, cb] of batch) cb(ts);
  };
  return { requestFrame, cancelFrame, flush, pendingCount: () => callbacks.size };
}

const LOOP_OFF = { startSec: 0, endSec: 0, enabled: false };

describe('AudioClock', () => {
  it('runs no rAF loop when paused or stopped', () => {
    const raf = createFakeRaf();
    const clock = new AudioClock({
      now: () => 0,
      requestFrame: raf.requestFrame,
      cancelFrame: raf.cancelFrame,
      isHidden: () => false,
    });

    expect(clock.isLoopActive).toBe(false);
    clock.applyStatus({ state: 'paused', positionSec: 4, durationSec: 60, loop: LOOP_OFF });
    expect(clock.isLoopActive).toBe(false);
    expect(raf.requestFrame).not.toHaveBeenCalled();

    clock.applyStatus({ state: 'playing', positionSec: 4, durationSec: 60, loop: LOOP_OFF });
    expect(clock.isLoopActive).toBe(true);
    expect(raf.pendingCount()).toBe(1);

    clock.applyStatus({ state: 'paused', positionSec: 4.1, durationSec: 60, loop: LOOP_OFF });
    expect(clock.isLoopActive).toBe(false);
    expect(raf.pendingCount()).toBe(0);
    expect(raf.cancelFrame).toHaveBeenCalledTimes(1);
  });

  it('interpolates between status updates and wraps loops accurately', () => {
    let now = 1000;
    const raf = createFakeRaf();
    const clock = new AudioClock({
      now: () => now,
      requestFrame: raf.requestFrame,
      cancelFrame: raf.cancelFrame,
      isHidden: () => false,
    });
    const positions: number[] = [];
    clock.subscribe((pos) => positions.push(pos));

    clock.applyStatus({
      state: 'playing',
      positionSec: 10,
      durationSec: 60,
      loop: { startSec: 10, endSec: 12, enabled: true },
    });

    now = 1500;
    raf.flush(now);
    expect(clock.position()).toBeCloseTo(10.5, 4);
    expect(positions[positions.length - 1]).toBeCloseTo(10.5, 4);

    // Advance past loop end (10 + 2.25 = 12.25 -> wraps to 10.25).
    now = 3250;
    raf.flush(now);
    expect(clock.position()).toBeCloseTo(10.25, 4);
  });

  it('smoothly catches up drift < 20 ms without jumping backwards and snaps >= 20 ms', () => {
    let now = 0;
    const raf = createFakeRaf();
    const clock = new AudioClock({
      now: () => now,
      requestFrame: raf.requestFrame,
      cancelFrame: raf.cancelFrame,
      isHidden: () => false,
    });

    clock.applyStatus({ state: 'playing', positionSec: 5.0, durationSec: 60, loop: LOOP_OFF });

    // 500 ms later, predicted = 5.500, backend reports 5.512 (+12 ms drift).
    now = 500;
    clock.applyStatus({ state: 'playing', positionSec: 5.512, durationSec: 60, loop: LOOP_OFF });
    // At the exact instant of status arrival, position stays continuous (5.500).
    expect(clock.position(500)).toBeCloseTo(5.5, 4);
    // Over the next 200 ms, residual decays smoothly toward true timeline (5.712).
    expect(clock.position(600)).toBeGreaterThan(5.6);
    expect(clock.position(600)).toBeLessThan(5.612);
    expect(clock.position(900)).toBeCloseTo(5.912, 3);

    // Negative 12 ms drift (predicted 5.912, reported 5.900): remains monotonically forward.
    now = 900;
    clock.applyStatus({ state: 'playing', positionSec: 5.9, durationSec: 60, loop: LOOP_OFF });
    const pAt900 = clock.position(900);
    const pAt916 = clock.position(916);
    expect(pAt900).toBeCloseTo(5.912, 3);
    expect(pAt916).toBeGreaterThan(pAt900);

    // Drift >= 20 ms snaps immediately.
    now = 1000;
    clock.applyStatus({ state: 'playing', positionSec: 8.0, durationSec: 60, loop: LOOP_OFF });
    expect(clock.position(1000)).toBeCloseTo(8.0, 4);
  });

  it('applies optimistic seek and ignores stale in-flight status packets briefly', () => {
    let now = 1000;
    const raf = createFakeRaf();
    const clock = new AudioClock({
      now: () => now,
      requestFrame: raf.requestFrame,
      cancelFrame: raf.cancelFrame,
      isHidden: () => false,
    });
    const seen: number[] = [];
    clock.subscribe((pos) => seen.push(pos));

    clock.applyStatus({ state: 'playing', positionSec: 2.0, durationSec: 60, loop: LOOP_OFF });
    now = 1050;
    clock.seek(30.0);
    expect(clock.position(1050)).toBeCloseTo(30.0, 4);
    expect(seen[seen.length - 1]).toBeCloseTo(30.0, 4);

    // Stale packet from before the seek arrives 16 ms later -> ignored.
    now = 1066;
    clock.applyStatus({ state: 'playing', positionSec: 2.066, durationSec: 60, loop: LOOP_OFF });
    expect(clock.position(1066)).toBeCloseTo(30.016, 3);

    // Seek acknowledgement arrives -> accepted.
    now = 1090;
    clock.applyStatus({ state: 'playing', positionSec: 30.04, durationSec: 60, loop: LOOP_OFF });
    expect(clock.position(1090)).toBeCloseTo(30.04, 3);
  });

  it('pauses the rAF loop when the document becomes hidden and resumes when visible', () => {
    let now = 0;
    let hidden = false;
    const raf = createFakeRaf();
    const clock = new AudioClock({
      now: () => now,
      requestFrame: raf.requestFrame,
      cancelFrame: raf.cancelFrame,
      isHidden: () => hidden,
    });

    clock.applyStatus({ state: 'playing', positionSec: 0, durationSec: 60, loop: LOOP_OFF });
    expect(clock.isLoopActive).toBe(true);

    hidden = true;
    document.dispatchEvent(new Event('visibilitychange'));
    expect(clock.isLoopActive).toBe(false);

    hidden = false;
    now = 250;
    document.dispatchEvent(new Event('visibilitychange'));
    expect(clock.isLoopActive).toBe(true);
    expect(clock.position(250)).toBeCloseTo(0.25, 4);
    clock.reset();
  });

  it('runs central rAF only while transient animations are active when paused', () => {
    let now = 0;
    const raf = createFakeRaf();
    const clock = new AudioClock({
      now: () => now,
      requestFrame: raf.requestFrame,
      cancelFrame: raf.cancelFrame,
      isHidden: () => false,
    });

    let steps = 0;
    clock.startAnimation(() => {
      steps++;
      return steps < 2;
    });
    expect(clock.isLoopActive).toBe(true);

    now = 16;
    raf.flush(now);
    expect(steps).toBe(1);
    expect(clock.isLoopActive).toBe(true);

    now = 32;
    raf.flush(now);
    expect(steps).toBe(2);
    expect(clock.isLoopActive).toBe(false);
  });

  it('drives smooth ~60fps ticks with fake timers while playing and stops on pause', () => {
    vi.useFakeTimers();
    try {
      const clock = new AudioClock();
      const seen: number[] = [];
      const unsub = clock.subscribe((pos) => seen.push(pos));

      clock.applyStatus({ state: 'playing', positionSec: 1.0, durationSec: 30, loop: LOOP_OFF });
      expect(clock.isLoopActive).toBe(true);

      vi.advanceTimersByTime(100);
      expect(seen.length).toBeGreaterThanOrEqual(4);
      expect(clock.position()).toBeGreaterThan(1.05);

      const countBeforePause = seen.length;
      clock.applyStatus({ state: 'paused', positionSec: 1.1, durationSec: 30, loop: LOOP_OFF });
      expect(clock.isLoopActive).toBe(false);
      vi.advanceTimersByTime(200);
      expect(seen.length).toBe(countBeforePause + 1);

      unsub();
      clock.reset();
    } finally {
      vi.useRealTimers();
    }
  });

  it('holds the target during a count-in and runs on when the music starts (S08)', () => {
    const raf = createFakeRaf();
    let now = 1000;
    const clock = new AudioClock({
      now: () => now,
      requestFrame: raf.requestFrame,
      cancelFrame: raf.cancelFrame,
      isHidden: () => false,
    });
    clock.applyStatus({ state: 'paused', positionSec: 10, durationSec: 60, loop: LOOP_OFF });
    clock.applyStatus({
      state: 'playing',
      positionSec: 10,
      durationSec: 60,
      loop: LOOP_OFF,
      countInSec: 2,
    });
    expect(clock.countInRemaining()).toBeCloseTo(2, 6);
    now += 1500;
    expect(clock.position()).toBeCloseTo(10, 6);
    expect(clock.countInRemaining()).toBeCloseTo(0.5, 6);
    // Updates during the count-in re-anchor the end of the count-in.
    clock.applyStatus({
      state: 'playing',
      positionSec: 10,
      durationSec: 60,
      loop: LOOP_OFF,
      countInSec: 0.5,
    });
    now += 750;
    expect(clock.countInRemaining()).toBe(0);
    expect(clock.position()).toBeCloseTo(10.25, 6);
    // First status after the count-in: small difference, smooth hand-over.
    clock.applyStatus({ state: 'playing', positionSec: 10.24, durationSec: 60, loop: LOOP_OFF });
    expect(clock.position()).toBeCloseTo(10.25, 2);
    clock.applyStatus({ state: 'paused', positionSec: 10.3, durationSec: 60, loop: LOOP_OFF });
    expect(clock.countInRemaining()).toBe(0);
  });
});
