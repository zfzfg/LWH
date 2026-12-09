import { toast } from '@/components/ui/Toaster';
import type { Backend } from '@/lib/backend';
import { describeError, errorForLog } from '@/lib/errors';

/** At most one error toast per interval, so a failing loop cannot flood the screen. */
const TOAST_INTERVAL_MS = 4000;

/**
 * Routes uncaught errors and unhandled promise rejections to the log and shows
 * a toast (plan S02). Returns a function that removes the handlers.
 */
export function installGlobalErrorHandlers(backend: Backend): () => void {
  let lastToast = -Infinity;
  const report = (error: unknown) => {
    backend.log('error', `uncaught: ${errorForLog(error)}`);
    const now = performance.now();
    if (now - lastToast > TOAST_INTERVAL_MS) {
      lastToast = now;
      toast.error(describeError(error));
    }
  };
  const onError = (event: ErrorEvent) => {
    report(event.error ?? event.message);
  };
  const onRejection = (event: PromiseRejectionEvent) => {
    event.preventDefault();
    report(event.reason);
  };
  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);
  return () => {
    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onRejection);
  };
}

/**
 * Forwards `console.warn/error` to the native log file so problems seen in the
 * webview end up in `lwh.log` too.
 */
export function forwardConsoleToLog(backend: Backend): void {
  if (backend.kind !== 'tauri') return;
  for (const level of ['warn', 'error'] as const) {
    const original = console[level].bind(console);
    console[level] = (...args: unknown[]) => {
      original(...args);
      backend.log(level, args.map((a) => (typeof a === 'string' ? a : errorForLog(a))).join(' '));
    };
  }
}
