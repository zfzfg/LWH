import { describe, expect, it } from 'vitest';
import { createDemoProject } from '@/lib/demo/demo-project';
import { buildAiRequest, lastWordOfLine, type AiCursor } from './context';

function firstSection(): NonNullable<ReturnType<typeof createDemoProject>['sections'][number]> {
  const section = createDemoProject().sections[0];
  if (!section) throw new Error('demo project has no sections');
  return section;
}

function demoCursor(overrides: Partial<AiCursor> = {}): AiCursor {
  const project = createDemoProject();
  const section = project.sections.find((s) => s.kind === 'verse') ?? firstSection();
  return {
    section,
    lineIndex: 1,
    lineText: section.lyrics.split('\n')[1] ?? '',
    word: null,
    ...overrides,
  };
}

describe('buildAiRequest (S12)', () => {
  it('derives the syllable target from grid and flow target', () => {
    const project = createDemoProject();
    const request = buildAiRequest({
      project,
      cursor: demoCursor(),
      task: 'nextLine',
      providerId: 'p1',
      flowTarget: 'normal',
    });
    // 4/4 at 1 bar/line, normal ≈ 3 syllables per beat → 12.
    expect(request.targetSyllables).toBe(12);
    const double = buildAiRequest({
      project,
      cursor: demoCursor(),
      task: 'nextLine',
      providerId: 'p1',
      flowTarget: 'double',
    });
    expect(double.targetSyllables).toBe(16);
  });

  it('rhymes the next line on the previous line’s last word', () => {
    const project = createDemoProject();
    const base = firstSection();
    const section = { ...base, lyrics: 'Die Nacht ist kalt und fern\nZweite Zeile' };
    const request = buildAiRequest({
      project,
      cursor: {
        section,
        lineIndex: 1,
        lineText: 'Zweite Zeile',
        word: null,
      },
      task: 'nextLine',
      providerId: 'p1',
      flowTarget: 'normal',
    });
    expect(request.rhymeTarget).toBe('fern');
    expect(request.contextLines).toEqual(['Die Nacht ist kalt und fern']);
    expect(request.currentLine).toBeUndefined();
  });

  it('carries current line and target word for complete/rewrite/rhymes', () => {
    const project = createDemoProject();
    const cursor = demoCursor({ lineText: 'Ich lauf allein', word: 'allein' });
    const complete = buildAiRequest({
      project,
      cursor,
      task: 'completeLine',
      providerId: 'p1',
      flowTarget: 'normal',
    });
    expect(complete.currentLine).toBe('Ich lauf allein');
    const rhymes = buildAiRequest({
      project,
      cursor,
      task: 'rhymesInContext',
      providerId: 'p1',
      flowTarget: 'normal',
      rhymeCandidates: ['allein', 'gemein'],
    });
    expect(rhymes.targetWord).toBe('allein');
    expect(rhymes.rhymeTarget).toBe('allein');
    expect(rhymes.rhymeCandidates).toEqual(['allein', 'gemein']);
    expect(rhymes.targetSyllables).toBeUndefined();
  });

  it('falls back to the previous line’s syllables without a grid', () => {
    const project = { ...createDemoProject(), grid: null };
    const request = buildAiRequest({
      project,
      cursor: demoCursor(),
      task: 'nextLine',
      providerId: 'p1',
      flowTarget: 'normal',
      previousLineSyllables: 9,
    });
    expect(request.targetSyllables).toBe(9);
  });

  it('extracts the last word of a line', () => {
    expect(lastWordOfLine('Die Nacht ist kalt und fern')).toBe('fern');
    expect(lastWordOfLine('  …')).toBeNull();
    expect(lastWordOfLine('rollin’ home!')).toBe('home');
  });

  it('sends the bar layout and the previous section for the context analysis (S15)', () => {
    const project = createDemoProject();
    const index = project.sections.findIndex((s, i) => i > 0 && s.lyrics.trim() !== '');
    const section = project.sections[index];
    if (!section) throw new Error('demo project needs a second section with lyrics');
    const request = buildAiRequest({
      project,
      cursor: { section, lineIndex: 0, lineText: '', word: null },
      task: 'nextLine',
      providerId: 'p1',
      flowTarget: 'normal',
    });
    expect(request.sectionStartBar).toBe(section.startBar);
    expect(request.barsPerLine).toBe(section.barsPerLine);
    expect(request.beatsPerBar).toBe(project.grid?.beatsPerBar);
    expect(request.contextStartLine).toBe(0);
    const previous = project.sections[index - 1];
    const previousLines = (previous?.lyrics ?? '').split('\n').filter((l) => l.trim() !== '');
    expect(request.previousSectionLines).toEqual(previousLines.slice(-4));
    if (previousLines.length > 0) expect(request.previousSectionName).toBe(previous?.name);
  });
});
