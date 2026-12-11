import { ToggleGroup } from 'radix-ui';
import { cn } from '@/lib/utils/cn';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

export interface SegmentedControlProps<T extends string> {
  value: T;
  onValueChange: (value: T) => void;
  options: readonly SegmentedOption<T>[];
  /** Accessible name of the group. */
  label: string;
  id?: string;
  /** Id of the hint element describing the group (`aria-describedby`). */
  'aria-describedby'?: string;
  className?: string;
  /** Disables the whole group (e.g. feature unavailable). */
  disabled?: boolean;
}

/**
 * Mutually exclusive choice among 2–5 short options (e.g. ½ · 1 · 2 bars per line).
 * Arrow keys move between segments; a selection can never be cleared.
 */
export function SegmentedControl<T extends string>({
  value,
  onValueChange,
  options,
  label,
  id,
  'aria-describedby': describedBy,
  className,
  disabled,
}: SegmentedControlProps<T>) {
  return (
    <ToggleGroup.Root
      type="single"
      value={value}
      onValueChange={(next) => {
        if (next) onValueChange(next as T);
      }}
      id={id}
      aria-label={label}
      aria-describedby={describedBy}
      disabled={disabled}
      className={cn(
        'inline-flex h-7 items-center gap-0.5 rounded-control bg-fill-subtle p-0.5',
        className,
      )}
    >
      {options.map((option) => (
        <ToggleGroup.Item
          key={option.value}
          value={option.value}
          className={cn(
            'inline-flex h-6 min-w-8 flex-auto items-center justify-center rounded-[4px] px-2.5 text-footnote font-medium whitespace-nowrap text-fg-2',
            'transition-[background-color,color] duration-[120ms] ease-out hover:text-fg-1',
            'data-[state=on]:bg-raised data-[state=on]:text-fg-1 data-[state=on]:shadow-[0_0_0_1px_var(--lwh-border)]',
            'disabled:cursor-default disabled:opacity-50 disabled:hover:text-fg-2',
          )}
        >
          {option.label}
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  );
}
