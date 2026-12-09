import { Component, type ErrorInfo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { useBackend, type Backend } from '@/lib/backend';
import { errorForLog } from '@/lib/errors';

interface Props {
  backend: Backend;
  children: ReactNode;
}

interface State {
  failed: boolean;
}

class Boundary extends Component<Props, State> {
  override state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  override componentDidCatch(error: unknown, info: ErrorInfo) {
    this.props.backend.log(
      'error',
      `render error: ${errorForLog(error)}\n${info.componentStack ?? ''}`,
    );
  }

  override render() {
    return this.state.failed ? <ErrorFallback /> : this.props.children;
  }
}

function ErrorFallback() {
  const { t } = useTranslation();
  const backend = useBackend();
  return (
    <div role="alert" className="flex h-full items-center justify-center bg-window p-8">
      <div className="flex max-w-md flex-col items-start gap-3">
        <h1 className="text-title-3 font-semibold">{t('errors.boundaryTitle')}</h1>
        <p className="text-fg-2">{t('errors.boundaryText')}</p>
        <div className="flex gap-2 pt-1">
          <Button
            variant="primary"
            onClick={() => {
              globalThis.location.reload();
            }}
          >
            {t('errors.reload')}
          </Button>
          <Button onClick={() => void backend.openFolder('logs')}>{t('errors.openLogs')}</Button>
        </div>
      </div>
    </div>
  );
}

/** Catches render errors, logs them and offers a reload instead of a white window. */
export function ErrorBoundary({ children }: { children: ReactNode }) {
  const backend = useBackend();
  return <Boundary backend={backend}>{children}</Boundary>;
}
