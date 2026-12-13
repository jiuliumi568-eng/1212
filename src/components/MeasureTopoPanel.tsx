import React, {useEffect, useRef, useState} from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Compass,
  Download,
  Eye,
  EyeOff,
  Link2,
  Minus,
  Plus,
  Trash2,
  Unlink2,
  X,
} from 'lucide-react';
import {
  BackgroundMapType,
  BluetoothShutterConfig,
  CadMemo,
  CadStructure,
  EdmMode,
  JobPhoto,
  MapOverlayConfig,
  PrismPreset,
  RawObservation,
  S5Telemetry,
  StationSetup,
  SurveyLine,
  SurveyPoint,
} from '../types/survey';
import {
  calcAzimuthAndDist,
  calcPointFromPolar,
  DEFAULT_POINT_PREFIX_PRESETS,
  FEATURE_CODES,
  formatDMS,
  formatTiltDMS,
  getNextAvailableNameForPrefix,
  isDuplicatePointName,
  normalizeRad,
  resolveUniquePointName,
  splitPointName,
  stepPointName,
} from '../utils/surveyMath';
import {TargetBadgeButton} from './FieldPocketChrome';
import {BACKGROUND_MAP_OPTIONS, SurveyPlanMap} from './SurveyPlanMap';
import {getActionShortLabel, normalizeShutterConfig} from '../utils/remoteShutter';
import {planeRectToLatLon} from '../utils/japanGeo';
import {
  buildStationGroups,
  formatStationChipLabel,
  RetroactiveStationEditParams,
} from '../utils/stationGroups';
import {StationRetroactiveEditModal} from './StationRetroactiveEditModal';
import {
  formatBytesCompact,
  getOfflineTileCacheStats,
  MAX_TILE_ZOOM_BY_TYPE,
  OfflineTileCacheStats,
  prefetchTileArea,
} from '../utils/offlineTileCache';
import {
  IconCadPhotoLink,
  IconCadPoint,
  IconCadTsSlew,
  IconMapTool,
  IconMeasureCrosshair,
  IconMoveStationIllust,
  IconNumericReadout,
  IconObserveTile,
  IconOffsetTool,
  IconPlayContinuous,
  IconPoleHeight,
  IconResetZeroH,
  IconSettingsPresets,
  IconSpecialObs,
  IconSplitObs,
  IconStationSetupIllust,
  IconStopContinuous,
  IconTwoPtOffset,
  IconViewMenu,
} from './SokurimoIcons';

export interface PreviewMeasureResult {
  pointName: string;
  haRad: number;
  vaRad: number;
  sd: number;
  hd: number;
  twoFaceCheck?: RawObservation['twoFaceCheck'];
  meas1: S5Telemetry;
  meas2?: S5Telemetry;
}

interface MeasureTopoPanelProps {
  jobName: string;
  points: SurveyPoint[];
  lines: SurveyLine[];
  memos?: CadMemo[];
  telemetry: S5Telemetry;
  simPrism: {x: number; y: number; z: number};
  station: StationSetup;
  stationHistory?: StationSetup[];
  scaleFactor: number;
  selectedPrism: PrismPreset;
  ht: number;
  htUnset?: boolean;
  nextPointName: string;
  recentPoints: SurveyPoint[];
  observations: RawObservation[];
  coordDecimals: 3 | 4;
  defaultTwoFace: boolean;
  twoFaceToleranceSec?: number;
  tiltToleranceSec?: number;
  showElectronicLevel?: boolean;
  onOpenElectronicLevel?: () => void;
  obsResultAutoClose1s: boolean;
  onChangeObsResultAutoClose1s: (val: boolean) => void;
  shutterConfig: BluetoothShutterConfig;
  isSimulator: boolean;
  zone?: number;
  curvatureRefraction?: boolean;
  backgroundMap?: BackgroundMapType;
  onChangeBackgroundMap?: (bg: BackgroundMapType) => void;
  mapOverlay?: MapOverlayConfig | null;
  onChangeHt: (ht: number, htUnset?: boolean) => void;
  onChangeNextPointName: (name: string) => void;
  onSetEdmMode: (mode: EdmMode) => void;
  onHSetZero: (targetHaDeg?: number) => void;
  onOpenStationSetup: () => void;
  onOpenTargetConfig?: () => void;
  onMoveStation: () => void;
  onMoveStationToPoint: (pt: SurveyPoint) => void;
  onMoveSimPrism: (x: number, y: number) => void;
  photos?: JobPhoto[];
  onOpenCamera?: () => void;
  onOpenCameraForPoint?: (pt: SurveyPoint) => void;
  onUnlinkPointPhotos?: (pt: SurveyPoint) => void;
  onTurnToPoint?: (pt: SurveyPoint) => void;
  onPreviewMeasure: (params: {
    pointName: string;
    code: string;
    twoFace: boolean;
    dimension: '2D' | '3D';
    obsMode?: 'HV' | 'HD' | 'SD';
    offsetOut?: number;
    offsetRight?: number;
    offsetZ?: number;
  }) => Promise<PreviewMeasureResult>;
  onMeasureAndStore: (params: {
    pointName: string;
    code: string;
    twoFace: boolean;
    decrementName: boolean;
    dimension: '2D' | '3D';
    pattern: string;
    obsMode: 'HV' | 'HD' | 'SD';
    offsetOut?: number;
    offsetRight?: number;
    offsetZ?: number;
    preMeasured?: {meas1: S5Telemetry; meas2?: S5Telemetry};
    preComputedCoord?: {x: number; y: number; z: number};
  }) => Promise<RawObservation | undefined>;
  getLatestTelemetry?: () => S5Telemetry;
  onDeletePoint: (id: string) => void;
  structures?: CadStructure[];
  pointPrefixPresets?: string[];
  featureCodes?: string[];
  codePrefixLinks?: Record<string, string>;
  linkCodePrefixEnabled?: boolean;
  defaultObsPointName?: string;
  perPrefixNumbering?: boolean;
  avoidDuplicatePointName?: boolean;
  onChangeCodePrefixLinks?: (links: Record<string, string>) => void;
  onChangeLinkCodePrefixEnabled?: (enabled: boolean) => void;
  onChangePerPrefixNumbering?: (enabled: boolean) => void;
  onChangeAvoidDuplicatePointName?: (enabled: boolean) => void;
  onUndoMeasuredObs?: (params: {
    obsId: string;
    pointId?: string;
    restorePointName: string;
    extraPointId?: string;
  }) => void;
  onDeleteObservation?: (obsId: string) => void;
  onEditStationGroup?: (params: RetroactiveStationEditParams) => void;
  onCancelMeasure?: () => void;
  allPointsForNaming?: SurveyPoint[];
  totalPointCount?: number;
  hiddenPointCount?: number;
  onOpenPointVisibility?: () => void;
}

interface ObsUndoEntry {
  obsId: string;
  pointId?: string;
  pointName: string;
  code: string;
  timestamp: string;
}

export const MeasureTopoPanel: React.FC<MeasureTopoPanelProps> = ({
  jobName,
  points,
  lines,
  memos = [],
  telemetry,
  simPrism,
  station,
  stationHistory = [],
  scaleFactor,
  selectedPrism,
  ht,
  htUnset = false,
  nextPointName,
  recentPoints,
  observations,
  coordDecimals,
  defaultTwoFace,
  twoFaceToleranceSec = 20,
  tiltToleranceSec = 30,
  showElectronicLevel = true,
  onOpenElectronicLevel,
  obsResultAutoClose1s,
  onChangeObsResultAutoClose1s,
  shutterConfig,
  isSimulator,
  zone = 2,
  curvatureRefraction = true,
  backgroundMap = 'gsi_pale',
  onChangeBackgroundMap,
  mapOverlay = null,
  onChangeHt,
  onChangeNextPointName,
  onSetEdmMode,
  onHSetZero,
  onOpenStationSetup,
  onOpenTargetConfig,
  onMoveStation,
  onMoveStationToPoint,
  onMoveSimPrism,
  photos = [],
  onOpenCamera,
  onOpenCameraForPoint,
  onUnlinkPointPhotos,
  onTurnToPoint,
  onPreviewMeasure,
  onMeasureAndStore,
  getLatestTelemetry,
  onDeletePoint,
  allPointsForNaming,
  totalPointCount,
  hiddenPointCount = 0,
  onOpenPointVisibility,
  structures = [],
  pointPrefixPresets,
  featureCodes,
  codePrefixLinks = {},
  linkCodePrefixEnabled = true,
  defaultObsPointName = 'P101',
  perPrefixNumbering = true,
  avoidDuplicatePointName = true,
  onChangeCodePrefixLinks,
  onChangeLinkCodePrefixEnabled,
  onChangePerPrefixNumbering,
  onChangeAvoidDuplicatePointName,
  onDeleteObservation,
  onEditStationGroup,
  onCancelMeasure,
}) => {
  const telemetryRef = useRef(telemetry);
  telemetryRef.current = telemetry;
  const [viewMode, setViewMode] = useState<'plot' | 'numeric'>('plot');
  const [showPointLabels, setShowPointLabels] = useState<boolean>(true);
  const [showStationObsModal, setShowStationObsModal] = useState<boolean>(false);
  const [modalStationKey, setModalStationKey] = useState<string>('all');
  const [editingStationGroupKey, setEditingStationGroupKey] = useState<string | null>(null);
  const [numericObsScope, setNumericObsScope] = useState<'current' | 'all'>('current');
  const [mapModeReq, setMapModeReq] = useState<{
    mode: 'pan' | 'turn_ts' | 'move_prism' | 'link_photo';
    seq: number;
  } | null>(null);
  const [mapInteractionMode, setMapInteractionMode] = useState<string>('pan');
  const [dimension, setDimension] = useState<'2D' | '3D'>('3D');
  const [pattern, setPattern] = useState<'パターン1' | 'パターン2'>('パターン1');
  const [twoFace, setTwoFace] = useState<boolean>(defaultTwoFace);
  const [obsMode, setObsMode] = useState<'HV' | 'HD' | 'SD'>('SD');
  const activeFeatureCodes =
    featureCodes && featureCodes.length > 0 ? featureCodes : FEATURE_CODES;
  const [code, setCode] = useState<string>(activeFeatureCodes[0] ?? '境界');
  const [decrementName, setDecrementName] = useState<boolean>(false);

  // Header [⋮] menu & Condition modal & Result display mode (基本操作-80, 94〜95)
  const [showHeaderMenu, setShowHeaderMenu] = useState<boolean>(false);
  const [showConditionModal, setShowConditionModal] = useState<boolean>(false);
  const [offlineSaving, setOfflineSaving] = useState<boolean>(false);
  const [offlineStats, setOfflineStats] = useState<OfflineTileCacheStats | null>(null);
  const [offlineStatusText, setOfflineStatusText] = useState<string | null>(null);
  const [obsResultDisplay, setObsResultDisplay] = useState<
    'show' | 'auto1s' | 'none' | 'on_exceed'
  >(obsResultAutoClose1s ? 'auto1s' : 'show');

  useEffect(() => {
    if (showConditionModal) {
      getOfflineTileCacheStats().then(setOfflineStats);
    }
  }, [showConditionModal]);

  // Point-name edit modal (基本操作-92)
  const [showNameModal, setShowNameModal] = useState<boolean>(false);
  const [nameDraft, setNameDraft] = useState<string>(nextPointName);
  const [showCodeLinkModal, setShowCodeLinkModal] = useState<boolean>(false);
  const [obsUndoStack, setObsUndoStack] = useState<ObsUndoEntry[]>([]);
  const prefixDraftMapRef = useRef<Record<string, string>>({});

  // Special Observation (特殊観測: 測定のみ / オフセット / 2点オフセット / 距離方向個別 / ポール)
  const [showSpecialDrawer, setShowSpecialDrawer] = useState(false);
  const [specialTab, setSpecialTab] = useState<
    'offset' | 'two_pt_offset' | 'pole' | 'split' | 'measure_only'
  >('offset');
  const [measureOnlyResult, setMeasureOnlyResult] = useState<{
    haRad: number;
    vaRad: number;
    sd: number;
    hd: number;
    vd: number;
    x: number;
    y: number;
    z: number;
    face: 1 | 2;
    edmMode: EdmMode;
    twoFaceCheck?: RawObservation['twoFaceCheck'];
    measuredAt: string;
  } | null>(null);
  const [offsetDir, setOffsetDir] = useState<'out' | 'in' | 'left' | 'right'>('out');
  const [offsetDistStr, setOffsetDistStr] = useState<string>('0');
  const [offsetOut, setOffsetOut] = useState<number>(0);
  const [offsetRight, setOffsetRight] = useState<number>(0);
  const [poleVertOffset, setPoleVertOffset] = useState<number>(0);
  const [poleHorizOffset, setPoleHorizOffset] = useState<number>(0);

  // Two-Point Offset (2点オフセット / 隠蔽点・延長・オフセット)
  const [twoPtA, setTwoPtA] = useState<{x: number; y: number; z: number; sd: number} | null>(null);
  const [twoPtB, setTwoPtB] = useState<{x: number; y: number; z: number; sd: number} | null>(null);
  const [twoPtOriginMode, setTwoPtOriginMode] = useState<'from_p2' | 'from_p1'>('from_p2');
  const [twoPtDistStr, setTwoPtDistStr] = useState<string>('0.500');
  const [twoPtSideStr, setTwoPtSideStr] = useState<string>('0.000');
  const [twoPtHeightMode, setTwoPtHeightMode] = useState<'3d_line' | 'p2_z'>('3d_line');

  const applyOffsetSelection = (dir: 'out' | 'in' | 'left' | 'right', distStr: string) => {
    setOffsetDir(dir);
    setOffsetDistStr(distStr);
    const val = Math.max(0, parseFloat(distStr) || 0);
    if (dir === 'out') {
      setOffsetOut(val);
      setOffsetRight(0);
    } else if (dir === 'in') {
      setOffsetOut(-val);
      setOffsetRight(0);
    } else if (dir === 'right') {
      setOffsetOut(0);
      setOffsetRight(val);
    } else {
      setOffsetOut(0);
      setOffsetRight(-val);
    }
  };

  // Split angle/distance observation (基本操作-97 距離方向個別)
  const [splitDir, setSplitDir] = useState<{haRad: number; vaRad: number; face: 1 | 2} | null>(
    null
  );
  const [splitDist, setSplitDist] = useState<{
    sd: number;
    ppm: number;
    edmMode: EdmMode;
  } | null>(null);

  // Continuous Measurement (連続観測)
  const [isContinuous, setIsContinuous] = useState(false);
  const [continuousIntervalMs, setContinuousIntervalMs] = useState(2500);
  const continuousBusyRef = useRef(false);

  // Observation Result Confirmation Modal (HA / VA / SD / HD only)
  const [obsResultModal, setObsResultModal] = useState<{
    pointName: string;
    haRad: number;
    vaRad: number;
    sd: number;
    hd: number;
    twoFaceCheck?: RawObservation['twoFaceCheck'];
    mode: 'confirm' | 'auto1s';
    preview?: PreviewMeasureResult;
    measureParams?: {
      pointName: string;
      code: string;
      twoFace: boolean;
      decrementName: boolean;
      dimension: '2D' | '3D';
      pattern: string;
      obsMode: 'HV' | 'HD' | 'SD';
      offsetOut?: number;
      offsetRight?: number;
      offsetZ?: number;
      preMeasured?: {meas1: S5Telemetry; meas2?: S5Telemetry};
      preComputedCoord?: {x: number; y: number; z: number};
    };
  } | null>(null);
  const autoCloseTimerRef = useRef<number | null>(null);

  const [lastNotice, setLastNotice] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (autoCloseTimerRef.current !== null) {
        window.clearTimeout(autoCloseTimerRef.current);
      }
    };
  }, []);

  const clearAutoCloseTimer = () => {
    if (autoCloseTimerRef.current !== null) {
      window.clearTimeout(autoCloseTimerRef.current);
      autoCloseTimerRef.current = null;
    }
  };

  const activePrefixPresets =
    pointPrefixPresets && pointPrefixPresets.length > 0
      ? pointPrefixPresets
      : DEFAULT_POINT_PREFIX_PRESETS;
  const {prefix: currentPrefix, numStr: currentNumStr} = splitPointName(nextPointName);
  const prefixChoices = activePrefixPresets.includes(currentPrefix)
    ? activePrefixPresets
    : [currentPrefix, ...activePrefixPresets];
  const codeChoices = activeFeatureCodes.includes(code)
    ? activeFeatureCodes
    : [code, ...activeFeatureCodes];

  const namingPoints = allPointsForNaming ?? points;
  const linkedPrefixForCode = codePrefixLinks[code];
  const obsListForDupCheck = obsMode === 'HV' ? observations : undefined;
  const isCurrentNameDuplicate = isDuplicatePointName(
    nextPointName,
    namingPoints,
    obsListForDupCheck
  );

  const activeUndoStack = obsUndoStack.filter(
    (u) =>
      observations.some((o) => o.id === u.obsId) ||
      (u.pointId ? namingPoints.some((p) => p.id === u.pointId) : false)
  );
  const latestUndo = activeUndoStack[0] ?? null;

  const computeNextNameForPrefix = (targetPrefix: string): string => {
    prefixDraftMapRef.current[currentPrefix] = nextPointName;
    if (!perPrefixNumbering) {
      const baseNum = currentNumStr || '1';
      return `${targetPrefix}${baseNum}`;
    }
    const nextFromPoints = getNextAvailableNameForPrefix(
      targetPrefix,
      namingPoints,
      defaultObsPointName,
      obsListForDupCheck
    );
    const savedDraft = prefixDraftMapRef.current[targetPrefix];
    if (savedDraft) {
      const parsedDraft = splitPointName(savedDraft);
      const parsedNext = splitPointName(nextFromPoints);
      if (
        parsedDraft.prefix === targetPrefix &&
        parsedDraft.numStr &&
        !isDuplicatePointName(savedDraft, namingPoints, obsListForDupCheck)
      ) {
        const dNum = parseInt(parsedDraft.numStr, 10);
        const nNum = parsedNext.numStr ? parseInt(parsedNext.numStr, 10) : 0;
        if (dNum >= nNum) {
          return savedDraft;
        }
      }
    }
    return nextFromPoints;
  };

  const stepNextPointName = (delta: 1 | -1) => {
    const stepped = stepPointName(nextPointName, delta);
    const nextName = avoidDuplicatePointName
      ? resolveUniquePointName(stepped, namingPoints, delta, obsListForDupCheck).name
      : stepped;
    prefixDraftMapRef.current[splitPointName(nextName).prefix] = nextName;
    onChangeNextPointName(nextName);
  };

  const handlePrefixSelect = (newPrefix: string) => {
    const nextName = computeNextNameForPrefix(newPrefix);
    prefixDraftMapRef.current[newPrefix] = nextName;
    onChangeNextPointName(nextName);
  };

  const handleCodeSelect = (nextCode: string) => {
    setCode(nextCode);
    if (!linkCodePrefixEnabled) return;
    const linkedPrefix = codePrefixLinks[nextCode];
    if (linkedPrefix !== undefined) {
      const nextName = computeNextNameForPrefix(linkedPrefix);
      prefixDraftMapRef.current[linkedPrefix] = nextName;
      if (nextName !== nextPointName) {
        onChangeNextPointName(nextName);
      }
      setLastNotice(
        `点コード「${nextCode}」→ ${nextName} (${linkedPrefix === '' ? '接頭語なし' : linkedPrefix})`
      );
      window.setTimeout(() => setLastNotice(null), 1800);
    }
  };

  const handleUpdateCodeLink = (targetCode: string, prefixVal: string) => {
    if (!onChangeCodePrefixLinks) return;
    const nextLinks = {...codePrefixLinks};
    if (prefixVal === '__UNLINKED__') {
      delete nextLinks[targetCode];
    } else {
      nextLinks[targetCode] = prefixVal;
      if (targetCode === code && linkCodePrefixEnabled) {
        const nextName = computeNextNameForPrefix(prefixVal);
        prefixDraftMapRef.current[prefixVal] = nextName;
        onChangeNextPointName(nextName);
      }
    }
    onChangeCodePrefixLinks(nextLinks);
  };

  const recordUndoEntry = (stored: RawObservation) => {
    const entry: ObsUndoEntry = {
      obsId: stored.id,
      pointId: stored.pointId,
      pointName: stored.targetName,
      code: stored.code,
      timestamp: stored.timestamp,
    };
    setObsUndoStack((prev) => [entry, ...prev].slice(0, 20));
  };

  const totalOffsetRight =
    (specialTab === 'offset' ? offsetRight : 0) +
    (specialTab === 'pole' ? poleHorizOffset : 0);
  const totalOffsetOut = specialTab === 'offset' ? offsetOut : 0;
  const totalOffsetZ = specialTab === 'pole' ? poleVertOffset : 0;
  const hasActiveOffset =
    Math.abs(totalOffsetRight) > 1e-4 ||
    Math.abs(totalOffsetOut) > 1e-4 ||
    Math.abs(totalOffsetZ) > 1e-4;

  const effectiveHaRad = specialTab === 'split' && splitDir ? splitDir.haRad : telemetry.haRad;
  const effectiveVaRad = specialTab === 'split' && splitDir ? splitDir.vaRad : telemetry.vaRad;
  const effectiveSd =
    obsMode === 'HV'
      ? 0
      : specialTab === 'split' && splitDist
      ? splitDist.sd
      : telemetry.sd;
  const effectiveFace = specialTab === 'split' && splitDir ? splitDir.face : telemetry.face;
  const twoPtSpanHd =
    twoPtA && twoPtB ? Math.hypot(twoPtB.x - twoPtA.x, twoPtB.y - twoPtA.y) : 0;
  const twoPtSpanSd =
    twoPtA && twoPtB
      ? Math.hypot(twoPtB.x - twoPtA.x, twoPtB.y - twoPtA.y, twoPtB.z - twoPtA.z)
      : 0;
  const twoPtResult = (() => {
    if (!twoPtA || !twoPtB || twoPtSpanSd < 0.005) return null;
    const dx = twoPtB.x - twoPtA.x;
    const dy = twoPtB.y - twoPtA.y;
    const dz = twoPtB.z - twoPtA.z;
    const dist = parseFloat(twoPtDistStr);
    const longDist = Number.isFinite(dist) ? dist : 0;
    const side = parseFloat(twoPtSideStr);
    const latDist = Number.isFinite(side) ? side : 0;
    const origin = twoPtOriginMode === 'from_p2' ? twoPtB : twoPtA;
    const ux2 = twoPtSpanHd >= 0.002 ? dx / twoPtSpanHd : 0;
    const uy2 = twoPtSpanHd >= 0.002 ? dy / twoPtSpanHd : 0;
    const rx = -uy2;
    const ry = ux2;
    let baseX: number;
    let baseY: number;
    let baseZ: number;
    if (twoPtHeightMode === '3d_line') {
      const ux3 = dx / twoPtSpanSd;
      const uy3 = dy / twoPtSpanSd;
      const uz3 = dz / twoPtSpanSd;
      baseX = origin.x + ux3 * longDist;
      baseY = origin.y + uy3 * longDist;
      baseZ = origin.z + uz3 * longDist;
    } else {
      baseX = origin.x + ux2 * longDist;
      baseY = origin.y + uy2 * longDist;
      baseZ = twoPtB.z;
    }
    return {
      x: Number((baseX + rx * latDist).toFixed(4)),
      y: Number((baseY + ry * latDist).toFixed(4)),
      z: Number((dimension === '2D' ? station.stationZ : baseZ).toFixed(4)),
    };
  })();

  const hasSplitCapture = specialTab === 'split' && (splitDir !== null || splitDist !== null);
  const hasTwoPtCapture =
    specialTab === 'two_pt_offset' && (twoPtA !== null || twoPtB !== null);
  const hasAnySpecialActive = hasActiveOffset || hasSplitCapture || hasTwoPtCapture;

  const previewCoord = calcPointFromPolar({
    stationX: station.stationX,
    stationY: station.stationY,
    stationZ: station.stationZ,
    hi: station.hi,
    ht,
    haRad: effectiveHaRad,
    vaRad: effectiveVaRad,
    sd: effectiveSd,
    zeroOffsetRad: station.backsightZeroOffsetRad,
    scaleFactor,
    prismConstMm: selectedPrism.constantMm,
    ppm: splitDist?.ppm ?? telemetry.ppm,
    face: effectiveFace,
    offsetOut: totalOffsetOut,
    offsetRight: totalOffsetRight,
    curvatureRefraction,
  });
  const previewZ = previewCoord.z + totalOffsetZ;

  const buildCurrentMeasureParams = () => {
    const rawPtName =
      nextPointName.trim() || `P${String(recentPoints.length + 1).padStart(3, '0')}`;
    const dupRes = avoidDuplicatePointName
      ? resolveUniquePointName(rawPtName, namingPoints, decrementName ? -1 : 1, obsListForDupCheck)
      : {name: rawPtName, wasDuplicate: false};
    const ptName = dupRes.name;
    const combinedSplitMeas: S5Telemetry | undefined =
      specialTab === 'split' && (splitDir !== null || splitDist !== null)
        ? {
            ...telemetry,
            haRad: splitDir ? splitDir.haRad : telemetry.haRad,
            vaRad: splitDir ? splitDir.vaRad : telemetry.vaRad,
            face: splitDir ? splitDir.face : telemetry.face,
            sd: splitDist ? splitDist.sd : telemetry.sd,
            ppm: splitDist ? splitDist.ppm : telemetry.ppm,
            edmMode: splitDist ? splitDist.edmMode : telemetry.edmMode,
          }
        : undefined;
    return {
      pointName: ptName,
      duplicateSkippedFrom: dupRes.wasDuplicate ? rawPtName : undefined,
      code,
      twoFace,
      decrementName,
      dimension,
      pattern,
      obsMode,
      offsetOut: totalOffsetOut,
      offsetRight: totalOffsetRight,
      offsetZ: totalOffsetZ,
      preMeasured: combinedSplitMeas ? {meas1: combinedSplitMeas} : undefined,
    };
  };

  const executeMeasureAndOpenAutoModal = async (show1sModal: boolean) => {
    const params = buildCurrentMeasureParams();
    const stored = await onMeasureAndStore(params);
    if (!stored) {
      const latestTel = getLatestTelemetry?.() ?? telemetryRef.current;
      const errText = latestTel.lastMeasureError || latestTel.lastWarning || '応答がありませんでした';
      setLastNotice(errText.includes('中止') ? errText : `測距エラー: ${errText}`);
      window.setTimeout(() => setLastNotice(null), 3500);
      return;
    }
    recordUndoEntry(stored);
    if (specialTab === 'split' && (splitDir || splitDist)) {
      setSplitDir(null);
      setSplitDist(null);
    }
    if (show1sModal && stored) {
      clearAutoCloseTimer();
      setObsResultModal({
        pointName: stored.targetName,
        haRad: stored.haRad,
        vaRad: stored.vaRad,
        sd: stored.sd,
        hd: stored.hd,
        twoFaceCheck: stored.twoFaceCheck,
        mode: 'auto1s',
      });
      autoCloseTimerRef.current = window.setTimeout(() => {
        setObsResultModal(null);
        autoCloseTimerRef.current = null;
      }, 1000);
    }
    setLastNotice(
      params.duplicateSkippedFrom
        ? `重複回避: ${params.duplicateSkippedFrom}→${params.pointName} で記録しました`
        : obsMode === 'HV'
        ? `${params.pointName} の角度を記録しました`
        : hasActiveOffset
        ? `${params.pointName} をオフセット補正付きで記録`
        : `${params.pointName} を記録しました`
    );
    window.setTimeout(() => setLastNotice(null), 2400);
  };

  const handleTwoPtRecordDirect = async () => {
    clearAutoCloseTimer();
    if (!twoPtResult) {
      setLastNotice('第1点(P1)・第2点(P2)を観測してください (2点間5mm以上)');
      window.setTimeout(() => setLastNotice(null), 2600);
      return;
    }
    const rawPtName =
      nextPointName.trim() || `P${String(recentPoints.length + 1).padStart(3, '0')}`;
    const dupRes = avoidDuplicatePointName
      ? resolveUniquePointName(rawPtName, namingPoints, decrementName ? -1 : 1, obsListForDupCheck)
      : {name: rawPtName, wasDuplicate: false};
    const ptName = dupRes.name;
    const twoPtParams = {
      pointName: ptName,
      code,
      twoFace: false,
      decrementName,
      dimension,
      pattern,
      obsMode: 'SD' as const,
      preComputedCoord: twoPtResult,
    };

    if (obsResultDisplay === 'show') {
      const inv = calcAzimuthAndDist(
        station.stationX,
        station.stationY,
        station.stationZ,
        twoPtResult.x,
        twoPtResult.y,
        twoPtResult.z
      );
      const sf = scaleFactor > 0 ? scaleFactor : 1;
      const vdInv = twoPtResult.z + ht - (station.stationZ + station.hi);
      const hdInv = inv.hd;
      const groundHdInv = hdInv / sf;
      const sdInv = Math.hypot(groundHdInv, vdInv);
      const haInv = normalizeRad(inv.azimuthRad - station.backsightZeroOffsetRad);
      const vaInv = normalizeRad(Math.atan2(groundHdInv, vdInv));
      setObsResultModal({
        pointName: ptName,
        haRad: haInv,
        vaRad: vaInv,
        sd: sdInv,
        hd: hdInv,
        mode: 'confirm',
        measureParams: twoPtParams,
      });
      return;
    }

    const stored = await onMeasureAndStore(twoPtParams);
    if (stored) recordUndoEntry(stored);
    setTwoPtA(null);
    setTwoPtB(null);
    if (obsResultDisplay === 'auto1s' && stored) {
      clearAutoCloseTimer();
      setObsResultModal({
        pointName: stored.targetName,
        haRad: stored.haRad,
        vaRad: stored.vaRad,
        sd: stored.sd,
        hd: stored.hd,
        twoFaceCheck: stored.twoFaceCheck,
        mode: 'auto1s',
      });
      autoCloseTimerRef.current = window.setTimeout(() => {
        setObsResultModal(null);
        autoCloseTimerRef.current = null;
      }, 1000);
    }
    setLastNotice(
      dupRes.wasDuplicate
        ? `重複回避: ${rawPtName}→${ptName} を2点オフセットで記録`
        : `${ptName} を2点オフセットで記録しました`
    );
    window.setTimeout(() => setLastNotice(null), 2400);
  };

  const handleMeasureOnly = async () => {
    clearAutoCloseTimer();
    const preview = await onPreviewMeasure({
      pointName: 'TEMP',
      code,
      twoFace,
      dimension,
      obsMode: 'SD',
    });
    const previewErr = preview.meas1.lastMeasureError || preview.meas2?.lastMeasureError;
    if (previewErr) {
      setLastNotice(previewErr.includes('中止') ? previewErr : `測距エラー: ${previewErr}`);
      window.setTimeout(() => setLastNotice(null), 3500);
      return;
    }
    const effectivePpm =
      preview.meas2 !== undefined
        ? (preview.meas1.ppm + preview.meas2.ppm) / 2
        : preview.meas1.ppm;
    const calc = calcPointFromPolar({
      stationX: station.stationX,
      stationY: station.stationY,
      stationZ: station.stationZ,
      hi: station.hi,
      ht,
      haRad: preview.haRad,
      vaRad: preview.vaRad,
      sd: preview.sd,
      zeroOffsetRad: station.backsightZeroOffsetRad,
      scaleFactor,
      prismConstMm: selectedPrism.constantMm,
      ppm: effectivePpm,
      face: preview.meas2 ? 1 : preview.meas1.face,
      curvatureRefraction,
    });
    setMeasureOnlyResult({
      haRad: preview.haRad,
      vaRad: preview.vaRad,
      sd: preview.sd,
      hd: preview.hd,
      vd: calc.vd,
      x: calc.x,
      y: calc.y,
      z: dimension === '2D' ? station.stationZ : calc.z,
      face: preview.meas1.face,
      edmMode: preview.meas1.edmMode,
      twoFaceCheck: preview.twoFaceCheck,
      measuredAt: new Date().toLocaleTimeString('ja-JP', {hour12: false}),
    });
    setLastNotice('測定完了（記録なし）');
    window.setTimeout(() => setLastNotice(null), 2200);
  };

  const handleMeasureClick = async () => {
    clearAutoCloseTimer();
    if (showSpecialDrawer && specialTab === 'measure_only') {
      await handleMeasureOnly();
      return;
    }
    if (specialTab === 'two_pt_offset' && (showSpecialDrawer || twoPtA || twoPtB)) {
      await handleTwoPtRecordDirect();
      return;
    }
    const isSplitReady = specialTab === 'split' && (splitDir !== null || splitDist !== null);

    if (isContinuous || obsResultDisplay === 'none') {
      await executeMeasureAndOpenAutoModal(false);
      return;
    }

    if (obsResultDisplay === 'auto1s') {
      await executeMeasureAndOpenAutoModal(!isContinuous);
      return;
    }

    const params = buildCurrentMeasureParams();
    let preview: PreviewMeasureResult;
    if (isSplitReady && params.preMeasured) {
      const m1 = params.preMeasured.meas1;
      const c1 = calcPointFromPolar({
        stationX: station.stationX,
        stationY: station.stationY,
        stationZ: station.stationZ,
        hi: station.hi,
        ht,
        haRad: m1.haRad,
        vaRad: m1.vaRad,
        sd: m1.sd,
        zeroOffsetRad: station.backsightZeroOffsetRad,
        scaleFactor,
        prismConstMm: selectedPrism.constantMm,
        ppm: m1.ppm,
        face: m1.face,
        curvatureRefraction,
      });
      preview = {
        pointName: params.pointName,
        haRad: m1.haRad,
        vaRad: m1.vaRad,
        sd: m1.sd,
        hd: c1.hd,
        meas1: m1,
      };
    } else {
      preview = await onPreviewMeasure(params);
    }

    const previewErr = preview.meas1.lastMeasureError || preview.meas2?.lastMeasureError;
    if (previewErr) {
      setLastNotice(previewErr.includes('中止') ? previewErr : `測距エラー: ${previewErr}`);
      window.setTimeout(() => setLastNotice(null), 3500);
      return;
    }

    if (obsResultDisplay === 'on_exceed' && (!preview.twoFaceCheck || !preview.twoFaceCheck.exceeded)) {
      const stored = await onMeasureAndStore({
        ...params,
        preMeasured: {meas1: preview.meas1, meas2: preview.meas2},
      });
      if (!stored) return;
      recordUndoEntry(stored);
      if (isSplitReady) {
        setSplitDir(null);
        setSplitDist(null);
      }
      setLastNotice(
        params.duplicateSkippedFrom
          ? `重複回避: ${params.duplicateSkippedFrom}→${params.pointName} で記録しました`
          : `${params.pointName} を記録しました`
      );
      window.setTimeout(() => setLastNotice(null), 2200);
      return;
    }

    setObsResultModal({
      pointName: preview.pointName,
      haRad: preview.haRad,
      vaRad: preview.vaRad,
      sd: preview.sd,
      hd: preview.hd,
      twoFaceCheck: preview.twoFaceCheck,
      mode: 'confirm',
      preview,
      measureParams: params,
    });
  };

  const handleConfirmObsResult = async () => {
    if (!obsResultModal?.measureParams) return;
    const {measureParams, preview} = obsResultModal;
    setObsResultModal(null);
    const stored = await onMeasureAndStore(
      measureParams.preComputedCoord
        ? measureParams
        : preview
        ? {
            ...measureParams,
            preMeasured: {
              meas1: preview.meas1,
              meas2: preview.meas2,
            },
          }
        : measureParams
    );
    if (stored) recordUndoEntry(stored);
    if (specialTab === 'split' && (splitDir || splitDist)) {
      setSplitDir(null);
      setSplitDist(null);
    }
    if (measureParams.preComputedCoord) {
      setTwoPtA(null);
      setTwoPtB(null);
    }
    setLastNotice(
      measureParams.obsMode === 'HV'
        ? `${measureParams.pointName} の角度を記録しました`
        : measureParams.preComputedCoord
        ? `${measureParams.pointName} を2点オフセットで記録しました`
        : `${measureParams.pointName} を記録しました`
    );
    window.setTimeout(() => setLastNotice(null), 2200);
  };

  const handleRemeasure = async () => {
    setObsResultModal(null);
    await handleMeasureClick();
  };

  const handleCaptureSplitDirection = () => {
    setSplitDir({
      haRad: telemetry.haRad,
      vaRad: telemetry.vaRad,
      face: telemetry.face,
    });
    setLastNotice('角度(方向)を保持しました');
    window.setTimeout(() => setLastNotice(null), 1800);
  };

  const handleCaptureSplitDistance = async () => {
    const res = await onPreviewMeasure({
      pointName: nextPointName,
      code,
      twoFace: false,
      dimension,
      obsMode: 'SD',
    });
    if (res.meas1.lastMeasureError) {
      setLastNotice(
        res.meas1.lastMeasureError.includes('中止')
          ? res.meas1.lastMeasureError
          : `測距エラー: ${res.meas1.lastMeasureError}`
      );
      window.setTimeout(() => setLastNotice(null), 3500);
      return;
    }
    setSplitDist({
      sd: res.meas1.sd,
      ppm: res.meas1.ppm,
      edmMode: res.meas1.edmMode,
    });
    setLastNotice(`距離 (${res.meas1.sd.toFixed(coordDecimals)}m) を保持しました`);
    window.setTimeout(() => setLastNotice(null), 1800);
  };

  const handleCaptureTwoPtPoint = async (slot: 1 | 2) => {
    const res = await onPreviewMeasure({
      pointName: slot === 1 ? 'OFF_P1' : 'OFF_P2',
      code,
      twoFace: false,
      dimension,
      obsMode: 'SD',
    });
    const m = res.meas1;
    if (m.lastMeasureError) {
      setLastNotice(`測距エラー: ${m.lastMeasureError}`);
      window.setTimeout(() => setLastNotice(null), 3500);
      return;
    }
    const c = calcPointFromPolar({
      stationX: station.stationX,
      stationY: station.stationY,
      stationZ: station.stationZ,
      hi: station.hi,
      ht,
      haRad: m.haRad,
      vaRad: m.vaRad,
      sd: m.sd,
      zeroOffsetRad: station.backsightZeroOffsetRad,
      scaleFactor,
      prismConstMm: selectedPrism.constantMm,
      ppm: m.ppm,
      face: m.face,
      curvatureRefraction,
    });
    const pt = {
      x: Number(c.x.toFixed(4)),
      y: Number(c.y.toFixed(4)),
      z: Number((dimension === '2D' ? station.stationZ : c.z).toFixed(4)),
      sd: m.sd,
    };
    if (slot === 1) {
      setTwoPtA(pt);
    } else {
      setTwoPtB(pt);
    }
    setLastNotice(
      `第${slot}点(P${slot})を取得しました (SD ${m.sd.toFixed(coordDecimals)}m)`
    );
    window.setTimeout(() => setLastNotice(null), 2000);
  };

  // Continuous timer loop
  useEffect(() => {
    if (!isContinuous) return;
    const id = window.setInterval(async () => {
      if (continuousBusyRef.current || telemetryRef.current.isMeasuring) return;
      continuousBusyRef.current = true;
      try {
        if (showSpecialDrawer && specialTab === 'measure_only') {
          await handleMeasureOnly();
        } else {
          await executeMeasureAndOpenAutoModal(false);
        }
      } finally {
        continuousBusyRef.current = false;
      }
    }, Math.max(1200, continuousIntervalMs));
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    isContinuous,
    continuousIntervalMs,
    nextPointName,
    code,
    twoFace,
    dimension,
    obsMode,
    showSpecialDrawer,
    specialTab,
  ]);

  const lastObs = observations[0];
  const tiltAlert =
    Boolean(telemetry.tiltOutOfRange) ||
    (showElectronicLevel &&
      Math.hypot(telemetry.tiltXSec, telemetry.tiltYSec) > Math.max(1, tiltToleranceSec));
  const isStationReady = station.isOriented && station.setupConfirmed !== false;

  const triggerMapMode = (
    mode: 'pan' | 'turn_ts' | 'move_prism' | 'link_photo'
  ) => {
    setViewMode('plot');
    setMapModeReq((prev) => ({mode, seq: (prev?.seq ?? 0) + 1}));
  };

  return (
    <div className="h-full flex flex-col justify-between bg-[#F6F5F0] text-slate-900">
      {/* Sub-Header Bar: Large Prefix / Number / Code (Pattern-A Yellow & White) + Unified [≡] Menu */}
      <div className="bg-[#FEFCE8] border-b-2 border-[#EAB308] px-2 py-1.5 flex items-center justify-between gap-1 sm:gap-1.5 shrink-0">
        <div className="flex items-center gap-1 sm:gap-1.5 min-w-0 flex-1">
          {/* Prefix Selector (no dropdown arrow) */}
          <select
            aria-label="点名接頭語"
            value={currentPrefix}
            onChange={(e) => handlePrefixSelect(e.target.value)}
            className="appearance-none h-10 min-w-[40px] sm:min-w-[44px] px-1.5 sm:px-2 rounded-xl bg-white hover:bg-[#FEF9C3] border-2 border-amber-300 font-mono text-sm font-extrabold text-slate-950 text-center shrink-0 cursor-pointer shadow-2xs"
          >
            {prefixChoices.map((p) => (
              <option key={p || '__none__'} value={p}>
                {p === '' ? '(無)' : p}
              </option>
            ))}
          </select>

          {/* Enlarged Point Number Stepper (Tap Digits to Edit Directly) */}
          <div
            className={`flex items-center rounded-xl border-2 bg-white overflow-hidden shrink-0 shadow-2xs ${
              isCurrentNameDuplicate ? 'border-red-500' : 'border-amber-300'
            }`}
          >
            <button
              type="button"
              onClick={() => stepNextPointName(-1)}
              aria-label="番号を1減らす"
              className="w-8 sm:w-9 h-10 bg-[#FEF9C3] hover:bg-[#FEF08A] border-r border-amber-300 flex items-center justify-center text-slate-900"
            >
              <Minus className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setNameDraft(nextPointName);
                setShowNameModal(true);
              }}
              aria-label="点名を入力"
              title={
                isCurrentNameDuplicate
                  ? `点名「${nextPointName}」は既に登録されています (タップで変更)`
                  : 'クリックして点名・番号を入力'
              }
              className={`min-w-[44px] sm:min-w-[58px] h-10 px-1.5 sm:px-2.5 font-mono text-sm font-extrabold text-center flex items-center justify-center gap-1 ${
                isCurrentNameDuplicate
                  ? 'bg-red-50 text-red-700 hover:bg-red-100'
                  : 'bg-white text-[#92400E] hover:bg-[#FEF9C3]/60'
              }`}
            >
              <span>{currentNumStr || nextPointName}</span>
              {isCurrentNameDuplicate && (
                <span className="px-1 py-0.5 rounded bg-red-600 text-white text-[9px] font-sans font-extrabold leading-none">
                  重複
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => stepNextPointName(1)}
              aria-label="番号を1増やす"
              className="w-8 sm:w-9 h-10 bg-[#FEF9C3] hover:bg-[#FEF08A] border-l border-amber-300 flex items-center justify-center text-slate-900"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          {/* Inline Feature Code Selector + Prefix Link Button */}
          <div className="flex items-center gap-1 min-w-0 flex-1 max-w-[144px]">
            <select
              aria-label="点コード"
              value={code}
              onChange={(e) => handleCodeSelect(e.target.value)}
              className="appearance-none h-10 px-1.5 sm:px-2.5 rounded-xl bg-white hover:bg-[#FEF9C3] border-2 border-amber-300 text-xs sm:text-sm font-extrabold text-[#92400E] text-center min-w-[50px] flex-1 truncate cursor-pointer shadow-2xs"
            >
              {codeChoices.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setShowCodeLinkModal(true)}
              aria-label="点コード・接頭語リンク設定"
              title={
                !linkCodePrefixEnabled
                  ? '接頭語リンク: OFF (リンクしない)'
                  : linkedPrefixForCode !== undefined
                  ? `リンク中: ${code} → ${linkedPrefixForCode === '' ? '(無)' : linkedPrefixForCode}`
                  : `${code}: リンクしない (タップで設定)`
              }
              className={`h-10 w-9 sm:w-10 rounded-xl border-2 flex items-center justify-center shrink-0 transition-colors shadow-2xs ${
                !linkCodePrefixEnabled
                  ? 'bg-slate-100 border-slate-300 text-slate-400 hover:bg-slate-200'
                  : linkedPrefixForCode !== undefined
                  ? 'bg-[#FEF9C3] border-[#CA8A04] text-[#92400E] hover:bg-[#FEF08A]'
                  : 'bg-white border-amber-300 text-slate-500 hover:bg-[#FEF9C3]'
              }`}
            >
              {linkCodePrefixEnabled ? (
                <Link2 className="w-4 h-4" />
              ) : (
                <Unlink2 className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>

        {/* Moved [≡] Unified CAD & Observation Menu Button */}
        <div className="relative shrink-0">
          <button
            type="button"
            onClick={() => setShowHeaderMenu((v) => !v)}
            aria-label="メニュー"
            aria-expanded={showHeaderMenu}
            className={`w-11 h-10 rounded-2xl border-2 flex items-center justify-center transition-colors shadow-xs ${
              showHeaderMenu
                ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                : 'bg-white hover:bg-[#FEF9C3] border-[#EAB308] text-slate-900'
            }`}
          >
            {showHeaderMenu ? <X className="w-5 h-5" /> : <IconViewMenu className="w-6 h-6" />}
          </button>

          {showHeaderMenu && (
            <>
              <div
                className="fixed inset-0 z-30"
                onClick={() => setShowHeaderMenu(false)}
              />
              <div className="absolute right-0 top-11 z-40 w-[264px] rounded-2xl bg-white border-2 border-[#EAB308] shadow-2xl p-2.5 space-y-2.5 text-xs text-slate-900">
                {/* Observation Quick Actions: リンク / TS旋回 */}
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    disabled={!onOpenCameraForPoint && !onOpenCamera}
                    onClick={() => {
                      setShowHeaderMenu(false);
                      if (onOpenCameraForPoint) {
                        triggerMapMode(mapInteractionMode === 'link_photo' ? 'pan' : 'link_photo');
                      } else {
                        onOpenCamera?.();
                      }
                    }}
                    className={`min-h-[54px] p-1.5 rounded-xl border text-[11px] font-bold flex flex-col items-center justify-center gap-1 transition-colors disabled:opacity-40 ${
                      mapInteractionMode === 'link_photo'
                        ? 'bg-emerald-600 border-emerald-600 text-white'
                        : 'bg-slate-50 border-slate-200 hover:bg-emerald-50 text-slate-800'
                    }`}
                  >
                    <IconCadPhotoLink className="w-6 h-6" />
                    <span>写真リンク</span>
                  </button>

                  <button
                    type="button"
                    disabled={!onTurnToPoint}
                    onClick={() => {
                      setShowHeaderMenu(false);
                      triggerMapMode(mapInteractionMode === 'turn_ts' ? 'pan' : 'turn_ts');
                    }}
                    className={`min-h-[54px] p-1.5 rounded-xl border text-[11px] font-bold flex flex-col items-center justify-center gap-1 transition-colors disabled:opacity-40 ${
                      mapInteractionMode === 'turn_ts'
                        ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 font-extrabold'
                        : 'bg-slate-50 border-slate-200 hover:bg-amber-50 text-slate-800'
                    }`}
                  >
                    <IconCadTsSlew className="w-6 h-6" />
                    <span>TS旋回</span>
                  </button>
                </div>

                {/* Single Station Action: 器械設置 (未設置時) / 器械点移動 (設置後) */}
                <div className="pt-1.5 border-t border-slate-200 space-y-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setShowHeaderMenu(false);
                      if (isStationReady) {
                        onMoveStation();
                      } else {
                        onOpenStationSetup();
                      }
                    }}
                    className={`w-full min-h-[44px] px-3 rounded-xl font-extrabold text-xs flex items-center justify-center gap-1.5 border transition-colors ${
                      isStationReady
                        ? 'bg-amber-50 hover:bg-amber-100 border-[#CA8A04] text-[#92400E]'
                        : 'bg-[#FACC15] hover:bg-[#EAB308] border-[#CA8A04] text-slate-950'
                    }`}
                  >
                    {isStationReady ? (
                      <>
                        <IconMoveStationIllust className="w-5 h-5 shrink-0" />
                        <span>器械点移動</span>
                      </>
                    ) : (
                      <>
                        <IconStationSetupIllust className="w-5 h-5 shrink-0" />
                        <span>器械設置</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setShowHeaderMenu(false);
                      setShowStationObsModal(true);
                    }}
                    className="w-full min-h-[40px] px-3 rounded-xl font-extrabold text-xs flex items-center justify-between gap-1.5 border border-sky-300 bg-sky-50 hover:bg-sky-100 text-sky-950 transition-colors"
                  >
                    <span className="flex items-center gap-1.5">
                      <Compass className="w-4 h-4 text-sky-700 shrink-0" />
                      <span>器械点別 観測データ</span>
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-white border border-sky-200 font-mono text-[10.5px] font-extrabold">
                      {observations.length}件
                    </span>
                  </button>

                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setShowHeaderMenu(false);
                        setIsContinuous((v) => !v);
                      }}
                      className={`min-h-[42px] px-2 rounded-xl border-2 font-extrabold text-[11px] flex items-center justify-center gap-1.5 ${
                        isContinuous
                          ? 'bg-red-600 border-red-700 text-white'
                          : 'bg-white hover:bg-[#FEF9C3] border-amber-200 text-slate-900'
                      }`}
                    >
                      {isContinuous ? <IconStopContinuous className="w-5 h-5 shrink-0" /> : <IconPlayContinuous className="w-5 h-5 shrink-0" />}
                      <span>{isContinuous ? '連続停止' : '連続観測'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowHeaderMenu(false);
                        setShowConditionModal(true);
                      }}
                      className="min-h-[42px] px-2 rounded-xl border-2 border-amber-200 bg-white hover:bg-[#FEF9C3] text-slate-900 font-extrabold text-[11px] flex items-center justify-center gap-1.5"
                    >
                      <IconSettingsPresets className="w-5 h-5 shrink-0" />
                      <span>条件</span>
                    </button>
                  </div>
                </div>

                {/* Background Map & Plot Label Visibility */}
                <div className="pt-1.5 border-t border-slate-200 space-y-1.5">
                  {onChangeBackgroundMap && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-slate-600 shrink-0">
                        背景地図
                      </span>
                      <select
                        aria-label="背景地図を選択"
                        value={backgroundMap}
                        onChange={(e) =>
                          onChangeBackgroundMap(e.target.value as BackgroundMapType)
                        }
                        className="flex-1 min-w-0 h-9 px-2 rounded-lg border border-slate-300 bg-slate-50 text-xs font-bold text-slate-800"
                      >
                        {BACKGROUND_MAP_OPTIONS.map((opt) => (
                          <option key={opt.id} value={opt.id}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowPointLabels((v) => !v)}
                    className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-800 flex items-center justify-between"
                  >
                    <span>プロット点名</span>
                    <span className="flex items-center gap-1 text-[#92400E]">
                      {showPointLabels ? (
                        <>
                          <Eye className="w-3.5 h-3.5" />
                          <span>表示</span>
                        </>
                      ) : (
                        <>
                          <EyeOff className="w-3.5 h-3.5 text-slate-400" />
                          <span className="text-slate-500">非表示</span>
                        </>
                      )}
                    </span>
                  </button>
                  {onOpenPointVisibility && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowHeaderMenu(false);
                        onOpenPointVisibility();
                      }}
                      className={`w-full h-9 px-2.5 rounded-lg border text-xs font-bold flex items-center justify-between ${
                        hiddenPointCount > 0
                          ? 'bg-amber-50 border-[#CA8A04] text-[#92400E]'
                          : 'bg-slate-50 border-slate-300 text-slate-800 hover:bg-slate-100'
                      }`}
                    >
                      <span>表示する座標点を選択</span>
                      <span className="font-mono text-[11px] font-extrabold">
                        {points.length}/{totalPointCount ?? points.length}点
                      </span>
                    </button>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Pattern-A Two-Tab Switcher (CAD平面 | 数値詳細) & Live Telemetry Box */}
      <div className="bg-[#F6F5F0] border-b border-amber-200 px-2 py-1.5 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1 p-0.5 rounded-2xl bg-white border-2 border-amber-200 shrink-0 shadow-2xs">
          <button
            type="button"
            onClick={() => setViewMode('plot')}
            className={`min-h-[36px] px-2.5 rounded-xl border text-xs font-extrabold flex items-center gap-1.5 whitespace-nowrap transition-colors ${
              viewMode === 'plot'
                ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 shadow-2xs'
                : 'border-transparent text-slate-700 hover:bg-[#FEF9C3]/60'
            }`}
          >
            <IconMapTool className="w-5 h-5 shrink-0" />
            <span>平面図</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('numeric')}
            className={`min-h-[36px] px-2.5 rounded-xl border text-xs font-extrabold flex items-center gap-1.5 whitespace-nowrap transition-colors ${
              viewMode === 'numeric'
                ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 shadow-2xs'
                : 'border-transparent text-slate-700 hover:bg-[#FEF9C3]/60'
            }`}
          >
            <IconNumericReadout className="w-5 h-5 shrink-0" />
            <span>数値詳細</span>
          </button>
        </div>

        {/* Live H/V/D Compact Ticker */}
        <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white border border-amber-200 font-mono text-[10.5px] sm:text-[11px] tabular-nums truncate shadow-2xs">
          <span className="text-slate-600 truncate">
            H <strong className="text-slate-950">{formatDMS(normalizeRad(telemetry.haRad))}</strong>
          </span>
          <span className="hidden sm:inline text-slate-600 shrink-0">
            V <strong className="text-slate-950">{formatDMS(normalizeRad(telemetry.vaRad))}</strong>
          </span>
          <span className="text-[#92400E] font-extrabold shrink-0">
            {obsMode === 'HV'
              ? '角度'
              : `${obsMode === 'HD' ? 'HD' : 'SD'} ${(obsMode === 'HD' ? previewCoord.hd : telemetry.sd).toFixed(coordDecimals)}m`}
          </span>
        </div>
      </div>

      {!isStationReady && (
        <div className="bg-amber-100 border-b-2 border-amber-400 px-3 py-2 flex items-center justify-between gap-2 text-xs text-amber-950 shrink-0">
          <div className="flex items-center gap-1.5 font-extrabold min-w-0">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
            <span className="truncate">
              {!station.isOriented
                ? `器械点が設定されていません (${station.stationName || '未設定'})。観測前に器械設置を行ってください`
                : `器械点が未確定です (${station.stationName})。観測前に器械設置を行ってください`}
            </span>
          </div>
          <button
            type="button"
            onClick={onOpenStationSetup}
            className="min-h-[30px] px-2.5 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 text-[11px] font-extrabold shrink-0 whitespace-nowrap"
          >
            器械設置へ
          </button>
        </div>
      )}

      {/* Body */}
      <div className="relative flex-1 min-h-0 flex flex-col overflow-hidden">
      {viewMode === 'plot' ? (
        <div className="flex-1 min-h-0 flex flex-col bg-white">
          <div className="flex-1 min-h-0 bg-white">
            <SurveyPlanMap
              points={points}
              lines={lines}
              memos={memos}
              observations={observations}
              photos={photos}
              station={station}
              telemetry={telemetry}
              simPrism={simPrism}
              stakeoutTargetId={null}
              isSimulator={isSimulator}
              zone={zone}
              backgroundMap={backgroundMap}
              onChangeBackgroundMap={onChangeBackgroundMap}
              mapOverlay={mapOverlay}
              hideTopToolbar={true}
              hideFloatingCadButton={true}
              showLineDrawTool={false}
              cadPalette={false}
              externalModeReq={mapModeReq}
              onInteractionModeChange={setMapInteractionMode}
              showPointLabels={showPointLabels}
              onTogglePointLabels={() => setShowPointLabels((v) => !v)}
              structures={structures}
              lastObservedName={observations[0]?.targetName}
              onOpenCamera={onOpenCamera}
              onOpenCameraForPoint={onOpenCameraForPoint}
              onUnlinkPointPhotos={onUnlinkPointPhotos}
              onSelectPoint={() => {}}
              onTurnToPoint={onTurnToPoint}
              onMoveStation={onMoveStation}
              onMoveSimPrism={onMoveSimPrism}
              onMoveStationToPoint={onMoveStationToPoint}
              className="h-full border-0 rounded-none"
            />
          </div>
        </div>
      ) : (
        /* Scrollable Numeric Detail View (Pattern-A Warm Field Paper & Yellow Cards) */
        <div className="flex-1 overflow-y-auto p-3 md:px-6 md:py-3 space-y-2.5 bg-[#F6F5F0]">
          <div className="rounded-2xl bg-white border-2 border-amber-200 px-3 py-2 flex items-center justify-between text-[11px] shadow-xs">
            <span className="truncate text-slate-800 font-extrabold flex items-center gap-1.5">
              <IconObserveTile className="w-5 h-5 shrink-0" />
              <span className="truncate">現場: {jobName}</span>
            </span>
            <button
              type="button"
              onClick={onOpenElectronicLevel}
              className={`font-mono px-2 py-0.5 rounded-lg border transition-colors ${
                tiltAlert
                  ? 'bg-red-50 border-red-300 text-red-700 font-extrabold hover:bg-red-100'
                  : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-amber-50 hover:border-amber-300'
              }`}
              title="電子気泡管・チルト状態を開く"
            >
              {showElectronicLevel
                ? `チルト ${formatTiltDMS(telemetry.tiltXSec)} / ${formatTiltDMS(telemetry.tiltYSec)} · F${telemetry.face}`
                : `${tiltAlert ? '⚠ 要整準エラー' : 'チルト監視OK'} · F${telemetry.face}`}
            </button>
          </div>

          {/* 4-column Pattern Strip */}
          <div className="grid grid-cols-4 gap-1.5 text-xs font-extrabold">
            <div className="min-h-[38px] rounded-xl bg-[#FEF9C3] border-2 border-[#EAB308] text-slate-950 flex items-center justify-center">
              現況観測
            </div>
            <button
              type="button"
              onClick={() => setDimension((d) => (d === '3D' ? '2D' : '3D'))}
              className="min-h-[38px] rounded-xl border-2 border-amber-200 bg-white hover:bg-[#FEF9C3]/50 text-slate-900"
            >
              {dimension}
            </button>
            <button
              type="button"
              onClick={() => setPattern((p) => (p === 'パターン1' ? 'パターン2' : 'パターン1'))}
              className="min-h-[38px] rounded-xl border-2 border-amber-200 bg-white hover:bg-[#FEF9C3]/50 text-slate-900"
            >
              {pattern}
            </button>
            <button
              type="button"
              onClick={() => setTwoFace((v) => !v)}
              className={`min-h-[38px] rounded-xl border-2 ${
                twoFace
                  ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                  : 'bg-white border-amber-200 hover:bg-[#FEF9C3]/50 text-slate-900'
              }`}
            >
              {twoFace ? '対回' : '単回'}
            </button>
          </div>

          {/* Point Name + Prefix + Code Quick Bar */}
          <div className="rounded-2xl bg-white border-2 border-amber-200 p-3 space-y-2.5 shadow-xs">
            <div className="flex items-center gap-1.5">
              <select
                value={currentPrefix}
                onChange={(e) => handlePrefixSelect(e.target.value)}
                className="appearance-none h-11 min-w-[46px] px-2.5 rounded-xl border-2 border-amber-200 bg-[#FEFCE8] font-mono text-sm font-extrabold text-slate-950 text-center cursor-pointer"
              >
                {prefixChoices.map((p) => (
                  <option key={p || '__none__'} value={p}>
                    {p === '' ? '(無)' : p}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => stepNextPointName(-1)}
                className="min-h-[44px] min-w-[44px] rounded-xl border-2 border-amber-200 bg-[#FEF9C3] hover:bg-[#FEF08A] text-slate-900 flex items-center justify-center"
              >
                <Minus className="w-4 h-4" />
              </button>
              <input
                type="text"
                value={nextPointName}
                onChange={(e) => {
                  const val = e.target.value;
                  prefixDraftMapRef.current[splitPointName(val).prefix] = val;
                  onChangeNextPointName(val);
                }}
                className={`flex-1 min-w-0 h-11 px-2 rounded-xl border-2 font-mono text-base font-extrabold text-center ${
                  isCurrentNameDuplicate
                    ? 'border-red-400 bg-red-50 text-red-700'
                    : 'border-amber-200 bg-white text-slate-950'
                }`}
              />
              <button
                type="button"
                onClick={() => stepNextPointName(1)}
                className="min-h-[44px] min-w-[44px] rounded-xl border-2 border-amber-200 bg-[#FEF9C3] hover:bg-[#FEF08A] text-slate-900 flex items-center justify-center"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
            {isCurrentNameDuplicate && (
              <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-red-50 border border-red-300 text-[11px] font-bold text-red-800">
                <span>
                  点名「{nextPointName}」は既に存在します
                  {avoidDuplicatePointName ? '（観測時は空き番号へ自動変更）' : ''}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const free = resolveUniquePointName(
                      nextPointName,
                      namingPoints,
                      1,
                      obsListForDupCheck
                    ).name;
                    prefixDraftMapRef.current[splitPointName(free).prefix] = free;
                    onChangeNextPointName(free);
                  }}
                  className="px-2 py-0.5 rounded-lg bg-white border border-red-300 text-red-700 font-extrabold shrink-0 whitespace-nowrap"
                >
                  空き番号へ
                </button>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="flex items-center gap-1 min-w-0">
                <select
                  aria-label="点コード"
                  value={code}
                  onChange={(e) => handleCodeSelect(e.target.value)}
                  className="appearance-none h-11 px-2 rounded-xl border-2 border-amber-200 bg-[#FEFCE8] text-slate-900 text-sm font-extrabold text-center cursor-pointer flex-1 min-w-0 truncate"
                >
                  {codeChoices.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => setShowCodeLinkModal(true)}
                  aria-label="点コード・接頭語リンク設定"
                  title={
                    !linkCodePrefixEnabled
                      ? '接頭語リンク: OFF (リンクしない)'
                      : linkedPrefixForCode !== undefined
                      ? `リンク中: ${code} → ${linkedPrefixForCode === '' ? '(無)' : linkedPrefixForCode}`
                      : `${code}: リンクしない (タップで設定)`
                  }
                  className={`h-11 w-10 rounded-xl border-2 flex items-center justify-center shrink-0 transition-colors ${
                    !linkCodePrefixEnabled
                      ? 'bg-slate-100 border-slate-300 text-slate-400 hover:bg-slate-200'
                      : linkedPrefixForCode !== undefined
                      ? 'bg-[#FEF9C3] border-[#CA8A04] text-[#92400E] hover:bg-[#FEF08A]'
                      : 'bg-white border-amber-200 text-slate-500 hover:bg-[#FEFCE8]'
                  }`}
                >
                  {linkCodePrefixEnabled ? (
                    <Link2 className="w-4 h-4" />
                  ) : (
                    <Unlink2 className="w-4 h-4" />
                  )}
                </button>
              </div>
              <div className="flex items-center gap-1 bg-[#FEFCE8] border-2 border-amber-200 rounded-xl px-2">
                <span className="text-[11px] font-extrabold text-[#92400E] shrink-0">HT</span>
                <input
                  type="number"
                  step="0.01"
                  value={htUnset ? '' : ht}
                  placeholder={htUnset ? '設定なし' : '1.500'}
                  disabled={htUnset}
                  onChange={(e) => onChangeHt(Math.max(0, parseFloat(e.target.value) || 0), false)}
                  className={`w-full h-9 bg-transparent font-mono text-sm font-extrabold text-right focus:outline-none ${
                    htUnset ? 'text-slate-400 placeholder:text-slate-600 placeholder:font-sans placeholder:text-xs' : 'text-slate-950'
                  }`}
                />
                <button
                  type="button"
                  onClick={() => onChangeHt(htUnset ? (selectedPrism.defaultHt || 1.5) : 0, !htUnset)}
                  className={`px-1.5 py-1 rounded-lg border text-[10px] font-extrabold whitespace-nowrap shrink-0 transition-colors ${
                    htUnset
                      ? 'bg-slate-800 border-slate-900 text-white'
                      : 'bg-white border-amber-300 text-slate-700 hover:bg-amber-50'
                  }`}
                >
                  設定なし
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-amber-100 text-xs">
              <span className="text-[11px] font-bold text-slate-500 shrink-0">
                ターゲット・定数
              </span>
              <TargetBadgeButton
                selectedPrism={selectedPrism}
                onClick={onOpenTargetConfig}
                showFullName={true}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-amber-100 text-xs">
              <div className="flex items-center gap-1 flex-wrap">
                <span className="text-[11px] font-bold text-slate-500 mr-0.5 shrink-0">
                  測距モード
                </span>
                {(
                  [
                    {id: 'STD', label: '精密'},
                    {id: 'FSTD', label: '高速'},
                    {id: 'TRK', label: '追尾'},
                    {id: 'DR', label: 'ノンプリ'},
                  ] as Array<{id: EdmMode; label: string}>
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSetEdmMode(item.id)}
                    className={`min-h-[34px] px-2 rounded-lg border text-[11px] font-extrabold whitespace-nowrap transition-colors ${
                      telemetry.edmMode === item.id
                        ? item.id === 'DR'
                          ? 'bg-red-600 border-red-700 text-white'
                          : 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                        : 'bg-white border-amber-200 text-slate-700 hover:bg-amber-50'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => onHSetZero(0)}
                className="min-h-[36px] px-3 rounded-xl bg-[#FEF9C3] hover:bg-[#FEF08A] border border-[#CA8A04] text-slate-950 text-xs font-extrabold flex items-center gap-1.5 shrink-0"
              >
                <IconResetZeroH className="w-5 h-5 shrink-0" />
                <span>Hセット</span>
              </button>
            </div>
          </div>

          {/* Large H/V/D Readout Box */}
          <div className="rounded-2xl bg-white border-2 border-[#EAB308] overflow-hidden font-mono tabular-nums shadow-xs">
            <div className="bg-[#FEF9C3] border-b border-amber-200 px-3 py-1.5 flex items-center justify-between font-sans text-[11px] font-extrabold text-[#92400E]">
              <span className="flex items-center gap-1.5">
                <IconNumericReadout className="w-4 h-4 shrink-0" />
                <span>リアルタイム測角・測距値</span>
              </span>
              <span>F{telemetry.face}</span>
            </div>
            <div className="p-3 space-y-1.5">
              <div className="flex items-baseline justify-between border-b border-amber-100 pb-1">
                <span className="font-sans text-xs font-bold text-slate-500">水平角 (HA)</span>
                <span className="text-2xl font-extrabold text-slate-950">
                  {formatDMS(normalizeRad(telemetry.haRad))}
                </span>
              </div>
              <div className="flex items-baseline justify-between border-b border-amber-100 pb-1">
                <span className="font-sans text-xs font-bold text-slate-500">鉛直角 (VA)</span>
                <span className="text-2xl font-extrabold text-slate-950">
                  {formatDMS(normalizeRad(telemetry.vaRad))}
                </span>
              </div>
              <div className="flex items-baseline justify-between border-b border-amber-100 pb-1">
                <span className="font-sans text-xs font-bold text-slate-500">
                  {obsMode === 'SD' ? '斜距離 (SD)' : obsMode === 'HD' ? '水平距離 (HD)' : '角度のみ'}
                </span>
                <span className="text-2xl font-extrabold text-[#92400E]">
                  {obsMode === 'SD'
                    ? `${telemetry.sd.toFixed(coordDecimals)} m`
                    : obsMode === 'HD'
                    ? `${previewCoord.hd.toFixed(coordDecimals)} m`
                    : 'HV'}
                </span>
              </div>
              <div className="text-[11px] text-slate-600 font-bold truncate pt-0.5">
                計算: X {previewCoord.x.toFixed(coordDecimals)} · Y {previewCoord.y.toFixed(coordDecimals)} · Z {previewZ.toFixed(coordDecimals)}
              </div>
            </div>
          </div>

          {lastObs?.twoFaceCheck && (
            <div
              className={`px-3 py-2 rounded-2xl text-xs font-mono font-bold border-2 ${
                lastObs.twoFaceCheck.exceeded
                  ? 'bg-red-50 border-red-300 text-red-700'
                  : 'bg-emerald-50 border-emerald-300 text-emerald-700'
              }`}
            >
              正反較差({lastObs.targetName}): H {lastObs.twoFaceCheck.dHzSec}″ / V{' '}
              {lastObs.twoFaceCheck.dVaSec}″ / 距離差 {lastObs.twoFaceCheck.dHdMm}mm (
              {lastObs.twoFaceCheck.exceeded ? `⚠ 許容${twoFaceToleranceSec}″超過` : '✓ 許容内'})
            </div>
          )}

          {/* Per-Station Observation List in 数値詳細 */}
          {(() => {
            const stGroups = buildStationGroups({
              station,
              stationHistory,
              observations,
              points,
            });
            const currentGrp = stGroups.find((g) => g.isCurrent);
            const currentObs = currentGrp ? currentGrp.observations : [];
            const shownObs = numericObsScope === 'current' ? currentObs : observations;
            if (observations.length === 0 && recentPoints.length === 0) return null;
            return (
              <div className="rounded-2xl bg-white border-2 border-amber-200 overflow-hidden shadow-xs">
                <div className="px-3 py-2 bg-[#FEFCE8] border-b border-amber-200 flex flex-wrap items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setNumericObsScope('current')}
                      className={`min-h-[28px] px-2 rounded-lg text-[10.5px] font-extrabold border ${
                        numericObsScope === 'current'
                          ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                          : 'bg-white border-amber-200 text-slate-700'
                      }`}
                    >
                      現在({station.stationName || '器械点'}) {currentObs.length}件
                    </button>
                    <button
                      type="button"
                      onClick={() => setNumericObsScope('all')}
                      className={`min-h-[28px] px-2 rounded-lg text-[10.5px] font-extrabold border ${
                        numericObsScope === 'all'
                          ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                          : 'bg-white border-amber-200 text-slate-700'
                      }`}
                    >
                      全器械点 {observations.length}件
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowStationObsModal(true)}
                    className="min-h-[28px] px-2 rounded-lg bg-sky-50 hover:bg-sky-100 border border-sky-300 text-sky-900 text-[10.5px] font-extrabold flex items-center gap-1"
                  >
                    <Compass className="w-3.5 h-3.5 shrink-0" />
                    <span>器械点別一覧</span>
                  </button>
                </div>

                {shownObs.length > 0 ? (
                  <div className="divide-y divide-amber-100">
                    {shownObs.slice(0, 6).map((o) => {
                      const matchedPt = o.pointId ? points.find((p) => p.id === o.pointId) : undefined;
                      return (
                        <div key={o.id} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                          <div className="min-w-0">
                            <div className="font-mono font-extrabold text-slate-950 flex flex-wrap items-center gap-1.5">
                              <span>{o.targetName}</span>
                              <span className="font-sans text-[10.5px] font-semibold text-slate-500">
                                {o.code}
                              </span>
                              {o.stationName && (
                                <span className="px-1.5 py-0.2 rounded bg-sky-50 border border-sky-200 text-sky-900 text-[9.5px] font-bold">
                                  @{o.stationName}
                                </span>
                              )}
                            </div>
                            <div className="font-mono text-[10.5px] text-slate-500 truncate tabular-nums">
                              HD {o.hd.toFixed(3)}m · X {o.x.toFixed(coordDecimals)} · Y{' '}
                              {o.y.toFixed(coordDecimals)} · Z {o.z.toFixed(3)}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            {matchedPt && (
                              <button
                                type="button"
                                onClick={() => onMoveStationToPoint(matchedPt)}
                                className="min-h-[34px] px-2 rounded-xl bg-[#FEF9C3] hover:bg-[#FEF08A] border border-[#CA8A04] text-[10.5px] font-extrabold text-slate-950 flex items-center gap-1"
                              >
                                <IconMoveStationIllust className="w-4 h-4 shrink-0" />
                                <span>器械移動</span>
                              </button>
                            )}
                            {(matchedPt || onDeleteObservation) && (
                              <button
                                type="button"
                                onClick={() =>
                                  matchedPt ? onDeletePoint(matchedPt.id) : onDeleteObservation?.(o.id)
                                }
                                aria-label={`${o.targetName}を削除`}
                                className="min-w-[34px] min-h-[34px] flex items-center justify-center text-slate-400 hover:text-red-600"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="px-3 py-4 text-center text-xs text-slate-500">
                    {numericObsScope === 'current'
                      ? `${station.stationName || 'この器械点'}での観測データはまだありません`
                      : '観測データはまだありません'}
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      )}

      {/* Special Observation Drawer (測定のみ / オフセット / 2点オフセット / 距離方向個別 / ポール) */}
      {showSpecialDrawer && (
        <div className="absolute bottom-0 left-0 right-0 z-20 bg-[#FEFCE8]/98 border-t-2 border-[#EAB308] px-2.5 py-2 space-y-2 text-xs max-h-[46vh] overflow-y-auto shadow-xl">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <div className="flex flex-wrap gap-1 bg-white p-1 rounded-2xl border border-amber-300 shadow-2xs">
              <button
                type="button"
                onClick={() => setSpecialTab('measure_only')}
                className={`px-2 py-1.5 rounded-xl border font-extrabold whitespace-nowrap text-[11px] flex items-center gap-1 ${
                  specialTab === 'measure_only'
                    ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 shadow-2xs'
                    : 'border-transparent text-slate-700 hover:bg-amber-50'
                }`}
              >
                <IconMeasureCrosshair className="w-4 h-4 shrink-0" />
                <span>測定のみ</span>
              </button>
              <button
                type="button"
                onClick={() => setSpecialTab('offset')}
                className={`px-2 py-1.5 rounded-xl border font-extrabold whitespace-nowrap text-[11px] flex items-center gap-1 ${
                  specialTab === 'offset'
                    ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 shadow-2xs'
                    : 'border-transparent text-slate-700 hover:bg-amber-50'
                }`}
              >
                <IconOffsetTool className="w-4 h-4 shrink-0" />
                <span>オフセット</span>
              </button>
              <button
                type="button"
                onClick={() => setSpecialTab('two_pt_offset')}
                className={`px-2 py-1.5 rounded-xl border font-extrabold whitespace-nowrap text-[11px] flex items-center gap-1 ${
                  specialTab === 'two_pt_offset'
                    ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 shadow-2xs'
                    : 'border-transparent text-slate-700 hover:bg-amber-50'
                }`}
              >
                <IconTwoPtOffset className="w-4 h-4 shrink-0" />
                <span>2点オフセット</span>
              </button>
              <button
                type="button"
                onClick={() => setSpecialTab('split')}
                className={`px-2 py-1.5 rounded-xl border font-extrabold whitespace-nowrap text-[11px] flex items-center gap-1 ${
                  specialTab === 'split'
                    ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 shadow-2xs'
                    : 'border-transparent text-slate-700 hover:bg-amber-50'
                }`}
              >
                <IconSplitObs className="w-4 h-4 shrink-0" />
                <span>距離方向個別</span>
              </button>
              <button
                type="button"
                onClick={() => setSpecialTab('pole')}
                className={`px-2 py-1.5 rounded-xl border font-extrabold whitespace-nowrap text-[11px] flex items-center gap-1 ${
                  specialTab === 'pole'
                    ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 shadow-2xs'
                    : 'border-transparent text-slate-700 hover:bg-amber-50'
                }`}
              >
                <IconPoleHeight className="w-4 h-4 shrink-0" />
                <span>ポール</span>
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                setMeasureOnlyResult(null);
                setOffsetDir('out');
                setOffsetDistStr('0');
                setOffsetOut(0);
                setOffsetRight(0);
                setPoleVertOffset(0);
                setPoleHorizOffset(0);
                setSplitDir(null);
                setSplitDist(null);
                setTwoPtA(null);
                setTwoPtB(null);
              }}
              className="px-2.5 py-1.5 rounded-xl bg-white hover:bg-red-50 border border-amber-300 text-[11px] font-extrabold text-[#92400E]"
            >
              クリア
            </button>
          </div>

          {specialTab === 'measure_only' ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-[#92400E]">
                  記録せずに測定値・座標のみ確認します（点名・観測簿へ未保存）
                </span>
                {telemetry.isMeasuring ? (
                  <button
                    type="button"
                    onClick={() => onCancelMeasure?.()}
                    className="min-h-[38px] px-3 rounded-xl bg-red-600 hover:bg-red-700 active:bg-red-800 border-2 border-red-800 text-white font-extrabold text-xs whitespace-nowrap shrink-0 flex items-center gap-1.5 shadow-2xs"
                  >
                    <X className="w-4 h-4 shrink-0" />
                    <span>測距中止</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleMeasureOnly}
                    className="min-h-[38px] px-3 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] border-2 border-[#CA8A04] text-slate-950 font-extrabold text-xs whitespace-nowrap shrink-0 flex items-center gap-1.5 shadow-2xs"
                  >
                    <IconMeasureCrosshair className="w-4 h-4 shrink-0" />
                    <span>測定する（記録なし）</span>
                  </button>
                )}
              </div>

              {measureOnlyResult ? (
                <div className="rounded-xl bg-white border border-amber-300 p-2.5 space-y-1.5 font-mono tabular-nums">
                  <div className="flex items-center justify-between text-[10.5px] font-sans border-b border-amber-100 pb-1">
                    <span className="font-extrabold text-slate-700">
                      未記録測定結果 · {measureOnlyResult.measuredAt}
                    </span>
                    <span className="font-mono font-bold text-[#92400E]">
                      F{measureOnlyResult.face} ·{' '}
                      {measureOnlyResult.edmMode === 'DR' ? 'ノンプリ' : measureOnlyResult.edmMode}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 text-center">
                    <div className="rounded-lg bg-amber-50/70 border border-amber-200 px-1.5 py-1">
                      <div className="font-sans text-[10px] font-bold text-slate-500">水平距離 HD</div>
                      <div className="text-xs font-extrabold text-[#92400E]">
                        {measureOnlyResult.hd.toFixed(coordDecimals)} m
                      </div>
                    </div>
                    <div className="rounded-lg bg-amber-50/70 border border-amber-200 px-1.5 py-1">
                      <div className="font-sans text-[10px] font-bold text-slate-500">斜距離 SD</div>
                      <div className="text-xs font-extrabold text-slate-950">
                        {measureOnlyResult.sd.toFixed(coordDecimals)} m
                      </div>
                    </div>
                    <div className="rounded-lg bg-amber-50/70 border border-amber-200 px-1.5 py-1">
                      <div className="font-sans text-[10px] font-bold text-slate-500">高低差 VD</div>
                      <div className="text-xs font-extrabold text-slate-950">
                        {measureOnlyResult.vd >= 0 ? '+' : ''}
                        {measureOnlyResult.vd.toFixed(coordDecimals)} m
                      </div>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 text-[11px] bg-slate-50 rounded-lg border border-slate-200 px-2.5 py-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-sans font-bold text-slate-500">HA</span>
                      <span className="font-extrabold text-slate-900">
                        {formatDMS(normalizeRad(measureOnlyResult.haRad))}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-sans font-bold text-slate-500">VA</span>
                      <span className="font-extrabold text-slate-900">
                        {formatDMS(normalizeRad(measureOnlyResult.vaRad))}
                      </span>
                    </div>
                  </div>
                  <div className="text-[11px] font-bold text-slate-800 bg-[#FEFCE8] rounded-lg border border-amber-200 px-2.5 py-1 flex flex-wrap items-center justify-between gap-2">
                    <span>X {measureOnlyResult.x.toFixed(coordDecimals)}</span>
                    <span>Y {measureOnlyResult.y.toFixed(coordDecimals)}</span>
                    <span>Z {measureOnlyResult.z.toFixed(coordDecimals)}</span>
                  </div>
                  {measureOnlyResult.twoFaceCheck && (
                    <div
                      className={`px-2 py-1 rounded text-[10.5px] font-bold border ${
                        measureOnlyResult.twoFaceCheck.exceeded
                          ? 'bg-red-50 border-red-300 text-red-700'
                          : 'bg-emerald-50 border-emerald-300 text-emerald-700'
                      }`}
                    >
                      正反較差: H {measureOnlyResult.twoFaceCheck.dHzSec}″ / V{' '}
                      {measureOnlyResult.twoFaceCheck.dVaSec}″ / {measureOnlyResult.twoFaceCheck.dHdMm}mm
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-xl bg-white border border-amber-200 px-3 py-2.5 text-[11px] text-slate-600 text-center">
                  「測定する（記録なし）」または下の「測定(記録無)」を押すと測距値と座標を表示します
                </div>
              )}
            </div>
          ) : specialTab === 'offset' ? (
            <div className="space-y-2">
              <div className="grid grid-cols-4 gap-1.5">
                {(
                  [
                    {id: 'out', label: '奥'},
                    {id: 'in', label: '手前'},
                    {id: 'left', label: '左'},
                    {id: 'right', label: '右'},
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => applyOffsetSelection(item.id, offsetDistStr)}
                    className={`min-h-[34px] rounded-lg border font-bold text-xs flex items-center justify-center gap-1 ${
                      offsetDir === item.id
                        ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 font-extrabold'
                        : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <span>{item.label}</span>
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <label className="text-[11px] text-slate-600 font-bold shrink-0">
                  オフセット距離 (m)
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.05"
                  value={offsetDistStr}
                  onChange={(e) => applyOffsetSelection(offsetDir, e.target.value)}
                  className="flex-1 h-9 px-2.5 rounded bg-white border border-slate-300 font-mono font-bold text-slate-900 text-right"
                />
              </div>
            </div>
          ) : specialTab === 'two_pt_offset' ? (
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  disabled={telemetry.isMeasuring}
                  onClick={() => handleCaptureTwoPtPoint(1)}
                  className={`min-h-[42px] px-2.5 py-1 rounded-lg border font-bold text-left disabled:opacity-50 ${
                    twoPtA
                      ? 'bg-[#FEF9C3] border-[#CA8A04] text-slate-950'
                      : 'bg-white border-slate-300 text-slate-800 hover:bg-amber-50'
                  }`}
                >
                  <div className="text-[10px] text-[#92400E] font-extrabold">
                    ① 第1点 (P1) を観測
                  </div>
                  <div className="font-mono text-[10.5px] font-bold truncate">
                    {twoPtA
                      ? `X ${twoPtA.x.toFixed(coordDecimals)} · Y ${twoPtA.y.toFixed(coordDecimals)}`
                      : 'クリックで測距取得'}
                  </div>
                </button>
                <button
                  type="button"
                  disabled={telemetry.isMeasuring}
                  onClick={() => handleCaptureTwoPtPoint(2)}
                  className={`min-h-[42px] px-2.5 py-1 rounded-lg border font-bold text-left disabled:opacity-50 ${
                    twoPtB
                      ? 'bg-[#FEF9C3] border-[#CA8A04] text-slate-950'
                      : 'bg-white border-slate-300 text-slate-800 hover:bg-amber-50'
                  }`}
                >
                  <div className="text-[10px] text-[#92400E] font-extrabold">
                    ② 第2点 (P2) を観測
                  </div>
                  <div className="font-mono text-[10.5px] font-bold truncate">
                    {twoPtB
                      ? `X ${twoPtB.x.toFixed(coordDecimals)} · Y ${twoPtB.y.toFixed(coordDecimals)}`
                      : 'クリックで測距取得'}
                  </div>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <div className="flex gap-1 bg-slate-200 p-0.5 rounded-lg border border-slate-300">
                  <button
                    type="button"
                    onClick={() => setTwoPtOriginMode('from_p2')}
                    className={`flex-1 py-1 rounded text-[10.5px] font-bold ${
                      twoPtOriginMode === 'from_p2'
                        ? 'bg-[#FACC15] text-slate-950 font-extrabold'
                        : 'text-slate-600'
                    }`}
                  >
                    P2から延長
                  </button>
                  <button
                    type="button"
                    onClick={() => setTwoPtOriginMode('from_p1')}
                    className={`flex-1 py-1 rounded text-[10.5px] font-bold ${
                      twoPtOriginMode === 'from_p1'
                        ? 'bg-[#FACC15] text-slate-950 font-extrabold'
                        : 'text-slate-600'
                    }`}
                  >
                    P1から距離
                  </button>
                </div>
                <div className="flex gap-1 bg-slate-200 p-0.5 rounded-lg border border-slate-300">
                  <button
                    type="button"
                    onClick={() => setTwoPtHeightMode('3d_line')}
                    className={`flex-1 py-1 rounded text-[10.5px] font-bold ${
                      twoPtHeightMode === '3d_line'
                        ? 'bg-[#FACC15] text-slate-950 font-extrabold'
                        : 'text-slate-600'
                    }`}
                  >
                    3D直線(ポール)
                  </button>
                  <button
                    type="button"
                    onClick={() => setTwoPtHeightMode('p2_z')}
                    className={`flex-1 py-1 rounded text-[10.5px] font-bold ${
                      twoPtHeightMode === 'p2_z'
                        ? 'bg-[#FACC15] text-slate-950 font-extrabold'
                        : 'text-slate-600'
                    }`}
                  >
                    P2標高維持
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <div>
                  <label className="block text-[10px] text-slate-600 font-bold mb-0.5">
                    P1→P2方向距離 (m)
                  </label>
                  <input
                    type="number"
                    step="0.05"
                    value={twoPtDistStr}
                    onChange={(e) => setTwoPtDistStr(e.target.value)}
                    className="w-full h-8 px-2 rounded bg-white border border-slate-300 font-mono font-bold text-slate-900 text-right"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-600 font-bold mb-0.5">
                    横オフセット (+右/-左 m)
                  </label>
                  <input
                    type="number"
                    step="0.05"
                    value={twoPtSideStr}
                    onChange={(e) => setTwoPtSideStr(e.target.value)}
                    className="w-full h-8 px-2 rounded bg-white border border-slate-300 font-mono font-bold text-slate-900 text-right"
                  />
                </div>
              </div>

              <div className="rounded-lg bg-white border border-amber-300 px-2.5 py-1.5 flex items-center justify-between gap-2">
                <div className="min-w-0 font-mono text-[10.5px] text-slate-700 space-y-0.5">
                  <div>
                    P1-P2距離:{' '}
                    <strong className="text-slate-950">
                      {twoPtA && twoPtB
                        ? `${twoPtSpanSd.toFixed(coordDecimals)}m (水平 ${twoPtSpanHd.toFixed(coordDecimals)}m)`
                        : '---'}
                    </strong>
                  </div>
                  <div className="truncate text-[#92400E] font-bold">
                    {twoPtResult
                      ? `算出: X ${twoPtResult.x.toFixed(coordDecimals)} · Y ${twoPtResult.y.toFixed(coordDecimals)} · Z ${twoPtResult.z.toFixed(coordDecimals)}`
                      : twoPtA && twoPtB
                      ? '2点間が近すぎます (5mm以上)'
                      : 'P1とP2を観測すると算出されます'}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={!twoPtResult || telemetry.isMeasuring}
                  onClick={handleTwoPtRecordDirect}
                  className="min-h-[34px] px-2.5 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] disabled:opacity-40 border border-[#CA8A04] text-slate-950 font-extrabold text-[11px] shrink-0 whitespace-nowrap"
                >
                  算出点で記録
                </button>
              </div>
            </div>
          ) : specialTab === 'pole' ? (
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] text-slate-600 font-bold mb-0.5">
                  縦方向 上(+) / 下(-) m
                </label>
                <input
                  type="number"
                  step="0.05"
                  value={poleVertOffset}
                  onChange={(e) => setPoleVertOffset(parseFloat(e.target.value) || 0)}
                  className="w-full h-9 px-2 rounded bg-white border border-slate-300 font-mono font-bold text-slate-900 text-right"
                />
              </div>
              <div>
                <label className="block text-[10px] text-slate-600 font-bold mb-0.5">
                  横方向 右(+) / 左(-) m
                </label>
                <input
                  type="number"
                  step="0.05"
                  value={poleHorizOffset}
                  onChange={(e) => setPoleHorizOffset(parseFloat(e.target.value) || 0)}
                  className="w-full h-9 px-2 rounded bg-white border border-slate-300 font-mono font-bold text-slate-900 text-right"
                />
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handleCaptureSplitDirection}
                  className={`min-h-[42px] px-2 rounded-lg border font-bold text-left ${
                    splitDir
                      ? 'bg-[#FEF9C3] border-[#CA8A04] text-[#92400E]'
                      : 'bg-white border-slate-300 text-slate-800 hover:bg-slate-100'
                  }`}
                >
                  <div className="text-[10px] text-slate-500">① 方向取得</div>
                  <div className="font-mono text-[11px] font-extrabold truncate">
                    {splitDir ? `H ${formatDMS(normalizeRad(splitDir.haRad))}` : '角度を保持'}
                  </div>
                </button>
                {telemetry.isMeasuring ? (
                  <button
                    type="button"
                    onClick={() => onCancelMeasure?.()}
                    className="min-h-[42px] px-2 rounded-lg border-2 border-red-800 bg-red-600 hover:bg-red-700 text-white font-bold text-left"
                  >
                    <div className="text-[10px] text-red-100">② 距離取得</div>
                    <div className="font-mono text-[11px] font-extrabold truncate">
                      測距を中止する
                    </div>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleCaptureSplitDistance}
                    className={`min-h-[42px] px-2 rounded-lg border font-bold text-left ${
                      splitDist
                        ? 'bg-emerald-50 border-emerald-500 text-emerald-800'
                        : 'bg-white border-slate-300 text-slate-800 hover:bg-slate-100'
                    }`}
                  >
                    <div className="text-[10px] text-slate-500">② 距離取得</div>
                    <div className="font-mono text-[11px] font-extrabold truncate">
                      {splitDist ? `SD ${splitDist.sd.toFixed(coordDecimals)} m` : '測距して保持'}
                    </div>
                  </button>
                )}
              </div>
              <div className="text-[10.5px] text-slate-600 flex items-center justify-between font-mono">
                <span>
                  合成予定: X {previewCoord.x.toFixed(coordDecimals)} · Y {previewCoord.y.toFixed(coordDecimals)}
                </span>
                <span className="font-sans font-bold text-[#92400E]">
                  保持後「観測」で記録
                </span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Most Recent Observation Indicator & Floating Toast inside body wrapper */}
      {latestUndo && !showSpecialDrawer && !(lastNotice && !obsResultModal) && (
        <div className="pointer-events-none absolute bottom-1.5 left-2 z-10 max-w-[calc(100%-96px)] bg-[#FEFCE8]/95 border border-amber-300 rounded-lg px-2 py-0.5 flex items-center gap-1.5 text-xs shadow-sm">
          <span className="text-[10px] font-bold text-[#92400E] shrink-0">直前:</span>
          <span className="font-mono font-extrabold text-slate-950 truncate">
            {latestUndo.pointName}
          </span>
          <span className="text-[10px] font-semibold text-slate-500 truncate">
            ({latestUndo.code} · {latestUndo.timestamp})
          </span>
        </div>
      )}

      {lastNotice && !obsResultModal && (
        <div
          className={`pointer-events-none absolute z-30 rounded-xl border-2 px-3 py-1.5 flex items-center gap-1.5 text-xs font-extrabold shadow-md ${
            viewMode === 'plot'
              ? 'bottom-1.5 left-2 right-24'
              : 'top-2 left-3 right-3'
          } ${
            lastNotice.startsWith('測距エラー')
              ? 'bg-red-50/95 border-red-300 text-red-900'
              : 'bg-emerald-50/95 border-emerald-300 text-emerald-900'
          }`}
        >
          {lastNotice.startsWith('測距エラー') ? (
            <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          )}
          <span className="truncate">{lastNotice}</span>
        </div>
      )}
      </div>

      {/* Bottom 3-Button Action Bar: 連続 | 観測 | 特殊観測 (Pattern A) */}
      <div className="bg-white border-t-2 border-[#EAB308] px-2 py-2 shrink-0 space-y-1">
        {shutterConfig.enabled && viewMode === 'numeric' && (
          <div className="text-[10px] text-center text-slate-500 truncate px-1">
            BTリモコン:{' '}
            {normalizeShutterConfig(shutterConfig)
              .bindings.filter((b) => b.action !== 'none')
              .slice(0, 4)
              .map((b) => `${b.name.split(' ')[0]}:${getActionShortLabel(b.action)}`)
              .join(' / ')}
          </div>
        )}
        <div className="grid grid-cols-3 gap-2 md:gap-3 md:max-w-5xl md:mx-auto">
          <button
            type="button"
            onClick={() => setIsContinuous((v) => !v)}
            className={`min-h-[54px] px-2 rounded-2xl font-extrabold text-xs sm:text-sm flex items-center justify-center gap-1.5 border-2 transition-colors ${
              isContinuous
                ? 'bg-red-600 border-red-700 text-white shadow-sm'
                : 'bg-[#FEFCE8] hover:bg-[#FEF9C3] border-amber-300 text-slate-900 shadow-2xs'
            }`}
          >
            {isContinuous ? (
              <IconStopContinuous className="w-6 h-6 shrink-0" />
            ) : (
              <IconPlayContinuous className="w-6 h-6 shrink-0" />
            )}
            <span>{isContinuous ? '連続停止' : '連続開始'}</span>
          </button>

          {telemetry.isMeasuring ? (
            <button
              type="button"
              onClick={() => onCancelMeasure?.()}
              className="min-h-[54px] px-2 rounded-2xl bg-red-600 hover:bg-red-700 active:bg-red-800 border-2 border-red-800 text-white font-extrabold text-[15px] flex items-center justify-center gap-1.5 shadow-md"
            >
              <X className="w-6 h-6 shrink-0" />
              <span>中 止</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleMeasureClick}
              className="min-h-[54px] px-2 rounded-2xl bg-[#FACC15] hover:bg-[#EAB308] active:bg-[#CA8A04] border-2 border-[#CA8A04] text-slate-950 font-extrabold text-[15px] flex items-center justify-center gap-1.5 shadow-md"
            >
              <IconMeasureCrosshair className="w-7 h-7 shrink-0" />
              <span>
                {showSpecialDrawer && specialTab === 'measure_only'
                  ? '測定(記録無)'
                  : specialTab === 'two_pt_offset' && (showSpecialDrawer || twoPtA || twoPtB)
                  ? '2点記録'
                  : '観 測'}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowSpecialDrawer((v) => !v)}
            className={`min-h-[54px] px-2 rounded-2xl font-extrabold text-xs sm:text-sm flex items-center justify-center gap-1.5 border-2 transition-colors ${
              hasAnySpecialActive || showSpecialDrawer
                ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 shadow-sm'
                : 'bg-[#FEFCE8] hover:bg-[#FEF9C3] border-amber-300 text-slate-900 shadow-2xs'
            }`}
          >
            <IconSpecialObs className="w-6 h-6 shrink-0" />
            <span>
              {showSpecialDrawer ? '戻る' : hasAnySpecialActive ? '特殊(有)' : '特殊観測'}
            </span>
          </button>
        </div>
      </div>

      {/* Modal: [⋮] -> 条件 (基本操作-80, 94〜95) */}
      {showConditionModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowConditionModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-sm md:max-w-lg rounded-t-2xl sm:rounded-xl bg-white text-slate-900 border border-slate-200 shadow-2xl overflow-hidden pb-safe max-h-[88vh] flex flex-col"
          >
            {/* Header matching Field-Pocket 条件 screen: [← 条件 OK] */}
            <div className="bg-[#FEF9C3] text-slate-950 border-b-2 border-[#CA8A04] px-2 py-2 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setShowConditionModal(false)}
                  aria-label="戻る"
                  className="min-w-[36px] min-h-[36px] rounded-lg hover:bg-amber-200/70 flex items-center justify-center"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
                <span className="text-sm font-extrabold">条件</span>
              </div>
              <button
                type="button"
                onClick={() => setShowConditionModal(false)}
                className="min-h-[34px] px-3.5 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 text-xs font-extrabold"
              >
                OK
              </button>
            </div>

            <div className="p-3.5 space-y-3.5 text-xs overflow-y-auto">
              {/* 1. 平面描画設定 */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2">
                <div className="text-[11px] font-extrabold text-[#92400E] border-b border-slate-200 pb-1">
                  平面描画設定
                </div>
                <label className="flex items-center justify-between font-bold text-slate-800 cursor-pointer">
                  <span>背景地図を表示する</span>
                  <input
                    type="checkbox"
                    checked={backgroundMap !== 'grid'}
                    onChange={(e) =>
                      onChangeBackgroundMap?.(e.target.checked ? 'gsi_pale' : 'grid')
                    }
                    className="w-4 h-4 accent-[#CA8A04]"
                  />
                </label>
                {backgroundMap !== 'grid' && onChangeBackgroundMap && (
                  <select
                    aria-label="背景地図種別"
                    value={backgroundMap}
                    onChange={(e) => onChangeBackgroundMap(e.target.value as BackgroundMapType)}
                    className="w-full h-9 px-2.5 rounded-lg bg-white border border-slate-300 font-bold text-slate-800"
                  >
                    <option value="gsi_pale">地理院 淡色地図</option>
                    <option value="gsi_std">地理院 標準地図</option>
                    <option value="gsi_photo">地理院 航空写真</option>
                    <option value="gsi_blank">地理院 白地図</option>
                    <option value="osm">OpenStreetMap</option>
                  </select>
                )}
                <label className="flex items-center justify-between font-bold text-slate-800 cursor-pointer pt-1">
                  <span>プロット点名を表示する</span>
                  <input
                    type="checkbox"
                    checked={showPointLabels}
                    onChange={(e) => setShowPointLabels(e.target.checked)}
                    className="w-4 h-4 accent-[#CA8A04]"
                  />
                </label>

                {backgroundMap !== 'grid' && (
                  <div className="pt-2 border-t border-slate-200 space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-bold text-slate-700">オフライン用地図キャッシュ</span>
                      {offlineStats && (
                        <span className="font-mono text-slate-500">
                          {offlineStats.count}枚 ({formatBytesCompact(offlineStats.totalBytes)})
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={offlineSaving || (typeof navigator !== 'undefined' && !navigator.onLine)}
                      onClick={async () => {
                        setOfflineSaving(true);
                        setOfflineStatusText('周辺500mをダウンロード中...');
                        const geo = planeRectToLatLon(station.stationX, station.stationY, zone);
                        const maxZ = MAX_TILE_ZOOM_BY_TYPE[backgroundMap] ?? 18;
                        const minZ = Math.max(10, maxZ - 4);
                        const res = await prefetchTileArea({
                          mapType: backgroundMap,
                          centerLat: geo.lat,
                          centerLon: geo.lon,
                          radiusMeters: 500,
                          minZoom: minZ,
                          maxZoom: maxZ,
                        });
                        setOfflineSaving(false);
                        const stats = await getOfflineTileCacheStats();
                        setOfflineStats(stats);
                        setOfflineStatusText(
                          `保存完了: 新規 ${res.downloaded}枚 / 既存 ${res.skipped}枚`
                        );
                      }}
                      className="w-full min-h-[36px] px-2.5 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] disabled:opacity-45 border border-[#CA8A04] text-slate-950 font-extrabold flex items-center justify-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>
                        {offlineSaving ? '保存中...' : '現場周辺(500m)をオフライン保存'}
                      </span>
                    </button>
                    {offlineStatusText && (
                      <div className="text-[10.5px] font-bold text-emerald-700">
                        {offlineStatusText}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* 2. 観測設定 */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2.5">
                <div className="text-[11px] font-extrabold text-[#92400E] border-b border-slate-200 pb-1">
                  観測設定
                </div>

                <div>
                  <div className="text-slate-600 font-bold mb-1.5">観測回数</div>
                  <div className="grid grid-cols-2 gap-2">
                    <label
                      className={`min-h-[38px] px-2.5 rounded-lg font-bold border flex items-center gap-2 cursor-pointer ${
                        !twoFace
                          ? 'bg-amber-50 border-[#CA8A04] text-[#92400E]'
                          : 'bg-white border-slate-300 text-slate-700'
                      }`}
                    >
                      <input
                        type="radio"
                        name="obsCountMode"
                        checked={!twoFace}
                        onChange={() => {
                          setTwoFace(false);
                          if (obsResultDisplay === 'on_exceed') {
                            setObsResultDisplay('show');
                          }
                        }}
                        className="w-4 h-4 accent-[#CA8A04]"
                      />
                      <span>1回 (単回)</span>
                    </label>
                    <label
                      className={`min-h-[38px] px-2.5 rounded-lg font-bold border flex items-center gap-2 cursor-pointer ${
                        twoFace
                          ? 'bg-amber-50 border-[#CA8A04] text-[#92400E]'
                          : 'bg-white border-slate-300 text-slate-700'
                      }`}
                    >
                      <input
                        type="radio"
                        name="obsCountMode"
                        checked={twoFace}
                        onChange={() => {
                          setTwoFace(true);
                          if (obsResultDisplay === 'auto1s') {
                            setObsResultDisplay('on_exceed');
                            onChangeObsResultAutoClose1s(false);
                          }
                        }}
                        className="w-4 h-4 accent-[#CA8A04]"
                      />
                      <span>2回 (対回)</span>
                    </label>
                  </div>
                </div>

                {twoFace && (
                  <div className="rounded-lg bg-white border border-slate-200 px-2.5 py-2 flex items-center justify-between text-[11px]">
                    <span className="font-bold text-slate-600">許容範囲 (正反較差)</span>
                    <span className="font-mono font-bold text-[#92400E]">
                      角度 {twoFaceToleranceSec}″ / 距離 10mm
                    </span>
                  </div>
                )}

                <div>
                  <div className="text-slate-600 font-bold mb-1">測距対象 (HV/HD/SD)</div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(['SD', 'HD', 'HV'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setObsMode(m)}
                        className={`min-h-[34px] rounded-lg font-bold border ${
                          obsMode === m
                            ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 font-extrabold'
                            : 'bg-white border-slate-300 text-slate-700'
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <label className="text-slate-700 font-bold">連続観測間隔 (秒)</label>
                  <input
                    type="number"
                    min={1.2}
                    step={0.5}
                    value={(continuousIntervalMs / 1000).toFixed(1)}
                    onChange={(e) =>
                      setContinuousIntervalMs(
                        Math.max(1200, Math.round((parseFloat(e.target.value) || 2.5) * 1000))
                      )
                    }
                    className="w-24 h-9 px-2.5 rounded-lg bg-white border border-slate-300 font-mono text-slate-900 text-right font-bold"
                  />
                </div>

                <label className="flex items-center justify-between font-bold text-slate-800 cursor-pointer pt-0.5">
                  <span>点名デクリメント (降順採番)</span>
                  <input
                    type="checkbox"
                    checked={decrementName}
                    onChange={(e) => setDecrementName(e.target.checked)}
                    className="w-4 h-4 accent-[#CA8A04]"
                  />
                </label>
              </div>

              {/* 3. 結果表示設定 */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2">
                <div className="text-[11px] font-extrabold text-[#92400E] border-b border-slate-200 pb-1">
                  結果表示設定
                </div>
                <div className="space-y-1.5">
                  <label className="flex items-center gap-2 font-bold text-slate-800 cursor-pointer py-0.5">
                    <input
                      type="radio"
                      name="obsResultDisplayMode"
                      checked={obsResultDisplay === 'none'}
                      onChange={() => {
                        setObsResultDisplay('none');
                        onChangeObsResultAutoClose1s(false);
                      }}
                      className="w-4 h-4 accent-[#CA8A04]"
                    />
                    <span>表示しない</span>
                  </label>
                  <label className="flex items-center gap-2 font-bold text-slate-800 cursor-pointer py-0.5">
                    <input
                      type="radio"
                      name="obsResultDisplayMode"
                      checked={obsResultDisplay === 'show'}
                      onChange={() => {
                        setObsResultDisplay('show');
                        onChangeObsResultAutoClose1s(false);
                      }}
                      className="w-4 h-4 accent-[#CA8A04]"
                    />
                    <span>表示する</span>
                  </label>
                  {!twoFace ? (
                    <label className="flex items-center gap-2 font-bold text-slate-800 cursor-pointer py-0.5">
                      <input
                        type="radio"
                        name="obsResultDisplayMode"
                        checked={obsResultDisplay === 'auto1s'}
                        onChange={() => {
                          setObsResultDisplay('auto1s');
                          onChangeObsResultAutoClose1s(true);
                        }}
                        className="w-4 h-4 accent-[#CA8A04]"
                      />
                      <span>1秒自動消去</span>
                    </label>
                  ) : (
                    <label className="flex items-center gap-2 font-bold text-slate-800 cursor-pointer py-0.5">
                      <input
                        type="radio"
                        name="obsResultDisplayMode"
                        checked={obsResultDisplay === 'on_exceed'}
                        onChange={() => {
                          setObsResultDisplay('on_exceed');
                          onChangeObsResultAutoClose1s(false);
                        }}
                        className="w-4 h-4 accent-[#CA8A04]"
                      />
                      <span>許容範囲を超えた時に表示する</span>
                    </label>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: 観測結果確認 (HA / VA / SD / HD only, optional 1s auto-dismiss) */}
      {obsResultModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4"
          onClick={() => {
            if (obsResultModal.mode === 'auto1s') {
              clearAutoCloseTimer();
              setObsResultModal(null);
            }
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xs md:max-w-lg rounded-2xl bg-white text-slate-900 border-2 border-[#EAB308] shadow-2xl overflow-hidden"
          >
            <div className="bg-[#FEF9C3] border-b-2 border-[#CA8A04] px-4 py-2.5 flex items-center justify-between">
              <span className="font-extrabold text-sm text-slate-950 flex items-center gap-1.5">
                <IconObserveTile className="w-5 h-5 shrink-0" />
                <span>観測結果確認</span>
              </span>
              <span className="font-mono font-extrabold text-sm text-[#92400E]">
                {obsResultModal.pointName}
              </span>
            </div>
            <div className="p-4 space-y-2.5 text-xs">
              <div className="rounded-lg bg-slate-50 border border-slate-200 divide-y divide-slate-200 font-mono tabular-nums">
                <div className="px-3 py-2 flex items-center justify-between">
                  <span className="font-sans font-bold text-slate-600">水平角 (HA)</span>
                  <span className="text-base font-extrabold text-slate-900">
                    {formatDMS(normalizeRad(obsResultModal.haRad))}
                  </span>
                </div>
                <div className="px-3 py-2 flex items-center justify-between">
                  <span className="font-sans font-bold text-slate-600">鉛直角 (VA)</span>
                  <span className="text-base font-extrabold text-slate-900">
                    {formatDMS(normalizeRad(obsResultModal.vaRad))}
                  </span>
                </div>
                <div className="px-3 py-2 flex items-center justify-between">
                  <span className="font-sans font-bold text-slate-600">斜距離 (SD)</span>
                  <span className="text-base font-extrabold text-[#B45309]">
                    {obsResultModal.sd.toFixed(coordDecimals)} m
                  </span>
                </div>
                <div className="px-3 py-2 flex items-center justify-between">
                  <span className="font-sans font-bold text-slate-600">水平距離 (HD)</span>
                  <span className="text-base font-extrabold text-[#92400E]">
                    {obsResultModal.hd.toFixed(coordDecimals)} m
                  </span>
                </div>
              </div>

              {obsResultModal.twoFaceCheck && (
                <div
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-mono font-bold border ${
                    obsResultModal.twoFaceCheck.exceeded
                      ? 'bg-red-50 border-red-300 text-red-700'
                      : 'bg-emerald-50 border-emerald-300 text-emerald-700'
                  }`}
                >
                  正反較差: H {obsResultModal.twoFaceCheck.dHzSec}″ / V{' '}
                  {obsResultModal.twoFaceCheck.dVaSec}″ / {obsResultModal.twoFaceCheck.dHdMm}mm
                </div>
              )}

              {obsResultModal.mode === 'confirm' && (
                <div className="grid grid-cols-2 gap-2 pt-1 font-sans">
                  <button
                    type="button"
                    onClick={handleRemeasure}
                    disabled={telemetry.isMeasuring}
                    className="min-h-[42px] rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 font-bold"
                  >
                    再観測
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmObsResult}
                    className="min-h-[42px] rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold"
                  >
                    OK (記録)
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal: 点名直接編集 (基本操作-92) */}
      {showNameModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4"
          onClick={() => setShowNameModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xs md:max-w-lg rounded-2xl bg-white text-slate-900 border-2 border-[#EAB308] shadow-2xl overflow-hidden"
          >
            <div className="bg-[#FEF9C3] border-b-2 border-[#CA8A04] px-4 py-2.5 flex items-center justify-between">
              <span className="font-extrabold text-sm text-slate-950 flex items-center gap-1.5">
                <IconCadPoint className="w-5 h-5 shrink-0" />
                <span>点名設定</span>
              </span>
              <button
                type="button"
                onClick={() => setShowNameModal(false)}
                className="min-w-[34px] min-h-[34px] flex items-center justify-center text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (nameDraft.trim()) {
                  const trimmed = nameDraft.trim();
                  prefixDraftMapRef.current[splitPointName(trimmed).prefix] = trimmed;
                  onChangeNextPointName(trimmed);
                }
                setShowNameModal(false);
              }}
              className="p-4 space-y-3 text-xs"
            >
              <div>
                <label className="block text-slate-600 font-bold mb-1">
                  観測点名 (例: G530, NO.1)
                </label>
                <input
                  type="text"
                  autoFocus
                  onFocus={(e) => e.currentTarget.select()}
                  value={nameDraft}
                  onChange={(e) => setNameDraft(e.target.value)}
                  className={`w-full h-11 px-3 rounded-lg border font-mono text-base font-extrabold ${
                    isDuplicatePointName(nameDraft, namingPoints, obsListForDupCheck)
                      ? 'bg-red-50 border-red-400 text-red-700'
                      : 'bg-slate-50 border-slate-300 text-slate-900'
                  }`}
                />
                {isDuplicatePointName(nameDraft, namingPoints, obsListForDupCheck) && (() => {
                  const suggested = resolveUniquePointName(
                    nameDraft,
                    namingPoints,
                    1,
                    obsListForDupCheck
                  ).name;
                  return (
                    <div className="mt-1.5 flex items-center justify-between gap-2 rounded-lg bg-red-50 border border-red-200 px-2 py-1 text-[11px] font-bold text-red-700">
                      <span>※ 同名の点が登録済です</span>
                      <button
                        type="button"
                        onClick={() => setNameDraft(suggested)}
                        className="px-2 py-0.5 rounded bg-white border border-red-300 text-red-700 font-extrabold shrink-0"
                      >
                        {suggested} にする
                      </button>
                    </div>
                  );
                })()}
              </div>
              {/* Quick Numeric Digit Buttons for Point Numbering */}
              <div className="grid grid-cols-6 gap-1 font-mono">
                {(['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setNameDraft((prev) => `${prev}${d}`)}
                    className="h-9 rounded-lg bg-slate-100 hover:bg-amber-100 active:bg-[#FACC15] border border-slate-300 text-slate-900 font-extrabold text-sm"
                  >
                    {d}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setNameDraft((prev) => prev.slice(0, -1))}
                  className="h-9 rounded-lg bg-slate-200 hover:bg-slate-300 border border-slate-300 text-slate-800 font-sans font-bold text-xs"
                >
                  ⌫
                </button>
                <button
                  type="button"
                  onClick={() => setNameDraft('')}
                  className="h-9 rounded-lg bg-red-50 hover:bg-red-100 border border-red-200 text-red-700 font-sans font-bold text-xs"
                >
                  C
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setShowNameModal(false)}
                  className="min-h-[42px] rounded-lg bg-slate-100 border border-slate-300 text-slate-700 font-bold"
                >
                  キャンセル
                </button>
                <button
                  type="submit"
                  className="min-h-[42px] rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold"
                >
                  OK
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: 点コード ⇔ 接頭語リンク設定 */}
      {showCodeLinkModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowCodeLinkModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-sm md:max-w-lg rounded-t-2xl sm:rounded-2xl bg-white text-slate-900 border-2 border-[#EAB308] shadow-2xl overflow-hidden pb-safe max-h-[85vh] flex flex-col"
          >
            <div className="bg-[#FEF9C3] border-b-2 border-[#CA8A04] px-4 py-2.5 flex items-center justify-between shrink-0">
              <span className="font-extrabold text-sm text-slate-950 flex items-center gap-1.5">
                <Link2 className="w-4 h-4 text-[#92400E]" />
                <span>点コード ⇔ 接頭語リンク</span>
              </span>
              <button
                type="button"
                onClick={() => setShowCodeLinkModal(false)}
                aria-label="閉じる"
                className="min-w-[34px] min-h-[34px] flex items-center justify-center text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3.5 space-y-3 text-xs overflow-y-auto">
              {/* Master ON / OFF toggle */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 space-y-2">
                <div className="font-bold text-slate-700">点コード選択時に接頭語を自動変更</div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      onChangeLinkCodePrefixEnabled?.(true);
                      const linked = codePrefixLinks[code];
                      if (linked !== undefined) {
                        const nextName = computeNextNameForPrefix(linked);
                        prefixDraftMapRef.current[linked] = nextName;
                        onChangeNextPointName(nextName);
                      }
                    }}
                    className={`min-h-[38px] rounded-lg border text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors ${
                      linkCodePrefixEnabled
                        ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                        : 'bg-white border-slate-300 text-slate-600'
                    }`}
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    <span>リンクする</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onChangeLinkCodePrefixEnabled?.(false)}
                    className={`min-h-[38px] rounded-lg border text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors ${
                      !linkCodePrefixEnabled
                        ? 'bg-slate-800 border-slate-900 text-white'
                        : 'bg-white border-slate-300 text-slate-600'
                    }`}
                  >
                    <Unlink2 className="w-3.5 h-3.5" />
                    <span>リンクしない</span>
                  </button>
                </div>

                <div className="pt-1 border-t border-slate-200 space-y-1.5">
                  <label className="flex items-center justify-between gap-2 font-bold text-slate-800 cursor-pointer">
                    <span>接頭語ごとに連番を管理 (既存最大+1)</span>
                    <input
                      type="checkbox"
                      checked={perPrefixNumbering}
                      onChange={(e) => onChangePerPrefixNumbering?.(e.target.checked)}
                      className="w-4 h-4 accent-[#CA8A04]"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2 font-bold text-slate-800 cursor-pointer">
                    <span>重複点名を自動で空き番号へ回避</span>
                    <input
                      type="checkbox"
                      checked={avoidDuplicatePointName}
                      onChange={(e) => onChangeAvoidDuplicatePointName?.(e.target.checked)}
                      className="w-4 h-4 accent-[#CA8A04]"
                    />
                  </label>
                </div>
              </div>

              {/* Current code quick action */}
              <div className="rounded-xl border border-amber-300 bg-[#FEFCE8] p-2.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-[#92400E]">
                    現在の点コード: <span className="text-slate-950 font-extrabold">「{code}」</span>
                  </span>
                  <span className="font-mono text-[11px] font-bold text-slate-600">
                    今の接頭語: {currentPrefix === '' ? '(無)' : currentPrefix}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <select
                    aria-label={`${code}のリンク先接頭語`}
                    value={linkedPrefixForCode !== undefined ? linkedPrefixForCode : '__UNLINKED__'}
                    onChange={(e) => handleUpdateCodeLink(code, e.target.value)}
                    className="flex-1 h-9 px-2 rounded-lg border border-amber-300 bg-white font-mono font-extrabold text-slate-900"
                  >
                    <option value="__UNLINKED__">リンクしない</option>
                    {(linkedPrefixForCode !== undefined && !prefixChoices.includes(linkedPrefixForCode)
                      ? [linkedPrefixForCode, ...prefixChoices]
                      : prefixChoices
                    ).map((p) => (
                      <option key={p || '__none__'} value={p}>
                        {p === '' ? '(無)' : p}
                      </option>
                    ))}
                  </select>
                  {linkedPrefixForCode !== currentPrefix ? (
                    <button
                      type="button"
                      onClick={() => handleUpdateCodeLink(code, currentPrefix)}
                      className="h-9 px-2.5 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold whitespace-nowrap"
                    >
                      「{currentPrefix === '' ? '(無)' : currentPrefix}」をリンク
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleUpdateCodeLink(code, '__UNLINKED__')}
                      className="h-9 px-2.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 font-bold whitespace-nowrap"
                    >
                      リンク解除
                    </button>
                  )}
                </div>
              </div>

              {/* Per-code mapping list */}
              <div className="space-y-1">
                <div className="font-bold text-slate-700">点コード別のリンク先接頭語</div>
                <div className="rounded-xl border border-slate-200 divide-y divide-slate-200 max-h-[34vh] overflow-y-auto bg-white">
                  {Array.from(new Set(codeChoices)).map((fc) => {
                    const linkedVal = codePrefixLinks[fc];
                    const hasLinked = linkedVal !== undefined;
                    const opts =
                      hasLinked && !prefixChoices.includes(linkedVal)
                        ? [linkedVal, ...prefixChoices]
                        : prefixChoices;
                    return (
                      <div
                        key={fc}
                        className={`flex items-center justify-between gap-2 px-2.5 py-1.5 ${
                          fc === code ? 'bg-amber-50/70' : ''
                        }`}
                      >
                        <span className="font-bold text-slate-800 truncate">{fc}</span>
                        <select
                          aria-label={`${fc}の接頭語リンク`}
                          value={hasLinked ? linkedVal : '__UNLINKED__'}
                          onChange={(e) => handleUpdateCodeLink(fc, e.target.value)}
                          className={`h-8 px-2 rounded-md border text-[11px] font-mono font-extrabold shrink-0 ${
                            hasLinked
                              ? 'bg-[#FEF9C3] border-[#CA8A04] text-[#92400E]'
                              : 'bg-slate-50 border-slate-300 text-slate-500'
                          }`}
                        >
                          <option value="__UNLINKED__">リンクしない</option>
                          {opts.map((p) => (
                            <option key={p || '__none__'} value={p}>
                              {p === '' ? '(無)' : p}
                            </option>
                          ))}
                        </select>
                      </div>
                    );
                  })}
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowCodeLinkModal(false)}
                className="w-full min-h-[42px] rounded-xl bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold"
              >
                OK
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: 器械点別 観測データ一覧 */}
      {showStationObsModal && (() => {
        const stGroups = buildStationGroups({
          station,
          stationHistory,
          observations,
          points,
        });
        const validModalKey =
          modalStationKey !== 'all' && stGroups.some((g) => g.key === modalStationKey)
            ? modalStationKey
            : 'all';
        const visibleGroups =
          validModalKey === 'all'
            ? stGroups.filter((g) => g.observations.length > 0 || g.isCurrent)
            : stGroups.filter((g) => g.key === validModalKey);
        return (
          <div className="fixed inset-0 z-50 bg-white text-slate-900 flex flex-col w-full h-[100dvh] overflow-hidden pt-safe pb-safe">
            <div className="bg-gradient-to-r from-[#FEF9C3] via-[#FFFDF2] to-white border-b-2 border-[#EAB308] px-4 py-2.5 flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2 font-extrabold text-sm text-slate-950">
                  <Compass className="w-4 h-4 text-[#CA8A04]" />
                  <span>器械点別 観測データ ({observations.length}件)</span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowStationObsModal(false)}
                  aria-label="閉じる"
                  className="min-w-[34px] min-h-[34px] rounded-lg flex items-center justify-center text-slate-700 hover:bg-amber-100"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="px-3 py-2 bg-[#F6F5F0] border-b border-amber-200 flex items-center gap-1.5 overflow-x-auto shrink-0">
                <button
                  type="button"
                  onClick={() => setModalStationKey('all')}
                  className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-bold whitespace-nowrap border shrink-0 ${
                    validModalKey === 'all'
                      ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 font-extrabold'
                      : 'bg-white border-slate-300 text-slate-700'
                  }`}
                >
                  全器械点 ({observations.length})
                </button>
                {stGroups.map((g) => (
                  <button
                    key={g.key}
                    type="button"
                    onClick={() => setModalStationKey(g.key)}
                    className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-bold whitespace-nowrap border flex items-center gap-1 shrink-0 ${
                      validModalKey === g.key
                        ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 font-extrabold'
                        : 'bg-white border-slate-300 text-slate-700'
                    }`}
                  >
                    {g.isCurrent && (
                      <span className="px-1 rounded bg-emerald-600 text-white text-[9px] font-extrabold">
                        現
                      </span>
                    )}
                    <span className="font-mono">{formatStationChipLabel(g)}</span>
                    <span className="text-[10px] opacity-80">({g.observations.length})</span>
                  </button>
                ))}
              </div>

              <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs">
                {observations.length === 0 && stGroups.length === 0 ? (
                  <div className="py-10 text-center text-slate-500">
                    まだ観測データがありません
                  </div>
                ) : (
                  visibleGroups.map((grp) => (
                    <div
                      key={grp.key}
                      className="rounded-xl border border-slate-300 bg-white overflow-hidden shadow-xs"
                    >
                      <div className="px-3 py-2 bg-[#FEFCE8] border-b border-amber-200 flex flex-wrap items-center justify-between gap-1.5">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 font-extrabold text-slate-950">
                            <span className="font-mono">器械点: {grp.stationName}</span>
                            {grp.isCurrent && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-100 border border-emerald-300 text-emerald-900 text-[9.5px] font-extrabold">
                                現在の器械点
                              </span>
                            )}
                            {grp.setupAt && (
                              <span className="font-mono text-[10px] text-slate-500 font-semibold">
                                {grp.setupAt}
                              </span>
                            )}
                          </div>
                          <div className="text-[10.5px] font-mono text-slate-600">
                            後視点: {grp.backsightName || '未設定'}
                            {grp.stationSetup
                              ? ` · HI ${
                                  grp.stationSetup.hiUnset
                                    ? '設定なし'
                                    : `${grp.stationSetup.hi.toFixed(3)}m`
                                }`
                              : ''}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {onEditStationGroup && grp.key !== 'unassigned' && (
                            <button
                              type="button"
                              onClick={() => setEditingStationGroupKey(grp.key)}
                              className="min-h-[28px] px-2 rounded bg-white hover:bg-amber-100 border border-[#CA8A04] text-[#92400E] text-[10.5px] font-extrabold whitespace-nowrap"
                            >
                              器械・後視を変更
                            </button>
                          )}
                          <span className="px-2 py-0.5 rounded bg-white border border-amber-300 font-mono text-[11px] font-extrabold text-amber-900">
                            {grp.observations.length}件
                          </span>
                        </div>
                      </div>

                      {grp.observations.length === 0 ? (
                        <div className="p-4 text-center text-slate-500 text-[11px]">
                          この器械点からの観測データはまだありません
                        </div>
                      ) : (
                        <div className="divide-y divide-slate-200">
                          {grp.observations.map((o) => {
                            const matchedPt = o.pointId
                              ? points.find((p) => p.id === o.pointId)
                              : undefined;
                            return (
                              <div
                                key={o.id}
                                className="p-2.5 flex items-start justify-between gap-2 font-mono text-[11px]"
                              >
                                <div className="min-w-0 space-y-0.5">
                                  <div className="flex flex-wrap items-center gap-1.5 font-bold text-slate-950">
                                    <span>
                                      {o.targetName} [F{o.face} / {o.code || '観測'}]
                                    </span>
                                    <span className="text-slate-400">{o.timestamp}</span>
                                  </div>
                                  <div className="text-slate-600">
                                    HA {formatDMS(o.haRad)} · VA {formatDMS(o.vaRad)} · SD{' '}
                                    {o.sd.toFixed(4)}m · HT{' '}
                                    {o.htUnset ? '設定なし' : `${o.ht.toFixed(3)}m`}
                                  </div>
                                  <div className="text-[#B45309]">
                                    HD {o.hd.toFixed(4)}m · X {o.x.toFixed(coordDecimals)} · Y{' '}
                                    {o.y.toFixed(coordDecimals)} · Z {o.z.toFixed(3)}
                                  </div>
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                  {(onDeleteObservation || matchedPt) && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        matchedPt
                                          ? onDeletePoint(matchedPt.id)
                                          : onDeleteObservation?.(o.id)
                                      }
                                      aria-label={`${o.targetName}を削除`}
                                      className="min-h-[30px] min-w-[30px] rounded bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400 hover:text-red-600"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
              <div className="px-4 py-2.5 border-t border-slate-200 bg-white shrink-0">
                <button
                  type="button"
                  onClick={() => setShowStationObsModal(false)}
                  className="w-full min-h-[44px] rounded-xl bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold text-sm"
                >
                  閉じる
                </button>
              </div>
          </div>
        );
      })()}

      {editingStationGroupKey && onEditStationGroup && (() => {
        const stGroups = buildStationGroups({
          station,
          stationHistory,
          observations,
          points,
        });
        const targetGrp = stGroups.find((g) => g.key === editingStationGroupKey);
        if (!targetGrp) return null;
        return (
          <StationRetroactiveEditModal
            group={targetGrp}
            points={points}
            coordDecimals={coordDecimals}
            onApply={(params) => {
              onEditStationGroup(params);
              setEditingStationGroupKey(null);
            }}
            onClose={() => setEditingStationGroupKey(null)}
          />
        );
      })()}
    </div>
  );
};
