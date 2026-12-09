import { createContext, useContext } from 'react';
import type { Backend } from './types';

export const BackendContext = createContext<Backend | null>(null);

/** The backend provided by {@link BackendContext}; throws outside a provider. */
export function useBackend(): Backend {
  const backend = useContext(BackendContext);
  if (!backend) throw new Error('useBackend() must be used inside <BackendContext value={…}>');
  return backend;
}

/** Optional backend accessor for isolated leaf components rendered without a provider. */
export function useOptionalBackend(): Backend | null {
  return useContext(BackendContext);
}
