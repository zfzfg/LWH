#!/usr/bin/env node
/**
 * `pnpm check` (plan S14b): runs the frontend and Rust gate lanes in
 * parallel instead of one long serial chain (plan section 0.5).
 *
 * Each lane runs its steps sequentially (later steps reuse earlier
 * artifacts, e.g. cargo test reuses the clippy build). Output is buffered
 * per step: a passed step prints one line with its duration, a failed step
 * prints its full output immediately so errors stay readable despite the
 * parallel lanes. Exit code is non-zero if any step failed. The individual
 * scripts (`pnpm lint`, `pnpm test:rust`, ...) are unchanged and remain the
 * way to run a single gate.
 *
 * Memory guard: the two lanes together can exhaust commit memory while
 * cargo compiles with all cores (observed on Windows: rustc allocator
 * failure, "paging file is too small"). So the cargo steps get a capped
 * job count and vitest a capped worker count, and a step that dies with
 * an out-of-memory signature is retried once alone after the other lane
 * has finished. Real failures are never retried or hidden.
 */
import { spawn } from 'node:child_process';
import { cpus } from 'node:os';
import process from 'node:process';

const isWindows = process.platform === 'win32';
const cpuCount = Math.max(2, cpus().length);
/** Half the cores for the parallel lanes; solo retries use all cores. */
const laneCpus = Math.max(2, Math.floor(cpuCount / 2));

const cargoEnv = { ...process.env, CARGO_BUILD_JOBS: String(laneCpus) };

/** @type {{ lane: string, name: string, command: string, args: string[], env?: NodeJS.ProcessEnv }[][]} */
const lanes = [
  [
    { lane: 'frontend', name: 'format:check', command: 'pnpm', args: ['run', 'format:check'] },
    { lane: 'frontend', name: 'lint', command: 'pnpm', args: ['run', 'lint'] },
    { lane: 'frontend', name: 'typecheck', command: 'pnpm', args: ['run', 'typecheck'] },
    {
      lane: 'frontend',
      name: 'test (vitest)',
      command: 'pnpm',
      args: ['exec', 'vitest', 'run', `--maxWorkers=${laneCpus}`],
    },
    { lane: 'frontend', name: 'vite build', command: 'pnpm', args: ['exec', 'vite', 'build'] },
  ],
  [
    {
      lane: 'rust',
      name: 'cargo fmt --check',
      command: 'cargo',
      args: ['fmt', '--all', '--check'],
    },
    {
      lane: 'rust',
      name: 'cargo clippy',
      command: 'cargo',
      args: ['clippy', '--workspace', '--all-targets', '--', '-D', 'warnings'],
      env: cargoEnv,
    },
    {
      lane: 'rust',
      name: 'cargo test',
      command: 'cargo',
      args: ['test', '--workspace'],
      env: cargoEnv,
    },
  ],
];

/** @type {Set<import('node:child_process').ChildProcess>} */
const running = new Set();
let interrupted = false;

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    interrupted = true;
    for (const child of running) child.kill();
  });
}

/**
 * Runs one step with buffered output.
 * @returns {Promise<{ ok: boolean, seconds: number, output: string, step: (typeof lanes)[number][number] }>}
 */
function runStep(step) {
  return new Promise((resolve) => {
    const started = performance.now();
    const chunks = [];
    const child = spawn(step.command, step.args, {
      // pnpm/cargo resolve through the shell on Windows (.cmd shims);
      // all args are fixed literals from this file, never user input.
      shell: isWindows,
      env: step.env ?? process.env,
    });
    running.add(child);
    child.stdout?.on('data', (data) => chunks.push(data));
    child.stderr?.on('data', (data) => chunks.push(data));
    child.on('error', (error) => {
      chunks.push(Buffer.from(`${step.command} failed to start: ${error.message}\n`));
      finish(-1);
    });
    child.on('close', (code) => finish(code ?? -1));

    let finished = false;
    function finish(code) {
      if (finished) return;
      finished = true;
      running.delete(child);
      const seconds = (performance.now() - started) / 1000;
      const output = Buffer.concat(chunks).toString('utf8');
      const label = `${step.lane}/${step.name}`;
      if (code === 0) {
        process.stdout.write(`✓ ${label} (${seconds.toFixed(1)}s)\n`);
      } else {
        process.stdout.write(`✗ ${label} (${seconds.toFixed(1)}s)\n`);
        process.stdout.write(output);
      }
      resolve({ ok: code === 0, seconds, output, step });
    }
  });
}

const OOM_SIGNATURE =
  /memory allocation of \d+ bytes failed|paging file is too small|os error 1455|Cannot allocate memory|ERR_WORKER_OUT_OF_MEMORY/i;

const startedAll = performance.now();
process.stdout.write('pnpm check — frontend and rust lanes in parallel\n');

const laneResults = await Promise.all(
  lanes.map(async (lane) => {
    /** @type {Awaited<ReturnType<typeof runStep>>[]} */
    const results = [];
    for (const step of lane) {
      if (interrupted) break;
      const result = await runStep(step);
      results.push(result);
      if (!result.ok) break;
    }
    return results;
  }),
);

const results = laneResults.flat();

// Solo retry for out-of-memory deaths only (see header): the other lane
// has finished by now, so the full machine is available to this step.
if (!interrupted) {
  for (const result of results) {
    if (result.ok || !OOM_SIGNATURE.test(result.output)) continue;
    process.stdout.write(
      `\n↻ ${result.step.lane}/${result.step.name} died out of memory — retrying alone\n`,
    );
    const retry = await runStep({ ...result.step, env: process.env });
    Object.assign(result, retry);
  }
}

const failed = results.filter((result) => !result.ok).length;
const totalSeconds = (performance.now() - startedAll) / 1000;

if (interrupted) {
  process.stdout.write(`\npnpm check interrupted after ${totalSeconds.toFixed(1)}s\n`);
  process.exit(130);
}
if (failed > 0) {
  process.stdout.write(
    `\npnpm check FAILED (${failed} step${failed === 1 ? '' : 's'}) in ${totalSeconds.toFixed(1)}s\n`,
  );
  process.exit(1);
}
process.stdout.write(`\npnpm check passed in ${totalSeconds.toFixed(1)}s\n`);
