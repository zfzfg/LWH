import type { SectionKind } from '@/lib/project/types';

const TOKEN: Record<SectionKind, string> = {
  intro: 'intro',
  verse: 'verse',
  preChorus: 'pre-chorus',
  hook: 'hook',
  bridge: 'bridge',
  drop: 'drop',
  outro: 'outro',
};

/** CSS colour of a section kind (plan §3.4); always shown together with a label. */
export function sectionColor(kind: SectionKind): string {
  return `var(--lwh-section-${TOKEN[kind]})`;
}

/** Block fill: section colour at 22 % (dark) / 16 % (light). */
export function sectionFill(kind: SectionKind): string {
  return `color-mix(in srgb, ${sectionColor(kind)} var(--lwh-section-fill), transparent)`;
}
