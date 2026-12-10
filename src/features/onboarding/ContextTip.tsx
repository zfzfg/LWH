import { Lightbulb, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { IconButton } from '@/components/ui/IconButton';
import { cn } from '@/lib/utils/cn';
import { updateSettings, useSetting } from '@/store/settingsStore';
import { isTipVisible, withTipDismissed } from './tips';

/**
 * One first-use tip at its place of use (S14e2): a quiet inline note with a
 * close button. Renders nothing while tips are off or after dismissal, so the
 * rest of the surface keeps its exact previous layout. Instant on/off only —
 * keyboard actions get no animation (§3.7) and a tip must never feel like a
 * tour stop.
 */
export function ContextTip({
  id,
  className,
  children,
}: {
  id: string;
  /** Placement margin of the host surface; a hidden tip leaves no gap. */
  className?: string;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const tipsEnabled = useSetting('tipsEnabled');
  const dismissedTips = useSetting('dismissedTips');
  if (!isTipVisible(tipsEnabled, dismissedTips, id)) return null;
  return (
    <div
      role="note"
      className={cn(
        'flex items-start gap-2 rounded-control border border-line bg-fill-subtle px-2.5 py-2 text-left',
        className,
      )}
    >
      <Lightbulb aria-hidden className="mt-0.5 size-4 shrink-0 text-ink" strokeWidth={1.75} />
      <p className="min-w-0 flex-1 text-footnote text-fg-2">{children}</p>
      <IconButton
        size="sm"
        label={t('tips.dismiss')}
        icon={<X strokeWidth={1.75} aria-hidden />}
        onClick={() => {
          void updateSettings({ dismissedTips: withTipDismissed(dismissedTips, id) });
        }}
      />
    </div>
  );
}
