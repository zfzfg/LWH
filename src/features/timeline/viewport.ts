import type { PeakLevelInfo, PeakPyramidInfo } from '@/lib/backend';

export interface TimelineViewport {
  /** Left edge of the visible window in seconds. */
  viewStartSec: number;
  /** Visible time span in seconds (between `minVisibleDuration` and `durationSec`). */
  visibleDurationSec: number;
}

export interface TimeTick {
  sec: number;
  major: boolean;
}

export interface TimeTicksResult {
  majorStepSec: number;
  minorStepSec: number;
  ticks: TimeTick[];
}

export const MAX_ZOOM_MIN_VISIBLE_SEC = 2;

const MAJOR_STEPS: readonly { step: number; subdivisions: number }[] = [
  { step: 0.1, subdivisions: 5 },
  { step: 0.25, subdivisions: 5 },
  { step: 0.5, subdivisions: 5 },
  { step: 1, subdivisions: 5 },
  { step: 2, subdivisions: 4 },
  { step: 5, subdivisions: 5 },
  { step: 10, subdivisions: 5 },
  { step: 15, subdivisions: 3 },
  { step: 30, subdivisions: 3 },
  { step: 60, subdivisions: 4 },
  { step: 120, subdivisions: 4 },
  { step: 300, subdivisions: 5 },
  { step: 600, subdivisions: 5 },
];

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

/** Minimum visible duration (~2 s for tracks >= 2 s, or full track if shorter). */
export function minVisibleDuration(durationSec: number): number {
  if (!Number.isFinite(durationSec) || durationSec <= 0) return 0;
  return Math.min(durationSec, MAX_ZOOM_MIN_VISIBLE_SEC);
}

/** Clamps a viewport so it stays within `[0, durationSec]` and zoom bounds. */
export function clampViewport(viewport: TimelineViewport, durationSec: number): TimelineViewport {
  if (!Number.isFinite(durationSec) || durationSec <= 0) {
    return { viewStartSec: 0, visibleDurationSec: 0 };
  }
  const minVis = minVisibleDuration(durationSec);
  const visibleDurationSec = clamp(viewport.visibleDurationSec, minVis, durationSec);
  const maxStart = Math.max(0, durationSec - visibleDurationSec);
  const viewStartSec = clamp(viewport.viewStartSec, 0, maxStart);
  return { viewStartSec, visibleDurationSec };
}

/** Returns the unzoomed viewport showing the whole song. */
export function fitWholeSongViewport(durationSec: number): TimelineViewport {
  const safe = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 0;
  return { viewStartSec: 0, visibleDurationSec: safe };
}

export function isWholeSongViewport(viewport: TimelineViewport, durationSec: number): boolean {
  if (!Number.isFinite(durationSec) || durationSec <= 0) return true;
  return viewport.visibleDurationSec >= durationSec - 1e-4;
}

export function isMaxZoomViewport(viewport: TimelineViewport, durationSec: number): boolean {
  const minVis = minVisibleDuration(durationSec);
  if (durationSec <= 0) return true;
  return viewport.visibleDurationSec <= minVis + 1e-4;
}

/** Converts a timestamp in seconds to a horizontal CSS pixel offset in the viewport. */
export function timeToX(sec: number, viewport: TimelineViewport, widthPx: number): number {
  if (widthPx <= 0 || viewport.visibleDurationSec <= 0 || !Number.isFinite(sec)) return 0;
  return ((sec - viewport.viewStartSec) / viewport.visibleDurationSec) * widthPx;
}

/** Converts a horizontal CSS pixel offset to a clamped timestamp in `[0, durationSec]`. */
export function xToTime(
  x: number,
  viewport: TimelineViewport,
  widthPx: number,
  durationSec: number,
): number {
  if (widthPx <= 0 || viewport.visibleDurationSec <= 0 || durationSec <= 0 || !Number.isFinite(x)) {
    return 0;
  }
  const sec = viewport.viewStartSec + (x / widthPx) * viewport.visibleDurationSec;
  return clamp(sec, 0, durationSec);
}

/**
 * Zooms the viewport by `factor` (> 1 zooms in, < 1 zooms out) while keeping
 * the timestamp under `anchorX` stationary unless clamped by track boundaries.
 */
export function zoomViewportAt(
  viewport: TimelineViewport,
  durationSec: number,
  widthPx: number,
  anchorX: number,
  factor: number,
): TimelineViewport {
  if (durationSec <= 0 || widthPx <= 0 || !Number.isFinite(factor) || factor <= 0) {
    return clampViewport(viewport, durationSec);
  }
  const current = clampViewport(viewport, durationSec);
  const fraction = clamp(anchorX / widthPx, 0, 1);
  const anchorTime = current.viewStartSec + fraction * current.visibleDurationSec;
  const minVis = minVisibleDuration(durationSec);
  const nextVisible = clamp(current.visibleDurationSec / factor, minVis, durationSec);
  const nextStart = anchorTime - fraction * nextVisible;
  return clampViewport({ viewStartSec: nextStart, visibleDurationSec: nextVisible }, durationSec);
}

/** Anchor pixel X for keyboard/menu zoom: playhead if visible, else viewport center. */
export function zoomAnchorForCommand(
  viewport: TimelineViewport,
  playheadSec: number,
  widthPx: number,
): number {
  if (widthPx <= 0 || viewport.visibleDurationSec <= 0) return 0;
  if (
    playheadSec >= viewport.viewStartSec &&
    playheadSec <= viewport.viewStartSec + viewport.visibleDurationSec
  ) {
    return timeToX(playheadSec, viewport, widthPx);
  }
  return widthPx / 2;
}

/** Pans the viewport horizontally by `deltaPx` CSS pixels. */
export function panViewportByPx(
  viewport: TimelineViewport,
  durationSec: number,
  widthPx: number,
  deltaPx: number,
): TimelineViewport {
  if (durationSec <= 0 || widthPx <= 0 || !Number.isFinite(deltaPx)) {
    return clampViewport(viewport, durationSec);
  }
  const current = clampViewport(viewport, durationSec);
  const deltaSec = (deltaPx / widthPx) * current.visibleDurationSec;
  return clampViewport(
    {
      viewStartSec: current.viewStartSec + deltaSec,
      visibleDurationSec: current.visibleDurationSec,
    },
    durationSec,
  );
}

/**
 * Page-wise follow-playhead helper: returns an updated viewport if `playheadSec`
 * stepped outside the visible window while zoomed in, or `null` otherwise.
 */
export function followPlayheadPage(
  viewport: TimelineViewport,
  durationSec: number,
  playheadSec: number,
): TimelineViewport | null {
  if (durationSec <= 0 || isWholeSongViewport(viewport, durationSec)) return null;
  const current = clampViewport(viewport, durationSec);
  const viewEnd = current.viewStartSec + current.visibleDurationSec;

  if (playheadSec >= viewEnd - 1e-4 && viewEnd < durationSec - 1e-4) {
    const targetStart = playheadSec - current.visibleDurationSec * 0.08;
    const next = clampViewport(
      { viewStartSec: targetStart, visibleDurationSec: current.visibleDurationSec },
      durationSec,
    );
    return Math.abs(next.viewStartSec - current.viewStartSec) > 1e-4 ? next : null;
  }

  if (playheadSec < current.viewStartSec - 1e-4) {
    const targetStart = playheadSec - current.visibleDurationSec * 0.15;
    const next = clampViewport(
      { viewStartSec: targetStart, visibleDurationSec: current.visibleDurationSec },
      durationSec,
    );
    return Math.abs(next.viewStartSec - current.viewStartSec) > 1e-4 ? next : null;
  }

  return null;
}

/**
 * Chooses the coarsest peak pyramid level whose `framesPerBucket` does not
 * exceed `samplesPerPixel` (falling back to the finest level when zoomed in beyond level 0).
 */
export function selectPyramidLevel(
  peaksInfo: PeakPyramidInfo,
  visibleDurationSec: number,
  backingWidthPx: number,
): PeakLevelInfo | null {
  if (peaksInfo.levels.length === 0) return null;
  const sorted = [...peaksInfo.levels].sort((a, b) => a.framesPerBucket - b.framesPerBucket);
  const visibleSamples = Math.max(1, visibleDurationSec * peaksInfo.sampleRate);
  const samplesPerPixel = visibleSamples / Math.max(1, backingWidthPx);

  let chosen = sorted[0] ?? null;
  for (const level of sorted) {
    if (level.framesPerBucket <= samplesPerPixel) {
      chosen = level;
    } else {
      break;
    }
  }
  return chosen;
}

/** Computes ruler major/minor time ticks spaced cleanly for the current zoom and width. */
export function computeTimeTicks(
  viewStartSec: number,
  visibleDurationSec: number,
  widthPx: number,
): TimeTicksResult {
  if (visibleDurationSec <= 0 || widthPx <= 0) {
    return { majorStepSec: 1, minorStepSec: 1, ticks: [] };
  }
  const pxPerSec = widthPx / visibleDurationSec;
  const chosen = MAJOR_STEPS.find((entry) => entry.step * pxPerSec >= 76) ??
    MAJOR_STEPS[MAJOR_STEPS.length - 1] ?? { step: 600, subdivisions: 5 };

  const majorStepSec = chosen.step;
  let subdivisions = chosen.subdivisions;
  if ((majorStepSec / subdivisions) * pxPerSec < 10) {
    subdivisions = (majorStepSec / 2) * pxPerSec >= 10 ? 2 : 1;
  }
  const minorStepSec = majorStepSec / subdivisions;

  const firstIdx = Math.floor(viewStartSec / minorStepSec);
  const lastIdx = Math.ceil((viewStartSec + visibleDurationSec) / minorStepSec);
  const ticks: TimeTick[] = [];

  for (let idx = firstIdx; idx <= lastIdx; idx++) {
    if (idx < 0) continue;
    const sec = Number((idx * minorStepSec).toFixed(6));
    const major = idx % subdivisions === 0;
    ticks.push({ sec, major });
  }

  return { majorStepSec, minorStepSec, ticks };
}
