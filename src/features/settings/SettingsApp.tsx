import { AudioLines, PenLine, RefreshCw, Settings2, Sparkles } from 'lucide-react';
import { Tabs as TabsPrimitive } from 'radix-ui';
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { NumberField } from '@/components/ui/NumberField';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Select } from '@/components/ui/Select';
import { Slider } from '@/components/ui/Slider';
import { Switch } from '@/components/ui/Switch';
import { detectUiLanguage } from '@/i18n';
import {
  SETTINGS_LIMITS,
  useBackend,
  type AppInfo,
  type AudioDeviceInfo,
  type SettingsPane,
  type UiLanguageSetting,
} from '@/lib/backend';
import { describeError } from '@/lib/errors';
import { usePlatform } from '@/lib/platform';
import { cn } from '@/lib/utils/cn';
import { updateSettings, useSetting } from '@/store/settingsStore';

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
        <p className="max-w-80 text-footnote text-fg-2">{t('settings.general.uiScaleHint')}</p>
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
      <SaveError message={error} />
    </div>
  );
}

function EditorPane() {
  const { t } = useTranslation();
  const size = useSetting('editorFontSize');
  const countAdlibs = useSetting('countAdlibs');
  const flowWarn = useSetting('flowWarnPerSecond');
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
          className="max-w-80 truncate font-lyrics text-fg-1"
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
            min={SETTINGS_LIMITS.flowWarnPerSecond[0]}
            max={SETTINGS_LIMITS.flowWarnPerSecond[1]}
            step={1}
          />
          <p className="max-w-80 text-footnote text-fg-2">
            {t('settings.editor.flowWarnPerSecondHint')}
          </p>
        </div>
      </Row>
      <ComingSoon text={t('settings.editor.comingSoon')} />
      <SaveError message={error} />
    </div>
  );
}

function ComingSoon({ text, icon }: { text: string; icon?: ReactNode }) {
  return (
    <div className="flex items-start gap-3 rounded-panel bg-fill-subtle p-4">
      {icon && (
        <span aria-hidden className="text-fg-3 [&_svg]:size-5">
          {icon}
        </span>
      )}
      <p className="text-footnote text-fg-2">{text}</p>
    </div>
  );
}

const DEFAULT_AUDIO_DEVICE_VALUE = '__default__';

function AudioPane() {
  const { t } = useTranslation();
  const backend = useBackend();
  const selectedDevice = useSetting('audioOutputDevice');
  const storedVolume = useSetting('audioVolume');
  const countInBars = useSetting('countInBars');
  const [dragVolume, setDragVolume] = useState<number | null>(null);
  const liveVolume = dragVolume ?? storedVolume;
  const [devices, setDevices] = useState<AudioDeviceInfo[]>([]);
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
        });
    };
    refresh();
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
  if (selectedDevice && !devices.some((d) => d.id === selectedDevice)) {
    options.push({
      value: selectedDevice,
      label: t('settings.audio.deviceUnavailable', { device: selectedDevice }),
    });
  }

  return (
    <div className="flex flex-col gap-5">
      <Row label={t('settings.audio.outputDevice')} htmlFor="settings-audio-device">
        <Select<string>
          id="settings-audio-device"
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
        <p className="max-w-80 text-footnote text-fg-2">
          {devices.length === 0 ? t('settings.audio.noDevices') : t('settings.audio.deviceHint')}
        </p>
      </Row>

      <Row label={t('settings.audio.volume')}>
        <div className="flex w-full max-w-72 items-center gap-3">
          <Slider
            label={t('settings.audio.volume')}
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
        <p className="max-w-80 text-footnote text-fg-2">{t('settings.audio.volumeHint')}</p>
      </Row>

      <Row label={t('settings.audio.countIn')}>
        <SegmentedControl
          label={t('settings.audio.countIn')}
          value={String(countInBars) as '1' | '2'}
          onValueChange={(value) => {
            save({ countInBars: Number(value) });
          }}
          options={[
            { value: '1', label: t('units.bars', { count: 1 }) },
            { value: '2', label: t('units.bars', { count: 2 }) },
          ]}
        />
        <p className="max-w-80 text-footnote text-fg-2">{t('settings.audio.countInHint')}</p>
      </Row>

      <SaveError message={deviceError ?? error} />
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
      <div className="min-h-0 flex-1 overflow-auto p-6">
        <TabsPrimitive.Content value="general" className="outline-none">
          <GeneralPane />
        </TabsPrimitive.Content>
        <TabsPrimitive.Content value="editor" className="outline-none">
          <EditorPane />
        </TabsPrimitive.Content>
        <TabsPrimitive.Content value="audio" className="outline-none">
          <AudioPane />
        </TabsPrimitive.Content>
        <TabsPrimitive.Content value="ai" className="outline-none">
          <ComingSoon icon={<Sparkles />} text={t('settings.ai.comingSoon')} />
        </TabsPrimitive.Content>
        <TabsPrimitive.Content value="updates" className="outline-none">
          <ComingSoon icon={<RefreshCw />} text={t('settings.updates.comingSoon')} />
        </TabsPrimitive.Content>
      </div>
    </TabsPrimitive.Root>
  );
}
