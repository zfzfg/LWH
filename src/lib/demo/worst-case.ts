import type {
  AiProviderConfig,
  AudioDeviceInfo,
  InputDeviceInfo,
  RecentProjectEntry,
} from '@/lib/backend/types';
import type { Project, Section, SectionKind } from '@/lib/project/types';
import { createDemoProject } from './demo-project';

/**
 * Worst-case demo data for text-fit and edge-case checks (plan S14e, reused by
 * S16): very long names, long lines, many sections, emoji/CJK, long device
 * names and model ids. Loaded only by the browser demo (`?demo=worst`), never
 * part of the production bundle. All texts are written for LWH (no
 * copyrighted lyrics, plan §4.2).
 */

const LONG_WORD = 'Donaudampfschifffahrtsgesellschaftskapitänsmützenabzeichen';

const LONG_LINES = [
  'Ich lauf durch die Straßen, bis die Laternen ausgehen und der Morgen mir leise sagt, dass jeder Schritt zählt',
  `${LONG_WORD} glänzt im Regen`,
  'Kurz.',
  'Zwischen 🌧️ und 🌙 schreib ich Zeilen, die keiner versteht – außer dir',
  '夜の街で、ビートに合わせて言葉を探す',
  'وفي منتصف الليل أكتب على الإيقاع (RTL-Testzeile für S16)',
  '',
  'and sometimes the verse just keeps going and going because the flow refuses to stop at the end of the bar',
].join('\n');

const SECTION_SPECS: [SectionKind, string, number][] = [
  ['intro', 'Intro (instrumental, mit gesprochenem Sample und Vinyl-Knistern)', 4],
  ['verse', 'Strophe 1 – die lange Erzählstrophe ohne Atempause', 16],
  ['preChorus', 'Pre-Chorus mit Doppelreim und Anlauf zur Hook', 4],
  ['hook', 'Hook 🔥 (Version B, eine Oktave höher)', 8],
  ['verse', 'サビ前のヴァース', 8],
  ['bridge', 'Bridge: nur Kick, Stimme und Hall', 4],
  ['drop', 'Drop', 2],
  ['outro', 'Outro – langsames Ausblenden bis zur völligen Stille', 4],
];

function buildSections(): Section[] {
  const sections: Section[] = [];
  let startBar = 0;
  // 3 rounds of the spec = 24 sections, the second and third rounds shorter.
  for (let round = 0; round < 3; round++) {
    for (const [kind, name, barCount] of SECTION_SPECS) {
      const index = sections.length;
      sections.push({
        id: `worst-section-${String(index + 1)}`,
        kind,
        name: round === 0 ? name : `${name} (${String(round + 1)})`,
        startBar,
        barCount,
        barsPerLine: kind === 'drop' ? 0.5 : 1,
        lyrics: kind === 'intro' || kind === 'drop' ? '' : LONG_LINES,
        timing: [],
      });
      startBar += barCount;
    }
  }
  return sections;
}

/** The worst-case project: long title/meta, 24 sections, long lines, takes. */
export function createWorstCaseProject(): Project {
  // The grid is inherited unchanged from `createDemoProject`, which
  // assert-validates it with `validateGrid` (see `validation.ts` header).
  const base = createDemoProject();
  const sections = buildSections();
  const bars = sections.reduce((sum, s) => sum + s.barCount, 0);
  const bpm = base.grid?.bpm ?? 92;
  const durationSec = (base.grid?.firstDownbeatSec ?? 0) + (bars * 4 * 60) / bpm + 1.8;
  return {
    ...base,
    id: 'worst-case-project',
    meta: {
      ...base.meta,
      title:
        'Mitternachtsspaziergang durch die verregneten Straßen von Neukölln (Extended Remix) 🌧️',
      artist: 'Die außergewöhnlich lange Künstlerbezeichnung feat. 夜の街 & Gäste',
      mood: 'nachdenklich, melancholisch, aber mit Hoffnung am Ende jeder Strophe',
      theme: 'Großstadt bei Nacht, Abschied und Neuanfang',
      keywords: ['Regen', 'Bahnsteig', 'Neon', LONG_WORD, '夜', '🌙', 'Fernweh'],
    },
    audio: {
      ...base.audio,
      path: 'C:/Users/Musikerin/Documents/Beats/2026/Sehr langer Ordnername mit Umlauten äöü/Mitternachtsspaziergang Instrumental (final_v12_wirklich_final).wav',
      fileName: 'Mitternachtsspaziergang Instrumental (final_v12_wirklich_final).wav',
      durationSec,
    },
    sections,
    notes: `${LONG_WORD}\nHook vielleicht eine Oktave höher? Bridge: Kick allein, dann alles zurück. 🌧️ 夜の街`,
    orphanedLyrics: [
      {
        fromSectionName: 'Strophe 4 – gelöscht, weil sie zu lang war und niemand sie singen wollte',
        text: LONG_LINES,
        removedAt: '2026-12-09T12:00:00Z',
      },
    ],
    takes: base.takes.map((take) => ({
      ...take,
      name: 'Take 1 – erster Versuch mit Erkältung, nur als Referenz behalten',
    })),
  };
}

/** Long recent-project entries (one missing on disk). */
export const WORST_CASE_RECENTS: RecentProjectEntry[] = [
  {
    path: 'C:/Users/Musikerin/Documents/Songs/2026/Mitternachtsspaziergang durch die verregneten Straßen.lwh',
    title: 'Mitternachtsspaziergang durch die verregneten Straßen von Neukölln (Extended Remix) 🌧️',
    modifiedAt: '2026-12-09T22:15:00Z',
    exists: true,
  },
  {
    path: `D:/Sehr/tief/verschachtelte/Ordnerstruktur/mit/vielen/Ebenen/${LONG_WORD}.lwh`,
    title: LONG_WORD,
    modifiedAt: '2026-12-01T10:00:00Z',
    exists: true,
  },
  {
    path: 'C:/Users/Musikerin/Music/夜の街/夜の街で.lwh',
    title: '夜の街で – Tokio bei Nacht',
    modifiedAt: '2026-11-20T08:30:00Z',
    exists: false,
  },
  {
    path: 'C:/Songs/a.lwh',
    title: 'A',
    modifiedAt: '2026-11-02T08:30:00Z',
    exists: true,
  },
];

export const WORST_CASE_OUTPUT_DEVICES: AudioDeviceInfo[] = [
  {
    id: 'worst-out-1',
    name: 'Lautsprecher (Realtek(R) High Definition Audio mit einem außergewöhnlich langen Treibernamen)',
    isDefault: true,
  },
  {
    id: 'worst-out-2',
    name: 'Kopfhörer (Focusrite Scarlett 18i20 3rd Gen USB Audio Interface – Ausgänge 3+4)',
    isDefault: false,
  },
];

export const WORST_CASE_INPUT_DEVICES: InputDeviceInfo[] = [
  {
    id: 'worst-in-1',
    name: 'Mikrofonarray (Intel® Smart Sound Technologie für digitale Mikrofone, Kanal 1/2)',
    isDefault: true,
  },
  {
    id: 'worst-in-2',
    name: 'Line-In (Focusrite Scarlett 18i20 3rd Gen USB Audio Interface – Eingang 1)',
    isDefault: false,
  },
];

/**
 * Mock take files of the worst-case project (S16/B37): mirror of
 * `mockTakesDir('worst-case-project', null)` + the demo take file name.
 * `demo.test.ts` guards this against the mock's own resolution.
 */
export const WORST_CASE_TAKE_FILES: string[] = [
  '(demo)/user/takes/worst-case-project/demo-take-01.wav',
];

export const WORST_CASE_AUDIO_PATH =
  'C:/Users/Musikerin/Documents/Beats/Mitternachtsspaziergang Instrumental mit sehr langem Dateinamen (final_v12_wirklich_final) 🌧️.mp3';

export const WORST_CASE_AI_PROVIDER: AiProviderConfig = {
  id: 'worst-provider',
  kind: 'openaiCompatible',
  name: 'Experiential Labs – Qwen ohne Filter (kostenlos, stark gedrosselt)',
  baseUrl: 'http://localhost:11434/v1',
  model: 'qwen4-35b-a3b-uncensored:free-long-context-preview-2026-12-10',
  temperature: 0.7,
};
