import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MockBackend } from '@/lib/backend/mock-backend';
import { jumpToEnd, resetAudioState, useAudioStore } from './audioStore';

function setDuration(durationSec: number): void {
  useAudioStore.getState().applyPlaybackStatus({
    state: 'paused',
    positionSec: 0,
    durationSec,
    loop: { startSec: 0, endSec: 0, enabled: false },
  });
}

beforeEach(() => {
  resetAudioState();
});

afterEach(() => {
  resetAudioState();
});

describe('jumpToEnd', () => {
  it('seeks to the track duration', async () => {
    const backend = new MockBackend();
    setDuration(192.5);

    await jumpToEnd(backend);

    expect(backend.calls).toContain('playbackSeek:192.5');
  });

  it('does nothing without loaded audio', async () => {
    const backend = new MockBackend();

    await jumpToEnd(backend);

    expect(backend.calls.some((call) => call.startsWith('playbackSeek:'))).toBe(false);
  });
});
