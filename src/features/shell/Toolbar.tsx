import { AudioWaveform, PanelLeft, PanelRight, Upload } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { Tooltip } from '@/components/ui/Tooltip';
import { formatMeter, formatNumber } from '@/lib/format/time';
import { usePlatform } from '@/lib/platform';
import type { Project } from '@/lib/project/types';
import { executeCommand, isCommandAvailable, useCommandBus } from '@/lib/shortcuts/command-bus';
import { useShortcutText } from '@/lib/shortcuts/format';

interface ToolbarProps {
  project: Project;
  sidebarShown: boolean;
  inspectorShown: boolean;
}

/**
 * 44-px toolbar and window drag region (plan §3.3): at most three groups –
 * panel toggle + project, song facts, actions. Every action is also in the menu.
 */
export function Toolbar({ project, sidebarShown, inspectorShown }: ToolbarProps) {
  const { t, i18n } = useTranslation();
  const platform = usePlatform();
  // Re-render when commands come and go, so disabled states stay current.
  useCommandBus((s) => s.handlers);
  const sidebarShortcut = useShortcutText('view.toggleSidebar');
  const inspectorShortcut = useShortcutText('view.toggleInspector');
  const grid = project.grid;

  return (
    <header
      aria-label={t('shell.toolbar.label')}
      data-tauri-drag-region
      className="flex h-11 shrink-0 items-center gap-2 border-b border-line bg-window pr-2 pl-2"
    >
      {/* macOS: room for the traffic lights of the overlay title bar. */}
      {platform === 'macos' && <div data-tauri-drag-region className="w-[68px] shrink-0" />}
      <IconButton
        label={t(sidebarShown ? 'commands.view.hideSidebar' : 'commands.view.showSidebar')}
        shortcut={sidebarShortcut}
        icon={<PanelLeft />}
        pressed={sidebarShown}
        onClick={() => executeCommand('view.toggleSidebar', 'ui')}
      />
      <h1 data-tauri-drag-region className="min-w-0 truncate px-1 text-body font-semibold">
        {project.meta.title}
      </h1>

      <div data-tauri-drag-region className="flex min-w-0 flex-1 justify-center">
        {grid && (
          <Tooltip content={t('shell.toolbar.gridHint')}>
            <span className="tabular inline-flex h-6 min-w-0 items-center gap-2 overflow-hidden rounded-control bg-fill-subtle px-2.5 font-mono text-footnote whitespace-nowrap text-fg-2">
              <span>
                {t('shell.toolbar.grid', {
                  bpm: formatNumber(grid.bpm, i18n.language),
                  meter: formatMeter(grid.beatsPerBar, grid.beatUnit),
                })}
              </span>
              <span aria-hidden>·</span>
              <span
                aria-label={t('shell.toolbar.songLanguage', {
                  language: project.meta.songLanguage.toUpperCase(),
                })}
              >
                {project.meta.songLanguage.toUpperCase()}
              </span>
            </span>
          </Tooltip>
        )}
      </div>

      <div className="flex items-center gap-1">
        <Button
          variant="ghost"
          disabled={!isCommandAvailable('structure.analyze')}
          onClick={() => executeCommand('structure.analyze', 'ui')}
        >
          <AudioWaveform aria-hidden />
          {/* Narrow windows (or 200 % size): icon only, the name stays for screen readers. */}
          <span className="max-[760px]:sr-only">{t('shell.toolbar.analyze')}</span>
        </Button>
        <Button
          variant="ghost"
          disabled={!isCommandAvailable('file.export')}
          onClick={() => executeCommand('file.export', 'ui')}
        >
          <Upload aria-hidden />
          <span className="max-[760px]:sr-only">{t('shell.toolbar.export')}</span>
        </Button>
        <IconButton
          label={t(inspectorShown ? 'commands.view.hideInspector' : 'commands.view.showInspector')}
          shortcut={inspectorShortcut}
          icon={<PanelRight />}
          pressed={inspectorShown}
          onClick={() => executeCommand('view.toggleInspector', 'ui')}
        />
      </div>
    </header>
  );
}
