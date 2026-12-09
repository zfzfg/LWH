import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ResizeHandle } from '@/components/ui/ResizeHandle';
import { LyricSheet } from '@/features/editor/LyricSheet';
import { Inspector } from '@/features/inspector/Inspector';
import { StructureSidebar } from '@/features/structure/StructureSidebar';
import { useStructureCommands } from '@/features/structure/useStructureCommands';
import { Timeline } from '@/features/timeline/Timeline';
import { TransportBar } from '@/features/transport/TransportBar';
import { SETTINGS_LIMITS, type PanelLayout } from '@/lib/backend';
import type { Project } from '@/lib/project/types';
import { useCommand } from '@/lib/shortcuts/command-bus';
import { updateSettings, useSetting } from '@/store/settingsStore';
import { workspaceGeometry } from './layout';
import { Toolbar } from './Toolbar';
import { useViewportWidth } from './useViewportWidth';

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
  const stored = useSetting('panelLayout');
  // Sizes while a splitter moves; persisted (and cleared) on release.
  const [drag, setDrag] = useState<Partial<PanelLayout> | null>(null);
  const live: PanelLayout = { ...stored, ...drag };
  const [overlay, setOverlay] = useState<{ sidebar: boolean; inspector: boolean }>({
    sidebar: false,
    inspector: false,
  });

  useStructureCommands();

  const geometry = workspaceGeometry(width, live);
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

  const sidebar = <StructureSidebar project={project} />;
  const inspector = <Inspector />;

  return (
    <div className="flex h-full flex-col bg-window">
      <Toolbar project={project} sidebarShown={sidebarShown} inspectorShown={inspectorShown} />
      <Timeline key={project.id} project={project} height={live.timelineHeight} />
      <ResizeHandle
        orientation="horizontal"
        label={t('shell.resizeTimeline')}
        value={live.timelineHeight}
        min={SETTINGS_LIMITS.timelineHeight[0]}
        max={SETTINGS_LIMITS.timelineHeight[1]}
        direction={1}
        onResize={(timelineHeight) => {
          setDrag({ timelineHeight });
        }}
        onCommit={(timelineHeight) => {
          persist({ timelineHeight });
        }}
      />
      <TransportBar project={project} />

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
          <LyricSheet project={project} />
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
