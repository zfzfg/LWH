import { CircleDot, Clapperboard, MonitorPlay } from 'lucide-react';
import { useDeferredValue, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { IconButton } from '@/components/ui/IconButton';
import { KaraokeView } from '@/features/karaoke/KaraokeView';
import { VideoExportDialog } from '@/features/karaoke/VideoExportDialog';
import { executeCommand, isCommandAvailable, useCommandBus } from '@/lib/shortcuts/command-bus';
import { useShortcutText } from '@/lib/shortcuts/format';
import { useBackend } from '@/lib/backend';
import { seekAudio } from '@/store/audioStore';
import { useProjectStore } from '@/store/projectStore';
import { useTimingSyncStore } from '@/store/timing-actions';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/Tabs';
import { type InspectorTab } from '@/lib/backend';
import { updateSettings, useSetting } from '@/store/settingsStore';
import { RhymesTab } from './RhymesTab';
import { AiTab } from './AiTab';
import { TakesTab } from '@/features/takes/TakesTab';

/**
 * Karaoke preview (S08). The project is deferred: typing updates the preview
 * at low priority instead of on every keystroke's critical path (D42).
 */
function PreviewTab() {
  const { t } = useTranslation();
  const backend = useBackend();
  useCommandBus((s) => s.handlers);
  const project = useDeferredValue(useProjectStore((s) => s.project));
  const syncActive = useTimingSyncStore((s) => s.active);
  const stageShortcut = useShortcutText('view.stageWindow');
  const [videoExportOpen, setVideoExportOpen] = useState(false);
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
          label={t('karaoke.exportVideo')}
          icon={<Clapperboard />}
          onClick={() => {
            setVideoExportOpen(true);
          }}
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
      <KaraokeView
        variant="preview"
        project={project}
        onSeekToLine={(sec) => {
          void seekAudio(backend, sec);
        }}
      />
      {videoExportOpen && (
        <VideoExportDialog open onOpenChange={setVideoExportOpen} project={project} />
      )}
    </div>
  );
}

/** Inspector with the tabs Preview · Rhymes · Takes · AI (plan §3.3; S08/S11/S13/S12). */
export function Inspector() {
  const { t } = useTranslation();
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
            <TabsTrigger value="takes">{t('shell.inspector.tabs.takes')}</TabsTrigger>
            <TabsTrigger value="ai">{t('shell.inspector.tabs.ai')}</TabsTrigger>
          </TabsList>
        </div>
        <TabsContent value="preview" className="min-h-0 flex-1">
          <PreviewTab />
        </TabsContent>
        {/* Short windows (200 %): a tab taller than the panel scrolls as a whole
            instead of cutting off its controls (S14e). */}
        <TabsContent value="rhymes" className="min-h-0 flex-1 overflow-y-auto">
          <RhymesTab />
        </TabsContent>
        <TabsContent value="takes" className="min-h-0 flex-1">
          <TakesTab />
        </TabsContent>
        <TabsContent value="ai" className="min-h-0 flex-1 overflow-y-auto">
          <AiTab />
        </TabsContent>
      </Tabs>
    </aside>
  );
}
