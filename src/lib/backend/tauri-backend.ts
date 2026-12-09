import { commands } from './bindings';
import type { AppInfo, Backend } from './types';

/** Backend talking to the Rust side through the generated, typed IPC bindings. */
export class TauriBackend implements Backend {
  readonly kind = 'tauri' as const;

  appInfo(): Promise<AppInfo> {
    return commands.appInfo();
  }
}
