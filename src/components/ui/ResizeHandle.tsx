import { useRef, type KeyboardEvent, type PointerEvent } from 'react';
import { cn } from '@/lib/utils/cn';

export interface ResizeHandleProps {
  /** `vertical`: a vertical bar between columns; `horizontal`: between rows. */
  orientation: 'vertical' | 'horizontal';
  /** Current size in px of the panel this handle resizes. */
  value: number;
  min: number;
  max: number;
  /** +1 if moving right/down grows the panel, −1 if it shrinks it. */
  direction: 1 | -1;
  /** Accessible name, e.g. "Seitenleiste". */
  label: string;
  /** Live updates while dragging or pressing keys. */
  onResize: (size: number) => void;
  /** Final size after a drag or key press (persist here). */
  onCommit: (size: number) => void;
  className?: string;
}

const KEY_STEP = 8;
const KEY_STEP_LARGE = 32;

/**
 * Splitter with pixel limits (plan §3.3). Pointer Events with Pointer Capture,
 * no HTML5 drag & drop (§3.8); keyboard: arrows ± 8 px, Shift ± 32 px, Home/End.
 * Follows the pointer 1:1, no animation.
 */
export function ResizeHandle({
  orientation,
  value,
  min,
  max,
  direction,
  label,
  onResize,
  onCommit,
  className,
}: ResizeHandleProps) {
  const drag = useRef<{ start: number; size: number; last: number } | null>(null);
  const clamp = (size: number) => Math.round(Math.min(max, Math.max(min, size)));
  const axis = (event: PointerEvent) =>
    orientation === 'vertical' ? event.clientX : event.clientY;

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { start: axis(event), size: value, last: value };
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    const next = clamp(drag.current.size + (axis(event) - drag.current.start) * direction);
    if (next !== drag.current.last) {
      drag.current.last = next;
      onResize(next);
    }
  };
  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    const final = drag.current.last;
    drag.current = null;
    event.currentTarget.releasePointerCapture(event.pointerId);
    onCommit(final);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? KEY_STEP_LARGE : KEY_STEP;
    const grow = orientation === 'vertical' ? 'ArrowRight' : 'ArrowDown';
    const shrink = orientation === 'vertical' ? 'ArrowLeft' : 'ArrowUp';
    let next: number | null = null;
    if (event.key === grow) next = value + step * direction;
    else if (event.key === shrink) next = value - step * direction;
    else if (event.key === 'Home') next = min;
    else if (event.key === 'End') next = max;
    if (next === null) return;
    event.preventDefault();
    const clamped = clamp(next);
    onResize(clamped);
    onCommit(clamped);
  };

  /* A focusable separator is an interactive ARIA widget (window splitter pattern). */
  /* eslint-disable jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/no-noninteractive-tabindex */
  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label={label}
      aria-orientation={orientation}
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={max}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onKeyDown={onKeyDown}
      className={cn(
        'group relative z-10 shrink-0 touch-none outline-none',
        orientation === 'vertical' ? '-mx-1 w-2 cursor-col-resize' : '-my-1 h-2 cursor-row-resize',
        className,
      )}
    >
      <span
        aria-hidden
        className={cn(
          'absolute bg-line transition-colors duration-150 group-hover:bg-line-strong group-focus-visible:bg-ink group-active:bg-ink',
          orientation === 'vertical' ? 'inset-y-0 left-1/2 w-px' : 'inset-x-0 top-1/2 h-px',
        )}
      />
    </div>
  );
  /* eslint-enable jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/no-noninteractive-tabindex */
}
