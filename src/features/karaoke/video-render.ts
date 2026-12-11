import { positionAt } from '@/lib/grid/grid-math';
import type { Project } from '@/lib/project/types';
import { wordProgress, wordTimings } from '@/lib/timing/timing-engine';
import { karaokeFocusAt, sectionAtBar, type KaraokeItem, type WipeSegment } from './karaoke-model';

/**
 * Canvas renderer for the karaoke video export. It draws the stage look
 * (dark background, section header with bar counter and beat dots, previous
 * line dimmed, current line large with the per-word wipe, next lines below,
 * pauses as „· · · Pause · n Takte“, progress bar at the bottom) for one
 * point in time. Colours mirror the `--lwh-stage-*` design tokens
 * (`src/styles/tokens.css`) so the video matches the stage window.
 */
export const KARAOKE_VIDEO_COLORS = {
  background: '#0e0d10',
  upcoming: '#f7f5f0',
  sung: '#8a9dff',
  next: '#8e8b85',
  previous: '#6e6b66',
} as const;

const LYRICS_FONT = "'Atkinson Hyperlegible Next Variable', 'Atkinson Hyperlegible', sans-serif";
const UI_FONT = "'Atkinson Hyperlegible Next Variable', 'Atkinson Hyperlegible', sans-serif";
const MONO_FONT = "'Atkinson Hyperlegible Mono Variable', ui-monospace, monospace";

/** Localized strings the renderer needs (supplied by the export dialog). */
export interface KaraokeVideoTexts {
  preRoll: string;
  barOf: (bar: number, total: number) => string;
  pause: (bars: number) => string;
}

/** Everything needed to draw one video frame. */
export interface KaraokeVideoScene {
  project: Pick<Project, 'grid' | 'sections' | 'audio'>;
  items: readonly KaraokeItem[];
  segments: ReadonlyMap<string, readonly WipeSegment[]>;
  timeSec: number;
  texts: KaraokeVideoTexts;
}

interface LayoutToken {
  text: string;
  width: number;
  /** Index into the line's wipe segments (`-1` for pauses). */
  segmentIndex: number;
  /** Character offset of this token inside its segment. */
  segmentStart: number;
}

interface LayoutLine {
  tokens: LayoutToken[];
  width: number;
}

interface LayoutBlock {
  lines: LayoutLine[];
  /** Block height in px (one line box per visual line). */
  height: number;
}

interface CacheEntry {
  block: LayoutBlock;
  fontPx: number;
  maxWidth: number;
  font: string;
}

/** Splits segment text into word tokens (trailing whitespace travels along). */
function tokenizeSegment(text: string, segmentIndex: number): LayoutToken[] {
  const parts = text.match(/\S+\s*|\s+/g) ?? [];
  const tokens: LayoutToken[] = [];
  let offset = 0;
  for (const part of parts) {
    tokens.push({ text: part, width: 0, segmentIndex, segmentStart: offset });
    offset += part.length;
  }
  return tokens;
}

/**
 * Stateful frame renderer: text measurement and line layouts are cached per
 * export run, so drawing thousands of frames stays cheap.
 */
export class KaraokeVideoRenderer {
  private readonly measureCache = new Map<string, number>();
  private readonly blockCache = new Map<string, CacheEntry>();

  constructor(private readonly ctx: CanvasRenderingContext2D) {}

  private measure(text: string, font: string): number {
    const key = `${font}\u0000${text}`;
    let width = this.measureCache.get(key);
    if (width === undefined) {
      this.ctx.font = font;
      width = this.ctx.measureText(text).width;
      this.measureCache.set(key, width);
    }
    return width;
  }

  /** Breaks one over-long token into pieces that fit `maxWidth`. */
  private breakToken(token: LayoutToken, font: string, maxWidth: number): LayoutToken[] {
    const pieces: LayoutToken[] = [];
    let rest = token.text;
    let restStart = token.segmentStart;
    while (rest.length > 0) {
      let take = 0;
      while (take < rest.length && this.measure(rest.slice(0, take + 1), font) <= maxWidth) {
        take += 1;
      }
      if (take === 0) take = 1;
      const text = rest.slice(0, take);
      pieces.push({
        text,
        width: this.measure(text, font),
        segmentIndex: token.segmentIndex,
        segmentStart: restStart,
      });
      rest = rest.slice(take);
      restStart += take;
    }
    return pieces;
  }

  private layoutBlock(
    item: KaraokeItem,
    segments: readonly WipeSegment[],
    fontPx: number,
    bold: boolean,
    maxWidth: number,
    pauseText: string,
  ): LayoutBlock {
    const font = `${bold ? '600 ' : ''}${String(fontPx)}px ${LYRICS_FONT}`;
    const cacheKey = `${item.kind}:${item.key}:${pauseText}`;
    const cached = this.blockCache.get(cacheKey);
    if (cached?.fontPx === fontPx && cached.maxWidth === maxWidth && cached.font === font) {
      return cached.block;
    }
    this.ctx.font = font;
    let tokens: LayoutToken[];
    if (item.kind === 'pause') {
      tokens = [
        {
          text: pauseText,
          width: this.measure(pauseText, font),
          segmentIndex: -1,
          segmentStart: 0,
        },
      ];
    } else {
      tokens = segments.flatMap((segment, i) => tokenizeSegment(segment.text, i));
      for (const token of tokens) token.width = this.measure(token.text, font);
    }
    const lines: LayoutLine[] = [];
    let line: LayoutToken[] = [];
    let lineWidth = 0;
    const flush = () => {
      // Leading whitespace of a wrapped line collapses.
      while (/^\s+$/.test(line[0]?.text ?? '')) {
        lineWidth -= line[0]?.width ?? 0;
        line.shift();
      }
      if (line.length > 0) lines.push({ tokens: line, width: lineWidth });
      line = [];
      lineWidth = 0;
    };
    for (const token of tokens) {
      if (token.width > maxWidth && token.segmentIndex >= 0) {
        for (const piece of this.breakToken(token, font, maxWidth)) {
          if (lineWidth > 0 && lineWidth + piece.width > maxWidth) flush();
          line.push(piece);
          lineWidth += piece.width;
        }
        continue;
      }
      if (lineWidth > 0 && lineWidth + token.width > maxWidth) flush();
      line.push(token);
      lineWidth += token.width;
    }
    flush();
    if (lines.length === 0) lines.push({ tokens: [], width: 0 });
    const block: LayoutBlock = { lines, height: lines.length * fontPx * 1.32 };
    this.blockCache.set(cacheKey, { block, fontPx, maxWidth, font });
    return block;
  }

  private drawBlock(
    block: LayoutBlock,
    item: KaraokeItem,
    segments: readonly WipeSegment[],
    top: number,
    fontPx: number,
    bold: boolean,
    color: string,
    sungColor: string,
    timeSec: number,
    showWipe: boolean,
  ): void {
    const { ctx } = this;
    const width = ctx.canvas.width;
    const lineHeight = fontPx * 1.32;
    const font = `${bold ? '600 ' : ''}${String(fontPx)}px ${LYRICS_FONT}`;
    ctx.font = font;
    ctx.fillStyle = color;
    ctx.textAlign = 'left';
    const wordTimes = showWipe && item.kind === 'line' ? wordTimings(item, segments) : [];
    block.lines.forEach((layoutLine, lineIndex) => {
      const baseline = top + fontPx * 0.82 + lineIndex * lineHeight;
      let x = (width - layoutLine.width) / 2;
      for (const token of layoutLine.tokens) {
        ctx.fillText(token.text, x, baseline);
        if (token.segmentIndex >= 0 && wordTimes.length > 0) {
          const segment = segments[token.segmentIndex];
          const timed = wordTimes[token.segmentIndex];
          if (segment && timed) {
            const progress = wordProgress(timed, timeSec);
            const visible =
              (progress * segment.text.length - token.segmentStart) /
              Math.max(1, token.text.length);
            const fraction = Math.min(1, Math.max(0, visible));
            if (fraction > 0) {
              ctx.save();
              ctx.beginPath();
              ctx.rect(x, top + lineIndex * lineHeight, token.width * fraction, lineHeight);
              ctx.clip();
              ctx.fillStyle = sungColor;
              ctx.fillText(token.text, x, baseline);
              ctx.fillStyle = color;
              ctx.restore();
            }
          }
        }
        x += token.width;
      }
    });
  }

  /** Draws one frame; the canvas size defines the video resolution. */
  draw(scene: KaraokeVideoScene): void {
    const { ctx } = this;
    const { width, height } = ctx.canvas;
    const u = height / 720;
    const padX = 40 * u;
    const { project, items, segments, timeSec, texts } = scene;
    const colors = KARAOKE_VIDEO_COLORS;

    ctx.save();
    ctx.fillStyle = colors.background;
    ctx.fillRect(0, 0, width, height);

    // Header: section name, bar counter, beat dots (like the stage window).
    const headerFontPx = 26 * u;
    ctx.font = `600 ${String(headerFontPx)}px ${UI_FONT}`;
    ctx.textAlign = 'left';
    let headerText = '';
    let activeBeat = -1;
    const grid = project.grid;
    if (grid) {
      const pos = positionAt(grid, timeSec);
      const section = pos.preRoll ? null : sectionAtBar(project.sections, pos.barIndex);
      headerText = section ? section.name : texts.preRoll;
      const barText = section
        ? texts.barOf(pos.barIndex - section.startBar + 1, section.barCount)
        : '';
      ctx.fillStyle = colors.upcoming;
      ctx.fillText(headerText, padX, 52 * u);
      const sectionWidth = this.measure(headerText, `600 ${String(headerFontPx)}px ${UI_FONT}`);
      if (barText) {
        ctx.fillStyle = colors.next;
        ctx.font = `${String(headerFontPx)}px ${MONO_FONT}`;
        ctx.fillText(barText, padX + sectionWidth + 18 * u, 52 * u);
      }
      activeBeat = pos.preRoll ? -1 : pos.beat - 1;
      const dotR = 6 * u;
      const gap = 10 * u;
      const totalDotsWidth = grid.beatsPerBar * dotR * 2 + (grid.beatsPerBar - 1) * gap;
      for (let beat = 0; beat < grid.beatsPerBar; beat += 1) {
        const cx = width - padX - totalDotsWidth + dotR + beat * (dotR * 2 + gap);
        ctx.beginPath();
        ctx.arc(cx, 44 * u, dotR, 0, Math.PI * 2);
        if (beat === activeBeat) {
          ctx.fillStyle = colors.sung;
          ctx.fill();
        } else {
          ctx.strokeStyle = beat === 0 ? colors.next : colors.previous;
          ctx.lineWidth = Math.max(1, 1.5 * u);
          ctx.stroke();
        }
      }
    }

    // Lines: previous dimmed above, primary centred, next ones below.
    const { current, focus } = karaokeFocusAt(items, timeSec);
    const primarySize = 56 * u;
    const otherSize = 36 * u;
    const maxLineWidth = width - padX * 2;
    const drawItem = (
      index: number,
      top: number,
      fontPx: number,
      bold: boolean,
      color: string,
    ): number => {
      const item = items[index];
      if (!item) return top;
      const pauseText = item.kind === 'pause' ? texts.pause(item.bars) : '';
      const block = this.layoutBlock(
        item,
        segments.get(item.key) ?? [],
        item.kind === 'pause' ? Math.min(fontPx, 30 * u) : fontPx,
        bold,
        maxLineWidth,
        pauseText,
      );
      this.drawBlock(
        block,
        item,
        segments.get(item.key) ?? [],
        top,
        item.kind === 'pause' ? Math.min(fontPx, 30 * u) : fontPx,
        bold,
        color,
        colors.sung,
        timeSec,
        index === focus && current >= 0,
      );
      return top + block.height;
    };

    if (focus >= 0 && items.length > 0) {
      const primaryItem = items[focus];
      const primaryPause = primaryItem?.kind === 'pause';
      const primaryFontPx = primaryPause ? 30 * u : primarySize;
      const primaryBlock = primaryItem
        ? this.layoutBlock(
            primaryItem,
            segments.get(primaryItem.key) ?? [],
            primaryFontPx,
            !primaryPause,
            maxLineWidth,
            primaryPause ? texts.pause(primaryItem.bars) : '',
          )
        : null;
      const anchorY = height * 0.4;
      const primaryTop = anchorY - (primaryBlock?.height ?? primaryFontPx) / 2;
      if (current >= 0 && focus > 0) {
        const prevItem = items[focus - 1];
        const prevBlock = prevItem
          ? this.layoutBlock(
              prevItem,
              segments.get(prevItem.key) ?? [],
              prevItem.kind === 'pause' ? 30 * u : otherSize,
              false,
              maxLineWidth,
              prevItem.kind === 'pause' ? texts.pause(prevItem.bars) : '',
            )
          : null;
        if (prevBlock) {
          drawItem(
            focus - 1,
            primaryTop - 22 * u - prevBlock.height,
            otherSize,
            false,
            colors.previous,
          );
        }
      }
      let cursor = primaryTop;
      if (primaryItem) {
        cursor = drawItem(
          focus,
          cursor,
          primarySize,
          true,
          current >= 0 ? colors.upcoming : colors.next,
        );
      }
      for (let i = 1; i <= 3; i += 1) {
        const index = focus + i;
        if (index >= items.length) break;
        cursor =
          drawItem(
            index,
            cursor + 14 * u,
            otherSize,
            false,
            current >= 0 ? colors.next : colors.previous,
          ) +
          6 * u;
      }
    }

    // Progress bar along the bottom.
    const duration = project.audio.durationSec;
    const progressY = height - 30 * u;
    ctx.fillStyle = colors.previous;
    ctx.globalAlpha = 0.35;
    ctx.fillRect(padX, progressY, width - padX * 2, 5 * u);
    ctx.globalAlpha = 1;
    ctx.fillStyle = colors.sung;
    const fraction = duration > 0 ? Math.min(1, Math.max(0, timeSec / duration)) : 0;
    ctx.fillRect(padX, progressY, (width - padX * 2) * fraction, 5 * u);

    ctx.restore();
  }
}
