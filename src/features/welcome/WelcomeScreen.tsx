import { UpdateBanner } from '@/features/updates/UpdateBanner';
import {
  AlignLeft,
  AlertTriangle,
  AudioLines,
  FolderOpen,
  Keyboard,
  RotateCcw,
  Timer,
  X,
} from 'lucide-react';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { ImportErrorView } from '@/features/import/ImportProgressView';
import { WELCOME_TIP_ID, isTipVisible, withTipDismissed } from '@/features/onboarding/tips';
import { useBackend } from '@/lib/backend';
import { usePlatform } from '@/lib/platform';
import { executeCommand, isCommandAvailable, useCommandBus } from '@/lib/shortcuts/command-bus';
import { useShortcutText } from '@/lib/shortcuts/format';
import { openDemoProject, pickAndImportBeat, useAudioStore } from '@/store/audioStore';
import { updateSettings, useSetting } from '@/store/settingsStore';
import {
  clearRecentProjects,
  discardRecoveryEntry,
  openRecentProject,
  removeRecentProject,
  restoreRecovery,
  useProjectLifecycleStore,
} from '@/store/project-actions';

function formatShortDate(iso: string, language: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(language, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

/**
 * Welcome screen when no project is open (plan §3.3): calm, centred, one primary
 * action, non-modal recovery banner (S09) and clickable recent projects list.
 * The whole window is the drop target for audio and project files.
 */
export function WelcomeScreen() {
  const { t, i18n } = useTranslation();
  const backend = useBackend();
  const platform = usePlatform();
  useCommandBus((s) => s.handlers);
  const importShortcut = useShortcutText('file.importBeat');
  const openShortcut = useShortcutText('file.open');
  const importStatus = useAudioStore((s) => s.importStatus);
  const importError = useAudioStore((s) => s.importError);
  const clearImportError = useAudioStore((s) => s.clearImportError);
  const recents = useProjectLifecycleStore((s) => s.recents);
  const recoveries = useProjectLifecycleStore((s) => s.recoveries);
  // Three short onboarding hints (S14e2): shown until dismissed as a whole or
  // tips are switched off in the settings; they never sit above the actions.
  const tipsEnabled = useSetting('tipsEnabled');
  const dismissedTips = useSetting('dismissedTips');
  const showWelcomeHints = isTipVisible(tipsEnabled, dismissedTips, WELCOME_TIP_ID);
  // Focus targets after a per-entry removal unmounts the clicked button:
  // the surviving entry's Restore button, else the welcome heading.
  const recentHeadingRef = useRef<HTMLHeadingElement>(null);
  const welcomeHeadingRef = useRef<HTMLHeadingElement>(null);
  const recoveryRestoreRefs = useRef(new Map<string, HTMLButtonElement>());
  const setRecoveryRestoreRef = (id: string) => (el: HTMLButtonElement | null) => {
    if (el) {
      recoveryRestoreRefs.current.set(id, el);
    } else {
      recoveryRestoreRefs.current.delete(id);
    }
  };
  // The demo project is a development aid: browser demo and `tauri dev` only.
  const showDemo = backend.kind === 'mock' || import.meta.env.DEV;

  return (
    <div className="flex h-full flex-col bg-window">
      {platform === 'macos' && <div data-tauri-drag-region className="h-11 shrink-0" />}
      <UpdateBanner />
      {/* Auto margins centre the content but, unlike `justify-center`, never push
          it above the scroll origin when it is taller than the window (200 %, S14e). */}
      <main
        className="lwh-scroll-gutter flex min-h-0 flex-1 overflow-auto p-8"
        data-testid="welcome-scroll"
      >
        {importStatus === 'error' && importError ? (
          <div className="m-auto flex w-full justify-center">
            <ImportErrorView
              error={importError}
              onRetry={() => {
                clearImportError();
                void pickAndImportBeat(backend);
              }}
              onDismiss={clearImportError}
            />
          </div>
        ) : (
          <div className="m-auto flex w-full max-w-md flex-col items-center gap-6 text-center">
            {recoveries.length > 0 && (
              <section
                aria-label={t('welcome.recovery.label')}
                className="flex w-full flex-col gap-2.5 text-left"
              >
                {recoveries.map((entry) => (
                  <div
                    key={entry.id}
                    className="flex flex-col gap-2.5 rounded-panel border border-line-strong bg-surface p-3.5"
                  >
                    <div className="flex items-start gap-2.5">
                      <RotateCcw
                        aria-hidden
                        className="mt-0.5 size-4 shrink-0 text-ink"
                        strokeWidth={1.75}
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-body font-medium text-fg-1">
                          {t('welcome.recovery.prompt', { name: entry.title })}
                        </p>
                        <p className="text-caption text-fg-3">
                          {formatShortDate(entry.savedAt, i18n.language)}
                        </p>
                      </div>
                    </div>
                    <div className="flex justify-end gap-2">
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={t('welcome.recovery.discardNamed', { name: entry.title })}
                        onClick={() => {
                          const index = recoveries.findIndex((r) => r.id === entry.id);
                          void discardRecoveryEntry(backend, entry.id).then(() => {
                            const remaining = useProjectLifecycleStore.getState().recoveries;
                            // Discard failed and the entry stayed: its button
                            // keeps focus, so there is nothing to move.
                            if (remaining.some((r) => r.id === entry.id)) return;
                            const survivor = remaining[index] ?? remaining[index - 1];
                            const target = survivor
                              ? recoveryRestoreRefs.current.get(survivor.id)
                              : undefined;
                            (target ?? welcomeHeadingRef.current)?.focus();
                          });
                        }}
                      >
                        {t('welcome.recovery.discard')}
                      </Button>
                      <Button
                        variant="primary"
                        size="sm"
                        aria-label={t('welcome.recovery.restoreNamed', { name: entry.title })}
                        ref={setRecoveryRestoreRef(entry.id)}
                        onClick={() => {
                          void restoreRecovery(backend, entry.id);
                        }}
                      >
                        {t('welcome.recovery.restore')}
                      </Button>
                    </div>
                  </div>
                ))}
              </section>
            )}

            <span aria-hidden className="text-ink [&_svg]:size-10">
              <AudioLines />
            </span>
            <div className="flex flex-col gap-2">
              <h1 ref={welcomeHeadingRef} tabIndex={-1} className="text-title-2 font-semibold">
                {t('welcome.title')}
              </h1>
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

            {showWelcomeHints && (
              <section
                aria-label={t('tips.welcomeTitle')}
                className="flex w-full flex-col gap-2 rounded-panel border border-line bg-surface p-3.5 text-left"
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-caption font-semibold tracking-wide text-fg-2 uppercase">
                    {t('tips.welcomeTitle')}
                  </h2>
                  <IconButton
                    size="sm"
                    label={t('tips.welcomeDismiss')}
                    icon={<X strokeWidth={1.75} aria-hidden />}
                    onClick={() => {
                      void updateSettings({
                        dismissedTips: withTipDismissed(dismissedTips, WELCOME_TIP_ID),
                      });
                    }}
                  />
                </div>
                <ul className="flex flex-col gap-1.5">
                  <li className="flex items-start gap-2.5">
                    <Timer
                      aria-hidden
                      className="mt-0.5 size-4 shrink-0 text-ink"
                      strokeWidth={1.75}
                    />
                    <span className="min-w-0 flex-1 text-footnote text-fg-2">
                      {t('tips.welcomeTempo')}
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <AlignLeft
                      aria-hidden
                      className="mt-0.5 size-4 shrink-0 text-ink"
                      strokeWidth={1.75}
                    />
                    <span className="min-w-0 flex-1 text-footnote text-fg-2">
                      {t('tips.welcomeLines')}
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <Keyboard
                      aria-hidden
                      className="mt-0.5 size-4 shrink-0 text-ink"
                      strokeWidth={1.75}
                    />
                    <span className="min-w-0 flex-1 text-footnote text-fg-2">
                      {t('tips.welcomeKeys')}
                    </span>
                  </li>
                </ul>
              </section>
            )}

            <section aria-labelledby="welcome-recent" className="flex w-full flex-col gap-2 pt-2">
              <div className="flex items-center justify-between border-b border-line pb-1">
                <h2
                  id="welcome-recent"
                  ref={recentHeadingRef}
                  tabIndex={-1}
                  className="text-left text-caption font-semibold tracking-wide text-fg-2 uppercase"
                >
                  {t('welcome.recent')}
                </h2>
                {recents.length > 0 && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      void clearRecentProjects(backend);
                    }}
                  >
                    {t('welcome.recentClear')}
                  </Button>
                )}
              </div>
              {recents.length === 0 ? (
                <p className="py-2 text-left text-footnote text-fg-3">{t('welcome.recentEmpty')}</p>
              ) : (
                <ul className="flex flex-col gap-1 text-left">
                  {recents.map((entry) => {
                    const rowContent = (
                      <>
                        {entry.exists ? (
                          <FolderOpen
                            aria-hidden
                            className="size-4 shrink-0 text-fg-2"
                            strokeWidth={1.75}
                          />
                        ) : (
                          <AlertTriangle
                            aria-hidden
                            className="size-4 shrink-0 text-warning"
                            strokeWidth={1.75}
                          />
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-2">
                            <span
                              title={entry.title}
                              className="truncate text-body font-medium text-fg-1"
                            >
                              {entry.title}
                            </span>
                            {!entry.exists && (
                              <span className="shrink-0 rounded-control bg-fill-subtle px-1.5 py-0.5 text-caption text-warning">
                                {t('welcome.recentMissing')}
                              </span>
                            )}
                          </span>
                          <span
                            title={entry.path}
                            className="block truncate font-mono text-caption text-fg-3"
                          >
                            {entry.path}
                          </span>
                        </span>
                        <span className="shrink-0 text-caption text-fg-3">
                          {formatShortDate(entry.modifiedAt, i18n.language)}
                        </span>
                      </>
                    );
                    return (
                      <li key={entry.path} className="flex items-center gap-1">
                        {entry.exists ? (
                          <button
                            type="button"
                            onClick={() => {
                              openRecentProject(backend, entry.path);
                            }}
                            className="lwh-press flex min-w-0 flex-1 items-center gap-2.5 rounded-control px-2.5 py-2 text-left transition-colors hover:bg-fill-hover"
                          >
                            {rowContent}
                          </button>
                        ) : (
                          <div className="flex min-w-0 flex-1 items-center gap-2.5 rounded-control px-2.5 py-2 text-left opacity-60">
                            {rowContent}
                          </div>
                        )}
                        <IconButton
                          size="sm"
                          label={t('welcome.recentRemove', { title: entry.title })}
                          icon={<X strokeWidth={1.75} aria-hidden />}
                          onClick={() => {
                            void removeRecentProject(backend, entry.path).then(() => {
                              recentHeadingRef.current?.focus();
                            });
                          }}
                        />
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            {showDemo && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  void openDemoProject(backend);
                }}
              >
                {t('welcome.demo')}
              </Button>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
