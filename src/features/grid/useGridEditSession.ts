import { useCallback, useEffect, useRef } from 'react';
import type { Backend } from '@/lib/backend';
import type { Grid } from '@/lib/project/types';
import {
  applyGrid,
  applyGridLive,
  commitLiveGridEdit,
  type GridHistoryKind,
} from '@/store/grid-actions';
import { useProjectStore } from '@/store/projectStore';

const LIVE_COMMIT_MS = 700;

/**
 * Shared live-edit coalescing for grid popovers (S05 / S08c): continuous edits
 * (BPM scrub, fine offset nudging) apply live and commit one global history
 * entry after 700 ms of inactivity or when the popover closes.
 */
export function useGridEditSession(backend: Backend) {
  const liveOriginRef = useRef<Grid | null | undefined>(undefined);
  const liveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const liveKindRef = useRef<GridHistoryKind>('shift');

  const flushLiveEdit = useCallback(() => {
    if (liveTimerRef.current) {
      clearTimeout(liveTimerRef.current);
      liveTimerRef.current = null;
    }
    if (liveOriginRef.current !== undefined) {
      const origin = liveOriginRef.current;
      liveOriginRef.current = undefined;
      const current = useProjectStore.getState().project?.grid ?? null;
      if (current !== origin) {
        commitLiveGridEdit(backend, origin, liveKindRef.current, current);
      }
    }
  }, [backend]);

  useEffect(() => {
    return () => {
      if (liveTimerRef.current) clearTimeout(liveTimerRef.current);
    };
  }, []);

  const liveEdit = useCallback(
    (next: Grid, kind: GridHistoryKind) => {
      if (liveOriginRef.current === undefined) {
        liveOriginRef.current = useProjectStore.getState().project?.grid ?? null;
      }
      liveKindRef.current = kind;
      applyGridLive(backend, next);
      if (liveTimerRef.current) clearTimeout(liveTimerRef.current);
      liveTimerRef.current = setTimeout(flushLiveEdit, LIVE_COMMIT_MS);
    },
    [backend, flushLiveEdit],
  );

  const discreteEdit = useCallback(
    (next: Grid, kind: GridHistoryKind, force = false) => {
      flushLiveEdit();
      applyGrid(backend, next, kind, { force });
    },
    [backend, flushLiveEdit],
  );

  return { liveEdit, discreteEdit, flushLiveEdit };
}
