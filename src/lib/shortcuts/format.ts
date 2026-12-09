import { useTranslation } from 'react-i18next';
import { translate } from '@/i18n';
import { currentPlatform, usePlatform, type UiPlatform } from '@/lib/platform';
import { formatAccelerator, parseAccelerator, type KeyLabels } from './accelerator';
import { commandKeys, type CommandId } from './registry';

/** Modifier and key names in the current UI language. */
export function keyLabels(): KeyLabels {
  return {
    ctrl: translate('keys.ctrl'),
    alt: translate('keys.alt'),
    shift: translate('keys.shift'),
    meta: translate('keys.meta'),
    space: translate('keys.space'),
    enter: translate('keys.enter'),
    escape: translate('keys.escape'),
    delete: translate('keys.delete'),
  };
}

/** All shortcuts of a command, formatted for `platform` (primary first). */
export function formatCommandKeys(id: CommandId, platform: UiPlatform = currentPlatform()) {
  const labels = keyLabels();
  return commandKeys(id, platform).map((k) =>
    formatAccelerator(parseAccelerator(k), platform, labels),
  );
}

/** Label of a command in the current language (with the macOS wording on macOS). */
export function commandLabel(
  id: CommandId,
  platform: UiPlatform = currentPlatform(),
  key?: string,
) {
  return translate(key ?? `commands.${id}`, platform === 'macos' ? { context: 'mac' } : undefined);
}

/** Hook: primary shortcut of a command for tooltips, re-rendered on language change. */
export function useShortcutText(id: CommandId): string | undefined {
  const platform = usePlatform();
  useTranslation();
  return formatCommandKeys(id, platform)[0];
}
