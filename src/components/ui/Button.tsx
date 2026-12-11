import { cva, type VariantProps } from 'class-variance-authority';
import { LoaderCircle } from 'lucide-react';
import { Slot } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils/cn';

/**
 * Buttons (plan §3.6, §3.8): 28/24/20 px high, verbs as labels, exactly one
 * primary per area. Press feedback scales to 0.97 (§3.7); hover only for fine
 * pointers.
 */
export const buttonVariants = cva(
  [
    'lwh-press inline-flex shrink-0 items-center justify-center gap-1.5 rounded-control font-medium whitespace-nowrap select-none',
    'transition-[background-color,color,border-color,transform] duration-[120ms] ease-out',
    'disabled:opacity-45 aria-disabled:opacity-45',
    '[&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0',
  ],
  {
    variants: {
      variant: {
        primary: 'bg-ink-strong text-on-ink enabled:not-aria-disabled:hover:bg-ink-hover',
        secondary:
          'border border-line-strong bg-raised text-fg-1 enabled:not-aria-disabled:hover:bg-fill-hover enabled:not-aria-disabled:active:bg-fill-pressed',
        ghost:
          'text-fg-1 enabled:not-aria-disabled:hover:bg-fill-hover enabled:not-aria-disabled:active:bg-fill-pressed',
        destructive:
          'border border-line-strong bg-raised text-danger enabled:not-aria-disabled:hover:bg-fill-hover enabled:not-aria-disabled:active:bg-fill-pressed',
      },
      size: {
        md: 'h-7 px-3 text-body',
        sm: 'h-6 px-2 text-footnote',
        xs: 'h-5 px-1.5 text-caption',
      },
    },
    defaultVariants: { variant: 'secondary', size: 'md' },
  },
);

export interface ButtonProps extends ComponentProps<'button'>, VariantProps<typeof buttonVariants> {
  /** Render the child element instead of a `<button>` (e.g. a link). */
  asChild?: boolean;
  /** Shows a spinner and blocks clicks while an action runs. */
  loading?: boolean;
}

export function Button({
  className,
  variant,
  size,
  asChild = false,
  loading = false,
  disabled,
  children,
  type = 'button',
  ...props
}: ButtonProps) {
  const Comp = asChild ? Slot.Root : 'button';
  return (
    <Comp
      type={asChild ? undefined : type}
      className={cn(buttonVariants({ variant, size }), className)}
      disabled={asChild ? undefined : (disabled ?? false) || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading && <LoaderCircle className="animate-spin" strokeWidth={1.75} aria-hidden />}
      {/* A Slot needs its single element wrapped as Slottable, otherwise the
          spinner sibling makes it reject the child. */}
      {asChild ? <Slot.Slottable>{children}</Slot.Slottable> : children}
    </Comp>
  );
}
