import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Combobox } from './Combobox';

function ControlledCombobox({ onValueChange }: { onValueChange?: (v: string) => void }) {
  const [value, setValue] = useState('alpha');
  return (
    <Combobox
      label="Model"
      value={value}
      onValueChange={(next) => {
        setValue(next);
        onValueChange?.(next);
      }}
      options={['alpha', 'beta', 'gamma']}
    />
  );
}

describe('Combobox', () => {
  it('picks an option by click', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(
      <Combobox label="Model" value="" onValueChange={onValueChange} options={['alpha', 'beta']} />,
    );
    await user.click(screen.getByRole('combobox', { name: 'Model' }));
    await user.click(await screen.findByRole('option', { name: 'beta' }));
    expect(onValueChange).toHaveBeenCalledWith('beta');
  });

  it('commits free text on Enter and filters the list while typing', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(
      <Combobox
        label="Model"
        value=""
        onValueChange={onValueChange}
        options={['alpha', 'alpine', 'beta']}
      />,
    );
    const input = screen.getByRole('combobox', { name: 'Model' });
    await user.click(input);
    await user.type(input, 'alp');
    expect(screen.getByRole('option', { name: 'alpine' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'beta' })).not.toBeInTheDocument();
    await user.keyboard('{Enter}');
    // No active option: the typed text is committed as-is.
    expect(onValueChange).toHaveBeenCalledWith('alp');
  });

  it('picks the active option with ArrowDown + Enter and reverts on Escape', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(<ControlledCombobox onValueChange={onValueChange} />);
    const input = screen.getByRole('combobox', { name: 'Model' });
    await user.click(input);
    // Draft "alpha" filters to itself; clear it so the full list shows.
    await user.keyboard('{Control>}a{/Control}{Backspace}');
    await user.keyboard('{ArrowDown}{ArrowDown}{Enter}');
    expect(onValueChange).toHaveBeenCalledWith('beta');
    expect(input).toHaveValue('beta');
    onValueChange.mockClear();
    await user.type(input, 'xyz');
    await user.keyboard('{Escape}');
    expect(input).toHaveValue('beta');
    expect(onValueChange).not.toHaveBeenCalled();
  });
});
