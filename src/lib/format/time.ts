/**
 * Timecode in the UI language (plan §3.5): "0:42,31" in German, "0:42.31" in
 * English; hours appear only when needed ("1:02:03").
 */
export function formatTime(
  seconds: number,
  locale: string,
  { fraction = false }: { fraction?: boolean } = {},
): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  const totalCentis = fraction ? Math.floor(safe * 100) : Math.floor(safe) * 100;
  const centis = totalCentis % 100;
  const totalSeconds = Math.floor(totalCentis / 100);
  const s = totalSeconds % 60;
  const m = Math.floor(totalSeconds / 60) % 60;
  const h = Math.floor(totalSeconds / 3600);
  const pad = (n: number) => String(n).padStart(2, '0');
  const base = h > 0 ? `${String(h)}:${pad(m)}:${pad(s)}` : `${String(m)}:${pad(s)}`;
  if (!fraction) return base;
  const decimal =
    new Intl.NumberFormat(locale).formatToParts(0.5).find((p) => p.type === 'decimal')?.value ??
    '.';
  return `${base}${decimal}${pad(centis)}`;
}

/** Time signature, e.g. "4/4". */
export function formatMeter(beatsPerBar: number, beatUnit: number): string {
  return `${String(beatsPerBar)}/${String(beatUnit)}`;
}

/** Number in the UI language ("92,5"). */
export function formatNumber(value: number, locale: string, maximumFractionDigits = 2): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits }).format(value);
}
