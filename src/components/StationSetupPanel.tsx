import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Compass,
  Crosshair,
  History,
  ListChecks,
  Map as MapIcon,
  Navigation,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import {
  BackgroundMapType,
  GisLayer,
  MapOverlayConfig,
  ResectionInput,
  S5Telemetry,
  StationSetup,
  SurveyLine,
  SurveyPoint,
} from '../types/survey';
import {
  calcAzimuthAndDist,
  calcPointFromPolar,
  degToRad,
  formatDMS,
  normalizeRad,
  radToArcSec,
  signedAngleDiffRad,
  solveResection,
} from '../utils/surveyMath';
import {SurveyPlanMap} from './SurveyPlanMap';
import {
  IconManualSetupIllust,
  IconResectionIllust,
  IconStationSetupIllust,
} from './SokurimoIcons';

interface StationSetupPanelProps {
  points: SurveyPoint[];
  lines?: SurveyLine[];
  station: StationSetup;
  previousStationName?: string | null;
  telemetry: S5Telemetry;
  simPrism?: {x: number; y: number; z: number};
  isSimulator?: boolean;
  zone?: number;
  backgroundMap?: BackgroundMapType;
  onChangeBackgroundMap?: (bg: BackgroundMapType) => void;
  mapOverlay?: MapOverlayConfig | null;
  scaleFactor: number;
  prismConstMm?: number;
  curvatureRefraction?: boolean;
  ht: number;
  htUnset?: boolean;
  backsightToleranceMm?: number;
  tiltToleranceSec?: number;
  onMeasureSingle: () => Promise<S5Telemetry>;
  onCancelMeasure?: () => void;
  onApplyStation: (setup: StationSetup) => void;
  onApplyHorizontalZero?: (currentDisplayedF1Ha: number) => void;
  onReturnToObserve?: () => void;
  returnLabel?: string;
  onMoveSimPrism?: (x: number, y: number, z?: number) => void;
  onTurnToAngles?: (haRad: number, vaRad: number) => void;
  onTurnToPoint?: (pt: SurveyPoint) => void;
  gisLayers?: GisLayer[];
  onPromoteGisFeature?: (
    pt: Omit<SurveyPoint, 'id' | 'createdAt'>,
    action: 'register' | 'station' | 'backsight'
  ) => SurveyPoint;
  hasObservations?: boolean;
  onOpenRetroactiveEdit?: () => void;
}

interface PendingSetupResult {
  setup: StationSetup;
  measHaRad: number;
  rawMeasHaRad: number;
  calcAzimuthRad: number;
  zeroSet: boolean;
  measVaRad: number;
  measSd: number;
  dHdMm: number;
  dZMm: number;
  dAzSec: number;
  withinTol: boolean;
  elevMode: 'use_hi' | 'auto_calc';
}

const HI_HISTORY_KEY = 's5_hi_history_v1';
const HT_HISTORY_KEY = 's5_ht_history_v1';

function loadNumericHistory(key: string, fallback: number[]): number[] {
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
      }
    }
  } catch {
    // ignore
  }
  return fallback;
}

function saveNumericHistory(key: string, list: number[]) {
  try {
    localStorage.setItem(key, JSON.stringify(list.slice(0, 10)));
  } catch {
    // ignore
  }
}

export const StationSetupPanel: React.FC<StationSetupPanelProps> = ({
  points,
  lines = [],
  station,
  previousStationName = null,
  telemetry,
  simPrism = {x: 0, y: 0, z: 0},
  isSimulator = false,
  zone = 2,
  backgroundMap = 'gsi_pale',
  onChangeBackgroundMap,
  mapOverlay = null,
  scaleFactor,
  prismConstMm = 0,
  curvatureRefraction = true,
  ht,
  htUnset = false,
  backsightToleranceMm = 15,
  onMeasureSingle,
  onCancelMeasure,
  onApplyStation,
  onApplyHorizontalZero,
  onReturnToObserve,
  returnLabel = '観測画面へ戻る',
  onMoveSimPrism,
  onTurnToAngles,
  onTurnToPoint,
  gisLayers = [],
  onPromoteGisFeature,
  hasObservations = false,
  onOpenRetroactiveEdit,
}) => {
  const [activePage, setActivePage] = useState<'form' | 'map_picker'>('form');
  const [method, setMethod] = useState<'known_backsight' | 'resection' | 'manual'>(
    station.method
  );
  const [stationPtId, setStationPtId] = useState<string>(
    points.find((p) => p.name === station.stationName)?.id ?? points[0]?.id ?? ''
  );
  const [bsPtId, setBsPtId] = useState<string>(
    points.find((p) => p.name === station.backsightName)?.id ?? points[1]?.id ?? ''
  );
  const [hiInput, setHiInput] = useState<string>(station.hi.toFixed(3));
  const [hiUnset, setHiUnset] = useState<boolean>(Boolean(station.hiUnset));
  const [bsHtInput, setBsHtInput] = useState<string>(ht.toFixed(3));
  const [bsHtUnset, setBsHtUnset] = useState<boolean>(htUnset);
  const [hiHistory, setHiHistory] = useState<number[]>(() =>
    loadNumericHistory(HI_HISTORY_KEY, [1.5, 1.45, 1.55])
  );
  const [htHistory, setHtHistory] = useState<number[]>(() =>
    loadNumericHistory(HT_HISTORY_KEY, [1.5, 1.6, 1.8, 0.0])
  );
  const [openHistoryFor, setOpenHistoryFor] = useState<'hi' | 'ht' | 'res_hi' | 'res_ht' | null>(null);
  const [knownElevMode, setKnownElevMode] = useState<'use_hi' | 'auto_calc'>('use_hi');
  const [resectionElevMode, setResectionElevMode] = useState<'use_hi' | 'auto_calc'>('auto_calc');
  const [resectionConfirmStep, setResectionConfirmStep] = useState<0 | 1 | 2>(0);
  const [bsNotice, setBsNotice] = useState<string | null>(null);
  const [mapPickTarget, setMapPickTarget] = useState<'station' | 'backsight'>('station');
  const [coordPickerTarget, setCoordPickerTarget] = useState<'station' | 'backsight' | 'resection' | null>(null);
  const [pendingResult, setPendingResult] = useState<PendingSetupResult | null>(null);
  const [zeroSetBacksight, setZeroSetBacksight] = useState<boolean>(true);
  const [lastKnownSetup, setLastKnownSetup] = useState<StationSetup | null>(
    station.isOriented ? station : null
  );

  const recordHiHtHistory = (hiVal?: number, htVal?: number) => {
    if (typeof hiVal === 'number' && Number.isFinite(hiVal) && hiVal >= 0) {
      const rounded = Number(hiVal.toFixed(3));
      setHiHistory((prev) => {
        const next = [rounded, ...prev.filter((v) => Math.abs(v - rounded) > 1e-4)].slice(0, 10);
        saveNumericHistory(HI_HISTORY_KEY, next);
        return next;
      });
    }
    if (typeof htVal === 'number' && Number.isFinite(htVal) && htVal >= 0) {
      const rounded = Number(htVal.toFixed(3));
      setHtHistory((prev) => {
        const next = [rounded, ...prev.filter((v) => Math.abs(v - rounded) > 1e-4)].slice(0, 10);
        saveNumericHistory(HT_HISTORY_KEY, next);
        return next;
      });
    }
  };

  const deleteHistoryItem = (kind: 'hi' | 'ht', val: number) => {
    if (kind === 'hi') {
      setHiHistory((prev) => {
        const next = prev.filter((v) => Math.abs(v - val) > 1e-4);
        saveNumericHistory(HI_HISTORY_KEY, next);
        return next;
      });
    } else {
      setHtHistory((prev) => {
        const next = prev.filter((v) => Math.abs(v - val) > 1e-4);
        saveNumericHistory(HT_HISTORY_KEY, next);
        return next;
      });
    }
  };

  const prevStationNameRef = useRef(station.stationName);
  const prevBacksightNameRef = useRef(station.backsightName);

  useEffect(() => {
    if (station.isOriented) {
      setLastKnownSetup(station);
    }
  }, [station]);

  useEffect(() => {
    if (station.stationName !== prevStationNameRef.current) {
      prevStationNameRef.current = station.stationName;
      const st = points.find((p) => p.name === station.stationName);
      if (st) setStationPtId(st.id);
    }
    if (station.backsightName !== prevBacksightNameRef.current) {
      prevBacksightNameRef.current = station.backsightName;
      const bs = points.find((p) => p.name === station.backsightName);
      if (bs) setBsPtId(bs.id);
    }
  }, [station.stationName, station.backsightName, points]);

  const [manualName, setManualName] = useState<string>(station.stationName || 'ST-1');
  const [manualX, setManualX] = useState<string>(station.stationX.toFixed(3));
  const [manualY, setManualY] = useState<string>(station.stationY.toFixed(3));
  const [manualZ, setManualZ] = useState<string>(station.stationZ.toFixed(3));
  const [manualAzDeg, setManualAzDeg] = useState<string>('0');

  const [resectionTargetId, setResectionTargetId] = useState<string>(points[0]?.id ?? '');
  const [resectionHt, setResectionHt] = useState<string>(ht.toFixed(3));
  const [resectionHtUnset, setResectionHtUnset] = useState<boolean>(htUnset);
  const [resectionObs, setResectionObs] = useState<ResectionInput[]>(
    station.resectionObs ?? []
  );

  useEffect(() => {
    if (points.length === 0) {
      setStationPtId('');
      setBsPtId('');
      setResectionTargetId('');
      return;
    }
    if (!points.some((p) => p.id === stationPtId)) {
      const defSt = points.find((p) => p.name === station.stationName) ?? points[0];
      setStationPtId(defSt.id);
    }
    if (!points.some((p) => p.id === bsPtId) || bsPtId === stationPtId) {
      const alt =
        points.find((p) => p.name === station.backsightName && p.id !== stationPtId) ??
        points.find((p) => p.id !== stationPtId) ??
        points[0];
      setBsPtId(alt.id);
    }
    if (!points.some((p) => p.id === resectionTargetId)) {
      setResectionTargetId(points[0].id);
    }
  }, [points, station.stationName, station.backsightName, stationPtId, bsPtId, resectionTargetId]);

  const stPt = points.find((p) => p.id === stationPtId) ?? null;
  const bsPt = points.find((p) => p.id === bsPtId) ?? null;
  const prevStationPt =
    previousStationName && previousStationName !== stPt?.name
      ? points.find((p) => p.name === previousStationName) ?? null
      : null;

  const openMapPicker = (target: 'station' | 'backsight') => {
    setMapPickTarget(target);
    setActivePage('map_picker');
  };

  const handleSelectPointFromMap = (pt: SurveyPoint) => {
    if (method === 'known_backsight') {
      if (mapPickTarget === 'station') {
        setStationPtId(pt.id);
        if (bsPtId === pt.id) {
          const alt = points.find((p) => p.id !== pt.id);
          if (alt) setBsPtId(alt.id);
        }
        setMapPickTarget('backsight');
        setBsNotice(`図面から器械点「${pt.name}」を選択しました（続けて後視点を選択できます）`);
      } else {
        if (pt.id === stationPtId) {
          setBsNotice('器械点と同じ点は後視点に選択できません');
          return;
        }
        setBsPtId(pt.id);
        setBsNotice(`図面から後視点「${pt.name}」を選択しました`);
      }
    } else if (method === 'resection') {
      setResectionTargetId(pt.id);
      setBsNotice(`図面から後方交会 既知点「${pt.name}」を選択しました`);
    } else if (method === 'manual') {
      setManualName(pt.name);
      setManualX(pt.x.toFixed(3));
      setManualY(pt.y.toFixed(3));
      setManualZ(pt.z.toFixed(3));
      setBsNotice(`図面から点「${pt.name}」の座標を読み込みました`);
    }
  };

  const bsCalc = useMemo(() => {
    if (!stPt || !bsPt || stPt.id === bsPt.id) return null;
    return calcAzimuthAndDist(stPt.x, stPt.y, stPt.z, bsPt.x, bsPt.y, bsPt.z);
  }, [stPt, bsPt]);

  const resectionSolution = useMemo(() => {
    const effHi = hiUnset ? 0 : Number.isFinite(parseFloat(hiInput)) ? parseFloat(hiInput) : 1.5;
    return solveResection(
      resectionObs,
      effHi,
      scaleFactor,
      prismConstMm,
      curvatureRefraction
    );
  }, [resectionObs, hiInput, hiUnset, scaleFactor, prismConstMm, curvatureRefraction]);

  const handleAimSimAtBacksight = () => {
    if (!stPt || !bsPt || !bsCalc) return;
    if (onMoveSimPrism) {
      onMoveSimPrism(bsPt.x, bsPt.y, bsPt.z);
    }
    if (onTurnToAngles) {
      const hi = hiUnset ? 0 : Number.isFinite(parseFloat(hiInput)) ? parseFloat(hiInput) : 1.5;
      const bsHt = bsHtUnset ? 0 : parseFloat(bsHtInput) || 0;
      const rawVd = bsPt.z + bsHt - (stPt.z + hi);
      const groundHd = bsCalc.hd / (scaleFactor > 0 ? scaleFactor : 1);
      const va = normalizeRad(Math.atan2(groundHd, rawVd));
      const ha = normalizeRad(bsCalc.azimuthRad - station.backsightZeroOffsetRad);
      onTurnToAngles(ha, va);
    }
    setBsNotice(`DEMO: 後視点「${bsPt.name}」へプリズム配置・自動視準しました`);
  };

  const handleObserveBacksight = async () => {
    if (!stPt || !bsPt || !bsCalc) return;
    const meas = await onMeasureSingle();
    if (meas.lastMeasureError) {
      setBsNotice(
        meas.lastMeasureError.includes('中止')
          ? meas.lastMeasureError
          : `測距エラー: ${meas.lastMeasureError}`
      );
      return;
    }
    const rawHi = parseFloat(hiInput);
    const inputHi = hiUnset ? 0 : Number.isFinite(rawHi) ? rawHi : 1.5;
    const bsHt = bsHtUnset ? 0 : parseFloat(bsHtInput) || 0;

    const f1Ha = meas.face === 1 ? meas.haRad : normalizeRad(meas.haRad - Math.PI);
    const f1Va = meas.face === 1 ? meas.vaRad : normalizeRad(Math.PI * 2 - meas.vaRad);

    const zeroOffsetRad = zeroSetBacksight
      ? bsCalc.azimuthRad
      : normalizeRad(bsCalc.azimuthRad - f1Ha);
    const displayHaRad = zeroSetBacksight ? 0 : f1Ha;
    const polarObs = calcPointFromPolar({
      stationX: stPt.x,
      stationY: stPt.y,
      stationZ: stPt.z,
      hi: 0,
      ht: 0,
      haRad: f1Ha,
      vaRad: f1Va,
      sd: meas.sd,
      zeroOffsetRad: bsCalc.azimuthRad - f1Ha,
      scaleFactor,
      prismConstMm,
      ppm: meas.ppm,
      face: 1,
      curvatureRefraction,
    });
    const measHd = polarObs.hd;
    const measVd = polarObs.vd;

    // 基準標高: 'auto_calc' computes effective HI from backsight elevation so heights tie directly to BM
    const effHi =
      knownElevMode === 'auto_calc'
        ? Number((bsPt.z + bsHt - measVd - stPt.z).toFixed(4))
        : inputHi;
    const calcBsZ = stPt.z + effHi + measVd - bsHt;

    const dHd = measHd - bsCalc.hd;
    const dZ = calcBsZ - bsPt.z;
    const dAzSec = Math.round(
      radToArcSec(
        signedAngleDiffRad(bsCalc.azimuthRad, normalizeRad(displayHaRad + zeroOffsetRad))
      )
    );

    const newSetup: StationSetup = {
      isOriented: true,
      method: 'known_backsight',
      stationName: stPt.name,
      stationX: stPt.x,
      stationY: stPt.y,
      stationZ: stPt.z,
      hi: effHi,
      hiUnset: knownElevMode === 'use_hi' && hiUnset ? true : undefined,
      backsightName: bsPt.name,
      backsightX: bsPt.x,
      backsightY: bsPt.y,
      backsightZ: bsPt.z,
      backsightAzimuthRad: bsCalc.azimuthRad,
      backsightZeroOffsetRad: zeroOffsetRad,
      residuals: {
        dX: dHd * Math.cos(bsCalc.azimuthRad),
        dY: dHd * Math.sin(bsCalc.azimuthRad),
        dZ,
        dHzSec: dAzSec,
      },
      backsightObs: {
        haRad: displayHaRad,
        vaRad: f1Va,
        sd: meas.sd,
        ht: bsHt,
        htUnset: bsHtUnset ? true : undefined,
      },
    };

    const dHdMm = Math.round(dHd * 1000 * 10) / 10;
    const dZMm = Math.round(dZ * 1000 * 10) / 10;
    setPendingResult({
      setup: newSetup,
      measHaRad: displayHaRad,
      rawMeasHaRad: f1Ha,
      calcAzimuthRad: bsCalc.azimuthRad,
      zeroSet: zeroSetBacksight,
      measVaRad: f1Va,
      measSd: meas.sd,
      dHdMm,
      dZMm,
      dAzSec,
      withinTol: Math.abs(dHdMm) <= backsightToleranceMm,
      elevMode: knownElevMode,
    });
  };

  const handleConfirmPendingResult = () => {
    if (!pendingResult) return;
    recordHiHtHistory(
      pendingResult.elevMode === 'use_hi' && !pendingResult.setup.hiUnset
        ? pendingResult.setup.hi
        : undefined,
      bsHtUnset ? undefined : parseFloat(bsHtInput) || 0
    );
    if (pendingResult.elevMode === 'auto_calc') {
      setHiUnset(false);
      setHiInput(pendingResult.setup.hi.toFixed(3));
    }
    if (pendingResult.zeroSet) {
      onApplyHorizontalZero?.(pendingResult.rawMeasHaRad);
    }
    onApplyStation(pendingResult.setup);
    setBsNotice(
      `器械設置完了 (${pendingResult.setup.stationName}→${pendingResult.setup.backsightName} · ${
        pendingResult.zeroSet ? '後視0セット' : '水平角維持'
      }): 水平較差 ${pendingResult.dHdMm.toFixed(1)}mm`
    );
    setPendingResult(null);
  };

  const handleClearStationSetup = () => {
    onApplyStation({
      ...station,
      isOriented: false,
      residuals: undefined,
    });
    setBsNotice('器械設置を解除しました');
  };

  const handleRestorePreviousSetup = () => {
    if (!lastKnownSetup) return;
    onApplyStation({...lastKnownSetup, isOriented: true});
    setBsNotice(`前回の器械設置 (${lastKnownSetup.stationName}) を復元しました`);
  };

  const handleApplyManualStation = () => {
    const x = parseFloat(manualX);
    const y = parseFloat(manualY);
    const z = parseFloat(manualZ) || 0;
    const hi = hiUnset ? 0 : Number.isFinite(parseFloat(hiInput)) ? parseFloat(hiInput) : 1.5;
    if (!hiUnset) recordHiHtHistory(hi);
    const f1Ha =
      telemetry.face === 1 ? telemetry.haRad : normalizeRad(telemetry.haRad - Math.PI);
    const azRad = degToRad(parseFloat(manualAzDeg) || 0);
    const zeroOffsetRad = zeroSetBacksight ? azRad : normalizeRad(azRad - f1Ha);
    if (zeroSetBacksight) {
      onApplyHorizontalZero?.(f1Ha);
    }

    onApplyStation({
      isOriented: true,
      method: 'known_backsight',
      stationName: manualName.trim() || 'ST-1',
      stationX: x,
      stationY: y,
      stationZ: z,
      hi,
      hiUnset: hiUnset ? true : undefined,
      backsightName: `任意角(${parseFloat(manualAzDeg) || 0}°${zeroSetBacksight ? ' · 0セット' : ''})`,
      backsightAzimuthRad: azRad,
      backsightZeroOffsetRad: zeroOffsetRad,
    });
    setBsNotice(
      `任意器械点 [${manualName.trim() || 'ST-1'}] を設定しました${zeroSetBacksight ? '（水平角0セット）' : ''}`
    );
  };

  const handleAddResectionPoint = async () => {
    const pt = points.find((p) => p.id === resectionTargetId);
    if (!pt) return;
    const meas = await onMeasureSingle();
    if (meas.lastMeasureError) {
      setBsNotice(
        meas.lastMeasureError.includes('中止')
          ? meas.lastMeasureError
          : `測距エラー: ${meas.lastMeasureError}`
      );
      return;
    }
    const f1Ha = meas.face === 1 ? meas.haRad : normalizeRad(meas.haRad - Math.PI);
    const f1Va = meas.face === 1 ? meas.vaRad : normalizeRad(Math.PI * 2 - meas.vaRad);
    const htVal = resectionHtUnset ? 0 : parseFloat(resectionHt) || 0;
    if (!resectionHtUnset) recordHiHtHistory(undefined, htVal);

    const newObs: ResectionInput = {
      id: `res_${Date.now()}`,
      pointId: pt.id,
      pointName: pt.name,
      x: pt.x,
      y: pt.y,
      z: pt.z,
      haRad: f1Ha,
      vaRad: f1Va,
      sd: meas.sd,
      ht: htVal,
      htUnset: resectionHtUnset ? true : undefined,
      prismConstMm,
      ppm: meas.ppm,
    };
    setResectionObs((prev) => [...prev.filter((o) => o.pointId !== pt.id), newObs]);
  };

  const handleApplyResection = () => {
    if (!resectionSolution) return;
    const rawHi = parseFloat(hiInput);
    const effHi =
      resectionElevMode === 'auto_calc' || hiUnset
        ? 0
        : Number.isFinite(rawHi)
        ? rawHi
        : 1.5;
    const effectiveSol =
      solveResection(
        resectionObs,
        effHi,
        scaleFactor,
        prismConstMm,
        curvatureRefraction
      ) ?? resectionSolution;
    if (resectionElevMode === 'use_hi' && !hiUnset) {
      recordHiHtHistory(effHi);
    }
    const firstObs = resectionObs[0];
    onApplyStation({
      isOriented: true,
      method: 'resection',
      stationName: `FS-${new Date().getHours()}${String(new Date().getMinutes()).padStart(2, '0')}`,
      stationX: effectiveSol.stationX,
      stationY: effectiveSol.stationY,
      stationZ: effectiveSol.stationZ,
      hi: effHi,
      hiUnset: resectionElevMode === 'auto_calc' || hiUnset ? true : undefined,
      backsightName: firstObs?.pointName,
      backsightX: firstObs?.x,
      backsightY: firstObs?.y,
      backsightZ: firstObs?.z,
      backsightAzimuthRad: 0,
      backsightZeroOffsetRad: effectiveSol.zeroOffsetRad,
      residuals: {
        dX: effectiveSol.rmsXY,
        dY: effectiveSol.rmsXY,
        dZ: effectiveSol.rmsZ,
        dHzSec: 0,
      },
      resectionObs,
    });
    setResectionConfirmStep(0);
    setBsNotice('後方交会法による器械点設置を適用しました');
  };

  return (
    <div className="h-full flex flex-col bg-[#F8FAFC] text-slate-900">
      {/* Page Switcher: 設置入力 ⇔ 図面で選択 */}
      <div className="bg-white border-b border-slate-200 px-2 py-1 grid grid-cols-2 gap-1.5 shrink-0">
        <button
          type="button"
          onClick={() => setActivePage('form')}
          className={`min-h-[30px] rounded-lg text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
            activePage === 'form'
              ? 'bg-[#FACC15] border border-[#CA8A04] text-slate-950'
              : 'bg-slate-100 border border-slate-300 text-slate-700 hover:bg-slate-200'
          }`}
        >
          <ListChecks className="w-3.5 h-3.5" />
          <span>器械設置設定</span>
        </button>
        <button
          type="button"
          onClick={() => setActivePage('map_picker')}
          className={`min-h-[30px] rounded-lg text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
            activePage === 'map_picker'
              ? 'bg-[#FACC15] border border-[#CA8A04] text-slate-950'
              : 'bg-slate-100 border border-slate-300 text-slate-700 hover:bg-slate-200'
          }`}
        >
          <MapIcon className="w-3.5 h-3.5" />
          <span>図面から選択</span>
        </button>
      </div>

      {activePage === 'map_picker' ? (
        <div className="flex-1 min-h-0 flex flex-col bg-white text-slate-900">
          <div className="bg-slate-50 border-b border-slate-200 px-2 py-1 flex items-center justify-between gap-1.5 shrink-0">
            {method === 'known_backsight' ? (
              <div className="flex items-center gap-1 min-w-0">
                <button
                  type="button"
                  onClick={() => setMapPickTarget('station')}
                  className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-extrabold whitespace-nowrap truncate ${
                    mapPickTarget === 'station'
                      ? 'bg-[#FACC15] border border-[#CA8A04] text-slate-950'
                      : 'bg-white border border-slate-300 text-slate-700'
                  }`}
                >
                  ① 器械 ({stPt?.name ?? '未'})
                </button>
                <button
                  type="button"
                  onClick={() => setMapPickTarget('backsight')}
                  className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-extrabold whitespace-nowrap truncate ${
                    mapPickTarget === 'backsight'
                      ? 'bg-emerald-600 border border-emerald-700 text-white'
                      : 'bg-white border border-slate-300 text-slate-700'
                  }`}
                >
                  ② 後視 ({bsPt?.name ?? '未'})
                </button>
              </div>
            ) : (
              <div className="text-[11px] font-bold text-[#92400E] truncate">
                {method === 'resection'
                  ? `後方交会 選択: ${points.find((p) => p.id === resectionTargetId)?.name ?? '未選択'}`
                  : `読込先座標: ${manualName}`}
              </div>
            )}

            <button
              type="button"
              onClick={() => setActivePage('form')}
              className="min-h-[32px] px-2.5 rounded-lg bg-white border border-slate-300 text-slate-800 text-[11px] font-bold flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>戻る</span>
            </button>
          </div>

          <div className="flex-1 min-h-0 p-0">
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
              onPromoteGisFeature={
                onPromoteGisFeature
                  ? (ptData, action) => {
                      const saved = onPromoteGisFeature(ptData, 'register');
                      if (action === 'station') {
                        setStationPtId(saved.id);
                        setBsNotice(`GIS点「${saved.name}」を既知点登録し器械点に選択しました`);
                      } else if (action === 'backsight') {
                        setBsPtId(saved.id);
                        setBsNotice(`GIS点「${saved.name}」を既知点登録し後視点に選択しました`);
                      } else {
                        handleSelectPointFromMap(saved);
                      }
                    }
                  : undefined
              }
              compactToolbar={true}
              hidePointPopup={true}
              highlightStationId={method === 'resection' ? resectionTargetId : stationPtId}
              highlightBacksightId={method === 'known_backsight' ? bsPtId : null}
              highlightResectionIds={
                method === 'resection' ? resectionObs.map((o) => o.pointId) : undefined
              }
              onSelectPoint={handleSelectPointFromMap}
              onTurnToPoint={onTurnToPoint}
              onMoveSimPrism={() => {}}
              onAddLine={() => {}}
              className="h-full border-x-0 rounded-none"
            />
          </div>

          <div className="relative px-2 py-1.5 bg-white border-t border-slate-200 shrink-0">
            {bsNotice && (
              <div className="absolute -top-8 left-2 right-2 z-20 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-300 text-[11px] font-bold text-emerald-700 truncate text-center shadow-md pointer-events-none">
                {bsNotice}
              </div>
            )}
            <button
              type="button"
              onClick={() => setActivePage('form')}
              className="w-full min-h-[42px] rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 text-xs sm:text-sm font-extrabold flex items-center justify-center gap-1.5"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>
                {method === 'known_backsight'
                  ? `選択確定 (器械:${stPt?.name ?? '-'} / 後視:${bsPt?.name ?? '-'})`
                  : '入力画面へ戻る'}
              </span>
            </button>
          </div>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
          {/* Quick Station Method Bar */}
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() => setMethod('known_backsight')}
              className={`min-h-[42px] py-1 px-1.5 rounded-xl text-xs font-extrabold border-2 flex items-center justify-center gap-1.5 transition-colors ${
                method === 'known_backsight'
                  ? 'bg-[#FEF9C3] border-[#CA8A04] text-slate-950 shadow-sm'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-[#FEFCE8] hover:border-[#EAB308]'
              }`}
            >
              <IconStationSetupIllust className="w-5 h-5 shrink-0" />
              <span className="whitespace-nowrap">既知点</span>
            </button>
            <button
              type="button"
              onClick={() => setMethod('resection')}
              className={`min-h-[42px] py-1 px-1.5 rounded-xl text-xs font-extrabold border-2 flex items-center justify-center gap-1.5 transition-colors ${
                method === 'resection'
                  ? 'bg-[#FEF9C3] border-[#CA8A04] text-slate-950 shadow-sm'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-[#FEFCE8] hover:border-[#EAB308]'
              }`}
            >
              <IconResectionIllust className="w-5 h-5 shrink-0" />
              <span className="whitespace-nowrap">後方交会</span>
            </button>
            <button
              type="button"
              onClick={() => setMethod('manual')}
              className={`min-h-[42px] py-1 px-1.5 rounded-xl text-xs font-extrabold border-2 flex items-center justify-center gap-1.5 transition-colors ${
                method === 'manual'
                  ? 'bg-[#FEF9C3] border-[#CA8A04] text-slate-950 shadow-sm'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-[#FEFCE8] hover:border-[#EAB308]'
              }`}
            >
              <IconManualSetupIllust className="w-5 h-5 shrink-0" />
              <span className="whitespace-nowrap">任意座標</span>
            </button>
          </div>

          {/* 前回の器械設置 & 器械設置の解除 */}
          <div className="grid grid-cols-2 gap-1.5 text-[11px]">
            <button
              type="button"
              disabled={!lastKnownSetup}
              onClick={handleRestorePreviousSetup}
              className="min-h-[34px] px-2 rounded-lg bg-white hover:bg-slate-50 disabled:opacity-40 border border-slate-300 text-slate-800 font-bold flex items-center justify-center gap-1 shadow-2xs whitespace-nowrap"
            >
              <History className="w-3.5 h-3.5 text-[#B45309] shrink-0" />
              <span>前回の器械設置</span>
            </button>
            <button
              type="button"
              disabled={!station.isOriented}
              onClick={handleClearStationSetup}
              className="min-h-[34px] px-2 rounded-lg bg-white hover:bg-red-50 disabled:opacity-40 border border-slate-300 text-slate-700 font-bold flex items-center justify-center gap-1 shadow-2xs whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5 text-red-600 shrink-0" />
              <span>器械設置の解除</span>
            </button>
          </div>

          {hasObservations && onOpenRetroactiveEdit && (
            <button
              type="button"
              onClick={onOpenRetroactiveEdit}
              className="w-full min-h-[36px] px-2.5 py-1 rounded-xl bg-amber-50 hover:bg-[#FEF9C3] border border-[#CA8A04] text-[#92400E] text-[11px] font-extrabold flex items-center justify-center gap-1.5 shadow-2xs"
            >
              <Compass className="w-3.5 h-3.5 shrink-0" />
              <span>観測済みの器械点・後視点を修正（座標を自動再計算）</span>
            </button>
          )}

          {method === 'known_backsight' ? (
            <div className="space-y-1.5">
              {/* Side-by-Side 器械点 & 後視点 Cards with [図面] [座標] buttons */}
              <div className="grid grid-cols-2 gap-1.5">
                <div className="rounded-xl bg-white border border-slate-200 p-2 space-y-1.5 shadow-2xs">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11px] font-bold text-slate-600 shrink-0">器械点</span>
                    <span className="font-mono text-xs font-extrabold text-slate-950 truncate">
                      {stPt?.name ?? '未選択'}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    <button
                      type="button"
                      onClick={() => openMapPicker('station')}
                      className="min-h-[30px] rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 text-[11px] font-bold text-slate-800"
                    >
                      図面
                    </button>
                    <button
                      type="button"
                      onClick={() => setCoordPickerTarget('station')}
                      className="min-h-[30px] rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 text-[11px] font-bold text-slate-800"
                    >
                      座標
                    </button>
                  </div>
                </div>

                <div className="rounded-xl bg-white border border-slate-200 p-2 space-y-1.5 shadow-2xs">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11px] font-bold text-slate-600 shrink-0">後視点</span>
                    <span className="font-mono text-xs font-extrabold text-slate-950 truncate">
                      {bsPt?.name ?? '未選択'}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    <button
                      type="button"
                      onClick={() => openMapPicker('backsight')}
                      className="min-h-[30px] rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 text-[11px] font-bold text-slate-800"
                    >
                      図面
                    </button>
                    <button
                      type="button"
                      onClick={() => setCoordPickerTarget('backsight')}
                      className="min-h-[30px] rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 text-[11px] font-bold text-slate-800"
                    >
                      座標
                    </button>
                  </div>
                </div>
              </div>

              {prevStationPt && prevStationPt.id !== stationPtId && (
                <button
                  type="button"
                  onClick={() => {
                    setBsPtId(prevStationPt.id);
                    setBsNotice(`直前の器械点「${prevStationPt.name}」を後視点に設定しました`);
                  }}
                  className="w-full min-h-[30px] rounded-lg bg-amber-50 border border-amber-300 text-[#92400E] text-[11px] font-bold"
                >
                  前の器械点 ({prevStationPt.name}) を後視点にセット
                </button>
              )}

              {/* 基準標高 + 器械高 / 目標高 (設定なし対応) */}
              <div className="rounded-xl bg-white border border-slate-200 p-2 space-y-1.5 text-xs shadow-2xs">
                <div className="flex items-center justify-between gap-2 pb-1 border-b border-slate-200">
                  <span className="font-bold text-slate-700 text-[11px]">基準標高</span>
                  <div className="grid grid-cols-2 gap-1 bg-slate-100 p-0.5 rounded-lg border border-slate-200">
                    <button
                      type="button"
                      onClick={() => setKnownElevMode('use_hi')}
                      className={`px-2 py-0.5 rounded-md text-[10.5px] font-bold transition-colors ${
                        knownElevMode === 'use_hi'
                          ? 'bg-[#FACC15] text-slate-950 font-extrabold'
                          : 'text-slate-600'
                      }`}
                    >
                      器械高入力
                    </button>
                    <button
                      type="button"
                      onClick={() => setKnownElevMode('auto_calc')}
                      className={`px-2 py-0.5 rounded-md text-[10.5px] font-bold transition-colors ${
                        knownElevMode === 'auto_calc'
                          ? 'bg-[#FACC15] text-slate-950 font-extrabold'
                          : 'text-slate-600'
                      }`}
                    >
                      自動計算
                    </button>
                  </div>
                </div>

                {knownElevMode === 'use_hi' ? (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-1.5">
                      <label className="font-bold text-slate-700 w-16 shrink-0 text-[11px]">
                        器械高 HI
                      </label>
                      <div className="flex items-center gap-1 flex-1 min-w-0">
                        {hiUnset ? (
                          <button
                            type="button"
                            onClick={() => setHiUnset(false)}
                            className="w-full h-8 px-2 rounded-lg bg-slate-100 border border-slate-300 text-[11px] font-extrabold text-slate-700 text-center truncate"
                          >
                            設定なし (タップで入力)
                          </button>
                        ) : (
                          <>
                            <input
                              type="number"
                              step="0.001"
                              value={hiInput}
                              onChange={(e) => setHiInput(e.target.value)}
                              className="w-full h-8 px-2 rounded-lg bg-slate-50 border border-slate-300 text-slate-900 font-mono text-xs font-extrabold text-right min-w-0"
                            />
                            <span className="text-slate-500 font-mono text-[11px] shrink-0">m</span>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => setHiUnset((u) => !u)}
                          className={`h-8 px-2 rounded-lg border text-[10.5px] font-extrabold whitespace-nowrap shrink-0 ${
                            hiUnset
                              ? 'bg-slate-800 border-slate-900 text-white'
                              : 'bg-slate-100 border-slate-300 text-slate-700 hover:bg-amber-50'
                          }`}
                        >
                          設定なし
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setOpenHistoryFor((v) => (v === 'hi' ? null : 'hi'))
                          }
                          title="器械高履歴"
                          aria-label="器械高履歴"
                          className={`h-8 w-8 rounded-lg border flex items-center justify-center shrink-0 ${
                            openHistoryFor === 'hi'
                              ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                              : 'bg-slate-100 border-slate-300 text-slate-600 hover:bg-slate-200'
                          }`}
                        >
                          <History className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    {openHistoryFor === 'hi' && (
                      <div className="rounded-lg border border-slate-200 bg-slate-50 divide-y divide-slate-200 max-h-28 overflow-y-auto">
                        <button
                          type="button"
                          onClick={() => {
                            setHiUnset(true);
                            setOpenHistoryFor(null);
                          }}
                          className="w-full px-2.5 py-1.5 text-left text-[11px] font-extrabold text-slate-700 hover:bg-amber-50"
                        >
                          設定なし (0.000m扱い)
                        </button>
                        {hiHistory.map((val) => (
                          <div
                            key={val}
                            className="flex items-center justify-between px-2.5 py-1 hover:bg-amber-50"
                          >
                            <button
                              type="button"
                              onClick={() => {
                                setHiUnset(false);
                                setHiInput(val.toFixed(3));
                                setOpenHistoryFor(null);
                              }}
                              className="flex-1 text-left font-mono font-bold text-slate-800"
                            >
                              {val.toFixed(3)} m
                            </button>
                            <button
                              type="button"
                              onClick={() => deleteHistoryItem('hi', val)}
                              aria-label="履歴削除"
                              className="w-6 h-6 flex items-center justify-center text-slate-400 hover:text-red-600"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="rounded-lg bg-amber-50 border border-amber-200 px-2.5 py-1.5 text-[10.5px] text-[#92400E] font-bold">
                    後視点標高 ({bsPt ? `${bsPt.z.toFixed(3)}m` : '-'}) と観測高低角から器械高を自動算出します
                  </div>
                )}

                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-1.5">
                    <label className="font-bold text-slate-700 w-16 shrink-0 text-[11px]">
                      目標高 HT
                    </label>
                    <div className="flex items-center gap-1 flex-1 min-w-0">
                      {bsHtUnset ? (
                        <button
                          type="button"
                          onClick={() => setBsHtUnset(false)}
                          className="w-full h-8 px-2 rounded-lg bg-slate-100 border border-slate-300 text-[11px] font-extrabold text-slate-700 text-center truncate"
                        >
                          設定なし (タップで入力)
                        </button>
                      ) : (
                        <>
                          <input
                            type="number"
                            step="0.001"
                            value={bsHtInput}
                            onChange={(e) => setBsHtInput(e.target.value)}
                            className="w-full h-8 px-2 rounded-lg bg-slate-50 border border-slate-300 text-slate-900 font-mono text-xs font-extrabold text-right min-w-0"
                          />
                          <span className="text-slate-500 font-mono text-[11px] shrink-0">m</span>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => setBsHtUnset((u) => !u)}
                        className={`h-8 px-2 rounded-lg border text-[10.5px] font-extrabold whitespace-nowrap shrink-0 ${
                          bsHtUnset
                            ? 'bg-slate-800 border-slate-900 text-white'
                            : 'bg-slate-100 border-slate-300 text-slate-700 hover:bg-amber-50'
                        }`}
                      >
                        設定なし
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setOpenHistoryFor((v) => (v === 'ht' ? null : 'ht'))
                        }
                        title="目標高履歴"
                        aria-label="目標高履歴"
                        className={`h-8 w-8 rounded-lg border flex items-center justify-center shrink-0 ${
                          openHistoryFor === 'ht'
                            ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                            : 'bg-slate-100 border-slate-300 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        <History className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  {openHistoryFor === 'ht' && (
                    <div className="rounded-lg border border-slate-200 bg-slate-50 divide-y divide-slate-200 max-h-28 overflow-y-auto">
                      <button
                        type="button"
                        onClick={() => {
                          setBsHtUnset(true);
                          setOpenHistoryFor(null);
                        }}
                        className="w-full px-2.5 py-1.5 text-left text-[11px] font-extrabold text-slate-700 hover:bg-amber-50"
                      >
                        設定なし (0.000m扱い)
                      </button>
                      {htHistory.map((val) => (
                        <div
                          key={val}
                          className="flex items-center justify-between px-2.5 py-1 hover:bg-amber-50"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setBsHtUnset(false);
                              setBsHtInput(val.toFixed(3));
                              setOpenHistoryFor(null);
                            }}
                            className="flex-1 text-left font-mono font-bold text-slate-800"
                          >
                            {val.toFixed(3)} m
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteHistoryItem('ht', val)}
                            aria-label="履歴削除"
                            className="w-6 h-6 flex items-center justify-center text-slate-400 hover:text-red-600"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {bsCalc && (
                  <div className="pt-1 border-t border-slate-200 flex items-center justify-between gap-2 font-mono text-[10.5px] text-slate-600 tabular-nums">
                    <span>
                      方位角 <strong className="text-slate-900">{formatDMS(bsCalc.azimuthRad)}</strong>
                    </span>
                    <span>
                      水平距離{' '}
                      <strong className="text-[#B45309]">
                        {bsCalc.hd.toFixed(3)} m
                      </strong>
                    </span>
                  </div>
                )}
              </div>

              <label className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-white border border-slate-200 shadow-2xs cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={zeroSetBacksight}
                  onChange={(e) => setZeroSetBacksight(e.target.checked)}
                  className="w-4 h-4 accent-[#CA8A04] rounded shrink-0"
                />
                <span className="flex-1 text-[11px] font-extrabold text-slate-900 truncate">
                  後視点で水平角 0°00′00″ に0セット
                </span>
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                    zeroSetBacksight
                      ? 'bg-[#FEF08A] text-[#92400E]'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {zeroSetBacksight ? '0セット有効' : '0セットなし'}
                </span>
              </label>

              <div className="flex items-center gap-1.5">
                {isSimulator && bsPt && (
                  <button
                    type="button"
                    onClick={handleAimSimAtBacksight}
                    title={`DEMO: 後視点 (${bsPt.name}) へプリズム配置・自動視準`}
                    className="min-h-[44px] px-2.5 rounded-xl border border-amber-300 bg-amber-50 text-amber-900 text-[11px] font-extrabold flex items-center justify-center gap-1 shrink-0 whitespace-nowrap"
                  >
                    <Navigation className="w-3.5 h-3.5" />
                    <span>DEMO視準</span>
                  </button>
                )}
                {telemetry.isMeasuring ? (
                  <button
                    type="button"
                    onClick={() => onCancelMeasure?.()}
                    className="flex-1 min-h-[44px] rounded-xl bg-red-600 hover:bg-red-700 border border-red-800 text-white text-base font-extrabold flex items-center justify-center gap-2 shadow-sm"
                  >
                    <X className="w-5 h-5" />
                    <span>観測中止</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleObserveBacksight}
                    disabled={!bsCalc}
                    className="flex-1 min-h-[44px] rounded-xl bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] disabled:opacity-50 text-slate-950 text-base font-extrabold flex items-center justify-center gap-2 shadow-sm"
                  >
                    <Compass className="w-5 h-5" />
                    <span>観 測</span>
                  </button>
                )}
              </div>
            </div>
          ) : method === 'resection' ? (
            <div className="rounded-xl bg-white border border-slate-200 p-2.5 space-y-2 text-xs shadow-2xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-[#92400E]">後方交会法 (2点以上観測)</span>
                <button
                  type="button"
                  onClick={() => openMapPicker('station')}
                  className="min-h-[30px] px-2.5 rounded-lg bg-slate-100 border border-slate-300 text-slate-800 font-bold flex items-center gap-1"
                >
                  <MapIcon className="w-3.5 h-3.5" />
                  <span>図面選択</span>
                </button>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[10.5px] text-slate-500 font-bold">器械高 HI</label>
                    <button
                      type="button"
                      onClick={() => setHiUnset((u) => !u)}
                      className={`px-1 rounded text-[9.5px] font-extrabold border ${
                        hiUnset
                          ? 'bg-slate-800 border-slate-900 text-white'
                          : 'bg-slate-100 border-slate-300 text-slate-600'
                      }`}
                    >
                      無
                    </button>
                  </div>
                  {hiUnset ? (
                    <button
                      type="button"
                      onClick={() => setHiUnset(false)}
                      className="w-full h-9 px-1 rounded-lg bg-slate-100 border border-slate-300 text-[10.5px] font-extrabold text-slate-700"
                    >
                      設定なし
                    </button>
                  ) : (
                    <input
                      type="number"
                      step="0.001"
                      value={hiInput}
                      onChange={(e) => setHiInput(e.target.value)}
                      className="w-full h-9 px-2 rounded-lg bg-slate-50 border border-slate-300 text-slate-900 font-mono font-bold text-right"
                    />
                  )}
                </div>
                <div>
                  <label className="block text-[10.5px] text-slate-500 font-bold mb-1">既知点</label>
                  <button
                    type="button"
                    onClick={() => setCoordPickerTarget('resection')}
                    className="w-full h-9 px-2 rounded-lg bg-slate-50 border border-slate-300 text-slate-900 font-mono font-bold truncate text-center"
                  >
                    {points.find((p) => p.id === resectionTargetId)?.name ?? '選択'}
                  </button>
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[10.5px] text-slate-500 font-bold">目標高 HT</label>
                    <button
                      type="button"
                      onClick={() => setResectionHtUnset((u) => !u)}
                      className={`px-1 rounded text-[9.5px] font-extrabold border ${
                        resectionHtUnset
                          ? 'bg-slate-800 border-slate-900 text-white'
                          : 'bg-slate-100 border-slate-300 text-slate-600'
                      }`}
                    >
                      無
                    </button>
                  </div>
                  {resectionHtUnset ? (
                    <button
                      type="button"
                      onClick={() => setResectionHtUnset(false)}
                      className="w-full h-9 px-1 rounded-lg bg-slate-100 border border-slate-300 text-[10.5px] font-extrabold text-slate-700"
                    >
                      設定なし
                    </button>
                  ) : (
                    <input
                      type="number"
                      step="0.001"
                      value={resectionHt}
                      onChange={(e) => setResectionHt(e.target.value)}
                      className="w-full h-9 px-2 rounded-lg bg-slate-50 border border-slate-300 text-slate-900 font-mono font-bold text-right"
                    />
                  )}
                </div>
              </div>

              {telemetry.isMeasuring ? (
                <button
                  type="button"
                  onClick={() => onCancelMeasure?.()}
                  className="w-full min-h-[40px] rounded-xl bg-red-600 hover:bg-red-700 border border-red-800 text-white font-extrabold flex items-center justify-center gap-1.5 shadow-sm"
                >
                  <X className="w-4 h-4" />
                  <span>観測中止</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleAddResectionPoint}
                  className="w-full min-h-[40px] rounded-xl bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold flex items-center justify-center gap-1.5"
                >
                  <Plus className="w-4 h-4" />
                  <span>選択既知点を観測追加</span>
                </button>
              )}

              {resectionObs.length > 0 && (
                <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg overflow-hidden max-h-28 overflow-y-auto">
                  {resectionObs.map((obs) => (
                    <div
                      key={obs.id}
                      className="px-2.5 py-1.5 flex items-center justify-between bg-slate-50"
                    >
                      <div>
                        <span className="font-mono font-bold text-slate-900 mr-2">
                          {obs.pointName}
                        </span>
                        <span className="font-mono text-slate-500">
                          HA {formatDMS(obs.haRad)} · SD {obs.sd.toFixed(3)}m
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setResectionObs((prev) => prev.filter((o) => o.id !== obs.id))
                        }
                        className="min-h-[28px] min-w-[28px] flex items-center justify-center text-slate-400 hover:text-red-600"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {resectionSolution ? (
                <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-300 space-y-1.5">
                  <div className="font-bold text-emerald-700">
                    交会計算結果 ({resectionObs.length}点)
                  </div>
                  <div className="font-mono text-slate-900">
                    X {resectionSolution.stationX.toFixed(4)} · Y{' '}
                    {resectionSolution.stationY.toFixed(4)} · Z{' '}
                    {resectionSolution.stationZ.toFixed(4)}
                  </div>
                  <div className="font-mono text-slate-600 flex justify-between">
                    <span>平面RMS {(resectionSolution.rmsXY * 1000).toFixed(1)} mm</span>
                    <span
                      className={
                        resectionSolution.rmsXY * 1000 > backsightToleranceMm
                          ? 'text-red-600 font-bold'
                          : 'text-emerald-700 font-bold'
                      }
                    >
                      {resectionSolution.rmsXY * 1000 > backsightToleranceMm ? '超過' : 'OK'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setResectionConfirmStep(1)}
                    className="w-full min-h-[40px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold flex items-center justify-center gap-1.5"
                  >
                    <Crosshair className="w-4 h-4" />
                    <span>次へ (誤差確認・基準標高設定)</span>
                  </button>
                </div>
              ) : (
                <div className="text-slate-500 text-center py-0.5">
                  2点以上の既知点を観測すると計算されます。
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-xl bg-white border border-slate-200 p-2.5 space-y-2 text-xs shadow-2xs">
              <div className="flex items-center justify-between">
                <span className="font-bold text-[#92400E]">任意座標・仮座標設置</span>
                <button
                  type="button"
                  onClick={() => openMapPicker('station')}
                  className="min-h-[30px] px-2.5 rounded-lg bg-slate-100 border border-slate-300 text-slate-800 font-bold"
                >
                  図面読込
                </button>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  type="text"
                  value={manualName}
                  onChange={(e) => setManualName(e.target.value)}
                  placeholder="器械点名"
                  className="h-9 px-2.5 rounded-lg bg-slate-50 border border-slate-300 text-slate-900 font-mono font-bold"
                />
                <div className="flex items-center gap-1">
                  {hiUnset ? (
                    <button
                      type="button"
                      onClick={() => setHiUnset(false)}
                      className="flex-1 h-9 px-2 rounded-lg bg-slate-100 border border-slate-300 text-[11px] font-extrabold text-slate-700"
                    >
                      HI 設定なし
                    </button>
                  ) : (
                    <input
                      type="number"
                      step="0.001"
                      value={hiInput}
                      onChange={(e) => setHiInput(e.target.value)}
                      placeholder="HI"
                      className="flex-1 min-w-0 h-9 px-2 rounded-lg bg-slate-50 border border-slate-300 text-slate-900 font-mono font-bold text-right"
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => setHiUnset((u) => !u)}
                    className={`h-9 px-2 rounded-lg border text-[10px] font-extrabold shrink-0 ${
                      hiUnset
                        ? 'bg-slate-800 border-slate-900 text-white'
                        : 'bg-slate-100 border-slate-300 text-slate-700'
                    }`}
                  >
                    無
                  </button>
                </div>
                <input
                  type="number"
                  step="0.001"
                  value={manualX}
                  onChange={(e) => setManualX(e.target.value)}
                  placeholder="X"
                  className="h-9 px-2.5 rounded-lg bg-slate-50 border border-slate-300 text-slate-900 font-mono font-bold text-right"
                />
                <input
                  type="number"
                  step="0.001"
                  value={manualY}
                  onChange={(e) => setManualY(e.target.value)}
                  placeholder="Y"
                  className="h-9 px-2.5 rounded-lg bg-slate-50 border border-slate-300 text-slate-900 font-mono font-bold text-right"
                />
                <input
                  type="number"
                  step="0.001"
                  value={manualZ}
                  onChange={(e) => setManualZ(e.target.value)}
                  placeholder="Z"
                  className="h-9 px-2.5 rounded-lg bg-slate-50 border border-slate-300 text-slate-900 font-mono font-bold text-right"
                />
                <input
                  type="number"
                  step="0.1"
                  value={manualAzDeg}
                  onChange={(e) => setManualAzDeg(e.target.value)}
                  placeholder="方向角 °"
                  className="h-9 px-2.5 rounded-lg bg-slate-50 border border-slate-300 text-slate-900 font-mono font-bold text-right"
                />
              </div>
              <label className="flex items-center gap-2 px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-200 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={zeroSetBacksight}
                  onChange={(e) => setZeroSetBacksight(e.target.checked)}
                  className="w-4 h-4 accent-[#CA8A04] rounded shrink-0"
                />
                <span className="text-[11px] font-bold text-slate-800">
                  視準方向の水平角を 0°00′00″ にセット（0セット）
                </span>
              </label>
              <button
                type="button"
                onClick={handleApplyManualStation}
                className="w-full min-h-[40px] rounded-xl bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold"
              >
                確定
              </button>
            </div>
          )}

          {/* Current Station Status Card */}
          <div className="relative rounded-xl bg-white border border-slate-200 p-2 text-xs space-y-1 shadow-2xs">
            <div className="flex items-center justify-between font-bold text-[11px]">
              <span className="text-slate-900 truncate">
                現在設置: {station.stationName} (HI {station.hiUnset ? '設定なし' : `${station.hi.toFixed(3)}m`})
              </span>
              <span className={`shrink-0 ${station.isOriented ? 'text-emerald-600' : 'text-amber-600'}`}>
                {station.isOriented ? '設置済' : '未確定'}
              </span>
            </div>
            <div className="font-mono text-[10.5px] text-slate-600 truncate tabular-nums">
              X {station.stationX.toFixed(3)} · Y {station.stationY.toFixed(3)} · Z {station.stationZ.toFixed(3)}
            </div>
            {bsNotice && (
              <div className="absolute -top-8 left-1 right-1 z-20 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-300 flex items-center justify-center gap-1 text-emerald-700 font-bold text-[11px] truncate shadow-md pointer-events-none">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{bsNotice}</span>
              </div>
            )}
            {onReturnToObserve && (
              <button
                type="button"
                onClick={onReturnToObserve}
                className={`w-full min-h-[36px] rounded-lg font-bold text-xs flex items-center justify-center gap-1.5 ${
                  station.isOriented
                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                    : 'bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800'
                }`}
              >
                <Crosshair className="w-3.5 h-3.5" />
                <span>{returnLabel}</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Coordinate Point List Modal ([座標] button) */}
      {coordPickerTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setCoordPickerTarget(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-sm rounded-t-2xl sm:rounded-xl bg-white border border-slate-200 text-slate-900 max-h-[82dvh] flex flex-col pb-safe shadow-2xl"
          >
            <div className="bg-slate-50 px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <span className="text-sm font-bold text-slate-900">
                {coordPickerTarget === 'station'
                  ? '器械点を選択'
                  : coordPickerTarget === 'backsight'
                  ? '後視点を選択'
                  : '既知点を選択'}
              </span>
              <button
                type="button"
                onClick={() => setCoordPickerTarget(null)}
                className="min-w-[36px] min-h-[36px] flex items-center justify-center text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="overflow-y-auto divide-y divide-slate-200">
              {points.map((pt) => (
                <button
                  key={pt.id}
                  type="button"
                  onClick={() => {
                    if (coordPickerTarget === 'station') {
                      setStationPtId(pt.id);
                    } else if (coordPickerTarget === 'backsight') {
                      setBsPtId(pt.id);
                    } else {
                      setResectionTargetId(pt.id);
                    }
                    setCoordPickerTarget(null);
                  }}
                  className="w-full px-4 py-3 text-left hover:bg-amber-50 flex items-center justify-between"
                >
                  <div>
                    <div className="font-mono font-bold text-sm text-slate-900">{pt.name}</div>
                    <div className="font-mono text-[11px] text-slate-500">
                      X {pt.x.toFixed(3)} · Y {pt.y.toFixed(3)} · Z {pt.z.toFixed(3)}
                    </div>
                  </div>
                  <span className="text-[11px] text-[#B45309] font-bold">{pt.code}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 器械設置-結果 Confirmation Modal ([再観測] [OK]) */}
      {pendingResult && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-sm rounded-t-2xl sm:rounded-xl bg-white border border-slate-200 text-slate-900 overflow-hidden pb-safe shadow-2xl">
            <div className="bg-slate-50 px-4 py-3 border-b border-slate-200 text-center font-bold text-sm text-slate-900">
              器械設置-結果
            </div>
            <div className="p-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2 text-center bg-slate-50 rounded-lg p-2.5 border border-slate-200">
                <div>
                  <div className="text-slate-500 text-[10px]">器械点</div>
                  <div className="font-mono font-extrabold text-sm text-slate-900">
                    {pendingResult.setup.stationName}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 text-[10px]">後視点</div>
                  <div className="font-mono font-extrabold text-sm text-slate-900">
                    {pendingResult.setup.backsightName}
                  </div>
                </div>
              </div>

              <div className="rounded-lg bg-slate-50 border border-slate-200 divide-y divide-slate-200 font-mono tabular-nums">
                <div className="px-3 py-2 space-y-0.5">
                  <div className="flex justify-between items-center">
                    <span className="font-sans text-slate-600 font-bold">水平角</span>
                    <span className="font-bold text-slate-900 flex items-center gap-1.5">
                      <span>{formatDMS(pendingResult.measHaRad)}</span>
                      <span
                        className={`font-sans text-[10px] px-1.5 py-0.5 rounded font-bold ${
                          pendingResult.zeroSet
                            ? 'bg-[#FEF08A] text-[#92400E]'
                            : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {pendingResult.zeroSet ? '0セット' : '0セットなし'}
                      </span>
                    </span>
                  </div>
                  {pendingResult.zeroSet && (
                    <div className="text-[10.5px] text-slate-500 text-right">
                      観測角 {formatDMS(pendingResult.rawMeasHaRad)} → 0°00′00″
                    </div>
                  )}
                </div>
                <div className="px-3 py-2 flex justify-between">
                  <span className="font-sans text-slate-600 font-bold">鉛直角</span>
                  <span className="font-bold text-slate-900">{formatDMS(pendingResult.measVaRad)}</span>
                </div>
                <div className="px-3 py-2 flex justify-between">
                  <span className="font-sans text-slate-600 font-bold">斜距離</span>
                  <span className="font-bold text-[#B45309]">{pendingResult.measSd.toFixed(3)} m</span>
                </div>
              </div>

              <label className="flex items-center gap-2 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={pendingResult.zeroSet}
                  onChange={(e) => {
                    const nextZero = e.target.checked;
                    setZeroSetBacksight(nextZero);
                    setPendingResult((prev) => {
                      if (!prev) return null;
                      const nextZeroOffset = nextZero
                        ? prev.calcAzimuthRad
                        : normalizeRad(prev.calcAzimuthRad - prev.rawMeasHaRad);
                      return {
                        ...prev,
                        zeroSet: nextZero,
                        measHaRad: nextZero ? 0 : prev.rawMeasHaRad,
                        setup: {
                          ...prev.setup,
                          backsightZeroOffsetRad: nextZeroOffset,
                        },
                      };
                    });
                  }}
                  className="w-4 h-4 accent-[#CA8A04] rounded shrink-0"
                />
                <span className="text-[11px] font-bold text-slate-800">
                  後視点で水平角を 0°00′00″ にセットする
                </span>
              </label>

              <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 space-y-1.5">
                <div className="flex items-center justify-between font-bold">
                  <span className="text-slate-600">
                    後視-器械間較差 ({pendingResult.elevMode === 'auto_calc' ? '標高自動' : 'HI入力'})
                  </span>
                  <span className={pendingResult.withinTol ? 'text-emerald-600' : 'text-red-600'}>
                    {pendingResult.withinTol ? '許容範囲内' : '許容差超過'}
                  </span>
                </div>
                <div className="flex justify-between font-mono text-sm text-slate-900">
                  <span>水平較差: {pendingResult.dHdMm.toFixed(1)} mm</span>
                  <span>高低較差: {pendingResult.dZMm.toFixed(1)} mm</span>
                </div>
                {pendingResult.elevMode === 'auto_calc' && (
                  <div className="font-mono text-[11px] text-[#92400E] font-bold">
                    自動計算 器械高 HI: {pendingResult.setup.hi.toFixed(3)} m
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setPendingResult(null)}
                  className="min-h-[46px] rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 font-bold"
                >
                  再観測
                </button>
                <button
                  type="button"
                  onClick={handleConfirmPendingResult}
                  className="min-h-[46px] rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold"
                >
                  OK
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 後方交会 2-Step Confirmation Modal (基本操作-90〜91: Step1 誤差確認 -> Step2 基準標高設定 & 実行) */}
      {resectionConfirmStep !== 0 && resectionSolution && (
        <div className="fixed inset-0 z-50 bg-slate-900/45 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-sm rounded-t-2xl sm:rounded-xl bg-white border border-slate-200 text-slate-900 overflow-hidden pb-safe shadow-2xl">
            <div className="bg-slate-50 px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <span className="font-bold text-sm text-slate-900">
                {resectionConfirmStep === 1 ? '後方交会 誤差確認 (1/2)' : '基準標高設定 (2/2)'}
              </span>
              <button
                type="button"
                onClick={() => setResectionConfirmStep(0)}
                className="min-w-[34px] min-h-[34px] flex items-center justify-center text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {resectionConfirmStep === 1 ? (
              <div className="p-4 space-y-3 text-xs">
                <div className="rounded-lg bg-slate-50 border border-slate-200 divide-y divide-slate-200 max-h-48 overflow-y-auto">
                  {resectionSolution.pointResiduals.map((r) => (
                    <div key={r.pointName} className="px-3 py-2 flex items-center justify-between font-mono">
                      <span className="font-bold text-slate-900">{r.pointName}</span>
                      <span className="text-[11px] text-slate-600 tabular-nums">
                        ΔX {(r.dX * 1000).toFixed(1)} · ΔY {(r.dY * 1000).toFixed(1)} · ΔZ{' '}
                        {(r.dZ * 1000).toFixed(1)} mm
                      </span>
                    </div>
                  ))}
                </div>
                <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-2.5 font-mono flex justify-between text-slate-800">
                  <span>平面RMS {(resectionSolution.rmsXY * 1000).toFixed(1)}mm</span>
                  <span>高低RMS {(resectionSolution.rmsZ * 1000).toFixed(1)}mm</span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setResectionConfirmStep(0)}
                    className="min-h-[44px] rounded-lg bg-slate-100 border border-slate-300 text-slate-700 font-bold"
                  >
                    戻る・再観測
                  </button>
                  <button
                    type="button"
                    onClick={() => setResectionConfirmStep(2)}
                    className="min-h-[44px] rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold"
                  >
                    次へ
                  </button>
                </div>
              </div>
            ) : (
              (() => {
                const rawHi = parseFloat(hiInput);
                const previewHi =
                  resectionElevMode === 'auto_calc' || hiUnset
                    ? 0
                    : Number.isFinite(rawHi)
                    ? rawHi
                    : 1.5;
                const previewSol =
                  solveResection(
                    resectionObs,
                    previewHi,
                    scaleFactor,
                    prismConstMm,
                    curvatureRefraction
                  ) ?? resectionSolution;
                return (
                  <div className="p-4 space-y-3 text-xs">
                    <div className="space-y-1.5">
                      <div className="font-bold text-slate-700">基準標高の決定方法</div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => setResectionElevMode('use_hi')}
                          className={`min-h-[38px] rounded-lg font-bold border ${
                            resectionElevMode === 'use_hi'
                              ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 font-extrabold'
                              : 'bg-slate-100 border-slate-300 text-slate-700'
                          }`}
                        >
                          器械高入力
                        </button>
                        <button
                          type="button"
                          onClick={() => setResectionElevMode('auto_calc')}
                          className={`min-h-[38px] rounded-lg font-bold border ${
                            resectionElevMode === 'auto_calc'
                              ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 font-extrabold'
                              : 'bg-slate-100 border-slate-300 text-slate-700'
                          }`}
                        >
                          自動計算 (設定なし)
                        </button>
                      </div>
                    </div>

                    {resectionElevMode === 'use_hi' && (
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="font-bold text-slate-600">器械高 HI (m)</label>
                          <button
                            type="button"
                            onClick={() => setHiUnset((u) => !u)}
                            className={`px-2 py-0.5 rounded text-[10.5px] font-extrabold border ${
                              hiUnset
                                ? 'bg-slate-800 border-slate-900 text-white'
                                : 'bg-slate-100 border-slate-300 text-slate-700'
                            }`}
                          >
                            設定なし
                          </button>
                        </div>
                        {hiUnset ? (
                          <button
                            type="button"
                            onClick={() => setHiUnset(false)}
                            className="w-full h-10 px-3 rounded-lg bg-slate-100 border border-slate-300 text-xs font-extrabold text-slate-700"
                          >
                            設定なし（タップで数値入力）
                          </button>
                        ) : (
                          <input
                            type="number"
                            step="0.001"
                            value={hiInput}
                            onChange={(e) => setHiInput(e.target.value)}
                            className="w-full h-10 px-3 rounded-lg bg-slate-50 border border-slate-300 font-mono font-extrabold text-right"
                          />
                        )}
                      </div>
                    )}

                    <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 font-mono space-y-1 text-slate-800">
                      <div>X: {previewSol.stationX.toFixed(4)}</div>
                      <div>Y: {previewSol.stationY.toFixed(4)}</div>
                      <div className="font-extrabold text-[#92400E]">
                        Z (基準標高): {previewSol.stationZ.toFixed(4)} m
                      </div>
                      <div className="text-[11px] text-slate-500">
                        HI: {resectionElevMode === 'auto_calc' || hiUnset ? '設定なし' : `${previewHi.toFixed(3)} m`}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setResectionConfirmStep(1)}
                        className="min-h-[44px] rounded-lg bg-slate-100 border border-slate-300 text-slate-700 font-bold"
                      >
                        戻る
                      </button>
                      <button
                        type="button"
                        onClick={handleApplyResection}
                        className="min-h-[44px] rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                      >
                        実行
                      </button>
                    </div>
                  </div>
                );
              })()
            )}
          </div>
        </div>
      )}
    </div>
  );
};
