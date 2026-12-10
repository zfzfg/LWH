import { Suspense, lazy, memo, useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ResizeHandle } from '@/components/ui/ResizeHandle';
import { useBackend } from '@/lib/backend';

// The lyric editor (CodeMirror, ~276 kB vendor chunk) loads only when a
// project is open – the welcome screen never pays for it (S16, was S14b note).
const LyricsEditor = lazy(() =>
  import('@/features/editor/LyricsEditor').then((m) => ({ default: m.LyricsEditor })),
);
import { requestToggleRecording, useTakesCommands } from '@/features/takes/useTakesCommands';
import { useEditorCommands } from '@/features/editor/useEditorCommands';
import { Inspector } from '@/features/inspector/Inspector';
import { StructureSidebar } from '@/features/structure/StructureSidebar';
import { useStructureCommands } from '@/features/structure/useStructureCommands';
import { Timeline } from '@/features/timeline/Timeline';
import { TransportBar } from '@/features/transport/TransportBar';
import { SETTINGS_LIMITS, type PanelLayout } from '@/lib/backend';
import type { Project } from '@/lib/project/types';
import { useCommand } from '@/lib/shortcuts/command-bus';
import { useAiStore } from '@/store/aiStore';
import { updateSettings, useSetting } from '@/store/settingsStore';
import { timelineHeightCap, workspaceGeometry } from './layout';
import { useStructuralProject } from './structural-project';
import { UpdateBanner } from '@/features/updates/UpdateBanner';
import { Toolbar } from './Toolbar';
import { useViewportHeight, useViewportWidth } from './useViewportWidth';

// Typing changes only lyrics: these keep their render (and canvas) while the
// structural project reference stays the same (S07).
const MemoToolbar = memo(Toolbar);
const MemoTimeline = memo(Timeline);
const MemoTransportBar = memo(TransportBar);
const MemoStructureSidebar = memo(StructureSidebar);
const MemoInspector = memo(Inspector);

/** A side panel floating over the editor in compact windows. Esc closes it. */
function OverlayPanel({
  side,
  width,
  onClose,
  children,
}: {
  side: 'left' | 'right';
  width: number;
  onClose: () => void;
  children: ReactNode;
}) {
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) close.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);
  return (
    <div
      data-overlay-layer=""
      className={
        'absolute inset-y-0 z-20 border-line shadow-overlay ' +
        (side === 'left' ? 'left-0 border-r' : 'right-0 border-l')
      }
      style={{ width }}
    >
      {children}
    </div>
  );
}

/**
 * Main window layout (plan §3.3): toolbar, timeline, transport, then
 * sidebar | editor | inspector. Panels resize with pixel limits, can be hidden,
 * persist in the settings and collapse to overlays in compact windows.
 */
export function Workspace({ project }: { project: Project }) {
  const { t } = useTranslation();
  const width = useViewportWidth();
  const viewportHeight = useViewportHeight();
  const stored = useSetting('panelLayout');
  const aiEnabled = useSetting('aiEnabled');
  const aiProviderCount = useSetting('aiProviders').length;
  // Sizes while a splitter moves; persisted (and cleared) on release.
  const [drag, setDrag] = useState<Partial<PanelLayout> | null>(null);
  const live: PanelLayout = { ...stored, ...drag };
  const [overlay, setOverlay] = useState<{ sidebar: boolean; inspector: boolean }>({
    sidebar: false,
    inspector: false,
  });

  useStructureCommands();
  useEditorCommands();
  const backend = useBackend();
  useTakesCommands(backend);
  const structural = useStructuralProject(project);

  const geometry = workspaceGeometry(width, live);
  // Short windows (200 % interface size): the timeline gives way to the lyrics.
  const timelineCap = timelineHeightCap(viewportHeight);
  const timelineHeight = Math.min(live.timelineHeight, timelineCap);
  const sidebarDocked = geometry.sidebar.mode === 'docked';
  const inspectorDocked = geometry.inspector.mode === 'docked';
  const sidebarShown = sidebarDocked ? live.sidebarVisible : overlay.sidebar;
  const inspectorShown = inspectorDocked ? live.inspectorVisible : overlay.inspector;

  const persist = (patch: Partial<PanelLayout>) => {
    setDrag(null);
    void updateSettings({ panelLayout: { ...stored, ...patch } });
  };

  useCommand(
    'view.toggleSidebar',
    () => {
      if (sidebarDocked) persist({ sidebarVisible: !live.sidebarVisible });
      else setOverlay((o) => ({ sidebar: !o.sidebar, inspector: false }));
    },
    { labelKey: sidebarShown ? 'commands.view.hideSidebar' : 'commands.view.showSidebar' },
  );
  useCommand(
    'view.toggleInspector',
    () => {
      if (inspectorDocked) persist({ inspectorVisible: !live.inspectorVisible });
      else setOverlay((o) => ({ inspector: !o.inspector, sidebar: false }));
    },
    { labelKey: inspectorShown ? 'commands.view.hideInspector' : 'commands.view.showInspector' },
  );
  // ⌘J / Ctrl+J: open the AI tab and generate the next line (S12). The tab
  // itself runs the request (only while mounted and configured).
  useCommand(
    'ai.nextLine',
    () => {
      if (inspectorDocked) {
        persist({ inspectorVisible: true, inspectorTab: 'ai' });
      } else {
        setOverlay({ sidebar: false, inspector: true });
        void updateSettings({ panelLayout: { ...stored, inspectorTab: 'ai' } });
      }
      useAiStore.getState().requestNextLine();
    },
    { enabled: aiEnabled && aiProviderCount > 0 },
  );
  // R / transport record button: open the takes tab, then record (S13).
  useCommand('playback.record', () => {
    void requestToggleRecording(backend, () => {
      if (inspectorDocked) {
        persist({ inspectorVisible: true, inspectorTab: 'takes' });
      } else {
        setOverlay({ sidebar: false, inspector: true });
        void updateSettings({ panelLayout: { ...stored, inspectorTab: 'takes' } });
      }
    });
  });

  const sidebar = <MemoStructureSidebar project={structural} />;
  const inspector = <MemoInspector />;

  return (
    <div className="flex h-full flex-col bg-window">
      <MemoToolbar
        project={structural}
        sidebarShown={sidebarShown}
        inspectorShown={inspectorShown}
      />
      <UpdateBanner />
      <MemoTimeline key={project.id} project={structural} height={timelineHeight} />
      <ResizeHandle
        orientation="horizontal"
        label={t('shell.resizeTimeline')}
        value={timelineHeight}
        min={Math.min(SETTINGS_LIMITS.timelineHeight[0], timelineCap)}
        max={Math.min(SETTINGS_LIMITS.timelineHeight[1], timelineCap)}
        direction={1}
        onResize={(timelineHeight) => {
          setDrag({ timelineHeight });
        }}
        onCommit={(timelineHeight) => {
          persist({ timelineHeight });
        }}
      />
      <MemoTransportBar project={structural} />

      <div className="relative flex min-h-0 flex-1">
        {sidebarDocked && sidebarShown && (
          <>
            <div className="shrink-0" style={{ width: geometry.sidebar.width }}>
              {sidebar}
            </div>
            <ResizeHandle
              orientation="vertical"
              label={t('shell.resizeSidebar')}
              value={live.sidebarWidth}
              min={SETTINGS_LIMITS.sidebarWidth[0]}
              max={SETTINGS_LIMITS.sidebarWidth[1]}
              direction={1}
              onResize={(sidebarWidth) => {
                setDrag({ sidebarWidth });
              }}
              onCommit={(sidebarWidth) => {
                persist({ sidebarWidth });
              }}
            />
          </>
        )}

        <main className="min-w-0 flex-1">
          <Suspense fallback={<div aria-hidden className="h-full w-full bg-surface" />}>
            <LyricsEditor project={project} />
          </Suspense>
        </main>

        {inspectorDocked && inspectorShown && (
          <>
            <ResizeHandle
              orientation="vertical"
              label={t('shell.resizeInspector')}
              value={geometry.inspector.width}
              min={SETTINGS_LIMITS.inspectorWidth[0]}
              max={SETTINGS_LIMITS.inspectorWidth[1]}
              direction={-1}
              onResize={(inspectorWidth) => {
                setDrag({ inspectorWidth });
              }}
              onCommit={(inspectorWidth) => {
                persist({ inspectorWidth });
              }}
            />
            <div className="shrink-0" style={{ width: geometry.inspector.width }}>
              {inspector}
            </div>
          </>
        )}

        {!sidebarDocked && sidebarShown && (
          <OverlayPanel
            side="left"
            width={geometry.sidebar.width}
            onClose={() => {
              setOverlay((o) => ({ ...o, sidebar: false }));
            }}
          >
            {sidebar}
          </OverlayPanel>
        )}
        {!inspectorDocked && inspectorShown && (
          <OverlayPanel
            side="right"
            width={geometry.inspector.width}
            onClose={() => {
              setOverlay((o) => ({ ...o, inspector: false }));
            }}
          >
            {inspector}
          </OverlayPanel>
        )}
      </div>
    </div>
  );
}
