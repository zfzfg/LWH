import type { Grid, Project, Section, SectionKind } from '@/lib/project/types';
import { validateGrid } from '@/lib/project/validation';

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
  const grid: Grid = {
    bpm: options.tempoMap ? INTRO_BPM : BPM,
    beatsPerBar: BEATS_PER_BAR,
    beatUnit: 4,
    firstDownbeatSec: FIRST_DOWNBEAT,
    source: 'analysis',
    locked: false,
    tempoSegments,
  };
  // Fixture guard: demo mode also runs in production, so a rotted grid
  // must fail loudly here instead of propagating silently (see validation.ts).
  const gridError = validateGrid(grid);
  if (gridError) {
    throw new Error(`createDemoProject: ${gridError}`);
  }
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
    grid,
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

// The synthetic-peaks generator lives in `lib/audio/fallback-peaks` (used by
// the production timeline as a loading fallback) and is re-exported here for
// the demo/tests (plan S14b/B18).
export { createFallbackPeaks as createDemoPeaks } from '@/lib/audio/fallback-peaks';
