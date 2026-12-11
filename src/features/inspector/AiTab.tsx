import { Check, Copy, CornerDownLeft, RefreshCw, Shuffle, Sparkles, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { Input } from '@/components/ui/Input';
import { ScrollArea } from '@/components/ui/ScrollArea';
import { Select } from '@/components/ui/Select';
import { Skeleton } from '@/components/ui/Skeleton';
import { toast } from '@/components/ui/Toaster';
import { useBackend } from '@/lib/backend';
import type { AiSuggestion, AiTask } from '@/lib/backend/types';
import { describeError, errorForLog } from '@/lib/errors';
import { editorFor, focusedEditor, onEditorsChanged } from '@/features/editor/cm/editor-registry';
import { displayCandidate } from './RhymesTab';
import { buildAiRequest, type AiCursor } from '@/lib/ai/context';
import { insertAiSuggestion, insertModeForTask, type AiInsertMode } from '@/lib/ai/insert';
import { providerHost } from '@/lib/ai/provider-presets';
import { rhymeServiceFor } from '@/lib/rhyme/rhyme-service';
import { syllableServiceFor } from '@/lib/phonetics/syllable-service';
import { useAiStore } from '@/store/aiStore';
import { useEditorUiStore } from '@/store/editorUiStore';
import { useProjectStore } from '@/store/projectStore';
import { useRhymeStore } from '@/store/rhymeStore';
import { updateSettings, useSetting } from '@/store/settingsStore';

/** Resolves the cursor anchor (focused editor → rhyme cursor → selection). */
function resolveCursor(): AiCursor | null {
  const project = useProjectStore.getState().project;
  if (!project) return null;
  const rhyme = useRhymeStore.getState().cursorWord;
  const focused = focusedEditor();
  const sectionId = focused?.sectionId ?? rhyme?.sectionId ?? null;
  const section =
    project.sections.find((s) => s.id === sectionId) ??
    project.sections.find((s) => s.id === useProjectStore.getState().selectedSectionId) ??
    project.sections[0];
  if (!section) return null;
  const lines = section.lyrics.split('\n');
  let lineIndex = 0;
  if (focused?.sectionId === section.id) {
    lineIndex = focused.view.state.doc.lineAt(focused.view.state.selection.main.head).number - 1;
  } else if (rhyme?.sectionId === section.id) {
    lineIndex = Math.min(rhyme.line, Math.max(0, lines.length - 1));
  }
  return {
    section,
    lineIndex,
    lineText: lines[lineIndex] ?? '',
    word: rhyme?.sectionId === section.id ? rhyme.word : null,
  };
}

/** An insert clicked while its editor was not registered yet (lazy chunk). */
interface PendingInsert {
  suggestion: AiSuggestion;
  /** Cursor snapshot from the click; the retry must not re-resolve it. */
  cursor: AiCursor;
  mode: AiInsertMode;
  wordRange: { from: number; to: number } | undefined;
  /** Project at click time; a project switch cancels the pending insert. */
  projectId: string;
}

function SuggestionRow({
  suggestion,
  rhymeTarget,
  onInsert,
  onCopy,
}: {
  suggestion: AiSuggestion;
  rhymeTarget: string | null;
  onInsert: (suggestion: AiSuggestion) => void;
  onCopy: (suggestion: AiSuggestion) => Promise<void>;
}) {
  const { t } = useTranslation();
  // The insert button's aria-label replaces its content for screen readers,
  // so the syllable verdict must ride along in the label (S16 a11y audit);
  // the badge itself keeps the same text plus a hover title.
  const syllableVerdict =
    suggestion.targetSyllables !== null
      ? t(suggestion.matchesSyllables ? 'aiTab.syllableMatch' : 'aiTab.syllableMiss', {
          min: Math.max(1, suggestion.targetSyllables - suggestion.syllableTolerance),
          max: suggestion.targetSyllables + suggestion.syllableTolerance,
        })
      : null;
  const syllableBadge =
    suggestion.targetSyllables !== null ? (
      <span
        aria-label={syllableVerdict ?? undefined}
        className="inline-flex shrink-0 items-center gap-1 rounded-full border border-line-strong px-1.5 text-caption text-fg-2"
        title={syllableVerdict ?? undefined}
      >
        {suggestion.matchesSyllables ? (
          <Check className="size-3 text-success" strokeWidth={1.75} aria-hidden />
        ) : (
          <X className="size-3 text-warning" strokeWidth={1.75} aria-hidden />
        )}
        {t('shell.editor.syllables', { count: suggestion.syllables })} ·{' '}
        {suggestion.syllableTolerance > 0
          ? t('aiTab.syllableRange', {
              target: suggestion.targetSyllables,
              tolerance: suggestion.syllableTolerance,
            })
          : suggestion.targetSyllables}
      </span>
    ) : (
      <span className="inline-flex shrink-0 items-center rounded-full border border-line-strong px-1.5 text-caption text-fg-2">
        {t('shell.editor.syllables', { count: suggestion.syllables })}
      </span>
    );
  // The check may have used the scheme's rhyme partner (S15).
  const rhymeWord = suggestion.rhymeTarget ?? rhymeTarget;
  const rhymeBadge =
    rhymeWord && suggestion.rhymeKind ? (
      <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-line-strong px-1.5 text-caption text-fg-2">
        <Check className="size-3 text-success" strokeWidth={1.75} aria-hidden />
        {t('aiTab.rhymeFit', { word: rhymeWord })} · {t(`rhymeKind.${suggestion.rhymeKind}`)}
      </span>
    ) : null;
  return (
    <li className="flex items-start gap-1">
      <button
        type="button"
        aria-label={`${t('aiTab.insert')}: ${suggestion.text}${syllableVerdict ? ` · ${syllableVerdict}` : ''}`}
        onClick={() => {
          onInsert(suggestion);
        }}
        className="lwh-press flex min-w-0 flex-1 items-start gap-2 rounded-control px-2 py-1.5 text-left hover:bg-fill-hover focus-visible:outline-2 focus-visible:outline-ink"
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate font-lyrics text-body text-fg-1">{suggestion.text}</span>
          <span className="mt-0.5 flex flex-wrap items-center gap-1">
            <span className="inline-flex items-center gap-1 text-caption text-fg-3">
              <Sparkles className="size-3" strokeWidth={1.75} aria-hidden />
              {t('aiTab.generatedLabel')}
            </span>
            {syllableBadge}
            {rhymeBadge}
          </span>
        </span>
        <CornerDownLeft
          className="mt-0.5 size-4 shrink-0 text-fg-3"
          strokeWidth={1.75}
          aria-hidden
        />
      </button>
      <IconButton
        size="sm"
        label={t('aiTab.copySuggestion', { text: suggestion.text })}
        icon={<Copy aria-hidden />}
        className="shrink-0 text-fg-3 hover:text-fg-1 focus-visible:outline-2 focus-visible:outline-ink"
        onClick={() => {
          void onCopy(suggestion);
        }}
      />
    </li>
  );
}

/**
 * Inspector tab „KI“ (plan S12): BYOK writing suggestions with streaming,
 * local syllable/rhyme badges and undoable insertion into the editor.
 * Nothing is sent without an explicit click (or ⌘J); Esc cancels a run.
 */
export function AiTab() {
  const { t } = useTranslation();
  const backend = useBackend();
  const project = useProjectStore((s) => s.project);
  const cursorWord = useRhymeStore((s) => s.cursorWord);
  const aiEnabled = useSetting('aiEnabled');
  const providers = useSetting('aiProviders');
  const defaultProviderId = useSetting('aiDefaultProviderId');
  const flowTarget = useEditorUiStore((s) => s.flowTarget);
  const status = useAiStore((s) => s.status);
  const suggestions = useAiStore((s) => s.suggestions);
  const error = useAiStore((s) => s.error);
  const cancelled = useAiStore((s) => s.cancelled);
  const lastRequest = useAiStore((s) => s.lastRequest);
  const nextLineRequestAt = useAiStore((s) => s.nextLineRequestAt);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [customPrompt, setCustomPrompt] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [inserted, setInserted] = useState(false);
  const [pending, setPending] = useState<PendingInsert | null>(null);
  // The registry handler reads the ref: it fires synchronously inside
  // registerEditor, where a state closure could still see the stale value.
  const pendingRef = useRef<PendingInsert | null>(null);
  const translateRef = useRef(t);
  const updatePending = useCallback((next: PendingInsert | null) => {
    pendingRef.current = next;
    setPending(next);
  }, []);

  const provider =
    providers.find((p) => p.id === selectedId) ??
    providers.find((p) => p.id === defaultProviderId) ??
    providers[0] ??
    null;

  const running = status === 'running';
  // resolveCursor reads the editor/stores directly; `cursorWord`/`project`
  // subscriptions above drive the re-renders that refresh it.
  const cursor = resolveCursor();
  const lineNumber = (cursor?.lineIndex ?? 0) + 1;
  // A pending insert from another project is already cancelled (the
  // registry handler clears it); hide its waiting notice right away.
  const activePending = pending && pending.projectId === project?.id ? pending : null;

  const openSettings = () => {
    void updateSettings({ settingsPane: 'ai' }).then(() => backend.openSettingsWindow());
  };

  const startRun = async (task: AiTask, options?: { vary?: boolean }) => {
    setNotice(null);
    setInserted(false);
    updatePending(null);
    if (!project || !provider) return;
    const cursorNow = resolveCursor();
    if (!cursorNow) {
      setNotice(t('aiTab.needCursor'));
      return;
    }
    const language = project.meta.songLanguage;
    let rhymeCandidates: string[] = [];
    if (task === 'rhymesInContext') {
      const word = cursorNow.word;
      if (!word) {
        setNotice(t('aiTab.needWord'));
        return;
      }
      try {
        const found = await backend.rhymesFind(language, word, {
          kinds: ['perfect', 'slant', 'assonance'],
          limit: 24,
        });
        rhymeCandidates = found.map(displayCandidate);
      } catch {
        rhymeCandidates = [];
      }
    }
    let rhymeScheme: string | null = null;
    try {
      const analysis = await rhymeServiceFor(backend).analyzeSection(
        cursorNow.section.id,
        language,
        cursorNow.section.lyrics,
      );
      rhymeScheme = analysis.lines.map((line) => line.schema ?? '·').join(' ');
    } catch {
      rhymeScheme = null;
    }
    let previousLineSyllables: number | null = null;
    if (!project.grid) {
      const lines = cursorNow.section.lyrics.split('\n');
      const previous = [...lines.slice(0, cursorNow.lineIndex)]
        .reverse()
        .find((line) => line.trim() !== '');
      if (previous) {
        previousLineSyllables =
          syllableServiceFor(backend).peek(language, previous)?.syllables ?? null;
      }
    }
    const request = buildAiRequest({
      project,
      cursor: cursorNow,
      task,
      providerId: provider.id,
      flowTarget,
      previousLineSyllables,
      rhymeScheme,
      rhymeCandidates,
      customPrompt: task === 'custom' ? customPrompt.trim() : undefined,
      temperature: options?.vary ? Math.min(2, provider.temperature + 0.3) : undefined,
    });
    void useAiStore.getState().run(backend, request);
  };

  const rerun = (vary: boolean) => {
    const last = useAiStore.getState().lastRequest;
    if (!last || !provider) return;
    setInserted(false);
    updatePending(null);
    const temperature = vary
      ? Math.min(2, (last.temperature ?? provider.temperature) + 0.3)
      : last.temperature;
    void useAiStore
      .getState()
      .run(backend, { ...last, ...(temperature !== undefined ? { temperature } : {}) });
  };

  // ⌘J (registered in Workspace): run “next line” for the current cursor –
  // also right after ⌘J opened this tab (it mounts after the request; a
  // mount-time nonce snapshot used to swallow it, S13b).
  useEffect(() => {
    if (nextLineRequestAt === null || !aiEnabled || !provider) return;
    if (!useAiStore.getState().consumeNextLineRequest()) return;
    // Defer out of the effect: the run begins by updating tab state.
    queueMicrotask(() => {
      void startRun('nextLine');
    });
    // startRun reads fresh state; provider/aiEnabled guard the config.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nextLineRequestAt, aiEnabled, provider?.id]);

  // Esc cancels a running request (plan S12).
  useEffect(() => {
    if (!running) return;
    const onKeyDown = (event: KeyboardEvent) => {
      // An Esc that already closed a popover/dialog or left the editor is
      // not also a cancel (S13b): only an unclaimed Esc stops the request.
      if (event.defaultPrevented || event.isComposing) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        void useAiStore.getState().cancel(backend);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [running, backend]);

  // Keep the registry handler's failure notice in the current language
  // without resubscribing (its cleanup drops a pending insert).
  useEffect(() => {
    translateRef.current = t;
  }, [t]);

  // Apply a pending insert exactly once when its section editor registers.
  useEffect(() => {
    const unsubscribe = onEditorsChanged(() => {
      const current = pendingRef.current;
      if (!current) return;
      if (current.projectId !== useProjectStore.getState().project?.id) {
        // Project switched while waiting: cancel silently.
        updatePending(null);
        return;
      }
      const view = editorFor(current.cursor.section.id);
      if (!view) return;
      // Clear before dispatching: registry listeners fire synchronously
      // inside registerEditor, so a re-entrant fire must not insert twice.
      updatePending(null);
      // Stored snapshot only – do not re-resolve the cursor at retry time.
      if (insertAiSuggestion(view, current.mode, current.suggestion.text, current.wordRange)) {
        setInserted(true);
        setNotice(null);
      } else {
        setNotice(translateRef.current('aiTab.insertFailed'));
      }
    });
    return () => {
      pendingRef.current = null;
      unsubscribe();
    };
  }, [updatePending]);

  const insertSuggestion = (suggestion: AiSuggestion) => {
    setNotice(null);
    setInserted(false);
    // A new click replaces any pending insert.
    updatePending(null);
    const task = useAiStore.getState().lastRequest?.task ?? 'nextLine';
    const cursorNow = resolveCursor();
    if (!cursorNow) {
      setNotice(t('aiTab.needCursor'));
      return;
    }
    const mode = insertModeForTask(task);
    const rhyme = useRhymeStore.getState().cursorWord;
    let range: { from: number; to: number } | undefined;
    if (mode === 'replaceWord' && rhyme?.sectionId === cursorNow.section.id) {
      range = { from: rhyme.from, to: rhyme.to };
    }
    const view = focusedEditor()?.view ?? editorFor(cursorNow.section.id);
    if (!view) {
      // Lazy editors may not be registered yet; keep the click pending
      // until the section editor registers instead of losing it.
      updatePending({
        suggestion,
        cursor: cursorNow,
        mode,
        wordRange: range,
        projectId: useProjectStore.getState().project?.id ?? '',
      });
      return;
    }
    if (insertAiSuggestion(view, mode, suggestion.text, range)) {
      setInserted(true);
    } else {
      setNotice(t('aiTab.insertFailed'));
    }
  };

  const copySuggestion = async (suggestion: AiSuggestion) => {
    try {
      await globalThis.navigator.clipboard.writeText(suggestion.text);
      toast.success(t('aiTab.copied'));
    } catch (error) {
      backend.log('error', `clipboard copy failed: ${errorForLog(error)}`);
      toast.error(t('aiTab.copyFailed'));
    }
  };

  if (!project) {
    return <p className="px-4 pt-6 text-footnote text-fg-2">{t('aiTab.needProject')}</p>;
  }
  if (!aiEnabled || providers.length === 0 || !provider) {
    return (
      <div className="flex flex-col items-center gap-3 px-6 pt-12 text-center">
        <span aria-hidden className="text-fg-3 [&_svg]:size-6">
          <Sparkles />
        </span>
        <p className="max-w-60 text-footnote text-fg-2">
          {t(aiEnabled ? 'aiTab.setupHint' : 'aiTab.offHint')}
        </p>
        <Button size="sm" onClick={openSettings}>
          {t('aiTab.setup')}
        </Button>
      </div>
    );
  }

  // Disabled actions say why (tooltip + description, plan §3.8 / S14e).
  const actions: { task: AiTask; label: string; disabledReason?: string }[] = [
    { task: 'nextLine', label: t('aiTab.nextLine') },
    {
      task: 'completeLine',
      label: t('aiTab.completeLine'),
      disabledReason: cursor?.lineText.trim() ? undefined : t('aiTab.needCursor'),
    },
    {
      task: 'rewriteLine',
      label: t('aiTab.rewriteLine'),
      disabledReason: cursor?.lineText.trim() ? undefined : t('aiTab.needCursor'),
    },
    {
      task: 'rhymesInContext',
      label: t('aiTab.rhymesInContext'),
      disabledReason: cursorWord ? undefined : t('aiTab.needWord'),
    },
  ];

  return (
    // Never shorter than controls + a few suggestions; the tab panel scrolls below that.
    <div className="flex h-full min-h-[440px] flex-col">
      <div className="flex flex-col gap-2 p-2">
        <Select
          label={t('aiTab.provider')}
          value={provider.id}
          onValueChange={setSelectedId}
          options={providers.map((p) => ({ value: p.id, label: p.name || p.id }))}
          className="w-full"
        />
        <p className="text-footnote text-fg-2">
          {t('aiTab.model')}:{' '}
          <span className="font-mono text-caption">{provider.model || t('aiTab.noModel')}</span>
        </p>
        <p className="text-caption text-fg-3">
          {t('aiTab.privacy', {
            provider: provider.name || provider.id,
            host: providerHost(provider),
          })}
        </p>
        <div
          className="grid grid-cols-2 gap-1"
          role="group"
          aria-label={t('shell.inspector.tabs.ai')}
        >
          {actions.map((action) => (
            <Button
              key={action.task}
              size="sm"
              disabled={running || action.disabledReason !== undefined}
              title={running ? undefined : action.disabledReason}
              onClick={() => void startRun(action.task)}
            >
              {action.label}
            </Button>
          ))}
        </div>
        <form
          className="flex items-center gap-1"
          onSubmit={(event) => {
            event.preventDefault();
            if (customPrompt.trim() !== '') void startRun('custom');
          }}
        >
          <Input
            value={customPrompt}
            // Short placeholder that fits the inspector; the example is the tooltip (S14e).
            placeholder={t('aiTab.customPlaceholder')}
            title={t('aiTab.customExample')}
            aria-label={t('aiTab.customLabel')}
            onChange={(event) => {
              setCustomPrompt(event.target.value);
            }}
          />
          <Button type="submit" size="sm" disabled={running || customPrompt.trim() === ''}>
            {t('aiTab.run')}
          </Button>
        </form>
      </div>

      <ScrollArea className="min-h-0 flex-1" viewportClassName="lwh-scroll-gutter">
        <div className="flex flex-col gap-2 px-2 pb-3" aria-live="polite">
          {running && (
            <div className="flex flex-col gap-2 pt-1">
              <p className="text-footnote text-fg-2">
                {t('aiTab.running', { count: lastRequest?.count ?? 5, line: lineNumber })}
              </p>
              <Skeleton className="h-8 w-full" />
              <Skeleton className="h-8 w-4/5" />
              <Skeleton className="h-8 w-3/5" />
              <div>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => void useAiStore.getState().cancel(backend)}
                >
                  {t('aiTab.cancel')}
                </Button>
              </div>
            </div>
          )}

          {status === 'error' && (
            <div className="flex flex-col items-start gap-2 pt-1" role="alert">
              <p className="text-footnote text-danger">
                {t('aiTab.failed')} {describeError(error)}
              </p>
              <Button
                size="sm"
                onClick={() => {
                  rerun(false);
                }}
              >
                {t('aiTab.retry')}
              </Button>
            </div>
          )}

          {cancelled && status === 'idle' && (
            <p className="pt-1 text-footnote text-fg-2">{t('aiTab.cancelled')}</p>
          )}
          {notice && <p className="pt-1 text-footnote text-warning">{notice}</p>}
          {activePending && (
            <p className="pt-1 text-footnote text-fg-2">{t('aiTab.insertWaiting')}</p>
          )}
          {inserted && <p className="text-footnote text-success">{t('aiTab.inserted')}</p>}

          {status === 'done' && suggestions.length === 0 && (
            <p className="pt-1 text-footnote text-fg-2">{t('aiTab.noSuggestions')}</p>
          )}

          {suggestions.length > 0 && (
            <ul className="flex flex-col">
              {suggestions.map((suggestion, index) => (
                <SuggestionRow
                  key={`${index}-${suggestion.text}`}
                  suggestion={suggestion}
                  rhymeTarget={lastRequest?.rhymeTarget ?? null}
                  onInsert={insertSuggestion}
                  onCopy={copySuggestion}
                />
              ))}
            </ul>
          )}

          {(status === 'done' || status === 'error') && lastRequest && (
            <div className="flex gap-1 pt-1">
              <Button
                size="sm"
                variant="ghost"
                disabled={running}
                onClick={() => {
                  rerun(false);
                }}
              >
                <RefreshCw className="size-3.5" strokeWidth={1.75} aria-hidden />{' '}
                {t('aiTab.regenerate')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={running}
                onClick={() => {
                  rerun(true);
                }}
              >
                <Shuffle className="size-3.5" strokeWidth={1.75} aria-hidden /> {t('aiTab.vary')}
              </Button>
            </div>
          )}

          {status === 'idle' &&
            suggestions.length === 0 &&
            !cancelled &&
            !notice &&
            !activePending && (
              <p className="pt-2 text-footnote text-fg-2">{t('aiTab.emptyHint')}</p>
            )}
        </div>
      </ScrollArea>
    </div>
  );
}
