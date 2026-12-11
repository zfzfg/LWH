import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/Dialog';
import { Input } from '@/components/ui/Input';
import { Kbd } from '@/components/ui/Kbd';
import { ScrollArea } from '@/components/ui/ScrollArea';
import { usePlatform } from '@/lib/platform';
import { useCommandBus } from '@/lib/shortcuts/command-bus';
import { commandLabel, formatCommandKeys } from '@/lib/shortcuts/format';
import { COMMAND_IDS, commandDef, type CommandCategory } from '@/lib/shortcuts/registry';

const CATEGORIES: CommandCategory[] = [
  'app',
  'file',
  'edit',
  'view',
  'playback',
  'structure',
  'ai',
  'window',
  'help',
];

/** Help › Keyboard Shortcuts (⌘/ · Ctrl+/): every shortcut from the registry (plan D18). */
export function ShortcutsDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t, i18n } = useTranslation();
  const platform = usePlatform();
  const handlers = useCommandBus((s) => s.handlers);
  const [filter, setFilter] = useState('');

  const groups = useMemo(() => {
    const needle = filter.trim().toLocaleLowerCase(i18n.language);
    return CATEGORIES.map((category) => ({
      category,
      rows: COMMAND_IDS.filter((id) => commandDef(id).category === category)
        .map((id) => ({
          id,
          label: commandLabel(id, platform),
          keys: formatCommandKeys(id, platform),
          available: handlers[id] !== undefined && handlers[id].enabled !== false,
        }))
        .filter((row) => row.keys.length > 0)
        .filter(
          (row) =>
            !needle ||
            row.label.toLocaleLowerCase(i18n.language).includes(needle) ||
            row.keys.join(' ').toLocaleLowerCase(i18n.language).includes(needle),
        ),
    })).filter((group) => group.rows.length > 0);
    // `i18n.language` re-translates labels after a language switch.
  }, [filter, platform, handlers, i18n.language]);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setFilter('');
        onOpenChange(next);
      }}
    >
      <DialogContent width={560} closeLabel={t('shortcuts.close')}>
        <DialogHeader>
          <DialogTitle>{t('shortcuts.title')}</DialogTitle>
          <DialogDescription className="sr-only">{t('shortcuts.filter')}</DialogDescription>
        </DialogHeader>
        <Input
          type="search"
          aria-label={t('shortcuts.filter')}
          placeholder={t('shortcuts.filter')}
          value={filter}
          onChange={(event) => {
            setFilter(event.target.value);
          }}
        />
        <ScrollArea className="-mx-2 h-[min(60vh,480px)] min-h-24 shrink!">
          <div className="flex flex-col gap-4 px-2 pb-1">
            {groups.length === 0 && <p className="text-fg-3">{t('shortcuts.noMatch')}</p>}
            {groups.map((group) => (
              <section key={group.category} aria-labelledby={`shortcuts-${group.category}`}>
                <h3
                  id={`shortcuts-${group.category}`}
                  className="pb-1 text-caption font-semibold tracking-wide text-fg-2 uppercase"
                >
                  {t(`shortcuts.categories.${group.category}`)}
                </h3>
                <dl className="flex flex-col">
                  {group.rows.map((row) => (
                    <div
                      key={row.id}
                      className="flex min-h-7 items-center justify-between gap-4 border-b border-line py-1 last:border-b-0"
                    >
                      <dt className={row.available ? 'text-fg-1' : 'text-fg-3'}>
                        {row.label}
                        {!row.available && (
                          <span className="ml-2 text-caption text-fg-3">
                            {t('shortcuts.unavailable')}
                          </span>
                        )}
                      </dt>
                      <dd className="flex shrink-0 gap-1">
                        {row.keys.map((key) => (
                          <Kbd key={key}>{key}</Kbd>
                        ))}
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
          </div>
        </ScrollArea>
      </DialogContent>
    </Dialog>
  );
}
