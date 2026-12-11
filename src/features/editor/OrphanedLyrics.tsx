import { ArrowRightToLine, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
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
  const orphans = project.orphanedLyrics;
  const headingRef = useRef<HTMLHeadingElement>(null);
  const discardRefs = useRef<(HTMLButtonElement | null)[]>([]);
  // Index of a just-discarded piece: its button unmounts with the click, so
  // the effect moves focus to the surviving neighbour (else the heading)
  // instead of dropping it to <body> (mirrors the welcome recovery pattern).
  const pendingFocusRef = useRef<number | null>(null);
  // Set only when a discard empties the list: the sr-only heading then stays
  // mounted as the focus landing pad (the section renders null when empty).
  // The discard/assign handlers below keep it in sync with the list.
  const [keepHeading, setKeepHeading] = useState(false);

  useEffect(() => {
    const index = pendingFocusRef.current;
    if (index === null) return;
    pendingFocusRef.current = null;
    const target =
      discardRefs.current[index] ??
      (index > 0 ? discardRefs.current[index - 1] : undefined) ??
      headingRef.current;
    target?.focus();
  }, [orphans]);

  if (orphans.length === 0) {
    if (!keepHeading) return null;
    return (
      <section aria-labelledby="orphaned-lyrics-title">
        <h2 id="orphaned-lyrics-title" ref={headingRef} tabIndex={-1} className="sr-only">
          {t('shell.editor.orphaned.title')}
        </h2>
      </section>
    );
  }
  const dateFormat = new Intl.DateTimeFormat(i18n.language, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  return (
    <section aria-labelledby="orphaned-lyrics-title" className="border-t border-line pt-4">
      <h2
        id="orphaned-lyrics-title"
        ref={headingRef}
        tabIndex={-1}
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
                          if (!assignOrphanToSection(index, section.id)) return;
                          setKeepHeading(false);
                          revealSection(section.id);
                        }}
                      >
                        {section.name}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
                <IconButton
                  ref={(el) => {
                    discardRefs.current[index] = el;
                  }}
                  size="sm"
                  label={t('shell.editor.orphaned.discardNamed', {
                    name: orphan.fromSectionName,
                  })}
                  icon={<Trash2 />}
                  onClick={() => {
                    // A refused discard leaves the button (and focus) in place.
                    if (!discardOrphan(index)) return;
                    pendingFocusRef.current = index;
                    setKeepHeading(orphans.length === 1);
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
