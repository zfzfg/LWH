import { describe, expect, it } from 'vitest';
import type { PeakPyramidInfo } from '@/lib/backend';
import {
  clampViewport,
  computeTimeTicks,
  fitWholeSongViewport,
  followPlayheadPage,
  panViewportByPx,
  selectPyramidLevel,
  timeToX,
  xToTime,
  zoomAnchorForCommand,
  zoomViewportAt,
} from './viewport';

describe('timeline viewport math', () => {
  it('converts between time and pixels consistently', () => {
    const vp = { viewStartSec: 20, visibleDurationSec: 40 };
    expect(timeToX(20, vp, 800)).toBe(0);
    expect(timeToX(40, vp, 800)).toBe(400);
    expect(timeToX(60, vp, 800)).toBe(800);

    expect(xToTime(0, vp, 800, 180)).toBe(20);
    expect(xToTime(400, vp, 800, 180)).toBe(40);
    expect(xToTime(-50, { viewStartSec: 0, visibleDurationSec: 40 }, 800, 180)).toBe(0);
    expect(xToTime(9999, { viewStartSec: 140, visibleDurationSec: 40 }, 800, 180)).toBe(180);
  });

  it('anchors zoom at the pointer position and clamps within [2s, durationSec]', () => {
    const duration = 200;
    const width = 1000;
    const start = fitWholeSongViewport(duration);

    // Zoom 2x anchored at 25% of width (x = 250 -> t = 50 s)
    const zoomed = zoomViewportAt(start, duration, width, 250, 2);
    expect(zoomed.visibleDurationSec).toBeCloseTo(100, 6);
    expect(timeToX(50, zoomed, width)).toBeCloseTo(250, 6);

    // Zoom in further anchored at x = 600
    const anchorSec = xToTime(600, zoomed, width, duration);
    const zoomedIn = zoomViewportAt(zoomed, duration, width, 600, 4);
    expect(zoomedIn.visibleDurationSec).toBeCloseTo(25, 6);
    expect(timeToX(anchorSec, zoomedIn, width)).toBeCloseTo(600, 6);

    // Maximum zoom stops at 2 seconds visible
    const maxZoomed = zoomViewportAt(zoomedIn, duration, width, 500, 1000);
    expect(maxZoomed.visibleDurationSec).toBe(2);

    // Zooming out clamps to full track starting at 0
    const zoomedOut = zoomViewportAt(maxZoomed, duration, width, 500, 0.001);
    expect(zoomedOut).toEqual({ viewStartSec: 0, visibleDurationSec: duration });
  });

  it('handles tracks shorter than 2 seconds cleanly', () => {
    const shortVp = fitWholeSongViewport(1.2);
    const zoomed = zoomViewportAt(shortVp, 1.2, 500, 250, 4);
    expect(zoomed).toEqual({ viewStartSec: 0, visibleDurationSec: 1.2 });
    expect(clampViewport({ viewStartSec: -1, visibleDurationSec: 0.1 }, 1.2)).toEqual({
      viewStartSec: 0,
      visibleDurationSec: 1.2,
    });
  });

  it('pans horizontally and clamps at boundaries', () => {
    const vp = { viewStartSec: 10, visibleDurationSec: 20 };
    // 20 s across 1000 px -> 50 px/s -> 250 px = 5 s
    expect(panViewportByPx(vp, 100, 1000, 250)).toEqual({
      viewStartSec: 15,
      visibleDurationSec: 20,
    });
    expect(panViewportByPx(vp, 100, 1000, -10000).viewStartSec).toBe(0);
    expect(panViewportByPx(vp, 100, 1000, 10000).viewStartSec).toBe(80);
  });

  it('turns pages when following playhead only when out of view', () => {
    const vp = { viewStartSec: 20, visibleDurationSec: 20 };
    expect(followPlayheadPage(vp, 120, 30)).toBeNull();

    // Stepping past right edge (40s) turns page forward with slight left lead
    const next = followPlayheadPage(vp, 120, 40.1);
    expect(next).not.toBeNull();
    expect(next?.viewStartSec).toBeCloseTo(40.1 - 20 * 0.08, 4);

    // Jumping before left edge (e.g. loop wrap to 5s) turns page backward
    const back = followPlayheadPage(vp, 120, 5);
    expect(back).not.toBeNull();
    expect(back?.viewStartSec).toBeCloseTo(5 - 20 * 0.15, 4);

    // Never shifts when showing the whole song
    expect(followPlayheadPage(fitWholeSongViewport(120), 120, 60)).toBeNull();
  });

  it('selects optimal peak pyramid level based on samples per pixel', () => {
    const info: PeakPyramidInfo = {
      sampleRate: 44100,
      totalFrames: 44100 * 240,
      levels: [
        { level: 0, framesPerBucket: 128, bucketCount: 82688 },
        { level: 1, framesPerBucket: 256, bucketCount: 41344 },
        { level: 2, framesPerBucket: 512, bucketCount: 20672 },
        { level: 3, framesPerBucket: 1024, bucketCount: 10336 },
        { level: 4, framesPerBucket: 2048, bucketCount: 5168 },
        { level: 5, framesPerBucket: 4096, bucketCount: 2584 },
        { level: 6, framesPerBucket: 8192, bucketCount: 1292 },
      ],
    };

    // Full 240s at 2000 physical pixels -> 5292 samples/px -> level 5 (4096 <= 5292)
    expect(selectPyramidLevel(info, 240, 2000)?.level).toBe(5);
    // 15s at 2000 px -> 330.75 samples/px -> level 1 (256 <= 330.75)
    expect(selectPyramidLevel(info, 15, 2000)?.level).toBe(1);
    // 2s at 2000 px -> 44.1 samples/px -> finest level 0 (128)
    expect(selectPyramidLevel(info, 2, 2000)?.level).toBe(0);

    // 10-minute 48 kHz track -> level 6 (8192 fpb) at 2000 px, coarsest level 7 (<= 2048 buckets) at 1000 px
    const tenMinInfo: PeakPyramidInfo = {
      sampleRate: 48000,
      totalFrames: 48000 * 600,
      levels: Array.from({ length: 8 }, (_, level) => {
        const framesPerBucket = 128 * 2 ** level;
        return {
          level,
          framesPerBucket,
          bucketCount: Math.ceil((48000 * 600) / framesPerBucket),
        };
      }),
    };
    expect(selectPyramidLevel(tenMinInfo, 600, 2000)?.level).toBe(6);
    const overviewLevel = selectPyramidLevel(tenMinInfo, 600, 1000);
    expect(overviewLevel?.level).toBe(7);
    expect(overviewLevel?.bucketCount).toBeLessThanOrEqual(2048);
  });

  it('picks playhead anchor when visible and center anchor when off-screen', () => {
    const vp = { viewStartSec: 30, visibleDurationSec: 20 };
    expect(zoomAnchorForCommand(vp, 40, 1000)).toBe(500);
    expect(zoomAnchorForCommand(vp, 5, 1000)).toBe(500);
    expect(zoomAnchorForCommand(vp, 32, 1000)).toBe(100);
  });

  it('chooses readable ruler ticks for wide and zoomed views', () => {
    const wide = computeTimeTicks(0, 180, 900);
    expect(wide.majorStepSec).toBeGreaterThanOrEqual(15);
    expect(wide.ticks.some((t) => t.major)).toBe(true);

    const tight = computeTimeTicks(10, 2, 1000);
    expect(tight.majorStepSec).toBeLessThanOrEqual(0.5);
    expect(tight.ticks.length).toBeGreaterThan(4);
  });
});
