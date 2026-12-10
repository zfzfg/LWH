import { AlertTriangle, MoreHorizontal } from 'lucide-react';
import { sectionKindLabel, useSectionTypesVersion } from '@/lib/structure/section-types';
import { memo, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/DropdownMenu';
import { IconButton } from '@/components/ui/IconButton';
import { sectionColor } from '@/features/shell/section-colors';
import { sectionAnchorId } from '@/features/structure/StructureSidebar';
import { useOptionalBackend } from '@/lib/backend';
import { sectionCoverage } from '@/lib/editor/line-timing';
import { formatTime } from '@/lib/format/time';
import { barStartSec, type Grid, type Section, type SongLanguage } from '@/lib/project/types';
import { playFrom } from '@/store/audioStore';
import { clearSectionTiming } from '@/store/timing-actions';
import { setSectionBarsPerLine } from '@/store/editor-actions';
import { useProjectStore } from '@/store/projectStore';
import { loopSectionById, renameSectionById } from '@/store/structure-actions';
import { SectionEditor } from './SectionEditor';

const BARS_PER_LINE = [
  { value: 0.5, key: 'shell.editor.barsPerLineHalf' },
  { value: 1, key: 'shell.editor.barsPerLineOne' },
  { value: 2, key: 'shell.editor.barsPerLineTwo' },
] as const satisfies readonly { value: Section['barsPerLine']; key: string }[];

/** Hint under a section: free bars or overflow (warning with icon + text, §3.9). */
function CoverageHint({ section }: { section: Section }) {
  const { t, i18n } = useTranslation();
  const { freeBars, overflowBars } = sectionCoverage(section, section.lyrics);
  const number = (value: number) =>
    new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1 }).format(value);
  if (overflowBars > 0) {
    return (
      <p className="flex items-center gap-1.5 pt-1 pl-14 text-footnote text-warning">
        <AlertTriangle aria-hidden className="size-3.5 shrink-0" strokeWidth={1.75} />
        {t('shell.editor.overflowBars', { count: overflowBars, value: number(overflowBars) })}
      </p>
    );
  }
  if (freeBars <= 0) return null;
  return (
    <p className="pt-1 pl-14 text-footnote text-fg-3">
      {t('shell.editor.freeBars', { count: freeBars, value: number(freeBars) })}
    </p>
  );
}

interface SectionBlockProps {
  section: Section;
  grid: Grid | null;
  songLanguage: SongLanguage;
  previousSectionId: string | null;
  nextSectionId: string | null;
}

/**
 * One section of the lyric sheet (plan §3.3, S07): header with colour dot,
 * editable name, type, „16 Takte · 0:21–1:03“ and a menu (lines per bar,
 * loop, play), then the section's editor and the free/overflow hint. No
 * cards – a thin rule separates sections on one continuous sheet.
 */
export const SectionBlock = memo(function SectionBlock({
  section,
  grid,
  songLanguage,
  previousSectionId,
  nextSectionId,
}: SectionBlockProps) {
  const { t, i18n } = useTranslation();
  const backend = useOptionalBackend();
  const highlighted = useProjectStore((s) => s.highlightedSectionId === section.id);
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState(section.name);
  const inputRef = useRef<HTMLInputElement>(null);
  const nameButtonRef = useRef<HTMLButtonElement>(null);
  const renameActive = useRef(false);

  useEffect(() => {
    if (renaming) inputRef.current?.select();
  }, [renaming]);

  const start = grid ? barStartSec(grid, section.startBar) : null;
  const end = grid ? barStartSec(grid, section.startBar + section.barCount) : null;
  const timeLabel =
    start !== null && end !== null
      ? `${formatTime(start, i18n.language)}–${formatTime(end, i18n.language)}`
      : null;
  useSectionTypesVersion();
  const kindLabel = sectionKindLabel(section.kind);
  const titleId = `${sectionAnchorId(section.id)}-title`;

  const startRename = () => {
    setDraft(section.name);
    renameActive.current = true;
    setRenaming(true);
  };
  const finishRename = (commit: boolean) => {
    if (!renameActive.current) return;
    renameActive.current = false;
    if (commit) renameSectionById(section.id, draft);
    setRenaming(false);
    requestAnimationFrame(() => nameButtonRef.current?.focus());
  };

  return (
    <article
      id={sectionAnchorId(section.id)}
      aria-labelledby={titleId}
      data-section-block={section.id}
      className={
        'scroll-mt-4 rounded-panel ' + (highlighted ? 'outline-2 outline-offset-4 outline-ink' : '')
      }
    >
      <header className="flex min-h-7 items-center gap-2 border-b border-line pb-1">
        <span
          aria-hidden
          className="size-2 shrink-0 rounded-full"
          style={{ background: sectionColor(section.kind) }}
        />
        {renaming ? (
          <input
            ref={inputRef}
            value={draft}
            aria-label={t('structureUi.renameSection')}
            placeholder={t('structureUi.renamePlaceholder')}
            className="h-6 min-w-0 flex-1 rounded-[4px] border border-line bg-raised px-1 text-body font-semibold text-fg-1 outline-2 -outline-offset-2 outline-ink"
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
        ) : (
          <h2 id={titleId} className="min-w-0 text-body font-semibold">
            <button
              ref={nameButtonRef}
              type="button"
              title={t('structureUi.renameSection')}
              aria-label={`${section.name} – ${t('structureUi.renameSection')}`}
              onClick={startRename}
              className="lwh-press max-w-full truncate rounded-[4px] px-1 text-left hover:bg-fill-hover focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-ink"
            >
              {section.name}
            </button>
          </h2>
        )}
        {/* The type is only repeated when the name does not already say it. */}
        {!renaming && !section.name.startsWith(kindLabel) && (
          <span className="shrink-0 text-footnote text-fg-3">{kindLabel}</span>
        )}
        <span className="tabular ml-auto flex shrink-0 gap-1 font-mono text-footnote whitespace-nowrap text-fg-2">
          <span>{t('units.bars', { count: section.barCount })}</span>
          {timeLabel && (
            <>
              <span aria-hidden>·</span>
              <span>{timeLabel}</span>
            </>
          )}
        </span>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <IconButton
              size="sm"
              label={t('shell.editor.sectionMenu', { name: section.name })}
              icon={<MoreHorizontal />}
            />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuLabel>{t('shell.editor.barsPerLine')}</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={String(section.barsPerLine)}
              onValueChange={(value) => {
                setSectionBarsPerLine(section.id, Number(value) as Section['barsPerLine']);
              }}
            >
              {BARS_PER_LINE.map((option) => (
                <DropdownMenuRadioItem key={option.value} value={String(option.value)}>
                  {t(option.key)}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              disabled={!backend || !grid}
              onSelect={() => {
                if (backend) void loopSectionById(backend, section.id);
              }}
            >
              {t('structureUi.loopSection')}
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={!backend || start === null}
              onSelect={() => {
                if (backend && start !== null) void playFrom(backend, start);
              }}
            >
              {t('structureUi.playFromHere')}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              disabled={section.timing.length === 0}
              onSelect={() => {
                clearSectionTiming(section.id);
              }}
            >
              {t('timing.clearSection')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </header>
      <div className="pt-1">
        <SectionEditor
          section={section}
          songLanguage={songLanguage}
          previousSectionId={previousSectionId}
          nextSectionId={nextSectionId}
          label={t('shell.editor.sectionText', { name: section.name })}
        />
      </div>
      <CoverageHint section={section} />
    </article>
  );
});
