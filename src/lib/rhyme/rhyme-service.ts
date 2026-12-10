import type { Backend, SectionRhymeAnalysis } from '@/lib/backend/types';
import type { SongLanguage } from '@/lib/project/types';

/**
 * Debounced, cached section rhyme analyses (plan S11): typing pauses 200 ms,
 * then the section is analysed once; results are cached per
 * (language, section text) so switching modes or scrolling back is instant.
 * Typing itself never waits for the analysis.
 */
export class RhymeService {
  private readonly cache = new Map<string, SectionRhymeAnalysis>();
  private readonly pending = new Map<
    string,
    { language: SongLanguage; lines: string[]; resolve: (a: SectionRhymeAnalysis) => void }
  >();
  private readonly listeners = new Set<
    (sectionId: string, analysis: SectionRhymeAnalysis) => void
  >();
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly analyze: (
      language: SongLanguage,
      lines: string[],
    ) => Promise<SectionRhymeAnalysis>,
    private readonly delayMs = 200,
    private readonly maxEntries = 500,
  ) {}

  private static key(language: SongLanguage, text: string): string {
    return `${language}\u0000${text}`;
  }

  /** Cached analysis without starting a new one. */
  peek(language: SongLanguage, text: string): SectionRhymeAnalysis | undefined {
    return this.cache.get(RhymeService.key(language, text));
  }

  /**
   * Analysis of `text` after the debounce pause. Concurrent calls for the
   * same section supersede each other (only the latest text is analysed;
   * superseded callers still resolve with that latest result).
   */
  analyzeSection(
    sectionId: string,
    language: SongLanguage,
    text: string,
  ): Promise<SectionRhymeAnalysis> {
    const key = RhymeService.key(language, text);
    const hit = this.cache.get(key);
    if (hit) {
      // Refresh LRU position.
      this.cache.delete(key);
      this.cache.set(key, hit);
      return Promise.resolve(hit);
    }
    return new Promise((resolve) => {
      const previous = this.pending.get(sectionId);
      if (previous) {
        // The earlier caller follows the newest text (its section moved on).
        this.pending.set(sectionId, {
          language,
          lines: text.split('\n'),
          resolve: (a) => {
            previous.resolve(a);
            resolve(a);
          },
        });
      } else {
        this.pending.set(sectionId, { language, lines: text.split('\n'), resolve });
      }
      this.schedule();
    });
  }

  private schedule(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, this.delayMs);
  }

  /** Runs all queued analyses now (tests). */
  async flush(): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    const batch = [...this.pending.entries()];
    this.pending.clear();
    for (const [sectionId, request] of batch) {
      try {
        const analysis = await this.analyze(request.language, request.lines);
        const key = RhymeService.key(request.language, request.lines.join('\n'));
        this.cache.set(key, analysis);
        while (this.cache.size > this.maxEntries) {
          const oldest = this.cache.keys().next();
          if (oldest.done) break;
          this.cache.delete(oldest.value);
        }
        request.resolve(analysis);
        for (const listener of this.listeners) listener(sectionId, analysis);
      } catch {
        // Rhyme highlighting is a hint: resolve with an empty analysis so
        // callers never hang; the next edit retries.
        const empty: SectionRhymeAnalysis = { spans: [], groups: [], lines: [], vowels: [] };
        request.resolve(empty);
      }
    }
  }

  /** Drops cached results (user dictionary changed, S11). */
  invalidate(language?: SongLanguage): void {
    if (!language) {
      this.cache.clear();
      return;
    }
    const prefix = `${language}\u0000`;
    for (const key of this.cache.keys()) {
      if (key.startsWith(prefix)) this.cache.delete(key);
    }
  }

  /** Called with every fresh analysis (section editors refresh marks). */
  subscribe(listener: (sectionId: string, analysis: SectionRhymeAnalysis) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}

const services = new WeakMap<Backend, RhymeService>();

/** The rhyme service of a backend (one per backend instance). */
export function rhymeServiceFor(backend: Backend): RhymeService {
  let service = services.get(backend);
  if (!service) {
    service = new RhymeService((language, lines) => backend.analyzeRhymes(language, lines));
    services.set(backend, service);
  }
  return service;
}
