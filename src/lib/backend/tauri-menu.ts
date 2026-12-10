import {
  CheckMenuItem,
  Menu,
  MenuItem,
  PredefinedMenuItem,
  Submenu,
  type CheckMenuItemOptions,
  type MenuItemOptions,
} from '@tauri-apps/api/menu';
import { getCurrentWindow } from '@tauri-apps/api/window';
import type { UiPlatform } from '@/lib/platform';
import type { MenuItemSpec } from '@/lib/shortcuts/menu-model';
import type { CommandId } from '@/lib/shortcuts/registry';

type Patchable = MenuItem | CheckMenuItem | Submenu;

interface Rendered {
  /** Structure signature: a different one forces a full rebuild. */
  shape: string;
  menu: Menu;
  /** Item handles by path ("2/5") with their last applied state. */
  nodes: Map<string, { handle: Patchable; text: string; enabled: boolean; checked?: boolean }>;
}

function shapeOf(items: MenuItemSpec[]): string {
  return items
    .map((item) => {
      switch (item.type) {
        case 'item':
          return `${item.checked !== undefined ? 'c' : 'i'}:${item.id}`;
        case 'recent':
          return `r:${String(item.index)}:${item.path}`;
        case 'separator':
          return '-';
        case 'predefined':
          return `p:${item.item}`;
        case 'submenu':
          return `[${shapeOf(item.items)}]`;
      }
    })
    .join(',');
}

/**
 * Renders {@link MenuItemSpec}s with the Tauri menu API. The first call builds
 * the menu; later calls with the same structure only patch texts and enabled
 * states (language switch, commands becoming available) – no flicker, few IPC
 * calls.
 */
export class TauriMenu {
  private rendered: Rendered | null = null;
  private onAction: (id: CommandId) => void = () => undefined;
  private onRecent: (path: string) => void = () => undefined;
  private queue: Promise<void> = Promise.resolve();

  constructor(private readonly platform: UiPlatform) {}

  set(
    items: MenuItemSpec[],
    onAction: (id: CommandId) => void,
    onRecent?: (path: string) => void,
  ): Promise<void> {
    this.onAction = onAction;
    this.onRecent = onRecent ?? (() => undefined);
    // Serialize: a rebuild must finish before the next patch reads `rendered`.
    this.queue = this.queue.then(() => this.apply(items));
    return this.queue;
  }

  private async apply(items: MenuItemSpec[]): Promise<void> {
    const shape = shapeOf(items);
    if (this.rendered?.shape === shape) {
      await this.patch(items, '', this.rendered);
      return;
    }
    const nodes: Rendered['nodes'] = new Map();
    const built = await this.build(items, '', nodes);
    const menu = await Menu.new({ items: built });
    const previous =
      this.platform === 'macos'
        ? await menu.setAsAppMenu()
        : await menu.setAsWindowMenu(getCurrentWindow());
    const old = this.rendered;
    this.rendered = { shape, menu, nodes };
    await old?.menu.close();
    if (previous && previous !== old?.menu) await previous.close();
  }

  private async build(
    items: MenuItemSpec[],
    prefix: string,
    nodes: Rendered['nodes'],
  ): Promise<(MenuItem | CheckMenuItem | Submenu | PredefinedMenuItem)[]> {
    const out: (MenuItem | CheckMenuItem | Submenu | PredefinedMenuItem)[] = [];
    for (const [index, item] of items.entries()) {
      const path = `${prefix}${index}`;
      switch (item.type) {
        case 'separator':
          out.push(await PredefinedMenuItem.new({ item: 'Separator' }));
          break;
        case 'predefined':
          out.push(await PredefinedMenuItem.new({ item: item.item }));
          break;
        case 'item': {
          const options: MenuItemOptions = {
            id: item.id,
            text: item.text,
            enabled: item.enabled,
            action: () => {
              this.onAction(item.id);
            },
          };
          if (item.accelerator) options.accelerator = item.accelerator;
          if (item.checked !== undefined) {
            const checkOpts: CheckMenuItemOptions = { ...options, checked: item.checked };
            const handle = await CheckMenuItem.new(checkOpts);
            nodes.set(path, {
              handle,
              text: item.text,
              enabled: item.enabled,
              checked: item.checked,
            });
            out.push(handle);
          } else {
            const handle = await MenuItem.new(options);
            nodes.set(path, { handle, text: item.text, enabled: item.enabled });
            out.push(handle);
          }
          break;
        }
        case 'recent': {
          const recentPath = item.path;
          const handle = await MenuItem.new({
            id: `recent:${String(item.index)}`,
            text: item.text,
            enabled: item.enabled,
            action: () => {
              this.onRecent(recentPath);
            },
          });
          nodes.set(path, { handle, text: item.text, enabled: item.enabled });
          out.push(handle);
          break;
        }
        case 'submenu': {
          const children = await this.build(item.items, `${path}/`, nodes);
          const handle = await Submenu.new({
            text: item.text,
            items: children,
            enabled: item.enabled,
          });
          if (this.platform === 'macos' && item.role === 'window') {
            await handle.setAsWindowsMenuForNSApp();
          }
          if (this.platform === 'macos' && item.role === 'help') {
            await handle.setAsHelpMenuForNSApp();
          }
          nodes.set(path, { handle, text: item.text, enabled: item.enabled });
          out.push(handle);
          break;
        }
      }
    }
    return out;
  }

  private async patch(items: MenuItemSpec[], prefix: string, rendered: Rendered) {
    const updates: Promise<void>[] = [];
    for (const [index, item] of items.entries()) {
      const path = `${prefix}${index}`;
      if (item.type !== 'item' && item.type !== 'submenu' && item.type !== 'recent') continue;
      const node = rendered.nodes.get(path);
      if (node) {
        if (node.text !== item.text) {
          node.text = item.text;
          updates.push(node.handle.setText(item.text));
        }
        if (node.enabled !== item.enabled) {
          node.enabled = item.enabled;
          updates.push(node.handle.setEnabled(item.enabled));
        }
        if (
          item.type === 'item' &&
          item.checked !== undefined &&
          node.checked !== item.checked &&
          'setChecked' in node.handle
        ) {
          node.checked = item.checked;
          updates.push(node.handle.setChecked(item.checked));
        }
      }
      if (item.type === 'submenu') updates.push(this.patch(item.items, `${path}/`, rendered));
    }
    await Promise.all(updates);
  }
}
