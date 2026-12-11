import { describe, expect, it } from 'vitest';
import { validateGrid } from '@/lib/project/validation';
import { createDemoPeaks, createDemoProject } from './demo-project';
import { MockPlaybackClock } from './mock-playback-clock';
import { createWorstCaseProject } from './worst-case';

describe('demo project', () => {
  it('forms a gapless partition of the song (plan D10)', () => {
    const { sections } = createDemoProject();
    expect(sections[0]?.startBar).toBe(0);
    for (let i = 1; i < sections.length; i++) {
      const prev = sections[i - 1];
      expect(sections[i]?.startBar).toBe((prev?.startBar ?? 0) + (prev?.barCount ?? 0));
    }
  });

  it('constructs grids that pass validateGrid (constant and tempo map)', () => {
    for (const project of [
      createDemoProject(),
      createDemoProject({ tempoMap: true }),
      createWorstCaseProject(),
    ]) {
      expect(project.grid).not.toBeNull();
      expect(validateGrid(project.grid as NonNullable<typeof project.grid>)).toBeNull();
    }
  });

  it('produces deterministic peaks in 0…1', () => {
    const project = createDemoProject();
    const a = createDemoPeaks(project, 100);
    expect(a).toEqual(createDemoPeaks(project, 100));
    expect(a.every((p) => p >= 0 && p <= 1)).toBe(true);
  });
});

describe('MockPlaybackClock', () => {
  it('advances while playing and holds while paused', () => {
    let now = 0;
    const clock = new MockPlaybackClock(10, () => now);
    clock.play();
    now = 2500;
    expect(clock.position()).toBeCloseTo(2.5);
    clock.pause();
    now = 9000;
    expect(clock.position()).toBeCloseTo(2.5);
  });

  it('seeks, loops and stops at the end', () => {
    let now = 0;
    const clock = new MockPlaybackClock(10, () => now);
    clock.seek(1);
    clock.setLoop({ startSec: 1, endSec: 3 });
    clock.play();
    now = 2500; // 1 + 2.5 = 3.5 → wraps to 1.5
    expect(clock.position()).toBeCloseTo(1.5);
    clock.setLoop(null);
    clock.seek(9);
    now += 5000;
    expect(clock.position()).toBe(10);
    expect(clock.isPlaying).toBe(false);
  });
});
