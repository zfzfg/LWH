import { create } from 'zustand';
import type { Backend } from '@/lib/backend';
import type { AiRunRequest, AiSuggestion } from '@/lib/backend/types';

export type AiRunStatus = 'idle' | 'running' | 'done' | 'error';

interface AiState {
  status: AiRunStatus;
  /** Accumulated streamed reply text while running. */
  partialText: string;
  suggestions: AiSuggestion[];
  /** The command error of the last failed run (translated via `describeError`). */
  error: unknown;
  /** True when the last run ended by the user's own cancel. */
  cancelled: boolean;
  lastRequest: AiRunRequest | null;
  requestId: string | null;
  /** Bumped by the ⌘J command; the AI tab consumes it (S12). */
  nextLineNonce: number;
  run: (backend: Backend, request: AiRunRequest) => Promise<void>;
  cancel: (backend: Backend) => Promise<void>;
  requestNextLine: () => void;
  reset: () => void;
}

const cancelledRequestIds = new Set<string>();

function newRequestId(): string {
  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.randomUUID === 'function'
  ) {
    return globalThis.crypto.randomUUID();
  }
  return `ai-${String(Date.now())}-${Math.random().toString(36).slice(2, 10)}`;
}

function errorCode(error: unknown): string | null {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = error.code;
    return typeof code === 'string' ? code : null;
  }
  return null;
}

/** Session state of the AI tab (plan S12): one run at a time, cancellable. */
export const useAiStore = create<AiState>((set, get) => ({
  status: 'idle',
  partialText: '',
  suggestions: [],
  error: null,
  cancelled: false,
  lastRequest: null,
  requestId: null,
  nextLineNonce: 0,

  run: async (backend, request) => {
    if (get().status === 'running') return;
    const requestId = newRequestId();
    cancelledRequestIds.delete(requestId);
    const finalRequest: AiRunRequest = { ...request, requestId };
    set({
      status: 'running',
      partialText: '',
      suggestions: [],
      error: null,
      cancelled: false,
      lastRequest: finalRequest,
      requestId,
    });
    try {
      const suggestions = await backend.aiRun(finalRequest, (delta) => {
        set((state) => ({ partialText: state.partialText + delta }));
      });
      cancelledRequestIds.delete(requestId);
      set({ status: 'done', suggestions, requestId: null });
    } catch (error) {
      const byUser = cancelledRequestIds.has(requestId) || errorCode(error) === 'cancelled';
      cancelledRequestIds.delete(requestId);
      set({
        status: byUser ? 'idle' : 'error',
        cancelled: byUser,
        error: byUser ? null : error,
        requestId: null,
      });
    }
  },

  cancel: async (backend) => {
    const { status, requestId } = get();
    if (status !== 'running' || !requestId) return;
    cancelledRequestIds.add(requestId);
    await backend.aiCancel(requestId).catch(() => undefined);
  },

  requestNextLine: () => {
    set((state) => ({ nextLineNonce: state.nextLineNonce + 1 }));
  },

  reset: () => {
    cancelledRequestIds.clear();
    set({
      status: 'idle',
      partialText: '',
      suggestions: [],
      error: null,
      cancelled: false,
      lastRequest: null,
      requestId: null,
    });
  },
}));
