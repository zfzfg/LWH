import { X } from 'lucide-react';
import { Dialog as Primitive } from 'radix-ui';
import type { ComponentProps, ReactNode } from 'react';
import { cn } from '@/lib/utils/cn';

export const Dialog = Primitive.Root;
export const DialogTrigger = Primitive.Trigger;
export const DialogClose = Primitive.Close;

export const dialogOverlayClass = 'lwh-scrim fixed inset-0 z-50 bg-scrim';
// Never taller than the window (200 % interface size, S14e): the dialog scrolls
// as a whole instead of cutting off its buttons.
export const dialogContentClass =
  'lwh-dialog fixed top-1/2 left-1/2 z-50 flex max-h-[min(calc(100vh-24px),720px)] w-[min(calc(100vw-24px),var(--dialog-width,480px))] -translate-1/2 flex-col gap-4 overflow-y-auto overscroll-contain *:shrink-0 rounded-dialog border border-line bg-overlay p-5 text-fg-1 shadow-overlay outline-none';

export interface DialogContentProps extends ComponentProps<typeof Primitive.Content> {
  /** Accessible label of the close button; omit to hide the button. */
  closeLabel?: string;
  width?: number;
  children: ReactNode;
}

/** Centred dialog: opacity + scale 0.96 → 1 in 220 ms, exit 140 ms (plan §3.7). */
export function DialogContent({
  className,
  closeLabel,
  width,
  children,
  style,
  ...props
}: DialogContentProps) {
  return (
    <Primitive.Portal>
      <Primitive.Overlay className={dialogOverlayClass} />
      <Primitive.Content
        // Modal for assistive tech and for the shortcut handler: single-key
        // shortcuts (R, K, J …) must not reach the window behind (S13b).
        aria-modal
        className={cn(dialogContentClass, className)}
        style={{ ...(width ? { '--dialog-width': `${String(width)}px` } : {}), ...style }}
        {...props}
      >
        {children}
        {closeLabel && (
          <Primitive.Close
            aria-label={closeLabel}
            className="lwh-press absolute top-3 right-3 inline-flex size-6 items-center justify-center rounded-control text-fg-2 hover:bg-fill-hover hover:text-fg-1"
          >
            <X className="size-4" strokeWidth={1.75} aria-hidden />
          </Primitive.Close>
        )}
      </Primitive.Content>
    </Primitive.Portal>
  );
}

export function DialogHeader({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('flex flex-col gap-1 pr-8', className)} {...props} />;
}

export function DialogFooter({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('flex justify-end gap-2 pt-1', className)} {...props} />;
}

export function DialogTitle({ className, ...props }: ComponentProps<typeof Primitive.Title>) {
  return <Primitive.Title className={cn('text-title-3 font-semibold', className)} {...props} />;
}

export function DialogDescription({
  className,
  ...props
}: ComponentProps<typeof Primitive.Description>) {
  return <Primitive.Description className={cn('text-body text-fg-2', className)} {...props} />;
}
