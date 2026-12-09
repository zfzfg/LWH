import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Workspace } from '@/features/shell/Workspace';
import { ShortcutsDialog } from '@/features/shortcuts/ShortcutsDialog';
import { WelcomeScreen } from '@/features/welcome/WelcomeScreen';
import { useBackend } from '@/lib/backend';
import { currentPlatform, usePlatform } from '@/lib/platform';
import { installKeyboardShortcuts } from '@/lib/shortcuts/keyboard';
import { useProjectStore } from '@/store/projectStore';
import { useAppCommands } from './useAppCommands';
import { useNativeMenu } from './useNativeMenu';

/** Main window: welcome screen or workspace, plus menu, shortcuts and window title. */
export function MainApp() {
  const backend = useBackend();
  const { t } = useTranslation();
  const platform = usePlatform();
  const project = useProjectStore((s) => s.project);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  useAppCommands(backend, () => {
    setShortcutsOpen(true);
  });
  useNativeMenu(backend);
  useEffect(() => installKeyboardShortcuts(currentPlatform), []);

  // Window title = project name (plan §3.2); Windows/Linux append the app name.
  const title = project?.meta.title;
  useEffect(() => {
    const appName = t('app.name');
    const text = !title ? appName : platform === 'macos' ? title : `${title} – ${appName}`;
    void backend.setWindowTitle(text);
  }, [backend, platform, title, t]);

  return (
    <>
      {project ? <Workspace project={project} /> : <WelcomeScreen />}
      <ShortcutsDialog open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
    </>
  );
}
