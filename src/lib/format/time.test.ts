import { describe, expect, it } from 'vitest';
import { formatMeter, formatNumber, formatTime } from './time';

describe('formatTime', () => {
  it('uses the decimal separator of the UI language', () => {
    expect(formatTime(42.318, 'de', { fraction: true })).toBe('0:42,31');
    expect(formatTime(42.318, 'en', { fraction: true })).toBe('0:42.31');
  });

  it('shows minutes:seconds and hours only when needed', () => {
    expect(formatTime(192, 'de')).toBe('3:12');
    expect(formatTime(3723, 'en')).toBe('1:02:03');
  });

  it('treats invalid and negative values as zero', () => {
    expect(formatTime(Number.NaN, 'en')).toBe('0:00');
    expect(formatTime(-3, 'en', { fraction: true })).toBe('0:00.00');
  });
});

describe('formatNumber / formatMeter', () => {
  it('formats BPM with a decimal comma in German', () => {
    expect(formatNumber(92.5, 'de')).toBe('92,5');
    expect(formatNumber(92, 'en')).toBe('92');
    expect(formatMeter(3, 4)).toBe('3/4');
  });
});
