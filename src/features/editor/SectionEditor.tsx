import { history } from '@codemirror/commands';
import { Annotation, Compartment, EditorState, Transaction } from '@codemirror/state';
import { EditorView, keymap, placeholder, type KeyBinding } from '@codemirror/view';
import { memo, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useOptionalBackend } from '@/lib/backend';
import { lineStartSec } from '@/lib/editor/line-timing';
import { lineSyllables } from '@/lib/phonetics/heuristic-syllables';
import { syllableServiceFor } from '@/lib/phonetics/syllable-service';
import { usePlatform } from '@/lib/platform';
import type { Section, SongLanguage } from '@/lib/project/types';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/DropdownMenu';
import { playFrom, seekAudio } from '@/store/audioStore';
import { useProjectStore } from '@/store/projectStore';
import { useSetting } from '@/store/settingsStore';
import { nudgeLineTiming, removeLineOverride } from '@/store/timing-actions';
import { mapTimingThroughChanges } from './cm/timing-follow';
import { editorKeymap } from './cm/editor-keymap';
import { focusSectionEditor, registerEditor } from './cm/editor-registry';
import { sectionExtensions, setLineContext } from './cm/section-extensions';
import { noteTyping } from './typing-state';

/** Marks transactions that mirror store changes into the editor (no echo, no history). */
const fromStore = Annotation.define<boolean>();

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
  const platform = usePlatform();
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const compartments = useRef({ attributes: new Compartment(), placeholder: new Compartment() });
  // Latest props for long-lived editor callbacks.
  const latest = useRef({ section, songLanguage, previousSectionId, nextSectionId, backend });
  // Timing menu of a line (gutter right-click or Shift+F10, S08).
  const [lineMenu, setLineMenu] = useState<{ line: number; x: number; y: number } | null>(null);
  useEffect(() => {
    latest.current = { section, songLanguage, previousSectionId, nextSectionId, backend };
  });

  const sectionId = section.id;
  const grid = useProjectStore((s) => s.project?.grid ?? null);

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
          EditorView.domEventHandlers({
            focus: () => {
              useProjectStore.getState().setSelectedSection(latest.current.section.id);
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
      view.dispatch({
        effects: setLineContext.of({
          syllablesOf: (text) => {
            const phonetics = service.peek(songLanguage, text);
            return phonetics && lineSyllables(phonetics, countAdlibs);
          },
        }),
      });
    };
    push();
    const unsubscribe = service.subscribe(push);
    return unsubscribe;
  }, [backend, songLanguage, countAdlibs]);

  useEffect(() => {
    if (!backend) return;
    syllableServiceFor(backend).request(songLanguage, section.lyrics.split('\n'));
  }, [backend, songLanguage, section.lyrics]);

  const menuLine = lineMenu?.line ?? 0;
  const hasOverride = section.timing.some((x) => x.line === menuLine);
  const closeMenu = (open: boolean) => {
    if (open) return;
    setLineMenu(null);
    // Back to the text, like a native context menu.
    viewRef.current?.focus();
  };

  return (
    <>
      <div ref={hostRef} className="lwh-section-editor" data-section-editor={sectionId} />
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
