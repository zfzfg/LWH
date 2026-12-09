import { Metronome, Play, Repeat, SkipBack, SkipForward, Volume2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { IconButton } from '@/components/ui/IconButton';
import { formatTime } from '@/lib/format/time';
import type { Project } from '@/lib/project/types';
import { executeCommand, isCommandAvailable, useCommandBus } from '@/lib/shortcuts/command-bus';
import { useShortcutText } from '@/lib/shortcuts/format';
import type { CommandId } from '@/lib/shortcuts/registry';

/**
 * Transport bar below the timeline (plan §3.3) – top, never at the window's
 * bottom edge. Placeholder controls stay disabled until playback exists (S03/S04).
 */
export function TransportBar({ project }: { project: Project }) {
  const { t, i18n } = useTranslation();
  useCommandBus((s) => s.handlers);
  const playShortcut = useShortcutText('playback.playPause');
  const loopShortcut = useShortcutText('playback.toggleLoop');
  const beatsPerBar = project.grid?.beatsPerBar ?? 4;

  const button = (id: CommandId, label: string, icon: ReactNode, shortcut?: string) => (
    <IconButton
      label={label}
      icon={icon}
      shortcut={shortcut}
      tooltipSide="bottom"
      disabled={!isCommandAvailable(id)}
      onClick={() => executeCommand(id, 'ui')}
    />
  );

  return (
    <div
      role="group"
      aria-label={t('shell.transport.label')}
      className="flex h-11 shrink-0 items-center gap-4 border-y border-line bg-window px-3"
    >
      <div className="flex items-center gap-1">
        {button('playback.toStart', t('shell.transport.toStart'), <SkipBack />)}
        {button('playback.playPause', t('shell.transport.play'), <Play />, playShortcut)}
        {button('playback.nextBar', t('shell.transport.nextBar'), <SkipForward />)}
      </div>

      <div className="tabular flex min-w-0 items-center gap-4 font-mono text-body whitespace-nowrap">
        <span>
          <span className="text-fg-1">{formatTime(0, i18n.language, { fraction: true })}</span>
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

      <div className="ml-auto flex items-center gap-1">
        {button('playback.toggleLoop', t('shell.transport.loop'), <Repeat />, loopShortcut)}
        {button('playback.metronome', t('shell.transport.metronome'), <Metronome />)}
        {/* Volume slider arrives with playback (S04). */}
        <IconButton label={t('shell.transport.volume')} icon={<Volume2 />} disabled />
      </div>
    </div>
  );
}
