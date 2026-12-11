import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from '@/components/ui/Toaster';
import { Button } from '@/components/ui/Button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/Dialog';
import { Input } from '@/components/ui/Input';
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/Popover';
import { useBackend } from '@/lib/backend';
import type { WordPhonetics } from '@/lib/backend/types';
import { describeError } from '@/lib/errors';
import { syllableServiceFor } from '@/lib/phonetics/syllable-service';
import { rhymeServiceFor } from '@/lib/rhyme/rhyme-service';
import type { SongLanguage } from '@/lib/project/types';
import { updateSettings, useSetting } from '@/store/settingsStore';
import { useRhymeStore } from '@/store/rhymeStore';

export interface WordAnchor {
  word: string;
  x: number;
  y: number;
}

interface WordPopoverProps {
  anchor: WordAnchor;
  songLanguage: SongLanguage;
  /** Rhyme group of the word in the current analysis, if any (S11). */
  rhymeGroup: { letter: string | null; kind: string; key: string } | null;
  onClose: () => void;
  /** Refocus the editor after closing (keyboard path). */
  onReturnFocus: () => void;
  /** Move focus into the popover (opened by F2), not on hover (S13b). */
  focusOnOpen?: boolean;
  /** Pointer entered/left the panel (hover popovers stay while inside). */
  onPanelPointerEnter?: () => void;
  onPanelPointerLeave?: () => void;
  /** The pronunciation dialog is open: the popover must not auto-close. */
  onPinnedChange?: (pinned: boolean) => void;
}

export interface WordPopoverPlacement {
  side: 'bottom' | 'top';
  align: 'start' | 'end';
}

/** Popover width: mirrors `w-72` (288 px) in the PopoverContent styles. */
const WORD_POPOVER_WIDTH = 288;
/** Gap kept to the viewport edge; mirrors `collisionPadding={8}`. */
const WORD_POPOVER_COLLISION_PADDING = 8;
/**
 * Vertical padding of `PopoverContent` (`p-3` = 12 px top + 12 px bottom in
 * `src/components/ui/Popover.tsx`). The measured inner content div excludes
 * this padding, so the placement feed adds it back onto the measured height.
 */
const WORD_POPOVER_VERTICAL_PADDING = 24;
/**
 * Estimated popover height for the flip heuristic only: the content reserves
 * `min-h-40` (160 px) plus buttons and padding. The popover also caps its
 * height at the available height and scrolls, so this estimate is not a
 * layout guarantee – Radix collision handling stays the backstop.
 */
const WORD_POPOVER_ESTIMATED_HEIGHT = 280;

/**
 * Near the right gutter the popover extends left from the word (`align=end`)
 * instead of being shifted left disconnected from its anchor; near the
 * bottom it opens upward (`side=top`). Anchor coordinates are viewport
 * (client) coordinates, matching the fixed anchor span below. Non-finite
 * inputs fall back to `start`/`bottom` per axis. A viewport narrower than
 * the popover still yields `end`/`top` as the best effort.
 *
 * `measuredHeight` is the total popover height once available (the measured
 * inner content height plus `WORD_POPOVER_VERTICAL_PADDING`); a non-finite
 * or non-positive value falls back to the estimate, so callers before the
 * first measurement (or without `ResizeObserver`) keep the estimated
 * placement.
 */
export function wordPopoverPlacement(
  anchor: { x: number; y: number },
  viewport: { width: number; height: number },
  measuredHeight?: number | null,
): WordPopoverPlacement {
  const align =
    Number.isFinite(anchor.x) &&
    Number.isFinite(viewport.width) &&
    anchor.x + WORD_POPOVER_WIDTH + WORD_POPOVER_COLLISION_PADDING > viewport.width
      ? 'end'
      : 'start';
  const effectiveHeight =
    typeof measuredHeight === 'number' && Number.isFinite(measuredHeight) && measuredHeight > 0
      ? measuredHeight
      : WORD_POPOVER_ESTIMATED_HEIGHT;
  const side =
    Number.isFinite(anchor.y) &&
    Number.isFinite(viewport.height) &&
    anchor.y + effectiveHeight > viewport.height - WORD_POPOVER_COLLISION_PADDING
      ? 'top'
      : 'bottom';
  return { side, align };
}

/** Viewport size for the placement heuristic; 1024x768 without `window`. */
function viewportSize(): { width: number; height: number } {
  return typeof window === 'undefined'
    ? { width: 1024, height: 768 }
    : { width: window.innerWidth, height: window.innerHeight };
}

/** Stress pattern („●○○“) of a word's syllables. */
export function stressGlyphs(word: WordPhonetics): string {
  if (word.syllables.length === 0) return '';
  return word.syllables.map((s) => (s.stress === 'none' ? '○' : '●')).join('');
}

/**
 * Word details popover (plan S11): IPA, syllable display, stress pattern,
 * rhyme group, plus „Aussprache anpassen…“ (user dictionary) and
 * „Reime finden“ (opens the inspector's rhyme tab, pinned to this word).
 * Hover opens it after a pause; the F2 command opens it at the cursor.
 */
export function WordPopover({
  anchor,
  songLanguage,
  rhymeGroup,
  onClose,
  onReturnFocus,
  focusOnOpen = false,
  onPanelPointerEnter,
  onPanelPointerLeave,
  onPinnedChange,
}: WordPopoverProps) {
  const { t } = useTranslation();
  const backend = useBackend();
  const panelLayout = useSetting('panelLayout');
  const [loaded, setLoaded] = useState<{
    word: string;
    value: WordPhonetics | null;
    failed: boolean;
  } | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  // Viewport size feeds the placement heuristic; kept in state so a window
  // resize while the popover is open recomputes align/side (the fixed anchor
  // span itself does not move on resize).
  const [viewport, setViewport] = useState(viewportSize);
  // Measured inner content height for the placement heuristic; `null` until
  // the first measurement (or forever without `ResizeObserver`), in which
  // case the placement helper falls back to its estimate. The stored value
  // excludes `PopoverContent` padding; it is added at the placement feed.
  const [contentHeight, setContentHeight] = useState<number | null>(null);
  const contentObserverRef = useRef<ResizeObserver | null>(null);

  const updateContentHeight = useCallback((height: number) => {
    if (!Number.isFinite(height) || height <= 0) return;
    const rounded = Math.round(height);
    // Keep the previous value when the rounded height is unchanged: no
    // re-render loop and no placement churn on duplicate observer reports.
    setContentHeight((prev) => (prev === rounded ? prev : rounded));
  }, []);

  // Callback ref on the inner content div (not PopoverContent, whose height
  // Radix caps at the available height). Measurements are accepted on
  // either side: the inner div keeps its natural height on both sides (the
  // width is fixed at `w-72` and PopoverContent scrolls the overflow), so a
  // side flip cannot feed back into the measurement – and accepting while
  // `top` is what lets short measured content flip back to `bottom`.
  const setContentElement = useCallback(
    (node: HTMLDivElement | null) => {
      contentObserverRef.current?.disconnect();
      contentObserverRef.current = null;
      if (!node) return;
      updateContentHeight(node.offsetHeight);
      if (typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver((entries) => {
        const entryHeight = entries[0]?.contentRect.height;
        updateContentHeight(
          typeof entryHeight === 'number' && Number.isFinite(entryHeight)
            ? entryHeight
            : node.offsetHeight,
        );
      });
      observer.observe(node);
      contentObserverRef.current = observer;
    },
    [updateContentHeight],
  );

  useEffect(
    () => () => {
      contentObserverRef.current?.disconnect();
      contentObserverRef.current = null;
    },
    [],
  );
  const [editingFor, setEditingFor] = useState<string | null>(null);
  const [ipaDraft, setIpaDraft] = useState('');
  const [syllableDraft, setSyllableDraft] = useState('');
  const [saving, setSaving] = useState(false);
  // Four states: still loading (no result for this word yet), failed (the
  // lookup rejected), not found (resolved null: no pronunciation exists) and
  // loaded (details present). Only loading and failed block Adjust.
  const isCurrent = loaded?.word === anchor.word;
  const details = isCurrent && !loaded.failed ? loaded.value : null;
  const failed = isCurrent && loaded.failed;
  const notFound = isCurrent && !loaded.failed && loaded.value === null;
  const adjustUnavailable = details === null && !notFound;
  const editing = editingFor === anchor.word;
  const setEditing = (open: boolean) => {
    setEditingFor(open ? anchor.word : null);
    onPinnedChange?.(open);
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onResize = () => {
      const next = viewportSize();
      // Keep the previous object when nothing changed: no re-render loop and
      // no placement churn on duplicate resize events.
      setViewport((prev) =>
        prev.width === next.width && prev.height === next.height ? prev : next,
      );
    };
    window.addEventListener('resize', onResize, { passive: true });
    return () => {
      window.removeEventListener('resize', onResize);
    };
  }, []);

  useEffect(() => {
    let alive = true;
    void backend
      .phoneticsWord(songLanguage, anchor.word)
      .then((result) => {
        if (alive) setLoaded({ word: anchor.word, value: result, failed: false });
      })
      .catch(() => {
        if (alive) setLoaded({ word: anchor.word, value: null, failed: true });
      });
    return () => {
      alive = false;
    };
  }, [anchor.word, anchor.x, anchor.y, songLanguage, backend, loadAttempt]);

  const openRhymes = () => {
    useRhymeStore.getState().setPinnedWord(anchor.word);
    void updateSettings({
      panelLayout: { ...panelLayout, inspectorVisible: true, inspectorTab: 'rhymes' },
    });
    onClose();
    onReturnFocus();
  };

  const savePronunciation = async () => {
    // Still loading or failed: never write. In the not-found state the dialog
    // starts with empty drafts, so both fields empty must not reach the backend.
    if (adjustUnavailable) return;
    if (ipaDraft.trim() === '' && syllableDraft.trim() === '') {
      toast.error(t('wordPopover.emptyPronunciation'));
      return;
    }
    setSaving(true);
    try {
      const syllables = syllableDraft.trim() === '' ? undefined : Number(syllableDraft);
      if (
        syllables !== undefined &&
        (!Number.isInteger(syllables) || syllables < 1 || syllables > 20)
      ) {
        toast.error(t('wordPopover.invalidSyllables'));
        return;
      }
      await backend.userLexiconSet(songLanguage, {
        word: anchor.word,
        ipa: ipaDraft.trim() === '' ? undefined : ipaDraft.trim(),
        syllables,
      });
      syllableServiceFor(backend).invalidate(songLanguage);
      rhymeServiceFor(backend).invalidate(songLanguage);
      useRhymeStore.getState().bumpLexicon();
      toast.success(t('wordPopover.saved'));
      setEditing(false);
      const refreshed = await backend.phoneticsWord(songLanguage, anchor.word);
      setLoaded({ word: anchor.word, value: refreshed, failed: false });
    } catch (error) {
      toast.error(describeError(error));
    } finally {
      setSaving(false);
    }
  };

  const stress = details ? stressGlyphs(details) : '';
  // Fold the `PopoverContent` vertical padding into the measured inner
  // height so the flip threshold sees the total popover height.
  const placement = wordPopoverPlacement(
    { x: anchor.x, y: anchor.y },
    viewport,
    contentHeight === null ? null : contentHeight + WORD_POPOVER_VERTICAL_PADDING,
  );

  return (
    <>
      {/* The pronunciation dialog replaces the popover while it is open, so the
          popover never lingers half-hidden behind the dialog's scrim (S14e). */}
      <Popover
        open={!editing}
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
      >
        <PopoverAnchor asChild>
          <span
            aria-hidden
            className="pointer-events-none fixed size-0"
            style={{ left: anchor.x, top: anchor.y }}
          />
        </PopoverAnchor>
        <PopoverContent
          side={placement.side}
          align={placement.align}
          aria-label={t('wordPopover.title', { word: anchor.word })}
          onOpenAutoFocus={(event) => {
            // Hover must never steal the caret; F2 moves focus in (Tab reaches
            // the buttons, Esc returns to the text).
            if (!focusOnOpen) event.preventDefault();
          }}
          onCloseAutoFocus={(event) => {
            if (!focusOnOpen) return;
            event.preventDefault();
            onReturnFocus();
          }}
          onInteractOutside={(event) => {
            event.preventDefault();
          }}
          // Mouse (not pointer) events: they fire after the editor's
          // `mouseleave`, so entering the panel cancels its close timer.
          onMouseEnter={onPanelPointerEnter}
          onMouseLeave={onPanelPointerLeave}
        >
          {/* Reserved height: the buttons must not jump when details arrive. */}
          <div ref={setContentElement} className="flex min-h-40 flex-col gap-2">
            <p className="text-headline font-semibold break-all">
              {anchor.word}
              {rhymeGroup?.letter && (
                <span className="ml-2 rounded-full border border-line-strong px-1.5 text-caption font-semibold text-fg-2">
                  {t('wordPopover.rhymeGroup', { letter: rhymeGroup.letter })}
                </span>
              )}
            </p>
            {failed ? (
              <div className="flex flex-col items-start gap-2">
                <p className="text-footnote text-warning">
                  {t('wordPopover.failed', { word: anchor.word })}
                </p>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setLoaded(null);
                    setLoadAttempt((attempt) => attempt + 1);
                  }}
                >
                  {t('wordPopover.retry')}
                </Button>
              </div>
            ) : notFound ? (
              <p className="text-footnote text-fg-2">
                {t('wordPopover.notFound', { word: anchor.word })}
              </p>
            ) : details === null ? (
              <p className="text-footnote text-fg-3">{t('wordPopover.loading')}</p>
            ) : (
              <dl className="flex flex-col gap-1 text-footnote">
                {details.ipa && (
                  <div className="flex gap-2">
                    <dt className="w-20 shrink-0 text-fg-3">{t('wordPopover.ipa')}</dt>
                    <dd className="font-mono text-body">/{details.ipa}/</dd>
                  </div>
                )}
                <div className="flex gap-2">
                  <dt className="w-20 shrink-0 text-fg-3">{t('wordPopover.syllables')}</dt>
                  <dd>
                    {details.hyphenation.join('·')}
                    {stress && (
                      <span className="ml-2" aria-label={t('wordPopover.stress')}>
                        {stress}
                      </span>
                    )}
                  </dd>
                </div>
                <div className="flex gap-2">
                  <dt className="w-20 shrink-0 text-fg-3">{t('wordPopover.count')}</dt>
                  <dd>{t('shell.editor.syllables', { count: details.syllableCount })}</dd>
                </div>
                {details.vowels.length > 0 && (
                  <div className="flex gap-2">
                    <dt className="w-20 shrink-0 text-fg-3">{t('wordPopover.vowels')}</dt>
                    <dd className="font-mono">{details.vowels.join(' · ')}</dd>
                  </div>
                )}
                <div className="flex gap-2">
                  <dt className="w-20 shrink-0 text-fg-3">{t('wordPopover.source')}</dt>
                  <dd>{t(`phonetics.source.${details.source}`)}</dd>
                </div>
                {rhymeGroup && (
                  <div className="flex gap-2">
                    <dt className="w-20 shrink-0 text-fg-3">{t('wordPopover.rhyme')}</dt>
                    <dd>{t(`rhymeKind.${rhymeGroup.kind}`, { defaultValue: rhymeGroup.kind })}</dd>
                  </div>
                )}
              </dl>
            )}
            <div className="flex gap-2 pt-1">
              {/* aria-disabled, not disabled: an F2-opened popover keeps focus
                  on this button while the lookup runs (S13b); the click guard
                  keeps the dialog closed while loading or failed. In the
                  not-found state it opens with empty drafts instead. */}
              <Button
                size="sm"
                aria-disabled={adjustUnavailable ? true : undefined}
                onClick={() => {
                  if (adjustUnavailable) return;
                  setIpaDraft(details?.ipa ?? '');
                  setSyllableDraft(details ? String(details.syllableCount) : '');
                  setEditing(true);
                }}
              >
                {t('wordPopover.adjust')}
              </Button>
              <Button size="sm" variant="secondary" onClick={openRhymes}>
                {t('wordPopover.findRhymes')}
              </Button>
            </div>
          </div>
        </PopoverContent>
      </Popover>
      <Dialog
        open={editing}
        onOpenChange={(open) => {
          if (!open) setEditing(false);
        }}
      >
        <DialogContent>
          <DialogTitle>{t('wordPopover.adjustTitle', { word: anchor.word })}</DialogTitle>
          <form
            className="flex flex-col gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              void savePronunciation();
            }}
          >
            <p className="text-footnote text-fg-2">{t('wordPopover.adjustHint')}</p>
            <label className="flex flex-col gap-1 text-footnote text-fg-2">
              {t('wordPopover.ipaLabel')}
              <Input
                value={ipaDraft}
                onChange={(event) => {
                  setIpaDraft(event.target.value);
                }}
                placeholder={t('wordPopover.ipaPlaceholder')}
              />
            </label>
            <label className="flex flex-col gap-1 text-footnote text-fg-2">
              {t('wordPopover.syllablesLabel')}
              <Input
                type="number"
                min={1}
                max={20}
                value={syllableDraft}
                onChange={(event) => {
                  setSyllableDraft(event.target.value);
                }}
              />
            </label>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  setEditing(false);
                }}
              >
                {t('wordPopover.cancel')}
              </Button>
              <Button type="submit" disabled={saving}>
                {t('wordPopover.save')}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
