import { describe, expect, it } from 'vitest';
import type { Project } from '@/lib/project/types';
import { formatLrcTimestamp, renderMockTextExport } from './text-export';

const SAMPLE_PROJECT: Project = {
  schemaVersion: 1,
  id: '00000000-0000-0000-0000-000000000009',
  meta: {
    title: 'Neon Rain',
    artist: 'LWH Demo',
    songLanguage: 'en',
    keywords: [],
    createdAt: '2026-12-10T00:00:00Z',
    modifiedAt: '2026-12-10T00:00:00Z',
  },
  audio: {
    path: 'beat.mp3',
    fileName: 'beat.mp3',
    hash: 'blake3:0000',
    durationSec: 125,
    sampleRate: 44100,
    channels: 2,
  },
  grid: {
    bpm: 120,
    beatsPerBar: 4,
    beatUnit: 4,
    firstDownbeatSec: 0.5,
    source: 'manual',
    locked: false,
    tempoSegments: [],
  },
  sections: [
    {
      id: 'intro',
      kind: 'intro',
      name: 'Intro',
      startBar: 0,
      barCount: 2,
      barsPerLine: 1,
      lyrics: '',
      timing: [],
    },
    {
      id: 'verse-1',
      kind: 'verse',
      name: 'Verse 1',
      startBar: 2,
      barCount: 4,
      barsPerLine: 1,
      lyrics: 'First line in the rain\n\nThird line with timing',
      timing: [{ line: 2, startSec: 9.25 }],
    },
  ],
  notes: '',
  orphanedLyrics: [],
  takes: [],
};

describe('text export (MockBackend parity with lwh-core)', () => {
  it('formats LRC timestamps with centisecond carry', () => {
    expect(formatLrcTimestamp(0)).toBe('[00:00.00]');
    expect(formatLrcTimestamp(59.996)).toBe('[01:00.00]');
  });

  it('renders TXT and Markdown with metadata and hard line breaks', () => {
    const txt = renderMockTextExport(
      SAMPLE_PROJECT,
      {
        format: 'txt',
        includeMetadata: true,
        includeEmptySections: true,
        includeSyllableCounts: false,
        includeBarCounts: true,
        includeRests: false,
        enhancedLrc: false,
        keyLabel: 'A minor',
        barsUnitOne: 'bar',
        barsUnitOther: 'bars',
      },
      '0.1.0',
    );
    expect(txt).toBe(
      [
        'Neon Rain',
        'LWH Demo · 120 BPM · 4/4 · A minor',
        '',
        '[Intro]',
        '',
        '[Verse 1]',
        'First line in the rain',
        '',
        'Third line with timing',
        '',
      ].join('\n'),
    );

    const md = renderMockTextExport(
      SAMPLE_PROJECT,
      {
        format: 'markdown',
        includeMetadata: true,
        includeEmptySections: true,
        includeSyllableCounts: false,
        includeBarCounts: true,
        includeRests: false,
        enhancedLrc: false,
        keyLabel: 'A minor',
        barsUnitOne: 'bar',
        barsUnitOther: 'bars',
      },
      '0.1.0',
    );
    expect(md).toBe(
      [
        '# Neon Rain',
        '',
        'LWH Demo · 120 BPM · 4/4 · A minor',
        '',
        '## Intro · 2 bars',
        '',
        '## Verse 1 · 4 bars',
        '',
        'First line in the rain',
        '',
        'Third line with timing',
        '',
      ].join('\n'),
    );
  });

  it('renders plain and enhanced LRC matching Rust timing', () => {
    const plain = renderMockTextExport(
      SAMPLE_PROJECT,
      {
        format: 'lrc',
        includeMetadata: true,
        includeEmptySections: true,
        includeSyllableCounts: false,
        includeBarCounts: true,
        includeRests: false,
        enhancedLrc: false,
        barsUnitOne: 'bar',
        barsUnitOther: 'bars',
      },
      '0.1.0',
    );
    expect(plain).toContain(
      '[00:04.50] First line in the rain\n[00:09.25] Third line with timing\n',
    );

    const enhanced = renderMockTextExport(
      SAMPLE_PROJECT,
      {
        format: 'lrc',
        includeMetadata: true,
        includeEmptySections: true,
        includeSyllableCounts: false,
        includeBarCounts: true,
        includeRests: true,
        enhancedLrc: true,
        barsUnitOne: 'bar',
        barsUnitOther: 'bars',
      },
      '0.1.0',
    );
    expect(enhanced).toContain('[00:06.50]\n');
    expect(enhanced).toContain(
      '[00:04.50] <00:04.50>First <00:04.90>line <00:05.30>in <00:05.70>the <00:06.10>rain',
    );
  });

  it('appends syllable counts to non-empty TXT lines (same fixtures as Rust)', () => {
    const project: Project = {
      ...SAMPLE_PROJECT,
      sections: SAMPLE_PROJECT.sections.map((section, index) =>
        index === 1
          ? { ...section, lyrics: 'First line in the rain\n   \nThird line with timing' }
          : section,
      ),
    };
    const txt = renderMockTextExport(
      project,
      {
        format: 'txt',
        includeMetadata: false,
        includeEmptySections: true,
        includeSyllableCounts: true,
        includeBarCounts: true,
        includeRests: false,
        enhancedLrc: false,
        barsUnitOne: 'bar',
        barsUnitOther: 'bars',
      },
      '0.1.0',
    );
    expect(txt).toContain('First line in the rain (5)\n');
    expect(txt).toContain('\n\nThird line with timing (5)\n');
    expect(txt).not.toContain('(0)');
  });

  it('puts syllable counts before Markdown hard breaks (same fixtures as Rust)', () => {
    const project: Project = {
      ...SAMPLE_PROJECT,
      sections: SAMPLE_PROJECT.sections.map((section, index) =>
        index === 1
          ? {
              ...section,
              lyrics: 'First line in the rain\nThird line with timing\n\nFirst line in the rain',
            }
          : section,
      ),
    };
    const md = renderMockTextExport(
      project,
      {
        format: 'markdown',
        includeMetadata: false,
        includeEmptySections: true,
        includeSyllableCounts: true,
        includeBarCounts: true,
        includeRests: false,
        enhancedLrc: false,
        barsUnitOne: 'bar',
        barsUnitOther: 'bars',
      },
      '0.1.0',
    );
    expect(md).toContain('First line in the rain (5)  \nThird line with timing (5)\n\n');
    expect(md).toContain('\nFirst line in the rain (5)\n');
    expect(md).not.toContain('(0)');
  });

  it('counts a German fixture line like the Rust engine', () => {
    const project: Project = {
      ...SAMPLE_PROJECT,
      meta: { ...SAMPLE_PROJECT.meta, songLanguage: 'de' },
      sections: SAMPLE_PROJECT.sections.map((section, index) =>
        index === 1 ? { ...section, lyrics: 'Und die Nacht ist lang' } : section,
      ),
    };
    const txt = renderMockTextExport(
      project,
      {
        format: 'txt',
        includeMetadata: false,
        includeEmptySections: true,
        includeSyllableCounts: true,
        includeBarCounts: true,
        includeRests: false,
        enhancedLrc: false,
        barsUnitOne: 'bar',
        barsUnitOther: 'bars',
      },
      '0.1.0',
    );
    expect(txt).toContain('Und die Nacht ist lang (5)\n');
  });
});
