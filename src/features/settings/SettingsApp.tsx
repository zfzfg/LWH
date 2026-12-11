import {
  AudioLines,
  Check,
  Download,
  PenLine,
  Plus,
  RefreshCw,
  Settings2,
  Sparkles,
  Star,
  Trash2,
} from 'lucide-react';
import { Tabs as TabsPrimitive } from 'radix-ui';
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Combobox } from '@/components/ui/Combobox';
import { Input } from '@/components/ui/Input';
import { NumberField } from '@/components/ui/NumberField';
import { Progress } from '@/components/ui/Progress';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Select } from '@/components/ui/Select';
import { Slider } from '@/components/ui/Slider';
import { Switch } from '@/components/ui/Switch';
import { detectUiLanguage } from '@/i18n';
import {
  SETTINGS_LIMITS,
  useBackend,
  type AiProviderConfig,
  type AiProviderKind,
  type AppInfo,
  type AudioDeviceInfo,
  type InputDeviceInfo,
  type MlModelVariant,
  type MlStatus,
  type SettingsPane,
  type UiLanguageSetting,
} from '@/lib/backend';
import {
  AI_PROVIDER_KINDS,
  AI_PROVIDER_PRESETS,
  AI_PROVIDER_TEMPLATES,
  newAiProviderFromTemplate,
  providerTemperatureSupported,
} from '@/lib/ai/provider-presets';
import { describeError } from '@/lib/errors';
import { usePlatform } from '@/lib/platform';
import { cn } from '@/lib/utils/cn';
import { updateSettings, useSetting, useSettingsStore } from '@/store/settingsStore';
import { SectionTypesEditor } from './SectionTypesEditor';
import { UpdatesPane } from './UpdatesPane';

const PANES: { id: SettingsPane; icon: ReactNode }[] = [
  { id: 'general', icon: <Settings2 /> },
  { id: 'editor', icon: <PenLine /> },
  { id: 'audio', icon: <AudioLines /> },
  { id: 'ai', icon: <Sparkles /> },
  { id: 'updates', icon: <RefreshCw /> },
];

/** Label column + control, macOS settings style (label right-aligned). */
function Row({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor?: string;
  children: ReactNode;
}) {
  return (
    <div className="grid grid-cols-[minmax(0,11rem)_minmax(0,1fr)] items-start gap-x-4">
      {htmlFor ? (
        <label htmlFor={htmlFor} className="pt-1 text-right text-fg-1">
          {label}
        </label>
      ) : (
        <span className="pt-1 text-right text-fg-1">{label}</span>
      )}
      <div className="flex min-w-0 flex-col items-start gap-1.5">{children}</div>
    </div>
  );
}

function useSave() {
  const [error, setError] = useState<string | null>(null);
  const save = (patch: Parameters<typeof updateSettings>[0]) => {
    setError(null);
    updateSettings(patch).catch((err: unknown) => {
      setError(describeError(err));
    });
  };
  return { save, error };
}

function SaveError({ message }: { message: string | null }) {
  const { t } = useTranslation();
  if (!message) return null;
  return (
    <p role="alert" className="text-footnote text-danger">
      {t('settings.saveFailed')} {message}
    </p>
  );
}

function GeneralPane() {
  const { t } = useTranslation();
  const backend = useBackend();
  const language = useSetting('uiLanguage');
  const scale = useSetting('uiScale');
  const tipsEnabled = useSetting('tipsEnabled');
  const videoExportDir = useSetting('videoExportDir');
  // Value while the thumb moves; the zoom is applied on release only.
  const [dragScale, setDragScale] = useState<number | null>(null);
  const liveScale = dragScale ?? scale;
  const [info, setInfo] = useState<AppInfo | null>(null);
  const { save, error } = useSave();

  useEffect(() => {
    void backend.appInfo().then(setInfo);
  }, [backend]);

  const systemName =
    detectUiLanguage(globalThis.navigator.languages) === 'de'
      ? t('settings.general.languageDe')
      : t('settings.general.languageEn');

  return (
    <div className="flex flex-col gap-5">
      <Row label={t('settings.general.language')} htmlFor="settings-language">
        <Select<UiLanguageSetting>
          id="settings-language"
          value={language}
          onValueChange={(uiLanguage) => {
            save({ uiLanguage });
          }}
          options={[
            {
              value: 'system',
              label: t('settings.general.languageSystem', { language: systemName }),
            },
            { value: 'de', label: t('settings.general.languageDe') },
            { value: 'en', label: t('settings.general.languageEn') },
          ]}
        />
      </Row>

      <Row label={t('settings.general.uiScale')}>
        <div className="flex w-full max-w-72 items-center gap-3">
          <Slider
            label={t('settings.general.uiScale')}
            aria-describedby="settings-ui-scale-hint"
            valueText={t('units.percent', { value: liveScale })}
            min={SETTINGS_LIMITS.uiScale[0]}
            max={SETTINGS_LIMITS.uiScale[1]}
            step={10}
            value={[liveScale]}
            onValueChange={([value]) => {
              if (value !== undefined) setDragScale(value);
            }}
            onValueCommit={([value]) => {
              setDragScale(null);
              if (value !== undefined) save({ uiScale: value });
            }}
          />
          <span className="tabular w-12 shrink-0 text-right font-mono text-footnote text-fg-2">
            {t('units.percent', { value: liveScale })}
          </span>
        </div>
        <p id="settings-ui-scale-hint" className="max-w-80 text-footnote text-fg-2">
          {t('settings.general.uiScaleHint')}
        </p>
      </Row>

      <Row label={t('settings.general.folders')}>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void backend.openFolder('data')}>
            {t('settings.general.openData')}
          </Button>
          <Button onClick={() => void backend.openFolder('logs')}>
            {t('settings.general.openLogs')}
          </Button>
        </div>
      </Row>

      <Row label={t('settings.general.videoFolder')}>
        <p id="settings-video-folder-hint" className="max-w-80 text-footnote text-fg-2">
          {t('settings.general.videoFolderHint')}
        </p>
        {videoExportDir ? (
          <p className="lwh-selectable max-w-80 font-mono text-caption break-all">
            {videoExportDir}
          </p>
        ) : (
          <p className="max-w-80 text-footnote text-fg-2">
            {t('settings.general.videoFolderDefault')}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            aria-describedby="settings-video-folder-hint"
            onClick={() => {
              void backend.pickDirectory(t('settings.general.videoFolder')).then((picked) => {
                if (picked) save({ videoExportDir: picked });
              });
            }}
          >
            {t('settings.general.chooseVideoFolder')}
          </Button>
          {videoExportDir && (
            <Button
              variant="secondary"
              aria-describedby="settings-video-folder-hint"
              onClick={() => {
                save({ videoExportDir: null });
              }}
            >
              {t('settings.general.clearVideoFolder')}
            </Button>
          )}
        </div>
      </Row>

      <Row label={t('settings.general.storage')}>
        <p className="max-w-80 text-footnote text-fg-2">
          {info?.portable ? t('settings.general.portable') : t('settings.general.installed')}
        </p>
        {info && (
          <p className="lwh-selectable max-w-80 font-mono text-caption break-all text-fg-3">
            {info.paths.config}
          </p>
        )}
      </Row>

      <Row label={t('settings.general.tips')} htmlFor="settings-tips-enabled">
        <div className="flex flex-col gap-1.5 pt-1">
          <Switch
            id="settings-tips-enabled"
            checked={tipsEnabled}
            aria-describedby="settings-tips-hint"
            onCheckedChange={(checked) => {
              save({ tipsEnabled: checked });
            }}
          />
          <p id="settings-tips-hint" className="max-w-80 text-footnote text-fg-2">
            {t('settings.general.tipsHint')}
          </p>
          <div className="flex flex-col items-start gap-1 pt-1">
            <Button
              size="sm"
              variant="secondary"
              aria-describedby="settings-tips-reset-hint"
              onClick={() => {
                save({ tipsEnabled: true, dismissedTips: [] });
              }}
            >
              {t('settings.general.tipsReset')}
            </Button>
            <p id="settings-tips-reset-hint" className="max-w-80 text-footnote text-fg-2">
              {t('settings.general.tipsResetHint')}
            </p>
          </div>
        </div>
      </Row>
      <SaveError message={error} />
    </div>
  );
}

function EditorPane() {
  const { t } = useTranslation();
  const size = useSetting('editorFontSize');
  const countAdlibs = useSetting('countAdlibs');
  const flowWarn = useSetting('flowWarnPerSecond');
  const sectionTypes = useSetting('sectionTypes');
  const [dragSize, setDragSize] = useState<number | null>(null);
  const live = dragSize ?? size;
  const { save, error } = useSave();

  return (
    <div className="flex flex-col gap-5">
      <Row label={t('settings.editor.fontSize')}>
        <div className="flex w-full max-w-72 items-center gap-3">
          <Slider
            label={t('settings.editor.fontSize')}
            valueText={t('units.px', { value: live })}
            min={SETTINGS_LIMITS.editorFontSize[0]}
            max={SETTINGS_LIMITS.editorFontSize[1]}
            step={1}
            value={[live]}
            onValueChange={([value]) => {
              if (value !== undefined) setDragSize(value);
            }}
            onValueCommit={([value]) => {
              setDragSize(null);
              if (value !== undefined) save({ editorFontSize: value });
            }}
          />
          <span className="tabular w-12 shrink-0 text-right font-mono text-footnote text-fg-2">
            {t('units.px', { value: live })}
          </span>
        </div>
        <p
          // Wraps instead of cutting the sample off at large sizes / in English (S14e).
          className="max-w-80 font-lyrics text-fg-1"
          style={{ fontSize: live, lineHeight: 'var(--lwh-leading-lyrics)' }}
        >
          {t('settings.editor.preview')}
        </p>
      </Row>
      <Row label={t('settings.editor.countAdlibs')} htmlFor="settings-count-adlibs">
        <div className="flex flex-col gap-1 pt-1">
          <Switch
            id="settings-count-adlibs"
            checked={countAdlibs}
            aria-describedby="settings-count-adlibs-hint"
            onCheckedChange={(checked) => {
              save({ countAdlibs: checked });
            }}
          />
          <p id="settings-count-adlibs-hint" className="max-w-80 text-footnote text-fg-2">
            {t('settings.editor.countAdlibsHint')}
          </p>
        </div>
      </Row>
      <Row label={t('settings.editor.flowWarnPerSecond')}>
        <div className="flex flex-col gap-1 pt-1">
          <NumberField
            value={flowWarn}
            onChange={(value) => {
              if (Number.isFinite(value)) save({ flowWarnPerSecond: Math.round(value) });
            }}
            label={t('settings.editor.flowWarnPerSecond')}
            aria-describedby="settings-flow-warn-per-second-hint"
            min={SETTINGS_LIMITS.flowWarnPerSecond[0]}
            max={SETTINGS_LIMITS.flowWarnPerSecond[1]}
            step={1}
          />
          <p id="settings-flow-warn-per-second-hint" className="max-w-80 text-footnote text-fg-2">
            {t('settings.editor.flowWarnPerSecondHint')}
          </p>
        </div>
      </Row>
      <section
        aria-labelledby="settings-section-types-title"
        className="flex flex-col gap-2 border-t border-line pt-5"
      >
        <h2 id="settings-section-types-title" className="text-headline text-fg-1">
          {t('settings.sections.title')}
        </h2>
        <p id="settings-sections-hint" className="max-w-[40rem] text-footnote text-fg-2">
          {t('settings.sections.hint')}
        </p>
        <SectionTypesEditor
          aria-describedby="settings-sections-hint"
          value={sectionTypes}
          onChange={(next) => {
            save({ sectionTypes: next });
          }}
        />
      </section>
      <SaveError message={error} />
    </div>
  );
}

const DEFAULT_AUDIO_DEVICE_VALUE = '__default__';

function AudioPane() {
  const { t } = useTranslation();
  const backend = useBackend();
  const selectedDevice = useSetting('audioOutputDevice');
  const selectedInputDevice = useSetting('audioInputDevice');
  const recordingOffsetMs = useSetting('recordingOffsetMs');
  const storedVolume = useSetting('audioVolume');
  const countInBars = useSetting('countInBars');
  const [dragVolume, setDragVolume] = useState<number | null>(null);
  const liveVolume = dragVolume ?? storedVolume;
  const [devices, setDevices] = useState<AudioDeviceInfo[]>([]);
  const [inputDevices, setInputDevices] = useState<InputDeviceInfo[]>([]);
  // False until the first list arrives: an empty list must not read as "no
  // device" (or make the stored device "unavailable") while still loading.
  const [outputLoaded, setOutputLoaded] = useState(false);
  const [inputLoaded, setInputLoaded] = useState(false);
  const [deviceError, setDeviceError] = useState<string | null>(null);
  const { save, error } = useSave();

  useEffect(() => {
    let active = true;
    const refresh = () => {
      void backend
        .getAudioDevices()
        .then((list) => {
          if (active) setDevices(list);
        })
        .catch(() => {
          if (active) setDevices([]);
        })
        .finally(() => {
          if (active) setOutputLoaded(true);
        });
    };
    refresh();
    void backend
      .getRecordingDevices()
      .then((list) => {
        if (active) setInputDevices(list);
      })
      .catch(() => {
        if (active) setInputDevices([]);
      })
      .finally(() => {
        if (active) setInputLoaded(true);
      });
    let unlisten: (() => void) | undefined;
    void backend
      .onAudioDeviceChanged(() => {
        refresh();
      })
      .then((fn) => {
        if (active) unlisten = fn;
        else fn();
      });
    return () => {
      active = false;
      unlisten?.();
    };
  }, [backend]);

  const defaultDev = devices.find((d) => d.isDefault);
  const defaultLabel = defaultDev
    ? t('settings.audio.deviceSystem', { device: defaultDev.name })
    : t('settings.audio.deviceSystemUnknown');
  const selectValue = selectedDevice ?? DEFAULT_AUDIO_DEVICE_VALUE;
  const options = [
    { value: DEFAULT_AUDIO_DEVICE_VALUE, label: defaultLabel },
    ...devices.map((d) => ({ value: d.id, label: d.name })),
  ];
  if (outputLoaded && selectedDevice && !devices.some((d) => d.id === selectedDevice)) {
    options.push({
      value: selectedDevice,
      label: t('settings.audio.deviceUnavailable', { device: selectedDevice }),
    });
  }

  const defaultInputDev = inputDevices.find((d) => d.isDefault);
  const defaultInputLabel = defaultInputDev
    ? t('settings.audio.deviceSystem', { device: defaultInputDev.name })
    : t('settings.audio.deviceSystemUnknown');
  const inputOptions = [
    { value: DEFAULT_AUDIO_DEVICE_VALUE, label: defaultInputLabel },
    ...inputDevices.map((d) => ({ value: d.id, label: d.name })),
  ];
  if (
    inputLoaded &&
    selectedInputDevice &&
    !inputDevices.some((d) => d.id === selectedInputDevice)
  ) {
    inputOptions.push({
      value: selectedInputDevice,
      label: t('settings.audio.deviceUnavailable', { device: selectedInputDevice }),
    });
  }

  return (
    <div className="flex flex-col gap-5">
      <Row label={t('settings.audio.outputDevice')} htmlFor="settings-audio-device">
        <Select<string>
          id="settings-audio-device"
          aria-describedby="settings-audio-device-hint"
          value={selectValue}
          onValueChange={(next) => {
            setDeviceError(null);
            const target = next === DEFAULT_AUDIO_DEVICE_VALUE ? null : next;
            void backend
              .setAudioDevice(target)
              .then(() => backend.getAudioDevices())
              .then((list) => {
                setDevices(list);
              })
              .catch((err: unknown) => {
                setDeviceError(describeError(err));
              });
          }}
          options={options}
          className="max-w-80 min-w-56"
        />
        <p id="settings-audio-device-hint" className="max-w-80 text-footnote text-fg-2">
          {outputLoaded && devices.length === 0
            ? t('settings.audio.noDevices')
            : t('settings.audio.deviceHint')}
        </p>
      </Row>

      <Row label={t('settings.audio.inputDevice')} htmlFor="settings-audio-input-device">
        <Select<string>
          id="settings-audio-input-device"
          aria-describedby="settings-audio-input-device-hint"
          value={selectedInputDevice ?? DEFAULT_AUDIO_DEVICE_VALUE}
          onValueChange={(next) => {
            setDeviceError(null);
            const target = next === DEFAULT_AUDIO_DEVICE_VALUE ? null : next;
            void backend
              .setRecordingDevice(target)
              .then(() => backend.getRecordingDevices())
              .then((list) => {
                setInputDevices(list);
              })
              .catch((err: unknown) => {
                setDeviceError(describeError(err));
              });
          }}
          options={inputOptions}
          className="max-w-80 min-w-56"
        />
        <p id="settings-audio-input-device-hint" className="max-w-80 text-footnote text-fg-2">
          {inputLoaded && inputDevices.length === 0
            ? t('settings.audio.noInputDevices')
            : t('settings.audio.inputDeviceHint')}
        </p>
      </Row>

      <Row label={t('settings.audio.recordingOffset')}>
        <div className="flex flex-col gap-1 pt-1">
          <NumberField
            value={recordingOffsetMs}
            onChange={(value) => {
              if (Number.isFinite(value)) save({ recordingOffsetMs: Math.round(value) });
            }}
            label={t('settings.audio.recordingOffset')}
            aria-describedby="settings-recording-offset-hint"
            min={SETTINGS_LIMITS.recordingOffsetMs[0]}
            max={SETTINGS_LIMITS.recordingOffsetMs[1]}
            step={1}
            unit="ms"
          />
          <p id="settings-recording-offset-hint" className="max-w-80 text-footnote text-fg-2">
            {t('settings.audio.recordingOffsetHint')}
          </p>
        </div>
      </Row>

      <Row label={t('settings.audio.volume')}>
        <div className="flex w-full max-w-72 items-center gap-3">
          <Slider
            label={t('settings.audio.volume')}
            aria-describedby="settings-audio-volume-hint"
            valueText={t('units.percent', { value: liveVolume })}
            min={SETTINGS_LIMITS.audioVolume[0]}
            max={SETTINGS_LIMITS.audioVolume[1]}
            step={1}
            value={[liveVolume]}
            onValueChange={([value]) => {
              if (value !== undefined) {
                setDragVolume(value);
                void backend.playbackSetVolume(value / 100);
              }
            }}
            onValueCommit={([value]) => {
              setDragVolume(null);
              if (value !== undefined) save({ audioVolume: value });
            }}
          />
          <span className="tabular w-12 shrink-0 text-right font-mono text-footnote text-fg-2">
            {t('units.percent', { value: liveVolume })}
          </span>
        </div>
        <p id="settings-audio-volume-hint" className="max-w-80 text-footnote text-fg-2">
          {t('settings.audio.volumeHint')}
        </p>
      </Row>

      <Row label={t('settings.audio.countIn')}>
        <SegmentedControl
          label={t('settings.audio.countIn')}
          aria-describedby="settings-audio-count-in-hint"
          value={String(countInBars) as '1' | '2'}
          onValueChange={(value) => {
            save({ countInBars: Number(value) });
          }}
          options={[
            { value: '1', label: t('units.bars', { count: 1 }) },
            { value: '2', label: t('units.bars', { count: 2 }) },
          ]}
        />
        <p id="settings-audio-count-in-hint" className="max-w-80 text-footnote text-fg-2">
          {t('settings.audio.countInHint')}
        </p>
      </Row>

      <SaveError message={deviceError ?? error} />

      <PreciseAnalysisSection />
    </div>
  );
}

type MlFeedback = { kind: 'error'; text: string } | null;

/** Precise (ML) analysis: switch, model choice, downloads (plan S14, D55). */
function PreciseAnalysisSection() {
  const { t, i18n } = useTranslation();
  const backend = useBackend();
  const enabled = useSetting('mlAnalysisEnabled');
  const variant = useSetting('mlModelVariant');
  const { save, error } = useSave();
  const [status, setStatus] = useState<MlStatus | null>(null);
  const [progress, setProgress] = useState<Partial<Record<MlModelVariant, number>>>({});
  const [feedback, setFeedback] = useState<Partial<Record<MlModelVariant, MlFeedback>>>({});
  // Focus restoration for the model cards: the action button (Download /
  // Cancel / Remove) is replaced whenever the card state flips, and the
  // focused button unmounting drops keyboard focus to the body. Remember the
  // card whose action button last had focus; when its state flips and focus
  // was actually lost, move it to the replacement action button of the same
  // card (or to the model name when there is no available action button).
  const cardRefs = useRef<Partial<Record<MlModelVariant, HTMLLIElement | null>>>({});
  const modelNameRefs = useRef<Partial<Record<MlModelVariant, HTMLSpanElement | null>>>({});
  const focusedVariantRef = useRef<MlModelVariant | null>(null);
  const previousBranchRef = useRef<Partial<Record<MlModelVariant, string>>>({});

  useEffect(() => {
    let active = true;
    void backend
      .mlStatus()
      .then((next) => {
        if (active) setStatus(next);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [backend]);

  useEffect(() => {
    if (!status) return;
    let restoreVariant: MlModelVariant | null = null;
    for (const model of status.models) {
      const branch =
        model.downloading || progress[model.variant] !== undefined
          ? 'downloading'
          : model.installed
            ? 'installed'
            : 'idle';
      const previous = previousBranchRef.current[model.variant];
      previousBranchRef.current[model.variant] = branch;
      if (
        previous !== undefined &&
        previous !== branch &&
        focusedVariantRef.current === model.variant
      ) {
        restoreVariant = model.variant;
      }
    }
    if (restoreVariant === null) return;
    focusedVariantRef.current = null;
    // Only move focus when it was actually lost with the unmounted button –
    // never steal it from wherever the user went in the meantime.
    const activeElement = document.activeElement;
    if (activeElement !== null && activeElement !== document.body && activeElement.isConnected) {
      return;
    }
    const button = cardRefs.current[restoreVariant]?.querySelector('button');
    if (button instanceof HTMLButtonElement && !button.disabled) {
      focusedVariantRef.current = restoreVariant;
      button.focus();
    } else {
      modelNameRefs.current[restoreVariant]?.focus();
    }
  }, [progress, status]);

  const megabytes = (bytes: number) =>
    t('units.megabytes', {
      value: new Intl.NumberFormat(i18n.language, {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      }).format(bytes / 1_000_000),
    });
  const supported = status?.supported ?? false;
  const selected = status?.models.find((m) => m.variant === variant);
  const hintKey = !enabled
    ? 'settings.audio.ml.enabledHintOff'
    : selected?.installed
      ? 'settings.audio.ml.enabledHintReady'
      : 'settings.audio.ml.enabledHintMissing';

  const install = (target: MlModelVariant, total: number) => {
    setFeedback((current) => ({ ...current, [target]: null }));
    setProgress((current) => ({ ...current, [target]: 0 }));
    setStatus((current) =>
      current
        ? {
            ...current,
            models: current.models.map((m) =>
              m.variant === target ? { ...m, downloading: true } : m,
            ),
          }
        : current,
    );
    backend
      .mlInstallModel(target, (p) => {
        setProgress((current) => ({
          ...current,
          [target]: p.totalBytes > 0 ? (p.receivedBytes / p.totalBytes) * total : 0,
        }));
      })
      .then(setStatus)
      .catch((err: unknown) => {
        const code = (err as { code?: unknown } | null)?.code;
        if (code !== 'cancelled') {
          setFeedback((current) => ({
            ...current,
            [target]: {
              kind: 'error',
              text: `${t('settings.audio.ml.failed')} ${describeError(err)}`,
            },
          }));
        }
        void backend.mlStatus().then(setStatus);
      })
      .finally(() => {
        setProgress((current) => ({ ...current, [target]: undefined }));
      });
  };

  return (
    <section
      aria-labelledby="settings-ml-heading"
      className="flex flex-col gap-4 border-t border-line pt-5"
    >
      <div className="flex flex-col gap-1.5">
        <h2 id="settings-ml-heading" className="text-headline text-fg-1">
          {t('settings.audio.ml.heading')}
        </h2>
        <p className="max-w-xl text-footnote text-fg-2">{t('settings.audio.ml.intro')}</p>
      </div>

      {status && !supported && (
        <p
          id="settings-ml-unsupported"
          className="max-w-xl rounded-panel bg-fill-subtle p-3 text-footnote text-fg-2"
        >
          {t('settings.audio.ml.unsupported')}
        </p>
      )}

      <Row label={t('settings.audio.ml.enabled')} htmlFor="settings-ml-enabled">
        <div className="flex flex-col gap-1 pt-1">
          <Switch
            id="settings-ml-enabled"
            checked={enabled && supported}
            disabled={!supported}
            aria-describedby={supported ? 'settings-ml-enabled-hint' : 'settings-ml-unsupported'}
            onCheckedChange={(checked) => {
              save({ mlAnalysisEnabled: checked });
            }}
          />
          {supported && (
            <p id="settings-ml-enabled-hint" className="max-w-80 text-footnote text-fg-2">
              {t(hintKey)}
            </p>
          )}
        </div>
      </Row>

      <Row label={t('settings.audio.ml.variant')}>
        <SegmentedControl<MlModelVariant>
          label={t('settings.audio.ml.variant')}
          value={variant}
          disabled={!supported}
          onValueChange={(next) => {
            save({ mlModelVariant: next });
          }}
          options={[
            { value: 'small0', label: t('settings.audio.ml.variantSmall0') },
            { value: 'final0', label: t('settings.audio.ml.variantFinal0') },
          ]}
        />
      </Row>

      <Row label={t('settings.audio.ml.models')}>
        <ul className="flex w-full max-w-md flex-col gap-2">
          {(status?.models ?? []).map((model) => {
            const name = t(
              model.variant === 'small0'
                ? 'settings.audio.ml.small0Name'
                : 'settings.audio.ml.final0Name',
            );
            const received = progress[model.variant];
            const downloading = model.downloading || received !== undefined;
            const fb = feedback[model.variant];
            return (
              <li
                key={model.variant}
                ref={(element) => {
                  cardRefs.current[model.variant] = element;
                }}
                className="flex flex-col gap-2 rounded-panel border border-line bg-raised p-3"
              >
                <div className="flex items-baseline justify-between gap-3">
                  <span
                    ref={(element) => {
                      modelNameRefs.current[model.variant] = element;
                    }}
                    tabIndex={-1}
                    className="text-body font-semibold text-fg-1"
                  >
                    {name}
                  </span>
                  <span
                    aria-live="polite"
                    className={cn(
                      'flex shrink-0 items-center gap-1 text-footnote',
                      model.installed ? 'text-success' : 'text-fg-3',
                    )}
                  >
                    {model.installed && (
                      <Check className="size-3.5" strokeWidth={1.75} aria-hidden />
                    )}
                    {model.installed
                      ? t('settings.audio.ml.installed')
                      : t('settings.audio.ml.notInstalled')}
                  </span>
                </div>
                <p className="text-footnote text-fg-2">
                  {t(
                    model.variant === 'small0'
                      ? 'settings.audio.ml.small0Description'
                      : 'settings.audio.ml.final0Description',
                  )}
                </p>
                {downloading ? (
                  <div className="flex items-center gap-3">
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <Progress
                        value={Math.round(((received ?? 0) / model.bytes) * 100)}
                        aria-label={t('settings.audio.ml.downloadLabel', { name })}
                      />
                      <span className="tabular font-mono text-caption text-fg-3">
                        {t('settings.audio.ml.downloading', {
                          received: megabytes(received ?? 0),
                          total: megabytes(model.bytes),
                        })}
                      </span>
                    </div>
                    <Button
                      size="sm"
                      aria-label={t('settings.audio.ml.cancelNamed', { name })}
                      onFocus={() => {
                        focusedVariantRef.current = model.variant;
                      }}
                      onClick={() => {
                        void backend.mlCancelInstall(model.variant);
                      }}
                    >
                      {t('settings.audio.ml.cancel')}
                    </Button>
                  </div>
                ) : (
                  <div className="flex gap-2">
                    {model.installed ? (
                      <Button
                        size="sm"
                        variant="destructive"
                        aria-label={t('settings.audio.ml.removeNamed', { name })}
                        onFocus={() => {
                          focusedVariantRef.current = model.variant;
                        }}
                        onClick={() => {
                          void backend
                            .mlRemoveModel(model.variant)
                            .then(setStatus)
                            .catch((err: unknown) => {
                              setFeedback((current) => ({
                                ...current,
                                [model.variant]: { kind: 'error', text: describeError(err) },
                              }));
                            });
                        }}
                      >
                        <Trash2 className="size-3.5" strokeWidth={1.75} aria-hidden />{' '}
                        {t('settings.audio.ml.remove')}
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        disabled={!supported}
                        onFocus={() => {
                          focusedVariantRef.current = model.variant;
                        }}
                        aria-label={t('settings.audio.ml.installNamed', {
                          name,
                          size: megabytes(model.bytes),
                        })}
                        aria-describedby={supported ? undefined : 'settings-ml-unsupported'}
                        onClick={() => {
                          install(model.variant, model.bytes);
                        }}
                      >
                        <Download className="size-3.5" strokeWidth={1.75} aria-hidden />{' '}
                        {t('settings.audio.ml.install', { size: megabytes(model.bytes) })}
                      </Button>
                    )}
                  </div>
                )}
                {fb && (
                  <p role="alert" className="text-footnote text-danger">
                    {fb.text}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      </Row>

      <div className="flex max-w-xl flex-col gap-1.5 text-footnote text-fg-3">
        <p>{t('settings.audio.ml.license')}</p>
        <p>{t('settings.audio.ml.source')}</p>
        {status && (
          <p className="lwh-selectable break-all">
            {t('settings.audio.ml.location')}: <span className="font-mono">{status.modelsDir}</span>
          </p>
        )}
      </div>
      <SaveError message={error} />
    </section>
  );
}

/** Text input that commits on blur/Enter instead of persisting per keystroke. */
function DraftInput({
  value,
  onCommit,
  ...props
}: {
  value: string;
  onCommit: (value: string) => void;
} & Omit<ComponentProps<'input'>, 'value' | 'onBlur' | 'onChange' | 'onFocus' | 'onKeyDown'>) {
  const [draft, setDraft] = useState(value);
  const [focused, setFocused] = useState(false);
  const [prevValue, setPrevValue] = useState(value);
  if (value !== prevValue) {
    setPrevValue(value);
    if (!focused) setDraft(value);
  }
  return (
    <Input
      {...props}
      value={draft}
      onChange={(event) => {
        setDraft(event.target.value);
      }}
      onFocus={() => {
        setFocused(true);
      }}
      onBlur={() => {
        setFocused(false);
        if (draft !== value) onCommit(draft);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          // Commit in place: blurring here would drop keyboard focus to the
          // document body, so the field keeps focus like the number field.
          event.preventDefault();
          if (draft !== value) onCommit(draft);
        } else if (event.key === 'Escape' && draft !== value) {
          // Esc restores the saved value instead of closing the window.
          event.preventDefault();
          setDraft(value);
        }
      }}
    />
  );
}

interface ProviderFeedback {
  kind: 'ok' | 'warn' | 'error';
  text: string;
}

type TestErrorKey =
  | 'settings.ai.testUnauthorized'
  | 'settings.ai.testQuota'
  | 'settings.ai.testModelUnknown'
  | 'settings.ai.testUnreachable'
  | 'settings.ai.failed';

/** Precise connection-test error text by stable error code (S14d). */
function testErrorText(t: (key: TestErrorKey) => string, err: unknown): string {
  const code = typeof err === 'object' && err !== null && 'code' in err ? String(err.code) : '';
  switch (code) {
    case 'aiUnauthorized':
    case 'aiNoKey':
      return t('settings.ai.testUnauthorized');
    case 'aiRateLimited':
      return t('settings.ai.testQuota');
    case 'aiModelNotFound':
      return t('settings.ai.testModelUnknown');
    case 'aiOffline':
    case 'aiTimeout':
      return t('settings.ai.testUnreachable');
    default:
      return t('settings.ai.failed');
  }
}

function ProviderRow({
  provider,
  isDefault,
  hasKey,
  aiEnabled,
  loadingModels,
  models,
  feedback,
  onUpdate,
  onRemove,
  onMakeDefault,
  onSaveKey,
  onRemoveKey,
  onLoadModels,
  onTest,
}: {
  provider: AiProviderConfig;
  isDefault: boolean;
  hasKey: boolean | undefined;
  aiEnabled: boolean;
  loadingModels: boolean;
  models: readonly string[];
  feedback: ProviderFeedback | undefined;
  onUpdate: (patch: Partial<AiProviderConfig>) => void;
  onRemove: () => void;
  onMakeDefault: () => void;
  onSaveKey: (key: string) => Promise<boolean>;
  onRemoveKey: () => void;
  onLoadModels: () => Promise<void>;
  onTest: () => Promise<void>;
}) {
  const { t, i18n } = useTranslation();
  const [keyDraft, setKeyDraft] = useState('');
  const [dragTemperature, setDragTemperature] = useState<number | null>(null);
  const temperature = dragTemperature ?? provider.temperature;
  const needsKey = AI_PROVIDER_PRESETS[provider.kind].needsKey;
  // Accessible names only: every provider card repeats the same field labels
  // and button names, so qualify them with the provider name (the kind when
  // unnamed) to keep screen-reader form/navigation lists unambiguous.
  // Visible labels stay put.
  const providerName = provider.name.trim() || t(`settings.ai.kinds.${provider.kind}`);
  const fieldLabel = (field: string) => t('settings.ai.fieldNamed', { field, name: providerName });
  const modelHint = AI_PROVIDER_TEMPLATES.find(
    (template) => template.kind === provider.kind && template.baseUrl === provider.baseUrl,
  )?.modelHint;

  // A typed-but-unsaved key must reach the backend before the provider is
  // asked for its models or tested – otherwise the old key (or none) is used.
  const saveKeyDraft = async (loadAfter: boolean): Promise<boolean> => {
    if (keyDraft.trim() === '') return false;
    const saved = await onSaveKey(keyDraft);
    if (saved) {
      setKeyDraft('');
      if (loadAfter) await onLoadModels();
    }
    return saved;
  };
  const handleLoadModels = async () => {
    if (keyDraft.trim() !== '' && !(await saveKeyDraft(false))) return;
    await onLoadModels();
  };
  const handleTest = async () => {
    if (keyDraft.trim() !== '' && !(await saveKeyDraft(false))) return;
    await onTest();
  };

  return (
    <section
      aria-label={provider.name || t('settings.ai.providers')}
      className="flex w-full flex-col gap-3 rounded-panel border border-line bg-surface p-3"
    >
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <DraftInput
            value={provider.name}
            onCommit={(name) => {
              onUpdate({ name });
            }}
            aria-label={fieldLabel(t('settings.ai.name'))}
            placeholder={t('settings.ai.name')}
            className="font-semibold"
          />
        </div>
        {isDefault && (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-ink-wash px-2 text-caption text-ink">
            <Star className="size-3" strokeWidth={1.75} aria-hidden />
            {t('settings.ai.isDefault')}
          </span>
        )}
      </div>

      <div className="grid grid-cols-[7rem_minmax(0,1fr)] items-center gap-x-3 gap-y-2">
        <span className="text-right text-fg-1">{t('settings.ai.kind')}</span>
        <Select<AiProviderKind>
          label={fieldLabel(t('settings.ai.kind'))}
          value={provider.kind}
          onValueChange={(kind) => {
            const oldPreset = AI_PROVIDER_PRESETS[provider.kind].baseUrl;
            onUpdate({
              kind,
              ...(provider.baseUrl === oldPreset || provider.baseUrl === ''
                ? { baseUrl: AI_PROVIDER_PRESETS[kind].baseUrl }
                : {}),
            });
          }}
          options={AI_PROVIDER_KINDS.map((kind) => ({
            value: kind,
            label: t(`settings.ai.kinds.${kind}`),
          }))}
          className="w-full"
        />

        <label htmlFor={`ai-base-${provider.id}`} className="text-right text-fg-1">
          {t('settings.ai.baseUrl')}
        </label>
        <span className="flex min-w-0 flex-col gap-1">
          <DraftInput
            id={`ai-base-${provider.id}`}
            aria-label={fieldLabel(t('settings.ai.baseUrl'))}
            value={provider.baseUrl}
            onCommit={(baseUrl) => {
              onUpdate({ baseUrl });
            }}
            spellCheck={false}
            placeholder={AI_PROVIDER_PRESETS[provider.kind].baseUrl}
            aria-describedby={`ai-base-hint-${provider.id}`}
            className="font-mono text-caption"
          />
          <span id={`ai-base-hint-${provider.id}`} className="text-caption text-fg-3">
            {t('settings.ai.baseUrlHint')}
          </span>
        </span>

        <span className="text-right text-fg-1">{t('settings.ai.model')}</span>
        <span className="flex min-w-0 flex-col gap-1.5">
          <span className="flex items-center gap-1.5">
            <Combobox
              label={fieldLabel(t('settings.ai.model'))}
              value={provider.model}
              onValueChange={(model) => {
                onUpdate({ model });
              }}
              options={models}
              placeholder={modelHint ?? t('settings.ai.modelPlaceholder')}
              className="min-w-0 flex-1"
            />
            <Button
              size="sm"
              className="shrink-0"
              aria-disabled={loadingModels || undefined}
              aria-label={fieldLabel(
                loadingModels ? t('settings.ai.modelsLoading') : t('settings.ai.loadModels'),
              )}
              onClick={() => {
                if (loadingModels) return;
                void handleLoadModels();
              }}
            >
              {loadingModels ? t('settings.ai.modelsLoading') : t('settings.ai.loadModels')}
            </Button>
          </span>
          {models.length > 0 && (
            <>
              <span className="text-caption text-fg-3">
                {t('settings.ai.modelsDetected', { count: models.length })}
              </span>
              <ul
                role="listbox"
                aria-label={t('settings.ai.detectedModels')}
                onKeyDown={(event) => {
                  // One tab stop for the list; arrows move inside it (the
                  // combobox above follows the same pattern). Enter/Space on
                  // the focused option picks it through its click handler.
                  if (
                    event.key !== 'ArrowDown' &&
                    event.key !== 'ArrowUp' &&
                    event.key !== 'Home' &&
                    event.key !== 'End'
                  ) {
                    return;
                  }
                  const options = Array.from(
                    event.currentTarget.querySelectorAll<HTMLElement>('[role="option"]'),
                  );
                  const current = options.indexOf(document.activeElement as HTMLElement);
                  if (current < 0) return;
                  event.preventDefault();
                  const next =
                    event.key === 'ArrowDown'
                      ? Math.min(options.length - 1, current + 1)
                      : event.key === 'ArrowUp'
                        ? Math.max(0, current - 1)
                        : event.key === 'Home'
                          ? 0
                          : options.length - 1;
                  options[next]?.focus();
                }}
                className="lwh-scroll-gutter flex max-h-36 w-full flex-col gap-0.5 overflow-auto rounded-panel border border-line bg-raised p-1"
              >
                {models.map((model, index) => (
                  <li key={model} role="presentation">
                    <button
                      type="button"
                      role="option"
                      aria-selected={model === provider.model}
                      tabIndex={index === Math.max(0, models.indexOf(provider.model)) ? 0 : -1}
                      onFocus={(event) => {
                        // Keep the single tab stop on the focused option.
                        event.currentTarget
                          .closest('[role="listbox"]')
                          ?.querySelectorAll('[role="option"]')
                          .forEach((option) => {
                            option.setAttribute(
                              'tabindex',
                              option === event.currentTarget ? '0' : '-1',
                            );
                          });
                      }}
                      onClick={() => {
                        onUpdate({ model });
                      }}
                      className={cn(
                        'flex w-full items-center gap-2 rounded-control px-2 py-1 text-left',
                        model === provider.model
                          ? 'bg-ink-wash text-ink'
                          : 'text-fg-1 hover:bg-fill-hover',
                      )}
                    >
                      {model === provider.model && (
                        <Check className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
                      )}
                      <span className="truncate font-mono text-caption">{model}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </span>

        <span className="text-right text-fg-1">{t('settings.ai.temperature')}</span>
        {providerTemperatureSupported(provider) ? (
          <span className="flex items-center gap-2">
            <Slider
              label={fieldLabel(t('settings.ai.temperature'))}
              valueText={new Intl.NumberFormat(i18n.language, {
                minimumFractionDigits: 1,
                maximumFractionDigits: 1,
              }).format(temperature)}
              min={0}
              max={2}
              step={0.1}
              value={[temperature]}
              onValueChange={([value]) => {
                if (value !== undefined) setDragTemperature(value);
              }}
              onValueCommit={([value]) => {
                setDragTemperature(null);
                if (value !== undefined) onUpdate({ temperature: value });
              }}
            />
            <span className="tabular w-8 shrink-0 font-mono text-footnote text-fg-2">
              {new Intl.NumberFormat(i18n.language, {
                minimumFractionDigits: 1,
                maximumFractionDigits: 1,
              }).format(temperature)}
            </span>
          </span>
        ) : (
          <span className="text-footnote text-fg-2">{t('settings.ai.temperatureUnsupported')}</span>
        )}

        <label htmlFor={`ai-key-${provider.id}`} className="text-right text-fg-1">
          {t('settings.ai.apiKey')}
        </label>
        <span className="flex flex-col gap-1">
          <span className="flex items-center gap-1">
            <Input
              id={`ai-key-${provider.id}`}
              aria-label={fieldLabel(t('settings.ai.apiKey'))}
              type="password"
              autoComplete="off"
              value={keyDraft}
              placeholder={hasKey ? '••••••••' : t('settings.ai.apiKeyPlaceholder')}
              aria-describedby={`ai-key-hint-${provider.id}`}
              onChange={(event) => {
                setKeyDraft(event.target.value);
              }}
            />
            {keyDraft.trim() !== '' && (
              <Button
                size="sm"
                className="shrink-0"
                aria-label={fieldLabel(t('settings.ai.saveKey'))}
                onClick={() => {
                  // With AI already on, saving the key also refreshes the
                  // detected models right away; with AI off nothing is sent.
                  void saveKeyDraft(aiEnabled);
                }}
              >
                {t('settings.ai.saveKey')}
              </Button>
            )}
          </span>
          <span id={`ai-key-hint-${provider.id}`} className="text-caption text-fg-3">
            {hasKey
              ? t('settings.ai.keySaved')
              : needsKey
                ? t('settings.ai.keyMissing')
                : t('settings.ai.keyOptional')}
          </span>
          {hasKey && (
            <span>
              <Button
                size="sm"
                variant="ghost"
                aria-label={fieldLabel(t('settings.ai.removeKey'))}
                onClick={onRemoveKey}
              >
                {t('settings.ai.removeKey')}
              </Button>
            </span>
          )}
        </span>
      </div>
      {feedback && (
        <p
          role={feedback.kind === 'error' ? 'alert' : 'status'}
          className={cn(
            'flex items-center gap-1.5 text-footnote',
            feedback.kind === 'error'
              ? 'text-danger'
              : feedback.kind === 'warn'
                ? 'text-warning'
                : 'text-success',
          )}
        >
          {feedback.kind === 'ok' && <Check className="size-3.5" strokeWidth={1.75} aria-hidden />}
          {feedback.text}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-1">
        <Button
          size="sm"
          aria-disabled={loadingModels || undefined}
          aria-label={fieldLabel(t('settings.ai.test'))}
          aria-describedby={loadingModels ? `ai-test-hint-${provider.id}` : undefined}
          onClick={() => {
            if (loadingModels) return;
            void handleTest();
          }}
        >
          {t('settings.ai.test')}
        </Button>
        {loadingModels && (
          <span id={`ai-test-hint-${provider.id}`} className="sr-only">
            {t('settings.ai.testWaitHint')}
          </span>
        )}
        {!isDefault && (
          <Button
            size="sm"
            variant="ghost"
            aria-label={fieldLabel(t('settings.ai.makeDefault'))}
            onClick={onMakeDefault}
          >
            {t('settings.ai.makeDefault')}
          </Button>
        )}
        <span className="flex-1" />
        <Button
          size="sm"
          variant="ghost"
          aria-label={fieldLabel(t('settings.ai.removeProvider'))}
          onClick={onRemove}
        >
          <Trash2 className="size-3.5" strokeWidth={1.75} aria-hidden />{' '}
          {t('settings.ai.removeProvider')}
        </Button>
      </div>
    </section>
  );
}

function AiPane() {
  const { t } = useTranslation();
  const backend = useBackend();
  const enabled = useSetting('aiEnabled');
  const providers = useSetting('aiProviders');
  const defaultProviderId = useSetting('aiDefaultProviderId');
  const portableKeys = useSetting('aiPortableKeys');
  const { save, error } = useSave();
  const [hasKeyById, setHasKeyById] = useState<Record<string, boolean>>({});
  const [modelsById, setModelsById] = useState<Record<string, string[]>>({});
  const [loadingModelsById, setLoadingModelsById] = useState<Record<string, boolean>>({});
  const [feedbackById, setFeedbackById] = useState<Record<string, ProviderFeedback>>({});
  const [providerSaveError, setProviderSaveError] = useState<string | null>(null);
  const [templateId, setTemplateId] = useState('openai');
  // Provider edits are persisted asynchronously; loading models or testing
  // must wait for the latest edit (e.g. a just-committed base URL) to land,
  // or the backend would answer for the previous configuration.
  const pendingProviderSave = useRef<Promise<void>>(Promise.resolve());

  const refreshStatuses = () => {
    void backend
      .aiProviderStatuses()
      .then((statuses) => {
        setHasKeyById(Object.fromEntries(statuses.map((status) => [status.id, status.hasKey])));
      })
      .catch(() => undefined);
  };
  useEffect(refreshStatuses, [backend, providers]);

  const saveProviders = (next: AiProviderConfig[]) => {
    save({ aiProviders: next });
  };
  const setFeedback = (id: string, feedback: ProviderFeedback) => {
    setFeedbackById((current) => ({ ...current, [id]: feedback }));
  };

  // Loading models and testing are explicit requests to the provider: they
  // switch the assistant on first (the switch visibly follows), because the
  // backend refuses every AI call while it is off.
  const ensureAiEnabled = async (): Promise<boolean> => {
    if (useSettingsStore.getState().settings.aiEnabled) return true;
    try {
      await updateSettings({ aiEnabled: true });
      return true;
    } catch {
      return false;
    }
  };

  const loadModelsFor = async (providerId: string, enableAi: boolean): Promise<void> => {
    setLoadingModelsById((current) => ({ ...current, [providerId]: true }));
    try {
      await pendingProviderSave.current;
      if (!useSettingsStore.getState().settings.aiEnabled) {
        if (!enableAi || !(await ensureAiEnabled())) return;
      }
      const models = await backend.aiListModels(providerId);
      setModelsById((current) => ({ ...current, [providerId]: models }));
      setFeedback(providerId, {
        kind: 'ok',
        text: t('settings.ai.modelsLoaded', { count: models.length }),
      });
    } catch (err: unknown) {
      setFeedback(providerId, {
        kind: 'error',
        text: testErrorText((key) => t(key), err),
      });
    } finally {
      setLoadingModelsById((current) => ({ ...current, [providerId]: false }));
    }
  };

  const testConnectionFor = async (providerId: string): Promise<void> => {
    try {
      await pendingProviderSave.current;
      if (!(await ensureAiEnabled())) {
        setFeedback(providerId, { kind: 'error', text: t('settings.ai.failed') });
        return;
      }
      const result = await backend.aiTestConnection(providerId);
      if (!result.modelListAvailable) {
        setFeedback(providerId, { kind: 'ok', text: t('settings.ai.testOkNoList') });
      } else if (result.configuredModelListed === false) {
        setFeedback(providerId, { kind: 'warn', text: t('settings.ai.testModelMissing') });
      } else {
        setFeedback(providerId, {
          kind: 'ok',
          text: t('settings.ai.testOk', { count: result.modelCount }),
        });
      }
    } catch (err: unknown) {
      setFeedback(providerId, {
        kind: 'error',
        text: testErrorText((key) => t(key), err),
      });
    }
  };

  const updateProvider = (id: string, patch: Partial<AiProviderConfig>) => {
    const current = useSettingsStore.getState().settings.aiProviders;
    const before = current.find((provider) => provider.id === id);
    const urlChanged =
      before !== undefined && patch.baseUrl !== undefined && patch.baseUrl !== before.baseUrl;
    const kindChanged =
      before !== undefined && patch.kind !== undefined && patch.kind !== before.kind;
    if (urlChanged || kindChanged) {
      // The detected list belonged to the old address/type.
      setModelsById((previous) => (previous[id] ? { ...previous, [id]: [] } : previous));
    }
    setProviderSaveError(null);
    const pending = updateSettings({
      aiProviders: current.map((provider) =>
        provider.id === id ? { ...provider, ...patch } : provider,
      ),
    }).catch((err: unknown) => {
      setProviderSaveError(describeError(err));
    });
    pendingProviderSave.current = pending;
    if (urlChanged) {
      const needsKey = AI_PROVIDER_PRESETS[patch.kind ?? before.kind].needsKey;
      void pending.then(() => {
        if (!useSettingsStore.getState().settings.aiEnabled) return;
        if (needsKey && !hasKeyById[id]) return;
        void loadModelsFor(id, false);
      });
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <Row label={t('settings.ai.enabled')} htmlFor="settings-ai-enabled">
        <div className="flex flex-col gap-1 pt-1">
          <Switch
            id="settings-ai-enabled"
            checked={enabled}
            aria-describedby="settings-ai-enabled-hint"
            onCheckedChange={(checked) => {
              save({ aiEnabled: checked });
            }}
          />
          <p id="settings-ai-enabled-hint" className="max-w-xl text-footnote text-fg-2">
            {t('settings.ai.enabledHint')}
          </p>
        </div>
      </Row>

      <p className="max-w-xl text-footnote text-fg-2">{t('settings.ai.privacy')}</p>

      <div className="flex flex-col gap-3">
        <h2 className="text-headline text-fg-1">{t('settings.ai.providers')}</h2>
        {/* The template picker has its own caption – next to the heading it read
            as the provider currently in use (S14e). */}
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="ai-template-select" className="text-footnote text-fg-2">
            {t('settings.ai.newFromTemplate')}
          </label>
          <Select<string>
            id="ai-template-select"
            value={templateId}
            onValueChange={setTemplateId}
            options={AI_PROVIDER_TEMPLATES.map((template) => ({
              value: template.id,
              label: t(`settings.ai.templates.${template.id}`),
            }))}
          />
          <Button
            size="sm"
            onClick={() => {
              saveProviders([...providers, newAiProviderFromTemplate(templateId)]);
            }}
          >
            <Plus className="size-3.5" strokeWidth={1.75} aria-hidden />{' '}
            {t('settings.ai.addProvider')}
          </Button>
        </div>
        {providers.length === 0 && (
          <p className="max-w-80 text-footnote text-fg-2">{t('settings.ai.noProviders')}</p>
        )}
        {providers.map((provider) => (
          <ProviderRow
            key={provider.id}
            provider={provider}
            isDefault={provider.id === defaultProviderId}
            hasKey={hasKeyById[provider.id]}
            aiEnabled={enabled}
            loadingModels={loadingModelsById[provider.id] ?? false}
            models={modelsById[provider.id] ?? []}
            feedback={feedbackById[provider.id]}
            onUpdate={(patch) => {
              updateProvider(provider.id, patch);
            }}
            onRemove={() => {
              // Remove the stored key first (the backend only accepts keys of
              // configured providers): a removed provider must not leave its
              // secret behind in the keyring or `ai-keys.json` (S13b).
              void backend
                .aiSetKey(provider.id, null)
                .catch((err: unknown) => {
                  backend.log('warn', `remove ai key failed: ${describeError(err)}`);
                })
                .finally(() => {
                  saveProviders(
                    useSettingsStore
                      .getState()
                      .settings.aiProviders.filter((p) => p.id !== provider.id),
                  );
                });
            }}
            onMakeDefault={() => {
              save({ aiDefaultProviderId: provider.id });
            }}
            onSaveKey={(key) =>
              backend
                .aiSetKey(provider.id, key)
                .then(() => {
                  refreshStatuses();
                  setFeedback(provider.id, { kind: 'ok', text: t('settings.ai.keySaved') });
                  return true;
                })
                .catch((err: unknown) => {
                  setFeedback(provider.id, {
                    kind: 'error',
                    text: `${t('settings.ai.failed')} ${describeError(err)}`,
                  });
                  return false;
                })
            }
            onRemoveKey={() => {
              void backend
                .aiSetKey(provider.id, null)
                .then(() => {
                  refreshStatuses();
                })
                .catch((err: unknown) => {
                  setFeedback(provider.id, {
                    kind: 'error',
                    text: `${t('settings.ai.failed')} ${describeError(err)}`,
                  });
                });
            }}
            onLoadModels={() => loadModelsFor(provider.id, true)}
            onTest={() => testConnectionFor(provider.id)}
          />
        ))}
      </div>

      <Row label={t('settings.ai.portableKeys')} htmlFor="settings-ai-portable-keys">
        <div className="flex flex-col gap-1 pt-1">
          <Switch
            id="settings-ai-portable-keys"
            checked={portableKeys}
            aria-describedby="settings-ai-portable-keys-hint"
            onCheckedChange={(checked) => {
              save({ aiPortableKeys: checked });
            }}
          />
          <p id="settings-ai-portable-keys-hint" className="max-w-xl text-footnote text-warning">
            {t('settings.ai.portableKeysHint')}
          </p>
        </div>
      </Row>
      <SaveError message={providerSaveError ?? error} />
    </div>
  );
}

/**
 * Settings window (plan §3.2, D19): fixed tab bar with visible active pane,
 * window title = pane name, last pane restored, Esc / ⌘W closes.
 */
export function SettingsApp() {
  const { t } = useTranslation();
  const backend = useBackend();
  const platform = usePlatform();
  const pane = useSetting('settingsPane');

  useEffect(() => {
    void backend.setWindowTitle(t(`settings.panes.${pane}`));
  }, [backend, pane, t]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const closeShortcut =
        (platform === 'macos' ? event.metaKey : event.ctrlKey) && event.key.toLowerCase() === 'w';
      // Esc closes the window unless a popup (select list, menu) is open.
      const popupOpen = document.querySelector('[data-radix-popper-content-wrapper]') !== null;
      if (closeShortcut || (event.key === 'Escape' && !popupOpen && !event.defaultPrevented)) {
        event.preventDefault();
        void backend.closeWindow();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [backend, platform]);

  return (
    <TabsPrimitive.Root
      value={pane}
      onValueChange={(next) => {
        void updateSettings({ settingsPane: next as SettingsPane });
      }}
      className="flex h-full flex-col bg-window"
    >
      <TabsPrimitive.List
        aria-label={t('settings.title')}
        className="flex shrink-0 justify-center gap-1 border-b border-line px-3 pt-3 pb-2"
      >
        {PANES.map(({ id, icon }) => (
          <TabsPrimitive.Trigger
            key={id}
            value={id}
            className={cn(
              'lwh-press flex w-20 flex-col items-center gap-1 rounded-control px-2 py-1.5 text-footnote text-fg-2',
              'transition-[background-color,color] duration-[120ms] ease-out hover:bg-fill-hover hover:text-fg-1',
              'data-[state=active]:bg-ink-wash data-[state=active]:text-ink [&_svg]:size-5',
            )}
          >
            <span aria-hidden>{icon}</span>
            {t(`settings.panes.${id}`)}
          </TabsPrimitive.Trigger>
        ))}
      </TabsPrimitive.List>
      <div className="lwh-scroll-gutter min-h-0 flex-1 overflow-auto">
        {/* Centered column: wide windows get a readable width instead of a
            narrow strip at the left edge or lines stretched edge to edge. */}
        <div className="mx-auto w-full max-w-4xl px-5 py-6 sm:px-7">
          {/* No `outline-none` here: it sits in the utilities layer and would
              override the global `:focus-visible` ring (base layer), leaving
              the Radix tab panel (tabIndex 0) without visible focus. */}
          <TabsPrimitive.Content value="general">
            <GeneralPane />
          </TabsPrimitive.Content>
          <TabsPrimitive.Content value="editor">
            <EditorPane />
          </TabsPrimitive.Content>
          <TabsPrimitive.Content value="audio">
            <AudioPane />
          </TabsPrimitive.Content>
          <TabsPrimitive.Content value="ai">
            <AiPane />
          </TabsPrimitive.Content>
          <TabsPrimitive.Content value="updates">
            <UpdatesPane />
          </TabsPrimitive.Content>
        </div>
      </div>
    </TabsPrimitive.Root>
  );
}
