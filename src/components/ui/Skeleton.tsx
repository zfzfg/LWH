import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils/cn';

/** Placeholder while content loads (plan §3.2 Loading); pulses unless Reduced Motion. */
export function Skeleton({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      aria-hidden
      className={cn('lwh-skeleton rounded-control bg-fill-subtle', className)}
      {...props}
    />
  );
}
