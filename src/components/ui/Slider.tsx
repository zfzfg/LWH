import { Slider as Primitive } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils/cn';

export interface SliderProps extends ComponentProps<typeof Primitive.Root> {
  /** Accessible name of the thumb. */
  label: string;
  /** Spoken value, e.g. "150 %". */
  valueText?: string;
}

/**
 * Horizontal slider; arrow keys step, Page Up/Down jump, Home/End go to the limits.
 * `id` and `aria-describedby` go to the thumb — the focusable element screen
 * readers land on — not to the Root wrapper.
 */
export function Slider({
  className,
  label,
  valueText,
  id,
  'aria-describedby': describedBy,
  ...props
}: SliderProps) {
  return (
    <Primitive.Root
      className={cn(
        'relative flex h-5 w-full touch-none items-center select-none data-[disabled]:opacity-45',
        className,
      )}
      {...props}
    >
      <Primitive.Track className="relative h-1 grow overflow-hidden rounded-full bg-line-strong">
        <Primitive.Range className="absolute h-full bg-ink" />
      </Primitive.Track>
      <Primitive.Thumb
        id={id}
        aria-label={label}
        aria-describedby={describedBy}
        aria-valuetext={valueText}
        className="block size-4 rounded-full border border-line-strong bg-raised shadow-[0_1px_2px_rgb(0_0_0/0.25)] transition-transform duration-[120ms] ease-out active:scale-110"
      />
    </Primitive.Root>
  );
}
