import { useEffect } from 'react';
import type { Backend } from '@/lib/backend';
import { useProjectStore } from '@/store/projectStore';
import { useTakesStore } from '@/store/takesStore';
import {
  flushPendingTakeDeletes,
  refreshTakesMix,
  setMonitoring,
  shutdownTakes,
  toggleRecording,
} from './takes-actions';

/**
 * Recording lifecycle for the workspace (plan S13): opens the input meter
 * while a project is open and tears it down on unmount. The record command
 * itself registers in `Workspace` (it needs the overlay state, like ⌘J).
 */
export function useTakesCommands(backend: Backend): void {
  const projectId = useProjectStore((s) => s.project?.id ?? null);

  useEffect(() => {
    if (!projectId) return;
    useTakesStore.getState().resetForProject();
    void setMonitoring(backend, true);
    void refreshTakesMix(backend);
    return () => {
      void shutdownTakes(backend);
      flushPendingTakeDeletes(backend);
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
