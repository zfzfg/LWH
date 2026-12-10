import { TriangleAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Skeleton } from '@/components/ui/Skeleton';
import type { Backend, ReleaseNotes } from '@/lib/backend';
import { Markdown } from '@/lib/markdown/markdown';

type Load =
  | { state: 'loading' }
  | { state: 'ready'; notes: ReleaseNotes[] }
  | { state: 'failed'; notes: ReleaseNotes[] };

/**
 * Release notes of every version since `since` (plan S15), newest first.
 * When the release list is unreachable it falls back to the notes the update
 * manifest carried (`fallback`) and says so.
 */
export function ReleaseNotesList({
  backend,
  since,
  fallback,
}: {
  backend: Backend;
  since: string;
  fallback: ReleaseNotes | null;
}) {
  const { t, i18n } = useTranslation();
  const [load, setLoad] = useState<Load>({ state: 'loading' });

  useEffect(() => {
    let alive = true;
    backend
      .releasesChangelog(since)
      .then((notes) => {
        if (!alive) return;
        setLoad(
          notes.length > 0 || !fallback
            ? { state: 'ready', notes }
            : { state: 'ready', notes: [fallback] },
        );
      })
      .catch(() => {
        if (alive) setLoad({ state: 'failed', notes: fallback ? [fallback] : [] });
      });
    return () => {
      alive = false;
    };
  }, [backend, since, fallback]);

  if (load.state === 'loading') {
    return (
      <div className="flex flex-col gap-2" role="status" aria-label={t('updates.loadingNotes')}>
        <Skeleton className="h-4 w-1/3" />
        <Skeleton className="h-3 w-full" />
        <Skeleton className="h-3 w-5/6" />
      </div>
    );
  }
  const dateFormat = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' });
  return (
    <div className="flex flex-col gap-4">
      {load.state === 'failed' && (
        <p role="alert" className="flex items-start gap-2 text-footnote text-fg-2">
          <TriangleAlert
            aria-hidden
            className="mt-0.5 size-4 shrink-0 text-warning"
            strokeWidth={1.75}
          />
          {load.notes.length > 0 ? t('updates.notesOfflineFallback') : t('updates.notesOffline')}
        </p>
      )}
      {load.state === 'ready' && load.notes.length === 0 && (
        <p className="text-footnote text-fg-2">{t('updates.notesEmpty')}</p>
      )}
      {load.notes.map((entry) => {
        const date = entry.date ? new Date(entry.date) : null;
        return (
          <section key={entry.version} className="flex min-w-0 flex-col gap-1.5">
            <h3 className="flex flex-wrap items-baseline gap-x-2 text-headline text-fg-1">
              <span>{t('updates.versionTitle', { version: entry.version })}</span>
              {date && !Number.isNaN(date.getTime()) && (
                <span className="text-footnote font-normal text-fg-3">
                  {dateFormat.format(date)}
                </span>
              )}
            </h3>
            {entry.notes.trim() ? (
              <Markdown source={entry.notes} />
            ) : (
              <p className="text-footnote text-fg-2">{t('updates.noNotes')}</p>
            )}
          </section>
        );
      })}
    </div>
  );
}
