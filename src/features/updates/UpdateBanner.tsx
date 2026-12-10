import { ArrowDownCircle, TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Progress } from '@/components/ui/Progress';
import { useBackend } from '@/lib/backend';
import {
  dismissUpdateBanner,
  installUpdate,
  isBannerVisible,
  setChangelogOpen,
  useUpdateStore,
} from '@/store/updateStore';

/**
 * Non-modal update notice under the toolbar (plan S15, D60 pattern): never
 * steals focus, closes with „Später“, announces itself politely to screen
 * readers and wraps instead of clipping at 200 % (buttons move below the
 * text). Appears without animation – it is information, not a tour stop.
 */
export function UpdateBanner() {
  const { t } = useTranslation();
  const backend = useBackend();
  const state = useUpdateStore();
  if (!isBannerVisible(state) || !state.info) return null;
  const { info, phase, progress, error } = state;
  const busy = phase === 'downloading' || phase === 'installing';

  let message: string;
  if (phase === 'downloading') {
    message =
      progress === null
        ? t('updates.downloading', { version: info.version })
        : t('updates.downloadingPercent', { version: info.version, percent: progress });
  } else if (phase === 'installing') {
    message = t('updates.installing', { version: info.version });
  } else if (phase === 'error') {
    message = t('updates.installFailed', { reason: error ?? '' });
  } else {
    message = t('updates.available', { version: info.version });
  }

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="update-banner"
      className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-line bg-sidebar px-3 py-1.5"
    >
      <span className="flex min-w-0 flex-[1_1_16rem] items-start gap-2">
        {phase === 'error' ? (
          <TriangleAlert
            aria-hidden
            className="mt-0.5 size-4 shrink-0 text-warning"
            strokeWidth={1.75}
          />
        ) : (
          <ArrowDownCircle
            aria-hidden
            className="mt-0.5 size-4 shrink-0 text-ink"
            strokeWidth={1.75}
          />
        )}
        <span className="min-w-0 text-footnote text-fg-1">
          {message}
          {info.portable && phase === 'available' && (
            <span className="text-fg-2"> {t('updates.portableHint')}</span>
          )}
        </span>
      </span>
      {busy ? (
        <Progress
          aria-label={message}
          value={phase === 'installing' ? null : progress}
          className="max-w-48 flex-[1_1_8rem]"
        />
      ) : (
        <span className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              setChangelogOpen(true);
            }}
          >
            {t('updates.showChanges')}
          </Button>
          <Button size="sm" variant="primary" onClick={() => void installUpdate(backend)}>
            {phase === 'error'
              ? t('updates.retry')
              : info.portable
                ? t('updates.downloadZip')
                : t('updates.installNow')}
          </Button>
          <Button size="sm" variant="secondary" onClick={dismissUpdateBanner}>
            {t('updates.later')}
          </Button>
        </span>
      )}
    </div>
  );
}
