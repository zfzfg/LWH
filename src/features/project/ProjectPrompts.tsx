import { AlertTriangle, FileSearch } from 'lucide-react';
import { useState } from 'react';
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
import { useBackend } from '@/lib/backend';
import { usePlatform } from '@/lib/platform';
import {
  locateMissingAudio,
  resolveAudioHashMismatch,
  saveProject,
  useProjectLifecycleStore,
} from '@/store/project-actions';
import { useProjectStore } from '@/store/projectStore';

/**
 * Data-loss & recovery prompts for project lifecycle (plan S09, §3.2):
 * - Unsaved changes confirmation (Save / Don't Save / Cancel)
 * - Missing audio file locator
 * - Audio file hash mismatch choice (Keep grid / Re-analyze)
 */
export function ProjectPrompts() {
  const { t } = useTranslation();
  const backend = useBackend();
  const prompt = useProjectLifecycleStore((s) => s.prompt);
  const setPrompt = useProjectLifecycleStore((s) => s.setPrompt);
  const platform = usePlatform();
  const [saving, setSaving] = useState(false);

  if (!prompt) return null;

  if (prompt.kind === 'unsaved') {
    // Platform file wording (§3.10): Windows/Linux „Speichern“, macOS „Sichern“.
    const suffix = platform === 'macos' ? '_mac' : '';
    const close = () => {
      if (!saving) setPrompt(null);
    };
    const handleDiscard = async () => {
      const after = prompt.after;
      const current = useProjectStore.getState().project;
      if (current) {
        await backend.discardRecovery(current.id).catch(() => undefined);
      }
      useProjectStore.getState().setDirty(false);
      setPrompt(null);
      await after();
    };
    const handleSave = async () => {
      if (saving) return;
      setSaving(true);
      try {
        const saved = await saveProject(backend);
        if (!saved) return;
        const after = prompt.after;
        setPrompt(null);
        await after();
      } finally {
        setSaving(false);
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
          <AlertDialogDescription>
            {t(`project.unsaved.description${suffix}`)}
          </AlertDialogDescription>
          <AlertDialogFooter className="flex-wrap">
            <AlertDialogCancel onClick={close}>{t('project.unsaved.cancel')}</AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={saving}
              onClick={() => {
                void handleDiscard();
              }}
            >
              {t(`project.unsaved.dontSave${suffix}`)}
            </Button>
            <AlertDialogAction
              disabled={saving}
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

  if (prompt.kind === 'missingAudio') {
    const fileName = prompt.openResult.project.audio.fileName;
    return (
      <Dialog
        open
        onOpenChange={(open) => {
          if (!open) setPrompt(null);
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
            <Button
              variant="ghost"
              onClick={() => {
                setPrompt(null);
              }}
            >
              {t('project.missingAudio.cancel')}
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                void locateMissingAudio(backend);
              }}
            >
              {t('project.missingAudio.locate')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }

  const fileName = prompt.openResult.project.audio.fileName;
  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open) setPrompt(null);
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
          <AlertDialogCancel
            onClick={() => {
              setPrompt(null);
            }}
          >
            {t('project.hashMismatch.cancel')}
          </AlertDialogCancel>
          <Button
            onClick={() => {
              void resolveAudioHashMismatch(backend, 'reanalyze');
            }}
          >
            {t('project.hashMismatch.reanalyze')}
          </Button>
          <AlertDialogAction
            onClick={(event) => {
              event.preventDefault();
              void resolveAudioHashMismatch(backend, 'keepGrid');
            }}
          >
            {t('project.hashMismatch.keepGrid')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
