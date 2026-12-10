import { ContextMenu as Primitive } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils/cn';
import {
  menuContentClass,
  menuItemClass,
  menuLabelClass,
  menuSeparatorClass,
  menuShortcutClass,
} from './menu-styles';

/**
 * Right-click menus (plan §3.8). They appear instantly like native context menus
 * and fade out in 100 ms. Every action must also be reachable via menu bar or keyboard.
 */
export const ContextMenu = Primitive.Root;
export const ContextMenuTrigger = Primitive.Trigger;

export function ContextMenuContent({
  className,
  ...props
}: ComponentProps<typeof Primitive.Content>) {
  return (
    <Primitive.Portal>
      <Primitive.Content
        collisionPadding={8}
        className={cn(
          menuContentClass,
          'lwh-context-menu max-h-(--radix-context-menu-content-available-height)',
          className,
        )}
        {...props}
      />
    </Primitive.Portal>
  );
}

export function ContextMenuItem({ className, ...props }: ComponentProps<typeof Primitive.Item>) {
  return <Primitive.Item className={cn('group', menuItemClass, className)} {...props} />;
}

export function ContextMenuSeparator(props: ComponentProps<typeof Primitive.Separator>) {
  return <Primitive.Separator className={menuSeparatorClass} {...props} />;
}

export function ContextMenuLabel(props: ComponentProps<typeof Primitive.Label>) {
  return <Primitive.Label className={menuLabelClass} {...props} />;
}

export function ContextMenuShortcut(props: ComponentProps<'span'>) {
  return <span className={menuShortcutClass} {...props} />;
}

export const ContextMenuSub = Primitive.Sub;

export function ContextMenuSubTrigger({
  className,
  ...props
}: ComponentProps<typeof Primitive.SubTrigger>) {
  return <Primitive.SubTrigger className={cn(menuItemClass, className)} {...props} />;
}

export function ContextMenuSubContent({
  className,
  ...props
}: ComponentProps<typeof Primitive.SubContent>) {
  return (
    <Primitive.Portal>
      <Primitive.SubContent
        className={cn(menuContentClass, 'lwh-context-menu', className)}
        {...props}
      />
    </Primitive.Portal>
  );
}
