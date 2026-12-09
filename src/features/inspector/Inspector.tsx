import { CircleDot, Highlighter, MonitorPlay, Sparkles } from 'lucide-react';
import { useDeferredValue, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { KaraokeView } from '@/features/karaoke/KaraokeView';
import { executeCommand, isCommandAvailable, useCommandBus } from '@/lib/shortcuts/command-bus';
import { useShortcutText } from '@/lib/shortcuts/format';
import { useProjectStore } from '@/store/projectStore';
import { useTimingSyncStore } from '@/store/timing-actions';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/Tabs';
import { useBackend, type InspectorTab } from '@/lib/backend';
import { updateSettings, useSetting } from '@/store/settingsStore';

function EmptyState({
  icon,
  text,
  children,
}: {
  icon: ReactNode;
  text: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-3 px-6 pt-12 text-center">
      <span aria-hidden className="text-fg-3 [&_svg]:size-6">
        {icon}
      </span>
      <p className="max-w-60 text-footnote text-fg-2">{text}</p>
      {children}
    </div>
  );
}

/**
 * Karaoke preview (S08). The project is deferred: typing updates the preview
 * at low priority instead of on every keystroke's critical path (D42).
 */
function PreviewTab() {
  const { t } = useTranslation();
  useCommandBus((s) => s.handlers);
  const project = useDeferredValue(useProjectStore((s) => s.project));
  const syncActive = useTimingSyncStore((s) => s.active);
  const stageShortcut = useShortcutText('view.stageWindow');
  if (!project) return null;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center justify-end gap-1 px-2 pb-1">
        <IconButton
          size="sm"
          label={syncActive ? t('timing.stopSync') : t('timing.startSync')}
          icon={<CircleDot />}
          pressed={syncActive}
          disabled={!isCommandAvailable('playback.recordTiming')}
          onClick={() => executeCommand('playback.recordTiming', 'ui')}
        />
        <IconButton
          size="sm"
          label={t('commands.view.stageWindow')}
          shortcut={stageShortcut}
          icon={<MonitorPlay />}
          disabled={!isCommandAvailable('view.stageWindow')}
          onClick={() => executeCommand('view.stageWindow', 'ui')}
        />
      </div>
      <KaraokeView variant="preview" project={project} />
    </div>
  );
}

/** Inspector with the tabs Preview · Rhymes · AI (plan §3.3); content follows in S08, S11, S12. */
export function Inspector() {
  const { t } = useTranslation();
  const backend = useBackend();
  const layout = useSetting('panelLayout');

  const select = (tab: string) => {
    void updateSettings({ panelLayout: { ...layout, inspectorTab: tab as InspectorTab } });
  };

  return (
    <aside aria-label={t('shell.inspector.label')} className="flex h-full flex-col bg-sidebar">
      <Tabs
        value={layout.inspectorTab}
        onValueChange={select}
        className="flex min-h-0 flex-1 flex-col"
      >
        <div className="p-2">
          <TabsList className="w-full">
            <TabsTrigger value="preview">{t('shell.inspector.tabs.preview')}</TabsTrigger>
            <TabsTrigger value="rhymes">{t('shell.inspector.tabs.rhymes')}</TabsTrigger>
            <TabsTrigger value="ai">{t('shell.inspector.tabs.ai')}</TabsTrigger>
          </TabsList>
        </div>
        <TabsContent value="preview" className="min-h-0 flex-1">
          <PreviewTab />
        </TabsContent>
        <TabsContent value="rhymes">
          <EmptyState icon={<Highlighter />} text={t('shell.inspector.rhymesEmpty')} />
        </TabsContent>
        <TabsContent value="ai">
          <EmptyState icon={<Sparkles />} text={t('shell.inspector.aiOff')}>
            <Button
              size="sm"
              onClick={() => {
                void updateSettings({ settingsPane: 'ai' }).then(() =>
                  backend.openSettingsWindow(),
                );
              }}
            >
              {t('shell.inspector.aiSetup')}
            </Button>
          </EmptyState>
        </TabsContent>
      </Tabs>
    </aside>
  );
}
