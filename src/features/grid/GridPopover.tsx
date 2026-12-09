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
import { nextBarSec, previousBarSec, shiftGrid, withBpm, withMeter } from '@/lib/grid/grid-math';
import { useBackend } from '@/lib/backend';
import type { Grid, Project } from '@/lib/project/types';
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
  applyGrid,
  applyGridLive,
  commitLiveGridEdit,
  registerTap,
  type GridHistoryKind,
} from '@/store/grid-actions';
import { useProjectStore } from '@/store/projectStore';

const METER_OPTIONS = [
  { value: '4/4', label: '4/4' },
  { value: '3/4', label: '3/4' },
  { value: '2/4', label: '2/4' },
  { value: '6/8', label: '6/8' },
] as const;

const LIVE_COMMIT_MS = 700;

/**
 * Toolbar grid chip + popover (plan S05): shows/edits BPM, meter and downbeat,
 * tap tempo, fine nudging, locking, metronome and analysis candidates.
 * Continuous edits (BPM scrub, nudge buttons, Alt-drag in the timeline)
 * apply live and commit one history entry after a short pause.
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

  const [open, setOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [tapInfo, setTapInfo] = useState<{ count: number; bpm: number | null }>({
    count: 0,
    bpm: null,
  });

  // Live-edit coalescing: origin grid + debounce timer for scrub/nudge runs.
  const liveOriginRef = useRef<Grid | null | undefined>(undefined);
  const liveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const liveKindRef = useRef<GridHistoryKind>('shift');

  const flushLiveEdit = useCallback(() => {
    if (liveTimerRef.current) {
      clearTimeout(liveTimerRef.current);
      liveTimerRef.current = null;
    }
    if (liveOriginRef.current !== undefined) {
      const origin = liveOriginRef.current;
      liveOriginRef.current = undefined;
      const current = useProjectStore.getState().project?.grid ?? null;
      if (current !== origin) {
        commitLiveGridEdit(backend, origin, liveKindRef.current, current);
      }
    }
  }, [backend]);

  useEffect(() => {
    return () => {
      if (liveTimerRef.current) clearTimeout(liveTimerRef.current);
    };
  }, []);

  const liveEdit = useCallback(
    (next: Grid, kind: GridHistoryKind) => {
      if (liveOriginRef.current === undefined) {
        liveOriginRef.current = useProjectStore.getState().project?.grid ?? null;
      }
      liveKindRef.current = kind;
      applyGridLive(backend, next);
      if (liveTimerRef.current) clearTimeout(liveTimerRef.current);
      liveTimerRef.current = setTimeout(flushLiveEdit, LIVE_COMMIT_MS);
    },
    [backend, flushLiveEdit],
  );

  const discreteEdit = useCallback(
    (next: Grid, kind: GridHistoryKind, force = false) => {
      flushLiveEdit();
      applyGrid(backend, next, kind, { force });
    },
    [backend, flushLiveEdit],
  );

  const runAnalyze = useCallback(
    async (force = false) => {
      const outcome = await analyzeBeat(backend, { force });
      if (outcome === 'needsConfirmation') setConfirmOpen(true);
    },
    [backend],
  );

  const onTap = useCallback(() => {
    setTapInfo(registerTap(backend));
  }, [backend]);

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
  const stageLabel = analysisProgress
    ? t(`grid.stages.${analysisProgress.stage}`)
    : t('grid.analyzing');
  const percent = analysisProgress?.percent ?? 0;

  const meterValue = grid ? `${String(grid.beatsPerBar)}/${String(grid.beatUnit)}` : '4/4';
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
                {t('shell.toolbar.grid', {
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

        <PopoverContent align="center" className="w-80">
          {running ? (
            <div className="flex flex-col gap-2">
              <p className="text-body text-fg-1">{stageLabel}</p>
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
                  <span className="text-footnote text-fg-2">{t('grid.bpm')}</span>
                  <NumberField
                    value={grid.bpm}
                    onChange={(v) => {
                      liveEdit(withBpm(grid, v), 'bpm');
                    }}
                    label={t('grid.bpm')}
                    min={30}
                    max={320}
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
                  disabled={locked}
                  onClick={() => {
                    discreteEdit(withBpm(grid, grid.bpm * 2), 'tempoFactor');
                  }}
                >
                  {t('grid.double')}
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={locked}
                  onClick={() => {
                    discreteEdit(withBpm(grid, grid.bpm / 2), 'tempoFactor');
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

              {grid.tempoSegments.length > 1 && (
                <div
                  className="flex flex-col gap-1 border-t border-line pt-2"
                  data-testid="tempo-segments"
                >
                  <p className="text-footnote text-fg-2">{t('grid.tempoSegments')}</p>
                  <ul className="flex flex-col gap-0.5">
                    {grid.tempoSegments.map((seg) => (
                      <li key={seg.startBar} className="tabular text-footnote text-fg-1">
                        {t('grid.tempoSegment', {
                          bar: seg.startBar + 1,
                          bpm: formatNumber(seg.bpm, i18n.language, 1),
                        })}
                      </li>
                    ))}
                  </ul>
                  <p className="text-footnote text-fg-3">{t('grid.tempoSegmentsHint')}</p>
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
                  {candidates.length > 0 && (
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
