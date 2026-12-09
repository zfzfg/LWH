import {
  Metronome,
  Pause,
  Play,
  Repeat,
  SkipBack,
  SkipForward,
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
import type { Project } from '@/lib/project/types';
import { executeCommand, isCommandAvailable, useCommandBus } from '@/lib/shortcuts/command-bus';
import { useShortcutText } from '@/lib/shortcuts/format';
import type { CommandId } from '@/lib/shortcuts/registry';
import { getPlaybackPosition, subscribePlaybackPosition, useAudioStore } from '@/store/audioStore';
import { updateSettings, useSetting } from '@/store/settingsStore';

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
  const loopEnabled = useAudioStore((s) => s.loop.enabled);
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
  const playShortcut = useShortcutText('playback.playPause');
  const loopShortcut = useShortcutText('playback.toggleLoop');
  const beatsPerBar = project.grid?.beatsPerBar ?? 4;
  const elapsedRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const sync = (positionSec: number) => {
      if (elapsedRef.current) {
        elapsedRef.current.textContent = formatTime(positionSec, i18n.language, { fraction: true });
      }
    };
    sync(getPlaybackPosition());
    return subscribePlaybackPosition(sync);
  }, [i18n.language, project.id]);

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
      className="flex h-11 shrink-0 items-center gap-3 border-y border-line bg-window px-3 sm:gap-4"
    >
      <div className="flex items-center gap-1">
        {button('playback.toStart', t('shell.transport.toStart'), <SkipBack />)}
        {button(
          'playback.playPause',
          isPlaying ? t('shell.transport.pause') : t('shell.transport.play'),
          isPlaying ? <Pause /> : <Play />,
          playShortcut,
        )}
        {button('playback.nextBar', t('shell.transport.nextBar'), <SkipForward />)}
      </div>

      <div className="tabular flex min-w-0 items-center gap-4 font-mono text-body whitespace-nowrap">
        <span>
          <span ref={elapsedRef} className="text-fg-1">
            {formatTime(0, i18n.language, { fraction: true })}
          </span>
          <span className="text-fg-3">
            {' '}
            / {formatTime(project.audio.durationSec, i18n.language)}
          </span>
        </span>
        <span className="text-fg-2 max-[640px]:hidden">
          {t('shell.transport.position', { bar: 1, beat: 1 })}
        </span>
        <span aria-hidden className="flex items-center gap-1.5 max-[640px]:hidden">
          {Array.from({ length: beatsPerBar }, (_, beat) => (
            <span
              key={beat}
              className={
                beat === 0
                  ? 'size-2 rounded-full bg-ink'
                  : 'size-2 rounded-full border border-line-strong'
              }
            />
          ))}
        </span>
      </div>

      <div className="ml-auto flex items-center gap-1.5">
        {button(
          'playback.toggleLoop',
          t('shell.transport.loop'),
          <Repeat />,
          loopShortcut,
          loopEnabled,
        )}
        {button('playback.metronome', t('shell.transport.metronome'), <Metronome />)}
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
            className="w-20 max-[540px]:w-14"
          />
        </div>
      </div>
    </div>
  );
}
