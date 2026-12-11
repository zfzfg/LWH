import { LocateFixed, Maximize2, ZoomIn, ZoomOut } from 'lucide-react';
import { sectionKindLabel } from '@/lib/structure/section-types';
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import { useTranslation } from 'react-i18next';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from '@/components/ui/ContextMenu';
import { IconButton } from '@/components/ui/IconButton';
import { SectionTrack } from './SectionTrack';
import { TakeLanes } from './TakeLanes';
import { TempoTrack } from './TempoTrack';
import { VocalSpaceStrip } from './VocalSpaceStrip';
import type { SectionKind } from '@/lib/project/types';
import { sectionAtBar } from '@/lib/structure/section-ops';
import {
  changeSectionKindById,
  deleteSectionById,
  loopSectionById,
  mergeWithNextSection,
} from '@/store/structure-actions';
import { useBackend, type PeakPyramidInfo } from '@/lib/backend';
import { createFallbackPeaks } from '@/lib/audio/fallback-peaks';
import { formatTime } from '@/lib/format/time';
import { usePlatform } from '@/lib/platform';
import { barStartSec, type Project } from '@/lib/project/types';
import { executeCommand, useCommand, useCommandBus } from '@/lib/shortcuts/command-bus';
import { useShortcutText } from '@/lib/shortcuts/format';
import {
  ensurePeakLevel,
  getCachedPeakLevel,
  getPlaybackPosition,
  previewLoopRange,
  seekAudio,
  seekAudioPreview,
  setLoopRange,
  subscribePeakCache,
  subscribePlaybackPosition,
  toggleLoop,
  useAudioStore,
} from '@/store/audioStore';
import {
  clampViewport,
  fitWholeSongViewport,
  followPlayheadPage,
  isMaxZoomViewport,
  isWholeSongViewport,
  panViewportByPx,
  selectPyramidLevel,
  timeToX,
  xToTime,
  zoomAnchorForCommand,
  zoomViewportAt,
  type TimelineViewport,
} from './viewport';
import {
  FORCED_COLORS_QUERY,
  computeGridLines,
  drawRulerCanvas,
  drawWaveformLayers,
  readTimelineColors,
} from './waveform-draw';
import { barIndexAtSec, positionAt, shiftGrid, snapToBeat } from '@/lib/grid/grid-math';
import { applyGrid, applyGridLive, commitLiveGridEdit } from '@/store/grid-actions';
import { useProjectStore } from '@/store/projectStore';

interface TimelineProps {
  project: Project;
  height: number;
}

const RULER_HEIGHT = 28;
const TEMPO_HEIGHT = 22;
const SECTION_HEIGHT = 24;
const VOCAL_HEIGHT = 20;
const SECTION_KINDS: SectionKind[] = [
  'intro',
  'verse',
  'preChorus',
  'hook',
  'bridge',
  'drop',
  'outro',
];
const RESERVED_CONTROLS_PX = 112;
const SEEK_IPC_THROTTLE_MS = 28;
const LOOP_IPC_THROTTLE_MS = 32;
const MIN_LOOP_DRAG_PX = 4;
const MIN_LOOP_SPAN_SEC = 0.05;
const ZOOM_STEP_FACTOR = 1.6;
const WHEEL_ZOOM_SENSITIVITY = 0.004;

function synthesizeFallbackPeaks(project: Project): {
  info: PeakPyramidInfo;
  triples: Int16Array;
} {
  const demo = createFallbackPeaks(project, 720);
  const triples = new Int16Array(demo.length * 3);
  for (let i = 0; i < demo.length; i++) {
    const p = demo[i] ?? 0.2;
    triples[i * 3] = -Math.round(p * 0.9 * 32767);
    triples[i * 3 + 1] = Math.round(p * 32767);
    triples[i * 3 + 2] = Math.round(p * 0.58 * 32767);
  }
  const totalFrames = Math.max(
    128,
    Math.round(project.audio.durationSec * project.audio.sampleRate),
  );
  return {
    info: {
      sampleRate: project.audio.sampleRate,
      totalFrames,
      levels: [
        {
          level: 0,
          framesPerBucket: Math.max(1, Math.ceil(totalFrames / demo.length)),
          bucketCount: demo.length,
        },
      ],
    },
    triples,
  };
}

function clampLoopSpan(durationSec: number): number {
  if (durationSec <= 0) return 0;
  return Math.min(MIN_LOOP_SPAN_SEC, durationSec * 0.25);
}

/**
 * Interactive HiDPI canvas timeline (plan S04, §3.4):
 * - zoomable waveform from full song down to ~2 s (anchored at pointer / playhead)
 * - page-wise follow playhead that pauses on manual scroll and resumes on play/seek
 * - time ruler with click-to-seek and drag-to-loop + draggable/keyboard loop edges
 * - zero per-frame React re-renders: playhead & played-clip update from `AudioClock`
 */
export function Timeline({ project, height }: TimelineProps) {
  const { t, i18n } = useTranslation();
  const backend = useBackend();
  const platform = usePlatform();
  useCommandBus((s) => s.handlers);

  const peaksInfo = useAudioStore((s) => s.peaksInfo);
  const overviewPeaks = useAudioStore((s) => s.overviewPeaks);
  const playbackState = useAudioStore((s) => s.playbackState);
  const storeDuration = useAudioStore((s) => s.durationSec);
  const loop = useAudioStore((s) => s.loop);
  const followEnabled = useAudioStore((s) => s.followPlayhead);
  const followPaused = useAudioStore((s) => s.followPausedByScroll);
  const setFollowPlayhead = useAudioStore((s) => s.setFollowPlayhead);
  const pauseFollowByScroll = useAudioStore((s) => s.pauseFollowByScroll);
  const resumeFollowPlayhead = useAudioStore((s) => s.resumeFollowPlayhead);

  const durationSec = storeDuration > 0 ? storeDuration : project.audio.durationSec;
  const grid = project.grid;
  const showTempo = Boolean(grid && grid.tempoSegments.length > 1);
  const hasSections = Boolean(grid && project.sections.length > 0);
  const showVocalSpace = useAudioStore((s) => s.showVocalSpace);
  const vocalValues = useAudioStore((s) => s.structureResult?.vocalSpace);
  const showVocal = Boolean(grid && showVocalSpace && vocalValues && vocalValues.length > 0);
  const waveHeight = Math.max(
    24,
    height -
      RULER_HEIGHT -
      (showTempo ? TEMPO_HEIGHT : 0) -
      (hasSections ? SECTION_HEIGHT : 0) -
      (showVocal ? VOCAL_HEIGHT : 0),
  );

  const [rawViewport, setRawViewport] = useState<TimelineViewport>(() =>
    fitWholeSongViewport(durationSec),
  );
  const viewport = useMemo(
    () =>
      rawViewport.visibleDurationSec <= 0 && durationSec > 0
        ? fitWholeSongViewport(durationSec)
        : clampViewport(rawViewport, durationSec),
    [rawViewport, durationSec],
  );

  const [size, setSize] = useState<{ width: number; dpr: number }>({
    width: 800,
    dpr: typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
  });
  const [themeEpoch, setThemeEpoch] = useState(0);
  const [peakEpoch, setPeakEpoch] = useState(0);
  const [contextPointSec, setContextPointSec] = useState<number | null>(null);
  const [contextSectionId, setContextSectionId] = useState<string | null>(null);

  // Screen-reader keyboard hints (one shared edge hint for both loop handles).
  const hintBaseId = useId();
  const timelineHintId = `${hintBaseId}-keys`;
  const loopEdgeHintId = `${hintBaseId}-loop-edge-keys`;

  const containerRef = useRef<HTMLElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const rulerCanvasRef = useRef<HTMLCanvasElement>(null);
  const unplayedCanvasRef = useRef<HTMLCanvasElement>(null);
  const playedCanvasRef = useRef<HTMLCanvasElement>(null);
  const playedClipRef = useRef<HTMLDivElement>(null);
  const playheadRef = useRef<HTMLDivElement>(null);

  const fallback = useMemo(() => synthesizeFallbackPeaks(project), [project]);
  const activePeaksInfo = peaksInfo ?? fallback.info;

  const viewportRef = useRef(viewport);
  const sizeRef = useRef(size);
  const durationRef = useRef(durationSec);
  const followRef = useRef({ enabled: followEnabled, paused: followPaused });
  const gridRef = useRef(grid);

  useLayoutEffect(() => {
    viewportRef.current = viewport;
    sizeRef.current = size;
    durationRef.current = durationSec;
    followRef.current = { enabled: followEnabled, paused: followPaused };
    gridRef.current = grid;
  });

  // Track container CSS width and DPR via ResizeObserver.
  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;

    const measure = () => {
      const rect = el.getBoundingClientRect();
      const width = rect.width > 0 ? rect.width : el.clientWidth || 800;
      const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
      setSize((prev) => (prev.width === width && prev.dpr === dpr ? prev : { width, dpr }));
    };

    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  // Redraw static canvases if system theme or contrast preference changes.
  useEffect(() => {
    const bump = () => {
      setThemeEpoch((n) => n + 1);
    };
    const queries = [
      window.matchMedia('(prefers-color-scheme: light)'),
      window.matchMedia('(prefers-contrast: more)'),
      // Toggling Windows forced-colors redraws the canvases in system colours.
      window.matchMedia(FORCED_COLORS_QUERY),
    ];
    for (const mq of queries) mq.addEventListener('change', bump);
    return () => {
      for (const mq of queries) mq.removeEventListener('change', bump);
    };
  }, []);

  // Re-render waveform when a finer background peak level finishes loading.
  useEffect(() => {
    return subscribePeakCache(() => {
      setPeakEpoch((n) => n + 1);
    });
  }, []);

  const canZoomIn = !isMaxZoomViewport(viewport, durationSec);
  const canZoomOut = !isWholeSongViewport(viewport, durationSec);

  const zoomAt = useCallback((anchorX: number, factor: number) => {
    setRawViewport((prev) => {
      const base =
        prev.visibleDurationSec <= 0 && durationRef.current > 0
          ? fitWholeSongViewport(durationRef.current)
          : prev;
      return zoomViewportAt(base, durationRef.current, sizeRef.current.width, anchorX, factor);
    });
  }, []);

  // View commands in registry + native menu + keyboard shortcuts.
  useCommand(
    'view.zoomIn',
    () => {
      const anchor = zoomAnchorForCommand(
        viewportRef.current,
        getPlaybackPosition(),
        sizeRef.current.width,
      );
      zoomAt(anchor, ZOOM_STEP_FACTOR);
    },
    { enabled: durationSec > 0 && canZoomIn },
  );

  useCommand(
    'view.zoomOut',
    () => {
      const anchor = zoomAnchorForCommand(
        viewportRef.current,
        getPlaybackPosition(),
        sizeRef.current.width,
      );
      zoomAt(anchor, 1 / ZOOM_STEP_FACTOR);
    },
    { enabled: durationSec > 0 && canZoomOut },
  );

  useCommand(
    'view.zoomToFit',
    () => {
      setRawViewport(fitWholeSongViewport(durationRef.current));
      resumeFollowPlayhead();
    },
    { enabled: durationSec > 0 && canZoomOut },
  );

  useCommand(
    'view.followPlayhead',
    () => {
      const state = useAudioStore.getState();
      const willEnable =
        state.followPlayhead && state.followPausedByScroll ? true : !state.followPlayhead;
      if (state.followPlayhead && state.followPausedByScroll) {
        resumeFollowPlayhead();
      } else {
        setFollowPlayhead(!state.followPlayhead);
      }
      if (willEnable) {
        const nextVp = followPlayheadPage(
          viewportRef.current,
          durationRef.current,
          getPlaybackPosition(),
        );
        if (nextVp) {
          viewportRef.current = nextVp;
          setRawViewport(nextVp);
        }
      }
    },
    { enabled: durationSec > 0, checked: followEnabled && !followPaused },
  );

  // Non-passive wheel handler for anchored zoom (Cmd/Ctrl+wheel & pinch) and horizontal scroll.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const onWheel = (event: WheelEvent) => {
      const width = sizeRef.current.width;
      const dur = durationRef.current;
      if (width <= 0 || dur <= 0) return;

      const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? width : 1;
      const dx = event.deltaX * scale;
      const dy = event.deltaY * scale;

      const wantsZoom = platform === 'macos' ? event.metaKey || event.ctrlKey : event.ctrlKey;
      if (wantsZoom) {
        event.preventDefault();
        if (dy === 0) return;
        const rect = el.getBoundingClientRect();
        const anchorX = event.clientX - rect.left;
        const clampedDelta = Math.max(-180, Math.min(180, dy));
        const factor = Math.exp(-clampedDelta * WHEEL_ZOOM_SENSITIVITY);
        setRawViewport((prev) => {
          const base = prev.visibleDurationSec <= 0 ? fitWholeSongViewport(dur) : prev;
          return zoomViewportAt(base, dur, width, anchorX, factor);
        });
        return;
      }

      const panDelta = Math.abs(dx) > 0.01 ? dx : event.shiftKey ? dy : 0;
      if (Math.abs(panDelta) > 0.01 && !isWholeSongViewport(viewportRef.current, dur)) {
        event.preventDefault();
        pauseFollowByScroll();
        setRawViewport((prev) => {
          const base = prev.visibleDurationSec <= 0 ? fitWholeSongViewport(dur) : prev;
          return panViewportByPx(base, dur, width, panDelta);
        });
      }
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', onWheel);
    };
  }, [pauseFollowByScroll, platform]);

  // Draw static waveform + ruler layers when zoom, scroll, size, theme, or peak data changes.
  useEffect(() => {
    const width = size.width;
    const dpr = size.dpr;
    const el = containerRef.current;
    if (!el || width <= 0) return;
    const colors = readTimelineColors(el);

    if (rulerCanvasRef.current) {
      drawRulerCanvas(
        rulerCanvasRef.current,
        width,
        RULER_HEIGHT,
        dpr,
        viewport,
        durationSec,
        i18n.language,
        colors,
        RESERVED_CONTROLS_PX,
        grid,
        t('shell.timeline.preRoll'),
      );
    }

    if (!unplayedCanvasRef.current || !playedCanvasRef.current) return;

    let peaksData: Int16Array | null = null;
    let levelMeta = selectPyramidLevel(activePeaksInfo, viewport.visibleDurationSec, width * dpr);

    if (peaksInfo && levelMeta) {
      const cached = getCachedPeakLevel(levelMeta.level);
      if (cached) {
        peaksData = cached;
      } else {
        void ensurePeakLevel(backend, levelMeta.level);
        // Immediate fallback from any already-cached coarser level (or overviewPeaks) so there is no flash.
        for (let l = levelMeta.level + 1; l < activePeaksInfo.levels.length; l++) {
          const fallbackCached = getCachedPeakLevel(l);
          if (fallbackCached) {
            peaksData = fallbackCached;
            levelMeta = activePeaksInfo.levels[l] ?? levelMeta;
            break;
          }
        }
        if (!peaksData && overviewPeaks) {
          peaksData = overviewPeaks;
          const coarsest = activePeaksInfo.levels[activePeaksInfo.levels.length - 1];
          if (coarsest) levelMeta = coarsest;
        }
      }
    } else if (!peaksInfo) {
      peaksData = fallback.triples;
      levelMeta = fallback.info.levels[0] ?? null;
    }

    if (!peaksData || !levelMeta) return;

    drawWaveformLayers(
      unplayedCanvasRef.current,
      playedCanvasRef.current,
      peaksData,
      activePeaksInfo.sampleRate,
      levelMeta.framesPerBucket,
      viewport,
      durationSec,
      width,
      waveHeight,
      dpr,
      colors,
      computeGridLines(grid, viewport, durationSec),
    );
  }, [
    activePeaksInfo,
    backend,
    durationSec,
    fallback,
    grid,
    i18n.language,
    overviewPeaks,
    peakEpoch,
    peaksInfo,
    size,
    t,
    themeEpoch,
    viewport,
    waveHeight,
  ]);

  // Direct DOM playhead, played-clip, aria-valuetext (throttled) and page-wise follow via AudioClock.
  const lastAriaSyncRef = useRef(0);
  const syncPlayheadDom = useCallback(
    (pos: number, forceAria = false) => {
      const vp = viewportRef.current;
      const width = sizeRef.current.width;
      const dur = durationRef.current;

      if (followRef.current.enabled && !followRef.current.paused) {
        const nextVp = followPlayheadPage(vp, dur, pos);
        if (nextVp) {
          viewportRef.current = nextVp;
          setRawViewport(nextVp);
        }
      }

      const activeVp = viewportRef.current;
      const rawX = timeToX(pos, activeVp, width);
      const clampedX = Math.max(0, Math.min(width, rawX));
      const inView = rawX >= -1 && rawX <= width + 1;

      if (playheadRef.current) {
        playheadRef.current.style.transform = `translateX(${String(clampedX)}px)`;
        playheadRef.current.style.opacity = inView ? '1' : '0';
      }
      if (playedClipRef.current) {
        const rightInset = Math.max(0, width - clampedX);
        playedClipRef.current.style.clipPath = `inset(0 ${String(rightInset)}px 0 0)`;
      }

      const now = performance.now();
      if (trackRef.current && (forceAria || now - lastAriaSyncRef.current >= 500)) {
        lastAriaSyncRef.current = now;
        trackRef.current.setAttribute('aria-valuenow', pos.toFixed(2));
        const liveGrid = gridRef.current;
        trackRef.current.setAttribute(
          'aria-valuetext',
          liveGrid
            ? t('shell.timeline.valueTextGrid', {
                current: formatTime(pos, i18n.language),
                total: formatTime(dur, i18n.language),
                bar: positionAt(liveGrid, pos).bar,
                beat: positionAt(liveGrid, pos).beat,
              })
            : t('shell.timeline.valueText', {
                current: formatTime(pos, i18n.language),
                total: formatTime(dur, i18n.language),
              }),
        );
      }
    },
    [i18n.language, t],
  );

  useLayoutEffect(() => {
    syncPlayheadDom(getPlaybackPosition(), true);
    return subscribePlaybackPosition((pos) => {
      syncPlayheadDom(pos, false);
    });
  }, [syncPlayheadDom, viewport, size, durationSec]);

  // Waveform pointer interaction: click/drag to scrub playhead.
  const waveDragRef = useRef<{ active: boolean; lastIpcMs: number } | null>(null);

  const clientXToTime = (clientX: number): number => {
    const el = trackRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const width = rect.width > 0 ? rect.width : sizeRef.current.width;
    return xToTime(clientX - rect.left, viewportRef.current, width, durationRef.current);
  };

  // Seek targets snap to beats while a grid exists; Alt seeks freely (S05).
  const snapSeek = (sec: number, free: boolean): number => {
    const g = gridRef.current;
    if (!g || free) return sec;
    return Math.max(0, Math.min(durationRef.current, snapToBeat(g, sec)));
  };

  const onWaveformPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || durationRef.current <= 0) return;
    event.currentTarget.focus();
    event.currentTarget.setPointerCapture(event.pointerId);
    const targetSec = snapSeek(clientXToTime(event.clientX), event.altKey);
    seekAudioPreview(targetSec);
    waveDragRef.current = { active: true, lastIpcMs: event.timeStamp };
    void backend.playbackSeek(targetSec);
  };

  const onWaveformPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const drag = waveDragRef.current;
    if (!drag?.active) return;
    const targetSec = snapSeek(clientXToTime(event.clientX), event.altKey);
    seekAudioPreview(targetSec);
    if (event.timeStamp - drag.lastIpcMs >= SEEK_IPC_THROTTLE_MS) {
      drag.lastIpcMs = event.timeStamp;
      void backend.playbackSeek(targetSec);
    }
  };

  const onWaveformPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    const drag = waveDragRef.current;
    if (!drag?.active) return;
    waveDragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    const targetSec = snapSeek(clientXToTime(event.clientX), event.altKey);
    void seekAudio(backend, targetSec);
  };

  // Ruler pointer interaction: click = seek, drag >= 4 px = define loop region,
  // Alt+drag = shift the whole grid (one history entry on release, S05).
  const rulerDragRef = useRef<{
    startClientX: number;
    startSec: number;
    draggingLoop: boolean;
    lastIpcMs: number;
    shifting: boolean;
    originGrid: typeof grid;
  } | null>(null);

  const onRulerPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || durationRef.current <= 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const shifting = event.altKey && Boolean(grid) && !grid?.locked;
    rulerDragRef.current = {
      startClientX: event.clientX,
      startSec: clientXToTime(event.clientX),
      draggingLoop: false,
      lastIpcMs: 0,
      shifting,
      originGrid: shifting ? grid : null,
    };
  };

  const onRulerPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const drag = rulerDragRef.current;
    if (!drag) return;
    if (drag.shifting && drag.originGrid) {
      // shiftGrid moves every tempo segment with the downbeat (S06c: setting
      // only `firstDownbeatSec` left the bar lines of a tempo map in place).
      const deltaSec = clientXToTime(event.clientX) - drag.startSec;
      applyGridLive(backend, shiftGrid(drag.originGrid, deltaSec, durationRef.current));
      return;
    }
    const dist = Math.abs(event.clientX - drag.startClientX);
    if (!drag.draggingLoop && dist < MIN_LOOP_DRAG_PX) return;
    drag.draggingLoop = true;

    const currentSec = clientXToTime(event.clientX);
    const minSpan = clampLoopSpan(durationRef.current);
    let startSec = Math.min(drag.startSec, currentSec);
    let endSec = Math.max(drag.startSec, currentSec);
    if (endSec - startSec < minSpan) {
      endSec = Math.min(durationRef.current, startSec + minSpan);
      startSec = Math.max(0, endSec - minSpan);
    }
    const next = { startSec, endSec, enabled: true };
    previewLoopRange(next);
    if (event.timeStamp - drag.lastIpcMs >= LOOP_IPC_THROTTLE_MS) {
      drag.lastIpcMs = event.timeStamp;
      void backend.playbackSetLoop(next);
    }
  };

  const onRulerPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    const drag = rulerDragRef.current;
    if (!drag) return;
    rulerDragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (drag.shifting && drag.originGrid) {
      const current = gridRef.current;
      if (current && current.firstDownbeatSec !== drag.originGrid.firstDownbeatSec) {
        commitLiveGridEdit(backend, drag.originGrid, 'shift', current);
      }
      return;
    }
    if (!drag.draggingLoop) {
      void seekAudio(backend, snapSeek(drag.startSec, event.altKey));
      trackRef.current?.focus();
      return;
    }
    const currentSec = clientXToTime(event.clientX);
    const minSpan = clampLoopSpan(durationRef.current);
    let startSec = Math.min(drag.startSec, currentSec);
    let endSec = Math.max(drag.startSec, currentSec);
    if (endSec - startSec < minSpan) {
      endSec = Math.min(durationRef.current, startSec + minSpan);
      startSec = Math.max(0, endSec - minSpan);
    }
    void setLoopRange(backend, { startSec, endSec, enabled: true });
  };

  // Loop edge handle dragging.
  const edgeDragRef = useRef<{ edge: 'start' | 'end'; lastIpcMs: number } | null>(null);

  const computeEdgeUpdate = (edge: 'start' | 'end', targetSec: number) => {
    const cur = useAudioStore.getState().loop;
    const minSpan = clampLoopSpan(durationRef.current);
    if (edge === 'start') {
      const startSec = Math.max(0, Math.min(targetSec, cur.endSec - minSpan));
      return { ...cur, startSec, enabled: true };
    }
    const endSec = Math.min(durationRef.current, Math.max(targetSec, cur.startSec + minSpan));
    return { ...cur, endSec, enabled: true };
  };

  const handleEdgePointerDown = (edge: 'start' | 'end', event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || durationRef.current <= 0) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    edgeDragRef.current = { edge, lastIpcMs: 0 };
  };

  const handleEdgePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const drag = edgeDragRef.current;
    if (!drag) return;
    event.stopPropagation();
    const next = computeEdgeUpdate(drag.edge, clientXToTime(event.clientX));
    previewLoopRange(next);
    if (event.timeStamp - drag.lastIpcMs >= LOOP_IPC_THROTTLE_MS) {
      drag.lastIpcMs = event.timeStamp;
      void backend.playbackSetLoop(next);
    }
  };

  const handleEdgePointerUp = (event: PointerEvent<HTMLDivElement>) => {
    const drag = edgeDragRef.current;
    if (!drag) return;
    event.stopPropagation();
    edgeDragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    const next = computeEdgeUpdate(drag.edge, clientXToTime(event.clientX));
    void setLoopRange(backend, next);
  };

  const handleEdgeKeyDown = (edge: 'start' | 'end', event: KeyboardEvent<HTMLDivElement>) => {
    const cur = useAudioStore.getState().loop;
    const dur = durationRef.current;
    if (dur <= 0) return;
    const step = event.shiftKey ? 2 : 0.5;
    // Page step is 10 s, matching the main timeline slider, so PageUp/PageDown
    // cover the same absolute distance whichever slider has focus. The
    // computeEdgeUpdate path below keeps the range and minimum-span clamps.
    const pageStep = 10;
    const minSpan = clampLoopSpan(dur);
    let nextVal: number | null = null;
    const base = edge === 'start' ? cur.startSec : cur.endSec;

    if (event.key === 'ArrowLeft') nextVal = base - step;
    else if (event.key === 'ArrowRight') nextVal = base + step;
    else if (event.key === 'PageDown') nextVal = base - pageStep;
    else if (event.key === 'PageUp') nextVal = base + pageStep;
    else if (event.key === 'Home') nextVal = edge === 'start' ? 0 : cur.startSec + minSpan;
    else if (event.key === 'End') nextVal = edge === 'start' ? cur.endSec - minSpan : dur;

    if (nextVal === null) return;
    event.preventDefault();
    event.stopPropagation();
    void setLoopRange(backend, computeEdgeUpdate(edge, nextVal));
  };

  // Timeline keyboard navigation (Home/End, Left/Right, PageUp/PageDown, I/O loop points).
  const onTimelineKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const dur = durationRef.current;
    if (dur <= 0) return;

    const current = getPlaybackPosition();
    const step = event.shiftKey ? 5 : 1;
    let nextPos: number | null = null;

    if (event.key === 'ArrowLeft') nextPos = current - step;
    else if (event.key === 'ArrowRight') nextPos = current + step;
    else if (event.key === 'PageDown') nextPos = current - 10;
    else if (event.key === 'PageUp') nextPos = current + 10;
    else if (event.key === 'Home') nextPos = 0;
    else if (event.key === 'End') nextPos = dur;

    if (nextPos !== null) {
      event.preventDefault();
      void seekAudio(backend, Math.max(0, Math.min(dur, nextPos)));
      return;
    }

    const keyLower = event.key.toLowerCase();
    if (keyLower === 'i' || event.key === '[') {
      event.preventDefault();
      const cur = useAudioStore.getState().loop;
      const minSpan = clampLoopSpan(dur);
      const endSec = cur.endSec > current + minSpan ? cur.endSec : dur;
      const startSec = Math.min(current, Math.max(0, endSec - minSpan));
      void setLoopRange(backend, { startSec, endSec, enabled: true });
    } else if (keyLower === 'o' || event.key === ']') {
      event.preventDefault();
      const cur = useAudioStore.getState().loop;
      const minSpan = clampLoopSpan(dur);
      const startSec = cur.startSec < current - minSpan ? cur.startSec : 0;
      const endSec = Math.max(current, Math.min(dur, startSec + minSpan));
      void setLoopRange(backend, { startSec, endSec, enabled: true });
    }
  };

  const setLoopPointAt = (edge: 'start' | 'end', sec: number) => {
    const dur = durationRef.current;
    if (dur <= 0) return;
    const cur = useAudioStore.getState().loop;
    const minSpan = clampLoopSpan(dur);
    if (edge === 'start') {
      const endSec = cur.endSec > sec + minSpan ? cur.endSec : dur;
      const startSec = Math.min(sec, Math.max(0, endSec - minSpan));
      void setLoopRange(backend, { startSec, endSec, enabled: true });
    } else {
      const startSec = cur.startSec < sec - minSpan ? cur.startSec : 0;
      const endSec = Math.max(sec, Math.min(dur, startSec + minSpan));
      void setLoopRange(backend, { startSec, endSec, enabled: true });
    }
  };

  const zoomInShortcut = useShortcutText('view.zoomIn');
  const zoomOutShortcut = useShortcutText('view.zoomOut');
  const loopShortcut = useShortcutText('playback.toggleLoop');
  const loopSectionShortcut = useShortcutText('playback.loopSection');
  const contextSection = project.sections.find((s) => s.id === contextSectionId) ?? null;
  const contextSectionIndex = contextSection
    ? project.sections.findIndex((s) => s.id === contextSection.id)
    : -1;

  // Loop overlay pixel bounds clipped to viewport.
  const hasLoopBounds = loop.endSec > loop.startSec && durationSec > 0;
  const rawLoopLeft = hasLoopBounds ? timeToX(loop.startSec, viewport, size.width) : 0;
  const rawLoopRight = hasLoopBounds ? timeToX(loop.endSec, viewport, size.width) : 0;
  const loopLeft = Math.max(0, rawLoopLeft);
  const loopRight = Math.min(size.width, rawLoopRight);
  const loopVisible = hasLoopBounds && loopRight > loopLeft;
  const startHandleInView = hasLoopBounds && rawLoopLeft >= -4 && rawLoopLeft <= size.width + 4;
  const endHandleInView = hasLoopBounds && rawLoopRight >= -4 && rawLoopRight <= size.width + 4;

  const initialPosDisplay = formatTime(0, i18n.language);
  const totalSecDisplay = formatTime(durationSec, i18n.language);

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <section
          ref={containerRef}
          aria-label={t('shell.timeline.label')}
          style={{ height }}
          onContextMenu={(event) => {
            const sec = clientXToTime(event.clientX);
            setContextPointSec(sec);
            const g = gridRef.current;
            setContextSectionId(
              g
                ? (sectionAtBar(project.sections, Math.max(0, barIndexAtSec(g, sec)))?.id ?? null)
                : null,
            );
          }}
          className="relative flex shrink-0 flex-col overflow-hidden bg-surface select-none"
        >
          {/* Time ruler: click = seek, drag = define loop */}
          <div
            onPointerDown={onRulerPointerDown}
            onPointerMove={onRulerPointerMove}
            onPointerUp={onRulerPointerUp}
            onPointerCancel={onRulerPointerUp}
            className="relative h-7 shrink-0 cursor-pointer border-b border-line"
          >
            <canvas ref={rulerCanvasRef} aria-hidden className="block size-full" />

            {/* Trailing zoom & follow controls (pointer-events isolated from ruler drag) */}
            <div
              onPointerDown={(e) => {
                e.stopPropagation();
              }}
              className="absolute top-0.5 right-1.5 z-20 flex items-center gap-0.5 rounded-control border border-line bg-surface/95 px-0.5"
            >
              <IconButton
                size="sm"
                label={t('commands.view.followPlayhead')}
                icon={<LocateFixed className="size-3.5" />}
                pressed={followEnabled && !followPaused}
                disabled={durationSec <= 0}
                onClick={() => executeCommand('view.followPlayhead', 'ui')}
              />
              <IconButton
                size="sm"
                label={t('commands.view.zoomOut')}
                shortcut={zoomOutShortcut}
                icon={<ZoomOut className="size-3.5" />}
                disabled={!canZoomOut}
                onClick={() => executeCommand('view.zoomOut', 'ui')}
              />
              <IconButton
                size="sm"
                label={t('commands.view.zoomToFit')}
                icon={<Maximize2 className="size-3.5" />}
                disabled={!canZoomOut}
                onClick={() => executeCommand('view.zoomToFit', 'ui')}
              />
              <IconButton
                size="sm"
                label={t('commands.view.zoomIn')}
                shortcut={zoomInShortcut}
                icon={<ZoomIn className="size-3.5" />}
                disabled={!canZoomIn}
                onClick={() => executeCommand('view.zoomIn', 'ui')}
              />
            </div>
          </div>

          {/* Per-segment BPM strip when multiple tempo segments exist (S08c) */}
          {showTempo && grid && (
            <TempoTrack
              grid={grid}
              viewport={viewport}
              width={size.width}
              durationSec={durationSec}
            />
          )}

          {/* Interactive section track (S06): drag boundaries, rename, context menu */}
          {hasSections && grid && (
            <SectionTrack
              project={project}
              viewport={viewport}
              width={size.width}
              durationSec={durationSec}
              onContextSection={(sectionId, sec) => {
                setContextSectionId(sectionId);
                setContextPointSec(sec);
              }}
            />
          )}

          {/* Screen-reader keyboard hints for the timeline and loop-edge sliders */}
          <span id={timelineHintId} className="sr-only">
            {t('shell.timeline.keyboardHint')}
          </span>
          <span id={loopEdgeHintId} className="sr-only">
            {t('shell.timeline.loopEdgeKeyboardHint')}
          </span>

          {/* Waveform track (accessible slider: keyboard seek + click/drag scrub) */}
          <div
            ref={trackRef}
            role="slider"
            tabIndex={0}
            aria-label={t('shell.timeline.label')}
            aria-describedby={timelineHintId}
            aria-valuemin={0}
            aria-valuemax={Math.round(durationSec * 100) / 100}
            aria-valuenow={0}
            aria-valuetext={t('shell.timeline.valueText', {
              current: initialPosDisplay,
              total: totalSecDisplay,
            })}
            onPointerDown={onWaveformPointerDown}
            onPointerMove={onWaveformPointerMove}
            onPointerUp={onWaveformPointerUp}
            onPointerCancel={onWaveformPointerUp}
            onKeyDown={onTimelineKeyDown}
            className="relative min-h-0 flex-1 cursor-pointer touch-pan-y focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink"
          >
            {/* Static unplayed waveform canvas */}
            <canvas
              ref={unplayedCanvasRef}
              aria-hidden
              className="pointer-events-none block size-full"
            />

            {/* Static played waveform canvas clipped at the playhead by the rAF loop */}
            <div ref={playedClipRef} aria-hidden className="pointer-events-none absolute inset-0">
              <canvas ref={playedCanvasRef} className="block size-full" />
            </div>
          </div>

          {/* Vocal-space strip (S06, View menu toggle) */}
          {showVocal && grid && vocalValues && (
            <VocalSpaceStrip
              grid={grid}
              values={vocalValues}
              viewport={viewport}
              width={size.width}
              height={VOCAL_HEIGHT}
              durationSec={durationSec}
              themeEpoch={themeEpoch}
            />
          )}

          {/* Scratch-take lanes under the beat (S13) */}
          {project.takes.length > 0 && (
            <TakeLanes
              project={project}
              viewport={viewport}
              width={size.width}
              themeEpoch={themeEpoch}
            />
          )}

          {/* Loop overlay spanning the full timeline */}
          {loopVisible && (
            <div
              aria-hidden={!loop.enabled}
              className="lwh-loop-region pointer-events-none absolute inset-y-0 z-10"
              style={{
                left: loopLeft,
                width: loopRight - loopLeft,
                backgroundColor: loop.enabled
                  ? 'color-mix(in srgb, var(--lwh-ink) 14%, transparent)'
                  : 'transparent',
              }}
            >
              {loop.enabled && (
                <>
                  <div className="lwh-loop-edge absolute inset-y-0 left-0 w-px bg-ink" />
                  <div className="lwh-loop-edge absolute inset-y-0 right-0 w-px bg-ink" />
                </>
              )}
            </div>
          )}

          {/* Draggable / keyboard-accessible loop edge handles */}
          {loop.enabled && startHandleInView && (
            <div
              role="slider"
              tabIndex={0}
              aria-label={t('shell.timeline.loopStart')}
              aria-describedby={loopEdgeHintId}
              aria-valuemin={0}
              aria-valuemax={Math.round(loop.endSec * 100) / 100}
              aria-valuenow={Math.round(loop.startSec * 100) / 100}
              aria-valuetext={formatTime(loop.startSec, i18n.language)}
              style={{ left: rawLoopLeft }}
              onPointerDown={(e) => {
                handleEdgePointerDown('start', e);
              }}
              onPointerMove={handleEdgePointerMove}
              onPointerUp={handleEdgePointerUp}
              onPointerCancel={handleEdgePointerUp}
              onKeyDown={(e) => {
                handleEdgeKeyDown('start', e);
              }}
              className="absolute inset-y-0 z-15 -ml-1.5 w-3 cursor-ew-resize touch-none focus-visible:outline-2 focus-visible:-outline-offset-1 focus-visible:outline-ink"
            >
              <span
                aria-hidden
                className="lwh-loop-edge rounded-tr absolute top-[18px] left-1.5 h-2.5 w-2 bg-ink"
              />
            </div>
          )}
          {loop.enabled && endHandleInView && (
            <div
              role="slider"
              tabIndex={0}
              aria-label={t('shell.timeline.loopEnd')}
              aria-describedby={loopEdgeHintId}
              aria-valuemin={Math.round(loop.startSec * 100) / 100}
              aria-valuemax={Math.round(durationSec * 100) / 100}
              aria-valuenow={Math.round(loop.endSec * 100) / 100}
              aria-valuetext={formatTime(loop.endSec, i18n.language)}
              style={{ left: rawLoopRight }}
              onPointerDown={(e) => {
                handleEdgePointerDown('end', e);
              }}
              onPointerMove={handleEdgePointerMove}
              onPointerUp={handleEdgePointerUp}
              onPointerCancel={handleEdgePointerUp}
              onKeyDown={(e) => {
                handleEdgeKeyDown('end', e);
              }}
              className="absolute inset-y-0 z-15 -ml-1.5 w-3 cursor-ew-resize touch-none focus-visible:outline-2 focus-visible:-outline-offset-1 focus-visible:outline-ink"
            >
              <span
                aria-hidden
                className="lwh-loop-edge rounded-tl absolute top-[18px] right-1.5 h-2.5 w-2 bg-ink"
              />
            </div>
          )}

          {/* Playhead line (2 px ink + top cap) moved exclusively via translateX() */}
          <div
            ref={playheadRef}
            aria-hidden
            style={{
              willChange: playbackState === 'playing' ? 'transform' : 'auto',
            }}
            className="lwh-playhead pointer-events-none absolute inset-y-0 left-0 z-20 -ml-px w-[2px] bg-ink"
          >
            <div className="-ml-[3px] h-2 w-2 rounded-b-[2px] bg-ink" />
          </div>
        </section>
      </ContextMenuTrigger>

      <ContextMenuContent>
        {contextSection && (
          <>
            <ContextMenuItem
              onSelect={() => {
                useProjectStore.getState().requestRenameSection(contextSection.id);
              }}
            >
              {t('structureUi.renameSection')}
            </ContextMenuItem>
            <ContextMenuItem
              onSelect={() => {
                void loopSectionById(backend, contextSection.id);
              }}
            >
              {t('structureUi.loopSection')}
              {loopSectionShortcut && (
                <ContextMenuShortcut>{loopSectionShortcut}</ContextMenuShortcut>
              )}
            </ContextMenuItem>
            <ContextMenuItem
              onSelect={() => {
                if (grid) {
                  void seekAudio(backend, barStartSec(grid, contextSection.startBar));
                }
              }}
            >
              {t('structureUi.playFromHere')}
            </ContextMenuItem>
            <ContextMenuSub>
              <ContextMenuSubTrigger>{t('structureUi.changeType')}</ContextMenuSubTrigger>
              <ContextMenuSubContent>
                {SECTION_KINDS.map((kind) => (
                  <ContextMenuItem
                    key={kind}
                    disabled={kind === contextSection.kind}
                    onSelect={() => {
                      changeSectionKindById(contextSection.id, kind);
                    }}
                  >
                    {sectionKindLabel(kind)}
                  </ContextMenuItem>
                ))}
              </ContextMenuSubContent>
            </ContextMenuSub>
            <ContextMenuItem
              disabled={contextSectionIndex + 1 >= project.sections.length}
              onSelect={() => {
                mergeWithNextSection(contextSection.id);
              }}
            >
              {t('commands.structure.mergeSection')}
            </ContextMenuItem>
            <ContextMenuItem
              onSelect={() => {
                deleteSectionById(contextSection.id);
              }}
            >
              {t('commands.structure.deleteSection')}
            </ContextMenuItem>
            <ContextMenuSeparator />
          </>
        )}
        <ContextMenuItem
          disabled={durationSec <= 0}
          onSelect={() => {
            const target = contextPointSec ?? getPlaybackPosition();
            void seekAudio(backend, target);
          }}
        >
          {t('shell.timeline.context.seekHere')}
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem
          disabled={durationSec <= 0}
          onSelect={() => {
            setLoopPointAt('start', contextPointSec ?? getPlaybackPosition());
          }}
        >
          {t('shell.timeline.context.setLoopStart')}
        </ContextMenuItem>
        <ContextMenuItem
          disabled={durationSec <= 0}
          onSelect={() => {
            setLoopPointAt('end', contextPointSec ?? getPlaybackPosition());
          }}
        >
          {t('shell.timeline.context.setLoopEnd')}
        </ContextMenuItem>
        <ContextMenuItem
          disabled={durationSec <= 0}
          onSelect={() => {
            void toggleLoop(backend);
          }}
        >
          {t('commands.playback.toggleLoop')}
          {loopShortcut && <ContextMenuShortcut>{loopShortcut}</ContextMenuShortcut>}
        </ContextMenuItem>
        <ContextMenuItem
          disabled={!loop.enabled && loop.startSec <= 0 && loop.endSec >= durationSec}
          onSelect={() => {
            void setLoopRange(backend, { startSec: 0, endSec: durationSec, enabled: false });
          }}
        >
          {t('shell.timeline.context.clearLoop')}
        </ContextMenuItem>
        {grid && (
          <>
            <ContextMenuSeparator />
            <ContextMenuItem
              disabled={grid.locked || durationSec <= 0}
              onSelect={() => {
                const sec = Math.max(
                  0,
                  Math.min(durationSec, contextPointSec ?? getPlaybackPosition()),
                );
                // Via shiftGrid so a tempo map moves along (S06c).
                applyGrid(
                  backend,
                  shiftGrid(grid, sec - grid.firstDownbeatSec, durationSec),
                  'downbeat',
                );
              }}
            >
              {t('shell.timeline.context.setDownbeatHere')}
            </ContextMenuItem>
            <ContextMenuItem
              onSelect={() => {
                applyGrid(backend, { ...grid, locked: !grid.locked, source: 'manual' }, 'lock', {
                  force: true,
                });
              }}
            >
              {grid.locked
                ? t('shell.timeline.context.unlockGrid')
                : t('shell.timeline.context.lockGrid')}
            </ContextMenuItem>
          </>
        )}
        <ContextMenuSeparator />
        <ContextMenuItem
          disabled={!canZoomOut}
          onSelect={() => executeCommand('view.zoomToFit', 'ui')}
        >
          {t('commands.view.zoomToFit')}
        </ContextMenuItem>
        <ContextMenuItem
          disabled={durationSec <= 0}
          onSelect={() => executeCommand('view.followPlayhead', 'ui')}
        >
          {t('commands.view.followPlayhead')}
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}
