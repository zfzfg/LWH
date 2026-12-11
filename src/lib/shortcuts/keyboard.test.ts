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

  it('routes Home/End to the transport start/end outside fields and sliders', () => {
    const area = document.createElement('div');
    document.body.append(area);
    for (const platform of ['macos', 'windows'] as const) {
      const home = new KeyboardEvent('keydown', { key: 'Home' });
      Object.defineProperty(home, 'target', { value: area });
      expect(commandForEvent(home, platform)).toBe('playback.toStart');

      const end = new KeyboardEvent('keydown', { key: 'End' });
      Object.defineProperty(end, 'target', { value: area });
      expect(commandForEvent(end, platform)).toBe('playback.toEnd');
    }
    area.remove();
  });

  it('leaves Home/End to text fields, editable content, selects and sliders', () => {
    // Each case: the root attached to the document + the event target inside it.
    const cases: { root: HTMLElement; target: HTMLElement }[] = [];

    const input = document.createElement('input');
    cases.push({ root: input, target: input });

    // CodeMirror-style editor: editable content, key pressed on a child node.
    const editable = document.createElement('div');
    editable.setAttribute('contenteditable', 'true');
    const inner = document.createElement('span');
    editable.append(inner);
    cases.push({ root: editable, target: inner });

    const textbox = document.createElement('div');
    textbox.setAttribute('role', 'textbox');
    cases.push({ root: textbox, target: textbox });

    const select = document.createElement('select');
    cases.push({ root: select, target: select });

    // Timeline waveform / loop-edge handles and the volume thumb: sliders own
    // Home/End (jump to their limits); only Space stays global there (above).
    const slider = document.createElement('div');
    slider.setAttribute('role', 'slider');
    const sliderChild = document.createElement('span');
    slider.append(sliderChild);
    cases.push({ root: slider, target: sliderChild });

    const range = document.createElement('input');
    range.setAttribute('type', 'range');
    cases.push({ root: range, target: range });

    for (const { root, target } of cases) {
      document.body.append(root);
      for (const key of ['Home', 'End']) {
        const event = new KeyboardEvent('keydown', { key });
        Object.defineProperty(event, 'target', { value: target });
        expect(commandForEvent(event, 'windows')).toBeNull();
        expect(commandForEvent(event, 'macos')).toBeNull();
      }
      root.remove();
    }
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
