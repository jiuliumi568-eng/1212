import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  X,
} from 'lucide-react';
import {
  AlignmentRoute,
  BackgroundMapType,
  MapOverlayConfig,
  PrismPreset,
  RawObservation,
  S5Telemetry,
  SoundSettings,
  StationSetup,
  SurveyLine,
  SurveyPoint,
} from '../types/survey';
import {
  calcPointFromPolar,
  calcStakeoutGuidance,
  formatDMS,
  normalizeRad,
} from '../utils/surveyMath';
import {triggerStakeGuideFeedback} from '../utils/soundEngine';
import {TargetBadgeButton} from './FieldPocketChrome';
import {SurveyPlanMap} from './SurveyPlanMap';
import {StakeoutRadarView} from './StakeoutRadarView';
import {
  DockIconAutoLock,
  IconCheckOkColor,
  IconCogoTool,
  IconDemoMovePrism,
  IconDirArrowColor,
  IconExchangeTool,
  IconHistoryClockColor,
  IconInspectTool,
  IconMapTool,
  IconMeasureCrosshair,
  IconMoveStationIllust,
  IconNumericReadout,
  IconPlayContinuous,
  IconPointList,
  IconRadarGuide,
  IconRouteAlign,
  IconSettingsPresets,
  IconStakeDrive,
  IconStakeSlew,
  IconStakeoutTile,
  IconStationSetupIllust,
  IconStopContinuous,
  IconTieTool,
  IconViewMenu,
} from './SokurimoIcons';

interface StakeoutPanelProps {
  points: SurveyPoint[];
  lines: SurveyLine[];
  selectedTargetId: string | null;
  station: StationSetup;
  telemetry: S5Telemetry;
  simPrism: {x: number; y: number; z: number};
  scaleFactor: number;
  selectedPrism: PrismPreset;
  ht: number;
  htUnset?: boolean;
  toleranceMm: number;
  voiceEnabled: boolean;
  soundSettings: SoundSettings;
  isSimulator: boolean;
  zone?: number;
  curvatureRefraction?: boolean;
  backgroundMap?: BackgroundMapType;
  onChangeBackgroundMap?: (bg: BackgroundMapType) => void;
  mapOverlay?: MapOverlayConfig | null;
  alignmentRoute?: AlignmentRoute | null;
  onUpdateAlignmentRoute?: (route: AlignmentRoute | null) => void;
  onSelectTarget: (id: string) => void;
  onUpdateToleranceMm: (mm: number) => void;
  onUpdateHt: (ht: number, htUnset?: boolean) => void;
  onToggleVoice: () => void;
  onOpenStationSetup: () => void;
  onOpenTargetConfig?: () => void;
  onOpenCogo: () => void;
  onOpenExchange: () => void;
  onOpenInspection?: () => void;
  onOpenTieDistance?: () => void;
  onMeasureSingle?: () => Promise<S5Telemetry>;
  onCancelMeasure?: () => void;
  onStartTrkContinuous?: (onShot: (t: S5Telemetry) => void) => Promise<void>;
  onStopTrkContinuous?: () => Promise<void>;
  onAddLine: (line: Omit<SurveyLine, 'id'>) => void;
  onTurnToTarget: (haRad: number, vaRad: number) => Promise<boolean | void> | void;
  onTurnToPoint?: (pt: SurveyPoint) => Promise<boolean | void> | void;
  observations?: RawObservation[];
  onMoveSimPrism: (x: number, y: number, z?: number) => void;
  onMoveSimPrismNearTarget: (target: SurveyPoint) => void;
  onCompleteStakeout: (target: SurveyPoint, radialErrorMm: number) => Promise<boolean | void>;
  stakeAutoAdvance?: 'next' | 'nearest' | 'off';
  onChangeStakeAutoAdvance?: (mode: 'next' | 'nearest' | 'off') => void;
  onlyUnstaked?: boolean;
  onChangeOnlyUnstaked?: (val: boolean) => void;
}

interface GeneratedStationPoint extends SurveyPoint {
  chainageM: number;
}

const BACKGROUND_MAP_OPTIONS: Array<{id: BackgroundMapType; label: string}> = [
  {id: 'grid', label: '白紙(グリッド)'},
  {id: 'gsi_pale', label: '地理院 淡色'},
  {id: 'gsi_std', label: '地理院 標準'},
  {id: 'gsi_photo', label: '地理院 航空写真'},
  {id: 'gsi_blank', label: '地理院 白地図'},
  {id: 'osm', label: 'OSM地図'},
];

export const StakeoutPanel: React.FC<StakeoutPanelProps> = ({
  points,
  lines,
  selectedTargetId,
  station,
  telemetry,
  simPrism,
  scaleFactor,
  selectedPrism,
  ht,
  htUnset = false,
  toleranceMm,
  voiceEnabled,
  soundSettings,
  isSimulator,
  zone = 2,
  curvatureRefraction = true,
  backgroundMap = 'gsi_pale',
  onChangeBackgroundMap,
  mapOverlay,
  alignmentRoute = null,
  onUpdateAlignmentRoute,
  onSelectTarget,
  onUpdateToleranceMm,
  onUpdateHt,
  onToggleVoice,
  onOpenStationSetup,
  onOpenTargetConfig,
  onOpenCogo,
  onOpenExchange,
  onOpenInspection,
  onOpenTieDistance,
  onMeasureSingle,
  onCancelMeasure,
  onStartTrkContinuous,
  onStopTrkContinuous,
  onAddLine,
  onTurnToTarget,
  onTurnToPoint,
  observations = [],
  onMoveSimPrism,
  onMoveSimPrismNearTarget,
  onCompleteStakeout,
  stakeAutoAdvance = 'next',
  onChangeStakeAutoAdvance,
  onlyUnstaked: onlyUnstakedProp,
  onChangeOnlyUnstaked,
}) => {
  const [stakeSection, setStakeSection] = useState<'coord' | 'route'>('coord');
  const [viewTab, setViewTab] = useState<'list' | 'radar' | 'map' | 'numeric'>('radar');
  const [guideTab, setGuideTab] = useState<'lr' | 'angle'>('lr');
  const [showHeaderMenu, setShowHeaderMenu] = useState(false);
  const [pickerMode, setPickerMode] = useState<'all' | 'history' | null>(null);
  const [showConditionModal, setShowConditionModal] = useState(false);
  const [showRecordConfirm, setShowRecordConfirm] = useState(false);
  const [recordNote, setRecordNote] = useState('');
  const [localOnlyUnstaked, setLocalOnlyUnstaked] = useState(false);
  const effectiveOnlyUnstaked =
    onlyUnstakedProp !== undefined ? onlyUnstakedProp : localOnlyUnstaked;
  const setEffectiveOnlyUnstaked = (val: boolean) => {
    if (onChangeOnlyUnstaked) {
      onChangeOnlyUnstaked(val);
    } else {
      setLocalOnlyUnstaked(val);
    }
  };
  const [rangeRadiusM, setRangeRadiusM] = useState<number | null>(null);
  const [isContinuous, setIsContinuous] = useState(false);
  const [slewNotice, setSlewNotice] = useState<string | null>(null);
  const [slewNoticeIsError, setSlewNoticeIsError] = useState(false);
  const [isTurningToTarget, setIsTurningToTarget] = useState(false);
  const latestWarningRef = useRef<string | undefined>(telemetry.lastWarning);
  latestWarningRef.current = telemetry.lastWarning;
  const [lastStakeObs, setLastStakeObs] = useState<{
    targetName: string;
    haRad: number;
    vaRad: number;
    sd: number;
    hd: number;
    radialMm: number;
    inOut: number;
    leftRight: number;
    cutFill: number;
    timestamp: string;
  } | null>(null);
  const [showStakeObsCard, setShowStakeObsCard] = useState(false);
  const wasInToleranceRef = useRef(false);

  // Route (路線 / 路線(測点)) state
  const [localRouteIds, setLocalRouteIds] = useState<string[]>(() =>
    alignmentRoute?.pointIds ?? points.slice(0, 2).map((p) => p.id)
  );
  const [routeIntervalM, setRouteIntervalM] = useState<number>(alignmentRoute?.intervalM ?? 10);
  const [selectedStationIdx, setSelectedStationIdx] = useState<number>(0);

  const activeRouteIds = alignmentRoute?.pointIds ?? localRouteIds;
  const isStationReady = station.isOriented && station.setupConfirmed !== false;

  const baseStakeTargets = useMemo(() => {
    const so = points.filter((p) => p.type === 'stakeout');
    return so.length > 0 ? so : points.filter((p) => p.name !== station.stationName);
  }, [points, station.stationName]);

  const unstakedTargets = useMemo(
    () => baseStakeTargets.filter((p) => !p.staked),
    [baseStakeTargets]
  );

  const stakeTargets = effectiveOnlyUnstaked ? unstakedTargets : baseStakeTargets;

  const filteredListTargets = useMemo(() => {
    if (rangeRadiusM == null) return stakeTargets;
    return stakeTargets.filter(
      (p) => Math.hypot(p.x - station.stationX, p.y - station.stationY) <= rangeRadiusM
    );
  }, [stakeTargets, rangeRadiusM, station.stationX, station.stationY]);

  const historyTargets = useMemo(() => points.filter((p) => p.staked), [points]);

  // Generate Alignment Station points along route
  const routeStations: GeneratedStationPoint[] = useMemo(() => {
    const verts = activeRouteIds
      .map((id) => points.find((p) => p.id === id))
      .filter((p): p is SurveyPoint => !!p);
    if (verts.length < 2) return [];
    const interval = Math.max(1, routeIntervalM);
    const out: GeneratedStationPoint[] = [];

    const segLengths: number[] = [];
    for (let i = 0; i < verts.length - 1; i++) {
      segLengths.push(Math.hypot(verts[i + 1].x - verts[i].x, verts[i + 1].y - verts[i].y));
    }
    const totalLen = segLengths.reduce((s, v) => s + v, 0);
    if (totalLen < 0.01) return [];

    const sampleAt = (d: number, label: string): GeneratedStationPoint => {
      let rem = Math.max(0, Math.min(totalLen, d));
      for (let i = 0; i < segLengths.length; i++) {
        const len = segLengths[i];
        if (rem <= len + 1e-6 || i === segLengths.length - 1) {
          const t = len > 1e-6 ? Math.min(1, rem / len) : 0;
          const a = verts[i];
          const b = verts[i + 1];
          return {
            id: `rt_st_${d.toFixed(2)}`,
            name: label,
            x: a.x + (b.x - a.x) * t,
            y: a.y + (b.y - a.y) * t,
            z: a.z + (b.z - a.z) * t,
            code: '路線測点',
            type: 'stakeout',
            createdAt: '',
            chainageM: d,
          };
        }
        rem -= len;
      }
      const last = verts[verts.length - 1];
      return {...last, id: 'rt_ep', name: 'EP', chainageM: totalLen};
    };

    out.push(sampleAt(0, 'BP (0+00)'));
    for (let d = interval; d < totalLen - 0.1; d += interval) {
      const no = Math.floor(d / 20);
      const plus = d - no * 20;
      out.push(sampleAt(d, `NO.${no}+${plus.toFixed(0)}`));
    }
    out.push(sampleAt(totalLen, `EP (${totalLen.toFixed(1)}m)`));
    return out;
  }, [activeRouteIds, points, routeIntervalM]);

  const coordTarget =
    stakeTargets.find((p) => p.id === selectedTargetId) ??
    stakeTargets[0] ??
    null;

  const routeTarget = routeStations[selectedStationIdx] ?? routeStations[0] ?? null;
  const target = stakeSection === 'route' && routeTarget ? routeTarget : coordTarget;

  const currentPos = calcPointFromPolar({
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
  });

  const guidance = target
    ? calcStakeoutGuidance({
        stationX: station.stationX,
        stationY: station.stationY,
        stationZ: station.stationZ,
        hi: station.hi,
        ht,
        zeroOffsetRad: station.backsightZeroOffsetRad,
        currentHaRad: currentPos.azimuthRad - station.backsightZeroOffsetRad,
        currentHd: currentPos.hd,
        currentZ: currentPos.z,
        target,
        scaleFactor,
      })
    : null;

  const radialMm = guidance ? Math.round(guidance.radialError * 1000) : 9999;
  const isWithinTolerance = radialMm <= toleranceMm;

  useEffect(() => {
    if ((viewTab === 'radar' || viewTab === 'map') && isWithinTolerance && !wasInToleranceRef.current) {
      triggerStakeGuideFeedback(soundSettings, '許容範囲内です。打設位置です。');
    }
    wasInToleranceRef.current = isWithinTolerance;
  }, [viewTab, isWithinTolerance, soundSettings]);

  const recordStakeSnapshot = (meas: S5Telemetry): boolean => {
    if (!target || meas.lastMeasureError || !Number.isFinite(meas.sd) || meas.sd <= 0.001) {
      return false;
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
    const gd = calcStakeoutGuidance({
      stationX: station.stationX,
      stationY: station.stationY,
      stationZ: station.stationZ,
      hi: station.hi,
      ht,
      zeroOffsetRad: station.backsightZeroOffsetRad,
      currentHaRad: pos.azimuthRad - station.backsightZeroOffsetRad,
      currentHd: pos.hd,
      currentZ: pos.z,
      target,
      scaleFactor,
    });
    setLastStakeObs({
      targetName: target.name,
      haRad: normalizeRad(meas.haRad),
      vaRad: normalizeRad(meas.vaRad),
      sd: meas.sd,
      hd: pos.hd,
      radialMm: Math.round(gd.radialError * 1000),
      inOut: gd.inOut,
      leftRight: gd.leftRight,
      cutFill: gd.cutFill,
      timestamp: new Date().toLocaleTimeString('ja-JP', {hour12: false}),
    });
    setShowStakeObsCard(true);
    return true;
  };

  const recordStakeSnapshotRef = useRef(recordStakeSnapshot);
  recordStakeSnapshotRef.current = recordStakeSnapshot;

  // Continuous live TRK tracking loop (EDM=TRK + Autolock session without per-shot monitoring overhead)
  useEffect(() => {
    if (!isContinuous) return;
    let cancelled = false;
    if (onStartTrkContinuous && onStopTrkContinuous) {
      void onStartTrkContinuous((meas) => {
        if (!cancelled) {
          const ok = recordStakeSnapshotRef.current(meas);
          if (!ok && meas.lastMeasureError && !(meas.lastMeasureError.includes('中止') && meas.isSlewing)) {
            setSlewNoticeIsError(true);
            setSlewNotice(`測距待機: ${meas.lastMeasureError}`);
          }
        }
      });
      return () => {
        cancelled = true;
        void onStopTrkContinuous();
      };
    }
    if (!onMeasureSingle) return;
    const runFallback = async () => {
      while (!cancelled) {
        const meas = await onMeasureSingle();
        if (cancelled) break;
        const ok = recordStakeSnapshotRef.current(meas);
        if (!ok && meas.lastMeasureError && !(meas.lastMeasureError.includes('中止') && meas.isSlewing)) {
          setSlewNoticeIsError(true);
          setSlewNotice(`測距待機: ${meas.lastMeasureError}`);
        }
        await new Promise((r) => window.setTimeout(r, 80));
      }
    };
    void runFallback();
    return () => {
      cancelled = true;
    };
  }, [isContinuous, onStartTrkContinuous, onStopTrkContinuous, onMeasureSingle]);

  const cycleTarget = (dir: -1 | 1) => {
    if (stakeSection === 'route') {
      if (routeStations.length === 0) return;
      setSelectedStationIdx((i) => (i + dir + routeStations.length) % routeStations.length);
      return;
    }
    if (stakeTargets.length === 0 || !target) return;
    const idx = stakeTargets.findIndex((p) => p.id === target.id);
    const nextIdx =
      idx === -1 ? 0 : (idx + dir + stakeTargets.length) % stakeTargets.length;
    onSelectTarget(stakeTargets[nextIdx].id);
  };

  if (!target || !guidance) {
    const allCompleted = effectiveOnlyUnstaked && baseStakeTargets.length > 0;
    return (
      <div className="h-full flex flex-col items-center justify-center p-6 text-center bg-[#F6F5F0] text-slate-900 space-y-3">
        <IconStakeoutTile className="w-16 h-16" />
        <div className="text-sm font-extrabold text-slate-800">
          {allCompleted
            ? `未測設の点はありません（全 ${baseStakeTargets.length} 点完了）`
            : '測設可能な座標点がありません'}
        </div>
        <div className="flex items-center justify-center gap-2">
          {effectiveOnlyUnstaked && (
            <button
              type="button"
              onClick={() => setEffectiveOnlyUnstaked(false)}
              className="min-h-[44px] px-4 rounded-2xl bg-[#FACC15] hover:bg-[#EAB308] border-2 border-[#CA8A04] text-slate-950 text-xs font-extrabold shadow-xs"
            >
              すべて表示
            </button>
          )}
          <button
            type="button"
            onClick={onOpenExchange}
            className="min-h-[44px] px-4 rounded-2xl border-2 border-amber-300 bg-white hover:bg-[#FEF9C3] text-slate-900 text-xs font-extrabold flex items-center gap-1.5 shadow-xs"
          >
            <IconExchangeTool className="w-5 h-5 shrink-0" />
            <span>データ管理・入出力へ</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col justify-between bg-[#F6F5F0] text-slate-900 relative">
      {/* Unified Sub-Header: [≡] | [<] Target [>] | TargetBadge (Pattern A) */}
      <div className="bg-[#FEFCE8] border-b-2 border-[#EAB308] px-2 py-1.5 flex items-center justify-between gap-1.5 shrink-0 relative z-20">
        <div className="flex items-center gap-1 min-w-0 flex-1">
          <button
            type="button"
            onClick={() => setShowHeaderMenu((v) => !v)}
            aria-label="測設メニュー"
            className={`w-11 h-10 rounded-2xl border-2 flex items-center justify-center shrink-0 transition-colors shadow-2xs ${
              showHeaderMenu
                ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                : 'bg-white hover:bg-[#FEF9C3] border-[#EAB308] text-slate-900'
            }`}
          >
            {showHeaderMenu ? <X className="w-5 h-5" /> : <IconViewMenu className="w-6 h-6" />}
          </button>

          <button
            type="button"
            onClick={() => cycleTarget(-1)}
            aria-label="前の測設点"
            className="w-10 h-10 rounded-xl bg-white hover:bg-[#FEF9C3] border-2 border-amber-300 text-slate-900 flex items-center justify-center shrink-0 shadow-2xs"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => setPickerMode('all')}
            className="min-h-[40px] flex-1 min-w-0 px-2.5 py-1 rounded-xl bg-white hover:bg-[#FEF9C3]/70 border-2 border-amber-300 text-left shadow-2xs"
          >
            <div className="text-[10px] font-bold leading-none flex items-center gap-1 text-[#92400E]">
              <span>{stakeSection === 'route' ? '路線測点' : '目標点'}</span>
              {stakeSection === 'route' ? (
                <span className="px-1 rounded bg-[#FEF08A] text-amber-900 text-[9px] font-extrabold">
                  路線
                </span>
              ) : (
                <span
                  className={`px-1 rounded text-[9px] font-extrabold ${
                    effectiveOnlyUnstaked
                      ? 'bg-[#FACC15] text-slate-950'
                      : 'bg-amber-100 text-[#92400E]'
                  }`}
                >
                  {effectiveOnlyUnstaked
                    ? `未測設 残${unstakedTargets.length}`
                    : `未${unstakedTargets.length}/${baseStakeTargets.length}`}
                </span>
              )}
            </div>
            <div className="font-mono text-sm font-extrabold text-slate-950 truncate">
              {target.name}
            </div>
          </button>

          <button
            type="button"
            onClick={() => cycleTarget(1)}
            aria-label="次の測設点"
            className="w-10 h-10 rounded-xl bg-white hover:bg-[#FEF9C3] border-2 border-amber-300 text-slate-900 flex items-center justify-center shrink-0 shadow-2xs"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </div>

        <div className="shrink-0">
          <TargetBadgeButton
            selectedPrism={selectedPrism}
            onClick={onOpenTargetConfig}
          />
        </div>

        {/* [≡] Menu Drawer */}
        {showHeaderMenu && (
          <>
            <div
              className="fixed inset-0 z-30"
              onClick={() => setShowHeaderMenu(false)}
            />
            <div className="absolute left-2 top-12 z-40 w-[264px] rounded-2xl bg-white border-2 border-[#EAB308] shadow-2xl p-2.5 space-y-2 text-xs">
              {/* 測設モード切替: 座標 / 路線 */}
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setStakeSection('coord');
                    setShowHeaderMenu(false);
                  }}
                  className={`min-h-[44px] px-2 rounded-xl border font-bold flex items-center justify-center gap-1.5 ${
                    stakeSection === 'coord'
                      ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 font-extrabold'
                      : 'bg-slate-50 border-slate-200 text-slate-800 hover:bg-amber-50'
                  }`}
                >
                  <DockIconAutoLock className="w-5 h-5 shrink-0" />
                  <span>座標測設</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setStakeSection('route');
                    setViewTab('list');
                    setShowHeaderMenu(false);
                  }}
                  className={`min-h-[44px] px-2 rounded-xl border font-bold flex items-center justify-center gap-1.5 ${
                    stakeSection === 'route'
                      ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 font-extrabold'
                      : 'bg-slate-50 border-slate-200 text-slate-800 hover:bg-amber-50'
                  }`}
                >
                  <IconRouteAlign className="w-5 h-5 shrink-0" />
                  <span>路線測設</span>
                </button>
              </div>

              {/* Single Station Action: 器械設置 (未設置時) / 器械点移動・再設置 (設置後) */}
              <button
                type="button"
                onClick={() => {
                  setShowHeaderMenu(false);
                  onOpenStationSetup();
                }}
                className={`w-full min-h-[46px] px-3 rounded-xl font-extrabold text-xs flex items-center justify-center gap-2 border transition-colors ${
                  isStationReady
                    ? 'bg-[#FEF9C3] hover:bg-[#FEF08A] border-[#CA8A04] text-[#92400E]'
                    : 'bg-[#FACC15] hover:bg-[#EAB308] border-[#CA8A04] text-slate-950'
                }`}
              >
                {isStationReady ? (
                  <>
                    <IconMoveStationIllust className="w-6 h-6 shrink-0" />
                    <span>器械点移動・再設置 ({station.stationName})</span>
                  </>
                ) : (
                  <>
                    <IconStationSetupIllust className="w-6 h-6 shrink-0" />
                    <span>器械設置</span>
                  </>
                )}
              </button>

              {/* 精度管理 (検測 / 辺長観測) & 条件 */}
              <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-slate-200">
                {onOpenInspection && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowHeaderMenu(false);
                      onOpenInspection();
                    }}
                    className="min-h-[42px] px-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-emerald-50 text-slate-800 font-bold flex items-center justify-center gap-1.5"
                  >
                    <IconInspectTool className="w-5 h-5 shrink-0" />
                    <span>検測</span>
                  </button>
                )}
                {onOpenTieDistance && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowHeaderMenu(false);
                      onOpenTieDistance();
                    }}
                    className="min-h-[42px] px-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-amber-50 text-slate-800 font-bold flex items-center justify-center gap-1.5"
                  >
                    <IconTieTool className="w-5 h-5 shrink-0" />
                    <span>辺長観測</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setShowHeaderMenu(false);
                    setShowConditionModal(true);
                  }}
                  className="col-span-2 min-h-[42px] px-2 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-800 font-bold flex items-center justify-center gap-1.5"
                >
                  <IconSettingsPresets className="w-5 h-5 shrink-0" />
                  <span>
                    条件設定 (許容 ±{toleranceMm}mm · HT {htUnset ? '設定なし' : `${ht.toFixed(2)}m`})
                  </span>
                </button>
              </div>

              {/* 背景地図 */}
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

      {/* Unified 4-Tab View Switcher: [点一覧 | 誘導 | 平面 | 数値] (Pattern A Illustrative Tabs) */}
      <div className="bg-[#F6F5F0] border-b border-amber-200 px-2 py-1.5 shrink-0">
        <div className="grid grid-cols-4 gap-1 p-1 rounded-2xl bg-white border-2 border-amber-200 shadow-2xs">
          {(
            [
              {id: 'list', label: stakeSection === 'route' ? '路線測点' : '点一覧', icon: <IconPointList className="w-5 h-5 shrink-0" />},
              {id: 'radar', label: '誘導', icon: <IconRadarGuide className="w-5 h-5 shrink-0" />},
              {id: 'map', label: '平面', icon: <IconMapTool className="w-5 h-5 shrink-0" />},
              {id: 'numeric', label: '数値', icon: <IconNumericReadout className="w-5 h-5 shrink-0" />},
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setViewTab(t.id)}
              className={`min-h-[44px] sm:min-h-[38px] px-1 rounded-xl border text-[11px] sm:text-xs font-extrabold whitespace-nowrap flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 transition-colors ${
                viewTab === t.id
                  ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 shadow-2xs'
                  : 'border-transparent text-slate-700 hover:bg-[#FEF9C3]/60'
              }`}
            >
              {t.icon}
              <span>{t.label}</span>
            </button>
          ))}
        </div>
      </div>

      {!isStationReady && (
        <div className="bg-amber-100 border-b-2 border-amber-400 px-3 py-2 flex items-center justify-between gap-2 text-xs text-amber-950 shrink-0">
          <div className="flex items-center gap-1.5 font-extrabold min-w-0">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
            <span className="truncate">
              器械点が設定されていません。杭打ち前に器械設置を行ってください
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

      {/* Main Active Content Area */}
      <div className="relative flex-1 min-h-0 flex flex-col overflow-hidden">
        {(slewNotice || telemetry.lastWarning) && (
          <div
            className={`absolute top-1.5 left-2 right-2 z-20 rounded-xl border px-3 py-1.5 text-xs font-mono font-bold flex items-center justify-between gap-2 shadow-md ${
              (slewNotice ? slewNoticeIsError : true)
                ? 'bg-red-50 border-red-300 text-red-700'
                : 'bg-[#FEF9C3] border-[#EAB308] text-[#92400E]'
            }`}
          >
            <span className="min-w-0 break-words">{slewNotice ?? telemetry.lastWarning}</span>
            {slewNotice && (
              <button
                type="button"
                onClick={() => {
                  setSlewNotice(null);
                  setSlewNoticeIsError(false);
                }}
                className={`w-7 h-7 rounded-lg bg-white border font-bold flex items-center justify-center shrink-0 ${
                  slewNoticeIsError
                    ? 'border-red-300 text-red-700'
                    : 'border-amber-300 text-[#B45309]'
                }`}
              >
                ×
              </button>
            )}
          </div>
        )}

      {viewTab === 'list' ? (
        stakeSection === 'route' ? (
          /* 路線・路線測点 Builder & Picker */
          <div className="flex-1 overflow-y-auto p-3 space-y-3">
            <div className="rounded-2xl bg-white border-2 border-amber-200 p-3 space-y-2.5 text-xs shadow-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-extrabold text-[#92400E] flex items-center gap-1.5">
                  <IconRouteAlign className="w-5 h-5 shrink-0" />
                  <span>路線構成点</span>
                </span>
                <div className="flex items-center gap-1">
                  <span className="text-slate-500 mr-0.5">ピッチ:</span>
                  {[5, 10, 20].map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => {
                        setRouteIntervalM(m);
                        onUpdateAlignmentRoute?.({
                          name: '路線1',
                          pointIds: activeRouteIds,
                          intervalM: m,
                        });
                      }}
                      className={`min-h-[34px] px-2.5 rounded-lg border font-mono font-bold ${
                        routeIntervalM === m
                          ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                          : 'bg-slate-100 border-slate-300 text-slate-700'
                      }`}
                    >
                      {m}m
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10.5px] text-slate-500 font-bold mb-1">始点 (BP)</label>
                  <select
                    value={activeRouteIds[0] ?? ''}
                    onChange={(e) => {
                      const next = [e.target.value, activeRouteIds[1] ?? points[1]?.id ?? ''];
                      setLocalRouteIds(next);
                      onUpdateAlignmentRoute?.({name: '路線1', pointIds: next, intervalM: routeIntervalM});
                    }}
                    className="w-full h-11 px-2.5 rounded-xl bg-slate-50 border border-slate-300 font-bold text-sm text-slate-900 appearance-none"
                  >
                    {points.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10.5px] text-slate-500 font-bold mb-1">終点 (EP)</label>
                  <select
                    value={activeRouteIds[1] ?? ''}
                    onChange={(e) => {
                      const next = [activeRouteIds[0] ?? points[0]?.id ?? '', e.target.value];
                      setLocalRouteIds(next);
                      onUpdateAlignmentRoute?.({name: '路線1', pointIds: next, intervalM: routeIntervalM});
                    }}
                    className="w-full h-11 px-2.5 rounded-xl bg-slate-50 border border-slate-300 font-bold text-sm text-slate-900 appearance-none"
                  >
                    {points.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            <div className="rounded-2xl bg-white border-2 border-amber-200 divide-y divide-amber-100 overflow-hidden shadow-xs">
              {routeStations.length === 0 ? (
                <div className="p-4 text-center text-xs text-slate-500">
                  異なる2点を選択すると測点が生成されます
                </div>
              ) : (
                routeStations.map((st, idx) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => {
                      setSelectedStationIdx(idx);
                      setViewTab('radar');
                    }}
                    className={`w-full min-h-[54px] px-3 py-2.5 flex items-center justify-between text-left text-xs ${
                      idx === selectedStationIdx ? 'bg-[#FEF9C3]' : 'hover:bg-[#FEFCE8]'
                    }`}
                  >
                    <div>
                      <div className="font-mono font-extrabold text-sm text-slate-950">{st.name}</div>
                      <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                        X {st.x.toFixed(3)} · Y {st.y.toFixed(3)} · Z {st.z.toFixed(3)}
                      </div>
                    </div>
                    <span className="min-h-[34px] px-3 rounded-xl bg-[#FACC15] border border-[#CA8A04] text-slate-950 text-xs font-extrabold flex items-center gap-1">
                      <IconRadarGuide className="w-4 h-4 shrink-0" />
                      <span>誘導</span>
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        ) : (
          /* 座標 Point List + Integrated Distance Range Filter */
          <div className="flex-1 overflow-y-auto p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setEffectiveOnlyUnstaked(!effectiveOnlyUnstaked)}
                className={`min-h-[40px] px-3 rounded-xl text-xs font-extrabold border-2 ${
                  effectiveOnlyUnstaked
                    ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                    : 'bg-white border-amber-200 text-slate-800 hover:bg-[#FEF9C3]/60'
                }`}
              >
                {effectiveOnlyUnstaked
                  ? `✓ 未測設のみ (${unstakedTargets.length})`
                  : `全座標表示 (${baseStakeTargets.length})`}
              </button>
              <button
                type="button"
                onClick={() => setPickerMode('history')}
                className="min-h-[40px] px-3 rounded-xl bg-white hover:bg-[#FEF9C3] border-2 border-amber-200 text-xs font-extrabold text-[#92400E] flex items-center gap-1.5 shadow-2xs"
              >
                <IconHistoryClockColor className="w-5 h-5 shrink-0" />
                <span>打設済 ({historyTargets.length})</span>
              </button>
            </div>

            {/* Integrated Range Filter Pills */}
            <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
              <span className="text-[11px] font-bold text-slate-500 shrink-0 pr-1">範囲:</span>
              {([null, 10, 30, 50, 100] as const).map((r) => (
                <button
                  key={r ?? 'all'}
                  type="button"
                  onClick={() => setRangeRadiusM(r)}
                  className={`min-h-[34px] px-2.5 rounded-xl text-xs font-mono font-bold border-2 shrink-0 ${
                    rangeRadiusM === r
                      ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                      : 'bg-white border-amber-200 text-slate-700 hover:bg-[#FEF9C3]/50'
                  }`}
                >
                  {r == null ? '全て' : `${r}m`}
                </button>
              ))}
            </div>

            <div className="rounded-2xl bg-white border-2 border-amber-200 divide-y divide-amber-100 overflow-hidden shadow-xs">
              {filteredListTargets.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  該当する測設点はありません
                </div>
              ) : (
                filteredListTargets.map((pt) => {
                  const selected = pt.id === target.id;
                  const distFromSt = Math.hypot(pt.x - station.stationX, pt.y - station.stationY);
                  return (
                    <button
                      key={pt.id}
                      type="button"
                      onClick={() => {
                        onSelectTarget(pt.id);
                        setViewTab('radar');
                      }}
                      className={`w-full min-h-[56px] px-3 py-2.5 flex items-center justify-between gap-2 text-left ${
                        selected ? 'bg-[#FEF9C3]' : 'hover:bg-[#FEFCE8]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-sm font-mono font-extrabold text-slate-950">
                          <span>{pt.name}</span>
                          <span className="font-sans text-[11px] font-normal text-slate-500">
                            {pt.code}
                          </span>
                          <span className="text-[10.5px] font-mono text-slate-400">
                            ({distFromSt.toFixed(1)}m)
                          </span>
                          {pt.staked && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-sans">
                              済 {pt.stakedDeltaMm ?? 0}mm
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 tabular-nums truncate">
                          X {pt.x.toFixed(3)} · Y {pt.y.toFixed(3)} · Z {pt.z.toFixed(3)}
                        </div>
                      </div>
                      <span className="min-h-[36px] px-3 rounded-xl bg-[#FACC15] border border-[#CA8A04] text-slate-950 text-xs font-extrabold flex items-center gap-1 shrink-0">
                        <IconRadarGuide className="w-4 h-4 shrink-0" />
                        <span>誘導</span>
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        )
      ) : viewTab === 'map' ? (
        /* 平面 (Unified Clean Map View) */
        <div className="flex-1 min-h-0 flex flex-col bg-white">
          <div className="flex-1 min-h-0 bg-white">
            <SurveyPlanMap
              points={points}
              lines={lines}
              observations={observations}
              station={station}
              telemetry={telemetry}
              simPrism={simPrism}
              stakeoutTargetId={target.id}
              isSimulator={isSimulator}
              zone={zone}
              backgroundMap={backgroundMap}
              onChangeBackgroundMap={onChangeBackgroundMap}
              mapOverlay={mapOverlay}
              showLineDrawTool={false}
              hideTopToolbar={true}
              hideFloatingCadButton={true}
              onSelectPoint={(pt) => onSelectTarget(pt.id)}
              onTurnToPoint={onTurnToPoint}
              onMoveSimPrism={onMoveSimPrism}
              onAddLine={onAddLine}
              className="h-full border-0 rounded-none"
            />
          </div>

          {lastStakeObs && showStakeObsCard ? (
            <div className="bg-white border-t border-slate-200 px-2.5 py-2 text-slate-900 shrink-0 space-y-1">
              <div className="flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-extrabold shrink-0">
                    観測データ
                  </span>
                  <span className="font-mono font-extrabold text-slate-900 truncate">
                    {lastStakeObs.targetName}
                  </span>
                  <span
                    className={`text-[10.5px] font-mono font-bold shrink-0 ${
                      lastStakeObs.radialMm <= toleranceMm ? 'text-emerald-600' : 'text-amber-700'
                    }`}
                  >
                    残 {lastStakeObs.radialMm}mm
                  </span>
                  <span className="text-[10px] font-mono text-slate-500 shrink-0">
                    {lastStakeObs.timestamp}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowStakeObsCard(false)}
                  aria-label="観測データ表示を閉じる"
                  className="w-7 h-7 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-2 gap-y-0.5 font-mono text-[11px] tabular-nums bg-slate-50 rounded-lg border border-slate-200 px-2 py-1.5">
                <div className="truncate">
                  <span className="text-slate-500">HA </span>
                  <strong className="text-slate-900">{formatDMS(lastStakeObs.haRad)}</strong>
                </div>
                <div className="truncate">
                  <span className="text-slate-500">VA </span>
                  <strong className="text-slate-900">{formatDMS(lastStakeObs.vaRad)}</strong>
                </div>
                <div className="truncate">
                  <span className="text-slate-500">SD </span>
                  <strong className="text-[#B45309]">{lastStakeObs.sd.toFixed(3)}m</strong>
                </div>
                <div className="truncate">
                  <span className="text-slate-500">HD </span>
                  <strong className="text-[#92400E]">{lastStakeObs.hd.toFixed(3)}m</strong>
                </div>
                <div className="truncate">
                  <span className="text-slate-500">
                    {lastStakeObs.leftRight >= 0 ? '右 ' : '左 '}
                  </span>
                  <strong className="text-slate-900">
                    {Math.abs(lastStakeObs.leftRight).toFixed(3)}m
                  </strong>
                </div>
                <div className="truncate">
                  <span className="text-slate-500">
                    {lastStakeObs.inOut >= 0 ? '奥 ' : '手前 '}
                  </span>
                  <strong className="text-slate-900">
                    {Math.abs(lastStakeObs.inOut).toFixed(3)}m
                  </strong>
                </div>
                <div className="truncate col-span-2 sm:col-span-2">
                  <span className="text-slate-500">高低 </span>
                  <strong
                    className={lastStakeObs.cutFill >= 0 ? 'text-emerald-700' : 'text-red-600'}
                  >
                    {lastStakeObs.cutFill >= 0 ? '盛 +' : '切 '}
                    {Math.abs(lastStakeObs.cutFill).toFixed(3)}m
                  </strong>
                </div>
              </div>
            </div>
          ) : (
            lastStakeObs && (
              <div className="bg-slate-50 border-t border-slate-200 px-2.5 py-1.5 flex items-center justify-between gap-2 text-xs shrink-0">
                <span className="font-mono text-slate-600 truncate tabular-nums">
                  観測 <strong className="text-slate-900">{lastStakeObs.targetName}</strong> · SD{' '}
                  {lastStakeObs.sd.toFixed(3)}m · 残 {lastStakeObs.radialMm}mm
                </span>
                <button
                  type="button"
                  onClick={() => setShowStakeObsCard(true)}
                  className="min-h-[30px] px-2.5 rounded-lg bg-white border border-slate-300 text-[#92400E] font-bold shrink-0"
                >
                  観測詳細
                </button>
              </div>
            )
          )}

          {isSimulator && (
            <div className="px-2.5 py-1.5 bg-[#F6F5F0] border-t border-amber-200 shrink-0">
              <button
                type="button"
                onClick={() => onMoveSimPrismNearTarget(target)}
                className="w-full min-h-[42px] rounded-2xl border-2 border-[#EAB308] bg-[#FEF9C3] hover:bg-[#FEF08A] text-slate-950 text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-2xs"
              >
                <IconDemoMovePrism className="w-5 h-5 shrink-0" />
                <span>DEMOプリズムを目標点付近へ移動</span>
              </button>
            </div>
          )}
        </div>
      ) : viewTab === 'radar' ? (
        /* 誘導 (White Sunlight-Readable Radar) */
        <div className="flex-1 min-h-0 flex flex-col">
          <StakeoutRadarView
            target={target}
            stationName={station.stationName}
            stationX={station.stationX}
            stationY={station.stationY}
            guidance={guidance}
            currentPos={currentPos}
            toleranceMm={toleranceMm}
            isSimulator={isSimulator}
            onMoveSimPrism={onMoveSimPrism}
          />
          {isSimulator && (
            <div className="px-2.5 py-1.5 bg-[#F6F5F0] border-t border-amber-200 shrink-0">
              <button
                type="button"
                onClick={() => onMoveSimPrismNearTarget(target)}
                className="w-full min-h-[42px] rounded-2xl border-2 border-[#EAB308] bg-[#FEF9C3] hover:bg-[#FEF08A] text-slate-950 text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-2xs"
              >
                <IconDemoMovePrism className="w-5 h-5 shrink-0" />
                <span>DEMOプリズムを目標点付近へ移動</span>
              </button>
            </div>
          )}
        </div>
      ) : (
        /* 数値 Detail Page (Pattern A White & Yellow Cards) */
        <div className="flex-1 overflow-y-auto p-3 space-y-2.5 bg-[#F6F5F0]">
          <div className="rounded-2xl bg-white border-2 border-amber-200 px-3 py-2.5 flex items-center justify-between text-xs shadow-xs">
            <span className="font-extrabold text-slate-900">
              点名: <span className="font-mono text-[#92400E] text-sm">{target.name}</span>
            </span>
            <span
              className={`font-extrabold font-mono tabular-nums flex items-center gap-1 ${
                isWithinTolerance ? 'text-emerald-600' : 'text-[#92400E]'
              }`}
            >
              {isWithinTolerance && <IconCheckOkColor className="w-5 h-5 shrink-0" />}
              <span>水平誤差 {radialMm} mm (許容 ±{toleranceMm}mm)</span>
            </span>
          </div>

          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-white border-2 border-amber-200 shadow-2xs">
            <button
              type="button"
              onClick={() => setGuideTab('lr')}
              className={`min-h-[42px] rounded-xl border text-xs font-extrabold ${
                guideTab === 'lr' ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950' : 'border-transparent text-slate-600 hover:bg-[#FEF9C3]/50'
              }`}
            >
              左右・前後
            </button>
            <button
              type="button"
              onClick={() => setGuideTab('angle')}
              className={`min-h-[42px] rounded-xl border text-xs font-extrabold ${
                guideTab === 'angle' ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950' : 'border-transparent text-slate-600 hover:bg-[#FEF9C3]/50'
              }`}
            >
              角度・水平距離
            </button>
          </div>

          {guideTab === 'lr' ? (
            <div className="rounded-2xl bg-white border-2 border-[#EAB308] p-3.5 space-y-2.5 shadow-xs">
              <div className="flex items-center justify-between border-b border-amber-100 pb-2.5">
                <div className="flex items-center gap-2 font-extrabold text-sm text-slate-950">
                  <IconDirArrowColor dir={guidance.leftRight >= 0 ? 'right' : 'left'} className="w-7 h-7 shrink-0" />
                  <span>{guidance.leftRight >= 0 ? '右へ' : '左へ'}</span>
                </div>
                <span className="font-mono text-2xl font-extrabold tabular-nums text-slate-950">
                  {Math.abs(guidance.leftRight).toFixed(3)} m
                </span>
              </div>
              <div className="flex items-center justify-between border-b border-amber-100 pb-2.5">
                <div className="flex items-center gap-2 font-extrabold text-sm text-slate-950">
                  <IconDirArrowColor dir={guidance.inOut >= 0 ? 'up' : 'down'} className="w-7 h-7 shrink-0" />
                  <span>{guidance.inOut >= 0 ? '奥へ' : '手前へ'}</span>
                </div>
                <span className="font-mono text-2xl font-extrabold tabular-nums text-slate-950">
                  {Math.abs(guidance.inOut).toFixed(3)} m
                </span>
              </div>
              <div className="flex items-center justify-between text-xs font-mono tabular-nums pt-0.5">
                <span className="font-sans font-bold text-slate-500">
                  高低差 (HT {htUnset ? '設定なし' : `${ht.toFixed(2)}m`})
                </span>
                <span
                  className={`font-extrabold text-sm ${
                    guidance.cutFill >= 0 ? 'text-emerald-600' : 'text-red-600'
                  }`}
                >
                  {guidance.cutFill >= 0 ? '盛 +' : '切 '}
                  {guidance.cutFill.toFixed(3)} m
                </span>
              </div>
            </div>
          ) : (
            <div className="rounded-2xl bg-white border-2 border-[#EAB308] p-3.5 space-y-2.5 font-mono tabular-nums shadow-xs">
              <div className="flex items-center justify-between border-b border-amber-100 pb-2.5">
                <span className="font-sans text-xs font-bold text-slate-500">
                  水平角差 ({guidance.dHaRad >= 0 ? '右' : '左'})
                </span>
                <span className="text-xl font-extrabold text-slate-950">
                  {formatDMS(Math.abs(guidance.dHaRad))}
                </span>
              </div>
              <div className="flex items-center justify-between border-b border-amber-100 pb-2.5">
                <span className="font-sans text-xs font-bold text-slate-500">
                  距離差 ({guidance.inOut >= 0 ? '奥' : '手前'})
                </span>
                <span className="text-xl font-extrabold text-[#B45309]">
                  {Math.abs(guidance.inOut).toFixed(3)} m
                </span>
              </div>
              <div className="flex justify-between text-xs text-slate-500">
                <span>目標角 {formatDMS(guidance.targetHaRad)}</span>
                <span>目標HD {guidance.targetHd.toFixed(3)} m</span>
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={onOpenCogo}
            className="w-full min-h-[46px] rounded-2xl bg-white hover:bg-[#FEF9C3] border-2 border-amber-300 text-xs font-extrabold text-slate-900 flex items-center justify-center gap-2 shadow-2xs"
          >
            <IconCogoTool className="w-5 h-5 shrink-0" />
            <span>座標計算を開く</span>
          </button>
        </div>
      )}
      </div>

      {isContinuous && (
        <div className="bg-[#FEF9C3] border-t border-[#EAB308] px-3 py-1 flex items-center justify-between text-[11px] font-bold text-amber-950 shrink-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="w-2 h-2 rounded-full bg-red-600 animate-pulse shrink-0" />
            <span className="truncate">
              TRK連続測距中 ({selectedPrism.kind === 'nonprism' || selectedPrism.isNonPrism ? 'ノンプリ' : telemetry.trackingMode === 'AUTOLOCK' ? '自動追尾' : 'プリズム'})
            </span>
          </div>
          <span className="font-mono text-[10.5px] tabular-nums text-[#92400E] shrink-0">
            SD {telemetry.sd.toFixed(3)}m · 残 {radialMm}mm
          </span>
        </div>
      )}

      {/* Bottom 4-Button Stakeout Action Bar: 連続 | 観測 | 偏角 | 打設 (Pattern A Colorful Illustrative Bar) */}
      <div className="bg-white border-t-2 border-[#EAB308] px-2 py-2 grid grid-cols-4 gap-1.5 shrink-0">
        <button
          type="button"
          onClick={() => setIsContinuous((v) => !v)}
          className={`min-h-[56px] px-1 rounded-2xl font-extrabold text-[11px] sm:text-xs flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 border-2 transition-colors ${
            isContinuous
              ? 'bg-red-600 border-red-700 text-white shadow-sm'
              : 'bg-[#FEFCE8] hover:bg-[#FEF9C3] border-amber-300 text-slate-900 shadow-2xs'
          }`}
        >
          {isContinuous ? <IconStopContinuous className="w-6 h-6 shrink-0" /> : <IconPlayContinuous className="w-6 h-6 shrink-0" />}
          <span>{isContinuous ? '停止' : '連続'}</span>
        </button>

        {telemetry.isMeasuring && !isContinuous ? (
          <button
            type="button"
            onClick={() => onCancelMeasure?.()}
            className="min-h-[56px] px-1 rounded-2xl bg-red-600 hover:bg-red-700 active:bg-red-800 border-2 border-red-800 text-white font-extrabold text-xs sm:text-sm flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 shadow-md"
          >
            <X className="w-5 h-5 shrink-0" />
            <span>中 止</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={async () => {
              if (onMeasureSingle) {
                const meas = await onMeasureSingle();
                if (!recordStakeSnapshot(meas)) {
                  const err = meas.lastMeasureError || '有効な距離を取得できませんでした';
                  setSlewNoticeIsError(!err.includes('中止'));
                  setSlewNotice(err.includes('中止') ? err : `測距エラー: ${err}`);
                }
              }
            }}
            disabled={isContinuous}
            className="min-h-[56px] px-1 rounded-2xl bg-[#FACC15] hover:bg-[#EAB308] border-2 border-[#CA8A04] disabled:opacity-55 text-slate-950 font-extrabold text-xs sm:text-sm flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 shadow-md"
          >
            <IconMeasureCrosshair className="w-6 h-6 shrink-0" />
            <span>観 測</span>
          </button>
        )}

        <button
          type="button"
          disabled={isTurningToTarget || telemetry.isSlewing}
          onClick={async () => {
            if (guidance.targetHd < 0.001) {
              setSlewNoticeIsError(true);
              setSlewNotice('測設点が器械点と同位置のため偏角旋回できません');
              return;
            }
            setSlewNoticeIsError(false);
            setSlewNotice(`目標角へ旋回中... HA ${formatDMS(guidance.targetHaRad)}`);
            setIsTurningToTarget(true);
            try {
              const ok = await onTurnToTarget(guidance.targetHaRad, guidance.targetVaRad);
              if (ok === false) {
                const errMsg = latestWarningRef.current || '旋回を実行できませんでした（接続・整準・設定を確認）';
                setSlewNoticeIsError(true);
                setSlewNotice(`偏角旋回エラー: ${errMsg}`);
              } else {
                setSlewNoticeIsError(false);
                setSlewNotice(
                  `旋回完了: 目標角 ${formatDMS(guidance.targetHaRad)} · 目標HD ${guidance.targetHd.toFixed(3)}m`
                );
              }
            } catch (err) {
              setSlewNoticeIsError(true);
              setSlewNotice(`偏角旋回エラー: ${(err as Error).message}`);
            } finally {
              setIsTurningToTarget(false);
            }
          }}
          className="min-h-[56px] px-1 rounded-2xl bg-[#FEFCE8] hover:bg-[#FEF9C3] border-2 border-amber-300 disabled:opacity-60 text-slate-900 font-extrabold text-[11px] sm:text-xs flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 shadow-2xs"
        >
          <IconStakeSlew className={`w-6 h-6 shrink-0 ${isTurningToTarget || telemetry.isSlewing ? 'animate-pulse' : ''}`} />
          <span>{isTurningToTarget || telemetry.isSlewing ? '旋回中' : '偏角'}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            if (isContinuous) setIsContinuous(false);
            setRecordNote(`誤差 ${radialMm}mm`);
            setShowRecordConfirm(true);
          }}
          disabled={!isContinuous && telemetry.isMeasuring}
          className={`min-h-[56px] px-1 rounded-2xl font-extrabold text-xs sm:text-sm flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 border-2 shadow-md ${
            isWithinTolerance
              ? 'bg-emerald-600 hover:bg-emerald-700 border-emerald-700 text-white'
              : 'bg-[#EA580C] hover:bg-[#C2410C] border-[#9A3412] text-white'
          }`}
        >
          <IconStakeDrive className="w-6 h-6 shrink-0" />
          <span>打設</span>
        </button>
      </div>

      {/* Modal: 打設記録確認 */}
      {showRecordConfirm && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4"
          onClick={() => setShowRecordConfirm(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xs rounded-2xl bg-white text-slate-900 border-2 border-[#EAB308] shadow-2xl overflow-hidden"
          >
            <div className="bg-[#FEF9C3] border-b-2 border-[#CA8A04] px-4 py-3 font-extrabold text-sm text-slate-950 flex items-center gap-2">
              <IconStakeoutTile className="w-6 h-6 shrink-0" />
              <span>打設記録 — {target.name}</span>
            </div>
            <div className="p-4 space-y-2 text-xs font-mono tabular-nums">
              <div className="flex justify-between">
                <span className="font-sans text-slate-500 font-bold">計画座標</span>
                <span className="text-slate-900">
                  X {target.x.toFixed(3)} / Y {target.y.toFixed(3)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="font-sans text-slate-500 font-bold">水平誤差</span>
                <span className={isWithinTolerance ? 'text-emerald-600 font-bold' : 'text-amber-700 font-bold'}>
                  {radialMm} mm (許容 ±{toleranceMm}mm)
                </span>
              </div>
              <div className="flex justify-between">
                <span className="font-sans text-slate-500 font-bold">高低差</span>
                <span className="text-slate-900">
                  {guidance.cutFill >= 0 ? '盛 +' : '切 '}
                  {Math.abs(guidance.cutFill).toFixed(3)} m
                </span>
              </div>
              <div className="font-sans">
                <label className="block text-slate-600 font-bold mb-1">備考</label>
                <input
                  type="text"
                  value={recordNote}
                  onChange={(e) => setRecordNote(e.target.value)}
                  className="w-full h-10 px-2.5 rounded-lg bg-slate-50 border border-slate-300 text-slate-900"
                />
              </div>
              <div className="grid grid-cols-2 gap-2 pt-2 font-sans">
                <button
                  type="button"
                  onClick={() => setShowRecordConfirm(false)}
                  className="min-h-[44px] rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 font-bold"
                >
                  キャンセル
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    setShowRecordConfirm(false);
                    const res = await onCompleteStakeout(target, radialMm);
                    if (res === false) return;
                    if (stakeSection === 'route') {
                      if (
                        stakeAutoAdvance !== 'off' &&
                        routeStations.length > 1 &&
                        selectedStationIdx < routeStations.length - 1
                      ) {
                        const nextIdx = selectedStationIdx + 1;
                        setSelectedStationIdx(nextIdx);
                        setSlewNoticeIsError(false);
                        setSlewNotice(
                          `「${target.name}」完了 → 次測点「${routeStations[nextIdx].name}」へ`
                        );
                      }
                      return;
                    }
                    const remaining = baseStakeTargets.filter(
                      (p) => p.id !== target.id && !p.staked
                    );
                    if (remaining.length === 0) {
                      setSlewNoticeIsError(false);
                      setSlewNotice(
                        `「${target.name}」完了 — 全 ${baseStakeTargets.length} 点の測設が完了しました`
                      );
                      return;
                    }
                    if (stakeAutoAdvance !== 'off') {
                      let nextPt: SurveyPoint | undefined;
                      if (stakeAutoAdvance === 'nearest') {
                        nextPt = [...remaining].sort(
                          (a, b) =>
                            Math.hypot(a.x - target.x, a.y - target.y) -
                            Math.hypot(b.x - target.x, b.y - target.y)
                        )[0];
                      } else {
                        const curIdx = baseStakeTargets.findIndex((p) => p.id === target.id);
                        const len = baseStakeTargets.length;
                        for (let offset = 1; offset < len; offset++) {
                          const cand = baseStakeTargets[(Math.max(0, curIdx) + offset) % len];
                          if (cand.id !== target.id && !cand.staked) {
                            nextPt = cand;
                            break;
                          }
                        }
                        if (!nextPt) nextPt = remaining[0];
                      }
                      if (nextPt) {
                        onSelectTarget(nextPt.id);
                        setSlewNoticeIsError(false);
                        setSlewNotice(
                          `「${target.name}」完了 → 次点「${nextPt.name}」へ切替 (残${remaining.length}点)`
                        );
                      }
                    }
                  }}
                  className="min-h-[44px] rounded-xl bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold"
                >
                  OK (記録)
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Point / History Picker Modal */}
      {pickerMode && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setPickerMode(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-sm rounded-t-2xl sm:rounded-2xl bg-white text-slate-900 border-2 border-[#EAB308] shadow-2xl overflow-hidden max-h-[82dvh] flex flex-col pb-safe"
          >
            <div className="bg-[#FEF9C3] border-b-2 border-[#CA8A04] px-4 py-3 flex items-center justify-between shrink-0">
              <span className="text-sm font-extrabold text-slate-950 flex items-center gap-2">
                <IconPointList className="w-5 h-5 shrink-0" />
                <span>{pickerMode === 'all' ? '測設点を選択' : '打設履歴から選択'}</span>
              </span>
              <button
                type="button"
                onClick={() => setPickerMode(null)}
                className="min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {pickerMode === 'all' && (
              <div className="px-3 py-2 bg-[#FEFCE8] border-b border-amber-200 grid grid-cols-2 gap-1.5 shrink-0 text-xs">
                <button
                  type="button"
                  onClick={() => setEffectiveOnlyUnstaked(false)}
                  className={`min-h-[34px] rounded-lg border font-extrabold ${
                    !effectiveOnlyUnstaked
                      ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                      : 'bg-white border-amber-200 text-slate-700'
                  }`}
                >
                  すべて ({baseStakeTargets.length})
                </button>
                <button
                  type="button"
                  onClick={() => setEffectiveOnlyUnstaked(true)}
                  className={`min-h-[34px] rounded-lg border font-extrabold ${
                    effectiveOnlyUnstaked
                      ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                      : 'bg-white border-amber-200 text-slate-700'
                  }`}
                >
                  未測設のみ ({unstakedTargets.length})
                </button>
              </div>
            )}
            <div className="overflow-y-auto divide-y divide-slate-200">
              {(pickerMode === 'all' ? stakeTargets : historyTargets).length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  対象の座標点がありません
                </div>
              ) : (
                (pickerMode === 'all' ? stakeTargets : historyTargets).map((pt) => (
                  <button
                    key={pt.id}
                    type="button"
                    onClick={() => {
                      onSelectTarget(pt.id);
                      setPickerMode(null);
                    }}
                    className="w-full min-h-[56px] px-4 py-3 text-left hover:bg-[#FEF9C3] flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-mono font-bold text-slate-900">
                        {pt.name}{' '}
                        <span className="font-sans text-xs font-normal text-slate-500">
                          {pt.code}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 tabular-nums truncate">
                        X {pt.x.toFixed(3)} · Y {pt.y.toFixed(3)} · Z {pt.z.toFixed(3)}
                      </div>
                    </div>
                    {pt.staked && (
                      <span className="text-[11px] font-bold text-emerald-600 shrink-0">
                        済 {pt.stakedDeltaMm ?? 0}mm
                      </span>
                    )}
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* 条件設定 Modal */}
      {showConditionModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowConditionModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-xs rounded-t-2xl sm:rounded-2xl bg-white text-slate-900 border-2 border-[#EAB308] shadow-2xl overflow-hidden pb-safe"
          >
            <div className="bg-[#FEF9C3] border-b-2 border-[#CA8A04] px-4 py-3 flex items-center justify-between">
              <span className="text-sm font-extrabold text-slate-950 flex items-center gap-2">
                <IconSettingsPresets className="w-5 h-5 shrink-0" />
                <span>測設 条件設定</span>
              </span>
              <button
                type="button"
                onClick={() => setShowConditionModal(false)}
                className="min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-600 mb-1">水平許容誤差 (mm)</label>
                <input
                  type="number"
                  min={1}
                  value={toleranceMm}
                  onChange={(e) =>
                    onUpdateToleranceMm(Math.max(1, parseInt(e.target.value, 10) || 10))
                  }
                  className="w-full h-11 px-3 rounded-xl bg-slate-50 border border-slate-300 font-mono font-bold text-sm text-slate-900"
                />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="font-bold text-slate-600">目標プリズム高 HT (m)</label>
                  <button
                    type="button"
                    onClick={() => onUpdateHt(htUnset ? (selectedPrism.defaultHt || 1.5) : 0, !htUnset)}
                    className={`px-2 py-0.5 rounded-lg border text-[11px] font-extrabold transition-colors ${
                      htUnset
                        ? 'bg-slate-800 border-slate-900 text-white'
                        : 'bg-slate-100 border-slate-300 text-slate-700 hover:bg-amber-50'
                    }`}
                  >
                    設定なし
                  </button>
                </div>
                <input
                  type="number"
                  step="0.01"
                  value={htUnset ? '' : ht}
                  placeholder={htUnset ? '設定なし (0.000mとして計算)' : '1.500'}
                  disabled={htUnset}
                  onChange={(e) => onUpdateHt(Math.max(0, parseFloat(e.target.value) || 0), false)}
                  className={`w-full h-11 px-3 rounded-xl border border-slate-300 font-mono font-bold text-sm ${
                    htUnset ? 'bg-slate-100 text-slate-400' : 'bg-slate-50 text-slate-900'
                  }`}
                />
              </div>
              <label className="flex items-center justify-between min-h-[40px] font-bold text-slate-800 cursor-pointer">
                <span>未測設の点のみ表示</span>
                <input
                  type="checkbox"
                  checked={effectiveOnlyUnstaked}
                  onChange={(e) => setEffectiveOnlyUnstaked(e.target.checked)}
                  className="w-5 h-5 accent-[#CA8A04]"
                />
              </label>
              <div>
                <div className="font-bold text-slate-600 mb-1.5">打設完了後の次点自動送り</div>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      {id: 'next', label: '次の未測設'},
                      {id: 'nearest', label: '最寄りの点'},
                      {id: 'off', label: '送りなし'},
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onChangeStakeAutoAdvance?.(opt.id)}
                      className={`min-h-[36px] px-1 rounded-lg border font-extrabold text-[11px] ${
                        stakeAutoAdvance === opt.id
                          ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                          : 'bg-slate-50 border-slate-300 text-slate-700'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
              <label className="flex items-center justify-between min-h-[44px] font-bold text-slate-800 cursor-pointer">
                <span>音声距離案内・到達ビープ</span>
                <input
                  type="checkbox"
                  checked={voiceEnabled}
                  onChange={onToggleVoice}
                  className="w-5 h-5 accent-[#CA8A04]"
                />
              </label>
              <button
                type="button"
                onClick={() => setShowConditionModal(false)}
                className="w-full min-h-[46px] rounded-xl bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold text-sm"
              >
                OK
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
