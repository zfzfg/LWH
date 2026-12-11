import { CaseSensitive, ChevronDown, ChevronUp, WholeWord, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { inputClass } from '@/components/ui/Input';
import { findMatches, nextMatchIndex, type FindOptions } from '@/lib/editor/find';
import type { Project } from '@/lib/project/types';
import { useShortcutText } from '@/lib/shortcuts/format';
import { cn } from '@/lib/utils/cn';
import { replaceAllLyrics } from '@/store/editor-actions';
import { useEditorUiStore } from '@/store/editorUiStore';
import { allEditors, editorFor, focusedEditor } from './cm/editor-registry';
import { setLineContext } from './cm/section-extensions';

/** Where the search starts: the cursor of the editor focused when the bar opened. */
function captureAnchor(): { sectionId: string | null; offset: number } {
  const focused = focusedEditor();
  if (!focused) return { sectionId: null, offset: 0 };
  return { sectionId: focused.sectionId, offset: focused.view.state.selection.main.from };
}

/**
 * Find & replace across all sections (plan S07), non-modal above the sheet.
 * Matches are highlighted in every section editor; the current one is
 * selected and scrolled into view without taking focus. „Ersetzen“ edits the
 * section's own text history, „Alle ersetzen“ is one global undo step.
 */
export function FindBar({ project }: { project: Project }) {
  const { t } = useTranslation();
  const mode = useEditorUiStore((s) => s.find.mode);
  const nonce = useEditorUiStore((s) => s.find.nonce);
  const options = useEditorUiStore((s) => s.findOptions);
  const setFindOptions = useEditorUiStore((s) => s.setFindOptions);
  const [query, setQuery] = useState('');
  const [replacement, setReplacement] = useState('');
  const [current, setCurrent] = useState(-1);
  const [announcement, setAnnouncement] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const [anchor] = useState(captureAnchor);
  const returnFocusTo = useRef(anchor.sectionId);
  const findShortcut = useShortcutText('edit.find');

  const matches = useMemo(
    () => findMatches(project.sections, query, options),
    [project.sections, query, options],
  );
  const order = useMemo(() => project.sections.map((s) => s.id), [project.sections]);
  const index = matches.length === 0 ? -1 : Math.min(Math.max(current, 0), matches.length - 1);
  const active = index >= 0 ? matches[index] : undefined;

  // Focus (and select) the search field on open and on every ⌘F / Strg+F.
  useEffect(() => {
    searchRef.current?.focus();
    searchRef.current?.select();
  }, [nonce]);

  // Highlights in all editors; cleared when the bar closes.
  useEffect(() => {
    for (const [sectionId, view] of allEditors()) {
      const own = matches.filter((m) => m.sectionId === sectionId);
      const currentInSection = active?.sectionId === sectionId ? own.indexOf(active) : -1;
      view.dispatch({
        effects: setLineContext.of({
          matches: own,
          currentMatch: currentInSection >= 0 ? currentInSection : null,
        }),
      });
    }
  }, [matches, active]);
  useEffect(
    () => () => {
      for (const view of allEditors().values()) {
        view.dispatch({ effects: setLineContext.of({ matches: [], currentMatch: null }) });
      }
    },
    [],
  );

  const reveal = (matchIndex: number) => {
    const match = matches[matchIndex];
    if (!match) return;
    setCurrent(matchIndex);
    const view = editorFor(match.sectionId);
    view?.dispatch({ selection: { anchor: match.from, head: match.to }, scrollIntoView: true });
    returnFocusTo.current = match.sectionId;
  };

  const updateQuery = (next: string) => {
    setQuery(next);
    const nextMatches = findMatches(project.sections, next, options);
    const start = nextMatchIndex(nextMatches, order, anchor.sectionId, anchor.offset);
    setCurrent(start);
    const match = nextMatches[start];
    if (match) {
      editorFor(match.sectionId)?.dispatch({
        selection: { anchor: match.from, head: match.to },
        scrollIntoView: true,
      });
    }
  };

  // Toggling options changes the match list: keep the selected match when it
  // survives, otherwise select the first match from the anchor (like typing).
  const applyOptions = (nextOptions: FindOptions) => {
    setFindOptions(nextOptions);
    const nextMatches = findMatches(project.sections, query, nextOptions);
    const retained = active
      ? nextMatches.findIndex(
          (match) =>
            match.sectionId === active.sectionId &&
            match.from === active.from &&
            match.to === active.to,
        )
      : -1;
    const start =
      retained >= 0
        ? retained
        : nextMatchIndex(nextMatches, order, anchor.sectionId, anchor.offset);
    setCurrent(start);
    const match = nextMatches[start];
    if (match) {
      editorFor(match.sectionId)?.dispatch({
        selection: { anchor: match.from, head: match.to },
        scrollIntoView: true,
      });
    }
  };

  const step = (delta: number) => {
    if (matches.length === 0) return;
    reveal((index + delta + matches.length) % matches.length);
  };

  const replaceCurrent = () => {
    if (!active) return;
    const view = editorFor(active.sectionId);
    if (!view) return;
    view.dispatch({
      changes: { from: active.from, to: active.to, insert: replacement },
      userEvent: 'input.replace',
    });
    // The store updates synchronously; the same index now names the next match.
  };

  const replaceAll = () => {
    const count = replaceAllLyrics(query, replacement, options);
    setAnnouncement(t('shell.editor.find.replacedCount', { count }));
    // The button disables itself (no matches left): keep focus in the bar.
    searchRef.current?.focus();
  };

  const close = () => {
    useEditorUiStore.getState().closeFind();
    const target = returnFocusTo.current ? editorFor(returnFocusTo.current) : undefined;
    target?.focus();
  };
  const closeRef = useRef(close);
  useEffect(() => {
    closeRef.current = close;
  });
  // Esc closes the bar from any of its controls.
  useEffect(() => {
    const bar = barRef.current;
    if (!bar) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      closeRef.current();
    };
    bar.addEventListener('keydown', onKeyDown);
    return () => {
      bar.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const count =
    query === ''
      ? ''
      : matches.length === 0
        ? t('shell.editor.find.noMatches')
        : t('shell.editor.find.position', { current: index + 1, total: matches.length });

  const toggleClass = (on: boolean) => cn(on && 'bg-fill-pressed text-ink');

  return (
    <div
      ref={barRef}
      role="search"
      aria-label={t('shell.editor.find.label')}
      className="flex shrink-0 flex-col gap-1.5 border-b border-line bg-sidebar px-3 py-2"
    >
      <div className="flex items-center gap-1.5">
        <div className="relative min-w-0 flex-1">
          <input
            ref={searchRef}
            type="text"
            value={query}
            aria-label={t('shell.editor.find.search')}
            placeholder={t('shell.editor.find.search')}
            title={findShortcut}
            className={cn(inputClass, 'w-full pr-20')}
            onChange={(event) => {
              updateQuery(event.target.value);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                step(event.shiftKey ? -1 : 1);
              }
            }}
          />
          <span
            aria-live="polite"
            className="tabular pointer-events-none absolute inset-y-0 right-2 flex items-center font-mono text-caption text-fg-3"
          >
            {count}
          </span>
        </div>
        <IconButton
          size="sm"
          label={t('shell.editor.find.caseSensitive')}
          icon={<CaseSensitive />}
          pressed={options.caseSensitive}
          className={toggleClass(options.caseSensitive)}
          onClick={() => {
            applyOptions({ ...options, caseSensitive: !options.caseSensitive });
          }}
        />
        <IconButton
          size="sm"
          label={t('shell.editor.find.wholeWord')}
          icon={<WholeWord />}
          pressed={options.wholeWord}
          className={toggleClass(options.wholeWord)}
          onClick={() => {
            applyOptions({ ...options, wholeWord: !options.wholeWord });
          }}
        />
        <IconButton
          size="sm"
          label={t('shell.editor.find.previous')}
          icon={<ChevronUp />}
          disabled={matches.length === 0}
          onClick={() => {
            step(-1);
          }}
        />
        <IconButton
          size="sm"
          label={t('shell.editor.find.next')}
          icon={<ChevronDown />}
          disabled={matches.length === 0}
          onClick={() => {
            step(1);
          }}
        />
        <IconButton size="sm" label={t('shell.editor.find.close')} icon={<X />} onClick={close} />
      </div>
      {mode === 'replace' && (
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={replacement}
            aria-label={t('shell.editor.find.replaceWith')}
            placeholder={t('shell.editor.find.replaceWith')}
            className={cn(inputClass, 'min-w-0 flex-1')}
            onChange={(event) => {
              setReplacement(event.target.value);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                replaceCurrent();
              }
            }}
          />
          <Button size="sm" disabled={!active} onClick={replaceCurrent}>
            {t('shell.editor.find.replace')}
          </Button>
          <Button size="sm" disabled={matches.length === 0} onClick={replaceAll}>
            {t('shell.editor.find.replaceAll')}
          </Button>
        </div>
      )}
      <span role="status" className="sr-only">
        {announcement}
      </span>
    </div>
  );
}
