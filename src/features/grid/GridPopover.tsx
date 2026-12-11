import { ChevronDown, Lock, Unlock } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from '@/components/ui/AlertDialog';
import { Button } from '@/components/ui/Button';
import { NumberField } from '@/components/ui/NumberField';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/Popover';
import { Progress } from '@/components/ui/Progress';
import { Select } from '@/components/ui/Select';
import { Slider } from '@/components/ui/Slider';
import { Switch } from '@/components/ui/Switch';
import { Tooltip } from '@/components/ui/Tooltip';
import { formatMeter, formatNumber } from '@/lib/format/time';
import {
  MAX_BPM,
  MIN_BPM,
  nextBarSec,
  previousBarSec,
  scaleGridTempo,
  segmentIndexAtSec,
  shiftGrid,
  withBpm,
  withMeter,
  withSegmentBpm,
} from '@/lib/grid/grid-math';
import { useBackend } from '@/lib/backend';
import { ContextTip } from '@/features/onboarding/ContextTip';
import type { Project } from '@/lib/project/types';
import { useCommand, useCommandBus } from '@/lib/shortcuts/command-bus';
import {
  analyzeBeat,
  cancelBeatAnalysis,
  getPlaybackPosition,
  seekAudio,
  setMetronome,
  toggleMetronome,
  useAudioStore,
} from '@/store/audioStore';
import {
  getActiveTapSegment,
  registerTap,
  requestOpenTempoSegment,
  subscribeTapInfo,
} from '@/store/grid-actions';
import { useGridEditSession } from './useGridEditSession';

const METER_OPTIONS = [
  { value: '4/4', label: '4/4' },
  { value: '3/4', label: '3/4' },
  { value: '2/4', label: '2/4' },
  { value: '6/8', label: '6/8' },
] as const;

/**
 * Toolbar grid chip + popover (plan S05 / S08c): shows/edits BPM (or active
 * segment BPM on a tempo map without discarding other segments), meter and
 * downbeat, tap tempo, fine nudging, locking, metronome and analysis
 * candidates. Continuous edits apply live and commit one history entry after
 * a 700 ms pause.
 */
export function GridPopover({ project }: { project: Project }) {
  const { t, i18n } = useTranslation();
  const backend = useBackend();
  useCommandBus((s) => s.handlers);

  const analysisStatus = useAudioStore((s) => s.analysisStatus);
  const analysisProgress = useAudioStore((s) => s.analysisProgress);
  const analysis = useAudioStore((s) => s.analysis);
  const metronomeEnabled = useAudioStore((s) => s.metronomeEnabled);
  const metronomeVolume = useAudioStore((s) => s.metronomeVolume);

  const grid = project.grid;
  const locked = grid?.locked ?? false;
  const multiSegment = Boolean(grid && grid.tempoSegments.length > 1);

  const [open, setOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const handoffRef = useRef(false);
  const [tapInfo, setTapInfo] = useState<{ count: number; bpm: number | null }>({
    count: 0,
    bpm: null,
  });

  const { liveEdit, discreteEdit, flushLiveEdit } = useGridEditSession(backend);

  useEffect(() => {
    return subscribeTapInfo((info) => {
      if (info.segmentIndex === null || open) {
        setTapInfo({ count: info.count, bpm: info.bpm });
      }
    });
  }, [open]);

  const runAnalyze = useCallback(
    async (force = false) => {
      const outcome = await analyzeBeat(backend, { force });
      if (outcome === 'needsConfirmation') setConfirmOpen(true);
    },
    [backend],
  );

  const onTap = useCallback(() => {
    const target =
      getActiveTapSegment() ??
      (grid && grid.tempoSegments.length > 1
        ? segmentIndexAtSec(grid, getPlaybackPosition())
        : null);
    setTapInfo(registerTap(backend, target));
  }, [backend, grid]);

  // Structure / playback commands for grid, bars and metronome (S05).
  useCommand('structure.analyze', () => void runAnalyze(), { enabled: true });
  useCommand(
    'structure.editGrid',
    () => {
      setOpen(true);
    },
    { enabled: true },
  );
  useCommand('structure.tapTempo', onTap, { enabled: Boolean(grid) && !locked });
  useCommand(
    'playback.previousBar',
    () => {
      if (grid) void seekAudio(backend, previousBarSec(grid, getPlaybackPosition()));
    },
    { enabled: Boolean(grid) },
  );
  useCommand(
    'playback.nextBar',
    () => {
      if (grid) void seekAudio(backend, nextBarSec(grid, getPlaybackPosition()));
    },
    { enabled: Boolean(grid) },
  );
  useCommand(
    'playback.metronome',
    () => {
      toggleMetronome(backend);
    },
    {
      enabled: Boolean(grid),
      checked: metronomeEnabled,
    },
  );

  const running = analysisStatus === 'running';
  const analysisFailed = analysisStatus === 'error' && !running;
  const stageLabel = analysisProgress
    ? t(`grid.stages.${analysisProgress.stage}`)
    : t('grid.analyzing');
  const percent = analysisProgress?.percent ?? 0;

  const meterValue = grid ? `${String(grid.beatsPerBar)}/${String(grid.beatUnit)}` : '4/4';
  const activeSegIdx = multiSegment && grid ? segmentIndexAtSec(grid, getPlaybackPosition()) : 0;
  const activeSeg =
    multiSegment && grid ? (grid.tempoSegments[activeSegIdx] ?? grid.tempoSegments[0]) : undefined;
  const minSegBpm =
    multiSegment && grid ? Math.min(...grid.tempoSegments.map((s) => s.bpm)) : (grid?.bpm ?? 0);
  const maxSegBpm =
    multiSegment && grid ? Math.max(...grid.tempoSegments.map((s) => s.bpm)) : (grid?.bpm ?? 0);
  const hasBpmRange = multiSegment && Math.abs(maxSegBpm - minSegBpm) >= 0.05;
  const candidates = (analysis?.bpmCandidates ?? []).filter(
    (c) => !grid || Math.abs(c.bpm - grid.bpm) > 0.5,
  );

  return (
    <>
      <Popover
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) flushLiveEdit();
        }}
      >
        <Tooltip content={t('shell.toolbar.gridHint')}>
          <PopoverTrigger
            aria-label={t('commands.structure.editGrid')}
            className="tabular lwh-press inline-flex h-6 min-w-0 items-center gap-1.5 overflow-hidden rounded-control bg-fill-subtle px-2.5 font-mono text-footnote whitespace-nowrap text-fg-2 hover:bg-fill-hover"
          >
            {grid ? (
              <span>
                {hasBpmRange
                  ? t('shell.toolbar.gridRange', {
                      min: formatNumber(minSegBpm, i18n.language),
                      max: formatNumber(maxSegBpm, i18n.language),
                      meter: formatMeter(grid.beatsPerBar, grid.beatUnit),
                    })
                  : t('shell.toolbar.grid', {
                      bpm: formatNumber(grid.bpm, i18n.language),
                      meter: formatMeter(grid.beatsPerBar, grid.beatUnit),
                    })}
              </span>
            ) : (
              <span>{t('grid.analyze')}</span>
            )}
            {grid?.locked && <Lock className="size-3 shrink-0" aria-hidden />}
            <ChevronDown className="size-3.5 shrink-0" aria-hidden />
          </PopoverTrigger>
        </Tooltip>

        <PopoverContent
          align="center"
          className="w-80"
          onCloseAutoFocus={(event) => {
            if (handoffRef.current) {
              handoffRef.current = false;
              event.preventDefault();
            }
          }}
        >
          {analysisFailed && (
            <div role="alert" className="mb-3 flex flex-col items-start gap-2">
              <p className="text-body text-danger">{t('grid.analysisFailed')}</p>
              <Button variant="primary" size="sm" onClick={() => void runAnalyze()}>
                {t('grid.retry')}
              </Button>
            </div>
          )}
          {running ? (
            <div className="flex flex-col gap-2">
              <p role="status" className="text-body text-fg-1">
                {stageLabel}
              </p>
              <Progress value={percent} aria-label={t('grid.analyzing')} />
              <div>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    cancelBeatAnalysis(backend);
                  }}
                >
                  {t('grid.cancelAnalysis')}
                </Button>
              </div>
            </div>
          ) : !grid ? (
            <div className="flex flex-col items-start gap-2">
              <p className="text-body text-fg-2">{t('grid.noGrid')}</p>
              <Button variant="primary" size="sm" onClick={() => void runAnalyze()}>
                {t('grid.analyze')}
              </Button>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              <div className="flex items-end gap-2">
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="text-footnote text-fg-2">
                    {multiSegment && activeSeg
                      ? t('grid.segmentBpmLabel', {
                          index: activeSegIdx + 1,
                          bar: activeSeg.startBar + 1,
                        })
                      : t('grid.bpm')}
                  </span>
                  <NumberField
                    value={activeSeg?.bpm ?? grid.bpm}
                    onChange={(v) => {
                      liveEdit(
                        multiSegment ? withSegmentBpm(grid, activeSegIdx, v) : withBpm(grid, v),
                        'bpm',
                      );
                    }}
                    label={
                      multiSegment && activeSeg
                        ? t('grid.segmentBpmLabel', {
                            index: activeSegIdx + 1,
                            bar: activeSeg.startBar + 1,
                          })
                        : t('grid.bpm')
                    }
                    min={MIN_BPM}
                    max={MAX_BPM}
                    step={0.01}
                    largeStep={1}
                    unit="BPM"
                    maximumFractionDigits={2}
                    disabled={locked}
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <span className="text-footnote text-fg-2">{t('grid.meter')}</span>
                  <Select
                    value={meterValue}
                    label={t('grid.meter')}
                    options={METER_OPTIONS}
                    disabled={locked}
                    onValueChange={(v) => {
                      const [beats, unit] = v.split('/').map(Number);
                      if (beats && unit) {
                        discreteEdit(withMeter(grid, beats, unit as 2 | 4 | 8), 'meter');
                      }
                    }}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={locked || maxSegBpm * 2 > MAX_BPM}
                  onClick={() => {
                    discreteEdit(scaleGridTempo(grid, 2), 'tempoFactor');
                  }}
                >
                  {t('grid.double')}
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={locked || minSegBpm / 2 < MIN_BPM}
                  onClick={() => {
                    discreteEdit(scaleGridTempo(grid, 0.5), 'tempoFactor');
                  }}
                >
                  {t('grid.half')}
                </Button>
                <Button variant="secondary" size="sm" disabled={locked} onClick={onTap}>
                  {t('grid.tap')}
                </Button>
                {tapInfo.count > 0 && (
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
              <ContextTip id="bpm-half-double">{t('tips.bpm')}</ContextTip>

              <div className="flex flex-col gap-1.5">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={locked}
                  onClick={() => {
                    const target = Math.max(
                      0,
                      Math.min(project.audio.durationSec, getPlaybackPosition()),
                    );
                    discreteEdit(
                      shiftGrid(grid, target - grid.firstDownbeatSec, project.audio.durationSec),
                      'downbeat',
                    );
                  }}
                >
                  {t('grid.downbeatHere')}
                </Button>
                <div className="flex items-center gap-1.5">
                  <span className="text-footnote text-fg-2">{t('grid.nudge')}</span>
                  {[-10, -1, 1, 10].map((ms) => (
                    <Button
                      key={ms}
                      variant="ghost"
                      size="xs"
                      disabled={locked}
                      aria-label={t('grid.nudgeMs', { value: ms })}
                      onClick={() => {
                        liveEdit(shiftGrid(grid, ms / 1000, project.audio.durationSec), 'shift');
                      }}
                    >
                      {t('grid.nudgeMs', { value: ms })}
                    </Button>
                  ))}
                </div>
                <p className="text-footnote text-fg-3">{t('grid.downbeatHint')}</p>
              </div>

              <div className="flex items-center justify-between gap-2">
                <label
                  className="flex items-center gap-1.5 text-body text-fg-1"
                  htmlFor="grid-lock"
                >
                  {locked ? (
                    <Lock className="size-3.5" aria-hidden />
                  ) : (
                    <Unlock className="size-3.5" aria-hidden />
                  )}
                  {t('grid.lock')}
                </label>
                <Switch
                  id="grid-lock"
                  checked={locked}
                  onCheckedChange={(checked) => {
                    discreteEdit({ ...grid, locked: checked, source: 'manual' }, 'lock', true);
                  }}
                />
              </div>

              <div className="flex items-center gap-2">
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="text-footnote text-fg-2">{t('grid.metronomeVolume')}</span>
                  <Slider
                    label={t('grid.metronomeVolume')}
                    valueText={t('units.percent', { value: Math.round(metronomeVolume * 100) })}
                    min={0}
                    max={100}
                    step={1}
                    value={[Math.round(metronomeVolume * 100)]}
                    disabled={!metronomeEnabled}
                    onValueChange={([v]) => {
                      if (v !== undefined) setMetronome(backend, metronomeEnabled, v / 100);
                    }}
                  />
                </div>
                <label
                  className="flex items-center gap-1.5 text-body text-fg-1"
                  htmlFor="grid-metronome"
                >
                  {t('grid.metronome')}
                </label>
                <Switch
                  id="grid-metronome"
                  checked={metronomeEnabled}
                  onCheckedChange={(checked) => {
                    setMetronome(backend, checked, metronomeVolume);
                  }}
                />
              </div>

              {multiSegment && (
                <div
                  className="flex flex-col gap-1.5 border-t border-line pt-2"
                  data-testid="tempo-segments"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-footnote text-fg-2">{t('grid.tempoSegments')}</p>
                    <Button
                      variant="ghost"
                      size="xs"
                      disabled={locked}
                      onClick={() => {
                        discreteEdit(withBpm(grid, activeSeg?.bpm ?? grid.bpm), 'constantTempo');
                      }}
                    >
                      {t('grid.useConstantTempo')}
                    </Button>
                  </div>
                  <ul className="flex flex-col gap-0.5">
                    {grid.tempoSegments.map((seg, index) => {
                      const nextSeg = grid.tempoSegments[index + 1];
                      const label = nextSeg
                        ? t('grid.tempoSegmentRange', {
                            from: seg.startBar + 1,
                            to: nextSeg.startBar,
                            bpm: formatNumber(seg.bpm, i18n.language, 2),
                          })
                        : t('grid.tempoSegment', {
                            bar: seg.startBar + 1,
                            bpm: formatNumber(seg.bpm, i18n.language, 2),
                          });
                      return (
                        <li key={seg.startBar}>
                          <button
                            type="button"
                            onClick={() => {
                              handoffRef.current = true;
                              setOpen(false);
                              setTimeout(() => {
                                requestOpenTempoSegment(index);
                              }, 0);
                            }}
                            className="tabular lwh-press w-full rounded-control px-1.5 py-0.5 text-left text-footnote text-fg-1 hover:bg-fill-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink"
                          >
                            {label}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                  <p className="text-footnote text-fg-3">{t('grid.tempoSegmentsEditHint')}</p>
                </div>
              )}

              {analysis && (
                <div className="flex flex-col gap-1 border-t border-line pt-2">
                  <p className="tabular text-footnote text-fg-2">
                    {t('grid.confidence')}:{' '}
                    {t('units.percent', { value: Math.round(analysis.confidence * 100) })}
                    {' · '}
                    {t('grid.stability')}:{' '}
                    {t('units.percent', { value: Math.round(analysis.tempoStability * 100) })}
                  </p>
                  <p className="text-footnote text-fg-3">
                    {t('grid.method')}:{' '}
                    {analysis.method === 'small0'
                      ? t('grid.methodSmall0')
                      : analysis.method === 'final0'
                        ? t('grid.methodFinal0')
                        : t('grid.methodDsp')}
                  </p>
                  {!multiSegment && candidates.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-footnote text-fg-2">{t('grid.candidates')}</span>
                      {candidates.slice(0, 4).map((c) => (
                        <Button
                          key={c.bpm}
                          variant="ghost"
                          size="xs"
                          disabled={locked}
                          onClick={() => {
                            discreteEdit(
                              withBpm(grid, c.bpm * (grid.beatUnit === 8 ? 3 : 1)),
                              'bpm',
                            );
                          }}
                        >
                          {t('grid.candidateBpm', {
                            bpm: formatNumber(c.bpm, i18n.language, 1),
                          })}
                        </Button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </PopoverContent>
      </Popover>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogTitle>{t('grid.reanalyzeTitle')}</AlertDialogTitle>
          <AlertDialogDescription>{t('grid.reanalyzeText')}</AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('grid.keepGrid')}</AlertDialogCancel>
            <AlertDialogAction destructive={false} onClick={() => void runAnalyze(true)}>
              {t('grid.reanalyzeConfirm')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
