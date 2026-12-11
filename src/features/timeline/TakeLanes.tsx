import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useBackend } from '@/lib/backend';
import { formatTime } from '@/lib/format/time';
import type { Project, Take } from '@/lib/project/types';
import { seekAudio } from '@/store/audioStore';
import { useTakesStore } from '@/store/takesStore';
import { ensureTakePeaks, ensureTakesDir } from '@/features/takes/takes-actions';
import { takeAudible, takePathInDir } from '@/features/takes/take-paths';
import { timeToX, type TimelineViewport } from './viewport';
import { forcedColorsActive } from './waveform-draw';

const LANE_HEIGHT = 22;

/** Draws one take's peak envelope into its lane canvas (HiDPI aware). */
function TakeWaveform({
  peaks,
  audible,
  themeEpoch,
}: {
  peaks: number[];
  audible: boolean;
  themeEpoch: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const parent = canvas.parentElement;
    if (!parent) return;
    const width = parent.clientWidth;
    const height = parent.clientHeight;
    if (width <= 0 || height <= 0) return;
    const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    const styles = getComputedStyle(document.documentElement);
    // Forced-colors mode: system colours, like the main waveform canvases.
    ctx.strokeStyle = forcedColorsActive()
      ? audible
        ? 'Highlight'
        : 'GrayText'
      : audible
        ? styles.getPropertyValue('--lwh-ink').trim() || '#8A9DFF'
        : styles.getPropertyValue('--lwh-text-3').trim() || '#9A978F';
    ctx.lineWidth = 1;
    ctx.beginPath();
    const count = peaks.length;
    if (count === 0) return;
    for (let x = 0; x < width; x++) {
      const index = Math.min(count - 1, Math.floor((x / width) * count));
      const amplitude = peaks[index] ?? 0;
      const half = Math.max(0.5, (amplitude * height) / 2);
      ctx.moveTo(x + 0.5, height / 2 - half);
      ctx.lineTo(x + 0.5, height / 2 + half);
    }
    ctx.stroke();
  }, [peaks, audible, themeEpoch]);
  return <canvas ref={canvasRef} aria-hidden className="pointer-events-none block size-full" />;
}

/** One take lane under the beat waveform (plan S13): block, name, peaks. */
function TakeLane({
  take,
  project,
  viewport,
  width,
  unavailable,
  themeEpoch,
}: {
  take: Take;
  project: Project;
  viewport: TimelineViewport;
  width: number;
  unavailable: boolean;
  themeEpoch: number;
}) {
  const { t, i18n } = useTranslation();
  const backend = useBackend();
  const takesDir = useTakesStore((s) => s.takesDir);
  const path = takesDir ? takePathInDir(takesDir, take.fileName) : null;
  const peaks = useTakesStore((s) => (path ? s.peaksByPath[path] : undefined));
  const audible = takeAudible(take, project.takes);

  useEffect(() => {
    if (path) void ensureTakePeaks(backend, path);
  }, [backend, path]);

  const left = Math.max(-40, timeToX(take.startSec, viewport, width));
  const right = timeToX(take.startSec + take.durationSec, viewport, width);
  const blockWidth = Math.max(10, right - left);
  if (right < -40 || left > width + 40) return null;

  const missing = unavailable || peaks?.length === 0;
  return (
    <div
      className="relative shrink-0 border-t border-line"
      style={{ height: LANE_HEIGHT }}
      aria-hidden={false}
    >
      <button
        type="button"
        aria-label={t('takes.laneLabel', {
          name: take.name,
          start: formatTime(take.startSec, i18n.language),
        })}
        title={take.name}
        onClick={() => {
          void seekAudio(backend, take.startSec);
        }}
        className={`absolute inset-y-0 overflow-hidden border-l border-ink/60 text-left ${
          missing ? '' : audible ? '' : 'opacity-45'
        }`}
        style={{
          left,
          width: blockWidth,
          backgroundColor: missing
            ? 'color-mix(in srgb, var(--lwh-warning) 18%, transparent)'
            : 'color-mix(in srgb, var(--lwh-ink) 16%, transparent)',
        }}
      >
        <span className="absolute inset-0">
          {peaks && peaks.length > 0 ? (
            <TakeWaveform peaks={peaks} audible={audible} themeEpoch={themeEpoch} />
          ) : null}
        </span>
        {/* Below ~48 px the name truncates to a letter or two (seen at minimum
            zoom); the waveform clip keeps its aria-label and title. */}
        {blockWidth >= 48 ? (
          <span className="absolute top-1/2 left-1 max-w-[calc(100%-8px)] -translate-y-1/2 truncate rounded-[3px] bg-surface/80 px-1 text-footnote whitespace-nowrap text-fg-1">
            {missing ? `${take.name} · ${t('takes.missingShort')}` : take.name}
          </span>
        ) : null}
      </button>
    </div>
  );
}

/** All take lanes stacked under the waveform (plan S13). */
export function TakeLanes({
  project,
  viewport,
  width,
  themeEpoch,
}: {
  project: Project;
  viewport: TimelineViewport;
  width: number;
  themeEpoch: number;
}) {
  const backend = useBackend();
  const unavailableIds = useTakesStore((s) => s.unavailableIds);

  useEffect(() => {
    void ensureTakesDir(backend);
  }, [backend, project.id, project.takes]);

  if (project.takes.length === 0) return null;
  return (
    <div aria-label={project.takes.map((take) => take.name).join(', ')}>
      {project.takes.map((take) => (
        <TakeLane
          key={take.id}
          take={take}
          project={project}
          viewport={viewport}
          width={width}
          unavailable={unavailableIds.includes(take.id)}
          themeEpoch={themeEpoch}
        />
      ))}
    </div>
  );
}
