import {
  AArrowDown,
  AArrowUp,
  ChevronLeft,
  ChevronRight,
  Maximize,
  Pause,
  Play,
  SkipBack,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { IconButton } from '@/components/ui/IconButton';
import { KaraokeView } from '@/features/karaoke/KaraokeView';
import { buildKaraokeItems, karaokeFocusAt } from '@/features/karaoke/karaoke-model';
import { useBackend } from '@/lib/backend';
import { errorForLog } from '@/lib/errors';
import { usePlatform } from '@/lib/platform';
import { timingMapFor } from '@/lib/timing/timing-engine';
import {
  getPlaybackPosition,
  jumpToStart,
  seekAudio,
  togglePlayback,
  useAudioStore,
} from '@/store/audioStore';
import { startLoopPassTracker } from '@/store/loop-passes';
import { useProjectStore } from '@/store/projectStore';
import { updateSettings, useSetting, useSettingsStore } from '@/store/settingsStore';

/** Controls fade out after this long without pointer movement. */
const CONTROLS_IDLE_MS = 2500;
const TEXT_SCALE_STEP = 10;

/**
 * Stage window (plan D23, S08): the karaoke view full size, always dark, for a
 * second screen in the booth. It follows the playhead through its own status
 * subscription and shows the project the main window publishes. Controls
 * appear on pointer movement; Space plays/pauses, ←/→ jump a line, Home goes
 * back to the song start (or the loop start), Esc leaves full screen or
 * closes the window.
 */
export function StageApp() {
  const { t } = useTranslation();
  const backend = useBackend();
  const platform = usePlatform();
  const project = useProjectStore((s) => s.project);
  const playbackState = useAudioStore((s) => s.playbackState);
  const textScale = useSetting('stageTextScale');
  const [controlsVisible, setControlsVisible] = useState(true);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const controlsRef = useRef<HTMLDivElement>(null);

  // Always dark (D17), independent of the system appearance.
  useEffect(() => {
    document.documentElement.dataset.stage = '';
    return () => {
      delete document.documentElement.dataset.stage;
    };
  }, []);

  useEffect(() => {
    void backend.setWindowTitle(
      project ? `${t('stage.title')} – ${project.meta.title}` : t('stage.title'),
    );
  }, [backend, project, t]);

  // Project snapshots from the main window; ask for one on start.
  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | undefined;
    void backend
      .onStageSnapshot(({ project: next }) => {
        if (active) useProjectStore.setState({ project: next });
      })
      .then((fn) => {
        if (!active) {
          fn();
          return;
        }
        unlisten = fn;
        void backend.requestStageSnapshot();
      })
      .catch((error: unknown) => {
        backend.log('error', `stage snapshot listener failed: ${errorForLog(error)}`);
      });
    return () => {
      active = false;
      unlisten?.();
    };
  }, [backend]);

  // Own playback subscription: the engine streams to every window.
  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | undefined;
    void backend
      .subscribePlayback((status) => {
        if (active) useAudioStore.getState().applyPlaybackStatus(status);
      })
      .then((sub) => {
        if (!active) {
          sub.unlisten();
          return;
        }
        useAudioStore.getState().applyPlaybackStatus(sub.initial);
        unlisten = sub.unlisten;
      })
      .catch((error: unknown) => {
        backend.log('error', `stage playback subscribe failed: ${errorForLog(error)}`);
      });
    return () => {
      active = false;
      unlisten?.();
    };
  }, [backend]);

  useEffect(() => startLoopPassTracker(), []);

  const scheduleHide = () => {
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => {
      // Keep them while keyboard focus is inside.
      if (!controlsRef.current?.contains(document.activeElement)) setControlsVisible(false);
    }, CONTROLS_IDLE_MS);
  };

  const showControls = () => {
    setControlsVisible(true);
    scheduleHide();
  };

  useEffect(() => {
    scheduleHide();
    return () => {
      if (hideTimer.current) clearTimeout(hideTimer.current);
    };
  }, []);

  const changeScale = (delta: number) => {
    const current = useSettingsStore.getState().settings.stageTextScale;
    void updateSettings({ stageTextScale: current + delta });
  };

  const jumpLine = (direction: -1 | 1) => {
    const p = useProjectStore.getState().project;
    if (!p) return;
    const items = buildKaraokeItems(timingMapFor(p));
    const sec = getPlaybackPosition();
    const { current, focus } = karaokeFocusAt(items, sec);
    const from = current >= 0 ? current : direction > 0 ? focus - 1 : focus;
    const target = items[Math.min(items.length - 1, Math.max(0, from + direction))];
    if (target) void seekAudio(backend, target.startSec);
  };

  /** Back to the song start (or the loop start while looping) – same target as the transport's „Zum Anfang“. */
  const toStart = () => {
    void jumpToStart(backend);
  };

  const close = async () => {
    if (await backend.isFullscreen().catch(() => false)) {
      await backend.toggleFullscreen();
      return;
    }
    await backend.closeWindow();
  };

  // Keyboard: the stage window has no menu, so it handles its keys itself.
  const keyActions = useRef({ jumpLine, changeScale, close, toStart });
  useEffect(() => {
    keyActions.current = { jumpLine, changeScale, close, toStart };
  });
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      const mod = platform === 'macos' ? event.metaKey : event.ctrlKey;
      const onButton = event.target instanceof HTMLButtonElement;
      // Holding a discrete-action key must not fire repeatedly (like the main
      // window's command bus); only the arrow line jumps may repeat as a scrub.
      const isLineJump = event.key === 'ArrowLeft' || event.key === 'ArrowRight';
      if (event.repeat && !isLineJump) return;
      const actions = keyActions.current;
      if (event.key === ' ' && !onButton) {
        event.preventDefault();
        void togglePlayback(backend);
      } else if (event.key === 'Escape') {
        event.preventDefault();
        void actions.close();
      } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault();
        actions.jumpLine(event.key === 'ArrowLeft' ? -1 : 1);
      } else if (event.key === 'Home') {
        event.preventDefault();
        actions.toStart();
      } else if (
        event.key === 'F11' ||
        (platform === 'macos' && event.metaKey && event.ctrlKey && event.code === 'KeyF')
      ) {
        event.preventDefault();
        void backend.toggleFullscreen();
      } else if (mod && (event.key === '+' || event.key === '=')) {
        event.preventDefault();
        actions.changeScale(TEXT_SCALE_STEP);
      } else if (mod && event.key === '-') {
        event.preventDefault();
        actions.changeScale(-TEXT_SCALE_STEP);
      } else if (mod && event.key.toLowerCase() === 'w') {
        event.preventDefault();
        void backend.closeWindow();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [backend, platform]);

  const playing = playbackState === 'playing';
  // Shortcut hints for the toolbar (tooltips + assistive tech); the stage
  // window has no menu or shortcuts dialog to discover them in.
  const modLabel = platform === 'macos' ? '⌘' : t('keys.ctrl');
  const modKeyName = platform === 'macos' ? 'Meta' : 'Control';

  return (
    <div
      className="lwh-stage relative flex h-full flex-col bg-(--lwh-stage-bg)"
      data-controls={controlsVisible ? 'visible' : 'hidden'}
      onPointerMove={showControls}
      onPointerDown={showControls}
    >
      <main aria-label={t('stage.title')} className="flex min-h-0 flex-1 flex-col pb-20">
        {project ? (
          <KaraokeView variant="stage" project={project} textScale={textScale} />
        ) : (
          <div className="flex flex-1 items-center justify-center px-10 text-center">
            <p className="max-w-md text-[20px] text-(--lwh-stage-next)">{t('stage.noProject')}</p>
          </div>
        )}
      </main>
      <div
        ref={controlsRef}
        role="toolbar"
        aria-label={t('stage.controls')}
        onFocus={showControls}
        className="lwh-stage-controls absolute inset-x-0 bottom-0 flex items-center justify-center gap-3 pb-6"
      >
        <div className="flex items-center gap-2 rounded-[14px] border border-line bg-overlay px-3 py-2 shadow-overlay">
          <IconButton
            label={t('stage.toStart')}
            shortcut="Home"
            aria-keyshortcuts="Home"
            icon={<SkipBack />}
            disabled={playbackState === 'stopped'}
            tooltipSide="top"
            onClick={toStart}
          />
          <IconButton
            label={t('stage.previousLine')}
            shortcut="←"
            aria-keyshortcuts="ArrowLeft"
            icon={<ChevronLeft />}
            disabled={playbackState === 'stopped' || !project}
            tooltipSide="top"
            onClick={() => {
              jumpLine(-1);
            }}
          />
          <IconButton
            label={playing ? t('shell.transport.pause') : t('shell.transport.play')}
            shortcut={t('keys.space')}
            aria-keyshortcuts="Space"
            icon={playing ? <Pause /> : <Play />}
            disabled={playbackState === 'stopped'}
            tooltipSide="top"
            onClick={() => void togglePlayback(backend)}
          />
          <IconButton
            label={t('stage.nextLine')}
            shortcut="→"
            aria-keyshortcuts="ArrowRight"
            icon={<ChevronRight />}
            disabled={playbackState === 'stopped' || !project}
            tooltipSide="top"
            onClick={() => {
              jumpLine(1);
            }}
          />
          <IconButton
            label={t('stage.textSmaller')}
            shortcut={`${modLabel}-`}
            aria-keyshortcuts={`${modKeyName}+-`}
            icon={<AArrowDown />}
            disabled={textScale <= 60}
            tooltipSide="top"
            onClick={() => {
              changeScale(-TEXT_SCALE_STEP);
            }}
          />
          <span className="tabular w-12 text-center font-mono text-footnote text-fg-2">
            {t('units.percent', { value: textScale })}
          </span>
          <IconButton
            label={t('stage.textLarger')}
            shortcut={`${modLabel}+`}
            aria-keyshortcuts={`${modKeyName}+=`}
            icon={<AArrowUp />}
            disabled={textScale >= 160}
            tooltipSide="top"
            onClick={() => {
              changeScale(TEXT_SCALE_STEP);
            }}
          />
          <IconButton
            label={t('stage.fullscreen')}
            shortcut={platform === 'macos' ? '⌃⌘F' : 'F11'}
            aria-keyshortcuts={platform === 'macos' ? 'Control+Meta+F' : 'F11'}
            icon={<Maximize />}
            tooltipSide="top"
            onClick={() => void backend.toggleFullscreen()}
          />
          <IconButton
            label={t('stage.close')}
            shortcut={t('keys.escape')}
            aria-keyshortcuts={`Escape ${modKeyName}+W`}
            icon={<X />}
            tooltipSide="top"
            onClick={() => void backend.closeWindow()}
          />
        </div>
      </div>
    </div>
  );
}
