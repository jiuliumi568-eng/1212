import React, {useMemo, useState} from 'react';
import {AlertTriangle, CheckCircle2, Compass, RefreshCw, X} from 'lucide-react';
import {SurveyPoint} from '../types/survey';
import {RetroactiveStationEditParams, StationGroupSummary} from '../utils/stationGroups';
import {calcAzimuthAndDist, degToRad, formatDMS, radToDeg} from '../utils/surveyMath';

interface StationRetroactiveEditModalProps {
  group: StationGroupSummary;
  points: SurveyPoint[];
  coordDecimals: 3 | 4;
  onApply: (params: RetroactiveStationEditParams) => void;
  onClose: () => void;
}

export const StationRetroactiveEditModal: React.FC<StationRetroactiveEditModalProps> = ({
  group,
  points,
  coordDecimals,
  onApply,
  onClose,
}) => {
  const initialSetup = group.stationSetup;
  const matchedInitSt = points.find((p) => p.name === (initialSetup?.stationName ?? group.stationName));
  const matchedInitBs = points.find(
    (p) => p.name === (initialSetup?.backsightName ?? group.backsightName)
  );

  const [stSelectId, setStSelectId] = useState<string>(matchedInitSt?.id ?? '');
  const [stName, setStName] = useState<string>(
    initialSetup?.stationName || group.stationName || ''
  );
  const [stXStr, setStXStr] = useState<string>(
    String(initialSetup?.stationX ?? matchedInitSt?.x ?? 0)
  );
  const [stYStr, setStYStr] = useState<string>(
    String(initialSetup?.stationY ?? matchedInitSt?.y ?? 0)
  );
  const [stZStr, setStZStr] = useState<string>(
    String(initialSetup?.stationZ ?? matchedInitSt?.z ?? 0)
  );
  const [hiStr, setHiStr] = useState<string>(
    initialSetup?.hiUnset ? '0' : String(initialSetup?.hi ?? 1.5)
  );
  const [hiUnset, setHiUnset] = useState<boolean>(Boolean(initialSetup?.hiUnset));

  const initAzMode: 'from_backsight' | 'manual_azimuth' | 'keep_zero_offset' =
    !initialSetup?.backsightName ? 'manual_azimuth' : 'from_backsight';
  const [azimuthMode, setAzimuthMode] = useState<
    'from_backsight' | 'manual_azimuth' | 'keep_zero_offset'
  >(initAzMode);

  const [bsSelectId, setBsSelectId] = useState<string>(matchedInitBs?.id ?? '');
  const [bsName, setBsName] = useState<string>(
    initialSetup?.backsightName ?? group.backsightName ?? matchedInitBs?.name ?? ''
  );
  const [bsXStr, setBsXStr] = useState<string>(
    String(initialSetup?.backsightX ?? matchedInitBs?.x ?? 0)
  );
  const [bsYStr, setBsYStr] = useState<string>(
    String(initialSetup?.backsightY ?? matchedInitBs?.y ?? 0)
  );
  const [bsZStr, setBsZStr] = useState<string>(
    String(initialSetup?.backsightZ ?? matchedInitBs?.z ?? 0)
  );

  const initAzDegTotal = radToDeg(initialSetup?.backsightAzimuthRad ?? 0);
  const initTotalSec = Math.round(initAzDegTotal * 3600);
  const [azDeg, setAzDeg] = useState<string>(String(Math.floor(initTotalSec / 3600) % 360));
  const [azMin, setAzMin] = useState<string>(String(Math.floor((initTotalSec % 3600) / 60)));
  const [azSec, setAzSec] = useState<string>(String(initTotalSec % 60));

  const [recalculate, setRecalculate] = useState<boolean>(group.observations.length > 0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const stX = parseFloat(stXStr) || 0;
  const stY = parseFloat(stYStr) || 0;
  const stZ = parseFloat(stZStr) || 0;
  const bsX = parseFloat(bsXStr) || 0;
  const bsY = parseFloat(bsYStr) || 0;
  const bsZ = parseFloat(bsZStr) || 0;

  const previewAz = useMemo(() => {
    if (azimuthMode === 'manual_azimuth') {
      const degVal =
        (parseFloat(azDeg) || 0) + (parseFloat(azMin) || 0) / 60 + (parseFloat(azSec) || 0) / 3600;
      return {
        azimuthRad: degToRad(degVal),
        hd: null as number | null,
      };
    }
    if (azimuthMode === 'from_backsight') {
      const res = calcAzimuthAndDist(stX, stY, stZ, bsX, bsY, bsZ);
      return {
        azimuthRad: res.azimuthRad,
        hd: res.hd,
      };
    }
    return {
      azimuthRad: initialSetup?.backsightAzimuthRad ?? 0,
      hd: null as number | null,
    };
  }, [azimuthMode, azDeg, azMin, azSec, stX, stY, stZ, bsX, bsY, bsZ, initialSetup]);

  const handleSelectStationPoint = (id: string) => {
    setStSelectId(id);
    const pt = points.find((p) => p.id === id);
    if (!pt) return;
    setStName(pt.name);
    setStXStr(String(pt.x));
    setStYStr(String(pt.y));
    setStZStr(String(pt.z));
    setErrorMsg(null);
  };

  const handleSelectBacksightPoint = (id: string) => {
    setBsSelectId(id);
    const pt = points.find((p) => p.id === id);
    if (!pt) return;
    setBsName(pt.name);
    setBsXStr(String(pt.x));
    setBsYStr(String(pt.y));
    setBsZStr(String(pt.z));
    setErrorMsg(null);
  };

  const handleSubmit = () => {
    const trimmedSt = stName.trim();
    if (!trimmedSt) {
      setErrorMsg('器械点名を入力してください');
      return;
    }
    if (azimuthMode === 'from_backsight') {
      if (!bsName.trim()) {
        setErrorMsg('後視点を選択または入力してください');
        return;
      }
      if (Math.hypot(bsX - stX, bsY - stY) < 0.001) {
        setErrorMsg('器械点と後視点の座標が近すぎます（異なる点を選択してください）');
        return;
      }
    }
    onApply({
      groupKey: group.key,
      newStation: {
        name: trimmedSt,
        x: stX,
        y: stY,
        z: stZ,
        hi: hiUnset ? 0 : Math.max(0, parseFloat(hiStr) || 0),
        hiUnset,
      },
      newBacksight:
        azimuthMode === 'from_backsight'
          ? {
              name: bsName.trim(),
              x: bsX,
              y: bsY,
              z: bsZ,
            }
          : undefined,
      azimuthMode,
      manualAzimuthRad:
        azimuthMode === 'manual_azimuth' ? previewAz.azimuthRad : undefined,
      recalculate,
    });
  };

  return (
    <div
      className="fixed inset-0 z-[60] bg-slate-900/60 flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg max-h-[92dvh] flex flex-col rounded-2xl bg-white text-slate-950 border-2 border-[#EAB308] shadow-2xl overflow-hidden"
      >
        <div className="bg-gradient-to-r from-[#FEF9C3] via-[#FFFDF2] to-white border-b border-amber-300 px-4 py-2.5 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2 font-extrabold text-sm text-slate-950">
            <Compass className="w-4 h-4 text-[#CA8A04]" />
            <span>観測後の器械点・後視点 変更</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="min-w-[34px] min-h-[34px] rounded-lg flex items-center justify-center text-slate-700 hover:bg-amber-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3.5 space-y-3 text-xs">
          {/* Station Editor */}
          <div className="rounded-xl border border-amber-300 bg-[#FEFCE8] p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-extrabold text-slate-950 text-xs flex items-center gap-1.5">
                <span className="px-1.5 py-0.5 rounded bg-[#FACC15] border border-[#CA8A04] text-[10px]">
                  器械点
                </span>
                <span>変更後の器械点座標・器械高</span>
              </span>
              {group.isCurrent && (
                <span className="px-1.5 py-0.5 rounded bg-emerald-100 border border-emerald-300 text-emerald-900 text-[10px] font-extrabold">
                  現在の器械点
                </span>
              )}
            </div>

            {points.length > 0 && (
              <div>
                <label className="block text-[10.5px] font-bold text-slate-600 mb-1">
                  座標リストから器械点を選択
                </label>
                <select
                  value={stSelectId}
                  onChange={(e) => handleSelectStationPoint(e.target.value)}
                  className="w-full h-10 px-2.5 rounded-lg border border-amber-300 bg-white font-bold text-xs text-slate-900"
                >
                  <option value="">（手入力 / 現在の値から編集）</option>
                  {points.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.code || p.type}) · X {p.x.toFixed(coordDecimals)} / Y{' '}
                      {p.y.toFixed(coordDecimals)}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              <div>
                <label className="block text-[10px] font-bold text-slate-600">器械点名</label>
                <input
                  type="text"
                  value={stName}
                  onChange={(e) => {
                    setStName(e.target.value);
                    setStSelectId('');
                  }}
                  className="w-full h-9 px-2 rounded-lg border border-slate-300 bg-white font-mono font-bold text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-600">X (北)</label>
                <input
                  type="number"
                  step="0.001"
                  value={stXStr}
                  onChange={(e) => {
                    setStXStr(e.target.value);
                    setStSelectId('');
                  }}
                  className="w-full h-9 px-2 rounded-lg border border-slate-300 bg-white font-mono font-bold text-right text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-600">Y (東)</label>
                <input
                  type="number"
                  step="0.001"
                  value={stYStr}
                  onChange={(e) => {
                    setStYStr(e.target.value);
                    setStSelectId('');
                  }}
                  className="w-full h-9 px-2 rounded-lg border border-slate-300 bg-white font-mono font-bold text-right text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-600">Z (標高)</label>
                <input
                  type="number"
                  step="0.001"
                  value={stZStr}
                  onChange={(e) => {
                    setStZStr(e.target.value);
                    setStSelectId('');
                  }}
                  className="w-full h-9 px-2 rounded-lg border border-slate-300 bg-white font-mono font-bold text-right text-xs"
                />
              </div>
            </div>

            <div className="flex items-center gap-2 pt-0.5">
              <span className="text-[11px] font-bold text-[#92400E] shrink-0">器械高 HI (m)</span>
              <input
                type="number"
                step="0.001"
                disabled={hiUnset}
                value={hiUnset ? '' : hiStr}
                placeholder={hiUnset ? '設定なし' : '1.500'}
                onChange={(e) => setHiStr(e.target.value)}
                className="flex-1 h-9 px-2 rounded-lg border border-slate-300 bg-white font-mono font-bold text-right text-xs disabled:bg-slate-100 disabled:text-slate-400"
              />
              <button
                type="button"
                onClick={() => setHiUnset((v) => !v)}
                className={`min-h-[36px] px-2.5 rounded-lg border text-[11px] font-extrabold whitespace-nowrap shrink-0 ${
                  hiUnset
                    ? 'bg-slate-800 border-slate-900 text-white'
                    : 'bg-white border-amber-300 text-slate-700 hover:bg-amber-50'
                }`}
              >
                設定なし
              </button>
            </div>
          </div>

          {/* Backsight Editor */}
          <div className="rounded-xl border border-slate-300 bg-slate-50 p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <span className="font-extrabold text-slate-950 text-xs flex items-center gap-1.5">
                <span className="px-1.5 py-0.5 rounded bg-slate-200 border border-slate-300 text-[10px]">
                  後視点
                </span>
                <span>変更後の後視点・基準方位角</span>
              </span>
            </div>

            <div className="grid grid-cols-3 gap-1 bg-slate-200/80 p-0.5 rounded-lg">
              {(
                [
                  {id: 'from_backsight', label: '後視点で指定'},
                  {id: 'manual_azimuth', label: '方位角を直接'},
                  {id: 'keep_zero_offset', label: '方位そのまま'},
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setAzimuthMode(m.id)}
                  className={`min-h-[32px] px-1.5 rounded-md text-[10.5px] font-bold whitespace-nowrap transition-colors ${
                    azimuthMode === m.id
                      ? 'bg-[#FACC15] text-slate-950 font-extrabold shadow-2xs'
                      : 'text-slate-700'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {azimuthMode === 'from_backsight' && (
              <>
                {points.length > 0 && (
                  <div>
                    <label className="block text-[10.5px] font-bold text-slate-600 mb-1">
                      座標リストから後視点を選択
                    </label>
                    <select
                      value={bsSelectId}
                      onChange={(e) => handleSelectBacksightPoint(e.target.value)}
                      className="w-full h-10 px-2.5 rounded-lg border border-slate-300 bg-white font-bold text-xs text-slate-900"
                    >
                      <option value="">（手入力 / 現在の値から編集）</option>
                      {points.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.code || p.type}) · X {p.x.toFixed(coordDecimals)} / Y{' '}
                          {p.y.toFixed(coordDecimals)}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600">後視点名</label>
                    <input
                      type="text"
                      value={bsName}
                      onChange={(e) => {
                        setBsName(e.target.value);
                        setBsSelectId('');
                      }}
                      className="w-full h-9 px-2 rounded-lg border border-slate-300 bg-white font-mono font-bold text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600">X (北)</label>
                    <input
                      type="number"
                      step="0.001"
                      value={bsXStr}
                      onChange={(e) => {
                        setBsXStr(e.target.value);
                        setBsSelectId('');
                      }}
                      className="w-full h-9 px-2 rounded-lg border border-slate-300 bg-white font-mono font-bold text-right text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600">Y (東)</label>
                    <input
                      type="number"
                      step="0.001"
                      value={bsYStr}
                      onChange={(e) => {
                        setBsYStr(e.target.value);
                        setBsSelectId('');
                      }}
                      className="w-full h-9 px-2 rounded-lg border border-slate-300 bg-white font-mono font-bold text-right text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-600">Z (標高)</label>
                    <input
                      type="number"
                      step="0.001"
                      value={bsZStr}
                      onChange={(e) => {
                        setBsZStr(e.target.value);
                        setBsSelectId('');
                      }}
                      className="w-full h-9 px-2 rounded-lg border border-slate-300 bg-white font-mono font-bold text-right text-xs"
                    />
                  </div>
                </div>
              </>
            )}

            {azimuthMode === 'manual_azimuth' && (
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[10px] font-bold text-slate-600">後視方向角 (度)</label>
                  <input
                    type="number"
                    value={azDeg}
                    onChange={(e) => setAzDeg(e.target.value)}
                    className="w-full h-9 px-2 rounded-lg border border-slate-300 bg-white font-mono font-bold text-center text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-600">分</label>
                  <input
                    type="number"
                    value={azMin}
                    onChange={(e) => setAzMin(e.target.value)}
                    className="w-full h-9 px-2 rounded-lg border border-slate-300 bg-white font-mono font-bold text-center text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-600">秒</label>
                  <input
                    type="number"
                    value={azSec}
                    onChange={(e) => setAzSec(e.target.value)}
                    className="w-full h-9 px-2 rounded-lg border border-slate-300 bg-white font-mono font-bold text-center text-xs"
                  />
                </div>
              </div>
            )}

            {azimuthMode === 'keep_zero_offset' && (
              <div className="text-[11px] font-bold text-slate-600 px-1 py-1">
                既存の方位基準（ゼロオフセット）は維持したまま、器械点名・座標・器械高のみを変更します。
              </div>
            )}

            <div className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 font-mono text-[11px] flex flex-wrap items-center justify-between gap-2 text-slate-700">
              <span>新方向角: {formatDMS(previewAz.azimuthRad)}</span>
              {previewAz.hd !== null && <span>後視HD: {previewAz.hd.toFixed(3)} m</span>}
            </div>
          </div>

          {/* Recalculate Toggle */}
          <label className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50/70 p-3 cursor-pointer">
            <input
              type="checkbox"
              checked={recalculate}
              onChange={(e) => setRecalculate(e.target.checked)}
              className="mt-0.5 w-4 h-4 accent-[#CA8A04]"
            />
            <div className="space-y-0.5">
              <div className="font-extrabold text-slate-950 text-xs flex items-center gap-1">
                <RefreshCw className="w-3.5 h-3.5 text-[#B45309]" />
                <span>
                  観測済みの座標 ({group.observations.length}件) を新器械点・後視点から自動再計算する
                </span>
              </div>
              <div className="text-[10.5px] text-slate-600 leading-relaxed">
                記録済みの生観測データ (HA / VA / SD / HT) を使って座標点 X・Y・Z を一括更新します。
              </div>
            </div>
          </label>

          {errorMsg && (
            <div className="flex items-center gap-1.5 p-2.5 rounded-xl bg-red-50 border border-red-300 text-red-700 font-bold text-xs">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>

        <div className="px-4 py-3 border-t border-slate-200 bg-white grid grid-cols-2 gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] rounded-xl border border-slate-300 bg-white hover:bg-slate-50 font-bold text-slate-800 text-xs"
          >
            キャンセル
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            className="min-h-[44px] rounded-xl bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold text-xs flex items-center justify-center gap-1.5"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>変更を確定・反映</span>
          </button>
        </div>
      </div>
    </div>
  );
};
