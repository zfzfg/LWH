import { ArrowRightToLine, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/DropdownMenu';
import { IconButton } from '@/components/ui/IconButton';
import type { Project } from '@/lib/project/types';
import { assignOrphanToSection, discardOrphan } from '@/store/editor-actions';
import { revealSection } from '@/features/structure/StructureSidebar';

/**
 * „Nicht zugeordnet“ (S07): text of deleted sections, kept so nothing is
 * lost. Each piece can be moved to the end of a section or discarded – both
 * undoable from the Edit menu.
 */
export function OrphanedLyrics({ project }: { project: Project }) {
  const { t, i18n } = useTranslation();
  if (project.orphanedLyrics.length === 0) return null;
  const dateFormat = new Intl.DateTimeFormat(i18n.language, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  return (
    <section aria-labelledby="orphaned-lyrics-title" className="border-t border-line pt-4">
      <h2
        id="orphaned-lyrics-title"
        className="pb-1 text-caption font-semibold tracking-wide text-fg-2 uppercase"
      >
        {t('shell.editor.orphaned.title')}
      </h2>
      <p className="pb-3 text-footnote text-fg-3">{t('shell.editor.orphaned.hint')}</p>
      <ul className="flex flex-col gap-4">
        {project.orphanedLyrics.map((orphan, index) => {
          const removed = new Date(orphan.removedAt);
          const fromLabel = t('shell.editor.orphaned.from', {
            name: orphan.fromSectionName,
            date: Number.isNaN(removed.getTime()) ? '' : dateFormat.format(removed),
          });
          return (
            <li
              // Orphans have no id; index + timestamp is stable for this list.
              key={`${String(index)}-${orphan.removedAt}`}
              className="rounded-panel bg-fill-subtle px-3 py-2"
            >
              <div className="flex items-center gap-2">
                <span title={fromLabel} className="min-w-0 flex-1 truncate text-footnote text-fg-2">
                  {fromLabel}
                </span>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button size="sm" variant="ghost" disabled={project.sections.length === 0}>
                      <ArrowRightToLine aria-hidden />
                      {t('shell.editor.orphaned.moveTo')}
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {project.sections.map((section) => (
                      <DropdownMenuItem
                        key={section.id}
                        onSelect={() => {
                          if (assignOrphanToSection(index, section.id)) revealSection(section.id);
                        }}
                      >
                        {section.name}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
                <IconButton
                  size="sm"
                  label={t('shell.editor.orphaned.discard')}
                  icon={<Trash2 />}
                  onClick={() => {
                    discardOrphan(index);
                  }}
                />
              </div>
              <p className="lwh-selectable pt-1 font-lyrics text-body whitespace-pre-wrap text-fg-2">
                {orphan.text}
              </p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
