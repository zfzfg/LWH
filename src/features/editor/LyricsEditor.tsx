import { useEffect, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollArea } from '@/components/ui/ScrollArea';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Select } from '@/components/ui/Select';
import type { FlowTarget, RhymeMode } from '@/lib/backend/bindings';
import type { Project } from '@/lib/project/types';
import { setProjectFlowTarget } from '@/store/editor-actions';
import { useEditorUiStore } from '@/store/editorUiStore';
import { updateSettings, useSetting } from '@/store/settingsStore';
import { ContextTip } from '@/features/onboarding/ContextTip';
import { FindBar } from './FindBar';
import { OrphanedLyrics } from './OrphanedLyrics';
import { SectionBlock } from './SectionBlock';
import { startPlayingLineTracker } from './playing-line';

/**
 * The lyric sheet (plan §3.3, S07): all sections in song order on one
 * continuous sheet, each with its own editor; the find bar above and the
 * „Nicht zugeordnet“ area below. Replaces the read-only sheet of S02.
 */
const RHYME_MODE_OPTIONS = ['off', 'end', 'all', 'vowels'] as const satisfies readonly RhymeMode[];

/** Editor toolbar (S11): rhyme highlighting mode + per-project flow target. */
function EditorBar() {
  const { t } = useTranslation();
  const rhymeMode = useSetting('rhymeMode');
  const flowTarget = useEditorUiStore((s) => s.flowTarget);
  return (
    // Narrow editors (compact window, 200 %): the visible captions give way so
    // the bar stays one row; the controls keep their accessible names (S14e).
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line px-4 py-1.5 @max-[560px]:px-3">
      <span className="text-caption font-semibold text-fg-3 @max-[560px]:sr-only">
        {t('shell.editor.rhymeHighlighting')}
      </span>
      <SegmentedControl<RhymeMode>
        value={rhymeMode}
        onValueChange={(mode) => {
          void updateSettings({ rhymeMode: mode });
        }}
        label={t('shell.editor.rhymeHighlighting')}
        options={RHYME_MODE_OPTIONS.map((mode) => ({
          value: mode,
          label: t(`shell.editor.rhymeModes.${mode}`),
        }))}
      />
      <span className="ml-auto flex items-center gap-2">
        <label htmlFor="flow-target-select" className="text-caption text-fg-3 @max-[560px]:sr-only">
          {t('shell.editor.flowTarget')}
        </label>
        <Select<FlowTarget>
          id="flow-target-select"
          value={flowTarget}
          onValueChange={setProjectFlowTarget}
          className="min-w-0"
          options={(['relaxed', 'normal', 'double'] as const).map((target) => ({
            value: target,
            label: t(`shell.editor.flow.targets.${target}`),
          }))}
        />
      </span>
    </div>
  );
}

export function LyricsEditor({ project }: { project: Project }) {
  const { t } = useTranslation();
  const fontSize = useSetting('editorFontSize');
  const findOpen = useEditorUiStore((s) => s.find.open);
  const sections = project.sections;

  useEffect(() => startPlayingLineTracker(), []);

  return (
    <section
      aria-label={t('shell.editor.label')}
      className="@container flex h-full flex-col bg-surface"
      style={{ '--lwh-editor-font-size': `${String(fontSize)}px` } as CSSProperties}
    >
      {findOpen && <FindBar project={project} />}
      <EditorBar />
      <ScrollArea className="min-h-0 flex-1">
        <div className="mx-auto flex max-w-3xl flex-col gap-8 px-6 py-6">
          {/* Inside the scroll area: at 200 % with the find bar open there is
              no fixed chrome height left for it (S14e2 review finding). */}
          {sections.length > 0 && (
            <ContextTip id="editor-lines">{t('tips.editorLines')}</ContextTip>
          )}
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
