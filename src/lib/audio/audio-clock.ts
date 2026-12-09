import type { LoopRange, PlaybackStatus } from '@/lib/backend';

const SMOOTH_THRESHOLD_SEC = 0.02;
const SMOOTH_TAU_SEC = 0.08;
const RESIDUAL_EPSILON_SEC = 0.0001;
const SEEK_ACK_WINDOW_MS = 250;
const SEEK_ACK_TOLERANCE_SEC = 0.15;

export interface AudioClockOptions {
  now?: () => number;
  requestFrame?: (cb: (timestamp: number) => void) => number;
  cancelFrame?: (id: number) => void;
  isHidden?: () => boolean;
}

export type PositionListener = (positionSec: number, nowMs: number) => void;
/** Returns `true` to stay scheduled on the next animation frame, `false` when done. */
export type FrameAnimator = (nowMs: number) => boolean;

interface PendingSeek {
  targetSec: number;
  startedAtMs: number;
  expiresAtMs: number;
}

const DEFAULT_LOOP: LoopRange = { startSec: 0, endSec: 0, enabled: false };

function clampSec(value: number, durationSec: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  if (!Number.isFinite(durationSec) || durationSec <= 0) return 0;
  return Math.min(durationSec, value);
}

function hasActiveLoop(loop: LoopRange): boolean {
  return (
    loop.enabled &&
    Number.isFinite(loop.startSec) &&
    Number.isFinite(loop.endSec) &&
    loop.endSec > loop.startSec
  );
}

function advanceTime(
  startSec: number,
  deltaSec: number,
  durationSec: number,
  loop: LoopRange,
  wrapBeforeStart: boolean,
): number {
  const raw = startSec + deltaSec;
  if (hasActiveLoop(loop)) {
    const len = loop.endSec - loop.startSec;
    if (raw >= loop.endSec) {
      return loop.startSec + ((raw - loop.startSec) % len);
    }
    if (wrapBeforeStart && raw < loop.startSec) {
      const mod = (((raw - loop.startSec) % len) + len) % len;
      return loop.startSec + mod;
    }
    return Math.max(0, raw);
  }
  return clampSec(raw, durationSec);
}

function wrappedDiff(a: number, b: number, loop: LoopRange): number {
  const diff = a - b;
  if (!hasActiveLoop(loop)) return diff;
  const len = loop.endSec - loop.startSec;
  if (len <= 0) return diff;
  // Compare modulo loop length only when both positions are within/near the active loop.
  if (a >= loop.startSec - len * 0.25 && b >= loop.startSec - len * 0.25) {
    let wrapped = diff % len;
    if (wrapped > len / 2) wrapped -= len;
    if (wrapped < -len / 2) wrapped += len;
    return wrapped;
  }
  return diff;
}

/**
 * Frontend playback clock (plan S04, §3.7 rule 11):
 * - subscribes to backend `PlaybackStatus` updates (~30 Hz)
 * - interpolates between updates with `performance.now()`
 * - smoothly corrects drift < 20 ms without backward jumps; snaps >= 20 ms
 * - applies optimistic seeks without snapping back to in-flight status packets
 * - drives one central `requestAnimationFrame` loop only while playing or animating
 */
export class AudioClock {
  private readonly now: () => number;
  private readonly requestFrame: (cb: (timestamp: number) => void) => number;
  private readonly cancelFrame: (id: number) => void;
  private readonly isHidden: () => boolean;

  private playing = false;
  private durationSec = 0;
  private loop: LoopRange = { ...DEFAULT_LOOP };
  private anchorPosSec = 0;
  private anchorTimeMs = 0;
  private residualSec = 0;
  private pendingSeek: PendingSeek | null = null;

  private rafId: number | null = null;
  private visibilityBound = false;
  private readonly subscribers = new Set<PositionListener>();
  private readonly animators = new Set<FrameAnimator>();

  constructor(options: AudioClockOptions = {}) {
    this.now = options.now ?? (() => performance.now());
    this.requestFrame = options.requestFrame ?? ((cb) => globalThis.requestAnimationFrame(cb));
    this.cancelFrame =
      options.cancelFrame ??
      ((id) => {
        globalThis.cancelAnimationFrame(id);
      });
    this.isHidden =
      options.isHidden ??
      (() => typeof document !== 'undefined' && document.visibilityState === 'hidden');
    this.anchorTimeMs = this.now();
  }

  get isPlaying(): boolean {
    return this.playing;
  }

  /** Whether the central rAF loop currently has a scheduled animation frame. */
  get isLoopActive(): boolean {
    return this.rafId !== null;
  }

  /**
   * Remaining count-in in seconds (S08). During a count-in the anchor time
   * lies in the future, so {@link position} waits at the target until the
   * music starts.
   */
  countInRemaining(atMs: number = this.now()): number {
    return this.playing ? Math.max(0, (this.anchorTimeMs - atMs) / 1000) : 0;
  }

  /** Current interpolated playback position in seconds. */
  position(atMs: number = this.now()): number {
    if (!this.playing) {
      return clampSec(this.anchorPosSec, this.durationSec);
    }
    const elapsedSec = Math.max(0, (atMs - this.anchorTimeMs) / 1000);
    const drift =
      Math.abs(this.residualSec) < RESIDUAL_EPSILON_SEC
        ? 0
        : this.residualSec * Math.exp(-elapsedSec / SMOOTH_TAU_SEC);
    const wrapBeforeStart = hasActiveLoop(this.loop) && this.anchorPosSec >= this.loop.startSec;
    return advanceTime(
      this.anchorPosSec,
      elapsedSec + drift,
      this.durationSec,
      this.loop,
      wrapBeforeStart,
    );
  }

  /** Reconciles the clock with an authoritative backend status snapshot. */
  applyStatus(status: PlaybackStatus): void {
    const now = this.now();

    if (this.pendingSeek) {
      const trackReset =
        status.state === 'stopped' || Math.abs(status.durationSec - this.durationSec) > 0.01;
      if (trackReset) {
        this.pendingSeek = null;
      } else {
        const expected = advanceTime(
          this.pendingSeek.targetSec,
          status.state === 'playing' ? Math.max(0, (now - this.pendingSeek.startedAtMs) / 1000) : 0,
          status.durationSec,
          status.loop,
          hasActiveLoop(status.loop) && this.pendingSeek.targetSec >= status.loop.startSec,
        );
        const reported = clampSec(status.positionSec, status.durationSec);
        const ackDist = Math.abs(wrappedDiff(expected, reported, status.loop));
        if (ackDist <= SEEK_ACK_TOLERANCE_SEC || now >= this.pendingSeek.expiresAtMs) {
          this.pendingSeek = null;
        } else {
          // Ignore stale pre-seek position while keeping coarse state synced.
          this.durationSec = Math.max(0, status.durationSec);
          this.loop = { ...status.loop };
          this.playing = status.state === 'playing';
          this.syncLoop();
          return;
        }
      }
    }

    const prevDisplayed = this.position(now);
    const wasPlaying = this.playing;

    this.durationSec = Math.max(0, status.durationSec);
    this.loop = { ...status.loop };
    this.playing = status.state === 'playing';

    const reported = clampSec(status.positionSec, this.durationSec);
    const countIn = this.playing ? Math.max(0, status.countInSec ?? 0) : 0;

    if (countIn > 0) {
      // Count-in: hold the target until the clicks are over.
      this.anchorPosSec = reported;
      this.anchorTimeMs = now + countIn * 1000;
      this.residualSec = 0;
    } else if (!this.playing || !wasPlaying) {
      this.anchorPosSec = reported;
      this.anchorTimeMs = now;
      this.residualSec = 0;
    } else {
      const err = wrappedDiff(prevDisplayed, reported, this.loop);
      if (Math.abs(err) < SMOOTH_THRESHOLD_SEC) {
        this.anchorPosSec = reported;
        this.anchorTimeMs = now;
        this.residualSec = err;
      } else {
        this.anchorPosSec = reported;
        this.anchorTimeMs = now;
        this.residualSec = 0;
      }
    }

    this.syncLoop();
    this.emitPosition(this.position(now), now);
  }

  /** Applies an optimistic seek immediately before the backend round-trip completes. */
  seek(sec: number): void {
    const now = this.now();
    const clamped = clampSec(sec, this.durationSec);
    this.anchorPosSec = clamped;
    // Seeking during a count-in moves the target while the count-in continues.
    if (this.countInRemaining(now) <= 0) this.anchorTimeMs = now;
    this.residualSec = 0;
    this.pendingSeek = {
      targetSec: clamped,
      startedAtMs: now,
      expiresAtMs: now + SEEK_ACK_WINDOW_MS,
    };
    this.emitPosition(clamped, now);
  }

  /** Updates the loop region optimistically alongside backend commands. */
  setLoop(loop: LoopRange): void {
    const now = this.now();
    if (this.playing) {
      this.anchorPosSec = this.position(now);
      this.anchorTimeMs = now;
      this.residualSec = 0;
    }
    this.loop = { ...loop };
  }

  /** Subscribes a DOM/canvas frame consumer (no React state updates). */
  subscribe(listener: PositionListener): () => void {
    this.subscribers.add(listener);
    return () => {
      this.subscribers.delete(listener);
    };
  }

  /**
   * Registers a transient animation step on the central rAF loop.
   * The loop starts if idle and stops automatically when all animators return `false`
   * and playback is not active.
   */
  startAnimation(animator: FrameAnimator): () => void {
    this.animators.add(animator);
    this.syncLoop();
    return () => {
      this.animators.delete(animator);
      this.syncLoop();
    };
  }

  /** Stops all playback and animations and resets position to 0. */
  reset(): void {
    this.playing = false;
    this.durationSec = 0;
    this.loop = { ...DEFAULT_LOOP };
    this.anchorPosSec = 0;
    this.anchorTimeMs = this.now();
    this.residualSec = 0;
    this.pendingSeek = null;
    this.animators.clear();
    this.syncLoop();
    this.emitPosition(0, this.anchorTimeMs);
  }

  private emitPosition(positionSec: number, nowMs: number): void {
    for (const listener of this.subscribers) {
      listener(positionSec, nowMs);
    }
  }

  private shouldNeedVisibility(): boolean {
    return this.playing || this.animators.size > 0;
  }

  private shouldRunLoop(): boolean {
    return this.shouldNeedVisibility() && !this.isHidden();
  }

  private readonly onVisibilityChange = () => {
    if (this.isHidden()) {
      this.stopRaf();
    } else if (this.shouldRunLoop()) {
      const now = this.now();
      if (this.playing) {
        this.emitPosition(this.position(now), now);
      }
      this.startRaf();
    }
  };

  private bindVisibility(needed: boolean): void {
    if (typeof document === 'undefined') return;
    if (needed && !this.visibilityBound) {
      document.addEventListener('visibilitychange', this.onVisibilityChange);
      this.visibilityBound = true;
    } else if (!needed && this.visibilityBound) {
      document.removeEventListener('visibilitychange', this.onVisibilityChange);
      this.visibilityBound = false;
    }
  }

  private startRaf(): void {
    if (this.rafId !== null) return;
    this.rafId = this.requestFrame(this.tick);
  }

  private stopRaf(): void {
    if (this.rafId !== null) {
      this.cancelFrame(this.rafId);
      this.rafId = null;
    }
  }

  private syncLoop(): void {
    this.bindVisibility(this.shouldNeedVisibility());
    if (this.shouldRunLoop()) {
      this.startRaf();
    } else {
      this.stopRaf();
    }
  }

  private readonly tick = () => {
    this.rafId = null;
    const now = this.now();

    if (this.animators.size > 0) {
      for (const step of Array.from(this.animators)) {
        if (!step(now)) {
          this.animators.delete(step);
        }
      }
    }

    if (this.playing) {
      this.emitPosition(this.position(now), now);
    }

    this.syncLoop();
  };
}
