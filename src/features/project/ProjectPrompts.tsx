import { AlertTriangle, FileSearch } from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from '@/components/ui/AlertDialog';
import { Button } from '@/components/ui/Button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/Dialog';
import { useBackend, type Backend } from '@/lib/backend';
import { usePlatform } from '@/lib/platform';
import {
  locateMissingAudio,
  resolveAudioHashMismatch,
  saveProject,
  useProjectLifecycleStore,
  type ProjectPrompt,
} from '@/store/project-actions';
import { useProjectStore } from '@/store/projectStore';

type SetPrompt = (prompt: ProjectPrompt | null) => void;

/**
 * In-flight guard for one mounted prompt: the ref flips synchronously so a
 * queued key-repeat or double-click that arrives before the re-render still
 * no-ops, while `busy` mirrors it into the buttons' `disabled` state.
 */
function useBusyGuard() {
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const begin = (): boolean => {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(true);
    return true;
  };
  const end = (): void => {
    busyRef.current = false;
    setBusy(false);
  };
  return { busy, busyRef, begin, end };
}

/**
 * Data-loss & recovery prompts for project lifecycle (plan S09, §3.2):
 * - Unsaved changes confirmation (Save / Don't Save / Cancel)
 * - Missing audio file locator
 * - Audio file hash mismatch choice (Keep grid / Re-analyze)
 *
 * Each prompt owns a busy guard covering all of its buttons: rapid double
 * activation (double-click, held Enter) and clicking a second action while
 * one is in flight must run the underlying action exactly once.
 */
export function ProjectPrompts() {
  const backend = useBackend();
  const prompt = useProjectLifecycleStore((s) => s.prompt);
  const setPrompt = useProjectLifecycleStore((s) => s.setPrompt);

  if (!prompt) return null;

  if (prompt.kind === 'unsaved') {
    return <UnsavedPrompt backend={backend} prompt={prompt} setPrompt={setPrompt} />;
  }
  if (prompt.kind === 'missingAudio') {
    return <MissingAudioPrompt backend={backend} prompt={prompt} setPrompt={setPrompt} />;
  }
  return <HashMismatchPrompt backend={backend} prompt={prompt} setPrompt={setPrompt} />;
}

function UnsavedPrompt({
  backend,
  prompt,
  setPrompt,
}: {
  backend: Backend;
  prompt: Extract<ProjectPrompt, { kind: 'unsaved' }>;
  setPrompt: SetPrompt;
}) {
  const { t } = useTranslation();
  const platform = usePlatform();
  const { busy, busyRef, begin, end } = useBusyGuard();
  // Platform file wording (§3.10): Windows/Linux „Speichern“, macOS „Sichern“.
  const suffix = platform === 'macos' ? '_mac' : '';
  const close = () => {
    if (!busyRef.current) setPrompt(null);
  };
  const handleDiscard = async () => {
    if (!begin()) return;
    try {
      const after = prompt.after;
      const current = useProjectStore.getState().project;
      if (current) {
        await backend.discardRecovery(current.id).catch(() => undefined);
      }
      useProjectStore.getState().setDirty(false);
      setPrompt(null);
      await after();
    } finally {
      end();
    }
  };
  const handleSave = async () => {
    if (!begin()) return;
    try {
      const saved = await saveProject(backend);
      if (!saved) return;
      const after = prompt.after;
      setPrompt(null);
      await after();
    } finally {
      end();
    }
  };

  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <AlertDialogContent>
        <AlertDialogTitle>
          {t(`project.unsaved.title${suffix}`, { name: prompt.title })}
        </AlertDialogTitle>
        <AlertDialogDescription>{t(`project.unsaved.description${suffix}`)}</AlertDialogDescription>
        <AlertDialogFooter className="flex-wrap">
          <AlertDialogCancel disabled={busy} onClick={close}>
            {t('project.unsaved.cancel')}
          </AlertDialogCancel>
          <Button
            variant="destructive"
            disabled={busy}
            onClick={() => {
              void handleDiscard();
            }}
          >
            {t(`project.unsaved.dontSave${suffix}`)}
          </Button>
          <AlertDialogAction
            disabled={busy}
            onClick={(event) => {
              event.preventDefault();
              void handleSave();
            }}
          >
            {t(`project.unsaved.save${suffix}`)}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function MissingAudioPrompt({
  backend,
  prompt,
  setPrompt,
}: {
  backend: Backend;
  prompt: Extract<ProjectPrompt, { kind: 'missingAudio' }>;
  setPrompt: SetPrompt;
}) {
  const { t } = useTranslation();
  const { busy, busyRef, begin, end } = useBusyGuard();
  const fileName = prompt.openResult.project.audio.fileName;
  // The prompt intentionally stays open during the picker + hash check, so
  // Cancel (and every close path) must stay inert while locating runs:
  // `locateMissingAudio` acts on the prompt it captured, and cancelling
  // mid-flight would either load the audio anyway or resurrect the prompt
  // as a hash-mismatch dialog after the user already cancelled.
  const cancel = () => {
    if (!busyRef.current) setPrompt(null);
  };
  const handleLocate = async () => {
    if (!begin()) return;
    try {
      await locateMissingAudio(backend);
    } finally {
      end();
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) cancel();
      }}
    >
      <DialogContent width={460} closeLabel={t('shortcuts.close')}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileSearch className="size-4 shrink-0 text-warning" strokeWidth={1.75} aria-hidden />
            <span>{t('project.missingAudio.title', { file: fileName })}</span>
          </DialogTitle>
          <DialogDescription>
            {t('project.missingAudio.description', { file: fileName })}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="ghost" disabled={busy} onClick={cancel}>
            {t('project.missingAudio.cancel')}
          </Button>
          <Button
            variant="primary"
            disabled={busy}
            onClick={() => {
              void handleLocate();
            }}
          >
            {t('project.missingAudio.locate')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function HashMismatchPrompt({
  backend,
  prompt,
  setPrompt,
}: {
  backend: Backend;
  prompt: Extract<ProjectPrompt, { kind: 'hashMismatch' }>;
  setPrompt: SetPrompt;
}) {
  const { t } = useTranslation();
  const { busy, busyRef, begin, end } = useBusyGuard();
  const fileName = prompt.openResult.project.audio.fileName;
  const cancel = () => {
    if (!busyRef.current) setPrompt(null);
  };
  const handleResolve = async (mode: 'keepGrid' | 'reanalyze') => {
    if (!begin()) return;
    try {
      await resolveAudioHashMismatch(backend, mode);
    } finally {
      end();
    }
  };

  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open) cancel();
      }}
    >
      <AlertDialogContent>
        <AlertDialogTitle className="flex items-center gap-2">
          <AlertTriangle className="size-4 shrink-0 text-warning" strokeWidth={1.75} aria-hidden />
          <span>{t('project.hashMismatch.title')}</span>
        </AlertDialogTitle>
        <AlertDialogDescription>
          {t('project.hashMismatch.description', { file: fileName })}
        </AlertDialogDescription>
        <AlertDialogFooter className="flex-wrap">
          <AlertDialogCancel disabled={busy} onClick={cancel}>
            {t('project.hashMismatch.cancel')}
          </AlertDialogCancel>
          <Button
            disabled={busy}
            onClick={() => {
              void handleResolve('reanalyze');
            }}
          >
            {t('project.hashMismatch.reanalyze')}
          </Button>
          <AlertDialogAction
            disabled={busy}
            onClick={(event) => {
              event.preventDefault();
              void handleResolve('keepGrid');
            }}
          >
            {t('project.hashMismatch.keepGrid')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
