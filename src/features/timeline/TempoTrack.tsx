import { Lock, RotateCcw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { NumberField } from '@/components/ui/NumberField';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/Popover';
import { Tooltip } from '@/components/ui/Tooltip';
import { useGridEditSession } from '@/features/grid/useGridEditSession';
import { useBackend } from '@/lib/backend';
import { formatNumber, formatTime } from '@/lib/format/time';
import {
  MAX_BPM,
  MIN_BPM,
  resetTempoSegment,
  shiftTempoSegment,
  withSegmentBpm,
} from '@/lib/grid/grid-math';
import type { Grid } from '@/lib/project/types';
import { isCommandAvailable } from '@/lib/shortcuts/command-bus';
import { isTextEntry } from '@/lib/shortcuts/keyboard';
import { cn } from '@/lib/utils/cn';
import { useAudioStore } from '@/store/audioStore';
import {
  registerTap,
  setActiveTapSegment,
  subscribeOpenTempoSegment,
  subscribeTapInfo,
  type TapFeedback,
} from '@/store/grid-actions';
import { timeToX, type TimelineViewport } from './viewport';

interface TempoTrackProps {
  grid: Grid;
  viewport: TimelineViewport;
  width: number;
  durationSec: number;
}

/**
 * Per-segment BPM bar above the waveform/sections (plan S08c, D47).
 * Stays hidden on constant-tempo grids (`tempoSegments.length <= 1`) so
 * single-tempo chrome remains calm; on variable-tempo songs renders one
 * clickable/keyboard-accessible BPM chip per detected segment with a dedicated
 * popover for BPM scrubbing, ×2/÷2, tap tempo, offset nudge and reset.
 */
export function TempoTrack({ grid, viewport, width, durationSec }: TempoTrackProps) {
  const { t, i18n } = useTranslation();
  const backend = useBackend();
  const analysis = useAudioStore((s) => s.analysis);
  const { liveEdit, discreteEdit, flushLiveEdit } = useGridEditSession(backend);

  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const [tapInfo, setTapInfo] = useState<TapFeedback>({ count: 0, bpm: null, segmentIndex: null });

  useEffect(() => {
    setActiveTapSegment(openIndex);
    return () => {
      setActiveTapSegment(null);
    };
  }, [openIndex]);

  useEffect(() => {
    return subscribeTapInfo((info) => {
      setTapInfo(info);
    });
  }, []);

  useEffect(() => {
    return subscribeOpenTempoSegment((index) => {
      if (index >= 0 && index < grid.tempoSegments.length) {
        setOpenIndex(index);
      }
    });
  }, [grid.tempoSegments.length]);

  if (grid.tempoSegments.length <= 1) return null;

  const locked = grid.locked;

  return (
    <div
      data-testid="tempo-track"
      role="group"
      aria-label={t('grid.tempoSegments')}
      className="relative z-16 h-[22px] shrink-0 overflow-hidden border-b border-line bg-surface"
    >
      {grid.tempoSegments.map((seg, index) => {
        const nextSeg = grid.tempoSegments[index + 1];
        const segStartSec = seg.startSec;
        const segEndSec = nextSeg ? nextSeg.startSec : durationSec;
        const rawStartX = timeToX(segStartSec, viewport, width);
        const rawEndX = timeToX(segEndSec, viewport, width);
        if (rawEndX <= 0 || rawStartX >= width) return null;

        const left = Math.max(0, rawStartX);
        const right = Math.min(width, rawEndX);
        const spanWidth = Math.max(0, right - left);
        if (spanWidth <= 0) return null;

        const compact = spanWidth < 72;
        const ultraNarrow = spanWidth < 30;
        const formattedBpm = formatNumber(seg.bpm, i18n.language, 2);
        const ariaLabel = nextSeg
          ? t('grid.segmentChipRangeAria', {
              from: seg.startBar + 1,
              to: nextSeg.startBar,
              bpm: formattedBpm,
            })
          : t('grid.segmentChipFromAria', {
              bar: seg.startBar + 1,
              bpm: formattedBpm,
            });
        const rangeTitle = nextSeg
          ? t('grid.segmentRangeTitle', { from: seg.startBar + 1, to: nextSeg.startBar })
          : t('grid.segmentFromTitle', { bar: seg.startBar + 1 });

        const detected = analysis?.tempoSegments[index];
        const canReset =
          Boolean(detected) &&
          detected !== undefined &&
          (Math.abs(seg.bpm - detected.bpm) > 1e-3 ||
            Math.abs(seg.startSec - detected.startSec) > 1e-3);

        const isOpen = openIndex === index;

        return (
          <div
            key={`${String(index)}-${String(seg.startBar)}`}
            style={{ left, width: spanWidth }}
            className={cn(
              'absolute inset-y-0 flex items-center overflow-hidden',
              ultraNarrow ? 'px-0.5' : 'px-1',
              index > 0 && rawStartX >= 0 && 'border-l border-line-strong',
            )}
          >
            <Popover
              open={isOpen}
              onOpenChange={(nextOpen) => {
                if (nextOpen) {
                  setOpenIndex(index);
                } else {
                  flushLiveEdit();
                  setOpenIndex((cur) => (cur === index ? null : cur));
                }
              }}
            >
              <Tooltip content={ariaLabel}>
                <PopoverTrigger
                  type="button"
                  data-testid={`tempo-segment-chip-${String(index)}`}
                  aria-label={ariaLabel}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                  }}
                  className={cn(
                    'tabular lwh-press inline-flex h-[18px] max-w-full min-w-0 items-center gap-1 overflow-hidden rounded-[4px] border font-mono text-caption whitespace-nowrap focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink',
                    ultraNarrow ? 'px-1' : 'px-1.5',
                    isOpen
                      ? 'border-ink bg-ink-wash text-fg-1'
                      : 'border-line bg-raised text-fg-1 hover:border-line-strong hover:bg-fill-hover',
                  )}
                >
                  <span className="truncate">
                    {ultraNarrow
                      ? formatNumber(seg.bpm, i18n.language, 0)
                      : compact
                        ? formatNumber(seg.bpm, i18n.language, 1)
                        : t('grid.segmentChip', { bpm: formattedBpm })}
                  </span>
                  {locked && !compact && (
                    <Lock className="size-2.5 shrink-0 text-fg-3" aria-hidden />
                  )}
                </PopoverTrigger>
              </Tooltip>

              <PopoverContent
                align="start"
                className="w-72"
                onKeyDown={(event) => {
                  if (
                    (event.key === 't' || event.key === 'T') &&
                    !event.metaKey &&
                    !event.ctrlKey &&
                    !event.altKey &&
                    !isTextEntry(event.target) &&
                    !isCommandAvailable('structure.tapTempo')
                  ) {
                    event.preventDefault();
                    const estimate = registerTap(backend, index);
                    setTapInfo({ ...estimate, segmentIndex: index });
                  }
                }}
              >
                <div className="flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-body font-semibold text-fg-1">{rangeTitle}</span>
                    <span className="tabular font-mono text-footnote text-fg-2">
                      {formatTime(segStartSec, i18n.language, { fraction: true })}–
                      {formatTime(segEndSec, i18n.language, { fraction: true })}
                    </span>
                  </div>

                  <div className="flex flex-col gap-1">
                    <span className="text-footnote text-fg-2">{t('grid.bpm')}</span>
                    <NumberField
                      value={seg.bpm}
                      onChange={(v) => {
                        liveEdit(withSegmentBpm(grid, index, v), 'bpm');
                      }}
                      label={t('grid.bpm')}
                      min={MIN_BPM}
                      max={MAX_BPM}
                      step={0.01}
                      largeStep={1}
                      unit="BPM"
                      maximumFractionDigits={2}
                      disabled={locked}
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={locked || seg.bpm * 2 > MAX_BPM}
                      onClick={() => {
                        discreteEdit(withSegmentBpm(grid, index, seg.bpm * 2), 'tempoFactor');
                      }}
                    >
                      {t('grid.double')}
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={locked || seg.bpm / 2 < MIN_BPM}
                      onClick={() => {
                        discreteEdit(withSegmentBpm(grid, index, seg.bpm / 2), 'tempoFactor');
                      }}
                    >
                      {t('grid.half')}
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={locked}
                      onClick={() => {
                        const estimate = registerTap(backend, index);
                        setTapInfo({ ...estimate, segmentIndex: index });
                      }}
                    >
                      {t('grid.tap')}
                    </Button>
                    {tapInfo.count > 0 && tapInfo.segmentIndex === index && (
                      <span className="tabular text-footnote text-fg-2">
                        {t('grid.tapped', {
                          count: tapInfo.count,
                          bpm:
                            tapInfo.bpm !== null
                              ? ` · ${t('grid.tapTempoBpm', { bpm: formatNumber(tapInfo.bpm, i18n.language, 1) })}`
                              : '',
                        })}
                      </span>
                    )}
                  </div>
                  <p className="-mt-2 text-footnote text-fg-3">{t('grid.tapHint')}</p>

                  <div className="flex flex-col gap-1 border-t border-line pt-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-footnote text-fg-2">{t('grid.segmentOffset')}</span>
                      <span className="tabular font-mono text-footnote text-fg-2">
                        {formatTime(seg.startSec, i18n.language, { fraction: true })}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {[-10, -1, 1, 10].map((ms) => (
                        <Button
                          key={ms}
                          variant="ghost"
                          size="xs"
                          disabled={locked}
                          aria-label={t('grid.nudgeMs', { value: ms })}
                          onClick={() => {
                            liveEdit(
                              shiftTempoSegment(grid, index, ms / 1000, durationSec),
                              'shift',
                            );
                          }}
                        >
                          {t('grid.nudgeMs', { value: ms })}
                        </Button>
                      ))}
                    </div>
                  </div>

                  {detected && (
                    <div className="flex items-center justify-between gap-2 border-t border-line pt-2">
                      <Button
                        variant="ghost"
                        size="xs"
                        disabled={locked || !canReset}
                        onClick={() => {
                          discreteEdit(
                            resetTempoSegment(grid, index, detected, durationSec),
                            'segmentReset',
                          );
                        }}
                      >
                        <RotateCcw className="size-3" aria-hidden />
                        {t('grid.segmentReset')}
                      </Button>
                      <span className="tabular font-mono text-footnote text-fg-3">
                        {t('grid.segmentChip', {
                          bpm: formatNumber(detected.bpm, i18n.language, 1),
                        })}
                      </span>
                    </div>
                  )}

                  {locked && (
                    <p className="flex items-center gap-1.5 text-footnote text-fg-3">
                      <Lock className="size-3 shrink-0" aria-hidden />
                      {t('grid.segmentLockedHint')}
                    </p>
                  )}
                </div>
              </PopoverContent>
            </Popover>
          </div>
        );
      })}
    </div>
  );
}
