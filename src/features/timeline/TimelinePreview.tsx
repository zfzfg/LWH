import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { createDemoPeaks } from '@/lib/demo/demo-project';
import { formatTime } from '@/lib/format/time';
import { barStartSec, type Project } from '@/lib/project/types';
import { sectionColor, sectionFill } from '@/features/shell/section-colors';
import { useAudioStore } from '@/store/audioStore';

interface TimelinePreviewProps {
  project: Project;
  height: number;
}

const MAX_SVG_BUCKETS = 512;

/** Downsamples packed `i16` `[min, max, rms]` triples into outer peak + inner RMS paths. */
function buildPyramidPaths(triples: Int16Array): {
  width: number;
  peakPath: string;
  rmsPath: string;
} {
  const totalBuckets = Math.floor(triples.length / 3);
  if (totalBuckets <= 0) {
    return { width: 1, peakPath: 'M0,50 L1,50 Z', rmsPath: 'M0,50 L1,50 Z' };
  }

  const width = Math.min(totalBuckets, MAX_SVG_BUCKETS);
  const top: string[] = [];
  const bottom: string[] = [];
  const rmsTop: string[] = [];
  const rmsBottom: string[] = [];

  for (let x = 0; x < width; x++) {
    const start = Math.floor((x * totalBuckets) / width);
    const end = Math.max(start + 1, Math.floor(((x + 1) * totalBuckets) / width));
    let minVal = 0;
    let maxVal = 0;
    let rmsVal = 0;
    for (let i = start; i < end; i++) {
      const bMin = (triples[i * 3] ?? 0) / 32767;
      const bMax = (triples[i * 3 + 1] ?? 0) / 32767;
      const bRms = (triples[i * 3 + 2] ?? 0) / 32767;
      if (bMin < minVal) minVal = bMin;
      if (bMax > maxVal) maxVal = bMax;
      if (bRms > rmsVal) rmsVal = bRms;
    }
    top.push(`${String(x)},${(50 - maxVal * 48).toFixed(1)}`);
    bottom.unshift(`${String(x)},${(50 - minVal * 48).toFixed(1)}`);
    rmsTop.push(`${String(x)},${(50 - rmsVal * 48).toFixed(1)}`);
    rmsBottom.unshift(`${String(x)},${(50 + rmsVal * 48).toFixed(1)}`);
  }

  return {
    width,
    peakPath: `M0,50 L${top.join(' L')} L${bottom.join(' L')} Z`,
    rmsPath: `M0,50 L${rmsTop.join(' L')} L${rmsBottom.join(' L')} Z`,
  };
}

/** Mirrored area path through normalized demo peaks (viewBox 0…n × 0…100). */
function demoWaveformPath(peaks: number[]): string {
  const top = peaks.map((p, i) => `${String(i)},${(50 - p * 48).toFixed(1)}`);
  const bottom = peaks.map((p, i) => `${String(i)},${(50 + p * 48).toFixed(1)}`).reverse();
  return `M0,50 L${top.join(' L')} L${bottom.join(' L')} Z`;
}

/**
 * Overview timeline preview (interactive canvas arrives in S04): bar ruler,
 * section track and overview waveform from either imported `PeakPyramid` data
 * or deterministic demo peaks.
 */
export function TimelinePreview({ project, height }: TimelinePreviewProps) {
  const { t, i18n } = useTranslation();
  const overviewPeaks = useAudioStore((s) => s.overviewPeaks);

  const waveform = useMemo(() => {
    if (overviewPeaks && overviewPeaks.length >= 3 && project.id !== 'demo-project') {
      return buildPyramidPaths(overviewPeaks);
    }
    const demo = createDemoPeaks(project);
    return { width: demo.length, peakPath: demoWaveformPath(demo), rmsPath: null };
  }, [overviewPeaks, project]);

  const duration = project.audio.durationSec;
  const grid = project.grid;
  const pct = (sec: number) => (duration > 0 ? `${String((sec / duration) * 100)}%` : '0%');
  const totalBars = project.sections.reduce((sum, s) => sum + s.barCount, 0);

  return (
    <section
      role="img"
      aria-label={t('shell.timeline.summary', {
        title: project.meta.title,
        duration: formatTime(duration, i18n.language),
        sections: project.sections.length,
      })}
      style={{ height }}
      className="relative flex shrink-0 flex-col overflow-hidden bg-surface"
    >
      {/* Ruler: every 4th bar */}
      <div className="tabular relative h-5 shrink-0 border-b border-line font-mono text-caption text-fg-2">
        {grid &&
          Array.from({ length: Math.ceil(totalBars / 4) }, (_, i) => i * 4).map((bar) => (
            <span
              key={bar}
              className="absolute top-0 flex h-full items-center border-l border-line pl-1"
              style={{ left: pct(barStartSec(grid, bar)) }}
            >
              {bar + 1}
            </span>
          ))}
      </div>

      {/* Section track */}
      <div className="relative h-6 shrink-0">
        {grid &&
          project.sections.map((section) => {
            const start = barStartSec(grid, section.startBar);
            const end = barStartSec(grid, section.startBar + section.barCount);
            return (
              <div
                key={section.id}
                className="absolute inset-y-0 flex items-center overflow-hidden border-t-[3px] border-r border-r-line px-1.5 text-caption whitespace-nowrap text-fg-1"
                style={{
                  left: pct(start),
                  width: pct(end - start),
                  background: sectionFill(section.kind),
                  borderTopColor: sectionColor(section.kind),
                }}
              >
                <span className="truncate">{section.name}</span>
              </div>
            );
          })}
      </div>

      {/* Overview waveform */}
      <svg
        aria-hidden
        className="min-h-0 w-full flex-1"
        viewBox={`0 0 ${String(waveform.width)} 100`}
        preserveAspectRatio="none"
      >
        <path d={waveform.peakPath} className="fill-fg-3" />
        {waveform.rmsPath && <path d={waveform.rmsPath} className="fill-fg-2" />}
      </svg>
    </section>
  );
}
