import React, {useEffect, useMemo, useState} from 'react';
import {
  Calculator,
  CheckCircle2,
  ChevronLeft,
  Download,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  RawObservation,
  SurveyPoint,
  TraverseCalculatedPoint,
  TraverseLegInput,
  TraverseMethod,
  TraverseRecord,
} from '../types/survey';
import {
  calcAzimuthAndDist,
  degToRad,
  formatDMS,
  normalizeRad,
  radToArcSec,
  radToDeg,
  signedAngleDiffRad,
} from '../utils/surveyMath';
import {triggerFileDownload} from '../utils/simaExchange';
import {
  IconTravClosed,
  IconTravConnecting,
  IconTravOpen,
  IconTravRadial,
  IconTravThreePoint,
  IconTravTwoPoint,
} from './SokurimoIcons';

interface TraversePanelProps {
  points: SurveyPoint[];
  observations: RawObservation[];
  history: TraverseRecord[];
  scaleFactor: number;
  onRegisterCalculatedPoints: (
    pts: Array<Omit<SurveyPoint, 'id' | 'createdAt'>>,
    record: TraverseRecord
  ) => void;
}

const METHOD_META: Array<{
  id: TraverseMethod;
  label: string;
  desc: string;
  renderIcon: () => React.ReactNode;
}> = [
  {
    id: 'closed',
    label: '閉合',
    desc: '既知点から出発し出発点へ閉合調整',
    renderIcon: () => <IconTravClosed className="w-11 h-11" />,
  },
  {
    id: 'open',
    label: '開放',
    desc: '新点へ順次展開（調整なし）',
    renderIcon: () => <IconTravOpen className="w-11 h-11" />,
  },
  {
    id: 'connecting',
    label: '結合',
    desc: '既知点から別の既知点へ結合配賦',
    renderIcon: () => <IconTravConnecting className="w-11 h-11" />,
  },
  {
    id: 'two_point',
    label: '2点結合',
    desc: '2既知点間の方向・距離結合',
    renderIcon: () => <IconTravTwoPoint className="w-11 h-11" />,
  },
  {
    id: 'three_point',
    label: '3点結合',
    desc: '3既知点ネットワーク結合計算',
    renderIcon: () => <IconTravThreePoint className="w-11 h-11" />,
  },
  {
    id: 'radial',
    label: '放射座標',
    desc: '観測点から複数新点を一括放射展開',
    renderIcon: () => <IconTravRadial className="w-11 h-11" />,
  },
];

export const TraversePanel: React.FC<TraversePanelProps> = ({
  points,
  observations,
  history,
  scaleFactor: defaultScale,
  onRegisterCalculatedPoints,
}) => {
  const [selectedMethod, setSelectedMethod] = useState<TraverseMethod | null>(null);
  const [startPtId, setStartPtId] = useState<string>(points[0]?.id ?? '');
  const [bsPtId, setBsPtId] = useState<string>(points[1]?.id ?? points[0]?.id ?? '');
  const [endPtId, setEndPtId] = useState<string>(
    points[2]?.id ?? points[1]?.id ?? points[0]?.id ?? ''
  );
  const [thirdPtId, setThirdPtId] = useState<string>(
    points[2]?.id ?? points[0]?.id ?? ''
  );
  const [startHOverride, setStartHOverride] = useState<string>(
    points[0] ? points[0].z.toFixed(3) : ''
  );
  const [scaleInput, setScaleInput] = useState<string>(defaultScale.toFixed(6));
  const [adjustmentMode, setAdjustmentMode] = useState<'compass' | 'transit'>('compass');
  const [distributeAngleError, setDistributeAngleError] = useState<boolean>(true);
  const [closingBsPtId, setClosingBsPtId] = useState<string>('__NONE__');
  const [useClosedClosingAngle, setUseClosedClosingAngle] = useState<boolean>(false);
  const [closedAngleDeg, setClosedAngleDeg] = useState<number>(0);
  const [closedAngleMin, setClosedAngleMin] = useState<number>(0);
  const [closedAngleSec, setClosedAngleSec] = useState<number>(0);
  const [legs, setLegs] = useState<TraverseLegInput[]>([
    {id: 'leg_1', toName: 'TR-1', haDeg: 95, haMin: 12, haSec: 30, hd: 22.5, vd: 0.12},
    {id: 'leg_2', toName: 'TR-2', haDeg: 112, haMin: 40, haSec: 15, hd: 25.0, vd: -0.08},
  ]);
  const [computed, setComputed] = useState<TraverseRecord | null>(null);
  const [registeredNotice, setRegisteredNotice] = useState<string | null>(null);
  const [calcError, setCalcError] = useState<string | null>(null);

  useEffect(() => {
    setScaleInput(defaultScale.toFixed(6));
  }, [defaultScale]);

  // Keep selected point IDs synchronized whenever job or imported points change
  useEffect(() => {
    if (points.length === 0) {
      setStartPtId('');
      setBsPtId('');
      setEndPtId('');
      setThirdPtId('');
      return;
    }
    if (!points.some((p) => p.id === startPtId)) {
      setStartPtId(points[0].id);
      setStartHOverride(points[0].z.toFixed(3));
    }
    if (!points.some((p) => p.id === bsPtId)) {
      setBsPtId((points[1] ?? points[0]).id);
    }
    if (!points.some((p) => p.id === endPtId)) {
      setEndPtId((points[2] ?? points[1] ?? points[0]).id);
    }
    if (!points.some((p) => p.id === thirdPtId)) {
      setThirdPtId((points[2] ?? points[0]).id);
    }
  }, [points, startPtId, bsPtId, endPtId, thirdPtId]);

  const startPt = points.find((p) => p.id === startPtId) ?? points[0] ?? null;
  const bsPt =
    bsPtId === '__AUTO__'
      ? null
      : points.find((p) => p.id === bsPtId) ?? points[1] ?? startPt;
  const endPt = points.find((p) => p.id === endPtId) ?? points[1] ?? startPt;
  const thirdPt = points.find((p) => p.id === thirdPtId) ?? null;

  const initialAzRad = useMemo(() => {
    if (!startPt || !bsPt || startPt.id === bsPt.id) return 0;
    return calcAzimuthAndDist(startPt.x, startPt.y, startPt.z, bsPt.x, bsPt.y, bsPt.z)
      .azimuthRad;
  }, [startPt, bsPt]);

  const addLeg = () => {
    const n = legs.length + 1;
    setLegs((prev) => [
      ...prev,
      {
        id: `leg_${Date.now()}_${n}`,
        toName: `TR-${n}`,
        haDeg: 90,
        haMin: 0,
        haSec: 0,
        hd: 20,
        vd: 0,
      },
    ]);
  };

  const updateLeg = (id: string, patch: Partial<TraverseLegInput>) => {
    setLegs((prev) => prev.map((l) => (l.id === id ? {...l, ...patch} : l)));
  };

  const fillLegFromObs = (legId: string, obs: RawObservation) => {
    const degFloat = radToDeg(normalizeRad(obs.haRad));
    const totalSec = Math.round(degFloat * 3600);
    const d = Math.floor(totalSec / 3600) % 360;
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    updateLeg(legId, {
      toName: obs.targetName,
      haDeg: d,
      haMin: m,
      haSec: s,
      hd: Number(obs.hd.toFixed(4)),
      vd: Number(obs.vd.toFixed(4)),
    });
  };

  const runCalculation = () => {
    setCalcError(null);
    if (!startPt || legs.length === 0 || !selectedMethod) {
      setCalcError('始点と1本以上の路線入力が必要です');
      return;
    }

    const sf = parseFloat(scaleInput) || 1.0;
    const parsedStartH = startHOverride.trim() === '' ? NaN : parseFloat(startHOverride);
    const hasValidStartH = !Number.isNaN(parsedStartH);
    const baseZ = hasValidStartH ? parsedStartH : startPt.z;

    const useTwoPtAutoAzimuth =
      selectedMethod === 'two_point' &&
      endPt &&
      endPt.id !== startPt.id &&
      (!bsPt || bsPt.id === startPt.id);

    const closingBsPt =
      closingBsPtId !== '__NONE__' ? points.find((p) => p.id === closingBsPtId) ?? null : null;

    // Optional closing azimuth check for closed (only when user inputs closing angle back to BS at ST) or connecting with closing backsight
    let targetClosingAzRad: number | null = null;
    if (!useTwoPtAutoAzimuth) {
      if (selectedMethod === 'closed' && useClosedClosingAngle) {
        targetClosingAzRad = initialAzRad;
      } else if (
        (selectedMethod === 'connecting' || selectedMethod === 'three_point') &&
        endPt &&
        closingBsPt &&
        closingBsPt.id !== endPt.id
      ) {
        targetClosingAzRad = calcAzimuthAndDist(
          endPt.x,
          endPt.y,
          endPt.z,
          closingBsPt.x,
          closingBsPt.y,
          closingBsPt.z
        ).azimuthRad;
      }
    }

    const computeAngularError = (azStartRad: number) => {
      if (targetClosingAzRad === null || legs.length === 0) return {misclosureSec: 0, perLegCorrRad: 0};
      let prevAz = normalizeRad(azStartRad + Math.PI);
      let lastAz = azStartRad;
      for (let i = 0; i < legs.length; i++) {
        const turnRad = degToRad(legs[i].haDeg + legs[i].haMin / 60 + legs[i].haSec / 3600);
        lastAz =
          i === 0
            ? normalizeRad(azStartRad + turnRad)
            : normalizeRad(prevAz + Math.PI + turnRad);
        prevAz = lastAz;
      }
      // For a closed loop returning to ST, lastAz is (P_last -> ST). Turning the measured
      // closing angle at ST from P_last to BS yields (lastAz + PI + closingAngle) == initialAz.
      const observedClosingAz =
        selectedMethod === 'closed'
          ? normalizeRad(
              lastAz +
                Math.PI +
                degToRad(closedAngleDeg + closedAngleMin / 60 + closedAngleSec / 3600)
            )
          : lastAz;
      const angleStationCount = selectedMethod === 'closed' ? legs.length + 1 : legs.length;
      const diffRad = signedAngleDiffRad(observedClosingAz, targetClosingAzRad);
      return {
        misclosureSec: Math.round(radToArcSec(diffRad) * 10) / 10,
        perLegCorrRad: distributeAngleError ? -diffRad / angleStationCount : 0,
      };
    };

    const runForward = (azStartRad: number, perLegAngleCorrRad: number) => {
      let curX = startPt.x;
      let curY = startPt.y;
      let curZ = baseZ;
      let prevAz = normalizeRad(azStartRad + Math.PI);
      let totalLen = 0;
      let sumAbsDx = 0;
      let sumAbsDy = 0;

      const list: Array<{
        name: string;
        az: number;
        dx: number;
        dy: number;
        rawX: number;
        rawY: number;
        rawZ: number;
        hd: number;
      }> = [];

      for (let i = 0; i < legs.length; i++) {
        const leg = legs[i];
        const clockwiseTurnRad = degToRad(
          leg.haDeg + leg.haMin / 60 + leg.haSec / 3600
        );
        const az =
          selectedMethod === 'radial'
            ? normalizeRad(azStartRad + clockwiseTurnRad)
            : i === 0
            ? normalizeRad(azStartRad + clockwiseTurnRad + perLegAngleCorrRad)
            : normalizeRad(prevAz + Math.PI + clockwiseTurnRad + perLegAngleCorrRad);

        const hdScaled = Math.max(0, leg.hd) * sf;
        totalLen += hdScaled;

        const ddx = hdScaled * Math.cos(az);
        const ddy = hdScaled * Math.sin(az);
        sumAbsDx += Math.abs(ddx);
        sumAbsDy += Math.abs(ddy);

        const nx = selectedMethod === 'radial' ? startPt.x + ddx : curX + ddx;
        const ny = selectedMethod === 'radial' ? startPt.y + ddy : curY + ddy;
        const nz = selectedMethod === 'radial' ? baseZ + leg.vd : curZ + leg.vd;

        list.push({
          name: leg.toName || `TR-${i + 1}`,
          az,
          dx: ddx,
          dy: ddy,
          rawX: nx,
          rawY: ny,
          rawZ: nz,
          hd: hdScaled,
        });

        if (selectedMethod !== 'radial') {
          curX = nx;
          curY = ny;
          curZ = nz;
          prevAz = az;
        }
      }
      return {list, endX: curX, endY: curY, endZ: curZ, totalLen, sumAbsDx, sumAbsDy};
    };

    let effectiveStartAz = initialAzRad;
    const angInfo = computeAngularError(effectiveStartAz);
    let pass = runForward(effectiveStartAz, angInfo.perLegCorrRad);

    if (useTwoPtAutoAzimuth && endPt) {
      const targetChord = calcAzimuthAndDist(
        startPt.x,
        startPt.y,
        startPt.z,
        endPt.x,
        endPt.y,
        endPt.z
      );
      const rawChord = calcAzimuthAndDist(
        startPt.x,
        startPt.y,
        baseZ,
        pass.endX,
        pass.endY,
        pass.endZ
      );
      if (rawChord.hd > 1e-6 && targetChord.hd > 1e-6) {
        effectiveStartAz = normalizeRad(targetChord.azimuthRad - rawChord.azimuthRad);
        pass = runForward(effectiveStartAz, 0);
      }
    }

    const {list: rawResults, endX: curX, endY: curY, endZ: curZ, totalLen, sumAbsDx, sumAbsDy} = pass;

    let closureDx = 0;
    let closureDy = 0;
    let closureDz = 0;
    if (selectedMethod === 'closed') {
      closureDx = curX - startPt.x;
      closureDy = curY - startPt.y;
      closureDz = hasValidStartH ? curZ - baseZ : 0;
    } else if (
      (selectedMethod === 'connecting' ||
        selectedMethod === 'two_point' ||
        selectedMethod === 'three_point') &&
      endPt
    ) {
      closureDx = curX - endPt.x;
      closureDy = curY - endPt.y;
      closureDz = hasValidStartH ? curZ - endPt.z : 0;
    }

    const closureDist = Math.hypot(closureDx, closureDy);
    const ratio =
      closureDist > 1e-6 && totalLen > 0 ? Math.round(totalLen / closureDist) : 0;
    const closingRatioText =
      selectedMethod === 'open' || selectedMethod === 'radial'
        ? '補正なし'
        : closureDist <= 1e-5
        ? '完全閉合'
        : `1 / ${ratio.toLocaleString()}`;

    let cumDist = 0;
    let cumAbsDx = 0;
    let cumAbsDy = 0;
    const isAdjustedMode = selectedMethod !== 'open' && selectedMethod !== 'radial' && totalLen > 0;
    const adjustedPoints: TraverseCalculatedPoint[] = rawResults.map((r) => {
      cumDist += r.hd;
      cumAbsDx += Math.abs(r.dx);
      cumAbsDy += Math.abs(r.dy);
      const weightX = !isAdjustedMode
        ? 0
        : adjustmentMode === 'transit' && sumAbsDx > 1e-6
        ? cumAbsDx / sumAbsDx
        : cumDist / totalLen;
      const weightY = !isAdjustedMode
        ? 0
        : adjustmentMode === 'transit' && sumAbsDy > 1e-6
        ? cumAbsDy / sumAbsDy
        : cumDist / totalLen;
      const weightZ = !isAdjustedMode ? 0 : cumDist / totalLen;
      return {
        name: r.name,
        azimuthRad: r.az,
        rawX: r.rawX,
        rawY: r.rawY,
        rawZ: r.rawZ,
        adjX: r.rawX - closureDx * weightX,
        adjY: r.rawY - closureDy * weightY,
        adjZ: hasValidStartH ? r.rawZ - closureDz * weightZ : 0,
        hd: r.hd,
      };
    });

    // Optional 3rd known point residual check for 3点結合
    let thirdPointCheck: TraverseRecord['thirdPointCheck'] | undefined;
    if (selectedMethod === 'three_point' && thirdPt && adjustedPoints.length > 0) {
      const matched =
        adjustedPoints.find((p) => p.name === thirdPt.name) ??
        adjustedPoints.reduce((best, cur) =>
          Math.hypot(cur.adjX - thirdPt.x, cur.adjY - thirdPt.y) <
          Math.hypot(best.adjX - thirdPt.x, best.adjY - thirdPt.y)
            ? cur
            : best
        );
      const dX = matched.adjX - thirdPt.x;
      const dY = matched.adjY - thirdPt.y;
      thirdPointCheck = {
        name: `${thirdPt.name} (対 ${matched.name})`,
        dX,
        dY,
        distMm: Math.round(Math.hypot(dX, dY) * 1000 * 10) / 10,
      };
    }

    const record: TraverseRecord = {
      id: `trav_${Date.now()}`,
      method: selectedMethod,
      startPointName: startPt.name,
      backsightName: useTwoPtAutoAzimuth
        ? `${endPt?.name ?? ''}(2点結合方位)`
        : bsPt?.name ?? startPt.name,
      endPointName:
        selectedMethod === 'connecting' ||
        selectedMethod === 'two_point' ||
        selectedMethod === 'three_point'
          ? endPt?.name
          : undefined,
      closingRatioText,
      closureDx,
      closureDy,
      closureDist,
      totalLength: totalLen,
      scaleFactor: sf,
      adjustmentMode,
      angleMisclosureSec: targetClosingAzRad !== null ? angInfo.misclosureSec : undefined,
      angleAdjusted: targetClosingAzRad !== null && distributeAngleError,
      thirdPointCheck,
      points: adjustedPoints,
      createdAt: new Date().toLocaleString('ja-JP', {hour12: false}),
    };
    setComputed(record);
    setRegisteredNotice(null);
  };

  const exportTraverseReportCsv = (rec: TraverseRecord) => {
    const methodLabel = METHOD_META.find((m) => m.id === rec.method)?.label ?? rec.method;
    const lines = [
      `トラバース計算書,${methodLabel},作成日時,${rec.createdAt}`,
      `始点,${rec.startPointName},後視点,${rec.backsightName},終点,${rec.endPointName ?? '-'}`,
      `補正方式,${rec.adjustmentMode === 'transit' ? 'トランジット則' : 'コンパス則'},縮尺係数,${rec.scaleFactor},総路線長(m),${rec.totalLength.toFixed(4)}`,
      `閉合差ΔX(mm),${(rec.closureDx * 1000).toFixed(2)},閉合差ΔY(mm),${(rec.closureDy * 1000).toFixed(2)},合成閉合差(mm),${(rec.closureDist * 1000).toFixed(2)},閉合比,${rec.closingRatioText}`,
      ...(rec.angleMisclosureSec !== undefined
        ? [`角閉合差(秒),${rec.angleMisclosureSec},角度事前配賦,${rec.angleAdjusted ? 'あり' : 'なし'}`]
        : []),
      '',
      '点名,方向角,距離(m),生X(m),生Y(m),生Z(m),補正X(m),補正Y(m),補正Z(m)',
      ...rec.points.map(
        (p) =>
          `${p.name},${formatDMS(p.azimuthRad)},${p.hd.toFixed(4)},${p.rawX.toFixed(4)},${p.rawY.toFixed(4)},${p.rawZ.toFixed(4)},${p.adjX.toFixed(4)},${p.adjY.toFixed(4)},${p.adjZ.toFixed(4)}`
      ),
    ];
    triggerFileDownload(
      `traverse_${rec.startPointName}_${methodLabel}.csv`,
      '\uFEFF' + lines.join('\r\n'),
      'text/csv;charset=utf-8'
    );
  };

  if (!selectedMethod) {
    return (
      <div className="h-full flex flex-col bg-[#F8FAFC] text-slate-900">
        <div className="bg-white border-b border-slate-200 text-slate-900 px-3 py-2 flex items-center justify-between shrink-0 min-h-[44px]">
          <span className="text-base font-bold">トラバース計算</span>
          <span className="text-[11px] text-slate-500">計算種別を選択</span>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-4">
          <div className="grid grid-cols-3 gap-2.5">
            {METHOD_META.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  setSelectedMethod(m.id);
                  setComputed(null);
                  setRegisteredNotice(null);
                  setCalcError(null);
                }}
                className="min-h-[104px] rounded-2xl bg-white hover:bg-[#FEFCE8] border-2 border-slate-200 hover:border-[#CA8A04] p-2.5 flex flex-col items-center justify-center gap-2 shadow-sm active:scale-95 transition-all"
              >
                <div className="flex items-center justify-center">
                  {m.renderIcon()}
                </div>
                <span className="text-xs font-extrabold text-slate-900 whitespace-nowrap">
                  {m.label}
                </span>
              </button>
            ))}
          </div>

          <div className="bg-white rounded-lg border border-slate-300 p-3 space-y-2">
            <div className="text-xs font-bold text-slate-700 border-b border-slate-200 pb-1.5">
              計算履歴 ({history.length}件 · タップで結果再表示)
            </div>
            {history.length === 0 ? (
              <div className="py-4 text-center text-xs text-slate-500">
                保存されたトラバース計算履歴はまだありません
              </div>
            ) : (
              <div className="divide-y divide-slate-200">
                {history.map((h) => {
                  const label = METHOD_META.find((m) => m.id === h.method)?.label ?? h.method;
                  return (
                    <button
                      key={h.id}
                      type="button"
                      onClick={() => {
                        setSelectedMethod(h.method);
                        setComputed(h);
                        setRegisteredNotice('保存済みの計算履歴を表示しています');
                      }}
                      className="w-full py-2 text-left text-xs space-y-0.5 hover:bg-amber-50 px-1 rounded transition-colors"
                    >
                      <div className="flex items-center justify-between font-bold">
                        <span>
                          [{label}] {h.startPointName} → {h.points.length}点
                        </span>
                        <span className="font-mono text-[#92400E]">{h.closingRatioText}</span>
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 flex justify-between">
                        <span>
                          延長 {h.totalLength.toFixed(2)}m · 閉合差{' '}
                          {(h.closureDist * 1000).toFixed(1)}mm
                        </span>
                        <span>{h.createdAt}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  const activeMeta = METHOD_META.find((m) => m.id === selectedMethod)!;

  return (
    <div className="h-full flex flex-col bg-[#F8FAFC] text-slate-900">
      <div className="bg-white border-b border-slate-200 text-slate-900 px-3 py-2 flex items-center justify-between shrink-0 min-h-[44px]">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSelectedMethod(null)}
            className="min-h-[34px] px-2.5 rounded-lg bg-slate-100 border border-slate-300 text-slate-700 text-xs font-bold flex items-center gap-0.5"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>一覧</span>
          </button>
          <span className="text-sm sm:text-base font-bold">
            トラバース・{activeMeta.label}
          </span>
        </div>
        <span className="text-[10px] text-slate-500 hidden sm:inline">{activeMeta.desc}</span>
      </div>

      <div className="flex-1 overflow-y-auto p-2.5 space-y-2.5 text-xs">
        {points.length === 0 ? (
          <div className="bg-white rounded-lg border border-slate-300 p-4 text-center space-y-1">
            <div className="font-bold text-slate-700">既知座標がありません</div>
            <div className="text-[11px] text-slate-500">
              「データ閲覧」または「データ交換」から座標点を取り込んでください。
            </div>
          </div>
        ) : (
          <div className="bg-white rounded-xl border border-slate-300 p-3 space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">始点</label>
                <select
                  value={startPtId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setStartPtId(nextId);
                    const p = points.find((pt) => pt.id === nextId);
                    if (p) setStartHOverride(p.z.toFixed(3));
                  }}
                  className="w-full h-11 px-2.5 rounded-lg border border-slate-300 bg-slate-50 font-bold text-sm sm:text-xs"
                >
                  {points.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  {selectedMethod === 'two_point' ? '後視点 (2点のみ時は自動方位)' : '後視点'}
                </label>
                <select
                  value={bsPtId}
                  onChange={(e) => setBsPtId(e.target.value)}
                  className="w-full h-11 px-2.5 rounded-lg border border-slate-300 bg-slate-50 font-bold text-sm sm:text-xs"
                >
                  {selectedMethod === 'two_point' && (
                    <option value="__AUTO__">自動 (始点→終点結合方位)</option>
                  )}
                  {points.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {(selectedMethod === 'connecting' ||
                selectedMethod === 'two_point' ||
                selectedMethod === 'three_point') && (
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    終点 (結合先)
                  </label>
                  <select
                    value={endPtId}
                    onChange={(e) => setEndPtId(e.target.value)}
                    className="w-full h-11 px-2.5 rounded-lg border border-slate-300 bg-slate-50 font-bold text-sm sm:text-xs"
                  >
                    {points.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {selectedMethod === 'three_point' && (
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    第3既知点 (点検点)
                  </label>
                  <select
                    value={thirdPtId}
                    onChange={(e) => setThirdPtId(e.target.value)}
                    className="w-full h-11 px-2.5 rounded-lg border border-slate-300 bg-slate-50 font-bold text-sm sm:text-xs"
                  >
                    {points.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  始点H (空欄で高さ計算除外)
                </label>
                <input
                  type="number"
                  step="0.001"
                  placeholder="空欄可"
                  value={startHOverride}
                  onChange={(e) => setStartHOverride(e.target.value)}
                  className="w-full h-11 px-2.5 rounded-lg border border-slate-300 bg-slate-50 font-mono tabular-nums font-bold text-sm sm:text-xs"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">縮尺係数</label>
                <input
                  type="number"
                  step="0.00001"
                  value={scaleInput}
                  onChange={(e) => setScaleInput(e.target.value)}
                  className="w-full h-11 px-2.5 rounded-lg border border-slate-300 bg-slate-50 font-mono tabular-nums font-bold text-sm sm:text-xs"
                />
              </div>

              {(selectedMethod === 'connecting' || selectedMethod === 'three_point') && (
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    終点側 結合方位点 (角検査用)
                  </label>
                  <select
                    value={closingBsPtId}
                    onChange={(e) => setClosingBsPtId(e.target.value)}
                    className="w-full h-11 px-2.5 rounded-lg border border-slate-300 bg-slate-50 font-bold text-sm sm:text-xs"
                  >
                    <option value="__NONE__">指定なし (座標のみ配賦)</option>
                    {points.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {selectedMethod === 'closed' && (
                <div className="sm:col-span-2 rounded-lg border border-slate-200 bg-slate-50 p-2 space-y-1.5">
                  <label className="flex items-center gap-1.5 cursor-pointer text-[11px] font-bold text-slate-700">
                    <input
                      type="checkbox"
                      checked={useClosedClosingAngle}
                      onChange={(e) => setUseClosedClosingAngle(e.target.checked)}
                      className="w-3.5 h-3.5 accent-[#CA8A04]"
                    />
                    <span>始点復帰時の閉合角を入力して角閉合差点検 (最終点→始点→後視点)</span>
                  </label>
                  {useClosedClosingAngle && (
                    <div className="grid grid-cols-3 gap-1.5">
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          value={closedAngleDeg}
                          onChange={(e) => setClosedAngleDeg(parseInt(e.target.value, 10) || 0)}
                          className="w-full h-9 px-2 rounded border border-slate-300 bg-white font-mono text-xs font-bold text-right"
                        />
                        <span className="text-[11px] text-slate-500">°</span>
                      </div>
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          value={closedAngleMin}
                          onChange={(e) => setClosedAngleMin(parseInt(e.target.value, 10) || 0)}
                          className="w-full h-9 px-2 rounded border border-slate-300 bg-white font-mono text-xs font-bold text-right"
                        />
                        <span className="text-[11px] text-slate-500">′</span>
                      </div>
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          step="0.1"
                          value={closedAngleSec}
                          onChange={(e) => setClosedAngleSec(parseFloat(e.target.value) || 0)}
                          className="w-full h-9 px-2 rounded border border-slate-300 bg-white font-mono text-xs font-bold text-right"
                        />
                        <span className="text-[11px] text-slate-500">″</span>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {selectedMethod !== 'open' && selectedMethod !== 'radial' && (
              <div className="pt-2 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-1.5">
                  <span className="font-bold text-slate-600">補正法:</span>
                  <button
                    type="button"
                    onClick={() => setAdjustmentMode('compass')}
                    className={`min-h-[36px] px-2.5 rounded-lg font-bold border ${
                      adjustmentMode === 'compass'
                        ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 font-extrabold'
                        : 'bg-slate-50 border-slate-300 text-slate-700'
                    }`}
                  >
                    コンパス則
                  </button>
                  <button
                    type="button"
                    onClick={() => setAdjustmentMode('transit')}
                    className={`min-h-[36px] px-2.5 rounded-lg font-bold border ${
                      adjustmentMode === 'transit'
                        ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 font-extrabold'
                        : 'bg-slate-50 border-slate-300 text-slate-700'
                    }`}
                  >
                    トランジット則
                  </button>
                </div>
                <label className="flex items-center gap-1 cursor-pointer font-bold text-slate-700">
                  <input
                    type="checkbox"
                    checked={distributeAngleError}
                    onChange={(e) => setDistributeAngleError(e.target.checked)}
                    className="w-3.5 h-3.5 accent-[#CA8A04]"
                  />
                  <span>角誤差均等配賦</span>
                </label>
              </div>
            )}

            <div className="text-[11px] font-mono text-slate-500">
              基準方向角:{' '}
              {bsPtId === '__AUTO__' && startPt && endPt
                ? `${formatDMS(
                    calcAzimuthAndDist(
                      startPt.x,
                      startPt.y,
                      startPt.z,
                      endPt.x,
                      endPt.y,
                      endPt.z
                    ).azimuthRad
                  )} (2点結合)`
                : formatDMS(initialAzRad)}
            </div>
          </div>
        )}

        {/* Sequential Legs Input */}
        <div className="bg-white rounded-xl border border-slate-300 p-3 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="font-bold text-slate-700">
              {selectedMethod === 'radial' ? '放射観測点データ' : '路線測角・測距入力'}
            </span>
            <button
              type="button"
              onClick={addLeg}
              className="min-h-[38px] px-3 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 text-xs font-extrabold flex items-center gap-1"
            >
              <Plus className="w-4 h-4" />
              <span>測点追加</span>
            </button>
          </div>

          <div className="space-y-2.5">
            {legs.map((leg, idx) => (
              <div
                key={leg.id}
                className="p-2.5 rounded-xl border border-slate-200 bg-slate-50 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 flex-1 min-w-0">
                    <span className="font-mono font-bold text-slate-500">#{idx + 1}</span>
                    <input
                      type="text"
                      value={leg.toName}
                      onChange={(e) => updateLeg(leg.id, {toName: e.target.value})}
                      placeholder="次点名"
                      className="flex-1 min-w-0 h-10 px-2.5 rounded-lg border border-slate-300 bg-white font-mono font-bold text-sm sm:text-xs"
                    />
                  </div>
                  {observations.length > 0 && (
                    <select
                      defaultValue=""
                      onChange={(e) => {
                        const found = observations.find((o) => o.id === e.target.value);
                        if (found) fillLegFromObs(leg.id, found);
                      }}
                      className="h-10 px-2 rounded-lg border border-[#CA8A04] text-[#92400E] bg-amber-50 text-[11px] font-bold max-w-[120px] sm:max-w-none"
                    >
                      <option value="">観測呼出</option>
                      {observations.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.targetName} (HD {o.hd.toFixed(2)})
                        </option>
                      ))}
                    </select>
                  )}
                  <button
                    type="button"
                    onClick={() => setLegs((prev) => prev.filter((l) => l.id !== leg.id))}
                    className="min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-400 hover:text-red-600 rounded-lg"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-6 sm:grid-cols-5 gap-1.5">
                  <div className="col-span-2 sm:col-span-1">
                    <label className="block text-[10px] text-slate-500">度</label>
                    <input
                      type="number"
                      value={leg.haDeg}
                      onChange={(e) =>
                        updateLeg(leg.id, {haDeg: parseInt(e.target.value, 10) || 0})
                      }
                      className="w-full h-10 px-1.5 rounded-lg border border-slate-300 bg-white font-mono tabular-nums text-center font-bold text-sm sm:text-xs"
                    />
                  </div>
                  <div className="col-span-2 sm:col-span-1">
                    <label className="block text-[10px] text-slate-500">分</label>
                    <input
                      type="number"
                      value={leg.haMin}
                      onChange={(e) =>
                        updateLeg(leg.id, {haMin: parseInt(e.target.value, 10) || 0})
                      }
                      className="w-full h-10 px-1.5 rounded-lg border border-slate-300 bg-white font-mono tabular-nums text-center font-bold text-sm sm:text-xs"
                    />
                  </div>
                  <div className="col-span-2 sm:col-span-1">
                    <label className="block text-[10px] text-slate-500">秒</label>
                    <input
                      type="number"
                      value={leg.haSec}
                      onChange={(e) =>
                        updateLeg(leg.id, {haSec: parseFloat(e.target.value) || 0})
                      }
                      className="w-full h-10 px-1.5 rounded-lg border border-slate-300 bg-white font-mono tabular-nums text-center font-bold text-sm sm:text-xs"
                    />
                  </div>
                  <div className="col-span-3 sm:col-span-1">
                    <label className="block text-[10px] text-slate-500">HD(m)</label>
                    <input
                      type="number"
                      step="0.001"
                      value={leg.hd}
                      onChange={(e) =>
                        updateLeg(leg.id, {hd: parseFloat(e.target.value) || 0})
                      }
                      className="w-full h-10 px-2 rounded-lg border border-slate-300 bg-white font-mono tabular-nums text-right font-bold text-sm sm:text-xs"
                    />
                  </div>
                  <div className="col-span-3 sm:col-span-1">
                    <label className="block text-[10px] text-slate-500">高低(m)</label>
                    <input
                      type="number"
                      step="0.001"
                      value={leg.vd}
                      onChange={(e) =>
                        updateLeg(leg.id, {vd: parseFloat(e.target.value) || 0})
                      }
                      className="w-full h-10 px-2 rounded-lg border border-slate-300 bg-white font-mono tabular-nums text-right font-bold text-sm sm:text-xs"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>

          {calcError && (
            <div className="px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-red-700 font-bold">
              {calcError}
            </div>
          )}

          <button
            type="button"
            onClick={runCalculation}
            disabled={!startPt || legs.length === 0}
            className="w-full min-h-[48px] rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] disabled:opacity-50 text-slate-950 font-extrabold text-sm flex items-center justify-center gap-1.5 shadow"
          >
            <Calculator className="w-4 h-4" />
            <span>計算実行</span>
          </button>
        </div>

        {/* Computed Output */}
        {computed && (
          <div className="bg-white rounded-xl border border-slate-300 p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-1 border-b border-slate-200 pb-2">
              <span className="font-bold text-slate-800">計算結果 ({activeMeta.label})</span>
              <span className="font-mono tabular-nums font-bold text-[#92400E]">
                閉合精度: {computed.closingRatioText}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 p-2.5 rounded-lg bg-slate-50 font-mono tabular-nums text-xs">
              <div>
                <div className="text-[11px] text-slate-500">総距離</div>
                <div className="font-bold">{computed.totalLength.toFixed(3)} m</div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">閉合差 ΔX/ΔY</div>
                <div className="font-bold">
                  {(computed.closureDx * 1000).toFixed(1)} /{' '}
                  {(computed.closureDy * 1000).toFixed(1)}mm
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">合成誤差</div>
                <div className="font-bold">{(computed.closureDist * 1000).toFixed(1)} mm</div>
              </div>
            </div>

            {computed.angleMisclosureSec !== undefined && (
              <div className="px-2.5 py-2 rounded-lg bg-amber-50 border border-amber-200 font-mono tabular-nums text-[11px] flex flex-wrap items-center justify-between gap-1">
                <span>
                  角閉合差: {computed.angleMisclosureSec >= 0 ? '+' : ''}
                  {computed.angleMisclosureSec}″
                </span>
                <span
                  className={`font-bold ${
                    Math.abs(computed.angleMisclosureSec) <=
                    60 * Math.sqrt(Math.max(1, computed.points.length))
                      ? 'text-emerald-700'
                      : 'text-red-700'
                  }`}
                >
                  {computed.angleAdjusted ? '均等配賦済 · ' : ''}
                  {Math.abs(computed.angleMisclosureSec) <=
                  60 * Math.sqrt(Math.max(1, computed.points.length))
                    ? '4級基準点内'
                    : '角較差注意'}
                </span>
              </div>
            )}

            {computed.thirdPointCheck && (
              <div className="px-2.5 py-2 rounded-lg bg-amber-50 border border-amber-200 font-mono tabular-nums text-[11px] flex flex-wrap items-center justify-between gap-1">
                <span>第3点点検 ({computed.thirdPointCheck.name})</span>
                <span className="font-bold text-amber-900">
                  較差 {computed.thirdPointCheck.distMm} mm (ΔX{' '}
                  {(computed.thirdPointCheck.dX * 1000).toFixed(1)} / ΔY{' '}
                  {(computed.thirdPointCheck.dY * 1000).toFixed(1)})
                </span>
              </div>
            )}

            <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
              {computed.points.map((pt) => (
                <div
                  key={pt.name}
                  className="px-2.5 py-2 font-mono tabular-nums text-xs flex flex-col sm:flex-row sm:justify-between gap-0.5"
                >
                  <span className="font-bold text-slate-900">{pt.name}</span>
                  <span className="text-slate-700">
                    X {pt.adjX.toFixed(4)} · Y {pt.adjY.toFixed(4)} · Z {pt.adjZ.toFixed(3)}
                  </span>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => exportTraverseReportCsv(computed)}
                className="min-h-[46px] rounded-lg border border-[#CA8A04] bg-[#FEF9C3] hover:bg-[#FEF08A] text-[#92400E] font-bold text-xs flex items-center justify-center gap-1 whitespace-nowrap"
              >
                <Download className="w-4 h-4" />
                <span>計算書CSV</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onRegisterCalculatedPoints(
                    computed.points.map((p) => ({
                      name: p.name,
                      x: Number(p.adjX.toFixed(4)),
                      y: Number(p.adjY.toFixed(4)),
                      z: Number(p.adjZ.toFixed(4)),
                      code: `トラバース(${activeMeta.label})`,
                      type: 'control',
                    })),
                    computed
                  );
                  setRegisteredNotice(
                    `${computed.points.length}点の補正座標を現場に登録しました`
                  );
                }}
                className="sm:col-span-2 min-h-[46px] rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <Download className="w-4 h-4" />
                <span>補正座標を一括登録 & 履歴保存</span>
              </button>
            </div>

            {registeredNotice && (
              <div className="flex items-center gap-1.5 text-emerald-700 font-bold text-xs">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{registeredNotice}</span>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
