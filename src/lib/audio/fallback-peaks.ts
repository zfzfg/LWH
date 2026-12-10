import type { Project, SectionKind } from '@/lib/project/types';

const ENERGY: Record<SectionKind, number> = {
  intro: 0.35,
  verse: 0.6,
  preChorus: 0.7,
  hook: 0.9,
  bridge: 0.45,
  drop: 1,
  outro: 0.3,
};

/** Small deterministic PRNG (mulberry32) so generated peaks never change. */
function prng(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Synthetic peaks (0…1 amplitude per bucket) following the project structure:
 * louder hooks, quiet intro/outro, a pulse on every beat. Used as the
 * timeline fallback while real peaks load (and by the demo). Lives outside
 * the demo data module so production code does not pull demo lyrics in
 * (plan S14b/B18).
 */
export function createFallbackPeaks(project: Project, buckets = 720): number[] {
  const random = prng(7);
  const grid = project.grid;
  const duration = project.audio.durationSec;
  if (!grid) return Array.from({ length: buckets }, () => 0.3);
  const beat = 60 / grid.bpm;
  const bar = beat * grid.beatsPerBar;
  return Array.from({ length: buckets }, (_, i) => {
    const t = (i / buckets) * duration;
    const barIndex = Math.floor((t - grid.firstDownbeatSec) / bar);
    const section = project.sections.find(
      (s) => barIndex >= s.startBar && barIndex < s.startBar + s.barCount,
    );
    const energy = section ? ENERGY[section.kind] : 0.15;
    const phase = (((t - grid.firstDownbeatSec) % beat) + beat) % beat;
    const pulse = Math.exp(-phase * 9);
    return Math.min(1, energy * (0.45 + 0.4 * pulse + 0.25 * random()));
  });
}
