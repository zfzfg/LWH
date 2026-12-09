import { useTranslation } from 'react-i18next';
import { ScrollArea } from '@/components/ui/ScrollArea';
import { sectionColor } from '@/features/shell/section-colors';
import { prefersReducedMotion } from '@/lib/appearance';
import type { Project } from '@/lib/project/types';

/** DOM id of a section in the lyric sheet (scroll target). */
export function sectionAnchorId(sectionId: string): string {
  return `sheet-${sectionId}`;
}

/** Scrolls the lyric sheet to a section (280 ms feel; instant with Reduced Motion). */
export function revealSection(sectionId: string): void {
  document.getElementById(sectionAnchorId(sectionId))?.scrollIntoView({
    behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    block: 'start',
  });
}

/**
 * Structure sidebar (plan §3.3): section list with colour dot, type label and
 * bar count, notes below. Editing arrives in S06; for now Enter/click jumps to
 * the section in the lyric sheet.
 */
export function StructureSidebar({ project }: { project: Project }) {
  const { t } = useTranslation();
  return (
    <nav aria-label={t('shell.sidebar.label')} className="flex h-full flex-col bg-sidebar">
      <ScrollArea className="min-h-0 flex-1">
        <div className="flex flex-col gap-4 p-2 pt-3">
          <section aria-labelledby="sidebar-structure">
            <h2
              id="sidebar-structure"
              className="px-2 pb-1 text-caption font-semibold tracking-wide text-fg-2 uppercase"
            >
              {t('shell.sidebar.structure')}
            </h2>
            {project.sections.length === 0 ? (
              <p className="px-2 text-footnote text-fg-3">{t('shell.sidebar.empty')}</p>
            ) : (
              <ul className="flex flex-col gap-px">
                {project.sections.map((section) => (
                  <li key={section.id}>
                    <button
                      type="button"
                      onClick={() => {
                        revealSection(section.id);
                      }}
                      className="lwh-press flex h-7 w-full items-center gap-2 rounded-control px-2 text-left text-body hover:bg-fill-hover"
                    >
                      <span
                        aria-hidden
                        className="size-2 shrink-0 rounded-full"
                        style={{ background: sectionColor(section.kind) }}
                      />
                      <span className="min-w-0 flex-1 truncate">
                        {section.name}
                        <span className="sr-only">, {t(`sections.${section.kind}`)}</span>
                      </span>
                      <span className="tabular font-mono text-caption text-fg-2">
                        <span aria-hidden>{section.barCount}</span>
                        <span className="sr-only">
                          {t('units.bars', { count: section.barCount })}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="sidebar-notes" className="border-t border-line pt-3">
            <h2
              id="sidebar-notes"
              className="px-2 pb-1 text-caption font-semibold tracking-wide text-fg-2 uppercase"
            >
              {t('shell.sidebar.notes')}
            </h2>
            <p className="lwh-selectable px-2 text-footnote whitespace-pre-wrap text-fg-2">
              {project.notes || t('shell.sidebar.notesEmpty')}
            </p>
          </section>
        </div>
      </ScrollArea>
    </nav>
  );
}
