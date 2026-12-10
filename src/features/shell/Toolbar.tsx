import { AudioWaveform, PanelLeft, PanelRight, Upload } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { SongInfoPopover } from '@/features/editor/SongInfoPopover';
import { GridPopover } from '@/features/grid/GridPopover';
import { useOptionalBackend } from '@/lib/backend';
import { usePlatform } from '@/lib/platform';
import type { Project } from '@/lib/project/types';
import { executeCommand, isCommandAvailable, useCommandBus } from '@/lib/shortcuts/command-bus';
import { useShortcutText } from '@/lib/shortcuts/format';
import { keyLabel } from '@/lib/structure/key-label';
import { cancelBeatAnalysis, useAudioStore } from '@/store/audioStore';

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
  const backend = useOptionalBackend();
  // Re-render when commands come and go, so disabled states stay current.
  useCommandBus((s) => s.handlers);
  const sidebarShortcut = useShortcutText('view.toggleSidebar');
  const inspectorShortcut = useShortcutText('view.toggleInspector');
  const analysisStatus = useAudioStore((s) => s.analysisStatus);
  const analysisPercent = useAudioStore((s) => s.analysisProgress?.percent ?? 0);
  const analyzing = analysisStatus === 'running';
  const structureKey = useAudioStore((s) => s.structureResult?.key ?? null);
  const keyText = structureKey
    ? keyLabel(structureKey, i18n.language, t('key.major'), t('key.minor'))
    : null;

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
      <h1 className="flex min-w-0 text-body font-semibold">
        <SongInfoPopover project={project} />
      </h1>

      <div
        data-tauri-drag-region
        // Never narrower than the grid chip: a long title shrinks instead (S14e).
        className="flex min-w-fit flex-1 items-center justify-center gap-2"
      >
        <GridPopover project={project} />
        {keyText && (
          <span
            aria-label={t('key.label', { key: keyText })}
            title={t('key.label', { key: keyText })}
            className="tabular hidden shrink-0 rounded-control bg-fill-subtle px-2 py-0.5 font-mono text-footnote whitespace-nowrap text-fg-2 min-[900px]:inline"
          >
            {keyText}
          </span>
        )}
        <span className="tabular hidden font-mono text-footnote text-fg-3 min-[900px]:inline">
          <span
            aria-label={t('shell.toolbar.songLanguage', {
              language: project.meta.songLanguage.toUpperCase(),
            })}
          >
            {project.meta.songLanguage.toUpperCase()}
          </span>
        </span>
      </div>

      <div className="flex items-center gap-1">
        <Button
          variant="ghost"
          disabled={!analyzing && !isCommandAvailable('structure.analyze')}
          onClick={() => {
            if (analyzing) {
              if (backend) cancelBeatAnalysis(backend);
            } else {
              executeCommand('structure.analyze', 'ui');
            }
          }}
        >
          <AudioWaveform aria-hidden />
          {/* Narrow windows (or 200 % size): icon only, the name stays for screen readers. */}
          <span className="max-[760px]:sr-only">
            {analyzing
              ? `${t('grid.analyzing')} ${String(analysisPercent)}%`
              : t('shell.toolbar.analyze')}
          </span>
        </Button>
        <Button
          variant="primary"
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
