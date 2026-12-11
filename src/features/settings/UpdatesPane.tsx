import { ChevronDown, ChevronRight, Loader2 } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Switch } from '@/components/ui/Switch';
import { ReleaseNotesList } from '@/features/updates/ReleaseNotesList';
import { useBackend, type AppInfo, type ReleaseNotes, type UpdateCheckResult } from '@/lib/backend';
import { describeError } from '@/lib/errors';
import { updateSettings, useSetting } from '@/store/settingsStore';

type Check =
  | { state: 'idle' }
  | { state: 'checking' }
  | { state: 'done'; result: UpdateCheckResult }
  | { state: 'failed'; message: string };

function PaneRow({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor?: string;
  children: ReactNode;
}) {
  return (
    <div className="grid grid-cols-[minmax(0,11rem)_minmax(0,1fr)] items-start gap-x-4">
      {htmlFor ? (
        <label htmlFor={htmlFor} className="pt-1 text-right text-fg-1">
          {label}
        </label>
      ) : (
        <span className="pt-1 text-right text-fg-1">{label}</span>
      )}
      <div className="flex min-w-0 flex-col items-start gap-1.5">{children}</div>
    </div>
  );
}

/**
 * Settings › Updates (plan S15): start-up check switch, version and storage
 * mode, a manual check with its result and the release notes since the
 * installed version. Installing happens in the main window (banner), where
 * unsaved work can be saved first; portable builds open the new ZIP here.
 */
export function UpdatesPane() {
  const { t } = useTranslation();
  const backend = useBackend();
  const checkOnStart = useSetting('checkUpdatesOnStart');
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [check, setCheck] = useState<Check>({ state: 'idle' });
  const [notesOpen, setNotesOpen] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    void backend.appInfo().then(setInfo);
  }, [backend]);

  const runCheck = () => {
    if (check.state === 'checking') return;
    setCheck({ state: 'checking' });
    backend
      .updateCheck()
      .then((result) => {
        setCheck({ state: 'done', result });
      })
      .catch((error: unknown) => {
        setCheck({ state: 'failed', message: describeError(error) });
      });
  };

  const update = check.state === 'done' ? check.result.update : null;
  const fallback = useMemo<ReleaseNotes | null>(
    () =>
      update
        ? {
            version: update.version,
            name: `LWH ${update.version}`,
            date: update.date,
            notes: update.notes,
          }
        : null,
    [update],
  );

  let status: ReactNode = null;
  if (check.state === 'checking') {
    status = (
      <p role="status" className="flex items-center gap-2 text-footnote text-fg-2">
        <Loader2 aria-hidden className="size-4 animate-spin" strokeWidth={1.75} />
        {t('settings.updates.checking')}
      </p>
    );
  } else if (check.state === 'failed') {
    status = (
      <p role="alert" className="max-w-96 text-footnote text-danger">
        {t('updates.checkFailed', { reason: check.message })}
      </p>
    );
  } else if (check.state === 'done') {
    const { result } = check;
    status = (
      <p role="status" className="max-w-96 text-footnote text-fg-2">
        {result.status === 'available' && result.update
          ? result.update.portable
            ? t('settings.updates.availablePortable', { version: result.update.version })
            : t('settings.updates.availableInstalled', { version: result.update.version })
          : result.status === 'upToDate'
            ? t('updates.upToDate', { version: result.currentVersion })
            : t('updates.notConfigured')}
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <PaneRow label={t('settings.updates.checkOnStart')} htmlFor="settings-check-updates">
        <div className="flex flex-col gap-1 pt-1">
          <Switch
            id="settings-check-updates"
            checked={checkOnStart}
            aria-describedby="settings-check-updates-hint"
            onCheckedChange={(checked) => {
              setSaveError(null);
              updateSettings({ checkUpdatesOnStart: checked }).catch((error: unknown) => {
                setSaveError(describeError(error));
              });
            }}
          />
          <p id="settings-check-updates-hint" className="max-w-96 text-footnote text-fg-2">
            {t('settings.updates.checkOnStartHint')}
          </p>
        </div>
      </PaneRow>
      <PaneRow label={t('settings.updates.version')}>
        <p className="pt-1 text-body text-fg-1">
          <span className="tabular font-mono">{info?.version ?? '…'}</span>
          {info && (
            <span className="text-fg-2">
              {' · '}
              {info.portable ? t('about.portable') : t('about.installed')}
            </span>
          )}
        </p>
      </PaneRow>
      <PaneRow label={t('settings.updates.manual')}>
        <Button
          onClick={runCheck}
          aria-disabled={check.state === 'checking' || undefined}
          aria-busy={check.state === 'checking' || undefined}
        >
          {t('settings.updates.checkNow')}
        </Button>
        {status}
        {update && (
          <div className="flex flex-wrap gap-2">
            <Button
              variant="ghost"
              aria-expanded={notesOpen}
              aria-controls="settings-updates-notes"
              onClick={() => {
                setNotesOpen((open) => !open);
              }}
            >
              {notesOpen ? (
                <ChevronDown aria-hidden strokeWidth={1.75} />
              ) : (
                <ChevronRight aria-hidden strokeWidth={1.75} />
              )}
              {t('updates.showChanges')}
            </Button>
            {update.portable && (
              <Button
                variant="primary"
                onClick={() => {
                  backend.updateOpenDownload().catch((error: unknown) => {
                    setCheck({ state: 'failed', message: describeError(error) });
                  });
                }}
              >
                {t('updates.downloadZip')}
              </Button>
            )}
          </div>
        )}
        {update && notesOpen && (
          <div
            id="settings-updates-notes"
            className="w-full max-w-[34rem] rounded-panel border border-line p-3"
          >
            <ReleaseNotesList backend={backend} since={update.currentVersion} fallback={fallback} />
          </div>
        )}
      </PaneRow>
      <p className="max-w-[40rem] text-footnote text-fg-2">{t('settings.updates.privacy')}</p>
      {saveError && (
        <p role="alert" className="text-footnote text-danger">
          {t('settings.saveFailed')} {saveError}
        </p>
      )}
    </div>
  );
}
