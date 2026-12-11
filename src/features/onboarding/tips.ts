/**
 * Onboarding tips (plan S14e2, §3.2: no modal tour). Three short hints on the
 * welcome screen plus slim first-use tips at the place they are needed. A tip
 * shows only while tips are enabled and its id is not dismissed; dismissing
 * persists in `settings.dismissedTips`, "Reset tips" in the settings window
 * clears the list and re-enables tips. Tips never block the workflow: they are
 * plain inline notes with one close button and no animation.
 */

/** Id of the welcome-screen hint block (dismissed as a whole). */
export const WELCOME_TIP_ID = 'welcome-hints';

/** First-use contextual tips, each shown at most once until reset. */
export const CONTEXT_TIP_IDS = [
  'bpm-half-double',
  'editor-lines',
  'structure-edit',
  'takes-record',
  'rhymes-word',
] as const;

export type ContextTipId = (typeof CONTEXT_TIP_IDS)[number];

/** Whether a tip may be shown right now (master switch wins over dismissal). */
export function isTipVisible(
  tipsEnabled: boolean,
  dismissedTips: readonly string[],
  id: string,
): boolean {
  return tipsEnabled && !dismissedTips.includes(id);
}

/** Returns the dismissed list with `id` added once (order preserved). */
export function withTipDismissed(dismissedTips: readonly string[], id: string): string[] {
  return dismissedTips.includes(id) ? [...dismissedTips] : [...dismissedTips, id];
}
