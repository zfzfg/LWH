import type { UiPlatform } from '@/lib/platform';
import { isPlainKey, matchesAccelerator, parseAccelerator, type Accelerator } from './accelerator';
import { executeCommand, isCommandAvailable } from './command-bus';
import { COMMAND_IDS, commandDef, commandKeys, type CommandId } from './registry';

interface Binding {
  id: CommandId;
  acc: Accelerator;
}

const bindingCache = new Map<UiPlatform, Binding[]>();

/** All key bindings of a platform, parsed once. */
export function bindingsFor(platform: UiPlatform): Binding[] {
  let bindings = bindingCache.get(platform);
  if (!bindings) {
    bindings = COMMAND_IDS.flatMap((id) =>
      commandKeys(id, platform).map((text) => ({ id, acc: parseAccelerator(text) })),
    );
    bindingCache.set(platform, bindings);
  }
  return bindings;
}

const TEXT_INPUT_TYPES = new Set(['text', 'search', 'email', 'url', 'tel', 'password', 'number']);

/** Whether typing into `target` produces text (inputs, textareas, editors). */
export function isTextEntry(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target instanceof HTMLTextAreaElement) return true;
  if (target instanceof HTMLInputElement) return TEXT_INPUT_TYPES.has(target.type);
  return (
    target.isContentEditable ||
    target.closest('[contenteditable="true"], [contenteditable=""]') !== null ||
    target.getAttribute('role') === 'textbox'
  );
}

const ACTIVATION_KEY_OWNERS =
  'button, a[href], summary, [role="button"], [role="checkbox"], [role="switch"], ' +
  '[role="radio"], [role="tab"], [role="separator"]';

const TYPEAHEAD_KEY_OWNERS =
  'select, [role="menu"], [role="menuitem"], [role="listbox"], [role="option"], [role="combobox"]';

const SLIDER_KEY_OWNERS = '[role="slider"], input[type="range"]';

/**
 * Focused controls use Space/Enter (activation), letters (typeahead) or
 * Home/End (sliders jump to their limits) themselves. Space stays global on
 * sliders so play/pause keeps working while scrubbing.
 */
function ownsPlainKey(target: EventTarget | null, key: string): boolean {
  if (!(target instanceof Element)) return false;
  if (target.closest(TYPEAHEAD_KEY_OWNERS) !== null) return true;
  if ((key === 'Home' || key === 'End') && target.closest(SLIDER_KEY_OWNERS) !== null) return true;
  return (key === 'Space' || key === 'Enter') && target.closest(ACTIVATION_KEY_OWNERS) !== null;
}

/** Keys typed inside a modal dialog belong to it, not to the window behind. */
function insideModal(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('[aria-modal="true"]') !== null;
}

/**
 * The command a key press should trigger, or `null` if the browser (or the
 * focused control) should handle the key itself.
 */
export function commandForEvent(event: KeyboardEvent, platform: UiPlatform): CommandId | null {
  for (const { id, acc } of bindingsFor(platform)) {
    if (!matchesAccelerator(event, acc)) continue;
    const plain = isPlainKey(acc);
    if (isTextEntry(event.target) && (plain || commandDef(id).nativeInText)) return null;
    if (plain && ownsPlainKey(event.target, acc.key)) return null;
    // A modal dialog (export, unsaved changes, pronunciation …) is open:
    // single keys like R (record) or K (metronome) stayed live behind it.
    if (plain && insideModal(event.target)) return null;
    return id;
  }
  return null;
}

/**
 * Global keydown handler for all registered shortcuts. Listens on `window` in
 * the bubble phase so focused widgets (editor, menus) can claim keys first.
 */
export function installKeyboardShortcuts(getPlatform: () => UiPlatform): () => void {
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing) return;
    const id = commandForEvent(event, getPlatform());
    if (!id || !isCommandAvailable(id)) return;
    event.preventDefault();
    if (event.repeat && !commandDef(id).repeat) return;
    executeCommand(id, 'keyboard');
  };
  window.addEventListener('keydown', onKeyDown);
  return () => {
    window.removeEventListener('keydown', onKeyDown);
  };
}
