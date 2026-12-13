import React, {useEffect, useMemo, useState} from 'react';
import {CheckCircle2, GitCommitHorizontal, Map as MapIcon, MousePointerClick, Plus, Scissors} from 'lucide-react';
import {
  BackgroundMapType,
  GisLayer,
  LINE_COLOR_PRESETS,
  MapOverlayConfig,
  S5Telemetry,
  StationSetup,
  SurveyLine,
  SurveyPoint,
} from '../types/survey';
import {
  calcAzimuthAndDist,
  calcExtensionOffset,
  calcFourPointIntersection,
  calcPerpendicularPoint,
  calcPolygonArea,
  degToRad,
  formatDMS,
  PolygonSplitResult,
  solveHingeAreaSplit,
  solveParallelAreaSplit,
  splitPolygonByLine,
} from '../utils/surveyMath';
import {
  IconCadLine,
  IconCadParallel,
  IconCadRect,
  IconCogoTool,
  IconMapTool,
} from './SokurimoIcons';
import {SurveyPlanMap} from './SurveyPlanMap';

interface CogoIntersectionPanelProps {
  points: SurveyPoint[];
  lines?: SurveyLine[];
  station?: StationSetup;
  telemetry?: S5Telemetry;
  simPrism?: {x: number; y: number; z: number};
  isSimulator?: boolean;
  zone?: number;
  backgroundMap?: BackgroundMapType;
  onChangeBackgroundMap?: (bg: BackgroundMapType) => void;
  mapOverlay?: MapOverlayConfig | null;
  gisLayers?: GisLayer[];
  onSaveCalculatedPoint: (pt: Omit<SurveyPoint, 'id' | 'createdAt'>) => SurveyPoint | void;
  onCreateLine?: (line: Omit<SurveyLine, 'id'>) => void;
}

type PickSlot = 'p1' | 'p2' | 'p3' | 'p4' | 'area' | 'split1' | 'split2';
type AreaSplitMethod = 'parallel' | 'hinge' | 'two_pt';

function nextCalcPointName(current: string): string {
  const m = current.match(/^(.*?)(\d+)$/);
  if (!m) return `${current}-2`;
  const num = parseInt(m[2], 10) + 1;
  return `${m[1]}${String(num).padStart(m[2].length, '0')}`;
}

const DEFAULT_STATION: StationSetup = {
  method: 'known_backsight',
  stationName: 'ST-1',
  stationX: 0,
  stationY: 0,
  stationZ: 0,
  hi: 0,
  backsightAzimuthRad: 0,
  backsightZeroOffsetRad: 0,
  isOriented: false,
};

const DEFAULT_TELEMETRY: S5Telemetry = {
  haRad: 0,
  vaRad: Math.PI / 2,
  sd: 0,
  hd: 0,
  vd: 0,
  tiltXSec: 0,
  tiltYSec: 0,
  batteryPct: 100,
  edmMode: 'STD',
  trackingMode: 'MANUAL',
  face: 1,
  prismLocked: false,
  laserPointer: false,
  tracklight: false,
  laserPlummet: false,
  isMeasuring: false,
  isSearching: false,
  isSlewing: false,
  tempC: 20,
  pressureHpa: 1013.2,
  ppm: 0,
};

export const CogoIntersectionPanel: React.FC<CogoIntersectionPanelProps> = ({
  points,
  lines = [],
  station = DEFAULT_STATION,
  telemetry = DEFAULT_TELEMETRY,
  simPrism = {x: 0, y: 0, z: 0},
  isSimulator = true,
  zone = 2,
  backgroundMap = 'gsi_pale',
  onChangeBackgroundMap,
  mapOverlay = null,
  gisLayers = [],
  onSaveCalculatedPoint,
  onCreateLine,
}) => {
  const [mode, setMode] = useState<'st' | 'four' | 'perp' | 'ext' | 'area'>('st');
  const [p1Id, setP1Id] = useState(points[0]?.id ?? '');
  const [p2Id, setP2Id] = useState(points[1]?.id ?? points[0]?.id ?? '');
  const [p3Id, setP3Id] = useState(points[2]?.id ?? points[0]?.id ?? '');
  const [p4Id, setP4Id] = useState(points[3]?.id ?? points[1]?.id ?? points[0]?.id ?? '');
  const [activePickSlot, setActivePickSlot] = useState<PickSlot>('p1');
  const [showMap, setShowMap] = useState<boolean>(true);
  const [distAlong, setDistAlong] = useState('10.000');
  const [offsetRight, setOffsetRight] = useState('0.000');

  // ST Radial Polar Coordinates (Azimuth DMS + HD + dZ -> New Point)
  const [radDeg, setRadDeg] = useState('45');
  const [radMin, setRadMin] = useState('0');
  const [radSec, setRadSec] = useState('0');
  const [radHd, setRadHd] = useState('10.000');
  const [radDz, setRadDz] = useState('0.000');

  const [saveName, setSaveName] = useState('CALC-1');
  const [areaIds, setAreaIds] = useState<string[]>([]);
  const [areaLineColor, setAreaLineColor] = useState<string | null>(null);
  const [showAreaDivider, setShowAreaDivider] = useState<boolean>(false);
  const [splitMethod, setSplitMethod] = useState<AreaSplitMethod>('parallel');
  const [splitBaseEdgeIdx, setSplitBaseEdgeIdx] = useState<number>(0);
  const [splitParallelSide, setSplitParallelSide] = useState<'baseline' | 'opposite'>('baseline');
  const [splitParallelMode, setSplitParallelMode] = useState<'area' | 'distance'>('area');
  const [splitParallelDist, setSplitParallelDist] = useState<string>('5.000');
  const [splitHingeIdx, setSplitHingeIdx] = useState<number>(0);
  const [splitHingeSide, setSplitHingeSide] = useState<'cw' | 'ccw'>('cw');
  const [splitHingeMode, setSplitHingeMode] = useState<'area' | 'angle'>('area');
  const [splitHingeAngleDeg, setSplitHingeAngleDeg] = useState<string>('45.0');
  const [splitTargetAreaInput, setSplitTargetAreaInput] = useState<string>('');
  const [splitPt1Id, setSplitPt1Id] = useState<string>('');
  const [splitPt2Id, setSplitPt2Id] = useState<string>('');
  const [splitSavePrefix, setSplitSavePrefix] = useState<string>('DIV-1');
  const [splitLineColor, setSplitLineColor] = useState<string>('#2563EB');
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  useEffect(() => {
    if (points.length === 0) {
      setP1Id('');
      setP2Id('');
      setP3Id('');
      setP4Id('');
      setAreaIds([]);
      return;
    }
    if (!points.some((p) => p.id === p1Id)) setP1Id(points[0].id);
    if (!points.some((p) => p.id === p2Id)) setP2Id((points[1] ?? points[0]).id);
    if (!points.some((p) => p.id === p3Id)) setP3Id((points[2] ?? points[0]).id);
    if (!points.some((p) => p.id === p4Id)) setP4Id((points[3] ?? points[1] ?? points[0]).id);
    setAreaIds((prev) => prev.filter((id) => points.some((p) => p.id === id)));
  }, [points, p1Id, p2Id, p3Id, p4Id]);

  const handleModeChange = (nextMode: 'st' | 'four' | 'perp' | 'ext' | 'area') => {
    setMode(nextMode);
    setActivePickSlot(nextMode === 'area' ? 'area' : 'p1');
  };

  const p1 = points.find((p) => p.id === p1Id) ?? points[0] ?? null;
  const p2 = points.find((p) => p.id === p2Id) ?? points[1] ?? points[0] ?? null;
  const p3 = points.find((p) => p.id === p3Id) ?? points[2] ?? points[0] ?? null;
  const p4 = points.find((p) => p4Id === p.id) ?? points[3] ?? points[1] ?? points[0] ?? null;

  const stResult = useMemo(() => {
    if (!p1 || !p2 || p1.id === p2.id) return null;
    const res = calcAzimuthAndDist(p1.x, p1.y, p1.z, p2.x, p2.y, p2.z);
    const grade = res.hd > 0 ? (res.vd / res.hd) * 100 : 0;
    return {...res, grade};
  }, [p1, p2]);

  const radialResult = useMemo(() => {
    if (!p1) return null;
    const azRad = degToRad(
      (parseFloat(radDeg) || 0) + (parseFloat(radMin) || 0) / 60 + (parseFloat(radSec) || 0) / 3600
    );
    const hd = parseFloat(radHd) || 0;
    const dz = parseFloat(radDz) || 0;
    return {
      x: p1.x + hd * Math.cos(azRad),
      y: p1.y + hd * Math.sin(azRad),
      z: p1.z + dz,
    };
  }, [p1, radDeg, radMin, radSec, radHd, radDz]);

  const fourPtResult = useMemo(() => {
    if (!p1 || !p2 || !p3 || !p4) return null;
    return calcFourPointIntersection(p1, p2, p3, p4);
  }, [p1, p2, p3, p4]);

  const perpResult = useMemo(() => {
    if (!p1 || !p2 || !p3) return null;
    return calcPerpendicularPoint(p1, p2, p3);
  }, [p1, p2, p3]);

  const extResult = useMemo(() => {
    if (!p1 || !p2) return null;
    return calcExtensionOffset(
      p1,
      p2,
      parseFloat(distAlong) || 0,
      parseFloat(offsetRight) || 0
    );
  }, [p1, p2, distAlong, offsetRight]);

  const areaPoints = useMemo(
    () =>
      areaIds
        .map((id) => points.find((p) => p.id === id))
        .filter((p): p is SurveyPoint => !!p),
    [areaIds, points]
  );
  const areaResult = useMemo(() => calcPolygonArea(areaPoints), [areaPoints]);

  const loadableBoundaryLines = useMemo(
    () =>
      lines.filter((ln) => {
        const uniq = new Set(ln.pointIds.filter((id) => points.some((p) => p.id === id)));
        return uniq.size >= 3;
      }),
    [lines, points]
  );

  // Sync default split edge/hinge/2pt selectors when polygon changes
  useEffect(() => {
    if (areaPoints.length < 3) return;
    if (splitBaseEdgeIdx >= areaPoints.length) setSplitBaseEdgeIdx(0);
    if (splitHingeIdx >= areaPoints.length) setSplitHingeIdx(0);
    if (!points.some((p) => p.id === splitPt1Id)) setSplitPt1Id(areaPoints[0].id);
    if (!points.some((p) => p.id === splitPt2Id)) {
      setSplitPt2Id(areaPoints[Math.floor(areaPoints.length / 2)].id);
    }
    if (!splitTargetAreaInput && areaResult.areaM2 > 0) {
      setSplitTargetAreaInput((areaResult.areaM2 / 2).toFixed(3));
    }
  }, [areaPoints, areaResult.areaM2, points, splitBaseEdgeIdx, splitHingeIdx, splitPt1Id, splitPt2Id, splitTargetAreaInput]);

  const splitResult: (PolygonSplitResult & {metaLabel?: string}) | null = useMemo(() => {
    if (mode !== 'area' || !showAreaDivider || areaPoints.length < 3 || areaResult.areaM2 <= 1e-6) {
      return null;
    }
    const poly = areaPoints.map((p) => ({x: p.x, y: p.y, z: p.z}));
    const targetVal = parseFloat(splitTargetAreaInput);

    if (splitMethod === 'parallel') {
      const idx = Math.min(splitBaseEdgeIdx, areaPoints.length - 1);
      const a = areaPoints[idx];
      const b = areaPoints[(idx + 1) % areaPoints.length];
      const res = solveParallelAreaSplit({
        poly,
        baselineP1: a,
        baselineP2: b,
        keepSide: splitParallelSide,
        mode: splitParallelMode,
        offsetDistM: parseFloat(splitParallelDist) || 0,
        targetAreaM2: Number.isFinite(targetVal) ? targetVal : undefined,
      });
      if (!res) return null;
      return {
        ...res,
        metaLabel: `基準辺(${a.name}→${b.name})より ${res.offsetDistM.toFixed(3)} m`,
      };
    }

    if (splitMethod === 'hinge') {
      const hIdx = Math.min(splitHingeIdx, areaPoints.length - 1);
      const res = solveHingeAreaSplit({
        poly,
        hingeIdx: hIdx,
        keepSide: splitHingeSide,
        mode: splitHingeMode,
        angleOffsetDeg: parseFloat(splitHingeAngleDeg) || 0,
        targetAreaM2: Number.isFinite(targetVal) ? targetVal : undefined,
      });
      if (!res) return null;
      return {
        ...res,
        metaLabel: `支点 ${areaPoints[hIdx].name} より ${res.angleFromNextDeg.toFixed(2)}°`,
      };
    }

    // two_pt
    const ptA = points.find((p) => p.id === splitPt1Id);
    const ptB = points.find((p) => p.id === splitPt2Id);
    if (!ptA || !ptB || ptA.id === ptB.id) return null;
    const dx = ptB.x - ptA.x;
    const dy = ptB.y - ptA.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-8) return null;
    const res = splitPolygonByLine(poly, ptA, dx / len, dy / len, 'left');
    return {
      ...res,
      metaLabel: `${ptA.name} — ${ptB.name} 通過線`,
    };
  }, [
    mode,
    showAreaDivider,
    areaPoints,
    areaResult.areaM2,
    splitMethod,
    splitBaseEdgeIdx,
    splitParallelSide,
    splitParallelMode,
    splitParallelDist,
    splitTargetAreaInput,
    splitHingeIdx,
    splitHingeSide,
    splitHingeMode,
    splitHingeAngleDeg,
    points,
    splitPt1Id,
    splitPt2Id,
  ]);

  const slotList: Array<{slot: PickSlot; label: string}> = useMemo(() => {
    if (mode === 'st') {
      return [
        {slot: 'p1', label: '始点 P1'},
        {slot: 'p2', label: '終点 P2'},
      ];
    }
    if (mode === 'four') {
      return [
        {slot: 'p1', label: '線1始点 P1'},
        {slot: 'p2', label: '線1終点 P2'},
        {slot: 'p3', label: '線2始点 P3'},
        {slot: 'p4', label: '線2終点 P4'},
      ];
    }
    if (mode === 'perp') {
      return [
        {slot: 'p1', label: '基準 P1'},
        {slot: 'p2', label: '基準 P2'},
        {slot: 'p3', label: '対象点 P3'},
      ];
    }
    if (mode === 'ext') {
      return [
        {slot: 'p1', label: '基点 P1'},
        {slot: 'p2', label: '方向 P2'},
      ];
    }
    if (showAreaDivider && splitMethod === 'two_pt') {
      return [
        {slot: 'area', label: '求積頂点'},
        {slot: 'split1', label: '分割線 点1'},
        {slot: 'split2', label: '分割線 点2'},
      ];
    }
    return [{slot: 'area', label: '求積頂点'}];
  }, [mode, showAreaDivider, splitMethod]);

  const handlePickPointFromMap = (pt: SurveyPoint) => {
    if (mode === 'area') {
      if (showAreaDivider && splitMethod === 'two_pt' && activePickSlot === 'split1') {
        setSplitPt1Id(pt.id);
        setActivePickSlot('split2');
        return;
      }
      if (showAreaDivider && splitMethod === 'two_pt' && activePickSlot === 'split2') {
        setSplitPt2Id(pt.id);
        setActivePickSlot('split1');
        return;
      }
      setAreaIds((prev) =>
        prev.includes(pt.id) ? prev.filter((id) => id !== pt.id) : [...prev, pt.id]
      );
      return;
    }
    if (activePickSlot === 'area') {
      setAreaIds((prev) =>
        prev.includes(pt.id) ? prev.filter((id) => id !== pt.id) : [...prev, pt.id]
      );
      return;
    }

    if (activePickSlot === 'p1') setP1Id(pt.id);
    else if (activePickSlot === 'p2') setP2Id(pt.id);
    else if (activePickSlot === 'p3') setP3Id(pt.id);
    else if (activePickSlot === 'p4') setP4Id(pt.id);

    const curIdx = slotList.findIndex((s) => s.slot === activePickSlot);
    if (curIdx >= 0 && slotList.length > 1) {
      const next = slotList[(curIdx + 1) % slotList.length];
      setActivePickSlot(next.slot);
    }
  };

  const pickedPointBadges = useMemo(() => {
    const map: Record<string, {label: string; color?: string}> = {};
    if (mode === 'area') {
      areaIds.forEach((id, idx) => {
        map[id] = {label: String(idx + 1), color: '#DC2626'};
      });
      if (showAreaDivider && splitMethod === 'two_pt') {
        const pushSplitBadge = (id: string, lbl: string) => {
          if (!id) return;
          map[id] = map[id]
            ? {label: `${map[id].label}/${lbl}`, color: '#2563EB'}
            : {label: lbl, color: '#2563EB'};
        };
        pushSplitBadge(splitPt1Id, '線1');
        pushSplitBadge(splitPt2Id, '線2');
      }
      return map;
    }
    const pushBadge = (id: string, lbl: string, color: string) => {
      if (!id) return;
      if (map[id]) {
        map[id] = {label: `${map[id].label}/${lbl}`, color: map[id].color};
      } else {
        map[id] = {label: lbl, color};
      }
    };
    pushBadge(p1Id, 'P1', '#0284C7');
    pushBadge(p2Id, 'P2', '#059669');
    if (mode === 'four' || mode === 'perp') {
      pushBadge(p3Id, 'P3', '#D97706');
    }
    if (mode === 'four') {
      pushBadge(p4Id, 'P4', '#DC2626');
    }
    return map;
  }, [mode, p1Id, p2Id, p3Id, p4Id, areaIds, showAreaDivider, splitMethod, splitPt1Id, splitPt2Id]);

  const previewLineSegments = useMemo(() => {
    const segs: Array<{
      from: {x: number; y: number};
      to: {x: number; y: number};
      dashed?: boolean;
      color?: string;
    }> = [];
    if (mode === 'st') {
      if (p1 && p2 && p1.id !== p2.id) {
        segs.push({from: p1, to: p2, color: '#0284C7'});
      }
      if (p1 && radialResult && (parseFloat(radHd) || 0) > 0) {
        segs.push({from: p1, to: radialResult, dashed: true, color: '#CA8A04'});
      }
    } else if (mode === 'four') {
      if (p1 && p2) segs.push({from: p1, to: p2, color: '#0284C7'});
      if (p3 && p4) segs.push({from: p3, to: p4, color: '#D97706'});
      if (fourPtResult && p1) segs.push({from: p1, to: fourPtResult, dashed: true, color: '#0284C7'});
      if (fourPtResult && p3) segs.push({from: p3, to: fourPtResult, dashed: true, color: '#D97706'});
    } else if (mode === 'perp') {
      if (p1 && p2) segs.push({from: p1, to: p2, color: '#0284C7'});
      if (p3 && perpResult) segs.push({from: p3, to: perpResult, dashed: true, color: '#DC2626'});
      if (p1 && perpResult) segs.push({from: p1, to: perpResult, dashed: true, color: '#0284C7'});
    } else if (mode === 'ext') {
      if (p1 && p2) segs.push({from: p1, to: p2, color: '#0284C7'});
      if (p2 && extResult) segs.push({from: p2, to: extResult, dashed: true, color: '#D97706'});
    } else if (mode === 'area' && areaPoints.length >= 2) {
      const boundColor = areaLineColor || '#DC2626';
      for (let i = 0; i < areaPoints.length - 1; i++) {
        segs.push({from: areaPoints[i], to: areaPoints[i + 1], color: boundColor});
      }
      if (areaPoints.length >= 3) {
        segs.push({
          from: areaPoints[areaPoints.length - 1],
          to: areaPoints[0],
          dashed: true,
          color: boundColor,
        });
      }
      if (splitResult) {
        if (splitMethod === 'two_pt') {
          const ptA = points.find((p) => p.id === splitPt1Id);
          const ptB = points.find((p) => p.id === splitPt2Id);
          if (ptA && ptB) {
            segs.push({from: ptA, to: ptB, dashed: true, color: '#64748B'});
          }
        }
        splitResult.cutSegments.forEach((cs) => {
          segs.push({from: cs.p1, to: cs.p2, color: splitLineColor});
        });
      }
    }
    return segs;
  }, [
    mode,
    p1,
    p2,
    p3,
    p4,
    radialResult,
    radHd,
    fourPtResult,
    perpResult,
    extResult,
    areaPoints,
    areaLineColor,
    splitResult,
    splitMethod,
    splitPt1Id,
    splitPt2Id,
    points,
    splitLineColor,
  ]);

  const previewPoint = useMemo(() => {
    const label = saveName.trim() || 'CALC';
    if (mode === 'st' && radialResult && (parseFloat(radHd) || 0) > 0) {
      return {x: radialResult.x, y: radialResult.y, label};
    }
    if (mode === 'four' && fourPtResult) {
      return {x: fourPtResult.x, y: fourPtResult.y, label};
    }
    if (mode === 'perp' && perpResult) {
      return {x: perpResult.x, y: perpResult.y, label};
    }
    if (mode === 'ext' && extResult) {
      return {x: extResult.x, y: extResult.y, label};
    }
    if (mode === 'area' && splitResult && splitResult.cutSegments.length > 0) {
      const firstSeg = splitResult.cutSegments[0];
      const pt =
        firstSeg.p2.matchedVertexIdx === undefined ? firstSeg.p2 : firstSeg.p1;
      return {x: pt.x, y: pt.y, label: splitSavePrefix.trim() || 'DIV'};
    }
    return null;
  }, [mode, saveName, radialResult, radHd, fourPtResult, perpResult, extResult, splitResult, splitSavePrefix]);

  const activeSlotLabel =
    slotList.find((s) => s.slot === activePickSlot)?.label ?? slotList[0]?.label ?? '';

  const showNotice = (msg: string) => {
    setSavedNotice(msg);
    window.setTimeout(() => setSavedNotice(null), 2600);
  };

  const handleSave = (coord: {x: number; y: number; z: number}, code: string) => {
    const name = saveName.trim() || `CALC-${Date.now().toString().slice(-3)}`;
    onSaveCalculatedPoint({
      name,
      x: Number(coord.x.toFixed(4)),
      y: Number(coord.y.toFixed(4)),
      z: Number(coord.z.toFixed(4)),
      code,
      type: 'stakeout',
    });
    setSaveName(nextCalcPointName(name));
    showNotice(`${name} を測設点として登録しました`);
  };

  const handleRegisterAreaSplit = (alsoCreateLine: boolean) => {
    if (!splitResult || splitResult.cutSegments.length === 0) return;
    let curPrefix = splitSavePrefix.trim() || 'DIV-1';
    const createdNames: string[] = [];
    const segEndpointIds: Array<[string, string]> = [];

    for (const seg of splitResult.cutSegments) {
      const resolveEndId = (cp: typeof seg.p1): string | null => {
        if (cp.matchedVertexIdx !== undefined && areaPoints[cp.matchedVertexIdx]) {
          return areaPoints[cp.matchedVertexIdx].id;
        }
        const existingNear = points.find(
          (p) => Math.hypot(p.x - cp.x, p.y - cp.y) < 0.0005
        );
        if (existingNear) return existingNear.id;

        const ptName = curPrefix;
        const saved = onSaveCalculatedPoint({
          name: ptName,
          x: Number(cp.x.toFixed(4)),
          y: Number(cp.y.toFixed(4)),
          z: Number(cp.z.toFixed(4)),
          code: '面積分割',
          type: 'stakeout',
        });
        createdNames.push(ptName);
        curPrefix = nextCalcPointName(curPrefix);
        return saved ? saved.id : null;
      };

      const id1 = resolveEndId(seg.p1);
      const id2 = resolveEndId(seg.p2);
      if (id1 && id2 && id1 !== id2) {
        segEndpointIds.push([id1, id2]);
      }
    }

    setSplitSavePrefix(curPrefix);

    if (alsoCreateLine && onCreateLine) {
      segEndpointIds.forEach(([id1, id2], idx) => {
        const suffix = segEndpointIds.length > 1 ? `_${idx + 1}` : '';
        onCreateLine({
          name: `分割線${suffix} (A:${splitResult.areaAM2.toFixed(1)}㎡)`,
          style: 'boundary',
          color: splitLineColor,
          pointIds: [id1, id2],
        });
      });
    }

    if (createdNames.length > 0 && alsoCreateLine) {
      showNotice(`交点 ${createdNames.join(', ')} と分割線を登録しました`);
    } else if (createdNames.length > 0) {
      showNotice(`分割交点 ${createdNames.join(', ')} を座標登録しました`);
    } else if (alsoCreateLine && segEndpointIds.length > 0) {
      showNotice('既存頂点を結ぶ分割線をマップに登録しました');
    } else {
      showNotice('新規登録すべき交点はありません（既存頂点と一致）');
    }
  };

  const renderSelect = (
    slot: PickSlot,
    label: string,
    val: string,
    onChange: (v: string) => void
  ) => {
    const isActive = activePickSlot === slot;
    return (
      <div>
        <div className="flex items-center justify-between gap-1 mb-1">
          <label className="text-[11px] font-semibold text-slate-600">{label}</label>
          <button
            type="button"
            onClick={() => setActivePickSlot(slot)}
            className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold border flex items-center gap-0.5 transition-colors whitespace-nowrap ${
              isActive
                ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                : 'bg-slate-100 border-slate-300 text-slate-600 hover:bg-amber-50'
            }`}
          >
            <MousePointerClick className="w-3 h-3" />
            <span>{isActive ? '図面で選択中' : '図面から選択'}</span>
          </button>
        </div>
        <select
          value={val}
          onFocus={() => setActivePickSlot(slot)}
          onChange={(e) => onChange(e.target.value)}
          className={`w-full h-11 px-2.5 rounded-xl border text-xs font-bold text-slate-900 ${
            isActive
              ? 'border-[#CA8A04] bg-[#FEFCE8] ring-2 ring-amber-200'
              : 'border-slate-300 bg-slate-50'
          }`}
        >
          {points.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} ({p.code})
            </option>
          ))}
        </select>
      </div>
    );
  };

  if (points.length === 0) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-xs text-slate-500">
        計算に使用できる座標点がありません。「データ交換」または「観測」から点を追加してください。
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col gap-2.5">
      {/* Calculation Mode Switcher + Map Toggle */}
      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
        <div className="flex-1 min-w-0 grid grid-cols-3 sm:grid-cols-5 gap-1.5 p-1 rounded-xl bg-slate-200/75">
          {(
            [
              {id: 'st', label: 'ST・放射', icon: <IconCogoTool className="w-4 h-4 shrink-0" />},
              {id: 'four', label: '4点交点', icon: <IconCadLine className="w-4 h-4 shrink-0" />},
              {id: 'perp', label: '3点垂直', icon: <IconCadRect className="w-4 h-4 shrink-0" />},
              {id: 'ext', label: '延長・幅', icon: <IconCadParallel className="w-4 h-4 shrink-0" />},
              {id: 'area', label: '面積', icon: <IconMapTool className="w-4 h-4 shrink-0" />},
            ] as const
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => handleModeChange(m.id)}
              className={`min-h-[40px] px-1.5 rounded-lg border text-xs font-bold whitespace-nowrap flex items-center justify-center gap-1 ${
                mode === m.id
                  ? 'bg-[#FACC15] text-slate-950 border-[#CA8A04] shadow-sm'
                  : 'bg-white/85 border-transparent text-slate-700 hover:bg-amber-50'
              }`}
            >
              {m.icon}
              <span>{m.label}</span>
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setShowMap((v) => !v)}
          className={`min-h-[44px] px-3 rounded-xl border text-xs font-extrabold flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
            showMap
              ? 'bg-slate-900 border-slate-950 text-[#FEF08A]'
              : 'bg-white border-slate-300 text-slate-800 hover:bg-amber-50'
          }`}
        >
          <MapIcon className="w-4 h-4" />
          <span>{showMap ? '図面を隠す' : '図面で選択'}</span>
        </button>
      </div>

      {/* Main Responsive Split: Map Picker + COGO Form */}
      <div
        className={`flex-1 min-h-0 grid gap-2.5 ${
          showMap ? 'grid-cols-1 lg:grid-cols-12' : 'grid-cols-1'
        }`}
      >
        {showMap && (
          <div className="lg:col-span-6 xl:col-span-7 flex flex-col min-h-[235px] sm:min-h-[280px] lg:min-h-[420px]">
            <SurveyPlanMap
              points={points}
              lines={lines}
              station={station}
              telemetry={telemetry}
              simPrism={simPrism}
              stakeoutTargetId={null}
              isSimulator={isSimulator}
              zone={zone}
              backgroundMap={backgroundMap}
              onChangeBackgroundMap={onChangeBackgroundMap}
              mapOverlay={mapOverlay}
              gisLayers={gisLayers}
              hideTopToolbar={true}
              hidePointPopup={true}
              compactToolbar={true}
              pickModeLabel={
                mode === 'area' && activePickSlot === 'area'
                  ? `図面の点を順にタップして求積頂点を追加/解除 (${areaPoints.length}点選択中)`
                  : `図面の点をタップして [${activeSlotLabel}] に設定`
              }
              onPickPointOnMap={handlePickPointFromMap}
              pickedPointBadges={pickedPointBadges}
              previewLineSegments={previewLineSegments}
              previewPoint={previewPoint}
              onSelectPoint={handlePickPointFromMap}
              onMoveSimPrism={() => {}}
              onAddLine={() => {}}
              className="h-full border-2 border-amber-300 rounded-2xl shadow-xs"
            />
          </div>
        )}

        <div
          className={`${
            showMap ? 'lg:col-span-6 xl:col-span-5' : ''
          } relative min-h-0 flex flex-col rounded-2xl border border-slate-200 bg-white overflow-hidden`}
        >
          <div className="flex-1 overflow-y-auto p-3.5 sm:p-4 space-y-3">
          {mode === 'st' && (
            <>
              <div className="text-xs font-bold text-[#92400E]">ST計算 (2点間の方向角・距離)</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {renderSelect('p1', '始点 (P1)', p1Id, setP1Id)}
                {renderSelect('p2', '終点 (P2)', p2Id, setP2Id)}
              </div>
              {stResult ? (
                <div className="grid grid-cols-2 gap-2 p-3 rounded-xl bg-slate-50 border border-slate-200 font-mono tabular-nums text-xs">
                  <div>
                    <div className="text-[11px] text-slate-500">水平距離 HD</div>
                    <div className="text-base font-bold text-[#B45309]">
                      {stResult.hd.toFixed(4)} m
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">方向角</div>
                    <div className="text-base font-bold text-slate-900">
                      {formatDMS(stResult.azimuthRad)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">斜距離 SD</div>
                    <div className="font-bold">{stResult.sd.toFixed(4)} m</div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">高低差 / 勾配</div>
                    <div className="font-bold">
                      {stResult.vd >= 0 ? '+' : ''}
                      {stResult.vd.toFixed(3)}m ({stResult.grade.toFixed(2)}%)
                    </div>
                  </div>
                </div>
              ) : (
                <div className="text-xs text-slate-500">異なる2点を選択すると方向角・距離を算出します</div>
              )}

              {/* 放射新点計算 */}
              <div className="pt-2 border-t border-slate-200 space-y-2">
                <div className="text-xs font-bold text-[#92400E]">
                  P1からの放射新点算出 (方向角・HD → 座標登録)
                </div>
                <div className="grid grid-cols-6 sm:grid-cols-5 gap-1.5 text-xs">
                  <div className="col-span-2 sm:col-span-1">
                    <label className="block text-[10px] text-slate-500">度</label>
                    <input
                      type="number"
                      value={radDeg}
                      onChange={(e) => setRadDeg(e.target.value)}
                      className="w-full h-10 px-1.5 rounded-lg border border-slate-300 font-mono tabular-nums text-center font-bold text-sm sm:text-xs"
                    />
                  </div>
                  <div className="col-span-2 sm:col-span-1">
                    <label className="block text-[10px] text-slate-500">分</label>
                    <input
                      type="number"
                      value={radMin}
                      onChange={(e) => setRadMin(e.target.value)}
                      className="w-full h-10 px-1.5 rounded-lg border border-slate-300 font-mono tabular-nums text-center font-bold text-sm sm:text-xs"
                    />
                  </div>
                  <div className="col-span-2 sm:col-span-1">
                    <label className="block text-[10px] text-slate-500">秒</label>
                    <input
                      type="number"
                      value={radSec}
                      onChange={(e) => setRadSec(e.target.value)}
                      className="w-full h-10 px-1.5 rounded-lg border border-slate-300 font-mono tabular-nums text-center font-bold text-sm sm:text-xs"
                    />
                  </div>
                  <div className="col-span-3 sm:col-span-1">
                    <label className="block text-[10px] text-slate-500">HD(m)</label>
                    <input
                      type="number"
                      step="0.001"
                      value={radHd}
                      onChange={(e) => setRadHd(e.target.value)}
                      className="w-full h-10 px-2 rounded-lg border border-slate-300 font-mono tabular-nums text-right font-bold text-sm sm:text-xs"
                    />
                  </div>
                  <div className="col-span-3 sm:col-span-1">
                    <label className="block text-[10px] text-slate-500">dZ(m)</label>
                    <input
                      type="number"
                      step="0.001"
                      value={radDz}
                      onChange={(e) => setRadDz(e.target.value)}
                      className="w-full h-10 px-2 rounded-lg border border-slate-300 font-mono tabular-nums text-right font-bold text-sm sm:text-xs"
                    />
                  </div>
                </div>
                {radialResult && (
                  <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                    <div className="font-mono text-xs font-bold text-slate-900">
                      算出座標: X {radialResult.x.toFixed(4)} · Y {radialResult.y.toFixed(4)} · Z{' '}
                      {radialResult.z.toFixed(3)}
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={saveName}
                        onChange={(e) => setSaveName(e.target.value)}
                        className="flex-1 h-10 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-mono font-bold"
                      />
                      <button
                        type="button"
                        onClick={() => handleSave(radialResult, '放射計算')}
                        className="min-h-[40px] px-3 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 text-xs font-extrabold flex items-center gap-1 whitespace-nowrap"
                      >
                        <Plus className="w-4 h-4" />
                        <span>座標登録</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}

          {mode === 'four' && (
            <>
              <div className="text-xs font-bold text-slate-700">
                直線(P1–P2) と 直線(P3–P4) の交点を算出
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {renderSelect('p1', '線1 始点 (P1)', p1Id, setP1Id)}
                {renderSelect('p2', '線1 終点 (P2)', p2Id, setP2Id)}
                {renderSelect('p3', '線2 始点 (P3)', p3Id, setP3Id)}
                {renderSelect('p4', '線2 終点 (P4)', p4Id, setP4Id)}
              </div>
              {fourPtResult ? (
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                  <div className="font-mono tabular-nums text-xs font-bold text-slate-900">
                    交点座標: X {fourPtResult.x.toFixed(4)} · Y {fourPtResult.y.toFixed(4)} · Z{' '}
                    {fourPtResult.z.toFixed(3)}
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={saveName}
                      onChange={(e) => setSaveName(e.target.value)}
                      className="flex-1 h-11 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-mono font-bold"
                    />
                    <button
                      type="button"
                      onClick={() => handleSave(fourPtResult, '4点交点')}
                      className="min-h-[44px] px-3.5 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 text-xs font-extrabold flex items-center gap-1 whitespace-nowrap"
                    >
                      <Plus className="w-4 h-4" />
                      <span>座標登録</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="text-xs text-amber-600">2直線が平行のため交点がありません</div>
              )}
            </>
          )}

          {mode === 'perp' && (
            <>
              <div className="text-xs font-bold text-slate-700">
                点 P3 から 直線(P1–P2) へ下ろした垂線の足を算出
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {renderSelect('p1', 'P1', p1Id, setP1Id)}
                {renderSelect('p2', 'P2', p2Id, setP2Id)}
                {renderSelect('p3', '対象点 P3', p3Id, setP3Id)}
              </div>
              {perpResult && (
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                  <div className="font-mono tabular-nums text-xs text-slate-700">
                    P1からの距離: {perpResult.distFromP1.toFixed(4)}m · 離れ:{' '}
                    {perpResult.offsetRight >= 0 ? '右 ' : '左 '}
                    {Math.abs(perpResult.offsetRight).toFixed(4)}m
                  </div>
                  <div className="font-mono tabular-nums text-xs font-bold text-slate-900">
                    垂線足: X {perpResult.x.toFixed(4)} · Y {perpResult.y.toFixed(4)} · Z{' '}
                    {perpResult.z.toFixed(3)}
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={saveName}
                      onChange={(e) => setSaveName(e.target.value)}
                      className="flex-1 h-11 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-mono font-bold"
                    />
                    <button
                      type="button"
                      onClick={() => handleSave(perpResult, '3点垂直')}
                      className="min-h-[44px] px-3.5 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 text-xs font-extrabold flex items-center gap-1 whitespace-nowrap"
                    >
                      <Plus className="w-4 h-4" />
                      <span>座標登録</span>
                    </button>
                  </div>
                </div>
              )}
            </>
          )}

          {mode === 'ext' && (
            <>
              <div className="text-xs font-bold text-slate-700">
                P1→P2 方向の延長距離・幅員オフセット点を算出
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {renderSelect('p1', '基点 P1', p1Id, setP1Id)}
                {renderSelect('p2', '方向点 P2', p2Id, setP2Id)}
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">
                    P1からの距離 (m)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={distAlong}
                    onChange={(e) => setDistAlong(e.target.value)}
                    className="w-full h-11 px-2.5 rounded-xl border border-slate-300 bg-slate-50 font-mono tabular-nums text-sm sm:text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 mb-1">
                    幅員オフセット (+右/-左 m)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={offsetRight}
                    onChange={(e) => setOffsetRight(e.target.value)}
                    className="w-full h-11 px-2.5 rounded-xl border border-slate-300 bg-slate-50 font-mono tabular-nums text-sm sm:text-xs font-bold"
                  />
                </div>
              </div>
              {extResult && (
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                  <div className="font-mono text-xs font-bold text-slate-900">
                    算出座標: X {extResult.x.toFixed(4)} · Y {extResult.y.toFixed(4)} · Z{' '}
                    {extResult.z.toFixed(3)}
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={saveName}
                      onChange={(e) => setSaveName(e.target.value)}
                      className="flex-1 h-10 px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-mono font-bold"
                    />
                    <button
                      type="button"
                      onClick={() => handleSave(extResult, '延長オフセット')}
                      className="min-h-[40px] px-3 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 text-xs font-extrabold flex items-center gap-1 whitespace-nowrap"
                    >
                      <Plus className="w-4 h-4" />
                      <span>座標登録</span>
                    </button>
                  </div>
                </div>
              )}
            </>
          )}

          {mode === 'area' && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-1.5 text-xs">
                <span className="font-bold text-slate-700">
                  図面または一覧から点を順にタップ ({areaPoints.length}点)
                </span>
                <div className="flex items-center gap-2">
                  {loadableBoundaryLines.length > 0 && (
                    <select
                      aria-label="既存結線から外周を読込"
                      value=""
                      onChange={(e) => {
                        const ln = loadableBoundaryLines.find((l) => l.id === e.target.value);
                        if (!ln) return;
                        const ordered: string[] = [];
                        for (const pid of ln.pointIds) {
                          if (!points.some((p) => p.id === pid)) continue;
                          if (ordered.length > 0 && pid === ordered[0]) continue;
                          if (!ordered.includes(pid)) ordered.push(pid);
                        }
                        if (ordered.length >= 3) {
                          setAreaIds(ordered);
                          setActivePickSlot('area');
                          const loadedPts = ordered
                            .map((id) => points.find((p) => p.id === id))
                            .filter((p): p is SurveyPoint => !!p);
                          const a = calcPolygonArea(loadedPts);
                          if (a.areaM2 > 0) setSplitTargetAreaInput((a.areaM2 / 2).toFixed(3));
                          showNotice(`「${ln.name}」の頂点を読み込みました`);
                        }
                      }}
                      className="h-7 px-2 rounded-lg border border-slate-300 bg-white text-[11px] font-bold text-slate-700"
                    >
                      <option value="">結線から外周読込...</option>
                      {loadableBoundaryLines.map((ln) => (
                        <option key={ln.id} value={ln.id}>
                          {ln.name}
                        </option>
                      ))}
                    </select>
                  )}
                  {areaIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setAreaIds([]);
                        setShowAreaDivider(false);
                      }}
                      className="text-slate-500 hover:text-red-600 font-semibold"
                    >
                      クリア
                    </button>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto">
                {points.map((p) => {
                  const idx = areaIds.indexOf(p.id);
                  const selected = idx >= 0;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setActivePickSlot('area');
                        setAreaIds((prev) =>
                          selected ? prev.filter((id) => id !== p.id) : [...prev, p.id]
                        );
                      }}
                      className={`min-h-[36px] px-2.5 rounded-lg text-xs font-mono font-bold border ${
                        selected
                          ? 'bg-[#FACC15] text-slate-950 border-[#CA8A04] font-extrabold'
                          : 'bg-slate-50 text-slate-700 border-slate-200'
                      }`}
                    >
                      {selected ? `${idx + 1}. ` : ''}
                      {p.name}
                    </button>
                  );
                })}
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 font-mono text-xs space-y-2">
                <div className="text-slate-500">
                  順路: {areaPoints.map((p) => p.name).join(' → ') || '3点以上を選択'}
                </div>
                <div className="flex items-baseline justify-between pt-1">
                  <span className="text-lg font-bold text-[#B45309]">
                    {areaResult.areaM2.toFixed(3)} m²
                  </span>
                  <span className="font-bold text-slate-700">
                    {areaResult.tsubo.toFixed(2)} 坪 · 周長 {areaResult.perimeter.toFixed(3)} m
                  </span>
                </div>
                {onCreateLine && areaPoints.length >= 3 && (
                  <div className="space-y-1.5 pt-1 font-sans">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="text-[11px] font-bold text-slate-600">外周線の色</span>
                      <div className="flex flex-wrap items-center gap-1" role="group" aria-label="外周結線カラー">
                        {LINE_COLOR_PRESETS.map((preset) => {
                          const active = (areaLineColor ?? '#DC2626') === preset.hex;
                          return (
                            <button
                              key={preset.hex}
                              type="button"
                              onClick={() => setAreaLineColor(preset.hex)}
                              aria-label={`外周線色: ${preset.label}`}
                              style={{backgroundColor: preset.hex}}
                              className={`w-5 h-5 rounded-md ${preset.swatchClass} border ${
                                active ? 'border-slate-950 ring-2 ring-slate-900 ring-offset-1' : 'border-white/80 opacity-85'
                              }`}
                            />
                          );
                        })}
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          onCreateLine({
                            name: `求積境界 (${areaResult.areaM2.toFixed(1)}㎡)`,
                            style: 'boundary',
                            color: areaLineColor ?? undefined,
                            pointIds: [...areaIds, areaIds[0]],
                          });
                          showNotice('求積外周を現場マップの境界線として登録しました');
                        }}
                        className="w-full min-h-[38px] px-2.5 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold text-xs flex items-center justify-center gap-1.5"
                      >
                        <GitCommitHorizontal className="w-4 h-4 shrink-0" />
                        <span>外周境界をマップ登録</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowAreaDivider((v) => !v);
                          if (!splitTargetAreaInput && areaResult.areaM2 > 0) {
                            setSplitTargetAreaInput((areaResult.areaM2 / 2).toFixed(3));
                          }
                        }}
                        className={`w-full min-h-[38px] px-2.5 rounded-lg border font-extrabold text-xs flex items-center justify-center gap-1.5 ${
                          showAreaDivider
                            ? 'bg-blue-600 border-blue-700 text-white'
                            : 'bg-white border-blue-300 text-blue-700 hover:bg-blue-50'
                        }`}
                      >
                        <Scissors className="w-4 h-4 shrink-0" />
                        <span>{showAreaDivider ? '区域分割を閉じる' : '線を入れて面積分割'}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Closed Area Divider & Target-Area Coordinate Registration */}
              {showAreaDivider && areaPoints.length >= 3 && areaResult.areaM2 > 0 && (
                <div className="p-3 rounded-xl border-2 border-blue-200 bg-blue-50/45 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-extrabold text-blue-950 flex items-center gap-1.5">
                      <Scissors className="w-4 h-4 text-blue-600" />
                      区域分割・面積確認 / 面積指定登録
                    </span>
                    <span className="font-mono text-[11px] font-bold text-slate-600">
                      全 {areaResult.areaM2.toFixed(3)} m²
                    </span>
                  </div>

                  {/* Division Method Selector */}
                  <div className="grid grid-cols-3 gap-1 p-0.5 rounded-lg bg-slate-200/80">
                    {(
                      [
                        {id: 'parallel', label: '平行線分割'},
                        {id: 'hinge', label: '頂点回転'},
                        {id: 'two_pt', label: '2点通過線'},
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setSplitMethod(opt.id);
                          setActivePickSlot(opt.id === 'two_pt' ? 'split1' : 'area');
                        }}
                        className={`min-h-[34px] rounded-md text-[11px] font-extrabold transition-colors ${
                          splitMethod === opt.id
                            ? 'bg-blue-600 text-white shadow-2xs'
                            : 'text-slate-700 hover:bg-white/70'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  {splitMethod === 'parallel' && (
                    <div className="space-y-2">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[11px] font-bold text-slate-600 mb-1">
                            基準辺 (平行移動元)
                          </label>
                          <select
                            value={splitBaseEdgeIdx}
                            onChange={(e) => setSplitBaseEdgeIdx(Number(e.target.value))}
                            className="w-full h-10 px-2 rounded-lg border border-slate-300 bg-white font-bold text-xs"
                          >
                            {areaPoints.map((a, idx) => {
                              const b = areaPoints[(idx + 1) % areaPoints.length];
                              const len = Math.hypot(b.x - a.x, b.y - a.y);
                              return (
                                <option key={`${a.id}_${idx}`} value={idx}>
                                  {a.name} → {b.name} ({len.toFixed(2)}m)
                                </option>
                              );
                            })}
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-slate-600 mb-1">
                            区域 A の側
                          </label>
                          <div className="grid grid-cols-2 gap-1">
                            <button
                              type="button"
                              onClick={() => setSplitParallelSide('baseline')}
                              className={`h-10 rounded-lg border text-[11px] font-extrabold ${
                                splitParallelSide === 'baseline'
                                  ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                                  : 'bg-white border-slate-300 text-slate-700'
                              }`}
                            >
                              基準辺側
                            </button>
                            <button
                              type="button"
                              onClick={() => setSplitParallelSide('opposite')}
                              className={`h-10 rounded-lg border text-[11px] font-extrabold ${
                                splitParallelSide === 'opposite'
                                  ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                                  : 'bg-white border-slate-300 text-slate-700'
                              }`}
                            >
                              反対側
                            </button>
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => setSplitParallelMode('area')}
                          className={`min-h-[34px] rounded-lg border text-[11px] font-extrabold ${
                            splitParallelMode === 'area'
                              ? 'bg-slate-900 border-slate-950 text-[#FEF08A]'
                              : 'bg-white border-slate-300 text-slate-700'
                          }`}
                        >
                          面積を指定して分割
                        </button>
                        <button
                          type="button"
                          onClick={() => setSplitParallelMode('distance')}
                          className={`min-h-[34px] rounded-lg border text-[11px] font-extrabold ${
                            splitParallelMode === 'distance'
                              ? 'bg-slate-900 border-slate-950 text-[#FEF08A]'
                              : 'bg-white border-slate-300 text-slate-700'
                          }`}
                        >
                          平行距離を指定 (m)
                        </button>
                      </div>

                      {splitParallelMode === 'area' ? (
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-1.5">
                            <label className="text-[11px] font-bold text-slate-600">
                              区域 A 目標面積 (m²)
                            </label>
                            <div className="flex items-center gap-1">
                              {[
                                {label: '1/3', frac: 1 / 3},
                                {label: '1/2', frac: 0.5},
                                {label: '2/3', frac: 2 / 3},
                              ].map((q) => (
                                <button
                                  key={q.label}
                                  type="button"
                                  onClick={() =>
                                    setSplitTargetAreaInput((areaResult.areaM2 * q.frac).toFixed(3))
                                  }
                                  className="px-2 py-0.5 rounded bg-white border border-blue-300 text-blue-700 font-bold text-[10.5px] hover:bg-blue-50"
                                >
                                  {q.label}
                                </button>
                              ))}
                            </div>
                          </div>
                          <input
                            type="number"
                            step="0.01"
                            value={splitTargetAreaInput}
                            onChange={(e) => setSplitTargetAreaInput(e.target.value)}
                            className="w-full h-10 px-2.5 rounded-lg border border-slate-300 bg-white font-mono font-bold text-right"
                          />
                        </div>
                      ) : (
                        <div>
                          <label className="block text-[11px] font-bold text-slate-600 mb-1">
                            基準辺からの平行距離 (m)
                          </label>
                          <input
                            type="number"
                            step="0.1"
                            value={splitParallelDist}
                            onChange={(e) => setSplitParallelDist(e.target.value)}
                            className="w-full h-10 px-2.5 rounded-lg border border-slate-300 bg-white font-mono font-bold text-right"
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {splitMethod === 'hinge' && (
                    <div className="space-y-2">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[11px] font-bold text-slate-600 mb-1">
                            固定頂点 (支点)
                          </label>
                          <select
                            value={splitHingeIdx}
                            onChange={(e) => setSplitHingeIdx(Number(e.target.value))}
                            className="w-full h-10 px-2 rounded-lg border border-slate-300 bg-white font-bold text-xs"
                          >
                            {areaPoints.map((pt, idx) => (
                              <option key={`${pt.id}_hinge_${idx}`} value={idx}>
                                {idx + 1}. {pt.name}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-slate-600 mb-1">
                            区域 A の側
                          </label>
                          <div className="grid grid-cols-2 gap-1">
                            <button
                              type="button"
                              onClick={() => setSplitHingeSide('cw')}
                              className={`h-10 rounded-lg border text-[11px] font-extrabold ${
                                splitHingeSide === 'cw'
                                  ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                                  : 'bg-white border-slate-300 text-slate-700'
                              }`}
                            >
                              時計回り側
                            </button>
                            <button
                              type="button"
                              onClick={() => setSplitHingeSide('ccw')}
                              className={`h-10 rounded-lg border text-[11px] font-extrabold ${
                                splitHingeSide === 'ccw'
                                  ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                                  : 'bg-white border-slate-300 text-slate-700'
                              }`}
                            >
                              反時計側
                            </button>
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => setSplitHingeMode('area')}
                          className={`min-h-[34px] rounded-lg border text-[11px] font-extrabold ${
                            splitHingeMode === 'area'
                              ? 'bg-slate-900 border-slate-950 text-[#FEF08A]'
                              : 'bg-white border-slate-300 text-slate-700'
                          }`}
                        >
                          面積を指定して分割
                        </button>
                        <button
                          type="button"
                          onClick={() => setSplitHingeMode('angle')}
                          className={`min-h-[34px] rounded-lg border text-[11px] font-extrabold ${
                            splitHingeMode === 'angle'
                              ? 'bg-slate-900 border-slate-950 text-[#FEF08A]'
                              : 'bg-white border-slate-300 text-slate-700'
                          }`}
                        >
                          内角で分割線確認 (°)
                        </button>
                      </div>

                      {splitHingeMode === 'area' ? (
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-1.5">
                            <label className="text-[11px] font-bold text-slate-600">
                              区域 A 目標面積 (m²)
                            </label>
                            <div className="flex items-center gap-1">
                              {[
                                {label: '1/3', frac: 1 / 3},
                                {label: '1/2', frac: 0.5},
                                {label: '2/3', frac: 2 / 3},
                              ].map((q) => (
                                <button
                                  key={q.label}
                                  type="button"
                                  onClick={() =>
                                    setSplitTargetAreaInput((areaResult.areaM2 * q.frac).toFixed(3))
                                  }
                                  className="px-2 py-0.5 rounded bg-white border border-blue-300 text-blue-700 font-bold text-[10.5px] hover:bg-blue-50"
                                >
                                  {q.label}
                                </button>
                              ))}
                            </div>
                          </div>
                          <input
                            type="number"
                            step="0.01"
                            value={splitTargetAreaInput}
                            onChange={(e) => setSplitTargetAreaInput(e.target.value)}
                            className="w-full h-10 px-2.5 rounded-lg border border-slate-300 bg-white font-mono font-bold text-right"
                          />
                        </div>
                      ) : (
                        <div>
                          <label className="block text-[11px] font-bold text-slate-600 mb-1">
                            内角オフセット (°)
                          </label>
                          <input
                            type="number"
                            step="1"
                            value={splitHingeAngleDeg}
                            onChange={(e) => setSplitHingeAngleDeg(e.target.value)}
                            className="w-full h-10 px-2.5 rounded-lg border border-slate-300 bg-white font-mono font-bold text-right"
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {splitMethod === 'two_pt' && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {renderSelect('split1', '分割線 通過点 1', splitPt1Id, setSplitPt1Id)}
                      {renderSelect('split2', '分割線 通過点 2', splitPt2Id, setSplitPt2Id)}
                    </div>
                  )}

                  {/* Split Readout & Coordinate Registration */}
                  {splitResult && splitResult.cutSegments.length > 0 ? (
                    <div className="rounded-xl bg-white border border-blue-200 p-2.5 space-y-2">
                      {splitResult.metaLabel && (
                        <div className="text-[11px] font-bold text-blue-800">{splitResult.metaLabel}</div>
                      )}
                      <div className="grid grid-cols-2 gap-2 font-mono tabular-nums">
                        <div className="p-2 rounded-lg bg-blue-50 border border-blue-200">
                          <div className="text-[10px] font-sans font-bold text-blue-700">
                            区域 A ({((splitResult.areaAM2 / splitResult.totalAreaM2) * 100).toFixed(1)}%)
                          </div>
                          <div className="text-sm font-extrabold text-blue-950">
                            {splitResult.areaAM2.toFixed(3)} m²
                          </div>
                          <div className="text-[10.5px] text-slate-600">
                            {splitResult.areaATsubo.toFixed(2)} 坪
                          </div>
                        </div>
                        <div className="p-2 rounded-lg bg-slate-50 border border-slate-200">
                          <div className="text-[10px] font-sans font-bold text-slate-600">
                            区域 B ({((splitResult.areaBM2 / splitResult.totalAreaM2) * 100).toFixed(1)}%)
                          </div>
                          <div className="text-sm font-extrabold text-slate-900">
                            {splitResult.areaBM2.toFixed(3)} m²
                          </div>
                          <div className="text-[10.5px] text-slate-600">
                            {splitResult.areaBTsubo.toFixed(2)} 坪
                          </div>
                        </div>
                      </div>

                      <div className="space-y-1 font-mono text-[11px] bg-slate-50 rounded-lg p-2 border border-slate-200">
                        {splitResult.cutSegments.map((seg, i) => (
                          <div key={i} className="space-y-0.5">
                            <div className="font-bold text-slate-700">
                              分割線{splitResult.cutSegments.length > 1 ? i + 1 : ''}: 長さ {seg.length.toFixed(3)}m · 方向角{' '}
                              {formatDMS(seg.azimuthRad)}
                            </div>
                            <div className="text-slate-600">
                              交点1:{' '}
                              {seg.p1.matchedVertexIdx !== undefined && areaPoints[seg.p1.matchedVertexIdx]
                                ? `既存点 ${areaPoints[seg.p1.matchedVertexIdx].name}`
                                : `X ${seg.p1.x.toFixed(4)} · Y ${seg.p1.y.toFixed(4)} · Z ${seg.p1.z.toFixed(3)}`}
                            </div>
                            <div className="text-slate-600">
                              交点2:{' '}
                              {seg.p2.matchedVertexIdx !== undefined && areaPoints[seg.p2.matchedVertexIdx]
                                ? `既存点 ${areaPoints[seg.p2.matchedVertexIdx].name}`
                                : `X ${seg.p2.x.toFixed(4)} · Y ${seg.p2.y.toFixed(4)} · Z ${seg.p2.z.toFixed(3)}`}
                            </div>
                          </div>
                        ))}
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[11px] font-bold text-slate-600">登録点名</span>
                            <input
                              type="text"
                              value={splitSavePrefix}
                              onChange={(e) => setSplitSavePrefix(e.target.value)}
                              className="w-24 h-8 px-2 rounded-lg border border-slate-300 bg-white font-mono font-bold text-xs"
                            />
                          </div>
                          <div className="flex items-center gap-1" role="group" aria-label="分割線の色">
                            <span className="text-[10.5px] font-bold text-slate-600 mr-0.5">線色</span>
                            {LINE_COLOR_PRESETS.slice(0, 6).map((preset) => {
                              const active = splitLineColor === preset.hex;
                              return (
                                <button
                                  key={preset.hex}
                                  type="button"
                                  onClick={() => setSplitLineColor(preset.hex)}
                                  aria-label={`分割線色: ${preset.label}`}
                                  style={{backgroundColor: preset.hex}}
                                  className={`w-5 h-5 rounded-md ${preset.swatchClass} border ${
                                    active ? 'border-slate-950 ring-2 ring-slate-900 ring-offset-1' : 'border-white/80 opacity-85'
                                  }`}
                                />
                              );
                            })}
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleRegisterAreaSplit(false)}
                            className="min-h-[38px] px-2.5 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold text-[11px] flex items-center justify-center gap-1"
                          >
                            <Plus className="w-3.5 h-3.5 shrink-0" />
                            <span>分割交点を座標登録</span>
                          </button>
                          {onCreateLine && (
                            <button
                              type="button"
                              onClick={() => handleRegisterAreaSplit(true)}
                              className="min-h-[38px] px-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 border border-blue-700 text-white font-extrabold text-[11px] flex items-center justify-center gap-1"
                            >
                              <GitCommitHorizontal className="w-3.5 h-3.5 shrink-0" />
                              <span>座標＋分割線を登録</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] font-semibold text-amber-800">
                      {splitMethod !== 'two_pt' &&
                      ((splitMethod === 'parallel' && splitParallelMode === 'area') ||
                        (splitMethod === 'hinge' && splitHingeMode === 'area'))
                        ? `目標面積は 0 〜 ${areaResult.areaM2.toFixed(3)} m² の範囲で指定してください`
                        : 'この位置では閉合区域と分割線が交差しません（距離・点を見直してください）'}
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          </div>

          {savedNotice && (
            <div className="pointer-events-none absolute bottom-2 left-3 right-3 z-20 flex items-center gap-1.5 p-2.5 rounded-xl bg-emerald-50/95 border border-emerald-200 text-xs font-bold text-emerald-700 shadow-md">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{savedNotice}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
