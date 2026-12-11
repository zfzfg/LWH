import { Copy, Pin, PinOff } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { Input } from '@/components/ui/Input';
import { ScrollArea } from '@/components/ui/ScrollArea';
import { Select } from '@/components/ui/Select';
import { toast } from '@/components/ui/Toaster';
import { useBackend } from '@/lib/backend';
import type { RhymeKind, RhymeSuggestion } from '@/lib/backend/types';
import { errorForLog } from '@/lib/errors';
import { cn } from '@/lib/utils/cn';
import {
  focusedEditor,
  insertAtCursor,
  replaceRangeInEditor,
} from '@/features/editor/cm/editor-registry';
import { ContextTip } from '@/features/onboarding/ContextTip';
import { useProjectStore } from '@/store/projectStore';
import { useRhymeStore } from '@/store/rhymeStore';

const KIND_FILTERS: readonly RhymeKind[] = ['perfect', 'slant', 'assonance'];
type SyllableFilter = 'any' | '1' | '2' | '3' | '4+';

/** Display form of a rhyme candidate (German nouns capitalized, B22/S11). */
export function displayCandidate(candidate: RhymeSuggestion): string {
  if (!candidate.capitalized || candidate.word.length === 0) return candidate.word;
  return candidate.word.charAt(0).toUpperCase() + candidate.word.slice(1);
}

function KindBadge({ kind }: { kind: RhymeKind }) {
  const { t } = useTranslation();
  return (
    <span className="shrink-0 rounded-full border border-line-strong px-1.5 text-caption text-fg-2">
      {t(`rhymeKind.${kind}`)}
    </span>
  );
}

/**
 * Inspector tab „Reime“ (plan S11): follows the word at the cursor unless
 * pinned by typing or via the word popover; filters by kind, multi-syllable
 * and syllable count; results grouped by syllable count. Click/Enter
 * replaces the cursor word (or inserts at the cursor) – undoable in the
 * editor. Synonyms (WordNet/OpenThesaurus) form their own section below.
 */
export function RhymesTab() {
  const { t, i18n } = useTranslation();
  const backend = useBackend();
  const songLanguage = useProjectStore((s) => s.project?.meta.songLanguage ?? 'de');
  const cursorWord = useRhymeStore((s) => s.cursorWord);
  const pinnedWord = useRhymeStore((s) => s.pinnedWord);
  const setPinnedWord = useRhymeStore((s) => s.setPinnedWord);

  const [typed, setTyped] = useState('');
  const [kinds, setKinds] = useState<readonly RhymeKind[]>(KIND_FILTERS);
  const [multiOnly, setMultiOnly] = useState(false);
  const [syllables, setSyllables] = useState<SyllableFilter>('any');
  // Bumped by Retry so a failed load refetches under a fresh query key.
  const [attempt, setAttempt] = useState(0);
  const [fetched, setFetched] = useState<{
    key: string;
    results: RhymeSuggestion[];
    synonyms: string[];
    failed: boolean;
  } | null>(null);

  // The query follows the cursor word unless pinned/typed.
  const query = pinnedWord ?? (typed !== '' ? typed : (cursorWord?.word ?? ''));
  const pinned = pinnedWord !== null || typed !== '';
  const queryKey = `${songLanguage}\u0000${query.trim()}\u0000${kinds.join(',')}\u0000${multiOnly ? 'm' : ''}\u0000${syllables}\u0000${attempt}`;
  const fresh = fetched?.key === queryKey ? fetched : null;
  const loading = query.trim() !== '' && fresh === null;
  const failed = fresh?.failed ?? false;
  const results = useMemo(() => {
    if (!fresh || fresh.failed) return [];
    let filtered = fresh.results;
    if (multiOnly) filtered = filtered.filter((r) => r.matchedSyllables >= 2);
    if (syllables === '4+') filtered = filtered.filter((r) => r.syllables >= 4);
    return filtered;
  }, [fresh, multiOnly, syllables]);
  const synonyms = fresh && !fresh.failed ? fresh.synonyms : [];
  const filtersRestrictive =
    KIND_FILTERS.some((kind) => !kinds.includes(kind)) || multiOnly || syllables !== 'any';

  useEffect(() => {
    const word = query.trim();
    if (!word) return;
    let alive = true;
    const timer = setTimeout(() => {
      const exactSyllables =
        syllables === 'any' || syllables === '4+' ? undefined : Number(syllables);
      // Independent loads: a synonyms failure must not discard good rhymes.
      void Promise.allSettled([
        backend.rhymesFind(songLanguage, word, {
          kinds: [...kinds],
          syllables: exactSyllables,
          limit: 160,
        }),
        backend.findSynonyms(songLanguage, word),
      ]).then(([rhymeResult, synonymResult]) => {
        if (!alive) return;
        if (rhymeResult.status === 'rejected') {
          setFetched({ key: queryKey, results: [], synonyms: [], failed: true });
        } else {
          setFetched({
            key: queryKey,
            results: rhymeResult.value,
            synonyms: synonymResult.status === 'fulfilled' ? synonymResult.value : [],
            failed: false,
          });
        }
      });
    }, 180);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [backend, songLanguage, query, kinds, syllables, queryKey]);

  const grouped = useMemo(() => {
    const bySyllables = new Map<number, RhymeSuggestion[]>();
    for (const candidate of results) {
      const list = bySyllables.get(candidate.syllables) ?? [];
      list.push(candidate);
      bySyllables.set(candidate.syllables, list);
    }
    return [...bySyllables.entries()].sort((a, b) => a[0] - b[0]);
  }, [results]);

  const replaceWith = (text: string) => {
    const focused = focusedEditor();
    const store = useRhymeStore.getState();
    const target =
      store.cursorWord && focused?.sectionId === store.cursorWord.sectionId
        ? store.cursorWord
        : focused
          ? null
          : store.cursorWord;
    if (target && replaceRangeInEditor(target.sectionId, target.from, target.to, text)) {
      return;
    }
    insertAtCursor(focused?.sectionId ?? target?.sectionId ?? null, text);
  };

  const copyText = async (text: string) => {
    try {
      await globalThis.navigator.clipboard.writeText(text);
      toast.success(t('rhymesTab.copied'));
    } catch (error) {
      backend.log('error', `clipboard copy failed: ${errorForLog(error)}`);
      toast.error(t('rhymesTab.copyFailed'));
    }
  };

  const toggleKind = (kind: RhymeKind) => {
    setKinds((current) =>
      current.includes(kind)
        ? current.filter((k) => k !== kind)
        : [...current, kind].sort((a, b) => KIND_FILTERS.indexOf(a) - KIND_FILTERS.indexOf(b)),
    );
  };

  const resetFilters = () => {
    setKinds(KIND_FILTERS);
    setMultiOnly(false);
    setSyllables('any');
  };

  const number = (value: number) =>
    new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1 }).format(value);

  return (
    // Never shorter than the filters + a few results; the tab panel scrolls below that.
    <div className="flex h-full min-h-[360px] flex-col">
      <div className="flex flex-col gap-2 p-2">
        <div className="flex items-center gap-1">
          <Input
            value={pinnedWord ?? typed}
            placeholder={t('rhymesTab.placeholder')}
            aria-label={t('rhymesTab.inputLabel')}
            onChange={(event) => {
              const value = event.target.value;
              setTyped(value);
              setPinnedWord(value === '' ? null : value);
            }}
          />
          <IconButton
            size="sm"
            label={pinned ? t('rhymesTab.unpin') : t('rhymesTab.pin')}
            icon={pinned ? <PinOff /> : <Pin />}
            pressed={pinned}
            onClick={() => {
              if (pinned) {
                setTyped('');
                setPinnedWord(null);
              } else if (cursorWord) {
                setPinnedWord(cursorWord.word);
              }
            }}
          />
        </div>
        <div
          className="flex flex-wrap items-center gap-1"
          role="group"
          aria-label={t('rhymesTab.kindsLabel')}
        >
          {KIND_FILTERS.map((kind) => (
            <button
              key={kind}
              type="button"
              aria-pressed={kinds.includes(kind)}
              onClick={() => {
                toggleKind(kind);
              }}
              className={cn(
                'lwh-press rounded-full border px-2 text-caption',
                kinds.includes(kind)
                  ? 'border-ink bg-ink-wash text-fg-1'
                  : 'border-line-strong text-fg-3 hover:bg-fill-hover',
              )}
            >
              {t(`rhymeKind.${kind}`)}
            </button>
          ))}
          <button
            type="button"
            aria-pressed={multiOnly}
            onClick={() => {
              setMultiOnly((v) => !v);
            }}
            className={cn(
              'lwh-press rounded-full border px-2 text-caption',
              multiOnly
                ? 'border-ink bg-ink-wash text-fg-1'
                : 'border-line-strong text-fg-3 hover:bg-fill-hover',
            )}
          >
            {t('rhymesTab.multiSyllable')}
          </button>
        </div>
        <Select
          value={syllables}
          onValueChange={(value) => {
            setSyllables(value as SyllableFilter);
          }}
          label={t('rhymesTab.syllablesLabel')}
          options={[
            // Radix Select treats '' as "no value" and would show an empty
            // trigger – the "any" option needs a real value (S14e).
            { value: 'any', label: t('rhymesTab.syllablesAny') },
            ...[1, 2, 3].map((n) => ({
              value: String(n),
              label: t('shell.editor.syllables', { count: n }),
            })),
            { value: '4+', label: t('rhymesTab.syllablesFourPlus') },
          ]}
        />
      </div>
      <ContextTip id="rhymes-word" className="mx-2 mb-2">
        {t('tips.rhymesWord')}
      </ContextTip>
      <ScrollArea className="min-h-0 flex-1" viewportClassName="lwh-scroll-gutter">
        <div className="flex flex-col gap-3 px-2 pb-3">
          {failed ? (
            <div className="flex flex-col items-start gap-2">
              <p role="alert" className="text-footnote text-warning">
                {t('rhymesTab.failed')}
              </p>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setAttempt((value) => value + 1);
                }}
              >
                {t('rhymesTab.retry')}
              </Button>
            </div>
          ) : loading ? (
            <p role="status" className="text-footnote text-fg-3">
              {t('rhymesTab.loading')}
            </p>
          ) : query.trim() === '' ? (
            <p className="pt-2 text-footnote text-fg-2">{t('rhymesTab.emptyHint')}</p>
          ) : results.length === 0 && synonyms.length === 0 ? (
            filtersRestrictive || (fresh?.results.length ?? 0) > 0 ? (
              <div className="flex flex-col items-start gap-2">
                <p className="text-footnote text-fg-2">{t('rhymesTab.filteredEmpty')}</p>
                <Button size="sm" variant="secondary" onClick={resetFilters}>
                  {t('rhymesTab.resetFilters')}
                </Button>
              </div>
            ) : (
              <p className="text-footnote text-fg-2">
                {t('rhymesTab.noResults', { word: query.trim() })}
              </p>
            )
          ) : null}
          {grouped.map(([count, candidates]) => (
            <section key={count} aria-label={t('shell.editor.syllables', { count })}>
              <h3 className="pb-1 text-caption font-semibold text-fg-3">
                {t('shell.editor.syllables', { count })}
              </h3>
              <ul className="flex flex-col">
                {candidates.map((candidate) => {
                  const display = displayCandidate(candidate);
                  return (
                    <li
                      key={`${candidate.word}-${candidate.kind}`}
                      className="flex items-center gap-1"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          replaceWith(display);
                        }}
                        className="lwh-press flex min-w-0 flex-1 items-center gap-2 rounded-control px-2 py-1 text-left text-body text-fg-1 hover:bg-fill-hover focus-visible:outline-2 focus-visible:outline-ink"
                      >
                        <span className="min-w-0 flex-1 truncate font-lyrics">{display}</span>
                        {candidate.matchedSyllables >= 2 && (
                          <span className="shrink-0 text-caption text-fg-3">
                            {t('rhymesTab.matched', {
                              count: candidate.matchedSyllables,
                              value: number(candidate.matchedSyllables),
                            })}
                          </span>
                        )}
                        <KindBadge kind={candidate.kind} />
                      </button>
                      <IconButton
                        size="sm"
                        label={t('rhymesTab.copyWord', { word: display })}
                        icon={<Copy aria-hidden />}
                        className="shrink-0 text-fg-3 hover:text-fg-1 focus-visible:outline-2 focus-visible:outline-ink"
                        onClick={() => {
                          void copyText(display);
                        }}
                      />
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
          {synonyms.length > 0 && (
            <section aria-label={t('rhymesTab.synonyms')}>
              <h3 className="pb-1 text-caption font-semibold text-fg-3">
                {t('rhymesTab.synonyms')}
              </h3>
              <ul className="flex flex-col">
                {synonyms.map((word) => (
                  <li key={word} className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        replaceWith(word);
                      }}
                      className="lwh-press flex min-w-0 flex-1 items-center gap-2 rounded-control px-2 py-1 text-left text-body text-fg-1 hover:bg-fill-hover focus-visible:outline-2 focus-visible:outline-ink"
                    >
                      <span className="min-w-0 flex-1 truncate font-lyrics">{word}</span>
                    </button>
                    <IconButton
                      size="sm"
                      label={t('rhymesTab.copyWord', { word })}
                      icon={<Copy aria-hidden />}
                      className="shrink-0 text-fg-3 hover:text-fg-1 focus-visible:outline-2 focus-visible:outline-ink"
                      onClick={() => {
                        void copyText(word);
                      }}
                    />
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </ScrollArea>
    </div>
  );
}
