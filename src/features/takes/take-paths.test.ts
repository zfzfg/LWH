import { describe, expect, it } from 'vitest';
import type { Take } from '@/lib/project/types';
import { takeAudible, takeMixInputs, takePathInDir } from './take-paths';

function take(id: string, overrides: Partial<Take> = {}): Take {
  return {
    id,
    name: `Take ${id}`,
    fileName: `${id}.wav`,
    startSec: 1,
    durationSec: 4,
    sampleRate: 48000,
    channels: 1,
    createdAt: '2026-12-10T00:00:00Z',
    muted: false,
    solo: false,
    volume: 1,
    offsetMs: 0,
    ...overrides,
  };
}

describe('take paths and audibility (S13)', () => {
  it('joins folder and file name with either separator style', () => {
    expect(takePathInDir('/songs/night.takes', 'take-01.wav')).toBe(
      '/songs/night.takes/take-01.wav',
    );
    expect(takePathInDir('/songs/night.takes/', 'take-01.wav')).toBe(
      '/songs/night.takes/take-01.wav',
    );
    expect(takePathInDir('C:\\songs\\night.takes', 'take-01.wav')).toBe(
      'C:\\songs\\night.takes/take-01.wav',
    );
  });

  it('builds mixer inputs with resolved paths', () => {
    const inputs = takeMixInputs([take('a')], '/dir');
    expect(inputs).toHaveLength(1);
    const [first] = inputs;
    expect(first?.path).toBe('/dir/a.wav');
    expect(first?.take.id).toBe('a');
  });

  it('mirrors mute/solo audibility', () => {
    const a = take('a');
    const b = take('b', { solo: true });
    const c = take('c', { muted: true, solo: true });
    const all = [a, b, c];
    expect(takeAudible(a, [a])).toBe(true);
    expect(takeAudible(a, all)).toBe(false);
    expect(takeAudible(b, all)).toBe(true);
    expect(takeAudible(c, all)).toBe(false);
  });
});
