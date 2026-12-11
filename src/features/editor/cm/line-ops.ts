import { EditorSelection } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';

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
