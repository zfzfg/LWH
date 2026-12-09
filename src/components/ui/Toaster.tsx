import { Toaster as Sonner, type ToasterProps } from 'sonner';

/**
 * Toasts for confirmations and background events (plan §3.8). Sonner pauses its
 * timers on hover and while the window is hidden. Styled with LWH tokens.
 */
export function Toaster(props: ToasterProps) {
  return (
    <Sonner
      position="bottom-right"
      theme="system"
      gap={8}
      offset={16}
      toastOptions={{
        classNames: {
          toast:
            '!rounded-panel !border !border-line !bg-overlay !text-fg-1 !shadow-overlay !text-body !font-ui',
          description: '!text-fg-2 !text-footnote',
          actionButton: '!bg-ink-strong !text-on-ink !rounded-control !text-footnote',
          cancelButton: '!bg-fill-hover !text-fg-1 !rounded-control !text-footnote',
          error: '[&_[data-icon]]:!text-danger',
          warning: '[&_[data-icon]]:!text-warning',
          success: '[&_[data-icon]]:!text-success',
        },
      }}
      {...props}
    />
  );
}

export { toast } from 'sonner';
