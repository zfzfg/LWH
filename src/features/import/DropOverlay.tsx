import { AudioLines } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAudioStore } from '@/store/audioStore';

/**
 * Full-window drop zone overlay shown while files are dragged over the app.
 * `pointer-events-none` avoids child hover flicker and lets Tauri/window
 * drop handlers receive the final drop cleanly.
 */
export function DropOverlay() {
  const { t } = useTranslation();
  const draggingFiles = useAudioStore((s) => s.draggingFiles);

  if (!draggingFiles) return null;

  return (
    <div
      aria-hidden
      data-overlay-layer=""
      className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-scrim p-6"
    >
      <div className="flex flex-col items-center gap-3 rounded-dialog border-2 border-dashed border-ink bg-overlay px-10 py-8 text-center shadow-overlay">
        <span className="text-ink [&_svg]:size-9">
          <AudioLines />
        </span>
        <p className="text-title-3 font-semibold text-fg-1">{t('welcome.dropHint')}</p>
        <p className="text-footnote text-fg-2">{t('welcome.formats')}</p>
      </div>
    </div>
  );
}
