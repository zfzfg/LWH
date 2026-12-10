import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/Dialog';
import { useBackend, type ReleaseNotes } from '@/lib/backend';
import { setChangelogOpen, useUpdateStore } from '@/store/updateStore';
import { ReleaseNotesList } from './ReleaseNotesList';

/** „Änderungen ansehen“ (plan S15): release notes of every version since the installed one. */
export function ChangelogDialog() {
  const { t } = useTranslation();
  const backend = useBackend();
  const info = useUpdateStore((s) => s.info);
  const open = useUpdateStore((s) => s.changelogOpen);
  const fallback = useMemo<ReleaseNotes | null>(
    () =>
      info
        ? { version: info.version, name: `LWH ${info.version}`, date: info.date, notes: info.notes }
        : null,
    [info],
  );
  return (
    <Dialog open={open} onOpenChange={setChangelogOpen}>
      <DialogContent width={560} closeLabel={t('updates.close')}>
        <DialogHeader>
          <DialogTitle>{t('updates.changesTitle')}</DialogTitle>
          <DialogDescription>
            {info
              ? t('updates.changesSince', { version: info.currentVersion })
              : t('updates.changesNone')}
          </DialogDescription>
        </DialogHeader>
        {info && open && (
          <ReleaseNotesList backend={backend} since={info.currentVersion} fallback={fallback} />
        )}
      </DialogContent>
    </Dialog>
  );
}
