import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/Dialog';
import { Button } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/Skeleton';
import { Markdown } from '@/lib/markdown/markdown';

/** The user guide, loaded on demand in the UI language (plan S16). */
async function loadGuide(language: string): Promise<string> {
  const module =
    language === 'en'
      ? await import('../../../docs/USER_GUIDE.en.md?raw')
      : await import('../../../docs/USER_GUIDE.de.md?raw');
  return module.default;
}

/**
 * Help › „LWH-Hilfe“ (plan S16): the full user guide in a scrollable dialog,
 * in the current UI language. It works offline and in the portable build;
 * both guide files are also bundle resources next to the executable.
 */
export function UserGuideDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t, i18n } = useTranslation();
  const [loaded, setLoaded] = useState<{ language: string; text: string } | null>(null);
  const [failedFor, setFailedFor] = useState<string | null>(null);
  // Bumped by Retry to re-run the load effect for the same language.
  const [attempt, setAttempt] = useState(0);
  const language = i18n.language === 'en' ? 'en' : 'de';

  useEffect(() => {
    if (!open || loaded?.language === language) return;
    let alive = true;
    loadGuide(language)
      .then((text) => {
        if (alive) setLoaded({ language, text });
      })
      .catch(() => {
        if (alive) setFailedFor(language);
      });
    return () => {
      alive = false;
    };
  }, [open, language, loaded?.language, attempt]);

  const retry = () => {
    setFailedFor(null);
    setAttempt((value) => value + 1);
  };

  const guide = loaded?.language === language ? loaded.text : null;
  const failed = failedFor === language;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent width={720} closeLabel={t('guide.close')}>
        <DialogHeader>
          <DialogTitle>{t('commands.help.userGuide')}</DialogTitle>
          <DialogDescription className="sr-only">{t('guide.description')}</DialogDescription>
        </DialogHeader>
        {guide !== null ? (
          <Markdown source={guide} className="text-body" />
        ) : failed ? (
          <div className="flex flex-col items-start gap-2">
            <p role="alert" className="text-footnote text-danger">
              {t('guide.failed')}
            </p>
            <Button variant="secondary" size="sm" onClick={retry}>
              {t('guide.retry')}
            </Button>
          </div>
        ) : (
          <div role="status" aria-label={t('guide.loading')} className="flex flex-col gap-2">
            <Skeleton className="h-5 w-1/3" />
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-5/6" />
            <Skeleton className="h-3 w-4/6" />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
