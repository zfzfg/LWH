import { ScrollArea as Primitive } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils/cn';

/** Scroll container with thin overlay scrollbars that appear on scroll/hover. */
export function ScrollArea({
  className,
  children,
  viewportClassName,
  focusable = false,
  ...props
}: ComponentProps<typeof Primitive.Root> & {
  viewportClassName?: string;
  /** Lets keyboard users focus the area and scroll it with the arrow keys (§3.9). */
  focusable?: boolean;
}) {
  return (
    <Primitive.Root type="scroll" className={cn('relative overflow-hidden', className)} {...props}>
      <Primitive.Viewport
        tabIndex={focusable ? 0 : undefined}
        // Radix wraps the content in `display: table` (grows with its widest
        // child), which defeats `truncate` inside – long names ran out of
        // the sidebar (S14e). Block keeps the content at the viewport width.
        className={cn('size-full rounded-[inherit] *:block!', viewportClassName)}
      >
        {children}
      </Primitive.Viewport>
      <Primitive.Scrollbar
        orientation="vertical"
        className="flex w-2.5 touch-none p-0.5 transition-opacity duration-150 select-none data-[state=hidden]:opacity-0"
      >
        <Primitive.Thumb className="relative flex-1 rounded-full bg-fill-pressed" />
      </Primitive.Scrollbar>
      <Primitive.Corner />
    </Primitive.Root>
  );
}
