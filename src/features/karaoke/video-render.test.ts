import { describe, expect, it } from 'vitest';
import { createDemoProject } from '@/lib/demo/demo-project';
import { analyzeLineHeuristic } from '@/lib/phonetics/heuristic-syllables';
import { barStartSec, type Project } from '@/lib/project/types';
import { timingMapFor } from '@/lib/timing/timing-engine';
import { buildKaraokeItems, segmentsForItems } from './karaoke-model';
import { KaraokeVideoRenderer, type KaraokeVideoTexts } from './video-render';

const TEXTS: KaraokeVideoTexts = {
  preRoll: 'Pre-roll',
  barOf: (bar, total) => `Bar ${String(bar)} / ${String(total)}`,
  pause: (bars) => `Rest · ${String(bars)} bar${bars === 1 ? '' : 's'}`,
};

interface FakeCtx {
  ctx: CanvasRenderingContext2D;
  fillTexts: [string, number, number][];
  fillRects: [number, number, number, number][];
}

const noop = (): void => undefined;

function makeFakeCtx(width: number, height: number): FakeCtx {
  const fillTexts: [string, number, number][] = [];
  const fillRects: [number, number, number, number][] = [];
  let font = '';
  const fontPx = () => Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? 16);
  const ctx = {
    canvas: { width, height },
    get font() {
      return font;
    },
    set font(value: string) {
      font = value;
    },
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    globalAlpha: 1,
    textAlign: 'left',
    measureText: (text: string) => ({ width: text.length * fontPx() * 0.5 }),
    fillText: (text: string, x: number, y: number) => {
      fillTexts.push([text, x, y]);
    },
    fillRect: (x: number, y: number, w: number, h: number) => {
      fillRects.push([x, y, w, h]);
    },
    beginPath: noop,
    arc: noop,
    stroke: noop,
    fill: noop,
    save: noop,
    restore: noop,
    clip: noop,
    rect: noop,
  } as unknown as CanvasRenderingContext2D;
  return { ctx, fillTexts, fillRects };
}

function sceneFor(project: Project, timeSec: number) {
  const items = buildKaraokeItems(timingMapFor(project));
  const language = project.meta.songLanguage;
  const segments = segmentsForItems(items, (text) => analyzeLineHeuristic(language, text).words);
  return { project, items, segments, timeSec, texts: TEXTS };
}

describe('KaraokeVideoRenderer', () => {
  it('draws background, header and the current line with next lines', () => {
    const project = createDemoProject();
    const grid = project.grid;
    if (!grid) throw new Error('demo has a grid');
    const fake = makeFakeCtx(1280, 720);
    const renderer = new KaraokeVideoRenderer(fake.ctx);
    const midLine = (barStartSec(grid, 5) + barStartSec(grid, 6)) / 2;
    renderer.draw(sceneFor(project, midLine));

    expect(fake.fillRects[0]).toEqual([0, 0, 1280, 720]);
    const texts = fake.fillTexts.map(([text]) => text).join(' ');
    expect(texts).toContain('Strophe 1');
    expect(texts).toContain('Bar 2 / 16');
    expect(texts).toContain('ich');
    expect(texts).toContain('zähl');
    // Previous and next lines are present too.
    expect(texts).toContain('Neonlicht');
    expect(texts).toContain('Kopfhörer');
  });

  it('draws the merged pause text during rest bars', () => {
    const project = createDemoProject();
    const grid = project.grid;
    if (!grid) throw new Error('demo has a grid');
    const fake = makeFakeCtx(1280, 720);
    const renderer = new KaraokeVideoRenderer(fake.ctx);
    renderer.draw(sceneFor(project, barStartSec(grid, 8) + 0.3));
    const texts = fake.fillTexts.map(([text]) => text).join(' ');
    expect(texts).toContain('Rest · 1 bar');
  });

  it('wraps very long words inside the frame instead of overflowing', () => {
    const project = createDemoProject();
    const longWord = 'Donaudampfschifffahrtsgesellschaftskapitän';
    const withLongLine: Project = {
      ...project,
      sections: project.sections.map((section, index) =>
        index === 1 ? { ...section, lyrics: longWord } : section,
      ),
    };
    const grid = withLongLine.grid;
    if (!grid) throw new Error('demo has a grid');
    const fake = makeFakeCtx(640, 360);
    const renderer = new KaraokeVideoRenderer(fake.ctx);
    renderer.draw(sceneFor(withLongLine, barStartSec(grid, 4) + 0.2));
    for (const [, x] of fake.fillTexts) {
      expect(x).toBeGreaterThanOrEqual(0);
      // Every drawn token starts inside the frame.
      expect(x).toBeLessThan(640);
    }
    expect(fake.fillTexts.some(([text]) => text.includes('Donaudampf'))).toBe(true);
  });

  it('reuses cached layouts across frames without changing the output', () => {
    const project = createDemoProject();
    const grid = project.grid;
    if (!grid) throw new Error('demo has a grid');
    const fake = makeFakeCtx(1280, 720);
    const renderer = new KaraokeVideoRenderer(fake.ctx);
    const scene = sceneFor(project, barStartSec(grid, 5) + 0.4);
    renderer.draw(scene);
    const firstCount = fake.fillTexts.length;
    renderer.draw({ ...scene, timeSec: barStartSec(grid, 5) + 0.6 });
    expect(fake.fillTexts.length).toBeGreaterThan(firstCount);
  });
});
