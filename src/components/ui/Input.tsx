import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils/cn';

export const inputClass =
  'h-7 w-full min-w-0 rounded-control border border-line-strong bg-raised px-2 text-body text-fg-1 ' +
  'placeholder:text-fg-3 disabled:opacity-45 aria-invalid:border-danger';

export function Input({ className, type = 'text', ...props }: ComponentProps<'input'>) {
  return <input type={type} spellCheck={false} className={cn(inputClass, className)} {...props} />;
}
