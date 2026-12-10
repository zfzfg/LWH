import type { TakeMixInput } from '@/lib/backend/types';
import type { Take } from '@/lib/project/types';

/** Joins a takes folder and a bare WAV file name (either separator style). */
export function takePathInDir(dir: string, fileName: string): string {
  if (dir.endsWith('/') || dir.endsWith('\\')) return `${dir}${fileName}`;
  return `${dir}/${fileName}`;
}

/** Mixer inputs for all takes of a project (paths resolved in `dir`). */
export function takeMixInputs(takes: readonly Take[], dir: string): TakeMixInput[] {
  return takes.map((take) => ({ take: { ...take }, path: takePathInDir(dir, take.fileName) }));
}

/** Whether a take sounds right now (mute/solo mirror of the Rust mixer). */
export function takeAudible(take: Take, takes: readonly Take[]): boolean {
  if (take.muted) return false;
  const anySolo = takes.some((t) => t.solo);
  return !anySolo || take.solo;
}
