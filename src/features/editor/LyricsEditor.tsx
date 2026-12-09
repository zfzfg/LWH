import { useEffect, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollArea } from '@/components/ui/ScrollArea';
import type { Project } from '@/lib/project/types';
import { useEditorUiStore } from '@/store/editorUiStore';
import { useSetting } from '@/store/settingsStore';
import { FindBar } from './FindBar';
import { OrphanedLyrics } from './OrphanedLyrics';
import { SectionBlock } from './SectionBlock';
import { startPlayingLineTracker } from './playing-line';

/**
 * The lyric sheet (plan §3.3, S07): all sections in song order on one
 * continuous sheet, each with its own editor; the find bar above and the
 * „Nicht zugeordnet“ area below. Replaces the read-only sheet of S02.
 */
export function LyricsEditor({ project }: { project: Project }) {
  const { t } = useTranslation();
  const fontSize = useSetting('editorFontSize');
  const findOpen = useEditorUiStore((s) => s.find.open);
  const sections = project.sections;

  useEffect(() => startPlayingLineTracker(), []);

  return (
    <section
      aria-label={t('shell.editor.label')}
      className="flex h-full flex-col bg-surface"
      style={{ '--lwh-editor-font-size': `${String(fontSize)}px` } as CSSProperties}
    >
      {findOpen && <FindBar project={project} />}
      <ScrollArea className="min-h-0 flex-1">
        <div className="mx-auto flex max-w-3xl flex-col gap-8 px-6 py-6">
          {sections.length === 0 ? (
            <p className="py-12 text-center text-body text-fg-2">
              {t('shell.editor.emptyProject')}
            </p>
          ) : (
            sections.map((section, index) => (
              <SectionBlock
                key={section.id}
                section={section}
                grid={project.grid}
                songLanguage={project.meta.songLanguage}
                previousSectionId={sections[index - 1]?.id ?? null}
                nextSectionId={sections[index + 1]?.id ?? null}
              />
            ))
          )}
          <OrphanedLyrics project={project} />
        </div>
      </ScrollArea>
    </section>
  );
}
