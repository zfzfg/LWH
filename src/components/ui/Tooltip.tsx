import { Tooltip as TooltipPrimitive } from 'radix-ui';
import type { ComponentProps, ReactNode } from 'react';
import { cn } from '@/lib/utils/cn';
import { Kbd } from './Kbd';

/**
 * Tooltip provider: ≈ 500 ms delay for the first tooltip, neighbours open
 * instantly and without animation (plan §3.7 rule 8).
 */
export function TooltipProvider(props: ComponentProps<typeof TooltipPrimitive.Provider>) {
  return <TooltipPrimitive.Provider delayDuration={500} skipDelayDuration={300} {...props} />;
}

export interface TooltipProps {
  content: ReactNode;
  /** Shortcut shown next to the text, already formatted for the platform. */
  shortcut?: string | undefined;
  side?: ComponentProps<typeof TooltipPrimitive.Content>['side'];
  children: ReactNode;
}

export function Tooltip({ content, shortcut, side = 'bottom', children }: TooltipProps) {
  return (
    <TooltipPrimitive.Root>
      <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content
          side={side}
          sideOffset={6}
          collisionPadding={8}
          className={cn(
            'lwh-tooltip z-50 flex max-w-72 items-center gap-2 rounded-control border border-line bg-overlay px-2 py-1 text-footnote text-fg-1 shadow-overlay',
            'origin-(--radix-tooltip-content-transform-origin)',
          )}
        >
          <span>{content}</span>
          {shortcut && <Kbd>{shortcut}</Kbd>}
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  );
}
