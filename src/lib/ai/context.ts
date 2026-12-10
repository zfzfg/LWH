import type { AiRunRequest, AiTask } from '@/lib/backend/types';
import type { FlowTarget } from '@/lib/backend/bindings';
import { FLOW_TARGET_PER_BEAT } from '@/lib/rhyme/flow';
import type { Project, Section } from '@/lib/project/types';

/** Where the cursor sits inside a section (0-based line index). */
export interface AiCursor {
  section: Section;
  /** 0-based index of the cursor line inside the section lyrics. */
  lineIndex: number;
  /** Text of the cursor line. */
  lineText: string;
  /** Word under the cursor (for `rhymesInContext`), if any. */
  word?: string | null;
}

export interface BuildAiRequestInput {
  project: Project;
  cursor: AiCursor;
  task: AiTask;
  providerId: string;
  flowTarget: FlowTarget;
  /** Syllables of the previous line (target fallback without a grid). */
  previousLineSyllables?: number | null;
  /** Rhyme scheme letters of the section (prompt context, S11 analysis). */
  rhymeScheme?: string | null;
  /** Local rhyme candidates (`rhymesInContext`). */
  rhymeCandidates?: string[];
  customPrompt?: string;
  temperature?: number;
}

/** Last word-like token of a line (letters/digits/apostrophes), if any. */
export function lastWordOfLine(line: string): string | null {
  const matches = line.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu);
  return matches?.at(-1) ?? null;
}

/**
 * Target syllables of the next line: flow target × beats per line under the
 * grid (plan S12), otherwise the previous line's count.
 */
export function targetSyllablesFor(input: BuildAiRequestInput): number | undefined {
  if (input.task === 'rhymesInContext') return undefined;
  const grid = input.project.grid;
  if (grid) {
    const perBeat = FLOW_TARGET_PER_BEAT[input.flowTarget];
    return Math.max(1, Math.round(perBeat * input.cursor.section.barsPerLine * grid.beatsPerBar));
  }
  return input.previousLineSyllables ?? undefined;
}

/** Builds the `ai_run` request from project + cursor state (pure, tested). */
export function buildAiRequest(input: BuildAiRequestInput): AiRunRequest {
  const { project, cursor, task } = input;
  const lines = cursor.section.lyrics.split('\n');
  const before = lines.slice(0, cursor.lineIndex);
  const contextLines = before.slice(-8);
  // Context analysis in Rust (S15): bars, syllables, scheme and devices of
  // these lines; the previous section adds text context at a section start.
  const sectionIndex = project.sections.findIndex((s) => s.id === cursor.section.id);
  const previousSection = sectionIndex > 0 ? project.sections[sectionIndex - 1] : undefined;
  const previousSectionLines =
    previousSection && contextLines.filter((line) => line.trim() !== '').length < 4
      ? previousSection.lyrics
          .split('\n')
          .filter((line) => line.trim() !== '')
          .slice(-4)
      : [];
  const previousLine = [...before].reverse().find((line) => line.trim() !== '');

  let rhymeTarget: string | null = null;
  if (task === 'nextLine' || task === 'completeLine' || task === 'rewriteLine') {
    rhymeTarget = previousLine ? lastWordOfLine(previousLine) : null;
  } else if (task === 'rhymesInContext') {
    rhymeTarget = cursor.word ?? null;
  }

  const target = targetSyllablesFor(input);
  return {
    requestId: '',
    task,
    language: project.meta.songLanguage,
    providerId: input.providerId,
    ...(input.temperature !== undefined ? { temperature: input.temperature } : {}),
    ...(input.customPrompt ? { customPrompt: input.customPrompt } : {}),
    ...(task === 'completeLine' || task === 'rewriteLine' ? { currentLine: cursor.lineText } : {}),
    ...(task === 'rhymesInContext' && cursor.word ? { targetWord: cursor.word } : {}),
    ...(rhymeTarget ? { rhymeTarget } : {}),
    ...(target !== undefined ? { targetSyllables: target } : {}),
    contextLines,
    sectionKind: cursor.section.kind,
    sectionName: cursor.section.name,
    title: project.meta.title,
    ...(project.meta.artist ? { artist: project.meta.artist } : {}),
    ...(project.meta.mood ? { mood: project.meta.mood } : {}),
    ...(project.meta.theme ? { theme: project.meta.theme } : {}),
    keywords: project.meta.keywords,
    ...(input.rhymeScheme ? { rhymeScheme: input.rhymeScheme } : {}),
    rhymeCandidates: input.rhymeCandidates ?? [],
    sectionStartBar: cursor.section.startBar,
    barsPerLine: cursor.section.barsPerLine,
    ...(project.grid ? { beatsPerBar: project.grid.beatsPerBar } : {}),
    contextStartLine: before.length - contextLines.length,
    previousSectionLines,
    ...(previousSectionLines.length > 0 && previousSection
      ? { previousSectionName: previousSection.name }
      : {}),
  };
}
