import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { createDemoPeaks } from '@/lib/demo/demo-project';
import { formatTime } from '@/lib/format/time';
import { barStartSec, type Project } from '@/lib/project/types';
import { sectionColor, sectionFill } from '@/features/shell/section-colors';

interface TimelinePreviewProps {
  project: Project;
  height: number;
}

/** Mirrored area path through the peaks (viewBox 0…n × 0…100). */
function waveformPath(peaks: number[]): string {
  const top = peaks.map((p, i) => `${String(i)},${(50 - p * 48).toFixed(1)}`);
  const bottom = peaks.map((p, i) => `${String(i)},${(50 + p * 48).toFixed(1)}`).reverse();
  return `M0,50 L${top.join(' L')} L${bottom.join(' L')} Z`;
}

/**
 * Static timeline preview (placeholder until S04 builds the interactive canvas
 * timeline): bar ruler, section track and an overview waveform.
 */
export function TimelinePreview({ project, height }: TimelinePreviewProps) {
  const { t, i18n } = useTranslation();
  const peaks = useMemo(() => createDemoPeaks(project), [project]);
  const path = useMemo(() => waveformPath(peaks), [peaks]);
  const duration = project.audio.durationSec;
  const grid = project.grid;
  const pct = (sec: number) => `${String((sec / duration) * 100)}%`;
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
        className="min-h-0 w-full flex-1 text-fg-3"
        viewBox={`0 0 ${String(peaks.length)} 100`}
        preserveAspectRatio="none"
      >
        <path d={path} fill="currentColor" />
      </svg>
    </section>
  );
}
