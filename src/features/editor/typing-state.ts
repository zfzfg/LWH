/** When the user last typed in a section editor (S07: follow mode pauses while typing). */
let lastTypedAt = Number.NEGATIVE_INFINITY;

export function noteTyping(now: number = performance.now()): void {
  lastTypedAt = now;
}

/** True within `windowMs` after the last keystroke in an editor. */
export function typedRecently(windowMs = 2000, now: number = performance.now()): boolean {
  return now - lastTypedAt < windowMs;
}
