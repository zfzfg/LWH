import { defaultKeymap, historyKeymap } from '@codemirror/commands';
import type { KeyBinding } from '@codemirror/view';
import type { UiPlatform } from '@/lib/platform';
import { isPlainKey, parseAccelerator, type Accelerator } from '@/lib/shortcuts/accelerator';
import { COMMAND_IDS, commandDef, commandKeys } from '@/lib/shortcuts/registry';

/**
 * CodeMirror key bindings without the keys the app owns (plan §3.8, S07):
 * e.g. Mod-Enter (Play/Pause), Ctrl+Alt+↑/↓ (section jump), Alt+←/→ (bar
 * jump), Mod-/ (shortcut overview), Shift-Mod-k (stage window), Mod-l (loop).
 * The app's global keydown handler only sees a key when CodeMirror leaves it
 * alone, so conflicting editor defaults are dropped here.
 *
 * Exception: on macOS ⌥←/⌥→ stay word-wise cursor movement inside text
 * (a system-wide text convention, HIG `keyboards.md`); bar jumps there work
 * outside the editor.
 */

const CM_TO_ACCELERATOR_KEY: Record<string, string> = {
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  '/': 'Slash',
  '=': 'Equal',
  '-': 'Minus',
  ',': 'Comma',
  '.': 'Period',
  ' ': 'Space',
};

/** Parses a CodeMirror key name ("Shift-Mod-k") for `platform`. */
export function parseCmKey(name: string, platform: UiPlatform): Accelerator | null {
  // A trailing "-" is the minus key itself ("Mod--").
  const parts = name.endsWith('--') ? [...name.slice(0, -2).split('-'), '-'] : name.split('-');
  const key = parts.pop();
  if (key === undefined || key === '') return null;
  const acc: Accelerator = { meta: false, ctrl: false, alt: false, shift: false, key: '' };
  for (const part of parts) {
    if (part === 'Mod') {
      if (platform === 'macos') acc.meta = true;
      else acc.ctrl = true;
    } else if (part === 'Cmd' || part === 'Meta') acc.meta = true;
    else if (part === 'Ctrl' || part === 'Control') acc.ctrl = true;
    else if (part === 'Alt') acc.alt = true;
    else if (part === 'Shift') acc.shift = true;
    else return null;
  }
  acc.key = CM_TO_ACCELERATOR_KEY[key] ?? (key.length === 1 ? key.toUpperCase() : key);
  return acc;
}

function canonical(acc: Accelerator): string {
  return [acc.meta && 'meta', acc.ctrl && 'ctrl', acc.alt && 'alt', acc.shift && 'shift', acc.key]
    .filter(Boolean)
    .join('+');
}

/** Canonical names of all keys app commands claim inside text on `platform`. */
export function appOwnedKeys(platform: UiPlatform): Set<string> {
  const owned = new Set<string>();
  for (const id of COMMAND_IDS) {
    if (commandDef(id).nativeInText) continue;
    for (const text of commandKeys(id, platform)) {
      const acc = parseAccelerator(text);
      if (isPlainKey(acc)) continue;
      if (platform === 'macos' && acc.alt && !acc.meta && !acc.ctrl) {
        if (acc.key === 'Left' || acc.key === 'Right') continue;
      }
      owned.add(canonical(acc));
    }
  }
  return owned;
}

/** The binding's effective key on `platform` (CodeMirror picks `mac` on macOS). */
function effectiveKey(binding: KeyBinding, platform: UiPlatform): string | undefined {
  if (platform === 'macos' && binding.mac) return binding.mac;
  if (platform === 'windows' && binding.win) return binding.win;
  if (platform === 'linux' && binding.linux) return binding.linux;
  return binding.key;
}

/** Default + history bindings minus app-owned keys, after the given extra bindings. */
export function editorKeymap(platform: UiPlatform, extra: readonly KeyBinding[]): KeyBinding[] {
  const owned = appOwnedKeys(platform);
  const allowed = (binding: KeyBinding) => {
    const key = effectiveKey(binding, platform);
    if (!key) return true;
    const acc = parseCmKey(key, platform);
    return !acc || !owned.has(canonical(acc));
  };
  return [...extra, ...defaultKeymap.filter(allowed), ...historyKeymap.filter(allowed)];
}

/** Test helper: canonical key names a keymap binds on `platform`. */
export function boundKeys(bindings: readonly KeyBinding[], platform: UiPlatform): string[] {
  return bindings.flatMap((b) => {
    const key = effectiveKey(b, platform);
    const acc = key ? parseCmKey(key, platform) : null;
    return acc ? [canonical(acc)] : [];
  });
}
