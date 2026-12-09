import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useBackend, type AppInfo } from '@/lib/backend';

type InfoState = { status: 'loading' } | { status: 'ready'; info: AppInfo } | { status: 'error' };

/**
 * Placeholder screen of S01: proves the typed IPC round trip (or the mock in the
 * browser). S02 replaces it with the real app shell.
 */
export function App() {
  const { t } = useTranslation();
  const backend = useBackend();
  const [state, setState] = useState<InfoState>({ status: 'loading' });

  useEffect(() => {
    let active = true;
    backend.appInfo().then(
      (info) => {
        if (active) setState({ status: 'ready', info });
      },
      (error: unknown) => {
        console.error('app_info failed', error);
        if (active) setState({ status: 'error' });
      },
    );
    return () => {
      active = false;
    };
  }, [backend]);

  return (
    <main className="placeholder">
      <h1 className="placeholder__title">{t('app.name')}</h1>
      <p className="placeholder__subtitle">{t('app.fullName')}</p>
      <p className="placeholder__status">{t('placeholder.status')}</p>

      <section className="placeholder__diagnostics" aria-labelledby="diagnostics-title">
        <h2 id="diagnostics-title">{t('placeholder.diagnostics')}</h2>
        {state.status === 'loading' && <p role="status">{t('placeholder.loading')}</p>}
        {state.status === 'error' && <p role="alert">{t('placeholder.error')}</p>}
        {state.status === 'ready' && (
          <dl>
            <dt>{t('placeholder.version')}</dt>
            <dd data-testid="app-version">{state.info.version}</dd>
            <dt>{t('placeholder.platform')}</dt>
            <dd>{t(`platform.${state.info.platform}`)}</dd>
            <dt>{t('placeholder.arch')}</dt>
            <dd>{state.info.arch}</dd>
            <dt>{t('placeholder.portable')}</dt>
            <dd>{state.info.portable ? t('placeholder.yes') : t('placeholder.no')}</dd>
            <dt>{t('placeholder.connection')}</dt>
            <dd>{t(`backend.${backend.kind}`)}</dd>
          </dl>
        )}
      </section>
    </main>
  );
}
