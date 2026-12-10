import type { PanelLayout } from '@/lib/backend';

/** Below this width the inspector floats over the editor (plan §3.3). */
export const INSPECTOR_DOCK_MIN_WIDTH = 1180;
/** Below this width the sidebar collapses and opens as an overlay. */
export const SIDEBAR_DOCK_MIN_WIDTH = 1000;
/** The editor never gets narrower than this while panels are docked. */
export const EDITOR_MIN_WIDTH = 480;

export type PanelMode = 'docked' | 'overlay';

export interface PanelGeometry {
  mode: PanelMode;
  /** Width to render (may be narrower than the stored preference). */
  width: number;
}

export interface WorkspaceGeometry {
  sidebar: PanelGeometry;
  inspector: PanelGeometry;
}

/**
 * Where and how wide the side panels are for a window `width` (CSS px, so a
 * 200 % interface scale halves it). Functions stay the same in compact
 * windows, only visibility changes (plan §3.3, `layout.md › Size classes`).
 */
export function workspaceGeometry(width: number, layout: PanelLayout): WorkspaceGeometry {
  const sidebarMode: PanelMode = width < SIDEBAR_DOCK_MIN_WIDTH ? 'overlay' : 'docked';
  const inspectorMode: PanelMode = width < INSPECTOR_DOCK_MIN_WIDTH ? 'overlay' : 'docked';
  const sidebarSpace = sidebarMode === 'docked' && layout.sidebarVisible ? layout.sidebarWidth : 0;
  const inspectorWidth =
    inspectorMode === 'docked'
      ? Math.max(280, Math.min(layout.inspectorWidth, width - sidebarSpace - EDITOR_MIN_WIDTH))
      : layout.inspectorWidth;
  return {
    sidebar: { mode: sidebarMode, width: layout.sidebarWidth },
    inspector: { mode: inspectorMode, width: inspectorWidth },
  };
}

/** Toolbar (44) + splitter (4) + transport (44): fixed rows above the editor. */
export const WORKSPACE_CHROME_HEIGHT = 92;
/** The timeline never takes more than this share of the rows below the chrome. */
export const TIMELINE_MAX_SHARE = 0.45;
/** Smallest timeline in tiny windows (ruler, sections and some waveform). */
export const TIMELINE_FLOOR = 72;

/**
 * Largest timeline height for a window `height` (CSS px). In short windows –
 * the minimum window at 200 % is 320 CSS px high – the stored timeline height
 * would leave no room for the lyrics; the cap keeps the editor usable
 * (plan §3.9, S14e). Regular windows are not affected (≥ 470 px → ≥ 168 px).
 */
export function timelineHeightCap(height: number): number {
  return Math.max(
    TIMELINE_FLOOR,
    Math.floor((height - WORKSPACE_CHROME_HEIGHT) * TIMELINE_MAX_SHARE),
  );
}
