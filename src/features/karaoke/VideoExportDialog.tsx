import { Clapperboard, FolderOpen, Info } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/Dialog';
import { Input } from '@/components/ui/Input';
import { Progress } from '@/components/ui/Progress';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { toast } from '@/components/ui/Toaster';
import { useBackend, type VideoExportResolution } from '@/lib/backend';
import { VIDEO_EXPORT_FPS_OPTIONS } from '@/lib/backend/defaults';
import { describeError, errorForLog, isCommandError } from '@/lib/errors';
import { analyzeLineHeuristic } from '@/lib/phonetics/heuristic-syllables';
import { syllableServiceFor } from '@/lib/phonetics/syllable-service';
import type { Project } from '@/lib/project/types';
import { timingMapFor } from '@/lib/timing/timing-engine';
import { defaultProjectSavePath } from '@/store/project-actions';
import { useProjectStore } from '@/store/projectStore';
import { updateSettings, useSettingsStore } from '@/store/settingsStore';
import {
  buildKaraokeItems,
  segmentsForItems,
  type KaraokeItem,
  type WipeSegment,
} from './karaoke-model';
import { KaraokeVideoRenderer } from './video-render';
import {
  capVideoExportResolution,
  defaultVideoEncodeDeps,
  exportKaraokeVideo,
  probeVideoExportSupport,
  VIDEO_DIMENSIONS,
  VideoExportUnsupportedError,
  type KaraokeVideoEncodeDeps,
} from './video-export';

/** Default file name for a karaoke video export („<Titel> Karaoke.mp4“). */
export function videoExportFileName(title: string): string {
  const clean = title
    .replace(/[\\/:*?"<>|]/g, '_')
    .trim()
    .replace(/^\.+|\.+$/g, '');
  return `${clean.length > 0 ? clean : 'project'} Karaoke.mp4`;
}

/** Joins a folder and a file name with the folder's own separator style. */
export function joinExportPath(dir: string, fileName: string): string {
  const trimmed = dir.trim();
  if (trimmed === '') return fileName;
  if (trimmed.endsWith('/') || trimmed.endsWith('\\')) return `${trimmed}${fileName}`;
  const separator = trimmed.includes('\\') ? '\\' : '/';
  return `${trimmed}${separator}${fileName}`;
}

interface VideoExportScene {
  items: KaraokeItem[];
  segments: Map<string, WipeSegment[]>;
}

interface VideoExportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  project: Project;
  /** Test seam: encoder/muxer factories (defaults are the real WebCodecs ones). */
  encodeDepsOverride?: Partial<KaraokeVideoEncodeDeps>;
}

type ExportPhase = 'idle' | 'rendering' | 'writing';

/**
 * Karaoke video export (MP4, H.264 + AAC 320 kbit/s): resolution and frame
 * rate are selectable, the destination folder defaults to the saved standard
 * folder (`videoExportDir`) or beside the project file, and can be changed
 * for this export (the choice becomes the new standard).
 */
export function VideoExportDialog({
  open,
  onOpenChange,
  project,
  encodeDepsOverride,
}: VideoExportDialogProps) {
  const { t, i18n } = useTranslation();
  const backend = useBackend();
  const filePath = useProjectStore((s) => s.filePath);
  // The dialog mounts fresh on every open (see Inspector), so initial state
  // simply comes from the persisted settings.
  const initialSettings = useMemo(() => useSettingsStore.getState().settings, []);
  const [resolution, setResolution] = useState<VideoExportResolution>(
    initialSettings.videoExportResolution,
  );
  const [fps, setFps] = useState<number>(initialSettings.videoExportFps);
  const [destDir, setDestDir] = useState(initialSettings.videoExportDir ?? '');
  const [fileName, setFileName] = useState(() => videoExportFileName(project.meta.title));
  const [scene, setScene] = useState<VideoExportScene | null>(null);
  const [supported, setSupported] = useState<boolean | null>(null);
  const [maxResolution, setMaxResolution] = useState<VideoExportResolution | null>(null);
  const [audioBitrateKbps, setAudioBitrateKbps] = useState(320);
  const [phase, setPhase] = useState<ExportPhase>('idle');
  const [progress, setProgress] = useState(0);
  const [errorText, setErrorText] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  // The Inspector mounts this dialog only while open, so the content unmounts
  // together with the close and Radix cannot hand focus back by itself –
  // remember the opener at mount and restore focus when the dialog goes away.
  const [returnFocusTo] = useState<HTMLElement | null>(() =>
    document.activeElement instanceof HTMLElement ? document.activeElement : null,
  );
  useEffect(() => {
    const target = returnFocusTo;
    return () => {
      if (target && target !== document.body && target.isConnected) target.focus();
    };
  }, [returnFocusTo]);
  // While busy, the resolution/fps/destination controls are disabled: the
  // running render already captured them, so changing them could not take
  // effect and would only mislead. Progress and cancel stay available.
  const busy = phase !== 'idle';

  const numberFormat = useMemo(() => new Intl.NumberFormat(i18n.language), [i18n.language]);
  const hasScene = scene !== null && scene.items.length > 0;
  // The encoder may only handle sizes below the selection; the export then
  // runs at the highest supported size (with a hint) instead of failing.
  const effectiveResolution = capVideoExportResolution(resolution, maxResolution);
  const isResolutionCapped = effectiveResolution !== resolution;
  const resolutionLabel = (value: VideoExportResolution): string =>
    ({
      p360: t('videoExport.res360'),
      p480: t('videoExport.res480'),
      p720: t('videoExport.res720'),
      p1080: t('videoExport.res1080'),
    })[value];

  // The encoder maximum depends on the frame rate (a size may encode at
  // 30 fps but not at 60 fps), so re-probe whenever the fps selection
  // changes. While a re-probe is in flight the last known cap stays in
  // place instead of flickering to no cap; the active flag drops the
  // stale result of a superseded probe.
  useEffect(() => {
    if (!open) return;
    let active = true;
    void probeVideoExportSupport(fps).then((support) => {
      if (!active) return;
      setSupported(support.supported);
      setMaxResolution(support.maxResolution);
      if (support.audioBitrateKbps !== null) setAudioBitrateKbps(support.audioBitrateKbps);
    });
    return () => {
      active = false;
    };
  }, [open, fps]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    const language = project.meta.songLanguage;
    const items = buildKaraokeItems(timingMapFor(project));
    const service = syllableServiceFor(backend);
    service.request(
      language,
      items.filter((i) => i.kind === 'line').map((i) => i.text),
    );
    void service.flush().then(() => {
      if (!active) return;
      const wordsOf = (text: string) =>
        service.peek(language, text)?.words ?? analyzeLineHeuristic(language, text).words;
      setScene({ items, segments: segmentsForItems(items, wordsOf) });
    });
    return () => {
      active = false;
    };
  }, [open, backend, project]);

  const chooseFolder = async () => {
    const picked = await backend.pickDirectory(t('videoExport.destination'));
    if (!picked) return;
    setDestDir(picked);
    void updateSettings({ videoExportDir: picked });
  };

  const handleExport = async () => {
    if (busy || !scene || !hasScene) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setPhase('rendering');
    setProgress(0);
    setErrorText(null);
    void updateSettings({ videoExportResolution: resolution, videoExportFps: fps });
    let token: string | null = null;
    try {
      const audio = await backend.audioExportPrepare();
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- noUncheckedIndexedAccess in tsconfig.app
      const { width, height } = VIDEO_DIMENSIONS[effectiveResolution] ?? VIDEO_DIMENSIONS.p720;
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('canvas 2d context unavailable');
      try {
        await Promise.all([
          document.fonts.load(
            `600 ${String(Math.round(height / 12))}px "Atkinson Hyperlegible Next Variable"`,
          ),
          document.fonts.load(
            `${String(Math.round(height / 20))}px "Atkinson Hyperlegible Next Variable"`,
          ),
        ]);
      } catch {
        // Best effort: the canvas falls back to a system sans font.
      }
      const renderer = new KaraokeVideoRenderer(ctx);
      const texts = {
        preRoll: t('karaoke.preRoll'),
        barOf: (bar: number, total: number) => t('karaoke.barOf', { bar, total }),
        pause: (bars: number) =>
          t('karaoke.pause', { count: bars, value: numberFormat.format(bars) }),
      };
      const blob = await exportKaraokeVideo(
        defaultVideoEncodeDeps({
          canvas,
          width,
          height,
          fps,
          durationSec: project.audio.durationSec,
          audio,
          fetchAudioChunk: (start, count) => backend.audioExportChunk(start, count),
          drawFrame: (timeSec) => {
            renderer.draw({
              project,
              items: scene.items,
              segments: scene.segments,
              timeSec,
              texts,
            });
          },
          signal: controller.signal,
          onProgress: (fraction) => {
            const pct = Math.round(fraction * 100);
            setProgress((prev) => (prev === pct ? prev : pct));
          },
          ...encodeDepsOverride,
        }),
      );
      setPhase('writing');
      const cleanName =
        fileName.trim().length > 0 ? fileName.trim() : videoExportFileName(project.meta.title);
      const stemPath = defaultProjectSavePath(project, filePath, 'lwh').replace(/\.lwh$/i, '');
      const stemSlash = Math.max(stemPath.lastIndexOf('/'), stemPath.lastIndexOf('\\'));
      const besideProject = stemSlash >= 0 ? stemPath.slice(0, stemSlash + 1) : '';
      const dest = destDir.trim()
        ? joinExportPath(destDir.trim(), cleanName)
        : `${besideProject}${cleanName}`;
      token = await backend.exportFileBegin(dest);
      const chunkSize = 256 * 1024;
      for (let offset = 0; offset < blob.size; offset += chunkSize) {
        if (controller.signal.aborted) {
          throw new DOMException('The export was cancelled.', 'AbortError');
        }
        const bytes = new Uint8Array(await blob.slice(offset, offset + chunkSize).arrayBuffer());
        await backend.exportFileAppend(token, bytes);
      }
      await backend.exportFileFinish(token);
      token = null;
      toast.success(t('videoExport.done'));
      onOpenChange(false);
    } catch (error) {
      if (token) {
        await backend.exportFileAbort(token).catch(() => undefined);
      }
      if (error instanceof DOMException && error.name === 'AbortError') {
        backend.log('info', 'karaoke video export cancelled by user');
      } else if (error instanceof VideoExportUnsupportedError) {
        // The probe at open passed, so this failure is about the chosen
        // configuration (resolution or audio) – say what to try next.
        setErrorText(t('videoExport.unsupportedLower'));
      } else if (isCommandError(error) && error.code === 'invalidArgument') {
        backend.log('error', `karaoke video export failed: ${errorForLog(error)}`);
        setErrorText(t('videoExport.needsAudio'));
      } else {
        backend.log('error', `karaoke video export failed: ${errorForLog(error)}`);
        setErrorText(`${t('videoExport.failed')} ${describeError(error)}`);
      }
    } finally {
      abortRef.current = null;
      setPhase('idle');
    }
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && busy) abortRef.current?.abort();
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent width={560} closeLabel={t('shortcuts.close')}>
        <DialogHeader>
          <DialogTitle>{t('videoExport.title')}</DialogTitle>
          <DialogDescription>{t('videoExport.subtitle')}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-control border border-line bg-sidebar px-3 py-2">
            <SegmentedControl<VideoExportResolution>
              label={t('videoExport.resolution')}
              value={resolution}
              disabled={busy}
              onValueChange={setResolution}
              options={[
                { value: 'p360', label: t('videoExport.res360') },
                { value: 'p480', label: t('videoExport.res480') },
                { value: 'p720', label: t('videoExport.res720') },
                { value: 'p1080', label: t('videoExport.res1080') },
              ]}
            />
            <SegmentedControl<string>
              label={t('videoExport.fps')}
              value={String(fps)}
              disabled={busy}
              onValueChange={(value) => {
                setFps(Number(value));
              }}
              options={VIDEO_EXPORT_FPS_OPTIONS.map((value) => ({
                value: String(value),
                label: String(value),
              }))}
            />
            <span className="text-body text-fg-2">
              {t('videoExport.audio', { bitrate: audioBitrateKbps })}
            </span>
          </div>

          {isResolutionCapped && maxResolution !== null && (
            <div className="flex items-start gap-2 rounded-control border border-line bg-surface p-3 text-body text-fg-2">
              <Info
                className="mt-0.5 size-4 shrink-0 text-warning"
                strokeWidth={1.75}
                aria-hidden
              />
              <span>
                {t('videoExport.cappedAt', { resolution: resolutionLabel(maxResolution) })}
              </span>
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <label htmlFor="video-export-dir" className="text-body text-fg-1">
              {t('videoExport.destination')}
            </label>
            <div className="flex items-center gap-2">
              <Input
                id="video-export-dir"
                value={destDir}
                disabled={busy}
                placeholder={t('videoExport.defaultFolder')}
                onChange={(event) => {
                  setDestDir(event.target.value);
                }}
              />
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => {
                  void chooseFolder();
                }}
              >
                <FolderOpen aria-hidden />
                <span>{t('videoExport.chooseFolder')}</span>
              </Button>
            </div>
            <p className="text-footnote text-fg-2">{t('videoExport.destinationHint')}</p>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="video-export-name" className="text-body text-fg-1">
              {t('videoExport.fileName')}
            </label>
            <Input
              id="video-export-name"
              value={fileName}
              disabled={busy}
              aria-label={t('videoExport.fileName')}
              onChange={(event) => {
                setFileName(event.target.value);
              }}
            />
          </div>

          {supported === false && (
            <div className="flex items-start gap-2 rounded-control border border-line bg-surface p-3 text-body text-fg-2">
              <Info
                className="mt-0.5 size-4 shrink-0 text-warning"
                strokeWidth={1.75}
                aria-hidden
              />
              <span role="alert">{t('videoExport.unsupported')}</span>
            </div>
          )}
          {scene !== null && !hasScene && (
            <div className="flex items-start gap-2 rounded-control border border-line bg-surface p-3 text-body text-fg-2">
              <Info
                className="mt-0.5 size-4 shrink-0 text-warning"
                strokeWidth={1.75}
                aria-hidden
              />
              <span role="alert">{t('videoExport.needsGrid')}</span>
            </div>
          )}
          {errorText && (
            <div className="flex items-start gap-2 rounded-control border border-line bg-surface p-3 text-body text-fg-2">
              <Info
                className="mt-0.5 size-4 shrink-0 text-warning"
                strokeWidth={1.75}
                aria-hidden
              />
              <span role="alert">{errorText}</span>
            </div>
          )}

          {busy && (
            <div className="flex flex-col gap-1.5">
              <Progress
                value={phase === 'writing' ? null : progress}
                aria-label={t('videoExport.progressLabel', { percent: progress })}
              />
              <p className="text-footnote text-fg-2">
                {phase === 'writing'
                  ? t('videoExport.writing')
                  : `${t('videoExport.rendering')} ${t('videoExport.progressLabel', { percent: progress })}`}
              </p>
            </div>
          )}
        </div>

        <DialogFooter>
          {busy ? (
            <Button
              variant="primary"
              onClick={() => {
                abortRef.current?.abort();
              }}
            >
              <span>{t('videoExport.cancelExport')}</span>
            </Button>
          ) : (
            <>
              <Button
                variant="ghost"
                onClick={() => {
                  onOpenChange(false);
                }}
              >
                {t('videoExport.cancel')}
              </Button>
              <Button
                variant="primary"
                disabled={!hasScene || supported !== true}
                onClick={() => {
                  void handleExport();
                }}
              >
                <Clapperboard aria-hidden />
                <span>{t('videoExport.exportAction')}</span>
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
