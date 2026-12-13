import React, {useEffect, useRef, useState} from 'react';
import {
  Bluetooth,
  CheckCircle2,
  Cpu,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Globe,
  Link2,
  Map as MapIcon,
  Maximize2,
  Minimize2,
  Pin,
  Play,
  Plus,
  Radio,
  RotateCcw,
  ShieldCheck,
  Sliders,
  Square,
  Trash2,
  Unlink2,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  AppSettings,
  BackgroundMapType,
  CommLogEntry,
  ConnectionMode,
  ConnectionState,
  CsvCoordMode,
  DEFAULT_SERVO_SLEW_SPEEDS,
  EdmMode,
  GisLayer,
  normalizeServoSlewSpeeds,
  PrismPreset,
  PrismTargetKind,
  RemoteButtonBinding,
  RemoteShutterAction,
  S5Telemetry,
  SoundSettings,
  TrackingMode,
  VoiceGender,
  VoiceSoundMode,
} from '../types/survey';
import {TrimbleS5Driver} from '../services/trimbleS5Driver';
import {
  loadPmtilesFromFile,
  loadPmtilesFromUrl,
  parseCsvToGisLayer,
  parseGeoJsonToGisLayer,
  pickNextGisColor,
} from '../utils/gisExchange';
import {readSurveyTextFile} from '../utils/simaExchange';
import {
  cloneDefaultRemoteBindings,
  formatRemoteKeyDisplay,
  matchRemoteBinding,
  normalizeShutterConfig,
  REMOTE_SHUTTER_ACTIONS,
} from '../utils/remoteShutter';
import {
  calcPPM,
  DEFAULT_HT_PRESETS,
  DEFAULT_POINT_PREFIX_PRESETS,
  DEFAULT_RADIAL_POINT_KINDS,
  FEATURE_CODES,
  formatDMS,
  formatTiltDMS,
  normalizeRad,
  PRISM_PRESETS,
} from '../utils/surveyMath';
import {
  AvailableJaVoice,
  getAvailableJaVoices,
  getBeepVolumePct,
  getVoiceName,
  getVoicePitch,
  getVoiceRate,
  getVoiceVolumePct,
  isVibrationEnabled,
  playErrorBeep,
  playGuideCategoryBeep,
  playMeasuringBeep,
  playOriginBeep,
  playSuccessBeep,
  playUiBeep,
  setSpeechErrorListener,
  SOUND_EFFECT_PREVIEW_LIST,
  speakJa,
  stopAllSpeech,
  vibrateDevice,
  VOICE_GUIDE_PREVIEW_LIST,
} from '../utils/soundEngine';
import {AndroidSourceViewer} from './AndroidSourceViewer';
import {ProtocolAnalyzerTab} from './ProtocolAnalyzerTab';
import {
  IconSettingsAnalyzer,
  IconSettingsGis,
  IconSettingsKotlin,
  IconSettingsPresets,
  IconSettingsShutter,
  IconSettingsSound,
  IconSettingsTolerance,
  IconSettingsTs,
} from './SokurimoIcons';
import {BACKGROUND_MAP_OPTIONS} from './SurveyPlanMap';
import {planeRectToLatLon} from '../utils/japanGeo';
import {
  clearOfflineTileCache,
  estimatePrefetchTiles,
  formatBytesCompact,
  getAutoCacheEnabled,
  getOfflineTileCacheStats,
  MAX_TILE_ZOOM_BY_TYPE,
  OfflineTileCacheStats,
  prefetchTileArea,
  PrefetchProgress,
  setAutoCacheEnabled,
} from '../utils/offlineTileCache';

export type SettingsSection =
  | 'sound'
  | 'style'
  | 'presets'
  | 'shutter'
  | 'ts'
  | 'gis'
  | 'analyzer'
  | 'kotlin';

interface SettingsScreenProps {
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  telemetry: S5Telemetry;
  connectionMode: ConnectionMode;
  connectionState: ConnectionState;
  connectionError: string | null;
  commLogs: CommLogEntry[];
  onConnectSimulator: () => void;
  onConnectWebBle: () => void;
  onSetEdmMode: (mode: EdmMode) => void;
  onSetTrackingMode: (mode: TrackingMode) => void;
  onSetAtmosphere: (tempC: number, pressureHpa: number) => void;
  onRunS5Handshake?: () => void;
  onJogServo?: (dHaDeg: number, dVaDeg: number) => void;
  onStartJog?: (haDegPerSec: number, vaDegPerSec: number, speedLevelOverride?: 1 | 2 | 3) => void;
  onStopServo?: () => void;
  onAutoCalibrateJoystick?: () => Promise<{ok: boolean; message: string}> | void;
  initialSection?: {section: SettingsSection; seq: number};
  zone?: number;
  stationX?: number;
  stationY?: number;
  gisLayers?: GisLayer[];
  onAddGisLayer?: (layer: GisLayer) => void;
  onUpdateGisLayer?: (layerId: string, patch: Partial<GisLayer>) => void;
  onDeleteGisLayer?: (layerId: string) => void;
  onImportGisKnownPoints?: (layer: GisLayer) => number;
  onOpenMap?: () => void;
  onApplyObsNextPointName?: (name: string) => void;
  isScreenPinned?: boolean;
  pinImmersive?: boolean;
  onTogglePinImmersive?: (enabled: boolean) => void;
  onToggleScreenPinning?: () => void;
  onOpenScreenPinSettings?: () => void;
}

export const SettingsScreen: React.FC<SettingsScreenProps> = ({
  settings,
  onUpdateSettings,
  telemetry,
  connectionMode,
  connectionState,
  connectionError,
  commLogs,
  onConnectSimulator,
  onConnectWebBle,
  onSetEdmMode,
  onSetTrackingMode,
  onSetAtmosphere,
  onRunS5Handshake,
  onJogServo,
  onStartJog,
  onStopServo,
  onAutoCalibrateJoystick,
  initialSection,
  zone = 2,
  stationX = 0,
  stationY = 0,
  gisLayers = [],
  onAddGisLayer,
  onUpdateGisLayer,
  onDeleteGisLayer,
  onImportGisKnownPoints,
  onOpenMap,
  onApplyObsNextPointName,
  isScreenPinned = false,
  pinImmersive = true,
  onTogglePinImmersive,
  onToggleScreenPinning,
  onOpenScreenPinSettings,
}) => {
  const [section, setSection] = useState<SettingsSection>(
    initialSection?.section ?? 'sound'
  );

  // Live-synced sound state with baseline snapshot for revert
  const [soundDraft, setSoundDraft] = useState<SoundSettings>(settings.sound);
  const soundBaselineRef = useRef<SoundSettings>(settings.sound);
  const [availableJaVoices, setAvailableJaVoices] = useState<AvailableJaVoice[]>(() =>
    getAvailableJaVoices()
  );
  const [soundSavedMsg, setSoundSavedMsg] = useState<string | null>(null);
  const [soundPreviewNotice, setSoundPreviewNotice] = useState<string | null>(null);
  const [playingPreviewId, setPlayingPreviewId] = useState<string | null>(null);
  const [isPlayingAllSounds, setIsPlayingAllSounds] = useState(false);
  const sequenceStopRef = useRef(false);
  const soundTimersRef = useRef<number[]>([]);
  const [atmSavedMsg, setAtmSavedMsg] = useState<string | null>(null);
  const [presetSavedMsg, setPresetSavedMsg] = useState<string | null>(null);
  const [tempInput, setTempInput] = useState((settings.tempC ?? telemetry.tempC).toFixed(1));
  const [pressInput, setPressInput] = useState((settings.pressureHpa ?? telemetry.pressureHpa).toFixed(1));
  const [capturingBindingId, setCapturingBindingId] = useState<string | null>(null);
  const [lastDetectedKey, setLastDetectedKey] = useState<{key: string; matchedName?: string} | null>(
    null
  );

  // Preset editor inputs
  const [newTargetName, setNewTargetName] = useState('');
  const [newTargetKind, setNewTargetKind] = useState<PrismTargetKind>('prism');
  const [newTargetConst, setNewTargetConst] = useState('0');
  const [newTargetHt, setNewTargetHt] = useState('1.50');
  const [newHtPreset, setNewHtPreset] = useState('');
  const [newPrefixPreset, setNewPrefixPreset] = useState('');
  const [newFeatureCode, setNewFeatureCode] = useState('');
  const [newFeatureCodePrefix, setNewFeatureCodePrefix] = useState('__UNLINKED__');
  const [newRadialKind, setNewRadialKind] = useState('');

  // GIS data management state
  const [gisKind, setGisKind] = useState<'geojson' | 'csv' | 'pmtiles'>('geojson');
  const [gisCsvMode, setGisCsvMode] = useState<CsvCoordMode>('auto');
  const [gisUrlInput, setGisUrlInput] = useState('');
  const [showGisUrlBox, setShowGisUrlBox] = useState(false);
  const [gisBusy, setGisBusy] = useState(false);
  const [gisNotice, setGisNotice] = useState<{
    text: string;
    kind: 'ok' | 'warn';
    showMapLink?: boolean;
  } | null>(null);
  const gisFileInputRef = useRef<HTMLInputElement | null>(null);

  // Offline background tile cache management state
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [offlineAutoCache, setOfflineAutoCache] = useState<boolean>(getAutoCacheEnabled);
  const [offlineRadiusM, setOfflineRadiusM] = useState<250 | 500 | 1000>(500);
  const [offlineStats, setOfflineStats] = useState<OfflineTileCacheStats>({
    count: 0,
    totalBytes: 0,
    byMap: {},
  });
  const [offlineBusy, setOfflineBusy] = useState(false);
  const [offlineProgress, setOfflineProgress] = useState<PrefetchProgress | null>(null);
  const [offlineMsg, setOfflineMsg] = useState<string | null>(null);
  const offlineAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    getOfflineTileCacheStats().then(setOfflineStats);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      offlineAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (section === 'style' || section === 'gis') {
      getOfflineTileCacheStats().then(setOfflineStats);
    }
  }, [section]);

  useEffect(() => {
    if (initialSection) {
      setSection(initialSection.section);
    }
  }, [initialSection?.seq, initialSection]);

  const clearPreviewTimers = () => {
    soundTimersRef.current.forEach((id) => window.clearTimeout(id));
    soundTimersRef.current = [];
  };

  const stopSequentialPreview = (cancelSpeech = true) => {
    sequenceStopRef.current = true;
    clearPreviewTimers();
    if (cancelSpeech) {
      stopAllSpeech();
    }
    setIsPlayingAllSounds(false);
    setPlayingPreviewId(null);
  };

  useEffect(() => {
    if (section !== 'sound') {
      stopSequentialPreview(true);
    }
  }, [section]);

  useEffect(() => {
    setSpeechErrorListener((msg) => {
      flashSoundNotice(msg);
    });
    const refreshVoices = () => {
      setAvailableJaVoices(getAvailableJaVoices());
    };
    refreshVoices();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.addEventListener?.('voiceschanged', refreshVoices);
    }
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.removeEventListener?.('voiceschanged', refreshVoices);
      }
      setSpeechErrorListener(null);
      sequenceStopRef.current = true;
      clearPreviewTimers();
      stopAllSpeech();
    };
  }, []);

  useEffect(() => {
    setSoundDraft(settings.sound);
  }, [settings.sound]);

  useEffect(() => {
    setTempInput((settings.tempC ?? telemetry.tempC).toFixed(1));
    setPressInput((settings.pressureHpa ?? telemetry.pressureHpa).toFixed(1));
  }, [settings.tempC, settings.pressureHpa, telemetry.tempC, telemetry.pressureHpa]);

  const normalizedShutter = normalizeShutterConfig(settings.shutter);
  const bindings = normalizedShutter.bindings;

  const updateBindings = (nextBindings: RemoteButtonBinding[]) => {
    const primaryMeasure = nextBindings.find((b) => b.action === 'measure_store');
    onUpdateSettings({
      shutter: {
        ...normalizedShutter,
        triggerKey: primaryMeasure?.key ?? normalizedShutter.triggerKey,
        triggerLabel: primaryMeasure?.name ?? normalizedShutter.triggerLabel,
        bindings: nextBindings,
      },
    });
  };

  useEffect(() => {
    if (section !== 'shutter') {
      setCapturingBindingId(null);
      return;
    }
    const win = window as unknown as {__remoteShutterCapturing?: boolean};
    const isCapturing = capturingBindingId !== null;
    win.__remoteShutterCapturing = isCapturing;
    TrimbleS5Driver.getAndroidBridge()?.setRemoteShutterIntercept?.(
      settings.shutter.enabled,
      isCapturing
    );

    const handleWindowKeyDown = (e: KeyboardEvent) => {
      if (capturingBindingId) {
        e.preventDefault();
        e.stopPropagation();
        const capturedKey = e.key;
        if (capturingBindingId === '__new__') {
          const newBinding: RemoteButtonBinding = {
            id: `custom_${Date.now()}`,
            name: `カスタム (${formatRemoteKeyDisplay(capturedKey)})`,
            key: capturedKey,
            action: 'measure_store',
          };
          updateBindings([...bindings, newBinding]);
        } else {
          updateBindings(
            bindings.map((b) =>
              b.id === capturingBindingId
                ? {
                    ...b,
                    key: capturedKey,
                    altKeys: b.altKeys?.filter((k) => k !== capturedKey),
                  }
                : b
            )
          );
        }
        setLastDetectedKey({key: capturedKey});
        setCapturingBindingId(null);
        return;
      }

      // Live key test feedback inside shutter tab
      const matched = matchRemoteBinding(bindings, e.key);
      if (
        matched ||
        e.key.startsWith('AudioVolume') ||
        e.key.startsWith('Media') ||
        e.key === 'Camera'
      ) {
        setLastDetectedKey({key: e.key, matchedName: matched?.name});
      }
    };

    window.addEventListener('keydown', handleWindowKeyDown, true);
    return () => {
      win.__remoteShutterCapturing = false;
      TrimbleS5Driver.getAndroidBridge()?.setRemoteShutterIntercept?.(
        settings.shutter.enabled,
        false
      );
      window.removeEventListener('keydown', handleWindowKeyDown, true);
    };
  });

  const flashSoundNotice = (msg: string) => {
    setSoundPreviewNotice(msg);
    const id = window.setTimeout(
      () => setSoundPreviewNotice((curr) => (curr === msg ? null : curr)),
      2600
    );
    soundTimersRef.current.push(id);
  };

  const playEffectPreview = (
    id: 'uiTap' | 'measuringTone' | 'measureSuccess' | 'errorAlert' | 'originComplete',
    draft: SoundSettings = soundDraft,
    force = false
  ) => {
    const mode = id === 'measuringTone' ? draft.measuringTone ?? 'beep' : draft[id];
    if (!force && mode === 'none') {
      flashSoundNotice('現在「音なし」に設定されています（下の全音声一覧からいつでも試聴できます）');
      return;
    }
    const vol = getBeepVolumePct(draft);
    if (vol <= 0) {
      flashSoundNotice('機械音・効果音の音量が 0%（消音）になっています');
      return;
    }
    setPlayingPreviewId(`effect_${id}`);
    if (id === 'uiTap') {
      playUiBeep(draft, force);
    } else if (id === 'measuringTone') {
      playMeasuringBeep(draft, force);
      const t = window.setTimeout(() => playMeasuringBeep(draft, force), 240);
      soundTimersRef.current.push(t);
    } else if (id === 'measureSuccess') {
      playSuccessBeep(draft, force);
    } else if (id === 'errorAlert') {
      playErrorBeep(draft, force);
    } else if (id === 'originComplete') {
      playOriginBeep(draft, force);
    }
    const clearId = window.setTimeout(
      () => setPlayingPreviewId((curr) => (curr === `effect_${id}` ? null : curr)),
      550
    );
    soundTimersRef.current.push(clearId);
  };

  const previewVoiceCategoryRow = (
    category: 'stakeDistanceGuide' | 'observeRecordGuide' | 'originTieGuide' | 'connectionGuide',
    mode: VoiceSoundMode,
    samplePhrase: string,
    draft: SoundSettings = soundDraft
  ) => {
    if (mode === 'none') {
      flashSoundNotice('現在「音なし」に設定されています（下の全音声一覧からいつでも試聴できます）');
      return;
    }
    if (mode === 'beep') {
      if (getBeepVolumePct(draft) <= 0) {
        flashSoundNotice('機械音・効果音の音量が 0%（消音）になっています');
        return;
      }
      setPlayingPreviewId(`row_${category}`);
      playGuideCategoryBeep(draft, category, true);
      const t = window.setTimeout(
        () => setPlayingPreviewId((curr) => (curr === `row_${category}` ? null : curr)),
        500
      );
      soundTimersRef.current.push(t);
      return;
    }
    const voiceVol = getVoiceVolumePct(draft);
    if (voiceVol <= 0) {
      flashSoundNotice('音声ガイドの音量が 0%（消音）になっています');
      return;
    }
    setPlayingPreviewId(`row_${category}`);
    speakJa(samplePhrase, draft, voiceVol);
    const t = window.setTimeout(
      () => setPlayingPreviewId((curr) => (curr === `row_${category}` ? null : curr)),
      1800
    );
    soundTimersRef.current.push(t);
  };

  const playVoicePhrasePreview = (itemId: string, phrase: string, draft: SoundSettings = soundDraft) => {
    const voiceVol = getVoiceVolumePct(draft);
    if (voiceVol <= 0) {
      flashSoundNotice('音声ガイドの音量が 0%（消音）になっています');
      return;
    }
    setPlayingPreviewId(itemId);
    speakJa(phrase, draft, voiceVol);
    const estMs = Math.max(1200, Math.round((phrase.length * 145) / getVoiceRate(draft)));
    const t = window.setTimeout(
      () => setPlayingPreviewId((curr) => (curr === itemId ? null : curr)),
      estMs
    );
    soundTimersRef.current.push(t);
  };

  const startSequentialPreview = () => {
    if (isPlayingAllSounds) {
      stopSequentialPreview();
      return;
    }
    stopSequentialPreview();
    sequenceStopRef.current = false;
    setIsPlayingAllSounds(true);

    const queue: Array<{id: string; durationMs: number; run: () => void}> = [
      ...SOUND_EFFECT_PREVIEW_LIST.map((ef) => ({
        id: `effect_${ef.id}`,
        durationMs: ef.id === 'measuringTone' ? 850 : 750,
        run: () => playEffectPreview(ef.id, soundDraft, true),
      })),
      ...VOICE_GUIDE_PREVIEW_LIST.map((v) => ({
        id: v.id,
        durationMs: Math.max(1750, Math.round((v.phrase.length * 165) / getVoiceRate(soundDraft)) + 450),
        run: () => {
          setPlayingPreviewId(v.id);
          speakJa(v.phrase, soundDraft);
        },
      })),
    ];

    const runStep = (idx: number) => {
      if (sequenceStopRef.current || idx >= queue.length) {
        setIsPlayingAllSounds(false);
        setPlayingPreviewId(null);
        return;
      }
      const step = queue[idx];
      step.run();
      const t = window.setTimeout(() => runStep(idx + 1), step.durationMs);
      soundTimersRef.current.push(t);
    };

    runStep(0);
  };

  const applySoundUpdate = (nextSound: SoundSettings) => {
    setSoundDraft(nextSound);
    onUpdateSettings({
      sound: nextSound,
      beepOnMeasure: nextSound.measureSuccess !== 'none',
      voiceGuidance: nextSound.stakeDistanceGuide === 'voice',
    });
  };

  const handleSaveSound = () => {
    applySoundUpdate(soundDraft);
    soundBaselineRef.current = soundDraft;
    playSuccessBeep(soundDraft);
    setSoundSavedMsg('音声・効果音設定を保存・反映しました');
    window.setTimeout(() => setSoundSavedMsg(null), 2200);
  };

  const baselineSound = soundBaselineRef.current;
  const isSoundChangedFromBaseline =
    soundDraft.uiTap !== baselineSound.uiTap ||
    (soundDraft.measuringTone ?? 'beep') !== (baselineSound.measuringTone ?? 'beep') ||
    soundDraft.measureSuccess !== baselineSound.measureSuccess ||
    soundDraft.errorAlert !== baselineSound.errorAlert ||
    soundDraft.originComplete !== baselineSound.originComplete ||
    soundDraft.voiceGender !== baselineSound.voiceGender ||
    soundDraft.stakeDistanceGuide !== baselineSound.stakeDistanceGuide ||
    soundDraft.observeRecordGuide !== baselineSound.observeRecordGuide ||
    soundDraft.originTieGuide !== baselineSound.originTieGuide ||
    (soundDraft.connectionGuide ?? 'voice') !== (baselineSound.connectionGuide ?? 'voice') ||
    getBeepVolumePct(soundDraft) !== getBeepVolumePct(baselineSound) ||
    getVoiceVolumePct(soundDraft) !== getVoiceVolumePct(baselineSound) ||
    getVoiceRate(soundDraft) !== getVoiceRate(baselineSound) ||
    getVoicePitch(soundDraft) !== getVoicePitch(baselineSound) ||
    getVoiceName(soundDraft) !== getVoiceName(baselineSound) ||
    isVibrationEnabled(soundDraft) !== isVibrationEnabled(baselineSound);

  const renderVoiceRow = (
    label: string,
    val: VoiceSoundMode,
    onChange: (v: VoiceSoundMode) => void,
    category: 'stakeDistanceGuide' | 'observeRecordGuide' | 'originTieGuide' | 'connectionGuide',
    samplePhrase: string
  ) => (
    <div className="py-2.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
      <span className="font-bold text-slate-800">{label}</span>
      <div className="flex flex-wrap items-center gap-2 sm:gap-3 shrink-0">
        {(
          [
            {id: 'none', label: '音なし'},
            {id: 'beep', label: '機械音'},
            {id: 'voice', label: '音声'},
          ] as const
        ).map((opt) => (
          <label key={opt.id} className="min-h-[36px] flex items-center gap-1.5 cursor-pointer px-1">
            <input
              type="radio"
              checked={val === opt.id}
              onChange={() => {
                onChange(opt.id);
                if (opt.id !== 'none') {
                  const nextDraft = {...soundDraft, [category]: opt.id};
                  previewVoiceCategoryRow(category, opt.id, samplePhrase, nextDraft);
                }
              }}
              className="w-4 h-4 accent-[#CA8A04]"
            />
            <span className="whitespace-nowrap">{opt.label}</span>
          </label>
        ))}
        <button
          type="button"
          onClick={() => previewVoiceCategoryRow(category, val, samplePhrase, soundDraft)}
          className={`min-h-[34px] px-2.5 rounded-lg border font-bold text-[11px] flex items-center gap-1 transition-colors ${
            playingPreviewId === `row_${category}`
              ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
              : 'bg-amber-50 hover:bg-amber-100 border-amber-300 text-[#92400E]'
          }`}
        >
          <Play className="w-3 h-3 fill-current" />
          <span>試聴</span>
        </button>
      </div>
    </div>
  );

  const triggerGisImport = (kind: 'geojson' | 'csv' | 'pmtiles') => {
    setGisKind(kind);
    if (gisFileInputRef.current) {
      gisFileInputRef.current.accept =
        kind === 'pmtiles' ? '.pmtiles' : kind === 'geojson' ? '.geojson,.json' : '.csv,.txt';
      gisFileInputRef.current.click();
    }
  };

  const handleGisFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onAddGisLayer) return;
    setGisBusy(true);
    try {
      const color = pickNextGisColor(gisLayers.length);
      if (gisKind === 'pmtiles' || file.name.toLowerCase().endsWith('.pmtiles')) {
        const created = await loadPmtilesFromFile(file, zone, color);
        onAddGisLayer(created);
        setGisNotice({
          text: `PMTiles「${created.name}」を読み込みました (${
            created.pmtilesMeta?.tileType === 'mvt' ? 'ベクタMVT' : 'ラスタ'
          }, Z${created.pmtilesMeta?.minZoom}-${created.pmtilesMeta?.maxZoom})`,
          kind: 'ok',
          showMapLink: true,
        });
      } else if (
        gisKind === 'geojson' ||
        file.name.toLowerCase().endsWith('.geojson') ||
        file.name.toLowerCase().endsWith('.json')
      ) {
        const text = await readSurveyTextFile(file);
        const created = parseGeoJsonToGisLayer(file.name, text, zone, color);
        onAddGisLayer(created);
        const trNote =
          created.transformedCount && created.transformedCount > 0
            ? `（変換後座標 ${created.transformedCount}点採用）`
            : '';
        setGisNotice({
          text: `GeoJSON「${created.name}」から ${created.features.length}地物を読み込みました${trNote}`,
          kind: 'ok',
          showMapLink: true,
        });
      } else {
        const text = await readSurveyTextFile(file);
        const res = parseCsvToGisLayer(file.name, text, zone, gisCsvMode, color);
        onAddGisLayer(res.layer);
        const trNote =
          res.transformedCount > 0 ? `（変換後座標 ${res.transformedCount}点採用）` : '';
        setGisNotice({
          text: `GIS-CSV「${res.layer.name}」から ${res.layer.features.length}点 (${
            res.detectedMode === 'wgs84' ? `緯度経度→第${zone}系` : '平面直角XY'
          }) を読み込みました${trNote}`,
          kind: 'ok',
          showMapLink: true,
        });
      }
      playSuccessBeep(settings.sound);
    } catch (err) {
      setGisNotice({
        text: `GIS読込エラー: ${(err as Error).message}`,
        kind: 'warn',
      });
    } finally {
      setGisBusy(false);
    }
  };

  const handleAddPmtilesUrl = async () => {
    if (!gisUrlInput.trim() || !onAddGisLayer) return;
    setGisBusy(true);
    try {
      const color = pickNextGisColor(gisLayers.length);
      const created = await loadPmtilesFromUrl(gisUrlInput, zone, color);
      onAddGisLayer(created);
      setGisUrlInput('');
      setShowGisUrlBox(false);
      setGisNotice({
        text: `PMTiles(URL)「${created.name}」を読み込みました`,
        kind: 'ok',
        showMapLink: true,
      });
      playSuccessBeep(settings.sound);
    } catch (err) {
      setGisNotice({
        text: `URL読込エラー: ${(err as Error).message}`,
        kind: 'warn',
      });
    } finally {
      setGisBusy(false);
    }
  };

  const parsedTemp = Number.isFinite(parseFloat(tempInput)) ? parseFloat(tempInput) : 20;
  const parsedPress = Number.isFinite(parseFloat(pressInput)) ? parseFloat(pressInput) : 1013.2;
  const previewPpm = calcPPM(parsedTemp, parsedPress);

  const targetPresetsList =
    settings.targetPresets && settings.targetPresets.length > 0
      ? settings.targetPresets
      : PRISM_PRESETS;
  const htPresetsList =
    settings.htPresets && settings.htPresets.length > 0
      ? settings.htPresets
      : DEFAULT_HT_PRESETS;
  const pointPrefixList =
    settings.pointPrefixPresets && settings.pointPrefixPresets.length > 0
      ? settings.pointPrefixPresets
      : DEFAULT_POINT_PREFIX_PRESETS;
  const featureCodesList =
    settings.featureCodes && settings.featureCodes.length > 0
      ? settings.featureCodes
      : FEATURE_CODES;
  const codePrefixLinks = settings.codePrefixLinks ?? {};
  const linkCodePrefixEnabled = settings.linkCodePrefixEnabled ?? true;
  const radialKindsList =
    settings.radialPointKinds && settings.radialPointKinds.length > 0
      ? settings.radialPointKinds
      : DEFAULT_RADIAL_POINT_KINDS;

  const flashPresetNotice = (msg: string) => {
    setPresetSavedMsg(msg);
    window.setTimeout(() => setPresetSavedMsg((curr) => (curr === msg ? null : curr)), 2400);
  };

  return (
    <div className="h-full flex flex-col bg-[#F6F5F0] text-slate-950">
      <div className="bg-white border-b border-slate-200 text-slate-900 px-3 py-2 flex items-center justify-between shrink-0 min-h-[44px]">
        <span className="text-base font-bold">設定・接続</span>
        <span className="text-[11px] text-slate-500 hidden sm:inline">
          音声・補正・プリセット・BTシャッター・TS通信・GIS
        </span>
      </div>

      {/* Category Tabs */}
      <div className="bg-white border-b border-slate-300 px-2 py-1.5 grid grid-cols-4 gap-1.5 shrink-0 text-[10.5px] sm:text-[11px] font-bold">
        {(
          [
            {id: 'sound', label: '音・音声', Icon: IconSettingsSound},
            {id: 'style', label: '許容・補正', Icon: IconSettingsTolerance},
            {id: 'presets', label: 'プリセット', Icon: IconSettingsPresets},
            {id: 'shutter', label: 'BTシャッター', Icon: IconSettingsShutter},
            {id: 'ts', label: 'TS通信(S5)', Icon: IconSettingsTs},
            {
              id: 'gis',
              label: gisLayers.length > 0 ? `GIS(${gisLayers.length})` : 'GISデータ',
              Icon: IconSettingsGis,
            },
            {id: 'analyzer', label: 'ログ解析', Icon: IconSettingsAnalyzer},
            {id: 'kotlin', label: 'Kotlinソース', Icon: IconSettingsKotlin},
          ] as const
        ).map(({id, label, Icon}) => (
          <button
            key={id}
            type="button"
            onClick={() => setSection(id)}
            className={`min-h-[42px] px-1.5 rounded-xl whitespace-nowrap transition-colors border-2 flex items-center justify-center gap-1 ${
              section === id
                ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 font-extrabold shadow-xs'
                : 'bg-white border-amber-200/80 text-slate-700 hover:bg-[#FEFCE8]'
            }`}
          >
            <Icon className="w-5 h-5 shrink-0" />
            <span className="truncate">{label}</span>
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {/* 1. 音・音声設定 */}
        {section === 'sound' && (
          <div className="space-y-3">
            <div className="bg-white rounded-lg border border-slate-300 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-slate-200">
                <div className="flex items-center gap-2 text-sm font-bold text-[#92400E]">
                  <Volume2 className="w-4 h-4 text-[#B45309]" />
                  <span>音・音声設定</span>
                </div>
                <span className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[10.5px] font-bold text-emerald-700">
                  変更は即時反映されます
                </span>
              </div>

              {/* 音量・音声調整設定 */}
              <div className="rounded-lg bg-[#FEFCE8] border border-amber-200 p-3 space-y-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-extrabold text-[#92400E]">音量・音声ガイド調整</span>
                  <span className="text-[10.5px] text-slate-600">
                    ※端末のメディア音量もあわせて調整できます
                  </span>
                </div>

                {/* 機械音・効果音 音量 */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-800">機械音・効果音 音量</span>
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono font-extrabold text-sm text-[#92400E] min-w-[44px] text-right">
                        {getBeepVolumePct(soundDraft)}%
                      </span>
                      <button
                        type="button"
                        onClick={() => playEffectPreview('measureSuccess', soundDraft, true)}
                        className="min-h-[32px] px-2.5 rounded-lg border border-[#CA8A04] bg-white hover:bg-amber-50 text-[#92400E] font-bold text-[11px] flex items-center gap-1"
                      >
                        <Play className="w-3 h-3 fill-current" />
                        <span>テスト</span>
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => applySoundUpdate({...soundDraft, beepVolume: 0})}
                      title="消音 (0%)"
                      className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${
                        getBeepVolumePct(soundDraft) === 0
                          ? 'bg-red-100 border-red-300 text-red-700'
                          : 'bg-white border-slate-300 text-slate-600'
                      }`}
                    >
                      <VolumeX className="w-4 h-4" />
                    </button>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={getBeepVolumePct(soundDraft)}
                      onChange={(e) =>
                        applySoundUpdate({...soundDraft, beepVolume: Number(e.target.value)})
                      }
                      onPointerUp={() => playEffectPreview('uiTap', soundDraft, true)}
                      className="flex-1 h-2 accent-[#CA8A04] cursor-pointer"
                    />
                    <div className="flex items-center gap-1 shrink-0">
                      {[30, 60, 80, 100].map((v) => (
                        <button
                          key={v}
                          type="button"
                          onClick={() => {
                            const next = {...soundDraft, beepVolume: v};
                            applySoundUpdate(next);
                            playEffectPreview('uiTap', next, true);
                          }}
                          className={`h-7 px-1.5 rounded border text-[10px] font-mono font-bold ${
                            getBeepVolumePct(soundDraft) === v
                              ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                              : 'bg-white border-slate-300 text-slate-700'
                          }`}
                        >
                          {v}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* 音声ガイド 音量 */}
                <div className="space-y-1.5 pt-2 border-t border-amber-200/80">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-800">音声ガイド 音量</span>
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono font-extrabold text-sm text-[#92400E] min-w-[44px] text-right">
                        {getVoiceVolumePct(soundDraft)}%
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          playVoicePhrasePreview(
                            'vol_test_voice',
                            '音声ガイドの音量をテストしています',
                            soundDraft
                          )
                        }
                        className="min-h-[32px] px-2.5 rounded-lg border border-[#CA8A04] bg-white hover:bg-amber-50 text-[#92400E] font-bold text-[11px] flex items-center gap-1"
                      >
                        <Play className="w-3 h-3 fill-current" />
                        <span>テスト</span>
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        stopAllSpeech();
                        applySoundUpdate({...soundDraft, voiceVolume: 0});
                      }}
                      title="消音 (0%)"
                      className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${
                        getVoiceVolumePct(soundDraft) === 0
                          ? 'bg-red-100 border-red-300 text-red-700'
                          : 'bg-white border-slate-300 text-slate-600'
                      }`}
                    >
                      <VolumeX className="w-4 h-4" />
                    </button>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={getVoiceVolumePct(soundDraft)}
                      onChange={(e) =>
                        applySoundUpdate({...soundDraft, voiceVolume: Number(e.target.value)})
                      }
                      onPointerUp={() =>
                        playVoicePhrasePreview('vol_slider_voice', '音声テストです', soundDraft)
                      }
                      onKeyUp={() =>
                        playVoicePhrasePreview('vol_slider_voice', '音声テストです', soundDraft)
                      }
                      className="flex-1 h-2 accent-[#CA8A04] cursor-pointer"
                    />
                    <div className="flex items-center gap-1 shrink-0">
                      {[30, 60, 80, 100].map((v) => (
                        <button
                          key={v}
                          type="button"
                          onClick={() => {
                            const next = {...soundDraft, voiceVolume: v};
                            applySoundUpdate(next);
                            playVoicePhrasePreview('vol_preset_voice', 'テストです', next);
                          }}
                          className={`h-7 px-1.5 rounded border text-[10px] font-mono font-bold ${
                            getVoiceVolumePct(soundDraft) === v
                              ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                              : 'bg-white border-slate-300 text-slate-700'
                          }`}
                        >
                          {v}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* 音声ガイド 話す速さ (速度) */}
                <div className="space-y-1.5 pt-2 border-t border-amber-200/80">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-800">音声ガイド 話す速さ</span>
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono font-extrabold text-sm text-[#92400E] min-w-[48px] text-right">
                        ×{getVoiceRate(soundDraft).toFixed(2)}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          playVoicePhrasePreview(
                            'rate_test_voice',
                            '話す速さをテストしています。許容範囲内です。',
                            soundDraft
                          )
                        }
                        className="min-h-[32px] px-2.5 rounded-lg border border-[#CA8A04] bg-white hover:bg-amber-50 text-[#92400E] font-bold text-[11px] flex items-center gap-1"
                      >
                        <Play className="w-3 h-3 fill-current" />
                        <span>テスト</span>
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="range"
                      min={0.6}
                      max={1.6}
                      step={0.05}
                      value={getVoiceRate(soundDraft)}
                      onChange={(e) =>
                        applySoundUpdate({...soundDraft, voiceRate: Number(e.target.value)})
                      }
                      onPointerUp={() =>
                        playVoicePhrasePreview('rate_slider_voice', '記録しました', soundDraft)
                      }
                      onKeyUp={() =>
                        playVoicePhrasePreview('rate_slider_voice', '記録しました', soundDraft)
                      }
                      className="flex-1 h-2 accent-[#CA8A04] cursor-pointer"
                    />
                    <div className="flex items-center gap-1 shrink-0">
                      {[
                        {val: 0.8, label: '遅'},
                        {val: 1.05, label: '標準'},
                        {val: 1.25, label: '速'},
                        {val: 1.45, label: '早'},
                      ].map((p) => (
                        <button
                          key={p.val}
                          type="button"
                          onClick={() => {
                            const next = {...soundDraft, voiceRate: p.val};
                            applySoundUpdate(next);
                            playVoicePhrasePreview('rate_preset_voice', 'P101、記録しました', next);
                          }}
                          className={`h-7 px-2 rounded border text-[10px] font-bold ${
                            Math.abs(getVoiceRate(soundDraft) - p.val) < 0.03
                              ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                              : 'bg-white border-slate-300 text-slate-700'
                          }`}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* 音声ガイド 声の高さ (ピッチ) */}
                <div className="space-y-1.5 pt-2 border-t border-amber-200/80">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-800">音声ガイド 声の高さ</span>
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono font-extrabold text-sm text-[#92400E] min-w-[48px] text-right">
                        ×{getVoicePitch(soundDraft).toFixed(2)}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          playVoicePhrasePreview(
                            'pitch_test_voice',
                            '声の高さをテストしています',
                            soundDraft
                          )
                        }
                        className="min-h-[32px] px-2.5 rounded-lg border border-[#CA8A04] bg-white hover:bg-amber-50 text-[#92400E] font-bold text-[11px] flex items-center gap-1"
                      >
                        <Play className="w-3 h-3 fill-current" />
                        <span>テスト</span>
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="range"
                      min={0.7}
                      max={1.4}
                      step={0.05}
                      value={getVoicePitch(soundDraft)}
                      onChange={(e) =>
                        applySoundUpdate({...soundDraft, voicePitch: Number(e.target.value)})
                      }
                      onPointerUp={() =>
                        playVoicePhrasePreview('pitch_slider_voice', '記録しました', soundDraft)
                      }
                      onKeyUp={() =>
                        playVoicePhrasePreview('pitch_slider_voice', '記録しました', soundDraft)
                      }
                      className="flex-1 h-2 accent-[#CA8A04] cursor-pointer"
                    />
                    <div className="flex items-center gap-1 shrink-0">
                      {[
                        {val: 0.85, label: '低め'},
                        {val: 1.0, label: '標準'},
                        {val: 1.2, label: '高め'},
                      ].map((p) => (
                        <button
                          key={p.val}
                          type="button"
                          onClick={() => {
                            const next = {...soundDraft, voicePitch: p.val};
                            applySoundUpdate(next);
                            playVoicePhrasePreview('pitch_preset_voice', '記録しました', next);
                          }}
                          className={`h-7 px-2 rounded border text-[10px] font-bold ${
                            Math.abs(getVoicePitch(soundDraft) - p.val) < 0.03
                              ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                              : 'bg-white border-slate-300 text-slate-700'
                          }`}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* バイブレーション */}
                <div className="space-y-1.5 pt-2 border-t border-amber-200/80">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-bold text-slate-800">バイブレーション (振動)</span>
                      <p className="text-[10.5px] text-slate-500">
                        ボタン操作・観測記録・測設許容範囲・プリズム捕捉時に振動します
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          const next = {...soundDraft, vibrationEnabled: true};
                          applySoundUpdate(next);
                          vibrateDevice([45, 35, 75], next, true);
                        }}
                        className={`min-h-[34px] px-3 rounded-lg border font-bold text-xs transition-colors ${
                          isVibrationEnabled(soundDraft)
                            ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                            : 'bg-white border-slate-300 text-slate-600'
                        }`}
                      >
                        ON
                      </button>
                      <button
                        type="button"
                        onClick={() => applySoundUpdate({...soundDraft, vibrationEnabled: false})}
                        className={`min-h-[34px] px-3 rounded-lg border font-bold text-xs transition-colors ${
                          !isVibrationEnabled(soundDraft)
                            ? 'bg-slate-800 border-slate-900 text-white'
                            : 'bg-white border-slate-300 text-slate-600'
                        }`}
                      >
                        OFF
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const ok = vibrateDevice(
                            [55, 40, 95],
                            {...soundDraft, vibrationEnabled: true},
                            true
                          );
                          setSoundPreviewNotice(
                            ok
                              ? '振動テストを実行しました'
                              : 'このブラウザ／端末ではバイブレーション非対応の可能性があります（Android端末でお試しください）'
                          );
                        }}
                        className="min-h-[34px] px-2.5 rounded-lg border border-[#CA8A04] bg-white hover:bg-amber-50 text-[#92400E] font-bold text-[11px] flex items-center gap-1"
                      >
                        <Play className="w-3 h-3 fill-current" />
                        <span>振動テスト</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {(
                [
                  {key: 'uiTap', label: '通常操作音'},
                  {key: 'measuringTone', label: '測距中の音 (測距ビープ)'},
                  {key: 'measureSuccess', label: '測定・保存・接続完了'},
                  {key: 'errorAlert', label: 'エラー・測距ミス・接続切れ'},
                  {key: 'originComplete', label: '原点確定・観測終了'},
                ] as const
              ).map((row) => {
                const curVal =
                  row.key === 'measuringTone'
                    ? soundDraft.measuringTone ?? 'beep'
                    : soundDraft[row.key];
                return (
                  <div
                    key={row.key}
                    className="py-2.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                  >
                    <span className="font-bold text-slate-800">{row.label}</span>
                    <div className="flex items-center gap-3 shrink-0">
                      <label className="min-h-[36px] flex items-center gap-1.5 cursor-pointer px-1">
                        <input
                          type="radio"
                          checked={curVal === 'none'}
                          onChange={() => applySoundUpdate({...soundDraft, [row.key]: 'none'})}
                          className="w-4 h-4 accent-[#CA8A04]"
                        />
                        <span>音なし</span>
                      </label>
                      <label className="min-h-[36px] flex items-center gap-1.5 cursor-pointer px-1">
                        <input
                          type="radio"
                          checked={curVal === 'beep'}
                          onChange={() => {
                            const nextDraft = {...soundDraft, [row.key]: 'beep' as const};
                            applySoundUpdate(nextDraft);
                            playEffectPreview(row.key, nextDraft, true);
                          }}
                          className="w-4 h-4 accent-[#CA8A04]"
                        />
                        <span>機械音</span>
                      </label>
                      <button
                        type="button"
                        onClick={() => playEffectPreview(row.key, soundDraft, false)}
                        className={`min-h-[34px] px-2.5 rounded-lg border font-bold text-[11px] flex items-center gap-1 transition-colors ${
                          playingPreviewId === `effect_${row.key}`
                            ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                            : 'bg-amber-50 hover:bg-amber-100 border-amber-300 text-[#92400E]'
                        }`}
                      >
                        <Play className="w-3 h-3 fill-current" />
                        <span>試聴</span>
                      </button>
                    </div>
                  </div>
                );
              })}

              {/* 声の選択 & 端末音声エンジン */}
              <div className="py-2.5 border-b border-slate-200 space-y-2 text-xs">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <span className="font-bold text-slate-800">声の選択</span>
                  <div className="flex flex-wrap items-center gap-3">
                    {(
                      [
                        {id: 'female', label: '女性声'},
                        {id: 'male', label: '男性声'},
                      ] as const
                    ).map((g) => (
                      <label key={g.id} className="min-h-[36px] flex items-center gap-1.5 cursor-pointer px-1">
                        <input
                          type="radio"
                          checked={soundDraft.voiceGender === g.id}
                          onChange={() => {
                            const nextDraft = {...soundDraft, voiceGender: g.id as VoiceGender};
                            applySoundUpdate(nextDraft);
                            playVoicePhrasePreview('voice_gender_test', '記録しました', nextDraft);
                          }}
                          className="w-4 h-4 accent-[#CA8A04]"
                        />
                        <span>{g.label}</span>
                      </label>
                    ))}
                    <button
                      type="button"
                      onClick={() =>
                        playVoicePhrasePreview('voice_gender_test', '記録しました', soundDraft)
                      }
                      className="min-h-[36px] px-3 rounded-lg border border-[#CA8A04] bg-amber-50 hover:bg-amber-100 text-[#92400E] font-bold flex items-center gap-1"
                    >
                      <Play className="w-3 h-3 fill-current" />
                      <span>音声テスト</span>
                    </button>
                  </div>
                </div>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
                  <span className="font-bold text-slate-600 text-[11px]">
                    端末の日本語音声 ({availableJaVoices.length}種検出)
                  </span>
                  <select
                    aria-label="日本語音声エンジン"
                    value={getVoiceName(soundDraft)}
                    onChange={(e) => {
                      const nextDraft = {...soundDraft, voiceName: e.target.value};
                      applySoundUpdate(nextDraft);
                      playVoicePhrasePreview('voice_engine_test', '音声を切り替えました', nextDraft);
                    }}
                    className="h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-slate-800 font-bold text-xs max-w-full sm:max-w-[280px]"
                  >
                    <option value="auto">自動（声の選択におまかせ）</option>
                    {availableJaVoices.map((v) => (
                      <option key={v.name} value={v.name}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {renderVoiceRow(
                '測設距離案内',
                soundDraft.stakeDistanceGuide,
                (v) => applySoundUpdate({...soundDraft, stakeDistanceGuide: v}),
                'stakeDistanceGuide',
                '許容範囲内です。打設位置です。'
              )}
              {renderVoiceRow(
                '観測・記録',
                soundDraft.observeRecordGuide,
                (v) => applySoundUpdate({...soundDraft, observeRecordGuide: v}),
                'observeRecordGuide',
                'P101、記録しました'
              )}
              {renderVoiceRow(
                '原点移動・対辺測定',
                soundDraft.originTieGuide,
                (v) => applySoundUpdate({...soundDraft, originTieGuide: v}),
                'originTieGuide',
                '水平角をゼロにセットしました'
              )}
              {renderVoiceRow(
                '接続・追尾・機器状態',
                soundDraft.connectionGuide ?? 'voice',
                (v) => applySoundUpdate({...soundDraft, connectionGuide: v}),
                'connectionGuide',
                'トリンブルS5の応答を確認しました'
              )}

              {soundPreviewNotice && (
                <div className="px-2.5 py-1.5 rounded-lg bg-amber-50 border border-amber-300 text-[#92400E] font-bold text-[11px]">
                  {soundPreviewNotice}
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-2">
                <button
                  type="button"
                  disabled={!isSoundChangedFromBaseline}
                  onClick={() => {
                    stopSequentialPreview();
                    applySoundUpdate(soundBaselineRef.current);
                    setSoundSavedMsg('変更前の設定に戻しました');
                    window.setTimeout(() => setSoundSavedMsg(null), 1800);
                  }}
                  className="min-h-[44px] rounded-lg border border-slate-300 bg-[#E5E7EB] font-bold text-xs sm:text-sm disabled:opacity-50"
                >
                  変更前に戻す
                </button>
                <button
                  type="button"
                  onClick={() => {
                    stopSequentialPreview();
                    const resetVal: SoundSettings = {
                      uiTap: 'beep',
                      measuringTone: 'beep',
                      measureSuccess: 'beep',
                      errorAlert: 'beep',
                      originComplete: 'beep',
                      voiceGender: 'female',
                      stakeDistanceGuide: 'voice',
                      observeRecordGuide: 'voice',
                      originTieGuide: 'voice',
                      connectionGuide: 'voice',
                      beepVolume: 80,
                      voiceVolume: 100,
                      voiceRate: 1.05,
                      voicePitch: 1.0,
                      voiceName: 'auto',
                      vibrationEnabled: true,
                    };
                    applySoundUpdate(resetVal);
                    playVoicePhrasePreview('voice_reset_test', '標準設定に戻しました', resetVal);
                  }}
                  className="min-h-[44px] rounded-lg border border-slate-300 bg-white hover:bg-slate-50 font-bold text-xs sm:text-sm text-slate-700"
                >
                  標準に戻す
                </button>
                <button
                  type="button"
                  onClick={handleSaveSound}
                  className="col-span-2 sm:col-span-1 min-h-[44px] rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold text-sm"
                >
                  設定確定
                </button>
              </div>

              {soundSavedMsg && (
                <div className="flex items-center gap-1.5 text-emerald-700 font-bold text-xs pt-1">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{soundSavedMsg}</span>
                </div>
              )}
            </div>

            {/* 全音声・効果音 一覧試聴パネル */}
            <div className="bg-white rounded-lg border border-slate-300 p-3.5 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200">
                <div>
                  <div className="text-sm font-bold text-[#92400E]">
                    全音声・効果音 一覧確認
                  </div>
                  <div className="text-[11px] text-slate-500">
                    「音なし」に設定中の項目も含め、アプリ内の全効果音・全音声ガイドを現在の音量で試聴できます
                  </div>
                </div>
                <button
                  type="button"
                  onClick={startSequentialPreview}
                  className={`min-h-[38px] px-3 rounded-lg border font-extrabold text-xs flex items-center gap-1.5 transition-colors ${
                    isPlayingAllSounds
                      ? 'bg-red-600 border-red-700 text-white'
                      : 'bg-[#FACC15] hover:bg-[#EAB308] border-[#CA8A04] text-slate-950'
                  }`}
                >
                  {isPlayingAllSounds ? (
                    <>
                      <Square className="w-3.5 h-3.5 fill-current" />
                      <span>連続試聴を停止</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>全て順番に再生</span>
                    </>
                  )}
                </button>
              </div>

              {soundPreviewNotice && (
                <div className="px-2.5 py-1.5 rounded-lg bg-amber-50 border border-amber-300 text-[#92400E] font-bold text-[11px]">
                  {soundPreviewNotice}
                </div>
              )}

              {/* 機械音（効果音）一覧 */}
              <div className="space-y-1.5">
                <div className="font-extrabold text-slate-700 text-[11px] flex items-center justify-between">
                  <span>機械音・効果音（全{SOUND_EFFECT_PREVIEW_LIST.length}種）</span>
                  <span className="font-mono text-[#92400E]">
                    音量 {getBeepVolumePct(soundDraft)}%
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {SOUND_EFFECT_PREVIEW_LIST.map((ef) => {
                    const active = playingPreviewId === `effect_${ef.id}`;
                    return (
                      <button
                        key={ef.id}
                        type="button"
                        onClick={() => {
                          stopSequentialPreview(isPlayingAllSounds);
                          playEffectPreview(ef.id, soundDraft, true);
                        }}
                        className={`min-h-[44px] px-2.5 py-1.5 rounded-lg border text-left flex items-center justify-between gap-2 transition-colors ${
                          active
                            ? 'bg-[#FEF08A] border-[#CA8A04] text-slate-950'
                            : 'bg-slate-50 hover:bg-amber-50 border-slate-300 text-slate-800'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-xs truncate">{ef.label}</div>
                          <div className="text-[10px] text-slate-500 truncate">{ef.desc}</div>
                        </div>
                        <span className="shrink-0 w-7 h-7 rounded-full bg-white border border-amber-300 flex items-center justify-center text-[#92400E]">
                          <Play className="w-3.5 h-3.5 fill-current" />
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 音声ガイド（全フレーズ一覧） */}
              <div className="space-y-2.5 pt-2 border-t border-slate-200">
                <div className="font-extrabold text-slate-700 text-[11px] flex items-center justify-between">
                  <span>
                    音声ガイド 全フレーズ（全{VOICE_GUIDE_PREVIEW_LIST.length}種 /{' '}
                    {soundDraft.voiceGender === 'male' ? '男性声' : '女性声'}）
                  </span>
                  <span className="font-mono text-[#92400E]">
                    音量 {getVoiceVolumePct(soundDraft)}%
                  </span>
                </div>

                {(
                  [
                    {cat: 'stakeDistanceGuide', title: '測設距離案内'},
                    {cat: 'observeRecordGuide', title: '観測・記録'},
                    {cat: 'originTieGuide', title: '原点移動・対辺測定'},
                    {cat: 'connectionGuide', title: '接続・追尾・機器状態'},
                  ] as const
                ).map(({cat, title}) => {
                  const items = VOICE_GUIDE_PREVIEW_LIST.filter((v) => v.category === cat);
                  return (
                    <div key={cat} className="rounded-lg border border-slate-200 bg-slate-50/70 p-2 space-y-1.5">
                      <div className="flex items-center justify-between gap-2 px-1">
                        <span className="font-bold text-[11px] text-slate-700">
                          {title} ({items.length})
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            stopSequentialPreview(isPlayingAllSounds);
                            previewVoiceCategoryRow(cat, 'beep', '', soundDraft);
                          }}
                          className="h-7 px-2 rounded border border-slate-300 bg-white hover:bg-amber-50 text-[10.5px] font-bold text-slate-700 flex items-center gap-1"
                        >
                          <Play className="w-2.5 h-2.5 fill-current" />
                          <span>機械音版を確認</span>
                        </button>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        {items.map((item) => {
                          const active = playingPreviewId === item.id;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => {
                                stopSequentialPreview(false);
                                playVoicePhrasePreview(item.id, item.phrase, soundDraft);
                              }}
                              className={`min-h-[44px] px-2.5 py-1.5 rounded-lg border text-left flex items-center justify-between gap-2 transition-colors ${
                                active
                                  ? 'bg-[#FEF08A] border-[#CA8A04] text-slate-950'
                                  : 'bg-white hover:bg-amber-50 border-slate-300 text-slate-800'
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="font-bold text-[11px] text-[#92400E] truncate">
                                  {item.label}
                                </div>
                                <div className="text-[11px] text-slate-700 truncate">
                                  「{item.phrase}」
                                </div>
                              </div>
                              <span className="shrink-0 w-7 h-7 rounded-full bg-amber-50 border border-amber-300 flex items-center justify-center text-[#92400E]">
                                <Play className="w-3.5 h-3.5 fill-current" />
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* 2. 表示スタイル & 気象・補正・許容値 */}
        {section === 'style' && (
          <div className="space-y-3">
            {/* 気象・大気補正 & 球差気差補正 */}
            <div className="bg-white rounded-lg border border-slate-300 p-3.5 space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-[#92400E]">気象・大気補正 (PPM) / 球差・気差補正</span>
                <span className="px-2 py-0.5 rounded bg-amber-50 border border-amber-300 font-mono font-extrabold text-[#92400E]">
                  {previewPpm >= 0 ? `+${previewPpm.toFixed(1)}` : previewPpm.toFixed(1)} ppm
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div>
                  <label className="block font-bold text-slate-600 mb-1">気温 (°C)</label>
                  <input
                    type="number"
                    step="0.5"
                    value={tempInput}
                    onChange={(e) => setTempInput(e.target.value)}
                    className="w-full h-10 px-2.5 rounded border border-slate-300 font-mono font-bold text-right"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">気圧 (hPa)</label>
                  <input
                    type="number"
                    step="0.5"
                    value={pressInput}
                    onChange={(e) => setPressInput(e.target.value)}
                    className="w-full h-10 px-2.5 rounded border border-slate-300 font-mono font-bold text-right"
                  />
                </div>
                <div className="flex items-end">
                  <button
                    type="button"
                    onClick={() => {
                      onUpdateSettings({tempC: parsedTemp, pressureHpa: parsedPress});
                      onSetAtmosphere(parsedTemp, parsedPress);
                      playSuccessBeep(settings.sound);
                      setAtmSavedMsg(`気象補正 (${parsedTemp.toFixed(1)}°C / ${parsedPress.toFixed(1)}hPa / PPM ${previewPpm.toFixed(1)}) を適用しました`);
                      window.setTimeout(() => setAtmSavedMsg(null), 2600);
                    }}
                    className="w-full min-h-[40px] rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold"
                  >
                    気象・PPMを適用
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-200">
                <label className="flex items-center gap-2 font-bold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.curvatureRefraction ?? true}
                    onChange={(e) =>
                      onUpdateSettings({curvatureRefraction: e.target.checked})
                    }
                    className="w-4 h-4 accent-[#CA8A04]"
                  />
                  <span>球差・気差補正を有効にする (k=0.13)</span>
                </label>
                <span className="text-[11px] font-mono text-slate-500">
                  適用中: {telemetry.tempC.toFixed(1)}°C / {telemetry.pressureHpa.toFixed(1)}hPa
                </span>
              </div>
              {atmSavedMsg && (
                <div className="text-[11px] font-bold text-emerald-700 flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>{atmSavedMsg}</span>
                </div>
              )}
            </div>

            <div className="bg-white rounded-lg border border-slate-300 p-3.5 space-y-2.5 text-xs">
              <div className="text-sm font-bold text-[#92400E]">既定の背景地図（現場マップ・測設）</div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 font-bold">
                {BACKGROUND_MAP_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdateSettings({backgroundMap: opt.id as BackgroundMapType})}
                    className={`min-h-[42px] px-2 rounded-lg border text-center transition-colors ${
                      settings.backgroundMap === opt.id
                        ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 font-extrabold'
                        : 'bg-slate-50 border-slate-300 text-slate-700'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div className="pt-2.5 mt-2 border-t border-slate-200 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-extrabold text-slate-800">
                    <Download className="w-3.5 h-3.5 text-[#B45309]" />
                    <span>オフライン地図キャッシュ</span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                        isOnline
                          ? 'bg-emerald-100 text-emerald-700'
                          : 'bg-amber-100 text-amber-900'
                      }`}
                    >
                      {isOnline ? 'オンライン' : 'オフライン'}
                    </span>
                  </div>
                  <span className="font-mono text-[11px] font-bold text-slate-600">
                    保存済 {offlineStats.count}枚 ({formatBytesCompact(offlineStats.totalBytes)})
                  </span>
                </div>

                <label className="flex items-center justify-between font-bold text-slate-700 cursor-pointer">
                  <span>閲覧した背景地図を自動でオフライン保存する</span>
                  <input
                    type="checkbox"
                    checked={offlineAutoCache}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setOfflineAutoCache(next);
                      setAutoCacheEnabled(next);
                    }}
                    className="w-4 h-4 accent-[#CA8A04]"
                  />
                </label>

                <div className="flex flex-wrap items-center gap-1.5">
                  <div className="flex items-center gap-1">
                    {([250, 500, 1000] as const).map((r) => (
                      <button
                        key={r}
                        type="button"
                        disabled={offlineBusy}
                        onClick={() => setOfflineRadiusM(r)}
                        className={`h-9 px-2.5 rounded-lg border text-[11px] font-bold ${
                          offlineRadiusM === r
                            ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                            : 'bg-slate-50 border-slate-300 text-slate-700'
                        }`}
                      >
                        {r >= 1000 ? '1km' : `${r}m`}
                      </button>
                    ))}
                  </div>

                  {!offlineBusy ? (
                    <button
                      type="button"
                      disabled={!isOnline || settings.backgroundMap === 'grid'}
                      onClick={async () => {
                        const geo = planeRectToLatLon(stationX, stationY, zone);
                        const maxZ = MAX_TILE_ZOOM_BY_TYPE[settings.backgroundMap] ?? 18;
                        const minZ = Math.max(10, maxZ - 4);
                        const est = estimatePrefetchTiles({
                          mapType: settings.backgroundMap,
                          centerLat: geo.lat,
                          centerLon: geo.lon,
                          radiusMeters: offlineRadiusM,
                          minZoom: minZ,
                          maxZoom: maxZ,
                        });
                        if (est.length === 0) return;
                        const ctrl = new AbortController();
                        offlineAbortRef.current = ctrl;
                        setOfflineBusy(true);
                        setOfflineMsg(null);
                        setOfflineProgress({
                          done: 0,
                          total: est.length,
                          downloaded: 0,
                          skipped: 0,
                          failed: 0,
                        });
                        const res = await prefetchTileArea({
                          mapType: settings.backgroundMap,
                          centerLat: geo.lat,
                          centerLon: geo.lon,
                          radiusMeters: offlineRadiusM,
                          minZoom: minZ,
                          maxZoom: maxZ,
                          signal: ctrl.signal,
                          onProgress: (p) => setOfflineProgress(p),
                        });
                        setOfflineBusy(false);
                        offlineAbortRef.current = null;
                        const stats = await getOfflineTileCacheStats();
                        setOfflineStats(stats);
                        setOfflineMsg(
                          ctrl.signal.aborted
                            ? `中断しました (新規 ${res.downloaded}枚)`
                            : `現在の現場周辺(${offlineRadiusM >= 1000 ? '1km' : `${offlineRadiusM}m`})を保存: 新規 ${res.downloaded}枚 / 既存 ${res.skipped}枚`
                        );
                      }}
                      className="flex-1 min-h-[38px] px-3 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] disabled:opacity-45 border border-[#CA8A04] text-slate-950 font-extrabold flex items-center justify-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>器械点周辺をオフライン保存</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => offlineAbortRef.current?.abort()}
                      className="flex-1 min-h-[38px] px-3 rounded-lg bg-red-600 text-white font-bold flex items-center justify-center gap-1"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>
                        中断 ({offlineProgress?.done ?? 0}/{offlineProgress?.total ?? 0})
                      </span>
                    </button>
                  )}

                  {offlineStats.count > 0 && !offlineBusy && (
                    <button
                      type="button"
                      onClick={async () => {
                        await clearOfflineTileCache();
                        const stats = await getOfflineTileCacheStats();
                        setOfflineStats(stats);
                        setOfflineMsg('オフライン地図キャッシュを削除しました');
                      }}
                      className="min-h-[38px] px-3 rounded-lg bg-slate-100 hover:bg-red-50 border border-slate-300 text-red-600 font-bold"
                    >
                      削除
                    </button>
                  )}
                </div>

                {offlineBusy && offlineProgress && offlineProgress.total > 0 && (
                  <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
                    <div
                      className="h-full bg-[#CA8A04] transition-all"
                      style={{
                        width: `${Math.min(
                          100,
                          Math.round((offlineProgress.done / offlineProgress.total) * 100)
                        )}%`,
                      }}
                    />
                  </div>
                )}

                {offlineMsg && (
                  <div className="px-2.5 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold text-[11px]">
                    {offlineMsg}
                  </div>
                )}
              </div>
            </div>

            <div className="bg-white rounded-lg border border-slate-300 p-3.5 space-y-3 text-xs">
              <div className="flex items-center gap-2 text-sm font-bold text-[#92400E]">
                <Sliders className="w-4 h-4 text-[#B45309]" />
                <span>許容値・観測共通設定</span>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-bold text-slate-600 mb-1">測設 水平許容差 (mm)</label>
                  <input
                    type="number"
                    value={settings.stakeToleranceMm}
                    onChange={(e) =>
                      onUpdateSettings({
                        stakeToleranceMm: Math.max(1, Number(e.target.value) || 10),
                      })
                    }
                    className="w-full h-10 px-2.5 rounded border border-slate-300 font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">検測 公差 (mm)</label>
                  <input
                    type="number"
                    value={settings.inspectToleranceMm}
                    onChange={(e) =>
                      onUpdateSettings({
                        inspectToleranceMm: Math.max(1, Number(e.target.value) || 10),
                      })
                    }
                    className="w-full h-10 px-2.5 rounded border border-slate-300 font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">座標表示小数桁</label>
                  <select
                    value={settings.coordDecimals}
                    onChange={(e) =>
                      onUpdateSettings({coordDecimals: Number(e.target.value) === 4 ? 4 : 3})
                    }
                    className="w-full h-10 px-2 rounded border border-slate-300 font-bold"
                  >
                    <option value={3}>小数 3桁 (0.001m)</option>
                    <option value={4}>小数 4桁 (0.0001m)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">
                    チルト許容範囲 (±{formatTiltDMS(settings.tiltToleranceSec ?? 30, false)})
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={360}
                    value={settings.tiltToleranceSec ?? 30}
                    onChange={(e) =>
                      onUpdateSettings({
                        tiltToleranceSec: Math.min(
                          360,
                          Math.max(5, Number(e.target.value) || 30)
                        ),
                      })
                    }
                    className="w-full h-10 px-2.5 rounded border border-slate-300 font-mono font-bold"
                  />
                </div>
                <div className="flex items-end col-span-2">
                  <div className="flex flex-wrap gap-1 w-full">
                    {[15, 30, 60, 180, 360].map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => onUpdateSettings({tiltToleranceSec: sec})}
                        className={`flex-1 min-w-[68px] h-10 px-1.5 rounded border font-mono font-bold text-[10.5px] ${
                          (settings.tiltToleranceSec ?? 30) === sec
                            ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 font-extrabold'
                            : 'bg-slate-50 border-slate-300 text-slate-700'
                        }`}
                      >
                        ±{formatTiltDMS(sec, false)}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex items-end col-span-2">
                  <label className="flex items-center gap-2 h-10 font-bold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settings.defaultTwoFace}
                      onChange={(e) => onUpdateSettings({defaultTwoFace: e.target.checked})}
                      className="w-4 h-4 accent-[#CA8A04]"
                    />
                    <span>対回観測デフォルト</span>
                  </label>
                </div>
              </div>
              <div className="text-[11px] text-slate-500">
                チルト（傾斜）が設定範囲（現在 ±{formatTiltDMS(settings.tiltToleranceSec ?? 30, false)}）または補償限界を超えるとエラー通知を出します。
              </div>

              <div className="pt-2.5 border-t border-slate-200 space-y-1.5">
                <div className="font-bold text-slate-700">観測結果確認画面の動作</div>
                <div className="grid grid-cols-2 gap-2 font-bold">
                  <button
                    type="button"
                    onClick={() => onUpdateSettings({obsResultAutoClose1s: false})}
                    className={`min-h-[42px] px-2 rounded-lg border text-center transition-colors ${
                      !settings.obsResultAutoClose1s
                        ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 font-extrabold'
                        : 'bg-slate-50 border-slate-300 text-slate-700'
                    }`}
                  >
                    OK・再観測ボタンあり
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateSettings({obsResultAutoClose1s: true})}
                    className={`min-h-[42px] px-2 rounded-lg border text-center transition-colors ${
                      settings.obsResultAutoClose1s
                        ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 font-extrabold'
                        : 'bg-slate-50 border-slate-300 text-slate-700'
                    }`}
                  >
                    1秒表示で自動消去
                  </button>
                </div>
              </div>
            </div>

            {/* 画面固定・誤操作防止 (Android) */}
            <div className="bg-white rounded-lg border border-slate-300 p-3.5 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-bold text-[#92400E]">
                  <ShieldCheck className="w-4 h-4 text-[#B45309]" />
                  <span>画面固定・誤操作防止</span>
                </div>
                {TrimbleS5Driver.isAndroidNative() ? (
                  <span
                    className={`px-2 py-0.5 rounded font-bold text-[11px] border ${
                      isScreenPinned
                        ? 'bg-emerald-100 border-emerald-400 text-emerald-900'
                        : 'bg-slate-100 border-slate-300 text-slate-700'
                    }`}
                  >
                    {isScreenPinned ? '画面固定中' : '通常モード'}
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-300 font-bold text-[11px] text-slate-600">
                    ブラウザ動作中
                  </span>
                )}
              </div>

              <p className="text-[11px] text-slate-600 leading-relaxed">
                測量中の誤タップによるホーム画面や履歴（アプリ切替）への移動を防ぎます。どの画面からでもヘッダー上部の
                <span className="inline-flex items-center px-1 mx-0.5 rounded bg-slate-100 border border-slate-300 font-bold text-slate-800">
                  <Pin className="w-3 h-3 mr-0.5" />
                  ピン
                </span>
                ボタンからワンタップで固定／解除できます。
              </p>

              {TrimbleS5Driver.isAndroidNative() ? (
                <div className="space-y-2.5">
                  <label className="flex items-center justify-between gap-2 font-bold text-slate-700 cursor-pointer py-1">
                    <span>固定時にナビゲーションバーを隠す・画面消灯を防止</span>
                    <input
                      type="checkbox"
                      checked={pinImmersive}
                      onChange={(e) => onTogglePinImmersive?.(e.target.checked)}
                      className="w-4 h-4 accent-[#CA8A04]"
                    />
                  </label>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => onToggleScreenPinning?.()}
                      className={`min-h-[44px] px-3 rounded-lg border font-extrabold flex items-center justify-center gap-1.5 transition-colors ${
                        isScreenPinned
                          ? 'bg-red-50 hover:bg-red-100 border-red-400 text-red-800'
                          : 'bg-[#FACC15] hover:bg-[#EAB308] border-[#CA8A04] text-slate-950'
                      }`}
                    >
                      <Pin className={`w-4 h-4 ${isScreenPinned ? '' : 'fill-slate-950'}`} />
                      <span>{isScreenPinned ? '画面固定を解除する' : '画面固定を開始する'}</span>
                    </button>

                    {onOpenScreenPinSettings && (
                      <button
                        type="button"
                        onClick={onOpenScreenPinSettings}
                        className="min-h-[44px] px-3 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 font-bold"
                      >
                        Android「画面の固定」設定を開く
                      </button>
                    )}
                  </div>

                  <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-950 space-y-1 leading-relaxed">
                    <div className="font-bold">解除方法とご注意</div>
                    <div>
                      ・アプリ内の「画面固定を解除する」またはヘッダーの「固定」ボタンで解除できます。
                    </div>
                    <div>
                      ・Android側操作で解除する場合は、端末の「戻る＋履歴」同時長押し（または画面下端からスワイプして長押し）を行ってください。
                    </div>
                    <div>
                      ・固定できない場合は「Android「画面の固定」設定を開く」からOSの「アプリの固定 / 画面の固定」をONにしてください。
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-950 leading-relaxed">
                    Webブラウザ上では <b>全画面表示・画面消灯防止・戻る/タブ閉じガード</b> が動作します。Android端末のホームキー・履歴キーを完全にロックする場合は <b>Androidアプリ版 (APK)</b> をご利用ください。
                  </div>
                  <button
                    type="button"
                    onClick={() => onToggleScreenPinning?.()}
                    className={`w-full min-h-[42px] px-3 rounded-lg border font-extrabold flex items-center justify-center gap-1.5 transition-colors ${
                      isScreenPinned
                        ? 'bg-red-50 hover:bg-red-100 border-red-400 text-red-800'
                        : 'bg-[#FACC15] hover:bg-[#EAB308] border-[#CA8A04] text-slate-950'
                    }`}
                  >
                    {isScreenPinned ? (
                      <>
                        <Minimize2 className="w-4 h-4" />
                        <span>画面固定（誤操作ガード）を解除</span>
                      </>
                    ) : (
                      <>
                        <Maximize2 className="w-4 h-4" />
                        <span>画面固定（全画面・誤操作ガード）を開始</span>
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* 2.5 ターゲット・目標高・点名等のプリセット設定 */}
        {section === 'presets' && (
          <div className="space-y-3 text-xs">
            {presetSavedMsg && (
              <div className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-300 text-emerald-800 font-bold">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{presetSavedMsg}</span>
              </div>
            )}

            {/* 1) ターゲット（プリズム）プリセット */}
            <div className="bg-white rounded-xl border border-slate-300 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-200">
                <div className="flex items-center gap-2 text-sm font-bold text-[#92400E]">
                  <IconSettingsPresets className="w-5 h-5 shrink-0" />
                  <span>ターゲット（プリズム）プリセット</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onUpdateSettings({targetPresets: PRISM_PRESETS});
                    playUiBeep(settings.sound);
                    flashPresetNotice('ターゲットプリセットを初期値に戻しました');
                  }}
                  className="px-2.5 py-1 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-[11px] font-bold text-slate-700 flex items-center gap-1 whitespace-nowrap"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>初期値に戻す</span>
                </button>
              </div>

              <div className="space-y-2">
                {targetPresetsList.map((tp, idx) => (
                  <div
                    key={tp.id}
                    className="p-2 rounded-lg border border-slate-200 bg-slate-50/70 grid grid-cols-12 gap-1.5 items-center"
                  >
                    <input
                      type="text"
                      value={tp.name}
                      onChange={(e) => {
                        const next = targetPresetsList.map((item, i) =>
                          i === idx ? {...item, name: e.target.value} : item
                        );
                        onUpdateSettings({targetPresets: next});
                      }}
                      placeholder="プリセット名"
                      className="col-span-12 sm:col-span-4 h-9 px-2 rounded border border-slate-300 bg-white font-bold text-slate-900"
                    />
                    <select
                      value={tp.kind}
                      onChange={(e) => {
                        const k = e.target.value as PrismTargetKind;
                        const next = targetPresetsList.map((item, i) =>
                          i === idx
                            ? {
                                ...item,
                                kind: k,
                                isNonPrism: k === 'nonprism',
                                defaultHt: k === 'nonprism' ? 0 : item.defaultHt,
                              }
                            : item
                        );
                        onUpdateSettings({targetPresets: next});
                      }}
                      className="col-span-4 sm:col-span-3 h-9 px-1.5 rounded border border-slate-300 bg-white font-bold text-slate-800"
                    >
                      <option value="prism">プリズム</option>
                      <option value="sheet">シート</option>
                      <option value="nonprism">ノンプリ</option>
                    </select>
                    <div className="col-span-3 sm:col-span-2 flex items-center gap-1">
                      <input
                        type="number"
                        step="1"
                        value={tp.constantMm}
                        onChange={(e) => {
                          const val = parseFloat(e.target.value);
                          const next = targetPresetsList.map((item, i) =>
                            i === idx
                              ? {...item, constantMm: Number.isFinite(val) ? val : 0}
                              : item
                          );
                          onUpdateSettings({targetPresets: next});
                        }}
                        aria-label="定数mm"
                        className="w-full h-9 px-1.5 rounded border border-slate-300 bg-white font-mono font-bold text-right"
                      />
                      <span className="text-[10px] text-slate-500 shrink-0">mm</span>
                    </div>
                    <div className="col-span-3 sm:col-span-2 flex items-center gap-1">
                      <input
                        type="number"
                        step="0.01"
                        value={tp.defaultHt}
                        onChange={(e) => {
                          const val = parseFloat(e.target.value);
                          const next = targetPresetsList.map((item, i) =>
                            i === idx
                              ? {...item, defaultHt: Number.isFinite(val) ? Math.max(0, val) : 0}
                              : item
                          );
                          onUpdateSettings({targetPresets: next});
                        }}
                        aria-label="既定HT(m)"
                        className="w-full h-9 px-1.5 rounded border border-slate-300 bg-white font-mono font-bold text-right"
                      />
                      <span className="text-[10px] text-slate-500 shrink-0">m</span>
                    </div>
                    <div className="col-span-2 sm:col-span-1 flex justify-end">
                      <button
                        type="button"
                        disabled={targetPresetsList.length <= 1}
                        onClick={() => {
                          const next = targetPresetsList.filter((_, i) => i !== idx);
                          onUpdateSettings({targetPresets: next});
                          playUiBeep(settings.sound);
                        }}
                        aria-label="ターゲットプリセットを削除"
                        className="h-9 w-9 rounded border border-red-200 bg-white hover:bg-red-50 disabled:opacity-35 text-red-600 flex items-center justify-center"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="pt-2 border-t border-slate-200 grid grid-cols-12 gap-1.5 items-center">
                <input
                  type="text"
                  value={newTargetName}
                  onChange={(e) => setNewTargetName(e.target.value)}
                  placeholder="新しいターゲット名 (例: 社製ピンポール -17.5mm)"
                  className="col-span-12 sm:col-span-5 h-9 px-2 rounded border border-slate-300 bg-white font-bold"
                />
                <select
                  value={newTargetKind}
                  onChange={(e) => setNewTargetKind(e.target.value as PrismTargetKind)}
                  className="col-span-4 sm:col-span-2 h-9 px-1.5 rounded border border-slate-300 bg-white font-bold"
                >
                  <option value="prism">プリズム</option>
                  <option value="sheet">シート</option>
                  <option value="nonprism">ノンプリ</option>
                </select>
                <input
                  type="number"
                  step="0.5"
                  value={newTargetConst}
                  onChange={(e) => setNewTargetConst(e.target.value)}
                  placeholder="定数mm"
                  className="col-span-3 sm:col-span-2 h-9 px-1.5 rounded border border-slate-300 bg-white font-mono text-right"
                />
                <input
                  type="number"
                  step="0.01"
                  value={newTargetHt}
                  onChange={(e) => setNewTargetHt(e.target.value)}
                  placeholder="HT(m)"
                  className="col-span-3 sm:col-span-2 h-9 px-1.5 rounded border border-slate-300 bg-white font-mono text-right"
                />
                <button
                  type="button"
                  onClick={() => {
                    const name = newTargetName.trim();
                    if (!name) return;
                    const constVal = parseFloat(newTargetConst);
                    const htVal = parseFloat(newTargetHt);
                    const added: PrismPreset = {
                      id: `custom_${Date.now()}`,
                      name,
                      kind: newTargetKind,
                      constantMm: Number.isFinite(constVal) ? constVal : 0,
                      defaultHt: Number.isFinite(htVal) ? Math.max(0, htVal) : 1.5,
                      isNonPrism: newTargetKind === 'nonprism',
                    };
                    onUpdateSettings({targetPresets: [...targetPresetsList, added]});
                    setNewTargetName('');
                    playSuccessBeep(settings.sound);
                    flashPresetNotice(`ターゲット「${added.name}」を追加しました`);
                  }}
                  className="col-span-2 sm:col-span-1 h-9 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold flex items-center justify-center"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* 2) 目標高 (HT) クイックプリセット */}
            <div className="bg-white rounded-xl border border-slate-300 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-200">
                <span className="text-sm font-bold text-[#92400E]">目標高 (HT) クイックプリセット (m)</span>
                <button
                  type="button"
                  onClick={() => {
                    onUpdateSettings({htPresets: DEFAULT_HT_PRESETS});
                    playUiBeep(settings.sound);
                    flashPresetNotice('目標高プリセットを初期値に戻しました');
                  }}
                  className="px-2.5 py-1 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-[11px] font-bold text-slate-700 flex items-center gap-1 whitespace-nowrap"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>初期値に戻す</span>
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {htPresetsList.map((val, idx) => (
                  <span
                    key={`${val}_${idx}`}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#FEF9C3] border border-[#CA8A04] font-mono font-extrabold text-slate-950"
                  >
                    <span>{val.toFixed(2)}m</span>
                    {htPresetsList.length > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          const next = htPresetsList.filter((_, i) => i !== idx);
                          onUpdateSettings({htPresets: next});
                        }}
                        aria-label={`${val.toFixed(2)}mを削除`}
                        className="text-slate-600 hover:text-red-600"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </span>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="number"
                  step="0.05"
                  value={newHtPreset}
                  onChange={(e) => setNewHtPreset(e.target.value)}
                  placeholder="例: 1.80"
                  className="w-36 h-9 px-2.5 rounded-lg border border-slate-300 font-mono font-bold text-right"
                />
                <button
                  type="button"
                  onClick={() => {
                    const v = parseFloat(newHtPreset);
                    if (!Number.isFinite(v) || v < 0) return;
                    const rounded = Math.round(v * 1000) / 1000;
                    if (!htPresetsList.includes(rounded)) {
                      onUpdateSettings({
                        htPresets: [...htPresetsList, rounded].sort((a, b) => a - b),
                      });
                    }
                    setNewHtPreset('');
                    playSuccessBeep(settings.sound);
                  }}
                  className="h-9 px-3 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold flex items-center gap-1 whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>HT追加</span>
                </button>
              </div>
            </div>

            {/* 3) 点名・接頭語プリセット */}
            <div className="bg-white rounded-xl border border-slate-300 p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-200">
                <span className="text-sm font-bold text-[#92400E]">点名・接頭語プリセット</span>
                <button
                  type="button"
                  onClick={() => {
                    onUpdateSettings({
                      pointPrefixPresets: DEFAULT_POINT_PREFIX_PRESETS,
                      defaultObsPointName: 'P101',
                      defaultFieldbookPointName: 'T-1',
                      defaultCrossSectionName: 'C1',
                      perPrefixNumbering: true,
                      avoidDuplicatePointName: true,
                    });
                    playUiBeep(settings.sound);
                    flashPresetNotice('点名・接頭語プリセットを初期値に戻しました');
                  }}
                  className="px-2.5 py-1 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-[11px] font-bold text-slate-700 flex items-center gap-1 whitespace-nowrap"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>初期値に戻す</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div>
                  <label className="block font-bold text-slate-600 mb-1">現況観測 開始点名</label>
                  <div className="flex items-center gap-1">
                    <input
                      type="text"
                      value={settings.defaultObsPointName ?? 'P101'}
                      onChange={(e) => onUpdateSettings({defaultObsPointName: e.target.value})}
                      className="flex-1 min-w-0 h-9 px-2 rounded border border-slate-300 font-mono font-bold"
                    />
                    {onApplyObsNextPointName && (
                      <button
                        type="button"
                        onClick={() => {
                          const target = (settings.defaultObsPointName ?? 'P101').trim() || 'P101';
                          onApplyObsNextPointName(target);
                          playSuccessBeep(settings.sound);
                          flashPresetNotice(`次点名を「${target}」へ反映しました`);
                        }}
                        className="h-9 px-2 rounded bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold text-[11px] whitespace-nowrap"
                      >
                        次点へ即反映
                      </button>
                    )}
                  </div>
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">電子野帳 開始点名</label>
                  <input
                    type="text"
                    value={settings.defaultFieldbookPointName ?? 'T-1'}
                    onChange={(e) =>
                      onUpdateSettings({defaultFieldbookPointName: e.target.value})
                    }
                    className="w-full h-9 px-2 rounded border border-slate-300 font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">縦横断 開始点名</label>
                  <input
                    type="text"
                    value={settings.defaultCrossSectionName ?? 'C1'}
                    onChange={(e) =>
                      onUpdateSettings({defaultCrossSectionName: e.target.value})
                    }
                    className="w-full h-9 px-2 rounded border border-slate-300 font-mono font-bold"
                  />
                </div>
              </div>

              <div className="space-y-1.5 pt-2 border-t border-slate-200">
                <div className="font-bold text-slate-700">点名テンキー 接頭語ボタン一覧</div>
                <div className="flex flex-wrap gap-1.5">
                  {pointPrefixList.map((pf, idx) => (
                    <span
                      key={`${pf || '_empty'}_${idx}`}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 border border-slate-300 font-mono font-bold text-slate-900"
                    >
                      <span>{pf === '' ? '(無)' : pf}</span>
                      {pointPrefixList.length > 1 && (
                        <button
                          type="button"
                          onClick={() => {
                            const next = pointPrefixList.filter((_, i) => i !== idx);
                            onUpdateSettings({pointPrefixPresets: next});
                          }}
                          aria-label={`${pf || '無'}を削除`}
                          className="text-slate-500 hover:text-red-600"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </span>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <input
                    type="text"
                    value={newPrefixPreset}
                    onChange={(e) => setNewPrefixPreset(e.target.value)}
                    placeholder="接頭語 (例: TP / K- / 点)"
                    className="w-44 h-9 px-2.5 rounded-lg border border-slate-300 font-mono font-bold"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const val = newPrefixPreset.trim();
                      if (!val) return;
                      if (!pointPrefixList.includes(val)) {
                        onUpdateSettings({pointPrefixPresets: [...pointPrefixList, val]});
                      }
                      setNewPrefixPreset('');
                      playSuccessBeep(settings.sound);
                    }}
                    className="h-9 px-3 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold flex items-center gap-1 whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>接頭語追加</span>
                  </button>
                  {!pointPrefixList.includes('') && (
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateSettings({pointPrefixPresets: [...pointPrefixList, '']})
                      }
                      className="h-9 px-2.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-700 font-bold whitespace-nowrap"
                    >
                      +(無)を追加
                    </button>
                  )}
                </div>
              </div>

              <div className="pt-2 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-2">
                <label className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-slate-50 border border-slate-200 cursor-pointer">
                  <div>
                    <div className="font-bold text-slate-800">接頭語ごとに連番を管理</div>
                    <div className="text-[10.5px] text-slate-500">
                      接頭語・コード切替時に既存最大番号の次を自動設定
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.perPrefixNumbering ?? true}
                    onChange={(e) =>
                      onUpdateSettings({perPrefixNumbering: e.target.checked})
                    }
                    className="w-4 h-4 accent-[#CA8A04] shrink-0"
                  />
                </label>
                <label className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-slate-50 border border-slate-200 cursor-pointer">
                  <div>
                    <div className="font-bold text-slate-800">重複点名をチェック・自動回避</div>
                    <div className="text-[10.5px] text-slate-500">
                      登録済の点名は警告表示し次の空き番号へ進める
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.avoidDuplicatePointName ?? true}
                    onChange={(e) =>
                      onUpdateSettings({avoidDuplicatePointName: e.target.checked})
                    }
                    className="w-4 h-4 accent-[#CA8A04] shrink-0"
                  />
                </label>
              </div>
            </div>

            {/* 4) 点コード・横断種別プリセット */}
            <div className="bg-white rounded-xl border border-slate-300 p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-200">
                <span className="text-sm font-bold text-[#92400E]">点コード・横断種別プリセット</span>
                <button
                  type="button"
                  onClick={() => {
                    onUpdateSettings({
                      featureCodes: FEATURE_CODES,
                      codePrefixLinks: {},
                      linkCodePrefixEnabled: true,
                      radialPointKinds: DEFAULT_RADIAL_POINT_KINDS,
                    });
                    playUiBeep(settings.sound);
                    flashPresetNotice('点コード・横断種別を初期値に戻しました');
                  }}
                  className="px-2.5 py-1 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-[11px] font-bold text-slate-700 flex items-center gap-1 whitespace-nowrap"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>初期値に戻す</span>
                </button>
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-bold text-slate-700">現況観測 点コード・接頭語リンク設定</div>
                  <button
                    type="button"
                    onClick={() => {
                      onUpdateSettings({linkCodePrefixEnabled: !linkCodePrefixEnabled});
                      playUiBeep(settings.sound);
                    }}
                    className={`min-h-[32px] px-2.5 py-1 rounded-lg border text-[11px] font-extrabold flex items-center gap-1.5 transition-colors ${
                      linkCodePrefixEnabled
                        ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                        : 'bg-slate-100 border-slate-300 text-slate-600'
                    }`}
                  >
                    {linkCodePrefixEnabled ? (
                      <>
                        <Link2 className="w-3.5 h-3.5" />
                        <span>点コード選択時に接頭語をリンク: ON</span>
                      </>
                    ) : (
                      <>
                        <Unlink2 className="w-3.5 h-3.5" />
                        <span>リンクしない (OFF)</span>
                      </>
                    )}
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {featureCodesList.map((fc, idx) => {
                    const linkedVal = codePrefixLinks[fc];
                    const hasLinked = linkedVal !== undefined;
                    const selectVal = hasLinked ? linkedVal : '__UNLINKED__';
                    const prefixOptions =
                      hasLinked && !pointPrefixList.includes(linkedVal)
                        ? [linkedVal, ...pointPrefixList]
                        : pointPrefixList;
                    return (
                      <div
                        key={`${fc}_${idx}`}
                        className="flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-50/80 border border-amber-300 text-amber-950"
                      >
                        <span className="font-bold truncate min-w-0">{fc}</span>
                        <div className="flex items-center gap-1 shrink-0">
                          <span className="text-[10px] font-bold text-amber-800/80">→</span>
                          <select
                            aria-label={`${fc}のリンク先接頭語`}
                            value={selectVal}
                            onChange={(e) => {
                              const nextLinks = {...codePrefixLinks};
                              if (e.target.value === '__UNLINKED__') {
                                delete nextLinks[fc];
                              } else {
                                nextLinks[fc] = e.target.value;
                              }
                              onUpdateSettings({codePrefixLinks: nextLinks});
                              playUiBeep(settings.sound);
                            }}
                            className={`h-8 px-2 rounded-md border text-[11px] font-mono font-extrabold cursor-pointer ${
                              hasLinked
                                ? 'bg-white border-[#CA8A04] text-[#92400E]'
                                : 'bg-slate-50 border-slate-300 text-slate-500'
                            }`}
                          >
                            <option value="__UNLINKED__">リンクしない</option>
                            {prefixOptions.map((pf) => (
                              <option key={pf || '__none__'} value={pf}>
                                {pf === '' ? '(無)' : pf}
                              </option>
                            ))}
                          </select>
                          {featureCodesList.length > 1 && (
                            <button
                              type="button"
                              onClick={() => {
                                const next = featureCodesList.filter((_, i) => i !== idx);
                                const nextLinks = {...codePrefixLinks};
                                delete nextLinks[fc];
                                onUpdateSettings({
                                  featureCodes: next,
                                  codePrefixLinks: nextLinks,
                                });
                              }}
                              aria-label={`${fc}を削除`}
                              className="p-1 text-amber-700 hover:text-red-600"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <input
                    type="text"
                    value={newFeatureCode}
                    onChange={(e) => setNewFeatureCode(e.target.value)}
                    placeholder="点コード (例: 杭 / 擁壁 / 植栽)"
                    className="w-44 h-9 px-2.5 rounded-lg border border-slate-300 font-bold"
                  />
                  <select
                    aria-label="追加する点コードのリンク先接頭語"
                    value={newFeatureCodePrefix}
                    onChange={(e) => setNewFeatureCodePrefix(e.target.value)}
                    className="h-9 px-2 rounded-lg border border-slate-300 bg-slate-50 font-mono font-bold text-slate-800 text-[11px]"
                  >
                    <option value="__UNLINKED__">接頭語: リンクしない</option>
                    {pointPrefixList.map((pf) => (
                      <option key={pf || '__none__'} value={pf}>
                        接頭語: {pf === '' ? '(無)' : pf}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      const val = newFeatureCode.trim();
                      if (!val) return;
                      const patch: Partial<AppSettings> = {};
                      if (!featureCodesList.includes(val)) {
                        patch.featureCodes = [...featureCodesList, val];
                      }
                      if (newFeatureCodePrefix !== '__UNLINKED__') {
                        patch.codePrefixLinks = {
                          ...codePrefixLinks,
                          [val]: newFeatureCodePrefix,
                        };
                      }
                      if (Object.keys(patch).length > 0) {
                        onUpdateSettings(patch);
                      }
                      setNewFeatureCode('');
                      setNewFeatureCodePrefix('__UNLINKED__');
                      playSuccessBeep(settings.sound);
                    }}
                    className="h-9 px-3 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold flex items-center gap-1 whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>追加</span>
                  </button>
                </div>
              </div>

              <div className="space-y-1.5 pt-2 border-t border-slate-200">
                <div className="font-bold text-slate-700">縦横断 放射点種別一覧</div>
                <div className="flex flex-wrap gap-1.5">
                  {radialKindsList.map((rk, idx) => (
                    <span
                      key={`${rk}_${idx}`}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-300 font-bold text-emerald-950"
                    >
                      <span>{rk}</span>
                      {rk !== '任意' && radialKindsList.length > 1 && (
                        <button
                          type="button"
                          onClick={() => {
                            const next = radialKindsList.filter((_, i) => i !== idx);
                            onUpdateSettings({radialPointKinds: next});
                          }}
                          aria-label={`${rk}を削除`}
                          className="text-emerald-700 hover:text-red-600"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </span>
                  ))}
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={newRadialKind}
                    onChange={(e) => setNewRadialKind(e.target.value)}
                    placeholder="横断種別 (例: 法肩 / 水路底)"
                    className="w-48 h-9 px-2.5 rounded-lg border border-slate-300 font-bold"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const val = newRadialKind.trim();
                      if (!val) return;
                      if (!radialKindsList.includes(val)) {
                        const withoutFree = radialKindsList.filter((k) => k !== '任意');
                        onUpdateSettings({
                          radialPointKinds: [...withoutFree, val, '任意'],
                        });
                      }
                      setNewRadialKind('');
                      playSuccessBeep(settings.sound);
                    }}
                    className="h-9 px-3 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold flex items-center gap-1 whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>追加</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* 3. Bluetooth シャッター設定 */}
        {section === 'shutter' && (
          <div className="bg-white rounded-lg border border-slate-300 p-3.5 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-bold text-[#92400E]">
                <Bluetooth className="w-4 h-4 text-[#B45309]" />
                <span>Bluetooth リモコンシャッター割り当て</span>
              </div>
              <label className="flex items-center gap-1.5 font-bold cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.shutter.enabled}
                  onChange={(e) =>
                    onUpdateSettings({
                      shutter: {...normalizedShutter, enabled: e.target.checked},
                    })
                  }
                  className="w-4 h-4 accent-[#CA8A04]"
                />
                <span>有効</span>
              </label>
            </div>

            <p className="text-[11px] text-slate-600 leading-relaxed">
              Bluetoothメディアリモコン／自撮りシャッターの <b>VOL_UP</b>・<b>VOL_DOWN</b>・<b>曲戻り</b>・<b>曲送り</b>・<b>停止</b> 各ボタンに、任意の測量コマンドを自由に振り分けできます。機種のボタン信号が異なる場合は「キー学習」で実機キーを取り込めます。
            </p>

            {/* Debounce & Live Key Monitor */}
            <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg bg-slate-50 border border-slate-200">
              <div className="flex items-center gap-2">
                <span className="font-bold text-slate-700">連続誤押下防止:</span>
                <select
                  value={settings.shutter.debounceMs}
                  onChange={(e) =>
                    onUpdateSettings({
                      shutter: {...normalizedShutter, debounceMs: Number(e.target.value)},
                    })
                  }
                  className="h-8 px-2 rounded border border-slate-300 bg-white font-mono font-bold text-slate-800"
                >
                  <option value={200}>200 ms</option>
                  <option value={400}>400 ms</option>
                  <option value={600}>600 ms</option>
                  <option value={1000}>1000 ms</option>
                </select>
              </div>
              <div className="text-[11px] font-mono text-slate-600">
                {lastDetectedKey ? (
                  <span className="px-2 py-0.5 rounded bg-[#FEF9C3] border border-[#CA8A04] text-[#92400E] font-bold">
                    検出: {lastDetectedKey.key}
                    {lastDetectedKey.matchedName ? ` (${lastDetectedKey.matchedName})` : ''}
                  </span>
                ) : (
                  <span>リモコンを押すとここにキー表示</span>
                )}
              </div>
            </div>

            {/* Per-button Assignment List */}
            <div className="space-y-2">
              {bindings.map((binding) => {
                const isCapturingThis = capturingBindingId === binding.id;
                const isCustom = binding.id.startsWith('custom_');
                return (
                  <div
                    key={binding.id}
                    className={`p-2.5 rounded-lg border transition-colors ${
                      isCapturingThis
                        ? 'bg-amber-50 border-amber-500'
                        : binding.action === 'none'
                        ? 'bg-slate-50/70 border-slate-200 opacity-80'
                        : 'bg-white border-slate-300'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-extrabold text-slate-900 text-xs">
                            {binding.name}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono text-[10px] text-slate-600">
                            {formatRemoteKeyDisplay(binding.key)}
                            {binding.altKeys && binding.altKeys.length > 0
                              ? ` 他${binding.altKeys.length}種`
                              : ''}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <select
                          value={binding.action}
                          onChange={(e) => {
                            const nextAction = e.target.value as RemoteShutterAction;
                            updateBindings(
                              bindings.map((b) =>
                                b.id === binding.id ? {...b, action: nextAction} : b
                              )
                            );
                          }}
                          className="h-9 px-2 rounded-lg border border-slate-300 bg-white font-bold text-slate-900 text-xs max-w-[195px]"
                        >
                          {REMOTE_SHUTTER_ACTIONS.map((act) => (
                            <option key={act.id} value={act.id}>
                              {act.label}
                            </option>
                          ))}
                        </select>

                        <button
                          type="button"
                          onClick={() =>
                            setCapturingBindingId(isCapturingThis ? null : binding.id)
                          }
                          className={`min-h-[36px] px-2.5 rounded-lg border font-bold text-[11px] whitespace-nowrap ${
                            isCapturingThis
                              ? 'bg-amber-500 border-amber-600 text-slate-950'
                              : 'bg-slate-100 hover:bg-slate-200 border-slate-300 text-slate-700'
                          }`}
                        >
                          {isCapturingThis ? '待機中...' : 'キー学習'}
                        </button>

                        {isCustom && (
                          <button
                            type="button"
                            onClick={() =>
                              updateBindings(bindings.filter((b) => b.id !== binding.id))
                            }
                            aria-label="カスタムボタンを削除"
                            className="min-h-[36px] min-w-[36px] rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 flex items-center justify-center"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Footer Actions: Add Custom Button / Reset Defaults */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() =>
                  setCapturingBindingId(capturingBindingId === '__new__' ? null : '__new__')
                }
                className={`min-h-[38px] px-3 rounded-lg border font-bold flex items-center gap-1.5 ${
                  capturingBindingId === '__new__'
                    ? 'bg-amber-100 border-amber-500 text-amber-950'
                    : 'bg-amber-50 hover:bg-amber-100 border-[#CA8A04] text-[#92400E]'
                }`}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>
                  {capturingBindingId === '__new__'
                    ? '待機中... 追加したいリモコンボタンを押してください'
                    : '別のリモコンボタンを追加学習'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setCapturingBindingId(null);
                  updateBindings(cloneDefaultRemoteBindings());
                }}
                className="min-h-[38px] px-3 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-700 font-bold flex items-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>初期割り当てに戻す</span>
              </button>
            </div>
          </div>
        )}

        {/* 4. TS通信・機器設定 (Trimble S5) */}
        {section === 'ts' && (
          <div className="space-y-3">
            <div className="bg-white rounded-lg border border-slate-300 p-3.5 space-y-2.5 text-xs">
              <div className="flex items-center gap-2 text-sm font-bold text-[#92400E]">
                <Radio className="w-4 h-4 text-[#B45309]" />
                <span>Trimble S5 接続方式・測距条件</span>
              </div>

              <div
                className={`grid gap-2 ${
                  TrimbleS5Driver.isAndroidNative() ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'
                }`}
              >
                {!TrimbleS5Driver.isAndroidNative() && (
                  <button
                    type="button"
                    onClick={onConnectSimulator}
                    className={`min-h-[48px] p-2.5 rounded border text-left flex items-center gap-2 ${
                      connectionMode === 'simulator'
                        ? 'bg-amber-50 border-amber-500 font-bold'
                        : 'bg-slate-50 border-slate-300'
                    }`}
                  >
                    <Cpu className="w-5 h-5 text-amber-700 shrink-0" />
                    <div>
                      <div className="font-bold">DEMOシミュレータ</div>
                      <div className="text-[10px] text-slate-500">仮想Trimble S5</div>
                    </div>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onConnectWebBle}
                  className={`min-h-[48px] p-2.5 rounded border text-left flex items-center gap-2 ${
                    (connectionMode === 'web_ble' ||
                      connectionMode === 'android_bt' ||
                      connectionMode === 'android_ftconnect') &&
                    connectionState === 'connected'
                      ? 'bg-emerald-50 border-emerald-600 font-bold'
                      : 'bg-slate-50 border-slate-300'
                  }`}
                >
                  <Bluetooth className="w-5 h-5 text-[#B45309] shrink-0" />
                  <div>
                    <div className="font-bold">
                      {connectionMode === 'android_ftconnect'
                        ? 'Bluetooth (FTConnect経由)'
                        : TrimbleS5Driver.isAndroidNative()
                        ? 'Bluetooth (SPP/BLE/FTC)'
                        : 'Bluetooth LE'}
                    </div>
                    <div className="text-[10px] text-slate-500">
                      {TrimbleS5Driver.isAndroidNative()
                        ? TrimbleS5Driver.isFtConnectAvailable()
                          ? 'FTConnect連携・直接接続対応'
                          : '機器を選択して接続'
                        : TrimbleS5Driver.isWebBluetoothSupported()
                        ? '利用可能'
                        : '非対応'}
                    </div>
                  </div>
                </button>
              </div>

              {connectionError && (
                <div className="p-2 rounded bg-red-50 border border-red-200 text-red-700">
                  {connectionError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-slate-200">
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">追尾モード</label>
                  <select
                    value={telemetry.trackingMode}
                    onChange={(e) => onSetTrackingMode(e.target.value as TrackingMode)}
                    className="w-full h-11 px-2.5 rounded-lg border border-slate-300 font-bold text-sm sm:text-xs"
                  >
                    <option value="AUTOLOCK">Autolock</option>
                    <option value="FINELOCK">FineLock</option>
                    <option value="MANUAL">手動視準</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">測距モード</label>
                  <select
                    value={telemetry.edmMode}
                    onChange={(e) => onSetEdmMode(e.target.value as EdmMode)}
                    className="w-full h-11 px-2.5 rounded-lg border border-slate-300 font-bold text-sm sm:text-xs"
                  >
                    <option value="STD">精密 STD</option>
                    <option value="FSTD">高速 FSTD</option>
                    <option value="TRK">連続 TRK</option>
                    <option value="DR">ノンプリ DR</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2 border-t border-slate-200">
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">気温(°C)</label>
                  <input
                    type="number"
                    step="0.5"
                    value={tempInput}
                    onChange={(e) => setTempInput(e.target.value)}
                    className="w-full h-11 px-2.5 rounded-lg border border-slate-300 font-mono tabular-nums text-sm sm:text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">気圧(hPa)</label>
                  <input
                    type="number"
                    step="1"
                    value={pressInput}
                    onChange={(e) => setPressInput(e.target.value)}
                    className="w-full h-11 px-2.5 rounded-lg border border-slate-300 font-mono tabular-nums text-sm sm:text-xs"
                  />
                </div>
                <div className="flex items-end">
                  <button
                    type="button"
                    onClick={() => {
                      onUpdateSettings({tempC: parsedTemp, pressureHpa: parsedPress});
                      onSetAtmosphere(parsedTemp, parsedPress);
                      playSuccessBeep(settings.sound);
                    }}
                    className="w-full min-h-[44px] rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold"
                  >
                    PPM適用 ({previewPpm.toFixed(1)})
                  </button>
                </div>
              </div>
            </div>

            {(() => {
              const curSpeeds = normalizeServoSlewSpeeds(settings.servoSpeeds);
              const updateSpeedField = (key: keyof typeof curSpeeds, rawVal: string) => {
                const parsed = parseFloat(rawVal);
                if (!Number.isFinite(parsed)) return;
                onUpdateSettings({
                  servoSpeeds: normalizeServoSlewSpeeds({...curSpeeds, [key]: parsed}),
                });
              };
              return (
                <div className="bg-white rounded-lg border border-slate-300 p-3 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="font-bold text-slate-800">リモコン旋回速度設定 (°/s)</div>
                      <div className="text-[11px] text-slate-500">
                        微動・標準・高速（高速モードON時）の水平(HA)・鉛直(VA)速度を変更できます
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onUpdateSettings({servoSpeeds: {...DEFAULT_SERVO_SLEW_SPEEDS}});
                        playUiBeep(settings.sound);
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 text-[11px] font-bold text-slate-700 whitespace-nowrap shrink-0 flex items-center gap-1"
                    >
                      <RotateCcw className="w-3 h-3" />
                      初期値
                    </button>
                  </div>

                  <div className="space-y-2">
                    <div className="grid grid-cols-[64px_1fr_1fr] gap-2 text-[11px] font-bold text-slate-500 px-0.5">
                      <span>モード</span>
                      <span>水平 HA (°/s)</span>
                      <span>鉛直 VA (°/s)</span>
                    </div>
                    {(
                      [
                        {label: '微動', haKey: 'fineHaDegS', vaKey: 'fineVaDegS', min: 0.1, maxHa: 15, maxVa: 12, step: 0.1},
                        {label: '標準', haKey: 'standardHaDegS', vaKey: 'standardVaDegS', min: 0.5, maxHa: 40, maxVa: 25, step: 0.5},
                        {label: '高速', haKey: 'highHaDegS', vaKey: 'highVaDegS', min: 1, maxHa: 40, maxVa: 25, step: 1},
                      ] as const
                    ).map((row) => (
                      <div
                        key={row.label}
                        className="grid grid-cols-[64px_1fr_1fr] gap-2 items-center"
                      >
                        <span
                          className={`font-extrabold text-xs px-2 py-1.5 rounded-lg text-center border ${
                            row.label === '高速'
                              ? 'bg-orange-50 border-orange-300 text-orange-900'
                              : row.label === '標準'
                              ? 'bg-amber-50 border-amber-300 text-amber-950'
                              : 'bg-slate-50 border-slate-300 text-slate-800'
                          }`}
                        >
                          {row.label}
                        </span>
                        <input
                          type="number"
                          min={row.min}
                          max={row.maxHa}
                          step={row.step}
                          value={curSpeeds[row.haKey]}
                          onChange={(e) => updateSpeedField(row.haKey, e.target.value)}
                          className="w-full h-10 px-2.5 rounded-lg border border-slate-300 font-mono tabular-nums font-bold text-right text-sm sm:text-xs"
                        />
                        <input
                          type="number"
                          min={row.min}
                          max={row.maxVa}
                          step={row.step}
                          value={curSpeeds[row.vaKey]}
                          onChange={(e) => updateSpeedField(row.vaKey, e.target.value)}
                          className="w-full h-10 px-2.5 rounded-lg border border-slate-300 font-mono tabular-nums font-bold text-right text-sm sm:text-xs"
                        />
                      </div>
                    ))}
                  </div>
                  <div className="text-[10.5px] text-slate-500">
                    ※ 直接Bluetooth接続(0x73)・DEMOでは指定速度(HA最大40°/s・VA最大25°/s)で旋回します。FTConnect連携時は実機側の3段階速度(微動/標準/高速)に対応します。
                  </div>
                </div>
              );
            })()}

            <div className="bg-white rounded-lg border border-slate-300 p-3 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-bold text-slate-700">通信電文モニタ (TX / RX · SLIP)</div>
                  <div className="text-[11px] font-mono text-slate-600 mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5">
                    <span>HA: {formatDMS(normalizeRad(telemetry.haRad))}</span>
                    <span>VA: {formatDMS(normalizeRad(telemetry.vaRad))}</span>
                    <span className={telemetry.s5Verified ? 'text-emerald-700 font-bold' : 'text-amber-700 font-bold'}>
                      {connectionMode === 'simulator'
                        ? '状態: DEMO'
                        : telemetry.s5Verified
                        ? `S5応答OK (${telemetry.instrumentModel || 'Trimble S5'} ${telemetry.instrumentSerial ? `#${telemetry.instrumentSerial}` : ''})`
                        : '状態: S5応答待機中'}
                    </span>
                  </div>
                  {telemetry.lastWarning && (
                    <div className="text-[11px] font-bold text-red-700 mt-0.5">
                      {telemetry.lastWarning}
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5 text-[11px] font-bold">
                  {onRunS5Handshake && (
                    <button
                      type="button"
                      onClick={onRunS5Handshake}
                      className="px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800"
                    >
                      S5初期化送信
                    </button>
                  )}
                  {(onStartJog || onJogServo) && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          let isMirror = false;
                          try {
                            isMirror = localStorage.getItem('s5_slew_perspective_v1') === 'mirror';
                          } catch {
                            isMirror = false;
                          }
                          onJogServo?.(isMirror ? 5 : -5, 0);
                        }}
                        className="px-2 py-1 rounded bg-amber-50 hover:bg-amber-100 border border-[#CA8A04] text-[#92400E]"
                      >
                        ← 左旋回
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          let isMirror = false;
                          try {
                            isMirror = localStorage.getItem('s5_slew_perspective_v1') === 'mirror';
                          } catch {
                            isMirror = false;
                          }
                          onJogServo?.(isMirror ? -5 : 5, 0);
                        }}
                        className="px-2 py-1 rounded bg-amber-50 hover:bg-amber-100 border border-[#CA8A04] text-[#92400E]"
                      >
                        右旋回 →
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          let inv = false;
                          try {
                            inv = localStorage.getItem('s5_slew_invert_va_v1') === '1';
                          } catch {
                            inv = false;
                          }
                          onJogServo?.(0, inv ? 3 : -3);
                        }}
                        className="px-2 py-1 rounded bg-amber-50 hover:bg-amber-100 border border-[#CA8A04] text-[#92400E]"
                      >
                        ↑ 上旋回
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          let inv = false;
                          try {
                            inv = localStorage.getItem('s5_slew_invert_va_v1') === '1';
                          } catch {
                            inv = false;
                          }
                          onJogServo?.(0, inv ? -3 : 3);
                        }}
                        className="px-2 py-1 rounded bg-amber-50 hover:bg-amber-100 border border-[#CA8A04] text-[#92400E]"
                      >
                        ↓ 下旋回
                      </button>
                    </>
                  )}
                  {connectionMode === 'android_ftconnect' && onAutoCalibrateJoystick && (
                    <button
                      type="button"
                      onClick={() => {
                        void onAutoCalibrateJoystick();
                      }}
                      className="px-2 py-1 rounded bg-sky-50 hover:bg-sky-100 border border-sky-400 text-sky-900"
                    >
                      旋回方向自動チェック
                    </button>
                  )}
                  {onStopServo && (
                    <button
                      type="button"
                      onClick={onStopServo}
                      className="px-2 py-1 rounded bg-red-50 hover:bg-red-100 border border-red-300 text-red-700"
                    >
                      停止 0x5B
                    </button>
                  )}
                </div>
              </div>
              <div className="h-32 overflow-y-auto rounded bg-slate-950 text-slate-200 p-2 font-mono text-[11px] space-y-1">
                {commLogs.length === 0 ? (
                  <div className="text-slate-500">通信ログはまだありません</div>
                ) : (
                  commLogs.slice(0, 30).map((log) => (
                    <div key={log.id} className="flex gap-2">
                      <span className="text-slate-500 shrink-0">{log.timestamp}</span>
                      <span
                        className={
                          log.direction === 'TX'
                            ? 'text-sky-400 shrink-0'
                            : log.direction === 'RX'
                            ? 'text-emerald-400 shrink-0'
                            : 'text-amber-400 shrink-0'
                        }
                      >
                        [{log.direction}]
                      </span>
                      <span className="break-all">{log.message}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {/* 5. GISデータ取込・レイヤ管理 */}
        {section === 'gis' && (
          <div className="space-y-3 text-xs">
            <input
              ref={gisFileInputRef}
              type="file"
              onChange={handleGisFileChange}
              className="hidden"
            />

            <div className="bg-white rounded-lg border border-slate-300 p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-slate-200">
                <div className="flex items-center gap-2 text-sm font-bold text-[#92400E]">
                  <Globe className="w-4 h-4 text-[#B45309] shrink-0" />
                  <span>GISデータ取込・座標変換設定 (第{zone}系)</span>
                </div>
                <select
                  aria-label="GIS-CSV座標形式"
                  value={gisCsvMode}
                  onChange={(e) => setGisCsvMode(e.target.value as CsvCoordMode)}
                  className="h-8 px-2 rounded-lg border border-slate-300 bg-slate-50 text-[11px] font-bold text-slate-800"
                >
                  <option value="auto">CSV座標: 自動判定</option>
                  <option value="wgs84">CSV座標: 緯度経度(WGS84)</option>
                  <option value="plane_rect">CSV座標: 平面直角XY</option>
                </select>
              </div>

              <p className="text-[11px] text-slate-600 leading-relaxed">
                GeoJSON・GIS-CSV・PMTilesを読み込み、図面マップや器械設置（既知点・後視点選択）で利用できます。
                ファイル内に「変換後X/Y/Z」「変換後緯度/経度」列がある場合は、変換後座標を自動優先して読み込みます。
              </p>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <button
                  type="button"
                  disabled={gisBusy || !onAddGisLayer}
                  onClick={() => triggerGisImport('geojson')}
                  className="min-h-[44px] px-2.5 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  <Upload className="w-4 h-4 shrink-0" />
                  <span>GeoJSON入力</span>
                </button>
                <button
                  type="button"
                  disabled={gisBusy || !onAddGisLayer}
                  onClick={() => triggerGisImport('csv')}
                  className="min-h-[44px] px-2.5 rounded-lg bg-[#FEF08A] hover:bg-[#FDE047] border border-[#CA8A04] text-amber-950 font-extrabold flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  <FileSpreadsheet className="w-4 h-4 shrink-0" />
                  <span>GIS-CSV入力</span>
                </button>
                <button
                  type="button"
                  disabled={gisBusy || !onAddGisLayer}
                  onClick={() => triggerGisImport('pmtiles')}
                  className="min-h-[44px] px-2.5 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  <Upload className="w-4 h-4 shrink-0" />
                  <span>PMTiles入力</span>
                </button>
                <button
                  type="button"
                  disabled={!onAddGisLayer}
                  onClick={() => setShowGisUrlBox((v) => !v)}
                  className="min-h-[44px] px-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 font-bold flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  <Globe className="w-4 h-4 shrink-0 text-[#B45309]" />
                  <span>PMTiles URL</span>
                </button>
              </div>

              {showGisUrlBox && (
                <div className="flex items-center gap-1.5 pt-1">
                  <input
                    type="url"
                    placeholder="https://example.com/map.pmtiles"
                    value={gisUrlInput}
                    onChange={(e) => setGisUrlInput(e.target.value)}
                    className="flex-1 h-9 px-2.5 rounded-lg border border-slate-300 bg-slate-50 font-mono text-xs"
                  />
                  <button
                    type="button"
                    disabled={gisBusy || !gisUrlInput.trim()}
                    onClick={handleAddPmtilesUrl}
                    className="h-9 px-3 rounded-lg bg-[#FACC15] border border-[#CA8A04] text-slate-950 text-xs font-extrabold disabled:opacity-50"
                  >
                    読込
                  </button>
                </div>
              )}

              {gisNotice && (
                <div
                  className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg border text-xs font-bold ${
                    gisNotice.kind === 'warn'
                      ? 'bg-amber-50 border-amber-300 text-amber-900'
                      : 'bg-emerald-50 border-emerald-300 text-emerald-800'
                  }`}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span className="break-words">{gisNotice.text}</span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {gisNotice.showMapLink && onOpenMap && (
                      <button
                        type="button"
                        onClick={onOpenMap}
                        className="min-h-[30px] px-2.5 rounded bg-[#FACC15] border border-[#CA8A04] text-slate-950 text-[11px] font-extrabold flex items-center gap-1"
                      >
                        <MapIcon className="w-3 h-3" />
                        <span>図面マップで確認 →</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setGisNotice(null)}
                      aria-label="通知を閉じる"
                      className="p-0.5 text-slate-500 hover:text-slate-900"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Loaded GIS Layers List */}
            <div className="bg-white rounded-lg border border-slate-300 overflow-hidden">
              <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-slate-800">
                  登録済みGISレイヤ ({gisLayers.length}件)
                </span>
                {onOpenMap && (
                  <button
                    type="button"
                    onClick={onOpenMap}
                    className="min-h-[32px] px-2.5 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 text-[11px] font-extrabold flex items-center gap-1"
                  >
                    <MapIcon className="w-3.5 h-3.5" />
                    <span>図面マップで確認</span>
                  </button>
                )}
              </div>

              {gisLayers.length === 0 ? (
                <div className="p-5 text-center text-slate-500 space-y-1">
                  <div className="font-bold text-slate-700">GISレイヤはまだ読み込まれていません</div>
                  <div className="text-[11px]">
                    上のボタンから GeoJSON / GIS-CSV / PMTiles を追加してください
                  </div>
                </div>
              ) : (
                <div className="divide-y divide-slate-200">
                  {gisLayers.map((gl) => (
                    <div key={gl.id} className="p-3 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-3.5 h-3.5 rounded-full shrink-0 border border-black/15"
                            style={{backgroundColor: gl.color}}
                          />
                          <span className="px-1.5 py-0.5 rounded bg-slate-200 text-[10px] font-mono font-bold uppercase text-slate-700 shrink-0">
                            {gl.kind}
                          </span>
                          <div className="min-w-0">
                            <div className="font-extrabold text-slate-900 truncate">{gl.name}</div>
                            <div className="text-[11px] font-mono text-slate-500">
                              {gl.kind === 'pmtiles' && gl.pmtilesMeta
                                ? `${gl.pmtilesMeta.tileType === 'mvt' ? 'ベクタMVT' : 'ラスタ'} Z${gl.pmtilesMeta.minZoom}-${gl.pmtilesMeta.maxZoom}`
                                : `${gl.features.length}地物`}
                              {gl.transformedCount && gl.transformedCount > 0
                                ? ` · 変換後${gl.transformedCount}点採用`
                                : ''}
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          {onUpdateGisLayer && (
                            <button
                              type="button"
                              onClick={() => onUpdateGisLayer(gl.id, {visible: !gl.visible})}
                              className={`h-8 px-2.5 rounded-lg border text-[11px] font-bold flex items-center gap-1 ${
                                gl.visible
                                  ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                                  : 'bg-slate-100 border-slate-300 text-slate-600'
                              }`}
                            >
                              {gl.visible ? (
                                <>
                                  <Eye className="w-3.5 h-3.5" />
                                  <span>表示中</span>
                                </>
                              ) : (
                                <>
                                  <EyeOff className="w-3.5 h-3.5" />
                                  <span>非表示</span>
                                </>
                              )}
                            </button>
                          )}

                          {gl.features.length > 0 && onImportGisKnownPoints && (
                            <button
                              type="button"
                              onClick={() => {
                                const cnt = onImportGisKnownPoints(gl);
                                setGisNotice({
                                  text:
                                    cnt > 0
                                      ? `GIS「${gl.name}」から ${cnt}点を基準点（既知点）に登録しました`
                                      : '新規登録できる点はありませんでした（既存座標と重複または点座標なし）',
                                  kind: cnt > 0 ? 'ok' : 'warn',
                                  showMapLink: cnt > 0,
                                });
                              }}
                              className="h-8 px-2.5 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 text-[11px] font-extrabold"
                            >
                              既知点一括登録
                            </button>
                          )}

                          {onDeleteGisLayer && (
                            <button
                              type="button"
                              onClick={() => onDeleteGisLayer(gl.id)}
                              aria-label={`${gl.name}を削除`}
                              className="h-8 w-8 rounded-lg bg-white hover:bg-red-50 border border-red-200 text-red-600 flex items-center justify-center"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      {onUpdateGisLayer && (
                        <div className="flex items-center gap-2.5 pl-1 text-[11px] text-slate-600">
                          <span className="font-bold shrink-0">透過度</span>
                          <input
                            type="range"
                            min={0.1}
                            max={1}
                            step={0.05}
                            value={gl.opacity ?? 0.85}
                            onChange={(e) =>
                              onUpdateGisLayer(gl.id, {opacity: parseFloat(e.target.value)})
                            }
                            className="flex-1 max-w-[200px] accent-[#CA8A04]"
                          />
                          <span className="font-mono font-bold w-9 text-right">
                            {Math.round((gl.opacity ?? 0.85) * 100)}%
                          </span>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* 6. btsnoop 解析 */}
        {section === 'analyzer' && (
          <div className="bg-white rounded-lg border border-slate-300 p-3">
            <ProtocolAnalyzerTab />
          </div>
        )}

        {/* 6. Android Kotlin ソース */}
        {section === 'kotlin' && (
          <div className="bg-white rounded-lg border border-slate-300 p-3">
            <AndroidSourceViewer />
          </div>
        )}
      </div>
    </div>
  );
};
