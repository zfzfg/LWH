import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import monoFontUrl from '@/assets/fonts/AtkinsonHyperlegibleMono-Regular.ttf?url';
import regularFontUrl from '@/assets/fonts/AtkinsonHyperlegibleNext-Regular.ttf?url';
import semiboldFontUrl from '@/assets/fonts/AtkinsonHyperlegibleNext-SemiBold.ttf?url';
import { sectionLineSlots } from '@/lib/editor/line-timing';
import { formatTime } from '@/lib/format/time';
import { tempoSegmentsOf, type Grid, type Project } from '@/lib/project/types';
import type { SectionColor } from '@/lib/backend/types';
import { sectionColorChoice } from '@/lib/structure/section-types';
import { sectionSpanSec } from '@/lib/timing/timing-engine';

export type PdfPageSize = 'a4' | 'letter';

export interface PdfFontBytes {
  regular: Uint8Array;
  semibold: Uint8Array;
  mono: Uint8Array;
}

export interface PdfExportOptions {
  pageSize: PdfPageSize;
  includeMetadata: boolean;
  includeBarNumbers: boolean;
  locale: string;
  keyLabel?: string | null;
  barsUnitOne: string;
  barsUnitOther: string;
  /** Optional font bytes override (used in unit tests without Vite asset server). */
  fonts?: PdfFontBytes;
}

const PAGE_DIMENSIONS: Record<PdfPageSize, [number, number]> = {
  a4: [595.28, 841.89],
  letter: [612, 792],
};

const MARGIN_X = 48;
const MARGIN_TOP = 52;
const MARGIN_BOTTOM = 54;
const BAR_COL_WIDTH = 36;

/** Light-theme section colours (print on white), mirroring `tokens.css`. */
const SECTION_HEX: Record<SectionColor, string> = {
  sand: '#6E675B',
  sky: '#1E6F9E',
  lime: '#557A17',
  amber: '#A06C00',
  rose: '#B0408A',
  coral: '#C2413E',
  sage: '#4A7A58',
  violet: '#6A4CC2',
  teal: '#16756A',
};

function hexToRgb(hex: string) {
  const clean = hex.replace('#', '');
  const r = Number.parseInt(clean.slice(0, 2), 16) / 255;
  const g = Number.parseInt(clean.slice(2, 4), 16) / 255;
  const b = Number.parseInt(clean.slice(4, 6), 16) / 255;
  return rgb(r, g, b);
}

/** Picks A4 vs US Letter from UI/browser locale (plan S09). */
export function defaultPdfPageSize(uiLanguage: string): PdfPageSize {
  if (uiLanguage.toLowerCase().startsWith('de')) return 'a4';
  const navLang = typeof globalThis.navigator !== 'undefined' ? globalThis.navigator.language : '';
  return navLang.toUpperCase() === 'EN-US' ? 'letter' : 'a4';
}

function formatBpmNumber(bpm: number): string {
  const rounded = Math.round(bpm * 100) / 100;
  if (Math.abs(rounded - Math.round(rounded)) < 1e-6) return String(Math.round(rounded));
  return rounded.toFixed(2).replace(/\.?0+$/, '');
}

function formatGridSummary(grid: Grid): string {
  const segments = tempoSegmentsOf(grid);
  let minBpm = Infinity;
  let maxBpm = -Infinity;
  for (const seg of segments) {
    minBpm = Math.min(minBpm, seg.bpm);
    maxBpm = Math.max(maxBpm, seg.bpm);
  }
  const minStr = formatBpmNumber(minBpm);
  const maxStr = formatBpmNumber(maxBpm);
  const bpmPart =
    segments.length > 1 && minStr !== maxStr ? `${minStr}–${maxStr} BPM` : `${minStr} BPM`;
  return `${bpmPart} · ${String(grid.beatsPerBar)}/${String(grid.beatUnit)}`;
}

async function fetchFontBytes(url: string): Promise<Uint8Array> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to load font asset (${String(res.status)}): ${url}`);
  }
  return new Uint8Array(await res.arrayBuffer());
}

async function loadFonts(override?: PdfFontBytes): Promise<PdfFontBytes> {
  if (override) return override;
  const [regular, semibold, mono] = await Promise.all([
    fetchFontBytes(regularFontUrl),
    fetchFontBytes(semiboldFontUrl),
    fetchFontBytes(monoFontUrl),
  ]);
  return { regular, semibold, mono };
}

/** Wraps `text` at spaces (or character boundaries for long tokens) to fit `maxWidth`. */
export function wrapText(
  text: string,
  font: PDFFont,
  fontSize: number,
  maxWidth: number,
): string[] {
  const trimmed = text.trimEnd();
  if (trimmed === '') return [''];
  if (font.widthOfTextAtSize(trimmed, fontSize) <= maxWidth) return [trimmed];

  const words = trimmed.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  const pushWrappedToken = (token: string) => {
    let chunk = '';
    for (const ch of token) {
      const candidate = chunk + ch;
      if (chunk !== '' && font.widthOfTextAtSize(candidate, fontSize) > maxWidth) {
        lines.push(chunk);
        chunk = ch;
      } else {
        chunk = candidate;
      }
    }
    if (chunk !== '') current = chunk;
  };

  for (const word of words) {
    const candidate = current === '' ? word : `${current} ${word}`;
    if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
      current = candidate;
    } else {
      if (current !== '') {
        lines.push(current);
        current = '';
      }
      if (font.widthOfTextAtSize(word, fontSize) <= maxWidth) {
        current = word;
      } else {
        pushWrappedToken(word);
      }
    }
  }
  if (current !== '') lines.push(current);
  return lines.length > 0 ? lines : [''];
}

/** Generates a printable PDF lyric sheet with embedded Atkinson Hyperlegible TTF fonts (plan D22, S09). */
export async function generateLyricsPdf(
  project: Project,
  options: PdfExportOptions,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  doc.setTitle(project.meta.title);
  if (project.meta.artist) doc.setAuthor(project.meta.artist);
  doc.setCreator('LWH (Lyrics Write Helper)');

  const bytes = await loadFonts(options.fonts);
  const regular = await doc.embedFont(bytes.regular, { subset: false });
  const semibold = await doc.embedFont(bytes.semibold, { subset: false });
  const mono = await doc.embedFont(bytes.mono, { subset: false });

  const [pageW, pageH] = PAGE_DIMENSIONS[options.pageSize];
  const contentWidth = pageW - MARGIN_X * 2;

  const inkDark = rgb(0.11, 0.106, 0.122);
  const fgMuted = rgb(0.34, 0.33, 0.36);
  const fgSubtle = rgb(0.45, 0.44, 0.47);
  const dividerColor = rgb(0.84, 0.835, 0.815);

  let page: PDFPage = doc.addPage([pageW, pageH]);
  let y = pageH - MARGIN_TOP;

  const ensureSpace = (needed: number) => {
    if (y - needed < MARGIN_BOTTOM) {
      page = doc.addPage([pageW, pageH]);
      y = pageH - MARGIN_TOP;
    }
  };

  // Document header: title, metadata, structure overview.
  const titleLines = wrapText(project.meta.title.trim() || 'LWH', semibold, 18, contentWidth);
  for (const line of titleLines) {
    ensureSpace(24);
    page.drawText(line, { x: MARGIN_X, y, size: 18, font: semibold, color: inkDark });
    y -= 23;
  }

  if (options.includeMetadata) {
    const metaParts: string[] = [];
    const artist = project.meta.artist?.trim();
    if (artist) metaParts.push(artist);
    if (project.grid) metaParts.push(formatGridSummary(project.grid));
    if (options.keyLabel?.trim()) metaParts.push(options.keyLabel.trim());
    metaParts.push(project.meta.songLanguage.toUpperCase());

    const metaText = metaParts.join(' · ');
    for (const line of wrapText(metaText, regular, 9.5, contentWidth)) {
      ensureSpace(14);
      page.drawText(line, { x: MARGIN_X, y, size: 9.5, font: regular, color: fgMuted });
      y -= 13;
    }

    if (project.sections.length > 0) {
      const overview = project.sections
        .map((s) => `${s.name.trim()} (${String(s.barCount)})`)
        .join(' · ');
      y -= 2;
      for (const line of wrapText(overview, mono, 8.5, contentWidth)) {
        ensureSpace(12);
        page.drawText(line, { x: MARGIN_X, y, size: 8.5, font: mono, color: fgSubtle });
        y -= 11.5;
      }
    }
  }

  y -= 4;
  page.drawLine({
    start: { x: MARGIN_X, y },
    end: { x: pageW - MARGIN_X, y },
    thickness: 0.75,
    color: dividerColor,
  });
  y -= 18;

  const lyricX = options.includeBarNumbers ? MARGIN_X + BAR_COL_WIDTH : MARGIN_X;
  const lyricWidth = pageW - MARGIN_X - lyricX;
  const lineHeight = 16;

  for (const section of project.sections) {
    const slots = sectionLineSlots(section);
    const rawLines = section.lyrics === '' ? [] : section.lyrics.split('\n');
    const wrappedRows = rawLines.map((line, index) => ({
      label: slots[index]?.label ?? '',
      rest: line.trim() === '',
      chunks: line.trim() === '' ? [''] : wrapText(line, regular, 10.5, lyricWidth),
    }));

    // Prevent orphan section headings: ensure heading + first line(s) fit together.
    const previewLines = wrappedRows
      .slice(0, 2)
      .reduce((sum, r) => sum + (r.rest ? 1 : r.chunks.length), 0);
    const minNeeded = 24 + (previewLines > 0 ? previewLines * lineHeight : 0);
    ensureSpace(Math.min(minNeeded, pageH - MARGIN_TOP - MARGIN_BOTTOM));

    const unit = section.barCount === 1 ? options.barsUnitOne : options.barsUnitOther;
    const spanText = project.grid
      ? (() => {
          const span = sectionSpanSec(project.grid, section);
          return `${String(section.barCount)} ${unit} · ${formatTime(span.startSec, options.locale)}–${formatTime(span.endSec, options.locale)}`;
        })()
      : `${String(section.barCount)} ${unit}`;

    page.drawRectangle({
      x: MARGIN_X,
      y: y - 1,
      width: 3,
      height: 11,
      color: hexToRgb(SECTION_HEX[sectionColorChoice(section.kind)]),
    });
    page.drawText(section.name.trim(), {
      x: MARGIN_X + 9,
      y,
      size: 11.5,
      font: semibold,
      color: inkDark,
    });
    const spanWidth = mono.widthOfTextAtSize(spanText, 8.5);
    page.drawText(spanText, {
      x: pageW - MARGIN_X - spanWidth,
      y: y + 1,
      size: 8.5,
      font: mono,
      color: fgSubtle,
    });
    y -= 20;

    for (const row of wrappedRows) {
      if (row.rest) {
        ensureSpace(12);
        if (options.includeBarNumbers && row.label) {
          page.drawText(row.label, {
            x: MARGIN_X,
            y,
            size: 8.5,
            font: mono,
            color: fgSubtle,
          });
        }
        y -= 12;
        continue;
      }

      row.chunks.forEach((chunk, chunkIdx) => {
        ensureSpace(lineHeight);
        if (chunkIdx === 0 && options.includeBarNumbers && row.label) {
          page.drawText(row.label, {
            x: MARGIN_X,
            y: y + 0.5,
            size: 8.5,
            font: mono,
            color: fgSubtle,
          });
        }
        page.drawText(chunk, {
          x: lyricX,
          y,
          size: 10.5,
          font: regular,
          color: inkDark,
        });
        y -= lineHeight;
      });
    }

    y -= 10;
  }

  // Second pass: footers with title and page numbers (`1 / N`).
  const pages = doc.getPages();
  const totalPages = pages.length;
  const footerTitle = project.meta.title.trim();
  pages.forEach((p, idx) => {
    const pageNumText = `${String(idx + 1)} / ${String(totalPages)}`;
    const numW = mono.widthOfTextAtSize(pageNumText, 8.5);
    p.drawText(footerTitle, {
      x: MARGIN_X,
      y: 28,
      size: 8.5,
      font: regular,
      color: fgSubtle,
    });
    p.drawText(pageNumText, {
      x: pageW - MARGIN_X - numW,
      y: 28,
      size: 8.5,
      font: mono,
      color: fgSubtle,
    });
  });

  return doc.save();
}
