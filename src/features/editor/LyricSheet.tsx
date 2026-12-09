import { useTranslation } from 'react-i18next';
import { ScrollArea } from '@/components/ui/ScrollArea';
import { sectionColor } from '@/features/shell/section-colors';
import { sectionAnchorId } from '@/features/structure/StructureSidebar';
import { formatTime } from '@/lib/format/time';
import { barStartSec, type Project } from '@/lib/project/types';
import { useSetting } from '@/store/settingsStore';
import { sheetLines } from './sheet-lines';

/**
 * Read-only lyric sheet (placeholder until the CodeMirror editor of S07): one
 * continuous sheet, sections with colour dot, name and "16 bars · 0:21–1:03",
 * bar numbers in the gutter. Shows fonts, sizes and the lyrics font setting.
 */
export function LyricSheet({ project }: { project: Project }) {
  const { t, i18n } = useTranslation();
  const fontSize = useSetting('editorFontSize');
  const grid = project.grid;

  return (
    <section aria-label={t('shell.editor.label')} className="h-full bg-surface">
      <ScrollArea className="h-full" focusable>
        <div className="mx-auto flex max-w-3xl flex-col gap-8 px-8 py-6">
          {project.sections.length === 0 ? (
            <p className="py-12 text-center text-body text-fg-2">
              {t('shell.editor.emptyProject')}
            </p>
          ) : (
            project.sections.map((section) => {
              const lines = sheetLines(section);
              const start = grid ? barStartSec(grid, section.startBar) : 0;
              const end = grid ? barStartSec(grid, section.startBar + section.barCount) : 0;
              return (
                <article
                  key={section.id}
                  id={sectionAnchorId(section.id)}
                  aria-labelledby={`${sectionAnchorId(section.id)}-title`}
                  className="scroll-mt-4"
                >
                  <header className="flex items-baseline gap-2 border-b border-line pb-1.5">
                    <span
                      aria-hidden
                      className="size-2 shrink-0 translate-y-[-1px] self-center rounded-full"
                      style={{ background: sectionColor(section.kind) }}
                    />
                    <h2
                      id={`${sectionAnchorId(section.id)}-title`}
                      className="text-body font-semibold"
                    >
                      {section.name}
                    </h2>
                    {/* The type is only repeated when the name does not already say it. */}
                    {!section.name.startsWith(t(`sections.${section.kind}`)) && (
                      <span className="text-footnote text-fg-3">
                        {t(`sections.${section.kind}`)}
                      </span>
                    )}
                    <span className="tabular ml-auto font-mono text-footnote text-fg-2">
                      {t('shell.editor.sectionMeta', {
                        bars: t('units.bars', { count: section.barCount }),
                        start: formatTime(start, i18n.language),
                        end: formatTime(end, i18n.language),
                      })}
                    </span>
                  </header>
                  {lines.length === 0 ? (
                    <p className="py-2 pl-12 text-footnote text-fg-3">
                      {t('shell.editor.emptySection')}
                    </p>
                  ) : (
                    <ol className="lwh-selectable pt-1" style={{ fontSize }}>
                      {lines.map((line) => (
                        <li
                          key={line.index}
                          className="grid grid-cols-[2.5rem_1fr] items-baseline gap-2"
                        >
                          <span
                            className="tabular text-right font-mono text-caption text-fg-3 select-none"
                            aria-label={t('shell.editor.barNumber', { bar: line.bar })}
                          >
                            {line.bar}
                          </span>
                          <span className="font-lyrics leading-(--lwh-leading-lyrics) text-fg-1">
                            {line.rest ? (
                              <span className="text-fg-3" aria-label={t('shell.editor.restBar')}>
                                ·
                              </span>
                            ) : (
                              line.text
                            )}
                          </span>
                        </li>
                      ))}
                    </ol>
                  )}
                </article>
              );
            })
          )}
        </div>
      </ScrollArea>
    </section>
  );
}
