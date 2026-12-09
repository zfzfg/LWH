import { EditorView } from '@codemirror/view';
import { activeLineAtSec } from '@/lib/timing/timing-engine';
import { getPlaybackPosition, subscribePlaybackPosition } from '@/store/audioStore';
import { useEditorUiStore } from '@/store/editorUiStore';
import { useProjectStore } from '@/store/projectStore';
import { editorFor, onEditorsChanged } from './cm/editor-registry';
import { setLineContext } from './cm/section-extensions';
import { typedRecently } from './typing-state';

type Active = { sectionId: string; line: number } | null;

const sameActive = (a: Active, b: Active) =>
  a === b || (a !== null && b !== null && a.sectionId === b.sectionId && a.line === b.line);

/**
 * Marks the line being played in its section editor (ink bar in the gutter)
 * and, with „Mitlaufen“ on, keeps it in view (S07). Runs outside React: the
 * playback position arrives through the audio clock, and only a change of
 * the active line touches an editor. Cursor and focus never move; following
 * pauses while the user types.
 */
export function startPlayingLineTracker(): () => void {
  let current: Active = null;

  const mark = (active: Active, follow = true) => {
    const previous = current;
    current = active;
    if (previous && previous.sectionId !== active?.sectionId) {
      editorFor(previous.sectionId)?.dispatch({
        effects: setLineContext.of({ playingLine: null }),
      });
    }
    if (!active) return;
    const view = editorFor(active.sectionId);
    if (!view) return;
    view.dispatch({ effects: setLineContext.of({ playingLine: active.line }) });
    if (follow && useEditorUiStore.getState().followLyrics && !typedRecently()) {
      const line = view.state.doc.line(Math.min(active.line + 1, view.state.doc.lines));
      view.dispatch({
        effects: EditorView.scrollIntoView(line.from, { y: 'nearest', yMargin: 96 }),
      });
    }
  };

  const activeAt = (sec: number): Active => {
    const project = useProjectStore.getState().project;
    return project ? activeLineAtSec(project, sec) : null;
  };

  const update = (sec: number) => {
    const active = activeAt(sec);
    if (!sameActive(active, current)) mark(active);
  };

  // Editors (re)mounted: re-apply the marker without scrolling.
  const refresh = () => {
    const previous = current;
    current = null;
    const active = activeAt(getPlaybackPosition());
    if (previous && previous.sectionId !== active?.sectionId) {
      editorFor(previous.sectionId)?.dispatch({
        effects: setLineContext.of({ playingLine: null }),
      });
    }
    mark(active, false);
  };

  const unsubscribePosition = subscribePlaybackPosition((sec) => {
    update(sec);
  });
  const unsubscribeEditors = onEditorsChanged(refresh);
  let queued = false;
  const unsubscribeProject = useProjectStore.subscribe((state, prev) => {
    const changed =
      state.project?.sections !== prev.project?.sections ||
      state.project?.grid !== prev.project?.grid;
    if (!changed || queued) return;
    // Typing updates the store from inside an editor update; editors must
    // not be dispatched to synchronously from there.
    queued = true;
    queueMicrotask(() => {
      queued = false;
      update(getPlaybackPosition());
    });
  });
  update(getPlaybackPosition());
  return () => {
    unsubscribePosition();
    unsubscribeEditors();
    unsubscribeProject();
  };
}
