import { getPlaybackPosition, subscribePlaybackPosition, useAudioStore } from './audioStore';

/**
 * Repetition counter for „Sektion üben“ (plan S08): counts the passes through
 * the active loop while it plays. Pass 1 starts when the playhead enters the
 * loop; every wrap from the loop end back to its start adds one. A changed or
 * disabled loop starts over. Runs outside React (position listener); views
 * read it through {@link subscribeLoopPass}.
 */

let pass = 0;
let lastPos = Number.NaN;
let loopKey = '';
const listeners = new Set<(pass: number) => void>();

function setPass(next: number): void {
  if (next === pass) return;
  pass = next;
  for (const listener of listeners) listener(pass);
}

/** Current pass through the loop (`0` = no loop running). */
export function getLoopPass(): number {
  return pass;
}

/** Subscribes to pass changes. */
export function subscribeLoopPass(listener: (pass: number) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Feeds one playhead position (exported for tests). */
export function trackLoopPosition(
  sec: number,
  loop: { startSec: number; endSec: number; enabled: boolean },
  playing: boolean,
): void {
  const key = loop.enabled ? `${String(loop.startSec)}:${String(loop.endSec)}` : '';
  if (key !== loopKey) {
    loopKey = key;
    lastPos = Number.NaN;
    setPass(0);
  }
  if (!loop.enabled || loop.endSec <= loop.startSec) return;
  const length = loop.endSec - loop.startSec;
  const inside = sec >= loop.startSec - 1e-3 && sec <= loop.endSec + 1e-3;
  if (playing && inside) {
    if (pass === 0) setPass(1);
    else if (lastPos - sec > length / 2) setPass(pass + 1);
  }
  lastPos = sec;
}

/** Starts counting (main and stage window); returns the stop function. */
export function startLoopPassTracker(): () => void {
  const feed = (sec: number) => {
    const { loop, playbackState } = useAudioStore.getState();
    trackLoopPosition(sec, loop, playbackState === 'playing');
  };
  feed(getPlaybackPosition());
  const unsubscribePosition = subscribePlaybackPosition(feed);
  const unsubscribeLoop = useAudioStore.subscribe((state, prev) => {
    if (state.loop !== prev.loop) {
      trackLoopPosition(getPlaybackPosition(), state.loop, state.playbackState === 'playing');
    }
  });
  return () => {
    unsubscribePosition();
    unsubscribeLoop();
  };
}

/** Test hook. */
export function resetLoopPasses(): void {
  pass = 0;
  lastPos = Number.NaN;
  loopKey = '';
}
