import { Switch as Primitive } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils/cn';

/** On/off switch; pair it with a visible `<label htmlFor>`. */
export function Switch({ className, ...props }: ComponentProps<typeof Primitive.Root>) {
  return (
    <Primitive.Root
      className={cn(
        'inline-flex h-[18px] w-8 shrink-0 items-center rounded-full border border-line-strong bg-fill-pressed p-px',
        'transition-[background-color,border-color] duration-[120ms] ease-out',
        'disabled:opacity-45 data-[state=checked]:border-ink-strong data-[state=checked]:bg-ink-strong',
        className,
      )}
      {...props}
    >
      <Primitive.Thumb
        className={cn(
          'block size-3.5 rounded-full bg-on-ink shadow-[0_1px_2px_rgb(0_0_0/0.3)]',
          'transition-transform duration-[160ms] ease-out data-[state=checked]:translate-x-3.5',
        )}
      />
    </Primitive.Root>
  );
}
