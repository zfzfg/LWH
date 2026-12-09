import { useEffect } from 'react';
import { Toaster } from '@/components/ui/Toaster';
import { TooltipProvider } from '@/components/ui/Tooltip';
import { SettingsApp } from '@/features/settings/SettingsApp';
import { StageApp } from '@/features/stage/StageApp';
import { useBackend } from '@/lib/backend';
import { ErrorBoundary } from './ErrorBoundary';
import { MainApp } from './MainApp';

/**
 * Root of every window. Windows start hidden and are shown after the first
 * paint, so there is no white flash (plan §3.2 Loading).
 */
export function App() {
  const backend = useBackend();

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      backend.showWindow().catch((error: unknown) => {
        backend.log('error', `could not show window: ${String(error)}`);
      });
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [backend]);

  return (
    <TooltipProvider>
      <ErrorBoundary>
        {backend.window === 'settings' ? (
          <SettingsApp />
        ) : backend.window === 'stage' ? (
          <StageApp />
        ) : (
          <MainApp />
        )}
      </ErrorBoundary>
      <Toaster />
    </TooltipProvider>
  );
}
