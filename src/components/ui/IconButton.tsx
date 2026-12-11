import type { ComponentProps, ReactNode } from 'react';
import { cn } from '@/lib/utils/cn';
import { buttonVariants } from './Button';
import { Tooltip } from './Tooltip';

export interface IconButtonProps extends Omit<ComponentProps<'button'>, 'aria-label' | 'children'> {
  /** Accessible name and tooltip text – required, icons alone are not labels (§3.9). */
  label: string;
  icon: ReactNode;
  /** Formatted shortcut for the tooltip. */
  shortcut?: string | undefined;
  /** Toggle state (`aria-pressed`) for on/off buttons such as panel toggles. */
  pressed?: boolean | undefined;
  size?: 'md' | 'sm';
  tooltipSide?: 'top' | 'bottom' | 'left' | 'right';
}

/** 28 × 28 px icon button with tooltip (plan §3.6). */
export function IconButton({
  label,
  icon,
  shortcut,
  pressed,
  size = 'md',
  tooltipSide,
  className,
  type = 'button',
  ...props
}: IconButtonProps) {
  return (
    <Tooltip content={label} shortcut={shortcut} side={tooltipSide}>
      <button
        type={type}
        aria-label={label}
        aria-pressed={pressed}
        className={cn(
          buttonVariants({ variant: 'ghost' }),
          size === 'md' ? 'size-7 px-0' : 'size-6 px-0',
          'text-fg-2 enabled:not-aria-disabled:hover:text-fg-1 aria-pressed:text-ink',
          className,
        )}
        {...props}
      >
        {icon}
      </button>
    </Tooltip>
  );
}
