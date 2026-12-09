/** Rounds to the precision of `step` to avoid 0.1 + 0.2 artefacts. */
export function roundToStep(value: number, step: number): number {
  const decimals = Math.max(0, -Math.floor(Math.log10(step)));
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

export function clampValue(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Parses user input in the UI language: accepts "92,5" and "92.5", ignores
 * spaces and thousands separators. Returns `null` for anything else.
 */
export function parseLocaleNumber(text: string, locale: string): number | null {
  const parts = new Intl.NumberFormat(locale).formatToParts(12345.6);
  const group = parts.find((p) => p.type === 'group')?.value ?? ',';
  const decimal = parts.find((p) => p.type === 'decimal')?.value ?? '.';
  let normalized = text.trim().replace(/[\s\u00a0\u202f]/g, '');
  if (normalized === '') return null;
  // Both separators present: the locale's group separator is noise.
  if (normalized.includes(group) && normalized.includes(decimal)) {
    normalized = normalized.split(group).join('');
  }
  normalized = normalized.replace(decimal, '.').replace(',', '.');
  if (!/^[-+]?\d*\.?\d+$/.test(normalized)) return null;
  const value = Number(normalized);
  return Number.isFinite(value) ? value : null;
}

/** Value after dragging `dx` px from `start`: one step per `pxPerStep` px. */
export function scrubValue(
  start: number,
  dx: number,
  { step, min, max, pxPerStep = 4 }: { step: number; min: number; max: number; pxPerStep?: number },
): number {
  const steps = Math.trunc(dx / pxPerStep);
  return clampValue(roundToStep(start + steps * step, step), min, max);
}
