import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  AlignmentRoute,
  AppSettings,
  AppTab,
  CadMemo,
  CadStructure,
  CadStructureKind,
  CommLogEntry,
  ConnectionMode,
  ConnectionState,
  CrossSectionRecord,
  CrossSectionSample,
  DEFAULT_SERVO_SLEW_SPEEDS,
  EdmMode,
  GisLayer,
  JobPhoto,
  LineStyleType,
  MapOverlayConfig,
  normalizeServoSlewSpeeds,
  PointType,
  PrismPreset,
  RawObservation,
  RoundObservationRecord,
  S5Telemetry,
  ServoSlewSpeeds,
  StationSetup,
  SurveyJob,
  SurveyLine,
  SurveyPoint,
  TieDistanceRecord,
  TrackingMode,
  TraverseRecord,
} from './types/survey';
import {
  deletePmtilesBlobFromIdb,
  gisFeatureToSurveyPoint,
  loadJobGisLayersFromIdb,
  reprojectGisLayersToZone,
  saveJobGisLayersToIdb,
  unregisterPmtilesLayer,
} from './utils/gisExchange';
import {
  AndroidBluetoothDevice,
  FtJoystickConfig,
  FtJoystickPresetId,
  SimPrismState,
  TrimbleS5Driver,
} from './services/trimbleS5Driver';
import {AndroidBtConnectOptions, AndroidBtModal} from './components/AndroidBtModal';
import {createEmptyJob, createInitialJob} from './utils/simaExchange';
import {
  calcAzimuthAndDist,
  calcPointFromPolar,
  DEFAULT_HT_PRESETS,
  DEFAULT_POINT_PREFIX_PRESETS,
  DEFAULT_RADIAL_POINT_KINDS,
  degToRad,
  FEATURE_CODES,
  formatTiltDMS,
  normalizeRad,
  PRISM_PRESETS,
  radToArcSec,
  resolveUniquePointName,
  signedAngleDiffRad,
  stepPointName,
} from './utils/surveyMath';
import {
  playErrorBeep,
  playMeasuringBeep,
  playOriginBeep,
  playSuccessBeep,
  playUiBeep,
  triggerConnectionFeedback,
  triggerObserveFeedback,
  triggerOriginTieFeedback,
  triggerPrismLockFeedback,
} from './utils/soundEngine';
import {
  matchRemoteBinding,
  normalizeShutterConfig,
} from './utils/remoteShutter';
import {
  buildStationGroups,
  recalculateStationGroupInJob,
  RetroactiveStationEditParams,
} from './utils/stationGroups';

import {
  FieldPocketTopBar,
  FieldPocketHardwareBar,
  TargetBadgeButton,
  TargetPrismModal,
} from './components/FieldPocketChrome';
import {HomeTileMenu} from './components/HomeTileMenu';
import {JobsManagerPanel} from './components/JobsManagerPanel';
import {MeasureTopoPanel} from './components/MeasureTopoPanel';
import {ElectronicFieldbookPanel} from './components/ElectronicFieldbookPanel';
import {CrossSectionPanel} from './components/CrossSectionPanel';
import {StakeoutPanel} from './components/StakeoutPanel';
import {CogoIntersectionPanel} from './components/CogoIntersectionPanel';
import {PointsManagerPanel} from './components/PointsManagerPanel';
import {TraversePanel} from './components/TraversePanel';
import {DataExchangePanel} from './components/DataExchangePanel';
import {SettingsScreen, SettingsSection} from './components/SettingsScreen';
import {SurveyPlanMap} from './components/SurveyPlanMap';
import {PlaneTablePanel} from './components/PlaneTablePanel';
import {SiteCameraPanel} from './components/SiteCameraPanel';
import {StationSetupPanel} from './components/StationSetupPanel';
import {StationRetroactiveEditModal} from './components/StationRetroactiveEditModal';
import {InspectionPanel} from './components/InspectionPanel';
import {AlertTriangle, Bluetooth, CheckCircle2, Compass, Pin, X} from 'lucide-react';
import {ElectronicLevelModal, isTiltExceeded} from './components/ElectronicLevelModal';
import {NumericKeypad} from './components/NumericKeypad';
import {PointVisibilityModal} from './components/PointVisibilityModal';
import {getVisiblePoints} from './utils/pointVisibility';

const JOBS_STORAGE_KEY = 's5_sokurimo_jobs_v1';
const ACTIVE_JOB_KEY = 's5_sokurimo_active_job_v1';
const SETTINGS_STORAGE_KEY = 's5_sokurimo_settings_v1';
const LAST_TAB_KEY = 's5_sokurimo_last_tab_v1';
const PIN_IMMERSIVE_STORAGE_KEY = 's5_android_pin_immersive_v1';

const TAB_TITLES: Record<AppTab, string> = {
  home: 'ホーム',
  jobs: '現場管理',
  observe: '現況観測',
  fieldbook: '電子野帳',
  cross_section: '縦横断観測',
  stakeout: '測設',
  cogo: '座標計算',
  browse: 'データ管理',
  traverse: 'トラバース計算',
  exchange: 'データ入出力',
  settings: '設定・接続',
  map: '図面マップ (GIS・既知点)',
  plane_table: '電子平板',
  camera: '写真・メモリンク',
  tie: '検測・辺長観測',
  setup: '器械設置',
  inspect: '検測・辺長観測',
};

const HARDWARE_BAR_TABS = new Set<AppTab>([
  'observe',
  'fieldbook',
  'cross_section',
  'stakeout',
  'setup',
  'inspect',
]);

const DEFAULT_SETTINGS: AppSettings = {
  checksumEnabled: false,
  defaultTwoFace: false,
  stakeToleranceMm: 10,
  inspectToleranceMm: 10,
  backsightToleranceMm: 15,
  twoFaceToleranceSec: 20,
  tiltToleranceSec: 30,
  tempC: 20.0,
  pressureHpa: 1013.2,
  curvatureRefraction: true,
  coordDecimals: 3,
  beepOnMeasure: true,
  voiceGuidance: true,
  backgroundMap: 'gsi_pale',
  showConfirmOnRecord: false,
  obsResultAutoClose1s: false,
  continuousIntervalMs: 2500,
  targetPresets: PRISM_PRESETS,
  htPresets: DEFAULT_HT_PRESETS,
  pointPrefixPresets: DEFAULT_POINT_PREFIX_PRESETS,
  featureCodes: FEATURE_CODES,
  codePrefixLinks: {},
  linkCodePrefixEnabled: true,
  perPrefixNumbering: true,
  avoidDuplicatePointName: true,
  stakeAutoAdvance: 'next',
  stakeOnlyUnstaked: false,
  radialPointKinds: DEFAULT_RADIAL_POINT_KINDS,
  defaultObsPointName: 'P101',
  defaultFieldbookPointName: 'T-1',
  defaultCrossSectionName: 'C1',
  servoSpeeds: {...DEFAULT_SERVO_SLEW_SPEEDS},
  sound: {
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
    vibrationEnabled: true,
  },
  shutter: normalizeShutterConfig({
    enabled: true,
    triggerKey: 'AudioVolumeUp',
    triggerLabel: 'VOL_UP (音量＋)',
    debounceMs: 600,
  }),
  importSettings: {
    coordOrder: 'XY',
    skipHeader: false,
    scaleFactor: 1.0,
    defaultPointType: 'stakeout',
    replaceExisting: false,
  },
};

function loadInitialJobs(): SurveyJob[] {
  try {
    const raw = localStorage.getItem(JOBS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as SurveyJob[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map((j) => {
          const fallbackSid = j.station?.isOriented
            ? j.station.sessionId || `${j.id}_st_init`
            : j.station?.sessionId;
          const normalizedStation: StationSetup = j.station
            ? {
                ...j.station,
                sessionId: fallbackSid,
                setupConfirmed:
                  j.station.isOriented && j.station.setupConfirmed === undefined
                    ? true
                    : j.station.setupConfirmed,
              }
            : j.station;
          const normalizedHistory =
            j.stationHistory && j.stationHistory.length > 0
              ? j.stationHistory
              : normalizedStation?.isOriented
              ? [normalizedStation]
              : [];
          return {
            ...j,
            station: normalizedStation,
            stationHistory: normalizedHistory,
            photos: j.photos ?? [],
            traverseHistory: j.traverseHistory ?? [],
            tieHistory: j.tieHistory ?? [],
            mapOverlay: j.mapOverlay ?? null,
            memos: j.memos ?? [],
            structures: j.structures ?? [],
            rounds: j.rounds ?? [],
            crossSections: j.crossSections ?? [],
            alignmentRoute: j.alignmentRoute ?? null,
            hiddenPointIds: Array.isArray(j.hiddenPointIds) ? j.hiddenPointIds : [],
          };
        });
      }
    }
  } catch {
    // fallback
  }
  return [
    createInitialJob('FIELD_サンプル現場', 'job_demo_sokurimo'),
    createInitialJob('令和8年度 道路改良B工区', 'job_road_b'),
  ];
}

function loadInitialSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AppSettings>;
      return {
        ...DEFAULT_SETTINGS,
        ...parsed,
        codePrefixLinks: parsed.codePrefixLinks ?? {},
        linkCodePrefixEnabled: parsed.linkCodePrefixEnabled ?? true,
        perPrefixNumbering: parsed.perPrefixNumbering ?? true,
        avoidDuplicatePointName: parsed.avoidDuplicatePointName ?? true,
        stakeAutoAdvance: parsed.stakeAutoAdvance ?? 'next',
        stakeOnlyUnstaked: parsed.stakeOnlyUnstaked ?? false,
        servoSpeeds: normalizeServoSlewSpeeds(parsed.servoSpeeds),
        sound: {...DEFAULT_SETTINGS.sound, ...(parsed.sound ?? {})},
        shutter: normalizeShutterConfig(parsed.shutter),
        importSettings: {...DEFAULT_SETTINGS.importSettings, ...(parsed.importSettings ?? {})},
      };
    }
  } catch {
    // ignore
  }
  return DEFAULT_SETTINGS;
}

export default function App() {
  const [jobs, setJobs] = useState<SurveyJob[]>(loadInitialJobs);
  const [activeJobId, setActiveJobId] = useState<string>(() => {
    const saved = localStorage.getItem(ACTIVE_JOB_KEY);
    const list = loadInitialJobs();
    if (saved && list.some((j) => j.id === saved)) return saved;
    return list[0].id;
  });
  const [settings, setSettings] = useState<AppSettings>(loadInitialSettings);

  const [activeTab, setActiveTab] = useState<AppTab>('home');
  const [inspectSubTab, setInspectSubTab] = useState<'inspect' | 'tie'>('inspect');
  const [lastActiveTab, setLastActiveTab] = useState<AppTab>(() => {
    const saved = localStorage.getItem(LAST_TAB_KEY) as AppTab | null;
    if (saved === 'tie') return 'inspect';
    return saved && saved !== 'home' ? saved : 'observe';
  });

  const job = jobs.find((j) => j.id === activeJobId) ?? jobs[0];
  const visiblePoints = useMemo(
    () => getVisiblePoints(job.points, job.hiddenPointIds),
    [job.points, job.hiddenPointIds]
  );
  const hiddenPointCount = job.points.length - visiblePoints.length;

  const activeTargetPresets =
    settings.targetPresets && settings.targetPresets.length > 0
      ? settings.targetPresets
      : PRISM_PRESETS;
  const activeHtPresets =
    settings.htPresets && settings.htPresets.length > 0
      ? settings.htPresets
      : DEFAULT_HT_PRESETS;
  const activePointPrefixPresets =
    settings.pointPrefixPresets && settings.pointPrefixPresets.length > 0
      ? settings.pointPrefixPresets
      : DEFAULT_POINT_PREFIX_PRESETS;
  const activeFeatureCodes =
    settings.featureCodes && settings.featureCodes.length > 0
      ? settings.featureCodes
      : FEATURE_CODES;
  const activeRadialPointKinds =
    settings.radialPointKinds && settings.radialPointKinds.length > 0
      ? settings.radialPointKinds
      : DEFAULT_RADIAL_POINT_KINDS;

  const [selectedPrism, setSelectedPrism] = useState<PrismPreset>(() => activeTargetPresets[0]);
  const [ht, setHt] = useState<number>(() => activeTargetPresets[0].defaultHt);
  const [htUnset, setHtUnset] = useState<boolean>(false);
  const [nextPointName, setNextPointName] = useState<string>(
    () => settings.defaultObsPointName?.trim() || 'P101'
  );
  const [stakeoutTargetId, setStakeoutTargetId] = useState<string | null>(
    job.points.find((p) => p.type === 'stakeout')?.id ?? null
  );
  const [mapFocusSeq, setMapFocusSeq] = useState<number>(0);
  const [prevStationName, setPrevStationName] = useState<string | null>(null);
  const [setupReturnTab, setSetupReturnTab] = useState<AppTab>('observe');
  const [crossSectionScreen, setCrossSectionScreen] = useState<'hub' | 'work'>('hub');
  const [crossSectionMode, setCrossSectionMode] = useState<CrossSectionRecord['mode']>('cross');
  const [crossSectionSamples, setCrossSectionSamples] = useState<CrossSectionSample[]>([]);
  const [showTargetModal, setShowTargetModal] = useState<boolean>(false);
  const [showLevelModal, setShowLevelModal] = useState<boolean>(false);
  const [showSplash, setShowSplash] = useState<boolean>(true);
  const [stationConfirmOpen, setStationConfirmOpen] = useState<boolean>(false);
  const [retroactiveStationEditOpen, setRetroactiveStationEditOpen] = useState<boolean>(false);
  const [pointVisibilityOpen, setPointVisibilityOpen] = useState<boolean>(false);
  const [cameraTargetPoint, setCameraTargetPoint] = useState<SurveyPoint | null>(null);
  const [cameraAutoCapture, setCameraAutoCapture] = useState<boolean>(false);
  const [cameraReturnTab, setCameraReturnTab] = useState<AppTab>('map');
  const [settingsRequest, setSettingsRequest] = useState<
    {section: SettingsSection; seq: number} | undefined
  >(undefined);
  const [gisLayersByJob, setGisLayersByJob] = useState<Record<string, GisLayer[]>>({});
  const [planeTableHistoryByJob, setPlaneTableHistoryByJob] = useState<
    Record<
      string,
      {
        undo: Array<{
          points: SurveyPoint[];
          lines: SurveyLine[];
          memos: CadMemo[];
          structures: CadStructure[];
        }>;
        redo: Array<{
          points: SurveyPoint[];
          lines: SurveyLine[];
          memos: CadMemo[];
          structures: CadStructure[];
        }>;
      }
    >
  >({});
  const loadedGisJobsRef = useRef<Set<string>>(new Set());
  const prevJobZoneRef = useRef<{jobId: string; zone: number}>({
    jobId: job.id,
    zone: job.zone,
  });

  const handleOpenSettingsSection = (section: SettingsSection) => {
    setSettingsRequest((prev) => ({section, seq: (prev?.seq ?? 0) + 1}));
    setActiveTab('settings');
  };

  const driverRef = useRef<TrimbleS5Driver | null>(null);
  if (!driverRef.current) {
    driverRef.current = new TrimbleS5Driver(job.station);
  }

  const [telemetry, setTelemetry] = useState<S5Telemetry>(() => driverRef.current!.getTelemetry());
  const [simPrism, setSimPrism] = useState<SimPrismState>(() => driverRef.current!.getSimPrism());
  const [connectionMode, setConnectionMode] = useState<ConnectionMode>(() =>
    TrimbleS5Driver.isAndroidNative()
      ? TrimbleS5Driver.isFtConnectAvailable()
        ? 'android_ftconnect'
        : 'android_bt'
      : 'simulator'
  );
  const [connectionState, setConnectionState] = useState<ConnectionState>(() =>
    TrimbleS5Driver.isAndroidNative() ? 'disconnected' : 'connected'
  );
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [connectionBanner, setConnectionBanner] = useState<{
    id: number;
    variant: 'success' | 'error' | 'info';
    title: string;
    detail?: string;
  } | null>(null);
  const connectionBannerTimerRef = useRef<number | null>(null);
  const showConnectionBanner = useCallback(
    (variant: 'success' | 'error' | 'info', title: string, detail?: string) => {
      if (connectionBannerTimerRef.current) {
        window.clearTimeout(connectionBannerTimerRef.current);
      }
      const id = Date.now();
      setConnectionBanner({id, variant, title, detail});
      connectionBannerTimerRef.current = window.setTimeout(() => {
        setConnectionBanner((curr) => (curr?.id === id ? null : curr));
      }, 5000);
    },
    []
  );
  const [androidBtModalOpen, setAndroidBtModalOpen] = useState<boolean>(false);
  const [androidBtConnectingAddr, setAndroidBtConnectingAddr] = useState<string | null>(null);
  const [androidBtError, setAndroidBtError] = useState<string | null>(null);
  const [isScreenPinned, setIsScreenPinned] = useState<boolean>(
    () => TrimbleS5Driver.getAndroidBridge()?.isScreenPinned?.() ?? false
  );
  const [pinImmersive, setPinImmersive] = useState<boolean>(() => {
    try {
      return localStorage.getItem(PIN_IMMERSIVE_STORAGE_KEY) !== 'false';
    } catch {
      return true;
    }
  });
  const [pinSettingsHintOpen, setPinSettingsHintOpen] = useState<boolean>(false);
  const [commLogs, setCommLogs] = useState<CommLogEntry[]>([]);
  const lastShutterAtRef = useRef<number>(0);
  const settingsRef = useRef<AppSettings>(settings);
  const connectionModeRef = useRef<ConnectionMode>(connectionMode);
  const [ftJoystickConfig, setFtJoystickConfig] = useState<FtJoystickConfig>(() =>
    driverRef.current!.getFtJoystickConfig()
  );
  const prevTelFlagsRef = useRef<{
    telInitialized: boolean;
    s5Verified: boolean;
    isSearching: boolean;
    prismLocked: boolean;
    tiltError: boolean;
    lastTiltWarnAt: number;
  }>({
    telInitialized: false,
    s5Verified: false,
    isSearching: false,
    prismLocked: false,
    tiltError: false,
    lastTiltWarnAt: 0,
  });
  const searchCancelledRef = useRef(false);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    connectionModeRef.current = connectionMode;
  }, [connectionMode]);

  useEffect(() => {
    if (!showSplash) return;
    const timer = window.setTimeout(() => setShowSplash(false), 1300);
    return () => window.clearTimeout(timer);
  }, [showSplash]);

  // Persist state
  useEffect(() => {
    try {
      localStorage.setItem(JOBS_STORAGE_KEY, JSON.stringify(jobs));
      localStorage.setItem(ACTIVE_JOB_KEY, activeJobId);
    } catch {
      // ignore quota limits
    }
  }, [jobs, activeJobId]);

  // Load GIS layers from IndexedDB when switching jobs
  useEffect(() => {
    const jid = job.id;
    const jZone = job.zone;
    if (loadedGisJobsRef.current.has(jid)) return;
    loadedGisJobsRef.current.add(jid);
    loadJobGisLayersFromIdb(jid).then((layers) => {
      if (layers.length === 0) return;
      const reprojected = reprojectGisLayersToZone(layers, jZone);
      setGisLayersByJob((prev) => {
        const existing = prev[jid] ?? [];
        if (existing.length > 0) return prev;
        return {...prev, [jid]: reprojected};
      });
    });
  }, [job.id, job.zone]);

  // Reproject GIS layers automatically if the job's JGD2011 zone changes
  useEffect(() => {
    const prev = prevJobZoneRef.current;
    if (prev.jobId === job.id && prev.zone !== job.zone) {
      setGisLayersByJob((curr) => {
        const list = curr[job.id];
        if (!list || list.length === 0) return curr;
        const nextList = reprojectGisLayersToZone(list, job.zone);
        saveJobGisLayersToIdb(job.id, nextList);
        return {...curr, [job.id]: nextList};
      });
    }
    prevJobZoneRef.current = {jobId: job.id, zone: job.zone};
  }, [job.id, job.zone]);

  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // ignore
    }
  }, [settings]);

  useEffect(() => {
    setSelectedPrism((prev) => {
      const updated = activeTargetPresets.find((p) => p.id === prev.id);
      if (!updated) return prev;
      if (
        updated.name === prev.name &&
        updated.kind === prev.kind &&
        updated.constantMm === prev.constantMm &&
        updated.defaultHt === prev.defaultHt &&
        Boolean(updated.isNonPrism) === Boolean(prev.isNonPrism)
      ) {
        return prev;
      }
      return updated;
    });
  }, [activeTargetPresets]);

  useEffect(() => {
    if (activeTab !== 'home' && activeTab !== 'setup') {
      const persisted = activeTab === 'tie' ? 'inspect' : activeTab;
      setLastActiveTab(persisted);
      localStorage.setItem(LAST_TAB_KEY, persisted);
    }
  }, [activeTab]);

  // Connect simulator on boot
  useEffect(() => {
    const driver = driverRef.current!;
    const unsubTel = driver.subscribeTelemetry((t, p) => {
      setTelemetry(t);
      setSimPrism(p);
      setFtJoystickConfig(driver.getFtJoystickConfig());

      const prev = prevTelFlagsRef.current;
      const curSound = settingsRef.current.sound;
      const isReal = connectionModeRef.current !== 'simulator';
      const now = Date.now();
      const tolSec = settingsRef.current.tiltToleranceSec ?? 30;
      const tiltOver = isTiltExceeded(t, tolSec, connectionModeRef.current);
      const lockedNow = Boolean(
        t.prismLocked && t.edmMode !== 'DR' && t.trackingMode !== 'MANUAL'
      );

      if (!prev.telInitialized) {
        prev.telInitialized = true;
        prev.s5Verified = !!t.s5Verified;
        prev.isSearching = !!t.isSearching;
        prev.prismLocked = lockedNow;
        prev.tiltError = tiltOver;
        return;
      }

      if (isReal && !prev.s5Verified && t.s5Verified) {
        const modelName = t.instrumentModel || 'トリンブルS5';
        triggerConnectionFeedback(
          curSound,
          'verified',
          `${modelName}の応答を確認しました`
        );
        showConnectionBanner('success', 'TS接続・応答確認完了', `${modelName} から応答を受信しました`);
      }

      const prismCaught = Boolean(!prev.prismLocked && lockedNow && t.s5Verified);
      if (prismCaught) {
        triggerPrismLockFeedback(curSound, 'プリズムをキャッチしました');
        showConnectionBanner('success', 'プリズムをキャッチしました！', '自動追尾ロック中');
      }

      if (prev.isSearching && !t.isSearching) {
        if (searchCancelledRef.current) {
          searchCancelledRef.current = false;
          triggerConnectionFeedback(curSound, 'info', 'サーチを中止しました');
        } else if (lockedNow) {
          if (!prismCaught) {
            triggerPrismLockFeedback(curSound, 'プリズムをロックしました');
            showConnectionBanner('success', 'プリズムをロックしました', 'サーチ完了・自動追尾中');
          }
        } else {
          triggerConnectionFeedback(curSound, 'info', 'プリズムが見つかりませんでした');
        }
      }

      if (tiltOver && (!prev.tiltError || now - prev.lastTiltWarnAt > 15000)) {
        prev.lastTiltWarnAt = now;
        triggerConnectionFeedback(
          curSound,
          'error',
          connectionModeRef.current === 'android_ftconnect'
            ? 'チルトが範囲外です。整準を確認してください'
            : `チルトが設定範囲プラスマイナス${tolSec}秒を超えています`
        );
      }

      prev.s5Verified = !!t.s5Verified;
      prev.isSearching = !!t.isSearching;
      prev.prismLocked = lockedNow;
      prev.tiltError = tiltOver;
    });
    const unsubLog = driver.subscribeLog((entry) => {
      setCommLogs((prev) => [entry, ...prev].slice(0, 120));
    });
    const unsubLost = driver.subscribeConnectionLost((reason) => {
      setConnectionState('error');
      setConnectionError(reason);
      triggerConnectionFeedback(settingsRef.current.sound, 'disconnected', 'TSとの接続が切れました');
      showConnectionBanner('error', 'TS接続が切断されました', reason);
    });

    if (TrimbleS5Driver.isAndroidNative()) {
      driver.initAndroidIdleMode();
      setConnectionMode(
        TrimbleS5Driver.isFtConnectAvailable() ? 'android_ftconnect' : 'android_bt'
      );
      setConnectionState('disconnected');
    } else {
      driver.connectSimulator().then(() => {
        setConnectionMode('simulator');
        setConnectionState('connected');
        driver.setAtmosphere(
          settingsRef.current.tempC ?? 20.0,
          settingsRef.current.pressureHpa ?? 1013.2
        );
      });
    }

    return () => {
      if (connectionBannerTimerRef.current) {
        window.clearTimeout(connectionBannerTimerRef.current);
      }
      unsubTel();
      unsubLog();
      unsubLost();
      driver.disconnect();
    };
  }, [showConnectionBanner]);

  const wakeLockRef = useRef<{release?: () => Promise<void>} | null>(null);
  const wasWebFullscreenRef = useRef<boolean>(false);

  // Sync Screen Pinning state and lifecycle notifications (Android native + Web/PWA guard)
  useEffect(() => {
    const win = window as unknown as {
      __onAndroidScreenPinChanged?: (pinned: boolean) => void;
      __onAndroidScreenPinAttemptResult?: (pinned: boolean) => void;
      __onAndroidScreenPinBackBlocked?: () => void;
    };

    if (TrimbleS5Driver.isAndroidNative()) {
      win.__onAndroidScreenPinChanged = (pinned: boolean) => {
        setIsScreenPinned(pinned);
        if (pinned) {
          setPinSettingsHintOpen(false);
        }
      };
      win.__onAndroidScreenPinAttemptResult = (pinned: boolean) => {
        setIsScreenPinned(pinned);
        if (pinned) {
          setPinSettingsHintOpen(false);
          showConnectionBanner(
            'success',
            '画面固定 ON',
            'ホーム・履歴キー誤操作をブロック中（解除はヘッダーの「固定中」または端末同時長押し）'
          );
        } else {
          setPinSettingsHintOpen(true);
        }
      };
      win.__onAndroidScreenPinBackBlocked = () => {
        showConnectionBanner(
          'info',
          '画面固定中',
          '戻るボタンでの終了をブロックしました（解除はヘッダーの「固定中」ボタン）'
        );
      };
      setIsScreenPinned(TrimbleS5Driver.getAndroidBridge()?.isScreenPinned?.() ?? false);
      return () => {
        delete win.__onAndroidScreenPinChanged;
        delete win.__onAndroidScreenPinAttemptResult;
        delete win.__onAndroidScreenPinBackBlocked;
      };
    }

    const handleFullscreenChange = () => {
      const isFs = !!document.fullscreenElement;
      if (wasWebFullscreenRef.current && !isFs) {
        setIsScreenPinned(false);
        wakeLockRef.current?.release?.().catch(() => {});
        wakeLockRef.current = null;
      }
      wasWebFullscreenRef.current = isFs;
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
    };
  }, [showConnectionBanner]);

  // Guard accidental browser Back / Tab close while screen pinning is active
  useEffect(() => {
    if (!isScreenPinned) return;
    if (!TrimbleS5Driver.isAndroidNative()) {
      try {
        window.history.pushState({s5ScreenPinned: true}, '');
      } catch {
        // ignore
      }
    }
    const handlePopState = () => {
      if (!TrimbleS5Driver.isAndroidNative()) {
        try {
          window.history.pushState({s5ScreenPinned: true}, '');
        } catch {
          // ignore
        }
        showConnectionBanner(
          'info',
          '画面固定中',
          '誤操作防止のため戻る操作をブロックしました（解除はヘッダーの「固定中」ボタン）'
        );
      }
    };
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('popstate', handlePopState);
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [isScreenPinned, showConnectionBanner]);

  const handleToggleScreenPinning = useCallback(async () => {
    playUiBeep(settingsRef.current.sound);
    const bridge = TrimbleS5Driver.getAndroidBridge();
    if (bridge) {
      if (isScreenPinned) {
        bridge.stopScreenPinning?.();
        setIsScreenPinned(false);
        setPinSettingsHintOpen(false);
        showConnectionBanner('info', '画面固定を解除しました');
      } else {
        bridge.startScreenPinning?.(pinImmersive);
      }
      return;
    }

    // Web / PWA fallback: Fullscreen + WakeLock + Back/Close guard
    if (isScreenPinned) {
      if (document.fullscreenElement) {
        try {
          await document.exitFullscreen();
        } catch {
          // ignore
        }
      }
      wasWebFullscreenRef.current = false;
      wakeLockRef.current?.release?.().catch(() => {});
      wakeLockRef.current = null;
      setIsScreenPinned(false);
      showConnectionBanner('info', '画面固定を解除しました');
    } else {
      let enteredFullscreen = false;
      try {
        if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
          await document.documentElement.requestFullscreen();
          enteredFullscreen = !!document.fullscreenElement;
          wasWebFullscreenRef.current = enteredFullscreen;
        }
      } catch {
        enteredFullscreen = false;
      }
      try {
        const nav = navigator as unknown as {
          wakeLock?: {request: (type: 'screen') => Promise<{release?: () => Promise<void>}>};
        };
        if (nav.wakeLock?.request) {
          wakeLockRef.current = await nav.wakeLock.request('screen');
        }
      } catch {
        // ignore wakeLock errors
      }
      setIsScreenPinned(true);
      showConnectionBanner(
        'success',
        enteredFullscreen ? '全画面・誤操作ガード ON' : '誤操作ガード ON',
        enteredFullscreen
          ? '全画面表示・画面消灯防止・誤操作ガードが有効です（OSのホーム固定はAndroidアプリ版で対応）'
          : '画面消灯防止・戻る/タブ閉じ防止が有効です（OSのホーム固定はAndroidアプリ版で対応）'
      );
    }
  }, [isScreenPinned, pinImmersive, showConnectionBanner]);

  const handleTogglePinImmersive = useCallback(
    (enabled: boolean) => {
      setPinImmersive(enabled);
      try {
        localStorage.setItem(PIN_IMMERSIVE_STORAGE_KEY, enabled ? 'true' : 'false');
      } catch {
        // ignore
      }
      if (isScreenPinned) {
        TrimbleS5Driver.getAndroidBridge()?.setImmersiveMode?.(enabled);
      }
    },
    [isScreenPinned]
  );

  const handleOpenScreenPinSettings = useCallback(() => {
    playUiBeep(settingsRef.current.sound);
    TrimbleS5Driver.getAndroidBridge()?.openScreenPinningSettings?.();
  }, []);

  const handleOpenFtConnect = useCallback(() => {
    playUiBeep(settingsRef.current.sound);
    const bridge = TrimbleS5Driver.getAndroidBridge();
    if (bridge) {
      const ok = bridge.openFtConnectApp?.() ?? false;
      if (!ok) {
        showConnectionBanner(
          'error',
          'FTConnectを開けませんでした',
          '端末にFTConnectがインストールされているか確認してください'
        );
      }
      return;
    }
    showConnectionBanner(
      'info',
      'FTConnectを開く (Android版専用)',
      'Androidアプリ版からタップすると端末のFTConnectを直接起動できます'
    );
  }, [showConnectionBanner]);

  // Periodic ranging beep while single-shot EDM measurement is active (suppressed in TRK continuous mode)
  useEffect(() => {
    if (!telemetry.isMeasuring || telemetry.edmMode === 'TRK') return;
    if ((settings.sound.measuringTone ?? 'beep') === 'none') return;
    playMeasuringBeep(settings.sound);
    const id = window.setInterval(() => {
      playMeasuringBeep(settingsRef.current.sound);
    }, 320);
    return () => window.clearInterval(id);
  }, [telemetry.isMeasuring, telemetry.edmMode, settings.sound]);

  useEffect(() => {
    driverRef.current?.updateContext(
      job.station,
      selectedPrism.constantMm,
      ht,
      job.scaleFactor
    );
  }, [job.station, selectedPrism.constantMm, ht, job.scaleFactor]);

  // Keep stakeout target synced when switching jobs or modifying/importing/hiding points
  useEffect(() => {
    const pool = visiblePoints.length > 0 ? visiblePoints : job.points;
    if (stakeoutTargetId && pool.some((p) => p.id === stakeoutTargetId)) return;
    const fallback =
      pool.find((p) => p.type === 'stakeout') ?? pool[0] ?? null;
    setStakeoutTargetId(fallback?.id ?? null);
  }, [job.id, job.points, visiblePoints, stakeoutTargetId]);

  const updateActiveJob = useCallback(
    (updater: (prev: SurveyJob) => SurveyJob) => {
      setJobs((prevList) =>
        prevList.map((j) => (j.id === activeJobId ? updater(j) : j))
      );
    },
    [activeJobId]
  );

  const handleUpdateHiddenPointIds = useCallback(
    (nextHiddenIds: string[]) => {
      const validIds = new Set(job.points.map((p) => p.id));
      const cleaned = Array.from(new Set(nextHiddenIds.filter((id) => validIds.has(id))));
      updateActiveJob((prev) => ({
        ...prev,
        hiddenPointIds: cleaned,
      }));
      playUiBeep(settings.sound);
    },
    [job.points, settings.sound, updateActiveJob]
  );

  const applyStationToJob = useCallback((prev: SurveyJob, setup: StationSetup): SurveyJob => {
    const nowTime = new Date().toLocaleTimeString('ja-JP', {hour12: false});
    const sid =
      setup.sessionId ||
      (setup.isOriented ? `st_${Date.now()}_${Math.random().toString(36).slice(2, 6)}` : undefined);
    const stamped: StationSetup = {
      ...setup,
      sessionId: sid,
      setupAt: setup.setupAt || (setup.isOriented ? nowTime : undefined),
      setupConfirmed: setup.isOriented ? true : false,
    };
    const prevHist = prev.stationHistory ?? [];
    let nextHist = prevHist;
    if (stamped.isOriented && sid) {
      const idx = prevHist.findIndex((h) => h.sessionId === sid);
      nextHist =
        idx >= 0
          ? prevHist.map((h, i) => (i === idx ? stamped : h))
          : [stamped, ...prevHist];
    }
    return {
      ...prev,
      station: stamped,
      stationHistory: nextHist,
    };
  }, []);

  // Connection handlers
  const handleConnectSimulator = async () => {
    if (TrimbleS5Driver.isAndroidNative()) {
      await handleConnectWebBle();
      return;
    }
    setConnectionError(null);
    setConnectionState('connecting');
    await driverRef.current!.connectSimulator();
    setConnectionMode('simulator');
    setConnectionState('connected');
    triggerConnectionFeedback(settings.sound, 'connected', 'デモモードに接続しました');
  };

  const handleConnectWebBle = async () => {
    setConnectionError(null);
    if (TrimbleS5Driver.isAndroidNative()) {
      setAndroidBtError(null);
      setAndroidBtModalOpen(true);
      return;
    }
    setConnectionState('connecting');
    try {
      await driverRef.current!.connectWebBluetooth();
      driverRef.current!.setAtmosphere(
        settingsRef.current.tempC ?? 20.0,
        settingsRef.current.pressureHpa ?? 1013.2
      );
      setConnectionMode('web_ble');
      setConnectionState('connected');
      triggerConnectionFeedback(settings.sound, 'connected', 'ブルートゥースで接続しました');
      showConnectionBanner('success', 'Bluetooth 接続成功', 'Trimble S5 と通信を開始しました');
    } catch (err) {
      const msg = (err as Error).message;
      setConnectionError(msg);
      setConnectionState('error');
      triggerConnectionFeedback(settings.sound, 'error', 'ブルートゥース接続に失敗しました');
      showConnectionBanner('error', 'Bluetooth 接続失敗', msg);
    }
  };

  const handleSelectAndroidBtDevice = async (
    device: AndroidBluetoothDevice,
    options?: AndroidBtConnectOptions
  ) => {
    setAndroidBtError(null);
    setConnectionError(null);
    setAndroidBtConnectingAddr(device.address);
    setConnectionState('connecting');
    try {
      if (options?.viaFtConnect) {
        await driverRef.current!.connectAndroidFtConnect(device.address, options.deviceType ?? 2);
        setConnectionMode('android_ftconnect');
      } else {
        await driverRef.current!.connectAndroidBluetooth(device.address);
        setConnectionMode('android_bt');
      }
      driverRef.current!.setAtmosphere(
        settingsRef.current.tempC ?? 20.0,
        settingsRef.current.pressureHpa ?? 1013.2
      );
      setConnectionState('connected');
      setAndroidBtConnectingAddr(null);
      setAndroidBtModalOpen(false);
      const viaLabel = options?.viaFtConnect ? 'FTConnect経由' : '直接SLIP';
      const deviceLabel = device.name ? `${device.name} (${viaLabel})` : `Bluetooth (${viaLabel})`;
      showConnectionBanner('success', 'Bluetooth 接続成功', `${deviceLabel} で接続しました`);
      triggerConnectionFeedback(
        settings.sound,
        'connected',
        `${device.name ? `${device.name} に` : 'ブルートゥースで'}${
          options?.viaFtConnect ? ' (FTConnect経由)' : ''
        }接続しました`
      );
    } catch (err) {
      const msg = (err as Error).message;
      setAndroidBtError(msg);
      setConnectionError(msg);
      setConnectionState('error');
      setAndroidBtConnectingAddr(null);
      showConnectionBanner('error', 'Bluetooth 接続失敗', msg);
      triggerConnectionFeedback(settings.sound, 'error', 'ブルートゥース接続に失敗しました');
    }
  };

  const handleChangeHt = useCallback((nextHt: number, nextUnset = false) => {
    setHt(nextUnset ? 0 : Math.max(0, nextHt));
    setHtUnset(nextUnset);
  }, []);

  const lastPrismStateRef = useRef<{
    prism: PrismPreset;
    ht: number;
    htUnset: boolean;
  }>({
    prism: activeTargetPresets[0],
    ht: activeTargetPresets[0].defaultHt,
    htUnset: false,
  });

  const latestSelectionRef = useRef<{
    selectedPrism: PrismPreset;
    ht: number;
    htUnset: boolean;
  }>({selectedPrism, ht, htUnset});
  latestSelectionRef.current = {selectedPrism, ht, htUnset};

  const prevHwTargetRef = useRef<{
    edmMode: EdmMode;
    targetKind?: S5Telemetry['targetKind'];
  }>({
    edmMode: telemetry.edmMode,
    targetKind: telemetry.targetKind,
  });

  // Sync UI target/prism state ONLY when hardware telemetry actually changes (prevents overwriting optimistic UI selection mid-command)
  useEffect(() => {
    const prevHw = prevHwTargetRef.current;
    const hwChanged =
      prevHw.edmMode !== telemetry.edmMode || prevHw.targetKind !== telemetry.targetKind;
    prevHwTargetRef.current = {
      edmMode: telemetry.edmMode,
      targetKind: telemetry.targetKind,
    };
    if (telemetry.isMeasuring) return;
    if (!hwChanged) return;

    const {selectedPrism: curPrism, ht: curHt, htUnset: curHtUnset} = latestSelectionRef.current;
    const hwKind =
      telemetry.edmMode === 'DR'
        ? 'nonprism'
        : telemetry.targetKind ?? (curPrism.kind === 'nonprism' ? 'prism' : curPrism.kind);

    if (hwKind === 'nonprism' && !curPrism.isNonPrism && curPrism.kind !== 'nonprism') {
      lastPrismStateRef.current = {prism: curPrism, ht: curHt, htUnset: curHtUnset};
      const drPreset =
        activeTargetPresets.find((p) => p.isNonPrism || p.kind === 'nonprism') ??
        PRISM_PRESETS.find((p) => p.isNonPrism || p.kind === 'nonprism')!;
      setSelectedPrism(drPreset);
      setHt(drPreset.defaultHt);
      setHtUnset(true);
    } else if (
      hwKind !== 'nonprism' &&
      (curPrism.isNonPrism || curPrism.kind === 'nonprism')
    ) {
      const saved = lastPrismStateRef.current;
      const matched =
        saved && saved.prism.kind === hwKind
          ? saved
          : (() => {
              const found =
                activeTargetPresets.find((p) => p.kind === hwKind) ??
                PRISM_PRESETS.find((p) => p.kind === hwKind) ??
                activeTargetPresets[0];
              return {prism: found, ht: found.defaultHt, htUnset: false};
            })();
      setSelectedPrism(matched.prism);
      setHt(matched.ht);
      setHtUnset(matched.htUnset);
    } else if (
      telemetry.targetKind &&
      telemetry.targetKind !== 'nonprism' &&
      curPrism.kind !== telemetry.targetKind
    ) {
      const nextPreset =
        activeTargetPresets.find((p) => p.kind === telemetry.targetKind) ??
        PRISM_PRESETS.find((p) => p.kind === telemetry.targetKind);
      if (nextPreset) {
        lastPrismStateRef.current = {
          prism: nextPreset,
          ht: nextPreset.defaultHt,
          htUnset: false,
        };
        setSelectedPrism(nextPreset);
        setHt(nextPreset.defaultHt);
        setHtUnset(false);
      }
    }
  }, [telemetry.edmMode, telemetry.targetKind, telemetry.isMeasuring, activeTargetPresets]);

  const handleSetEdmMode = useCallback(
    (mode: EdmMode) => {
      void driverRef.current?.setEdmMode(mode);
      if (mode === 'DR') {
        if (!selectedPrism.isNonPrism && selectedPrism.kind !== 'nonprism') {
          lastPrismStateRef.current = {prism: selectedPrism, ht, htUnset};
        }
        const drPreset =
          activeTargetPresets.find((p) => p.isNonPrism || p.kind === 'nonprism') ??
          PRISM_PRESETS.find((p) => p.isNonPrism || p.kind === 'nonprism')!;
        setSelectedPrism(drPreset);
        setHt(drPreset.defaultHt);
        setHtUnset(true);
      } else if (selectedPrism.isNonPrism || selectedPrism.kind === 'nonprism') {
        const fallbackPrism =
          activeTargetPresets.find((p) => !p.isNonPrism && p.kind !== 'nonprism') ??
          PRISM_PRESETS[0];
        const saved = lastPrismStateRef.current;
        const restore =
          saved && !saved.prism.isNonPrism && saved.prism.kind !== 'nonprism'
            ? saved
            : {prism: fallbackPrism, ht: fallbackPrism.defaultHt, htUnset: false};
        setSelectedPrism(restore.prism);
        setHt(restore.ht);
        setHtUnset(restore.htUnset);
      }
    },
    [activeTargetPresets, ht, htUnset, selectedPrism]
  );

  const handleSelectPrism = (preset: PrismPreset) => {
    const isNonPrismTarget = Boolean(preset.isNonPrism || preset.kind === 'nonprism');
    if (!isNonPrismTarget) {
      lastPrismStateRef.current = {
        prism: preset,
        ht: preset.defaultHt,
        htUnset: false,
      };
    }
    setSelectedPrism(preset);
    setHt(preset.defaultHt);
    setHtUnset(isNonPrismTarget);
    if (isNonPrismTarget) {
      driverRef.current?.setTargetKind('nonprism');
    } else {
      driverRef.current?.setTargetKind(preset.kind);
    }
  };

  const handleUpdateCustomPrismConst = (
    constantMm: number,
    newHt: number,
    nextKind?: PrismPreset['kind'],
    newHtUnset = false
  ) => {
    const resolvedKind = nextKind ?? selectedPrism.kind;
    driverRef.current?.setTargetKind(resolvedKind);
    const resolvedHt = newHtUnset ? 0 : Math.max(0, newHt);
    setSelectedPrism((prev) => {
      const targetKind = nextKind ?? prev.kind;
      const matchedPreset = activeTargetPresets.find(
        (p) => p.kind === targetKind && p.constantMm === constantMm && p.id === prev.id
      );
      let nextPrism: PrismPreset;
      if (matchedPreset) {
        nextPrism = matchedPreset;
      } else if (prev.kind === targetKind && prev.constantMm === constantMm) {
        nextPrism = prev;
      } else {
        const signStr = constantMm > 0 ? `+${constantMm}` : `${constantMm}`;
        const kindLabel =
          targetKind === 'nonprism'
            ? 'ノンプリ'
            : targetKind === 'sheet'
            ? 'シート'
            : 'プリズム';
        nextPrism = {
          ...prev,
          id: `custom_${targetKind}_${constantMm}`,
          kind: targetKind,
          isNonPrism: targetKind === 'nonprism',
          name: `${kindLabel} (${signStr}mm)`,
          constantMm,
        };
      }
      if (!nextPrism.isNonPrism && nextPrism.kind !== 'nonprism') {
        lastPrismStateRef.current = {
          prism: nextPrism,
          ht: resolvedHt,
          htUnset: newHtUnset,
        };
      }
      return nextPrism;
    });
    setHt(resolvedHt);
    setHtUnset(newHtUnset);
  };

  const handleHSetZero = (targetHaDeg = 0) => {
    const f1Ha =
      telemetry.face === 1 ? telemetry.haRad : normalizeRad(telemetry.haRad - Math.PI);
    const currentAz = normalizeRad(f1Ha + job.station.backsightZeroOffsetRad);
    const newTargetHa = degToRad(targetHaDeg);
    const newZeroOffset = normalizeRad(currentAz - newTargetHa);
    driverRef.current?.shiftHorizontalTo(f1Ha, newTargetHa);
    updateActiveJob((prev) => ({
      ...prev,
      station: {
        ...prev.station,
        backsightZeroOffsetRad: newZeroOffset,
      },
    }));
    triggerOriginTieFeedback(
      settings.sound,
      targetHaDeg === 0 ? '水平角をゼロにセットしました' : `水平角を${targetHaDeg}度にセットしました`
    );
  };

  const handleSetTrackingMode = useCallback(
    (m: TrackingMode) => {
      if (telemetry.edmMode === 'DR' && m !== 'MANUAL') {
        playErrorBeep(settings.sound);
        showConnectionBanner(
          'error',
          'ノンプリ(DR)モード中です',
          '自動追尾を使うには測距モードでプリズム(STD等)へ切り替えてください'
        );
        return;
      }
      driverRef.current?.setTrackingMode(m);
      triggerConnectionFeedback(
        settings.sound,
        'info',
        m === 'MANUAL'
          ? '手動視準に切り替えました'
          : m === 'FINELOCK'
          ? 'ファインロックに切り替えました'
          : '自動追尾に切り替えました'
      );
    },
    [settings.sound, telemetry.edmMode, showConnectionBanner]
  );

  const handlePreviewMeasure = useCallback(
    async (params: {
      pointName: string;
      code: string;
      twoFace: boolean;
      dimension: '2D' | '3D';
      obsMode?: 'HV' | 'HD' | 'SD';
      offsetOut?: number;
      offsetRight?: number;
      offsetZ?: number;
    }) => {
      const driver = driverRef.current!;
      const mode = params.obsMode ?? 'SD';
      const offOut = params.offsetOut ?? 0;
      const offRight = params.offsetRight ?? 0;

      if (mode === 'HV') {
        const curTel = driver.getTelemetry();
        return {
          pointName: params.pointName,
          haRad: curTel.haRad,
          vaRad: curTel.vaRad,
          sd: 0,
          hd: 0,
          meas1: curTel,
        };
      }

      const meas1 = await driver.measureSingle();
      if (meas1.lastMeasureError) {
        playErrorBeep(settings.sound);
        return {
          pointName: params.pointName,
          haRad: meas1.haRad,
          vaRad: meas1.vaRad,
          sd: meas1.sd,
          hd: meas1.hd,
          meas1,
        };
      }
      const coord1 = calcPointFromPolar({
        stationX: job.station.stationX,
        stationY: job.station.stationY,
        stationZ: job.station.stationZ,
        hi: job.station.hi,
        ht,
        haRad: meas1.haRad,
        vaRad: meas1.vaRad,
        sd: meas1.sd,
        zeroOffsetRad: job.station.backsightZeroOffsetRad,
        scaleFactor: job.scaleFactor,
        prismConstMm: selectedPrism.constantMm,
        ppm: meas1.ppm,
        face: meas1.face,
        offsetOut: offOut,
        offsetRight: offRight,
        curvatureRefraction: settings.curvatureRefraction ?? true,
      });

      let meas2: S5Telemetry | undefined;
      let meanHaRad = meas1.haRad;
      let meanVaRad = meas1.vaRad;
      let meanSd = meas1.sd;
      let finalHd = coord1.hd;
      let twoFaceCheck: RawObservation['twoFaceCheck'] = undefined;

      if (params.twoFace) {
        const flipped = await driver.changeFace();
        if (!flipped) {
          playErrorBeep(settings.sound);
          return {
            pointName: params.pointName,
            haRad: meas1.haRad,
            vaRad: meas1.vaRad,
            sd: meas1.sd,
            hd: coord1.hd,
            meas1,
            meas2: {
              ...meas1,
              lastMeasureError: '反対面(F2)への旋回に失敗しました',
            },
          };
        }
        await new Promise((r) => setTimeout(r, 250));
        meas2 = await driver.measureSingle();
        if (meas2.lastMeasureError) {
          if (!meas2.lastMeasureError.includes('中止')) {
            await driver.changeFace();
          }
          playErrorBeep(settings.sound);
          return {
            pointName: params.pointName,
            haRad: meas1.haRad,
            vaRad: meas1.vaRad,
            sd: meas1.sd,
            hd: coord1.hd,
            meas1,
            meas2,
          };
        }
        const coord2 = calcPointFromPolar({
          stationX: job.station.stationX,
          stationY: job.station.stationY,
          stationZ: job.station.stationZ,
          hi: job.station.hi,
          ht,
          haRad: meas2.haRad,
          vaRad: meas2.vaRad,
          sd: meas2.sd,
          zeroOffsetRad: job.station.backsightZeroOffsetRad,
          scaleFactor: job.scaleFactor,
          prismConstMm: selectedPrism.constantMm,
          ppm: meas2.ppm,
          face: meas2.face,
          offsetOut: offOut,
          offsetRight: offRight,
          curvatureRefraction: settings.curvatureRefraction ?? true,
        });
        finalHd = (coord1.hd + coord2.hd) / 2;
        meanSd = (meas1.sd + meas2.sd) / 2;

        const effHa1 =
          meas1.face === 2 ? normalizeRad(meas1.haRad - Math.PI) : normalizeRad(meas1.haRad);
        const effHa2 =
          meas2.face === 2 ? normalizeRad(meas2.haRad - Math.PI) : normalizeRad(meas2.haRad);
        const effVa1 =
          meas1.face === 2 ? normalizeRad(Math.PI * 2 - meas1.vaRad) : normalizeRad(meas1.vaRad);
        const effVa2 =
          meas2.face === 2 ? normalizeRad(Math.PI * 2 - meas2.vaRad) : normalizeRad(meas2.vaRad);
        meanHaRad = normalizeRad(effHa1 + signedAngleDiffRad(effHa2, effHa1) / 2);
        meanVaRad = normalizeRad(effVa1 + signedAngleDiffRad(effVa2, effVa1) / 2);

        const dHzSec =
          Math.round(Math.abs(radToArcSec(signedAngleDiffRad(effHa1, effHa2))) * 10) / 10;
        const dVaSec =
          Math.round(Math.abs(radToArcSec(signedAngleDiffRad(effVa1, effVa2))) * 10) / 10;
        const dHdMm = Math.round(Math.abs(coord1.hd - coord2.hd) * 1000 * 10) / 10;
        const exceeded =
          dHzSec > settings.twoFaceToleranceSec ||
          dVaSec > settings.twoFaceToleranceSec ||
          dHdMm > 5;
        twoFaceCheck = {dHzSec, dVaSec, dHdMm, exceeded};

        await driver.changeFace();
      }

      return {
        pointName: params.pointName,
        haRad: meanHaRad,
        vaRad: meanVaRad,
        sd: meanSd,
        hd: finalHd,
        twoFaceCheck,
        meas1,
        meas2,
      };
    },
    [
      job.station,
      job.scaleFactor,
      ht,
      selectedPrism.constantMm,
      settings.twoFaceToleranceSec,
      settings.curvatureRefraction,
    ]
  );

  // Single / Two-Face Observation Measure & Record (with optional preMeasured or Offset/Pole offsets)
  const handleMeasureAndStore = useCallback(
    async (params: {
      pointName: string;
      code: string;
      twoFace: boolean;
      decrementName: boolean;
      dimension: '2D' | '3D';
      pattern: string;
      obsMode?: 'HV' | 'HD' | 'SD';
      offsetOut?: number;
      offsetRight?: number;
      offsetZ?: number;
      preMeasured?: {meas1: S5Telemetry; meas2?: S5Telemetry};
      preComputedCoord?: {x: number; y: number; z: number};
    }): Promise<RawObservation | undefined> => {
      const driver = driverRef.current!;
      const mode = params.obsMode ?? 'SD';
      const offOut = params.offsetOut ?? 0;
      const offRight = params.offsetRight ?? 0;
      const offZ = params.offsetZ ?? 0;

      if (params.preComputedCoord) {
        const curTel = driver.getTelemetry();
        const fx = Number(params.preComputedCoord.x.toFixed(4));
        const fy = Number(params.preComputedCoord.y.toFixed(4));
        const fz = Number(
          (params.dimension === '2D'
            ? job.station.stationZ
            : params.preComputedCoord.z
          ).toFixed(4)
        );
        const inv = calcAzimuthAndDist(
          job.station.stationX,
          job.station.stationY,
          job.station.stationZ,
          fx,
          fy,
          fz
        );
        const sf = job.scaleFactor > 0 ? job.scaleFactor : 1;
        const fVd = fz + ht - (job.station.stationZ + job.station.hi);
        const fHd = inv.hd;
        const groundHd = fHd / sf;
        const fSd = Math.hypot(groundHd, fVd);
        const fHa = normalizeRad(inv.azimuthRad - job.station.backsightZeroOffsetRad);
        const fVa = normalizeRad(Math.atan2(groundHd, fVd));
        const newPoint: SurveyPoint = {
          id: `pt_${Date.now()}`,
          name: params.pointName,
          x: fx,
          y: fy,
          z: fz,
          code: params.code,
          type: 'measured',
          createdAt: new Date().toISOString(),
          stationSessionId: job.station.sessionId,
          stationName: job.station.stationName,
        };
        const newObs: RawObservation = {
          id: `obs_${Date.now()}`,
          pointId: newPoint.id,
          targetName: params.pointName,
          code: params.code,
          face: curTel.face,
          haRad: fHa,
          vaRad: fVa,
          sd: fSd,
          hd: fHd,
          vd: fVd,
          ht,
          htUnset: htUnset || undefined,
          x: fx,
          y: fy,
          z: fz,
          edmMode: curTel.edmMode,
          prismConstMm: selectedPrism.constantMm,
          pattern: params.pattern,
          timestamp: new Date().toLocaleTimeString('ja-JP', {hour12: false}),
          stationSessionId: job.station.sessionId,
          stationName: job.station.stationName,
          backsightName: job.station.backsightName,
        };
        updateActiveJob((prev) => ({
          ...prev,
          points: [...prev.points, newPoint],
          observations: [newObs, ...prev.observations],
        }));
        const stepped = stepPointName(params.pointName, params.decrementName ? -1 : 1);
        const nextResolved =
          (settings.avoidDuplicatePointName ?? true)
            ? resolveUniquePointName(stepped, [...job.points, newPoint], params.decrementName ? -1 : 1).name
            : stepped;
        setNextPointName(nextResolved);
        triggerObserveFeedback(settings.sound, params.pointName);
        return newObs;
      }

      if (mode === 'HV') {
        const curTel = params.preMeasured?.meas1 ?? driver.getTelemetry();
        const newObs: RawObservation = {
          id: `obs_${Date.now()}`,
          targetName: params.pointName,
          code: `${params.code} (角度のみ)`,
          face: curTel.face,
          haRad: curTel.haRad,
          vaRad: curTel.vaRad,
          sd: 0,
          hd: 0,
          vd: 0,
          ht,
          htUnset: htUnset || undefined,
          x: job.station.stationX,
          y: job.station.stationY,
          z: job.station.stationZ,
          edmMode: curTel.edmMode,
          prismConstMm: selectedPrism.constantMm,
          pattern: params.pattern,
          timestamp: new Date().toLocaleTimeString('ja-JP', {hour12: false}),
          stationSessionId: job.station.sessionId,
          stationName: job.station.stationName,
          backsightName: job.station.backsightName,
        };
        updateActiveJob((prev) => ({
          ...prev,
          observations: [newObs, ...prev.observations],
        }));
        const stepped = stepPointName(params.pointName, params.decrementName ? -1 : 1);
        const nextResolved =
          (settings.avoidDuplicatePointName ?? true)
            ? resolveUniquePointName(stepped, job.points, params.decrementName ? -1 : 1).name
            : stepped;
        setNextPointName(nextResolved);
        triggerObserveFeedback(settings.sound, `${params.pointName} 角度記録`);
        return newObs;
      }

      const meas1 = params.preMeasured?.meas1 ?? (await driver.measureSingle());
      if (meas1.lastMeasureError) {
        playErrorBeep(settings.sound);
        return undefined;
      }
      const coord1 = calcPointFromPolar({
        stationX: job.station.stationX,
        stationY: job.station.stationY,
        stationZ: job.station.stationZ,
        hi: job.station.hi,
        ht,
        haRad: meas1.haRad,
        vaRad: meas1.vaRad,
        sd: meas1.sd,
        zeroOffsetRad: job.station.backsightZeroOffsetRad,
        scaleFactor: job.scaleFactor,
        prismConstMm: selectedPrism.constantMm,
        ppm: meas1.ppm,
        face: meas1.face,
        offsetOut: offOut,
        offsetRight: offRight,
        curvatureRefraction: settings.curvatureRefraction ?? true,
      });

      let finalX = coord1.x;
      let finalY = coord1.y;
      let finalZ = params.dimension === '2D' ? job.station.stationZ : coord1.z + offZ;
      let finalHd = coord1.hd;
      let finalVd = coord1.vd;
      let finalHaRad = meas1.haRad;
      let finalVaRad = meas1.vaRad;
      let finalSd = meas1.sd;
      let twoFaceCheck: RawObservation['twoFaceCheck'] = undefined;

      if (params.twoFace) {
        let meas2 = params.preMeasured?.meas2;
        if (!meas2) {
          const flipped = await driver.changeFace();
          if (!flipped) {
            playErrorBeep(settings.sound);
            return undefined;
          }
          await new Promise((r) => setTimeout(r, 250));
          meas2 = await driver.measureSingle();
          if (!meas2.lastMeasureError?.includes('中止')) {
            await driver.changeFace();
          }
        }
        if (meas2.lastMeasureError) {
          playErrorBeep(settings.sound);
          return undefined;
        }
        const coord2 = calcPointFromPolar({
          stationX: job.station.stationX,
          stationY: job.station.stationY,
          stationZ: job.station.stationZ,
          hi: job.station.hi,
          ht,
          haRad: meas2.haRad,
          vaRad: meas2.vaRad,
          sd: meas2.sd,
          zeroOffsetRad: job.station.backsightZeroOffsetRad,
          scaleFactor: job.scaleFactor,
          prismConstMm: selectedPrism.constantMm,
          ppm: meas2.ppm,
          face: meas2.face,
          offsetOut: offOut,
          offsetRight: offRight,
          curvatureRefraction: settings.curvatureRefraction ?? true,
        });
        finalX = (coord1.x + coord2.x) / 2;
        finalY = (coord1.y + coord2.y) / 2;
        finalZ =
          params.dimension === '2D'
            ? job.station.stationZ
            : (coord1.z + coord2.z) / 2 + offZ;
        finalHd = (coord1.hd + coord2.hd) / 2;
        finalVd = (coord1.vd + coord2.vd) / 2;
        finalSd = (meas1.sd + meas2.sd) / 2;

        const effHa1 =
          meas1.face === 2 ? normalizeRad(meas1.haRad - Math.PI) : normalizeRad(meas1.haRad);
        const effHa2 =
          meas2.face === 2 ? normalizeRad(meas2.haRad - Math.PI) : normalizeRad(meas2.haRad);
        const effVa1 =
          meas1.face === 2 ? normalizeRad(Math.PI * 2 - meas1.vaRad) : normalizeRad(meas1.vaRad);
        const effVa2 =
          meas2.face === 2 ? normalizeRad(Math.PI * 2 - meas2.vaRad) : normalizeRad(meas2.vaRad);
        finalHaRad = normalizeRad(effHa1 + signedAngleDiffRad(effHa2, effHa1) / 2);
        finalVaRad = normalizeRad(effVa1 + signedAngleDiffRad(effVa2, effVa1) / 2);

        const dHzSec =
          Math.round(Math.abs(radToArcSec(signedAngleDiffRad(effHa1, effHa2))) * 10) / 10;
        const dVaSec =
          Math.round(Math.abs(radToArcSec(signedAngleDiffRad(effVa1, effVa2))) * 10) / 10;
        const dHdMm = Math.round(Math.abs(coord1.hd - coord2.hd) * 1000 * 10) / 10;
        const exceeded =
          dHzSec > settings.twoFaceToleranceSec ||
          dVaSec > settings.twoFaceToleranceSec ||
          dHdMm > 5;
        twoFaceCheck = {dHzSec, dVaSec, dHdMm, exceeded};
      }

      const newPoint: SurveyPoint = {
        id: `pt_${Date.now()}`,
        name: params.pointName,
        x: Number(finalX.toFixed(4)),
        y: Number(finalY.toFixed(4)),
        z: Number(finalZ.toFixed(4)),
        code: params.code,
        type: 'measured',
        createdAt: new Date().toISOString(),
        stationSessionId: job.station.sessionId,
        stationName: job.station.stationName,
      };

      const newObs: RawObservation = {
        id: `obs_${Date.now()}`,
        pointId: newPoint.id,
        targetName: params.pointName,
        code: params.code,
        face: meas1.face,
        haRad: finalHaRad,
        vaRad: finalVaRad,
        sd: finalSd,
        hd: finalHd,
        vd: finalVd,
        ht,
        htUnset: htUnset || undefined,
        x: newPoint.x,
        y: newPoint.y,
        z: newPoint.z,
        edmMode: meas1.edmMode,
        prismConstMm: selectedPrism.constantMm,
        pattern: params.pattern,
        timestamp: new Date().toLocaleTimeString('ja-JP', {hour12: false}),
        twoFaceCheck,
        stationSessionId: job.station.sessionId,
        stationName: job.station.stationName,
        backsightName: job.station.backsightName,
      };

      updateActiveJob((prev) => ({
        ...prev,
        points: [...prev.points, newPoint],
        observations: [newObs, ...prev.observations],
      }));

      const stepped = stepPointName(params.pointName, params.decrementName ? -1 : 1);
      const nextResolved =
        (settings.avoidDuplicatePointName ?? true)
          ? resolveUniquePointName(stepped, [...job.points, newPoint], params.decrementName ? -1 : 1).name
          : stepped;
      setNextPointName(nextResolved);
      if (twoFaceCheck?.exceeded) {
        playErrorBeep(settings.sound);
      } else {
        triggerObserveFeedback(settings.sound, params.pointName);
      }
      return newObs;
    },
    [
      job.points,
      job.station,
      job.scaleFactor,
      ht,
      htUnset,
      selectedPrism.constantMm,
      settings.avoidDuplicatePointName,
      settings.sound,
      settings.twoFaceToleranceSec,
      settings.curvatureRefraction,
      updateActiveJob,
    ]
  );

  const handleUndoMeasuredObs = useCallback(
    (params: {
      obsId: string;
      pointId?: string;
      restorePointName: string;
      extraPointId?: string;
    }) => {
      updateActiveJob((prev) => ({
        ...prev,
        points: prev.points.filter(
          (p) => p.id !== params.pointId && p.id !== params.extraPointId
        ),
        observations: prev.observations.filter((o) => o.id !== params.obsId),
      }));
      setNextPointName(params.restorePointName);
      playUiBeep(settings.sound);
    },
    [settings.sound, updateActiveJob]
  );

  // Stakeout record
  const handleCompleteStakeout = useCallback(
    async (target: SurveyPoint, radialErrorMm?: number): Promise<boolean> => {
      const meas = await driverRef.current!.measureSingle();
      if (meas.lastMeasureError) {
        playErrorBeep(settings.sound);
        return false;
      }
      const pos = calcPointFromPolar({
        stationX: job.station.stationX,
        stationY: job.station.stationY,
        stationZ: job.station.stationZ,
        hi: job.station.hi,
        ht,
        haRad: meas.haRad,
        vaRad: meas.vaRad,
        sd: meas.sd,
        zeroOffsetRad: job.station.backsightZeroOffsetRad,
        scaleFactor: job.scaleFactor,
        prismConstMm: selectedPrism.constantMm,
        ppm: meas.ppm,
        face: meas.face,
        curvatureRefraction: settings.curvatureRefraction ?? true,
      });

      const measuredRadialMm = Math.round(
        Math.hypot(target.x - pos.x, target.y - pos.y) * 1000
      );
      const effectiveRadialMm = radialErrorMm ?? measuredRadialMm;

      const asBuiltPt: SurveyPoint = {
        id: `so_${Date.now()}`,
        name: `${target.name}_SO`,
        x: Number(pos.x.toFixed(4)),
        y: Number(pos.y.toFixed(4)),
        z: Number(pos.z.toFixed(4)),
        code: '測設確認',
        type: 'measured',
        createdAt: new Date().toISOString(),
        note: `公差差 ${effectiveRadialMm}mm`,
        stationSessionId: job.station.sessionId,
        stationName: job.station.stationName,
      };

      const stakeoutObs: RawObservation = {
        id: `obs_so_${Date.now()}`,
        pointId: asBuiltPt.id,
        targetName: asBuiltPt.name,
        code: '測設確認',
        face: meas.face,
        haRad: meas.haRad,
        vaRad: meas.vaRad,
        sd: meas.sd,
        hd: pos.hd,
        vd: pos.vd,
        ht,
        htUnset: htUnset || undefined,
        x: asBuiltPt.x,
        y: asBuiltPt.y,
        z: asBuiltPt.z,
        edmMode: meas.edmMode,
        prismConstMm: selectedPrism.constantMm,
        pattern: '測設',
        timestamp: new Date().toLocaleTimeString('ja-JP', {hour12: false}),
        stationSessionId: job.station.sessionId,
        stationName: job.station.stationName,
        backsightName: job.station.backsightName,
      };

      updateActiveJob((prev) => ({
        ...prev,
        points: [
          ...prev.points.map((p) =>
            p.id === target.id ? {...p, staked: true, stakedDeltaMm: effectiveRadialMm} : p
          ),
          asBuiltPt,
        ],
        observations: [stakeoutObs, ...prev.observations],
      }));
      triggerObserveFeedback(settings.sound, `${target.name} 測設完了`);
      return true;
    },
    [
      job.station,
      job.scaleFactor,
      ht,
      htUnset,
      selectedPrism.constantMm,
      settings.sound,
      settings.curvatureRefraction,
      updateActiveJob,
    ]
  );

  // CAD Map Handlers (Memo, Tap-Point, Rect/Parallel Polyline)
  const handleAddMemo = useCallback(
    (memo: Omit<CadMemo, 'id' | 'createdAt'>) => {
      updateActiveJob((prev) => ({
        ...prev,
        memos: [
          ...(prev.memos ?? []),
          {
            ...memo,
            id: `memo_${Date.now()}`,
            createdAt: new Date().toISOString(),
          },
        ],
      }));
      playUiBeep(settings.sound);
    },
    [settings.sound, updateActiveJob]
  );

  const handleDeleteMemo = useCallback(
    (id: string) => {
      updateActiveJob((prev) => ({
        ...prev,
        memos: (prev.memos ?? []).filter((m) => m.id !== id),
      }));
    },
    [updateActiveJob]
  );

  const handleAddStructure = useCallback(
    (params: {
      kind: CadStructureKind;
      x: number;
      y: number;
      topZ: number;
      pointId?: string;
      pointName?: string;
    }): CadStructure => {
      const existing = job.structures ?? [];
      const prefix =
        params.kind === 'gutter_u'
          ? 'U側溝'
          : params.kind === 'gutter_l'
          ? 'L側溝'
          : params.kind === 'catch_basin'
          ? '溜桝'
          : params.kind === 'cb'
          ? 'CB'
          : '人孔';
      const count = existing.filter((s) => s.kind === params.kind).length + 1;
      const isGutter = params.kind === 'gutter_u' || params.kind === 'gutter_l';
      const isCb = params.kind === 'cb';
      const defaultDepthMm = isGutter ? 300 : 600;
      const created: CadStructure = {
        id: `str_${Date.now()}`,
        kind: params.kind,
        label: params.pointName ? `${prefix}(${params.pointName})` : `${prefix}${count}`,
        pointId: params.pointId,
        pointName: params.pointName,
        x: params.x,
        y: params.y,
        topZ: Number(params.topZ.toFixed(4)),
        widthMm: isCb ? 120 : isGutter ? 300 : 400,
        depthMm: defaultDepthMm,
        thicknessMm: isCb ? 120 : isGutter ? 50 : undefined,
        tiers: isCb ? 3 : undefined,
        heightOrDiaMm: isCb ? 120 : isGutter ? 50 : 400,
        sumpMm: isGutter || isCb ? undefined : 150,
        pipeDiaMm: isGutter || isCb ? undefined : 150,
        invertZ: Number((params.topZ - (isGutter ? 0.3 : isCb ? 0.6 : 0.45)).toFixed(4)),
        memo: '',
        sketchStrokes: [],
        createdAt: new Date().toISOString(),
      };
      updateActiveJob((prev) => ({
        ...prev,
        structures: [...(prev.structures ?? []), created],
      }));
      playUiBeep(settings.sound);
      return created;
    },
    [job.structures, settings.sound, updateActiveJob]
  );

  const handleUpdateStructure = useCallback(
    (updated: CadStructure) => {
      updateActiveJob((prev) => ({
        ...prev,
        structures: (prev.structures ?? []).map((s) => (s.id === updated.id ? updated : s)),
      }));
      playUiBeep(settings.sound);
    },
    [settings.sound, updateActiveJob]
  );

  const handleDeleteStructure = useCallback(
    (id: string) => {
      updateActiveJob((prev) => ({
        ...prev,
        structures: (prev.structures ?? []).filter((s) => s.id !== id),
      }));
    },
    [updateActiveJob]
  );

  const handleAddPointFromMap = useCallback(
    (pt: {x: number; y: number}) => {
      const name = nextPointName.trim() || `P${job.points.length + 1}`;
      const newPt: SurveyPoint = {
        id: `cadpt_${Date.now()}`,
        name,
        x: pt.x,
        y: pt.y,
        z: job.station.stationZ,
        code: '図上作成',
        type: 'measured',
        createdAt: new Date().toISOString(),
      };
      updateActiveJob((prev) => ({
        ...prev,
        points: [...prev.points, newPt],
      }));
      setNextPointName(stepPointName(name, 1));
      playUiBeep(settings.sound);
    },
    [job.points.length, job.station.stationZ, nextPointName, settings.sound, updateActiveJob]
  );

  const handleAddCadPolyline = useCallback(
    (
      coords: Array<{x: number; y: number}>,
      lineName: string,
      style: LineStyleType,
      closed = false,
      color?: string
    ) => {
      if (coords.length < 2) return;
      const now = Date.now();
      const roundedCoords = coords.map((c) => ({
        x: Number(c.x.toFixed(4)),
        y: Number(c.y.toFixed(4)),
      }));
      if (closed && roundedCoords.length >= 3) {
        const first = roundedCoords[0];
        const last = roundedCoords[roundedCoords.length - 1];
        if (Math.hypot(last.x - first.x, last.y - first.y) > 1e-6) {
          roundedCoords.push({...first});
        }
      }
      const newLine: SurveyLine = {
        id: `ln_${now}_${Math.random().toString(36).slice(2, 5)}`,
        name: lineName,
        style,
        ...(color ? {color} : {}),
        pointIds: [],
        coords: roundedCoords,
      };
      updateActiveJob((prev) => ({
        ...prev,
        lines: [...prev.lines, newLine],
      }));
      playUiBeep(settings.sound);
    },
    [settings.sound, updateActiveJob]
  );

  const pushPlaneTableSnapshot = useCallback(
    (snap: {
      points: SurveyPoint[];
      lines: SurveyLine[];
      memos: CadMemo[];
      structures: CadStructure[];
    }) => {
      setPlaneTableHistoryByJob((prev) => {
        const entry = prev[activeJobId] ?? {undo: [], redo: []};
        return {
          ...prev,
          [activeJobId]: {
            undo: [...entry.undo.slice(-49), snap],
            redo: [],
          },
        };
      });
    },
    [activeJobId]
  );

  const recordPlaneTableUndo = useCallback(() => {
    pushPlaneTableSnapshot({
      points: job.points,
      lines: job.lines,
      memos: job.memos ?? [],
      structures: job.structures ?? [],
    });
  }, [job.lines, job.memos, job.points, job.structures, pushPlaneTableSnapshot]);

  const handlePlaneTableUndo = useCallback(() => {
    const entry = planeTableHistoryByJob[activeJobId];
    if (!entry || entry.undo.length === 0) return;
    const targetSnap = entry.undo[entry.undo.length - 1];
    const currentSnap = {
      points: job.points,
      lines: job.lines,
      memos: job.memos ?? [],
      structures: job.structures ?? [],
    };
    setPlaneTableHistoryByJob((prev) => {
      const cur = prev[activeJobId];
      if (!cur || cur.undo.length === 0) return prev;
      return {
        ...prev,
        [activeJobId]: {
          undo: cur.undo.slice(0, -1),
          redo: [...cur.redo.slice(-49), currentSnap],
        },
      };
    });
    updateActiveJob((prev) => ({
      ...prev,
      points: targetSnap.points,
      lines: targetSnap.lines,
      memos: targetSnap.memos,
      structures: targetSnap.structures,
    }));
    playUiBeep(settings.sound);
  }, [
    activeJobId,
    job.lines,
    job.memos,
    job.points,
    job.structures,
    planeTableHistoryByJob,
    settings.sound,
    updateActiveJob,
  ]);

  const handlePlaneTableRedo = useCallback(() => {
    const entry = planeTableHistoryByJob[activeJobId];
    if (!entry || entry.redo.length === 0) return;
    const targetSnap = entry.redo[entry.redo.length - 1];
    const currentSnap = {
      points: job.points,
      lines: job.lines,
      memos: job.memos ?? [],
      structures: job.structures ?? [],
    };
    setPlaneTableHistoryByJob((prev) => {
      const cur = prev[activeJobId];
      if (!cur || cur.redo.length === 0) return prev;
      return {
        ...prev,
        [activeJobId]: {
          undo: [...cur.undo.slice(-49), currentSnap],
          redo: cur.redo.slice(0, -1),
        },
      };
    });
    updateActiveJob((prev) => ({
      ...prev,
      points: targetSnap.points,
      lines: targetSnap.lines,
      memos: targetSnap.memos,
      structures: targetSnap.structures,
    }));
    playUiBeep(settings.sound);
  }, [
    activeJobId,
    job.lines,
    job.memos,
    job.points,
    job.structures,
    planeTableHistoryByJob,
    settings.sound,
    updateActiveJob,
  ]);

  // Sync Android hardware remote key interception with shutter setting
  useEffect(() => {
    TrimbleS5Driver.getAndroidBridge()?.setRemoteShutterIntercept?.(
      settings.shutter.enabled,
      false
    );
  }, [settings.shutter.enabled]);

  // Global Bluetooth Shutter Key Listener (multi-button arbitrary assignment)
  useEffect(() => {
    if (!settings.shutter.enabled) return;
    const normalized = normalizeShutterConfig(settings.shutter);
    const onKeyDown = (e: KeyboardEvent) => {
      if ((window as unknown as {__remoteShutterCapturing?: boolean}).__remoteShutterCapturing) {
        return;
      }
      const binding = matchRemoteBinding(normalized.bindings, e.key);
      if (!binding || binding.action === 'none') return;

      const el = document.activeElement;
      const isTextControl =
        el &&
        (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT');
      if (isTextControl && (e.key === 'Enter' || e.key === ' ')) {
        return;
      }

      const now = Date.now();
      if (now - lastShutterAtRef.current < normalized.debounceMs) return;
      lastShutterAtRef.current = now;
      e.preventDefault();

      switch (binding.action) {
        case 'measure_store': {
          if (activeTab === 'observe' && !telemetry.isMeasuring) {
            handleMeasureAndStore({
              pointName: nextPointName,
              code: '境界',
              twoFace: settings.defaultTwoFace,
              decrementName: false,
              dimension: '3D',
              pattern: 'パターン1',
              obsMode: 'SD',
            });
          } else if (activeTab === 'stakeout' && !telemetry.isMeasuring) {
            const target = job.points.find((p) => p.id === stakeoutTargetId);
            if (target) {
              handleCompleteStakeout(target);
            } else {
              driverRef.current?.measureSingle();
            }
          } else if (!telemetry.isMeasuring) {
            driverRef.current?.measureSingle();
          }
          break;
        }
        case 'measure_only': {
          if (!telemetry.isMeasuring) {
            playUiBeep(settings.sound);
            driverRef.current?.measureSingle();
          }
          break;
        }
        case 'search_prism': {
          triggerConnectionFeedback(settings.sound, 'info', 'プリズムをサーチします');
          driverRef.current?.searchPrism();
          break;
        }
        case 'toggle_tracking': {
          const nextMode: TrackingMode =
            telemetry.trackingMode === 'AUTOLOCK'
              ? 'FINELOCK'
              : telemetry.trackingMode === 'FINELOCK'
              ? 'MANUAL'
              : 'AUTOLOCK';
          handleSetTrackingMode(nextMode);
          break;
        }
        case 'change_face': {
          const nextFace = telemetry.face === 1 ? 2 : 1;
          triggerConnectionFeedback(settings.sound, 'info', `反転、F${nextFace}`);
          driverRef.current?.changeFace();
          break;
        }
        case 'next_target':
        case 'prev_target': {
          const delta = binding.action === 'next_target' ? 1 : -1;
          playUiBeep(settings.sound);
          if (activeTab === 'stakeout') {
            const stakeList = job.points.filter((p) => p.type === 'stakeout');
            const pool = stakeList.length > 0 ? stakeList : job.points;
            if (pool.length > 0) {
              const idx = pool.findIndex((p) => p.id === stakeoutTargetId);
              const nextIdx =
                idx < 0 ? 0 : (idx + delta + pool.length) % pool.length;
              setStakeoutTargetId(pool[nextIdx].id);
            }
          } else {
            setNextPointName((prev) => stepPointName(prev, delta));
          }
          break;
        }
        case 'toggle_tracklight': {
          playUiBeep(settings.sound);
          driverRef.current?.toggleTracklight();
          break;
        }
        case 'toggle_laser': {
          playUiBeep(settings.sound);
          driverRef.current?.toggleLaserPointer();
          break;
        }
        case 'toggle_level': {
          playUiBeep(settings.sound);
          setShowLevelModal((v) => !v);
          break;
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    connectionMode,
    settings.shutter,
    settings.defaultTwoFace,
    settings.sound,
    settings.curvatureRefraction,
    activeTab,
    telemetry,
    nextPointName,
    job.points,
    job.station,
    job.scaleFactor,
    ht,
    selectedPrism.constantMm,
    stakeoutTargetId,
    handleMeasureAndStore,
    handleCompleteStakeout,
    handleSetTrackingMode,
  ]);

  const isDemo = connectionMode === 'simulator';
  const isFtConnect = connectionMode === 'android_ftconnect';
  const tiltToleranceSec = settings.tiltToleranceSec ?? 30;
  const tiltErrorActive = isTiltExceeded(telemetry, tiltToleranceSec, connectionMode);
  const tiltMagSec = Math.hypot(telemetry.tiltXSec, telemetry.tiltYSec);
  const recentMeasured = visiblePoints.filter((p) => p.type === 'measured').slice(-6).reverse();

  const handleMoveStationToPoint = useCallback(
    (pt: SurveyPoint) => {
      const curName = job.station.stationName;
      if (curName && curName !== pt.name) {
        setPrevStationName(curName);
      }
      const prevStPt = job.points.find((p) => p.name === curName);
      const fallbackBs =
        prevStPt && prevStPt.id !== pt.id
          ? prevStPt
          : job.points.find((p) => p.id !== pt.id && p.type !== 'measured') ??
            job.points.find((p) => p.id !== pt.id);

      updateActiveJob((prev) => ({
        ...prev,
        station: {
          ...prev.station,
          isOriented: false,
          setupConfirmed: false,
          sessionId: undefined,
          setupAt: undefined,
          method: 'known_backsight',
          stationName: pt.name,
          stationX: pt.x,
          stationY: pt.y,
          stationZ: pt.z,
          backsightName: fallbackBs?.name ?? prev.station.backsightName,
          backsightX: fallbackBs?.x ?? prev.station.backsightX,
          backsightY: fallbackBs?.y ?? prev.station.backsightY,
          backsightZ: fallbackBs?.z ?? prev.station.backsightZ,
        },
      }));
      playUiBeep(settings.sound);
      setSetupReturnTab(activeTab === 'setup' || activeTab === 'home' ? 'observe' : activeTab);
      setActiveTab('setup');
    },
    [activeTab, job.points, job.station.stationName, settings.sound, updateActiveJob]
  );

  const handleEditStationGroup = useCallback(
    (params: RetroactiveStationEditParams) => {
      const preview = recalculateStationGroupInJob(job, {
        ...params,
        ppm: telemetry.ppm,
        curvatureRefraction: settings.curvatureRefraction ?? true,
      });
      updateActiveJob((prev) =>
        recalculateStationGroupInJob(prev, {
          ...params,
          ppm: telemetry.ppm,
          curvatureRefraction: settings.curvatureRefraction ?? true,
        }).job
      );
      playSuccessBeep(settings.sound);
      showConnectionBanner(
        'success',
        `器械点 ${params.newStation.name} に修正しました`,
        params.recalculate
          ? `観測 ${preview.updatedObsCount}件・座標点 ${preview.updatedPointCount}点を再計算しました`
          : '設定のみ更新しました（既存座標は変更なし）'
      );
    },
    [
      job,
      settings.curvatureRefraction,
      settings.sound,
      showConnectionBanner,
      telemetry.ppm,
      updateActiveJob,
    ]
  );

  const handleTurnToPoint = useCallback(
    async (pt: SurveyPoint): Promise<boolean> => {
      const {azimuthRad, hd} = calcAzimuthAndDist(
        job.station.stationX,
        job.station.stationY,
        job.station.stationZ,
        pt.x,
        pt.y,
        pt.z
      );
      if (hd < 0.001) {
        playErrorBeep(settings.sound);
        return false;
      }
      const targetHaRad = normalizeRad(azimuthRad - job.station.backsightZeroOffsetRad);
      const reqVd = pt.z + ht - (job.station.stationZ + job.station.hi);
      const groundHd = hd / (job.scaleFactor > 0 ? job.scaleFactor : 1);
      const targetVaRad = normalizeRad(Math.atan2(groundHd, reqVd));
      playUiBeep(settings.sound);
      const ok = (await driverRef.current?.turnToAngles(targetHaRad, targetVaRad)) ?? false;
      if (!ok) {
        playErrorBeep(settings.sound);
      }
      return ok;
    },
    [
      job.station.stationX,
      job.station.stationY,
      job.station.stationZ,
      job.station.hi,
      job.station.backsightZeroOffsetRad,
      job.scaleFactor,
      ht,
      settings.sound,
    ]
  );

  const handleCancelMeasure = useCallback(() => {
    driverRef.current?.cancelMeasure();
    playUiBeep(settings.sound);
  }, [settings.sound]);

  const handleRemoteObserve = useCallback(async (): Promise<string | null> => {
    const driver = driverRef.current;
    if (!driver) return null;
    if (activeTab === 'observe') {
      const rawName =
        nextPointName.trim() || `P${String(recentMeasured.length + 1).padStart(3, '0')}`;
      const resolvedName =
        settings.avoidDuplicatePointName ?? true
          ? resolveUniquePointName(rawName, job.points, 1, job.observations).name
          : rawName;
      const stored = await handleMeasureAndStore({
        pointName: resolvedName,
        code: activeFeatureCodes[0] ?? '境界',
        twoFace: false,
        decrementName: false,
        dimension: '3D',
        pattern: 'パターン1',
        obsMode: 'SD',
      });
      if (!stored) return null;
      return `${stored.targetName} を記録しました (SD ${stored.sd.toFixed(3)}m)`;
    }
    const res = await driver.measureSingle();
    if (res.lastMeasureError) {
      playErrorBeep(settings.sound);
      return null;
    }
    playSuccessBeep(settings.sound);
    return `測距完了 SD ${res.sd.toFixed(3)}m · HD ${res.hd.toFixed(3)}m`;
  }, [
    activeFeatureCodes,
    activeTab,
    handleMeasureAndStore,
    job.observations,
    job.points,
    nextPointName,
    recentMeasured.length,
    settings.avoidDuplicatePointName,
    settings.sound,
  ]);

  const handleOpenCameraForPoint = useCallback(
    (pt: SurveyPoint, returnTo?: AppTab) => {
      playUiBeep(settings.sound);
      setCameraTargetPoint(pt);
      setCameraAutoCapture(true);
      setCameraReturnTab(
        returnTo ?? (activeTab === 'camera' || activeTab === 'home' ? 'map' : activeTab)
      );
      setActiveTab('camera');
    },
    [activeTab, settings.sound]
  );

  const handleUnlinkPointPhotos = useCallback(
    (pt: SurveyPoint) => {
      updateActiveJob((prev) => ({
        ...prev,
        photos: prev.photos.map((ph) =>
          ph.pointId === pt.id || ph.pointName === pt.name
            ? {...ph, pointId: undefined, pointName: undefined}
            : ph
        ),
      }));
      playUiBeep(settings.sound);
    },
    [settings.sound, updateActiveJob]
  );

  const gisLayers = gisLayersByJob[job.id] ?? [];

  const handleAddGisLayer = useCallback(
    (layer: GisLayer) => {
      loadedGisJobsRef.current.add(job.id);
      setGisLayersByJob((prev) => {
        const nextList = [...(prev[job.id] ?? []), layer];
        saveJobGisLayersToIdb(job.id, nextList);
        return {...prev, [job.id]: nextList};
      });
      playSuccessBeep(settings.sound);
    },
    [job.id, settings.sound]
  );

  const handleUpdateGisLayer = useCallback(
    (layerId: string, patch: Partial<GisLayer>) => {
      setGisLayersByJob((prev) => {
        const list = prev[job.id] ?? [];
        const nextList = list.map((l) => (l.id === layerId ? {...l, ...patch} : l));
        saveJobGisLayersToIdb(job.id, nextList);
        return {...prev, [job.id]: nextList};
      });
    },
    [job.id]
  );

  const handleDeleteGisLayer = useCallback(
    (layerId: string) => {
      unregisterPmtilesLayer(layerId);
      deletePmtilesBlobFromIdb(layerId);
      setGisLayersByJob((prev) => {
        const list = prev[job.id] ?? [];
        const nextList = list.filter((l) => l.id !== layerId);
        saveJobGisLayersToIdb(job.id, nextList);
        return {...prev, [job.id]: nextList};
      });
      playUiBeep(settings.sound);
    },
    [job.id, settings.sound]
  );

  const handleImportGisKnownPoints = useCallback(
    (layer: GisLayer): number => {
      const pointFeats = layer.features.filter((f) => f.geometryType === 'Point');
      const sourceFeats = pointFeats.length > 0 ? pointFeats : layer.features;
      const nowIso = new Date().toISOString();
      const baseTs = Date.now();
      const candidates = sourceFeats.map((f, idx) => {
        const base = gisFeatureToSurveyPoint(f, {pointType: 'control'});
        return {
          ...base,
          id: `gis_pt_${baseTs}_${idx}`,
          createdAt: nowIso,
        } satisfies SurveyPoint;
      });

      const existing = job.points;
      const toAdd: SurveyPoint[] = [];
      for (const c of candidates) {
        const dup =
          existing.some(
            (p) =>
              p.name === c.name && Math.hypot(p.x - c.x, p.y - c.y) < 0.005
          ) ||
          toAdd.some(
            (p) =>
              p.name === c.name && Math.hypot(p.x - c.x, p.y - c.y) < 0.005
          );
        if (!dup) toAdd.push(c);
      }

      if (toAdd.length > 0) {
        updateActiveJob((prev) => ({
          ...prev,
          points: [...prev.points, ...toAdd],
        }));
        playSuccessBeep(settings.sound);
      }
      return toAdd.length;
    },
    [job.points, settings.sound, updateActiveJob]
  );

  const handlePromoteGisPoint = useCallback(
    (
      ptData: Omit<SurveyPoint, 'id' | 'createdAt'>,
      action: 'register' | 'station' | 'backsight'
    ): SurveyPoint => {
      const existing = job.points.find(
        (p) =>
          p.name === ptData.name &&
          Math.hypot(p.x - ptData.x, p.y - ptData.y) < 0.005
      );
      const saved: SurveyPoint =
        existing ?? {
          ...ptData,
          id: `gis_pt_${Date.now()}`,
          createdAt: new Date().toISOString(),
        };

      if (action === 'station') {
        const curName = job.station.stationName;
        if (curName && curName !== saved.name) {
          setPrevStationName(curName);
        }
        const prevStPt = job.points.find((p) => p.name === curName);
        const fallbackBs =
          prevStPt && prevStPt.id !== saved.id
            ? prevStPt
            : job.points.find((p) => p.id !== saved.id && p.type !== 'measured') ??
              job.points.find((p) => p.id !== saved.id);

        updateActiveJob((prev) => ({
          ...prev,
          points: existing ? prev.points : [...prev.points, saved],
          station: {
            ...prev.station,
            isOriented: false,
            setupConfirmed: false,
            sessionId: undefined,
            setupAt: undefined,
            method: 'known_backsight',
            stationName: saved.name,
            stationX: saved.x,
            stationY: saved.y,
            stationZ: saved.z,
            backsightName: fallbackBs?.name ?? prev.station.backsightName,
            backsightX: fallbackBs?.x ?? prev.station.backsightX,
            backsightY: fallbackBs?.y ?? prev.station.backsightY,
            backsightZ: fallbackBs?.z ?? prev.station.backsightZ,
          },
        }));
        playUiBeep(settings.sound);
        if (activeTab !== 'setup') {
          setSetupReturnTab(activeTab === 'home' ? 'map' : activeTab);
          setActiveTab('setup');
        }
      } else if (action === 'backsight') {
        updateActiveJob((prev) => ({
          ...prev,
          points: existing ? prev.points : [...prev.points, saved],
          station: {
            ...prev.station,
            backsightName: saved.name,
            backsightX: saved.x,
            backsightY: saved.y,
            backsightZ: saved.z,
          },
        }));
        playUiBeep(settings.sound);
        if (activeTab !== 'setup') {
          setSetupReturnTab(activeTab === 'home' ? 'map' : activeTab);
          setActiveTab('setup');
        }
      } else {
        if (!existing) {
          updateActiveJob((prev) => ({
            ...prev,
            points: [...prev.points, saved],
          }));
        }
        playSuccessBeep(settings.sound);
      }

      return saved;
    },
    [activeTab, job.points, job.station.stationName, settings.sound, updateActiveJob]
  );

  const showHardwareBar = HARDWARE_BAR_TABS.has(activeTab);

  return (
    <div className="h-[100dvh] w-full flex flex-col overflow-hidden bg-[#F6F5F0] text-slate-950">
      {/* Persistent FIELD-POCKET TopBar on all sub-screens except full-screen plane_table */}
      {activeTab !== 'home' && activeTab !== 'plane_table' && (
        <FieldPocketTopBar
          title={TAB_TITLES[activeTab]}
          leftIcon="home"
          station={activeTab === 'map' ? undefined : job.station}
          onStationClick={
            activeTab === 'map'
              ? undefined
              : () => {
                  playUiBeep(settings.sound);
                  setStationConfirmOpen(true);
                }
          }
          onLeftClick={() => {
            playUiBeep(settings.sound);
            setActiveTab('home');
          }}
          rightBadge={
            <div className="flex items-center gap-1 shrink-0">
              {activeTab !== 'map' && (
                <button
                  type="button"
                  onClick={handleOpenFtConnect}
                  title="FTConnectを開く（気泡管）"
                  aria-label="FTConnectを開く"
                  className="min-w-[32px] min-h-[32px] rounded-lg border border-sky-400 bg-sky-50 hover:bg-sky-100 flex items-center justify-center shrink-0 transition-colors"
                >
                  <svg viewBox="0 0 22 22" className="w-5 h-5 shrink-0" aria-hidden="true">
                    <circle cx="11" cy="11" r="9" fill="#ECFDF5" stroke="#0369A1" strokeWidth="1.7" />
                    <circle cx="11" cy="11" r="5" fill="#FFFFFF" stroke="#0284C7" strokeWidth="1.2" />
                    <path d="M11 2V5M11 17V20M2 11H5M17 11H20" stroke="#0369A1" strokeWidth="1.2" strokeLinecap="round" />
                    <circle cx="11" cy="11" r="2.8" fill="#10B981" stroke="#047857" strokeWidth="0.9" />
                    <circle cx="10.1" cy="10.1" r="0.9" fill="#FFFFFF" fillOpacity="0.85" />
                  </svg>
                </button>
              )}
              {showHardwareBar && (
                <TargetBadgeButton
                  selectedPrism={selectedPrism}
                  compact
                  onClick={() => {
                    playUiBeep(settings.sound);
                    setShowTargetModal(true);
                  }}
                />
              )}
              <button
                type="button"
                onClick={handleToggleScreenPinning}
                aria-label={isScreenPinned ? '画面固定を解除' : '画面固定を開始'}
                title={
                  isScreenPinned
                    ? '画面固定中（タップして解除）'
                    : '画面固定（ホーム・履歴への誤操作を防止）'
                }
                className={`min-w-[32px] min-h-[32px] rounded-lg border flex items-center justify-center shrink-0 transition-colors ${
                  isScreenPinned
                    ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 shadow-2xs'
                    : 'bg-amber-50 hover:bg-amber-100 border-amber-300 text-slate-900'
                }`}
              >
                <Pin className={`w-4 h-4 shrink-0 ${isScreenPinned ? 'fill-slate-950' : 'text-[#B45309]'}`} />
              </button>
              <span
                className={`px-1.5 py-0.5 rounded-md border text-[10.5px] font-extrabold font-mono tracking-wide ${
                  isDemo
                    ? 'bg-amber-200 border-amber-500 text-slate-950'
                    : connectionState === 'connected'
                    ? 'bg-emerald-100 border-emerald-500 text-emerald-950'
                    : 'bg-red-100 border-red-500 text-red-950'
                }`}
              >
                {isDemo
                  ? 'DEMO'
                  : connectionState !== 'connected'
                  ? '未接続'
                  : connectionMode === 'android_ftconnect'
                  ? 'FTC'
                  : connectionMode === 'android_bt'
                  ? 'BT'
                  : 'BLE'}
              </span>
            </div>
          }
        />
      )}

      {/* Main Content View + Non-Shifting Top Status Overlays */}
      <div className="relative flex-1 min-h-0 flex flex-col overflow-hidden">
        {(connectionBanner ||
          (pinSettingsHintOpen && TrimbleS5Driver.isAndroidNative() && !isScreenPinned) ||
          (activeTab !== 'plane_table' && (tiltErrorActive || telemetry.lastWarning))) && (
          <div className="absolute top-0 left-0 right-0 z-40 flex flex-col pointer-events-none">
            {/* Bluetooth / TS Connection Status Banner (visible on Home and all sub-screens) */}
            {connectionBanner && (
              <div
                role="status"
                className={`pointer-events-auto px-3 py-2 border-b flex items-center justify-between gap-2 text-xs font-extrabold shadow-sm ${
                  connectionBanner.variant === 'success'
                    ? 'bg-emerald-600 text-white border-emerald-800'
                    : connectionBanner.variant === 'error'
                    ? 'bg-red-600 text-white border-red-800'
                    : 'bg-sky-600 text-white border-sky-800'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  {connectionBanner.variant === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-100" />
                  ) : connectionBanner.variant === 'error' ? (
                    <AlertTriangle className="w-4 h-4 shrink-0 text-amber-200" />
                  ) : (
                    <Bluetooth className="w-4 h-4 shrink-0 text-sky-100" />
                  )}
                  <div className="min-w-0 truncate">
                    <span>{connectionBanner.title}</span>
                    {connectionBanner.detail && (
                      <span className="ml-1.5 font-semibold opacity-95">
                        — {connectionBanner.detail}
                      </span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setConnectionBanner(null)}
                  aria-label="閉じる"
                  className="p-1 rounded-md bg-white/15 hover:bg-white/25 text-white shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Android Screen Pinning Permission / Settings Guidance Banner */}
            {pinSettingsHintOpen && TrimbleS5Driver.isAndroidNative() && !isScreenPinned && (
              <div
                role="status"
                className="pointer-events-auto bg-amber-500 text-slate-950 px-3 py-2 border-b border-amber-700 flex items-center justify-between gap-2 text-xs font-extrabold shadow-sm"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Pin className="w-4 h-4 shrink-0" />
                  <span className="truncate">
                    画面固定が開始できませんでした — Androidの「設定 ＞ セキュリティ ＞ 画面の固定」をONにしてください
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleOpenScreenPinSettings}
                    className="px-2.5 py-1 rounded-md bg-slate-950 text-white hover:bg-slate-800 text-[11px] font-extrabold whitespace-nowrap"
                  >
                    Android設定を開く
                  </button>
                  <button
                    type="button"
                    onClick={() => setPinSettingsHintOpen(false)}
                    aria-label="閉じる"
                    className="p-1 rounded-md bg-black/10 hover:bg-black/20 text-slate-950 shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            {/* Global Tilt / Level Error Alert Banner (both FTConnect & Direct SLIP) */}
            {activeTab !== 'plane_table' && tiltErrorActive && (
              <div
                role="alert"
                className="pointer-events-auto bg-red-600 text-white px-3 py-2 border-b border-red-800 flex items-center justify-between gap-2 text-xs font-extrabold shadow-sm"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-amber-200" />
                  <span className="truncate">
                    {isFtConnect
                      ? `チルトエラー: ${telemetry.lastWarning || '設定範囲外を検出しました — 本体を整準してください'}`
                      : `チルトエラー: 傾斜 ${formatTiltDMS(tiltMagSec, false)} (許容 ±${formatTiltDMS(tiltToleranceSec, false)} 超過${
                          telemetry.tiltOutOfRange ? ' · 補償範囲外' : ''
                        })`}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      playUiBeep(settings.sound);
                      setShowLevelModal(true);
                    }}
                    className="px-2 py-1 rounded-md bg-white/20 hover:bg-white/30 text-white text-[11px] font-extrabold whitespace-nowrap"
                  >
                    詳細
                  </button>
                  {isFtConnect && (
                    <>
                      <button
                        type="button"
                        onClick={handleOpenFtConnect}
                        className="px-2 py-1 rounded-md bg-sky-700 hover:bg-sky-800 text-white text-[11px] font-extrabold whitespace-nowrap"
                      >
                        気泡管を開く
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          playUiBeep(settings.sound);
                          driverRef.current?.clearTiltAlert();
                        }}
                        className="px-2.5 py-1 rounded-md bg-white text-red-700 hover:bg-red-50 text-[11px] font-extrabold whitespace-nowrap"
                      >
                        確認・解除
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}

            {/* Global Hardware / Command Warning Alert Banner */}
            {activeTab !== 'plane_table' && !tiltErrorActive && telemetry.lastWarning && (
              <div
                role="alert"
                className="pointer-events-auto bg-amber-600 text-white px-3 py-2 border-b border-amber-800 flex items-center justify-between gap-2 text-xs font-extrabold shadow-sm"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-amber-100" />
                  <span className="truncate">{telemetry.lastWarning}</span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      playUiBeep(settings.sound);
                      setActiveTab('settings');
                    }}
                    className="px-2 py-1 rounded-md bg-white/20 hover:bg-white/30 text-white text-[11px] font-extrabold whitespace-nowrap"
                  >
                    接続/ログ
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      playUiBeep(settings.sound);
                      driverRef.current?.clearWarning();
                    }}
                    className="px-2 py-1 rounded-md bg-white text-amber-900 hover:bg-amber-50 text-[11px] font-extrabold whitespace-nowrap"
                  >
                    閉じる
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        <main className="flex-1 min-h-0 overflow-hidden">
        {activeTab === 'home' && (
          <HomeTileMenu
            jobName={job.name}
            station={job.station}
            telemetry={telemetry}
            connectionMode={connectionMode}
            connectionState={connectionState}
            isAndroidApp={TrimbleS5Driver.isAndroidNative()}
            pointCount={job.points.length}
            obsCount={job.observations.length}
            lastActiveTab={lastActiveTab}
            isScreenPinned={isScreenPinned}
            onToggleScreenPinning={handleToggleScreenPinning}
            onOpenFtConnect={handleOpenFtConnect}
            onStationClick={() => {
              playUiBeep(settings.sound);
              setStationConfirmOpen(true);
            }}
            onConnectTs={() => {
              playUiBeep(settings.sound);
              handleOpenSettingsSection('ts');
            }}
            onSelectTab={(tab) => {
              playUiBeep(settings.sound);
              if (tab === 'tie') {
                setInspectSubTab('tie');
                setActiveTab('inspect');
                return;
              }
              if (tab === 'camera') {
                setCameraTargetPoint(null);
                setCameraAutoCapture(false);
                setCameraReturnTab('map');
              }
              setActiveTab(tab);
            }}
          />
        )}

        {activeTab === 'jobs' && (
          <JobsManagerPanel
            jobs={jobs}
            activeJobId={job.id}
            onSelectJob={(id) => {
              setActiveJobId(id);
              setActiveTab('home');
            }}
            onCreateJob={(name, zone) => {
              const newId = `job_${Date.now()}`;
              const created = createEmptyJob(name, newId, zone);
              setJobs((prev) => [created, ...prev]);
              setActiveJobId(newId);
              setStakeoutTargetId(null);
              setNextPointName(settings.defaultObsPointName?.trim() || 'P101');
              setActiveTab('home');
            }}
            onDeleteJob={(id) => {
              if (jobs.length <= 1) return;
              setJobs((prev) => {
                const filtered = prev.filter((j) => j.id !== id);
                if (activeJobId === id && filtered[0]) {
                  setActiveJobId(filtered[0].id);
                }
                return filtered;
              });
            }}
            onUpdateActiveJobMeta={(patch) =>
              updateActiveJob((prev) => ({...prev, ...patch}))
            }
            onOpenStationSetup={() => {
              setSetupReturnTab('jobs');
              setActiveTab('setup');
            }}
          />
        )}

        {activeTab === 'observe' && (
          <MeasureTopoPanel
            jobName={job.name}
            points={visiblePoints}
            allPointsForNaming={job.points}
            totalPointCount={job.points.length}
            hiddenPointCount={hiddenPointCount}
            onOpenPointVisibility={() => setPointVisibilityOpen(true)}
            lines={job.lines}
            memos={job.memos ?? []}
            structures={job.structures ?? []}
            telemetry={telemetry}
            simPrism={simPrism}
            station={job.station}
            stationHistory={job.stationHistory ?? []}
            scaleFactor={job.scaleFactor}
            selectedPrism={selectedPrism}
            ht={ht}
            htUnset={htUnset}
            nextPointName={nextPointName}
            recentPoints={recentMeasured}
            observations={job.observations}
            coordDecimals={settings.coordDecimals}
            defaultTwoFace={settings.defaultTwoFace}
            twoFaceToleranceSec={settings.twoFaceToleranceSec}
            tiltToleranceSec={tiltToleranceSec}
            showElectronicLevel={!isFtConnect}
            onOpenElectronicLevel={() => {
              playUiBeep(settings.sound);
              setShowLevelModal(true);
            }}
            shutterConfig={settings.shutter}
            isSimulator={isDemo}
            zone={job.zone}
            pointPrefixPresets={activePointPrefixPresets}
            featureCodes={activeFeatureCodes}
            codePrefixLinks={settings.codePrefixLinks ?? {}}
            linkCodePrefixEnabled={settings.linkCodePrefixEnabled ?? true}
            defaultObsPointName={settings.defaultObsPointName ?? 'P101'}
            perPrefixNumbering={settings.perPrefixNumbering ?? true}
            avoidDuplicatePointName={settings.avoidDuplicatePointName ?? true}
            onChangeCodePrefixLinks={(links) =>
              setSettings((prev) => ({...prev, codePrefixLinks: links}))
            }
            onChangeLinkCodePrefixEnabled={(enabled) =>
              setSettings((prev) => ({...prev, linkCodePrefixEnabled: enabled}))
            }
            onChangePerPrefixNumbering={(enabled) =>
              setSettings((prev) => ({...prev, perPrefixNumbering: enabled}))
            }
            onChangeAvoidDuplicatePointName={(enabled) =>
              setSettings((prev) => ({...prev, avoidDuplicatePointName: enabled}))
            }
            curvatureRefraction={settings.curvatureRefraction ?? true}
            backgroundMap={settings.backgroundMap}
            onChangeBackgroundMap={(bg) =>
              setSettings((prev) => ({...prev, backgroundMap: bg}))
            }
            mapOverlay={job.mapOverlay}
            onChangeHt={handleChangeHt}
            onChangeNextPointName={setNextPointName}
            onSetEdmMode={handleSetEdmMode}
            onHSetZero={handleHSetZero}
            onOpenStationSetup={() => {
              setSetupReturnTab('observe');
              setActiveTab('setup');
            }}
            onOpenTargetConfig={() => {
              playUiBeep(settings.sound);
              setShowTargetModal(true);
            }}
            onMoveStation={() => {
              setPrevStationName(job.station.stationName);
              playUiBeep(settings.sound);
              setSetupReturnTab('observe');
              setActiveTab('setup');
            }}
            onMoveStationToPoint={handleMoveStationToPoint}
            onMoveSimPrism={(x, y) => driverRef.current?.moveSimPrism(x, y)}
            photos={job.photos}
            onOpenCamera={() => {
              setCameraTargetPoint(null);
              setCameraAutoCapture(false);
              setCameraReturnTab('observe');
              setActiveTab('camera');
            }}
            onOpenCameraForPoint={(pt) => handleOpenCameraForPoint(pt, 'observe')}
            onUnlinkPointPhotos={handleUnlinkPointPhotos}
            onTurnToPoint={handleTurnToPoint}
            obsResultAutoClose1s={!!settings.obsResultAutoClose1s}
            onChangeObsResultAutoClose1s={(val) =>
              setSettings((prev) => ({...prev, obsResultAutoClose1s: val}))
            }
            onPreviewMeasure={handlePreviewMeasure}
            onMeasureAndStore={handleMeasureAndStore}
            getLatestTelemetry={() => driverRef.current!.getTelemetry()}
            onUndoMeasuredObs={handleUndoMeasuredObs}
            onDeletePoint={(id) =>
              updateActiveJob((prev) => ({
                ...prev,
                points: prev.points.filter((p) => p.id !== id),
                observations: prev.observations.filter((o) => o.pointId !== id),
                hiddenPointIds: (prev.hiddenPointIds ?? []).filter((hid) => hid !== id),
              }))
            }
            onDeleteObservation={(obsId) =>
              updateActiveJob((prev) => ({
                ...prev,
                observations: prev.observations.filter((o) => o.id !== obsId),
              }))
            }
            onEditStationGroup={handleEditStationGroup}
            onCancelMeasure={handleCancelMeasure}
          />
        )}

        {activeTab === 'fieldbook' && (
          <ElectronicFieldbookPanel
            points={visiblePoints}
            lines={job.lines}
            station={job.station}
            telemetry={telemetry}
            simPrism={simPrism}
            rounds={job.rounds ?? []}
            scaleFactor={job.scaleFactor}
            selectedPrism={selectedPrism}
            ht={ht}
            htUnset={htUnset}
            twoFaceToleranceSec={settings.twoFaceToleranceSec}
            obsResultAutoClose1s={!!settings.obsResultAutoClose1s}
            isSimulator={isDemo}
            zone={job.zone}
            pointPrefixPresets={activePointPrefixPresets}
            defaultTargetName={settings.defaultFieldbookPointName?.trim() || 'T-1'}
            curvatureRefraction={settings.curvatureRefraction ?? true}
            backgroundMap={settings.backgroundMap}
            onChangeBackgroundMap={(bg) =>
              setSettings((prev) => ({...prev, backgroundMap: bg}))
            }
            mapOverlay={job.mapOverlay}
            onMeasureSingle={() => driverRef.current!.measureSingle()}
            onChangeFace={() => driverRef.current!.changeFace()}
            getLatestTelemetry={() => driverRef.current!.getTelemetry()}
            onOpenStationSetup={() => {
              setSetupReturnTab('fieldbook');
              setActiveTab('setup');
            }}
            onSaveRoundRecord={(rec: RoundObservationRecord) => {
              updateActiveJob((prev) => ({
                ...prev,
                rounds: [
                  {
                    ...rec,
                    stationSessionId: rec.stationSessionId ?? prev.station.sessionId,
                    backsightName: rec.backsightName ?? prev.station.backsightName,
                  },
                  ...(prev.rounds ?? []),
                ],
              }));
              playSuccessBeep(settings.sound);
            }}
            onPreviewSinglePoint={handlePreviewMeasure}
            onStoreSinglePoint={handleMeasureAndStore}
            onMoveSimPrism={(x, y) => driverRef.current?.moveSimPrism(x, y)}
            observations={job.observations}
            onTurnToPoint={handleTurnToPoint}
            onCancelMeasure={handleCancelMeasure}
          />
        )}

        {activeTab === 'cross_section' && (
          <CrossSectionPanel
            jobName={job.name}
            points={visiblePoints}
            lines={job.lines}
            observations={job.observations}
            station={job.station}
            telemetry={telemetry}
            simPrism={simPrism}
            scaleFactor={job.scaleFactor}
            selectedPrism={selectedPrism}
            ht={ht}
            htUnset={htUnset}
            records={job.crossSections ?? []}
            isSimulator={isDemo}
            zone={job.zone}
            radialPointKinds={activeRadialPointKinds}
            defaultSampleName={settings.defaultCrossSectionName?.trim() || 'C1'}
            curvatureRefraction={settings.curvatureRefraction ?? true}
            backgroundMap={settings.backgroundMap}
            onChangeBackgroundMap={(bg) =>
              setSettings((prev) => ({...prev, backgroundMap: bg}))
            }
            mapOverlay={job.mapOverlay}
            onMoveSimPrism={(x, y, z) => driverRef.current?.moveSimPrism(x, y, z)}
            onTurnToPoint={handleTurnToPoint}
            onMeasureSingle={() => driverRef.current!.measureSingle()}
            onCancelMeasure={handleCancelMeasure}
            backsightToleranceMm={settings.backsightToleranceMm}
            onOpenStationSetup={() => {
              setSetupReturnTab('cross_section');
              setActiveTab('setup');
            }}
            onOpenTargetConfig={() => {
              playUiBeep(settings.sound);
              setShowTargetModal(true);
            }}
            onApplyStation={(setup: StationSetup) => {
              if (job.station.stationName && job.station.stationName !== setup.stationName) {
                setPrevStationName(job.station.stationName);
              }
              updateActiveJob((prev) => applyStationToJob(prev, setup));
              playOriginBeep(settings.sound);
            }}
            persistedScreen={crossSectionScreen}
            onChangePersistedScreen={setCrossSectionScreen}
            persistedMode={crossSectionMode}
            onChangePersistedMode={setCrossSectionMode}
            persistedSamples={crossSectionSamples}
            onChangePersistedSamples={setCrossSectionSamples}
            onSaveRecord={(rec: CrossSectionRecord) => {
              updateActiveJob((prev) => ({
                ...prev,
                crossSections: [
                  {
                    ...rec,
                    stationSessionId: rec.stationSessionId ?? prev.station.sessionId,
                    stationName: rec.stationName ?? prev.station.stationName,
                  },
                  ...(prev.crossSections ?? []),
                ],
              }));
              playSuccessBeep(settings.sound);
            }}
            onDeleteRecord={(id) =>
              updateActiveJob((prev) => ({
                ...prev,
                crossSections: (prev.crossSections ?? []).filter((r) => r.id !== id),
              }))
            }
          />
        )}

        {activeTab === 'stakeout' && (
          <StakeoutPanel
            points={visiblePoints}
            lines={job.lines}
            selectedTargetId={stakeoutTargetId}
            station={job.station}
            telemetry={telemetry}
            simPrism={simPrism}
            scaleFactor={job.scaleFactor}
            selectedPrism={selectedPrism}
            ht={ht}
            htUnset={htUnset}
            toleranceMm={settings.stakeToleranceMm}
            voiceEnabled={settings.voiceGuidance && settings.sound.stakeDistanceGuide !== 'none'}
            soundSettings={settings.sound}
            isSimulator={isDemo}
            zone={job.zone}
            curvatureRefraction={settings.curvatureRefraction ?? true}
            backgroundMap={settings.backgroundMap}
            onChangeBackgroundMap={(bg) => setSettings((prev) => ({...prev, backgroundMap: bg}))}
            mapOverlay={job.mapOverlay}
            alignmentRoute={job.alignmentRoute ?? null}
            onUpdateAlignmentRoute={(route: AlignmentRoute | null) =>
              updateActiveJob((prev) => ({...prev, alignmentRoute: route}))
            }
            onSelectTarget={(id) => setStakeoutTargetId(id)}
            onUpdateToleranceMm={(mm) =>
              setSettings((prev) => ({...prev, stakeToleranceMm: mm}))
            }
            onUpdateHt={handleChangeHt}
            onToggleVoice={() =>
              setSettings((prev) => {
                const currentlyEnabled =
                  prev.voiceGuidance && prev.sound.stakeDistanceGuide !== 'none';
                const nextEnabled = !currentlyEnabled;
                return {
                  ...prev,
                  voiceGuidance: nextEnabled,
                  sound: {
                    ...prev.sound,
                    stakeDistanceGuide: nextEnabled ? 'voice' : 'none',
                  },
                };
              })
            }
            onOpenStationSetup={() => {
              setSetupReturnTab('stakeout');
              setActiveTab('setup');
            }}
            onOpenTargetConfig={() => {
              playUiBeep(settings.sound);
              setShowTargetModal(true);
            }}
            onOpenCogo={() => setActiveTab('cogo')}
            onOpenExchange={() => setActiveTab('exchange')}
            onOpenInspection={() => {
              setInspectSubTab('inspect');
              setActiveTab('inspect');
            }}
            onOpenTieDistance={() => {
              setInspectSubTab('tie');
              setActiveTab('inspect');
            }}
            onMeasureSingle={() => driverRef.current!.measureSingle()}
            onCancelMeasure={handleCancelMeasure}
            onStartTrkContinuous={(onShot) => driverRef.current!.startTrkContinuous(onShot)}
            onStopTrkContinuous={() => driverRef.current!.stopTrkContinuous()}
            onAddLine={(line: Omit<SurveyLine, 'id'>) =>
              updateActiveJob((prev) => ({
                ...prev,
                lines: [...prev.lines, {...line, id: `ln_${Date.now()}`}],
              }))
            }
            onTurnToTarget={(ha, va) => driverRef.current?.turnToAngles(ha, va)}
            onTurnToPoint={handleTurnToPoint}
            observations={job.observations}
            onMoveSimPrism={(x, y, z) => driverRef.current?.moveSimPrism(x, y, z)}
            onMoveSimPrismNearTarget={(t) =>
              driverRef.current?.moveSimPrism(
                t.x + (Math.random() - 0.5) * 0.08,
                t.y + (Math.random() - 0.5) * 0.08,
                t.z
              )
            }
            onCompleteStakeout={handleCompleteStakeout}
            stakeAutoAdvance={settings.stakeAutoAdvance ?? 'next'}
            onChangeStakeAutoAdvance={(mode) =>
              setSettings((prev) => ({...prev, stakeAutoAdvance: mode}))
            }
            onlyUnstaked={settings.stakeOnlyUnstaked ?? false}
            onChangeOnlyUnstaked={(val) =>
              setSettings((prev) => ({...prev, stakeOnlyUnstaked: val}))
            }
          />
        )}

        {(activeTab === 'inspect' || activeTab === 'tie') && (
          <InspectionPanel
            points={visiblePoints}
            inspections={job.inspections}
            tieHistory={job.tieHistory}
            station={job.station}
            telemetry={telemetry}
            scaleFactor={job.scaleFactor}
            selectedPrism={selectedPrism}
            ht={ht}
            soundSettings={settings.sound}
            curvatureRefraction={settings.curvatureRefraction ?? true}
            activeSubTab={inspectSubTab}
            onChangeSubTab={setInspectSubTab}
            onMeasureSingle={() => driverRef.current!.measureSingle()}
            onCancelMeasure={handleCancelMeasure}
            onOpenStationSetup={() => {
              setSetupReturnTab('inspect');
              setActiveTab('setup');
            }}
            onSaveInspection={(rec) => {
              updateActiveJob((prev) => ({
                ...prev,
                inspections: [
                  {
                    ...rec,
                    id: `insp_${Date.now()}`,
                    timestamp: new Date().toLocaleTimeString('ja-JP', {hour12: false}),
                  },
                  ...prev.inspections,
                ],
              }));
              playSuccessBeep(settings.sound);
            }}
            onDeleteInspection={(id) =>
              updateActiveJob((prev) => ({
                ...prev,
                inspections: prev.inspections.filter((r) => r.id !== id),
              }))
            }
            onSaveTieRecord={(rec: TieDistanceRecord) =>
              updateActiveJob((prev) => ({
                ...prev,
                tieHistory: [rec, ...prev.tieHistory],
              }))
            }
          />
        )}

        {activeTab === 'cogo' && (
          <div className="h-full overflow-y-auto p-3 bg-[#F8FAFC] text-slate-900">
            <CogoIntersectionPanel
              points={visiblePoints}
              lines={job.lines}
              station={job.station}
              telemetry={telemetry}
              simPrism={simPrism}
              isSimulator={isDemo}
              zone={job.zone}
              backgroundMap={settings.backgroundMap}
              onChangeBackgroundMap={(bg) =>
                setSettings((prev) => ({...prev, backgroundMap: bg}))
              }
              mapOverlay={job.mapOverlay}
              gisLayers={gisLayers}
              onSaveCalculatedPoint={(pt) => {
                const created: SurveyPoint = {
                  ...pt,
                  id: `calc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                  createdAt: new Date().toISOString(),
                };
                updateActiveJob((prev) => ({
                  ...prev,
                  points: [...prev.points, created],
                }));
                return created;
              }}
              onCreateLine={(line) =>
                updateActiveJob((prev) => ({
                  ...prev,
                  lines: [
                    ...prev.lines,
                    {...line, id: `ln_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`},
                  ],
                }))
              }
            />
          </div>
        )}

        {activeTab === 'browse' && (
          <PointsManagerPanel
            job={job}
            hiddenPointIds={job.hiddenPointIds ?? []}
            onUpdateHiddenPointIds={handleUpdateHiddenPointIds}
            onOpenPointVisibility={() => setPointVisibilityOpen(true)}
            coordDecimals={settings.coordDecimals}
            zone={job.zone}
            tempC={settings.tempC ?? 20}
            pressureHpa={settings.pressureHpa ?? 1013.2}
            importSettings={settings.importSettings}
            onUpdateImportSettings={(patch) =>
              setSettings((prev) => ({
                ...prev,
                importSettings: {...prev.importSettings, ...patch},
              }))
            }
            onAddPoint={(pt) =>
              updateActiveJob((prev) => ({
                ...prev,
                points: [
                  ...prev.points,
                  {
                    ...pt,
                    id: `pt_${Date.now()}`,
                    createdAt: new Date().toISOString(),
                  },
                ],
              }))
            }
            onUpdatePoint={(
              id: string,
              patch: {name: string; x: number; y: number; z: number; code: string; type: PointType}
            ) =>
              updateActiveJob((prev) => ({
                ...prev,
                points: prev.points.map((p) => (p.id === id ? {...p, ...patch} : p)),
              }))
            }
            onDeletePoint={(id) =>
              updateActiveJob((prev) => ({
                ...prev,
                points: prev.points.filter((p) => p.id !== id),
                hiddenPointIds: (prev.hiddenPointIds ?? []).filter((hid) => hid !== id),
              }))
            }
            onBulkDeletePoints={(ids) => {
              const idSet = new Set(ids);
              updateActiveJob((prev) => ({
                ...prev,
                points: prev.points.filter((p) => !idSet.has(p.id)),
                hiddenPointIds: (prev.hiddenPointIds ?? []).filter((hid) => !idSet.has(hid)),
              }));
              playUiBeep(settings.sound);
            }}
            onBulkChangePointType={(ids, nextType) => {
              const idSet = new Set(ids);
              updateActiveJob((prev) => ({
                ...prev,
                points: prev.points.map((p) => (idSet.has(p.id) ? {...p, type: nextType} : p)),
              }));
              playUiBeep(settings.sound);
            }}
            onDuplicatePoint={(pt) =>
              updateActiveJob((prev) => ({
                ...prev,
                points: [
                  ...prev.points,
                  {
                    ...pt,
                    id: `pt_${Date.now()}`,
                    name: `${pt.name}_copy`,
                    createdAt: new Date().toISOString(),
                  },
                ],
              }))
            }
            onDeleteObservation={(obsId) =>
              updateActiveJob((prev) => ({
                ...prev,
                observations: prev.observations.filter((o) => o.id !== obsId),
              }))
            }
            onUpdateObservation={(obsId, patch) =>
              updateActiveJob((prev) => ({
                ...prev,
                observations: prev.observations.map((o) => (o.id === obsId ? {...o, ...patch} : o)),
              }))
            }
            onSetAsStation={(pt) => {
              handleMoveStationToPoint(pt);
            }}
            onSetAsBacksight={(pt) => {
              updateActiveJob((prev) => ({
                ...prev,
                station: {
                  ...prev.station,
                  backsightName: pt.name,
                  backsightX: pt.x,
                  backsightY: pt.y,
                  backsightZ: pt.z,
                },
              }));
              playUiBeep(settings.sound);
            }}
            onSendToStakeout={(id) => {
              setStakeoutTargetId(id);
              setActiveTab('stakeout');
            }}
            onOpenStationSetup={() => {
              setSetupReturnTab('browse');
              setActiveTab('setup');
            }}
            onOpenMap={() => setActiveTab('map')}
            onOpenExchange={() => setActiveTab('exchange')}
            onOpenCamera={() => {
              setCameraTargetPoint(null);
              setCameraAutoCapture(false);
              setCameraReturnTab('browse');
              setActiveTab('camera');
            }}
            onOpenCameraForPoint={(pt) => handleOpenCameraForPoint(pt, 'browse')}
            onImportData={({points: importedPts, lines: importedLines, observations: importedObs, replaceExisting}) => {
              updateActiveJob((prev) => ({
                ...prev,
                points: replaceExisting ? importedPts : [...prev.points, ...importedPts],
                lines: replaceExisting ? importedLines : [...prev.lines, ...importedLines],
                hiddenPointIds: replaceExisting ? [] : (prev.hiddenPointIds ?? []),
                observations:
                  importedObs && importedObs.length > 0
                    ? replaceExisting
                      ? importedObs
                      : [...prev.observations, ...importedObs]
                    : replaceExisting
                    ? []
                    : prev.observations,
              }));
              if (importedPts[0]) {
                setStakeoutTargetId(importedPts[0].id);
              }
              setMapFocusSeq((s) => s + 1);
              playSuccessBeep(settings.sound);
            }}
            onRestoreJobBackup={(restoredJob) => {
              const uid = `${restoredJob.id}_restored_${Date.now()}`;
              const restoredStation: StationSetup = restoredJob.station?.isOriented
                ? {
                    ...restoredJob.station,
                    sessionId: restoredJob.station.sessionId || `${uid}_st_init`,
                  }
                : restoredJob.station;
              const copy: SurveyJob = {
                ...restoredJob,
                id: uid,
                station: restoredStation,
                stationHistory:
                  restoredJob.stationHistory && restoredJob.stationHistory.length > 0
                    ? restoredJob.stationHistory
                    : restoredStation?.isOriented
                    ? [restoredStation]
                    : [],
                memos: restoredJob.memos ?? [],
                structures: restoredJob.structures ?? [],
                rounds: restoredJob.rounds ?? [],
                crossSections: restoredJob.crossSections ?? [],
                alignmentRoute: restoredJob.alignmentRoute ?? null,
                hiddenPointIds: restoredJob.hiddenPointIds ?? [],
              };
              setJobs((prev) => [copy, ...prev]);
              setActiveJobId(uid);
              setMapFocusSeq((s) => s + 1);
              playSuccessBeep(settings.sound);
            }}
            onOpenSettingsGis={() => handleOpenSettingsSection('gis')}
            onAddLine={(line) =>
              updateActiveJob((prev) => ({
                ...prev,
                lines: [...prev.lines, {...line, id: `ln_${Date.now()}`}],
              }))
            }
            onUpdateLine={(lineId, patch) =>
              updateActiveJob((prev) => ({
                ...prev,
                lines: prev.lines.map((l) => (l.id === lineId ? {...l, ...patch} : l)),
              }))
            }
            onDeleteLine={(lineId) =>
              updateActiveJob((prev) => ({
                ...prev,
                lines: prev.lines.filter((l) => l.id !== lineId),
              }))
            }
            onDeleteRound={(roundId) =>
              updateActiveJob((prev) => ({
                ...prev,
                rounds: (prev.rounds ?? []).filter((r) => r.id !== roundId),
              }))
            }
            onDeleteCrossSection={(secId) =>
              updateActiveJob((prev) => ({
                ...prev,
                crossSections: (prev.crossSections ?? []).filter((c) => c.id !== secId),
              }))
            }
            onDeleteInspection={(inspId) =>
              updateActiveJob((prev) => ({
                ...prev,
                inspections: prev.inspections.filter((i) => i.id !== inspId),
              }))
            }
            onDeleteTie={(tieId) =>
              updateActiveJob((prev) => ({
                ...prev,
                tieHistory: prev.tieHistory.filter((t) => t.id !== tieId),
              }))
            }
            onDeleteStructure={(id) =>
              updateActiveJob((prev) => ({
                ...prev,
                structures: (prev.structures ?? []).filter((s) => s.id !== id),
              }))
            }
            onDeleteMemo={(id) =>
              updateActiveJob((prev) => ({
                ...prev,
                memos: (prev.memos ?? []).filter((m) => m.id !== id),
              }))
            }
            onDeletePhoto={(photoId) =>
              updateActiveJob((prev) => ({
                ...prev,
                photos: prev.photos.filter((ph) => ph.id !== photoId),
              }))
            }
            onEditStationGroup={handleEditStationGroup}
          />
        )}

        {activeTab === 'traverse' && (
          <TraversePanel
            points={job.points}
            observations={job.observations}
            history={job.traverseHistory}
            scaleFactor={job.scaleFactor}
            onRegisterCalculatedPoints={(pts, record: TraverseRecord) => {
              const now = new Date().toISOString();
              updateActiveJob((prev) => ({
                ...prev,
                points: [
                  ...prev.points,
                  ...pts.map((p, i) => ({
                    ...p,
                    id: `tr_${Date.now()}_${i}`,
                    createdAt: now,
                  })),
                ],
                traverseHistory: [record, ...prev.traverseHistory],
              }));
              playOriginBeep(settings.sound);
            }}
          />
        )}

        {activeTab === 'exchange' && (
          <DataExchangePanel
            job={job}
            hiddenPointCount={hiddenPointCount}
            onOpenPointVisibility={() => setPointVisibilityOpen(true)}
            importSettings={settings.importSettings}
            onUpdateImportSettings={(patch) =>
              setSettings((prev) => ({
                ...prev,
                importSettings: {...prev.importSettings, ...patch},
              }))
            }
            onAddPoint={(pt) =>
              updateActiveJob((prev) => ({
                ...prev,
                points: [
                  ...prev.points,
                  {...pt, id: `pt_${Date.now()}`, createdAt: new Date().toISOString()},
                ],
              }))
            }
            onImportData={({points: importedPts, lines: importedLines, observations: importedObs, replaceExisting}) => {
              updateActiveJob((prev) => ({
                ...prev,
                points: replaceExisting ? importedPts : [...prev.points, ...importedPts],
                lines: replaceExisting ? importedLines : [...prev.lines, ...importedLines],
                hiddenPointIds: replaceExisting ? [] : (prev.hiddenPointIds ?? []),
                observations:
                  importedObs && importedObs.length > 0
                    ? replaceExisting
                      ? importedObs
                      : [...prev.observations, ...importedObs]
                    : replaceExisting
                    ? []
                    : prev.observations,
              }));
              if (importedPts[0]) {
                setStakeoutTargetId(importedPts[0].id);
              }
              setMapFocusSeq((s) => s + 1);
              playSuccessBeep(settings.sound);
            }}
            onRestoreJobBackup={(restoredJob) => {
              const uid = `${restoredJob.id}_restored_${Date.now()}`;
              const restoredStation: StationSetup = restoredJob.station?.isOriented
                ? {
                    ...restoredJob.station,
                    sessionId: restoredJob.station.sessionId || `${uid}_st_init`,
                  }
                : restoredJob.station;
              const copy: SurveyJob = {
                ...restoredJob,
                id: uid,
                station: restoredStation,
                stationHistory:
                  restoredJob.stationHistory && restoredJob.stationHistory.length > 0
                    ? restoredJob.stationHistory
                    : restoredStation?.isOriented
                    ? [restoredStation]
                    : [],
                memos: restoredJob.memos ?? [],
                structures: restoredJob.structures ?? [],
                rounds: restoredJob.rounds ?? [],
                crossSections: restoredJob.crossSections ?? [],
                alignmentRoute: restoredJob.alignmentRoute ?? null,
                hiddenPointIds: restoredJob.hiddenPointIds ?? [],
              };
              setJobs((prev) => [copy, ...prev]);
              setActiveJobId(uid);
              setMapFocusSeq((s) => s + 1);
              playSuccessBeep(settings.sound);
            }}
            onOpenSettingsGis={() => handleOpenSettingsSection('gis')}
            onOpenBrowse={() => setActiveTab('browse')}
            onOpenMap={() => setActiveTab('map')}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsScreen
            settings={settings}
            onUpdateSettings={(patch) =>
              setSettings((prev) => ({...prev, ...patch}))
            }
            telemetry={telemetry}
            connectionMode={connectionMode}
            connectionState={connectionState}
            connectionError={connectionError}
            commLogs={commLogs}
            onConnectSimulator={handleConnectSimulator}
            onConnectWebBle={handleConnectWebBle}
            onSetEdmMode={handleSetEdmMode}
            onSetTrackingMode={handleSetTrackingMode}
            onSetAtmosphere={(t, p) => {
              setSettings((prev) => ({...prev, tempC: t, pressureHpa: p}));
              driverRef.current?.setAtmosphere(t, p);
            }}
            onRunS5Handshake={() => driverRef.current?.runS5Handshake()}
            onJogServo={(dHa, dVa) => driverRef.current?.jogServo(dHa, dVa)}
            onStartJog={(ha, va, spd) => driverRef.current?.startJog(ha, va, spd)}
            onStopServo={() => driverRef.current?.stopJog()}
            onAutoCalibrateJoystick={async () => {
              const res = await driverRef.current!.autoCalibrateFtJoystick();
              setFtJoystickConfig(res.config);
              showConnectionBanner(
                res.ok ? 'success' : 'error',
                res.ok ? 'FTConnect 旋回方向チェック完了' : '旋回方向チェック未完了',
                res.message
              );
              return res;
            }}
            initialSection={settingsRequest}
            zone={job.zone}
            stationX={job.station.stationX}
            stationY={job.station.stationY}
            gisLayers={gisLayers}
            onAddGisLayer={handleAddGisLayer}
            onUpdateGisLayer={handleUpdateGisLayer}
            onDeleteGisLayer={handleDeleteGisLayer}
            onImportGisKnownPoints={handleImportGisKnownPoints}
            onOpenMap={() => setActiveTab('map')}
            onApplyObsNextPointName={setNextPointName}
            isScreenPinned={isScreenPinned}
            pinImmersive={pinImmersive}
            onTogglePinImmersive={handleTogglePinImmersive}
            onToggleScreenPinning={handleToggleScreenPinning}
            onOpenScreenPinSettings={handleOpenScreenPinSettings}
          />
        )}

        {activeTab === 'map' && (
          <div className="h-full flex flex-col bg-white text-slate-900">
            <SurveyPlanMap
              points={visiblePoints}
              totalPointCount={job.points.length}
              hiddenPointCount={hiddenPointCount}
              onOpenPointVisibility={() => setPointVisibilityOpen(true)}
              lines={job.lines}
              memos={job.memos ?? []}
              structures={job.structures ?? []}
              observations={job.observations}
              station={job.station}
              telemetry={telemetry}
              simPrism={simPrism}
              stakeoutTargetId={null}
              isSimulator={isDemo}
              zone={job.zone}
              backgroundMap={settings.backgroundMap}
              onChangeBackgroundMap={(bg) =>
                setSettings((prev) => ({...prev, backgroundMap: bg}))
              }
              focusSeq={mapFocusSeq}
              showLayerTools={true}
              gisKnownPointMode={true}
              cadPalette={false}
              showLineDrawTool={false}
              mapOverlay={job.mapOverlay}
              onUpdateMapOverlay={(overlay: MapOverlayConfig | null) =>
                updateActiveJob((prev) => ({...prev, mapOverlay: overlay}))
              }
              photos={job.photos}
              onSelectPoint={(pt) => {
                if (pt.type === 'stakeout') setStakeoutTargetId(pt.id);
              }}
              onMoveSimPrism={() => {}}
              gisLayers={gisLayers}
              onAddGisLayer={handleAddGisLayer}
              onUpdateGisLayer={handleUpdateGisLayer}
              onDeleteGisLayer={handleDeleteGisLayer}
              onImportGisKnownPoints={handleImportGisKnownPoints}
              onPromoteGisFeature={(ptData) => handlePromoteGisPoint(ptData, 'register')}
              onRegisterGpsPoint={(ptData) => handlePromoteGisPoint(ptData, 'register')}
              className="h-full border-0 rounded-none"
            />
          </div>
        )}

        {activeTab === 'plane_table' && (
          <PlaneTablePanel
            points={visiblePoints}
            totalPointCount={job.points.length}
            hiddenPointCount={hiddenPointCount}
            onOpenPointVisibility={() => setPointVisibilityOpen(true)}
            lines={job.lines}
            memos={job.memos ?? []}
            structures={job.structures ?? []}
            photos={job.photos}
            zone={job.zone}
            coordDecimals={settings.coordDecimals}
            backgroundMap={settings.backgroundMap}
            onChangeBackgroundMap={(bg) =>
              setSettings((prev) => ({...prev, backgroundMap: bg}))
            }
            mapOverlay={job.mapOverlay}
            onUpdateMapOverlay={(overlay: MapOverlayConfig | null) =>
              updateActiveJob((prev) => ({...prev, mapOverlay: overlay}))
            }
            gisLayers={gisLayers}
            onAddGisLayer={handleAddGisLayer}
            onUpdateGisLayer={handleUpdateGisLayer}
            onDeleteGisLayer={handleDeleteGisLayer}
            onImportGisKnownPoints={(layer) => {
              const prevSnap = {
                points: job.points,
                lines: job.lines,
                memos: job.memos ?? [],
                structures: job.structures ?? [],
              };
              const added = handleImportGisKnownPoints(layer);
              if (added > 0) pushPlaneTableSnapshot(prevSnap);
              return added;
            }}
            onPromoteGisFeature={(ptData, action) => {
              recordPlaneTableUndo();
              return handlePromoteGisPoint(ptData, action);
            }}
            onRegisterGpsPoint={(ptData, action) => {
              recordPlaneTableUndo();
              return handlePromoteGisPoint(ptData, action);
            }}
            onAddLine={(line: Omit<SurveyLine, 'id'>) => {
              recordPlaneTableUndo();
              updateActiveJob((prev) => ({
                ...prev,
                lines: [
                  ...prev.lines,
                  {...line, id: `ln_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`},
                ],
              }));
            }}
            onUpdateLine={(lineId, patch) => {
              recordPlaneTableUndo();
              updateActiveJob((prev) => ({
                ...prev,
                lines: prev.lines.map((l) => (l.id === lineId ? {...l, ...patch} : l)),
              }));
            }}
            onDeleteLine={(lineId: string) => {
              recordPlaneTableUndo();
              updateActiveJob((prev) => ({
                ...prev,
                lines: prev.lines.filter((l) => l.id !== lineId),
              }));
            }}
            onAddPointFromMap={(pt) => {
              recordPlaneTableUndo();
              handleAddPointFromMap(pt);
            }}
            onAddCadPolyline={(coords, name, style, closed, color) => {
              recordPlaneTableUndo();
              handleAddCadPolyline(coords, name, style, closed, color);
            }}
            onAddMemo={(memo) => {
              recordPlaneTableUndo();
              handleAddMemo(memo);
            }}
            onDeleteMemo={(id) => {
              recordPlaneTableUndo();
              handleDeleteMemo(id);
            }}
            onAddStructure={(params) => {
              recordPlaneTableUndo();
              return handleAddStructure(params);
            }}
            onUpdateStructure={(updated) => {
              recordPlaneTableUndo();
              handleUpdateStructure(updated);
            }}
            onDeleteStructure={(id) => {
              recordPlaneTableUndo();
              handleDeleteStructure(id);
            }}
            canUndo={(planeTableHistoryByJob[activeJobId]?.undo.length ?? 0) > 0}
            canRedo={(planeTableHistoryByJob[activeJobId]?.redo.length ?? 0) > 0}
            onUndo={handlePlaneTableUndo}
            onRedo={handlePlaneTableRedo}
            onOpenCamera={() => {
              setCameraTargetPoint(null);
              setCameraAutoCapture(false);
              setCameraReturnTab('plane_table');
              setActiveTab('camera');
            }}
            onOpenCameraForPoint={(pt) => handleOpenCameraForPoint(pt, 'plane_table')}
            onUnlinkPointPhotos={handleUnlinkPointPhotos}
            onExitToHome={() => {
              playUiBeep(settings.sound);
              setActiveTab('home');
            }}
          />
        )}

        {activeTab === 'camera' && (
          <SiteCameraPanel
            activeJob={job}
            allJobs={jobs}
            preselectedPoint={cameraTargetPoint}
            autoOpenCapture={cameraAutoCapture}
            backLabel={
              cameraReturnTab === 'observe'
                ? '観測へ'
                : cameraReturnTab === 'browse'
                ? '点管理へ'
                : cameraReturnTab === 'plane_table'
                ? '電子平板へ'
                : 'マップ'
            }
            onAddPhoto={(photo: JobPhoto) =>
              updateActiveJob((prev) => ({
                ...prev,
                photos: [photo, ...prev.photos],
              }))
            }
            onUpdatePhoto={(updated: JobPhoto) =>
              updateActiveJob((prev) => ({
                ...prev,
                photos: prev.photos.map((p) => (p.id === updated.id ? updated : p)),
              }))
            }
            onDeletePhotos={(ids) =>
              updateActiveJob((prev) => ({
                ...prev,
                photos: prev.photos.filter((p) => !ids.includes(p.id)),
              }))
            }
            onMovePhotosToJob={(ids, targetJobId) => {
              const moving = job.photos.filter((p) => ids.includes(p.id));
              if (moving.length === 0) return;
              setJobs((prevJobs) =>
                prevJobs.map((j) => {
                  if (j.id === job.id) {
                    return {...j, photos: j.photos.filter((p) => !ids.includes(p.id))};
                  }
                  if (j.id === targetJobId) {
                    return {...j, photos: [...moving, ...j.photos]};
                  }
                  return j;
                })
              );
            }}
            onBackToMap={() => {
              setCameraAutoCapture(false);
              setActiveTab(cameraReturnTab);
            }}
          />
        )}



        {activeTab === 'setup' && (
          <StationSetupPanel
            points={visiblePoints}
            lines={job.lines}
            station={job.station}
            previousStationName={prevStationName}
            telemetry={telemetry}
            simPrism={simPrism}
            isSimulator={isDemo}
            zone={job.zone}
            backgroundMap={settings.backgroundMap}
            onChangeBackgroundMap={(bg) =>
              setSettings((prev) => ({...prev, backgroundMap: bg}))
            }
            mapOverlay={job.mapOverlay}
            scaleFactor={job.scaleFactor}
            prismConstMm={selectedPrism.constantMm}
            curvatureRefraction={settings.curvatureRefraction ?? true}
            ht={ht}
            htUnset={htUnset}
            backsightToleranceMm={settings.backsightToleranceMm}
            onMeasureSingle={() => driverRef.current!.measureSingle()}
            onCancelMeasure={handleCancelMeasure}
            onApplyStation={(setup: StationSetup) => {
              if (job.station.stationName && job.station.stationName !== setup.stationName) {
                setPrevStationName(job.station.stationName);
              }
              updateActiveJob((prev) => applyStationToJob(prev, setup));
              triggerOriginTieFeedback(
                settings.sound,
                setup.isOriented ? `${setup.stationName}、器械設置を確定しました` : '器械点情報を保存しました'
              );
            }}
            onApplyHorizontalZero={(currentDisplayedF1Ha: number) => {
              driverRef.current?.zeroHorizontalAt(currentDisplayedF1Ha);
            }}
            onReturnToObserve={() => {
              playUiBeep(settings.sound);
              setActiveTab(setupReturnTab);
            }}
            returnLabel={
              setupReturnTab === 'cross_section'
                ? crossSectionScreen === 'work'
                  ? crossSectionMode === 'longitudinal'
                    ? '縦断観測へ戻る'
                    : crossSectionMode === 'radial_cross'
                    ? '放射横断観測へ戻る'
                    : '横断観測へ戻る'
                  : '縦横断観測へ戻る'
                : setupReturnTab === 'fieldbook'
                ? '電子野帳へ戻る'
                : setupReturnTab === 'stakeout'
                ? '測設画面へ戻る'
                : setupReturnTab === 'inspect'
                ? '検測画面へ戻る'
                : setupReturnTab === 'map'
                ? '図面・マップへ戻る'
                : setupReturnTab === 'plane_table'
                ? '電子平板へ戻る'
                : setupReturnTab === 'browse'
                ? 'データ管理へ戻る'
                : setupReturnTab === 'jobs'
                ? '現場管理へ戻る'
                : '観測画面へ戻る'
            }
            onMoveSimPrism={(x, y, z) => driverRef.current?.moveSimPrism(x, y, z)}
            onTurnToAngles={(ha, va) => driverRef.current?.turnToAngles(ha, va)}
            onTurnToPoint={handleTurnToPoint}
            gisLayers={gisLayers}
            onPromoteGisFeature={handlePromoteGisPoint}
            hasObservations={job.observations.length > 0}
            onOpenRetroactiveEdit={() => setRetroactiveStationEditOpen(true)}
          />
        )}
        </main>
      </div>

      {/* Persistent FIELD-POCKET 5-Icon + Battery TS Hardware Control Bar */}
      {showHardwareBar && (
        <FieldPocketHardwareBar
          telemetry={telemetry}
          connectionMode={connectionMode}
          connectionState={connectionState}
          connectionError={connectionError}
          selectedPrism={selectedPrism}
          prismPresets={activeTargetPresets}
          ht={ht}
          htUnset={htUnset}
          htPresets={activeHtPresets}
          tiltToleranceSec={tiltToleranceSec}
          tempC={settings.tempC ?? telemetry.tempC}
          pressureHpa={settings.pressureHpa ?? telemetry.pressureHpa}
          onSetAtmosphere={(t, p) => {
            setSettings((prev) => ({...prev, tempC: t, pressureHpa: p}));
            driverRef.current?.setAtmosphere(t, p);
          }}
          onConnectSimulator={handleConnectSimulator}
          onConnectWebBle={handleConnectWebBle}
          onSetEdmMode={handleSetEdmMode}
          onSetTrackingMode={handleSetTrackingMode}
          onSelectPrism={handleSelectPrism}
          onUpdateCustomPrismConst={handleUpdateCustomPrismConst}
          onToggleLaserPointer={() => driverRef.current?.toggleLaserPointer()}
          onToggleTracklight={() => driverRef.current?.toggleTracklight()}
          onSearchPrism={() => {
            searchCancelledRef.current = false;
            triggerConnectionFeedback(settings.sound, 'info', 'プリズムをサーチします');
            driverRef.current?.searchPrism();
          }}
          onCancelSearch={() => {
            searchCancelledRef.current = true;
            driverRef.current?.cancelSearch();
          }}
          onChangeFace={() => {
            const nextFace = telemetry.face === 1 ? 2 : 1;
            triggerConnectionFeedback(settings.sound, 'info', `反転、F${nextFace}`);
            driverRef.current?.changeFace();
          }}
          onJogServo={(dHa, dVa) => driverRef.current?.jogServo(dHa, dVa)}
          onStartJog={(ha, va, spd) => driverRef.current?.startJog(ha, va, spd)}
          onStopServo={() => driverRef.current?.stopJog()}
          onTurnToAngles={(ha, va) => {
            void driverRef.current?.turnToAngles(ha, va);
          }}
          onObserveInRemote={handleRemoteObserve}
          onCancelMeasure={handleCancelMeasure}
          remoteObserveLabel={activeTab === 'observe' ? '観測記録' : '測距'}
          remotePointName={nextPointName}
          remotePointNameDuplicate={(() => {
            const trimmed = nextPointName.trim();
            if (!trimmed) return false;
            return (
              job.points.some((p) => p.name === trimmed) ||
              job.observations.some((o) => o.targetName === trimmed)
            );
          })()}
          onChangeRemotePointName={(name) => setNextPointName(name)}
          onStepRemotePointName={(delta) =>
            setNextPointName((prev) => stepPointName(prev || 'P101', delta))
          }
          servoSpeeds={normalizeServoSlewSpeeds(settings.servoSpeeds)}
          onUpdateServoSpeeds={(next: ServoSlewSpeeds) =>
            setSettings((prev) => ({...prev, servoSpeeds: normalizeServoSlewSpeeds(next)}))
          }
          backsightZeroOffsetRad={job.station.backsightZeroOffsetRad}
          stationOriented={job.station.isOriented}
          ftJoystickConfig={ftJoystickConfig}
          onAutoCalibrateJoystick={async () => {
            const res = await driverRef.current!.autoCalibrateFtJoystick();
            setFtJoystickConfig(res.config);
            showConnectionBanner(
              res.ok ? 'success' : 'error',
              res.ok ? 'FTConnect 旋回方向チェック完了' : '旋回方向チェック未完了',
              res.message
            );
            return res;
          }}
          onSelectFtJoystickPreset={(presetId: Exclude<FtJoystickPresetId, 'custom'>) => {
            const next = driverRef.current!.setFtJoystickPreset(presetId);
            setFtJoystickConfig(next);
          }}
          onUiClick={() => playUiBeep(settings.sound)}
        />
      )}

      {showTargetModal && (
        <TargetPrismModal
          selectedPrism={selectedPrism}
          prismPresets={activeTargetPresets}
          ht={ht}
          htUnset={htUnset}
          onSelectPrism={(p) => {
            playUiBeep(settings.sound);
            handleSelectPrism(p);
          }}
          onApplyCustom={(constMm, newHt, nextKind, nextHtUnset) => {
            playUiBeep(settings.sound);
            handleUpdateCustomPrismConst(constMm, newHt, nextKind, nextHtUnset);
          }}
          onClose={() => setShowTargetModal(false)}
        />
      )}

      {stationConfirmOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4"
          onClick={() => setStationConfirmOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md md:max-w-lg rounded-2xl bg-white text-slate-950 border-2 border-[#EAB308] shadow-2xl overflow-hidden"
          >
            <div className="bg-gradient-to-r from-[#FEF9C3] via-[#FFFDF2] to-white border-b border-amber-300 px-4 py-3 flex items-center justify-between">
              <div className="flex items-center gap-2 font-extrabold text-sm text-slate-950">
                <Compass className="w-4 h-4 text-[#CA8A04]" />
                <span>現在の器械点・後視点の確認</span>
              </div>
              <button
                type="button"
                onClick={() => setStationConfirmOpen(false)}
                aria-label="閉じる"
                className="min-w-[32px] min-h-[32px] rounded-lg flex items-center justify-center text-slate-700 hover:bg-amber-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3 text-xs">
              <div className="rounded-xl border border-amber-300 bg-[#FEFCE8] p-3 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="px-1.5 py-0.5 rounded bg-amber-200 border border-amber-400 text-[10px] font-extrabold text-slate-950">
                      器械点
                    </span>
                    <span className="font-mono font-black text-base text-slate-950">
                      {job.station.stationName || '未設定'}
                    </span>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded text-[10.5px] font-extrabold border ${
                      job.station.isOriented
                        ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                        : 'bg-amber-100 text-amber-900 border-amber-300'
                    }`}
                  >
                    {job.station.isOriented ? '設置確定' : '未設置'}
                  </span>
                </div>
                <div className="font-mono tabular-nums text-[11.5px] text-slate-700">
                  X {job.station.stationX.toFixed(settings.coordDecimals)} · Y{' '}
                  {job.station.stationY.toFixed(settings.coordDecimals)} · Z{' '}
                  {job.station.stationZ.toFixed(3)}
                </div>
                <div className="font-mono text-[11px] font-bold text-[#92400E]">
                  器械高 HI: {job.station.hiUnset ? '設定なし' : `${job.station.hi.toFixed(3)} m`}
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="px-1.5 py-0.5 rounded bg-slate-200 border border-slate-300 text-[10px] font-extrabold text-slate-800">
                      後視点
                    </span>
                    <span className="font-mono font-black text-sm text-slate-950">
                      {job.station.method === 'resection'
                        ? job.station.backsightName || '後方交会'
                        : job.station.backsightName || '未設定'}
                    </span>
                  </div>
                  <span className="text-[10.5px] font-bold text-slate-600">
                    {job.station.method === 'resection' ? '後方交会' : '既知点バック'}
                  </span>
                </div>
                {job.station.method !== 'resection' &&
                  job.station.backsightX !== undefined &&
                  job.station.backsightY !== undefined &&
                  job.station.backsightZ !== undefined && (
                    <div className="font-mono tabular-nums text-[11.5px] text-slate-700">
                      X {job.station.backsightX.toFixed(settings.coordDecimals)} · Y{' '}
                      {job.station.backsightY.toFixed(settings.coordDecimals)} · Z{' '}
                      {job.station.backsightZ.toFixed(3)}
                    </div>
                  )}
              </div>

              <div className="text-center font-extrabold text-sm text-slate-900 pt-1">
                器械点を移動（変更）しますか？
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    playUiBeep(settings.sound);
                    setStationConfirmOpen(false);
                  }}
                  className="min-h-[44px] rounded-xl border border-slate-300 bg-white hover:bg-slate-50 font-bold text-slate-800"
                >
                  このまま
                </button>
                <button
                  type="button"
                  onClick={() => {
                    playUiBeep(settings.sound);
                    setStationConfirmOpen(false);
                    setSetupReturnTab(
                      activeTab === 'setup'
                        ? setupReturnTab
                        : activeTab === 'home'
                        ? 'observe'
                        : activeTab
                    );
                    setActiveTab('setup');
                  }}
                  className="min-h-[44px] rounded-xl bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold"
                >
                  器械点を移動する
                </button>
              </div>

              {(job.observations.length > 0 || job.station.isOriented) && (
                <button
                  type="button"
                  onClick={() => {
                    playUiBeep(settings.sound);
                    setStationConfirmOpen(false);
                    setRetroactiveStationEditOpen(true);
                  }}
                  className="w-full min-h-[42px] rounded-xl border border-amber-400 bg-amber-50 hover:bg-amber-100 text-amber-950 font-extrabold text-xs"
                >
                  観測後の器械点・後視点を修正（再計算）
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {retroactiveStationEditOpen && (() => {
        const groups = buildStationGroups({
          station: job.station,
          stationHistory: job.stationHistory,
          observations: job.observations,
          rounds: job.rounds,
          points: job.points,
        });
        const targetGroup =
          groups.find((g) => g.isCurrent) ??
          groups.find((g) => g.key !== 'unassigned') ??
          groups[0];
        if (!targetGroup) return null;
        return (
          <StationRetroactiveEditModal
            group={targetGroup}
            points={job.points}
            coordDecimals={settings.coordDecimals}
            onApply={(params) => {
              handleEditStationGroup(params);
              setRetroactiveStationEditOpen(false);
            }}
            onClose={() => setRetroactiveStationEditOpen(false)}
          />
        );
      })()}

      {pointVisibilityOpen && (
        <PointVisibilityModal
          points={job.points}
          hiddenPointIds={job.hiddenPointIds ?? []}
          coordDecimals={settings.coordDecimals}
          onApply={handleUpdateHiddenPointIds}
          onClose={() => setPointVisibilityOpen(false)}
        />
      )}

      {showSplash && (
        <div
          onClick={() => setShowSplash(false)}
          role="dialog"
          aria-label="アプリ起動画面"
          className="fixed inset-0 z-[100] bg-gradient-to-b from-[#FFFDF2] via-[#F6F5F0] to-[#FEF9C3] flex flex-col items-center justify-center p-6 select-none cursor-pointer"
        >
          <div className="flex flex-col items-center gap-4 text-center">
            <div className="w-28 h-28 sm:w-32 sm:h-32 rounded-3xl bg-white border-[3px] border-[#EAB308] shadow-xl p-2 flex items-center justify-center">
              <img
                src="/pwa-512x512.png"
                alt="トータルステーション"
                className="w-full h-full object-contain rounded-2xl"
              />
            </div>
            <div className="space-y-1">
              <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-slate-950">
                S5 FieldSurvey
              </h1>
              <p className="text-xs sm:text-sm font-bold text-[#92400E]">
                トリンブルS5 測量コントローラ
              </p>
            </div>
          </div>
        </div>
      )}

      <ElectronicLevelModal
        isOpen={showLevelModal}
        telemetry={telemetry}
        connectionMode={connectionMode}
        tiltToleranceSec={tiltToleranceSec}
        onClose={() => setShowLevelModal(false)}
        onToggleLaserPlummet={() => driverRef.current?.toggleLaserPlummet()}
        onToggleLaserPointer={() => driverRef.current?.toggleLaserPointer()}
        onCalibrateZero={() => driverRef.current?.calibrateTiltZero()}
        onResetCalibration={() => driverRef.current?.resetTiltCalibration()}
        onRefreshTiltStream={() => driverRef.current?.refreshTiltStream()}
        onSetSimTilt={(x, y) => driverRef.current?.setSimTilt(x, y)}
        onOpenFtConnect={handleOpenFtConnect}
        onClearTiltAlert={() => driverRef.current?.clearTiltAlert()}
      />

      <AndroidBtModal
        isOpen={androidBtModalOpen}
        connectingAddress={androidBtConnectingAddr}
        errorMessage={androidBtError}
        onSelectDevice={handleSelectAndroidBtDevice}
        onCancelConnect={() => {
          driverRef.current?.cancelPendingAndroidConnect();
          setAndroidBtConnectingAddr(null);
          setConnectionState('disconnected');
        }}
        onClose={() => {
          if (androidBtConnectingAddr) {
            driverRef.current?.cancelPendingAndroidConnect();
            setAndroidBtConnectingAddr(null);
            setConnectionState('disconnected');
          }
          setAndroidBtModalOpen(false);
        }}
      />

      <NumericKeypad sound={settings.sound} />
    </div>
  );
}
