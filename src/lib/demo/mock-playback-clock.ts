/**
 * Simulated playback clock for the browser demo (plan S02): position advances
 * with wall-clock time while playing, loops inside an optional range. S04's
 * `AudioClock` consumes the same `{ playing, positionSec }` shape from the real
 * engine.
 */
export class MockPlaybackClock {
  private playing = false;
  private anchorSec = 0;
  private anchorTime = 0;
  private loop: { startSec: number; endSec: number } | null = null;

  constructor(
    readonly durationSec: number,
    private readonly now: () => number = () => performance.now(),
  ) {}

  get isPlaying(): boolean {
    return this.playing;
  }

  /** Remaining count-in in seconds (S08), `0` when none is running. */
  countInRemaining(): number {
    return this.playing ? Math.max(0, (this.anchorTime - this.now()) / 1000) : 0;
  }

  /** Current position in seconds. */
  position(): number {
    if (!this.playing) return this.anchorSec;
    // During a count-in the anchor lies in the future: the position waits.
    const raw = this.anchorSec + Math.max(0, this.now() - this.anchorTime) / 1000;
    if (this.loop && raw >= this.loop.endSec) {
      const length = this.loop.endSec - this.loop.startSec;
      return this.loop.startSec + ((raw - this.loop.startSec) % length);
    }
    if (raw >= this.durationSec) {
      // Reached the end: stop there like a real player.
      this.playing = false;
      this.anchorSec = this.durationSec;
      return this.durationSec;
    }
    return raw;
  }

  play(): void {
    if (this.playing) return;
    if (this.anchorSec >= this.durationSec) this.anchorSec = 0;
    this.anchorTime = this.now();
    this.playing = true;
  }

  /** Counts in for `seconds`, then plays from the current position (S08). */
  playCountIn(seconds: number): void {
    if (this.playing) return;
    if (this.anchorSec >= this.durationSec) this.anchorSec = 0;
    this.anchorTime = this.now() + Math.max(0, seconds) * 1000;
    this.playing = true;
  }

  pause(): void {
    this.anchorSec = this.position();
    this.playing = false;
  }

  seek(sec: number): void {
    const counting = this.countInRemaining() > 0;
    this.anchorSec = Math.min(this.durationSec, Math.max(0, sec));
    // A seek during the count-in moves the target, the count-in goes on.
    if (!counting) this.anchorTime = this.now();
  }

  setLoop(loop: { startSec: number; endSec: number } | null): void {
    this.anchorSec = this.position();
    this.anchorTime = this.now();
    this.loop = loop && loop.endSec > loop.startSec ? loop : null;
  }
}
