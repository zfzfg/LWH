import { ChevronDown, ChevronRight } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/Dialog';
import { Skeleton } from '@/components/ui/Skeleton';
import appIcon from '@/assets/app-icon.svg';
import { useBackend, type AppInfo } from '@/lib/backend';
import { Markdown } from '@/lib/markdown/markdown';
import { checkForUpdates } from '@/store/updateStore';

/** Licence notices, loaded on demand (large, rarely opened). */
async function loadNotices(): Promise<string> {
  const module = await import('../../../docs/THIRD_PARTY_NOTICES.md?raw');
  return module.default;
}

/**
 * „Über LWH“ (plan S15): version, platform, storage mode (with the portable
 * hint), licence and – on request – every third-party notice.
 */
export function AboutDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const backend = useBackend();
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [noticesOpen, setNoticesOpen] = useState(false);
  const [notices, setNotices] = useState<string | null>(null);
  const [noticesFailed, setNoticesFailed] = useState(false);

  useEffect(() => {
    if (open) void backend.appInfo().then(setInfo);
  }, [open, backend]);

  useEffect(() => {
    if (!noticesOpen || notices !== null) return;
    loadNotices()
      .then(setNotices)
      .catch(() => {
        setNoticesFailed(true);
      });
  }, [noticesOpen, notices]);

  const toggleNotices = () => {
    setNoticesOpen((value) => !value);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setNoticesOpen(false);
        onOpenChange(next);
      }}
    >
      <DialogContent width={520} closeLabel={t('about.close')}>
        <DialogHeader className="flex-row items-center gap-3">
          <img src={appIcon} alt="" className="size-14 shrink-0" />
          <div className="flex min-w-0 flex-col gap-0.5">
            <DialogTitle>{t('about.title')}</DialogTitle>
            <DialogDescription>{t('about.tagline')}</DialogDescription>
          </div>
        </DialogHeader>
        <dl className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-body">
          <dt className="text-fg-2">{t('about.version')}</dt>
          <dd className="tabular font-mono text-fg-1">{info?.version ?? '…'}</dd>
          <dt className="text-fg-2">{t('about.system')}</dt>
          <dd className="text-fg-1">
            {info
              ? t('about.systemValue', {
                  platform: t(`about.platform.${info.platform}`),
                  arch: info.arch,
                })
              : '…'}
          </dd>
          <dt className="text-fg-2">{t('about.mode')}</dt>
          <dd className="text-fg-1">
            {info ? (info.portable ? t('about.portable') : t('about.installed')) : '…'}
          </dd>
          <dt className="text-fg-2">{t('about.license')}</dt>
          <dd className="text-fg-1">{t('about.licenseValue')}</dd>
        </dl>
        {info?.portable && <p className="text-footnote text-fg-2">{t('about.portableHint')}</p>}
        <p className="text-footnote text-fg-2">{t('about.privacy')}</p>
        <div className="flex flex-wrap gap-2">
          <Button
            onClick={() => {
              void checkForUpdates(backend, false);
            }}
          >
            {t('about.checkUpdates')}
          </Button>
          <Button variant="ghost" aria-expanded={noticesOpen} onClick={toggleNotices}>
            {noticesOpen ? (
              <ChevronDown aria-hidden strokeWidth={1.75} />
            ) : (
              <ChevronRight aria-hidden strokeWidth={1.75} />
            )}
            {t('about.notices')}
          </Button>
        </div>
        {noticesOpen && (
          <div className="rounded-panel border border-line p-3" data-testid="about-notices">
            {notices !== null ? (
              <Markdown source={notices} className="text-footnote" />
            ) : noticesFailed ? (
              <p role="alert" className="text-footnote text-danger">
                {t('about.noticesFailed')}
              </p>
            ) : (
              <div
                role="status"
                aria-label={t('about.noticesLoading')}
                className="flex flex-col gap-2"
              >
                <Skeleton className="h-4 w-1/2" />
                <Skeleton className="h-3 w-full" />
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
