import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { clampValue, parseLocaleNumber, roundToStep, scrubValue } from './number-field-logic';

describe('parseLocaleNumber', () => {
  it('accepts the decimal comma and the decimal point', () => {
    expect(parseLocaleNumber('92,5', 'de')).toBe(92.5);
    expect(parseLocaleNumber('92.5', 'de')).toBe(92.5);
    expect(parseLocaleNumber('92.5', 'en')).toBe(92.5);
    expect(parseLocaleNumber(' 1.234,5 ', 'de')).toBe(1234.5);
  });

  it('rejects garbage', () => {
    expect(parseLocaleNumber('', 'de')).toBeNull();
    expect(parseLocaleNumber('abc', 'en')).toBeNull();
    expect(parseLocaleNumber('1,2,3', 'en')).toBeNull();
  });
});

describe('scrubValue', () => {
  it('moves one step per 4 px and clamps', () => {
    const opts = { step: 0.5, min: 50, max: 220 };
    expect(scrubValue(92, 40, opts)).toBe(97);
    expect(scrubValue(92, -3, opts)).toBe(92);
    expect(scrubValue(219, 400, opts)).toBe(220);
  });

  it('always stays within the limits (property)', () => {
    fc.assert(
      fc.property(
        fc.double({ min: 50, max: 220, noNaN: true }),
        fc.integer({ min: -5000, max: 5000 }),
        (start, dx) => {
          const v = scrubValue(start, dx, { step: 0.01, min: 50, max: 220 });
          return v >= 50 && v <= 220;
        },
      ),
    );
  });
});

describe('roundToStep / clampValue', () => {
  it('avoids floating point artefacts', () => {
    expect(roundToStep(0.1 + 0.2, 0.01)).toBe(0.3);
    expect(clampValue(5, 1, 3)).toBe(3);
  });
});
