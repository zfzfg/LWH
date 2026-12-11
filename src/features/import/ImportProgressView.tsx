import { AlertCircle } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Progress } from '@/components/ui/Progress';
import { Skeleton } from '@/components/ui/Skeleton';
import type { ImportProgress } from '@/lib/backend';
import { cn } from '@/lib/utils/cn';
import type { ImportErrorInfo } from '@/store/audioStore';

/** Heights (in % of container) approximating a rhythmic beat waveform silhouette. */
const SKELETON_BARS = [
  24, 42, 68, 52, 86, 62, 38, 74, 92, 58, 44, 79, 64, 34, 88, 72, 48, 82, 56, 40, 94, 66, 50, 76,
  60, 36, 84, 54, 46, 70, 58, 30,
];

interface ImportProgressViewProps {
  fileName: string;
  progress: ImportProgress | null;
  onCancel: () => void;
  overlay?: boolean;
}

/**
 * Determinate loading state shown during beat import (plan S03, §3.2):
 * skeleton waveform bars, stage label, determinate progress bar and Cancel.
 */
export function ImportProgressView({
  fileName,
  progress,
  onCancel,
  overlay = false,
}: ImportProgressViewProps) {
  const { t } = useTranslation();
  const stage = progress?.stage ?? 'hashing';
  const percent = Math.min(100, Math.max(0, Math.round(progress?.percent ?? 0)));
  const containerRef = useRef<HTMLDivElement>(null);

  // Modal overlay (S16 a11y audit): move focus into the dialog on open, keep
  // Tab inside it and restore the previous focus on close – the background
  // workspace must not stay reachable behind the scrim.
  useEffect(() => {
    if (!overlay) return;
    const container = containerRef.current;
    if (!container) return;
    const previous = document.activeElement as HTMLElement | null;
    container
      .querySelector<HTMLElement>('button, [href], input, [tabindex]:not([tabindex="-1"])')
      ?.focus();
    return () => {
      if (previous && document.contains(previous)) previous.focus();
    };
  }, [overlay]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        event.preventDefault();
        onCancel();
        return;
      }
      // Focus trap for the modal overlay (window-level, like Esc above).
      if (!overlay || event.key !== 'Tab') return;
      const container = containerRef.current;
      if (!container) return;
      const focusable = Array.from(
        container.querySelectorAll<HTMLElement>(
          'button:not(:disabled), [href], input:not(:disabled), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((el) => el.offsetParent !== null || el === document.activeElement);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) return;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onCancel, overlay]);

  return (
    <div
      ref={containerRef}
      className={cn(
        'flex w-full items-center justify-center p-8',
        overlay ? 'fixed inset-0 z-30 bg-scrim' : 'h-full bg-window',
      )}
      role="dialog"
      aria-modal={overlay || undefined}
      aria-labelledby="import-progress-title"
    >
      <div
        className={cn(
          'flex w-full max-w-md flex-col gap-5',
          overlay && 'rounded-dialog border border-line bg-overlay p-6 shadow-overlay',
        )}
      >
        <div className="flex flex-col gap-1 text-center">
          <h1
            id="import-progress-title"
            title={t('import.title', { file: fileName })}
            className="truncate text-title-3 font-semibold text-fg-1"
          >
            {t('import.title', { file: fileName })}
          </h1>
          <div className="flex items-center justify-between text-footnote text-fg-2">
            <span role="status">{t(`import.stages.${stage}`)}</span>
            <span className="tabular font-mono">{t('units.percent', { value: percent })}</span>
          </div>
        </div>

        {/* Waveform skeleton (decorative; screen readers track the progressbar below). */}
        <div
          aria-hidden
          className="flex h-24 w-full items-center justify-between gap-1 rounded-panel border border-line bg-surface px-4 py-3"
        >
          {SKELETON_BARS.map((height, index) => (
            <Skeleton
              key={index}
              className="w-1.5 shrink rounded-full"
              style={{ height: `${String(height)}%` }}
            />
          ))}
        </div>

        <Progress value={percent} aria-label={t(`import.stages.${stage}`)} />

        <div className="flex justify-center">
          <Button variant="secondary" onClick={onCancel}>
            {t('import.cancel')}
          </Button>
        </div>
      </div>
    </div>
  );
}

interface ImportErrorViewProps {
  error: ImportErrorInfo;
  onRetry: () => void;
  onDismiss: () => void;
}

/** Inline error state with actionable recovery when beat import fails from the welcome screen. */
export function ImportErrorView({ error, onRetry, onDismiss }: ImportErrorViewProps) {
  const { t } = useTranslation();
  const cardRef = useRef<HTMLDivElement>(null);

  // The element that had focus (import button or progress Cancel) unmounts
  // when this card appears, dropping keyboard focus to <body>. Move focus
  // into the card once on mount so Retry/Dismiss are one Tab away; the
  // global `:focus:not(:focus-visible)` rule keeps this programmatic focus
  // ring-free (same pattern as the welcome headings). Mount-only: a new
  // error remounts the card (the welcome screen unmounts it in between),
  // while re-renders with a fresh error object must not re-steal focus.
  useEffect(() => {
    cardRef.current?.focus();
  }, []);

  return (
    <div
      ref={cardRef}
      role="alert"
      tabIndex={-1}
      className="flex w-full max-w-md flex-col items-center gap-4 rounded-panel border border-line bg-surface p-6 text-center"
    >
      <span aria-hidden className="text-danger [&_svg]:size-8">
        <AlertCircle />
      </span>
      <div className="flex flex-col gap-1.5">
        <h2 className="text-body font-semibold text-fg-1">
          {t('import.errorTitle', { file: error.fileName })}
        </h2>
        <p className="text-footnote text-fg-2">{error.message}</p>
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        <Button variant="primary" onClick={onRetry}>
          {t('import.retry')}
        </Button>
        <Button variant="secondary" onClick={onDismiss}>
          {t('import.back')}
        </Button>
      </div>
    </div>
  );
}
