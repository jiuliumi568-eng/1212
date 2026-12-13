import React, {useMemo, useState} from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRightLeft,
  CheckCircle2,
  Crosshair,
  Download,
  Map as MapIcon,
  Menu,
  Navigation,
  Plus,
  RotateCcw,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  BackgroundMapType,
  CrossSectionRecord,
  CrossSectionSample,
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
  DEFAULT_RADIAL_POINT_KINDS,
  degToRad,
  formatDMS,
  normalizeRad,
  radToDeg,
} from '../utils/surveyMath';
import {triggerFileDownload} from '../utils/simaExchange';
import {TargetBadgeButton} from './FieldPocketChrome';
import {SurveyPlanMap} from './SurveyPlanMap';
import {
  IconCrossIllust,
  IconLongitudinalIllust,
  IconMoveStationIllust,
  IconRadialCrossIllust,
  IconStationSetupIllust,
} from './SokurimoIcons';

interface CrossSectionPanelProps {
  jobName: string;
  points: SurveyPoint[];
  lines?: SurveyLine[];
  observations?: RawObservation[];
  station: StationSetup;
  telemetry: S5Telemetry;
  simPrism?: {x: number; y: number; z: number};
  scaleFactor: number;
  selectedPrism: PrismPreset;
  ht: number;
  htUnset?: boolean;
  records: CrossSectionRecord[];
  backsightToleranceMm?: number;
  isSimulator?: boolean;
  zone?: number;
  curvatureRefraction?: boolean;
  backgroundMap?: BackgroundMapType;
  onChangeBackgroundMap?: (bg: BackgroundMapType) => void;
  mapOverlay?: MapOverlayConfig | null;
  onMoveSimPrism?: (x: number, y: number, z?: number) => void;
  onTurnToPoint?: (pt: SurveyPoint) => void;
  onMeasureSingle: () => Promise<S5Telemetry>;
  onCancelMeasure?: () => void;
  onOpenStationSetup: () => void;
  onOpenTargetConfig?: () => void;
  onApplyStation?: (setup: StationSetup) => void;
  onSaveRecord: (rec: CrossSectionRecord) => void;
  onDeleteRecord: (id: string) => void;
  persistedScreen?: 'hub' | 'work';
  onChangePersistedScreen?: (s: 'hub' | 'work') => void;
  persistedMode?: CrossSectionRecord['mode'];
  onChangePersistedMode?: (m: CrossSectionRecord['mode']) => void;
  persistedSamples?: CrossSectionSample[];
  onChangePersistedSamples?: React.Dispatch<React.SetStateAction<CrossSectionSample[]>>;
  radialPointKinds?: string[];
  defaultSampleName?: string;
}

type RadialAxisMode = 'auto' | 'azimuth' | 'hd';
type CandidateTab = 'samples' | 'points';

interface OverlapCandidate {
  id: string;
  source: 'sample' | 'point';
  name: string;
  kind?: string;
  x: number;
  y: number;
  z: number;
  offsetM?: number;
  subLabel: string;
}

interface OverlapObservation {
  id: string;
  pointId: string;
  pointName: string;
  source: 'sample' | 'point';
  x: number;
  y: number;
  z: number;
  haRad: number;
  vaRad: number;
  sd: number;
  ht: number;
  ppm: number;
  rawZBeforeAdjust: number;
  deltaZM: number;
  adjustedStationZ: number;
  createdPointName: string;
  createdKind: string;
}

const MODE_LABELS: Record<CrossSectionRecord['mode'], string> = {
  longitudinal: '縦断観測',
  cross: '横断観測',
  radial_cross: '放射横断観測',
};

const BACKGROUND_MAP_OPTIONS: Array<{id: BackgroundMapType; label: string}> = [
  {id: 'grid', label: '白紙(グリッド)'},
  {id: 'gsi_pale', label: '地理院 淡色'},
  {id: 'gsi_std', label: '地理院 標準'},
  {id: 'gsi_photo', label: '地理院 航空写真'},
  {id: 'gsi_blank', label: '地理院 白地図'},
  {id: 'osm', label: 'OSM地図'},
];

const MODE_BADGES: Record<CrossSectionRecord['mode'], string> = {
  longitudinal: '縦断',
  cross: '横断',
  radial_cross: '放射横断',
};

function stepSampleName(current: string, existingNames: Set<string> | CrossSectionSample[]): string {
  const used =
    existingNames instanceof Set
      ? existingNames
      : new Set(existingNames.map((s) => s.pointName));
  const m = current.match(/^(.*?)(\d+)$/);
  const prefix = m ? m[1] : current;
  let num = m ? parseInt(m[2], 10) + 1 : 1;
  const width = m ? m[2].length : 1;
  let candidate = `${prefix}${String(num).padStart(width, '0')}`;
  while (used.has(candidate)) {
    num += 1;
    candidate = `${prefix}${String(num).padStart(width, '0')}`;
  }
  return candidate;
}

export const CrossSectionPanel: React.FC<CrossSectionPanelProps> = ({
  jobName,
  points,
  lines = [],
  observations = [],
  station,
  telemetry,
  simPrism,
  scaleFactor,
  selectedPrism,
  ht,
  htUnset = false,
  records,
  backsightToleranceMm = 15,
  isSimulator = false,
  zone = 2,
  curvatureRefraction = true,
  backgroundMap = 'gsi_pale',
  onChangeBackgroundMap,
  mapOverlay = null,
  onMoveSimPrism,
  onTurnToPoint,
  onMeasureSingle,
  onCancelMeasure,
  onOpenStationSetup,
  onOpenTargetConfig,
  onApplyStation,
  onSaveRecord,
  onDeleteRecord,
  persistedScreen,
  onChangePersistedScreen,
  persistedMode,
  onChangePersistedMode,
  persistedSamples,
  onChangePersistedSamples,
  radialPointKinds,
  defaultSampleName = 'C1',
}) => {
  const effectiveRadialKinds = useMemo(() => {
    const base =
      radialPointKinds && radialPointKinds.length > 0
        ? radialPointKinds
        : DEFAULT_RADIAL_POINT_KINDS;
    return base.includes('任意') ? base : [...base, '任意'];
  }, [radialPointKinds]);
  const [internalScreen, setInternalScreen] = useState<'hub' | 'work'>('hub');
  const [workView, setWorkView] = useState<'profile' | 'map'>('profile');
  const [internalMode, setInternalMode] = useState<CrossSectionRecord['mode']>('cross');
  const [stationLabel, setStationLabel] = useState('NO.0+10.0');
  const [chainageM, setChainageM] = useState('10.000');
  const [bpId, setBpId] = useState<string>(points[0]?.id ?? '');
  const [epId, setEpId] = useState<string>(points[1]?.id ?? points[0]?.id ?? '');

  // Radial Cross-Section specific controls
  const [radialAxisMode, setRadialAxisMode] = useState<RadialAxisMode>('auto');
  const [radialCenterId, setRadialCenterId] = useState<string>('__station__');
  const [radialAzDeg, setRadialAzDeg] = useState<string>('90.000');
  const [sectionOrigin, setSectionOrigin] = useState<{
    name: string;
    x: number;
    y: number;
  } | null>(null);

  const [internalSamples, setInternalSamples] = useState<CrossSectionSample[]>([]);

  const screen = persistedScreen ?? internalScreen;
  const setScreen = onChangePersistedScreen ?? setInternalScreen;
  const mode = persistedMode ?? internalMode;
  const setMode = onChangePersistedMode ?? setInternalMode;
  const samples = persistedSamples ?? internalSamples;
  const setSamples = onChangePersistedSamples ?? setInternalSamples;

  const [poleVOffset, setPoleVOffset] = useState('0.000');
  const [poleHOffset, setPoleHOffset] = useState('0.000');
  const [sampleName, setSampleName] = useState(defaultSampleName || 'C1');
  const [sampleKind, setSampleKind] = useState<string>(
    effectiveRadialKinds.find((k) => k !== '任意') ?? 'CB天'
  );
  const [customKindText, setCustomKindText] = useState<string>('');
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Overlap Point Observation & Height-Only Adjustment (ダブり点観測) state
  const [showHeaderMenu, setShowHeaderMenu] = useState(false);
  const [showMoveModal, setShowMoveModal] = useState(false);
  const [candidateTab, setCandidateTab] = useState<CandidateTab>('samples');
  const [overlapHtInput, setOverlapHtInput] = useState(() => ht.toFixed(3));
  const [overlapHtUnset, setOverlapHtUnset] = useState<boolean>(htUnset);
  const [selectedOverlapIds, setSelectedOverlapIds] = useState<string[]>([]);
  const [overlapObsList, setOverlapObsList] = useState<OverlapObservation[]>([]);
  const [moveHistory, setMoveHistory] = useState<string[]>([]);
  const [moveError, setMoveError] = useState<string | null>(null);

  const isStationReady = station.isOriented && station.setupConfirmed !== false;

  const resolvedSampleKind =
    mode === 'radial_cross'
      ? sampleKind === '任意'
        ? customKindText.trim()
        : sampleKind
      : '';

  const bp = points.find((p) => p.id === bpId) ?? points[0] ?? null;
  const ep = points.find((p) => p.id === epId) ?? points[1] ?? points[0] ?? null;

  const alignment = useMemo(() => {
    if (!bp || !ep || bp.id === ep.id) return null;
    return calcAzimuthAndDist(bp.x, bp.y, bp.z, ep.x, ep.y, ep.z);
  }, [bp, ep]);

  // Live predicted point for telemetry preview
  const livePos = useMemo(
    () =>
      calcPointFromPolar({
        stationX: station.stationX,
        stationY: station.stationY,
        stationZ: station.stationZ,
        hi: station.hi,
        ht,
        haRad: telemetry.haRad,
        vaRad: telemetry.vaRad,
        sd: telemetry.sd,
        zeroOffsetRad: station.backsightZeroOffsetRad,
        scaleFactor,
        prismConstMm: selectedPrism.constantMm,
        ppm: telemetry.ppm,
        face: telemetry.face,
        curvatureRefraction,
      }),
    [
      station.stationX,
      station.stationY,
      station.stationZ,
      station.hi,
      station.backsightZeroOffsetRad,
      ht,
      telemetry.haRad,
      telemetry.vaRad,
      telemetry.sd,
      telemetry.ppm,
      telemetry.face,
      scaleFactor,
      selectedPrism.constantMm,
      curvatureRefraction,
    ]
  );

  // Overlap candidate list: observed section points & job points
  const sampleCandidates = useMemo<OverlapCandidate[]>(
    () =>
      samples.map((s) => ({
        id: `sample:${s.id}`,
        source: 'sample',
        name: s.pointName,
        kind: s.kind,
        x: s.x,
        y: s.y,
        z: s.elevationZ,
        offsetM: s.offsetM,
        subLabel: `${s.kind ? `${s.kind} · ` : ''}離 ${s.offsetM.toFixed(3)}m · Z ${s.elevationZ.toFixed(3)}m`,
      })),
    [samples]
  );

  const pointCandidates = useMemo<OverlapCandidate[]>(
    () =>
      points.map((p) => ({
        id: `point:${p.id}`,
        source: 'point',
        name: p.name,
        kind: p.code || undefined,
        x: p.x,
        y: p.y,
        z: p.z,
        subLabel: `${p.code || '登録点'} · Z ${p.z.toFixed(3)}m`,
      })),
    [points]
  );

  const allOverlapCandidates = useMemo(
    () => [...sampleCandidates, ...pointCandidates],
    [sampleCandidates, pointCandidates]
  );

  // Calculate height-only adjustment (Z) from observed overlap points.
  // XY position & backsight orientation stay strictly as computed by Station Setup (器械点設置)!
  const moveCalculation = useMemo(() => {
    if (overlapObsList.length === 0) return null;

    const stationZs = overlapObsList.map((o) => o.adjustedStationZ);
    const adjustedStationZ =
      stationZs.reduce((sum, z) => sum + z, 0) / stationZs.length;
    const avgDeltaZ =
      overlapObsList.reduce((sum, o) => sum + o.deltaZM, 0) / overlapObsList.length;

    const minZ = Math.min(...stationZs);
    const maxZ = Math.max(...stationZs);
    const zSpreadMm = Math.round((maxZ - minZ) * 1000 * 10) / 10;
    const maxAbsDz = Math.max(...stationZs.map((z) => Math.abs(z - adjustedStationZ)));

    const setup: StationSetup = {
      ...station,
      isOriented: true,
      setupConfirmed: true,
      stationZ: adjustedStationZ,
      hi: 0, // HI omitted — absorbed directly into stationZ by overlap height adjustment
      residuals: {
        dX: station.residuals?.dX ?? 0,
        dY: station.residuals?.dY ?? 0,
        dZ: maxAbsDz,
        dHzSec: station.residuals?.dHzSec ?? 0,
      },
    };

    const previewSamples = overlapObsList.map((o) => {
      const pos = calcPointFromPolar({
        stationX: setup.stationX,
        stationY: setup.stationY,
        stationZ: setup.stationZ,
        hi: 0,
        ht: o.ht,
        haRad: o.haRad,
        vaRad: o.vaRad,
        sd: o.sd,
        zeroOffsetRad: setup.backsightZeroOffsetRad,
        scaleFactor,
        prismConstMm: selectedPrism.constantMm,
        ppm: o.ppm,
        face: 1,
        curvatureRefraction,
      });
      return {
        obsId: o.id,
        sourceName: o.pointName,
        createdPointName: o.createdPointName,
        createdKind: o.createdKind,
        x: pos.x,
        y: pos.y,
        z: pos.z,
        residualDzMm: Math.round((pos.z - o.z) * 1000 * 10) / 10,
      };
    });

    return {
      setup,
      deltaZM: avgDeltaZ,
      zSpreadMm,
      withinTol: zSpreadMm <= backsightToleranceMm,
      previewSamples,
    };
  }, [
    overlapObsList,
    station,
    scaleFactor,
    selectedPrism.constantMm,
    backsightToleranceMm,
    curvatureRefraction,
  ]);

  const effectiveOrigin = sectionOrigin ?? {
    name: station.stationName,
    x: station.stationX,
    y: station.stationY,
  };

  // Re-project radial_cross samples dynamically based on axis settings
  const projectedSamples = useMemo(() => {
    if (samples.length === 0) return [];
    if (mode !== 'radial_cross') {
      return [...samples].sort((a, b) => a.offsetM - b.offsetM);
    }

    if (radialAxisMode === 'hd') {
      return samples
        .map((s) => {
          const hdFromOrigin = Math.hypot(s.x - effectiveOrigin.x, s.y - effectiveOrigin.y);
          return {...s, offsetM: Number((hdFromOrigin + (s.hOffsetM ?? 0)).toFixed(3))};
        })
        .sort((a, b) => a.offsetM - b.offsetM);
    }

    // Determine origin (center)
    let originX = effectiveOrigin.x;
    let originY = effectiveOrigin.y;
    if (radialCenterId === '__first__') {
      originX = samples[0].x;
      originY = samples[0].y;
    } else if (radialCenterId !== '__station__') {
      const centerPt = points.find((p) => p.id === radialCenterId);
      if (centerPt) {
        originX = centerPt.x;
        originY = centerPt.y;
      }
    }

    // Determine section axis unit vector
    let azRad = degToRad(parseFloat(radialAzDeg) || 0);
    if (radialAxisMode === 'auto') {
      if (samples.length >= 2) {
        const first = samples[0];
        const last = samples[samples.length - 1];
        const dxSpan = last.x - first.x;
        const dySpan = last.y - first.y;
        if (Math.hypot(dxSpan, dySpan) > 0.01) {
          azRad = Math.atan2(dySpan, dxSpan);
        }
      } else {
        const dx1 = samples[0].x - effectiveOrigin.x;
        const dy1 = samples[0].y - effectiveOrigin.y;
        if (Math.hypot(dx1, dy1) > 0.01) {
          azRad = Math.atan2(dy1, dx1);
        }
      }
    }

    const ux = Math.cos(azRad);
    const uy = Math.sin(azRad);

    return samples
      .map((s) => {
        const proj = (s.x - originX) * ux + (s.y - originY) * uy + (s.hOffsetM ?? 0);
        return {...s, offsetM: Number(proj.toFixed(3))};
      })
      .sort((a, b) => a.offsetM - b.offsetM);
  }, [
    samples,
    mode,
    radialAxisMode,
    radialCenterId,
    radialAzDeg,
    points,
    effectiveOrigin.x,
    effectiveOrigin.y,
  ]);

  // IMPORTANT: Keep all hooks BEFORE any conditional early return!
  const profileBounds = useMemo(() => {
    if (projectedSamples.length === 0) return null;
    const minOff = Math.min(
      mode === 'radial_cross' && radialAxisMode === 'hd' ? 0 : -2,
      ...projectedSamples.map((s) => s.offsetM)
    );
    const maxOff = Math.max(minOff + 2, ...projectedSamples.map((s) => s.offsetM));
    const minZ = Math.min(...projectedSamples.map((s) => s.elevationZ)) - 0.5;
    const maxZ = Math.max(...projectedSamples.map((s) => s.elevationZ)) + 0.5;
    return {minOff, maxOff, minZ, maxZ};
  }, [projectedSamples, mode, radialAxisMode]);

  // Temporary map points & section polyline for Plan Map view
  const mapPreviewPoints = useMemo<SurveyPoint[]>(() => {
    const tempPts: SurveyPoint[] = projectedSamples.map((s) => ({
      id: `xs_pt_${s.id}`,
      name: s.pointName,
      x: s.x,
      y: s.y,
      z: s.elevationZ,
      code: s.kind || MODE_BADGES[mode],
      type: 'measured',
      createdAt: '',
    }));
    return [...points, ...tempPts];
  }, [points, projectedSamples, mode]);

  const mapPreviewLines = useMemo<SurveyLine[]>(() => {
    if (projectedSamples.length < 2) return lines;
    return [
      ...lines,
      {
        id: 'xs_preview_line',
        name: `${stationLabel}_断面線`,
        style: 'center',
        pointIds: projectedSamples.map((s) => `xs_pt_${s.id}`),
      },
    ];
  }, [lines, projectedSamples, stationLabel]);

  const handleSetRadialAzFromTelescope = () => {
    const f1Ha =
      telemetry.face === 1 ? telemetry.haRad : normalizeRad(telemetry.haRad - Math.PI);
    const currentAz = normalizeRad(f1Ha + station.backsightZeroOffsetRad);
    const deg = radToDeg(currentAz);
    setRadialAzDeg(deg.toFixed(3));
    setRadialAxisMode('azimuth');
    setNotice(`断面方向角を現在視準方向 (${formatDMS(currentAz)}) に設定しました`);
    setErrorMsg(null);
  };

  const handleObserveSample = async () => {
    setErrorMsg(null);
    try {
      const meas = await onMeasureSingle();
      if (meas.lastMeasureError) {
        setErrorMsg(
          meas.lastMeasureError.includes('中止')
            ? meas.lastMeasureError
            : `測距エラー: ${meas.lastMeasureError}`
        );
        return;
      }
      const pos = calcPointFromPolar({
        stationX: station.stationX,
        stationY: station.stationY,
        stationZ: station.stationZ,
        hi: station.hi,
        ht,
        haRad: meas.haRad,
        vaRad: meas.vaRad,
        sd: meas.sd,
        zeroOffsetRad: station.backsightZeroOffsetRad,
        scaleFactor,
        prismConstMm: selectedPrism.constantMm,
        ppm: meas.ppm,
        face: meas.face,
        curvatureRefraction,
      });

      const vOff = parseFloat(poleVOffset) || 0;
      const hOff = parseFloat(poleHOffset) || 0;
      const zFinal = pos.z + vOff;

      if (samples.length === 0) {
        setSectionOrigin({
          name: station.stationName,
          x: station.stationX,
          y: station.stationY,
        });
      }

      const computeSectionOffset = (
        px: number,
        py: number,
        refOrigin: {x: number; y: number},
        hOff: number
      ): number => {
        if (mode === 'cross' && bp && ep && alignment && alignment.hd > 0.001) {
          const ux = Math.cos(alignment.azimuthRad);
          const uy = Math.sin(alignment.azimuthRad);
          const rx = -uy;
          const ry = ux;
          const dx = px - bp.x;
          const dy = py - bp.y;
          return dx * rx + dy * ry + hOff;
        }
        if (mode === 'longitudinal' && bp && ep && alignment && alignment.hd > 0.001) {
          const ux = Math.cos(alignment.azimuthRad);
          const uy = Math.sin(alignment.azimuthRad);
          const dx = px - bp.x;
          const dy = py - bp.y;
          return dx * ux + dy * uy + hOff;
        }
        if (mode === 'radial_cross') {
          return Math.hypot(px - refOrigin.x, py - refOrigin.y) + hOff;
        }
        return hOff;
      };

      const refOrigin =
        samples.length === 0
          ? {x: station.stationX, y: station.stationY}
          : effectiveOrigin;
      const offsetM = computeSectionOffset(pos.x, pos.y, refOrigin, hOff);

      const resolvedName = sampleName.trim() || `C${samples.length + 1}`;
      const nextSample: CrossSectionSample = {
        id: `xs_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        pointName: resolvedName,
        kind: resolvedSampleKind || undefined,
        offsetM: Number(offsetM.toFixed(3)),
        hOffsetM: hOff !== 0 ? Number(hOff.toFixed(3)) : undefined,
        elevationZ: Number(zFinal.toFixed(3)),
        x: Number(pos.x.toFixed(4)),
        y: Number(pos.y.toFixed(4)),
        note: `ST:${station.stationName}`,
        haRad: meas.haRad,
        vaRad: meas.vaRad,
        sd: meas.sd,
        hd: pos.hd,
        vd: pos.vd,
        ht,
        htUnset: htUnset || undefined,
      };

      const nextList = [...samples, nextSample];
      setSamples(nextList);
      setSampleName(stepSampleName(resolvedName, nextList));
      const kindTag = nextSample.kind ? `[${nextSample.kind}] ` : '';
      setNotice(
        mode === 'radial_cross'
          ? `${kindTag}${nextSample.pointName} 観測 (HD ${Math.hypot(pos.x - station.stationX, pos.y - station.stationY).toFixed(3)}m / Z ${nextSample.elevationZ.toFixed(3)}m)`
          : `${nextSample.pointName} (距離 ${nextSample.offsetM.toFixed(3)}m / Z ${nextSample.elevationZ.toFixed(3)}m)`
      );
    } catch (err) {
      setErrorMsg(`観測エラー: ${(err as Error).message || '測距に失敗しました'}`);
    }
  };

  const handleOpenMoveModal = () => {
    setOverlapHtInput(ht.toFixed(3));
    setOverlapHtUnset(htUnset);
    setOverlapObsList([]);
    setMoveError(null);
    if (sampleCandidates.length > 0) {
      setCandidateTab('samples');
      setSelectedOverlapIds([sampleCandidates[sampleCandidates.length - 1].id]);
    } else {
      setCandidateTab('points');
      setSelectedOverlapIds(pointCandidates[0] ? [pointCandidates[0].id] : []);
    }
    setShowMoveModal(true);
  };

  const toggleOverlapSelection = (candId: string) => {
    setSelectedOverlapIds((prev) =>
      prev.includes(candId) ? prev.filter((id) => id !== candId) : [...prev, candId]
    );
  };

  const handleObserveOverlapCandidate = async (candId: string) => {
    const cand = allOverlapCandidates.find((c) => c.id === candId);
    if (!cand) return;
    setMoveError(null);
    try {
      const meas = await onMeasureSingle();
      if (meas.lastMeasureError) {
        setMoveError(`測距エラー: ${meas.lastMeasureError}`);
        return;
      }
      const f1Ha = meas.face === 1 ? meas.haRad : normalizeRad(meas.haRad - Math.PI);
      const f1Va = meas.face === 1 ? meas.vaRad : normalizeRad(Math.PI * 2 - meas.vaRad);
      const obsHt = overlapHtUnset ? 0 : parseFloat(overlapHtInput) || 0;

      // Compute VD consistently with calcPointFromPolar (prism const, ppm, Earth curvature/refraction)
      const polarZero = calcPointFromPolar({
        stationX: station.stationX,
        stationY: station.stationY,
        stationZ: 0,
        hi: 0,
        ht: obsHt,
        haRad: f1Ha,
        vaRad: f1Va,
        sd: meas.sd,
        zeroOffsetRad: station.backsightZeroOffsetRad,
        scaleFactor,
        prismConstMm: selectedPrism.constantMm,
        ppm: meas.ppm,
        face: 1,
        curvatureRefraction,
      });

      const rawZBeforeAdjust = station.stationZ + station.hi + polarZero.z;
      const deltaZM = cand.z - rawZBeforeAdjust;
      const adjustedStationZ = cand.z - polarZero.z;

      const existingEntry = overlapObsList.find((o) => o.pointId === cand.id);
      const usedNames = new Set([
        ...samples.map((s) => s.pointName),
        ...overlapObsList
          .filter((o) => o.pointId !== cand.id)
          .map((o) => o.createdPointName),
      ]);
      const baseSeed = sampleName.trim() || (mode === 'radial_cross' ? 'R1' : 'C1');
      const autoName = usedNames.has(baseSeed)
        ? stepSampleName(baseSeed, usedNames)
        : baseSeed;

      const entry: OverlapObservation = {
        id: `ov_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        pointId: cand.id,
        pointName: cand.name,
        source: cand.source,
        x: cand.x,
        y: cand.y,
        z: cand.z,
        haRad: f1Ha,
        vaRad: f1Va,
        sd: meas.sd,
        ht: obsHt,
        ppm: meas.ppm,
        rawZBeforeAdjust,
        deltaZM,
        adjustedStationZ,
        createdPointName: existingEntry?.createdPointName ?? autoName,
        createdKind:
          existingEntry?.createdKind ??
          cand.kind ??
          (mode === 'radial_cross' ? resolvedSampleKind || 'マンホール' : ''),
      };

      setOverlapObsList((prev) => [...prev.filter((o) => o.pointId !== cand.id), entry]);
      if (!selectedOverlapIds.includes(cand.id)) {
        setSelectedOverlapIds((prev) => [...prev, cand.id]);
      }
    } catch (err) {
      setMoveError(`ダブり点観測エラー: ${(err as Error).message || '測距に失敗しました'}`);
    }
  };

  const handleAimSimAtCandidate = (candId: string) => {
    const cand = allOverlapCandidates.find((c) => c.id === candId);
    if (!cand) return;
    if (onMoveSimPrism) {
      onMoveSimPrism(cand.x, cand.y, cand.z);
    }
  };

  const handleConfirmStationMove = () => {
    if (!moveCalculation || !onApplyStation) return;
    const {setup, deltaZM} = moveCalculation;

    const refOrigin =
      samples.length === 0
        ? {x: setup.stationX, y: setup.stationY}
        : effectiveOrigin;

    if (samples.length === 0) {
      setSectionOrigin({
        name: setup.stationName,
        x: setup.stationX,
        y: setup.stationY,
      });
    }

    const vOff = parseFloat(poleVOffset) || 0;
    const hOff = parseFloat(poleHOffset) || 0;

    // Create new observation point(s) from the overlap shot(s) using station setup XY & adjusted height
    const newOverlapSamples: CrossSectionSample[] = overlapObsList.map((o) => {
      const pos = calcPointFromPolar({
        stationX: setup.stationX,
        stationY: setup.stationY,
        stationZ: setup.stationZ,
        hi: 0,
        ht: o.ht,
        haRad: o.haRad,
        vaRad: o.vaRad,
        sd: o.sd,
        zeroOffsetRad: setup.backsightZeroOffsetRad,
        scaleFactor,
        prismConstMm: selectedPrism.constantMm,
        ppm: o.ppm,
        face: 1,
        curvatureRefraction,
      });

      let offsetM = hOff;
      if (mode === 'cross' && bp && ep && alignment && alignment.hd > 0.001) {
        const ux = Math.cos(alignment.azimuthRad);
        const uy = Math.sin(alignment.azimuthRad);
        const rx = -uy;
        const ry = ux;
        offsetM = (pos.x - bp.x) * rx + (pos.y - bp.y) * ry + hOff;
      } else if (mode === 'longitudinal' && bp && ep && alignment && alignment.hd > 0.001) {
        const ux = Math.cos(alignment.azimuthRad);
        const uy = Math.sin(alignment.azimuthRad);
        offsetM = (pos.x - bp.x) * ux + (pos.y - bp.y) * uy + hOff;
      } else if (mode === 'radial_cross') {
        offsetM = Math.hypot(pos.x - refOrigin.x, pos.y - refOrigin.y) + hOff;
      }

      const fallbackName = stepSampleName(sampleName.trim() || 'R1', samples);
      return {
        id: `xs_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        pointName: o.createdPointName.trim() || fallbackName,
        kind: o.createdKind.trim() || undefined,
        offsetM: Number(offsetM.toFixed(3)),
        hOffsetM: hOff !== 0 ? Number(hOff.toFixed(3)) : undefined,
        elevationZ: Number((pos.z + vOff).toFixed(3)),
        x: Number(pos.x.toFixed(4)),
        y: Number(pos.y.toFixed(4)),
        note: `ST:${setup.stationName} · ダブり:${o.pointName}`,
        haRad: o.haRad,
        vaRad: o.vaRad,
        sd: o.sd,
        hd: pos.hd,
        vd: pos.vd,
        ht: o.ht,
      };
    });

    const nextList = [...samples, ...newOverlapSamples];
    setSamples(nextList);
    if (newOverlapSamples.length > 0) {
      const lastCreatedName = newOverlapSamples[newOverlapSamples.length - 1].pointName;
      setSampleName(stepSampleName(lastCreatedName, nextList));
    }

    onApplyStation(setup);
    const tieNames = overlapObsList.map((o) => o.pointName).join('・');
    const createdNames = newOverlapSamples.map((s) => s.pointName).join('・');
    const summary = `ダブり${tieNames} (高さ調整 ${deltaZM >= 0 ? '+' : ''}${deltaZM.toFixed(3)}m / 観測点 ${createdNames} 作成)`;
    setMoveHistory((prev) => [summary, ...prev]);
    setNotice(`ダブり点高さ調整完了: ${summary}`);
    setShowMoveModal(false);
  };

  const handleDeleteSample = (id: string) => {
    setSamples((prev) => prev.filter((s) => s.id !== id));
  };

  const handleSaveSection = () => {
    if (projectedSamples.length === 0) return;
    const centerSample =
      projectedSamples.reduce((best, s) =>
        Math.abs(s.offsetM) < Math.abs(best.offsetM) ? s : best
      ) ?? projectedSamples[0];
    onSaveRecord({
      id: `cs_${Date.now()}`,
      mode,
      stationLabel: stationLabel.trim() || 'NO.0',
      chainageM: parseFloat(chainageM) || 0,
      centerX: centerSample.x,
      centerY: centerSample.y,
      centerZ: centerSample.elevationZ,
      samples: projectedSamples,
      createdAt: new Date().toLocaleTimeString('ja-JP', {hour12: false}),
    });
    setNotice(`${stationLabel} (${MODE_BADGES[mode]}) を保存しました`);
    setSamples([]);
    setSectionOrigin(null);
    setMoveHistory([]);
    setSampleName(mode === 'radial_cross' ? 'R1' : 'C1');
  };

  const exportCsv = () => {
    const linesOut = ['測点,断面種別,点名,点種別,離れ・距離(m),地盤高Z(m),X,Y'];
    records.forEach((r) => {
      r.samples.forEach((s) => {
        linesOut.push(
          `${r.stationLabel},${MODE_BADGES[r.mode] ?? r.mode},${s.pointName},${s.kind ?? ''},${s.offsetM.toFixed(3)},${s.elevationZ.toFixed(3)},${s.x.toFixed(4)},${s.y.toFixed(4)}`
        );
      });
    });
    triggerFileDownload(
      `${jobName}_cross_section.csv`,
      linesOut.join('\r\n'),
      'text/csv;charset=utf-8'
    );
  };

  const startMode = (nextMode: CrossSectionRecord['mode']) => {
    setMode(nextMode);
    setSamples([]);
    setSectionOrigin(null);
    setMoveHistory([]);
    setNotice(null);
    setErrorMsg(null);
    setWorkView('profile');
    if (nextMode === 'radial_cross') {
      setSampleName(defaultSampleName && defaultSampleName !== 'C1' ? defaultSampleName : 'R1');
      setStationLabel((prev) => (prev.startsWith('NO.') ? '放射断面1' : prev));
    } else {
      setSampleName(defaultSampleName || 'C1');
      setStationLabel((prev) => (prev.startsWith('放射断面') ? 'NO.0+10.0' : prev));
    }
    setScreen('work');
  };

  if (screen === 'hub') {
    return (
      <div className="h-full flex flex-col bg-[#F8FAFC] text-slate-900 p-3 space-y-3 overflow-y-auto">
        {!isStationReady && (
          <div className="rounded-xl bg-amber-100 border-2 border-amber-400 px-3 py-2.5 flex items-center justify-between gap-2 text-xs text-amber-950 shrink-0">
            <div className="flex items-center gap-1.5 font-extrabold min-w-0">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
              <span>器械点が設定されていません。観測前に器械設置を行ってください</span>
            </div>
            <button
              type="button"
              onClick={onOpenStationSetup}
              className="min-h-[32px] px-3 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 text-xs font-extrabold shrink-0 whitespace-nowrap"
            >
              器械設置へ
            </button>
          </div>
        )}
        <div className="rounded-xl bg-white border border-slate-200 p-3 flex items-center gap-3 shadow-2xs">
          <div className="w-12 text-xs font-bold text-slate-500 text-center">機器</div>
          <button
            type="button"
            onClick={onOpenStationSetup}
            className="flex-1 min-h-[60px] px-3.5 rounded-xl bg-white hover:bg-[#FEFCE8] border-2 border-slate-200 hover:border-[#CA8A04] flex items-center gap-3 text-left transition-colors shadow-2xs"
          >
            {isStationReady ? (
              <IconMoveStationIllust className="w-10 h-10 shrink-0" />
            ) : (
              <IconStationSetupIllust className="w-10 h-10 shrink-0" />
            )}
            <div>
              <div className="text-sm font-extrabold text-slate-900">
                {isStationReady ? '器械点移動・再設置' : '器械設置'}
              </div>
              <div className="text-[11px] font-mono text-slate-500">
                ST:{station.stationName} · {isStationReady ? '設置済' : '未確定'}
              </div>
            </div>
          </button>
        </div>

        <div className="rounded-xl bg-white border border-slate-200 p-3 flex items-stretch gap-3 shadow-2xs">
          <div className="w-12 text-xs font-bold text-slate-500 flex items-center justify-center">
            観測
          </div>
          <div className="flex-1 space-y-2">
            {(
              [
                {
                  id: 'longitudinal',
                  title: '縦断観測',
                  desc: '中心線(BP→EP)沿いの追加距離・地盤高観測',
                  icon: <IconLongitudinalIllust className="w-10 h-10 shrink-0" />,
                },
                {
                  id: 'cross',
                  title: '横断観測',
                  desc: '路線中心線に対する左右断面オフセット・高低差',
                  icon: <IconCrossIllust className="w-10 h-10 shrink-0" />,
                },
                {
                  id: 'radial_cross',
                  title: '放射横断観測',
                  desc: '任意方向の横断観測・ダブり点観測による相対高さ調整',
                  icon: <IconRadialCrossIllust className="w-10 h-10 shrink-0" />,
                },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => startMode(item.id)}
                className="w-full min-h-[68px] px-3.5 rounded-xl bg-white hover:bg-[#FEFCE8] border-2 border-slate-200 hover:border-[#CA8A04] text-left flex items-center gap-3 transition-colors shadow-2xs"
              >
                {item.icon}
                <div className="min-w-0">
                  <div className="text-sm font-extrabold text-slate-900">{item.title}</div>
                  <div className="text-[11px] text-slate-500">{item.desc}</div>
                </div>
              </button>
            ))}
          </div>
        </div>

        {records.length > 0 && (
          <div className="rounded-xl bg-white border border-slate-200 p-3 space-y-2 text-xs shadow-2xs">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-700">記録済み断面 ({records.length}件)</span>
              <button
                type="button"
                onClick={exportCsv}
                className="min-h-[38px] px-3 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold flex items-center gap-1.5"
              >
                <Download className="w-4 h-4" />
                <span>CSV出力</span>
              </button>
            </div>
            <div className="divide-y divide-slate-200">
              {records.map((r) => (
                <div key={r.id} className="py-2 flex items-center justify-between">
                  <div>
                    <div className="font-bold text-slate-900 flex items-center gap-1.5">
                      <span className="px-1.5 py-0.5 rounded bg-[#FEF08A] text-[#92400E] text-[10px] font-extrabold">
                        {MODE_BADGES[r.mode] ?? r.mode}
                      </span>
                      <span>
                        {r.stationLabel} ({r.samples.length}点)
                      </span>
                    </div>
                    <div className="font-mono text-[11px] text-slate-500">
                      中心Z {r.centerZ.toFixed(3)}m · {r.createdAt}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDeleteRecord(r.id)}
                    aria-label="断面記録を削除"
                    className="min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-400 hover:text-red-600"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  const displayedCandidates =
    candidateTab === 'samples' ? sampleCandidates : pointCandidates;

  return (
    <div className="h-full flex flex-col bg-[#F8FAFC] text-slate-900 relative">
      {/* Sub-header: [≡] | [種別] Title (N点) | Single View Toggle [断面図⇄平面図] */}
      <div className="bg-white border-b border-slate-200 px-2 py-1.5 flex items-center justify-between gap-1.5 shrink-0 relative z-20">
        <div className="flex items-center gap-1.5 min-w-0">
          <button
            type="button"
            onClick={() => setShowHeaderMenu((v) => !v)}
            aria-label="横断メニュー"
            className={`w-11 h-10 rounded-xl border flex items-center justify-center shrink-0 transition-colors ${
              showHeaderMenu
                ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                : 'bg-slate-100 hover:bg-slate-200 border-slate-300 text-slate-800'
            }`}
          >
            <Menu className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => setScreen('hub')}
            className="min-h-[40px] px-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-300 text-xs font-bold text-slate-800 flex items-center gap-1 shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>種別</span>
          </button>
          <div className="min-w-0">
            <div className="text-xs sm:text-sm font-extrabold text-[#92400E] truncate">
              {MODE_LABELS[mode]}
            </div>
          </div>
          <span className="font-mono text-xs text-slate-600 font-bold shrink-0">
            ({projectedSamples.length}点)
          </span>
        </div>

        <button
          type="button"
          onClick={() => setWorkView((v) => (v === 'profile' ? 'map' : 'profile'))}
          className={`min-h-[40px] px-3 rounded-xl border text-xs font-extrabold flex items-center gap-1.5 shrink-0 transition-colors ${
            workView === 'map'
              ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 shadow-xs'
              : 'bg-slate-100 hover:bg-slate-200 border-slate-300 text-slate-800'
          }`}
        >
          {workView === 'profile' ? (
            <>
              <MapIcon className="w-4 h-4 text-[#B45309]" />
              <span>平面図</span>
            </>
          ) : (
            <>
              <TrendingUp className="w-4 h-4" />
              <span>断面図</span>
            </>
          )}
        </button>

        {/* [≡] Menu Drawer */}
        {showHeaderMenu && (
          <>
            <div
              className="fixed inset-0 z-30"
              onClick={() => setShowHeaderMenu(false)}
            />
            <div className="absolute left-2 top-12 z-40 w-[256px] rounded-xl bg-white border border-slate-300 shadow-2xl p-2.5 space-y-2 text-xs">
              <button
                type="button"
                onClick={() => {
                  setShowHeaderMenu(false);
                  onOpenStationSetup();
                }}
                className={`w-full min-h-[44px] px-3 rounded-xl font-extrabold text-xs flex items-center justify-center gap-1.5 border transition-colors ${
                  isStationReady
                    ? 'bg-[#FEF9C3] hover:bg-[#FEF08A] border-[#CA8A04] text-[#92400E]'
                    : 'bg-[#FACC15] hover:bg-[#EAB308] border-[#CA8A04] text-slate-950'
                }`}
              >
                {isStationReady ? (
                  <>
                    <IconMoveStationIllust className="w-5 h-5 shrink-0" />
                    <span>器械点移動・再設置 ({station.stationName})</span>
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
                  handleOpenMoveModal();
                }}
                className="w-full min-h-[42px] px-3 rounded-xl bg-slate-50 hover:bg-amber-50 border border-slate-300 text-slate-800 font-bold flex items-center justify-center gap-1.5"
              >
                <ArrowRightLeft className="w-4 h-4 text-[#B45309]" />
                <span>ダブり点観測 (高さ調整)</span>
              </button>

              {onChangeBackgroundMap && (
                <div className="pt-1.5 border-t border-slate-200 flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-slate-600 shrink-0">背景地図</span>
                  <select
                    aria-label="背景地図を選択"
                    value={backgroundMap}
                    onChange={(e) => {
                      onChangeBackgroundMap(e.target.value as BackgroundMapType);
                      setShowHeaderMenu(false);
                    }}
                    className="flex-1 min-w-0 h-9 px-2.5 rounded-lg border border-slate-300 bg-slate-50 text-xs font-bold text-slate-900 appearance-none"
                  >
                    {BACKGROUND_MAP_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          </>
        )}
      </div>

      {/* Live TS Telemetry Bar */}
      <div className="bg-slate-900 text-white px-3 py-1.5 flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums shrink-0">
        <div className="flex items-center gap-3 overflow-x-auto">
          <span>
            <span className="text-slate-400">HA </span>
            {formatDMS(normalizeRad(telemetry.haRad))}
          </span>
          <span>
            <span className="text-slate-400">HD </span>
            {telemetry.hd.toFixed(3)}m
          </span>
          <span>
            <span className="text-slate-400">Z </span>
            {livePos.z.toFixed(3)}m
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <TargetBadgeButton
            selectedPrism={selectedPrism}
            onClick={onOpenTargetConfig}
            variant="dark"
          />
          <span
            className={`px-1.5 py-0.5 rounded text-[10px] font-sans font-bold shrink-0 ${
              telemetry.prismLocked || telemetry.edmMode === 'DR'
                ? 'bg-emerald-600 text-white'
                : 'bg-amber-600 text-white'
            }`}
          >
            {telemetry.edmMode === 'DR'
              ? 'ノンプリ'
              : telemetry.prismLocked
              ? '追尾中'
              : '未ロック'}
          </span>
        </div>
      </div>

      {/* Active Station Bar (No duplicate warning banner) */}
      <div className="bg-amber-50 border-b border-amber-200 px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
        <div className="min-w-0 flex-1 basis-[175px]">
          <div className="font-mono font-extrabold text-[#92400E] truncate flex items-center gap-1.5">
            <span>
              ST:{station.stationName} · Z:{(station.stationZ + station.hi).toFixed(3)}m
            </span>
            {station.hiUnset && (
              <span className="px-1.5 py-0.5 rounded bg-slate-200 text-slate-700 text-[10px] font-sans font-extrabold shrink-0">
                HI設定なし
              </span>
            )}
            {!isStationReady && (
              <span className="px-1.5 py-0.5 rounded bg-amber-100 border border-amber-300 text-amber-800 text-[10px] font-sans font-extrabold shrink-0">
                仮座標
              </span>
            )}
          </div>
          {moveHistory.length > 0 && (
            <div className="text-[10.5px] font-mono text-emerald-700 truncate">
              {moveHistory[0]}
            </div>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0 ml-auto">
          {!isStationReady && (
            <button
              type="button"
              onClick={onOpenStationSetup}
              className="min-h-[40px] px-3 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs flex items-center gap-1.5 whitespace-nowrap"
            >
              <IconStationSetupIllust className="w-5 h-5 shrink-0" />
              <span>器械設置</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleOpenMoveModal}
            className="min-h-[40px] px-3 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold text-xs flex items-center gap-1 shadow-2xs whitespace-nowrap"
          >
            <ArrowRightLeft className="w-4 h-4" />
            <span>ダブり点観測</span>
          </button>
        </div>
      </div>

      {!isStationReady && (
        <div className="bg-amber-100 border-b-2 border-amber-400 px-3 py-1.5 flex items-center justify-between gap-2 text-xs text-amber-950 shrink-0">
          <div className="flex items-center gap-1.5 font-extrabold min-w-0">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
            <span className="truncate">
              器械点が設定されていません。観測前に器械設置を行ってください
            </span>
          </div>
          <button
            type="button"
            onClick={onOpenStationSetup}
            className="min-h-[28px] px-2.5 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 text-[11px] font-extrabold shrink-0 whitespace-nowrap"
          >
            器械設置へ
          </button>
        </div>
      )}

      {workView === 'map' ? (
        <div className="flex-1 min-h-0 flex flex-col">
          <SurveyPlanMap
            points={mapPreviewPoints}
            lines={mapPreviewLines}
            observations={observations}
            station={station}
            telemetry={telemetry}
            simPrism={simPrism ?? {x: station.stationX + 10, y: station.stationY + 5, z: station.stationZ}}
            stakeoutTargetId={null}
            isSimulator={isSimulator}
            zone={zone}
            backgroundMap={backgroundMap}
            onChangeBackgroundMap={onChangeBackgroundMap}
            mapOverlay={mapOverlay}
            onSelectPoint={() => {}}
            onMoveSimPrism={onMoveSimPrism ?? (() => {})}
            onAddLine={() => {}}
            onTurnToPoint={onTurnToPoint}
            hideTopToolbar={true}
            hideFloatingCadButton={true}
            className="h-full border-0 rounded-none"
          />
        </div>
      ) : (
        <div className="relative flex-1 min-h-0 flex flex-col overflow-hidden">
          <div className="flex-1 overflow-y-auto p-3 space-y-2.5 text-xs">
          {/* Mode-specific Header Settings */}
          <div className="rounded-xl bg-white border border-slate-200 p-2.5 space-y-2 shadow-2xs">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[10.5px] text-slate-500 font-bold mb-0.5">
                  {mode === 'radial_cross' ? '断面名' : '測点名'}
                </label>
                <input
                  type="text"
                  value={stationLabel}
                  onChange={(e) => setStationLabel(e.target.value)}
                  className="w-full h-10 px-2.5 rounded-xl bg-slate-50 border border-slate-300 text-slate-900 font-mono font-bold text-sm"
                />
              </div>
              <div>
                <label className="block text-[10.5px] text-slate-500 font-bold mb-0.5">
                  追加距離 (m)
                </label>
                <input
                  type="number"
                  step="0.1"
                  value={chainageM}
                  onChange={(e) => setChainageM(e.target.value)}
                  className="w-full h-10 px-2.5 rounded-xl bg-slate-50 border border-slate-300 text-slate-900 font-mono font-bold text-right text-sm"
                />
              </div>
            </div>

            {mode === 'radial_cross' ? (
              <div className="space-y-2 pt-2 border-t border-slate-200">
                <div>
                  <label className="block text-[10.5px] text-slate-500 font-bold mb-1">
                    放射横断の軸基準
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        {id: 'auto', label: '自動 (1→終点)'},
                        {id: 'azimuth', label: '視準/方向角'},
                        {id: 'hd', label: '器械点距離HD'},
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setRadialAxisMode(opt.id)}
                        className={`min-h-[40px] px-1.5 rounded-xl font-bold text-[11px] border ${
                          radialAxisMode === opt.id
                            ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                            : 'bg-slate-50 border-slate-300 text-slate-700'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {radialAxisMode !== 'hd' && (
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10.5px] text-slate-500 font-bold mb-0.5">
                        距離0基準 (中心点)
                      </label>
                      <select
                        value={radialCenterId}
                        onChange={(e) => setRadialCenterId(e.target.value)}
                        className="w-full h-10 px-2.5 rounded-xl bg-slate-50 border border-slate-300 text-slate-900 font-bold text-xs appearance-none"
                      >
                        <option value="__station__">開始器械点 ({effectiveOrigin.name})</option>
                        <option value="__first__">1点目 (始点=0m)</option>
                        {points.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10.5px] text-slate-500 font-bold mb-0.5">
                        横断方向角 (°)
                      </label>
                      <div className="flex gap-1">
                        <input
                          type="number"
                          step="0.01"
                          value={radialAzDeg}
                          onChange={(e) => {
                            setRadialAzDeg(e.target.value);
                            setRadialAxisMode('azimuth');
                          }}
                          disabled={radialAxisMode === 'auto'}
                          className="w-full h-10 px-2 rounded-xl bg-slate-50 border border-slate-300 text-slate-900 font-mono font-bold text-right disabled:opacity-50"
                        />
                        <button
                          type="button"
                          onClick={handleSetRadialAzFromTelescope}
                          title="現在の視準方向を横断軸にする"
                          className="min-h-[40px] px-2.5 rounded-xl bg-[#FEF9C3] hover:bg-[#FEF08A] border border-[#CA8A04] text-[#92400E] font-bold text-[11px] whitespace-nowrap"
                        >
                          視準取得
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10.5px] text-slate-500 font-bold mb-0.5">
                    路線始点 BP
                  </label>
                  <select
                    value={bp?.id ?? ''}
                    onChange={(e) => setBpId(e.target.value)}
                    className="w-full h-10 px-2.5 rounded-xl bg-slate-50 border border-slate-300 text-slate-900 font-bold text-sm appearance-none"
                  >
                    {points.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10.5px] text-slate-500 font-bold mb-0.5">
                    路線終点 EP
                  </label>
                  <select
                    value={ep?.id ?? ''}
                    onChange={(e) => setEpId(e.target.value)}
                    className="w-full h-10 px-2.5 rounded-xl bg-slate-50 border border-slate-300 text-slate-900 font-bold text-sm appearance-none"
                  >
                    {points.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            {/* Pole Observation Offset */}
            <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-200">
              <div>
                <label className="block text-[10.5px] text-slate-500 font-bold mb-0.5">
                  変化点名
                </label>
                <input
                  type="text"
                  value={sampleName}
                  onChange={(e) => setSampleName(e.target.value)}
                  className="w-full h-10 px-2.5 rounded-xl bg-slate-50 border border-slate-300 text-slate-900 font-mono font-bold text-sm"
                />
              </div>
              <div>
                <label className="block text-[10.5px] text-slate-500 font-bold mb-0.5">
                  縦オフ(m)
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={poleVOffset}
                  onChange={(e) => setPoleVOffset(e.target.value)}
                  className="w-full h-10 px-2 rounded-xl bg-slate-50 border border-slate-300 text-slate-900 font-mono font-bold text-right text-sm"
                />
              </div>
              <div>
                <label className="block text-[10.5px] text-slate-500 font-bold mb-0.5">
                  横オフ(m)
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={poleHOffset}
                  onChange={(e) => setPoleHOffset(e.target.value)}
                  className="w-full h-10 px-2 rounded-xl bg-slate-50 border border-slate-300 text-slate-900 font-mono font-bold text-right text-sm"
                />
              </div>
            </div>

            {/* Observation Point Kind Selector for Radial Cross-Section */}
            {mode === 'radial_cross' && (
              <div className="pt-2 border-t border-slate-200 space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-[10.5px] text-slate-500 font-bold">
                    観測点の種別
                  </label>
                  <span className="text-[11px] font-bold text-[#92400E]">
                    選択中: {resolvedSampleKind || '未指定'}
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {effectiveRadialKinds.map((kind) => (
                    <button
                      key={kind}
                      type="button"
                      onClick={() => setSampleKind(kind)}
                      className={`min-h-[40px] px-1 rounded-xl font-bold text-xs border truncate ${
                        sampleKind === kind
                          ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                          : 'bg-slate-50 hover:bg-amber-50 border-slate-300 text-slate-700'
                      }`}
                    >
                      {kind}
                    </button>
                  ))}
                </div>
                {sampleKind === '任意' && (
                  <input
                    type="text"
                    placeholder="任意の種別名を入力（例: 擁壁天端、石積天）"
                    value={customKindText}
                    onChange={(e) => setCustomKindText(e.target.value)}
                    className="w-full h-10 px-2.5 rounded-xl bg-slate-50 border border-slate-300 text-slate-900 font-bold text-xs"
                  />
                )}
              </div>
            )}
          </div>

          {/* White Cross-Section Profile Diagram */}
          <div className="rounded-xl bg-white text-slate-900 border border-slate-200 p-2 shadow-2xs">
            <div className="text-[11px] font-bold text-slate-600 mb-1 flex justify-between gap-2">
              <span className="truncate">
                {mode === 'longitudinal' ? '縦断図プレビュー' : '断面プレビュー'} ({stationLabel})
              </span>
              <span className="font-mono shrink-0">
                {mode === 'longitudinal'
                  ? 'BP ─── 追加距離 ─── EP'
                  : mode === 'radial_cross' && radialAxisMode === 'hd'
                  ? 'ST(0) ─── HD(+)'
                  : '左(-) ─── CL(0) ─── 右(+)'}
              </span>
            </div>
            {projectedSamples.length === 0 || !profileBounds ? (
              <div className="h-[140px] flex flex-col items-center justify-center gap-1 text-xs text-slate-400 border border-dashed border-slate-300 rounded px-3 text-center">
                <span>下部「観 測」で変化点を取得すると断面図を描画します</span>
                {isSimulator && (
                  <span className="text-[10px] text-[#B45309] font-bold">
                    ※ DEMOモードでは右上の「平面図」タブからプリズム位置を移動できます
                  </span>
                )}
              </div>
            ) : (
              <svg
                viewBox="0 0 320 155"
                className="w-full h-[155px] bg-slate-50 rounded border border-slate-200"
              >
                {(() => {
                  const {minOff, maxOff, minZ, maxZ} = profileBounds;
                  const mapX = (o: number) =>
                    22 + ((o - minOff) / Math.max(0.5, maxOff - minOff)) * 276;
                  const mapY = (z: number) =>
                    132 - ((z - minZ) / Math.max(0.2, maxZ - minZ)) * 108;
                  const cx0 = mapX(0);
                  const polyPts = projectedSamples
                    .map((s) => `${mapX(s.offsetM)},${mapY(s.elevationZ)}`)
                    .join(' ');
                  return (
                    <>
                      {minOff <= 0 && maxOff >= 0 && (
                        <line
                          x1={cx0}
                          y1={10}
                          x2={cx0}
                          y2={142}
                          stroke="#94A3B8"
                          strokeDasharray="3 3"
                        />
                      )}
                      <polyline
                        fill="none"
                        stroke="#CA8A04"
                        strokeWidth="2.5"
                        strokeLinejoin="round"
                        points={polyPts}
                      />
                      {projectedSamples.map((s) => (
                        <g
                          key={s.id}
                          transform={`translate(${mapX(s.offsetM)}, ${mapY(s.elevationZ)})`}
                        >
                          <circle r="4" fill="#DC2626" stroke="#fff" strokeWidth="1.5" />
                          <text
                            y="-7"
                            textAnchor="middle"
                            fontSize="9"
                            fontWeight="bold"
                            fill="#0F172A"
                          >
                            {s.pointName}
                          </text>
                          {s.kind && (
                            <text
                              y="12"
                              textAnchor="middle"
                              fontSize="7"
                              fontWeight="bold"
                              fill="#92400E"
                            >
                              {s.kind}
                            </text>
                          )}
                        </g>
                      ))}
                    </>
                  );
                })()}
              </svg>
            )}
          </div>

          {/* Sample Table */}
          {projectedSamples.length > 0 && (
            <div className="rounded-xl bg-white border border-slate-200 divide-y divide-slate-200 shadow-2xs">
              <div className="px-3 py-1.5 bg-slate-50 flex items-center justify-between text-[11px] font-bold text-slate-600">
                <span>取得変化点 ({projectedSamples.length}点)</span>
                <button
                  type="button"
                  onClick={() => {
                    setSamples([]);
                    setSectionOrigin(null);
                    setMoveHistory([]);
                    setNotice('観測中の変化点をクリアしました');
                  }}
                  className="text-slate-500 hover:text-red-600 flex items-center gap-1"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>クリア</span>
                </button>
              </div>
              {projectedSamples.map((s) => (
                <div
                  key={s.id}
                  className="px-3 py-2 flex items-center justify-between gap-2 font-mono"
                >
                  <div className="min-w-[74px]">
                    <div className="font-bold text-slate-900 flex items-center gap-1">
                      <span>{s.pointName}</span>
                      {s.kind && (
                        <span className="px-1 py-0.2 rounded bg-[#FEF08A] text-[#92400E] text-[9px] font-sans font-extrabold">
                          {s.kind}
                        </span>
                      )}
                    </div>
                    {s.note && (
                      <div className="text-[9px] text-slate-400 font-sans truncate max-w-[115px]">
                        {s.note}
                      </div>
                    )}
                  </div>
                  <span className="text-[#B45309] font-bold">
                    {mode === 'longitudinal'
                      ? `距離 ${s.offsetM.toFixed(3)}m`
                      : mode === 'radial_cross' && radialAxisMode === 'hd'
                      ? `HD ${s.offsetM.toFixed(3)}m`
                      : `離 ${s.offsetM >= 0 ? `R+${s.offsetM.toFixed(3)}` : `L${s.offsetM.toFixed(3)}`}m`}
                  </span>
                  <span className="text-emerald-700 font-bold">Z {s.elevationZ.toFixed(3)}m</span>
                  <button
                    type="button"
                    onClick={() => handleDeleteSample(s.id)}
                    aria-label={`${s.pointName}を削除`}
                    className="p-1 text-slate-400 hover:text-red-600"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          </div>

          {(errorMsg || notice) && (
            <div className="absolute bottom-2 left-3 right-3 z-20 space-y-1.5 pointer-events-none text-xs">
              {errorMsg && (
                <div className="px-3 py-2 rounded-xl bg-red-50 border border-red-300 text-red-700 font-bold flex items-center gap-1.5 shadow-md">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}
              {notice && (
                <div className="px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-700 font-bold flex items-center gap-1.5 shadow-md">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{notice}</span>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Bottom Action Row */}
      <div className="bg-white border-t border-slate-200 px-2.5 py-2 flex items-center gap-2 shrink-0">
        {telemetry.isMeasuring ? (
          <button
            type="button"
            onClick={() => onCancelMeasure?.()}
            className="flex-1 min-h-[52px] rounded-xl bg-red-600 hover:bg-red-700 border border-red-800 text-white text-sm font-extrabold flex items-center justify-center gap-1.5 shadow-sm"
          >
            <X className="w-4 h-4" />
            <span>観測中止</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={handleObserveSample}
            className="flex-1 min-h-[52px] rounded-xl bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 text-sm font-extrabold flex items-center justify-center gap-1.5 shadow-sm"
          >
            <Crosshair className="w-4 h-4" />
            <span>{`観 測 (${sampleName})`}</span>
          </button>
        )}
        <button
          type="button"
          onClick={handleSaveSection}
          disabled={projectedSamples.length === 0}
          className="min-h-[52px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs sm:text-sm font-extrabold flex items-center gap-1"
        >
          <Plus className="w-4 h-4" />
          <span>断面保存</span>
        </button>
      </div>

      {/* Modal: ダブり点観測（高さのみ調整・位置は器械設置を保持・観測点も作成） */}
      {showMoveModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowMoveModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md rounded-t-2xl sm:rounded-xl bg-white border border-slate-200 text-slate-900 max-h-[90dvh] flex flex-col pb-safe shadow-2xl overflow-hidden"
          >
            {/* Header */}
            <div className="bg-slate-50 px-4 py-3 border-b border-slate-200 flex items-center justify-between shrink-0">
              <div>
                <div className="text-sm font-extrabold text-slate-900">
                  ダブり点観測（高さのみ調整）
                </div>
                <div className="text-[11px] text-slate-500">
                  位置(XY)は器械設置の座標を保持し、高さ(Z)のみ調整・ダブり観測点も記録します
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowMoveModal(false)}
                className="min-w-[36px] min-h-[36px] flex items-center justify-center text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-3.5 space-y-3 text-xs">
              {/* Target HT + Fixed Station XY Summary */}
              <div className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-[#92400E]">
                    器械高(HI)入力不要・平面位置は器械設置値を使用
                  </span>
                  <div className="flex items-center gap-1 shrink-0">
                    <span className="text-[10px] font-bold text-slate-600">目標高 HT</span>
                    <input
                      type="number"
                      step="0.01"
                      value={overlapHtUnset ? '' : overlapHtInput}
                      placeholder={overlapHtUnset ? '設定なし' : '1.500'}
                      disabled={overlapHtUnset}
                      onChange={(e) => {
                        setOverlapHtUnset(false);
                        setOverlapHtInput(e.target.value);
                      }}
                      className={`w-16 h-7 px-1.5 rounded border border-slate-300 font-mono font-bold text-right ${
                        overlapHtUnset ? 'bg-slate-100 text-slate-400' : 'bg-white text-slate-900'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => setOverlapHtUnset((v) => !v)}
                      className={`h-7 px-1.5 rounded border text-[10px] font-extrabold whitespace-nowrap ${
                        overlapHtUnset
                          ? 'bg-slate-800 border-slate-900 text-white'
                          : 'bg-white border-slate-300 text-slate-700'
                      }`}
                    >
                      設定なし
                    </button>
                  </div>
                </div>
                <div className="text-[10px] font-mono text-slate-600">
                  ST:{station.stationName} (X {station.stationX.toFixed(3)} · Y{' '}
                  {station.stationY.toFixed(3)})
                </div>
              </div>

              {/* Candidate Observed Points Selector */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-700">
                    ① 高さを合わせるダブり点を選択して観測
                  </span>
                  <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setCandidateTab('samples')}
                      className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        candidateTab === 'samples'
                          ? 'bg-[#FACC15] text-slate-950'
                          : 'text-slate-600'
                      }`}
                    >
                      観測点 ({sampleCandidates.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setCandidateTab('points')}
                      className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        candidateTab === 'points'
                          ? 'bg-[#FACC15] text-slate-950'
                          : 'text-slate-600'
                      }`}
                    >
                      登録点 ({pointCandidates.length})
                    </button>
                  </div>
                </div>

                {displayedCandidates.length === 0 ? (
                  <div className="text-slate-500 py-3 text-center">
                    {candidateTab === 'samples'
                      ? '現在の断面でまだ観測点がありません（先に1点以上観測するか「登録点」タブを選択してください）'
                      : '登録された座標点がありません'}
                  </div>
                ) : (
                  <div className="max-h-[175px] overflow-y-auto space-y-1 pr-0.5">
                    {displayedCandidates.map((cand) => {
                      const isSelected = selectedOverlapIds.includes(cand.id);
                      const obsItem = overlapObsList.find((o) => o.pointId === cand.id);
                      const isObserved = Boolean(obsItem);
                      return (
                        <div
                          key={cand.id}
                          className={`px-2.5 py-1.5 rounded-lg border flex items-center justify-between gap-2 ${
                            isObserved
                              ? 'bg-emerald-50 border-emerald-400'
                              : isSelected
                              ? 'bg-amber-50 border-[#CA8A04]'
                              : 'bg-white border-slate-200'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => toggleOverlapSelection(cand.id)}
                            className="flex-1 text-left flex items-center gap-2 min-w-0"
                          >
                            <span
                              className={`w-4 h-4 rounded border flex items-center justify-center text-[10px] font-black shrink-0 ${
                                isSelected
                                  ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                                  : 'bg-white border-slate-300 text-transparent'
                              }`}
                            >
                              ✓
                            </span>
                            <div className="min-w-0">
                              <div className="font-mono font-bold text-slate-900 flex items-center gap-1.5">
                                <span>{cand.name}</span>
                                <span className="text-[10px] text-emerald-700 font-mono">
                                  Z {cand.z.toFixed(3)}m
                                </span>
                              </div>
                              <div className="font-mono text-[10px] text-slate-500 truncate">
                                {cand.subLabel}
                              </div>
                            </div>
                          </button>

                          <div className="flex items-center gap-1 shrink-0">
                            {isSimulator && (
                              <button
                                type="button"
                                onClick={() => handleAimSimAtCandidate(cand.id)}
                                title="DEMOプリズムをこの点へ移動"
                                className="min-h-[36px] px-2 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-800 text-xs font-bold flex items-center gap-0.5"
                              >
                                <Navigation className="w-3.5 h-3.5" />
                                <span>視準</span>
                              </button>
                            )}
                            {telemetry.isMeasuring ? (
                              <button
                                type="button"
                                onClick={() => onCancelMeasure?.()}
                                className="min-h-[36px] px-3 rounded-lg bg-red-600 hover:bg-red-700 border border-red-800 text-white font-bold text-xs"
                              >
                                中止
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleObserveOverlapCandidate(cand.id)}
                                className={`min-h-[36px] px-3 rounded-lg border font-bold text-xs ${
                                  isObserved
                                    ? 'bg-emerald-600 border-emerald-700 text-white'
                                    : 'bg-[#FACC15] hover:bg-[#EAB308] border-[#CA8A04] text-slate-950'
                                }`}
                              >
                                {isObserved ? '再観測' : '観測'}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="text-[10px] text-slate-500">
                  ※ マンホール等をダブり点にする場合でも、XY位置は器械設置の座標から計算し、高さ(Z)のみを合わせます。
                </div>
              </div>

              {/* Observed Overlap Points + Observation Point Name/Kind */}
              {overlapObsList.length > 0 && (
                <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-200">
                  <div className="px-3 py-1.5 bg-slate-50 text-[11px] font-bold text-slate-700 flex justify-between">
                    <span>② 観測済みダブり点 ({overlapObsList.length}点)</span>
                    <button
                      type="button"
                      onClick={() => setOverlapObsList([])}
                      className="text-slate-500 hover:text-red-600"
                    >
                      リセット
                    </button>
                  </div>
                  {overlapObsList.map((o) => (
                    <div key={o.id} className="px-3 py-2 space-y-1.5">
                      <div className="flex items-center justify-between font-mono text-[11px]">
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900">
                            基準: {o.pointName} (基準Z {o.z.toFixed(3)}m)
                          </div>
                          <div className="text-[10px] text-slate-500">
                            調整前仮Z {o.rawZBeforeAdjust.toFixed(3)}m →{' '}
                            <span className="text-[#B45309] font-bold">
                              高さ補正 ΔZ {o.deltaZM >= 0 ? '+' : ''}
                              {o.deltaZM.toFixed(3)}m
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setOverlapObsList((prev) => prev.filter((item) => item.id !== o.id))
                          }
                          className="min-w-[34px] min-h-[34px] flex items-center justify-center text-slate-400 hover:text-red-600 shrink-0"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-1.5 bg-slate-50 rounded-lg p-1.5 border border-slate-200">
                        <div>
                          <label className="block text-[9.5px] text-slate-500 font-bold mb-0.5">
                            作成する観測点名
                          </label>
                          <input
                            type="text"
                            value={o.createdPointName}
                            onChange={(e) => {
                              const val = e.target.value;
                              setOverlapObsList((prev) =>
                                prev.map((item) =>
                                  item.id === o.id ? {...item, createdPointName: val} : item
                                )
                              );
                            }}
                            className="w-full h-9 px-2 rounded-lg bg-white border border-slate-300 font-mono font-bold text-slate-900 text-xs"
                          />
                        </div>
                        <div>
                          <label className="block text-[9.5px] text-slate-500 font-bold mb-0.5">
                            観測点の種別
                          </label>
                          <select
                            value={
                              effectiveRadialKinds.includes(o.createdKind)
                                ? o.createdKind
                                : '__custom__'
                            }
                            onChange={(e) => {
                              const val = e.target.value;
                              if (val !== '__custom__') {
                                setOverlapObsList((prev) =>
                                  prev.map((item) =>
                                    item.id === o.id ? {...item, createdKind: val} : item
                                  )
                                );
                              }
                            }}
                            className="w-full h-9 px-2 rounded-lg bg-white border border-slate-300 font-bold text-slate-900 text-xs appearance-none"
                          >
                            {effectiveRadialKinds
                              .filter((k) => k !== '任意')
                              .map((k) => (
                                <option key={k} value={k}>
                                  {k}
                                </option>
                              ))}
                            {!effectiveRadialKinds.includes(o.createdKind) && (
                              <option value="__custom__">
                                {o.createdKind || '未指定'}
                              </option>
                            )}
                          </select>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Calculation Result Preview */}
              {moveCalculation && (
                <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-3 space-y-2">
                  <div className="flex items-center justify-between font-bold">
                    <span className="text-emerald-800">
                      ③ 高さ調整結果（作成される観測点）
                    </span>
                    <span
                      className={
                        moveCalculation.withinTol ? 'text-emerald-700' : 'text-red-600'
                      }
                    >
                      {moveCalculation.withinTol ? '高さ調整OK' : 'Z較差注意'}
                    </span>
                  </div>
                  <div className="font-mono text-slate-900 text-[11px] bg-white/80 rounded-lg p-2 border border-emerald-200 space-y-0.5">
                    <div>
                      高さ補正 ΔZ:{' '}
                      <strong className="text-[#B45309]">
                        {moveCalculation.deltaZM >= 0 ? '+' : ''}
                        {moveCalculation.deltaZM.toFixed(3)} m
                      </strong>{' '}
                      (器械中心Z {moveCalculation.setup.stationZ.toFixed(3)} m)
                    </div>
                    <div className="text-slate-600">
                      器械XY(設置保持): X {moveCalculation.setup.stationX.toFixed(3)} · Y{' '}
                      {moveCalculation.setup.stationY.toFixed(3)}
                    </div>
                    {overlapObsList.length >= 2 && (
                      <div className="text-slate-700">
                        複数点Z較差: {moveCalculation.zSpreadMm.toFixed(1)} mm
                      </div>
                    )}
                  </div>
                  <div className="space-y-1">
                    {moveCalculation.previewSamples.map((ps) => (
                      <div
                        key={ps.obsId}
                        className="px-2 py-1 rounded bg-white/80 border border-emerald-200 font-mono text-[10px] flex items-center justify-between gap-2"
                      >
                        <span className="font-bold text-slate-900 truncate">
                          新点 {ps.createdPointName}
                          {ps.createdKind ? ` [${ps.createdKind}]` : ''}
                        </span>
                        <span className="text-slate-600 shrink-0">
                          X {ps.x.toFixed(3)} / Y {ps.y.toFixed(3)} / Z {ps.z.toFixed(3)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {moveError && (
                <div className="px-3 py-2 rounded-lg bg-red-50 border border-red-300 text-red-700 font-bold flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{moveError}</span>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="bg-white border-t border-slate-200 px-3.5 py-2.5 grid grid-cols-2 gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setShowMoveModal(false)}
                className="min-h-[48px] rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 font-bold"
              >
                キャンセル
              </button>
              <button
                type="button"
                disabled={!moveCalculation || !onApplyStation}
                onClick={handleConfirmStationMove}
                className="min-h-[48px] rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white font-extrabold flex items-center justify-center gap-1"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>調整＋観測点作成</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
