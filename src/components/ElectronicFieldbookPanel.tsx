import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Crosshair,
  Minus,
  Plus,
  RefreshCw,
  SquarePen,
  X,
} from 'lucide-react';
import {
  BackgroundMapType,
  MapOverlayConfig,
  PrismPreset,
  RawObservation,
  RoundObservationEntry,
  RoundObservationRecord,
  S5Telemetry,
  StationSetup,
  SurveyLine,
  SurveyPoint,
} from '../types/survey';
import {
  calcPointFromPolar,
  DEFAULT_POINT_PREFIX_PRESETS,
  formatDMS,
  normalizeRad,
  radToArcSec,
  signedAngleDiffRad,
} from '../utils/surveyMath';
import {PreviewMeasureResult} from './MeasureTopoPanel';
import {SurveyPlanMap} from './SurveyPlanMap';
import {
  IconMoveStationIllust,
  IconRoundObsIllust,
  IconSingleObsIllust,
  IconStationSetupIllust,
} from './SokurimoIcons';

function splitPointName(name: string): {prefix: string; numStr: string} {
  const m = name.match(/^(.*?)(\d+)$/);
  if (m) return {prefix: m[1], numStr: m[2]};
  return {prefix: name, numStr: ''};
}

function stepNamePreview(name: string, delta: number): string {
  const {prefix, numStr} = splitPointName(name);
  if (numStr) {
    const next = Math.max(1, parseInt(numStr, 10) + delta);
    const padded =
      numStr.length > 1 && numStr.startsWith('0')
        ? String(next).padStart(numStr.length, '0')
        : String(next);
    return `${prefix}${padded}`;
  }
  return delta > 0 ? `${name}1` : name;
}

interface ElectronicFieldbookPanelProps {
  points: SurveyPoint[];
  lines: SurveyLine[];
  station: StationSetup;
  telemetry: S5Telemetry;
  simPrism: {x: number; y: number; z: number};
  rounds: RoundObservationRecord[];
  scaleFactor: number;
  selectedPrism: PrismPreset;
  ht: number;
  htUnset?: boolean;
  twoFaceToleranceSec: number;
  obsResultAutoClose1s?: boolean;
  isSimulator: boolean;
  zone: number;
  curvatureRefraction?: boolean;
  backgroundMap: BackgroundMapType;
  onChangeBackgroundMap: (bg: BackgroundMapType) => void;
  mapOverlay?: MapOverlayConfig | null;
  onMeasureSingle: () => Promise<S5Telemetry>;
  onCancelMeasure?: () => void;
  onChangeFace: () => Promise<boolean | void>;
  getLatestTelemetry?: () => S5Telemetry;
  onOpenStationSetup: () => void;
  onSaveRoundRecord: (rec: RoundObservationRecord) => void;
  onPreviewSinglePoint?: (params: {
    pointName: string;
    code: string;
    twoFace: boolean;
    dimension: '2D' | '3D';
    obsMode?: 'HV' | 'HD' | 'SD';
    offsetOut?: number;
    offsetRight?: number;
  }) => Promise<PreviewMeasureResult>;
  onStoreSinglePoint: (params: {
    pointName: string;
    code: string;
    twoFace: boolean;
    decrementName: boolean;
    dimension: '2D' | '3D';
    pattern: string;
    obsMode: 'HV' | 'HD' | 'SD';
    preMeasured?: {meas1: S5Telemetry; meas2?: S5Telemetry};
  }) => Promise<RawObservation | undefined>;
  onMoveSimPrism: (x: number, y: number) => void;
  observations?: RawObservation[];
  onTurnToPoint?: (pt: SurveyPoint) => void;
  pointPrefixPresets?: string[];
  defaultTargetName?: string;
}

type GradeType = RoundObservationRecord['grade'];

const GRADE_ROUND_COUNTS: Record<GradeType, number> = {
  '2級基準点': 3,
  '3級基準点': 2,
  '4級基準点': 1,
  '応用測量': 1,
};

export const ElectronicFieldbookPanel: React.FC<ElectronicFieldbookPanelProps> = ({
  points,
  lines,
  station,
  telemetry,
  simPrism,
  rounds,
  scaleFactor,
  selectedPrism,
  ht,
  htUnset = false,
  twoFaceToleranceSec,
  obsResultAutoClose1s = false,
  isSimulator,
  zone,
  curvatureRefraction = true,
  backgroundMap,
  onChangeBackgroundMap,
  mapOverlay,
  onMeasureSingle,
  onCancelMeasure,
  onChangeFace,
  getLatestTelemetry,
  onOpenStationSetup,
  onSaveRoundRecord,
  onPreviewSinglePoint,
  onStoreSinglePoint,
  onMoveSimPrism,
  observations = [],
  onTurnToPoint,
  pointPrefixPresets,
  defaultTargetName = 'T-1',
}) => {
  const telemetryRef = useRef(telemetry);
  telemetryRef.current = telemetry;
  const [screen, setScreen] = useState<'hub' | 'observe'>('hub');
  const [obsMode, setObsMode] = useState<'round' | 'single'>('round');
  const [viewMode, setViewMode] = useState<'hvs' | 'book' | 'plan'>('hvs');
  const [grade, setGrade] = useState<GradeType>('4級基準点');
  const [targetName, setTargetName] = useState<string>(
    defaultTargetName || points.find((p) => p.name !== station.stationName)?.name || 'T-1'
  );
  const [note, setNote] = useState<string>('基準点観測');
  const [autoIncrementName, setAutoIncrementName] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('s5_fieldbook_auto_inc_v1');
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [decrementName, setDecrementName] = useState<boolean>(false);
  const [roundStepTiming, setRoundStepTiming] = useState<'complete' | 'every'>('complete');
  const [showTargetModal, setShowTargetModal] = useState(false);
  const [currentEntries, setCurrentEntries] = useState<RoundObservationEntry[]>([]);
  const [pendingEntry, setPendingEntry] = useState<{
    entry: RoundObservationEntry;
    mode: 'confirm' | 'auto1s';
  } | null>(null);
  const [singleResultModal, setSingleResultModal] = useState<{
    preview: PreviewMeasureResult;
    mode: 'confirm' | 'auto1s';
  } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const autoCloseTimerRef = useRef<number | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem('s5_fieldbook_auto_inc_v1', String(autoIncrementName));
    } catch {
      // ignore
    }
  }, [autoIncrementName]);

  const clearAutoCloseTimer = () => {
    if (autoCloseTimerRef.current !== null) {
      window.clearTimeout(autoCloseTimerRef.current);
      autoCloseTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => clearAutoCloseTimer();
  }, []);

  const requiredRounds = GRADE_ROUND_COUNTS[grade];
  const currentRoundIdx =
    Math.floor(currentEntries.filter((e) => e.targetName === targetName).length) + 1;

  const targetCoord = useMemo(
    () => points.find((p) => p.name === targetName) ?? null,
    [points, targetName]
  );

  const activePrefixPresets =
    pointPrefixPresets && pointPrefixPresets.length > 0
      ? pointPrefixPresets
      : DEFAULT_POINT_PREFIX_PRESETS;
  const {prefix: currentPrefix} = splitPointName(targetName);
  const prefixChoices = activePrefixPresets.includes(currentPrefix)
    ? activePrefixPresets
    : [currentPrefix, ...activePrefixPresets];

  const handlePrefixSelect = (nextPrefix: string) => {
    const {numStr} = splitPointName(targetName);
    const num = numStr || '1';
    setTargetName(`${nextPrefix}${num}`);
  };

  const isStationReady = Boolean(station.isOriented && station.setupConfirmed);

  const advanceTargetNameAfterSingle = (recordedName: string): string | null => {
    if (!autoIncrementName) return null;
    const nextName = stepNamePreview(recordedName, decrementName ? -1 : 1);
    setTargetName(nextName);
    return nextName;
  };

  const advanceTargetNameAfterRound = (entry: RoundObservationEntry): string | null => {
    if (!autoIncrementName) return null;
    if (roundStepTiming === 'complete' && entry.roundNumber < requiredRounds) {
      return null;
    }
    const nextName = stepNamePreview(entry.targetName, decrementName ? -1 : 1);
    setTargetName(nextName);
    return nextName;
  };

  const handleObserveAction = async () => {
    clearAutoCloseTimer();
    const resolvedName = targetName.trim() || 'T-1';

    if (obsMode === 'single') {
      if (obsResultAutoClose1s) {
        const stored = await onStoreSinglePoint({
          pointName: resolvedName,
          code: note || '単回観測',
          twoFace: false,
          decrementName: false,
          dimension: '3D',
          pattern: '単回',
          obsMode: 'SD',
        });
        if (!stored) {
          setNotice(
            `測距エラー: ${telemetry.lastMeasureError || telemetry.lastWarning || '記録できませんでした'}`
          );
          return;
        }
        const nextName = advanceTargetNameAfterSingle(resolvedName);
        setSingleResultModal({
          preview: {
            pointName: stored.targetName,
            haRad: stored.haRad,
            vaRad: stored.vaRad,
            sd: stored.sd,
            hd: stored.hd,
            meas1: telemetry,
          },
          mode: 'auto1s',
        });
        autoCloseTimerRef.current = window.setTimeout(() => {
          setSingleResultModal(null);
          autoCloseTimerRef.current = null;
        }, 1000);
        setNotice(
          nextName
            ? `単回観測: ${resolvedName} を記録しました → 次点 ${nextName}`
            : `単回観測: ${resolvedName} を記録しました`
        );
        return;
      }

      if (onPreviewSinglePoint) {
        const preview = await onPreviewSinglePoint({
          pointName: resolvedName,
          code: note || '単回観測',
          twoFace: false,
          dimension: '3D',
          obsMode: 'SD',
        });
        if (preview.meas1.lastMeasureError || preview.meas2?.lastMeasureError) {
          setNotice(
            `測距エラー: ${preview.meas1.lastMeasureError || preview.meas2?.lastMeasureError}`
          );
          return;
        }
        setSingleResultModal({preview, mode: 'confirm'});
      } else {
        const stored = await onStoreSinglePoint({
          pointName: resolvedName,
          code: note || '単回観測',
          twoFace: false,
          decrementName: false,
          dimension: '3D',
          pattern: '単回',
          obsMode: 'SD',
        });
        if (!stored) {
          const latestTel = getLatestTelemetry?.() ?? telemetryRef.current;
          setNotice(
            `測距エラー: ${latestTel.lastMeasureError || latestTel.lastWarning || '記録できませんでした'}`
          );
          return;
        }
        const nextName = advanceTargetNameAfterSingle(resolvedName);
        setNotice(
          nextName
            ? `単回観測: ${resolvedName} を記録しました → 次点 ${nextName}`
            : `単回観測: ${resolvedName} を記録しました`
        );
      }
      return;
    }

    // Round observation (F1 -> change face -> F2)
    const m1 = await onMeasureSingle();
    if (m1.lastMeasureError) {
      setNotice(
        m1.lastMeasureError.includes('中止')
          ? m1.lastMeasureError
          : `測距エラー (正): ${m1.lastMeasureError}`
      );
      return;
    }
    const flippedToF2 = await onChangeFace();
    if (flippedToF2 === false) {
      setNotice('反転旋回エラー: 反対面(F2)へ旋回できませんでした');
      return;
    }
    await new Promise((r) => setTimeout(r, 250));
    const m2 = await onMeasureSingle();
    if (!m2.lastMeasureError?.includes('中止')) {
      await onChangeFace();
    }
    if (m2.lastMeasureError) {
      setNotice(
        m2.lastMeasureError.includes('中止')
          ? m2.lastMeasureError
          : `測距エラー (反): ${m2.lastMeasureError}`
      );
      return;
    }

    const f1Ha = m1.face === 1 ? normalizeRad(m1.haRad) : normalizeRad(m1.haRad - Math.PI);
    const f2Ha = m2.face === 2 ? normalizeRad(m2.haRad - Math.PI) : normalizeRad(m2.haRad);
    const f1Va = m1.face === 1 ? normalizeRad(m1.vaRad) : normalizeRad(Math.PI * 2 - m1.vaRad);
    const f2Va = m2.face === 2 ? normalizeRad(Math.PI * 2 - m2.vaRad) : normalizeRad(m2.vaRad);

    const dHzSec = Math.round(Math.abs(radToArcSec(signedAngleDiffRad(f1Ha, f2Ha))) * 10) / 10;
    const meanHaRad = normalizeRad(f1Ha + signedAngleDiffRad(f2Ha, f1Ha) / 2);
    const meanVaRad = normalizeRad(f1Va + signedAngleDiffRad(f2Va, f1Va) / 2);
    const meanSd = (m1.sd + m2.sd) / 2;

    const c1 = calcPointFromPolar({
      stationX: station.stationX,
      stationY: station.stationY,
      stationZ: station.stationZ,
      hi: station.hi,
      ht,
      haRad: f1Ha,
      vaRad: f1Va,
      sd: m1.sd,
      zeroOffsetRad: station.backsightZeroOffsetRad,
      scaleFactor,
      prismConstMm: selectedPrism.constantMm,
      ppm: m1.ppm,
      face: 1,
      curvatureRefraction,
    });
    const c2 = calcPointFromPolar({
      stationX: station.stationX,
      stationY: station.stationY,
      stationZ: station.stationZ,
      hi: station.hi,
      ht,
      haRad: f2Ha,
      vaRad: f2Va,
      sd: m2.sd,
      zeroOffsetRad: station.backsightZeroOffsetRad,
      scaleFactor,
      prismConstMm: selectedPrism.constantMm,
      ppm: m2.ppm,
      face: 1,
      curvatureRefraction,
    });

    const entry: RoundObservationEntry = {
      targetName: resolvedName,
      targetX: Number(((c1.x + c2.x) / 2).toFixed(4)),
      targetY: Number(((c1.y + c2.y) / 2).toFixed(4)),
      targetZ: Number(((c1.z + c2.z) / 2).toFixed(4)),
      roundNumber: currentRoundIdx,
      f1HaRad: m1.haRad,
      f1VaRad: m1.vaRad,
      f1Sd: m1.sd,
      f2HaRad: m2.haRad,
      f2VaRad: m2.vaRad,
      f2Sd: m2.sd,
      meanHaRad,
      meanVaRad,
      meanSd,
      dHzSec,
      dHdMm: Math.round(Math.abs(c1.hd - c2.hd) * 1000 * 10) / 10,
      ht,
      htUnset: htUnset || undefined,
    };

    if (obsResultAutoClose1s) {
      setCurrentEntries((prev) => [...prev, entry]);
      const nextName = advanceTargetNameAfterRound(entry);
      setNotice(
        nextName
          ? `${entry.targetName} 第${entry.roundNumber}対回を記録しました (較差 ${entry.dHzSec}″) → 次点 ${nextName}`
          : `${entry.targetName} 第${entry.roundNumber}/${requiredRounds}対回を記録しました (較差 ${entry.dHzSec}″)`
      );
      setPendingEntry({entry, mode: 'auto1s'});
      autoCloseTimerRef.current = window.setTimeout(() => {
        setPendingEntry(null);
        autoCloseTimerRef.current = null;
      }, 1000);
      return;
    }

    setPendingEntry({entry, mode: 'confirm'});
  };

  const handleConfirmSingleResult = async () => {
    if (!singleResultModal) return;
    const {preview} = singleResultModal;
    const stored = await onStoreSinglePoint({
      pointName: preview.pointName,
      code: note || '単回観測',
      twoFace: false,
      decrementName: false,
      dimension: '3D',
      pattern: '単回',
      obsMode: 'SD',
      preMeasured: {meas1: preview.meas1, meas2: preview.meas2},
    });
    setSingleResultModal(null);
    if (!stored) {
      setNotice('記録に失敗しました');
      return;
    }
    const nextName = advanceTargetNameAfterSingle(preview.pointName);
    setNotice(
      nextName
        ? `単回観測: ${preview.pointName} を記録しました → 次点 ${nextName}`
        : `単回観測: ${preview.pointName} を記録しました`
    );
  };

  const handleConfirmPendingEntry = () => {
    if (!pendingEntry) return;
    const {entry} = pendingEntry;
    setCurrentEntries((prev) => [...prev, entry]);
    setPendingEntry(null);
    const nextName = advanceTargetNameAfterRound(entry);
    setNotice(
      nextName
        ? `${entry.targetName} 第${entry.roundNumber}対回を記録しました (較差 ${entry.dHzSec}″) → 次点 ${nextName}`
        : `${entry.targetName} 第${entry.roundNumber}/${requiredRounds}対回を記録しました (較差 ${entry.dHzSec}″)`
    );
  };

  const handleCommitRoundBook = () => {
    if (currentEntries.length === 0) return;
    onSaveRoundRecord({
      id: `rnd_${Date.now()}`,
      grade,
      stationName: station.stationName,
      roundCount: requiredRounds,
      entries: currentEntries,
      createdAt: new Date().toLocaleTimeString('ja-JP', {hour12: false}),
    });
    setNotice(`対回野帳 (${grade} / ${currentEntries.length}観測) を保存しました`);
    setCurrentEntries([]);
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
        {/* 機器カード */}
        <div className="rounded-xl bg-white border border-slate-200 p-3 flex items-center gap-3 shadow-2xs">
          <div className="w-12 text-xs font-bold text-slate-500 shrink-0 text-center">機器</div>
          <div className="flex-1 grid grid-cols-1 gap-2">
            <button
              type="button"
              onClick={onOpenStationSetup}
              className="min-h-[60px] px-3 rounded-xl bg-white hover:bg-[#FEFCE8] border-2 border-slate-200 hover:border-[#CA8A04] flex items-center gap-3 text-left transition-colors shadow-2xs"
            >
              {isStationReady ? (
                <IconMoveStationIllust className="w-10 h-10 shrink-0" />
              ) : (
                <IconStationSetupIllust className="w-10 h-10 shrink-0" />
              )}
              <div className="min-w-0">
                <div className="text-sm font-extrabold text-slate-900">
                  {isStationReady ? '器械点移動' : '器械設置'}
                </div>
                <div className="text-[11px] font-mono text-slate-500 truncate">
                  ST:{station.stationName} · {isStationReady ? '設置済' : '未確定'}
                </div>
              </div>
            </button>
          </div>
        </div>

        {/* 観測カード (対回観測 / 単回観測) */}
        <div className="rounded-xl bg-white border border-slate-200 p-3 flex items-stretch gap-3 shadow-2xs">
          <div className="w-12 text-xs font-bold text-slate-500 shrink-0 flex items-center justify-center">
            観測
          </div>
          <div className="flex-1 space-y-2.5">
            <button
              type="button"
              onClick={() => {
                setObsMode('round');
                setScreen('observe');
              }}
              className="w-full min-h-[68px] px-3 rounded-xl bg-white hover:bg-[#FEFCE8] border-2 border-slate-200 hover:border-[#CA8A04] flex items-center gap-3 text-left transition-colors shadow-2xs"
            >
              <IconRoundObsIllust className="w-10 h-10 shrink-0" />
              <div>
                <div className="text-sm font-extrabold text-slate-900">対回観測</div>
                <div className="text-[11px] text-slate-500">
                  2〜4級基準点・正反(F1/F2)自動対回・倍角差点検
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setObsMode('single');
                setScreen('observe');
              }}
              className="w-full min-h-[68px] px-3 rounded-xl bg-white hover:bg-[#FEFCE8] border-2 border-slate-200 hover:border-[#CA8A04] flex items-center gap-3 text-left transition-colors shadow-2xs"
            >
              <IconSingleObsIllust className="w-10 h-10 shrink-0" />
              <div>
                <div className="text-sm font-extrabold text-slate-900">単回観測</div>
                <div className="text-[11px] text-slate-500">単点観測データを電子野帳に記録</div>
              </div>
            </button>
          </div>
        </div>

        {rounds.length > 0 && (
          <div className="rounded-xl bg-white border border-slate-200 p-3 space-y-2 text-xs shadow-2xs">
            <div className="font-bold text-slate-700">保存済み対回野帳 ({rounds.length}件)</div>
            <div className="divide-y divide-slate-200">
              {rounds.slice(0, 4).map((r) => (
                <div key={r.id} className="py-1.5 flex justify-between font-mono">
                  <span className="text-slate-900">
                    {r.stationName} · {r.grade}
                  </span>
                  <span className="text-[#92400E] font-bold">
                    {r.entries.length}方向 ({r.createdAt})
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col bg-[#F8FAFC] text-slate-900">
      {/* Inline Target Name + Prefix + Stepper Sub-header */}
      <div className="bg-white border-b border-slate-200 px-2.5 py-1.5 flex items-center justify-between gap-1.5 shrink-0">
        <div className="flex items-center gap-1 min-w-0 flex-1 text-xs">
          <button
            type="button"
            onClick={() => setScreen('hub')}
            className="px-2 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 font-bold shrink-0"
          >
            メニュー
          </button>
          <select
            value={currentPrefix}
            onChange={(e) => handlePrefixSelect(e.target.value)}
            aria-label="接頭語選択"
            className="h-8 px-1.5 rounded-lg border border-slate-300 bg-slate-50 font-mono text-xs font-bold text-slate-900 shrink-0"
          >
            {prefixChoices.map((p) => (
              <option key={p || '__none__'} value={p}>
                {p === '' ? '(無)' : p}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setTargetName(stepNamePreview(targetName, -1))}
            aria-label="点番を戻す"
            className="w-7 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-700 flex items-center justify-center shrink-0"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <input
            type="text"
            value={targetName}
            onChange={(e) => setTargetName(e.target.value)}
            aria-label="目標点名"
            className="min-w-0 flex-1 h-8 px-1.5 rounded-lg border border-slate-300 bg-slate-50 font-mono font-extrabold text-sm text-slate-900 text-center"
          />
          <button
            type="button"
            onClick={() => setTargetName(stepNamePreview(targetName, 1))}
            aria-label="点番を進める"
            className="w-7 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-700 flex items-center justify-center shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>
        <button
          type="button"
          onClick={() => setShowTargetModal(true)}
          aria-label="点名リスト・備考"
          className="min-w-[34px] min-h-[32px] rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 flex items-center justify-center text-slate-700 shrink-0"
        >
          <SquarePen className="w-4 h-4" />
        </button>
      </div>

      {/* Mode & View Pill Strip */}
      <div className="bg-slate-50 border-b border-slate-200 px-2.5 py-1.5 flex items-center justify-between gap-2 shrink-0">
        <div className="flex rounded-lg overflow-hidden border border-slate-300 text-xs font-bold">
          <button
            type="button"
            onClick={() => setObsMode('round')}
            className={`px-3 py-1.5 ${
              obsMode === 'round' ? 'bg-[#FACC15] text-slate-950' : 'bg-white text-slate-700'
            }`}
          >
            対回
          </button>
          <button
            type="button"
            onClick={() => setObsMode('single')}
            className={`px-3 py-1.5 ${
              obsMode === 'single' ? 'bg-[#FACC15] text-slate-950' : 'bg-white text-slate-700'
            }`}
          >
            単回
          </button>
        </div>

        <div className="flex rounded-lg overflow-hidden border border-slate-300 bg-white text-xs font-bold">
          {(
            [
              {id: 'hvs', label: 'HVS'},
              {id: 'book', label: '野帳'},
              {id: 'plan', label: '平面'},
            ] as const
          ).map((v) => (
            <button
              key={v.id}
              type="button"
              onClick={() => setViewMode(v.id)}
              className={`px-2.5 py-1.5 ${
                viewMode === v.id
                  ? 'bg-[#F59E0B] text-slate-950'
                  : 'bg-white text-slate-700 hover:bg-slate-100'
              }`}
            >
              {v.label}
            </button>
          ))}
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

      {/* Round Pattern & Auto-Increment Info Row */}
      <div className="bg-white border-b border-slate-200 px-3 py-1.5 flex items-center justify-between gap-2 text-xs shrink-0">
        <span className="font-mono font-bold text-[#92400E] shrink-0">
          {obsMode === 'round'
            ? `${telemetry.face === 1 ? '正' : '反'} ${currentRoundIdx}/${requiredRounds}対回`
            : `単回 · ${telemetry.face === 1 ? '正' : '反'}`}
        </span>
        <div className="flex items-center gap-1.5 min-w-0">
          <button
            type="button"
            onClick={() => setAutoIncrementName((v) => !v)}
            title="記録後に点名を自動で進めます"
            className={`px-2 py-1 rounded-lg border text-[11px] font-bold whitespace-nowrap transition-colors ${
              autoIncrementName
                ? 'bg-[#FEF9C3] border-[#CA8A04] text-[#92400E]'
                : 'bg-slate-100 border-slate-300 text-slate-500'
            }`}
          >
            自動連番 {autoIncrementName ? (decrementName ? '(-1)' : 'ON') : 'OFF'}
          </button>
          {obsMode === 'round' && (
            <select
              value={grade}
              onChange={(e) => setGrade(e.target.value as GradeType)}
              className="bg-slate-50 border border-slate-300 rounded-lg px-2 py-1 text-xs font-bold text-slate-900"
            >
              <option value="2級基準点">2級基準点 (3対回)</option>
              <option value="3級基準点">3級基準点 (2対回)</option>
              <option value="4級基準点">4級基準点 (1対回)</option>
              <option value="応用測量">応用測量 (1対回)</option>
            </select>
          )}
        </div>
      </div>

      {/* Main Display */}
      {viewMode === 'plan' ? (
        <div className="flex-1 min-h-0 flex flex-col bg-white">
          <div className="flex-1 min-h-0 bg-white">
            <SurveyPlanMap
              points={points}
              lines={lines}
              observations={observations}
              station={station}
              telemetry={telemetry}
              simPrism={simPrism}
              stakeoutTargetId={targetCoord?.id ?? null}
              isSimulator={isSimulator}
              zone={zone}
              backgroundMap={backgroundMap}
              onChangeBackgroundMap={onChangeBackgroundMap}
              mapOverlay={mapOverlay}
              onSelectPoint={(pt) => setTargetName(pt.name)}
              onTurnToPoint={onTurnToPoint}
              onMoveSimPrism={onMoveSimPrism}
              onAddLine={() => {}}
              className="h-full border-x-0 rounded-none"
            />
          </div>
        </div>
      ) : viewMode === 'book' ? (
        <div className="flex-1 overflow-y-auto p-3 space-y-2.5 text-xs">
          {currentEntries.length === 0 ? (
            <div className="rounded-xl bg-white border border-slate-200 p-6 text-center text-slate-500">
              対回観測データはまだありません。下部「観測」ボタンを押してください。
            </div>
          ) : (
            <>
              <div className="rounded-xl bg-white border border-slate-200 divide-y divide-slate-200 shadow-2xs">
                {currentEntries.map((e, i) => (
                  <div key={`${e.targetName}_${i}`} className="p-2.5 font-mono space-y-0.5">
                    <div className="flex justify-between font-bold text-slate-900">
                      <span>
                        {e.targetName} (第{e.roundNumber}対回)
                      </span>
                      <span
                        className={
                          e.dHzSec > twoFaceToleranceSec ? 'text-red-600' : 'text-emerald-600'
                        }
                      >
                        較差 {e.dHzSec}″ / {e.dHdMm}mm
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-600">
                      平均HA {formatDMS(e.meanHaRad)} · VA {formatDMS(e.meanVaRad)} · SD{' '}
                      {e.meanSd.toFixed(4)}m
                    </div>
                  </div>
                ))}
              </div>
              <button
                type="button"
                onClick={handleCommitRoundBook}
                className="w-full min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
              >
                対回野帳を確定保存 ({currentEntries.length}件)
              </button>
            </>
          )}
        </div>
      ) : (
        /* HVS Large Tabular Readout */
        <div className="relative flex-1 min-h-0 flex flex-col justify-center px-4 py-3 space-y-3 overflow-y-auto">
          <div className="rounded-xl bg-white border border-slate-200 divide-y divide-slate-200 font-mono tabular-nums shadow-2xs">
            <div className="px-4 py-3.5 flex items-baseline justify-between gap-2">
              <span className="font-sans text-sm font-bold text-slate-600">水平角 (HA)</span>
              <span className="text-2xl sm:text-3xl font-extrabold text-slate-900">
                {formatDMS(normalizeRad(telemetry.haRad))}
              </span>
            </div>
            <div className="px-4 py-3.5 flex items-baseline justify-between gap-2">
              <span className="font-sans text-sm font-bold text-slate-600">鉛直角 (VA)</span>
              <span className="text-2xl sm:text-3xl font-extrabold text-slate-900">
                {formatDMS(normalizeRad(telemetry.vaRad))}
              </span>
            </div>
            <div className="px-4 py-3.5 flex items-baseline justify-between gap-2">
              <span className="font-sans text-sm font-bold text-slate-600">斜距離 (SD)</span>
              <span className="text-2xl sm:text-3xl font-extrabold text-[#B45309]">
                {telemetry.sd.toFixed(3)} m
              </span>
            </div>
          </div>

          {currentEntries.length > 0 && (
            <button
              type="button"
              onClick={handleCommitRoundBook}
              className="w-full min-h-[42px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
            >
              観測済み {currentEntries.length}方向 を対回野帳へ保存
            </button>
          )}

          {notice && (
            <div className="absolute bottom-3 left-4 right-4 z-20 px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-700 text-xs font-bold flex items-center gap-1.5 shadow-md pointer-events-none">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{notice}</span>
            </div>
          )}
        </div>
      )}

      {/* Bottom Action Bar: [ 観 測 ] + [ 反転 ] */}
      <div className="bg-white border-t border-slate-200 px-2.5 py-2 flex items-center gap-2 shrink-0">
        {telemetry.isMeasuring ? (
          <button
            type="button"
            onClick={() => onCancelMeasure?.()}
            className="flex-1 min-h-[46px] rounded-xl bg-red-600 hover:bg-red-700 border border-red-800 text-white text-base font-extrabold flex items-center justify-center gap-2 shadow-sm"
          >
            <X className="w-5 h-5" />
            <span>観測中止</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={handleObserveAction}
            className="flex-1 min-h-[46px] rounded-xl bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 text-base font-extrabold flex items-center justify-center gap-2 shadow-sm"
          >
            <Crosshair className="w-5 h-5" />
            <span>観 測</span>
          </button>
        )}
        <button
          type="button"
          onClick={onChangeFace}
          className="min-h-[46px] px-4 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 text-xs font-bold flex items-center gap-1"
        >
          <RefreshCw className="w-4 h-4" />
          <span>反転</span>
        </button>
      </div>

      {/* Point Info Edit Modal */}
      {showTargetModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowTargetModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-sm rounded-t-2xl sm:rounded-xl bg-white border border-slate-200 text-slate-900 shadow-2xl overflow-hidden pb-safe"
          >
            <div className="bg-slate-50 px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <span className="text-sm font-bold text-slate-900">点情報・リスト選択</span>
              <button
                type="button"
                onClick={() => setShowTargetModal(false)}
                className="min-w-[36px] min-h-[36px] flex items-center justify-center text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3 text-xs">
              <div>
                <label className="block text-slate-600 font-bold mb-1">点名</label>
                <input
                  type="text"
                  value={targetName}
                  onChange={(e) => setTargetName(e.target.value)}
                  className="w-full h-10 px-2.5 rounded-lg border border-slate-300 bg-slate-50 text-slate-900 font-mono font-bold"
                />
              </div>
              <div>
                <label className="block text-slate-600 font-bold mb-1">座標点から選択</label>
                <div className="max-h-36 overflow-y-auto rounded-lg border border-slate-200 divide-y divide-slate-200">
                  {points.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setTargetName(p.name);
                        setShowTargetModal(false);
                      }}
                      className="w-full px-3 py-2 text-left hover:bg-amber-50 flex justify-between font-mono text-slate-900"
                    >
                      <span className="font-bold">{p.name}</span>
                      <span className="text-slate-500">{p.code}</span>
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="block text-slate-600 font-bold mb-1">備考</label>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  className="w-full h-10 px-2.5 rounded-lg border border-slate-300 bg-slate-50 text-slate-900"
                />
              </div>
              <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5 space-y-2">
                <label className="flex items-center justify-between font-bold text-slate-800 cursor-pointer">
                  <span>観測記録後に点名を自動更新する</span>
                  <input
                    type="checkbox"
                    checked={autoIncrementName}
                    onChange={(e) => setAutoIncrementName(e.target.checked)}
                    className="w-4 h-4 accent-[#CA8A04]"
                  />
                </label>
                {autoIncrementName && (
                  <>
                    <label className="flex items-center justify-between font-bold text-slate-700 cursor-pointer">
                      <span>点名デクリメント (降順 -1)</span>
                      <input
                        type="checkbox"
                        checked={decrementName}
                        onChange={(e) => setDecrementName(e.target.checked)}
                        className="w-4 h-4 accent-[#CA8A04]"
                      />
                    </label>
                    {obsMode === 'round' && requiredRounds > 1 && (
                      <div className="pt-1 border-t border-slate-200 space-y-1">
                        <div className="text-[11px] font-bold text-slate-600">
                          対回観測時の自動更新タイミング
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            onClick={() => setRoundStepTiming('complete')}
                            className={`py-1.5 px-2 rounded-md border text-[11px] font-bold ${
                              roundStepTiming === 'complete'
                                ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                                : 'bg-white border-slate-300 text-slate-700'
                            }`}
                          >
                            規定対回完了後
                          </button>
                          <button
                            type="button"
                            onClick={() => setRoundStepTiming('every')}
                            className={`py-1.5 px-2 rounded-md border text-[11px] font-bold ${
                              roundStepTiming === 'every'
                                ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                                : 'bg-white border-slate-300 text-slate-700'
                            }`}
                          >
                            1観測ごと
                          </button>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
              <button
                type="button"
                onClick={() => setShowTargetModal(false)}
                className="w-full min-h-[44px] rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold"
              >
                OK
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Single Observation Result Confirmation Modal (HA / VA / SD / HD only) */}
      {singleResultModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4"
          onClick={() => {
            if (singleResultModal.mode === 'auto1s') {
              clearAutoCloseTimer();
              setSingleResultModal(null);
            }
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xs rounded-xl bg-white border border-slate-200 text-slate-900 shadow-2xl overflow-hidden"
          >
            <div className="bg-slate-50 px-4 py-2.5 border-b border-slate-200 flex items-center justify-between">
              <span className="font-bold text-sm text-slate-900">観測結果確認</span>
              <span className="font-mono font-extrabold text-sm text-[#92400E]">
                {singleResultModal.preview.pointName}
              </span>
            </div>
            <div className="p-4 space-y-2.5 text-xs">
              <div className="rounded-lg bg-slate-50 border border-slate-200 divide-y divide-slate-200 font-mono tabular-nums">
                <div className="px-3 py-2 flex items-center justify-between">
                  <span className="font-sans font-bold text-slate-600">水平角 (HA)</span>
                  <span className="text-base font-extrabold text-slate-900">
                    {formatDMS(normalizeRad(singleResultModal.preview.haRad))}
                  </span>
                </div>
                <div className="px-3 py-2 flex items-center justify-between">
                  <span className="font-sans font-bold text-slate-600">鉛直角 (VA)</span>
                  <span className="text-base font-extrabold text-slate-900">
                    {formatDMS(normalizeRad(singleResultModal.preview.vaRad))}
                  </span>
                </div>
                <div className="px-3 py-2 flex items-center justify-between">
                  <span className="font-sans font-bold text-slate-600">斜距離 (SD)</span>
                  <span className="text-base font-extrabold text-[#B45309]">
                    {singleResultModal.preview.sd.toFixed(4)} m
                  </span>
                </div>
                <div className="px-3 py-2 flex items-center justify-between">
                  <span className="font-sans font-bold text-slate-600">水平距離 (HD)</span>
                  <span className="text-base font-extrabold text-[#92400E]">
                    {singleResultModal.preview.hd.toFixed(4)} m
                  </span>
                </div>
              </div>

              {singleResultModal.mode === 'confirm' && (
                <div className="grid grid-cols-2 gap-2 pt-1 font-sans">
                  <button
                    type="button"
                    disabled={telemetry.isMeasuring}
                    onClick={() => {
                      setSingleResultModal(null);
                      void handleObserveAction();
                    }}
                    className="min-h-[42px] rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 font-bold"
                  >
                    再観測
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmSingleResult}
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

      {/* Round Observation Result Confirmation Modal (HA / VA / SD / HD + 較差) */}
      {pendingEntry && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4"
          onClick={() => {
            if (pendingEntry.mode === 'auto1s') {
              clearAutoCloseTimer();
              setPendingEntry(null);
            }
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xs rounded-xl bg-white border border-slate-200 text-slate-900 shadow-2xl overflow-hidden"
          >
            <div className="bg-slate-50 px-4 py-2.5 border-b border-slate-200 flex items-center justify-between">
              <span className="font-bold text-sm text-slate-900">観測結果確認</span>
              <span className="font-mono font-extrabold text-sm text-[#92400E]">
                {pendingEntry.entry.targetName}
              </span>
            </div>
            <div className="p-4 space-y-2.5 text-xs">
              <div className="rounded-lg bg-slate-50 border border-slate-200 divide-y divide-slate-200 font-mono tabular-nums">
                <div className="px-3 py-2 flex items-center justify-between">
                  <span className="font-sans font-bold text-slate-600">水平角 (HA)</span>
                  <span className="text-base font-extrabold text-slate-900">
                    {formatDMS(pendingEntry.entry.meanHaRad)}
                  </span>
                </div>
                <div className="px-3 py-2 flex items-center justify-between">
                  <span className="font-sans font-bold text-slate-600">鉛直角 (VA)</span>
                  <span className="text-base font-extrabold text-slate-900">
                    {formatDMS(pendingEntry.entry.meanVaRad)}
                  </span>
                </div>
                <div className="px-3 py-2 flex items-center justify-between">
                  <span className="font-sans font-bold text-slate-600">斜距離 (SD)</span>
                  <span className="text-base font-extrabold text-[#B45309]">
                    {pendingEntry.entry.meanSd.toFixed(4)} m
                  </span>
                </div>
                <div className="px-3 py-2 flex items-center justify-between">
                  <span className="font-sans font-bold text-slate-600">水平距離 (HD)</span>
                  <span className="text-base font-extrabold text-[#92400E]">
                    {calcPointFromPolar({
                      stationX: 0,
                      stationY: 0,
                      stationZ: 0,
                      hi: 0,
                      ht: 0,
                      haRad: 0,
                      vaRad: pendingEntry.entry.meanVaRad,
                      sd: pendingEntry.entry.meanSd,
                      zeroOffsetRad: 0,
                      scaleFactor,
                      prismConstMm: selectedPrism.constantMm,
                      ppm: telemetry.ppm,
                      face: 1,
                      curvatureRefraction,
                    }).hd.toFixed(4)}{' '}
                    m
                  </span>
                </div>
              </div>

              <div
                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-mono font-bold border ${
                  pendingEntry.entry.dHzSec > twoFaceToleranceSec
                    ? 'bg-red-50 border-red-300 text-red-700'
                    : 'bg-emerald-50 border-emerald-300 text-emerald-700'
                }`}
              >
                セット内較差: {pendingEntry.entry.dHzSec}″ / {pendingEntry.entry.dHdMm} mm
              </div>

              {pendingEntry.mode === 'confirm' && (
                <div className="grid grid-cols-2 gap-2 pt-1 font-sans">
                  <button
                    type="button"
                    disabled={telemetry.isMeasuring}
                    onClick={() => {
                      setPendingEntry(null);
                      void handleObserveAction();
                    }}
                    className="min-h-[42px] rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 font-bold"
                  >
                    再観測
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmPendingEntry}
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
    </div>
  );
};
