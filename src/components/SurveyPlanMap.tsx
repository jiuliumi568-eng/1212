import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  GitCommitHorizontal,
  Globe,
  ImagePlus,
  Layers,
  LocateFixed,
  Navigation,
  Ruler,
  Trash2,
  Undo2,
  Upload,
  WifiOff,
  X,
} from 'lucide-react';
import {
  IconCadDelete,
  IconCadLine,
  IconCadMemo,
  IconCadParallel,
  IconCadPhotoLink,
  IconCadPoint,
  IconCadRect,
  IconCadStructure,
  IconCadTsSlew,
  IconCenterStationColor,
  IconDemoMovePrism,
  IconFitAllColor,
  IconGpsPinColor,
  IconMeasureCrosshair,
  IconMoveStationIllust,
  IconStationSetupIllust,
  IconViewMenu,
  IconZoomInColor,
  IconZoomOutColor,
} from './SokurimoIcons';
import {
  BackgroundMapType,
  CadMemo,
  CadStructure,
  CadStructureKind,
  CsvCoordMode,
  GisFeatureItem,
  GisLayer,
  GpsLocationState,
  JobPhoto,
  LINE_COLOR_PRESETS,
  LineStyleType,
  MapOverlayConfig,
  RawObservation,
  S5Telemetry,
  StationSetup,
  SurveyLine,
  SurveyPoint,
} from '../types/survey';
import {calcAzimuthAndDist, formatDMS, normalizeRad} from '../utils/surveyMath';
import {
  latLonToPlaneRect,
  latLonToTile,
  planeRectToLatLon,
  tileToLatLon,
} from '../utils/japanGeo';
import {readSurveyTextFile} from '../utils/simaExchange';
import {
  fetchPmtilesRasterTile,
  fetchPmtilesVectorTile,
  getCachedRasterTileUrl,
  getCachedVectorTileFeatures,
  loadPmtilesFromFile,
  loadPmtilesFromUrl,
  parseCsvToGisLayer,
  parseGeoJsonToGisLayer,
  pickNextGisColor,
  gisFeatureToSurveyPoint,
} from '../utils/gisExchange';
import {
  buildBgTileUrl,
  clearOfflineTileCache,
  estimatePrefetchTiles,
  formatBytesCompact,
  getAutoCacheEnabled,
  getOfflineTileCacheStats,
  getSyncCachedTileSrc,
  MAX_TILE_ZOOM_BY_TYPE,
  OfflineTileCacheStats,
  prefetchTileArea,
  PrefetchProgress,
  resolveMapTileSrc,
  setAutoCacheEnabled,
} from '../utils/offlineTileCache';
import {
  CadLabelCandidateInput,
  CadObstacleRect,
  computeCadLabelLayout,
  estimateCadTextWidth,
} from '../utils/cadLabelLayout';

export const BACKGROUND_MAP_OPTIONS: Array<{
  id: BackgroundMapType;
  label: string;
  attribution: string;
  maxZoom: number;
}> = [
  {id: 'gsi_pale', label: '地理院 淡色地図', attribution: '地理院タイル (淡色)', maxZoom: 18},
  {id: 'gsi_std', label: '地理院 標準地図', attribution: '地理院タイル (標準)', maxZoom: 18},
  {id: 'gsi_photo', label: '地理院 航空写真', attribution: '地理院タイル (空中写真)', maxZoom: 18},
  {id: 'gsi_blank', label: '地理院 白地図', attribution: '地理院タイル (白地図)', maxZoom: 14},
  {id: 'osm', label: 'OpenStreetMap', attribution: '© OpenStreetMap contributors', maxZoom: 18},
  {id: 'grid', label: 'グリッド白紙', attribution: '平面直角座標グリッド', maxZoom: 18},
];

function niceGridStep(targetMeters: number): number {
  const safe = Math.max(0.5, targetMeters);
  const exp = Math.floor(Math.log10(safe));
  const base = Math.pow(10, exp);
  const f = safe / base;
  if (f <= 1.5) return base;
  if (f <= 3.5) return 2 * base;
  if (f <= 7.5) return 5 * base;
  return 10 * base;
}

interface SurveyPlanMapProps {
  points: SurveyPoint[];
  lines: SurveyLine[];
  station: StationSetup;
  telemetry: S5Telemetry;
  simPrism: {x: number; y: number; z: number};
  stakeoutTargetId: string | null;
  isSimulator: boolean;
  zone?: number;
  backgroundMap?: BackgroundMapType;
  onChangeBackgroundMap?: (bg: BackgroundMapType) => void;
  focusSeq?: number;
  isExpanded?: boolean;
  showLayerTools?: boolean;
  mapOverlay?: MapOverlayConfig | null;
  onUpdateMapOverlay?: (overlay: MapOverlayConfig | null) => void;
  photos?: JobPhoto[];
  onOpenCamera?: () => void;
  onOpenCameraForPoint?: (pt: SurveyPoint) => void;
  onUnlinkPointPhotos?: (pt: SurveyPoint) => void;
  onToggleExpand?: () => void;
  onSelectPoint: (pt: SurveyPoint) => void;
  onMoveSimPrism: (x: number, y: number) => void;
  onAddLine?: (line: Omit<SurveyLine, 'id'>) => void;
  onUpdateLine?: (lineId: string, patch: Partial<SurveyLine>) => void;
  onDeleteLine?: (lineId: string) => void;
  highlightStationId?: string | null;
  highlightBacksightId?: string | null;
  highlightResectionIds?: string[];
  compactToolbar?: boolean;
  hidePointPopup?: boolean;
  showLineDrawTool?: boolean;
  onSetAsStationPoint?: (pt: SurveyPoint) => void;
  onSetAsBacksightPoint?: (pt: SurveyPoint) => void;
  onMoveStation?: () => void;
  onMoveStationToPoint?: (pt: SurveyPoint) => void;
  observations?: RawObservation[];
  onTurnToPoint?: (pt: SurveyPoint) => void;
  cadPalette?: boolean;
  cadObsMode?: 'point' | 'line' | 'parallel' | 'rect' | null;
  cadObsModeLabel?: string;
  cadActivePointIds?: string[];
  cadLineStyle?: LineStyleType;
  onChangeCadLineStyle?: (style: LineStyleType) => void;
  cadLineColor?: string | null;
  onChangeCadLineColor?: (color: string | null) => void;
  onUndoCadLineVertex?: () => void;
  onCloseCadLinePolygon?: () => void;
  onCadTapPoint?: (pt: SurveyPoint) => void;
  onStartLineFromPoint?: (pt: SurveyPoint) => void;
  lastObservedName?: string;
  parallelPickTrigger?: number;
  onSelectCadObsMode?: (mode: 'point' | 'line' | 'parallel' | 'rect') => void;
  onClearCadObsMode?: () => void;
  memos?: CadMemo[];
  onAddMemo?: (memo: Omit<CadMemo, 'id' | 'createdAt'>) => void;
  onDeleteMemo?: (id: string) => void;
  onAddPointFromMap?: (pt: {x: number; y: number}) => void;
  onAddCadPolyline?: (
    coords: Array<{x: number; y: number}>,
    name: string,
    style: LineStyleType,
    closed?: boolean,
    color?: string
  ) => void;
  hideTopToolbar?: boolean;
  hideFloatingCadButton?: boolean;
  planeTableOnly?: boolean;
  gisKnownPointMode?: boolean;
  externalModeReq?: {
    mode:
      | 'pan'
      | 'turn_ts'
      | 'move_prism'
      | 'draw_line'
      | 'add_point'
      | 'draw_rect'
      | 'parallel_line'
      | 'delete_item'
      | 'add_memo'
      | 'link_photo'
      | 'place_structure';
    seq: number;
  } | null;
  onInteractionModeChange?: (mode: string) => void;
  showPointLabels?: boolean;
  onTogglePointLabels?: () => void;
  structures?: CadStructure[];
  onPlaceStructure?: (params: {
    kind: CadStructureKind;
    x: number;
    y: number;
    topZ: number;
    pointId?: string;
    pointName?: string;
  }) => void;
  onOpenStructure?: (st: CadStructure) => void;
  onDeleteStructure?: (id: string) => void;
  gisLayers?: GisLayer[];
  onAddGisLayer?: (layer: GisLayer) => void;
  onUpdateGisLayer?: (layerId: string, patch: Partial<GisLayer>) => void;
  onDeleteGisLayer?: (layerId: string) => void;
  onImportGisKnownPoints?: (layer: GisLayer) => number;
  onPromoteGisFeature?: (
    pt: Omit<SurveyPoint, 'id' | 'createdAt'>,
    action: 'register' | 'station' | 'backsight'
  ) => SurveyPoint | void;
  onRegisterGpsPoint?: (
    pt: Omit<SurveyPoint, 'id' | 'createdAt'>,
    action: 'register' | 'station'
  ) => SurveyPoint | void;
  quickAction?: {
    label: string;
    disabled?: boolean;
    onClick: () => void;
  };
  pickModeLabel?: string | null;
  onPickPointOnMap?: (pt: SurveyPoint) => void;
  pickedPointBadges?: Record<string, {label: string; color?: string}>;
  previewLineSegments?: Array<{
    from: {x: number; y: number};
    to: {x: number; y: number};
    dashed?: boolean;
    color?: string;
  }>;
  previewPoint?: {x: number; y: number; label: string} | null;
  totalPointCount?: number;
  hiddenPointCount?: number;
  onOpenPointVisibility?: () => void;
  className?: string;
}

export const SurveyPlanMap: React.FC<SurveyPlanMapProps> = ({
  points,
  lines,
  station,
  telemetry,
  simPrism,
  stakeoutTargetId,
  isSimulator,
  zone = 2,
  backgroundMap = 'gsi_pale',
  onChangeBackgroundMap,
  focusSeq = 0,
  isExpanded = false,
  showLayerTools = false,
  mapOverlay = null,
  onUpdateMapOverlay,
  photos = [],
  onOpenCamera,
  onOpenCameraForPoint,
  onUnlinkPointPhotos,
  onToggleExpand,
  onSelectPoint,
  onMoveSimPrism,
  onAddLine,
  onUpdateLine,
  onDeleteLine,
  highlightStationId = null,
  highlightBacksightId = null,
  highlightResectionIds,
  compactToolbar = false,
  hidePointPopup = false,
  showLineDrawTool = true,
  onSetAsStationPoint,
  onSetAsBacksightPoint,
  onMoveStation,
  onMoveStationToPoint,
  observations = [],
  onTurnToPoint,
  cadPalette = false,
  cadObsMode = null,
  cadObsModeLabel,
  cadActivePointIds = [],
  cadLineStyle = 'boundary',
  onChangeCadLineStyle,
  cadLineColor: cadLineColorProp,
  onChangeCadLineColor,
  onUndoCadLineVertex,
  onCloseCadLinePolygon,
  onCadTapPoint,
  onStartLineFromPoint,
  lastObservedName,
  parallelPickTrigger = 0,
  onSelectCadObsMode,
  onClearCadObsMode,
  memos = [],
  onAddMemo,
  onDeleteMemo,
  onAddPointFromMap,
  onAddCadPolyline,
  hideTopToolbar = false,
  hideFloatingCadButton = false,
  planeTableOnly = false,
  gisKnownPointMode = false,
  externalModeReq = null,
  onInteractionModeChange,
  showPointLabels: showPointLabelsProp = true,
  onTogglePointLabels,
  structures = [],
  onPlaceStructure,
  onOpenStructure,
  onDeleteStructure,
  gisLayers = [],
  onAddGisLayer,
  onUpdateGisLayer,
  onDeleteGisLayer,
  onImportGisKnownPoints,
  onPromoteGisFeature,
  onRegisterGpsPoint,
  quickAction,
  pickModeLabel = null,
  onPickPointOnMap,
  pickedPointBadges,
  previewLineSegments,
  previewPoint = null,
  totalPointCount,
  hiddenPointCount = 0,
  onOpenPointVisibility,
  className = '',
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const canvasWrapRef = useRef<HTMLDivElement | null>(null);
  const overlayFileRef = useRef<HTMLInputElement | null>(null);
  const gisFileRef = useRef<HTMLInputElement | null>(null);
  const activePointersRef = useRef<Map<number, {x: number; y: number}>>(new Map());
  const wasMultiTouchRef = useRef(false);
  const pinchStateRef = useRef<{
    dist: number;
    ppm: number;
    worldMid: {x: number; y: number};
  } | null>(null);
  const [internalExpanded, setInternalExpanded] = useState(false);
  const [canvasSize, setCanvasSize] = useState<{width: number; height: number}>({
    width: 380,
    height: 440,
  });
  const hasMeasuredRef = useRef(false);

  const viewWidth = canvasSize.width;
  const viewHeight = canvasSize.height;

  const computePointsFit = (w = viewWidth, h = viewHeight) => {
    const src = points.length > 0 ? points : [{x: station.stationX, y: station.stationY}];
    const allX = src.map((p) => p.x);
    const allY = src.map((p) => p.y);
    const minX = Math.min(...allX);
    const maxX = Math.max(...allX);
    const minY = Math.min(...allY);
    const maxY = Math.max(...allY);
    const cx = (minY + maxY) / 2;
    const cy = (minX + maxX) / 2;
    const spanX = Math.max(12, maxX - minX);
    const spanY = Math.max(12, maxY - minY);
    const ppm = Math.min((w * 0.72) / spanY, (h * 0.72) / spanX);
    return {
      center: {cx, cy},
      ppm: Math.max(0.001, Math.min(35, ppm)),
    };
  };

  const computeInitialFit = (w = viewWidth, h = viewHeight) => {
    const fit = computePointsFit(w, h);
    const targetPt = stakeoutTargetId ? points.find((p) => p.id === stakeoutTargetId) : null;
    const highlightPt = highlightStationId ? points.find((p) => p.id === highlightStationId) : null;
    const stationPt = points.find((p) => p.name === station.stationName);

    let focusX = fit.center.cy;
    let focusY = fit.center.cx;

    if (targetPt) {
      if (Math.hypot(targetPt.x - station.stationX, targetPt.y - station.stationY) > 60) {
        focusX = targetPt.x;
        focusY = targetPt.y;
      } else {
        focusX = (targetPt.x + station.stationX) / 2;
        focusY = (targetPt.y + station.stationY) / 2;
      }
    } else if (highlightPt) {
      focusX = highlightPt.x;
      focusY = highlightPt.y;
    } else if (stationPt) {
      const nearby = points.filter(
        (p) => Math.hypot(p.x - stationPt.x, p.y - stationPt.y) <= 80
      );
      if (nearby.length > 1) {
        const avgX = nearby.reduce((s, p) => s + p.x, 0) / nearby.length;
        const avgY = nearby.reduce((s, p) => s + p.y, 0) / nearby.length;
        focusX = stationPt.x * 0.45 + avgX * 0.55;
        focusY = stationPt.y * 0.45 + avgY * 0.55;
      } else {
        focusX = stationPt.x;
        focusY = stationPt.y;
      }
    } else if (points.length === 0) {
      const firstGisWithBounds = gisLayers.find((g) => g.visible && g.bounds);
      if (firstGisWithBounds?.bounds) {
        const b = firstGisWithBounds.bounds;
        const spanX = Math.max(12, b.maxX - b.minX);
        const spanY = Math.max(12, b.maxY - b.minY);
        const gisPpm = Math.min((w * 0.72) / spanY, (h * 0.72) / spanX);
        return {
          center: {cx: (b.minY + b.maxY) / 2, cy: (b.minX + b.maxX) / 2},
          ppm: Math.max(0.001, Math.min(35, gisPpm)),
        };
      }
      focusX = station.stationX;
      focusY = station.stationY;
    }

    const zoomedPpm =
      fit.ppm >= 16
        ? Math.min(45, fit.ppm * 1.4)
        : Math.min(40, Math.max(12, fit.ppm * 2.5));

    return {
      center: {cx: focusY, cy: focusX},
      ppm: zoomedPpm,
    };
  };

  const [center, setCenter] = useState<{cx: number; cy: number}>(() => computeInitialFit().center);
  const [pixelsPerMeter, setPixelsPerMeter] = useState<number>(() => computeInitialFit().ppm);
  const [interactionMode, setInteractionMode] = useState<
    | 'pan'
    | 'turn_ts'
    | 'move_prism'
    | 'draw_line'
    | 'add_point'
    | 'add_known_point'
    | 'draw_rect'
    | 'parallel_line'
    | 'delete_item'
    | 'add_memo'
    | 'link_photo'
    | 'place_structure'
  >('pan');
  const [structureKindDraft, setStructureKindDraft] = useState<CadStructureKind>('gutter_u');
  const [slewFeedback, setSlewFeedback] = useState<string | null>(null);
  const slewTimerRef = useRef<number | null>(null);
  const [cadDrawerOpen, setCadDrawerOpen] = useState(false);
  const [rectMethod, setRectMethod] = useState<'2pt' | '3pt'>('2pt');
  const [rectDraftPts, setRectDraftPts] = useState<
    Array<{x: number; y: number; name?: string}>
  >([]);
  const [draftMemoStroke, setDraftMemoStroke] = useState<Array<{x: number; y: number}>>([]);
  const draftMemoStrokeRef = useRef<Array<{x: number; y: number}>>([]);
  const isDrawingMemoRef = useRef(false);
  const [pendingParallelLineId, setPendingParallelLineId] = useState<string | null>(null);
  const [pendingParallelOffset, setPendingParallelOffset] = useState('1.0');
  const [pendingParallelSide, setPendingParallelSide] = useState<'right' | 'left'>('right');
  const [pendingParallelColor, setPendingParallelColor] = useState<string | null>(null);
  const [draftLineIds, setDraftLineIds] = useState<string[]>([]);
  const [draftLineStyle, setDraftLineStyle] = useState<LineStyleType>('boundary');
  const [internalDraftLineColor, setInternalDraftLineColor] = useState<string | null>(null);
  const effectiveLineColor =
    cadLineColorProp !== undefined ? cadLineColorProp : internalDraftLineColor;
  const setEffectiveLineColor = (nextColor: string | null) => {
    setInternalDraftLineColor(nextColor);
    onChangeCadLineColor?.(nextColor);
  };

  useEffect(() => {
    if (parallelPickTrigger > 0) {
      setPendingParallelLineId(null);
      setInteractionMode('parallel_line');
    }
  }, [parallelPickTrigger]);

  useEffect(() => {
    if (!externalModeReq) return;
    if (externalModeReq.mode === 'add_memo') {
      setDraftMemoStroke([]);
    } else if (externalModeReq.mode === 'draw_line') {
      setDraftLineIds([]);
    } else if (externalModeReq.mode === 'draw_rect') {
      setRectDraftPts([]);
    } else if (externalModeReq.mode === 'parallel_line') {
      setPendingParallelLineId(null);
    }
    setInteractionMode(externalModeReq.mode);
  }, [externalModeReq]);

  useEffect(() => {
    onInteractionModeChange?.(interactionMode);
  }, [interactionMode, onInteractionModeChange]);
  const [dragStart, setDragStart] = useState<{
    clientX: number;
    clientY: number;
    cx: number;
    cy: number;
  } | null>(null);
  const pointerMovedRef = useRef(false);
  const [selectedPtId, setSelectedPtId] = useState<string | null>(null);
  const [selectedLineId, setSelectedLineId] = useState<string | null>(null);
  const [mapControlsCollapsed, setMapControlsCollapsed] = useState(false);
  const [internalShowPointLabels, setInternalShowPointLabels] = useState(true);
  const showPointLabels = onTogglePointLabels ? showPointLabelsProp : internalShowPointLabels;
  const handleTogglePointLabels = () => {
    if (onTogglePointLabels) {
      onTogglePointLabels();
    } else {
      setInternalShowPointLabels((v) => !v);
    }
  };
  const [showLayerPanel, setShowLayerPanel] = useState(false);
  const [avoidLabelOverlap, setAvoidLabelOverlap] = useState(true);
  const [compactLabelSize, setCompactLabelSize] = useState(false);

  // Smartphone GPS live tracking state
  const [gpsEnabled, setGpsEnabled] = useState(false);
  const [gpsFollow, setGpsFollow] = useState(true);
  const [gpsLocating, setGpsLocating] = useState(false);
  const [gpsWatchKey, setGpsWatchKey] = useState(0);
  const [gpsState, setGpsState] = useState<GpsLocationState | null>(null);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const gpsWatchIdRef = useRef<number | null>(null);
  const gpsFirstCenterDoneRef = useRef(false);

  // GIS Layer import, PMTiles rendering, and feature inspection state
  const [gisImportType, setGisImportType] = useState<'pmtiles' | 'geojson' | 'csv'>('geojson');
  const [gisCsvCoordMode, setGisCsvCoordMode] = useState<CsvCoordMode>('auto');
  const [gisPmtilesUrlInput, setGisPmtilesUrlInput] = useState('');
  const [showPmtilesUrlBox, setShowPmtilesUrlBox] = useState(false);
  const [gisLoading, setGisLoading] = useState(false);
  const [gisNotice, setGisNotice] = useState<string | null>(null);
  const [pmtileRev, setPmtileRev] = useState(0);
  const [selectedGisFeat, setSelectedGisFeat] = useState<GisFeatureItem | null>(null);
  const [selectedGisVertexIdx, setSelectedGisVertexIdx] = useState<number | null>(null);
  const [gisPromoteName, setGisPromoteName] = useState('');
  const [gisPromoteZ, setGisPromoteZ] = useState('0.000');
  const [tapKnownPtDraft, setTapKnownPtDraft] = useState<{
    x: number;
    y: number;
    name: string;
    z: string;
    code: string;
    lat?: number;
    lon?: number;
  } | null>(null);

  const suggestNextKnownPointName = () => {
    const existing = new Set(points.map((p) => p.name));
    let n = 1;
    while (existing.has(`K${n}`)) n++;
    return `K${n}`;
  };

  // Offline background tile cache state
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [tileCacheTick, setTileCacheTick] = useState(0);
  const [offlineAutoCache, setOfflineAutoCache] = useState<boolean>(getAutoCacheEnabled);
  const [offlineRadiusM, setOfflineRadiusM] = useState<250 | 500 | 1000>(500);
  const [offlineStats, setOfflineStats] = useState<OfflineTileCacheStats>({
    count: 0,
    totalBytes: 0,
    byMap: {},
  });
  const [offlineDownloading, setOfflineDownloading] = useState(false);
  const [offlineProgress, setOfflineProgress] = useState<PrefetchProgress | null>(null);
  const [offlineNotice, setOfflineNotice] = useState<string | null>(null);
  const offlineAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      offlineAbortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!showLayerPanel) return;
    getOfflineTileCacheStats().then(setOfflineStats);
  }, [showLayerPanel, tileCacheTick]);

  // 2-point image-to-world alignment state
  const [alignActive, setAlignActive] = useState(false);
  const [alignPxClicks, setAlignPxClicks] = useState<Array<{px: number; py: number}>>([]);
  const [alignPt1Id, setAlignPt1Id] = useState<string>(points[0]?.id ?? '');
  const [alignPt2Id, setAlignPt2Id] = useState<string>(points[1]?.id ?? points[0]?.id ?? '');

  useEffect(() => {
    if (points.length === 0) return;
    if (!points.some((p) => p.id === alignPt1Id)) setAlignPt1Id(points[0].id);
    if (!points.some((p) => p.id === alignPt2Id)) setAlignPt2Id((points[1] ?? points[0]).id);
  }, [points, alignPt1Id, alignPt2Id]);

  const prevPtsCountRef = useRef(points.length);
  const prevFirstPtRef = useRef(points[0]?.id ?? '');

  useEffect(() => {
    const el = canvasWrapRef.current;
    if (!el) return;
    const update = () => {
      const w = Math.max(200, Math.round(el.clientWidth));
      const h = Math.max(160, Math.round(el.clientHeight));
      setCanvasSize((prev) =>
        prev.width === w && prev.height === h ? prev : {width: w, height: h}
      );
      if (!hasMeasuredRef.current) {
        hasMeasuredRef.current = true;
        const fit = computeInitialFit(w, h);
        setCenter(fit.center);
        setPixelsPerMeter(fit.ppm);
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auto-recenter when new coordinates (e.g., SIMA import) are loaded or focusSeq bumps
  useEffect(() => {
    const firstId = points[0]?.id ?? '';
    const changedCluster =
      points.length > 0 &&
      ((prevFirstPtRef.current !== '' && firstId !== prevFirstPtRef.current) ||
        (prevPtsCountRef.current === 0 && points.length > 0) ||
        points.length - prevPtsCountRef.current >= 5);
    prevPtsCountRef.current = points.length;
    prevFirstPtRef.current = firstId;

    if (focusSeq > 0 || changedCluster) {
      const fit = computeInitialFit();
      setCenter(fit.center);
      setPixelsPerMeter(fit.ppm);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusSeq, points.length, points[0]?.id]);

  const gpsFollowRef = useRef(gpsFollow);
  useEffect(() => {
    gpsFollowRef.current = gpsFollow;
  }, [gpsFollow]);

  // Continuous smartphone GPS geolocation watch
  useEffect(() => {
    if (!gpsEnabled) {
      if (gpsWatchIdRef.current !== null && 'geolocation' in navigator) {
        navigator.geolocation.clearWatch(gpsWatchIdRef.current);
        gpsWatchIdRef.current = null;
      }
      gpsFirstCenterDoneRef.current = false;
      setGpsLocating(false);
      return;
    }

    if (!('geolocation' in navigator)) {
      setGpsLocating(false);
      setGpsError('この端末/ブラウザではGPS位置情報に対応していません');
      return;
    }

    let cancelled = false;
    let hasReceivedFix = false;
    setGpsLocating(true);
    setGpsError(null);

    const onGeoSuccess = (pos: GeolocationPosition) => {
      if (cancelled) return;
      hasReceivedFix = true;
      const pr = latLonToPlaneRect(pos.coords.latitude, pos.coords.longitude, zone);
      const next: GpsLocationState = {
        lat: pos.coords.latitude,
        lon: pos.coords.longitude,
        alt: pos.coords.altitude,
        accuracyM: pos.coords.accuracy || 10,
        headingDeg:
          typeof pos.coords.heading === 'number' && Number.isFinite(pos.coords.heading)
            ? pos.coords.heading
            : null,
        speedMps:
          typeof pos.coords.speed === 'number' && Number.isFinite(pos.coords.speed)
            ? pos.coords.speed
            : null,
        x: Number(pr.x.toFixed(4)),
        y: Number(pr.y.toFixed(4)),
        timestamp: pos.timestamp || Date.now(),
        isSimulated: false,
      };
      setGpsState(next);
      setGpsLocating(false);
      setGpsError(null);
      if (gpsFollowRef.current || !gpsFirstCenterDoneRef.current) {
        const isFirstCenter = !gpsFirstCenterDoneRef.current;
        gpsFirstCenterDoneRef.current = true;
        setCenter({cx: next.y, cy: next.x});
        if (isFirstCenter) {
          setPixelsPerMeter((p) => (p < 1.5 || p > 18 ? 4.5 : p));
        }
      }
    };

    const onGeoErr = (err: GeolocationPositionError) => {
      if (cancelled) return;
      if (hasReceivedFix && err.code !== 1) return;
      setGpsLocating(false);
      if (err.code === 1) {
        setGpsError('位置情報の利用が拒否されました（端末・ブラウザ設定で許可してください）');
      } else if (err.code === 2) {
        setGpsError('GPS測位が取得できません（屋外や位置情報サービスONを確認してください）');
      } else {
        setGpsError('GPS測位がタイムアウトしました（再試行するか屋外でお試しください）');
      }
    };

    // Fast coarse/cached network fix first so map jumps immediately (<1s),
    // while high-accuracy GPS watch refines coordinates continuously.
    navigator.geolocation.getCurrentPosition(
      onGeoSuccess,
      () => {
        // Ignore coarse failure and let high-accuracy fix/watch report if needed
      },
      {
        enableHighAccuracy: false,
        maximumAge: 120000,
        timeout: 4500,
      }
    );

    navigator.geolocation.getCurrentPosition(onGeoSuccess, onGeoErr, {
      enableHighAccuracy: true,
      maximumAge: 5000,
      timeout: 10000,
    });

    const wid = navigator.geolocation.watchPosition(onGeoSuccess, onGeoErr, {
      enableHighAccuracy: true,
      maximumAge: 2000,
      timeout: 15000,
    });
    gpsWatchIdRef.current = wid;

    return () => {
      cancelled = true;
      if ('geolocation' in navigator) {
        navigator.geolocation.clearWatch(wid);
      }
      gpsWatchIdRef.current = null;
    };
  }, [gpsEnabled, zone, gpsWatchKey]);

  const worldToScreen = (xNorth: number, yEast: number) => {
    const sx = viewWidth / 2 + (yEast - center.cx) * pixelsPerMeter;
    const sy = viewHeight / 2 - (xNorth - center.cy) * pixelsPerMeter;
    return {sx, sy};
  };

  const screenToWorld = (sx: number, sy: number) => {
    const yEast = center.cx + (sx - viewWidth / 2) / pixelsPerMeter;
    const xNorth = center.cy - (sy - viewHeight / 2) / pixelsPerMeter;
    return {x: xNorth, y: yEast};
  };

  const fitBounds = (b: {minX: number; maxX: number; minY: number; maxY: number}) => {
    const spanX = Math.max(12, b.maxX - b.minX);
    const spanY = Math.max(12, b.maxY - b.minY);
    const ppm = Math.min((viewWidth * 0.72) / spanY, (viewHeight * 0.72) / spanX);
    setCenter({
      cx: (b.minY + b.maxY) / 2,
      cy: (b.minX + b.maxX) / 2,
    });
    setPixelsPerMeter(Math.max(0.001, Math.min(35, ppm)));
  };

  const fitGisLayer = (layer: GisLayer) => {
    if (layer.bounds) {
      fitBounds(layer.bounds);
    } else if (layer.pmtilesMeta) {
      const pr = latLonToPlaneRect(
        layer.pmtilesMeta.centerLat,
        layer.pmtilesMeta.centerLon,
        zone
      );
      setCenter({cx: pr.y, cy: pr.x});
      setPixelsPerMeter(Math.max(0.2, Math.min(8, 256 / Math.pow(2, Math.max(10, layer.pmtilesMeta.maxZoom - 8)))));
    }
  };

  const fitAll = () => {
    // Fit all registered points + visible GIS layers; include station only if within 2km of points
    const fitPts = [...points];
    for (const gl of gisLayers) {
      if (!gl.visible) continue;
      if (gl.bounds) {
        fitPts.push(
          {
            id: `_gl_min_${gl.id}`,
            name: '',
            x: gl.bounds.minX,
            y: gl.bounds.minY,
            z: 0,
            code: '',
            type: 'control',
            createdAt: '',
          },
          {
            id: `_gl_max_${gl.id}`,
            name: '',
            x: gl.bounds.maxX,
            y: gl.bounds.maxY,
            z: 0,
            code: '',
            type: 'control',
            createdAt: '',
          }
        );
      }
    }
    if (fitPts.length === 0) {
      if (!planeTableOnly && !gisKnownPointMode) {
        fitPts.push({
          id: '_st',
          name: station.stationName,
          x: station.stationX,
          y: station.stationY,
          z: station.stationZ,
          code: '',
          type: 'station',
          createdAt: '',
        });
      } else {
        fitPts.push({
          id: '_origin',
          name: '',
          x: 0,
          y: 0,
          z: 0,
          code: '',
          type: 'control',
          createdAt: '',
        });
      }
    } else if (!planeTableOnly && !gisKnownPointMode) {
      const avgX = fitPts.reduce((s, p) => s + p.x, 0) / fitPts.length;
      const avgY = fitPts.reduce((s, p) => s + p.y, 0) / fitPts.length;
      const stDist = Math.hypot(station.stationX - avgX, station.stationY - avgY);
      if (stDist < 2000) {
        fitPts.push({
          id: '_st',
          name: station.stationName,
          x: station.stationX,
          y: station.stationY,
          z: station.stationZ,
          code: '',
          type: 'station',
          createdAt: '',
        });
      }
    }
    const allX = fitPts.map((p) => p.x);
    const allY = fitPts.map((p) => p.y);
    fitBounds({
      minX: Math.min(...allX),
      maxX: Math.max(...allX),
      minY: Math.min(...allY),
      maxY: Math.max(...allY),
    });
  };

  const jumpToPoint = (pt: SurveyPoint) => {
    setCenter({cx: pt.y, cy: pt.x});
    setPixelsPerMeter((p) => Math.max(12, p));
    setSelectedPtId(pt.id);
    onSelectPoint(pt);
  };

  const centerOnStation = () => {
    setCenter({cx: station.stationY, cy: station.stationX});
    setPixelsPerMeter((p) => Math.max(12, p));
  };

  const centerOnGps = () => {
    setGpsFollow(true);
    gpsFollowRef.current = true;
    if (!gpsState) {
      gpsFirstCenterDoneRef.current = false;
      if (!gpsEnabled) {
        setGpsEnabled(true);
      } else {
        setGpsWatchKey((k) => k + 1);
      }
      return;
    }
    setCenter({cx: gpsState.y, cy: gpsState.x});
    setPixelsPerMeter((p) => (p < 1.5 || p > 18 ? 4.5 : p));
    if (!gpsEnabled) {
      gpsFirstCenterDoneRef.current = false;
      setGpsEnabled(true);
    }
  };

  const handleToggleGps = () => {
    if (gpsEnabled) {
      setGpsEnabled(false);
      setGpsError(null);
      return;
    }
    setGpsFollow(true);
    gpsFollowRef.current = true;
    gpsFirstCenterDoneRef.current = false;
    if (gpsState) {
      setCenter({cx: gpsState.y, cy: gpsState.x});
      setPixelsPerMeter((p) => (p < 1.5 || p > 18 ? 4.5 : p));
    }
    setGpsEnabled(true);
  };

  const handleSimGpsFallback = () => {
    const targetX = gpsState?.x ?? (points[0]?.x ?? station.stationX + 4.2);
    const targetY = gpsState?.y ?? (points[0]?.y ?? station.stationY - 3.6);
    const geo = planeRectToLatLon(targetX, targetY, zone);
    const sim: GpsLocationState = {
      lat: geo.lat,
      lon: geo.lon,
      alt: station.stationZ,
      accuracyM: 3.5,
      headingDeg: 45,
      speedMps: 0,
      x: Number(targetX.toFixed(4)),
      y: Number(targetY.toFixed(4)),
      timestamp: Date.now(),
      isSimulated: true,
    };
    gpsFirstCenterDoneRef.current = true;
    setGpsState(sim);
    setGpsLocating(false);
    setGpsError(null);
    setCenter({cx: sim.y, cy: sim.x});
    setPixelsPerMeter((p) => (p < 1.5 || p > 18 ? 4.5 : p));
  };

  const triggerGisFilePicker = (kind: 'pmtiles' | 'geojson' | 'csv') => {
    setGisImportType(kind);
    if (gisFileRef.current) {
      gisFileRef.current.accept =
        kind === 'pmtiles'
          ? '.pmtiles'
          : kind === 'geojson'
          ? '.geojson,.json'
          : '.csv,.txt';
      gisFileRef.current.click();
    }
  };

  const handleGisFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onAddGisLayer) return;
    setGisLoading(true);
    setGisNotice(null);
    try {
      const color = pickNextGisColor(gisLayers.length);
      let created: GisLayer;
      let extraMsg = '';
      if (gisImportType === 'pmtiles' || file.name.toLowerCase().endsWith('.pmtiles')) {
        created = await loadPmtilesFromFile(file, zone, color);
        extraMsg = ` (${created.pmtilesMeta?.tileType === 'mvt' ? 'ベクタMVT' : 'ラスタ'}, Z${created.pmtilesMeta?.minZoom}-${created.pmtilesMeta?.maxZoom})`;
      } else if (
        gisImportType === 'geojson' ||
        file.name.toLowerCase().endsWith('.geojson') ||
        file.name.toLowerCase().endsWith('.json')
      ) {
        const text = await readSurveyTextFile(file);
        created = parseGeoJsonToGisLayer(file.name, text, zone, color);
        const trMsg =
          created.transformedCount && created.transformedCount > 0
            ? ` · 変換後座標 ${created.transformedCount}点採用`
            : '';
        extraMsg = ` (${created.features.length}地物${trMsg})`;
      } else {
        const text = await readSurveyTextFile(file);
        const res = parseCsvToGisLayer(file.name, text, zone, gisCsvCoordMode, color);
        created = res.layer;
        const trMsg =
          res.transformedCount > 0 ? ` · 変換後座標 ${res.transformedCount}点採用` : '';
        extraMsg = ` (${created.features.length}点 · ${
          res.detectedMode === 'wgs84' ? '緯度経度→第' + zone + '系変換' : '平面直角XY'
        }${trMsg})`;
      }
      onAddGisLayer(created);
      fitGisLayer(created);
      setGisNotice(`GISレイヤ「${created.name}」を読み込みました${extraMsg}`);
    } catch (err) {
      setGisNotice(`読込エラー: ${(err as Error).message}`);
    } finally {
      setGisLoading(false);
    }
  };

  const handleLoadPmtilesUrl = async () => {
    if (!gisPmtilesUrlInput.trim() || !onAddGisLayer) return;
    setGisLoading(true);
    setGisNotice(null);
    try {
      const color = pickNextGisColor(gisLayers.length);
      const created = await loadPmtilesFromUrl(gisPmtilesUrlInput, zone, color);
      onAddGisLayer(created);
      fitGisLayer(created);
      setShowPmtilesUrlBox(false);
      setGisPmtilesUrlInput('');
      setGisNotice(
        `PMTiles(URL)「${created.name}」を読み込みました (Z${created.pmtilesMeta?.minZoom}-${created.pmtilesMeta?.maxZoom})`
      );
    } catch (err) {
      setGisNotice(`URL読込エラー: ${(err as Error).message}`);
    } finally {
      setGisLoading(false);
    }
  };

  const openGisFeaturePopup = (feat: GisFeatureItem, vertexIdx: number | null = null) => {
    setSelectedPtId(null);
    setSelectedGisFeat(feat);
    setSelectedGisVertexIdx(vertexIdx);
    const chosenCoord =
      vertexIdx !== null && feat.coords[vertexIdx] ? feat.coords[vertexIdx] : feat.anchor;
    setGisPromoteName(
      vertexIdx !== null && feat.coords.length > 1
        ? `${feat.name}_V${vertexIdx + 1}`
        : feat.name
    );
    setGisPromoteZ((chosenCoord.z ?? 0).toFixed(3));
  };

  const handleOverlayFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !onUpdateMapOverlay) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') return;
      onUpdateMapOverlay({
        imageDataUrl: reader.result,
        fileName: file.name,
        opacity: 0.45,
        centerX: center.cy,
        centerY: center.cx,
        metersPerPixel: 0.08,
        rotationRad: 0,
        visible: true,
      });
      setShowLayerPanel(true);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const getSvgCoords = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return {sx: viewWidth / 2, sy: viewHeight / 2};
    const rect = svg.getBoundingClientRect();
    const sx = ((clientX - rect.left) / rect.width) * viewWidth;
    const sy = ((clientY - rect.top) / rect.height) * viewHeight;
    return {sx, sy};
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (alignActive && mapOverlay && onUpdateMapOverlay) {
      const {sx, sy} = getSvgCoords(e.clientX, e.clientY);
      const oScr = worldToScreen(mapOverlay.centerX, mapOverlay.centerY);
      const vx = sx - oScr.sx;
      const vy = sy - oScr.sy;
      const c = Math.cos(-mapOverlay.rotationRad);
      const s = Math.sin(-mapOverlay.rotationRad);
      const scale = Math.max(1e-6, mapOverlay.metersPerPixel * pixelsPerMeter);
      const px = (vx * c - vy * s) / scale;
      const py = (vx * s + vy * c) / scale;
      const next = [...alignPxClicks, {px, py}];
      if (next.length < 2) {
        setAlignPxClicks(next);
      } else {
        const pt1 = points.find((p) => p.id === alignPt1Id);
        const pt2 = points.find((p) => p.id === alignPt2Id);
        if (pt1 && pt2 && pt1.id !== pt2.id) {
          const dPx = next[1].px - next[0].px;
          const dPy = next[1].py - next[0].py;
          const lenU = Math.hypot(dPx, dPy);
          const dE = pt2.y - pt1.y;
          const dNegN = -(pt2.x - pt1.x);
          const lenW = Math.hypot(dE, dNegN);
          if (lenU > 2 && lenW > 0.05) {
            const newMpp = Math.max(0.002, Math.min(2.0, lenW / lenU));
            let newRot = Math.atan2(dNegN, dE) - Math.atan2(dPy, dPx);
            while (newRot > Math.PI) newRot -= 2 * Math.PI;
            while (newRot < -Math.PI) newRot += 2 * Math.PI;
            const cr = Math.cos(newRot);
            const sr = Math.sin(newRot);
            const offE = newMpp * (next[0].px * cr - next[0].py * sr);
            const offNegN = newMpp * (next[0].px * sr + next[0].py * cr);
            onUpdateMapOverlay({
              ...mapOverlay,
              centerY: pt1.y - offE,
              centerX: pt1.x + offNegN,
              metersPerPixel: newMpp,
              rotationRad: newRot,
              visible: true,
            });
          }
        }
        setAlignPxClicks([]);
        setAlignActive(false);
      }
      return;
    }

    const target = e.target as HTMLElement;
    if (target.closest('[data-point-node="true"]')) return;

    activePointersRef.current.set(e.pointerId, {x: e.clientX, y: e.clientY});
    (e.currentTarget as Element).setPointerCapture(e.pointerId);

    if (activePointersRef.current.size === 1) {
      wasMultiTouchRef.current = false;
    }

    if (activePointersRef.current.size >= 2) {
      wasMultiTouchRef.current = true;
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const midClientX = (pts[0].x + pts[1].x) / 2;
      const midClientY = (pts[0].y + pts[1].y) / 2;
      const {sx, sy} = getSvgCoords(midClientX, midClientY);
      pinchStateRef.current = {
        dist: Math.max(10, dist),
        ppm: pixelsPerMeter,
        worldMid: screenToWorld(sx, sy),
      };
      isDrawingMemoRef.current = false;
      draftMemoStrokeRef.current = [];
      setDraftMemoStroke([]);
      setDragStart(null);
      return;
    }

    if (cadDrawerOpen) {
      setCadDrawerOpen(false);
    }

    if (interactionMode === 'move_prism' && isSimulator && !planeTableOnly) {
      const {sx, sy} = getSvgCoords(e.clientX, e.clientY);
      const w = screenToWorld(sx, sy);
      onMoveSimPrism(Number(w.x.toFixed(3)), Number(w.y.toFixed(3)));
      return;
    }

    if (interactionMode === 'add_memo' && onAddMemo) {
      try {
        (e.currentTarget as SVGSVGElement).setPointerCapture(e.pointerId);
      } catch {
        // ignore pointer capture failure
      }
      const {sx, sy} = getSvgCoords(e.clientX, e.clientY);
      const w = screenToWorld(sx, sy);
      const firstPt = [{x: Number(w.x.toFixed(4)), y: Number(w.y.toFixed(4))}];
      isDrawingMemoRef.current = true;
      draftMemoStrokeRef.current = firstPt;
      setDraftMemoStroke(firstPt);
      return;
    }

    pointerMovedRef.current = false;
    setDragStart({
      clientX: e.clientX,
      clientY: e.clientY,
      cx: center.cx,
      cy: center.cy,
    });
  };

  const handleRectVertexPick = (picked: {x: number; y: number; name?: string}) => {
    if (!onAddCadPolyline) return;
    if (rectDraftPts.length === 0) {
      setRectDraftPts([picked]);
      return;
    }
    if (rectMethod === '2pt') {
      const p1 = rectDraftPts[0];
      const p2 = picked;
      if (Math.hypot(p2.x - p1.x, p2.y - p1.y) < 0.05) return;
      onAddCadPolyline(
        [
          {x: p1.x, y: p1.y},
          {x: p1.x, y: p2.y},
          {x: p2.x, y: p2.y},
          {x: p2.x, y: p1.y},
        ],
        `矩形_${lines.length + 1}`,
        draftLineStyle,
        true,
        effectiveLineColor ?? undefined
      );
      setRectDraftPts([]);
      setInteractionMode('pan');
      return;
    }

    // 3-point oriented rectangle
    if (rectDraftPts.length === 1) {
      const p1 = rectDraftPts[0];
      if (Math.hypot(picked.x - p1.x, picked.y - p1.y) < 0.05) return;
      setRectDraftPts([p1, picked]);
      return;
    }

    const p1 = rectDraftPts[0];
    const p2 = rectDraftPts[1];
    const p3 = picked;
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const len = Math.hypot(dx, dy);
    if (len < 0.05) {
      setRectDraftPts([]);
      return;
    }
    const nx = -dy / len;
    const ny = dx / len;
    const widthSigned = (p3.x - p1.x) * nx + (p3.y - p1.y) * ny;
    if (Math.abs(widthSigned) < 0.05) return;

    const c1 = {x: p1.x, y: p1.y};
    const c2 = {x: p2.x, y: p2.y};
    const c3 = {
      x: Number((p2.x + widthSigned * nx).toFixed(4)),
      y: Number((p2.y + widthSigned * ny).toFixed(4)),
    };
    const c4 = {
      x: Number((p1.x + widthSigned * nx).toFixed(4)),
      y: Number((p1.y + widthSigned * ny).toFixed(4)),
    };
    onAddCadPolyline(
      [c1, c2, c3, c4],
      `矩形_${lines.length + 1}`,
      draftLineStyle,
      true,
      effectiveLineColor ?? undefined
    );
    setRectDraftPts([]);
    setInteractionMode('pan');
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (activePointersRef.current.has(e.pointerId)) {
      activePointersRef.current.set(e.pointerId, {x: e.clientX, y: e.clientY});
    }

    if (activePointersRef.current.size === 2 && pinchStateRef.current) {
      isDrawingMemoRef.current = false;
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const scale = dist / pinchStateRef.current.dist;
      const newPpm = Math.max(0.001, Math.min(120, pinchStateRef.current.ppm * scale));
      const midClientX = (pts[0].x + pts[1].x) / 2;
      const midClientY = (pts[0].y + pts[1].y) / 2;
      const {sx, sy} = getSvgCoords(midClientX, midClientY);
      const wm = pinchStateRef.current.worldMid;
      setPixelsPerMeter(newPpm);
      setCenter({
        cx: wm.y - (sx - viewWidth / 2) / newPpm,
        cy: wm.x + (sy - viewHeight / 2) / newPpm,
      });
      return;
    }

    if (interactionMode === 'add_memo' && isDrawingMemoRef.current) {
      const {sx, sy} = getSvgCoords(e.clientX, e.clientY);
      const w = screenToWorld(sx, sy);
      const prev = draftMemoStrokeRef.current;
      const newPt = {x: Number(w.x.toFixed(4)), y: Number(w.y.toFixed(4))};
      if (prev.length === 0) {
        draftMemoStrokeRef.current = [newPt];
        setDraftMemoStroke([newPt]);
      } else {
        const last = prev[prev.length - 1];
        const lastScr = worldToScreen(last.x, last.y);
        if (Math.hypot(sx - lastScr.sx, sy - lastScr.sy) >= 2.5) {
          const next = [...prev, newPt];
          draftMemoStrokeRef.current = next;
          setDraftMemoStroke(next);
        }
      }
      return;
    }

    if (interactionMode === 'move_prism' && isSimulator && e.buttons === 1) {
      const {sx, sy} = getSvgCoords(e.clientX, e.clientY);
      const w = screenToWorld(sx, sy);
      onMoveSimPrism(Number(w.x.toFixed(3)), Number(w.y.toFixed(3)));
      return;
    }
    if (!dragStart || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const scaleX = viewWidth / rect.width;
    const scaleY = viewHeight / rect.height;
    const dxScreen = (e.clientX - dragStart.clientX) * scaleX;
    const dyScreen = (e.clientY - dragStart.clientY) * scaleY;
    if (Math.hypot(dxScreen, dyScreen) > 6) {
      pointerMovedRef.current = true;
      if (gpsFollowRef.current) {
        setGpsFollow(false);
      }
    }
    setCenter({
      cx: dragStart.cx - dxScreen / pixelsPerMeter,
      cy: dragStart.cy + dyScreen / pixelsPerMeter,
    });
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    activePointersRef.current.delete(e.pointerId);
    if (isDrawingMemoRef.current && interactionMode === 'add_memo' && onAddMemo) {
      isDrawingMemoRef.current = false;
      const stroke = draftMemoStrokeRef.current;
      if (stroke.length >= 2) {
        onAddMemo({
          x: stroke[0].x,
          y: stroke[0].y,
          text: '',
          strokes: [stroke],
          color: effectiveLineColor || '#334155',
        });
      }
      draftMemoStrokeRef.current = [];
      setDraftMemoStroke([]);
    }
    const hadPinch = pinchStateRef.current !== null;
    if (activePointersRef.current.size < 2) {
      pinchStateRef.current = null;
    }
    if (activePointersRef.current.size === 0) {
      const isCleanSingleTap =
        Boolean(dragStart) &&
        !pointerMovedRef.current &&
        !hadPinch &&
        !wasMultiTouchRef.current;

      if (isCleanSingleTap) {
        if (interactionMode === 'pan' && !alignActive) {
          if (selectedPtId) setSelectedPtId(null);
          if (selectedLineId) setSelectedLineId(null);
          if (selectedGisFeat) {
            setSelectedGisFeat(null);
            setSelectedGisVertexIdx(null);
          }
        } else if (interactionMode === 'add_point' && onAddPointFromMap) {
          const {sx, sy} = getSvgCoords(e.clientX, e.clientY);
          const w = screenToWorld(sx, sy);
          onAddPointFromMap({x: Number(w.x.toFixed(4)), y: Number(w.y.toFixed(4))});
          setInteractionMode('pan');
        } else if (interactionMode === 'add_known_point' && gisKnownPointMode) {
          const {sx, sy} = getSvgCoords(e.clientX, e.clientY);
          const w = screenToWorld(sx, sy);
          const xVal = Number(w.x.toFixed(3));
          const yVal = Number(w.y.toFixed(3));
          const geo = planeRectToLatLon(xVal, yVal, zone);
          setSelectedPtId(null);
          setSelectedGisFeat(null);
          setTapKnownPtDraft({
            x: xVal,
            y: yVal,
            name: suggestNextKnownPointName(),
            z: '0.000',
            code: '既知点',
            lat: Number.isFinite(geo.lat) ? geo.lat : undefined,
            lon: Number.isFinite(geo.lon) ? geo.lon : undefined,
          });
        } else if (interactionMode === 'place_structure' && onPlaceStructure) {
          const {sx, sy} = getSvgCoords(e.clientX, e.clientY);
          const w = screenToWorld(sx, sy);
          onPlaceStructure({
            kind: structureKindDraft,
            x: Number(w.x.toFixed(4)),
            y: Number(w.y.toFixed(4)),
            topZ: planeTableOnly ? 0 : station.stationZ,
          });
          setInteractionMode('pan');
        } else if (interactionMode === 'draw_rect' && onAddCadPolyline) {
          const {sx, sy} = getSvgCoords(e.clientX, e.clientY);
          const w = screenToWorld(sx, sy);
          handleRectVertexPick({
            x: Number(w.x.toFixed(4)),
            y: Number(w.y.toFixed(4)),
          });
        }
      }
      wasMultiTouchRef.current = false;
      setDragStart(null);
    }
  };

  const handleWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.18 : 0.85;
    setPixelsPerMeter((p) => Math.max(0.001, Math.min(120, p * factor)));
  };

  // Compute Web Mercator background tiles aligned to JGD2011 Plane Rectangular zone
  const mapOption =
    BACKGROUND_MAP_OPTIONS.find((m) => m.id === backgroundMap) ?? BACKGROUND_MAP_OPTIONS[0];

  const backgroundTiles = useMemo(() => {
    if (backgroundMap === 'grid') return [];

    const centerGeo = planeRectToLatLon(center.cy, center.cx, zone);
    if (!Number.isFinite(centerGeo.lat) || !Number.isFinite(centerGeo.lon)) return [];

    const idealZoomFloat = Math.log2(
      156543.03392 * Math.cos((centerGeo.lat * Math.PI) / 180) * pixelsPerMeter
    );
    let zoom = Math.max(5, Math.min(mapOption.maxZoom, Math.round(idealZoomFloat)));

    const swWorld = {
      x: center.cy - viewHeight / 2 / pixelsPerMeter,
      y: center.cx - viewWidth / 2 / pixelsPerMeter,
    };
    const neWorld = {
      x: center.cy + viewHeight / 2 / pixelsPerMeter,
      y: center.cx + viewWidth / 2 / pixelsPerMeter,
    };
    const nwGeo = planeRectToLatLon(neWorld.x, swWorld.y, zone);
    const seGeo = planeRectToLatLon(swWorld.x, neWorld.y, zone);

    // Ensure at most 25 tiles per render
    while (zoom > 5) {
      const tNW = latLonToTile(nwGeo.lat, nwGeo.lon, zoom);
      const tSE = latLonToTile(seGeo.lat, seGeo.lon, zoom);
      const count = (Math.abs(tSE.tx - tNW.tx) + 1) * (Math.abs(tSE.ty - tNW.ty) + 1);
      if (count <= 25) break;
      zoom--;
    }

    const tNW = latLonToTile(nwGeo.lat, nwGeo.lon, zoom);
    const tSE = latLonToTile(seGeo.lat, seGeo.lon, zoom);
    const nTiles = Math.pow(2, zoom);

    const minTx = Math.max(0, Math.min(tNW.tx, tSE.tx) - 1);
    const maxTx = Math.min(nTiles - 1, Math.max(tNW.tx, tSE.tx) + 1);
    const minTy = Math.max(0, Math.min(tNW.ty, tSE.ty) - 1);
    const maxTy = Math.min(nTiles - 1, Math.max(tNW.ty, tSE.ty) + 1);

    const tiles: Array<{
      key: string;
      url: string;
      sx: number;
      sy: number;
      w: number;
      h: number;
    }> = [];

    for (let tx = minTx; tx <= maxTx; tx++) {
      for (let ty = minTy; ty <= maxTy; ty++) {
        const url = buildBgTileUrl(backgroundMap, zoom, tx, ty);
        if (!url) continue;
        const geoNW = tileToLatLon(tx, ty, zoom);
        const geoSE = tileToLatLon(tx + 1, ty + 1, zoom);
        const prNW = latLonToPlaneRect(geoNW.lat, geoNW.lon, zone);
        const prSE = latLonToPlaneRect(geoSE.lat, geoSE.lon, zone);
        const sNW = {
          sx: viewWidth / 2 + (prNW.y - center.cx) * pixelsPerMeter,
          sy: viewHeight / 2 - (prNW.x - center.cy) * pixelsPerMeter,
        };
        const sSE = {
          sx: viewWidth / 2 + (prSE.y - center.cx) * pixelsPerMeter,
          sy: viewHeight / 2 - (prSE.x - center.cy) * pixelsPerMeter,
        };
        tiles.push({
          key: `${backgroundMap}_${zoom}_${tx}_${ty}`,
          url,
          sx: sNW.sx,
          sy: sNW.sy,
          w: Math.max(1, sSE.sx - sNW.sx + 0.8),
          h: Math.max(1, sSE.sy - sNW.sy + 0.8),
        });
      }
    }
    return tiles;
  }, [backgroundMap, mapOption.maxZoom, center, pixelsPerMeter, zone, viewWidth, viewHeight]);

  // Resolve visible background tiles via IndexedDB offline cache (+ auto-save while online)
  useEffect(() => {
    if (backgroundTiles.length === 0) return;
    let cancelled = false;
    const uncached = backgroundTiles.filter((t) => !getSyncCachedTileSrc(t.key));
    if (uncached.length === 0) return;

    Promise.all(
      uncached.map((t) => resolveMapTileSrc(t.key, t.url))
    ).then((results) => {
      if (!cancelled && results.some(Boolean)) {
        setTileCacheTick((v) => v + 1);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [backgroundTiles, isOnline]);

  const gridStep = useMemo(() => niceGridStep(85 / pixelsPerMeter), [pixelsPerMeter]);

  const gridLines = useMemo(() => {
    const minWorld = screenToWorld(0, viewHeight);
    const maxWorld = screenToWorld(viewWidth, 0);
    const xStart = Math.floor(minWorld.x / gridStep) * gridStep;
    const xEnd = Math.ceil(maxWorld.x / gridStep) * gridStep;
    const yStart = Math.floor(minWorld.y / gridStep) * gridStep;
    const yEnd = Math.ceil(maxWorld.y / gridStep) * gridStep;

    const xLines: number[] = [];
    for (let x = xStart; x <= xEnd && xLines.length < 40; x += gridStep) xLines.push(x);
    const yLines: number[] = [];
    for (let y = yStart; y <= yEnd && yLines.length < 40; y += gridStep) yLines.push(y);
    return {xLines, yLines};
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [center, pixelsPerMeter, gridStep, viewWidth, viewHeight]);

  const pointMap = useMemo(() => {
    const map = new Map<string, SurveyPoint>();
    points.forEach((p) => map.set(p.id, p));
    return map;
  }, [points]);

  const stationScreen = worldToScreen(station.stationX, station.stationY);
  const bsScreen =
    station.backsightX !== undefined && station.backsightY !== undefined
      ? worldToScreen(station.backsightX, station.backsightY)
      : null;

  const f1Ha =
    telemetry.face === 1 ? telemetry.haRad : normalizeRad(telemetry.haRad - Math.PI);
  const liveAz = normalizeRad(f1Ha + station.backsightZeroOffsetRad);
  const rayDist = Math.max(8, telemetry.hd || 25);
  const rayEndWorld = {
    x: station.stationX + rayDist * Math.cos(liveAz),
    y: station.stationY + rayDist * Math.sin(liveAz),
  };
  const rayEndScreen = worldToScreen(rayEndWorld.x, rayEndWorld.y);
  const prismScreen = worldToScreen(simPrism.x, simPrism.y);
  const stakeTargetPt = stakeoutTargetId ? pointMap.get(stakeoutTargetId) ?? null : null;
  const stakeTargetScreen = stakeTargetPt
    ? worldToScreen(stakeTargetPt.x, stakeTargetPt.y)
    : null;
  const curPrismWorld =
    telemetry.hd > 0.01
      ? {
          x: station.stationX + telemetry.hd * Math.cos(liveAz),
          y: station.stationY + telemetry.hd * Math.sin(liveAz),
        }
      : isSimulator
      ? simPrism
      : null;
  const curPrismScreen = curPrismWorld ? worldToScreen(curPrismWorld.x, curPrismWorld.y) : null;
  const gpsScreen = gpsEnabled && gpsState ? worldToScreen(gpsState.x, gpsState.y) : null;

  // PMTiles visible tile calculation & async raster/vector tile fetching
  const activePmtilesLayers = useMemo(
    () => gisLayers.filter((l) => l.visible && l.kind === 'pmtiles' && l.pmtilesMeta),
    [gisLayers]
  );

  const pmtilesRenderData = useMemo(() => {
    void pmtileRev;
    if (activePmtilesLayers.length === 0) {
      return {
        rasterTiles: [] as Array<{
          key: string;
          url: string;
          sx: number;
          sy: number;
          w: number;
          h: number;
          opacity: number;
        }>,
        vectorFeatures: [] as Array<{layer: GisLayer; feature: GisFeatureItem}>,
        pendingTasks: [] as Array<() => Promise<unknown>>,
      };
    }

    const centerGeo = planeRectToLatLon(center.cy, center.cx, zone);
    if (!Number.isFinite(centerGeo.lat) || !Number.isFinite(centerGeo.lon)) {
      return {rasterTiles: [], vectorFeatures: [], pendingTasks: []};
    }

    const idealZoomFloat = Math.log2(
      156543.03392 * Math.cos((centerGeo.lat * Math.PI) / 180) * pixelsPerMeter
    );

    const swWorld = {
      x: center.cy - viewHeight / 2 / pixelsPerMeter,
      y: center.cx - viewWidth / 2 / pixelsPerMeter,
    };
    const neWorld = {
      x: center.cy + viewHeight / 2 / pixelsPerMeter,
      y: center.cx + viewWidth / 2 / pixelsPerMeter,
    };
    const nwGeo = planeRectToLatLon(neWorld.x, swWorld.y, zone);
    const seGeo = planeRectToLatLon(swWorld.x, neWorld.y, zone);

    const rasterTiles: Array<{
      key: string;
      url: string;
      sx: number;
      sy: number;
      w: number;
      h: number;
      opacity: number;
    }> = [];
    const vectorFeatures: Array<{layer: GisLayer; feature: GisFeatureItem}> = [];
    const pendingTasks: Array<() => Promise<unknown>> = [];
    const seenVectorIds = new Set<string>();

    for (const layer of activePmtilesLayers) {
      const meta = layer.pmtilesMeta!;
      let z = Math.max(meta.minZoom, Math.min(meta.maxZoom, Math.round(idealZoomFloat)));
      while (z > meta.minZoom) {
        const tNW = latLonToTile(nwGeo.lat, nwGeo.lon, z);
        const tSE = latLonToTile(seGeo.lat, seGeo.lon, z);
        const count = (Math.abs(tSE.tx - tNW.tx) + 1) * (Math.abs(tSE.ty - tNW.ty) + 1);
        if (count <= 20) break;
        z--;
      }

      const tNW = latLonToTile(nwGeo.lat, nwGeo.lon, z);
      const tSE = latLonToTile(seGeo.lat, seGeo.lon, z);
      const nTiles = Math.pow(2, z);
      const minTx = Math.max(0, Math.min(tNW.tx, tSE.tx));
      const maxTx = Math.min(nTiles - 1, Math.max(tNW.tx, tSE.tx));
      const minTy = Math.max(0, Math.min(tNW.ty, tSE.ty));
      const maxTy = Math.min(nTiles - 1, Math.max(tNW.ty, tSE.ty));

      for (let tx = minTx; tx <= maxTx; tx++) {
        for (let ty = minTy; ty <= maxTy; ty++) {
          if (meta.tileType === 'mvt') {
            const cached = getCachedVectorTileFeatures(layer.id, z, tx, ty, zone);
            if (cached !== undefined) {
              for (const f of cached) {
                if (!seenVectorIds.has(f.id)) {
                  seenVectorIds.add(f.id);
                  vectorFeatures.push({layer, feature: f});
                }
              }
            } else {
              pendingTasks.push(() => fetchPmtilesVectorTile(layer, z, tx, ty, zone));
            }
          } else {
            const cachedUrl = getCachedRasterTileUrl(layer.id, z, tx, ty);
            if (cachedUrl !== undefined) {
              if (cachedUrl) {
                const geoNW = tileToLatLon(tx, ty, z);
                const geoSE = tileToLatLon(tx + 1, ty + 1, z);
                const prNW = latLonToPlaneRect(geoNW.lat, geoNW.lon, zone);
                const prSE = latLonToPlaneRect(geoSE.lat, geoSE.lon, zone);
                const sNW = {
                  sx: viewWidth / 2 + (prNW.y - center.cx) * pixelsPerMeter,
                  sy: viewHeight / 2 - (prNW.x - center.cy) * pixelsPerMeter,
                };
                const sSE = {
                  sx: viewWidth / 2 + (prSE.y - center.cx) * pixelsPerMeter,
                  sy: viewHeight / 2 - (prSE.x - center.cy) * pixelsPerMeter,
                };
                rasterTiles.push({
                  key: `pm_${layer.id}_${z}_${tx}_${ty}`,
                  url: cachedUrl,
                  sx: sNW.sx,
                  sy: sNW.sy,
                  w: Math.max(1, sSE.sx - sNW.sx + 0.8),
                  h: Math.max(1, sSE.sy - sNW.sy + 0.8),
                  opacity: layer.opacity,
                });
              }
            } else {
              pendingTasks.push(() => fetchPmtilesRasterTile(layer, z, tx, ty));
            }
          }
        }
      }
    }

    return {rasterTiles, vectorFeatures, pendingTasks};
  }, [activePmtilesLayers, center, pixelsPerMeter, zone, viewWidth, viewHeight, pmtileRev]);

  useEffect(() => {
    if (pmtilesRenderData.pendingTasks.length === 0) return;
    let cancelled = false;
    Promise.all(pmtilesRenderData.pendingTasks.map((fn) => fn())).then(() => {
      if (!cancelled) {
        setPmtileRev((r) => r + 1);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [pmtilesRenderData.pendingTasks]);

  const overlayScreen = mapOverlay
    ? worldToScreen(mapOverlay.centerX, mapOverlay.centerY)
    : null;
  const overlayW = mapOverlay ? 600 * mapOverlay.metersPerPixel * pixelsPerMeter : 0;
  const overlayH = mapOverlay ? 450 * mapOverlay.metersPerPixel * pixelsPerMeter : 0;

  const selectedPt = points.find((p) => p.id === selectedPtId) ?? null;

  // Unified CAD Label Collision Avoidance & Smart Multi-Quadrant Placement
  const cadLabelLayout = useMemo(() => {
    const toScr = (xNorth: number, yEast: number) => ({
      sx: viewWidth / 2 + (yEast - center.cx) * pixelsPerMeter,
      sy: viewHeight / 2 - (xNorth - center.cy) * pixelsPerMeter,
    });

    const items: CadLabelCandidateInput[] = [];
    const markerObstacles: CadObstacleRect[] = [];
    const extraObstacles: CadObstacleRect[] = [];

    // 1. Survey points + marker obstacles
    for (const pt of points) {
      const {sx, sy} = toScr(pt.x, pt.y);
      if (sx < -60 || sx > viewWidth + 60 || sy < -60 || sy > viewHeight + 60) {
        continue;
      }
      const isHighlightedSt = pt.id === highlightStationId;
      const isHighlightedBs = pt.id === highlightBacksightId;
      const isHighlightedRes = highlightResectionIds?.includes(pt.id) ?? false;
      const isStation = isHighlightedSt || pt.name === station.stationName;
      const isStakeoutTarget = pt.id === stakeoutTargetId;
      const isSelected = pt.id === selectedPtId;
      const draftOrderIdx = draftLineIds.indexOf(pt.id);
      const cadOrderIdx = cadActivePointIds.indexOf(pt.id);
      const activeOrderNum =
        draftOrderIdx >= 0 ? draftOrderIdx + 1 : cadOrderIdx >= 0 ? cadOrderIdx + 1 : 0;
      const isLastObserved =
        !isStation &&
        (lastObservedName
          ? pt.name === lastObservedName
          : observations[0]?.targetName === pt.name);
      const ptPhotoCount = photos.filter(
        (ph) => ph.pointId === pt.id || ph.pointName === pt.name
      ).length;

      const markerR =
        isHighlightedSt || isHighlightedBs
          ? 16
          : isStakeoutTarget
          ? 16
          : isSelected || activeOrderNum > 0
          ? 14
          : isStation
          ? 10
          : 7.5;

      markerObstacles.push({
        x1: sx - markerR - 1,
        y1: sy - markerR - 1,
        x2: sx + markerR + 1,
        y2: sy + markerR + 1,
      });
      if (activeOrderNum > 0) {
        markerObstacles.push({
          x1: sx - 19,
          y1: sy - 20,
          x2: sx - 3,
          y2: sy - 4,
        });
      }
      if (ptPhotoCount > 0) {
        markerObstacles.push({
          x1: sx - 19,
          y1: sy + 5,
          x2: sx - 3,
          y2: sy + 21,
        });
      }

      if (showPointLabels || isHighlightedSt || isHighlightedBs) {
        const badgeText = isHighlightedSt ? '器械点' : isHighlightedBs ? '後視点' : undefined;
        const priority =
          isSelected || isStakeoutTarget || isHighlightedSt || isHighlightedBs
            ? 100
            : isStation || isLastObserved || activeOrderNum > 0
            ? 85
            : pt.type === 'control' || pt.type === 'backsight' || isHighlightedRes
            ? 70
            : 50;
        const alwaysShow =
          isSelected ||
          isStakeoutTarget ||
          isHighlightedSt ||
          isHighlightedBs ||
          isStation ||
          isLastObserved;
        const baseSize = compactLabelSize ? 10.5 : 12;
        const fontSize =
          isLastObserved || isStation || isStakeoutTarget || isSelected
            ? baseSize + 1.5
            : baseSize;
        const fontWeight =
          isLastObserved || isStation || isStakeoutTarget || isSelected ? 900 : 800;
        const fill = pt.staked
          ? '#047857'
          : isStakeoutTarget
          ? '#C2410C'
          : isStation || isLastObserved
          ? '#92400E'
          : '#0F172A';

        items.push({
          id: `pt_${pt.id}`,
          kind: 'point',
          text: showPointLabels ? pt.name : '',
          badgeText,
          sx,
          sy,
          markerRadius: markerR,
          priority,
          alwaysShow,
          fontSize,
          fontWeight,
          fill,
          badgeFill: isHighlightedBs ? '#047857' : '#92400E',
          badgeBg: isHighlightedBs ? '#D1FAE5' : '#FEF08A',
        });
      }
    }

    // 2. Structures + obstacles
    for (const st of structures) {
      const {sx, sy} = toScr(st.x, st.y);
      if (sx < -70 || sx > viewWidth + 70 || sy < -70 || sy > viewHeight + 70) {
        continue;
      }
      markerObstacles.push({
        x1: sx - 12,
        y1: sy - 10,
        x2: sx + 12,
        y2: sy + 10,
      });
      if (showPointLabels) {
        const shortBadge =
          st.kind === 'gutter_u'
            ? 'U側溝'
            : st.kind === 'gutter_l'
            ? 'L側溝'
            : st.kind === 'catch_basin'
            ? '溜桝'
            : st.kind === 'cb'
            ? 'CB'
            : '人孔';
        items.push({
          id: `st_${st.id}`,
          kind: 'structure',
          text: st.label || shortBadge,
          sx,
          sy,
          markerRadius: 11,
          priority: 60,
          fontSize: compactLabelSize ? 9.5 : 10.5,
          fontWeight: 900,
          fill: interactionMode === 'delete_item' ? '#B91C1C' : '#92400E',
        });
      }
    }

    // 3. GIS point features + obstacles
    for (const gl of gisLayers) {
      if (!gl.visible || gl.features.length === 0) continue;
      for (const feat of gl.features) {
        if (feat.geometryType !== 'Point') continue;
        const {sx, sy} = toScr(feat.anchor.x, feat.anchor.y);
        if (sx < -40 || sx > viewWidth + 40 || sy < -40 || sy > viewHeight + 40) {
          continue;
        }
        markerObstacles.push({
          x1: sx - 7,
          y1: sy - 7,
          x2: sx + 7,
          y2: sy + 7,
        });
        const showGisLabel =
          showPointLabels && (pixelsPerMeter >= 0.4 || gl.features.length <= 60);
        if (showGisLabel) {
          const isSelGis = selectedGisFeat?.id === feat.id;
          items.push({
            id: `gis_${feat.id}`,
            kind: 'gis',
            text: feat.name,
            sx,
            sy,
            markerRadius: 7,
            priority: isSelGis ? 95 : 30,
            alwaysShow: isSelGis,
            fontSize: compactLabelSize ? 9.5 : 10.5,
            fontWeight: 800,
            fill: gl.color,
          });
        }
      }
    }

    // 4. Text memo boxes as obstacles
    for (const memo of memos) {
      if ((memo.strokes && memo.strokes.length > 0) || !memo.text.trim()) continue;
      const ms = toScr(memo.x, memo.y);
      if (ms.sx < -80 || ms.sx > viewWidth + 80 || ms.sy < -60 || ms.sy > viewHeight + 60) {
        continue;
      }
      const boxW = Math.min(170, Math.max(54, memo.text.length * 10 + 18));
      extraObstacles.push({
        x1: ms.sx - boxW / 2 - 2,
        y1: ms.sy - 24,
        x2: ms.sx + boxW / 2 + 2,
        y2: ms.sy + 4,
        softPenalty: 35,
      });
    }

    // 5. Simulator prism & floating UI HUD soft avoidance zones
    if (isSimulator) {
      const ps = toScr(simPrism.x, simPrism.y);
      markerObstacles.push({
        x1: ps.sx - 14,
        y1: ps.sy - 14,
        x2: ps.sx + 14,
        y2: ps.sy + 14,
      });
    }
    extraObstacles.push(
      {x1: Math.max(0, viewWidth - 44), y1: 4, x2: viewWidth - 4, y2: 44, softPenalty: 30},
      {
        x1: Math.max(0, viewWidth - 92),
        y1: Math.max(0, viewHeight - 135),
        x2: viewWidth,
        y2: viewHeight,
        softPenalty: 20,
      },
      {x1: 0, y1: Math.max(0, viewHeight - 30), x2: viewWidth, y2: viewHeight, softPenalty: 35}
    );
    if (cadPalette && !hideFloatingCadButton) {
      extraObstacles.push({x1: 4, y1: 4, x2: 58, y2: 60, softPenalty: 25});
    }

    return computeCadLabelLayout({
      items,
      viewWidth,
      viewHeight,
      markerObstacles,
      extraObstacles,
      avoidOverlap: avoidLabelOverlap,
    });
  }, [
    points,
    structures,
    gisLayers,
    memos,
    viewWidth,
    viewHeight,
    center.cx,
    center.cy,
    pixelsPerMeter,
    highlightStationId,
    highlightBacksightId,
    highlightResectionIds,
    station.stationName,
    stakeoutTargetId,
    selectedPtId,
    draftLineIds,
    cadActivePointIds,
    lastObservedName,
    observations,
    photos,
    showPointLabels,
    compactLabelSize,
    interactionMode,
    selectedGisFeat?.id,
    isSimulator,
    simPrism.x,
    simPrism.y,
    cadPalette,
    hideFloatingCadButton,
    avoidLabelOverlap,
  ]);

  const lineStroke = (style: LineStyleType, customColor?: string) => {
    switch (style) {
      case 'boundary':
        return {stroke: customColor || '#DC2626', width: 2.4, dash: undefined};
      case 'center':
        return {stroke: customColor || '#00529B', width: 2.0, dash: '8 4 2 4'};
      case 'road':
        return {stroke: customColor || '#475569', width: 2.0, dash: undefined};
      case 'structure':
        return {stroke: customColor || '#D97706', width: 2.0, dash: undefined};
    }
  };

  const renderLineColorPicker = (
    currentColor: string | null,
    onPick: (c: string | null) => void,
    compact = false
  ) => (
    <div className="flex flex-wrap items-center gap-1" role="group" aria-label="結線カラー選択">
      <button
        type="button"
        onClick={() => onPick(null)}
        className={`h-6 px-1.5 rounded-md border text-[10px] font-bold whitespace-nowrap ${
          currentColor === null
            ? 'bg-slate-900 border-slate-950 text-[#FEF08A]'
            : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-100'
        }`}
        title="線種の標準色を使用"
      >
        標準
      </button>
      {LINE_COLOR_PRESETS.map((preset) => {
        const selected = currentColor === preset.hex;
        return (
          <button
            key={preset.hex}
            type="button"
            onClick={() => onPick(preset.hex)}
            aria-label={`線色: ${preset.label}`}
            title={preset.label}
            style={{backgroundColor: preset.hex}}
            className={`${compact ? 'w-5 h-5' : 'w-6 h-6'} rounded-md ${preset.swatchClass} border ${
              selected
                ? 'border-slate-950 ring-2 ring-slate-900 ring-offset-1'
                : 'border-white/80 opacity-85 hover:opacity-100'
            }`}
          />
        );
      })}
    </div>
  );

  const commitDraftLine = (closePolygon = false) => {
    if (draftLineIds.length >= 2) {
      const styleNames: Record<LineStyleType, string> = {
        boundary: '境界線',
        road: '道路線',
        center: '中心線',
        structure: '構造物',
      };
      const pointIds =
        closePolygon && draftLineIds.length >= 3 && draftLineIds[draftLineIds.length - 1] !== draftLineIds[0]
          ? [...draftLineIds, draftLineIds[0]]
          : draftLineIds;
      onAddLine?.({
        name: `${styleNames[draftLineStyle]}_${lines.length + 1}`,
        style: draftLineStyle,
        color: effectiveLineColor ?? undefined,
        pointIds,
      });
    }
    setDraftLineIds([]);
    setInteractionMode('pan');
  };

  const isPhoto = backgroundMap === 'gsi_photo';

  const triggerTurnToPoint = (pt: SurveyPoint) => {
    if (!onTurnToPoint) return;
    const {azimuthRad, hd} = calcAzimuthAndDist(
      station.stationX,
      station.stationY,
      station.stationZ,
      pt.x,
      pt.y,
      pt.z
    );
    if (slewTimerRef.current) {
      window.clearTimeout(slewTimerRef.current);
    }
    if (hd < 0.001) {
      setSlewFeedback(`${pt.name} は現在器械点と同じ位置です`);
    } else {
      onTurnToPoint(pt);
      const targetHa = normalizeRad(azimuthRad - station.backsightZeroOffsetRad);
      setSlewFeedback(
        `TS旋回 → ${pt.name} (HA ${formatDMS(targetHa)} / HD ${hd.toFixed(3)}m)`
      );
    }
    slewTimerRef.current = window.setTimeout(() => setSlewFeedback(null), 3200);
  };

  const selectedPtObs = useMemo(() => {
    if (!selectedPt || observations.length === 0) return null;
    return observations.find((o) => o.targetName === selectedPt.name) ?? null;
  }, [selectedPt, observations]);

  const effectiveExpanded = isExpanded || internalExpanded;
  const handleExpandToggle = () => {
    if (onToggleExpand) {
      onToggleExpand();
    } else {
      setInternalExpanded((v) => !v);
    }
  };

  return (
    <div
      className={`relative flex flex-col border border-slate-300 bg-white overflow-hidden ${
        effectiveExpanded
          ? 'fixed inset-0 z-50 rounded-none'
          : `rounded-lg ${className}`
      }`}
    >
      {/* SVG Canvas (constant size; top menu & GIS drawer float inside so minimizing never shifts layout) */}
      <div
        ref={canvasWrapRef}
        className="relative flex-1 min-h-[180px] bg-[#F6F5F0] touch-none select-none overflow-hidden"
      >
        {/* Consolidated Minimizable Top Map Menu + Layer Drawer */}
        <div className="absolute top-0 left-0 right-0 z-30 pointer-events-none flex flex-col">
          <div className="relative pointer-events-auto touch-auto select-text">
            {mapControlsCollapsed ? (
              <div className="flex items-center justify-between gap-2 px-2 py-1 border-b border-amber-200 bg-[#F6F5F0]/95 shadow-sm">
                <div className="min-w-0 flex items-center gap-1.5 text-[11px] font-bold text-slate-700 truncate">
                  <span className="truncate">{mapOption.label}</span>
                  <span aria-hidden="true" className="text-slate-400">·</span>
                  <span className="font-mono tabular-nums shrink-0">{points.length}点</span>
                  {gpsEnabled && (
                    <>
                      <span aria-hidden="true" className="text-slate-400">·</span>
                      <span className="text-sky-700 font-extrabold shrink-0">GPS中</span>
                    </>
                  )}
                  {interactionMode !== 'pan' && (
                    <>
                      <span aria-hidden="true" className="text-slate-400">·</span>
                      <button
                        type="button"
                        onClick={() => setInteractionMode('pan')}
                        className="px-1.5 py-0.5 rounded bg-amber-100 border border-amber-300 text-amber-900 text-[10px] font-extrabold shrink-0"
                        title="移動モードへ戻る"
                      >
                        {interactionMode === 'add_known_point'
                          ? 'GISから座標登録 ×'
                          : interactionMode === 'turn_ts'
                          ? 'TS旋回 ×'
                          : '操作解除 ×'}
                      </button>
                    </>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setMapControlsCollapsed(false)}
                  aria-label="図面メニューを開く"
                  className="h-6 px-2 rounded-md bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 text-[10.5px] font-extrabold flex items-center gap-1 whitespace-nowrap shrink-0"
                >
                  <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                  <span>メニュー</span>
                </button>
              </div>
            ) : (
              <div className="px-2 py-1 border-b border-amber-200 bg-[#F6F5F0]/95 shadow-sm">
                <div className="flex flex-wrap items-center gap-1">
                  {!hideTopToolbar && gisKnownPointMode && onPromoteGisFeature && (
                    <button
                      type="button"
                      onClick={() =>
                        setInteractionMode((m) =>
                          m === 'add_known_point' ? 'pan' : 'add_known_point'
                        )
                      }
                      className={`h-7 px-2 rounded-md border text-[11px] font-bold flex items-center gap-1 whitespace-nowrap shrink-0 ${
                        interactionMode === 'add_known_point'
                          ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 shadow-xs'
                          : 'bg-white border-amber-300 text-slate-800 hover:bg-[#FEF9C3]'
                      }`}
                    >
                      <LocateFixed className="w-3.5 h-3.5 text-[#B45309] shrink-0" />
                      <span>GISから座標登録</span>
                    </button>
                  )}

                  {!hideTopToolbar &&
                    !gisKnownPointMode &&
                    (onTurnToPoint || (!compactToolbar && (showLineDrawTool || isSimulator))) && (
                      <div className="flex items-center gap-1 shrink-0">
                        {onTurnToPoint && (
                          <button
                            type="button"
                            onClick={() =>
                              setInteractionMode((m) => (m === 'turn_ts' ? 'pan' : 'turn_ts'))
                            }
                            className={`h-7 px-2 rounded-md border text-[11px] font-bold flex items-center gap-1 whitespace-nowrap ${
                              interactionMode === 'turn_ts'
                                ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 shadow-xs'
                                : 'bg-white border-amber-300 text-slate-700 hover:bg-amber-50'
                            }`}
                          >
                            <IconCadTsSlew className="w-3.5 h-3.5 shrink-0" />
                            <span>TS旋回</span>
                          </button>
                        )}

                        {!compactToolbar && showLineDrawTool && (
                          <button
                            type="button"
                            onClick={() => {
                              if (interactionMode === 'draw_line') {
                                setDraftLineIds([]);
                                setInteractionMode('pan');
                              } else {
                                setInteractionMode('draw_line');
                                setDraftLineIds([]);
                              }
                            }}
                            className={`h-7 px-2 rounded-md border text-[11px] font-bold flex items-center gap-1 whitespace-nowrap ${
                              interactionMode === 'draw_line'
                                ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                                : 'bg-white border-amber-300 text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            <GitCommitHorizontal className="w-3.5 h-3.5 shrink-0" />
                            <span>結線</span>
                          </button>
                        )}

                        {!compactToolbar && isSimulator && (
                          <button
                            type="button"
                            onClick={() =>
                              setInteractionMode((m) => (m === 'move_prism' ? 'pan' : 'move_prism'))
                            }
                            className={`h-7 px-2 rounded-md border text-[11px] font-bold flex items-center gap-1 whitespace-nowrap ${
                              interactionMode === 'move_prism'
                                ? 'bg-amber-600 border-amber-700 text-white'
                                : 'bg-white border-amber-300 text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            <LocateFixed className="w-3.5 h-3.5 shrink-0" />
                            <span>プリズム</span>
                          </button>
                        )}
                      </div>
                    )}

                  {/* View Navigation (Fit All / Station / Labels) */}
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={fitAll}
                      title="全体表示"
                      className="h-7 px-1.5 rounded-md border border-amber-300 bg-white hover:bg-[#FEF9C3] text-[11px] font-bold text-slate-800 flex items-center gap-1 whitespace-nowrap shrink-0"
                    >
                      <IconFitAllColor className="w-3.5 h-3.5 shrink-0" />
                      <span>全体</span>
                    </button>
                    {!planeTableOnly && !gisKnownPointMode && (
                      <button
                        type="button"
                        onClick={centerOnStation}
                        title="現在の器械点へズーム"
                        className="h-7 px-1.5 rounded-md border border-amber-300 bg-white hover:bg-[#FEF9C3] text-[11px] font-bold text-slate-800 flex items-center gap-1 whitespace-nowrap shrink-0"
                      >
                        <IconCenterStationColor className="w-3.5 h-3.5 shrink-0" />
                        <span>器械点</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleTogglePointLabels}
                      title={showPointLabels ? '点名を非表示にする' : '点名を表示する'}
                      aria-label="点名表示切替"
                      aria-pressed={showPointLabels}
                      className={`h-7 px-1.5 rounded-md border text-[11px] font-bold flex items-center gap-1 whitespace-nowrap shrink-0 ${
                        showPointLabels
                          ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                          : 'bg-white border-amber-300 text-slate-600 hover:bg-[#FEF9C3]'
                      }`}
                    >
                      {showPointLabels ? (
                        <Eye className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <EyeOff className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                      )}
                      <span>点名</span>
                    </button>
                  </div>

                  {/* Background Map Selector */}
                  {onChangeBackgroundMap && (
                    <select
                      aria-label="背景地図の種類"
                      value={backgroundMap}
                      onChange={(e) => onChangeBackgroundMap(e.target.value as BackgroundMapType)}
                      className="h-7 px-1.5 rounded-md border border-slate-300 bg-white text-[11px] font-bold text-slate-800 max-w-[122px] shrink-0"
                    >
                      {BACKGROUND_MAP_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  )}

                  {/* Quick Jump to Point */}
                  {!hideTopToolbar && points.length > 0 && (
                    <select
                      aria-label="座標点へジャンプ"
                      value=""
                      onChange={(e) => {
                        const pt = points.find((p) => p.id === e.target.value);
                        if (pt) jumpToPoint(pt);
                      }}
                      className="h-7 max-w-[92px] px-1.5 rounded-md border border-slate-300 bg-white text-[11px] font-bold text-slate-700 shrink-0"
                    >
                      <option value="">座標へ…</option>
                      {points.slice(0, 100).map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  )}

                  {!hideTopToolbar && onOpenPointVisibility && (
                    <button
                      type="button"
                      onClick={onOpenPointVisibility}
                      title="図面・一覧に表示する座標点（接頭辞指定など）を選択"
                      className={`h-7 px-1.5 rounded-md border text-[11px] font-bold flex items-center gap-1 whitespace-nowrap shrink-0 ${
                        hiddenPointCount > 0
                          ? 'bg-amber-100 border-[#CA8A04] text-[#92400E]'
                          : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {hiddenPointCount > 0 ? (
                        <EyeOff className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <Eye className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span>
                        表示点 {points.length}
                        {typeof totalPointCount === 'number' && totalPointCount !== points.length
                          ? `/${totalPointCount}`
                          : ''}
                      </span>
                    </button>
                  )}

                  {!hideTopToolbar && showLayerTools && (
                    <button
                      type="button"
                      onClick={() => setShowLayerPanel((v) => !v)}
                      className={`h-7 px-1.5 rounded-md border text-[11px] font-bold flex items-center gap-1 whitespace-nowrap shrink-0 ${
                        showLayerPanel || mapOverlay?.visible || gisLayers.length > 0
                          ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                          : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <Layers className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {gisKnownPointMode ? 'GISレイヤ' : 'GIS/図面'}
                        {gisLayers.length > 0 ? `(${gisLayers.length})` : ''}
                      </span>
                    </button>
                  )}

                  {!hideTopToolbar && showLayerTools && !gisKnownPointMode && onOpenCamera && (
                    <button
                      type="button"
                      onClick={onOpenCamera}
                      className="h-7 px-1.5 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-bold flex items-center gap-1 whitespace-nowrap shrink-0"
                    >
                      <Camera className="w-3.5 h-3.5 shrink-0" />
                      <span>カメラ</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setMapControlsCollapsed(true);
                      setShowLayerPanel(false);
                    }}
                    aria-label="図面メニューを最小化"
                    title="図面メニューを最小化"
                    className="ml-auto h-7 px-2 rounded-md border border-amber-300 bg-white hover:bg-amber-50 text-slate-700 text-[11px] font-bold flex items-center gap-1 whitespace-nowrap shrink-0"
                  >
                    <ChevronUp className="w-3.5 h-3.5 shrink-0" />
                    <span>最小化</span>
                  </button>
                </div>
              </div>
            )}

            {/* LAYERS & GIS Overlay Drawer */}
            {showLayerTools && showLayerPanel && (
              <div className="absolute top-full left-0 right-0 z-40 px-3 py-2 bg-amber-50/98 border-b border-amber-200 text-xs space-y-2.5 max-h-[46vh] overflow-y-auto shadow-xl">
          <div className="flex items-center justify-between gap-2 pb-1 border-b border-amber-200">
            <span className="text-[11px] font-extrabold text-[#92400E] flex items-center gap-1">
              <Layers className="w-3.5 h-3.5 shrink-0" />
              <span>GISレイヤ・背景キャッシュ・図面重ね合わせ</span>
            </span>
            <button
              type="button"
              onClick={() => setShowLayerPanel(false)}
              className="h-6 px-2 rounded-md bg-white border border-amber-300 text-slate-700 text-[10.5px] font-bold flex items-center gap-1 shrink-0"
            >
              <X className="w-3 h-3" />
              <span>閉じる</span>
            </button>
          </div>
          <input
            ref={overlayFileRef}
            type="file"
            accept="image/*"
            onChange={handleOverlayFile}
            className="hidden"
          />
          <input
            ref={gisFileRef}
            type="file"
            onChange={handleGisFileChange}
            className="hidden"
          />

          {/* Offline Background Map Cache Section */}
          <div className="rounded-xl bg-white border border-amber-300 p-2.5 space-y-2 shadow-2xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-extrabold text-[#92400E]">
                <Download className="w-4 h-4 shrink-0" />
                <span>オフライン背景地図キャッシュ</span>
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                    isOnline
                      ? 'bg-emerald-100 text-emerald-700'
                      : 'bg-amber-200 text-amber-900'
                  }`}
                >
                  {isOnline ? 'オンライン' : 'オフライン'}
                </span>
              </div>
              <span className="font-mono text-[10.5px] font-bold text-slate-600">
                保存済 {offlineStats.count}枚 ({formatBytesCompact(offlineStats.totalBytes)})
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <label className="flex items-center gap-1.5 font-bold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={offlineAutoCache}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setOfflineAutoCache(next);
                    setAutoCacheEnabled(next);
                  }}
                  className="w-3.5 h-3.5 accent-[#CA8A04]"
                />
                <span>閲覧中タイルを自動保存</span>
              </label>

              <div className="flex items-center gap-1">
                {([250, 500, 1000] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    disabled={offlineDownloading}
                    onClick={() => setOfflineRadiusM(r)}
                    className={`px-2 py-0.5 rounded border text-[10.5px] font-bold ${
                      offlineRadiusM === r
                        ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                        : 'bg-slate-50 border-slate-300 text-slate-700'
                    }`}
                  >
                    {r >= 1000 ? '1km' : `${r}m`}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {backgroundMap === 'grid' ? (
                <div className="text-[11px] text-slate-500 font-bold">
                  ※ 現在「グリッド白紙」が選択されています。保存する背景地図（地理院/OSM）を選択してください。
                </div>
              ) : !offlineDownloading ? (
                <button
                  type="button"
                  disabled={!isOnline}
                  onClick={async () => {
                    const geo = planeRectToLatLon(center.cy, center.cx, zone);
                    const maxZ = MAX_TILE_ZOOM_BY_TYPE[backgroundMap] ?? 18;
                    const minZ = Math.max(10, maxZ - 4);
                    const est = estimatePrefetchTiles({
                      mapType: backgroundMap,
                      centerLat: geo.lat,
                      centerLon: geo.lon,
                      radiusMeters: offlineRadiusM,
                      minZoom: minZ,
                      maxZoom: maxZ,
                    });
                    if (est.length === 0) return;
                    const ctrl = new AbortController();
                    offlineAbortRef.current = ctrl;
                    setOfflineDownloading(true);
                    setOfflineNotice(null);
                    setOfflineProgress({
                      done: 0,
                      total: est.length,
                      downloaded: 0,
                      skipped: 0,
                      failed: 0,
                    });
                    const res = await prefetchTileArea({
                      mapType: backgroundMap,
                      centerLat: geo.lat,
                      centerLon: geo.lon,
                      radiusMeters: offlineRadiusM,
                      minZoom: minZ,
                      maxZoom: maxZ,
                      signal: ctrl.signal,
                      onProgress: (p) => setOfflineProgress(p),
                    });
                    setOfflineDownloading(false);
                    offlineAbortRef.current = null;
                    setTileCacheTick((t) => t + 1);
                    const stats = await getOfflineTileCacheStats();
                    setOfflineStats(stats);
                    setOfflineNotice(
                      ctrl.signal.aborted
                        ? `中断しました (新規保存 ${res.downloaded}枚)`
                        : `「${mapOption.label}」周辺(${offlineRadiusM >= 1000 ? '1km' : `${offlineRadiusM}m`})を保存: 新規 ${res.downloaded}枚 / 既存 ${res.skipped}枚`
                    );
                  }}
                  className="flex-1 min-h-[34px] px-2.5 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] disabled:opacity-45 border border-[#CA8A04] text-slate-950 font-extrabold flex items-center justify-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>
                    この周辺({offlineRadiusM >= 1000 ? '1km' : `${offlineRadiusM}m`})をオフライン保存
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => offlineAbortRef.current?.abort()}
                  className="flex-1 min-h-[34px] px-2.5 rounded-lg bg-red-600 text-white font-bold flex items-center justify-center gap-1"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>
                    保存中断 ({offlineProgress?.done ?? 0}/{offlineProgress?.total ?? 0})
                  </span>
                </button>
              )}

              {offlineStats.count > 0 && !offlineDownloading && (
                <button
                  type="button"
                  onClick={async () => {
                    await clearOfflineTileCache();
                    const stats = await getOfflineTileCacheStats();
                    setOfflineStats(stats);
                    setTileCacheTick((t) => t + 1);
                    setOfflineNotice('オフライン地図キャッシュを削除しました');
                  }}
                  className="min-h-[34px] px-2.5 rounded-lg bg-white hover:bg-red-50 border border-slate-300 text-red-600 font-bold"
                >
                  消去
                </button>
              )}
            </div>

            {offlineDownloading && offlineProgress && offlineProgress.total > 0 && (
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

            {offlineNotice && (
              <div className="px-2 py-1 rounded bg-emerald-50 border border-emerald-200 text-[10.5px] font-bold text-emerald-800">
                {offlineNotice}
              </div>
            )}
          </div>

          {/* GIS Import Bar (PMTiles / GeoJSON / CSV) */}
          {onAddGisLayer && (
            <div className="rounded-xl bg-white border border-amber-300 p-2.5 space-y-2 shadow-2xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-extrabold text-[#92400E]">
                  <Globe className="w-4 h-4 shrink-0" />
                  <span>GIS地図レイヤ取込 (第{zone}系へ自動変換)</span>
                </div>
                <div className="flex items-center gap-1 text-[10px] font-bold text-slate-600">
                  <span>CSV座標:</span>
                  <select
                    aria-label="CSV座標形式"
                    value={gisCsvCoordMode}
                    onChange={(e) => setGisCsvCoordMode(e.target.value as CsvCoordMode)}
                    className="h-6 px-1.5 rounded border border-slate-300 bg-slate-50 font-bold text-slate-800"
                  >
                    <option value="auto">自動判定</option>
                    <option value="wgs84">緯度経度 (WGS84)</option>
                    <option value="plane_rect">平面直角 (XY)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                <button
                  type="button"
                  disabled={gisLoading}
                  onClick={() => triggerGisFilePicker('pmtiles')}
                  className="min-h-[34px] px-2 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold flex items-center justify-center gap-1 disabled:opacity-50"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>PMTiles読込</span>
                </button>
                <button
                  type="button"
                  disabled={gisLoading}
                  onClick={() => triggerGisFilePicker('geojson')}
                  className="min-h-[34px] px-2 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold flex items-center justify-center gap-1 disabled:opacity-50"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>GeoJSON読込</span>
                </button>
                <button
                  type="button"
                  disabled={gisLoading}
                  onClick={() => triggerGisFilePicker('csv')}
                  className="min-h-[34px] px-2 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold flex items-center justify-center gap-1 disabled:opacity-50"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>GIS-CSV読込</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowPmtilesUrlBox((v) => !v)}
                  className="min-h-[34px] px-2 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 font-bold flex items-center justify-center gap-1"
                >
                  <Globe className="w-3.5 h-3.5 text-[#B45309]" />
                  <span>PMTiles URL</span>
                </button>
              </div>

              {showPmtilesUrlBox && (
                <div className="flex items-center gap-1.5 pt-1">
                  <input
                    type="url"
                    placeholder="https://example.com/tiles.pmtiles"
                    value={gisPmtilesUrlInput}
                    onChange={(e) => setGisPmtilesUrlInput(e.target.value)}
                    className="flex-1 h-8 px-2 rounded-lg border border-slate-300 bg-slate-50 font-mono text-[11px]"
                  />
                  <button
                    type="button"
                    disabled={gisLoading || !gisPmtilesUrlInput.trim()}
                    onClick={handleLoadPmtilesUrl}
                    className="h-8 px-3 rounded-lg bg-[#FACC15] border border-[#CA8A04] text-slate-950 font-extrabold disabled:opacity-50 shrink-0"
                  >
                    追加
                  </button>
                </div>
              )}

              {gisNotice && (
                <div className="px-2.5 py-1.5 rounded-lg bg-amber-100/80 border border-amber-300 text-[11px] font-bold text-[#92400E]">
                  {gisNotice}
                </div>
              )}

              {/* Loaded GIS Layers List */}
              {gisLayers.length > 0 && (
                <div className="space-y-1.5 pt-1 border-t border-slate-200">
                  <div className="text-[10.5px] font-bold text-slate-600">
                    GISレイヤ ({gisLayers.length}件) —{' '}
                    {gisKnownPointMode
                      ? '地図上の点・線・面をタップして既知点に登録できます'
                      : '地図上の点・線をタップして既知点/器械点/後視点に登録できます'}
                  </div>
                  {gisLayers.map((gl) => (
                    <div
                      key={gl.id}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className="w-3 h-3 rounded-full shrink-0 border border-white shadow-2xs"
                            style={{backgroundColor: gl.color}}
                          />
                          <span className="px-1.5 py-0.5 rounded bg-slate-200 text-slate-800 text-[10px] font-mono font-bold uppercase shrink-0">
                            {gl.kind === 'pmtiles'
                              ? `PMTiles(${gl.pmtilesMeta?.tileType === 'mvt' ? 'MVT' : 'IMG'})`
                              : gl.kind}
                          </span>
                          <span className="font-extrabold text-slate-900 truncate">{gl.name}</span>
                          {gl.features.length > 0 && (
                            <span className="text-[10px] text-slate-500 font-mono shrink-0">
                              ({gl.features.length}地物)
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateGisLayer?.(gl.id, {visible: !gl.visible})
                            }
                            className="h-7 px-2 rounded border border-slate-300 bg-white text-[10.5px] font-bold text-slate-700 flex items-center gap-1"
                          >
                            {gl.visible ? (
                              <Eye className="w-3 h-3 text-emerald-600" />
                            ) : (
                              <EyeOff className="w-3 h-3 text-slate-400" />
                            )}
                            <span>{gl.visible ? '表示' : '非表示'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => fitGisLayer(gl)}
                            className="h-7 px-2 rounded border border-slate-300 bg-white text-[10.5px] font-bold text-slate-700"
                          >
                            全体
                          </button>
                          {gl.features.length > 0 && onImportGisKnownPoints && (
                            <button
                              type="button"
                              onClick={() => {
                                const cnt = onImportGisKnownPoints(gl);
                                setGisNotice(
                                  cnt > 0
                                    ? `「${gl.name}」から ${cnt}点を既知点に登録しました`
                                    : '既知点に追加できる新規の点はありませんでした'
                                );
                              }}
                              className="h-7 px-2 rounded bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 text-[10.5px] font-extrabold"
                            >
                              既知点一括登録
                            </button>
                          )}
                          {onDeleteGisLayer && (
                            <button
                              type="button"
                              onClick={() => onDeleteGisLayer(gl.id)}
                              aria-label={`${gl.name}を削除`}
                              className="h-7 w-7 rounded border border-red-200 bg-white text-red-600 flex items-center justify-center"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 text-[10px] text-slate-600">
                        <span className="shrink-0 font-bold">
                          透過度 {Math.round(gl.opacity * 100)}%
                        </span>
                        <input
                          type="range"
                          min={0.15}
                          max={1}
                          step={0.05}
                          value={gl.opacity}
                          onChange={(e) =>
                            onUpdateGisLayer?.(gl.id, {
                              opacity: parseFloat(e.target.value),
                            })
                          }
                          className="flex-1"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Raster Image Blueprint Overlay Section */}
          {onUpdateMapOverlay && (
          <div className="space-y-2 pt-1 border-t border-amber-200">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold text-[#92400E]">
              図面・航空写真画像重ね合わせ ({mapOverlay ? mapOverlay.fileName : '未設定'})
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => overlayFileRef.current?.click()}
                className="min-h-[34px] px-2.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-800 font-bold flex items-center gap-1"
              >
                <ImagePlus className="w-3.5 h-3.5" />
                <span>画像読込</span>
              </button>
              {mapOverlay && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateMapOverlay({...mapOverlay, visible: !mapOverlay.visible})
                    }
                    className="min-h-[34px] px-2.5 rounded-lg border border-slate-300 bg-white text-slate-700 font-bold flex items-center gap-1 whitespace-nowrap"
                  >
                    {mapOverlay.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                    <span>{mapOverlay.visible ? '表示中' : '非表示'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAlignPxClicks([]);
                      setAlignActive((v) => !v);
                    }}
                    disabled={points.length < 2}
                    className={`min-h-[34px] px-2.5 rounded-lg border font-bold flex items-center gap-1 whitespace-nowrap ${
                      alignActive
                        ? 'bg-amber-600 border-amber-700 text-white'
                        : 'bg-white border-amber-300 text-amber-800 disabled:opacity-40'
                    }`}
                  >
                    <Ruler className="w-3.5 h-3.5" />
                    <span>{alignActive ? '2点合わせ中' : '2点合わせ'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAlignActive(false);
                      onUpdateMapOverlay(null);
                    }}
                    className="min-h-[34px] px-2.5 rounded-lg border border-red-300 bg-white text-red-700 font-bold flex items-center gap-1 whitespace-nowrap"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>解除</span>
                  </button>
                </>
              )}
            </div>
          </div>

          {mapOverlay && (
            <div className="space-y-2">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-center">
                <div>
                  <label className="block text-[10px] font-bold text-slate-600">
                    透過度 ({Math.round(mapOverlay.opacity * 100)}%)
                  </label>
                  <input
                    type="range"
                    min={0.1}
                    max={0.95}
                    step={0.05}
                    value={mapOverlay.opacity}
                    onChange={(e) =>
                      onUpdateMapOverlay({...mapOverlay, opacity: parseFloat(e.target.value)})
                    }
                    className="w-full"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-600">
                    縮尺 ({mapOverlay.metersPerPixel.toFixed(3)} m/px)
                  </label>
                  <input
                    type="range"
                    min={0.01}
                    max={0.5}
                    step={0.005}
                    value={mapOverlay.metersPerPixel}
                    onChange={(e) =>
                      onUpdateMapOverlay({
                        ...mapOverlay,
                        metersPerPixel: parseFloat(e.target.value),
                      })
                    }
                    className="w-full"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-600">
                    回転 ({Math.round((mapOverlay.rotationRad * 180) / Math.PI)}°)
                  </label>
                  <input
                    type="range"
                    min={-Math.PI}
                    max={Math.PI}
                    step={0.01}
                    value={mapOverlay.rotationRad}
                    onChange={(e) =>
                      onUpdateMapOverlay({
                        ...mapOverlay,
                        rotationRad: parseFloat(e.target.value),
                      })
                    }
                    className="w-full"
                  />
                </div>
              </div>

              {/* XY Nudge controls */}
              <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                <span className="font-bold text-slate-600">位置微調整:</span>
                {(
                  [
                    {label: '↑北+1m', dx: 1, dy: 0},
                    {label: '↓南-1m', dx: -1, dy: 0},
                    {label: '←西-1m', dx: 0, dy: -1},
                    {label: '→東+1m', dx: 0, dy: 1},
                    {label: '北+0.2', dx: 0.2, dy: 0},
                    {label: '東+0.2', dx: 0, dy: 0.2},
                  ] as const
                ).map((n) => (
                  <button
                    key={n.label}
                    type="button"
                    onClick={() =>
                      onUpdateMapOverlay({
                        ...mapOverlay,
                        centerX: mapOverlay.centerX + n.dx,
                        centerY: mapOverlay.centerY + n.dy,
                      })
                    }
                    className="px-1.5 py-0.5 rounded bg-white border border-slate-300 font-bold text-slate-700 hover:bg-amber-50"
                  >
                    {n.label}
                  </button>
                ))}
              </div>

              {/* 2-point Alignment Guide */}
              {alignActive && (
                <div className="p-2 rounded bg-amber-50 border border-amber-300 space-y-1.5">
                  <div className="font-bold text-amber-900">
                    図面2点合わせ ({alignPxClicks.length}/2点クリック済み — 地図上の図面位置を順にクリック)
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <label className="flex items-center gap-1">
                      <span className="font-bold text-slate-600 shrink-0">1点目:</span>
                      <select
                        value={alignPt1Id}
                        onChange={(e) => setAlignPt1Id(e.target.value)}
                        className="w-full h-7 px-1 rounded border border-slate-300 bg-white font-bold"
                      >
                        {points.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="flex items-center gap-1">
                      <span className="font-bold text-slate-600 shrink-0">2点目:</span>
                      <select
                        value={alignPt2Id}
                        onChange={(e) => setAlignPt2Id(e.target.value)}
                        className="w-full h-7 px-1 rounded border border-slate-300 bg-white font-bold"
                      >
                        {points.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                </div>
              )}
            </div>
          )}
          </div>
          )}

          {/* Existing CAD Lines Management */}
          {lines.length > 0 && onDeleteLine && (
            <div className="pt-1.5 border-t border-slate-300 flex flex-wrap items-center gap-1">
              <span className="text-[10px] font-bold text-slate-600 mr-1">結線 ({lines.length}):</span>
              {lines.map((ln) => (
                <span
                  key={ln.id}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white border border-slate-300 text-[10px] font-semibold"
                >
                  <span>{ln.name}</span>
                  <button
                    type="button"
                    onClick={() => onDeleteLine(ln.id)}
                    aria-label={`${ln.name}を削除`}
                    className="text-slate-400 hover:text-red-600"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
              </div>
            )}
          </div>
        </div>

        {/* Floating Draw Line Toolbar (inside canvas so canvas height never shifts) */}
        {interactionMode === 'draw_line' && (
          <div
            className={`absolute ${
              hideFloatingCadButton ? 'left-2.5' : 'left-13'
            } right-14 top-11 z-30 pointer-events-none`}
          >
            <div className="pointer-events-auto px-2.5 py-1.5 rounded-xl bg-amber-50/95 border border-amber-300 shadow-lg flex flex-wrap items-center justify-between gap-1.5 text-xs">
              <div className="flex flex-wrap items-center gap-1.5">
                <select
                  value={draftLineStyle}
                  onChange={(e) => setDraftLineStyle(e.target.value as LineStyleType)}
                  className="h-8 px-2 rounded border border-amber-300 bg-white text-xs font-semibold"
                >
                  <option value="boundary">境界線 (実線)</option>
                  <option value="road">道路線 (実線)</option>
                  <option value="center">中心線 (一点鎖線)</option>
                  <option value="structure">構造物 (実線)</option>
                </select>
                {renderLineColorPicker(effectiveLineColor, setEffectiveLineColor, true)}
                <span className="text-amber-900 font-medium">点を順にタップ ({draftLineIds.length}点)</span>
              </div>
              <div className="flex items-center gap-1.5">
                {draftLineIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setDraftLineIds((prev) => prev.slice(0, -1))}
                    className="min-h-[30px] px-2 rounded border border-slate-300 bg-white text-[11px] font-semibold flex items-center gap-1"
                  >
                    <Undo2 className="w-3 h-3" />
                    <span>1点戻す</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setDraftLineIds([]);
                    setInteractionMode('pan');
                  }}
                  className="min-h-[30px] px-2.5 rounded border border-slate-300 bg-white text-[11px] font-semibold"
                >
                  取消
                </button>
                {draftLineIds.length >= 3 && (
                  <button
                    type="button"
                    onClick={() => commitDraftLine(true)}
                    className="min-h-[30px] px-2.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-extrabold flex items-center gap-1"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>閉合確定</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={draftLineIds.length < 2}
                  onClick={() => commitDraftLine(false)}
                  className="min-h-[30px] px-2.5 rounded bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] disabled:opacity-40 text-slate-950 text-[11px] font-extrabold flex items-center gap-1"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>確定</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Floating Draw Rectangle Toolbar (inside canvas so canvas height never shifts) */}
        {interactionMode === 'draw_rect' && (
          <div
            className={`absolute ${
              hideFloatingCadButton ? 'left-2.5' : 'left-13'
            } right-14 top-11 z-30 pointer-events-none`}
          >
            <div className="pointer-events-auto px-2.5 py-1.5 rounded-xl bg-amber-50/95 border border-amber-300 shadow-lg flex flex-wrap items-center justify-between gap-1.5 text-xs">
              <div className="flex flex-wrap items-center gap-1.5">
                <select
                  value={draftLineStyle}
                  onChange={(e) => setDraftLineStyle(e.target.value as LineStyleType)}
                  className="h-8 px-2 rounded border border-amber-300 bg-white text-xs font-semibold"
                >
                  <option value="structure">構造物 (実線)</option>
                  <option value="boundary">境界線 (実線)</option>
                  <option value="road">道路線 (実線)</option>
                  <option value="center">中心線 (一点鎖線)</option>
                </select>
                {renderLineColorPicker(effectiveLineColor, setEffectiveLineColor, true)}
                <div className="inline-flex rounded-lg border border-amber-300 bg-white p-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setRectMethod('2pt');
                      setRectDraftPts([]);
                    }}
                    className={`px-2 py-1 rounded-md text-[11px] font-extrabold ${
                      rectMethod === '2pt'
                        ? 'bg-[#FACC15] text-slate-950'
                        : 'text-slate-600 hover:bg-amber-50'
                    }`}
                  >
                    2点矩形
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRectMethod('3pt');
                      setRectDraftPts([]);
                    }}
                    className={`px-2 py-1 rounded-md text-[11px] font-extrabold ${
                      rectMethod === '3pt'
                        ? 'bg-[#FACC15] text-slate-950'
                        : 'text-slate-600 hover:bg-amber-50'
                    }`}
                  >
                    3点矩形
                  </button>
                </div>
                <span className="text-amber-950 font-bold text-[11px]">
                  {rectMethod === '2pt'
                    ? rectDraftPts.length === 0
                      ? '1/2点目: 角をタップ'
                      : '2/2点目: 対角をタップ'
                    : rectDraftPts.length === 0
                    ? '1/3点目: 始点(角)をタップ'
                    : rectDraftPts.length === 1
                    ? '2/3点目: 基準辺の終点をタップ'
                    : '3/3点目: 幅方向をタップ'}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                {rectDraftPts.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setRectDraftPts((prev) => prev.slice(0, -1))}
                    className="min-h-[30px] px-2 rounded border border-slate-300 bg-white text-[11px] font-semibold flex items-center gap-1"
                  >
                    <Undo2 className="w-3 h-3" />
                    <span>1点戻す</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setRectDraftPts([]);
                    setInteractionMode('pan');
                  }}
                  className="min-h-[30px] px-2.5 rounded border border-slate-300 bg-white text-[11px] font-semibold"
                >
                  取消
                </button>
              </div>
            </div>
          </div>
        )}

        <svg
          ref={svgRef}
          viewBox={`0 0 ${viewWidth} ${viewHeight}`}
          preserveAspectRatio="none"
          className={`w-full h-full block ${
            alignActive || interactionMode === 'move_prism' || interactionMode === 'add_memo'
              ? 'cursor-crosshair'
              : 'cursor-grab active:cursor-grabbing'
          }`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onWheel={handleWheel}
        >
          {/* Georeferenced GSI / OSM Map Tile Layer (Plane Rectangular JGD2011, Offline-Cached) */}
          {backgroundTiles.length > 0 && (
            <g data-tile-rev={tileCacheTick}>
              {backgroundTiles.map((tile) => {
                const resolvedHref =
                  getSyncCachedTileSrc(tile.key) ?? (isOnline ? tile.url : null);
                if (!resolvedHref) return null;
                return (
                  <image
                    key={tile.key}
                    href={resolvedHref}
                    x={tile.sx}
                    y={tile.sy}
                    width={tile.w}
                    height={tile.h}
                    opacity={isPhoto ? 0.9 : 0.85}
                    preserveAspectRatio="none"
                  />
                );
              })}
            </g>
          )}

          {/* Imported PMTiles Raster Overlay Layer */}
          {pmtilesRenderData.rasterTiles.length > 0 && (
            <g>
              {pmtilesRenderData.rasterTiles.map((tile) => (
                <image
                  key={tile.key}
                  href={tile.url}
                  x={tile.sx}
                  y={tile.sy}
                  width={tile.w}
                  height={tile.h}
                  opacity={tile.opacity}
                  preserveAspectRatio="none"
                />
              ))}
            </g>
          )}

          {/* Blueprint / Image Underlay */}
          {mapOverlay && mapOverlay.visible && overlayScreen && (
            <image
              href={mapOverlay.imageDataUrl}
              x={overlayScreen.sx - overlayW / 2}
              y={overlayScreen.sy - overlayH / 2}
              width={overlayW}
              height={overlayH}
              opacity={mapOverlay.opacity}
              transform={`rotate(${(mapOverlay.rotationRad * 180) / Math.PI} ${
                overlayScreen.sx
              } ${overlayScreen.sy})`}
              preserveAspectRatio="xMidYMid slice"
            />
          )}

          {/* Grid Lines */}
          <g
            stroke={isPhoto ? 'rgba(255,255,255,0.28)' : backgroundMap === 'grid' ? '#E2E8F0' : 'rgba(148,163,184,0.35)'}
            strokeWidth="1"
          >
            {gridLines.xLines.map((x) => {
              const {sy} = worldToScreen(x, center.cx);
              return <line key={`gx_${x}`} x1={0} y1={sy} x2={viewWidth} y2={sy} />;
            })}
            {gridLines.yLines.map((y) => {
              const {sx} = worldToScreen(center.cy, y);
              return <line key={`gy_${y}`} x1={sx} y1={0} x2={sx} y2={viewHeight} />;
            })}
          </g>

          {/* CAD Polylines */}
          {lines.map((line) => {
            const pointResolved = line.pointIds
              .map((id) => pointMap.get(id))
              .filter((p): p is SurveyPoint => !!p)
              .map((p) => ({x: p.x, y: p.y}));
            const worldVerts =
              pointResolved.length >= 2
                ? pointResolved
                : line.coords && line.coords.length >= 2
                ? line.coords
                : [];
            const coords = worldVerts.map((p) => {
              const s = worldToScreen(p.x, p.y);
              return `${s.sx},${s.sy}`;
            });
            if (coords.length < 2) return null;
            const st = lineStroke(line.style, line.color);
            const isLineHighlighted =
              pendingParallelLineId === line.id || selectedLineId === line.id;
            const selectable =
              interactionMode === 'delete_item' ||
              interactionMode === 'parallel_line' ||
              (interactionMode === 'pan' && Boolean(onUpdateLine || onDeleteLine));
            return (
              <g key={line.id}>
                <polyline
                  points={coords.join(' ')}
                  fill="none"
                  stroke={isLineHighlighted ? '#CA8A04' : st.stroke}
                  strokeWidth={isLineHighlighted ? st.width + 2 : st.width}
                  strokeDasharray={st.dash}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {selectable && (
                  <polyline
                    points={coords.join(' ')}
                    fill="none"
                    stroke="transparent"
                    strokeWidth={18}
                    className="cursor-pointer"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (interactionMode === 'delete_item') {
                        onDeleteLine?.(line.id);
                      } else if (interactionMode === 'parallel_line') {
                        setPendingParallelLineId(line.id);
                        setPendingParallelColor(effectiveLineColor ?? line.color ?? null);
                      } else if (interactionMode === 'pan') {
                        setSelectedPtId(null);
                        setSelectedGisFeat(null);
                        setSelectedLineId(line.id);
                      }
                    }}
                  />
                )}
              </g>
            );
          })}

          {rectDraftPts.length > 0 && (
            <g pointerEvents="none">
              {rectDraftPts.length >= 2 && (() => {
                const s1 = worldToScreen(rectDraftPts[0].x, rectDraftPts[0].y);
                const s2 = worldToScreen(rectDraftPts[1].x, rectDraftPts[1].y);
                const edgeLen = Math.hypot(
                  rectDraftPts[1].x - rectDraftPts[0].x,
                  rectDraftPts[1].y - rectDraftPts[0].y
                );
                const mx = (s1.sx + s2.sx) / 2;
                const my = (s1.sy + s2.sy) / 2;
                return (
                  <g>
                    <line
                      x1={s1.sx}
                      y1={s1.sy}
                      x2={s2.sx}
                      y2={s2.sy}
                      stroke={effectiveLineColor || '#CA8A04'}
                      strokeWidth="2.8"
                      strokeDasharray="6 3"
                    />
                    <text
                      x={mx}
                      y={my - 6}
                      textAnchor="middle"
                      fontSize="10.5"
                      fontWeight="800"
                      fill="#92400E"
                      paintOrder="stroke"
                      stroke="#FFFFFF"
                      strokeWidth="3"
                    >
                      基準辺 {edgeLen.toFixed(2)}m
                    </text>
                  </g>
                );
              })()}
              {rectDraftPts.map((rp, idx) => {
                const s = worldToScreen(rp.x, rp.y);
                return (
                  <g key={`rect_pt_${idx}`}>
                    <circle cx={s.sx} cy={s.sy} r="7" fill="#FACC15" stroke="#0F172A" strokeWidth="2" />
                    <text
                      x={s.sx}
                      y={s.sy + 3.2}
                      textAnchor="middle"
                      fontSize="9.5"
                      fontWeight="900"
                      fill="#0F172A"
                    >
                      {idx + 1}
                    </text>
                    <text
                      x={s.sx + 10}
                      y={s.sy - 6}
                      fontSize="10.5"
                      fontWeight="800"
                      fill="#92400E"
                      paintOrder="stroke"
                      stroke="#FFFFFF"
                      strokeWidth="3"
                    >
                      {idx === 0 ? '矩形 1点目' : '矩形 2点目'}
                    </text>
                  </g>
                );
              })}
            </g>
          )}

          {draftLineIds.length >= 2 && (
            <polyline
              points={draftLineIds
                .map((id) => pointMap.get(id))
                .filter((p): p is SurveyPoint => !!p)
                .map((p) => {
                  const s = worldToScreen(p.x, p.y);
                  return `${s.sx},${s.sy}`;
                })
                .join(' ')}
              fill="none"
              stroke={effectiveLineColor || '#CA8A04'}
              strokeWidth="2.8"
              strokeDasharray="5 3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {cadActivePointIds.length >= 2 && (
            <polyline
              points={cadActivePointIds
                .map((id) => pointMap.get(id))
                .filter((p): p is SurveyPoint => !!p)
                .map((p) => {
                  const s = worldToScreen(p.x, p.y);
                  return `${s.sx},${s.sy}`;
                })
                .join(' ')}
              fill="none"
              stroke={effectiveLineColor || '#CA8A04'}
              strokeWidth="2.6"
              strokeDasharray="5 3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {!planeTableOnly && !gisKnownPointMode && bsScreen && (
            <line
              x1={stationScreen.sx}
              y1={stationScreen.sy}
              x2={bsScreen.sx}
              y2={bsScreen.sy}
              stroke="#CA8A04"
              strokeWidth="1.5"
              strokeDasharray="5 4"
              strokeOpacity="0.65"
            />
          )}

          {highlightStationId && highlightBacksightId && (() => {
            const hSt = pointMap.get(highlightStationId);
            const hBs = pointMap.get(highlightBacksightId);
            if (!hSt || !hBs || hSt.id === hBs.id) return null;
            const p1 = worldToScreen(hSt.x, hSt.y);
            const p2 = worldToScreen(hBs.x, hBs.y);
            return (
              <line
                x1={p1.sx}
                y1={p1.sy}
                x2={p2.sx}
                y2={p2.sy}
                stroke="#059669"
                strokeWidth="2.4"
                strokeDasharray="6 3"
              />
            );
          })()}

          {previewLineSegments && previewLineSegments.length > 0 && (
            <g pointerEvents="none">
              {previewLineSegments.map((seg, idx) => {
                const a = worldToScreen(seg.from.x, seg.from.y);
                const b = worldToScreen(seg.to.x, seg.to.y);
                return (
                  <line
                    key={`pseg_${idx}`}
                    x1={a.sx}
                    y1={a.sy}
                    x2={b.sx}
                    y2={b.sy}
                    stroke={seg.color || '#0284C7'}
                    strokeWidth="2.4"
                    strokeDasharray={seg.dashed ? '6 4' : undefined}
                    strokeLinecap="round"
                  />
                );
              })}
            </g>
          )}

          {/* Imported GIS Vector Layers (GeoJSON / CSV / PMTiles MVT) */}
          {gisLayers.map((gl) => {
            if (!gl.visible || gl.features.length === 0) return null;
            return (
              <g key={`gis_vec_${gl.id}`} opacity={gl.opacity}>
                {gl.features.map((feat) => {
                  const isSelectedGis = selectedGisFeat?.id === feat.id;
                  if (feat.geometryType === 'Polygon') {
                    const ptsAttr = feat.coords
                      .map((c) => {
                        const s = worldToScreen(c.x, c.y);
                        return `${s.sx},${s.sy}`;
                      })
                      .join(' ');
                    return (
                      <polygon
                        key={feat.id}
                        data-point-node="true"
                        points={ptsAttr}
                        fill={gl.color}
                        fillOpacity={isSelectedGis ? 0.34 : 0.16}
                        stroke={isSelectedGis ? '#CA8A04' : gl.color}
                        strokeWidth={isSelectedGis ? 2.8 : 1.8}
                        className="cursor-pointer"
                        onClick={(e) => {
                          e.stopPropagation();
                          openGisFeaturePopup(feat, null);
                        }}
                      />
                    );
                  }
                  if (feat.geometryType === 'LineString') {
                    const ptsAttr = feat.coords
                      .map((c) => {
                        const s = worldToScreen(c.x, c.y);
                        return `${s.sx},${s.sy}`;
                      })
                      .join(' ');
                    return (
                      <g key={feat.id}>
                        <polyline
                          points={ptsAttr}
                          fill="none"
                          stroke={isSelectedGis ? '#CA8A04' : gl.color}
                          strokeWidth={isSelectedGis ? 3.2 : 2.1}
                          strokeDasharray="6 3"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          pointerEvents="none"
                        />
                        <polyline
                          data-point-node="true"
                          points={ptsAttr}
                          fill="none"
                          stroke="transparent"
                          strokeWidth={16}
                          className="cursor-pointer"
                          onClick={(e) => {
                            e.stopPropagation();
                            openGisFeaturePopup(feat, null);
                          }}
                        />
                      </g>
                    );
                  }
                  const s = worldToScreen(feat.anchor.x, feat.anchor.y);
                  if (s.sx < -40 || s.sx > viewWidth + 40 || s.sy < -40 || s.sy > viewHeight + 40) {
                    return null;
                  }
                  return (
                    <g
                      key={feat.id}
                      data-point-node="true"
                      transform={`translate(${s.sx}, ${s.sy})`}
                      className="cursor-pointer"
                      onClick={(e) => {
                        e.stopPropagation();
                        openGisFeaturePopup(feat, null);
                      }}
                    >
                      <circle r="18" fill="transparent" />
                      {isSelectedGis && (
                        <circle
                          r="12"
                          fill="#FACC15"
                          fillOpacity="0.28"
                          stroke="#CA8A04"
                          strokeWidth="2.4"
                        />
                      )}
                      <polygon
                        points="0,-6.5 6.5,0 0,6.5 -6.5,0"
                        fill={gl.color}
                        stroke="#FFFFFF"
                        strokeWidth="1.8"
                      />
                    </g>
                  );
                })}
              </g>
            );
          })}

          {/* Decoded MVT Vector Features from PMTiles */}
          {pmtilesRenderData.vectorFeatures.length > 0 && (
            <g>
              {pmtilesRenderData.vectorFeatures.map(({layer, feature}) => {
                const isSelectedGis = selectedGisFeat?.id === feature.id;
                if (feature.geometryType === 'Polygon') {
                  const ptsAttr = feature.coords
                    .map((c) => {
                      const s = worldToScreen(c.x, c.y);
                      return `${s.sx},${s.sy}`;
                    })
                    .join(' ');
                  return (
                    <polygon
                      key={feature.id}
                      data-point-node="true"
                      points={ptsAttr}
                      fill={layer.color}
                      fillOpacity={isSelectedGis ? 0.35 * layer.opacity : 0.14 * layer.opacity}
                      stroke={isSelectedGis ? '#CA8A04' : layer.color}
                      strokeOpacity={layer.opacity}
                      strokeWidth={isSelectedGis ? 2.5 : 1.5}
                      className="cursor-pointer"
                      onClick={(e) => {
                        e.stopPropagation();
                        openGisFeaturePopup(feature, null);
                      }}
                    />
                  );
                }
                if (feature.geometryType === 'LineString') {
                  const ptsAttr = feature.coords
                    .map((c) => {
                      const s = worldToScreen(c.x, c.y);
                      return `${s.sx},${s.sy}`;
                    })
                    .join(' ');
                  return (
                    <g key={feature.id}>
                      <polyline
                        points={ptsAttr}
                        fill="none"
                        stroke={isSelectedGis ? '#CA8A04' : layer.color}
                        strokeOpacity={layer.opacity}
                        strokeWidth={isSelectedGis ? 3 : 1.8}
                        pointerEvents="none"
                      />
                      <polyline
                        data-point-node="true"
                        points={ptsAttr}
                        fill="none"
                        stroke="transparent"
                        strokeWidth={14}
                        className="cursor-pointer"
                        onClick={(e) => {
                          e.stopPropagation();
                          openGisFeaturePopup(feature, null);
                        }}
                      />
                    </g>
                  );
                }
                const s = worldToScreen(feature.anchor.x, feature.anchor.y);
                if (s.sx < -30 || s.sx > viewWidth + 30 || s.sy < -30 || s.sy > viewHeight + 30) {
                  return null;
                }
                return (
                  <g
                    key={feature.id}
                    data-point-node="true"
                    transform={`translate(${s.sx}, ${s.sy})`}
                    className="cursor-pointer"
                    onClick={(e) => {
                      e.stopPropagation();
                      openGisFeaturePopup(feature, null);
                    }}
                  >
                    <circle r="15" fill="transparent" />
                    <polygon
                      points="0,-5.5 5.5,0 0,5.5 -5.5,0"
                      fill={layer.color}
                      fillOpacity={layer.opacity}
                      stroke="#FFFFFF"
                      strokeWidth="1.5"
                    />
                  </g>
                );
              })}
            </g>
          )}

          {/* Highlighted Vertices of Selected GIS Line/Polygon */}
          {selectedGisFeat && selectedGisFeat.coords.length > 1 && (
            <g>
              {selectedGisFeat.coords.slice(0, 40).map((c, idx) => {
                const vs = worldToScreen(c.x, c.y);
                const active = selectedGisVertexIdx === idx;
                return (
                  <g
                    key={`gis_v_${idx}`}
                    data-point-node="true"
                    transform={`translate(${vs.sx}, ${vs.sy})`}
                    className="cursor-pointer"
                    onClick={(e) => {
                      e.stopPropagation();
                      openGisFeaturePopup(selectedGisFeat, idx);
                    }}
                  >
                    <circle r="14" fill="transparent" />
                    <circle
                      r={active ? 6.5 : 4.5}
                      fill={active ? '#FACC15' : '#FFFFFF'}
                      stroke={active ? '#92400E' : '#0284C7'}
                      strokeWidth="2.2"
                    />
                  </g>
                );
              })}
            </g>
          )}

          {!planeTableOnly && !gisKnownPointMode && (
            <line
              x1={stationScreen.sx}
              y1={stationScreen.sy}
              x2={rayEndScreen.sx}
              y2={rayEndScreen.sy}
              stroke={telemetry.laserPointer ? '#DC2626' : '#D97706'}
              strokeWidth={telemetry.prismLocked ? '2.8' : '2.0'}
              strokeDasharray={telemetry.prismLocked ? undefined : '5 3'}
            />
          )}

          {gpsEnabled && gpsScreen && gpsState && (
            <g transform={`translate(${gpsScreen.sx}, ${gpsScreen.sy})`} pointerEvents="none">
              <circle
                r={Math.max(12, Math.min(240, gpsState.accuracyM * pixelsPerMeter))}
                fill="#0284C7"
                fillOpacity="0.14"
                stroke="#0284C7"
                strokeOpacity="0.45"
                strokeWidth="1.4"
                strokeDasharray="4 3"
              />
              {gpsState.headingDeg !== null && (
                <polygon
                  points="0,-20 6,-6 -6,-6"
                  fill="#0284C7"
                  fillOpacity="0.7"
                  transform={`rotate(${gpsState.headingDeg})`}
                />
              )}
              <circle r="11" fill="#0284C7" fillOpacity="0.24" />
              <circle r="6" fill="#0284C7" stroke="#FFFFFF" strokeWidth="2.2" />
            </g>
          )}

          {/* Stakeout Target Radar Rings & Vector Path */}
          {stakeTargetPt && stakeTargetScreen && (
            <g pointerEvents="none">
              {[1, 3, 5].map((rMeters) => {
                const rPx = rMeters * pixelsPerMeter;
                if (rPx < 14 || rPx > 600) return null;
                return (
                  <g key={`so_ring_${rMeters}`}>
                    <circle
                      cx={stakeTargetScreen.sx}
                      cy={stakeTargetScreen.sy}
                      r={rPx}
                      fill="none"
                      stroke="#EA580C"
                      strokeOpacity="0.32"
                      strokeWidth="1.3"
                      strokeDasharray="4 4"
                    />
                    <text
                      x={stakeTargetScreen.sx + 4}
                      y={stakeTargetScreen.sy - rPx + 11}
                      fontSize="9.5"
                      fontWeight="700"
                      fill="#C2410C"
                      paintOrder="stroke"
                      stroke="rgba(255,255,255,0.9)"
                      strokeWidth="3"
                    >
                      {rMeters}m
                    </text>
                  </g>
                );
              })}

              {curPrismWorld && curPrismScreen && (() => {
                const remDist = Math.hypot(
                  stakeTargetPt.x - curPrismWorld.x,
                  stakeTargetPt.y - curPrismWorld.y
                );
                const pxLen = Math.hypot(
                  stakeTargetScreen.sx - curPrismScreen.sx,
                  stakeTargetScreen.sy - curPrismScreen.sy
                );
                const near = remDist <= 0.03;
                const midSx = (curPrismScreen.sx + stakeTargetScreen.sx) / 2;
                const midSy = (curPrismScreen.sy + stakeTargetScreen.sy) / 2;
                return (
                  <g>
                    <line
                      x1={curPrismScreen.sx}
                      y1={curPrismScreen.sy}
                      x2={stakeTargetScreen.sx}
                      y2={stakeTargetScreen.sy}
                      stroke={near ? '#059669' : '#D97706'}
                      strokeWidth="2.6"
                      strokeDasharray="6 4"
                    />
                    {pxLen > 42 && (
                      <g transform={`translate(${midSx}, ${midSy})`}>
                        <rect
                          x="-28"
                          y="-9"
                          width="56"
                          height="17"
                          rx="5"
                          fill={near ? '#059669' : '#0F172A'}
                          fillOpacity="0.88"
                        />
                        <text
                          x="0"
                          y="3"
                          textAnchor="middle"
                          fontSize="9.5"
                          fontWeight="800"
                          fill="#FFFFFF"
                          className="font-mono"
                        >
                          {remDist >= 1
                            ? `残 ${remDist.toFixed(2)}m`
                            : `残 ${Math.round(remDist * 1000)}mm`}
                        </text>
                      </g>
                    )}
                  </g>
                );
              })()}
            </g>
          )}

          {!planeTableOnly && !gisKnownPointMode && isSimulator && (
            <g transform={`translate(${prismScreen.sx}, ${prismScreen.sy})`}>
              <circle
                r="13"
                fill="none"
                stroke="#EA580C"
                strokeWidth="2"
                strokeDasharray="3 2"
              />
              <circle r="4.5" fill="#EA580C" />
            </g>
          )}

          {/* Drainage & Underground Structures Overlay (側溝・溜桝・人孔) */}
          {structures.map((st) => {
            const ss = worldToScreen(st.x, st.y);
            if (ss.sx < -70 || ss.sx > viewWidth + 70 || ss.sy < -70 || ss.sy > viewHeight + 70) {
              return null;
            }
            const isDelete = interactionMode === 'delete_item';
            const strokeColor = isDelete ? '#DC2626' : '#B45309';
            const fillColor = isDelete ? '#FEE2E2' : '#FEF3C7';
            return (
              <g
                key={st.id}
                data-point-node="true"
                transform={`translate(${ss.sx}, ${ss.sy})`}
                pointerEvents={interactionMode === 'add_memo' ? 'none' : undefined}
                className="cursor-pointer"
                onClick={(e) => {
                  e.stopPropagation();
                  if (isDelete && onDeleteStructure) {
                    onDeleteStructure(st.id);
                  } else {
                    onOpenStructure?.(st);
                  }
                }}
              >
                <circle r="18" fill="transparent" />
                {st.kind === 'manhole' ? (
                  <g>
                    <circle r="9" fill={fillColor} stroke={strokeColor} strokeWidth="2.2" />
                    <path d="M-5 0 H5 M0 -5 V5" stroke={strokeColor} strokeWidth="1.5" />
                  </g>
                ) : st.kind === 'catch_basin' ? (
                  <g>
                    <rect
                      x="-9"
                      y="-9"
                      width="18"
                      height="18"
                      rx="2"
                      fill={fillColor}
                      stroke={strokeColor}
                      strokeWidth="2.2"
                    />
                    <path
                      d="M-5 -5 L5 5 M5 -5 L-5 5"
                      stroke={strokeColor}
                      strokeWidth="1.3"
                    />
                  </g>
                ) : st.kind === 'cb' ? (
                  <g>
                    <rect
                      x="-11"
                      y="-7"
                      width="22"
                      height="14"
                      rx="1.5"
                      fill={fillColor}
                      stroke={strokeColor}
                      strokeWidth="2.1"
                    />
                    <path
                      d="M-11 0 H11 M-3 -7 V0 M4 0 V7"
                      stroke={strokeColor}
                      strokeWidth="1.4"
                    />
                  </g>
                ) : st.kind === 'gutter_l' ? (
                  <g>
                    <rect
                      x="-11"
                      y="-7"
                      width="22"
                      height="14"
                      rx="2"
                      fill={fillColor}
                      stroke={strokeColor}
                      strokeWidth="2"
                    />
                    <path
                      d="M-7 -4 V4 H7"
                      fill="none"
                      stroke={strokeColor}
                      strokeWidth="2.4"
                      strokeLinecap="square"
                    />
                  </g>
                ) : (
                  <g>
                    <rect
                      x="-11"
                      y="-7"
                      width="22"
                      height="14"
                      rx="2"
                      fill={fillColor}
                      stroke={strokeColor}
                      strokeWidth="2"
                    />
                    <path
                      d="M-6 -4 V3 H6 V-4"
                      fill="none"
                      stroke={strokeColor}
                      strokeWidth="2.2"
                    />
                  </g>
                )}
              </g>
            );
          })}

          {points.map((pt) => {
            const {sx, sy} = worldToScreen(pt.x, pt.y);
            if (sx < -60 || sx > viewWidth + 60 || sy < -60 || sy > viewHeight + 60) {
              return null;
            }
            const isHighlightedSt = pt.id === highlightStationId;
            const isHighlightedBs = pt.id === highlightBacksightId;
            const isHighlightedRes = highlightResectionIds?.includes(pt.id) ?? false;
            const isStation =
              !planeTableOnly &&
              !gisKnownPointMode &&
              (isHighlightedSt || pt.name === station.stationName);
            const isStakeoutTarget = pt.id === stakeoutTargetId;
            const isSelected = pt.id === selectedPtId;
            const draftOrderIdx = draftLineIds.indexOf(pt.id);
            const cadOrderIdx = cadActivePointIds.indexOf(pt.id);
            const activeOrderNum =
              draftOrderIdx >= 0 ? draftOrderIdx + 1 : cadOrderIdx >= 0 ? cadOrderIdx + 1 : 0;
            const isInDraft = activeOrderNum > 0;
            const isLastObserved =
              !isStation &&
              (lastObservedName
                ? pt.name === lastObservedName
                : observations[0]?.targetName === pt.name);
            const ptPhotoCount = photos.filter(
              (ph) => ph.pointId === pt.id || ph.pointName === pt.name
            ).length;

            return (
              <g
                key={pt.id}
                data-point-node="true"
                transform={`translate(${sx}, ${sy})`}
                pointerEvents={interactionMode === 'add_memo' ? 'none' : undefined}
                className="cursor-pointer"
                onClick={(e) => {
                  e.stopPropagation();
                  if (interactionMode === 'place_structure' && onPlaceStructure) {
                    onPlaceStructure({
                      kind: structureKindDraft,
                      x: pt.x,
                      y: pt.y,
                      topZ: pt.z,
                      pointId: pt.id,
                      pointName: pt.name,
                    });
                    setInteractionMode('pan');
                    return;
                  }
                  if (interactionMode === 'link_photo') {
                    setSelectedPtId(pt.id);
                    onOpenCameraForPoint?.(pt);
                    return;
                  }
                  if (interactionMode === 'delete_item' && ptPhotoCount > 0 && onUnlinkPointPhotos) {
                    onUnlinkPointPhotos(pt);
                    return;
                  }
                  if (interactionMode === 'draw_line') {
                    setDraftLineIds((prev) =>
                      prev[prev.length - 1] === pt.id ? prev : [...prev, pt.id]
                    );
                    return;
                  }
                  if (interactionMode === 'draw_rect' && onAddCadPolyline) {
                    handleRectVertexPick({x: pt.x, y: pt.y, name: pt.name});
                    return;
                  }
                  if (interactionMode === 'turn_ts' && onTurnToPoint && !planeTableOnly) {
                    setSelectedPtId(pt.id);
                    triggerTurnToPoint(pt);
                    return;
                  }
                  if (
                    cadObsMode &&
                    cadObsMode !== 'point' &&
                    onCadTapPoint &&
                    interactionMode === 'pan'
                  ) {
                    onCadTapPoint(pt);
                    return;
                  }
                  if (onPickPointOnMap && interactionMode === 'pan') {
                    onPickPointOnMap(pt);
                    return;
                  }
                  setSelectedLineId(null);
                  setSelectedPtId(pt.id);
                  onSelectPoint(pt);
                }}
              >
                <circle r="22" fill="transparent" />
                {pickedPointBadges?.[pt.id] && (
                  <circle
                    r="16.5"
                    fill={pickedPointBadges[pt.id].color || '#0284C7'}
                    fillOpacity="0.2"
                    stroke={pickedPointBadges[pt.id].color || '#0284C7'}
                    strokeWidth="2.8"
                  />
                )}
                {isHighlightedSt && (
                  <circle r="16" fill="#FACC15" fillOpacity="0.24" stroke="#CA8A04" strokeWidth="2.8" />
                )}
                {isHighlightedBs && (
                  <circle r="15" fill="#059669" fillOpacity="0.18" stroke="#059669" strokeWidth="2.8" />
                )}
                {isHighlightedRes && !isHighlightedSt && !isHighlightedBs && (
                  <circle r="14" fill="#D97706" fillOpacity="0.18" stroke="#D97706" strokeWidth="2.5" />
                )}
                {isStakeoutTarget && (
                  <circle r="15.5" fill="none" stroke="#EA580C" strokeWidth="2.8" />
                )}
                {isLastObserved && !isSelected && !isInDraft && (
                  <circle
                    r="12"
                    fill="#FACC15"
                    fillOpacity="0.22"
                    stroke="#CA8A04"
                    strokeWidth="2"
                  />
                )}
                {(isSelected || isInDraft) && !isHighlightedSt && !isHighlightedBs && (
                  <circle r="14" fill="#FACC15" fillOpacity="0.24" stroke="#CA8A04" strokeWidth="2.8" />
                )}

                {isStation ? (
                  <polygon
                    points="0,-10 9,7 -9,7"
                    fill="#EAB308"
                    stroke="#0F172A"
                    strokeWidth="1.8"
                  />
                ) : pt.type === 'control' || pt.type === 'backsight' ? (
                  <polygon
                    points="0,-9 8,6.5 -8,6.5"
                    fill="#B45309"
                    stroke="#FFFFFF"
                    strokeWidth="1.6"
                  />
                ) : pt.type === 'stakeout' ? (
                  pt.staked ? (
                    <g>
                      <circle r="7.8" fill="#059669" stroke="#FFFFFF" strokeWidth="2" />
                      <path
                        d="M-3.2 0.2 L-0.5 3 L3.8 -2.2"
                        fill="none"
                        stroke="#FFFFFF"
                        strokeWidth="2"
                        strokeLinecap="round"
                      />
                    </g>
                  ) : (
                    <g>
                      <circle r="7.5" fill="#FFFFFF" stroke="#EA580C" strokeWidth="2.8" />
                      <circle r="3" fill="#EA580C" />
                    </g>
                  )
                ) : (
                  <circle
                    r={isLastObserved ? '6.6' : '5.8'}
                    fill={isLastObserved ? '#B45309' : '#0F172A'}
                    stroke="#FFFFFF"
                    strokeWidth="2"
                  />
                )}

                {activeOrderNum > 0 && (
                  <g transform="translate(-11, -12)">
                    <circle r="7.5" fill="#FACC15" stroke="#0F172A" strokeWidth="1.5" />
                    <text
                      x="0"
                      y="3.2"
                      textAnchor="middle"
                      fontSize="9.5"
                      fontWeight="900"
                      fill="#0F172A"
                    >
                      {activeOrderNum}
                    </text>
                  </g>
                )}

                {pickedPointBadges?.[pt.id] && (() => {
                  const badge = pickedPointBadges[pt.id];
                  const bw = Math.max(18, badge.label.length * 7 + 8);
                  return (
                    <g transform="translate(0, -18)" pointerEvents="none">
                      <rect
                        x={-bw / 2}
                        y="-8.5"
                        width={bw}
                        height="15"
                        rx="4"
                        fill={badge.color || '#0284C7'}
                        stroke="#FFFFFF"
                        strokeWidth="1.2"
                      />
                      <text
                        x="0"
                        y="2.5"
                        textAnchor="middle"
                        fontSize="9.5"
                        fontWeight="900"
                        fill="#FFFFFF"
                        className="font-mono"
                      >
                        {badge.label}
                      </text>
                    </g>
                  );
                })()}

                {ptPhotoCount > 0 && (
                  <g transform="translate(-11, 13)">
                    <circle r="7" fill="#059669" stroke="#FFFFFF" strokeWidth="1.5" />
                    <rect x="-3.8" y="-2.4" width="7.6" height="5" rx="1" fill="#FFFFFF" />
                    <circle cx="0" cy="0.1" r="1.4" fill="#059669" />
                  </g>
                )}
              </g>
            );
          })}

          {/* CAD Handwritten & Text Memos Overlay */}
          {memos.map((memo) => {
            if (memo.strokes && memo.strokes.length > 0) {
              const strokeColor =
                interactionMode === 'delete_item' ? '#DC2626' : memo.color ?? '#334155';
              return (
                <g
                  key={memo.id}
                  data-point-node="true"
                  pointerEvents={interactionMode === 'add_memo' ? 'none' : undefined}
                  className={interactionMode === 'delete_item' ? 'cursor-pointer' : undefined}
                  onClick={(e) => {
                    if (interactionMode === 'delete_item' && onDeleteMemo) {
                      e.stopPropagation();
                      onDeleteMemo(memo.id);
                    }
                  }}
                >
                  {memo.strokes.map((st, idx) => {
                    const ptsAttr = st
                      .map((p) => {
                        const s = worldToScreen(p.x, p.y);
                        return `${s.sx},${s.sy}`;
                      })
                      .join(' ');
                    return (
                      <g key={idx}>
                        <polyline
                          points={ptsAttr}
                          fill="none"
                          stroke={strokeColor}
                          strokeWidth={interactionMode === 'delete_item' ? '3.2' : '2.4'}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                        {interactionMode === 'delete_item' && (
                          <polyline
                            points={ptsAttr}
                            fill="none"
                            stroke="transparent"
                            strokeWidth={22}
                          />
                        )}
                      </g>
                    );
                  })}
                </g>
              );
            }

            if (!memo.text.trim()) return null;
            const ms = worldToScreen(memo.x, memo.y);
            if (ms.sx < -80 || ms.sx > viewWidth + 80 || ms.sy < -60 || ms.sy > viewHeight + 60) {
              return null;
            }
            const boxW = Math.min(170, Math.max(54, memo.text.length * 10 + 18));
            return (
              <g
                key={memo.id}
                data-point-node="true"
                transform={`translate(${ms.sx}, ${ms.sy})`}
                pointerEvents={interactionMode === 'add_memo' ? 'none' : undefined}
                className={interactionMode === 'delete_item' ? 'cursor-pointer' : undefined}
                onClick={(e) => {
                  if (interactionMode === 'delete_item' && onDeleteMemo) {
                    e.stopPropagation();
                    onDeleteMemo(memo.id);
                  }
                }}
              >
                <rect
                  x={-boxW / 2}
                  y={-22}
                  width={boxW}
                  height="20"
                  rx="6"
                  fill="#FEF3C7"
                  stroke={interactionMode === 'delete_item' ? '#DC2626' : '#D97706'}
                  strokeWidth="1.5"
                />
                <text
                  x="0"
                  y="-8.5"
                  textAnchor="middle"
                  fontSize="10.5"
                  fontWeight="800"
                  fill="#78350F"
                >
                  {memo.text.slice(0, 14)}
                </text>
                <circle r="3" fill="#D97706" stroke="#FFFFFF" strokeWidth="1.2" />
              </g>
            );
          })}

          {/* Live Freehand Handwritten Memo Stroke */}
          {draftMemoStroke.length >= 2 && (
            <polyline
              points={draftMemoStroke
                .map((p) => {
                  const s = worldToScreen(p.x, p.y);
                  return `${s.sx},${s.sy}`;
                })
                .join(' ')}
              fill="none"
              stroke={effectiveLineColor || '#1E293B'}
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              pointerEvents="none"
            />
          )}

          {/* Unified Top CAD Labels Layer (Collision-Free Multi-Quadrant + Leader Lines) */}
          {cadLabelLayout.placed.length > 0 && (
            <g pointerEvents="none">
              {cadLabelLayout.placed.map((lbl) => {
                if (!lbl.hasLeader) return null;
                return (
                  <g key={`ldr_${lbl.id}`}>
                    <line
                      x1={lbl.leaderFromX}
                      y1={lbl.leaderFromY}
                      x2={lbl.leaderToX}
                      y2={lbl.leaderToY}
                      stroke="#64748B"
                      strokeWidth="1.2"
                      strokeOpacity="0.82"
                    />
                    <circle
                      cx={lbl.leaderToX}
                      cy={lbl.leaderToY}
                      r="1.8"
                      fill="#64748B"
                      fillOpacity="0.85"
                    />
                  </g>
                );
              })}

              {cadLabelLayout.placed.map((lbl) => {
                if (lbl.badgeText) {
                  const badgeFontSize = Math.max(9.5, lbl.fontSize - 2);
                  const badgeW = estimateCadTextWidth(lbl.badgeText, badgeFontSize) + 8;
                  return (
                    <g key={`lbl_${lbl.id}`}>
                      <rect
                        x={lbl.boxX}
                        y={lbl.boxY}
                        width={lbl.boxW}
                        height={lbl.boxH}
                        rx="5"
                        fill="rgba(255,255,255,0.95)"
                        stroke={lbl.badgeFill ?? '#CA8A04'}
                        strokeWidth="1.2"
                      />
                      <rect
                        x={lbl.boxX + 3.5}
                        y={lbl.boxY + 2.5}
                        width={badgeW}
                        height={lbl.boxH - 5}
                        rx="3.5"
                        fill={lbl.badgeBg ?? '#FEF08A'}
                      />
                      <text
                        x={lbl.boxX + 3.5 + badgeW / 2}
                        y={lbl.boxY + lbl.boxH / 2 + badgeFontSize * 0.34}
                        textAnchor="middle"
                        fontSize={badgeFontSize}
                        fontWeight="900"
                        fill={lbl.badgeFill ?? '#92400E'}
                      >
                        {lbl.badgeText}
                      </text>
                      {lbl.text && (
                        <text
                          x={lbl.boxX + 3.5 + badgeW + 4}
                          y={lbl.boxY + lbl.boxH / 2 + lbl.fontSize * 0.34}
                          textAnchor="start"
                          fontSize={lbl.fontSize}
                          fontWeight={lbl.fontWeight}
                          fill={lbl.fill}
                        >
                          {lbl.text}
                        </text>
                      )}
                    </g>
                  );
                }

                return (
                  <g key={`lbl_${lbl.id}`}>
                    <rect
                      x={lbl.boxX}
                      y={lbl.boxY}
                      width={lbl.boxW}
                      height={lbl.boxH}
                      rx="4.5"
                      fill={
                        isPhoto
                          ? 'rgba(255,255,255,0.92)'
                          : lbl.kind === 'structure'
                          ? 'rgba(254,249,195,0.92)'
                          : 'rgba(255,255,255,0.88)'
                      }
                      stroke={
                        lbl.kind === 'structure'
                          ? 'rgba(217,119,6,0.55)'
                          : lbl.hasLeader
                          ? 'rgba(202,138,4,0.58)'
                          : 'rgba(203,213,225,0.78)'
                      }
                      strokeWidth="0.9"
                    />
                    <text
                      x={lbl.boxX + lbl.boxW / 2}
                      y={lbl.boxY + lbl.boxH / 2 + lbl.fontSize * 0.34}
                      textAnchor="middle"
                      fontSize={lbl.fontSize}
                      fontWeight={lbl.fontWeight}
                      letterSpacing="0.015em"
                      paintOrder="stroke"
                      stroke="#FFFFFF"
                      strokeWidth="2.5"
                      strokeLinejoin="round"
                      fill={lbl.fill}
                    >
                      {lbl.text}
                    </text>
                  </g>
                );
              })}
            </g>
          )}

          {previewPoint && (() => {
            const ps = worldToScreen(previewPoint.x, previewPoint.y);
            const lw = Math.max(46, estimateCadTextWidth(previewPoint.label, 10) + 14);
            return (
              <g transform={`translate(${ps.sx}, ${ps.sy})`} pointerEvents="none">
                <circle r="13" fill="#0EA5E9" fillOpacity="0.22" stroke="#0284C7" strokeWidth="2.2" strokeDasharray="3 2" />
                <path d="M-8 0 H8 M0 -8 V8" stroke="#0284C7" strokeWidth="2" strokeLinecap="round" />
                <circle r="3.5" fill="#FACC15" stroke="#0F172A" strokeWidth="1.4" />
                <rect x={-lw / 2} y="-28" width={lw} height="16" rx="4" fill="#0F172A" fillOpacity="0.92" stroke="#38BDF8" strokeWidth="1" />
                <text
                  x="0"
                  y="-16.8"
                  textAnchor="middle"
                  fontSize="9.5"
                  fontWeight="800"
                  fill="#FEF08A"
                  className="font-mono"
                >
                  {previewPoint.label}
                </text>
              </g>
            );
          })()}

          {/* North Arrow */}
          <g transform={`translate(${Math.max(36, viewWidth - 24)}, 56)`}>
            <circle r="15" fill="rgba(255,255,255,0.92)" stroke="#CBD5E1" strokeWidth="1.2" />
            <polygon points="0,-10 4,3 0,0 -4,3" fill="#CA8A04" />
            <text x="0" y="11" textAnchor="middle" fontSize="8.5" fontWeight="700" fill="#475569">
              N
            </text>
          </g>
          {(() => {
            const statusText =
              cadLabelLayout.hiddenCount > 0
                ? `第${zone}系 · Grid ${gridStep >= 1000 ? `${gridStep / 1000}km` : `${gridStep}m`} · ${points.length}点 (他${cadLabelLayout.hiddenCount}点·拡大で表示)`
                : `第${zone}系 · Grid ${gridStep >= 1000 ? `${gridStep / 1000}km` : `${gridStep}m`} · ${points.length}点`;
            const statusBoxW = Math.min(
              Math.max(196, viewWidth - 150),
              Math.round(estimateCadTextWidth(statusText, 10) + 14)
            );
            return (
              <>
                <rect
                  x="6"
                  y={viewHeight - 24}
                  width={statusBoxW}
                  height="18"
                  rx="4"
                  fill="rgba(255,255,255,0.9)"
                />
                <text
                  x="11"
                  y={viewHeight - 11}
                  fontSize="10"
                  fill="#334155"
                  className="font-mono font-semibold"
                >
                  {statusText}
                </text>
              </>
            );
          })()}
          {viewWidth >= 340 && (
            <>
              <rect
                x={viewWidth - 134}
                y={viewHeight - 22}
                width="128"
                height="16"
                rx="3"
                fill="rgba(255,255,255,0.86)"
              />
              <text
                x={viewWidth - 70}
                y={viewHeight - 10}
                textAnchor="middle"
                fontSize="9"
                fill="#475569"
              >
                {mapOption.attribution}
              </text>
            </>
          )}
        </svg>

        {pickModeLabel && (
          <div className="absolute left-2 top-11 z-20 max-w-[calc(100%-64px)] px-3 py-1.5 rounded-xl bg-slate-900/90 text-[#FEF08A] border border-[#EAB308] shadow-lg text-[11px] font-extrabold pointer-events-none truncate">
            {pickModeLabel}
          </div>
        )}

        {!isOnline && backgroundMap !== 'grid' && (
          <div className="absolute right-11 top-11 z-20 px-2 py-0.5 rounded-lg bg-amber-100/95 border border-amber-400 text-amber-950 text-[10.5px] font-extrabold flex items-center gap-1 shadow-sm pointer-events-none">
            <WifiOff className="w-3 h-3 text-amber-700 shrink-0" />
            <span>オフライン (保存済地図を表示)</span>
          </div>
        )}

        {/* FIELD-POCKET Floating Left [≡] Expandable 3x3 CAD Tool Grid Menu (基本操作-93, 102, 108, 112, 116) */}
        {!gisKnownPointMode && cadPalette && !hideFloatingCadButton && (
          <div className="absolute left-2 top-11 z-20 flex flex-col items-start gap-1.5">
            <button
              type="button"
              onClick={() => setCadDrawerOpen((v) => !v)}
              aria-label="CADツールメニュー"
              className="w-11 h-11 rounded-2xl bg-white/95 border-2 border-[#EAB308] text-slate-900 shadow-lg flex items-center justify-center hover:bg-[#FEF9C3]"
            >
              {cadDrawerOpen ? <X className="w-5 h-5" /> : <IconViewMenu className="w-6 h-6" />}
            </button>

            {cadDrawerOpen && (
              <div className="bg-white/95 text-slate-900 border-2 border-[#EAB308] rounded-2xl p-2 shadow-2xl grid grid-cols-3 gap-1.5 w-[248px]">
                {/* Row 1: 線 | 点 | 矩形 */}
                <button
                  type="button"
                  onClick={() => {
                    if (onSelectCadObsMode) {
                      onSelectCadObsMode('line');
                    } else {
                      setInteractionMode('draw_line');
                      setDraftLineIds([]);
                    }
                    setCadDrawerOpen(false);
                  }}
                  className={`min-h-[58px] p-1.5 rounded-xl border text-[11px] font-bold flex flex-col items-center justify-center gap-1 transition-colors ${
                    cadObsMode === 'line' || interactionMode === 'draw_line'
                      ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 font-extrabold shadow-xs'
                      : 'bg-slate-50 border-slate-200 hover:bg-amber-50 text-slate-800'
                  }`}
                >
                  <IconCadLine className="w-6 h-6" />
                  <span>線</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (onSelectCadObsMode) {
                      onSelectCadObsMode('point');
                    } else if (onAddPointFromMap) {
                      setInteractionMode('add_point');
                    }
                    setCadDrawerOpen(false);
                  }}
                  className={`min-h-[58px] p-1.5 rounded-xl border text-[11px] font-bold flex flex-col items-center justify-center gap-1 transition-colors ${
                    cadObsMode === 'point' || interactionMode === 'add_point'
                      ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 font-extrabold shadow-xs'
                      : 'bg-slate-50 border-slate-200 hover:bg-amber-50 text-slate-800'
                  }`}
                >
                  <IconCadPoint className="w-6 h-6" />
                  <span>点</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (onSelectCadObsMode) {
                      onSelectCadObsMode('rect');
                    } else if (onAddCadPolyline) {
                      setRectDraftPts([]);
                      setInteractionMode('draw_rect');
                    }
                    setCadDrawerOpen(false);
                  }}
                  className={`min-h-[58px] p-1.5 rounded-xl border text-[11px] font-bold flex flex-col items-center justify-center gap-1 transition-colors ${
                    cadObsMode === 'rect' || interactionMode === 'draw_rect'
                      ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 font-extrabold shadow-xs'
                      : 'bg-slate-50 border-slate-200 hover:bg-amber-50 text-slate-800'
                  }`}
                >
                  <IconCadRect className="w-6 h-6" />
                  <span>矩形</span>
                </button>

                {/* Row 2: 平行 | 削除 | メモ */}
                <button
                  type="button"
                  onClick={() => {
                    if (onSelectCadObsMode) {
                      onSelectCadObsMode('parallel');
                    } else if (onAddCadPolyline) {
                      setPendingParallelLineId(null);
                      setInteractionMode('parallel_line');
                    }
                    setCadDrawerOpen(false);
                  }}
                  className={`min-h-[58px] p-1.5 rounded-xl border text-[11px] font-bold flex flex-col items-center justify-center gap-1 transition-colors ${
                    cadObsMode === 'parallel' || interactionMode === 'parallel_line'
                      ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 font-extrabold shadow-xs'
                      : 'bg-slate-50 border-slate-200 hover:bg-amber-50 text-slate-800'
                  }`}
                >
                  <IconCadParallel className="w-6 h-6" />
                  <span>平行</span>
                </button>

                <button
                  type="button"
                  disabled={!onDeleteLine && !onDeleteMemo && !onUnlinkPointPhotos && !onDeleteStructure}
                  onClick={() => {
                    setInteractionMode('delete_item');
                    setCadDrawerOpen(false);
                  }}
                  className={`min-h-[58px] p-1.5 rounded-xl border text-[11px] font-bold flex flex-col items-center justify-center gap-1 transition-colors disabled:opacity-40 ${
                    interactionMode === 'delete_item'
                      ? 'bg-red-600 border-red-600 text-white shadow-xs'
                      : 'bg-slate-50 border-slate-200 hover:bg-red-50 text-slate-800'
                  }`}
                >
                  <IconCadDelete className="w-6 h-6" />
                  <span>削除</span>
                </button>

                <button
                  type="button"
                  disabled={!onAddMemo}
                  onClick={() => {
                    if (interactionMode === 'add_memo') {
                      setDraftMemoStroke([]);
                      setInteractionMode('pan');
                    } else {
                      if (cadObsMode && onClearCadObsMode) {
                        onClearCadObsMode();
                      }
                      setInteractionMode('add_memo');
                    }
                    setCadDrawerOpen(false);
                  }}
                  className={`min-h-[58px] p-1.5 rounded-xl border text-[11px] font-bold flex flex-col items-center justify-center gap-1 transition-colors disabled:opacity-40 ${
                    interactionMode === 'add_memo'
                      ? 'bg-amber-600 border-amber-600 text-white shadow-xs'
                      : 'bg-slate-50 border-slate-200 hover:bg-amber-50 text-slate-800'
                  }`}
                >
                  <IconCadMemo className="w-6 h-6" />
                  <span>メモ</span>
                </button>

                {/* Row 3: リンク | TS旋回 | 構造物(側溝・桝) */}
                <button
                  type="button"
                  disabled={!onOpenCameraForPoint && !onOpenCamera}
                  onClick={() => {
                    setCadDrawerOpen(false);
                    if (onOpenCameraForPoint) {
                      setInteractionMode('link_photo');
                    } else {
                      onOpenCamera?.();
                    }
                  }}
                  className={`min-h-[58px] p-1.5 rounded-xl border text-[11px] font-bold flex flex-col items-center justify-center gap-1 transition-colors disabled:opacity-40 ${
                    interactionMode === 'link_photo'
                      ? 'bg-emerald-600 border-emerald-600 text-white shadow-xs'
                      : 'bg-slate-50 border-slate-200 hover:bg-emerald-50 text-slate-800'
                  }`}
                >
                  <IconCadPhotoLink className="w-6 h-6" />
                  <span>リンク</span>
                </button>

                {!planeTableOnly && onTurnToPoint && (
                  <button
                    type="button"
                    onClick={() => {
                      setInteractionMode('turn_ts');
                      setCadDrawerOpen(false);
                    }}
                    className={`min-h-[58px] p-1.5 rounded-xl border text-[11px] font-bold flex flex-col items-center justify-center gap-1 transition-colors ${
                      interactionMode === 'turn_ts'
                        ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 font-extrabold shadow-xs'
                        : 'bg-slate-50 border-slate-200 hover:bg-amber-50 text-slate-800'
                    }`}
                  >
                    <IconCadTsSlew className="w-6 h-6" />
                    <span>TS旋回</span>
                  </button>
                )}

                {onPlaceStructure && (
                  <button
                    type="button"
                    onClick={() => {
                      if (cadObsMode && onClearCadObsMode) {
                        onClearCadObsMode();
                      }
                      setInteractionMode('place_structure');
                      setCadDrawerOpen(false);
                    }}
                    className={`min-h-[58px] p-1.5 rounded-xl border text-[11px] font-bold flex flex-col items-center justify-center gap-1 transition-colors ${
                      interactionMode === 'place_structure'
                        ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 font-extrabold shadow-xs'
                        : 'bg-slate-50 border-slate-200 hover:bg-amber-50 text-slate-800'
                    }`}
                  >
                    <IconCadStructure className="w-6 h-6" />
                    <span>構造物</span>
                  </button>
                )}

                {!planeTableOnly && onMoveStation && (() => {
                  const isReady = station.isOriented && station.setupConfirmed !== false;
                  return (
                    <button
                      type="button"
                      onClick={() => {
                        setCadDrawerOpen(false);
                        onMoveStation();
                      }}
                      className="col-span-3 min-h-[42px] px-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-amber-50 text-slate-800 text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors"
                    >
                      {isReady ? (
                        <IconMoveStationIllust className="w-5 h-5 shrink-0" />
                      ) : (
                        <IconStationSetupIllust className="w-5 h-5 shrink-0" />
                      )}
                      <span>{isReady ? '器械点移動' : '器械設置'}</span>
                    </button>
                  );
                })()}

                {(onChangeBackgroundMap || onTogglePointLabels) && (
                  <div className="col-span-3 pt-1.5 mt-0.5 border-t border-slate-200 space-y-1.5">
                    {onChangeBackgroundMap && (
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="text-[10.5px] font-bold text-slate-500 shrink-0">
                          背景地図
                        </span>
                        <select
                          aria-label="背景地図を選択"
                          value={backgroundMap}
                          onChange={(e) =>
                            onChangeBackgroundMap(e.target.value as BackgroundMapType)
                          }
                          className="flex-1 min-w-0 h-7 px-1.5 rounded-md border border-slate-300 bg-slate-50 text-[11px] font-bold text-slate-800"
                        >
                          {BACKGROUND_MAP_OPTIONS.map((opt) => (
                            <option key={opt.id} value={opt.id}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                    {onTogglePointLabels && (
                      <button
                        type="button"
                        onClick={onTogglePointLabels}
                        className="w-full h-7 px-2 rounded-md border border-slate-300 bg-slate-50 hover:bg-slate-100 text-[11px] font-bold text-slate-800 flex items-center justify-between"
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
                    )}
                    {showPointLabels && (
                      <div className="grid grid-cols-2 gap-1">
                        <button
                          type="button"
                          onClick={() => setAvoidLabelOverlap((v) => !v)}
                          className={`h-7 px-2 rounded-md border text-[10.5px] font-bold flex items-center justify-center ${
                            avoidLabelOverlap
                              ? 'bg-[#FEF9C3] border-[#EAB308] text-[#92400E]'
                              : 'bg-slate-50 border-slate-300 text-slate-600'
                          }`}
                        >
                          {avoidLabelOverlap ? '重なり回避: ON' : '重なり回避: OFF'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setCompactLabelSize((v) => !v)}
                          className={`h-7 px-2 rounded-md border text-[10.5px] font-bold flex items-center justify-center ${
                            compactLabelSize
                              ? 'bg-[#FEF9C3] border-[#EAB308] text-[#92400E]'
                              : 'bg-slate-50 border-slate-300 text-slate-700'
                          }`}
                        >
                          {compactLabelSize ? '文字サイズ: 小' : '文字サイズ: 標準'}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Active Structure Placement Chip */}
        {interactionMode === 'place_structure' && (
          <div
            className={`absolute ${
              hideFloatingCadButton ? 'left-2.5' : 'left-13'
            } right-14 top-11 z-30 flex flex-wrap items-center gap-1.5 pointer-events-none`}
          >
            <select
              aria-label="構造物種別"
              value={structureKindDraft}
              onChange={(e) => setStructureKindDraft(e.target.value as CadStructureKind)}
              className="pointer-events-auto h-10 px-2.5 rounded-xl bg-white/95 text-slate-900 border border-slate-300 shadow-lg text-xs font-extrabold"
            >
              <option value="gutter_u">U型側溝</option>
              <option value="gutter_l">L型側溝</option>
              <option value="catch_basin">溜桝</option>
              <option value="manhole">人孔・桝</option>
              <option value="cb">CB (ブロック)</option>
            </select>
            <button
              type="button"
              onClick={() => setInteractionMode('pan')}
              className="pointer-events-auto h-10 px-3 rounded-xl bg-white/95 hover:bg-slate-100 text-slate-800 border border-slate-300 shadow-lg flex items-center gap-1.5 text-xs font-bold whitespace-nowrap"
            >
              <span>点/図面をタップ設置</span>
              <span className="w-5 h-5 rounded-md bg-slate-200 text-slate-700 flex items-center justify-center">
                <X className="w-3.5 h-3.5" />
              </span>
            </button>
          </div>
        )}

        {/* Active Handwritten Memo Chip ([メモ ×] matching manual, easy close) */}
        {interactionMode === 'add_memo' && (
          <div
            className={`absolute ${
              hideFloatingCadButton ? 'left-2.5' : 'left-13'
            } right-14 top-11 z-30 flex flex-wrap items-center gap-1.5 pointer-events-none`}
          >
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                isDrawingMemoRef.current = false;
                setDraftMemoStroke([]);
                setInteractionMode('pan');
              }}
              aria-label="メモを閉じる"
              className="pointer-events-auto h-10 px-3 rounded-xl bg-white/95 hover:bg-slate-100 text-slate-900 border border-slate-300 shadow-lg flex items-center gap-1.5 text-xs font-extrabold whitespace-nowrap"
            >
              <span>メモ</span>
              <span className="w-5 h-5 rounded-md bg-slate-200 text-slate-700 flex items-center justify-center">
                <X className="w-3.5 h-3.5" />
              </span>
            </button>
            {onDeleteMemo && memos.some((m) => m.strokes && m.strokes.length > 0) && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  const handwritten = memos.filter((m) => m.strokes && m.strokes.length > 0);
                  const lastMemo = handwritten[handwritten.length - 1];
                  if (lastMemo) onDeleteMemo(lastMemo.id);
                }}
                className="pointer-events-auto h-10 px-3 rounded-xl bg-white/95 hover:bg-amber-50 text-amber-800 border border-amber-300 shadow-lg flex items-center gap-1 text-xs font-bold whitespace-nowrap"
              >
                <Undo2 className="w-3.5 h-3.5" />
                <span>1画戻す</span>
              </button>
            )}
            <span className="hidden sm:inline-flex items-center h-9 px-2.5 rounded-lg bg-slate-900/75 text-white text-[10.5px] font-bold">
              画面をなぞって手書き (×で終了)
            </span>
          </div>
        )}

        {/* Active CAD Electronic Plane Table Chips ([線 ×] [種別] [戻す] [閉合] [OK]) */}
        {cadObsMode && interactionMode === 'pan' && (
          <div
            className={`absolute ${
              hideFloatingCadButton ? 'left-2.5' : 'left-13'
            } right-14 top-11 z-20 flex flex-wrap items-center gap-1.5 pointer-events-none`}
          >
            <div className="pointer-events-auto h-10 px-3 rounded-xl bg-white/95 text-slate-900 border border-slate-300 shadow-lg flex items-center gap-1.5 text-xs font-extrabold whitespace-nowrap max-w-[165px]">
              <span className="truncate">{cadObsModeLabel ?? cadObsMode}</span>
              {onClearCadObsMode && (
                <button
                  type="button"
                  onClick={onClearCadObsMode}
                  aria-label="モード解除"
                  className="w-5 h-5 rounded-md bg-slate-200 hover:bg-slate-300 text-slate-700 flex items-center justify-center shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            {cadObsMode === 'line' && onChangeCadLineStyle && (
              <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 bg-white/95 px-2 py-1 rounded-xl border border-slate-300 shadow-lg">
                <select
                  aria-label="線種"
                  value={cadLineStyle}
                  onChange={(e) => onChangeCadLineStyle(e.target.value as LineStyleType)}
                  className="h-8 px-2 rounded-lg bg-slate-50 text-slate-800 border border-slate-300 text-xs font-bold"
                >
                  <option value="boundary">境界(実)</option>
                  <option value="road">道路(実)</option>
                  <option value="center">中心(破)</option>
                  <option value="structure">構造(実)</option>
                </select>
                {onChangeCadLineColor &&
                  renderLineColorPicker(cadLineColorProp ?? null, onChangeCadLineColor, true)}
              </div>
            )}
            {cadObsMode === 'line' && onUndoCadLineVertex && cadActivePointIds.length > 0 && (
              <button
                type="button"
                onClick={onUndoCadLineVertex}
                className="pointer-events-auto h-10 px-3 rounded-xl bg-white/95 hover:bg-slate-100 text-slate-800 border border-slate-300 shadow-lg text-xs font-bold flex items-center gap-1 whitespace-nowrap"
              >
                <Undo2 className="w-3.5 h-3.5" />
                <span>戻す</span>
              </button>
            )}
            {cadObsMode === 'line' && onCloseCadLinePolygon && cadActivePointIds.length >= 3 && (
              <button
                type="button"
                onClick={onCloseCadLinePolygon}
                className="pointer-events-auto h-10 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white border border-emerald-400 shadow-lg text-xs font-bold whitespace-nowrap"
              >
                閉合
              </button>
            )}
            {(cadObsMode === 'line' || cadObsMode === 'parallel') && onClearCadObsMode && (
              <button
                type="button"
                onClick={onClearCadObsMode}
                className="pointer-events-auto h-10 px-3.5 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] text-slate-950 border border-[#CA8A04] shadow-lg text-xs font-extrabold whitespace-nowrap shrink-0"
              >
                OK
              </button>
            )}
          </div>
        )}

        {/* Active CAD / TS Slew Mode Hint Pill */}
        {interactionMode !== 'pan' &&
          interactionMode !== 'draw_line' &&
          interactionMode !== 'draw_rect' &&
          interactionMode !== 'add_memo' &&
          interactionMode !== 'place_structure' && (
          <div
            className={`absolute ${
              hideFloatingCadButton ? 'left-2.5' : 'left-13'
            } right-14 top-11 z-20 flex justify-start sm:justify-center pointer-events-none`}
          >
            <div className="pointer-events-auto h-10 px-3 rounded-xl bg-white/95 text-slate-900 border border-slate-300 shadow-lg flex items-center gap-2 text-xs font-bold whitespace-nowrap max-w-full">
              <span className="truncate">
                {interactionMode === 'turn_ts'
                  ? '点をタップしてTS旋回'
                  : interactionMode === 'move_prism'
                  ? 'タップでDEMOプリズム移動'
                  : interactionMode === 'add_point'
                  ? '図面をタップして点作成'
                  : interactionMode === 'add_known_point'
                  ? 'GISから座標登録: 地図・GISをタップ'
                  : interactionMode === 'parallel_line'
                  ? '基準となる結線をタップ'
                  : interactionMode === 'delete_item'
                  ? '削除する線・メモ・構造物・リンクをタップ'
                  : 'リンク: 撮影する点をタップ'}
              </span>
              <button
                type="button"
                onClick={() => {
                  setRectDraftPts([]);
                  setPendingParallelLineId(null);
                  setInteractionMode('pan');
                }}
                className="px-2.5 py-1 rounded-lg bg-slate-200 text-slate-800 text-[11px] hover:bg-slate-300 shrink-0"
              >
                終了
              </button>
            </div>
          </div>
        )}

        {/* TS Slew Feedback Toast */}
        {slewFeedback && (
          <div
            className={`absolute left-1/2 -translate-x-1/2 z-20 px-3 py-1 rounded-full bg-[#FEF08A]/95 text-slate-950 border border-[#CA8A04] shadow-lg text-[11px] font-mono font-bold whitespace-nowrap pointer-events-none ${
              interactionMode !== 'pan' && interactionMode !== 'draw_line' ? 'top-22' : 'top-11'
            }`}
          >
            {slewFeedback}
          </div>
        )}

        {/* Smartphone GPS Live Readout & Quick Actions Bar */}
        {gpsEnabled && (
          <div className="absolute left-2 right-22 bottom-7 z-20 flex flex-col gap-1 pointer-events-none">
            {gpsLocating && !gpsState && !gpsError && (
              <div className="pointer-events-auto self-start rounded-xl bg-sky-700/95 text-white px-3 py-1.5 shadow-lg text-[11px] font-bold flex flex-wrap items-center gap-2">
                <Navigation className="w-3.5 h-3.5 animate-pulse" />
                <span>GPS現在地を取得中...</span>
                {isSimulator && (
                  <button
                    type="button"
                    onClick={handleSimGpsFallback}
                    className="px-2 py-0.5 rounded bg-white text-sky-800 text-[10px] font-extrabold"
                  >
                    DEMO現在地を表示
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setGpsEnabled(false);
                    setGpsError(null);
                  }}
                  className="px-2 py-0.5 rounded bg-sky-900 hover:bg-sky-950 text-white text-[10px] font-extrabold"
                >
                  中止
                </button>
              </div>
            )}
            {gpsError && (
              <div className="pointer-events-auto self-start rounded-xl bg-red-600/95 text-white px-3 py-1.5 shadow-lg text-[11px] font-bold flex flex-wrap items-center gap-2">
                <span>{gpsError}</span>
                <button
                  type="button"
                  onClick={() => setGpsWatchKey((k) => k + 1)}
                  className="px-2 py-0.5 rounded bg-white/20 hover:bg-white/30 text-white text-[10px] font-extrabold border border-white/40"
                >
                  再試行
                </button>
                {isSimulator && (
                  <button
                    type="button"
                    onClick={handleSimGpsFallback}
                    className="px-2 py-0.5 rounded bg-white text-red-700 text-[10px] font-extrabold"
                  >
                    DEMO現在地を表示
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setGpsEnabled(false);
                    setGpsError(null);
                  }}
                  className="px-2 py-0.5 rounded bg-red-900/90 hover:bg-red-950 text-white text-[10px] font-extrabold flex items-center gap-0.5"
                >
                  <X className="w-3 h-3" />
                  <span>消す</span>
                </button>
              </div>
            )}
            {gpsState && (
              <div className="pointer-events-auto self-start max-w-full rounded-xl bg-white/95 border border-sky-300 px-2.5 py-1.5 shadow-lg flex flex-wrap items-center gap-1.5 text-[10.5px]">
                <span className="inline-flex items-center gap-1 font-extrabold text-sky-800">
                  <Navigation className="w-3.5 h-3.5 text-sky-600" />
                  <span>{gpsState.isSimulated ? 'DEMO GPS' : 'GPS測位中'}</span>
                </span>
                <span className="font-mono text-slate-700 tabular-nums">
                  {gpsState.lat.toFixed(6)}, {gpsState.lon.toFixed(6)} (±{Math.round(gpsState.accuracyM)}m)
                </span>
                <span className="font-mono text-slate-500 tabular-nums">
                  X {gpsState.x.toFixed(2)} / Y {gpsState.y.toFixed(2)}
                </span>
                <button
                  type="button"
                  onClick={centerOnGps}
                  className="px-2 py-0.5 rounded-md bg-sky-600 text-white font-bold"
                >
                  現在地へ
                </button>
                <button
                  type="button"
                  onClick={() => setGpsFollow((v) => !v)}
                  className={`px-2 py-0.5 rounded-md border font-bold ${
                    gpsFollow
                      ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 font-extrabold'
                      : 'bg-slate-100 border-slate-300 text-slate-700'
                  }`}
                >
                  {gpsFollow ? '追従ON' : '追従OFF'}
                </button>
                {onRegisterGpsPoint && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        const label = `GPS_${new Date().toLocaleTimeString('ja-JP', {
                          hour12: false,
                          hour: '2-digit',
                          minute: '2-digit',
                        })}`;
                        onRegisterGpsPoint(
                          {
                            name: label,
                            x: gpsState.x,
                            y: gpsState.y,
                            z: Number((gpsState.alt ?? (planeTableOnly ? 0 : station.stationZ)).toFixed(3)),
                            code: 'GPS現在地',
                            type: 'control',
                            note: `WGS84 ${gpsState.lat.toFixed(6)}, ${gpsState.lon.toFixed(6)} (±${Math.round(gpsState.accuracyM)}m)`,
                          },
                          'register'
                        );
                        setGisNotice(`現在地「${label}」を既知点に登録しました`);
                      }}
                      className="px-2 py-0.5 rounded-md bg-white border border-slate-300 text-slate-800 font-bold"
                    >
                      既知点登録
                    </button>
                    {!planeTableOnly && !gisKnownPointMode && (
                      <button
                        type="button"
                        onClick={() => {
                          onRegisterGpsPoint(
                            {
                              name: 'GPS現在地',
                              x: gpsState.x,
                              y: gpsState.y,
                              z: Number((gpsState.alt ?? station.stationZ).toFixed(3)),
                              code: 'GPS器械点',
                              type: 'control',
                              note: `WGS84 ${gpsState.lat.toFixed(6)}, ${gpsState.lon.toFixed(6)}`,
                            },
                            'station'
                          );
                        }}
                        className="px-2 py-0.5 rounded-md bg-[#FACC15] border border-[#CA8A04] text-slate-950 font-extrabold"
                      >
                        現在地を器械点
                      </button>
                    )}
                  </>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setGpsEnabled(false);
                    setGpsError(null);
                  }}
                  aria-label="GPS表示を消す"
                  className="px-2 py-0.5 rounded-md bg-slate-800 hover:bg-slate-950 text-white font-extrabold flex items-center gap-0.5"
                >
                  <X className="w-3 h-3" />
                  <span>GPS消す</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* Stakeout Target Distance Readout Badge (Bottom Right above attribution) */}
        {stakeTargetPt && curPrismWorld && (
          <div className="absolute right-2 bottom-7 z-10 px-2.5 py-1 rounded-lg bg-white/95 text-slate-900 border border-slate-300 text-xs font-mono font-extrabold shadow pointer-events-none">
            距離 {Math.hypot(stakeTargetPt.x - curPrismWorld.x, stakeTargetPt.y - curPrismWorld.y).toFixed(3)}m
          </div>
        )}

        {/* Persistent Bottom-Right Zoom In/Out & Current Location Controls */}
        <div
          className={`absolute right-2 z-10 flex flex-col items-end gap-1 ${
            stakeTargetPt && curPrismWorld ? 'bottom-15' : 'bottom-7'
          }`}
        >
          <button
            type="button"
            onClick={() => setPixelsPerMeter((p) => Math.min(120, p * 1.4))}
            aria-label="拡大"
            title="拡大"
            className="w-8 h-8 flex items-center justify-center rounded-lg border border-amber-300 bg-white/95 text-slate-900 shadow-md hover:bg-[#FEF9C3] shrink-0"
          >
            <IconZoomInColor className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setPixelsPerMeter((p) => Math.max(0.001, p * 0.72))}
            aria-label="縮小"
            title="縮小"
            className="w-8 h-8 flex items-center justify-center rounded-lg border border-amber-300 bg-white/95 text-slate-900 shadow-md hover:bg-[#FEF9C3] shrink-0"
          >
            <IconZoomOutColor className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleToggleGps}
            title={gpsEnabled ? 'GPS現在地表示を消す' : 'スマホGPSの現在地へ移動'}
            className={`h-8 w-[74px] px-2 rounded-lg border shadow-md text-[11px] font-bold flex items-center justify-center gap-1 whitespace-nowrap shrink-0 ${
              gpsEnabled
                ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                : 'bg-white/95 border-amber-300 text-slate-900 hover:bg-[#FEF9C3]'
            }`}
          >
            <IconGpsPinColor className="w-4 h-4 shrink-0" />
            <span>{gpsEnabled ? 'GPS中' : '現在地'}</span>
          </button>
        </div>

        {effectiveExpanded && quickAction && (!selectedPt || hidePointPopup) && (
          <div className="absolute bottom-7 left-3 right-3 z-10 flex justify-center pointer-events-none">
            <button
              type="button"
              disabled={quickAction.disabled}
              onClick={quickAction.onClick}
              className="pointer-events-auto min-h-[48px] px-6 rounded-2xl bg-[#FACC15] hover:bg-[#EAB308] active:bg-[#CA8A04] disabled:opacity-60 text-slate-950 text-sm font-extrabold flex items-center justify-center gap-2 shadow-xl border-2 border-[#CA8A04]"
            >
              <IconMeasureCrosshair className="w-6 h-6 shrink-0" />
              <span>{quickAction.label}</span>
            </button>
          </div>
        )}

        {/* Inline React Dialog: Parallel Offset Line */}
        {pendingParallelLineId && onAddCadPolyline && (
          <div className="absolute inset-0 z-30 bg-slate-900/40 flex items-center justify-center p-4">
            <div className="w-full max-w-xs rounded-xl bg-white text-slate-900 border border-slate-200 p-3.5 space-y-2.5 shadow-2xl text-xs">
              <div className="font-bold text-sm">平行線オフセット</div>
              <div>
                <label className="block text-slate-600 font-bold mb-1">オフセット距離 (m)</label>
                <input
                  type="number"
                  step="0.1"
                  value={pendingParallelOffset}
                  onChange={(e) => setPendingParallelOffset(e.target.value)}
                  className="w-full h-10 px-2.5 rounded-lg bg-slate-50 border border-slate-300 text-slate-900 font-mono font-bold text-right"
                />
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setPendingParallelSide('left')}
                  className={`min-h-[36px] rounded-lg font-bold border ${
                    pendingParallelSide === 'left'
                      ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 font-extrabold'
                      : 'bg-slate-50 border-slate-300 text-slate-700'
                  }`}
                >
                  左側へ
                </button>
                <button
                  type="button"
                  onClick={() => setPendingParallelSide('right')}
                  className={`min-h-[36px] rounded-lg font-bold border ${
                    pendingParallelSide === 'right'
                      ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 font-extrabold'
                      : 'bg-slate-50 border-slate-300 text-slate-700'
                  }`}
                >
                  右側へ
                </button>
              </div>
              <div>
                <div className="text-slate-600 font-bold mb-1">結線の色</div>
                {renderLineColorPicker(pendingParallelColor, setPendingParallelColor, true)}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setPendingParallelLineId(null);
                    setInteractionMode('pan');
                  }}
                  className="min-h-[38px] rounded-lg bg-slate-100 border border-slate-300 text-slate-700 font-bold"
                >
                  キャンセル
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const srcLine = lines.find((l) => l.id === pendingParallelLineId);
                    const dist = parseFloat(pendingParallelOffset) || 1;
                    const signed = pendingParallelSide === 'right' ? dist : -dist;
                    if (srcLine) {
                      const ptVerts = srcLine.pointIds
                        .map((id) => pointMap.get(id))
                        .filter((p): p is SurveyPoint => !!p)
                        .map((p) => ({x: p.x, y: p.y}));
                      const rawPts =
                        ptVerts.length >= 2
                          ? ptVerts
                          : srcLine.coords && srcLine.coords.length >= 2
                          ? srcLine.coords
                          : [];
                      const isClosed =
                        rawPts.length >= 4 &&
                        Math.hypot(
                          rawPts[0].x - rawPts[rawPts.length - 1].x,
                          rawPts[0].y - rawPts[rawPts.length - 1].y
                        ) < 1e-4;
                      const pts = isClosed ? rawPts.slice(0, -1) : rawPts;
                      if (pts.length >= 2) {
                        const segNorms: Array<{nx: number; ny: number}> = [];
                        const segCount = isClosed ? pts.length : pts.length - 1;
                        for (let i = 0; i < segCount; i++) {
                          const a = pts[i];
                          const b = pts[(i + 1) % pts.length];
                          const dx = b.x - a.x;
                          const dy = b.y - a.y;
                          const len = Math.max(1e-6, Math.hypot(dx, dy));
                          segNorms.push({nx: -dy / len, ny: dx / len});
                        }
                        const outCoords = pts.map((p, idx) => {
                          let nx = 0;
                          let ny = 0;
                          let scale = 1;
                          if (!isClosed && idx === 0) {
                            nx = segNorms[0].nx;
                            ny = segNorms[0].ny;
                          } else if (!isClosed && idx === pts.length - 1) {
                            nx = segNorms[segNorms.length - 1].nx;
                            ny = segNorms[segNorms.length - 1].ny;
                          } else {
                            const prevNorm = segNorms[(idx - 1 + segNorms.length) % segNorms.length];
                            const nextNorm = segNorms[idx % segNorms.length];
                            const bx = prevNorm.nx + nextNorm.nx;
                            const by = prevNorm.ny + nextNorm.ny;
                            const bLen = Math.hypot(bx, by);
                            if (bLen > 1e-4) {
                              nx = bx / bLen;
                              ny = by / bLen;
                              const dot = nx * prevNorm.nx + ny * prevNorm.ny;
                              scale = Math.min(2.5, Math.max(0.5, 1 / Math.max(0.35, dot)));
                            } else {
                              nx = prevNorm.nx;
                              ny = prevNorm.ny;
                            }
                          }
                          return {
                            x: Number((p.x + signed * scale * nx).toFixed(4)),
                            y: Number((p.y + signed * scale * ny).toFixed(4)),
                          };
                        });
                        onAddCadPolyline(
                          outCoords,
                          `${srcLine.name}_平行`,
                          srcLine.style,
                          isClosed,
                          pendingParallelColor ?? undefined
                        );
                      }
                    }
                    setPendingParallelLineId(null);
                    setInteractionMode('pan');
                  }}
                  className="min-h-[38px] rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold"
                >
                  作成
                </button>
              </div>
            </div>
          </div>
        )}

        {selectedPt && !hidePointPopup && (() => {
          const fromSt = calcAzimuthAndDist(
            station.stationX,
            station.stationY,
            station.stationZ,
            selectedPt.x,
            selectedPt.y,
            selectedPt.z
          );
          const targetHa = normalizeRad(fromSt.azimuthRad - station.backsightZeroOffsetRad);
          return (
            <div className="absolute bottom-2 left-2 right-2 sm:right-auto sm:min-w-[320px] sm:max-w-[500px] max-h-[calc(100%-16px)] rounded-2xl bg-white/95 border-2 border-[#EAB308] px-2.5 py-2 sm:px-3 sm:py-2.5 shadow-xl flex flex-col gap-1.5 z-20 overflow-hidden">
              <div className="flex items-start justify-between gap-2 shrink-0">
                <div className="min-w-0 space-y-0.5 flex-1">
                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs font-extrabold text-slate-900">
                    <span className="font-mono">{selectedPt.name}</span>
                    <span className="text-[11px] font-semibold text-slate-500">{selectedPt.code}</span>
                    {!planeTableOnly && !gisKnownPointMode && fromSt.hd >= 0.001 && (
                      <span className="text-[10.5px] font-mono font-bold text-[#92400E]">
                        · HD {fromSt.hd.toFixed(3)}m / HA {formatDMS(targetHa)}
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] font-mono text-slate-600 truncate tabular-nums">
                    X {selectedPt.x.toFixed(3)} · Y {selectedPt.y.toFixed(3)} · Z {selectedPt.z.toFixed(3)}
                  </div>
                  {!planeTableOnly && !gisKnownPointMode && selectedPtObs && (
                    <div className="text-[10.5px] font-mono text-amber-900 bg-[#FEF9C3] border border-amber-300 rounded-lg px-2 py-0.5 truncate tabular-nums">
                      観測: HA {formatDMS(normalizeRad(selectedPtObs.haRad))} · VA{' '}
                      {formatDMS(normalizeRad(selectedPtObs.vaRad))} · SD {selectedPtObs.sd.toFixed(3)}m
                      {selectedPtObs.twoFaceCheck
                        ? ` · 較差${selectedPtObs.twoFaceCheck.dHzSec}″`
                        : ''}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedPtId(null)}
                  aria-label="閉じる"
                  className="min-h-[32px] px-2 rounded-lg border border-slate-300 bg-[#F6F5F0] hover:bg-slate-200 text-slate-700 text-[11px] font-bold flex items-center gap-1 shrink-0 whitespace-nowrap"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>閉じる</span>
                </button>
              </div>
              <div className="overflow-y-auto overscroll-contain min-h-0 flex flex-wrap items-center gap-1.5 pt-0.5">
                {onOpenCameraForPoint && (
                  <button
                    type="button"
                    onClick={() => onOpenCameraForPoint(selectedPt)}
                    className="min-h-[36px] sm:min-h-[40px] px-2 sm:px-2.5 rounded-xl bg-white hover:bg-emerald-50 border border-emerald-400 text-slate-900 text-[11.5px] sm:text-xs font-extrabold flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <IconCadPhotoLink className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
                    <span>
                      写真
                      {photos.filter(
                        (ph) => ph.pointId === selectedPt.id || ph.pointName === selectedPt.name
                      ).length > 0
                        ? `(${
                            photos.filter(
                              (ph) =>
                                ph.pointId === selectedPt.id || ph.pointName === selectedPt.name
                            ).length
                          })`
                        : ''}
                    </span>
                  </button>
                )}
                {!planeTableOnly && !gisKnownPointMode && onTurnToPoint && fromSt.hd >= 0.001 && (
                  <button
                    type="button"
                    onClick={() => triggerTurnToPoint(selectedPt)}
                    className="min-h-[36px] sm:min-h-[40px] px-2 sm:px-2.5 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 text-[11.5px] sm:text-xs font-extrabold flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <IconCadTsSlew className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
                    <span>TS旋回</span>
                  </button>
                )}
                {!gisKnownPointMode && (onStartLineFromPoint || showLineDrawTool) && (
                  <button
                    type="button"
                    onClick={() => {
                      const pt = selectedPt;
                      setSelectedPtId(null);
                      if (onStartLineFromPoint) {
                        onStartLineFromPoint(pt);
                      } else {
                        setInteractionMode('draw_line');
                        setDraftLineIds([pt.id]);
                      }
                    }}
                    className="min-h-[36px] sm:min-h-[40px] px-2 sm:px-2.5 rounded-xl bg-white hover:bg-sky-50 border border-sky-300 text-slate-900 text-[11.5px] sm:text-xs font-extrabold flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <IconCadLine className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
                    <span>ここから線</span>
                  </button>
                )}
                {!gisKnownPointMode && onPlaceStructure && (
                  <button
                    type="button"
                    onClick={() => {
                      const pt = selectedPt;
                      setSelectedPtId(null);
                      onPlaceStructure({
                        kind: structureKindDraft,
                        x: pt.x,
                        y: pt.y,
                        topZ: pt.z,
                        pointId: pt.id,
                        pointName: pt.name,
                      });
                    }}
                    className="min-h-[36px] sm:min-h-[40px] px-2 sm:px-2.5 rounded-xl bg-white hover:bg-amber-50 border border-[#CA8A04] text-slate-900 text-[11.5px] sm:text-xs font-extrabold flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <IconCadStructure className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
                    <span>構造物</span>
                  </button>
                )}
                {!planeTableOnly && !gisKnownPointMode && onMoveStationToPoint && (
                  <button
                    type="button"
                    onClick={() => onMoveStationToPoint(selectedPt)}
                    className="min-h-[36px] sm:min-h-[40px] px-2 sm:px-2.5 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 text-[11.5px] sm:text-xs font-extrabold flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <IconMoveStationIllust className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
                    <span>ここへ器械移動</span>
                  </button>
                )}
                {!planeTableOnly && !gisKnownPointMode && onSetAsStationPoint && (
                  <button
                    type="button"
                    onClick={() => onSetAsStationPoint(selectedPt)}
                    className="min-h-[36px] sm:min-h-[40px] px-2 sm:px-2.5 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 text-[11.5px] sm:text-xs font-extrabold whitespace-nowrap"
                  >
                    器械点へ
                  </button>
                )}
                {!planeTableOnly && !gisKnownPointMode && onSetAsBacksightPoint && (
                  <button
                    type="button"
                    onClick={() => onSetAsBacksightPoint(selectedPt)}
                    className="min-h-[36px] sm:min-h-[40px] px-2 sm:px-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11.5px] sm:text-xs font-bold whitespace-nowrap"
                  >
                    後視点へ
                  </button>
                )}
                {!planeTableOnly && !gisKnownPointMode && isSimulator && (
                  <button
                    type="button"
                    onClick={() => onMoveSimPrism(selectedPt.x, selectedPt.y)}
                    className="min-h-[36px] sm:min-h-[40px] px-2 sm:px-2.5 rounded-xl bg-[#FEF9C3] hover:bg-[#FEF08A] border border-[#CA8A04] text-slate-950 text-[11.5px] sm:text-xs font-extrabold flex items-center gap-1.5 shrink-0 whitespace-nowrap"
                  >
                    <IconDemoMovePrism className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
                    <span>プリズム移動</span>
                  </button>
                )}
              </div>
            </div>
          );
        })()}

        {/* Selected CAD Line Inspector & Color Editor Popup */}
        {selectedLineId && !selectedPt && !selectedGisFeat && (() => {
          const selLine = lines.find((l) => l.id === selectedLineId);
          if (!selLine) return null;
          return (
            <div className="absolute bottom-2 left-2 right-2 sm:right-auto sm:min-w-[320px] sm:max-w-[460px] rounded-2xl bg-white/95 border-2 border-[#EAB308] px-3 py-2.5 shadow-xl space-y-2 z-20 text-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    className="w-3.5 h-3.5 rounded-full border border-slate-400 shrink-0"
                    style={{
                      backgroundColor: lineStroke(selLine.style, selLine.color).stroke,
                    }}
                  />
                  <span className="font-extrabold text-slate-900 truncate">{selLine.name}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedLineId(null)}
                  className="min-h-[28px] px-2 rounded-lg border border-slate-300 bg-[#F6F5F0] text-slate-700 text-[11px] font-bold flex items-center gap-1 shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>閉じる</span>
                </button>
              </div>
              {onUpdateLine && (
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-bold text-slate-600">線種:</span>
                    <select
                      aria-label="結線種別を変更"
                      value={selLine.style}
                      onChange={(e) =>
                        onUpdateLine(selLine.id, {style: e.target.value as LineStyleType})
                      }
                      className="h-8 px-2 rounded-lg border border-slate-300 bg-slate-50 text-xs font-bold text-slate-900"
                    >
                      <option value="boundary">境界線 (実線)</option>
                      <option value="road">道路線 (実線)</option>
                      <option value="center">中心線 (一点鎖線)</option>
                      <option value="structure">構造物 (実線)</option>
                    </select>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-bold text-slate-600">線色:</span>
                    {renderLineColorPicker(selLine.color ?? null, (c) =>
                      onUpdateLine(selLine.id, {color: c ?? undefined})
                    )}
                  </div>
                </div>
              )}
              <div className="flex items-center justify-end gap-1.5 pt-0.5">
                {onUpdateLine && effectiveLineColor && selLine.color !== effectiveLineColor && (
                  <button
                    type="button"
                    onClick={() => onUpdateLine(selLine.id, {color: effectiveLineColor})}
                    className="min-h-[34px] px-2.5 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold text-[11px]"
                  >
                    選択中の色を適用
                  </button>
                )}
                {onDeleteLine && (
                  <button
                    type="button"
                    onClick={() => {
                      onDeleteLine(selLine.id);
                      setSelectedLineId(null);
                    }}
                    className="min-h-[34px] px-2.5 rounded-lg bg-red-50 hover:bg-red-100 border border-red-300 text-red-700 font-bold text-[11px] flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>削除</span>
                  </button>
                )}
              </div>
            </div>
          );
        })()}

        {/* GIS Feature Inspector & Known/Station/Backsight Promotion Popup */}
        {selectedGisFeat && (() => {
          const chosenCoord =
            selectedGisVertexIdx !== null && selectedGisFeat.coords[selectedGisVertexIdx]
              ? selectedGisFeat.coords[selectedGisVertexIdx]
              : selectedGisFeat.anchor;
          const attrEntries = Object.entries(selectedGisFeat.properties)
            .filter(([k, v]) => k !== '_layer' && v !== null && v !== '')
            .slice(0, 6);

          const buildPromoted = (): Omit<SurveyPoint, 'id' | 'createdAt'> =>
            gisFeatureToSurveyPoint(selectedGisFeat, {
              customName: gisPromoteName,
              customZ: parseFloat(gisPromoteZ),
              vertexIndex: selectedGisVertexIdx,
              pointType: 'control',
            });

          return (
            <div className="absolute bottom-2 left-2 right-2 sm:right-auto sm:max-w-[460px] rounded-xl bg-white/95 border-2 border-[#CA8A04] px-3 py-2.5 shadow-xl space-y-2 z-30 text-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="px-1.5 py-0.5 rounded bg-[#FEF08A] text-[#92400E] text-[10px] font-extrabold shrink-0">
                    GIS {selectedGisFeat.geometryType === 'Point' ? '点' : selectedGisFeat.geometryType === 'LineString' ? '線' : '面'}
                  </span>
                  <span className="font-extrabold text-slate-900 truncate">
                    {selectedGisFeat.name}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedGisFeat(null);
                    setSelectedGisVertexIdx(null);
                  }}
                  aria-label="閉じる"
                  className="p-1 text-slate-500 hover:text-slate-900 shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Vertex Selector for Lines / Polygons */}
              {selectedGisFeat.coords.length > 1 && (
                <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
                  <button
                    type="button"
                    onClick={() => openGisFeaturePopup(selectedGisFeat, null)}
                    className={`px-2 py-1 rounded text-[10.5px] font-bold whitespace-nowrap border ${
                      selectedGisVertexIdx === null
                        ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 font-extrabold'
                        : 'bg-slate-50 border-slate-300 text-slate-700'
                    }`}
                  >
                    代表点
                  </button>
                  {selectedGisFeat.coords.slice(0, 20).map((_, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => openGisFeaturePopup(selectedGisFeat, idx)}
                      className={`px-2 py-1 rounded text-[10.5px] font-bold whitespace-nowrap border ${
                        selectedGisVertexIdx === idx
                          ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 font-extrabold'
                          : 'bg-slate-50 border-slate-300 text-slate-700'
                      }`}
                    >
                      頂点{idx + 1}
                    </button>
                  ))}
                </div>
              )}

              {/* Coordinates + Editable Point Name & Z */}
              <div className="grid grid-cols-2 gap-1.5">
                <label className="block">
                  <span className="text-[10px] font-bold text-slate-500">登録点名</span>
                  <input
                    type="text"
                    value={gisPromoteName}
                    onChange={(e) => setGisPromoteName(e.target.value)}
                    className="w-full h-8 px-2 rounded border border-slate-300 bg-slate-50 font-mono font-bold text-slate-900"
                  />
                </label>
                <label className="block">
                  <span className="text-[10px] font-bold text-slate-500">標高 Z (m)</span>
                  <input
                    type="number"
                    step="0.001"
                    value={gisPromoteZ}
                    onChange={(e) => setGisPromoteZ(e.target.value)}
                    className="w-full h-8 px-2 rounded border border-slate-300 bg-slate-50 font-mono font-bold text-slate-900 text-right"
                  />
                </label>
              </div>

              <div className="font-mono text-[10.5px] text-slate-600 tabular-nums bg-slate-50 rounded px-2 py-1 border border-slate-200">
                第{zone}系: X {chosenCoord.x.toFixed(3)} · Y {chosenCoord.y.toFixed(3)}
                {chosenCoord.lat !== undefined && chosenCoord.lon !== undefined && (
                  <span className="ml-2 text-slate-400">
                    ({chosenCoord.lat.toFixed(5)}, {chosenCoord.lon.toFixed(5)})
                  </span>
                )}
              </div>

              {attrEntries.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {attrEntries.map(([k, v]) => (
                    <span
                      key={k}
                      className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10px] text-slate-700"
                    >
                      {k}: <strong>{String(v)}</strong>
                    </span>
                  ))}
                </div>
              )}

              {/* Actions: Promote to Known Point / Station / Backsight */}
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                {onPromoteGisFeature && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        onPromoteGisFeature(buildPromoted(), 'register');
                        setSelectedGisFeat(null);
                        setGisNotice(`既知点「${gisPromoteName}」を現場へ登録しました`);
                      }}
                      className="min-h-[36px] px-2.5 rounded-lg bg-slate-800 hover:bg-slate-900 text-white font-bold whitespace-nowrap"
                    >
                      既知点に登録
                    </button>
                    {!planeTableOnly && !gisKnownPointMode && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            onPromoteGisFeature(buildPromoted(), 'station');
                            setSelectedGisFeat(null);
                          }}
                          className="min-h-[36px] px-2.5 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold whitespace-nowrap"
                        >
                          器械点にする
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onPromoteGisFeature(buildPromoted(), 'backsight');
                            setSelectedGisFeat(null);
                          }}
                          className="min-h-[36px] px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold whitespace-nowrap"
                        >
                          後視点にする
                        </button>
                      </>
                    )}
                  </>
                )}
              </div>
            </div>
          );
        })()}

        {/* Map-Tap Known Point Registration Popup */}
        {gisKnownPointMode && tapKnownPtDraft && onPromoteGisFeature && (
          <div className="absolute bottom-2 left-2 right-2 sm:right-auto sm:max-w-[440px] rounded-xl bg-white/95 border-2 border-[#CA8A04] px-3 py-2.5 shadow-xl space-y-2 z-30 text-xs">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-extrabold text-slate-900">
                <span className="px-1.5 py-0.5 rounded bg-[#FEF08A] text-[#92400E] text-[10px] font-extrabold">
                  既知点登録
                </span>
                <span>地図タップ座標を既知点に登録</span>
              </div>
              <button
                type="button"
                onClick={() => setTapKnownPtDraft(null)}
                aria-label="閉じる"
                className="p-1 text-slate-500 hover:text-slate-900 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              <label className="block">
                <span className="text-[10px] font-bold text-slate-500">点名</span>
                <input
                  type="text"
                  value={tapKnownPtDraft.name}
                  onChange={(e) =>
                    setTapKnownPtDraft((prev) => (prev ? {...prev, name: e.target.value} : prev))
                  }
                  className="w-full h-8 px-2 rounded border border-slate-300 bg-slate-50 font-mono font-bold text-slate-900"
                />
              </label>
              <label className="block">
                <span className="text-[10px] font-bold text-slate-500">標高 Z (m)</span>
                <input
                  type="number"
                  step="0.001"
                  value={tapKnownPtDraft.z}
                  onChange={(e) =>
                    setTapKnownPtDraft((prev) => (prev ? {...prev, z: e.target.value} : prev))
                  }
                  className="w-full h-8 px-2 rounded border border-slate-300 bg-slate-50 font-mono font-bold text-slate-900 text-right"
                />
              </label>
              <label className="block">
                <span className="text-[10px] font-bold text-slate-500">符号</span>
                <input
                  type="text"
                  value={tapKnownPtDraft.code}
                  onChange={(e) =>
                    setTapKnownPtDraft((prev) => (prev ? {...prev, code: e.target.value} : prev))
                  }
                  className="w-full h-8 px-2 rounded border border-slate-300 bg-slate-50 font-bold text-slate-900"
                />
              </label>
            </div>

            <div className="font-mono text-[10.5px] text-slate-600 tabular-nums bg-slate-50 rounded px-2 py-1 border border-slate-200">
              第{zone}系: X {tapKnownPtDraft.x.toFixed(3)} · Y {tapKnownPtDraft.y.toFixed(3)}
              {tapKnownPtDraft.lat !== undefined && tapKnownPtDraft.lon !== undefined && (
                <span className="ml-2 text-slate-400">
                  ({tapKnownPtDraft.lat.toFixed(5)}, {tapKnownPtDraft.lon.toFixed(5)})
                </span>
              )}
            </div>

            <div className="flex items-center justify-end gap-1.5 pt-0.5">
              <button
                type="button"
                onClick={() => setTapKnownPtDraft(null)}
                className="min-h-[36px] px-3 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-700 font-bold"
              >
                キャンセル
              </button>
              <button
                type="button"
                disabled={!tapKnownPtDraft.name.trim()}
                onClick={() => {
                  const zNum = parseFloat(tapKnownPtDraft.z);
                  const cleanName = tapKnownPtDraft.name.trim();
                  onPromoteGisFeature(
                    {
                      name: cleanName,
                      x: tapKnownPtDraft.x,
                      y: tapKnownPtDraft.y,
                      z: Number.isFinite(zNum) ? Number(zNum.toFixed(3)) : 0,
                      code: tapKnownPtDraft.code.trim() || '既知点',
                      type: 'control',
                      note:
                        tapKnownPtDraft.lat !== undefined && tapKnownPtDraft.lon !== undefined
                          ? `WGS84 ${tapKnownPtDraft.lat.toFixed(6)}, ${tapKnownPtDraft.lon.toFixed(6)}`
                          : undefined,
                    },
                    'register'
                  );
                  setGisNotice(`既知点「${cleanName}」を登録しました`);
                  setTapKnownPtDraft(null);
                }}
                className="min-h-[36px] px-3 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] disabled:opacity-50 text-slate-950 font-extrabold"
              >
                既知点に登録
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
