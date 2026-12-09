import { useBackend } from '@/lib/backend';
import type { Section } from '@/lib/project/types';
import { barIndexAtSec, sectionAtBar } from '@/lib/structure/section-ops';
import { useCommand } from '@/lib/shortcuts/command-bus';
import { getPlaybackPosition, useAudioStore } from '@/store/audioStore';
import { useProjectStore } from '@/store/projectStore';
import {
  deleteSectionById,
  insertAfterSection,
  loopSectionById,
  mergeWithNextSection,
  sectionTimeRange,
  splitSection,
} from '@/store/structure-actions';

/**
 * Structure/playback commands for S06 (plan D30): split/merge/insert/rename/
 * delete section, loop section and the vocal-space view toggle. Handlers
 * enable/disable the native menu entries automatically; the target section
 * is the selected one, falling back to the section at the playhead.
 */
export function useStructureCommands(): void {
  const backend = useBackend();
  const project = useProjectStore((s) => s.project);
  const selectedSectionId = useProjectStore((s) => s.selectedSectionId);
  const showVocalSpace = useAudioStore((s) => s.showVocalSpace);
  const loop = useAudioStore((s) => s.loop);

  const sections = project?.sections ?? [];
  const grid = project?.grid ?? null;

  const targetSection = (): Section | undefined => {
    const selected = sections.find((s) => s.id === selectedSectionId);
    if (selected) return selected;
    if (!grid) return undefined;
    const bar = barIndexAtSec(grid, getPlaybackPosition());
    return sectionAtBar(sections, Math.max(0, bar));
  };

  const splitBar = (): number | null => {
    if (!grid) return null;
    const bar = barIndexAtSec(grid, getPlaybackPosition());
    const section = sectionAtBar(sections, Math.max(0, bar));
    if (!section) return null;
    return bar > section.startBar && bar < section.startBar + section.barCount ? bar : null;
  };

  const canSplit = splitBar() !== null;
  const target = targetSection();
  const targetIndex = target ? sections.findIndex((s) => s.id === target.id) : -1;

  let loopChecked = false;
  if (project && grid && target) {
    const range = sectionTimeRange(project, target);
    loopChecked = Boolean(
      range &&
      loop.enabled &&
      Math.abs(loop.startSec - range.startSec) < 0.01 &&
      Math.abs(loop.endSec - range.endSec) < 0.01,
    );
  }

  useCommand(
    'structure.splitSection',
    () => {
      const section = targetSection();
      const bar = splitBar();
      if (section && bar !== null) splitSection(section.id, bar);
    },
    { enabled: Boolean(grid) && sections.length > 0 && canSplit },
  );

  useCommand(
    'structure.mergeSection',
    () => {
      const section = targetSection();
      if (section) mergeWithNextSection(section.id);
    },
    { enabled: Boolean(target) && targetIndex >= 0 && targetIndex + 1 < sections.length },
  );

  useCommand(
    'structure.insertSection',
    () => {
      const section = targetSection();
      if (section) insertAfterSection(section.id, 'verse');
    },
    { enabled: Boolean(target) && (target?.barCount ?? 0) >= 2 },
  );

  useCommand(
    'structure.renameSection',
    () => {
      const section = targetSection();
      if (section) useProjectStore.getState().requestRenameSection(section.id);
    },
    { enabled: Boolean(target) },
  );

  useCommand(
    'structure.deleteSection',
    () => {
      const section = targetSection();
      if (section) deleteSectionById(section.id);
    },
    { enabled: Boolean(target) },
  );

  useCommand(
    'playback.loopSection',
    () => {
      const section = targetSection();
      if (section) void loopSectionById(backend, section.id);
    },
    { enabled: Boolean(project && grid && target), checked: loopChecked },
  );

  useCommand(
    'view.vocalSpace',
    () => {
      useAudioStore.setState((s) => ({ showVocalSpace: !s.showVocalSpace }));
    },
    {
      enabled: Boolean(grid),
      checked: showVocalSpace,
    },
  );
}
