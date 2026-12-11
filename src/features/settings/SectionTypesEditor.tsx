import { Check, RotateCcw } from 'lucide-react';
import { useRef, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { IconButton } from '@/components/ui/IconButton';
import { Input } from '@/components/ui/Input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/Popover';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import type { SectionColor, SectionTypeStyle, SectionTypes } from '@/lib/backend';
import { SECTION_LABEL_MAX_CHARS } from '@/lib/backend/defaults';
import type { SectionKind } from '@/lib/project/types';
import {
  DEFAULT_SECTION_COLOR,
  SECTION_COLORS,
  SECTION_KINDS,
  defaultSectionKindLabel,
  paletteColor,
} from '@/lib/structure/section-types';
import { cn } from '@/lib/utils/cn';

/** Shared commit-behaviour hint for every name field (single editor instance). */
const NAME_HINT_ID = 'settings-section-name-hint';

type BarsValue = 'half' | 'one' | 'two';
const BARS_TO_VALUE: Record<BarsValue, number> = { half: 0.5, one: 1, two: 2 };

function barsValue(bars: number | null): BarsValue {
  return bars === 0.5 ? 'half' : bars === 2 ? 'two' : 'one';
}

function isDefault(style: SectionTypeStyle): boolean {
  return style.label === '' && style.color === null && style.barsPerLine === null;
}

/** Palette popover: a radio group of swatches, each with its colour name. */
function ColorPicker({
  kind,
  value,
  onChange,
  describedBy,
}: {
  kind: SectionKind;
  value: SectionColor;
  onChange: (color: SectionColor) => void;
  /** Id of a hint element describing the trigger (`aria-describedby`). */
  describedBy?: string;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const label = t('settings.sections.colorFor', { kind: defaultSectionKindLabel(kind) });
  const radioRefs = useRef<(HTMLButtonElement | null)[]>([]);
  // Arrows/Home/End move focus and selection together; the picker stays open
  // (clicking or Enter/Space on a swatch closes it).
  const onRadioKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const step =
      event.key === 'ArrowDown' || event.key === 'ArrowRight'
        ? 1
        : event.key === 'ArrowUp' || event.key === 'ArrowLeft'
          ? -1
          : 0;
    if (step === 0 && event.key !== 'Home' && event.key !== 'End') return;
    event.preventDefault();
    const count = SECTION_COLORS.length;
    const current = SECTION_COLORS.indexOf(value);
    const next =
      event.key === 'Home' ? 0 : event.key === 'End' ? count - 1 : (current + step + count) % count;
    const color = SECTION_COLORS[next];
    if (!color) return;
    onChange(color);
    radioRefs.current[next]?.focus();
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        aria-label={`${label}: ${t(`settings.sections.colors.${value}`)}`}
        aria-describedby={describedBy}
        title={t(`settings.sections.colors.${value}`)}
        className="lwh-press inline-flex size-7 shrink-0 items-center justify-center rounded-control border border-line-strong bg-raised hover:bg-fill-hover"
      >
        <span
          aria-hidden
          className="size-4 rounded-full"
          style={{ background: paletteColor(value) }}
        />
      </PopoverTrigger>
      <PopoverContent
        className="w-auto"
        align="start"
        onOpenAutoFocus={(event) => {
          // Land on the selected swatch, not the first one (APG radio group).
          event.preventDefault();
          radioRefs.current[SECTION_COLORS.indexOf(value)]?.focus();
        }}
      >
        <div role="radiogroup" aria-label={label} className="grid grid-cols-3 gap-1.5">
          {SECTION_COLORS.map((color, index) => {
            const selected = color === value;
            const name = t(`settings.sections.colors.${color}`);
            return (
              <button
                key={color}
                type="button"
                role="radio"
                aria-checked={selected}
                aria-label={name}
                title={name}
                tabIndex={selected ? 0 : -1}
                ref={(element) => {
                  radioRefs.current[index] = element;
                }}
                onKeyDown={onRadioKeyDown}
                onClick={() => {
                  onChange(color);
                  setOpen(false);
                }}
                className={cn(
                  'lwh-press flex items-center gap-2 rounded-control px-2 py-1 text-left text-footnote text-fg-1 hover:bg-fill-hover',
                  selected && 'bg-fill-subtle',
                )}
              >
                <span
                  aria-hidden
                  className="flex size-4 shrink-0 items-center justify-center rounded-full"
                  style={{ background: paletteColor(color) }}
                >
                  {selected && <Check className="size-3 text-on-ink" strokeWidth={2.5} />}
                </span>
                <span className="truncate">{name}</span>
              </button>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** Name input that commits on blur/Enter (no settings write per keystroke). */
function NameInput({
  kind,
  value,
  onCommit,
}: {
  kind: SectionKind;
  value: string;
  onCommit: (label: string) => void;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<string | null>(null);
  const fallback = defaultSectionKindLabel(kind);
  return (
    <Input
      aria-label={t('settings.sections.nameFor', { kind: fallback })}
      aria-describedby={NAME_HINT_ID}
      title={t('settings.sections.nameHint')}
      placeholder={fallback}
      maxLength={SECTION_LABEL_MAX_CHARS}
      value={draft ?? value}
      className="min-w-0 flex-1"
      onChange={(event) => {
        setDraft(event.target.value);
      }}
      onBlur={() => {
        if (draft !== null && draft !== value) onCommit(draft);
        setDraft(null);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          // Commit in place: blurring here would drop keyboard focus to the
          // document body.
          event.preventDefault();
          if (draft !== null && draft !== value) onCommit(draft);
          setDraft(null);
        }
        if (event.key === 'Escape' && draft !== null) {
          // Esc restores the stored name instead of closing the window.
          event.preventDefault();
          setDraft(null);
        }
      }}
    />
  );
}

/**
 * Section types by hand (S15, user request): name, colour and the bars per
 * line of new sections for intro, verse, pre-chorus, hook, bridge, drop and
 * outro. Projects keep storing only the type; renaming a type never renames
 * existing sections.
 */
export function SectionTypesEditor({
  value,
  onChange,
  'aria-describedby': describedBy,
}: {
  value: SectionTypes;
  onChange: (next: SectionTypes) => void;
  /** Id of a hint element describing the editor (`aria-describedby`, first control only). */
  'aria-describedby'?: string;
}) {
  const { t } = useTranslation();
  const update = (kind: SectionKind, patch: Partial<SectionTypeStyle>) => {
    onChange({ ...value, [kind]: { ...value[kind], ...patch } });
  };
  return (
    <>
      <span id={NAME_HINT_ID} className="sr-only">
        {t('settings.sections.nameHint')}
      </span>
      <ul className="flex w-full flex-col gap-2" aria-label={t('settings.sections.title')}>
        {SECTION_KINDS.map((kind, index) => {
          const style = value[kind];
          const color = style.color ?? DEFAULT_SECTION_COLOR[kind];
          return (
            <li key={kind} className="flex flex-wrap items-center gap-2">
              <ColorPicker
                kind={kind}
                value={color}
                describedBy={index === 0 ? describedBy : undefined}
                onChange={(next) => {
                  update(kind, { color: next === DEFAULT_SECTION_COLOR[kind] ? null : next });
                }}
              />
              <span className="flex min-w-40 flex-[1_1_10rem]">
                <NameInput
                  kind={kind}
                  value={style.label}
                  onCommit={(label) => {
                    update(kind, { label });
                  }}
                />
              </span>
              <SegmentedControl<BarsValue>
                label={t('settings.sections.barsFor', { kind: defaultSectionKindLabel(kind) })}
                value={barsValue(style.barsPerLine)}
                onValueChange={(next) => {
                  const bars = BARS_TO_VALUE[next];
                  update(kind, { barsPerLine: bars === 1 ? null : bars });
                }}
                options={[
                  { value: 'half', label: t('settings.sections.barsHalf') },
                  { value: 'one', label: t('settings.sections.barsOne') },
                  { value: 'two', label: t('settings.sections.barsTwo') },
                ]}
              />
              <IconButton
                size="sm"
                label={t('settings.sections.resetFor', { kind: defaultSectionKindLabel(kind) })}
                icon={<RotateCcw strokeWidth={1.75} aria-hidden />}
                disabled={isDefault(style)}
                onClick={() => {
                  onChange({ ...value, [kind]: { label: '', color: null, barsPerLine: null } });
                }}
              />
            </li>
          );
        })}
      </ul>
    </>
  );
}
