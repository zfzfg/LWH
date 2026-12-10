import { useTranslation } from 'react-i18next';
import { useTakesStore } from '@/store/takesStore';

/**
 * Input level meter (plan S13): peak bar from the ~10 Hz recorder poll.
 * Subscribes only to the level fields, so the surrounding tab/transport
 * does not re-render per poll tick.
 */
export function LevelMeter({ className = '' }: { className?: string }) {
  const { t } = useTranslation();
  const levelPeak = useTakesStore((s) => s.levelPeak);
  const levelRms = useTakesStore((s) => s.levelRms);
  const percent = Math.round(Math.max(0, Math.min(1, levelPeak)) * 100);
  return (
    <div
      role="meter"
      aria-label={t('takes.level')}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      className={`relative h-2 overflow-hidden rounded-full bg-fill-subtle ${className}`}
    >
      <div
        className="absolute inset-y-0 left-0 bg-fg-2"
        style={{ width: `${Math.round(Math.min(1, levelRms) * 100)}%` }}
      />
      <div
        className="absolute inset-y-0 left-0 bg-danger"
        style={{ width: `${percent}%`, opacity: 0.55 }}
      />
    </div>
  );
}
