import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { TooltipProvider } from '@/components/ui/Tooltip';
import { DEFAULT_SETTINGS } from '@/lib/backend/defaults';
import { useSettingsStore } from '@/store/settingsStore';
import { ContextTip } from './ContextTip';

function setTips(tipsEnabled: boolean, dismissedTips: string[]) {
  useSettingsStore.setState({
    settings: { ...DEFAULT_SETTINGS, tipsEnabled, dismissedTips },
  });
}

describe('ContextTip (S14e2)', () => {
  beforeEach(() => {
    setTips(true, []);
  });

  it('shows the tip once and dismisses it into the settings', async () => {
    const user = userEvent.setup();
    render(
      <TooltipProvider>
        <ContextTip id="bpm-half-double">Wrong BPM? Try × 2.</ContextTip>
      </TooltipProvider>,
    );
    expect(screen.getByText('Wrong BPM? Try × 2.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Dismiss Tip' }));
    expect(useSettingsStore.getState().settings.dismissedTips).toEqual(['bpm-half-double']);
    expect(screen.queryByText('Wrong BPM? Try × 2.')).not.toBeInTheDocument();
  });

  it('stays hidden while tips are off or after dismissal until reset', async () => {
    setTips(false, []);
    const view = render(
      <TooltipProvider>
        <ContextTip id="editor-lines">Lines hint</ContextTip>
      </TooltipProvider>,
    );
    expect(screen.queryByText('Lines hint')).not.toBeInTheDocument();
    view.unmount();
    setTips(true, ['editor-lines']);
    render(
      <TooltipProvider>
        <ContextTip id="editor-lines">Lines hint</ContextTip>
      </TooltipProvider>,
    );
    expect(screen.queryByText('Lines hint')).not.toBeInTheDocument();
    setTips(true, []);
    expect(await screen.findByText('Lines hint')).toBeInTheDocument();
  });
});
