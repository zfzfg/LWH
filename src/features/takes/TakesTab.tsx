import {
  Circle,
  Mic,
  Minus,
  Play,
  Plus,
  Square,
  Trash2,
  TriangleAlert,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { Input } from '@/components/ui/Input';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Select } from '@/components/ui/Select';
import { Slider } from '@/components/ui/Slider';
import { ContextTip } from '@/features/onboarding/ContextTip';
import { useBackend } from '@/lib/backend';
import type { InputDeviceInfo, RecordingMode } from '@/lib/backend';
import { describeError } from '@/lib/errors';
import { formatTime } from '@/lib/format/time';
import type { Take } from '@/lib/project/types';
import { playFrom } from '@/store/audioStore';
import { useProjectStore } from '@/store/projectStore';
import { useSetting } from '@/store/settingsStore';
import { useTakesStore } from '@/store/takesStore';
import { LevelMeter } from './LevelMeter';
import {
  cancelRecording,
  deleteTake,
  nudgeTake,
  refreshTakesMix,
  setMonitoring,
  setRecordingMode,
  startRecording,
  stopAndSaveRecording,
  updateTake,
} from './takes-actions';

const DEFAULT_INPUT_DEVICE_VALUE = '__default__';

/** One take row: rename, audition, mute/solo, volume, nudge, delete (S13). */
function TakeRow({ take, unavailable }: { take: Take; unavailable: boolean }) {
  const { t, i18n } = useTranslation();
  const backend = useBackend();
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const [dragVolume, setDragVolume] = useState<number | null>(null);
  const volume = dragVolume ?? Math.round(take.volume * 100);
  const dateFormat = new Intl.DateTimeFormat(i18n.language, {
    dateStyle: 'short',
    timeStyle: 'short',
  });
  const created = Number.isNaN(Date.parse(take.createdAt))
    ? take.createdAt
    : dateFormat.format(new Date(take.createdAt));

  return (
    <div className="flex flex-col gap-1.5 rounded-panel border border-line bg-surface p-2">
      <div className="flex items-center gap-1">
        <IconButton
          size="sm"
          label={t('takes.playFromHere', { name: take.name })}
          icon={<Play />}
          onClick={() => void playFrom(backend, take.startSec)}
        />
        <Input
          aria-label={t('takes.nameLabel', { name: take.name })}
          value={nameDraft ?? take.name}
          maxLength={60}
          className="min-w-0 flex-1"
          onChange={(event) => {
            setNameDraft(event.target.value);
          }}
          onBlur={() => {
            const name = nameDraft?.trim() ?? '';
            setNameDraft(null);
            if (name.length > 0 && name !== take.name) {
              updateTake(backend, take.id, { name });
            }
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur();
            if (event.key === 'Escape') setNameDraft(null);
          }}
        />
        <IconButton
          size="sm"
          label={t('takes.delete', { name: take.name })}
          icon={<Trash2 />}
          onClick={() => {
            deleteTake(backend, take.id);
          }}
        />
      </div>
      <p className="text-footnote text-fg-2">
        {t('takes.meta', {
          created,
          start: formatTime(take.startSec, i18n.language),
          duration: formatTime(take.durationSec, i18n.language),
        })}
      </p>
      <p className="text-footnote text-fg-3">
        {t('takes.offset', { ms: take.offsetMs })}
        {unavailable ? (
          <span className="ml-2 inline-flex items-center gap-1 text-warning">
            <TriangleAlert className="size-3.5" />
            {t('takes.missing')}
          </span>
        ) : null}
      </p>
      <div className="flex items-center gap-1">
        <IconButton
          size="sm"
          label={
            take.muted
              ? t('takes.unmute', { name: take.name })
              : t('takes.mute', { name: take.name })
          }
          icon={take.muted ? <VolumeX /> : <Volume2 />}
          pressed={take.muted}
          onClick={() => {
            updateTake(backend, take.id, { muted: !take.muted });
          }}
        />
        <IconButton
          size="sm"
          label={t('takes.solo', { name: take.name })}
          icon={<span className="text-footnote font-bold">S</span>}
          pressed={take.solo}
          onClick={() => {
            updateTake(backend, take.id, { solo: !take.solo });
          }}
        />
        <Slider
          label={t('takes.volume', { name: take.name })}
          valueText={t('units.percent', { value: volume })}
          min={0}
          max={100}
          step={1}
          value={[volume]}
          onValueChange={([value]) => {
            if (value !== undefined) setDragVolume(value);
          }}
          onValueCommit={([value]) => {
            setDragVolume(null);
            if (value !== undefined) {
              updateTake(backend, take.id, { volume: value / 100 });
            }
          }}
          className="min-w-16 flex-1"
        />
        <IconButton
          size="sm"
          label={t('takes.nudgeEarlier', { name: take.name })}
          icon={<Minus />}
          onClick={() => {
            nudgeTake(backend, take.id, -10);
          }}
        />
        <span className="tabular font-mono text-footnote text-fg-2">{t('takes.nudgeStep')}</span>
        <IconButton
          size="sm"
          label={t('takes.nudgeLater', { name: take.name })}
          icon={<Plus />}
          onClick={() => {
            nudgeTake(backend, take.id, 10);
          }}
        />
      </div>
    </div>
  );
}

/** Inspector tab “Takes”: record scratch vocals over the beat (plan S13). */
export function TakesTab() {
  const { t, i18n } = useTranslation();
  const backend = useBackend();
  const takes = useProjectStore((s) => s.project?.takes ?? []);
  const mode = useTakesStore((s) => s.mode);
  const recordingState = useTakesStore((s) => s.recordingState);
  const elapsedSec = useTakesStore((s) => s.elapsedSec);
  const unavailableIds = useTakesStore((s) => s.unavailableIds);
  const selectedDevice = useSetting('audioInputDevice');
  const [devices, setDevices] = useState<InputDeviceInfo[]>([]);
  // Until the first list arrives the stored device must not read as unavailable.
  const [devicesLoaded, setDevicesLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    void backend
      .getRecordingDevices()
      .then((list) => {
        if (active) setDevices(list);
      })
      .catch(() => {
        if (active) setDevices([]);
      })
      .finally(() => {
        if (active) setDevicesLoaded(true);
      });
    void refreshTakesMix(backend);
    // The microphone opens only while this tab shows its meter (S13b).
    void setMonitoring(backend, true);
    return () => {
      active = false;
      void setMonitoring(backend, false);
    };
  }, [backend]);
  const monitorError = useTakesStore((s) => s.monitorError);

  const recording = recordingState === 'recording';
  const defaultDev = devices.find((d) => d.isDefault);
  const defaultLabel = defaultDev
    ? t('settings.audio.deviceSystem', { device: defaultDev.name })
    : t('settings.audio.deviceSystemUnknown');
  const inputOptions = [
    { value: DEFAULT_INPUT_DEVICE_VALUE, label: defaultLabel },
    ...devices.map((d) => ({ value: d.id, label: d.name })),
  ];
  if (devicesLoaded && selectedDevice && !devices.some((d) => d.id === selectedDevice)) {
    inputOptions.push({
      value: selectedDevice,
      label: t('settings.audio.deviceUnavailable', { device: selectedDevice }),
    });
  }

  return (
    <div className="lwh-scroll-gutter flex h-full min-h-0 flex-col gap-3 overflow-y-auto p-3">
      <div className="flex flex-col gap-1">
        <label htmlFor="takes-input-device" className="text-body text-fg-1">
          {t('settings.audio.inputDevice')}
        </label>
        <Select<string>
          id="takes-input-device"
          value={selectedDevice ?? DEFAULT_INPUT_DEVICE_VALUE}
          onValueChange={(next) => {
            const target = next === DEFAULT_INPUT_DEVICE_VALUE ? null : next;
            void backend.setRecordingDevice(target).catch(() => undefined);
          }}
          options={inputOptions}
          className="w-full"
        />
        <LevelMeter className="mt-1 w-full" />
        {monitorError ? (
          <p role="alert" className="flex items-start gap-1.5 text-footnote text-warning">
            <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            <span>{describeError(monitorError)}</span>
          </p>
        ) : (
          <p className="text-footnote text-fg-3">{t('takes.levelHint')}</p>
        )}
      </div>

      <ContextTip id="takes-record">{t('tips.takesRecord')}</ContextTip>

      <div className="flex flex-col gap-2">
        <fieldset disabled={recording} className="contents">
          <SegmentedControl<RecordingMode>
            label={t('takes.modeLabel')}
            value={mode}
            onValueChange={(next) => {
              setRecordingMode(next);
            }}
            options={[
              { value: 'playhead', label: t('takes.modePlayhead') },
              { value: 'loop', label: t('takes.modeLoop') },
            ]}
          />
        </fieldset>
        <div className="flex items-center gap-1.5">
          <Button
            variant={recording ? 'secondary' : 'destructive'}
            onClick={() => {
              void (recording ? stopAndSaveRecording(backend) : startRecording(backend));
            }}
          >
            {recording ? <Square /> : <Circle />}
            {recording ? t('takes.stop') : t('takes.record')}
          </Button>
          {recording ? (
            <IconButton
              label={t('takes.cancel')}
              icon={<X />}
              onClick={() => {
                void cancelRecording(backend);
              }}
            />
          ) : null}
          {recording ? (
            <span className="tabular ml-auto font-mono text-footnote text-fg-2">
              {formatTime(elapsedSec, i18n.language)}
            </span>
          ) : null}
        </div>
        <p className="text-footnote text-fg-3">{t('takes.calibrationHint')}</p>
      </div>

      {takes.length === 0 ? (
        <div className="flex flex-col items-start gap-2 rounded-panel bg-fill-subtle p-3">
          <Mic className="size-5 text-fg-3" />
          <p className="text-body text-fg-1">{t('takes.emptyTitle')}</p>
          <p className="text-footnote text-fg-2">{t('takes.emptyHint')}</p>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {takes.map((take) => (
            <TakeRow key={take.id} take={take} unavailable={unavailableIds.includes(take.id)} />
          ))}
        </div>
      )}

      <p className="text-footnote text-fg-3">{t('takes.loopHint')}</p>
    </div>
  );
}
