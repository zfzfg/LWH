import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DropOverlay } from '@/features/import/DropOverlay';
import { ImportProgressView } from '@/features/import/ImportProgressView';
import { useAudioBridge } from '@/features/import/useAudioBridge';
import { useKaraokeCommands } from '@/features/karaoke/useKaraokeCommands';
import { Workspace } from '@/features/shell/Workspace';
import { ShortcutsDialog } from '@/features/shortcuts/ShortcutsDialog';
import { WelcomeScreen } from '@/features/welcome/WelcomeScreen';
import { useBackend } from '@/lib/backend';
import { currentPlatform, usePlatform } from '@/lib/platform';
import { installKeyboardShortcuts } from '@/lib/shortcuts/keyboard';
import { cancelBeatImport, useAudioStore } from '@/store/audioStore';
import { useProjectStore } from '@/store/projectStore';
import { useAppCommands } from './useAppCommands';
import { useNativeMenu } from './useNativeMenu';

/** Main window: welcome screen, import loading state or workspace, plus menu and shortcuts. */
export function MainApp() {
  const backend = useBackend();
  const { t } = useTranslation();
  const platform = usePlatform();
  const project = useProjectStore((s) => s.project);
  const importStatus = useAudioStore((s) => s.importStatus);
  const importFileName = useAudioStore((s) => s.importFileName);
  const importProgress = useAudioStore((s) => s.importProgress);
  const liveAnnouncement = useAudioStore((s) => s.liveAnnouncement);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  useAppCommands(backend, () => {
    setShortcutsOpen(true);
  });
  useAudioBridge(backend);
  useKaraokeCommands(backend);
  useNativeMenu(backend);
  useEffect(() => installKeyboardShortcuts(currentPlatform), []);

  // Window title = project name (plan §3.2); Windows/Linux append the app name.
  const title = project?.meta.title;
  useEffect(() => {
    const appName = t('app.name');
    const text = !title ? appName : platform === 'macos' ? title : `${title} – ${appName}`;
    void backend.setWindowTitle(text);
  }, [backend, platform, title, t]);

  const loading = importStatus === 'loading';
  const cancelImport = () => {
    cancelBeatImport(backend);
  };

  return (
    <>
      <div role="status" aria-live="polite" className="sr-only">
        {liveAnnouncement}
      </div>

      {project ? (
        <>
          <Workspace project={project} />
          {loading && (
            <ImportProgressView
              overlay
              fileName={importFileName ?? ''}
              progress={importProgress}
              onCancel={cancelImport}
            />
          )}
        </>
      ) : loading ? (
        <div className="flex h-full flex-col bg-window">
          {platform === 'macos' && <div data-tauri-drag-region className="h-11 shrink-0" />}
          <div className="flex min-h-0 flex-1">
            <ImportProgressView
              fileName={importFileName ?? ''}
              progress={importProgress}
              onCancel={cancelImport}
            />
          </div>
        </div>
      ) : (
        <WelcomeScreen />
      )}

      <DropOverlay />
      <ShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
    </>
  );
}
