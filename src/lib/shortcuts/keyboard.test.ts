import { describe, expect, it, vi } from 'vitest';
import { useCommandBus } from './command-bus';
import { commandForEvent, installKeyboardShortcuts, isTextEntry } from './keyboard';

function press(target: HTMLElement, init: KeyboardEventInit) {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
}

describe('commandForEvent', () => {
  it('finds platform-specific shortcuts', () => {
    const event = new KeyboardEvent('keydown', { key: ',', metaKey: true });
    expect(commandForEvent(event, 'macos')).toBe('app.settings');
    expect(
      commandForEvent(new KeyboardEvent('keydown', { key: ',', ctrlKey: true }), 'windows'),
    ).toBe('app.settings');
  });

  it('leaves plain keys and native edit keys to text fields', () => {
    const input = document.createElement('input');
    document.body.append(input);
    const space = new KeyboardEvent('keydown', { key: ' ' });
    Object.defineProperty(space, 'target', { value: input });
    expect(commandForEvent(space, 'windows')).toBeNull();

    const undo = new KeyboardEvent('keydown', { key: 'z', ctrlKey: true });
    Object.defineProperty(undo, 'target', { value: input });
    expect(commandForEvent(undo, 'windows')).toBeNull();

    const settings = new KeyboardEvent('keydown', { key: ',', ctrlKey: true });
    Object.defineProperty(settings, 'target', { value: input });
    expect(commandForEvent(settings, 'windows')).toBe('app.settings');
    input.remove();
  });

  it('does not steal Space from a focused button, but lets plain letter keys through', () => {
    const button = document.createElement('button');
    const space = new KeyboardEvent('keydown', { key: ' ' });
    Object.defineProperty(space, 'target', { value: button });
    expect(commandForEvent(space, 'windows')).toBeNull();

    const j = new KeyboardEvent('keydown', { key: 'j' });
    Object.defineProperty(j, 'target', { value: button });
    expect(commandForEvent(j, 'windows')).toBe('playback.tapTiming');
  });

  it('allows Space play/pause when a slider (timeline or volume) has focus', () => {
    const slider = document.createElement('div');
    slider.setAttribute('role', 'slider');
    const space = new KeyboardEvent('keydown', { key: ' ' });
    Object.defineProperty(space, 'target', { value: slider });
    expect(commandForEvent(space, 'windows')).toBe('playback.playPause');
  });

  it('keeps single-key shortcuts out of modal dialogs (S13b)', () => {
    // Regression: with the export dialog open, R started a recording and K
    // toggled the metronome behind it.
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    const radio = document.createElement('button');
    radio.setAttribute('role', 'radio');
    dialog.append(radio);
    for (const key of ['r', 'k', 'j', 't']) {
      const event = new KeyboardEvent('keydown', { key });
      Object.defineProperty(event, 'target', { value: radio });
      expect(commandForEvent(event, 'windows')).toBeNull();
    }
    // Chorded shortcuts (save, undo …) keep working.
    const save = new KeyboardEvent('keydown', { key: 's', ctrlKey: true });
    Object.defineProperty(save, 'target', { value: radio });
    expect(commandForEvent(save, 'windows')).toBe('file.save');
  });
});

describe('isTextEntry', () => {
  it('recognizes text inputs, textareas and editable content', () => {
    const checkbox = Object.assign(document.createElement('input'), { type: 'checkbox' });
    const editable = document.createElement('div');
    editable.setAttribute('contenteditable', 'true');
    expect(isTextEntry(document.createElement('textarea'))).toBe(true);
    expect(isTextEntry(document.createElement('input'))).toBe(true);
    expect(isTextEntry(checkbox)).toBe(false);
    expect(isTextEntry(editable)).toBe(true);
    expect(isTextEntry(null)).toBe(false);
  });
});

describe('installKeyboardShortcuts', () => {
  it('runs available commands, prevents the default and ignores unavailable ones', () => {
    const uninstall = installKeyboardShortcuts(() => 'windows');
    const run = vi.fn();
    useCommandBus.getState().register('view.toggleSidebar', { run });

    const handled = press(document.body, { key: 'b', ctrlKey: true });
    expect(run).toHaveBeenCalledTimes(1);
    expect(handled.defaultPrevented).toBe(true);

    const ignored = press(document.body, { key: 's', ctrlKey: true });
    expect(ignored.defaultPrevented).toBe(false);
    uninstall();
  });

  it('ignores key repeat for non-repeating commands', () => {
    const uninstall = installKeyboardShortcuts(() => 'windows');
    const run = vi.fn();
    useCommandBus.getState().register('view.toggleSidebar', { run });
    press(document.body, { key: 'b', ctrlKey: true, repeat: true });
    expect(run).not.toHaveBeenCalled();
    uninstall();
  });
});
