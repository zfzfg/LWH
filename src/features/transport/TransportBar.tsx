import {
  ChevronLeft,
  ChevronRight,
  Circle,
  Metronome,
  Pause,
  Play,
  Repeat,
  Repeat1,
  SkipBack,
  Square,
  Timer,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { IconButton } from '@/components/ui/IconButton';
import { Slider } from '@/components/ui/Slider';
import { useOptionalBackend } from '@/lib/backend';
import { formatTime } from '@/lib/format/time';
import { countInBeatsLeft, positionAt } from '@/lib/grid/grid-math';
import type { Project } from '@/lib/project/types';
import { barIndexAtSec, sectionAtBar } from '@/lib/structure/section-ops';
import { executeCommand, isCommandAvailable, useCommandBus } from '@/lib/shortcuts/command-bus';
import { useShortcutText } from '@/lib/shortcuts/format';
import type { CommandId } from '@/lib/shortcuts/registry';
import {
  audioClock,
  getPlaybackPosition,
  subscribePlaybackPosition,
  useAudioStore,
} from '@/store/audioStore';
import { LevelMeter } from '@/features/takes/LevelMeter';
import { getLoopPass, subscribeLoopPass } from '@/store/loop-passes';
import { useProjectStore } from '@/store/projectStore';
import { sectionTimeRange } from '@/store/structure-actions';
import { useTakesStore } from '@/store/takesStore';
import { updateSettings, useSetting, useSettingsStore } from '@/store/settingsStore';

/**
 * Transport bar below the timeline (plan §3.3) – top, never at the window's
 * bottom edge. Updates elapsed time directly via a DOM ref to avoid per-frame
 * React re-renders (plan §3.7 rule 11).
 */
export function TransportBar({ project }: { project: Project }) {
  const { t, i18n } = useTranslation();
  const backend = useOptionalBackend();
  useCommandBus((s) => s.handlers);
  const playbackState = useAudioStore((s) => s.playbackState);
  const loop = useAudioStore((s) => s.loop);
  const loopEnabled = loop.enabled;
  const selectedSectionId = useProjectStore((s) => s.selectedSectionId);
  const storedVolume = useSetting('audioVolume');
  const [dragVolume, setDragVolume] = useState<number | null>(null);
  const liveVolume = dragVolume ?? storedVolume;
  const lastNonZeroRef = useRef(storedVolume > 0 ? storedVolume : 100);

  useEffect(() => {
    if (liveVolume > 0) {
      lastNonZeroRef.current = liveVolume;
    }
  }, [liveVolume]);

  const isPlaying = playbackState === 'playing';
  const isRecording = useTakesStore((s) => s.recordingState === 'recording');
  const metronomeEnabled = useAudioStore((s) => s.metronomeEnabled);
  const playShortcut = useShortcutText('playback.playPause');
  const toStartShortcut = useShortcutText('playback.toStart');
  const loopShortcut = useShortcutText('playback.toggleLoop');
  const loopSectionShortcut = useShortcutText('playback.loopSection');
  const metronomeShortcut = useShortcutText('playback.metronome');
  const countInEnabled = useSetting('countInEnabled');
  // Same target as the `playback.loopSection` command (selected section,
  // falling back to the section at the playhead); pressed only when the
  // active loop range is exactly that section's range.
  const loopTarget =
    project.sections.find((s) => s.id === selectedSectionId) ??
    (project.grid
      ? sectionAtBar(
          project.sections,
          Math.max(0, barIndexAtSec(project.grid, getPlaybackPosition())),
        )
      : undefined);
  const loopTargetRange = loopTarget ? sectionTimeRange(project, loopTarget) : null;
  const loopSectionPressed = Boolean(
    loopTargetRange &&
    loop.enabled &&
    Math.abs(loop.startSec - loopTargetRange.startSec) < 0.01 &&
    Math.abs(loop.endSec - loopTargetRange.endSec) < 0.01,
  );
  const passRef = useRef<HTMLSpanElement>(null);
  const beatsPerBar = project.grid?.beatsPerBar ?? 4;
  const elapsedRef = useRef<HTMLSpanElement>(null);
  const positionRef = useRef<HTMLSpanElement>(null);
  const beatDotsRef = useRef<(HTMLSpanElement | null)[]>([]);
  // Keep grid/translate in refs so the rAF sync below never re-subscribes.
  const gridRef = useRef(project.grid);
  const translateRef = useRef(t);
  useEffect(() => {
    gridRef.current = project.grid;
    translateRef.current = t;
  });

  useEffect(() => {
    const sync = (positionSec: number) => {
      if (elapsedRef.current) {
        elapsedRef.current.textContent = formatTime(positionSec, i18n.language, { fraction: true });
      }
      // Musical position + visual metronome dots, straight on the DOM (§3.7.11).
      const grid = gridRef.current;
      const countIn = audioClock.countInRemaining();
      if (positionRef.current && grid && countIn > 0) {
        // Count-in (S08): beats left before the music starts.
        const { bpm } = positionAt(grid, positionSec);
        const maxBeats = useSettingsStore.getState().settings.countInBars * grid.beatsPerBar;
        const beats = countInBeatsLeft(countIn, bpm, maxBeats);
        positionRef.current.textContent = translateRef.current('shell.transport.countingIn', {
          beat: beats,
        });
      } else if (positionRef.current) {
        positionRef.current.textContent = !grid
          ? translateRef.current('shell.transport.position', { bar: 1, beat: 1 })
          : (() => {
              const p = positionAt(grid, positionSec);
              return p.preRoll
                ? translateRef.current('grid.preRollPosition')
                : translateRef.current('shell.transport.position', { bar: p.bar, beat: p.beat });
            })();
      }
      if (grid) {
        const p = positionAt(grid, positionSec);
        const activeBeat = p.preRoll ? -1 : p.beat - 1;
        beatDotsRef.current.forEach((dot, i) => {
          if (!dot) return;
          const isDownbeat = i === 0;
          const isActive = i === activeBeat;
          dot.className = isActive
            ? 'size-2 rounded-full bg-ink'
            : isDownbeat
              ? 'size-2 rounded-full border border-fg-3'
              : 'size-2 rounded-full border border-line-strong';
        });
      }
    };
    sync(getPlaybackPosition());
    return subscribePlaybackPosition(sync);
  }, [i18n.language, project.id]);

  // Loop pass counter („Sektion üben“, S08), straight on the DOM.
  useEffect(() => {
    const show = (pass: number) => {
      if (passRef.current) {
        passRef.current.textContent =
          pass > 0 ? translateRef.current('karaoke.pass', { pass }) : '';
      }
    };
    show(getLoopPass());
    return subscribeLoopPass(show);
  }, [i18n.language]);

  const button = (
    id: CommandId,
    label: string,
    icon: ReactNode,
    shortcut?: string,
    pressed?: boolean,
  ) => (
    <IconButton
      label={label}
      icon={icon}
      shortcut={shortcut}
      pressed={pressed}
      tooltipSide="bottom"
      disabled={!isCommandAvailable(id)}
      onClick={() => executeCommand(id, 'ui')}
    />
  );

  const toggleMute = () => {
    const next = liveVolume > 0 ? 0 : lastNonZeroRef.current > 0 ? lastNonZeroRef.current : 100;
    setDragVolume(null);
    void backend?.playbackSetVolume(next / 100);
    void updateSettings({ audioVolume: next });
  };

  const volumeIcon = liveVolume === 0 ? <VolumeX /> : liveVolume < 50 ? <Volume1 /> : <Volume2 />;

  return (
    <div
      role="group"
      aria-label={t('shell.transport.label')}
      className="flex h-11 shrink-0 items-center gap-2 border-y border-line bg-window px-2 sm:gap-4 sm:px-3"
    >
      <div className="flex items-center gap-1">
        {button('playback.toStart', t('shell.transport.toStart'), <SkipBack />, toStartShortcut)}
        {button('playback.previousBar', t('shell.transport.previousBar'), <ChevronLeft />)}
        {button(
          'playback.playPause',
          isPlaying ? t('shell.transport.pause') : t('shell.transport.play'),
          isPlaying ? <Pause /> : <Play />,
          playShortcut,
        )}
        {button('playback.nextBar', t('shell.transport.nextBar'), <ChevronRight />)}
      </div>

      <div className="tabular flex min-w-0 items-center gap-4 font-mono text-body whitespace-nowrap">
        <span>
          <span ref={elapsedRef} className="text-fg-1">
            {formatTime(0, i18n.language, { fraction: true })}
          </span>
          {/* Narrow windows / 125–200 % (S14e): bar position, beat dots and
              the song length are also on the timeline and in the karaoke
              view, so they give way (≤ 780 / 600 px) before anything overlaps
              the controls (measured: 124 + 277 + 316 px at 100 %). */}
          <span data-testid="transport-duration" className="text-fg-3 max-[600px]:hidden">
            {' '}
            / {formatTime(project.audio.durationSec, i18n.language)}
          </span>
        </span>
        <span ref={positionRef} className="text-fg-2 max-[780px]:hidden">
          {t('shell.transport.position', { bar: 1, beat: 1 })}
        </span>
        <span
          aria-hidden
          className="flex items-center gap-1.5 max-[780px]:hidden"
          title={metronomeEnabled ? t('grid.metronome') : undefined}
        >
          {Array.from({ length: beatsPerBar }, (_, beat) => (
            <span
              key={beat}
              ref={(el) => {
                beatDotsRef.current[beat] = el;
              }}
              className={
                beat === 0
                  ? 'size-2 rounded-full border border-fg-3'
                  : 'size-2 rounded-full border border-line-strong'
              }
            />
          ))}
        </span>
      </div>

      <div className="ml-auto flex items-center gap-1.5">
        <span
          ref={passRef}
          aria-live="off"
          className="tabular font-mono text-footnote whitespace-nowrap text-fg-2 empty:hidden max-[760px]:hidden"
        />
        {button(
          'playback.toggleLoop',
          t('shell.transport.loop'),
          <Repeat />,
          loopShortcut,
          loopEnabled,
        )}
        {button(
          'playback.loopSection',
          t('structureUi.loopSection'),
          <Repeat1 />,
          loopSectionShortcut,
          loopSectionPressed,
        )}
        {button(
          'playback.metronome',
          t('shell.transport.metronome'),
          <Metronome />,
          metronomeShortcut,
          metronomeEnabled,
        )}
        {button(
          'playback.countIn',
          t('shell.transport.countIn'),
          <Timer />,
          undefined,
          countInEnabled,
        )}
        <IconButton
          label={isRecording ? t('takes.stop') : t('takes.record')}
          icon={isRecording ? <Square /> : <Circle />}
          pressed={isRecording}
          tooltipSide="bottom"
          disabled={!isCommandAvailable('playback.record')}
          className={isRecording ? 'text-danger' : undefined}
          onClick={() => executeCommand('playback.record', 'ui')}
        />
        <LevelMeter className="w-14 max-[760px]:hidden" />
        <div className="flex items-center gap-1.5 pl-1">
          <IconButton
            label={liveVolume === 0 ? t('shell.transport.unmute') : t('shell.transport.mute')}
            icon={volumeIcon}
            pressed={liveVolume === 0}
            tooltipSide="bottom"
            onClick={toggleMute}
          />
          <Slider
            label={t('shell.transport.volume')}
            valueText={t('units.percent', { value: liveVolume })}
            min={0}
            max={100}
            step={1}
            value={[liveVolume]}
            onValueChange={([value]) => {
              if (value !== undefined) {
                setDragVolume(value);
                if (value > 0) lastNonZeroRef.current = value;
                void backend?.playbackSetVolume(value / 100);
              }
            }}
            onValueCommit={([value]) => {
              setDragVolume(null);
              if (value !== undefined) {
                void updateSettings({ audioVolume: value });
              }
            }}
            className="w-20 max-[540px]:w-12"
          />
        </div>
      </div>
    </div>
  );
}
