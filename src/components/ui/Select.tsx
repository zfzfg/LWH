import { Check, ChevronsUpDown } from 'lucide-react';
import { Select as Primitive } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils/cn';
import { menuItemClass } from './menu-styles';

export interface SelectOption<T extends string> {
  value: T;
  label: string;
}

export interface SelectProps<T extends string> {
  value: T;
  onValueChange: (value: T) => void;
  options: readonly SelectOption<T>[];
  id?: string;
  /** Accessible name if there is no `<label htmlFor>`. */
  label?: string;
  disabled?: boolean;
  className?: string;
}

/** Pop-up button like a native select (macOS style: the list opens over the trigger). */
export function Select<T extends string>({
  value,
  onValueChange,
  options,
  id,
  label,
  disabled,
  className,
}: SelectProps<T>) {
  return (
    <Primitive.Root
      value={value}
      onValueChange={(next) => {
        onValueChange(next as T);
      }}
      disabled={disabled}
    >
      <Primitive.Trigger
        id={id}
        aria-label={label}
        className={cn(
          'lwh-press inline-flex h-7 min-w-36 items-center justify-between gap-2 rounded-control border border-line-strong bg-raised pr-1.5 pl-2.5 text-body text-fg-1',
          'hover:bg-fill-hover disabled:opacity-45 data-[state=open]:bg-fill-pressed',
          className,
        )}
      >
        <Primitive.Value />
        <Primitive.Icon>
          <ChevronsUpDown className="size-3.5 text-fg-2" strokeWidth={1.75} aria-hidden />
        </Primitive.Icon>
      </Primitive.Trigger>
      <Primitive.Portal>
        <Primitive.Content
          position="item-aligned"
          className="lwh-popover z-50 min-w-(--radix-select-trigger-width) origin-(--radix-select-content-transform-origin) overflow-hidden rounded-panel border border-line bg-overlay p-1 text-body text-fg-1 shadow-overlay"
        >
          <Primitive.Viewport>
            {options.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </Primitive.Viewport>
        </Primitive.Content>
      </Primitive.Portal>
    </Primitive.Root>
  );
}

function SelectItem({ className, children, ...props }: ComponentProps<typeof Primitive.Item>) {
  return (
    <Primitive.Item className={cn('group pl-7', menuItemClass, className)} {...props}>
      <Primitive.ItemIndicator className="absolute left-2 inline-flex">
        <Check strokeWidth={1.75} aria-hidden />
      </Primitive.ItemIndicator>
      <Primitive.ItemText>{children}</Primitive.ItemText>
    </Primitive.Item>
  );
}
