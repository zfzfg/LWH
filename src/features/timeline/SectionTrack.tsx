import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { useSectionTypesVersion } from '@/lib/structure/section-types';
import { useTranslation } from 'react-i18next';
import { formatTime } from '@/lib/format/time';
import { barStartSec, type Project, type Section } from '@/lib/project/types';
import { sectionAtBar } from '@/lib/structure/section-ops';
import { barIndexAtSec, snapToBar, snapToBeat } from '@/lib/grid/grid-math';
import { sectionColor, sectionFill } from '@/features/shell/section-colors';
import { useProjectStore } from '@/store/projectStore';
import { moveSectionBoundary, renameSectionById } from '@/store/structure-actions';
import { revealSection } from '@/features/structure/StructureSidebar';
import { timeToX, xToTime, type TimelineViewport } from './viewport';

interface SectionTrackProps {
  project: Project;
  viewport: TimelineViewport;
  width: number;
  durationSec: number;
  /** Right-click on a block: Timeline shows the section context menu. */
  onContextSection: (sectionId: string, sec: number) => void;
}

interface BoundaryDrag {
  index: number;
  bar: number;
  displaySec: number;
  x: number;
}

/**
 * Below this block width the name truncates to a single letter plus ellipsis
 * (seen at 200 % UI scale), which reads as a rendering error. The coloured
 * block itself — with its aria-label and title — still identifies the section.
 */
const MIN_LABEL_WIDTH = 40;

/**
 * Interactive section track over the waveform (plan S06): blocks with labels,
 * draggable boundaries snapped to bars (Alt shows the beat-snapped time;
 * sections reference bars per D09/D10 so the committed boundary is the
 * nearest bar), double-click to rename, click to select + reveal in the
 * lyric sheet. The tooltip reads „Takt 17 · 0:41,5“ while dragging.
 */
export function SectionTrack({
  project,
  viewport,
  width,
  durationSec,
  onContextSection,
}: SectionTrackProps) {
  const { t, i18n } = useTranslation();
  useSectionTypesVersion();
  const grid = project.grid;
  const selectedSectionId = useProjectStore((s) => s.selectedSectionId);
  const highlightedSectionId = useProjectStore((s) => s.highlightedSectionId);
  const renameRequest = useProjectStore((s) => s.renameRequest);
  const [drag, setDrag] = useState<BoundaryDrag | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const trackRef = useRef<HTMLDivElement>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);
  const [handledNonce, setHandledNonce] = useState(0);

  // Menu/context rename requests open the inline editor here (S06).
  // Adjusting state during render is the React-docs pattern for deriving
  // state from a changed prop/store value without an effect.
  if (renameRequest && renameRequest.nonce !== handledNonce) {
    setHandledNonce(renameRequest.nonce);
    const section = project.sections.find((s) => s.id === renameRequest.sectionId);
    if (section) {
      setRenamingId(section.id);
      setDraftName(section.name);
    }
  }

  useEffect(() => {
    if (renamingId) renameInputRef.current?.focus();
  }, [renamingId]);

  if (!grid || project.sections.length === 0) return null;

  const boundaryX = (bar: number) => timeToX(barStartSec(grid, bar), viewport, width);

  const clientXToSec = (clientX: number): number => {
    const el = trackRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    return xToTime(clientX - rect.left, viewport, width, durationSec);
  };

  const barForSec = (sec: number, index: number): number => {
    const left = project.sections[index];
    const right = project.sections[index + 1];
    if (!left || !right) return 0;
    const raw = barIndexAtSec(grid, snapToBar(grid, sec));
    return Math.max(left.startBar + 1, Math.min(right.startBar + right.barCount - 1, raw));
  };

  const onHandlePointerDown = (index: number, event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const right = project.sections[index + 1];
    if (!right) return;
    const sec = clientXToSec(event.clientX);
    setDrag({
      index,
      bar: right.startBar,
      displaySec: event.altKey ? snapToBeat(grid, sec) : barStartSec(grid, right.startBar),
      x: boundaryX(right.startBar),
    });
  };

  const onHandlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag) return;
    event.stopPropagation();
    const sec = clientXToSec(event.clientX);
    const bar = barForSec(sec, drag.index);
    const displaySec = event.altKey ? snapToBeat(grid, sec) : barStartSec(grid, bar);
    setDrag({ index: drag.index, bar, displaySec, x: boundaryX(bar) });
  };

  const onHandlePointerUp = () => {
    if (!drag) return;
    const current = drag;
    setDrag(null);
    const right = project.sections[current.index + 1];
    if (right && current.bar !== right.startBar) {
      moveSectionBoundary(current.index, current.bar);
    }
  };

  const startRename = (section: Section) => {
    setRenamingId(section.id);
    setDraftName(section.name);
    useProjectStore.getState().setSelectedSection(section.id);
  };

  const commitRename = () => {
    if (renamingId) renameSectionById(renamingId, draftName);
    setRenamingId(null);
  };

  return (
    <div
      ref={trackRef}
      data-testid="section-track"
      className="relative h-6 shrink-0 overflow-hidden border-b border-line"
      onContextMenu={(event) => {
        const sec = clientXToSec(event.clientX);
        const bar = barIndexAtSec(grid, sec);
        const section = sectionAtBar(project.sections, Math.max(0, bar));
        if (section) onContextSection(section.id, sec);
      }}
    >
      {project.sections.map((section, index) => {
        const startX = drag?.index === index - 1 ? drag.x : boundaryX(section.startBar);
        const endX =
          drag?.index === index ? drag.x : boundaryX(section.startBar + section.barCount);
        if (endX <= 0 || startX >= width) return null;
        const left = Math.max(0, startX);
        const blockWidth = Math.max(0, Math.min(width, endX) - left);
        if (blockWidth <= 0) return null;
        const selected = section.id === selectedSectionId;
        const highlighted = section.id === highlightedSectionId;
        return (
          <div
            key={section.id}
            data-section-id={section.id}
            role="button"
            tabIndex={-1}
            aria-current={selected || undefined}
            aria-label={t('structureUi.sectionMenu', { name: section.name })}
            title={section.name}
            className="absolute inset-y-0 flex items-center overflow-hidden border-t-[3px] border-r border-r-line px-1.5 text-caption whitespace-nowrap text-fg-1"
            style={{
              left,
              width: blockWidth,
              background: sectionFill(section.kind),
              borderTopColor: sectionColor(section.kind),
              boxShadow: highlighted
                ? 'inset 0 0 0 2px var(--lwh-ink)'
                : selected
                  ? 'inset 0 -2px 0 var(--lwh-ink)'
                  : undefined,
              fontWeight: selected ? 600 : undefined,
            }}
            onClick={() => {
              useProjectStore.getState().setSelectedSection(section.id);
              revealSection(section.id);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                useProjectStore.getState().setSelectedSection(section.id);
                revealSection(section.id);
              }
            }}
            onDoubleClick={() => {
              startRename(section);
            }}
          >
            {renamingId === section.id ? (
              <input
                ref={renameInputRef}
                value={draftName}
                aria-label={t('structureUi.renameSection')}
                placeholder={t('structureUi.renamePlaceholder')}
                className="min-w-0 flex-1 rounded-[4px] border border-line bg-surface px-1 text-caption text-fg-1 outline-2 -outline-offset-2 outline-ink"
                onChange={(event) => {
                  setDraftName(event.target.value);
                }}
                onClick={(event) => {
                  event.stopPropagation();
                }}
                onDoubleClick={(event) => {
                  event.stopPropagation();
                }}
                onPointerDown={(event) => {
                  event.stopPropagation();
                }}
                onKeyDown={(event) => {
                  event.stopPropagation();
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    commitRename();
                  } else if (event.key === 'Escape') {
                    event.preventDefault();
                    setRenamingId(null);
                  }
                }}
                onBlur={commitRename}
              />
            ) : blockWidth >= MIN_LABEL_WIDTH ? (
              <span className="min-w-0 truncate">{section.name}</span>
            ) : null}
          </div>
        );
      })}

      {/* Boundary handles (between neighbouring sections) */}
      {project.sections.slice(0, -1).map((section, index) => {
        const x = drag?.index === index ? drag.x : boundaryX(section.startBar + section.barCount);
        if (x < -6 || x > width + 6) return null;
        return (
          <div
            key={`handle-${section.id}`}
            role="slider"
            tabIndex={0}
            data-testid={`section-boundary-${String(index)}`}
            aria-label={t('structureUi.sectionMenu', { name: section.name })}
            aria-valuemin={section.startBar + 1}
            aria-valuemax={section.startBar + section.barCount}
            aria-valuenow={drag?.index === index ? drag.bar : section.startBar + section.barCount}
            aria-valuetext={t('structureUi.boundaryTooltip', {
              bar: (drag?.index === index ? drag.bar : section.startBar + section.barCount) + 1,
              time: formatTime(
                drag?.index === index
                  ? drag.displaySec
                  : barStartSec(grid, section.startBar + section.barCount),
                i18n.language,
              ),
            })}
            style={{ left: x }}
            className="absolute inset-y-0 z-10 -ml-1.5 w-3 cursor-ew-resize touch-none focus-visible:outline-2 focus-visible:-outline-offset-1 focus-visible:outline-ink"
            onPointerDown={(event) => {
              onHandlePointerDown(index, event);
            }}
            onPointerMove={onHandlePointerMove}
            onPointerUp={onHandlePointerUp}
            onPointerCancel={onHandlePointerUp}
            onKeyDown={(event) => {
              const right = project.sections[index + 1];
              if (!right) return;
              const current = right.startBar;
              if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                event.preventDefault();
                event.stopPropagation();
                moveSectionBoundary(index, current + (event.key === 'ArrowRight' ? 1 : -1));
              }
            }}
          >
            <span
              aria-hidden
              className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-ink opacity-0 hover:opacity-70"
              style={{ opacity: drag?.index === index ? 0.9 : undefined }}
            />
          </div>
        );
      })}

      {drag && (
        <div
          aria-hidden
          className="pointer-events-none absolute top-0 z-20 -translate-x-1/2 rounded-control border border-line bg-overlay px-1.5 py-0.5 font-mono text-caption whitespace-nowrap text-fg-1 shadow-overlay"
          style={{ left: Math.max(44, Math.min(width - 44, drag.x)) }}
        >
          {t('structureUi.boundaryTooltip', {
            bar: drag.bar + 1,
            time: formatTime(drag.displaySec, i18n.language),
          })}
        </div>
      )}
    </div>
  );
}
