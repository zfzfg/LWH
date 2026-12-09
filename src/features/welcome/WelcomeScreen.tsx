import { AudioLines } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { useBackend } from '@/lib/backend';
import { createDemoProject } from '@/lib/demo/demo-project';
import { usePlatform } from '@/lib/platform';
import { executeCommand, isCommandAvailable, useCommandBus } from '@/lib/shortcuts/command-bus';
import { useShortcutText } from '@/lib/shortcuts/format';
import { useProjectStore } from '@/store/projectStore';

/**
 * Welcome screen when no project is open (plan §3.3): calm, centred, one primary
 * action. The whole window becomes the drop target for audio files in S03.
 */
export function WelcomeScreen() {
  const { t } = useTranslation();
  const backend = useBackend();
  const platform = usePlatform();
  useCommandBus((s) => s.handlers);
  const importShortcut = useShortcutText('file.importBeat');
  const openShortcut = useShortcutText('file.open');
  const openProject = useProjectStore((s) => s.open);
  // The demo project is a development aid: browser demo and `tauri dev` only.
  const showDemo = backend.kind === 'mock' || import.meta.env.DEV;

  return (
    <div className="flex h-full flex-col bg-window">
      {platform === 'macos' && <div data-tauri-drag-region className="h-11 shrink-0" />}
      <main className="flex min-h-0 flex-1 items-center justify-center overflow-auto p-8">
        <div className="flex w-full max-w-md flex-col items-center gap-6 text-center">
          <span aria-hidden className="text-ink [&_svg]:size-10">
            <AudioLines />
          </span>
          <div className="flex flex-col gap-2">
            <h1 className="text-title-2 font-semibold">{t('welcome.title')}</h1>
            <p className="text-fg-2">{t('welcome.subtitle')}</p>
            <p className="text-footnote text-fg-3">{t('welcome.formats')}</p>
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            <Button
              variant="primary"
              disabled={!isCommandAvailable('file.importBeat')}
              title={importShortcut}
              onClick={() => executeCommand('file.importBeat', 'ui')}
            >
              {t('welcome.importBeat')}
            </Button>
            <Button
              disabled={!isCommandAvailable('file.open')}
              title={openShortcut}
              onClick={() => executeCommand('file.open', 'ui')}
            >
              {t('welcome.openProject')}
            </Button>
          </div>

          <section aria-labelledby="welcome-recent" className="flex w-full flex-col gap-2 pt-4">
            <h2
              id="welcome-recent"
              className="border-b border-line pb-1 text-left text-caption font-semibold tracking-wide text-fg-2 uppercase"
            >
              {t('welcome.recent')}
            </h2>
            <p className="py-2 text-left text-footnote text-fg-3">{t('welcome.recentEmpty')}</p>
          </section>

          {showDemo && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                openProject(createDemoProject());
              }}
            >
              {t('welcome.demo')}
            </Button>
          )}
        </div>
      </main>
    </div>
  );
}
