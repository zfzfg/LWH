import type { Project, Section, SectionKind } from '@/lib/project/types';

/**
 * Demo project for the browser demo and the shell before audio import exists.
 * All lyrics are written for LWH (plan §4.2: no copyrighted texts).
 */
const SECTIONS: [SectionKind, string, number, string][] = [
  ['intro', 'Intro', 4, ''],
  [
    'verse',
    'Strophe 1',
    16,
    [
      'Neonlicht im Regen, die Stadt atmet leise',
      'ich zähl die Schritte mit, jeder Takt eine Reise',
      'Kopfhörer auf, und der Bass schiebt den Puls',
      'zwischen Fernweh und Fenstern verliert sich die Schuld',
      '',
      'Bahnsteig um zwei, nur die Tauben sind wach',
      'ich schreib meine Zeilen aufs nasse Dach',
    ].join('\n'),
  ],
  [
    'hook',
    'Hook',
    8,
    [
      'Wir sind Nachtlicht, wir brennen nicht aus',
      'halten den Takt, bis der Morgen uns raus',
      'Nachtlicht, wir laufen im Kreis',
      'und jede Runde klingt neu und leis',
    ].join('\n'),
  ],
  [
    'verse',
    'Strophe 2',
    16,
    [
      'Kaffee aus dem Automat, der Geschmack von Blech',
      'jede Silbe sitzt, jeder Reim hat Recht',
      'ich bau mir Brücken aus Worten und Zeit',
      'und der Beat sagt mir leise: Du bist so weit',
    ].join('\n'),
  ],
  ['hook', 'Hook', 8, ''],
  [
    'bridge',
    'Bridge',
    8,
    ['Und wenn alles still wird', 'hör ich nur den Kick', 'zwei, drei, vier – und zurück'].join(
      '\n',
    ),
  ],
  ['hook', 'Hook', 8, ''],
  ['outro', 'Outro', 4, ''],
];

function buildSections(): Section[] {
  let startBar = 0;
  return SECTIONS.map(([kind, name, barCount, lyrics], index) => {
    const section: Section = {
      id: `demo-section-${String(index + 1)}`,
      kind,
      name,
      startBar,
      barCount,
      barsPerLine: 1,
      lyrics,
      timing: [],
    };
    startBar += barCount;
    return section;
  });
}

const BPM = 92;
const INTRO_BPM = 104;
const INTRO_BARS = 4;
const BEATS_PER_BAR = 4;
const FIRST_DOWNBEAT = 0.52;

export function createDemoProject(options: { tempoMap?: boolean } = {}): Project {
  const sections = buildSections();
  const bars = sections.reduce((sum, s) => sum + s.barCount, 0);
  const introEndSec = FIRST_DOWNBEAT + (INTRO_BARS * BEATS_PER_BAR * 60) / INTRO_BPM;
  const tempoSegments = options.tempoMap
    ? [
        { startBar: 0, bpm: INTRO_BPM, startSec: FIRST_DOWNBEAT },
        { startBar: INTRO_BARS, bpm: BPM, startSec: Number(introEndSec.toFixed(4)) },
      ]
    : [];
  const durationSec = options.tempoMap
    ? introEndSec + ((bars - INTRO_BARS) * BEATS_PER_BAR * 60) / BPM + 1.8
    : FIRST_DOWNBEAT + (bars * BEATS_PER_BAR * 60) / BPM + 1.8;
  return {
    schemaVersion: 1,
    id: 'demo-project',
    meta: {
      title: 'Nachtlicht',
      artist: 'LWH Demo',
      songLanguage: 'de',
      mood: 'nachdenklich',
      theme: 'Stadt bei Nacht',
      keywords: ['Regen', 'Bahnsteig', 'Neon'],
      createdAt: '2026-12-01T20:00:00Z',
      modifiedAt: '2026-12-09T12:00:00Z',
    },
    audio: {
      path: '/demo/nachtlicht-beat.wav',
      fileName: 'nachtlicht-beat.wav',
      hash: 'blake3:demo',
      durationSec,
      sampleRate: 44100,
      channels: 2,
    },
    grid: {
      bpm: options.tempoMap ? INTRO_BPM : BPM,
      beatsPerBar: BEATS_PER_BAR,
      beatUnit: 4,
      firstDownbeatSec: FIRST_DOWNBEAT,
      source: 'analysis',
      locked: false,
      tempoSegments,
    },
    sections,
    notes: 'Hook vielleicht eine Oktave höher?\nBridge: Kick allein, dann alles zurück.',
    orphanedLyrics: [],
    takes: [
      {
        id: 'demo-take-1',
        name: 'Take 1',
        fileName: 'demo-take-01.wav',
        startSec: FIRST_DOWNBEAT + INTRO_BARS * BEATS_PER_BAR * (60 / BPM),
        durationSec: 8,
        sampleRate: 48000,
        channels: 1,
        createdAt: '2026-12-09T12:05:00Z',
        muted: false,
        solo: false,
        volume: 0.9,
        offsetMs: 0,
      },
    ],
  };
}

const ENERGY: Record<SectionKind, number> = {
  intro: 0.35,
  verse: 0.6,
  preChorus: 0.7,
  hook: 0.9,
  bridge: 0.45,
  drop: 1,
  outro: 0.3,
};

/** Small deterministic PRNG (mulberry32) so the demo waveform never changes. */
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
 * Synthetic peaks (0…1 amplitude per bucket) that follow the demo structure:
 * louder hooks, quiet intro/outro, a pulse on every beat.
 */
export function createDemoPeaks(project: Project, buckets = 720): number[] {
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
