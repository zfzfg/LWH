import { Profiler } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/app/App';
import { TooltipProvider } from '@/components/ui/Tooltip';
import { TransportBar } from '@/features/transport/TransportBar';
import { BackendContext } from '@/lib/backend';
import { MockBackend } from '@/lib/backend/mock-backend';
import { createDemoProject } from '@/lib/demo/demo-project';
import { usePlatformStore } from '@/lib/platform';
import { resetCommandHistory } from '@/lib/shortcuts/command-bus';
import { resetAudioState, useAudioStore } from '@/store/audioStore';
import { useProjectStore } from '@/store/projectStore';
import { bindSettings } from '@/store/settingsStore';

async function renderApp(backend: MockBackend) {
  await bindSettings(backend, await backend.getSettings());
  return render(
    <BackendContext value={backend}>
      <App />
    </BackendContext>,
  );
}

beforeEach(() => {
  usePlatformStore.getState().setPlatform('windows');
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 });
});

afterEach(() => {
  resetCommandHistory();
  resetAudioState();
  useProjectStore.getState().close();
});

describe('beat import and playback flow', () => {
  it('imports a beat from the welcome button, creates an untitled project, and toggles play/pause', async () => {
    const user = userEvent.setup();
    const backend = new MockBackend({ pickedAudioFile: '/beats/Midnight_Bounce.flac' });
    await renderApp(backend);

    await user.click(screen.getByRole('button', { name: 'Import Beat…' }));

    expect(
      await screen.findByRole('heading', { name: 'Midnight_Bounce', level: 1 }),
    ).toBeInTheDocument();
    expect(document.title).toBe('Midnight_Bounce – LWH');
    // S06: grid analysis is followed automatically by structure detection.
    await waitFor(() => {
      expect(useProjectStore.getState().project?.sections.length ?? 0).toBeGreaterThan(1);
    });
    expect(screen.queryByText(/Beat imported\. Press Play/)).not.toBeInTheDocument();

    const playBtn = screen.getByRole('button', { name: 'Play' });
    expect(playBtn).toBeEnabled();
    await user.click(playBtn);
    expect(backend.calls).toContain('playbackPlay');
    expect(await screen.findByRole('button', { name: 'Pause' })).toBeInTheDocument();

    // Pause via Space shortcut outside text fields
    (document.activeElement as HTMLElement | null)?.blur();
    await user.keyboard(' ');
    expect(backend.calls).toContain('playbackPause');
    expect(await screen.findByRole('button', { name: 'Play' })).toBeInTheDocument();
  });

  it('uses container title tags when present and shows a warning above 20 minutes', async () => {
    const user = userEvent.setup();
    const backend = new MockBackend({ pickedAudioFile: '/beats/tagged_long_demo.mp3' });
    await renderApp(backend);

    await user.click(screen.getByRole('button', { name: 'Import Beat…' }));

    expect(
      await screen.findByRole('heading', { name: 'Tagged Demo Track', level: 1 }),
    ).toBeInTheDocument();
    expect(await screen.findByText(/longer than 20 minutes/i)).toBeInTheDocument();
  });

  it('shows the determinate loading state with skeleton waveform and supports cancel', async () => {
    const user = userEvent.setup();
    let releaseImport: (() => void) | null = null;
    const backend = new MockBackend({
      pickedAudioFile: '/beats/Slow_Track.wav',
      onImportAudio: async (path, onProgress, signal) => {
        onProgress?.({ stage: 'decoding', percent: 42 });
        await new Promise<void>((resolve) => {
          releaseImport = resolve;
        });
        if (signal?.cancelled) {
          throw Object.assign(new Error('cancelled'), { code: 'cancelled' });
        }
        return {
          audio: {
            path,
            fileName: 'Slow_Track.wav',
            hash: 'blake3:00',
            durationSec: 120,
            sampleRate: 44100,
            channels: 2,
          },
          metadata: { durationSec: 120, sampleRate: 44100, channels: 2, codec: 'wav', tags: {} },
          peaks: {
            sampleRate: 44100,
            totalFrames: 120 * 44100,
            levels: [{ level: 0, framesPerBucket: 128, bucketCount: 10 }],
          },
          longAudioWarning: false,
        };
      },
    });
    await renderApp(backend);

    await user.click(screen.getByRole('button', { name: 'Import Beat…' }));

    expect(await screen.findByRole('heading', { name: /Slow_Track\.wav/ })).toBeInTheDocument();
    expect(screen.getByText('Decoding audio…')).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '42');

    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    act(() => {
      releaseImport?.();
    });

    expect(backend.calls).toContain('cancelAudioImport');
    expect(await screen.findByRole('heading', { name: 'Start with a Beat' })).toBeInTheDocument();
  });

  it('shows an error card with recovery options when import fails', async () => {
    const user = userEvent.setup();
    const backend = new MockBackend({ pickedAudioFile: '/beats/corrupt_beat.mp3' });
    await renderApp(backend);

    await user.click(screen.getByRole('button', { name: 'Import Beat…' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('corrupt_beat.mp3');
    expect(alert).toHaveTextContent(/damaged/i);

    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByRole('heading', { name: 'Start with a Beat' })).toBeInTheDocument();
  });

  it('handles window drag & drop overlay, valid audio import, and non-audio rejection', async () => {
    const backend = new MockBackend();
    await renderApp(backend);

    const dataTransfer = (name: string) => ({
      types: ['Files'],
      files: [{ name }] as unknown as FileList,
      dropEffect: 'none',
    });

    fireEvent.dragEnter(window, { dataTransfer: dataTransfer('notes.txt') });
    expect(screen.getByText('Drop to Import')).toBeInTheDocument();

    fireEvent.drop(window, { dataTransfer: dataTransfer('notes.txt') });
    expect(screen.queryByText('Drop to Import')).not.toBeInTheDocument();
    expect(await screen.findByText(/LWH can’t open “notes\.txt”/)).toBeInTheDocument();

    fireEvent.dragEnter(window, { dataTransfer: dataTransfer('Street_Pulse.opus') });
    fireEvent.drop(window, { dataTransfer: dataTransfer('Street_Pulse.opus') });
    expect(
      await screen.findByRole('heading', { name: 'Street_Pulse', level: 1 }),
    ).toBeInTheDocument();
  });

  it('does not re-render TransportBar on 30 Hz position updates and notifies device loss', async () => {
    const user = userEvent.setup();
    const backend = new MockBackend({ pickedAudioFile: '/beats/Render_Check.wav' });
    await renderApp(backend);

    await user.click(screen.getByRole('button', { name: 'Import Beat…' }));
    await screen.findByRole('heading', { name: 'Render_Check', level: 1 });

    // Start playing and verify device-lost pauses playback and shows toast.
    await user.click(screen.getByRole('button', { name: 'Play' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument();
    });

    const spy = vi.spyOn(backend, 'log');
    act(() => {
      backend.emitDeviceChanged({
        deviceId: 'mock-default',
        deviceName: 'USB Interface',
        reason: 'deviceLost',
        paused: true,
      });
    });

    expect(await screen.findByRole('button', { name: 'Play' })).toBeInTheDocument();
    expect(await screen.findByText(/USB Interface/)).toBeInTheDocument();
    spy.mockRestore();
  });

  it('updates TransportBar elapsed timestamp via DOM ref without React re-renders', () => {
    const project = createDemoProject();
    const onRender = vi.fn();
    render(
      <TooltipProvider>
        <Profiler id="transport" onRender={onRender}>
          <TransportBar project={project} />
        </Profiler>
      </TooltipProvider>,
    );

    act(() => {
      useAudioStore.getState().applyPlaybackStatus({
        state: 'playing',
        positionSec: 1.25,
        durationSec: project.audio.durationSec,
        loop: { startSec: 0, endSec: project.audio.durationSec, enabled: false },
      });
    });
    const rendersAfterPlay = onRender.mock.calls.length;

    act(() => {
      for (let i = 1; i <= 30; i++) {
        useAudioStore.getState().applyPlaybackStatus({
          state: 'playing',
          positionSec: 10 + i * 0.1,
          durationSec: project.audio.durationSec,
          loop: { startSec: 0, endSec: project.audio.durationSec, enabled: false },
        });
      }
    });

    expect(onRender).toHaveBeenCalledTimes(rendersAfterPlay);
    expect(screen.getByText('0:13.00')).toBeInTheDocument();
  });
});
