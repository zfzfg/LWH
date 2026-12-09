import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils/cn';

/** A keyboard shortcut, set in the mono face with tabular figures. */
export function Kbd({ className, ...props }: ComponentProps<'kbd'>) {
  return (
    <kbd
      className={cn(
        'tabular inline-flex h-5 min-w-5 items-center justify-center rounded-[4px] border border-line px-1 font-mono text-caption text-fg-2',
        className,
      )}
      {...props}
    />
  );
}
