import { RefreshCw } from 'lucide-react';
import { sectionKindLabel, useSectionTypesVersion } from '@/lib/structure/section-types';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from '@/components/ui/AlertDialog';
import { Button } from '@/components/ui/Button';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from '@/components/ui/ContextMenu';
import { IconButton } from '@/components/ui/IconButton';
import { Progress } from '@/components/ui/Progress';
import { ScrollArea } from '@/components/ui/ScrollArea';
import { ContextTip } from '@/features/onboarding/ContextTip';
import { sectionColor } from '@/features/shell/section-colors';
import { useOptionalBackend } from '@/lib/backend';
import { formatTime } from '@/lib/format/time';
import { prefersReducedMotion } from '@/lib/appearance';
import type { Project, Section, SectionKind } from '@/lib/project/types';
import { useProjectStore } from '@/store/projectStore';
import { analyzeStructureFlow, seekAudio, useAudioStore } from '@/store/audioStore';
import {
  changeSectionKindById,
  deleteSectionById,
  insertAfterSection,
  loopSectionById,
  mergeWithNextSection,
  renameSectionById,
  sectionTimeRange,
} from '@/store/structure-actions';

const SECTION_KINDS: SectionKind[] = [
  'intro',
  'verse',
  'preChorus',
  'hook',
  'bridge',
  'drop',
  'outro',
];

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

function SectionRow({
  project,
  section,
  index,
  sectionsCount,
}: {
  project: Project;
  section: Section;
  index: number;
  sectionsCount: number;
}) {
  const { t, i18n } = useTranslation();
  useSectionTypesVersion();
  const backend = useOptionalBackend();
  const selected = useProjectStore((s) => s.selectedSectionId === section.id);
  const highlighted = useProjectStore((s) => s.highlightedSectionId === section.id);
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState(section.name);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (renaming) renameInputRef.current?.focus();
  }, [renaming]);

  const range = sectionTimeRange(project, section);
  const barsLabel = t('units.bars', { count: section.barCount });
  const timeLabel = range
    ? `${formatTime(range.startSec, i18n.language)}–${formatTime(range.endSec, i18n.language)}`
    : null;
  const kindLabel = sectionKindLabel(section.kind);
  const metaLine = [kindLabel, barsLabel, timeLabel].filter(Boolean).join(' · ');

  const sectionRowButtons = (): HTMLButtonElement[] => {
    const list = buttonRef.current?.closest('ul');
    return list ? Array.from(list.querySelectorAll<HTMLButtonElement>('[data-section-row]')) : [];
  };

  const focusRow = (target: HTMLButtonElement | undefined) => {
    if (!target) return;
    target.focus();
    const id = target.dataset.sectionId;
    if (id) useProjectStore.getState().setSelectedSection(id);
  };

  // Resolve movement from the button list in the DOM, not the prop index:
  // while another row is renamed it has no button, so the DOM list is
  // shorter than the sections array and prop indices shift after it.
  const focusSibling = (delta: number) => {
    const items = sectionRowButtons();
    const ownIndex = buttonRef.current ? items.indexOf(buttonRef.current) : -1;
    if (ownIndex < 0) return;
    focusRow(items[ownIndex + delta]);
  };

  const focusBoundary = (last: boolean) => {
    const items = sectionRowButtons();
    focusRow(last ? items[items.length - 1] : items[0]);
  };

  // Guards against a late blur (field unmounting) committing a cancelled or
  // already committed rename.
  const renameActiveRef = useRef(false);

  const startRename = () => {
    setDraft(section.name);
    renameActiveRef.current = true;
    setRenaming(true);
  };

  const finishRename = (commit: boolean) => {
    if (!renameActiveRef.current) return;
    renameActiveRef.current = false;
    if (commit) renameSectionById(section.id, draft);
    setRenaming(false);
    requestAnimationFrame(() => buttonRef.current?.focus());
  };

  const jumpToSection = () => {
    useProjectStore.getState().setSelectedSection(section.id);
    revealSection(section.id);
    if (backend && range) void seekAudio(backend, range.startSec);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      focusSibling(1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      focusSibling(-1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      focusBoundary(false);
    } else if (event.key === 'End') {
      event.preventDefault();
      focusBoundary(true);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      jumpToSection();
    } else if (event.key === 'F2') {
      event.preventDefault();
      startRename();
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      deleteSectionById(section.id);
    }
  };

  const rowClass =
    'flex w-full items-start gap-2 rounded-control px-2 py-1 text-left ' +
    (selected ? 'bg-fill-subtle ' : '') +
    (highlighted ? 'outline-2 -outline-offset-2 outline-ink' : '');
  const dot = (
    <span
      aria-hidden
      className="mt-1.5 size-2 shrink-0 rounded-full"
      style={{ background: sectionColor(section.kind) }}
    />
  );
  // Second line: type, bars and time range; the range never breaks inside
  // (S06c). The segments wrap instead of truncating the kind label to an
  // ellipsis stub at narrow sidebar widths, so every part stays readable;
  // the "·" separators hide below 220 px meta width where wrapping starts,
  // so no stray dot ends or starts a wrapped line.
  const meta = (
    <span className="@container flex min-w-0 flex-wrap gap-1 font-mono text-caption text-fg-2">
      <span title={kindLabel} className="min-w-0 truncate">
        {kindLabel}
      </span>
      <span aria-hidden className="@max-[220px]:hidden">
        ·
      </span>
      <span className="tabular shrink-0 font-mono text-caption whitespace-nowrap text-fg-2">
        {barsLabel}
      </span>
      {timeLabel ? (
        <>
          <span aria-hidden className="@max-[220px]:hidden">
            ·
          </span>
          <span className="tabular shrink-0 whitespace-nowrap">{timeLabel}</span>
        </>
      ) : null}
    </span>
  );

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        {renaming ? (
          // The rename field replaces the row button: an input must not be
          // nested inside a <button> (invalid HTML, broken focus semantics).
          <div data-section-id={section.id} className={rowClass}>
            {dot}
            <span className="min-w-0 flex-1">
              <input
                ref={renameInputRef}
                value={draft}
                aria-label={t('structureUi.renameSection')}
                placeholder={t('structureUi.renamePlaceholder')}
                className="w-full rounded-[4px] border border-line bg-raised px-1 text-body text-fg-1 outline-2 -outline-offset-2 outline-ink"
                onChange={(event) => {
                  setDraft(event.target.value);
                }}
                onKeyDown={(event) => {
                  event.stopPropagation();
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    finishRename(true);
                  } else if (event.key === 'Escape') {
                    event.preventDefault();
                    finishRename(false);
                  }
                }}
                onBlur={() => {
                  finishRename(true);
                }}
              />
              {meta}
            </span>
          </div>
        ) : (
          <button
            ref={buttonRef}
            type="button"
            data-section-row=""
            data-section-id={section.id}
            aria-current={selected || undefined}
            aria-label={`${section.name}, ${metaLine}`}
            onClick={() => {
              useProjectStore.getState().setSelectedSection(section.id);
              revealSection(section.id);
            }}
            onDoubleClick={startRename}
            onKeyDown={onKeyDown}
            className={
              rowClass +
              ' lwh-press hover:bg-fill-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink'
            }
          >
            {dot}
            <span className="min-w-0 flex-1">
              <span
                title={section.name}
                className="block min-w-0 flex-1 truncate text-body text-fg-1"
              >
                {section.name}
              </span>
              {meta}
            </span>
          </button>
        )}
      </ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuItem onSelect={startRename}>{t('structureUi.renameSection')}</ContextMenuItem>
        <ContextMenuItem
          onSelect={() => {
            if (backend) void loopSectionById(backend, section.id);
          }}
        >
          {t('structureUi.loopSection')}
        </ContextMenuItem>
        <ContextMenuItem onSelect={jumpToSection}>{t('structureUi.playFromHere')}</ContextMenuItem>
        <ContextMenuSub>
          <ContextMenuSubTrigger>{t('structureUi.changeType')}</ContextMenuSubTrigger>
          <ContextMenuSubContent>
            {SECTION_KINDS.map((kind) => (
              <ContextMenuItem
                key={kind}
                disabled={kind === section.kind}
                onSelect={() => {
                  changeSectionKindById(section.id, kind);
                }}
              >
                {sectionKindLabel(kind)}
              </ContextMenuItem>
            ))}
          </ContextMenuSubContent>
        </ContextMenuSub>
        <ContextMenuSeparator />
        <ContextMenuItem
          disabled={index + 1 >= sectionsCount}
          onSelect={() => {
            mergeWithNextSection(section.id);
          }}
        >
          {t('commands.structure.mergeSection')}
        </ContextMenuItem>
        <ContextMenuItem
          disabled={section.barCount < 2}
          onSelect={() => {
            insertAfterSection(section.id, 'verse');
          }}
        >
          {t('commands.structure.insertSection')}
        </ContextMenuItem>
        <ContextMenuItem
          onSelect={() => {
            deleteSectionById(section.id);
          }}
        >
          {t('commands.structure.deleteSection')}
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}

/**
 * Free notes (plan S07: „Notizen“ – ideas without a bar). Grows with its
 * text; native text undo applies while it has focus.
 */
function NotesField() {
  const { t } = useTranslation();
  const notes = useProjectStore((s) => s.project?.notes ?? '');
  return (
    <textarea
      value={notes}
      aria-labelledby="sidebar-notes"
      placeholder={t('shell.sidebar.notesEmpty')}
      rows={4}
      spellCheck
      className="field-sizing-content min-h-20 w-full resize-none rounded-control border border-transparent bg-transparent px-2 py-1 font-lyrics text-footnote text-fg-1 placeholder:text-fg-3 hover:border-line focus-visible:border-line-strong focus-visible:bg-raised focus-visible:outline-2 focus-visible:-outline-offset-1 focus-visible:outline-ink"
      onChange={(event) => {
        useProjectStore.getState().setNotes(event.target.value);
      }}
    />
  );
}

/**
 * Structure sidebar (plan §3.3, S06): section list with colour dot, type,
 * bars and time range; keyboard ↑/↓/Home/End + Enter/F2/Entf, inline rename,
 * context menu, and structure re-analysis (with confirmation when the
 * structure was edited manually). Notes stay below.
 */
export function StructureSidebar({ project }: { project: Project }) {
  const { t } = useTranslation();
  const backend = useOptionalBackend();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const structureStatus = useAudioStore((s) => s.structureStatus);
  const structureProgress = useAudioStore((s) => s.structureProgress);
  const analyzing = structureStatus === 'running';

  const runReanalyze = (force = false) => {
    if (!backend) return;
    void analyzeStructureFlow(backend, { force }).then((outcome) => {
      if (outcome === 'needsConfirmation') setConfirmOpen(true);
    });
  };

  return (
    <nav aria-label={t('shell.sidebar.label')} className="flex h-full flex-col bg-sidebar">
      <ScrollArea className="min-h-0 flex-1">
        <div className="flex flex-col gap-4 p-2 pt-3">
          <section aria-labelledby="sidebar-structure">
            <div className="flex items-center justify-between pr-1">
              <h2
                id="sidebar-structure"
                className="px-2 pb-1 text-caption font-semibold tracking-wide text-fg-2 uppercase"
              >
                {t('shell.sidebar.structure')}
              </h2>
              <IconButton
                size="sm"
                label={t('structureUi.reanalyze')}
                icon={<RefreshCw className={analyzing ? 'animate-spin' : undefined} />}
                disabled={!project.grid || !backend || analyzing}
                onClick={() => {
                  runReanalyze(false);
                }}
              />
            </div>
            {project.sections.length > 0 && !project.grid && (
              <p className="px-2 pb-1 text-footnote text-fg-3">{t('structureUi.needsGrid')}</p>
            )}
            {project.sections.length > 0 && (
              <ContextTip id="structure-edit" className="mx-2 mb-2">
                {t('tips.structure')}
              </ContextTip>
            )}
            {analyzing && structureProgress && (
              <div className="px-2 pb-2">
                <p role="status" className="pb-1 text-footnote text-fg-2">
                  {t(`grid.stages.${structureProgress.stage}`)}
                </p>
                <Progress
                  value={structureProgress.percent}
                  aria-label={t('structureUi.reanalyze')}
                />
              </div>
            )}
            {project.sections.length === 0 ? (
              <div className="px-2">
                <p className="text-footnote text-fg-3">{t('shell.sidebar.empty')}</p>
                {!project.grid ? (
                  <p className="pt-1 text-footnote text-fg-3">{t('structureUi.needsGrid')}</p>
                ) : backend ? (
                  <div className="pt-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={analyzing}
                      onClick={() => {
                        runReanalyze(false);
                      }}
                    >
                      {t('structureUi.reanalyze')}
                    </Button>
                  </div>
                ) : null}
              </div>
            ) : (
              <ul className="flex flex-col gap-px">
                {project.sections.map((section, index) => (
                  <li key={section.id}>
                    <SectionRow
                      project={project}
                      section={section}
                      index={index}
                      sectionsCount={project.sections.length}
                    />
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
            <NotesField />
          </section>
        </div>
      </ScrollArea>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogTitle>{t('structureUi.reanalyzeTitle')}</AlertDialogTitle>
          <AlertDialogDescription>{t('structureUi.reanalyzeText')}</AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('structureUi.keepStructure')}</AlertDialogCancel>
            <AlertDialogAction
              destructive={false}
              onClick={() => {
                runReanalyze(true);
              }}
            >
              {t('structureUi.reanalyzeConfirm')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </nav>
  );
}
