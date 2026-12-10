import {
  RangeSetBuilder,
  StateEffect,
  StateField,
  type EditorState,
  type Extension,
} from '@codemirror/state';
import {
  Decoration,
  EditorView,
  GutterMarker,
  ViewPlugin,
  WidgetType,
  gutter,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view';
import type { RhymeMode } from '@/lib/backend/bindings';
import { lineSlot } from '@/lib/editor/line-timing';
import type { FlowLevel } from '@/lib/rhyme/flow';
import { colorSlot } from '@/lib/rhyme/color-assignment';

/** One highlighted rhyme span, positioned by line + line-local offsets (S11). */
export interface RhymeMarkDisplay {
  line: number;
  start: number;
  end: number;
  group: number;
  /** Stable colour index (slot = index % 8, variant = floor(index / 8)). */
  colorIndex: number;
  role: 'end' | 'internal';
  /** First appearance of this group (marker reveal, §3.7). */
  isNew: boolean;
}

/** One vowel-letter span for vowel mode (S11). */
export interface VowelMarkDisplay {
  line: number;
  start: number;
  end: number;
  stressed: boolean;
}

/** Right-gutter content of one line (S11): schema chip, count, flow bar. */
export interface LineGutterInfo {
  syllables: number;
  schema: string | null;
  schemaColorIndex: number | null;
  flowFill: number | null;
  flowLevel: FlowLevel | null;
  /** Stress pattern (●○) shown instead of the flow bar in vowel mode. */
  stressPattern: string | null;
  /** Full tooltip (syllables + flow numbers + level text). */
  title: string;
}

/**
 * Per-section editor state the React side pushes into CodeMirror (S07):
 * bar layout for the gutter, the playing line, syllable counts, search
 * highlights and localized labels. Updated through {@link setLineContext}.
 */
export interface LineContext {
  startBar: number;
  barCount: number;
  barsPerLine: 0.5 | 1 | 2;
  /** 0-based line being played, or `null`. */
  playingLine: number | null;
  /** Lines with a timing override (S08): marked in the gutter. */
  overrideLines: ReadonlySet<number>;
  /** Syllables of a line text when known (async, S07 heuristic / S10). */
  syllablesOf: (text: string) => number | undefined;
  /** Search matches in this section and the current one (index), S07 find bar. */
  matches: readonly { from: number; to: number }[];
  currentMatch: number | null;
  /** Rhyme highlighting mode (S11 settings). */
  rhymeMode: RhymeMode;
  /** Rhyme marks of the latest analysis (S11). */
  rhymeMarks: readonly RhymeMarkDisplay[];
  /** Vowel marks of the latest analysis (S11, vowel mode). */
  vowelMarks: readonly VowelMarkDisplay[];
  /** Right-gutter info per line index (S11). */
  lineInfo: ReadonlyMap<number, LineGutterInfo>;
  /** Group highlighted by hovering one of its words, or `null`. */
  hoveredGroup: number | null;
  labels: {
    rest: string;
    /** Accessible/tooltip text for a bar label, e.g. „Takt 9“. */
    bar: (label: string) => string;
    /** Tooltip for overflow lines, e.g. „2 Takte über Sektionsende“. */
    overflow: (bars: number) => string;
    /** Tooltip for the syllable count, e.g. „11 Silben“. */
    syllables: (count: number) => string;
    /** Tooltip suffix for overridden lines, e.g. „Zeitpunkt von Hand gesetzt“. */
    override: string;
    /** Screen-reader text for a rhyme schema letter, e.g. „Reim A“ (B19). */
    schema?: (letter: string) => string;
  };
  /** Click on a bar number: seek to the line start. */
  onSeekLine: (line: number) => void;
  /** Right-click on a bar number (or Shift+F10): timing menu of a line (S08). */
  onLineMenu: (line: number, x: number, y: number) => void;
}

export const DEFAULT_LINE_CONTEXT: LineContext = {
  startBar: 0,
  barCount: 1,
  barsPerLine: 1,
  playingLine: null,
  overrideLines: new Set(),
  syllablesOf: () => undefined,
  matches: [],
  currentMatch: null,
  rhymeMode: 'end',
  rhymeMarks: [],
  vowelMarks: [],
  lineInfo: new Map(),
  hoveredGroup: null,
  labels: {
    rest: '',
    bar: (label) => label,
    overflow: (bars) => `+${String(bars)}`,
    syllables: (count) => String(count),
    override: '',
  },
  onSeekLine: () => undefined,
  onLineMenu: () => undefined,
};

export const setLineContext = StateEffect.define<Partial<LineContext>>();

export const lineContextField = StateField.define<LineContext>({
  create: () => DEFAULT_LINE_CONTEXT,
  update(value, tr) {
    let next = value;
    for (const effect of tr.effects) {
      if (effect.is(setLineContext)) next = { ...next, ...effect.value };
    }
    return next;
  },
});

class BarMarker extends GutterMarker {
  constructor(
    readonly label: string,
    readonly rest: boolean,
    readonly overflowBars: number,
    readonly playing: boolean,
    readonly override: boolean,
    readonly title: string,
  ) {
    super();
    // The ink bar spans the whole line box at the gutter's edge.
    this.elementClass = playing ? 'is-playing' : '';
  }

  override elementClass: string;

  override eq(other: BarMarker): boolean {
    return (
      other.label === this.label &&
      other.rest === this.rest &&
      other.overflowBars === this.overflowBars &&
      other.playing === this.playing &&
      other.override === this.override &&
      other.title === this.title
    );
  }

  override toDOM(): Node {
    const el = document.createElement('span');
    el.className =
      'cm-lwh-bar' +
      (this.rest ? ' is-rest' : '') +
      (this.overflowBars > 0 ? ' is-overflow' : '') +
      (this.playing ? ' is-playing' : '') +
      (this.override ? ' is-override' : '');
    el.textContent = this.overflowBars > 0 ? `+${String(this.overflowBars)}` : this.label;
    el.title = this.title;
    return el;
  }
}

function contextChanged(update: ViewUpdate): boolean {
  return update.startState.field(lineContextField) !== update.state.field(lineContextField);
}

/** Tooltip/accessible text of a line's bar label (bar · overflow/rest · override). */
function barTitle(ctx: LineContext, lineIndex: number, text: string, empty: boolean): string {
  const slot = lineSlot(ctx, lineIndex, text, empty);
  const base =
    slot.overflowBars > 0
      ? `${ctx.labels.bar(slot.label)} · ${ctx.labels.overflow(slot.overflowBars)}`
      : slot.rest
        ? `${ctx.labels.bar(slot.label)} · ${ctx.labels.rest}`
        : ctx.labels.bar(slot.label);
  return ctx.overrideLines.has(lineIndex) && ctx.labels.override
    ? `${base} · ${ctx.labels.override}`
    : base;
}

/**
 * Spoken summary of the line holding the caret (B19, S13b): bar, rest bar or
 * overflow, rhyme letter, syllables and flow – the gutters are `aria-hidden`,
 * so screen readers get the same facts through a live region.
 */
export function describeCursorLine(state: EditorState): string {
  const ctx = state.field(lineContextField);
  const docLine = state.doc.lineAt(state.selection.main.head);
  const index = docLine.number - 1;
  const parts = [barTitle(ctx, index, docLine.text, state.doc.length === 0)];
  const info = ctx.lineInfo.get(index);
  if (info?.schema && ctx.labels.schema) parts.push(ctx.labels.schema(info.schema));
  if (info) {
    parts.push(info.title);
  } else if (docLine.text.trim() !== '') {
    const count = ctx.syllablesOf(docLine.text);
    if (count !== undefined) parts.push(ctx.labels.syllables(count));
  }
  return parts.join(' · ');
}

/** Left gutter: bar number(s) per line, rest bars dimmed, overflow as „+n“, playing line. */
const barGutter = gutter({
  class: 'cm-lwh-bars',
  lineMarker(view, line) {
    const ctx = view.state.field(lineContextField);
    const docLine = view.state.doc.lineAt(line.from);
    const empty = view.state.doc.length === 0;
    const slot = lineSlot(ctx, docLine.number - 1, docLine.text, empty);
    const override = ctx.overrideLines.has(docLine.number - 1);
    const title = barTitle(ctx, docLine.number - 1, docLine.text, empty);
    return new BarMarker(
      slot.label,
      slot.rest,
      slot.overflowBars,
      ctx.playingLine === docLine.number - 1,
      override,
      title,
    );
  },
  lineMarkerChange: (update) => update.docChanged || contextChanged(update),
  initialSpacer: () => new BarMarker('000–000', false, 0, false, false, ''),
  domEventHandlers: {
    mousedown(view, line, event) {
      if (!(event instanceof MouseEvent) || event.button !== 0) return false;
      event.preventDefault();
      const index = view.state.doc.lineAt(line.from).number - 1;
      view.state.field(lineContextField).onSeekLine(index);
      return true;
    },
    contextmenu(view, line, event) {
      if (!(event instanceof MouseEvent)) return false;
      event.preventDefault();
      const index = view.state.doc.lineAt(line.from).number - 1;
      view.state.field(lineContextField).onLineMenu(index, event.clientX, event.clientY);
      return true;
    },
  },
});

const searchMark = Decoration.mark({ class: 'cm-lwh-match' });
const currentSearchMark = Decoration.mark({ class: 'cm-lwh-match is-current' });

function markerStyle(colorIndex: number): string {
  const { slot } = colorSlot(colorIndex);
  return `--lwh-marker: var(--lwh-marker-${String(slot + 1)})`;
}

/** Right-gutter widget (S11): schema chip + syllable count + flow bar. */
class LineInfoWidget extends WidgetType {
  constructor(
    readonly key: string,
    readonly info: LineGutterInfo,
  ) {
    super();
  }

  override eq(other: LineInfoWidget): boolean {
    return other.key === this.key;
  }

  override toDOM(): HTMLElement {
    const info = this.info;
    const el = document.createElement('span');
    el.className = 'cm-lwh-lineinfo';
    el.title = info.title;
    el.setAttribute('aria-hidden', 'true');
    if (info.schema) {
      const chip = document.createElement('span');
      const variant = info.schemaColorIndex === null ? 0 : colorSlot(info.schemaColorIndex).variant;
      chip.className = 'cm-lwh-schema' + (variant > 0 ? ` is-variant-${String(variant)}` : '');
      if (info.schemaColorIndex !== null)
        chip.setAttribute('style', markerStyle(info.schemaColorIndex));
      chip.textContent = info.schema;
      el.append(chip);
    }
    const count = document.createElement('span');
    count.className = 'cm-lwh-sylcount';
    count.textContent = String(info.syllables);
    el.append(count);
    if (info.stressPattern !== null) {
      const stress = document.createElement('span');
      stress.className = 'cm-lwh-stress';
      stress.textContent = info.stressPattern;
      el.append(stress);
    } else if (info.flowFill !== null) {
      const bar = document.createElement('span');
      bar.className = 'cm-lwh-flowbar';
      const fill = document.createElement('span');
      fill.className =
        'cm-lwh-flowfill' +
        (info.flowLevel === 'dense'
          ? ' is-dense'
          : info.flowLevel === 'tooFast'
            ? ' is-too-fast'
            : '');
      fill.style.transform = `scaleX(${String(Math.max(0, Math.min(1, info.flowFill)))})`;
      bar.append(fill);
      el.append(bar);
    }
    if (info.flowLevel === 'dense' || info.flowLevel === 'tooFast') {
      const warn = document.createElement('span');
      warn.className = 'cm-lwh-flowwarn';
      warn.textContent = '⚠';
      el.append(warn);
    }
    return el;
  }

  override ignoreEvent(): boolean {
    return true;
  }
}

function lineInfoKey(info: LineGutterInfo): string {
  return [
    info.syllables,
    info.schema ?? '',
    info.schemaColorIndex ?? '',
    info.flowFill === null ? '' : info.flowFill.toFixed(3),
    info.flowLevel ?? '',
    info.stressPattern ?? '',
    info.title,
  ].join('|');
}

function buildDecorations(view: EditorView): DecorationSet {
  const { state } = view;
  const ctx = state.field(lineContextField);
  const cursorLine = state.doc.lineAt(state.selection.main.head).number;
  const ranges: { from: number; to: number; deco: Decoration }[] = [];
  const empty = state.doc.length === 0;
  for (let n = 1; n <= state.doc.lines; n++) {
    const line = state.doc.line(n);
    if (line.text.trim() === '') {
      // Rest-bar label on empty lines, except the one being typed in.
      if (!empty && n !== cursorLine && ctx.labels.rest !== '') {
        ranges.push({
          from: line.from,
          to: line.from,
          deco: Decoration.line({ attributes: { 'data-rest': ctx.labels.rest } }),
        });
      }
      continue;
    }
    const count = ctx.syllablesOf(line.text);
    if (count !== undefined) {
      ranges.push({
        from: line.from,
        to: line.from,
        deco: Decoration.line({
          attributes: { 'data-syl': String(count), title: ctx.labels.syllables(count) },
        }),
      });
    }
    const info = ctx.lineInfo.get(n - 1);
    if (info) {
      ranges.push({
        from: line.to,
        to: line.to,
        deco: Decoration.widget({
          widget: new LineInfoWidget(lineInfoKey(info), info),
          side: 1,
        }),
      });
    }
  }
  if (ctx.rhymeMode !== 'off') {
    const docLines: number[] = [];
    for (let n = 1; n <= state.doc.lines; n++) docLines.push(state.doc.line(n).from);
    if (ctx.rhymeMode === 'vowels') {
      for (const mark of ctx.vowelMarks) {
        const lineFrom = docLines[mark.line];
        if (lineFrom === undefined) continue;
        const line = state.doc.line(mark.line + 1);
        const to = Math.min(lineFrom + mark.end, line.to);
        if (to <= lineFrom + mark.start) continue;
        ranges.push({
          from: lineFrom + mark.start,
          to,
          deco: Decoration.mark({
            class: 'cm-lwh-vowel' + (mark.stressed ? ' is-stressed' : ''),
          }),
        });
      }
    } else {
      for (const mark of ctx.rhymeMarks) {
        if (ctx.rhymeMode === 'end' && mark.role !== 'end') continue;
        const lineFrom = docLines[mark.line];
        if (lineFrom === undefined) continue;
        const line = state.doc.line(mark.line + 1);
        const to = Math.min(lineFrom + mark.end, line.to);
        if (to <= lineFrom + mark.start) continue;
        const { slot, variant } = colorSlot(mark.colorIndex);
        const hovered =
          ctx.hoveredGroup === null
            ? ''
            : mark.group === ctx.hoveredGroup
              ? ' is-hovered'
              : ' is-dimmed';
        ranges.push({
          from: lineFrom + mark.start,
          to,
          deco: Decoration.mark({
            class:
              `cm-lwh-rhyme cm-lwh-rhyme-${String(slot + 1)} is-${mark.role}` +
              (variant > 0 ? ` is-variant-${String(variant)}` : '') +
              (mark.isNew ? ' is-new' : '') +
              hovered,
            attributes: { style: markerStyle(mark.colorIndex) },
          }),
        });
      }
    }
  }
  ctx.matches.forEach((match, i) => {
    if (match.to > state.doc.length) return;
    ranges.push({
      from: match.from,
      to: match.to,
      deco: i === ctx.currentMatch ? currentSearchMark : searchMark,
    });
  });
  ranges.sort((a, b) => a.from - b.from || a.deco.startSide - b.deco.startSide);
  const builder = new RangeSetBuilder<Decoration>();
  for (const r of ranges) builder.add(r.from, r.to, r.deco);
  return builder.finish();
}

/** Line decorations: syllable count (right edge), rest-bar label, search marks. */
const lineDecorations = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = buildDecorations(view);
    }
    update(update: ViewUpdate) {
      if (update.docChanged || update.selectionSet || contextChanged(update)) {
        this.decorations = buildDecorations(update.view);
      }
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

/** Height of one lyric line box: small labels sit centred on the lyric line. */
const LINE_BOX = 'calc(var(--lwh-editor-font-size, 17px) * var(--lwh-leading-lyrics))';

/** Editor look from the design tokens (plan §3.4/§3.5): the sheet, not a code editor. */
const lyricsTheme = EditorView.theme({
  '&': {
    color: 'var(--lwh-text-1)',
    backgroundColor: 'transparent',
    fontSize: 'var(--lwh-editor-font-size, 17px)',
  },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': {
    fontFamily: 'var(--lwh-font-lyrics)',
    lineHeight: 'var(--lwh-leading-lyrics)',
  },
  '.cm-content': {
    padding: '2px 0',
    caretColor: 'var(--lwh-ink)',
    userSelect: 'text',
    WebkitUserSelect: 'text',
  },
  // Right gutter (S11): schema chip + syllable count + flow bar widget.
  '.cm-line': { padding: '0 7.5rem 0 6px', position: 'relative' },
  '.cm-line[data-rest]::before': {
    content: 'attr(data-rest)',
    position: 'absolute',
    left: '6px',
    top: '0',
    fontFamily: 'var(--lwh-font-ui)',
    fontSize: 'var(--lwh-text-caption)',
    color: 'var(--lwh-text-3)',
    lineHeight: LINE_BOX,
    pointerEvents: 'none',
  },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--lwh-ink)', borderLeftWidth: '2px' },
  '.cm-selectionBackground, &.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground':
    { backgroundColor: 'var(--lwh-selection)' },
  '.cm-placeholder': { color: 'var(--lwh-text-3)' },
  '.cm-gutters': {
    backgroundColor: 'transparent',
    border: 'none',
    color: 'var(--lwh-text-3)',
  },
  '.cm-lwh-bars .cm-gutterElement': {
    fontFamily: 'var(--lwh-font-mono)',
    fontSize: 'var(--lwh-text-caption)',
    fontVariantNumeric: 'tabular-nums',
    textAlign: 'right',
    lineHeight: LINE_BOX,
    padding: '0 10px 0 4px',
    cursor: 'pointer',
  },
  '.cm-lwh-bar': { color: 'var(--lwh-text-2)', borderRadius: '3px', padding: '0 2px' },
  // Bar numbers are seek targets: a quiet hover cue on pointer devices (§3.7 rule 10).
  '@media (hover: hover) and (pointer: fine)': {
    '.cm-lwh-bars .cm-gutterElement:hover .cm-lwh-bar': {
      color: 'var(--lwh-text-1)',
      backgroundColor: 'var(--lwh-fill-hover)',
    },
  },
  '.cm-lwh-bar.is-rest': { color: 'var(--lwh-text-3)', opacity: '0.7' },
  '.cm-lwh-bar.is-overflow': { color: 'var(--lwh-warning)', fontWeight: '600' },
  '.cm-lwh-bar.is-playing': { color: 'var(--lwh-ink)', fontWeight: '600' },
  '.cm-lwh-bars .cm-gutterElement.is-playing': { boxShadow: 'inset -2px 0 0 var(--lwh-ink)' },
  // Timing override (S08): a dotted underline under the bar number (not colour alone).
  '.cm-lwh-bar.is-override': {
    textDecoration: 'underline dotted',
    textDecorationColor: 'var(--lwh-ink)',
    textUnderlineOffset: '3px',
    textDecorationThickness: '2px',
  },
  '.cm-lwh-match': {
    backgroundColor: 'var(--lwh-ink-wash)',
    borderRadius: '2px',
  },
  '.cm-lwh-match.is-current': {
    backgroundColor: 'var(--lwh-selection)',
    outline: '1px solid var(--lwh-ink)',
  },
});

/** All per-section extensions except keymap, history and placeholder. */
export function sectionExtensions(): Extension[] {
  return [lineContextField, barGutter, lineDecorations, lyricsTheme, EditorView.lineWrapping];
}
