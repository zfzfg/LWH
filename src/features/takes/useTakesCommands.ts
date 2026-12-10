import { useEffect } from 'react';
import type { Backend } from '@/lib/backend';
import { useProjectStore } from '@/store/projectStore';
import { useTakesStore } from '@/store/takesStore';
import {
  beginTakesSession,
  endTakesSession,
  refreshTakesMix,
  shutdownTakes,
  toggleRecording,
} from './takes-actions';

/**
 * Recording lifecycle for the workspace (plan S13): tracks take files per
 * project and tears recording down on close. The input meter opens only
 * while the takes tab is visible (S13b). The record command itself
 * registers in `Workspace` (it needs the overlay state, like ⌘J).
 */
export function useTakesCommands(backend: Backend): void {
  const projectId = useProjectStore((s) => s.project?.id ?? null);

  useEffect(() => {
    if (!projectId) return;
    beginTakesSession(projectId, useProjectStore.getState().project?.takes ?? []);
    useTakesStore.getState().resetForProject();
    void refreshTakesMix(backend);
    return () => {
      void shutdownTakes(backend);
      void endTakesSession(backend);
    };
    // Backend identity is stable per window; project switches re-run via id.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);
}

/** Toggles recording; opens the takes tab first when starting (S13). */
export async function requestToggleRecording(
  backend: Backend,
  openTakesTab: () => void,
): Promise<void> {
  if (useTakesStore.getState().recordingState !== 'recording') {
    openTakesTab();
  }
  await toggleRecording(backend);
}
