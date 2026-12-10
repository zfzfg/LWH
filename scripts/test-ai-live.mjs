#!/usr/bin/env node
/**
 * `pnpm test:ai:live` (plan S14d): runs the ignored live-provider harness
 * in `src-tauri/tests/ai_live.rs` with the explicit `LWH_AI_LIVE=1` gate.
 * The harness reads `env/api-keys.env` in memory only and redacts every
 * output line; this wrapper never touches the file itself. Never part of
 * `pnpm check` or CI.
 */
import { spawnSync } from 'node:child_process';

const result = spawnSync(
  'cargo',
  ['test', '-p', 'lwh', '--test', 'ai_live', '--', '--ignored', '--test-threads=1', '--nocapture'],
  {
    stdio: 'inherit',
    env: { ...process.env, LWH_AI_LIVE: '1' },
    shell: process.platform === 'win32',
  },
);
process.exit(result.status ?? 1);
