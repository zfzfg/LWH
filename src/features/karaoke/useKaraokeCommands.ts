import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from '@/components/ui/Toaster';
import type { Backend } from '@/lib/backend';
import { errorForLog } from '@/lib/errors';
import { executeCommand, useCommand } from '@/lib/shortcuts/command-bus';
import { isTextEntry } from '@/lib/shortcuts/keyboard';
import { focusedEditor } from '@/features/editor/cm/editor-registry';
import { useAudioStore } from '@/store/audioStore';
import { startLoopPassTracker } from '@/store/loop-passes';
import { useProjectStore } from '@/store/projectStore';
import {
  resetTimingSync,
  startTimingSync,
  stopTimingSync,
  tapTiming,
  useTimingSyncStore,
} from '@/store/timing-actions';

/** Throttle for project snapshots to the stage window while typing. */
const STAGE_PUBLISH_MS = 120;

const ENTER_OWNERS =
  'button, a[href], select, summary, [role="button"], [role="checkbox"], [role="switch"], ' +
  '[role="radio"], [role="tab"], [role="menu"], [role="menuitem"], ' +
  '[role="listbox"], [role="option"], [role="combobox"]';

/**
 * Main-window wiring of S08: stage window, „Timing aufnehmen“ with J, loop
 * pass counter and the project snapshots the stage window shows.
 */
export function useKaraokeCommands(backend: Backend): void {
  const { t } = useTranslation();
  const hasProject = useProjectStore((s) => s.project !== null);
  const hasGrid = useProjectStore((s) => s.project?.grid != null);
  const hasLyrics = useProjectStore(
    (s) => s.project?.sections.some((sec) => sec.lyrics.trim() !== '') ?? false,
  );
  const syncActive = useTimingSyncStore((s) => s.active);
  const syncHasTarget = useTimingSyncStore((s) => s.target !== null);
  const playing = useAudioStore((s) => s.playbackState === 'playing');

  useCommand(
    'view.stageWindow',
    () => {
      void backend.openStageWindow().catch((error: unknown) => {
        backend.log('error', `stage window failed: ${errorForLog(error)}`);
      });
    },
    { enabled: hasProject },
  );

  useCommand(
    'playback.recordTiming',
    () => {
      if (useTimingSyncStore.getState().active) {
        stopTimingSync();
        return;
      }
      // J/Enter must reach the command, not a text field: leave an active editor/input.
      focusedEditor()?.view.contentDOM.blur();
      if (isTextEntry(document.activeElement) && document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      if (startTimingSync()) toast.info(t('timing.syncStarted'));
    },
    { enabled: syncActive || (hasGrid && hasLyrics), checked: syncActive },
  );

  useCommand('playback.tapTiming', () => void tapTiming(), {
    enabled: syncActive && syncHasTarget && playing,
  });

  // Esc ends the take; Enter taps the next line when focus is not in text/controls (plan S08).
  useEffect(() => {
    if (!syncActive) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      if (event.key === 'Escape') {
        stopTimingSync();
        return;
      }
      if (
        event.key === 'Enter' &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        !event.shiftKey &&
        !isTextEntry(event.target) &&
        !(event.target instanceof Element && event.target.closest(ENTER_OWNERS) !== null)
      ) {
        const { target } = useTimingSyncStore.getState();
        const isPlaying = useAudioStore.getState().playbackState === 'playing';
        if (target && isPlaying) {
          event.preventDefault();
          if (!event.repeat) executeCommand('playback.tapTiming', 'keyboard');
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [syncActive]);

  // A different project ends a running take without booking it.
  useEffect(
    () =>
      useProjectStore.subscribe((state, prev) => {
        if (state.project?.id !== prev.project?.id) resetTimingSync();
      }),
    [],
  );

  useEffect(() => startLoopPassTracker(), []);

  // Project snapshots for the stage window: on request and (throttled) on change.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const publish = () => {
      timer = null;
      const project = useProjectStore.getState().project;
      void backend.publishStageSnapshot({ project }).catch((error: unknown) => {
        backend.log('warn', `stage snapshot failed: ${errorForLog(error)}`);
      });
    };
    const schedule = () => {
      timer ??= setTimeout(publish, STAGE_PUBLISH_MS);
    };
    const unsubscribeStore = useProjectStore.subscribe((state, prev) => {
      if (state.project !== prev.project) schedule();
    });
    let unlisten: (() => void) | undefined;
    let active = true;
    void backend
      .onStageSnapshotRequest(publish)
      .then((fn) => {
        if (active) unlisten = fn;
        else fn();
      })
      .catch((error: unknown) => {
        backend.log('warn', `stage request listener failed: ${errorForLog(error)}`);
      });
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
      unsubscribeStore();
      unlisten?.();
    };
  }, [backend]);
}
