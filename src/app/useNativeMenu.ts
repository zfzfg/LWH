import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import type { Backend } from '@/lib/backend';
import { usePlatform } from '@/lib/platform';
import { executeCommand, isCommandAvailable, useCommandBus } from '@/lib/shortcuts/command-bus';
import { keyLabels } from '@/lib/shortcuts/format';
import { buildMenuModel, resolveMenu } from '@/lib/shortcuts/menu-model';
import { translate } from '@/i18n';

/**
 * Keeps the native menu of the main window in sync with language, platform and
 * the registered commands (enabled state, Show/Hide labels). Plan D18.
 */
export function useNativeMenu(backend: Backend): void {
  const platform = usePlatform();
  const handlers = useCommandBus((s) => s.handlers);
  const { i18n } = useTranslation();
  const language = i18n.language;

  useEffect(() => {
    const items = resolveMenu(buildMenuModel(platform), {
      platform,
      // `_mac` variants carry macOS wording ("Sichern", "Ablage").
      label: (key) => translate(key, platform === 'macos' ? { context: 'mac' } : undefined),
      keyLabels: keyLabels(),
      isEnabled: isCommandAvailable,
      isChecked: (id) => Boolean(handlers[id]?.checked),
      labelKeyFor: (id) => handlers[id]?.labelKey,
    });
    backend
      .setMenu(items, (id) => {
        executeCommand(id, 'menu');
      })
      .catch((error: unknown) => {
        backend.log('error', `menu update failed: ${String(error)}`);
      });
  }, [backend, platform, handlers, language]);
}
