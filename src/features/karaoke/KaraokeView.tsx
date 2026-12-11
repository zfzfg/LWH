import { Mic } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { useOptionalBackend } from '@/lib/backend';
import { countInBeatsLeft, positionAt } from '@/lib/grid/grid-math';
import { analyzeLineHeuristic } from '@/lib/phonetics/heuristic-syllables';
import { syllableServiceFor } from '@/lib/phonetics/syllable-service';
import type { Project } from '@/lib/project/types';
import {
  timingMapFor,
  wordProgress,
  wordTimings,
  type TimedWord,
  type WordSpan,
} from '@/lib/timing/timing-engine';
import { cn } from '@/lib/utils/cn';
import { audioClock, getPlaybackPosition, subscribePlaybackPosition } from '@/store/audioStore';
import { getLoopPass, subscribeLoopPass } from '@/store/loop-passes';
import { useSettingsStore } from '@/store/settingsStore';
import { useTimingSyncStore } from '@/store/timing-actions';
import {
  buildKaraokeItems,
  karaokeFocusAt,
  sectionAtBar,
  segmentsForItems,
  type WipeSegment,
} from './karaoke-model';

/** How many upcoming lines are visible below the current one (plan S08: 2–3). */
const NEXT_LINES = 3;

type KaraokeVariant = 'preview' | 'stage';

interface KaraokeViewProps {
  variant: KaraokeVariant;
  project: Pick<Project, 'grid' | 'sections' | 'meta' | 'audio'>;
  /** Stage text size in percent (60–160). */
  textScale?: number;
  className?: string;
  /** Preview only: clicking a line jumps the playhead to its start. */
  onSeekToLine?: (sec: number) => void;
}

const HIDDEN_CLIP = 'inset(0 100% 0 0)';

/**
 * Karaoke view for the inspector preview and the stage window (plan S08):
 * section, „Takt 5 / 16“ and beat dots on top; the previous line dimmed, the
 * current line large with a word wipe, the next lines below; pauses as
 * „· · ·  Pause · 2 Takte“.
 *
 * React renders the lines only when the lyrics or the timing change. Everything
 * time-driven – which line is current, the scroll (`translateY`, 280 ms, jumps
 * with Reduced Motion), the per-word wipe (`clip-path` on the upper of two
 * stacked copies), bar/beat display, count-in countdown and loop pass – is
 * written straight to the DOM from the central rAF loop (§3.7 rule 11).
 */
export function KaraokeView({
  variant,
  project,
  textScale = 100,
  className,
  onSeekToLine,
}: KaraokeViewProps) {
  const { t, i18n } = useTranslation();
  const backend = useOptionalBackend();
  const language = project.meta.songLanguage;
  const numberFormat = useMemo(() => new Intl.NumberFormat(i18n.language), [i18n.language]);
  const map = timingMapFor(project);
  const items = useMemo(() => buildKaraokeItems(map), [map]);
  const syncTarget = useTimingSyncStore((s) => s.target);
  const syncActive = useTimingSyncStore((s) => s.active);

  // Word syllables: the phonetics service when it knows the line, the
  // synchronous heuristic until then.
  const [syllableVersion, setSyllableVersion] = useState(0);
  useEffect(() => {
    if (!backend) return;
    const service = syllableServiceFor(backend);
    service.request(
      language,
      items.filter((i) => i.kind === 'line').map((i) => i.text),
    );
    return service.subscribe(() => {
      setSyllableVersion((v) => v + 1);
    });
  }, [backend, language, items]);

  const segments = useMemo(() => {
    const service = backend && syllableVersion >= 0 ? syllableServiceFor(backend) : null;
    const wordsOf = (text: string): readonly WordSpan[] =>
      service?.peek(language, text)?.words ?? analyzeLineHeuristic(language, text).words;
    return segmentsForItems(items, wordsOf);
  }, [items, backend, language, syllableVersion]);

  const rootRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const sectionRef = useRef<HTMLSpanElement>(null);
  const barRef = useRef<HTMLSpanElement>(null);
  const passRef = useRef<HTMLSpanElement>(null);
  const progressRef = useRef<HTMLDivElement>(null);
  const progressFillRef = useRef<HTMLDivElement>(null);
  const durationRef = useRef(project.audio.durationSec);
  useEffect(() => {
    durationRef.current = project.audio.durationSec;
  }, [project.audio.durationSec]);
  const countInRef = useRef<HTMLDivElement>(null);
  const dotsRef = useRef<(HTMLSpanElement | null)[]>([]);
  const translateRef = useRef(t);
  useEffect(() => {
    translateRef.current = t;
  });

  const grid = project.grid;
  const sections = project.sections;
  const beatsPerBar = grid?.beatsPerBar ?? 4;

  useEffect(() => {
    const list = listRef.current;
    const viewport = viewportRef.current;
    const root = rootRef.current;
    if (!list || !viewport || !root) return;
    const elements = Array.from(list.querySelectorAll<HTMLElement>('[data-k-item]'));
    let focus = -2;
    let current = -2;
    let wordElements: HTMLElement[] = [];
    let words: TimedWord[] = [];
    let shown: number[] = [];
    let headerKey = '';
    let countIn = -1;
    let lastPercent = -1;

    const place = () => {
      const target = elements[focus];
      if (!target) {
        list.style.transform = '';
        return;
      }
      const anchor = viewport.clientHeight * (variant === 'stage' ? 0.36 : 0.3);
      list.style.transform = `translateY(${String(Math.round(anchor - target.offsetTop))}px)`;
    };

    const setFocus = (next: { current: number; focus: number }) => {
      for (const el of wordElements) el.style.clipPath = HIDDEN_CLIP;
      focus = next.focus;
      current = next.current;
      elements.forEach((el, i) => {
        const distance = i - focus;
        const state =
          i === current
            ? 'current'
            : distance === 0
              ? 'upcoming'
              : distance === -1 && current >= 0
                ? 'past'
                : distance > 0 && distance <= NEXT_LINES
                  ? 'next'
                  : 'hidden';
        if (el.dataset.kState !== state) el.dataset.kState = state;
      });
      const item = items[current];
      const el = elements[current];
      if (item?.kind === 'line' && el) {
        wordElements = Array.from(el.querySelectorAll<HTMLElement>('[data-k-word]'));
        words = wordTimings(item, segments.get(item.key) ?? []);
      } else {
        wordElements = [];
        words = [];
      }
      shown = words.map(() => -1);
      place();
    };

    const updateHeader = (sec: number) => {
      const tr = translateRef.current;
      // Song progress bar straight on the DOM (no React re-render per frame).
      const duration = durationRef.current;
      if (progressFillRef.current && duration > 0) {
        const pct = Math.min(100, Math.max(0, (sec / duration) * 100));
        progressFillRef.current.style.transform = `scaleX(${String(pct / 100)})`;
        const whole = Math.round(pct);
        if (whole !== lastPercent) {
          lastPercent = whole;
          progressRef.current?.setAttribute('aria-valuenow', String(whole));
        }
      }
      if (!grid) return;
      const pos = positionAt(grid, sec);
      const section = pos.preRoll ? null : sectionAtBar(sections, pos.barIndex);
      const key = `${section?.id ?? ''}:${String(pos.barIndex)}:${String(pos.preRoll)}`;
      if (key !== headerKey) {
        headerKey = key;
        if (sectionRef.current) {
          const name = section ? section.name : tr('karaoke.preRoll');
          sectionRef.current.textContent = name;
          // Long names are shortened with an ellipsis; the full name stays reachable (S14e).
          sectionRef.current.title = name;
        }
        if (barRef.current) {
          barRef.current.textContent = section
            ? tr('karaoke.barOf', {
                bar: pos.barIndex - section.startBar + 1,
                total: section.barCount,
              })
            : '';
        }
      }
      const active = pos.preRoll ? -1 : pos.beat - 1;
      dotsRef.current.forEach((dot, i) => {
        if (!dot) return;
        const state = i === active ? 'on' : i === 0 ? 'downbeat' : 'off';
        if (dot.dataset.state !== state) dot.dataset.state = state;
      });
      // Count-in countdown: beats left before the music starts.
      const remaining = audioClock.countInRemaining();
      const maxBeats = useSettingsStore.getState().settings.countInBars * grid.beatsPerBar;
      const beats = countInBeatsLeft(remaining, pos.bpm, maxBeats);
      if (beats !== countIn && countInRef.current) {
        countIn = beats;
        countInRef.current.textContent = beats > 0 ? String(beats) : '';
        countInRef.current.dataset.visible = beats > 0 ? 'true' : 'false';
      }
    };

    const update = (sec: number) => {
      const next = karaokeFocusAt(items, sec);
      if (next.focus !== focus || next.current !== current) setFocus(next);
      words.forEach((word, k) => {
        const progress = Math.round(wordProgress(word, sec) * 200) / 200;
        if (progress === shown[k]) return;
        shown[k] = progress;
        const el = wordElements[k];
        if (el) {
          el.style.clipPath =
            progress >= 1 ? 'none' : `inset(0 ${String((1 - progress) * 100)}% 0 0)`;
        }
      });
      updateHeader(sec);
    };

    // First placement without the scroll transition.
    root.dataset.ready = 'false';
    update(getPlaybackPosition());
    const frame = requestAnimationFrame(() => {
      root.dataset.ready = 'true';
    });
    const unsubscribe = subscribePlaybackPosition((sec) => {
      update(sec);
    });
    const resize = new ResizeObserver(() => {
      place();
    });
    resize.observe(viewport);
    const showPass = (pass: number) => {
      if (passRef.current) {
        passRef.current.textContent =
          pass > 0 ? translateRef.current('karaoke.pass', { pass }) : '';
      }
    };
    showPass(getLoopPass());
    const unsubscribePass = subscribeLoopPass(showPass);
    return () => {
      cancelAnimationFrame(frame);
      unsubscribe();
      unsubscribePass();
      resize.disconnect();
    };
  }, [items, segments, grid, sections, variant, textScale]);

  const style = {
    '--k-scale': String(textScale / 100),
  } as CSSProperties;

  if (!grid) {
    return <KaraokeEmpty variant={variant} text={t('karaoke.noGrid')} />;
  }
  if (items.length === 0) {
    return <KaraokeEmpty variant={variant} text={t('karaoke.noLyrics')} />;
  }

  const targetKey =
    syncActive && syncTarget ? `${syncTarget.sectionId}:${String(syncTarget.line)}` : null;
  const targetText = targetKey ? (items.find((i) => i.key === targetKey)?.text ?? null) : null;

  return (
    <div
      ref={rootRef}
      className={cn('lwh-karaoke flex min-h-0 flex-1 flex-col', className)}
      data-variant={variant}
      style={style}
    >
      <div className="lwh-k-header flex items-center gap-3">
        <span ref={sectionRef} className="lwh-k-section min-w-0 truncate font-semibold" />
        <span ref={barRef} className="tabular font-mono whitespace-nowrap" />
        <span ref={passRef} className="lwh-k-pass whitespace-nowrap" />
        <span aria-hidden className="ml-auto flex items-center gap-1.5">
          {Array.from({ length: beatsPerBar }, (_, beat) => (
            <span
              key={beat}
              ref={(el) => {
                dotsRef.current[beat] = el;
              }}
              className="lwh-k-dot"
              data-state={beat === 0 ? 'downbeat' : 'off'}
            />
          ))}
        </span>
      </div>
      <div
        ref={progressRef}
        className="lwh-k-progress"
        role="progressbar"
        aria-label={t('karaoke.progress')}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={0}
      >
        <div ref={progressFillRef} className="lwh-k-progress-fill" />
      </div>
      {syncActive && (
        <p className="lwh-k-sync" role="status">
          {targetText !== null ? t('timing.syncHint', { line: targetText }) : t('timing.syncDone')}
        </p>
      )}
      <div ref={viewportRef} className="lwh-k-viewport relative min-h-0 flex-1 overflow-hidden">
        <div ref={listRef} className="lwh-k-list">
          {items.map((item) => (
            <div
              key={item.key}
              data-k-item
              data-k-state="hidden"
              data-k-target={item.key === targetKey ? 'true' : undefined}
              data-k-clickable={onSeekToLine ? 'true' : undefined}
              className="lwh-k-item"
            >
              {onSeekToLine ? (
                <button
                  type="button"
                  className="lwh-k-line-button"
                  title={t('karaoke.seekToLine')}
                  onClick={() => {
                    onSeekToLine(item.startSec);
                  }}
                >
                  {item.kind === 'pause' ? (
                    <span className="lwh-k-pause">
                      <span aria-hidden>{t('karaoke.pauseDots')}</span>
                      {t('karaoke.pause', {
                        count: item.bars,
                        value: numberFormat.format(item.bars),
                      })}
                    </span>
                  ) : (
                    <KaraokeLine segments={segments.get(item.key) ?? []} />
                  )}
                </button>
              ) : item.kind === 'pause' ? (
                <p className="lwh-k-pause">
                  <span aria-hidden>{t('karaoke.pauseDots')}</span>
                  {t('karaoke.pause', { count: item.bars, value: numberFormat.format(item.bars) })}
                </p>
              ) : (
                <KaraokeLine segments={segments.get(item.key) ?? []} />
              )}
            </div>
          ))}
        </div>
        <div ref={countInRef} aria-hidden className="lwh-k-countin" data-visible="false" />
      </div>
    </div>
  );
}

function KaraokeLine({ segments }: { segments: readonly WipeSegment[] }) {
  return (
    <p className="lwh-k-line">
      <span className="lwh-k-base">
        {segments.map((segment, k) => (
          <span key={k} className="lwh-k-seg">
            {segment.text}
          </span>
        ))}
      </span>
      <span className="lwh-k-sung" aria-hidden>
        {segments.map((segment, k) => (
          <span key={k} data-k-word className="lwh-k-seg" style={{ clipPath: HIDDEN_CLIP }}>
            {segment.text}
          </span>
        ))}
      </span>
    </p>
  );
}

function KaraokeEmpty({ variant, text }: { variant: KaraokeVariant; text: string }) {
  return (
    <div
      className="lwh-karaoke flex flex-1 flex-col items-center gap-3 px-6 pt-12 text-center"
      data-variant={variant}
    >
      <span aria-hidden className="lwh-k-empty-icon [&_svg]:size-6">
        <Mic />
      </span>
      <p className="lwh-k-empty max-w-72">{text}</p>
    </div>
  );
}
