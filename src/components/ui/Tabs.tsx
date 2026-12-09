import { Tabs as Primitive } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils/cn';

/** Tabs with a segmented look (inspector: Preview · Rhymes · AI). Switching is instant. */
export const Tabs = Primitive.Root;

export function TabsList({ className, ...props }: ComponentProps<typeof Primitive.List>) {
  return (
    <Primitive.List
      className={cn(
        'inline-flex h-7 items-center gap-0.5 rounded-control bg-fill-subtle p-0.5',
        className,
      )}
      {...props}
    />
  );
}

export function TabsTrigger({ className, ...props }: ComponentProps<typeof Primitive.Trigger>) {
  return (
    <Primitive.Trigger
      className={cn(
        'inline-flex h-6 flex-1 items-center justify-center gap-1.5 rounded-[4px] px-2.5 text-footnote font-medium whitespace-nowrap text-fg-2',
        'transition-[background-color,color] duration-[120ms] ease-out hover:text-fg-1',
        'data-[state=active]:bg-raised data-[state=active]:text-fg-1 data-[state=active]:shadow-[0_0_0_1px_var(--lwh-border)]',
        'disabled:opacity-45 [&_svg]:size-4',
        className,
      )}
      {...props}
    />
  );
}

export function TabsContent({ className, ...props }: ComponentProps<typeof Primitive.Content>) {
  return <Primitive.Content className={cn('outline-none', className)} {...props} />;
}
