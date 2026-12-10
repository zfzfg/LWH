import { Progress as ProgressPrimitive } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils/cn';

export interface ProgressProps extends ComponentProps<typeof ProgressPrimitive.Root> {
  /** 0–100; `null` = indeterminate. */
  value: number | null;
}

/** Determinate progress when possible (plan §3.2 Loading). */
export function Progress({ value, className, ...props }: ProgressProps) {
  return (
    <ProgressPrimitive.Root
      value={value}
      className={cn('relative h-1 w-full overflow-hidden rounded-full bg-fill-pressed', className)}
      {...props}
    >
      <ProgressPrimitive.Indicator
        className={cn(
          'h-full w-full origin-left bg-ink transition-transform duration-200 ease-out motion-reduce:transition-none',
          value === null && 'lwh-skeleton',
        )}
        style={{ transform: `scaleX(${String((value ?? 100) / 100)})` }}
      />
    </ProgressPrimitive.Root>
  );
}
