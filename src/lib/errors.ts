import { i18n, translate } from '@/i18n';

/** Error payload from Rust commands: `{ code, message, details? }` (plan §2.4). */
export interface CommandErrorLike {
  code: string;
  message: string;
  details?: string | null;
}

export function isCommandError(value: unknown): value is CommandErrorLike {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { code?: unknown }).code === 'string' &&
    typeof (value as { message?: unknown }).message === 'string'
  );
}

/** User-facing text for any error: translated by code, with optional file context. */
export function describeError(error: unknown, fileName?: string): string {
  if (isCommandError(error)) {
    if (fileName) {
      const fileKey = `errors.${error.code}WithFile`;
      if (i18n.exists(fileKey)) return translate(fileKey, { file: fileName });
    }
    const key = `errors.${error.code}`;
    if (i18n.exists(key)) return translate(key);
  }
  return translate('errors.unknown');
}

/** Technical description for the log (never shown untranslated in the UI). */
export function errorForLog(error: unknown): string {
  if (isCommandError(error)) {
    return `${error.code}: ${error.message}${error.details ? ` (${error.details})` : ''}`;
  }
  if (error instanceof Error) return `${error.name}: ${error.message}\n${error.stack ?? ''}`;
  return String(error);
}
