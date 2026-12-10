import type { Backend } from '@/lib/backend';
import type { LinePhonetics, SongLanguage } from '@/lib/backend/bindings';

type Analyze = (language: SongLanguage, lines: string[]) => Promise<LinePhonetics[]>;

const EMPTY: LinePhonetics = { syllables: 0, words: [] };

/**
 * Asynchronous syllable counts for the editor gutter (plan S07): requests are
 * batched after a short pause (150 ms debounce), results are cached per
 * (song language, line text) in a bounded LRU, and listeners are notified
 * when new results arrive. Typing never waits for an analysis.
 */
export class SyllableService {
  private readonly cache = new Map<string, LinePhonetics>();
  private readonly pending = new Map<SongLanguage, Set<string>>();
  private readonly listeners = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private failures = 0;
  /** Bumped by `invalidate`; results of older in-flight batches are dropped. */
  private generation = 0;

  constructor(
    private readonly analyze: Analyze,
    private readonly delayMs = 150,
    private readonly maxEntries = 5000,
  ) {}

  private static key(language: SongLanguage, text: string): string {
    return `${language}\u0000${text}`;
  }

  /** Cached analysis of a line (empty lines are known immediately). */
  get(language: SongLanguage, text: string): LinePhonetics | undefined {
    if (text.trim() === '') return EMPTY;
    const key = SyllableService.key(language, text);
    const hit = this.cache.get(key);
    if (hit) {
      // Refresh the LRU position.
      this.cache.delete(key);
      this.cache.set(key, hit);
    }
    return hit;
  }

  /** Cached analysis without refreshing the LRU order (for per-render lookups). */
  peek(language: SongLanguage, text: string): LinePhonetics | undefined {
    if (text.trim() === '') return EMPTY;
    return this.cache.get(SyllableService.key(language, text));
  }

  /** Queues lines that are not cached yet; analysis runs after the debounce. */
  request(language: SongLanguage, texts: Iterable<string>): void {
    let added = false;
    for (const text of texts) {
      if (text.trim() === '') continue;
      const key = SyllableService.key(language, text);
      const hit = this.cache.get(key);
      if (hit) {
        // Lines still on the sheet stay warm in the LRU.
        this.cache.delete(key);
        this.cache.set(key, hit);
        continue;
      }
      let set = this.pending.get(language);
      if (!set) {
        set = new Set();
        this.pending.set(language, set);
      }
      if (!set.has(text)) {
        set.add(text);
        added = true;
      }
    }
    if (added) this.schedule();
  }

  private schedule(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush();
    }, this.delayMs);
  }

  /** Runs all queued requests now (tests, or before reading results). */
  async flush(): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    const batches = [...this.pending.entries()].map(([language, set]) => ({
      language,
      lines: [...set],
    }));
    this.pending.clear();
    let changed = false;
    for (const { language, lines } of batches) {
      if (lines.length === 0) continue;
      const generation = this.generation;
      try {
        const results = await this.analyze(language, lines);
        if (generation !== this.generation) {
          // The user dictionary changed mid-flight: these counts are stale
          // (S13b); ask again with the new pronunciation.
          this.request(language, lines);
          continue;
        }
        lines.forEach((line, i) => {
          const result = results[i];
          if (result) this.store(SyllableService.key(language, line), result);
        });
        changed = true;
        this.failures = 0;
      } catch {
        // Counts are a hint: keep typing working, retry the lines later.
        this.failures += 1;
        if (this.failures <= 3) this.request(language, lines);
      }
    }
    if (changed) for (const listener of this.listeners) listener();
  }

  private store(key: string, value: LinePhonetics): void {
    this.cache.set(key, value);
    while (this.cache.size > this.maxEntries) {
      const oldest = this.cache.keys().next();
      if (oldest.done) break;
      this.cache.delete(oldest.value);
    }
  }

  /**
   * Drops cached (and pending) results – after a user dictionary change the
   * same line text can sound different (S11). Notifies listeners so editors
   * re-request the lines they show.
   */
  invalidate(language?: SongLanguage): void {
    this.generation += 1;
    if (language) {
      const prefix = `${language}\u0000`;
      for (const key of this.cache.keys()) {
        if (key.startsWith(prefix)) this.cache.delete(key);
      }
      this.pending.delete(language);
    } else {
      this.cache.clear();
      this.pending.clear();
    }
    for (const listener of this.listeners) listener();
  }

  /** Called whenever new results are cached. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Number of cached lines (tests). */
  get size(): number {
    return this.cache.size;
  }
}

const services = new WeakMap<Backend, SyllableService>();

/** The syllable service of a backend (one per backend instance). */
export function syllableServiceFor(backend: Backend): SyllableService {
  let service = services.get(backend);
  if (!service) {
    service = new SyllableService((language, lines) => backend.analyzeLines(language, lines));
    services.set(backend, service);
  }
  return service;
}
