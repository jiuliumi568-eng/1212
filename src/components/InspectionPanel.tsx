import React, {useEffect, useMemo, useState} from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Compass,
  Crosshair,
  Ruler,
  Trash2,
  X,
} from 'lucide-react';
import {
  InspectionRecord,
  PrismPreset,
  S5Telemetry,
  SoundSettings,
  StationSetup,
  SurveyPoint,
  TieDistanceRecord,
} from '../types/survey';
import {calcAzimuthAndDist, calcPointFromPolar} from '../utils/surveyMath';
import {
  IconInspectTool,
  IconStationSetupIllust,
  IconTieTool,
} from './SokurimoIcons';
import {TieDistancePanel} from './TieDistancePanel';

interface InspectionPanelProps {
  points: SurveyPoint[];
  inspections: InspectionRecord[];
  tieHistory: TieDistanceRecord[];
  station: StationSetup;
  telemetry: S5Telemetry;
  scaleFactor: number;
  selectedPrism: PrismPreset;
  ht: number;
  soundSettings: SoundSettings;
  curvatureRefraction?: boolean;
  activeSubTab?: 'inspect' | 'tie';
  onChangeSubTab?: (tab: 'inspect' | 'tie') => void;
  onMeasureSingle: () => Promise<S5Telemetry>;
  onCancelMeasure?: () => void;
  onSaveInspection: (rec: Omit<InspectionRecord, 'id' | 'timestamp'>) => void;
  onDeleteInspection: (id: string) => void;
  onSaveTieRecord: (rec: TieDistanceRecord) => void;
  onOpenStationSetup?: () => void;
}

export const InspectionPanel: React.FC<InspectionPanelProps> = ({
  points,
  inspections,
  tieHistory,
  station,
  telemetry,
  scaleFactor,
  selectedPrism,
  ht,
  soundSettings,
  curvatureRefraction = true,
  activeSubTab,
  onChangeSubTab,
  onMeasureSingle,
  onCancelMeasure,
  onSaveInspection,
  onDeleteInspection,
  onSaveTieRecord,
  onOpenStationSetup,
}) => {
  const [internalSubTab, setInternalSubTab] = useState<'inspect' | 'tie'>(
    activeSubTab ?? 'inspect'
  );
  useEffect(() => {
    if (activeSubTab) setInternalSubTab(activeSubTab);
  }, [activeSubTab]);

  const currentSubTab = activeSubTab ?? internalSubTab;
  const setSubTab = (next: 'inspect' | 'tie') => {
    setInternalSubTab(next);
    onChangeSubTab?.(next);
  };

  const [inspectMode, setInspectMode] = useState<'two_pt' | 'tape' | 'from_station'>('two_pt');
  const [ptAId, setPtAId] = useState<string>(points[0]?.id ?? '');
  const [ptBId, setPtBId] = useState<string>(points[1]?.id ?? points[0]?.id ?? '');
  const [obsA, setObsA] = useState<{x: number; y: number; z: number} | null>(null);
  const [obsB, setObsB] = useState<{x: number; y: number; z: number} | null>(null);
  const [tapeInput, setTapeInput] = useState<string>('');
  const [toleranceMm, setToleranceMm] = useState<number>(10);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [obsError, setObsError] = useState<string | null>(null);

  useEffect(() => {
    if (points.length === 0) {
      setPtAId('');
      setPtBId('');
      return;
    }
    if (!points.some((p) => p.id === ptAId)) {
      setPtAId(points[0].id);
      setObsA(null);
    }
    if (!points.some((p) => p.id === ptBId)) {
      setPtBId((points[1] ?? points[0]).id);
      setObsB(null);
    }
  }, [points, ptAId, ptBId]);

  const ptA = points.find((p) => p.id === ptAId) ?? points[0] ?? null;
  const ptB = points.find((p) => p.id === ptBId) ?? points[1] ?? points[0] ?? null;

  const coordEdge = useMemo(() => {
    if (inspectMode === 'from_station') {
      if (!ptA) return null;
      return calcAzimuthAndDist(
        station.stationX,
        station.stationY,
        station.stationZ,
        ptA.x,
        ptA.y,
        ptA.z
      );
    }
    if (!ptA || !ptB || ptA.id === ptB.id) return null;
    return calcAzimuthAndDist(ptA.x, ptA.y, ptA.z, ptB.x, ptB.y, ptB.z);
  }, [inspectMode, ptA, ptB, station]);

  const measurePoint = async (which: 'A' | 'B') => {
    setObsError(null);
    const meas = await onMeasureSingle();
    if (meas.lastMeasureError) {
      setObsError(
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
    if (which === 'A') setObsA({x: pos.x, y: pos.y, z: pos.z});
    else setObsB({x: pos.x, y: pos.y, z: pos.z});
  };

  const measInfo = useMemo(() => {
    if (inspectMode === 'tape') {
      const val = parseFloat(tapeInput);
      if (!Number.isFinite(val) || val <= 0) return null;
      return {hd: val, sd: val, dz: 0};
    }
    if (inspectMode === 'from_station') {
      if (!obsA) return null;
      const hd = Math.hypot(obsA.x - station.stationX, obsA.y - station.stationY);
      const dz = obsA.z - station.stationZ;
      return {hd, sd: Math.hypot(hd, dz), dz};
    }
    if (!obsA || !obsB) return null;
    const hd = Math.hypot(obsB.x - obsA.x, obsB.y - obsA.y);
    const dz = obsB.z - obsA.z;
    return {hd, sd: Math.hypot(hd, dz), dz};
  }, [inspectMode, obsA, obsB, station, tapeInput]);

  const diffMm =
    coordEdge && measInfo !== null ? (measInfo.hd - coordEdge.hd) * 1000 : null;
  const isPassed = diffMm !== null ? Math.abs(diffMm) <= toleranceMm : false;

  const handleRecord = () => {
    if (!ptA || !coordEdge || !measInfo || diffMm === null) return;
    onSaveInspection({
      pointAName: inspectMode === 'from_station' ? station.stationName : ptA.name,
      pointBName: inspectMode === 'from_station' ? ptA.name : ptB?.name ?? ptA.name,
      coordDist: coordEdge.hd,
      measuredDist: measInfo.hd,
      diffMm,
      passed: isPassed,
    });
    setObsA(null);
    setObsB(null);
    setShowConfirmModal(false);
  };

  const primarySwitcher = (
    <div className="bg-white border-b border-slate-200 px-2.5 py-1.5 grid grid-cols-2 gap-1.5 shrink-0">
      <button
        type="button"
        onClick={() => setSubTab('inspect')}
        className={`min-h-[38px] px-2.5 rounded-xl border text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors ${
          currentSubTab === 'inspect'
            ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 shadow-2xs'
            : 'bg-slate-50 border-slate-300 text-slate-700 hover:bg-amber-50'
        }`}
      >
        <IconInspectTool className="w-4 h-4 shrink-0" />
        <span>検測（設計比較）</span>
      </button>
      <button
        type="button"
        onClick={() => setSubTab('tie')}
        className={`min-h-[38px] px-2.5 rounded-xl border text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors ${
          currentSubTab === 'tie'
            ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 shadow-2xs'
            : 'bg-slate-50 border-slate-300 text-slate-700 hover:bg-amber-50'
        }`}
      >
        <IconTieTool className="w-4 h-4 shrink-0" />
        <span>辺長観測（対辺）</span>
      </button>
    </div>
  );

  if (currentSubTab === 'tie') {
    return (
      <div className="h-full flex flex-col bg-[#F8FAFC] text-slate-900">
        {primarySwitcher}
        <div className="flex-1 min-h-0">
          <TieDistancePanel
            station={station}
            telemetry={telemetry}
            scaleFactor={scaleFactor}
            selectedPrism={selectedPrism}
            ht={ht}
            tieHistory={tieHistory}
            soundSettings={soundSettings}
            curvatureRefraction={curvatureRefraction}
            onMeasureSingle={onMeasureSingle}
            onCancelMeasure={onCancelMeasure}
            onSaveTieRecord={onSaveTieRecord}
            onOpenStationSetup={onOpenStationSetup}
          />
        </div>
      </div>
    );
  }

  const isStationReady = Boolean(station.isOriented && station.setupConfirmed !== false);

  return (
    <div className="h-full flex flex-col justify-between bg-[#F8FAFC] text-slate-900">
      {primarySwitcher}
      {/* Top Mode Switcher + Tolerance */}
      <div className="bg-white border-b border-slate-200 px-2.5 py-2 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex gap-1 bg-slate-100 p-0.5 rounded-lg border border-slate-300">
          {(
            [
              {id: 'two_pt', label: '2点観測', icon: <IconInspectTool className="w-4 h-4 shrink-0" />},
              {id: 'tape', label: 'テープ観測', icon: <IconTieTool className="w-4 h-4 shrink-0" />},
              {id: 'from_station', label: '器械点から', icon: <IconStationSetupIllust className="w-4 h-4 shrink-0" />},
            ] as const
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => {
                setInspectMode(m.id);
                setObsA(null);
                setObsB(null);
              }}
              className={`min-h-[34px] px-2.5 rounded-md text-xs font-extrabold flex items-center gap-1 ${
                inspectMode === m.id ? 'bg-[#FACC15] border border-[#CA8A04] text-slate-950 shadow-sm' : 'text-slate-700'
              }`}
            >
              {m.icon}
              <span>{m.label}</span>
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1 text-xs">
          <span className="text-slate-500 font-bold">許容: ±</span>
          <input
            type="number"
            value={toleranceMm}
            onChange={(e) => setToleranceMm(Math.max(1, Number(e.target.value) || 10))}
            className="w-12 h-8 px-1 text-center rounded-lg bg-slate-50 border border-slate-300 font-mono font-bold text-slate-900"
          />
          <span className="text-slate-500">mm</span>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {!isStationReady && (
          <div className="rounded-xl bg-amber-100 border-2 border-amber-400 px-3 py-2 flex items-center justify-between gap-2 text-xs text-amber-950">
            <div className="flex items-center gap-1.5 font-extrabold min-w-0">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
              <span>器械点が設定されていません。観測前に器械設置を行ってください</span>
            </div>
            {onOpenStationSetup && (
              <button
                type="button"
                onClick={onOpenStationSetup}
                className="min-h-[30px] px-2.5 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 text-[11px] font-extrabold shrink-0 whitespace-nowrap"
              >
                器械設置へ
              </button>
            )}
          </div>
        )}
        {obsError && (
          <div className="rounded-lg bg-red-50 border border-red-300 px-3 py-2 text-xs font-bold text-red-800">
            {obsError}
          </div>
        )}
        {/* 始点 / 終点 Point Cards */}
        <div className="rounded-xl bg-white border border-slate-200 p-3 space-y-2.5 shadow-2xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-bold text-slate-700">
                  {inspectMode === 'from_station' ? '目標点' : '始点 (P1)'}
                </span>
                {inspectMode !== 'tape' && (
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                      obsA
                        ? 'bg-emerald-50 border border-emerald-200 text-emerald-700'
                        : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    {obsA ? '済' : '未'}
                  </span>
                )}
              </div>
              <select
                value={ptAId}
                onChange={(e) => {
                  setPtAId(e.target.value);
                  setObsA(null);
                }}
                className="w-full h-10 px-2 rounded-lg bg-slate-50 border border-slate-300 text-slate-900 font-bold"
              >
                {points.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.code})
                  </option>
                ))}
              </select>
            </div>

            {inspectMode !== 'from_station' && (
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-700">終点 (P2)</span>
                  {inspectMode === 'two_pt' && (
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                        obsB
                          ? 'bg-emerald-50 border border-emerald-200 text-emerald-700'
                          : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      {obsB ? '済' : '未'}
                    </span>
                  )}
                </div>
                <select
                  value={ptBId}
                  onChange={(e) => {
                    setPtBId(e.target.value);
                    setObsB(null);
                  }}
                  className="w-full h-10 px-2 rounded-lg bg-slate-50 border border-slate-300 text-slate-900 font-bold"
                >
                  {points.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.code})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {inspectMode === 'tape' && (
            <div className="flex items-center gap-2 pt-1">
              <label className="text-xs font-bold text-slate-700 shrink-0">テープ実測長 (m)</label>
              <input
                type="number"
                step="0.001"
                placeholder="例: 12.345"
                value={tapeInput}
                onChange={(e) => setTapeInput(e.target.value)}
                className="flex-1 h-10 px-2.5 rounded-lg bg-slate-50 border border-slate-300 font-mono text-sm font-bold text-slate-900 text-right"
              />
            </div>
          )}
        </div>

        {/* White High-Contrast Geometric Preview Canvas + Bottom Readout Strip */}
        <div className="rounded-xl overflow-hidden border border-slate-200 bg-white text-slate-900 shadow-2xs">
          <div className="h-[145px] relative">
            <svg viewBox="0 0 320 140" className="w-full h-full">
              <rect x="0" y="0" width="320" height="140" fill="#FFFFFF" />
              <line x1="70" y1="90" x2="250" y2="55" stroke="#CA8A04" strokeWidth="3" strokeDasharray="6 4" />
              {/* Start Point */}
              <circle cx="70" cy="90" r="8" fill={obsA ? '#16A34A' : '#0F172A'} />
              <text x="70" y="114" textAnchor="middle" fontSize="11" fontWeight="800" fill="#0F172A">
                {inspectMode === 'from_station' ? station.stationName : ptA?.name ?? 'P1'}
              </text>
              {/* End Point */}
              <circle cx="250" cy="55" r="8" fill={obsB || (inspectMode === 'from_station' && obsA) ? '#16A34A' : '#DC2626'} />
              <text x="250" y="38" textAnchor="middle" fontSize="11" fontWeight="800" fill="#0F172A">
                {inspectMode === 'from_station' ? ptA?.name ?? 'Target' : ptB?.name ?? 'P2'}
              </text>
              {/* Mid label */}
              {coordEdge && (
                <g transform="translate(160, 62)">
                  <rect x="-48" y="-12" width="96" height="20" rx="5" fill="#FEF9C3" stroke="#CA8A04" />
                  <text x="0" y="2" textAnchor="middle" fontSize="11" fontWeight="800" fill="#92400E" className="font-mono">
                    設計 {coordEdge.hd.toFixed(3)}m
                  </text>
                </g>
              )}
            </svg>
          </div>
          <div className="bg-slate-50 text-slate-900 px-3 py-2 grid grid-cols-3 gap-2 text-center font-mono text-xs tabular-nums border-t border-slate-200">
            <div>
              <div className="font-sans text-[10px] text-slate-500 font-bold">水平距離</div>
              <div className="font-extrabold text-[#B45309]">
                {measInfo ? `${measInfo.hd.toFixed(4)}m` : '--'}
              </div>
            </div>
            <div>
              <div className="font-sans text-[10px] text-slate-500 font-bold">高低差</div>
              <div className="font-extrabold text-slate-900">
                {measInfo ? `${measInfo.dz >= 0 ? '+' : ''}${measInfo.dz.toFixed(3)}m` : '--'}
              </div>
            </div>
            <div>
              <div className="font-sans text-[10px] text-slate-500 font-bold">較差</div>
              <div
                className={`font-extrabold ${
                  diffMm === null ? 'text-slate-400' : isPassed ? 'text-emerald-600' : 'text-red-600'
                }`}
              >
                {diffMm !== null ? `${diffMm >= 0 ? '+' : ''}${diffMm.toFixed(1)}mm` : '--'}
              </div>
            </div>
          </div>
        </div>

        {/* History Card */}
        <div className="rounded-xl bg-white border border-slate-200 overflow-hidden shadow-2xs">
          <div className="px-3 py-2 border-b border-slate-200 bg-slate-50 flex items-center justify-between text-xs">
            <span className="font-bold text-slate-800 flex items-center gap-1.5">
              <Ruler className="w-3.5 h-3.5 text-[#B45309]" />
              <span>検測結果履歴</span>
            </span>
            <span className="text-slate-500 font-mono">{inspections.length}件</span>
          </div>
          {inspections.length === 0 ? (
            <div className="p-4 text-center text-xs text-slate-500">
              始点・終点を観測すると設計辺長との較差を判定し記録できます
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {inspections.map((rec) => (
                <div
                  key={rec.id}
                  className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <div className="font-bold text-slate-900">
                      {rec.pointAName} — {rec.pointBName}{' '}
                      <span className={rec.passed ? 'text-emerald-600' : 'text-red-600'}>
                        ({rec.passed ? 'OK' : '超過'})
                      </span>
                    </div>
                    <div className="font-mono tabular-nums text-[11px] text-slate-500">
                      設計 {rec.coordDist.toFixed(3)}m · 実測 {rec.measuredDist.toFixed(3)}m · 較差{' '}
                      {rec.diffMm >= 0 ? '+' : ''}
                      {rec.diffMm.toFixed(1)}mm
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDeleteInspection(rec.id)}
                    aria-label="検測履歴を削除"
                    className="min-w-[36px] min-h-[36px] flex items-center justify-center text-slate-400 hover:text-red-600"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Bottom Action Strip */}
      <div className="bg-white border-t border-slate-200 px-2 py-1.5 flex items-center gap-1.5 shrink-0">
        {onOpenStationSetup && (
          <button
            type="button"
            onClick={onOpenStationSetup}
            className="min-h-[44px] px-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 text-xs font-bold flex items-center gap-1 shrink-0"
          >
            <Compass className="w-3.5 h-3.5 text-[#B45309]" />
            <span>設置</span>
          </button>
        )}

        {telemetry.isMeasuring && inspectMode !== 'tape' ? (
          <button
            type="button"
            onClick={() => onCancelMeasure?.()}
            className="flex-1 min-h-[44px] rounded-xl bg-red-600 hover:bg-red-700 border border-red-800 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-sm"
          >
            <X className="w-4 h-4" />
            <span>観測中止</span>
          </button>
        ) : (
          <>
            {inspectMode !== 'tape' && (
              <button
                type="button"
                disabled={!ptA}
                onClick={() => measurePoint('A')}
                className="flex-1 min-h-[44px] rounded-xl bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] disabled:opacity-50 text-slate-950 text-xs font-extrabold flex items-center justify-center gap-1"
              >
                <Crosshair className="w-3.5 h-3.5" />
                <span>{inspectMode === 'from_station' ? '目標観測' : '始点観測'}</span>
              </button>
            )}

            {inspectMode === 'two_pt' && (
              <button
                type="button"
                disabled={!ptB}
                onClick={() => measurePoint('B')}
                className="flex-1 min-h-[44px] rounded-xl bg-[#EA580C] hover:bg-[#C2410C] disabled:opacity-50 text-white text-xs font-extrabold flex items-center justify-center gap-1"
              >
                <Crosshair className="w-3.5 h-3.5" />
                <span>終点観測</span>
              </button>
            )}
          </>
        )}

        <button
          type="button"
          disabled={diffMm === null}
          onClick={() => setShowConfirmModal(true)}
          className="min-h-[44px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white text-xs font-extrabold shrink-0"
        >
          確認・保存
        </button>
      </div>

      {/* 確認 Dialog */}
      {showConfirmModal && diffMm !== null && coordEdge && measInfo && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 flex items-center justify-center p-4"
          onClick={() => setShowConfirmModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xs rounded-xl bg-white text-slate-900 border border-slate-200 shadow-2xl overflow-hidden"
          >
            <div className="bg-slate-50 border-b border-slate-200 px-4 py-3 font-bold text-sm text-slate-900">
              検測結果 確認
            </div>
            <div className="p-4 space-y-2.5 text-xs font-mono tabular-nums">
              <div className="flex justify-between">
                <span className="font-sans text-slate-500 font-bold">設計辺長</span>
                <span className="font-bold text-slate-900">{coordEdge.hd.toFixed(4)} m</span>
              </div>
              <div className="flex justify-between">
                <span className="font-sans text-slate-500 font-bold">実測辺長</span>
                <span className="font-bold text-slate-900">{measInfo.hd.toFixed(4)} m</span>
              </div>
              <div className="flex justify-between">
                <span className="font-sans text-slate-500 font-bold">較差 / 許容範囲</span>
                <span className={`font-extrabold flex items-center gap-1 ${isPassed ? 'text-emerald-600' : 'text-red-600'}`}>
                  {isPassed ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertTriangle className="w-3.5 h-3.5" />}
                  <span>
                    {diffMm >= 0 ? '+' : ''}
                    {diffMm.toFixed(1)}mm / ±{toleranceMm}mm
                  </span>
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 pt-2 font-sans">
                <button
                  type="button"
                  onClick={() => setShowConfirmModal(false)}
                  className="min-h-[42px] rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 font-bold"
                >
                  再観測
                </button>
                <button
                  type="button"
                  onClick={handleRecord}
                  className="min-h-[42px] rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold"
                >
                  OK (保存)
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
