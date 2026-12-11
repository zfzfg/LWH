import { history } from '@codemirror/commands';
import {
  Annotation,
  Compartment,
  EditorSelection,
  EditorState,
  Transaction,
} from '@codemirror/state';
import { EditorView, keymap, placeholder, type KeyBinding } from '@codemirror/view';
import { memo, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useOptionalBackend } from '@/lib/backend';
import type { SectionRhymeAnalysis } from '@/lib/backend/types';
import { lineStartSec } from '@/lib/editor/line-timing';
import { lineSyllables } from '@/lib/phonetics/heuristic-syllables';
import { syllableServiceFor } from '@/lib/phonetics/syllable-service';
import { usePlatform } from '@/lib/platform';
import { RhymeColorAssignment } from '@/lib/rhyme/color-assignment';
import { computeLineFlows, type FlowTarget, type LineFlow } from '@/lib/rhyme/flow';
import { rhymeServiceFor } from '@/lib/rhyme/rhyme-service';
import { wordAtOffset } from '@/lib/rhyme/word-at';
import type { Section, SongLanguage } from '@/lib/project/types';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '@/components/ui/DropdownMenu';
import { playFrom, seekAudio } from '@/store/audioStore';
import { useEditorUiStore } from '@/store/editorUiStore';
import { useProjectStore } from '@/store/projectStore';
import { useRhymeStore } from '@/store/rhymeStore';
import { useSetting } from '@/store/settingsStore';
import { nudgeLineTiming, removeLineOverride } from '@/store/timing-actions';
import { formatAccelerator, parseAccelerator } from '@/lib/shortcuts/accelerator';
import { useCommand } from '@/lib/shortcuts/command-bus';
import { keyLabels } from '@/lib/shortcuts/format';
import { mapTimingThroughChanges } from './cm/timing-follow';
import { editorKeymap } from './cm/editor-keymap';
import { focusSectionEditor, registerEditor } from './cm/editor-registry';
import {
  describeCursorLine,
  sectionExtensions,
  setLineContext,
  type LineGutterInfo,
  type RhymeMarkDisplay,
} from './cm/section-extensions';
import { noteTyping } from './typing-state';
import { WordPopover, type WordAnchor } from './WordPopover';

/** Marks transactions that mirror store changes into the editor (no echo, no history). */
const fromStore = Annotation.define<boolean>();

/** Stable marker colours per section (S11); survives editor recreation. */
const rhymeColors = new RhymeColorAssignment();

interface WordPopState extends WordAnchor {
  from: number;
  to: number;
  line: number;
  start: number;
  end: number;
  /** Opened by a hover pause (pointer) or by F2 (keyboard, takes focus). */
  via: 'hover' | 'keyboard';
}

/** Pause before the caret line is announced to screen readers (B19). */
export const LINE_ANNOUNCE_DELAY_MS = 350;

/** Grace period before a hover popover closes, so the pointer can reach it. */
export const WORD_POP_CLOSE_DELAY_MS = 220;

/**
 * What a pointer move over the editor means for an open hover popover
 * (S13b): staying on its word keeps it, any other spot closes it after the
 * grace period – entering the popover cancels that, so its buttons are
 * reachable, while a quick move to another line no longer leaves a stale
 * popover until the pointer leaves the editor.
 */
export function wordPopHoverAction(
  pop: Pick<WordPopState, 'from' | 'via'> | null,
  hoveredFrom: number | null,
  pinned: boolean,
): 'none' | 'keep' | 'scheduleClose' {
  if (pop?.via !== 'hover' || pinned) return 'none';
  return hoveredFrom === pop.from ? 'keep' : 'scheduleClose';
}

/** Minimal change that turns `from` into `to` (keeps the cursor where text is unchanged). */
export function minimalChange(
  from: string,
  to: string,
): { from: number; to: number; insert: string } {
  let start = 0;
  const max = Math.min(from.length, to.length);
  while (start < max && from.charCodeAt(start) === to.charCodeAt(start)) start++;
  let endFrom = from.length;
  let endTo = to.length;
  while (
    endFrom > start &&
    endTo > start &&
    from.charCodeAt(endFrom - 1) === to.charCodeAt(endTo - 1)
  ) {
    endFrom--;
    endTo--;
  }
  return { from: start, to: endFrom, insert: to.slice(start, endTo) };
}

/**
 * Swaps the 0-based `lineIndex` with its neighbour above (`direction` -1)
 * or below (1) in a single dispatch (one undo step). Selection positions on
 * either line follow their text, keeping their column; positions elsewhere
 * are untouched because the swap preserves the total length. Returns false
 * without dispatching on the first/last line. Single-line scope: with a
 * multi-line selection only the head line moves (positions on the neighbour
 * line follow that line's text down/up).
 */
export function moveLineBy(view: EditorView, lineIndex: number, direction: -1 | 1): boolean {
  const { state } = view;
  const doc = state.doc;
  const targetIndex = lineIndex + direction;
  if (lineIndex < 0 || lineIndex >= doc.lines || targetIndex < 0 || targetIndex >= doc.lines) {
    return false;
  }
  const upper = doc.line(Math.min(lineIndex, targetIndex) + 1);
  const lower = doc.line(Math.max(lineIndex, targetIndex) + 1);
  const swapPos = (pos: number): number => {
    if (pos >= upper.from && pos <= upper.to) {
      // Upper text moves below the lower text.
      return upper.from + lower.length + 1 + (pos - upper.from);
    }
    if (pos > upper.to && pos <= lower.to) {
      // Lower text moves to the top of the swapped range.
      return upper.from + (pos - lower.from);
    }
    return pos;
  };
  const selection = EditorSelection.create(
    state.selection.ranges.map((range) =>
      EditorSelection.range(swapPos(range.anchor), swapPos(range.head)),
    ),
    state.selection.mainIndex,
  );
  view.dispatch({
    changes: {
      from: upper.from,
      to: lower.to,
      insert: `${lower.text}${state.lineBreak}${upper.text}`,
    },
    selection,
    scrollIntoView: true,
  });
  return true;
}

/**
 * Inserts a copy of the 0-based `lineIndex` directly below it in a single
 * dispatch. The selection maps through the insert with assoc -1, so the
 * caret stays on the original line (VS Code behaviour) while later ranges
 * shift down. Returns false for an out-of-range line.
 */
export function duplicateLineAt(view: EditorView, lineIndex: number): boolean {
  const { state } = view;
  if (lineIndex < 0 || lineIndex >= state.doc.lines) return false;
  const line = state.doc.line(lineIndex + 1);
  const changes = state.changes({
    from: line.to,
    insert: `${state.lineBreak}${line.text}`,
  });
  view.dispatch({
    changes,
    selection: state.selection.map(changes, -1),
    scrollIntoView: true,
  });
  return true;
}

/** True when the cursor is on the first/last visual row of the editor. */
function onEdgeRow(view: EditorView, edge: 'first' | 'last'): boolean {
  const { main } = view.state.selection;
  if (!main.empty) return false;
  const doc = view.state.doc;
  const line = doc.lineAt(main.head);
  if (edge === 'first' ? line.number !== 1 : line.number !== doc.lines) return false;
  const here = view.coordsAtPos(main.head);
  const target = view.coordsAtPos(edge === 'first' ? 0 : doc.length);
  // Without layout (tests) a line check is all we have.
  if (!here || !target) return true;
  return Math.abs(here.top - target.top) < 2;
}

interface SectionEditorProps {
  section: Section;
  songLanguage: SongLanguage;
  previousSectionId: string | null;
  nextSectionId: string | null;
  /** Accessible name of the text area, e.g. „Text von Strophe 1“. */
  label: string;
}

/**
 * One CodeMirror 6 instance per section (plan D12, S07). The store is the
 * source of truth; typing writes through immediately (`setSectionLyrics`),
 * store changes (undo of structure edits, replace-all, orphans) flow back as
 * minimal, non-history transactions. Gutter, syllables and the playing line
 * are pushed in as {@link setLineContext} effects – no React render per key.
 */
export const SectionEditor = memo(function SectionEditor({
  section,
  songLanguage,
  previousSectionId,
  nextSectionId,
  label,
}: SectionEditorProps) {
  const { t, i18n } = useTranslation();
  const backend = useOptionalBackend();
  const countAdlibs = useSetting('countAdlibs');
  const rhymeMode = useSetting('rhymeMode');
  const flowWarnPerSecond = useSetting('flowWarnPerSecond');
  const flowTarget: FlowTarget = useEditorUiStore((s) => s.flowTarget);
  const platform = usePlatform();
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const compartments = useRef({ attributes: new Compartment(), placeholder: new Compartment() });
  // Latest props for long-lived editor callbacks.
  const latest = useRef({ section, songLanguage, previousSectionId, nextSectionId, backend });
  // Latest rhyme analysis + its text and colour assignment (S11).
  const rhymeRef = useRef<{
    text: string;
    analysis: SectionRhymeAnalysis;
    colors: Map<number, number>;
  } | null>(null);
  const knownGroupKeys = useRef<Set<string>>(new Set());
  const hoveredGroupRef = useRef<number | null>(null);
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Timing menu of a line (gutter right-click or Shift+F10, S08).
  const [lineMenu, setLineMenu] = useState<{ line: number; x: number; y: number } | null>(null);
  const [wordPop, setWordPop] = useState<WordPopState | null>(null);
  const wordPopRef = useRef<WordPopState | null>(null);
  const wordPopPinned = useRef(false);
  const wordPopCloseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    wordPopRef.current = wordPop;
    if (!wordPop) wordPopPinned.current = false;
  }, [wordPop]);
  const cancelWordPopClose = () => {
    if (wordPopCloseTimer.current) {
      clearTimeout(wordPopCloseTimer.current);
      wordPopCloseTimer.current = null;
    }
  };
  const scheduleWordPopClose = () => {
    if (wordPopCloseTimer.current || wordPopPinned.current) return;
    wordPopCloseTimer.current = setTimeout(() => {
      wordPopCloseTimer.current = null;
      if (!wordPopPinned.current) setWordPop(null);
    }, WORD_POP_CLOSE_DELAY_MS);
  };
  useEffect(() => cancelWordPopClose, []);

  // Screen readers (B19): announce bar, rhyme, syllables and flow of the
  // caret line when it changes – after a short pause, never per keystroke.
  const liveRef = useRef<HTMLSpanElement | null>(null);
  const announcedLine = useRef<number | null>(null);
  const announceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scheduleLineAnnouncement = (view: EditorView) => {
    if (announceTimer.current) clearTimeout(announceTimer.current);
    announceTimer.current = setTimeout(() => {
      announceTimer.current = null;
      if (!view.hasFocus || !liveRef.current) return;
      liveRef.current.textContent = describeCursorLine(view.state);
    }, LINE_ANNOUNCE_DELAY_MS);
  };
  useEffect(
    () => () => {
      if (announceTimer.current) clearTimeout(announceTimer.current);
    },
    [],
  );
  useEffect(() => {
    latest.current = { section, songLanguage, previousSectionId, nextSectionId, backend };
  });

  const sectionId = section.id;
  const grid = useProjectStore((s) => s.project?.grid ?? null);
  const isSelected = useProjectStore((s) => s.selectedSectionId === section.id);

  /** Recomputes right-gutter info (schema, syllables, flow) and pushes it in. */
  const pushLineInfo = (view: EditorView) => {
    const { section: current, backend: b } = latest.current;
    const lines = current.lyrics.split('\n');
    const service = b ? syllableServiceFor(b) : null;
    const syllablesByLine = lines.map((text) => {
      const phonetics = service?.peek(songLanguage, text);
      return phonetics ? lineSyllables(phonetics, countAdlibs) : undefined;
    });
    const gridNow = useProjectStore.getState().project?.grid ?? null;
    const flows: Map<number, LineFlow> = gridNow
      ? computeLineFlows({
          syllablesByLine,
          grid: gridNow,
          section: current,
          warnPerSecond: flowWarnPerSecond,
        })
      : new Map<number, LineFlow>();
    const analysis = rhymeRef.current?.text === current.lyrics ? rhymeRef.current.analysis : null;
    const colors = rhymeRef.current?.colors ?? new Map<number, number>();
    const infoByLine = new Map<number, LineGutterInfo>();
    const fmt = (value: number) =>
      new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1 }).format(value);
    lines.forEach((_text, lineIndex) => {
      const syllables = syllablesByLine[lineIndex];
      if (syllables === undefined) return;
      const flow = flows.get(lineIndex);
      const lineAnalysis = analysis?.lines.find((l) => l.line === lineIndex);
      const schema = lineAnalysis?.schema ?? null;
      const groupColors = lineAnalysis?.group ?? null;
      const titleParts = [t('shell.editor.syllables', { count: syllables })];
      if (flow && gridNow) {
        titleParts.push(
          t('shell.editor.flow.title', {
            perBeat: fmt(flow.perBeat),
            perSecond: fmt(flow.perSecond),
            bpm: fmt(gridNow.bpm),
          }),
        );
        if (flow.deltaPerBeat !== null && Math.abs(flow.deltaPerBeat) >= 0.05) {
          titleParts.push(
            t('shell.editor.flow.delta', {
              delta: `${flow.deltaPerBeat > 0 ? '+' : ''}${fmt(flow.deltaPerBeat)}`,
            }),
          );
        }
        if (flow.level !== 'ok') {
          titleParts.push(t(`shell.editor.flow.level.${flow.level}`));
        } else {
          titleParts.push(
            t('shell.editor.flow.targetHit', {
              target: t(`shell.editor.flow.targets.${flowTarget}`),
            }),
          );
        }
      }
      const stressPattern =
        rhymeMode === 'vowels' && lineAnalysis
          ? lineAnalysis.stressPattern.length > 14
            ? `${lineAnalysis.stressPattern.slice(0, 14)}…`
            : lineAnalysis.stressPattern
          : null;
      infoByLine.set(lineIndex, {
        syllables,
        schema,
        schemaColorIndex: schema && groupColors !== null ? (colors.get(groupColors) ?? null) : null,
        flowFill: rhymeMode === 'vowels' ? null : (flow?.fill ?? null),
        flowLevel: flow?.level ?? null,
        stressPattern,
        title: titleParts.join(' · '),
      } satisfies LineGutterInfo);
    });
    view.dispatch({ effects: setLineContext.of({ lineInfo: infoByLine }) });
  };

  /** Pushes marks of a fresh analysis into the editor (S11). */
  const pushRhymeMarks = (
    view: EditorView,
    analysis: SectionRhymeAnalysis,
    analysisText: string,
  ) => {
    const colors = rhymeColors.assign(sectionId, analysis.groups);
    const known = knownGroupKeys.current;
    const groupKey = new Map(analysis.groups.map((g) => [g.id, g.key]));
    const marks: RhymeMarkDisplay[] = analysis.spans.map((span) => ({
      line: span.line,
      start: span.start,
      end: span.end,
      group: span.group,
      colorIndex: colors.get(span.group) ?? 0,
      role: span.role,
      isNew: !known.has(groupKey.get(span.group) ?? ''),
    }));
    for (const group of analysis.groups) known.add(group.key);
    rhymeRef.current = { text: analysisText, analysis, colors };
    view.dispatch({
      effects: setLineContext.of({
        rhymeMarks: marks,
        vowelMarks: analysis.vowels,
        rhymeMode,
      }),
    });
    pushLineInfo(view);
  };

  /** Opens the word popover for the word at `offset` (hover pause or F2). */
  const openWordPopAt = (
    view: EditorView,
    offset: number,
    via: WordPopState['via'] = 'hover',
  ): boolean => {
    if (wordPopPinned.current) return false;
    cancelWordPopClose();
    const word = wordAtOffset(view.state.doc.toString(), offset);
    if (!word) {
      setWordPop(null);
      return false;
    }
    const coords = view.coordsAtPos(word.from);
    setWordPop({
      via,
      word: word.word,
      line: word.line,
      start: word.start,
      end: word.end,
      from: word.from,
      to: word.to,
      x: coords?.left ?? 0,
      y: coords?.bottom ?? 0,
    });
    return true;
  };

  const clearHover = (view: EditorView | null) => {
    if (hoverTimer.current) {
      clearTimeout(hoverTimer.current);
      hoverTimer.current = null;
    }
    if (hoveredGroupRef.current !== null) {
      hoveredGroupRef.current = null;
      view?.dispatch({ effects: setLineContext.of({ hoveredGroup: null }) });
    }
  };

  // F2 / menu: word details of the word at the cursor (S11).
  useCommand(
    'edit.wordInfo',
    () => {
      const view = viewRef.current;
      if (!view) return;
      openWordPopAt(view, view.state.selection.main.head, 'keyboard');
    },
    { enabled: isSelected },
  );

  // Create the editor once per section.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const goToNeighbour = (direction: 'previous' | 'next', view: EditorView): boolean => {
      const { previousSectionId: prev, nextSectionId: next } = latest.current;
      const target = direction === 'previous' ? prev : next;
      if (!target || !onEdgeRow(view, direction === 'previous' ? 'first' : 'last')) return false;
      const head = view.state.selection.main.head;
      const column = head - view.state.doc.lineAt(head).from;
      return focusSectionEditor(target, direction === 'previous' ? 'end' : 'start', column);
    };
    const bindings: KeyBinding[] = [
      {
        key: 'Escape',
        run: (view) => {
          view.contentDOM.blur();
          return true;
        },
      },
      { key: 'ArrowDown', run: (view) => goToNeighbour('next', view) },
      { key: 'ArrowUp', run: (view) => goToNeighbour('previous', view) },
      {
        // Move/duplicate the cursor line. These run before the CM defaults
        // (Alt+Arrow there is moveLineUp/Down with block semantics, and
        // Mod-D is unbound); Ctrl/Meta+Alt+Arrow stays with the app's
        // section jump because key matching is modifier-exact.
        key: 'Alt-ArrowUp',
        run: (view) =>
          moveLineBy(view, view.state.doc.lineAt(view.state.selection.main.head).number - 1, -1),
      },
      {
        key: 'Alt-ArrowDown',
        run: (view) =>
          moveLineBy(view, view.state.doc.lineAt(view.state.selection.main.head).number - 1, 1),
      },
      {
        key: 'Mod-d',
        run: (view) =>
          duplicateLineAt(view, view.state.doc.lineAt(view.state.selection.main.head).number - 1),
      },
      {
        // Keyboard path to the gutter's timing menu (§3.8: every context action
        // is also reachable without a pointer).
        key: 'Shift-F10',
        run: (view) => {
          const head = view.state.selection.main.head;
          const coords = view.coordsAtPos(head);
          setLineMenu({
            line: view.state.doc.lineAt(head).number - 1,
            x: coords?.left ?? 0,
            y: coords?.bottom ?? 0,
          });
          return true;
        },
      },
    ];
    const { attributes, placeholder: placeholderCompartment } = compartments.current;
    const view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: latest.current.section.lyrics,
        extensions: [
          history(),
          keymap.of(editorKeymap(platform, bindings)),
          placeholderCompartment.of([]),
          attributes.of([]),
          sectionExtensions(),
          EditorView.updateListener.of((update) => {
            if (!update.docChanged) return;
            if (update.transactions.some((tr) => tr.annotation(fromStore))) return;
            noteTyping();
            const id = latest.current.section.id;
            // Overrides follow their lines (S08); read the store, props may lag.
            const timing =
              useProjectStore.getState().project?.sections.find((s) => s.id === id)?.timing ?? [];
            const mapped = mapTimingThroughChanges(
              timing,
              update.startState.doc,
              update.changes,
              update.state.doc,
            );
            useProjectStore
              .getState()
              .setSectionLyrics(
                id,
                update.state.doc.toString(),
                mapped === timing ? undefined : [...mapped],
              );
          }),
          EditorView.updateListener.of((update) => {
            if (update.focusChanged && !update.view.hasFocus) {
              announcedLine.current = null;
              return;
            }
            if (!update.view.hasFocus) return;
            const line = update.state.doc.lineAt(update.state.selection.main.head).number;
            if (line !== announcedLine.current) {
              announcedLine.current = line;
              scheduleLineAnnouncement(update.view);
            }
          }),
          EditorView.updateListener.of((update) => {
            // Cursor word for the rhyme tab + popover (S11): only while this
            // editor has focus; the store dedupes unchanged words.
            if (!update.selectionSet && !update.docChanged) return;
            if (!update.view.hasFocus) return;
            const word = wordAtOffset(
              update.view.state.doc.toString(),
              update.view.state.selection.main.head,
            );
            useRhymeStore.getState().setCursorWord(word ? { ...word, sectionId } : null);
          }),
          EditorView.domEventHandlers({
            focus: () => {
              useProjectStore.getState().setSelectedSection(latest.current.section.id);
              return false;
            },
            mousemove: (event, view) => {
              // Hover: highlight the whole rhyme group immediately, open the
              // word popover after a short pause (S11).
              const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
              if (pos === null) return false;
              const word = wordAtOffset(view.state.doc.toString(), pos);
              const rhymeState = rhymeRef.current;
              const analysis =
                rhymeState?.text === view.state.doc.toString() ? rhymeState.analysis : null;
              const span = word
                ? analysis?.spans.find(
                    (s) => s.line === word.line && word.start >= s.start && word.start < s.end,
                  )
                : undefined;
              const group = span?.group ?? null;
              const popAction = wordPopHoverAction(
                wordPopRef.current,
                word?.from ?? null,
                wordPopPinned.current,
              );
              if (popAction === 'keep') cancelWordPopClose();
              else if (popAction === 'scheduleClose') scheduleWordPopClose();
              if (group !== hoveredGroupRef.current) {
                hoveredGroupRef.current = group;
                view.dispatch({ effects: setLineContext.of({ hoveredGroup: group }) });
              }
              if (hoverTimer.current) clearTimeout(hoverTimer.current);
              hoverTimer.current = setTimeout(() => {
                hoverTimer.current = null;
                openWordPopAt(view, pos);
              }, 450);
              return false;
            },
            mouseleave: (_event, view) => {
              clearHover(view);
              // Leave time to move onto the popover (its buttons, S13b).
              if (wordPopRef.current?.via === 'hover') scheduleWordPopClose();
              return false;
            },
          }),
        ],
      }),
    });
    viewRef.current = view;
    const unregister = registerEditor(sectionId, view);
    return () => {
      unregister();
      view.destroy();
      viewRef.current = null;
    };
    // The platform cannot change while an editor lives; props flow in via effects.
    // Popover/announce helpers only touch refs and state setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sectionId, platform]);

  // Placeholder, spell-check language and accessible name.
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const { attributes, placeholder: placeholderCompartment } = compartments.current;
    view.dispatch({
      effects: [
        placeholderCompartment.reconfigure(placeholder(t('shell.editor.placeholder'))),
        attributes.reconfigure(
          EditorView.contentAttributes.of({
            spellcheck: 'true',
            lang: songLanguage,
            autocorrect: 'off',
            autocapitalize: 'off',
            'aria-label': label,
            'aria-multiline': 'true',
          }),
        ),
      ],
    });
  }, [t, i18n.language, songLanguage, label]);

  // Store → editor (structure undo, replace-all, orphans moved in).
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current === section.lyrics) return;
    view.dispatch({
      changes: minimalChange(current, section.lyrics),
      annotations: [fromStore.of(true), Transaction.addToHistory.of(false)],
    });
  }, [section.lyrics]);

  // Bar layout, labels and seek callback.
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: setLineContext.of({
        startBar: section.startBar,
        barCount: section.barCount,
        barsPerLine: section.barsPerLine,
        labels: {
          rest: t('shell.editor.restBar'),
          bar: (bar) => t('shell.editor.barNumber', { bar }),
          overflow: (count) => t('shell.editor.overflowBars', { count, value: count }),
          syllables: (count) => t('shell.editor.syllables', { count }),
          override: t('timing.overrideMark'),
          schema: (letter) => t('shell.editor.rhymeSchema', { letter }),
        },
        onLineMenu: (line, x, y) => {
          setLineMenu({ line, x, y });
        },
        onSeekLine: (line) => {
          const { backend: b, section: s } = latest.current;
          const grid = useProjectStore.getState().project?.grid;
          if (!b || !grid) return;
          void seekAudio(b, lineStartSec(grid, s, line));
        },
      }),
    });
  }, [section.startBar, section.barCount, section.barsPerLine, t]);

  // Override marks in the gutter.
  useEffect(() => {
    viewRef.current?.dispatch({
      effects: setLineContext.of({ overrideLines: new Set(section.timing.map((x) => x.line)) }),
    });
  }, [section.timing]);

  // Syllable counts: request missing lines after each change, refresh on results.
  useEffect(() => {
    const view = viewRef.current;
    if (!view || !backend) return;
    const service = syllableServiceFor(backend);
    const push = () => {
      // After an invalidation (user dictionary) the shown lines re-request.
      service.request(songLanguage, latest.current.section.lyrics.split('\n'));
      view.dispatch({
        effects: setLineContext.of({
          syllablesOf: (text) => {
            const phonetics = service.peek(songLanguage, text);
            return phonetics && lineSyllables(phonetics, countAdlibs);
          },
        }),
      });
      pushLineInfo(view);
    };
    push();
    const unsubscribe = service.subscribe(push);
    return unsubscribe;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- pushLineInfo reads refs/store by design
  }, [backend, songLanguage, countAdlibs]);

  useEffect(() => {
    if (!backend) return;
    syllableServiceFor(backend).request(songLanguage, section.lyrics.split('\n'));
  }, [backend, songLanguage, section.lyrics]);

  const lexiconNonce = useRhymeStore((s) => s.lexiconNonce);

  // Rhyme analysis after a typing pause (S11): debounced per section inside
  // the service; off mode skips the backend call but keeps the flow gutter.
  useEffect(() => {
    const view = viewRef.current;
    if (!view || !backend) return;
    if (rhymeMode === 'off') {
      rhymeRef.current = null;
      view.dispatch({
        effects: setLineContext.of({ rhymeMarks: [], vowelMarks: [], rhymeMode }),
      });
      pushLineInfo(view);
      return;
    }
    let cancelled = false;
    const text = section.lyrics;
    void rhymeServiceFor(backend)
      .analyzeSection(sectionId, songLanguage, text)
      .then((analysis) => {
        if (cancelled) return;
        // Only paint when the analyzed text is still the editor text.
        if (view.state.doc.toString() !== text) return;
        pushRhymeMarks(view, analysis, text);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- helpers read refs/store by design
  }, [backend, songLanguage, section.lyrics, rhymeMode, sectionId, lexiconNonce]);

  // Flow gutter reacts to grid/target/threshold changes even without typing.
  useEffect(() => {
    const view = viewRef.current;
    if (!view || !backend) return;
    pushLineInfo(view);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- helper reads refs/store by design
  }, [backend, grid, flowWarnPerSecond, countAdlibs, flowTarget, rhymeMode, section.lyrics]);

  const menuLine = lineMenu?.line ?? 0;
  const hasOverride = section.timing.some((x) => x.line === menuLine);
  const menuLineCount = section.lyrics.split('\n').length;
  const shortcutLabels = keyLabels();
  const moveUpShortcut = formatAccelerator(parseAccelerator('Alt+Up'), platform, shortcutLabels);
  const moveDownShortcut = formatAccelerator(
    parseAccelerator('Alt+Down'),
    platform,
    shortcutLabels,
  );
  const duplicateShortcut = formatAccelerator(
    parseAccelerator(platform === 'macos' ? 'Cmd+D' : 'Ctrl+D'),
    platform,
    shortcutLabels,
  );
  const closeMenu = (open: boolean) => {
    if (open) return;
    setLineMenu(null);
    // Back to the text, like a native context menu.
    viewRef.current?.focus();
  };

  const wordGroup = (() => {
    if (!wordPop) return null;
    const analysis = rhymeRef.current?.text === section.lyrics ? rhymeRef.current.analysis : null;
    const span = analysis?.spans.find(
      (s) => s.line === wordPop.line && wordPop.start >= s.start && wordPop.start < s.end,
    );
    if (!span) return null;
    const group = analysis?.groups.find((g) => g.id === span.group);
    return group ? { letter: group.letter ?? null, kind: group.kind, key: group.key } : null;
  })();

  return (
    <>
      <div ref={hostRef} className="lwh-section-editor" data-section-editor={sectionId} />
      <span ref={liveRef} role="status" aria-live="polite" className="sr-only" />
      {wordPop && (
        <WordPopover
          anchor={{ word: wordPop.word, x: wordPop.x, y: wordPop.y }}
          songLanguage={songLanguage}
          rhymeGroup={wordGroup}
          focusOnOpen={wordPop.via === 'keyboard'}
          onPanelPointerEnter={cancelWordPopClose}
          onPanelPointerLeave={() => {
            if (wordPopRef.current?.via === 'hover') scheduleWordPopClose();
          }}
          onPinnedChange={(pinned) => {
            wordPopPinned.current = pinned;
            if (pinned) cancelWordPopClose();
          }}
          onClose={() => {
            cancelWordPopClose();
            wordPopPinned.current = false;
            setWordPop(null);
          }}
          onReturnFocus={() => viewRef.current?.focus()}
        />
      )}
      <DropdownMenu open={lineMenu !== null} onOpenChange={closeMenu}>
        <DropdownMenuTrigger asChild>
          <span
            aria-hidden
            className="pointer-events-none fixed size-0"
            style={{ left: lineMenu?.x ?? 0, top: lineMenu?.y ?? 0 }}
          />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          aria-label={t('timing.lineMenu', { line: menuLine + 1 })}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            viewRef.current?.focus();
          }}
        >
          <DropdownMenuItem
            disabled={!grid}
            onSelect={() => {
              nudgeLineTiming(sectionId, menuLine, -1);
            }}
          >
            {t('timing.nudgeEarlier')}
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={!grid}
            onSelect={() => {
              nudgeLineTiming(sectionId, menuLine, 1);
            }}
          >
            {t('timing.nudgeLater')}
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={!hasOverride}
            onSelect={() => {
              removeLineOverride(sectionId, menuLine);
            }}
          >
            {t('timing.removeOverride')}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            disabled={menuLine <= 0}
            onSelect={() => {
              const view = viewRef.current;
              if (view) moveLineBy(view, menuLine, -1);
            }}
          >
            {t('timing.moveLineUp')}
            <DropdownMenuShortcut>{moveUpShortcut}</DropdownMenuShortcut>
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={menuLine >= menuLineCount - 1}
            onSelect={() => {
              const view = viewRef.current;
              if (view) moveLineBy(view, menuLine, 1);
            }}
          >
            {t('timing.moveLineDown')}
            <DropdownMenuShortcut>{moveDownShortcut}</DropdownMenuShortcut>
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() => {
              const view = viewRef.current;
              if (view) duplicateLineAt(view, menuLine);
            }}
          >
            {t('timing.duplicateLine')}
            <DropdownMenuShortcut>{duplicateShortcut}</DropdownMenuShortcut>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            disabled={!grid || !backend}
            onSelect={() => {
              const g = useProjectStore.getState().project?.grid;
              const s = latest.current.section;
              if (backend && g) void playFrom(backend, lineStartSec(g, s, menuLine));
            }}
          >
            {t('timing.playFromLine')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
});
