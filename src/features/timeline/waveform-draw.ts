import { formatTime } from '@/lib/format/time';
import { barSeconds, type Grid } from '@/lib/project/types';
import { computeTimeTicks, timeToX, type TimelineViewport } from './viewport';

/** Beat/bar grid lines for a viewport (plan S05); `null` when no grid exists. */
export interface GridLines {
  /** Beat times (grid beats, extended backwards into the pre-roll). */
  beats: number[];
  /** Bar start times. */
  bars: number[];
}

/** Computes visible beat/bar times for `grid` in `viewport` (capped counts). */
export function computeGridLines(
  grid: Grid | null,
  viewport: TimelineViewport,
  durationSec: number,
): GridLines | null {
  if (!grid || viewport.visibleDurationSec <= 0 || durationSec <= 0) return null;
  const bar = barSeconds(grid);
  const unit = bar / grid.beatsPerBar;
  if (!(bar > 0) || !(unit > 0)) return null;
  const viewEnd = viewport.viewStartSec + viewport.visibleDurationSec;
  const bars: number[] = [];
  const beats: number[] = [];
  const firstBarIdx = Math.floor((viewport.viewStartSec - grid.firstDownbeatSec) / bar) - 1;
  const lastBarIdx = Math.ceil((viewEnd - grid.firstDownbeatSec) / bar) + 1;
  for (let k = firstBarIdx; k <= lastBarIdx && bars.length < 4096; k++) {
    const t = grid.firstDownbeatSec + k * bar;
    if (t >= 0 && t <= durationSec) bars.push(t);
    for (let b = 0; b < grid.beatsPerBar && beats.length < 8192; b++) {
      const bt = t + b * unit;
      if (bt >= 0 && bt <= durationSec) beats.push(bt);
    }
  }
  return { beats, bars };
}

export interface TimelineThemeColors {
  peakUnplayed: string;
  rmsUnplayed: string;
  peakPlayed: string;
  rmsPlayed: string;
  line: string;
  text2: string;
  monoFont: string;
}

/** Reads resolved CSS token colors directly from the DOM element so themes stay in sync. */
export function readTimelineColors(el: Element): TimelineThemeColors {
  const s = getComputedStyle(el);
  return {
    peakUnplayed: s.getPropertyValue('--lwh-text-3').trim() || '#9a978f',
    rmsUnplayed: s.getPropertyValue('--lwh-text-2').trim() || '#b4b1ab',
    peakPlayed: s.getPropertyValue('--lwh-text-2').trim() || '#b4b1ab',
    rmsPlayed: s.getPropertyValue('--lwh-text-1').trim() || '#edebe7',
    line: s.getPropertyValue('--lwh-border').trim() || '#3a3840',
    text2: s.getPropertyValue('--lwh-text-2').trim() || '#b4b1ab',
    monoFont: s.getPropertyValue('--lwh-font-mono').trim() || 'ui-monospace, monospace',
  };
}

export interface WaveformPaths {
  peakPath: Path2D;
  rmsPath: Path2D;
}

/**
 * Computes closed `Path2D` envelopes (peak + RMS) for the visible viewport at
 * physical pixel resolution, avoiding gaps on fractional scaling (125%, 150%, 200%).
 */
export function buildWaveformPaths(
  peaks: Int16Array,
  sampleRate: number,
  framesPerBucket: number,
  viewport: TimelineViewport,
  durationSec: number,
  widthPx: number,
  heightPx: number,
  dpr: number,
): WaveformPaths | null {
  if (typeof Path2D === 'undefined') return null;
  const totalBuckets = Math.floor(peaks.length / 3);
  const peakPath = new Path2D();
  const rmsPath = new Path2D();

  if (
    totalBuckets <= 0 ||
    widthPx <= 0 ||
    heightPx <= 0 ||
    viewport.visibleDurationSec <= 0 ||
    sampleRate <= 0 ||
    framesPerBucket <= 0
  ) {
    return { peakPath, rmsPath };
  }

  const columns = Math.max(1, Math.round(widthPx * dpr));
  const dx = widthPx / columns;
  const midY = heightPx / 2;
  const halfH = Math.max(1, heightPx * 0.45);
  const endTrackX = Math.min(widthPx, Math.max(0, timeToX(durationSec, viewport, widthPx)));

  const maxColumns = Math.min(columns, Math.ceil(endTrackX / dx) + 1);
  if (maxColumns <= 0) return { peakPath, rmsPath };

  const peakTop = new Float32Array(maxColumns);
  const peakBot = new Float32Array(maxColumns);
  const rmsTop = new Float32Array(maxColumns);
  const rmsBot = new Float32Array(maxColumns);
  const xs = new Float32Array(maxColumns);

  let validCount = 0;

  for (let col = 0; col < maxColumns; col++) {
    const x = (col + 0.5) * dx;
    if (x > endTrackX + dx) break;

    const sec0 = viewport.viewStartSec + (col / columns) * viewport.visibleDurationSec;
    const sec1 = viewport.viewStartSec + ((col + 1) / columns) * viewport.visibleDurationSec;
    if (sec1 < 0 || sec0 > durationSec) continue;

    const frame0 = Math.max(0, sec0) * sampleRate;
    const frame1 = Math.max(frame0, sec1 * sampleRate);
    const b0 = Math.max(0, Math.floor(frame0 / framesPerBucket));
    const b1 = Math.min(totalBuckets, Math.max(b0 + 1, Math.ceil(frame1 / framesPerBucket)));

    let minVal = 0;
    let maxVal = 0;
    let rmsVal = 0;

    if (b0 < totalBuckets) {
      minVal = 1;
      maxVal = -1;
      for (let i = b0; i < b1; i++) {
        const bMin = (peaks[i * 3] ?? 0) / 32767;
        const bMax = (peaks[i * 3 + 1] ?? 0) / 32767;
        const bRms = (peaks[i * 3 + 2] ?? 0) / 32767;
        if (bMin < minVal) minVal = bMin;
        if (bMax > maxVal) maxVal = bMax;
        if (bRms > rmsVal) rmsVal = bRms;
      }
      if (minVal > maxVal) {
        minVal = 0;
        maxVal = 0;
      }
    }

    let pTop = midY - maxVal * halfH;
    let pBot = midY - minVal * halfH;
    if (pBot - pTop < 0.8) {
      const c = (pTop + pBot) * 0.5;
      pTop = c - 0.4;
      pBot = c + 0.4;
    }

    const rHalf = rmsVal > 0.002 ? Math.max(0.4, rmsVal * halfH) : 0;
    xs[validCount] = col === 0 ? 0 : col === maxColumns - 1 ? Math.min(widthPx, endTrackX) : x;
    peakTop[validCount] = pTop;
    peakBot[validCount] = pBot;
    rmsTop[validCount] = midY - rHalf;
    rmsBot[validCount] = midY + rHalf;
    validCount++;
  }

  if (validCount === 0) return { peakPath, rmsPath };

  peakPath.moveTo(xs[0] ?? 0, peakTop[0] ?? midY);
  for (let i = 1; i < validCount; i++) {
    peakPath.lineTo(xs[i] ?? 0, peakTop[i] ?? midY);
  }
  for (let i = validCount - 1; i >= 0; i--) {
    peakPath.lineTo(xs[i] ?? 0, peakBot[i] ?? midY);
  }
  peakPath.closePath();

  rmsPath.moveTo(xs[0] ?? 0, rmsTop[0] ?? midY);
  for (let i = 1; i < validCount; i++) {
    rmsPath.lineTo(xs[i] ?? 0, rmsTop[i] ?? midY);
  }
  for (let i = validCount - 1; i >= 0; i--) {
    rmsPath.lineTo(xs[i] ?? 0, rmsBot[i] ?? midY);
  }
  rmsPath.closePath();

  return { peakPath, rmsPath };
}

function configureHiDpiCanvas(
  canvas: HTMLCanvasElement,
  widthPx: number,
  heightPx: number,
  dpr: number,
): CanvasRenderingContext2D | null {
  const targetW = Math.max(1, Math.round(widthPx * dpr));
  const targetH = Math.max(1, Math.round(heightPx * dpr));
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, widthPx, heightPx);
  return ctx;
}

/** Draws both static waveform canvases (unplayed base and brighter played overlay). */
export function drawWaveformLayers(
  unplayedCanvas: HTMLCanvasElement,
  playedCanvas: HTMLCanvasElement,
  peaks: Int16Array,
  sampleRate: number,
  framesPerBucket: number,
  viewport: TimelineViewport,
  durationSec: number,
  widthPx: number,
  heightPx: number,
  dpr: number,
  colors: TimelineThemeColors,
  gridLines: GridLines | null = null,
): void {
  const ctxUnplayed = configureHiDpiCanvas(unplayedCanvas, widthPx, heightPx, dpr);
  const ctxPlayed = configureHiDpiCanvas(playedCanvas, widthPx, heightPx, dpr);
  if (!ctxUnplayed || !ctxPlayed) return;

  const paths = buildWaveformPaths(
    peaks,
    sampleRate,
    framesPerBucket,
    viewport,
    durationSec,
    widthPx,
    heightPx,
    dpr,
  );
  if (!paths) return;

  // Subtle center reference hairline across the waveform.
  const midY = Math.round((heightPx / 2) * dpr) / dpr;
  ctxUnplayed.fillStyle = colors.line;
  ctxUnplayed.globalAlpha = 0.45;
  ctxUnplayed.fillRect(0, midY, widthPx, 1 / dpr);
  ctxUnplayed.globalAlpha = 1;

  ctxUnplayed.fillStyle = colors.peakUnplayed;
  ctxUnplayed.fill(paths.peakPath);
  ctxUnplayed.fillStyle = colors.rmsUnplayed;
  ctxUnplayed.fill(paths.rmsPath);

  ctxPlayed.fillStyle = colors.line;
  ctxPlayed.globalAlpha = 0.45;
  ctxPlayed.fillRect(0, midY, widthPx, 1 / dpr);
  ctxPlayed.globalAlpha = 1;

  ctxPlayed.fillStyle = colors.peakPlayed;
  ctxPlayed.fill(paths.peakPath);
  ctxPlayed.fillStyle = colors.rmsPlayed;
  ctxPlayed.fill(paths.rmsPath);

  // Grid overlay on both layers (the played copy is clipped at the playhead):
  // bar lines stronger, beat lines only when they are at least ~8 px apart.
  if (gridLines) {
    const pxPerSec = widthPx / viewport.visibleDurationSec;
    const drawLines = (
      ctx: CanvasRenderingContext2D,
      times: number[],
      alpha: number,
      color: string,
    ) => {
      ctx.strokeStyle = color;
      ctx.globalAlpha = alpha;
      ctx.lineWidth = 1 / dpr;
      ctx.beginPath();
      for (const t of times) {
        const x = Math.round(timeToX(t, viewport, widthPx) * dpr) / dpr;
        if (x < 0 || x > widthPx) continue;
        ctx.moveTo(x, 0);
        ctx.lineTo(x, heightPx);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
    };
    const barSet = new Set(gridLines.bars.map((t) => t.toFixed(4)));
    const beatTimes = gridLines.beats.filter((t) => !barSet.has(t.toFixed(4)));
    const beatSpacingPx =
      beatTimes.length > 1 ? ((beatTimes[1] ?? 0) - (beatTimes[0] ?? 0)) * pxPerSec : 0;
    for (const ctx of [ctxUnplayed, ctxPlayed]) {
      if (beatSpacingPx >= 10) drawLines(ctx, beatTimes, 0.18, colors.line);
      drawLines(ctx, gridLines.bars, 0.45, colors.text2);
    }
  }
}

/**
 * Draws the time ruler onto a HiDPI canvas; skips labels under the trailing zoom buttons.
 * With a grid, bar starts get stronger ticks with 1-based bar numbers and the
 * pre-roll (before the first downbeat) is shaded and labelled.
 */
export function drawRulerCanvas(
  canvas: HTMLCanvasElement,
  widthPx: number,
  heightPx: number,
  dpr: number,
  viewport: TimelineViewport,
  durationSec: number,
  locale: string,
  colors: TimelineThemeColors,
  reservedTrailingPx: number,
  grid: Grid | null = null,
  preRollLabel = '',
): void {
  const ctx = configureHiDpiCanvas(canvas, widthPx, heightPx, dpr);
  if (!ctx) return;

  const { majorStepSec, ticks } = computeTimeTicks(
    viewport.viewStartSec,
    viewport.visibleDurationSec,
    widthPx,
  );
  const fraction = majorStepSec < 1;
  const maxLabelX = Math.max(0, widthPx - reservedTrailingPx - 36);
  const alignX = (x: number) => Math.round(x * dpr) / dpr + 0.5 / dpr;

  ctx.font = `400 11px ${colors.monoFont}`;
  ctx.textBaseline = 'top';
  ctx.lineWidth = 1;

  for (const tick of ticks) {
    if (tick.sec > durationSec + 1e-4) continue;
    const x = timeToX(tick.sec, viewport, widthPx);
    if (x < -1 || x > widthPx + 1) continue;

    const px = alignX(x);
    ctx.strokeStyle = colors.line;
    ctx.globalAlpha = tick.major ? 1 : 0.65;
    ctx.beginPath();
    ctx.moveTo(px, tick.major ? 4 : heightPx - 5);
    ctx.lineTo(px, heightPx);
    ctx.stroke();

    if (tick.major && x <= maxLabelX) {
      ctx.globalAlpha = 1;
      ctx.fillStyle = colors.text2;
      ctx.fillText(formatTime(tick.sec, locale, { fraction }), x < 4 ? 7 : x + 4, 5);
    }
  }
  ctx.globalAlpha = 1;

  // Grid: bar ticks with numbers + shaded, labelled pre-roll.
  if (grid) {
    const barSec = barSeconds(grid);
    const viewEnd = viewport.viewStartSec + viewport.visibleDurationSec;
    const preEndX = timeToX(Math.min(grid.firstDownbeatSec, durationSec), viewport, widthPx);
    if (preEndX > 0) {
      ctx.fillStyle = colors.line;
      ctx.globalAlpha = 0.22;
      ctx.fillRect(0, 0, Math.min(widthPx, preEndX), heightPx);
      ctx.globalAlpha = 1;
      if (preRollLabel && preEndX > 56) {
        ctx.fillStyle = colors.text2;
        ctx.fillText(preRollLabel, 4, 5);
      }
    }
    const firstIdx = Math.max(
      0,
      Math.floor((viewport.viewStartSec - grid.firstDownbeatSec) / barSec),
    );
    const lastIdx = Math.ceil((viewEnd - grid.firstDownbeatSec) / barSec);
    const pxPerBar = (barSec / viewport.visibleDurationSec) * widthPx;
    ctx.strokeStyle = colors.text2;
    ctx.lineWidth = 1 / dpr;
    for (let k = firstIdx; k <= lastIdx; k++) {
      const t = grid.firstDownbeatSec + k * barSec;
      if (t < 0 || t > durationSec) continue;
      const x = timeToX(t, viewport, widthPx);
      if (x < -1 || x > widthPx + 1) continue;
      const px = alignX(x);
      ctx.globalAlpha = 0.9;
      ctx.beginPath();
      ctx.moveTo(px, 0);
      ctx.lineTo(px, heightPx);
      ctx.stroke();
      if (pxPerBar >= 26 && x <= maxLabelX) {
        ctx.globalAlpha = 1;
        ctx.fillStyle = colors.text2;
        ctx.fillText(String(k + 1), x < 4 ? 7 : x + 4, heightPx - 13);
      }
    }
    ctx.globalAlpha = 1;
  }
}
