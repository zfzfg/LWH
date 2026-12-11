import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Button, buttonVariants } from './Button';
import { IconButton } from './IconButton';
import { Input } from './Input';
import { NumberField } from './NumberField';
import { ResizeHandle } from './ResizeHandle';
import { SegmentedControl } from './SegmentedControl';
import { Select } from './Select';
import { Slider } from './Slider';
import { TooltipProvider } from './Tooltip';

describe('Button', () => {
  it('guards hover and active styling against aria-disabled in every variant', () => {
    expect(buttonVariants({ variant: 'primary' })).toContain(
      'enabled:not-aria-disabled:hover:bg-ink-hover',
    );
    expect(buttonVariants({ variant: 'primary' })).not.toContain('enabled:hover:');

    for (const variant of ['secondary', 'ghost', 'destructive'] as const) {
      const classes = buttonVariants({ variant });
      expect(classes).toContain('enabled:not-aria-disabled:hover:bg-fill-hover');
      expect(classes).toContain('enabled:not-aria-disabled:active:bg-fill-pressed');
      expect(classes).not.toContain('enabled:hover:');
      expect(classes).not.toContain('enabled:active:');
    }
  });

  it('keeps the guarded classes on a busy (aria-disabled) button without the unguarded ones', () => {
    render(<Button aria-disabled={true}>Busy</Button>);
    const button = screen.getByRole('button', { name: 'Busy' });
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button.className).toContain('enabled:not-aria-disabled:hover:bg-fill-hover');
    expect(button.className).toContain('enabled:not-aria-disabled:active:bg-fill-pressed');
    expect(button.className).not.toContain('enabled:hover:');
    expect(button.className).not.toContain('enabled:active:');
    expect(button.className).toContain('aria-disabled:opacity-45');
  });

  it('applies the guard through the asChild/Slot path', () => {
    const { container } = render(
      <Button asChild aria-disabled={true}>
        <span>Slot busy</span>
      </Button>,
    );
    const element = container.firstElementChild;
    expect(element).toHaveAttribute('aria-disabled', 'true');
    expect(element?.className).toContain('enabled:not-aria-disabled:hover:bg-fill-hover');
    expect(element?.className).not.toContain('enabled:hover:');
  });

  it('keeps the loading spinner inside the slotted element', () => {
    const { container } = render(
      <Button asChild loading>
        <span>Loading slot</span>
      </Button>,
    );
    const element = container.firstElementChild;
    expect(element).toHaveAttribute('aria-busy', 'true');
    expect(element).toHaveTextContent('Loading slot');
    expect(element?.querySelector('svg.animate-spin')).not.toBeNull();
  });

  it('keeps real-disabled opacity behavior unchanged', () => {
    render(<Button disabled>Disabled</Button>);
    const button = screen.getByRole('button', { name: 'Disabled' });
    expect(button).toBeDisabled();
    expect(button.className).toContain('disabled:opacity-45');
    expect(button.className).toContain('aria-disabled:opacity-45');
  });
});

describe('IconButton', () => {
  it('uses its label as accessible name and exposes toggle state', () => {
    render(
      <TooltipProvider>
        <IconButton label="Hide Sidebar" icon={<svg />} pressed />
      </TooltipProvider>,
    );
    expect(screen.getByRole('button', { name: 'Hide Sidebar' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('guards its hover text colour against aria-disabled', () => {
    render(
      <TooltipProvider>
        <IconButton label="Busy action" icon={<svg />} aria-disabled={true} />
      </TooltipProvider>,
    );
    const button = screen.getByRole('button', { name: 'Busy action' });
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button.className).toContain('enabled:not-aria-disabled:hover:text-fg-1');
    // Concatenated so the Tailwind scanner does not generate the unguarded class.
    expect(button.className).not.toContain('enabled:hover:' + 'text-fg-1');
    expect(button.className).not.toContain('enabled:hover:');
  });
});

describe('ResizeHandle', () => {
  it('resizes with the keyboard within its limits', () => {
    const onCommit = vi.fn();
    function Harness() {
      const [size, setSize] = useState(220);
      return (
        <ResizeHandle
          orientation="vertical"
          label="Sidebar width"
          value={size}
          min={180}
          max={320}
          direction={1}
          onResize={setSize}
          onCommit={onCommit}
        />
      );
    }
    render(<Harness />);
    const handle = screen.getByRole('separator', { name: 'Sidebar width' });
    fireEvent.keyDown(handle, { key: 'ArrowRight' });
    expect(handle).toHaveAttribute('aria-valuenow', '228');
    fireEvent.keyDown(handle, { key: 'ArrowLeft', shiftKey: true });
    expect(handle).toHaveAttribute('aria-valuenow', '196');
    fireEvent.keyDown(handle, { key: 'End' });
    expect(onCommit).toHaveBeenLastCalledWith(320);
  });

  it('follows the pointer 1:1, inverted for right-hand panels', () => {
    const onResize = vi.fn();
    const onCommit = vi.fn();
    render(
      <ResizeHandle
        orientation="vertical"
        label="Inspector width"
        value={320}
        min={280}
        max={480}
        direction={-1}
        onResize={onResize}
        onCommit={onCommit}
      />,
    );
    const handle = screen.getByRole('separator');
    fireEvent.pointerDown(handle, { button: 0, clientX: 500, pointerId: 1 });
    fireEvent.pointerMove(handle, { clientX: 460, pointerId: 1 });
    fireEvent.pointerUp(handle, { clientX: 460, pointerId: 1 });
    expect(onResize).toHaveBeenLastCalledWith(360);
    expect(onCommit).toHaveBeenCalledWith(360);
  });
});

describe('NumberField', () => {
  function Harness({ onChange }: { onChange: (v: number) => void }) {
    const [value, setValue] = useState(92);
    return (
      <NumberField
        label="Tempo"
        unit="BPM"
        value={value}
        min={50}
        max={220}
        step={0.01}
        largeStep={1}
        onChange={(v) => {
          setValue(v);
          onChange(v);
        }}
      />
    );
  }

  it('steps with arrow keys and Shift for large steps', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    const field = screen.getByRole('spinbutton', { name: 'Tempo' });
    await user.click(field);
    await user.keyboard('{ArrowUp}');
    expect(onChange).toHaveBeenLastCalledWith(92.01);
    await user.keyboard('{Shift>}{ArrowDown}{/Shift}');
    expect(onChange).toHaveBeenLastCalledWith(91.01);
    expect(field).toHaveAttribute('aria-valuetext', '91.01 BPM');
  });

  it('forwards id and aria-describedby to the spinbutton input', () => {
    render(
      <>
        <NumberField
          id="tempo-field"
          aria-describedby="tempo-hint"
          label="Tempo"
          value={92}
          min={50}
          max={220}
          onChange={() => undefined}
        />
        <p id="tempo-hint">Hint text</p>
      </>,
    );
    const field = screen.getByRole('spinbutton', { name: 'Tempo' });
    expect(field).toHaveAttribute('id', 'tempo-field');
    expect(field).toHaveAccessibleDescription(/Hint text/);
  });

  it('commits typed values on Enter and reverts on Escape', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    const field = screen.getByRole('spinbutton');
    await user.clear(field);
    await user.type(field, '140{Enter}');
    expect(onChange).toHaveBeenLastCalledWith(140);
    await user.clear(field);
    await user.type(field, '999{Escape}');
    expect(field).toHaveValue('140');
  });
});

describe('Select', () => {
  it('keeps long values on one truncated line with the full text as tooltip (S14e)', () => {
    const long = 'Mikrofonarray (Intel® Smart Sound Technologie für digitale Mikrofone, Kanal 1/2)';
    render(
      <Select
        value="a"
        onValueChange={() => undefined}
        label="Device"
        options={[
          { value: 'a', label: long },
          { value: 'b', label: 'Short' },
        ]}
      />,
    );
    const trigger = screen.getByRole('combobox', { name: 'Device' });
    expect(trigger).toHaveAttribute('title', long);
    expect(trigger).toHaveClass('whitespace-nowrap');
    expect(trigger.querySelector('.truncate')).toHaveTextContent(long);
  });

  it('forwards aria-describedby to the trigger', () => {
    render(
      <>
        <Select
          value="a"
          onValueChange={() => undefined}
          label="Device"
          aria-describedby="device-hint"
          options={[{ value: 'a', label: 'Short' }]}
        />
        <p id="device-hint">Hint text</p>
      </>,
    );
    expect(screen.getByRole('combobox', { name: 'Device' })).toHaveAccessibleDescription(
      /Hint text/,
    );
  });
});

describe('SegmentedControl', () => {
  it('forwards id and aria-describedby to the radiogroup', () => {
    render(
      <>
        <SegmentedControl
          id="count-in-group"
          aria-describedby="count-in-hint"
          label="Count-In"
          value="1"
          onValueChange={() => undefined}
          options={[
            { value: '1', label: '1 Bar' },
            { value: '2', label: '2 Bars' },
          ]}
        />
        <p id="count-in-hint">Hint text</p>
      </>,
    );
    const group = screen.getByRole('radiogroup', { name: 'Count-In' });
    expect(group).toHaveAttribute('id', 'count-in-group');
    expect(group).toHaveAccessibleDescription(/Hint text/);
  });
});

describe('Input', () => {
  it('forwards id and aria-describedby to the text field', () => {
    render(
      <>
        <Input id="name-field" aria-describedby="name-hint" aria-label="Name" />
        <p id="name-hint">Hint text</p>
      </>,
    );
    const field = screen.getByRole('textbox', { name: 'Name' });
    expect(field).toHaveAttribute('id', 'name-field');
    expect(field).toHaveAccessibleDescription(/Hint text/);
  });
});

describe('Slider', () => {
  it('draws the unfilled track with the strong line token so it stays perceivable', () => {
    render(
      <Slider label="Volume" value={[40]} min={0} max={100} onValueChange={() => undefined} />,
    );
    const thumb = screen.getByRole('slider', { name: 'Volume' });
    // Radix wraps the Thumb in a positioning span inside the Root; the Track
    // is the Root's first child.
    const track = thumb.parentElement?.parentElement?.firstElementChild;
    expect(track).toHaveClass('bg-line-strong');
    expect(track).not.toHaveClass('bg-fill-pressed');
    // The filled range keeps the ink token.
    expect(track?.firstElementChild).toHaveClass('bg-ink');
  });

  it('forwards id and aria-describedby to the thumb, not only the root', () => {
    render(
      <>
        <Slider
          id="volume-slider"
          aria-describedby="volume-hint"
          label="Volume"
          value={[40]}
          min={0}
          max={100}
          onValueChange={() => undefined}
        />
        <p id="volume-hint">Hint text</p>
      </>,
    );
    // The thumb is the focusable slider element screen readers land on;
    // the description must be on it, not only on the Root wrapper.
    const thumb = screen.getByRole('slider', { name: 'Volume' });
    expect(thumb).toHaveAttribute('id', 'volume-slider');
    expect(thumb).toHaveAccessibleDescription(/Hint text/);
  });
});
