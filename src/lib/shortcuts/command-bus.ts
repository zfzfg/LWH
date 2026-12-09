import { useEffect, useRef } from 'react';
import { create } from 'zustand';
import type { CommandId } from './registry';

/** What a feature registers for a command. */
export interface CommandHandler {
  run: () => void | Promise<void>;
  /** Defaults to `true`. Disabled commands stay visible but greyed out (HIG). */
  enabled?: boolean;
  /** Overrides the label key, e.g. "Hide Sidebar" ↔ "Show Sidebar". */
  labelKey?: string;
  /** Current checkmark state for toggle commands. */
  checked?: boolean;
}

/** Where an invocation came from; used to drop duplicates. */
export type CommandSource = 'menu' | 'keyboard' | 'ui';

/**
 * A native menu accelerator and the webview keydown handler can both fire for
 * one key press (plan R10). The second trigger within this window is dropped.
 */
export const DEDUPE_WINDOW_MS = 150;

interface CommandBusState {
  handlers: Partial<Record<CommandId, CommandHandler>>;
  register: (id: CommandId, handler: CommandHandler) => () => void;
}

export const useCommandBus = create<CommandBusState>((set, get) => ({
  handlers: {},
  register: (id, handler) => {
    set((s) => ({ handlers: { ...s.handlers, [id]: handler } }));
    return () => {
      // Only remove our own registration (a newer one may have replaced it).
      if (get().handlers[id] === handler) {
        set((s) => {
          const { [id]: _removed, ...handlers } = s.handlers;
          return { handlers };
        });
      }
    };
  },
}));

const lastRun = new Map<CommandId, { at: number; source: CommandSource }>();

/** Test hook: forget dedupe history. */
export function resetCommandHistory(): void {
  lastRun.clear();
}

/** Whether a handler is registered and enabled. */
export function isCommandAvailable(id: CommandId): boolean {
  const handler = useCommandBus.getState().handlers[id];
  return handler !== undefined && handler.enabled !== false;
}

/**
 * Runs a command if it is available. Returns `true` if it ran. Errors are
 * reported through the global unhandled-rejection path (log + toast).
 */
export function executeCommand(
  id: CommandId,
  source: CommandSource,
  now: number = performance.now(),
): boolean {
  const handler = useCommandBus.getState().handlers[id];
  if (!handler || handler.enabled === false) return false;
  const previous = lastRun.get(id);
  const isAcceleratorPair =
    previous !== undefined &&
    ((previous.source === 'menu' && source === 'keyboard') ||
      (previous.source === 'keyboard' && source === 'menu'));
  if (isAcceleratorPair && now - previous.at < DEDUPE_WINDOW_MS) {
    return false;
  }
  lastRun.set(id, { at: now, source });
  // A rejected promise is deliberately left unhandled: the global
  // `unhandledrejection` listener logs it and shows a toast.
  void handler.run();
  return true;
}

/**
 * Registers a handler for `id` while the component is mounted. `run` may change
 * between renders without re-registering.
 */
export function useCommand(
  id: CommandId,
  run: () => void | Promise<void>,
  options: { enabled?: boolean; labelKey?: string; checked?: boolean } = {},
): void {
  const runRef = useRef(run);
  useEffect(() => {
    runRef.current = run;
  });
  const { enabled = true, labelKey, checked } = options;
  useEffect(() => {
    const handler: CommandHandler = {
      run: () => runRef.current(),
      enabled,
      ...(labelKey !== undefined ? { labelKey } : {}),
      ...(checked !== undefined ? { checked } : {}),
    };
    return useCommandBus.getState().register(id, handler);
  }, [id, enabled, labelKey, checked]);
}
