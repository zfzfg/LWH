import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '@/lib/backend';
import {
  EDITOR_MIN_WIDTH,
  WORKSPACE_CHROME_HEIGHT,
  timelineHeightCap,
  workspaceGeometry,
} from './layout';

const layout = DEFAULT_SETTINGS.panelLayout;

describe('workspaceGeometry', () => {
  it('docks both panels in regular windows', () => {
    const g = workspaceGeometry(1280, layout);
    expect(g.sidebar).toEqual({ mode: 'docked', width: 220 });
    expect(g.inspector).toEqual({ mode: 'docked', width: 320 });
  });

  it('floats the inspector below 1180 px and the sidebar below 1000 px', () => {
    expect(workspaceGeometry(1100, layout).inspector.mode).toBe('overlay');
    expect(workspaceGeometry(1100, layout).sidebar.mode).toBe('docked');
    expect(workspaceGeometry(960, layout).sidebar.mode).toBe('overlay');
    // 200 % interface scale on the minimum window: 480 CSS px.
    expect(workspaceGeometry(480, layout)).toMatchObject({
      sidebar: { mode: 'overlay' },
      inspector: { mode: 'overlay' },
    });
  });

  it('narrows a docked inspector so the editor keeps its minimum width', () => {
    const wide = { ...layout, sidebarWidth: 320, inspectorWidth: 480 };
    const g = workspaceGeometry(1200, wide);
    expect(1200 - 320 - g.inspector.width).toBeGreaterThanOrEqual(EDITOR_MIN_WIDTH);
  });

  it('keeps the editor ≥ 480 px whenever both panels are docked (property)', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1180, max: 4000 }),
        fc.integer({ min: 180, max: 320 }),
        fc.integer({ min: 280, max: 480 }),
        (width, sidebarWidth, inspectorWidth) => {
          const g = workspaceGeometry(width, { ...layout, sidebarWidth, inspectorWidth });
          return width - sidebarWidth - g.inspector.width >= EDITOR_MIN_WIDTH;
        },
      ),
    );
  });
});

describe('timelineHeightCap (S14e)', () => {
  it('keeps the default timeline in regular windows', () => {
    // 1280 × 800 at 100 %, 960 × 640 at 100 % and 1280 × 800 at 175 %.
    for (const height of [800, 640, 457]) {
      expect(timelineHeightCap(height)).toBeGreaterThanOrEqual(164);
    }
    expect(timelineHeightCap(640)).toBeGreaterThanOrEqual(168);
  });

  it('leaves the editor more room than the timeline in the minimum window at 200 %', () => {
    const height = 320;
    const cap = timelineHeightCap(height);
    expect(cap).toBeLessThan(120);
    expect(height - WORKSPACE_CHROME_HEIGHT - cap).toBeGreaterThan(cap);
  });

  it('never goes below the floor', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 4000 }), (height) => timelineHeightCap(height) >= 72),
    );
  });
});
