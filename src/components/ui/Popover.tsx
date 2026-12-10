import { Popover as Primitive } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils/cn';

export const Popover = Primitive.Root;
export const PopoverTrigger = Primitive.Trigger;
export const PopoverAnchor = Primitive.Anchor;
export const PopoverClose = Primitive.Close;

/** Scales in from its trigger (180 ms); keyboard-opened popovers appear instantly. */
export function PopoverContent({
  className,
  sideOffset = 6,
  align = 'center',
  ...props
}: ComponentProps<typeof Primitive.Content>) {
  return (
    <Primitive.Portal>
      <Primitive.Content
        sideOffset={sideOffset}
        align={align}
        collisionPadding={8}
        className={cn(
          'lwh-popover z-50 w-72 max-w-[calc(100vw-16px)] rounded-panel border border-line bg-overlay p-3 text-body text-fg-1 shadow-overlay outline-none',
          // Small windows / 200 % (S14e): scroll instead of running off screen.
          'max-h-(--radix-popover-content-available-height) overflow-y-auto overscroll-contain',
          'origin-(--radix-popover-content-transform-origin)',
          className,
        )}
        {...props}
      />
    </Primitive.Portal>
  );
}
