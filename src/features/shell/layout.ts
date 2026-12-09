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
