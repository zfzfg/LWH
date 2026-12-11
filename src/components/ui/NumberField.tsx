import { ChevronsLeftRight } from 'lucide-react';
import { useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils/cn';
import { inputClass } from './Input';
import { clampValue, parseLocaleNumber, roundToStep, scrubValue } from './number-field-logic';

export interface NumberFieldProps {
  value: number;
  onChange: (value: number) => void;
  /** Accessible name. */
  label: string;
  min: number;
  max: number;
  step?: number;
  /** Step with Shift held. */
  largeStep?: number;
  /** Unit after the number, e.g. "BPM" (screen readers get it via `aria-valuetext`). */
  unit?: string;
  maximumFractionDigits?: number;
  /** Id of the input; generated when omitted. */
  id?: string;
  /** Id of the hint element describing the input (`aria-describedby`). */
  'aria-describedby'?: string;
  disabled?: boolean;
  className?: string;
}

/**
 * Numeric input with arrow-key stepping and scrubbing (drag the handle left or
 * right, plan §3.8). Typed text is committed on Enter or blur; Escape reverts.
 * Accepts the decimal comma in German ("92,5").
 */
export function NumberField({
  value,
  onChange,
  label,
  min,
  max,
  step = 1,
  largeStep = step * 10,
  unit,
  maximumFractionDigits = 2,
  id,
  'aria-describedby': describedBy,
  disabled = false,
  className,
}: NumberFieldProps) {
  const { i18n } = useTranslation();
  const locale = i18n.language;
  const format = (v: number) =>
    new Intl.NumberFormat(locale, { maximumFractionDigits, useGrouping: false }).format(v);
  const [draft, setDraft] = useState<string | null>(null);
  const scrub = useRef<{ x: number; start: number } | null>(null);
  const generatedId = useId();
  const inputId = id ?? generatedId;

  const commit = (next: number) => {
    const clean = clampValue(roundToStep(next, step), min, max);
    if (clean !== value) onChange(clean);
  };

  const commitDraft = () => {
    if (draft === null) return;
    const parsed = parseLocaleNumber(draft, locale);
    if (parsed !== null) commit(parsed);
    setDraft(null);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    const delta = event.shiftKey ? largeStep : step;
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      const base = draft !== null ? (parseLocaleNumber(draft, locale) ?? value) : value;
      setDraft(null);
      commit(base + (event.key === 'ArrowUp' ? delta : -delta));
    } else if (event.key === 'Enter') {
      commitDraft();
    } else if (event.key === 'Escape' && draft !== null) {
      event.preventDefault();
      event.stopPropagation();
      setDraft(null);
    }
  };

  const onPointerDown = (event: PointerEvent<HTMLSpanElement>) => {
    if (disabled || event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    scrub.current = { x: event.clientX, start: value };
  };
  const onPointerMove = (event: PointerEvent<HTMLSpanElement>) => {
    if (!scrub.current) return;
    const s = event.shiftKey ? largeStep : step;
    commit(scrubValue(scrub.current.start, event.clientX - scrub.current.x, { step: s, min, max }));
  };
  const onPointerUp = (event: PointerEvent<HTMLSpanElement>) => {
    scrub.current = null;
    event.currentTarget.releasePointerCapture(event.pointerId);
  };

  return (
    <div className={cn('relative flex items-center', className)}>
      <input
        id={inputId}
        type="text"
        inputMode="decimal"
        role="spinbutton"
        aria-label={label}
        aria-describedby={describedBy}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={unit ? `${format(value)} ${unit}` : format(value)}
        disabled={disabled}
        value={draft ?? format(value)}
        onChange={(event) => {
          setDraft(event.target.value);
        }}
        onBlur={commitDraft}
        onKeyDown={onKeyDown}
        className={cn(inputClass, 'tabular pr-7 font-mono')}
      />
      <span
        aria-hidden
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        className={cn(
          'absolute right-1 inline-flex size-5 cursor-ew-resize items-center justify-center rounded-[4px] text-fg-3 hover:bg-fill-hover hover:text-fg-1',
          disabled && 'pointer-events-none',
        )}
      >
        <ChevronsLeftRight className="size-3.5" strokeWidth={1.75} />
      </span>
    </div>
  );
}
