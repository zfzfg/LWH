import { describe, expect, it } from 'vitest';
import { applySettingsPatch, sanitizeDismissedTips } from '@/lib/backend/defaults';
import { DEFAULT_SETTINGS } from '@/lib/backend/defaults';
import { CONTEXT_TIP_IDS, isTipVisible, withTipDismissed } from './tips';

describe('onboarding tip logic (S14e2)', () => {
  it('shows a tip only while tips are enabled and it was not dismissed', () => {
    expect(isTipVisible(true, [], 'bpm-half-double')).toBe(true);
    expect(isTipVisible(false, [], 'bpm-half-double')).toBe(false);
    expect(isTipVisible(true, ['bpm-half-double'], 'bpm-half-double')).toBe(false);
    expect(isTipVisible(true, ['other-tip'], 'bpm-half-double')).toBe(true);
    expect(isTipVisible(false, ['bpm-half-double'], 'bpm-half-double')).toBe(false);
  });

  it('dismisses a tip once and preserves order', () => {
    expect(withTipDismissed([], 'editor-lines')).toEqual(['editor-lines']);
    expect(withTipDismissed(['editor-lines'], 'editor-lines')).toEqual(['editor-lines']);
    expect(withTipDismissed(['editor-lines'], 'structure-edit')).toEqual([
      'editor-lines',
      'structure-edit',
    ]);
  });

  it('knows the five first-use tip ids', () => {
    expect(CONTEXT_TIP_IDS).toEqual([
      'bpm-half-double',
      'editor-lines',
      'structure-edit',
      'takes-record',
      'rhymes-word',
    ]);
  });

  it('mirrors the Rust sanitizing in the settings patch (mock/browser demo)', () => {
    const longId = 'x'.repeat(60);
    const patched = applySettingsPatch(DEFAULT_SETTINGS, {
      dismissedTips: [' bpm ', 'bpm', '', longId, 'editor-lines'],
    });
    expect(patched.dismissedTips).toEqual(['bpm', 'x'.repeat(48), 'editor-lines']);
    expect(patched.tipsEnabled).toBe(true);
    expect(sanitizeDismissedTips(['a', ' a ', 'b'])).toEqual(['a', 'b']);
    const many = applySettingsPatch(DEFAULT_SETTINGS, {
      dismissedTips: Array.from({ length: 70 }, (_, i) => `tip-${String(i)}`),
    });
    expect(many.dismissedTips).toHaveLength(64);
    const untouched = applySettingsPatch(patched, { tipsEnabled: false });
    expect(untouched.dismissedTips).toEqual(patched.dismissedTips);
    expect(untouched.tipsEnabled).toBe(false);
  });
});
