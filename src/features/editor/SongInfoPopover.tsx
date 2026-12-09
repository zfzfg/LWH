import { ChevronDown } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { inputClass } from '@/components/ui/Input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/Popover';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import type { Project, SongLanguage } from '@/lib/project/types';
import { cn } from '@/lib/utils/cn';
import { updateSongInfo, type SongInfoPatch } from '@/store/editor-actions';

/** Text field that commits on blur or Enter (one undo step per committed change). */
function InfoField({
  label,
  value,
  placeholder,
  onCommit,
}: {
  label: string;
  value: string;
  placeholder?: string;
  onCommit: (value: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  const [shown, setShown] = useState(value);
  // Follow outside changes (undo) while not editing a different draft.
  if (value !== shown) {
    setShown(value);
    setDraft(value);
  }
  return (
    <label className="flex flex-col gap-1">
      <span className="text-footnote text-fg-2">{label}</span>
      <input
        type="text"
        value={draft}
        placeholder={placeholder}
        className={cn(inputClass, 'w-full')}
        onChange={(event) => {
          setDraft(event.target.value);
        }}
        onBlur={() => {
          if (draft !== value) onCommit(draft);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            if (draft !== value) onCommit(draft);
          }
        }}
      />
    </label>
  );
}

function Row({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-2 gap-2">{children}</div>;
}

/**
 * Song info (plan S07): title, artist, song language, mood, theme and
 * keywords, opened from the project title in the toolbar (§3.3 „Titel ▾“).
 * The song language drives syllables, rhymes and spell checking (§4.3).
 */
export function SongInfoPopover({ project }: { project: Project }) {
  const { t } = useTranslation();
  const meta = project.meta;
  const commit = (patch: SongInfoPatch) => {
    updateSongInfo(patch);
  };

  return (
    <Popover>
      <PopoverTrigger
        aria-label={`${meta.title} – ${t('songInfo.open')}`}
        className="lwh-press inline-flex h-7 min-w-0 items-center gap-1 rounded-control px-1.5 text-body font-semibold hover:bg-fill-hover"
      >
        <span className="truncate">{meta.title}</span>
        <ChevronDown aria-hidden className="size-3.5 shrink-0 text-fg-2" strokeWidth={1.75} />
      </PopoverTrigger>
      <PopoverContent align="start" className="flex w-80 flex-col gap-3">
        <h2 className="text-body font-semibold">{t('songInfo.heading')}</h2>
        <InfoField
          label={t('songInfo.title')}
          value={meta.title}
          onCommit={(title) => {
            commit({ title });
          }}
        />
        <InfoField
          label={t('songInfo.artist')}
          value={meta.artist ?? ''}
          onCommit={(artist) => {
            commit({ artist });
          }}
        />
        <div className="flex flex-col gap-1">
          <span className="text-footnote text-fg-2">{t('songInfo.songLanguage')}</span>
          <SegmentedControl<SongLanguage>
            label={t('songInfo.songLanguage')}
            value={meta.songLanguage}
            options={[
              { value: 'de', label: t('songInfo.languageDe') },
              { value: 'en', label: t('songInfo.languageEn') },
            ]}
            onValueChange={(songLanguage) => {
              commit({ songLanguage });
            }}
            className="self-start"
          />
          <span className="text-caption text-fg-3">{t('songInfo.languageHint')}</span>
        </div>
        <Row>
          <InfoField
            label={t('songInfo.mood')}
            value={meta.mood ?? ''}
            placeholder={t('songInfo.moodPlaceholder')}
            onCommit={(mood) => {
              commit({ mood });
            }}
          />
          <InfoField
            label={t('songInfo.theme')}
            value={meta.theme ?? ''}
            placeholder={t('songInfo.themePlaceholder')}
            onCommit={(theme) => {
              commit({ theme });
            }}
          />
        </Row>
        <InfoField
          label={t('songInfo.keywords')}
          value={meta.keywords.join(', ')}
          placeholder={t('songInfo.keywordsPlaceholder')}
          onCommit={(text) => {
            commit({ keywords: text.split(',') });
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
