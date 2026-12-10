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
  /**
   * Pending ⌘J request (S12): set by the command, consumed by the AI tab –
   * also when the tab only mounts because ⌘J opened it (S13b). Requests
   * older than {@link NEXT_LINE_REQUEST_TTL_MS} are ignored.
   */
  nextLineRequestAt: number | null;
  run: (backend: Backend, request: AiRunRequest) => Promise<void>;
  cancel: (backend: Backend) => Promise<void>;
  requestNextLine: () => void;
  /** Takes the pending ⌘J request if it is still fresh. */
  consumeNextLineRequest: (now?: number) => boolean;
  reset: () => void;
}

const cancelledRequestIds = new Set<string>();

/** A ⌘J press only starts a request within this time (tab still opening). */
export const NEXT_LINE_REQUEST_TTL_MS = 5000;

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
  nextLineRequestAt: null,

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
    set({ nextLineRequestAt: Date.now() });
  },

  consumeNextLineRequest: (now = Date.now()) => {
    const at = get().nextLineRequestAt;
    if (at === null) return false;
    set({ nextLineRequestAt: null });
    return now - at <= NEXT_LINE_REQUEST_TTL_MS;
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
      nextLineRequestAt: null,
    });
  },
}));
