import type { ExportTextOptions } from '@/lib/backend/bindings';
import { analyzeLineHeuristic } from '@/lib/phonetics/heuristic-syllables';
import { tempoSegmentsOf, type Grid, type Project } from '@/lib/project/types';
import { timingMapFor, wordTimings } from '@/lib/timing/timing-engine';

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

function metadataLine(project: Project, keyLabel?: string | null): string | null {
  const parts: string[] = [];
  const artist = project.meta.artist?.trim();
  if (artist) parts.push(artist);
  if (project.grid) parts.push(formatGridSummary(project.grid));
  const key = keyLabel?.trim();
  if (key) parts.push(key);
  return parts.length > 0 ? parts.join(' · ') : null;
}

export function formatLrcTimestamp(sec: number): string {
  const totalCs = Math.round(Math.max(0, sec) * 100);
  const mins = Math.floor(totalCs / 6000);
  const secs = Math.floor((totalCs % 6000) / 100);
  const cs = totalCs % 100;
  return `[${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(cs).padStart(2, '0')}]`;
}

function formatEnhancedWordTimestamp(sec: number): string {
  const totalCs = Math.round(Math.max(0, sec) * 100);
  const mins = Math.floor(totalCs / 6000);
  const secs = Math.floor((totalCs % 6000) / 100);
  const cs = totalCs % 100;
  return `<${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(cs).padStart(2, '0')}>`;
}

function formatLrcLength(sec: number): string {
  const totalS = Math.round(Math.max(0, sec));
  const mins = Math.floor(totalS / 60);
  const secs = totalS % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function sanitizeLrcTag(text: string): string {
  return text
    .replace(/[\r\n]/g, ' ')
    .replaceAll('[', '')
    .replaceAll(']', '')
    .trim();
}

/** Browser-demo mirror of `lwh_core::export` (Rust handles desktop exports). */
export function renderMockTextExport(
  project: Project,
  options: ExportTextOptions,
  appVersion: string,
): string {
  if (options.format === 'txt') {
    const lines: string[] = [project.meta.title.trim()];
    if (options.includeMetadata) {
      const meta = metadataLine(project, options.keyLabel);
      if (meta) lines.push(meta);
    }
    for (const section of project.sections) {
      if (!options.includeEmptySections && section.lyrics.trim() === '') continue;
      lines.push('');
      lines.push(`[${section.name.trim()}]`);
      if (section.lyrics !== '') {
        for (const line of section.lyrics.split('\n')) {
          const trimmed = line.trimEnd();
          lines.push(
            options.includeSyllableCounts && line.trim() !== ''
              ? `${trimmed} (${String(analyzeLineHeuristic(project.meta.songLanguage, line).syllables)})`
              : trimmed,
          );
        }
      }
    }
    return `${lines.join('\n')}\n`;
  }

  if (options.format === 'markdown') {
    const lines: string[] = [`# ${project.meta.title.trim()}`];
    if (options.includeMetadata) {
      const meta = metadataLine(project, options.keyLabel);
      if (meta) {
        lines.push('');
        lines.push(meta);
      }
    }
    for (const section of project.sections) {
      if (!options.includeEmptySections && section.lyrics.trim() === '') continue;
      lines.push('');
      const unit = section.barCount === 1 ? options.barsUnitOne : options.barsUnitOther;
      const heading = options.includeBarCounts
        ? `## ${section.name.trim()} · ${String(section.barCount)} ${unit}`
        : `## ${section.name.trim()}`;
      lines.push(heading);
      if (section.lyrics !== '') {
        lines.push('');
        const secLines = section.lyrics.split('\n');
        secLines.forEach((raw, idx) => {
          const trimmed = raw.trimEnd();
          if (trimmed === '') {
            lines.push('');
          } else {
            const nextNonEmpty = (secLines[idx + 1]?.trim() ?? '') !== '';
            const rendered = options.includeSyllableCounts
              ? `${trimmed} (${String(analyzeLineHeuristic(project.meta.songLanguage, raw).syllables)})`
              : trimmed;
            lines.push(nextNonEmpty ? `${rendered}  ` : rendered);
          }
        });
      }
    }
    return `${lines.join('\n')}\n`;
  }

  // LRC
  if (!project.grid) {
    throw new Error('LRC export requires a beat grid');
  }
  const out: string[] = [`[ti:${sanitizeLrcTag(project.meta.title)}]`];
  const artist = project.meta.artist ? sanitizeLrcTag(project.meta.artist) : '';
  if (artist) out.push(`[ar:${artist}]`);
  out.push(`[length:${formatLrcLength(project.audio.durationSec)}]`);
  out.push('[re:LWH]');
  out.push(`[ve:${sanitizeLrcTag(appVersion)}]`);

  const map = timingMapFor(project);
  let emittedBody = false;
  for (const line of map.lines) {
    if (line.rest) {
      if (!options.includeRests) continue;
      if (!emittedBody) {
        out.push('');
        emittedBody = true;
      }
      out.push(formatLrcTimestamp(line.startSec));
      continue;
    }
    if (!emittedBody) {
      out.push('');
      emittedBody = true;
    }
    const tag = formatLrcTimestamp(line.startSec);
    if (options.enhancedLrc) {
      const analyzed = analyzeLineHeuristic(project.meta.songLanguage, line.text);
      const timed = wordTimings(line, analyzed.words);
      if (timed.length === 0) {
        out.push(`${tag} ${line.text.trim()}`);
      } else {
        const wordStr = timed
          .map(
            (w) => `${formatEnhancedWordTimestamp(w.startSec)}${line.text.slice(w.start, w.end)}`,
          )
          .join(' ');
        out.push(`${tag} ${wordStr}`);
      }
    } else {
      out.push(`${tag} ${line.text.trim()}`);
    }
  }
  return `${out.join('\n')}\n`;
}
