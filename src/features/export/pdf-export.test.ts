import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import monoFontDataUrl from '@/assets/fonts/AtkinsonHyperlegibleMono-Regular.ttf?inline';
import regularFontDataUrl from '@/assets/fonts/AtkinsonHyperlegibleNext-Regular.ttf?inline';
import semiboldFontDataUrl from '@/assets/fonts/AtkinsonHyperlegibleNext-SemiBold.ttf?inline';
import { createDemoProject } from '@/lib/demo/demo-project';
import { defaultPdfPageSize, generateLyricsPdf, type PdfFontBytes } from './pdf-export';

function decodeDataUrl(dataUrl: string): Uint8Array {
  const base64 = dataUrl.split(',')[1] ?? '';
  const bin = globalThis.atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

function loadLocalFonts(): PdfFontBytes {
  return {
    regular: decodeDataUrl(regularFontDataUrl),
    semibold: decodeDataUrl(semiboldFontDataUrl),
    mono: decodeDataUrl(monoFontDataUrl),
  };
}

describe('PDF export', () => {
  it('chooses A4 for German and honors locale', () => {
    expect(defaultPdfPageSize('de')).toBe('a4');
  });

  it('produces a valid multi-page PDF with umlauts, embedded fonts and page numbers', async () => {
    const fonts = loadLocalFonts();
    const project = createDemoProject();
    const longLyrics = Array.from(
      { length: 45 },
      (_, i) => `Zeile ${String(i + 1)}: Über den Straßen glänzt heißer Asphalt im Neonlicht`,
    ).join('\n');
    const verse = project.sections[1];
    if (!verse) throw new Error('expected verse section');
    project.sections[1] = {
      ...verse,
      barCount: 48,
      lyrics: longLyrics,
    };

    const bytes = await generateLyricsPdf(project, {
      pageSize: 'a4',
      includeMetadata: true,
      includeBarNumbers: true,
      locale: 'de',
      keyLabel: 'a-Moll',
      barsUnitOne: 'Takt',
      barsUnitOther: 'Takte',
      fonts,
    });

    const header = new TextDecoder('ascii').decode(bytes.slice(0, 5));
    expect(header).toBe('%PDF-');

    const loaded = await PDFDocument.load(bytes);
    expect(loaded.getPageCount()).toBeGreaterThanOrEqual(2);
    expect(loaded.getTitle()).toBe('Nachtlicht');
    const firstSize = loaded.getPage(0).getSize();
    expect(firstSize.width).toBeCloseTo(595.28, 1);
    expect(firstSize.height).toBeCloseTo(841.89, 1);
  });

  it('supports US Letter page size', async () => {
    const fonts = loadLocalFonts();
    const project = createDemoProject();
    const bytes = await generateLyricsPdf(project, {
      pageSize: 'letter',
      includeMetadata: false,
      includeBarNumbers: false,
      locale: 'en-US',
      barsUnitOne: 'bar',
      barsUnitOther: 'bars',
      fonts,
    });
    const loaded = await PDFDocument.load(bytes);
    const size = loaded.getPage(0).getSize();
    expect(size.width).toBeCloseTo(612, 1);
    expect(size.height).toBeCloseTo(792, 1);
  });
});
