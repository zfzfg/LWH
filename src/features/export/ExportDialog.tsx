import { Check, Copy, FileDown, Info } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/Dialog';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { toast } from '@/components/ui/Toaster';
import { useBackend, type ExportTextFormat } from '@/lib/backend';
import { describeError, errorForLog } from '@/lib/errors';
import type { Project } from '@/lib/project/types';
import { keyLabel } from '@/lib/structure/key-label';
import { useAudioStore } from '@/store/audioStore';
import { defaultProjectSavePath } from '@/store/project-actions';
import { useProjectStore } from '@/store/projectStore';
import type { PdfPageSize } from './pdf-export';

function defaultPdfPageSize(uiLanguage: string): PdfPageSize {
  if (uiLanguage.toLowerCase().startsWith('de')) return 'a4';
  const navLang = typeof globalThis.navigator !== 'undefined' ? globalThis.navigator.language : '';
  return navLang.toUpperCase() === 'EN-US' ? 'letter' : 'a4';
}

export type ExportFormat = ExportTextFormat | 'pdf';

interface ExportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  project: Project;
}

function CheckboxOption({
  id,
  label,
  checked,
  disabled = false,
  onChange,
}: {
  id: string;
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label
      htmlFor={id}
      className={
        'inline-flex items-center gap-2 text-body select-none ' +
        (disabled ? 'cursor-not-allowed text-fg-3' : 'cursor-pointer text-fg-1')
      }
    >
      <input
        id={id}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => {
          onChange(event.target.checked);
        }}
        className="size-4 border border-line-strong accent-ink"
      />
      <span>{label}</span>
    </label>
  );
}

/**
 * Export dialog with live preview for TXT, Markdown, LRC and PDF (plan S09, D22).
 */
export function ExportDialog({ open, onOpenChange, project }: ExportDialogProps) {
  const { t, i18n } = useTranslation();
  const backend = useBackend();
  const filePath = useProjectStore((s) => s.filePath);
  const structureKey = useAudioStore((s) => s.structureResult?.key ?? project.ui?.key ?? null);
  const formattedKey = structureKey
    ? keyLabel(structureKey, i18n.language, t('key.major'), t('key.minor'))
    : null;

  const [format, setFormat] = useState<ExportFormat>('txt');
  const [includeMetadata, setIncludeMetadata] = useState(true);
  const [includeEmptySections, setIncludeEmptySections] = useState(true);
  const [includeSyllableCounts, setIncludeSyllableCounts] = useState(false);
  const [includeBarCounts, setIncludeBarCounts] = useState(true);
  const [includeRests, setIncludeRests] = useState(false);
  const [enhancedLrc, setEnhancedLrc] = useState(false);
  const [pageSize, setPageSize] = useState<PdfPageSize>(() => defaultPdfPageSize(i18n.language));
  const [includeBarNumbers, setIncludeBarNumbers] = useState(true);

  const [preview, setPreview] = useState('');
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  const lrcBlocked = format === 'lrc' && project.grid === null;

  useEffect(() => {
    if (!open || format === 'pdf' || lrcBlocked) return;
    let active = true;
    void backend
      .renderExportText(project, {
        format,
        includeMetadata,
        includeEmptySections,
        includeSyllableCounts,
        includeBarCounts,
        includeRests,
        enhancedLrc,
        keyLabel: formattedKey,
        barsUnitOne: t('units.bars', { count: 1 }).replace(/^1\s+/, ''),
        barsUnitOther: t('units.bars', { count: 2 }).replace(/^2\s+/, ''),
      })
      .then((text) => {
        if (active) setPreview(text);
      })
      .catch((error: unknown) => {
        if (active) {
          backend.log('error', `render export failed: ${errorForLog(error)}`);
          setPreview('');
        }
      });
    return () => {
      active = false;
    };
  }, [
    open,
    format,
    lrcBlocked,
    backend,
    project,
    includeMetadata,
    includeEmptySections,
    includeSyllableCounts,
    includeBarCounts,
    includeRests,
    enhancedLrc,
    formattedKey,
    t,
  ]);

  const handleCopy = async () => {
    if (!preview || lrcBlocked || format === 'pdf') return;
    try {
      await globalThis.navigator.clipboard.writeText(preview);
      setCopied(true);
      toast.success(t('export.copied'));
      setTimeout(() => {
        setCopied(false);
      }, 1500);
    } catch (error) {
      backend.log('error', `clipboard copy failed: ${errorForLog(error)}`);
      toast.error(t('export.copyFailed'));
    }
  };

  const handleExport = async () => {
    if (lrcBlocked || busy) return;
    setBusy(true);
    try {
      const ext = format === 'markdown' ? 'md' : format;
      const baseDefault = defaultProjectSavePath(project, filePath, 'lwh').replace(
        /\.lwh$/i,
        `.${ext}`,
      );
      const filterName =
        format === 'txt'
          ? t('export.filters.txt')
          : format === 'markdown'
            ? t('export.filters.markdown')
            : format === 'lrc'
              ? t('export.filters.lrc')
              : t('export.filters.pdf');
      const dest = await backend.pickExportFile(filterName, ext, baseDefault);
      if (!dest) return;

      if (format === 'pdf') {
        const { generateLyricsPdf } = await import('./pdf-export');
        const bytes = await generateLyricsPdf(project, {
          pageSize,
          includeMetadata,
          includeBarNumbers,
          locale: i18n.language,
          keyLabel: formattedKey,
          barsUnitOne: t('units.bars', { count: 1 }).replace(/^1\s+/, ''),
          barsUnitOther: t('units.bars', { count: 2 }).replace(/^2\s+/, ''),
        });
        await backend.writeExportBinary(dest, bytes);
      } else {
        await backend.writeExportText(dest, preview);
      }
      toast.success(t('export.exported'));
      onOpenChange(false);
    } catch (error) {
      backend.log('error', `export failed: ${errorForLog(error)}`);
      toast.error(describeError(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent width={620} closeLabel={t('shortcuts.close')}>
        <DialogHeader>
          <DialogTitle>{t('export.title')}</DialogTitle>
          <DialogDescription>{t('export.subtitle')}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3">
          <SegmentedControl<ExportFormat>
            label={t('export.formatLabel')}
            value={format}
            onValueChange={(next) => {
              setFormat(next);
              setCopied(false);
            }}
            options={[
              { value: 'txt', label: t('export.formats.txt') },
              { value: 'markdown', label: t('export.formats.markdown') },
              { value: 'lrc', label: t('export.formats.lrc') },
              { value: 'pdf', label: t('export.formats.pdf') },
            ]}
            className="self-start"
          />

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-control border border-line bg-sidebar px-3 py-2">
            {(format === 'txt' || format === 'markdown') && (
              <>
                <CheckboxOption
                  id="export-meta"
                  label={t('export.options.includeMetadata')}
                  checked={includeMetadata}
                  onChange={setIncludeMetadata}
                />
                {format === 'markdown' && (
                  <CheckboxOption
                    id="export-bars"
                    label={t('export.options.includeBarCounts')}
                    checked={includeBarCounts}
                    onChange={setIncludeBarCounts}
                  />
                )}
                <CheckboxOption
                  id="export-empty"
                  label={t('export.options.includeEmptySections')}
                  checked={includeEmptySections}
                  onChange={setIncludeEmptySections}
                />
                <CheckboxOption
                  id="export-syllables"
                  label={t('export.options.includeSyllableCounts')}
                  checked={includeSyllableCounts}
                  onChange={setIncludeSyllableCounts}
                />
              </>
            )}

            {format === 'lrc' && (
              <>
                <CheckboxOption
                  id="export-rests"
                  label={t('export.options.includeRests')}
                  checked={includeRests}
                  disabled={lrcBlocked}
                  onChange={setIncludeRests}
                />
                <CheckboxOption
                  id="export-enhanced"
                  label={t('export.options.enhancedLrc')}
                  checked={enhancedLrc}
                  disabled={lrcBlocked}
                  onChange={setEnhancedLrc}
                />
              </>
            )}

            {format === 'pdf' && (
              <>
                <SegmentedControl<PdfPageSize>
                  label={t('export.options.pageSize')}
                  value={pageSize}
                  onValueChange={setPageSize}
                  options={[
                    { value: 'a4', label: t('export.options.a4') },
                    { value: 'letter', label: t('export.options.letter') },
                  ]}
                />
                <CheckboxOption
                  id="export-pdf-meta"
                  label={t('export.options.includeMetadata')}
                  checked={includeMetadata}
                  onChange={setIncludeMetadata}
                />
                <CheckboxOption
                  id="export-pdf-bars"
                  label={t('export.options.includeBarNumbers')}
                  checked={includeBarNumbers}
                  onChange={setIncludeBarNumbers}
                />
              </>
            )}
          </div>

          {lrcBlocked ? (
            <div className="flex items-start gap-2 rounded-control border border-line bg-surface p-3 text-body text-fg-2">
              <Info
                className="mt-0.5 size-4 shrink-0 text-warning"
                strokeWidth={1.75}
                aria-hidden
              />
              <span>{t('export.lrcNeedsGrid')}</span>
            </div>
          ) : format === 'pdf' ? (
            <div className="flex flex-col gap-2 rounded-control border border-line bg-surface p-4 text-body">
              <div className="flex items-baseline justify-between gap-2 border-b border-line pb-2">
                <span className="text-headline font-semibold text-fg-1">{project.meta.title}</span>
                <span className="font-mono text-caption text-fg-3">
                  {pageSize === 'a4' ? t('export.options.a4') : t('export.options.letter')}
                </span>
              </div>
              <p className="text-footnote text-fg-2">{t('export.pdfPreviewHint')}</p>
              <p className="font-mono text-caption text-fg-3">
                {project.sections.map((s) => `${s.name} (${String(s.barCount)})`).join(' · ')}
              </p>
            </div>
          ) : (
            <pre
              aria-label={t('export.previewLabel')}
              className="max-h-64 min-h-40 overflow-auto rounded-control border border-line bg-surface p-3 font-mono text-footnote leading-relaxed whitespace-pre-wrap text-fg-1"
            >
              {preview}
            </pre>
          )}
        </div>

        <DialogFooter>
          <Button
            variant="ghost"
            onClick={() => {
              onOpenChange(false);
            }}
          >
            {t('export.cancel')}
          </Button>
          {format !== 'pdf' && (
            <Button
              disabled={lrcBlocked || !preview}
              onClick={() => {
                void handleCopy();
              }}
            >
              {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
              <span>{copied ? t('export.copiedShort') : t('export.copy')}</span>
            </Button>
          )}
          <Button
            variant="primary"
            disabled={lrcBlocked || busy}
            onClick={() => {
              void handleExport();
            }}
          >
            <FileDown aria-hidden />
            <span>{t('export.exportAction')}</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
