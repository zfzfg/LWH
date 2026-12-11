import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { beatIndexAtSec, beatTimeSec } from '@/lib/grid/grid-math';
import { tempoSegmentAtBar, type Grid } from '@/lib/project/types';
import { timeToX, xToTime, type TimelineViewport } from './viewport';
import { readTimelineColors } from './waveform-draw';

interface VocalSpaceStripProps {
  grid: Grid;
  values: readonly number[];
  viewport: TimelineViewport;
  width: number;
  height: number;
  durationSec: number;
  /** Bumped by the timeline when the OS colour mode changes; forces a redraw. */
  themeEpoch: number;
}

function vocalWordKey(value: number): 'vocalMuch' | 'vocalSome' | 'vocalLittle' {
  if (value >= 0.66) return 'vocalMuch';
  if (value >= 0.4) return 'vocalSome';
  return 'vocalLittle';
}

/**
 * Vocal-space strip under the waveform (plan S06, §3.4): one neutral
 * brightness step per beat (text-1 at 8–50 %), meaning spelled out in words
 * in the tooltip — never colour alone. Redraws only on viewport/data/theme
 * changes, like the waveform layers.
 */
export function VocalSpaceStrip({
  grid,
  values,
  viewport,
  width,
  height,
  durationSec,
  themeEpoch,
}: VocalSpaceStripProps) {
  const { t } = useTranslation();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<{ x: number; value: number } | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap || width <= 0) return;
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    canvas.width = Math.max(1, Math.round(width * dpr));
    canvas.height = Math.max(1, Math.round(height * dpr));
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const colors = readTimelineColors(wrap);
    ctx.fillStyle = colors.peakPlayed;
    values.forEach((value, beat) => {
      const startSec = beatTimeSec(grid, beat);
      const seg = tempoSegmentAtBar(grid, Math.floor(beat / grid.beatsPerBar));
      const x0 = timeToX(startSec, viewport, width);
      const x1 = timeToX(startSec + 60 / seg.bpm, viewport, width);
      if (x1 < 0 || x0 > width) return;
      const v = Math.max(0, Math.min(1, value));
      ctx.globalAlpha = 0.08 + 0.42 * v;
      const left = Math.max(0, x0);
      const w = Math.max(1, Math.min(width, x1) - left);
      const h = Math.max(2, height * (0.25 + 0.75 * v));
      ctx.fillRect(left, height - h, w, h);
    });
    ctx.globalAlpha = 1;
  }, [grid, values, viewport, width, height, themeEpoch]);

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const el = wrapRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const sec = xToTime(x, viewport, width, durationSec);
    const beat = beatIndexAtSec(grid, sec);
    const value = beat >= 0 && beat < values.length ? values[beat] : undefined;
    setTip(value === undefined ? null : { x, value });
  };

  const midValue = values.length > 0 ? (values[Math.floor(values.length / 2)] ?? 0.5) : 0.5;

  return (
    <div
      ref={wrapRef}
      role="img"
      aria-label={t(`structureUi.${vocalWordKey(tip?.value ?? midValue)}`)}
      style={{ height }}
      className="relative shrink-0 overflow-hidden border-b border-line"
      onPointerMove={onPointerMove}
      onPointerLeave={() => {
        setTip(null);
      }}
    >
      <canvas ref={canvasRef} aria-hidden className="block size-full" style={{ width, height }} />
      {tip && (
        <div
          aria-hidden
          className="pointer-events-none absolute top-0.5 z-10 -translate-x-1/2 rounded-control border border-line bg-overlay px-1.5 py-0.5 text-caption whitespace-nowrap text-fg-1 shadow-overlay"
          style={{ left: Math.max(60, Math.min(width - 60, tip.x)) }}
        >
          {t(`structureUi.${vocalWordKey(tip.value)}`)}
        </div>
      )}
    </div>
  );
}
