import { Check, ChevronDown } from 'lucide-react';
import { Popover as PopoverPrimitive } from 'radix-ui';
import { useId, useMemo, useRef, useState } from 'react';
import { cn } from '@/lib/utils/cn';
import { inputClass } from './Input';

export interface ComboboxProps {
  /** Current value (also the free-text draft when the list is closed). */
  value: string;
  onValueChange: (value: string) => void;
  /** Known choices (e.g. fetched model ids); free text is always allowed. */
  options: readonly string[];
  id?: string;
  /** Accessible name if there is no `<label htmlFor>`. */
  label?: string;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
}

/**
 * Editable combo box (plan S12, deferred from S02): a text input with a
 * filterable option list (Radix Popover, styled like `Select`). Keyboard:
 * ↑/↓ move, Enter picks (or commits the typed text), Esc reverts, Tab commits.
 */
export function Combobox({
  value,
  onValueChange,
  options,
  id,
  label,
  placeholder,
  disabled,
  className,
}: ComboboxProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const listId = `${inputId}-listbox`;
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const [activeIndex, setActiveIndex] = useState(-1);
  const justPicked = useRef(false);

  // External value changes (loaded model lists, resets) win while closed:
  // adjust state during render instead of an effect (React guidance).
  const [prevValue, setPrevValue] = useState(value);
  const [prevOpen, setPrevOpen] = useState(open);
  if (value !== prevValue || open !== prevOpen) {
    setPrevValue(value);
    setPrevOpen(open);
    if (!open && value !== prevValue) setDraft(value);
  }

  const filtered = useMemo(() => {
    const needle = draft.trim().toLowerCase();
    if (needle === '') return options;
    return options.filter((option) => option.toLowerCase().includes(needle));
  }, [draft, options]);

  const commit = (text: string) => {
    setDraft(text);
    if (text !== value) onValueChange(text);
  };

  const pick = (option: string) => {
    justPicked.current = true;
    commit(option);
    setOpen(false);
    inputRef.current?.focus();
  };

  const openList = () => {
    if (disabled || options.length === 0) return;
    setActiveIndex(filtered.findIndex((option) => option === draft.trim()));
    setOpen(true);
  };

  return (
    <PopoverPrimitive.Root
      open={open}
      onOpenChange={(next) => {
        if (next) openList();
        else setOpen(false);
      }}
    >
      <div className={cn('relative flex min-w-36 items-center', className)}>
        <PopoverPrimitive.Anchor asChild>
          <input
            ref={inputRef}
            id={inputId}
            type="text"
            role="combobox"
            aria-expanded={open}
            aria-controls={listId}
            aria-activedescendant={
              open && activeIndex >= 0 ? `${listId}-${activeIndex}` : undefined
            }
            aria-label={label}
            autoComplete="off"
            spellCheck={false}
            disabled={disabled}
            placeholder={placeholder}
            value={draft}
            className={cn(inputClass, 'pr-7')}
            onChange={(event) => {
              setDraft(event.target.value);
              setActiveIndex(-1);
              if (!open && options.length > 0) setOpen(true);
            }}
            onFocus={() => {
              if (options.length > 0 && !disabled) setOpen(true);
            }}
            onBlur={() => {
              // Picking an option commits first (justPicked); a plain blur
              // commits the free-text draft.
              if (!justPicked.current) commit(draft);
              justPicked.current = false;
              setOpen(false);
            }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault();
                if (!open) {
                  openList();
                  return;
                }
                const step = event.key === 'ArrowDown' ? 1 : -1;
                setActiveIndex((current) => {
                  if (filtered.length === 0) return -1;
                  const next = current < 0 ? 0 : current + step;
                  return Math.min(filtered.length - 1, Math.max(0, next));
                });
              } else if (event.key === 'Enter') {
                event.preventDefault();
                const picked = open && activeIndex >= 0 ? filtered[activeIndex] : undefined;
                if (picked !== undefined) pick(picked);
                else commit(draft);
                setOpen(false);
              } else if (event.key === 'Escape' && open) {
                event.preventDefault();
                setDraft(value);
                setOpen(false);
              }
            }}
          />
        </PopoverPrimitive.Anchor>
        <PopoverPrimitive.Trigger asChild>
          <button
            type="button"
            tabIndex={-1}
            aria-hidden
            disabled={disabled}
            className="absolute right-1 inline-flex size-5 items-center justify-center rounded-control text-fg-2 hover:bg-fill-hover disabled:opacity-45"
            onMouseDown={(event) => {
              event.preventDefault();
              if (open) {
                setOpen(false);
                inputRef.current?.focus();
              } else {
                openList();
                inputRef.current?.focus();
              }
            }}
          >
            <ChevronDown className="size-3.5" strokeWidth={1.75} aria-hidden />
          </button>
        </PopoverPrimitive.Trigger>
      </div>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          id={listId}
          role="listbox"
          aria-label={label}
          align="start"
          sideOffset={4}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
          }}
          className="lwh-popover z-50 max-h-56 w-(--radix-popover-trigger-width) overflow-auto rounded-panel border border-line bg-overlay p-1 text-body text-fg-1 shadow-overlay"
        >
          {filtered.map((option, index) => (
            <button
              key={option}
              id={`${listId}-${index}`}
              type="button"
              role="option"
              aria-selected={option === value}
              className={cn(
                'relative flex w-full items-center gap-2 rounded-control py-1 pr-2 pl-7 text-left',
                index === activeIndex ? 'bg-fill-hover' : 'hover:bg-fill-hover',
              )}
              onMouseEnter={() => {
                setActiveIndex(index);
              }}
              onMouseDown={(event) => {
                event.preventDefault();
                pick(option);
              }}
            >
              {option === value && (
                <span className="absolute left-2 inline-flex">
                  <Check strokeWidth={1.75} aria-hidden className="size-4" />
                </span>
              )}
              <span className="truncate">{option}</span>
            </button>
          ))}
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
