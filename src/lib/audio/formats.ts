/**
 * Supported audio container / codec extensions for dialog filtering and drag-and-drop checks.
 * Matches `lwh-core::audio` (Symphonia codecs, Opus adapter, plus common ffmpeg-fallback containers).
 */
export const AUDIO_PICKER_EXTENSIONS = [
  'mp3',
  'wav',
  'flac',
  'ogg',
  'oga',
  'm4a',
  'aac',
  'opus',
  'aiff',
  'aif',
] as const;

const ACCEPTED_DROP_EXTENSIONS = new Set<string>([
  ...AUDIO_PICKER_EXTENSIONS,
  'alac',
  'caf',
  'ac3',
  'wma',
  'weba',
]);

/** Returns the base file name from a POSIX or Windows path. */
export function fileNameFromPath(path: string): string {
  const parts = path.split(/[/\\]/);
  return parts[parts.length - 1] ?? path;
}

/** Strips a single trailing file extension unless it is a leading dotfile. */
export function stripFileExtension(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot > 0 ? fileName.slice(0, dot) : fileName;
}

/** Lowercase extension without the leading dot, or empty string if none. */
export function extensionOfPath(path: string): string {
  const file = fileNameFromPath(path);
  const dot = file.lastIndexOf('.');
  return dot > 0 ? file.slice(dot + 1).toLowerCase() : '';
}

/** Returns true when `path` has a recognised audio file extension. */
export function isSupportedAudioPath(path: string): boolean {
  const ext = extensionOfPath(path);
  return ext !== '' && ACCEPTED_DROP_EXTENSIONS.has(ext);
}

export type DroppedAudioMatch =
  { kind: 'audio'; path: string } | { kind: 'unsupported'; fileName: string };

/**
 * Picks the first supported audio path from a dropped path list, or returns
 * `'unsupported'` with the first file name when none has an audio extension.
 */
export function pickDroppedAudioPath(paths: readonly string[]): DroppedAudioMatch | null {
  if (paths.length === 0) return null;
  for (const path of paths) {
    if (isSupportedAudioPath(path)) return { kind: 'audio', path };
  }
  return { kind: 'unsupported', fileName: fileNameFromPath(paths[0] ?? '') };
}
