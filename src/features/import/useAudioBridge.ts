import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from '@/components/ui/Toaster';
import { pickDroppedAudioPath } from '@/lib/audio/formats';
import type { Backend } from '@/lib/backend';
import { describeError, errorForLog } from '@/lib/errors';
import { useCommand } from '@/lib/shortcuts/command-bus';
import {
  importBeatFromPath,
  jumpToStart,
  pickAndImportBeat,
  toggleLoop,
  useAudioStore,
} from '@/store/audioStore';

/**
 * Connects native audio playback updates, output device change events,
 * window-wide drag & drop, and top-level import/playback commands.
 */
export function useAudioBridge(backend: Backend): void {
  const { t } = useTranslation();
  const playbackState = useAudioStore((s) => s.playbackState);
  const durationSec = useAudioStore((s) => s.durationSec);
  const loopEnabled = useAudioStore((s) => s.loop.enabled);
  const canTogglePlayback = playbackState !== 'stopped';
  const hasTimelineAudio = canTogglePlayback && durationSec > 0;

  useCommand('file.importBeat', () => void pickAndImportBeat(backend));

  useCommand(
    'playback.playPause',
    () => {
      const playing = useAudioStore.getState().playbackState === 'playing';
      if (!playing) {
        useAudioStore.getState().resumeFollowPlayhead();
      }
      const action = playing ? backend.playbackPause() : backend.playbackPlay();
      void action.catch((error: unknown) => {
        backend.log('error', `playback toggle failed: ${errorForLog(error)}`);
        toast.error(describeError(error));
      });
    },
    { enabled: canTogglePlayback },
  );

  useCommand('playback.toStart', () => void jumpToStart(backend), { enabled: hasTimelineAudio });

  useCommand('playback.toggleLoop', () => void toggleLoop(backend), {
    enabled: hasTimelineAudio,
    checked: loopEnabled,
  });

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
        backend.log('error', `playback subscribe failed: ${errorForLog(error)}`);
      });

    return () => {
      active = false;
      unlisten?.();
    };
  }, [backend]);

  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | undefined;

    void backend
      .onAudioDeviceChanged((payload) => {
        if (!active) return;
        if (payload.paused) {
          toast.warning(
            payload.deviceName
              ? t('import.devicePaused', { device: payload.deviceName })
              : t('import.devicePausedUnknown'),
          );
        } else if (payload.reason === 'deviceRerouted' && payload.deviceName) {
          toast.info(t('import.deviceRerouted', { device: payload.deviceName }));
        }
      })
      .then((fn) => {
        if (!active) fn();
        else unlisten = fn;
      })
      .catch((error: unknown) => {
        backend.log('warn', `device change listener failed: ${errorForLog(error)}`);
      });

    return () => {
      active = false;
      unlisten?.();
    };
  }, [backend, t]);

  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | undefined;

    void backend
      .onFileDrop((event) => {
        if (!active) return;
        if (event.type === 'enter' || event.type === 'over') {
          useAudioStore.getState().setDraggingFiles(true);
          return;
        }
        if (event.type === 'leave') {
          useAudioStore.getState().setDraggingFiles(false);
          return;
        }

        useAudioStore.getState().setDraggingFiles(false);
        const picked = pickDroppedAudioPath(event.paths);
        if (picked === null) return;
        if (picked.kind === 'unsupported') {
          toast.error(t('errors.unsupportedFormatWithFile', { file: picked.fileName }));
          return;
        }
        void importBeatFromPath(backend, picked.path);
      })
      .then((fn) => {
        if (!active) fn();
        else unlisten = fn;
      })
      .catch((error: unknown) => {
        backend.log('warn', `file drop listener failed: ${errorForLog(error)}`);
      });

    return () => {
      active = false;
      unlisten?.();
      useAudioStore.getState().setDraggingFiles(false);
    };
  }, [backend, t]);
}
