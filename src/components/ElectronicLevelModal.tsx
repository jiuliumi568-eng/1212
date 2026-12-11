import React, {useRef, useState} from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Crosshair,
  RotateCcw,
  Target,
  X,
} from 'lucide-react';
import {ConnectionMode, S5Telemetry} from '../types/survey';
import {formatTiltDMS} from '../utils/surveyMath';

const COMPENSATOR_LIMIT_SEC = 360; // Trimble S5 ±6' (±360")
const WARN_THRESHOLD_SEC = 180; // ±3'
const FINE_TOLERANCE_SEC = 30; // ±30"

function formatSignedSec(sec: number): string {
  const rounded = Number.isFinite(sec) ? sec : 0;
  const sign = rounded > 0.05 ? '+' : rounded < -0.05 ? '-' : '±';
  return `${sign}${Math.abs(rounded).toFixed(1)}″`;
}

export function isTiltExceeded(
  telemetry: S5Telemetry,
  tiltToleranceSec = FINE_TOLERANCE_SEC,
  connectionMode: ConnectionMode = 'simulator'
): boolean {
  if (telemetry.tiltOutOfRange || telemetry.compensatorStatus === 0x01) {
    return true;
  }
  if (connectionMode === 'android_ftconnect') {
    return false;
  }
  const limit = Math.max(1, Number.isFinite(tiltToleranceSec) ? tiltToleranceSec : FINE_TOLERANCE_SEC);
  const x = Number.isFinite(telemetry.tiltXSec) ? telemetry.tiltXSec : 0;
  const y = Number.isFinite(telemetry.tiltYSec) ? telemetry.tiltYSec : 0;
  return Math.hypot(x, y) > limit;
}

function getLevelStatus(
  telemetry: S5Telemetry,
  tiltToleranceSec = FINE_TOLERANCE_SEC,
  connectionMode: ConnectionMode = 'simulator'
): {
  level: 'ok' | 'warn' | 'error';
  label: string;
  shortLabel: string;
  magSec: number;
  limitSec: number;
} {
  const limitSec = Math.max(
    1,
    Number.isFinite(tiltToleranceSec) ? tiltToleranceSec : FINE_TOLERANCE_SEC
  );
  const x = Number.isFinite(telemetry.tiltXSec) ? telemetry.tiltXSec : 0;
  const y = Number.isFinite(telemetry.tiltYSec) ? telemetry.tiltYSec : 0;
  const magSec = Math.hypot(x, y);
  const magDms = formatTiltDMS(magSec, false);
  const limitDms = formatTiltDMS(limitSec, false);
  const isFtConnect = connectionMode === 'android_ftconnect';
  const hasNumericFtTilt = isFtConnect && (Math.abs(x) > 0.01 || Math.abs(y) > 0.01);

  if (
    telemetry.tiltOutOfRange ||
    telemetry.compensatorStatus === 0x01 ||
    (!isFtConnect && magSec > COMPENSATOR_LIMIT_SEC) ||
    (hasNumericFtTilt && magSec > COMPENSATOR_LIMIT_SEC)
  ) {
    return {
      level: 'error',
      label: isFtConnect
        ? '✖ チルトエラー検出 (本体を整準してください)'
        : '✖ 補償範囲外エラー (要整準)',
      shortLabel: '要整準',
      magSec,
      limitSec,
    };
  }
  if (isFtConnect && !hasNumericFtTilt) {
    return {
      level: 'ok',
      label: '● FTConnect チルト監視中 (異常なし)',
      shortLabel: '監視OK',
      magSec,
      limitSec,
    };
  }
  if (magSec > limitSec) {
    return {
      level: 'error',
      label: `✖ チルトエラー (±${limitDms} 設定範囲超過)`,
      shortLabel: `${magDms} ERR`,
      magSec,
      limitSec,
    };
  }
  if (limitSec > WARN_THRESHOLD_SEC && magSec > WARN_THRESHOLD_SEC) {
    return {
      level: 'warn',
      label: '▲ 傾斜注意 (±0°03′00″超過 · 設定内)',
      shortLabel: magDms,
      magSec,
      limitSec,
    };
  }
  return {
    level: 'ok',
    label:
      telemetry.compensatorStatus === 0x04
        ? '● 補償器待機 (整準OK · 動揺で自動更新)'
        : telemetry.compensatorStatus === 0x02
        ? '● 整準完了 (リアルタイム追跡中)'
        : '● 水平付近 (整準OK)',
    shortLabel: magDms,
    magSec,
    limitSec,
  };
}

interface MiniElectronicLevelButtonProps {
  telemetry: S5Telemetry;
  connectionMode?: ConnectionMode;
  tiltToleranceSec?: number;
  onClick: () => void;
  compact?: boolean;
  variant?: 'light' | 'dark';
}

export const MiniElectronicLevelButton: React.FC<MiniElectronicLevelButtonProps> = ({
  telemetry,
  connectionMode = 'simulator',
  tiltToleranceSec = FINE_TOLERANCE_SEC,
  onClick,
  compact = true,
  variant = 'light',
}) => {
  const status = getLevelStatus(telemetry, tiltToleranceSec, connectionMode);
  const clampedNorm = Math.min(1, status.magSec / COMPENSATOR_LIMIT_SEC);
  const angle = Math.atan2(-telemetry.tiltYSec, telemetry.tiltXSec);
  const dx = Number.isFinite(angle) ? Math.cos(angle) * clampedNorm * 5.2 : 0;
  const dy = Number.isFinite(angle) ? Math.sin(angle) * clampedNorm * 5.2 : 0;

  const toneClass =
    variant === 'dark'
      ? status.level === 'error'
        ? 'bg-red-950/90 hover:bg-red-900 border-red-500/70 text-red-200'
        : status.level === 'warn'
        ? 'bg-amber-950/90 hover:bg-amber-900 border-amber-500/70 text-amber-200'
        : 'bg-slate-800/95 hover:bg-slate-700 border-slate-600 text-emerald-300'
      : status.level === 'error'
      ? 'bg-red-50 hover:bg-red-100 border-red-400 text-red-950'
      : status.level === 'warn'
      ? 'bg-amber-50 hover:bg-amber-100 border-amber-400 text-amber-950'
      : 'bg-emerald-50 hover:bg-emerald-100 border-emerald-400 text-emerald-950';

  const dotFill =
    status.level === 'error'
      ? '#EF4444'
      : status.level === 'warn'
      ? '#F59E0B'
      : '#10B981';

  return (
    <button
      type="button"
      onClick={onClick}
      title={`電子気泡管 (X:${formatTiltDMS(telemetry.tiltXSec)} Y:${formatTiltDMS(
        telemetry.tiltYSec
      )})`}
      className={`${
        compact ? 'min-h-[30px] px-2 py-0.5 text-[11px]' : 'min-h-[36px] px-2.5 py-1 text-xs'
      } rounded-md border font-mono font-extrabold tabular-nums flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors active:scale-[0.98] ${toneClass}`}
    >
      <svg viewBox="0 0 20 20" className="w-4 h-4 shrink-0" aria-hidden="true">
        <circle cx="10" cy="10" r="8.5" fill="#F8FAFC" stroke="#94A3B8" strokeWidth="1.2" />
        <circle cx="10" cy="10" r="3.4" fill="none" stroke="#94A3B8" strokeWidth="0.9" />
        <line x1="10" y1="2" x2="10" y2="18" stroke="#CBD5E1" strokeWidth="0.8" />
        <line x1="2" y1="10" x2="18" y2="10" stroke="#CBD5E1" strokeWidth="0.8" />
        <circle cx={10 + dx} cy={10 + dy} r="2.7" fill={dotFill} stroke="#FFFFFF" strokeWidth="0.7" />
      </svg>
      <span>{status.shortLabel}</span>
    </button>
  );
};

interface ElectronicLevelInlineCardProps {
  telemetry: S5Telemetry;
  connectionMode?: ConnectionMode;
  tiltToleranceSec?: number;
  onOpenModal: () => void;
}

export const ElectronicLevelInlineCard: React.FC<ElectronicLevelInlineCardProps> = ({
  telemetry,
  connectionMode = 'simulator',
  tiltToleranceSec = FINE_TOLERANCE_SEC,
  onOpenModal,
}) => {
  const status = getLevelStatus(telemetry, tiltToleranceSec, connectionMode);
  const clampedNorm = Math.min(1, status.magSec / COMPENSATOR_LIMIT_SEC);
  const angle = Math.atan2(-telemetry.tiltYSec, telemetry.tiltXSec);
  const dx = Number.isFinite(angle) ? Math.cos(angle) * clampedNorm * 11 : 0;
  const dy = Number.isFinite(angle) ? Math.sin(angle) * clampedNorm * 11 : 0;

  const borderTone =
    status.level === 'error'
      ? 'border-red-300 bg-red-50/75'
      : status.level === 'warn'
      ? 'border-amber-300 bg-amber-50/75'
      : 'border-slate-200 bg-white';

  const bubbleColor =
    status.level === 'error'
      ? '#EF4444'
      : status.level === 'warn'
      ? '#F59E0B'
      : '#10B981';

  return (
    <button
      type="button"
      onClick={onOpenModal}
      className={`w-full rounded-xl border p-2.5 flex items-center justify-between gap-3 text-left transition-colors hover:border-[#CA8A04] active:scale-[0.99] shadow-2xs ${borderTone}`}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <svg viewBox="0 0 36 36" className="w-10 h-10 shrink-0" aria-hidden="true">
          <circle cx="18" cy="18" r="16" fill="#0B1220" stroke="#475569" strokeWidth="1.5" />
          <circle cx="18" cy="18" r="9" fill="none" stroke="#334155" strokeWidth="1" strokeDasharray="2 2" />
          <circle cx="18" cy="18" r="4.2" fill="none" stroke="#64748B" strokeWidth="1" />
          <line x1="18" y1="3" x2="18" y2="33" stroke="#1E293B" strokeWidth="1" />
          <line x1="3" y1="18" x2="33" y2="18" stroke="#1E293B" strokeWidth="1" />
          <circle cx={18 + dx} cy={18 + dy} r="4" fill={bubbleColor} stroke="#FFFFFF" strokeWidth="0.9" />
        </svg>
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-xs font-extrabold text-slate-900">電子気泡管</span>
            <span
              className={`text-[11px] font-bold ${
                status.level === 'error'
                  ? 'text-red-700'
                  : status.level === 'warn'
                  ? 'text-amber-800'
                  : 'text-emerald-700'
              }`}
            >
              {status.label}
            </span>
          </div>
          <div className="text-[11px] font-mono tabular-nums text-slate-700 mt-0.5">
            X {formatTiltDMS(telemetry.tiltXSec)} · Y {formatTiltDMS(telemetry.tiltYSec)}
          </div>
        </div>
      </div>
      <span className="px-2.5 py-1.5 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 text-[11px] font-extrabold shrink-0 whitespace-nowrap">
        確認・整準
      </span>
    </button>
  );
};

interface ElectronicLevelModalProps {
  isOpen: boolean;
  telemetry: S5Telemetry;
  connectionMode: ConnectionMode;
  tiltToleranceSec?: number;
  onClose: () => void;
  onToggleLaserPlummet?: () => void;
  onToggleLaserPointer?: () => void;
  onCalibrateZero?: () => void;
  onResetCalibration?: () => void;
  onRefreshTiltStream?: () => void;
  onSetSimTilt?: (tiltXSec: number, tiltYSec: number | null) => void;
  onOpenFtConnect?: () => void;
  onClearTiltAlert?: () => void;
}

export const ElectronicLevelModal: React.FC<ElectronicLevelModalProps> = ({
  isOpen,
  telemetry,
  connectionMode,
  tiltToleranceSec = FINE_TOLERANCE_SEC,
  onClose,
  onToggleLaserPlummet,
  onToggleLaserPointer,
  onCalibrateZero,
  onResetCalibration,
  onRefreshTiltStream,
  onSetSimTilt,
  onOpenFtConnect,
  onClearTiltAlert,
}) => {
  const [zoomMode, setZoomMode] = useState<'full' | 'fine'>('full');
  const [calFeedback, setCalFeedback] = useState<string | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const draggingRef = useRef(false);

  if (!isOpen) return null;

  const isSimulator = connectionMode === 'simulator';
  const isFtConnect = connectionMode === 'android_ftconnect';
  const rxCount = telemetry.streamRxCount ?? 0;
  const isRealUnlinked = !isSimulator && !isFtConnect && rxCount === 0;
  const status = getLevelStatus(telemetry, tiltToleranceSec, connectionMode);
  const maxRangeSec = zoomMode === 'fine' ? 60 : COMPENSATOR_LIMIT_SEC; // ±60" or ±360"
  const dialRadius = 104; // SVG px radius for maxRangeSec
  const tolRadius =
    zoomMode === 'full'
      ? Math.max(8, Math.min(dialRadius, Math.pow(Math.min(1, status.limitSec / COMPENSATOR_LIMIT_SEC), 0.72) * dialRadius))
      : Math.max(8, Math.min(dialRadius, (status.limitSec / 60) * dialRadius));

  // Map tiltXSec, tiltYSec to SVG coordinates (centered at 130, 130)
  // Slight visual damping near center in full mode so ±10" is still visible
  const mag = Math.hypot(telemetry.tiltXSec, telemetry.tiltYSec);
  const normMag = Math.min(1.04, mag / maxRangeSec);
  const mappedMag =
    zoomMode === 'full'
      ? Math.min(1.04, Math.pow(Math.min(1, normMag), 0.72))
      : normMag;
  const scaleFactor = mag > 1e-6 ? (mappedMag * dialRadius) / mag : 0;
  const bubbleSvgX = 130 + telemetry.tiltXSec * scaleFactor;
  const bubbleSvgY = 130 - telemetry.tiltYSec * scaleFactor;

  const bubbleFill =
    status.level === 'error'
      ? '#EF4444'
      : status.level === 'warn'
      ? '#F59E0B'
      : '#10B981';

  const bubbleGlow =
    status.level === 'error'
      ? 'rgba(239,68,68,0.35)'
      : status.level === 'warn'
      ? 'rgba(245,158,11,0.35)'
      : 'rgba(16,185,129,0.35)';

  // Tubular vial fractions (-1..1)
  const xTubeNorm = Math.max(-1, Math.min(1, telemetry.tiltXSec / maxRangeSec));
  const yTubeNorm = Math.max(-1, Math.min(1, telemetry.tiltYSec / maxRangeSec));

  // Tribrach footscrew leveling hints
  const needsXAdjust = Math.abs(telemetry.tiltXSec) > 10;
  const needsYAdjust = Math.abs(telemetry.tiltYSec) > 10;
  const screwAHint = !needsYAdjust
    ? 'OK'
    : telemetry.tiltYSec > 0
    ? '↺ 下げる'
    : '↻ 上げる';
  const screwBHint = !needsXAdjust
    ? 'OK'
    : telemetry.tiltXSec > 0
    ? '↻ 上げる'
    : '↺ 下げる';
  const screwCHint = !needsXAdjust
    ? 'OK'
    : telemetry.tiltXSec > 0
    ? '↺ 下げる'
    : '↻ 上げる';

  const updateSimFromPointer = (clientX: number, clientY: number) => {
    if (!isSimulator || !onSetSimTilt || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const relX = ((clientX - rect.left) / rect.width) * 260 - 130;
    const relY = 130 - ((clientY - rect.top) / rect.height) * 260;
    const rPx = Math.hypot(relX, relY);
    const frac = Math.min(1.25, rPx / dialRadius);
    const linearFrac = zoomMode === 'full' ? Math.pow(frac, 1 / 0.72) : frac;
    const secMag = linearFrac * maxRangeSec;
    const ang = Math.atan2(relY, relX);
    onSetSimTilt(
      Number((Math.cos(ang) * secMag).toFixed(1)),
      Number((Math.sin(ang) * secMag).toFixed(1))
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-label="電子気泡管"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-3xl rounded-t-3xl sm:rounded-2xl bg-[#F8FAFC] text-slate-900 border border-slate-200 shadow-2xl overflow-hidden pb-safe max-h-[94dvh] flex flex-col"
      >
        {/* Top Ribbon Header */}
        <div className="bg-[#FEF9C3] border-b-2 border-[#CA8A04] px-4 py-2.5 flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Target className="w-4 h-4 text-[#B45309] shrink-0" />
              <h2 className="text-sm sm:text-base font-extrabold text-slate-950 truncate">
                電子気泡管 · 2軸チルトモニター
              </h2>
            </div>
            <div className="text-[11px] font-mono text-slate-700 truncate mt-0.5">
              {isSimulator
                ? 'DEMO シミュレータ (範囲: ±0°06′00″)'
                : isFtConnect
                ? `${telemetry.instrumentModel || 'Trimble S5'} (${
                    telemetry.instrumentSerial || 'IPC'
                  }) · FTConnect チルト監視 (#${rxCount})`
                : isRealUnlinked
                ? '実機接続中 · 0x64 チルト信号待機中 (未リンク)'
                : `${telemetry.instrumentModel || 'Trimble S5'} #${
                    telemetry.instrumentSerial || '-'
                  } · 0x64 Live (#${rxCount})`}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="電子気泡管を閉じる"
            className="min-w-[44px] min-h-[44px] -mr-2 rounded-xl flex items-center justify-center text-slate-800 hover:text-slate-950 hover:bg-amber-200"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Status Banner (Text-First + Glyph) */}
        <div
          className={`px-4 py-2 border-b text-xs font-bold flex flex-wrap items-center justify-between gap-2 shrink-0 ${
            isRealUnlinked
              ? 'bg-amber-50 border-amber-200 text-amber-900'
              : status.level === 'error'
              ? 'bg-red-50 border-red-200 text-red-800'
              : status.level === 'warn'
              ? 'bg-amber-50 border-amber-200 text-amber-900'
              : 'bg-emerald-50 border-emerald-200 text-emerald-800'
          }`}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            {isRealUnlinked ? (
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
            ) : status.level === 'error' ? (
              <AlertTriangle className="w-4 h-4 shrink-0 text-red-600" />
            ) : status.level === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
            ) : (
              <Crosshair className="w-4 h-4 shrink-0 text-amber-600" />
            )}
            <span className="truncate">
              {isRealUnlinked
                ? telemetry.lastWarning
                  ? `▲ 未リンク: ${telemetry.lastWarning}`
                  : '▲ 0x64 角度/チルトストリーム未受信（下の「ストリーム再要求」を試してください）'
                : isFtConnect && status.level === 'error' && telemetry.lastWarning
                ? `✖ ${telemetry.lastWarning}`
                : status.label}
            </span>
          </div>
          <div className="font-mono text-[11px] tabular-nums shrink-0">
            {isFtConnect ? (
              <span>FTConnect エラー監視モード</span>
            ) : (
              <>
                合成傾斜: <strong>{formatTiltDMS(status.magSec, false)}</strong> / 許容 ±
                {formatTiltDMS(status.limitSec, false)} (限界 ±0°06′00″)
              </>
            )}
          </div>
        </div>

        {/* Main Responsive Split Console */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-4 grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
          {/* Left Stage: Optical Bullseye + X/Y Tubular Vials */}
          <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-col items-center gap-3">
            {/* Range Switch */}
            <div className="w-full flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                円形電子気泡管
              </span>
              <div className="grid grid-cols-2 gap-1 bg-slate-100 p-0.5 rounded-lg border border-slate-200 text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => setZoomMode('full')}
                  className={`min-h-[30px] px-2.5 rounded-md transition-colors ${
                    zoomMode === 'full' ? 'bg-[#FACC15] border border-[#CA8A04] text-slate-950 font-extrabold' : 'text-slate-600'
                  }`}
                >
                  標準 ±0°06′00″
                </button>
                <button
                  type="button"
                  onClick={() => setZoomMode('fine')}
                  className={`min-h-[30px] px-2.5 rounded-md transition-colors ${
                    zoomMode === 'fine' ? 'bg-[#FACC15] border border-[#CA8A04] text-slate-950 font-extrabold' : 'text-slate-600'
                  }`}
                >
                  精密 ±0°01′00″
                </button>
              </div>
            </div>

            {/* Dual-Axis Circular Optical Target */}
            <div className="relative w-full max-w-[260px] aspect-square">
              <svg
                ref={svgRef}
                viewBox="0 0 260 260"
                className={`w-full h-full rounded-xl select-none touch-none border border-slate-300 ${
                  isSimulator ? 'cursor-crosshair' : ''
                }`}
                style={{backgroundColor: '#0B1220'}}
                onPointerDown={(e) => {
                  if (!isSimulator) return;
                  draggingRef.current = true;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  updateSimFromPointer(e.clientX, e.clientY);
                }}
                onPointerMove={(e) => {
                  if (!draggingRef.current) return;
                  updateSimFromPointer(e.clientX, e.clientY);
                }}
                onPointerUp={() => {
                  draggingRef.current = false;
                }}
                onPointerCancel={() => {
                  draggingRef.current = false;
                }}
              >
                {/* Background subtle grid */}
                <line x1="130" y1="14" x2="130" y2="246" stroke="#1E293B" strokeWidth="1" />
                <line x1="14" y1="130" x2="246" y2="130" stroke="#1E293B" strokeWidth="1" />

                {/* Compensator limit ring (r=104) */}
                <circle
                  cx="130"
                  cy="130"
                  r={dialRadius}
                  fill="#0F172A"
                  stroke={status.level === 'error' ? '#EF4444' : '#475569'}
                  strokeWidth={status.level === 'error' ? '2.2' : '1.5'}
                />

                {/* Mid ring (±3' or ±30") */}
                <circle
                  cx="130"
                  cy="130"
                  r={zoomMode === 'full' ? 63 : 52}
                  fill="none"
                  stroke="#334155"
                  strokeWidth="1"
                  strokeDasharray="4 3"
                />

                {/* Configured tolerance ring */}
                <circle
                  cx="130"
                  cy="130"
                  r={tolRadius}
                  fill={status.level === 'error' ? 'rgba(239,68,68,0.08)' : 'rgba(16,185,129,0.09)'}
                  stroke={status.level === 'error' ? '#EF4444' : '#10B981'}
                  strokeOpacity="0.7"
                  strokeWidth="1.4"
                />

                {/* Crosshair ticks */}
                {[-78, -52, -26, 26, 52, 78].map((d) => (
                  <g key={d}>
                    <line
                      x1={130 + d}
                      y1="126"
                      x2={130 + d}
                      y2="134"
                      stroke="#334155"
                      strokeWidth="1"
                    />
                    <line
                      x1="126"
                      y1={130 + d}
                      x2="134"
                      y2={130 + d}
                      stroke="#334155"
                      strokeWidth="1"
                    />
                  </g>
                ))}

                {/* Ring Labels */}
                <text
                  x="130"
                  y="21"
                  textAnchor="middle"
                  fontSize="9"
                  fill="#94A3B8"
                  className="font-mono"
                >
                  +Y ({zoomMode === 'full' ? '0°06′00″' : '0°01′00″'})
                </text>
                <text
                  x="130"
                  y="246"
                  textAnchor="middle"
                  fontSize="9"
                  fill="#94A3B8"
                  className="font-mono"
                >
                  -Y
                </text>
                <text
                  x="12"
                  y="133"
                  textAnchor="start"
                  fontSize="9"
                  fill="#94A3B8"
                  className="font-mono"
                >
                  -X
                </text>
                <text
                  x="248"
                  y="133"
                  textAnchor="end"
                  fontSize="9"
                  fill="#94A3B8"
                  className="font-mono"
                >
                  +X
                </text>

                {/* Live Bubble Glow & Puck */}
                <circle cx={bubbleSvgX} cy={bubbleSvgY} r="20" fill={bubbleGlow} />
                <circle
                  cx={bubbleSvgX}
                  cy={bubbleSvgY}
                  r="13.5"
                  fill={bubbleFill}
                  stroke="#FFFFFF"
                  strokeWidth="1.8"
                />
                {/* Optical Specular Highlight */}
                <circle
                  cx={bubbleSvgX - 4}
                  cy={bubbleSvgY - 4}
                  r="3.2"
                  fill="#FFFFFF"
                  fillOpacity="0.65"
                />
                <circle cx="130" cy="130" r="2" fill="#E2E8F0" />
              </svg>
            </div>

            {isSimulator && (
              <div className="text-[11px] text-slate-500 text-center">
                円内をドラッグして仮想チルト傾斜をテストできます
              </div>
            )}

            {/* Orthogonal Tubular Level Vials (X & Y) */}
            <div className="w-full space-y-2 pt-1 border-t border-slate-200">
              {/* X-Axis Tubular Vial */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                  <span className="font-sans font-bold text-slate-600">X軸 管状気泡管 (左右)</span>
                  <span className="font-extrabold text-slate-900">
                    {formatTiltDMS(telemetry.tiltXSec)}
                  </span>
                </div>
                <div className="relative h-6 rounded-full bg-[#0F172A] border border-slate-300 overflow-hidden flex items-center">
                  {/* Center fiducial lines */}
                  <div className="absolute left-1/2 -translate-x-3.5 top-0 bottom-0 w-px bg-slate-500/70" />
                  <div className="absolute left-1/2 translate-x-3.5 top-0 bottom-0 w-px bg-slate-500/70" />
                  <div className="absolute left-1/4 top-1 bottom-1 w-px bg-slate-700" />
                  <div className="absolute left-3/4 top-1 bottom-1 w-px bg-slate-700" />
                  {/* Sliding Bubble */}
                  <div
                    className="absolute top-1 bottom-1 w-7 -ml-3.5 rounded-full border border-white/80 transition-all duration-100"
                    style={{
                      left: `${50 + xTubeNorm * 42}%`,
                      backgroundColor: bubbleFill,
                    }}
                  />
                </div>
              </div>

              {/* Y-Axis Tubular Vial */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                  <span className="font-sans font-bold text-slate-600">Y軸 管状気泡管 (前後)</span>
                  <span className="font-extrabold text-slate-900">
                    {formatTiltDMS(telemetry.tiltYSec)}
                  </span>
                </div>
                <div className="relative h-6 rounded-full bg-[#0F172A] border border-slate-300 overflow-hidden flex items-center">
                  <div className="absolute left-1/2 -translate-x-3.5 top-0 bottom-0 w-px bg-slate-500/70" />
                  <div className="absolute left-1/2 translate-x-3.5 top-0 bottom-0 w-px bg-slate-500/70" />
                  <div className="absolute left-1/4 top-1 bottom-1 w-px bg-slate-700" />
                  <div className="absolute left-3/4 top-1 bottom-1 w-px bg-slate-700" />
                  <div
                    className="absolute top-1 bottom-1 w-7 -ml-3.5 rounded-full border border-white/80 transition-all duration-100"
                    style={{
                      left: `${50 + yTubeNorm * 42}%`,
                      backgroundColor: bubbleFill,
                    }}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Right Console: Precision Readouts, Tribrach Guide & S5 Controls */}
          <div className="space-y-3 flex flex-col justify-between">
            <div className="space-y-3">
              {/* Precision Readout Cards OR FTConnect Tilt Monitor Card */}
              {isFtConnect ? (
                <div
                  className={`rounded-xl border p-3 space-y-2.5 ${
                    status.level === 'error'
                      ? 'bg-red-50 border-red-300 text-red-950'
                      : 'bg-emerald-50/70 border-emerald-300 text-emerald-950'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold">
                      FTConnect 電子気泡管 · チルト警告連携
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-extrabold ${
                        status.level === 'error'
                          ? 'bg-red-600 text-white'
                          : 'bg-emerald-600 text-white'
                      }`}
                    >
                      {status.level === 'error' ? '要整準 (エラー)' : '監視正常'}
                    </span>
                  </div>
                  <p className="text-[11px] leading-relaxed font-medium">
                    FTConnect IPC仕様上、X/Y秒数の連続値（0x64生データ）は外部公開されませんが、チルト範囲超過・補償器エラー発生時は即時に赤色警告・アラームを発報し、整準回復で自動解除します。
                  </p>
                  {telemetry.lastWarning && status.level === 'error' && (
                    <div className="rounded-lg bg-white/90 border border-red-200 px-2.5 py-1.5 text-[11px] font-bold text-red-800">
                      検出メッセージ: {telemetry.lastWarning}
                    </div>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {onOpenFtConnect && (
                      <button
                        type="button"
                        onClick={onOpenFtConnect}
                        className="min-h-[42px] px-3 rounded-lg bg-sky-600 hover:bg-sky-700 text-white font-extrabold text-xs flex items-center justify-center gap-1.5"
                      >
                        <Target className="w-4 h-4 shrink-0" />
                        <span>FTConnectで気泡管を開く</span>
                      </button>
                    )}
                    {telemetry.tiltOutOfRange && onClearTiltAlert && (
                      <button
                        type="button"
                        onClick={onClearTiltAlert}
                        className="min-h-[42px] px-3 rounded-lg bg-white hover:bg-red-100 border border-red-300 text-red-800 font-extrabold text-xs flex items-center justify-center gap-1.5"
                      >
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>整準済 · 警告解除</span>
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="bg-white border border-slate-200 rounded-xl p-2.5">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        TILT X (左右軸)
                      </div>
                      <div className="mt-1">
                        <span className="text-xl sm:text-2xl font-mono font-extrabold tabular-nums text-slate-900">
                          {formatTiltDMS(telemetry.tiltXSec)}
                        </span>
                      </div>
                      <div className="text-[10px] font-mono text-slate-500 tabular-nums mt-0.5">
                        {formatSignedSec(telemetry.tiltXSec)}
                      </div>
                    </div>

                    <div className="bg-white border border-slate-200 rounded-xl p-2.5">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        TILT Y (視準軸)
                      </div>
                      <div className="mt-1">
                        <span className="text-xl sm:text-2xl font-mono font-extrabold tabular-nums text-slate-900">
                          {formatTiltDMS(telemetry.tiltYSec)}
                        </span>
                      </div>
                      <div className="text-[10px] font-mono text-slate-500 tabular-nums mt-0.5">
                        {formatSignedSec(telemetry.tiltYSec)}
                      </div>
                    </div>
                  </div>

                  {/* Tribrach 3-Screw Guide */}
                  <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-slate-800">整準台 3点ネジ調整ガイド</span>
                      <span className="text-[11px] font-mono text-slate-500">
                        {!needsXAdjust && !needsYAdjust ? '±0°00′10″以内 (OK)' : '微調整ガイド'}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5 text-center text-[11px]">
                      <div className="rounded-lg bg-slate-50 border border-slate-200 p-2">
                        <div className="text-[10px] text-slate-500 font-bold">奥ネジ (Y)</div>
                        <div
                          className={`font-bold mt-0.5 ${
                            screwAHint === 'OK' ? 'text-emerald-700' : 'text-[#B45309]'
                          }`}
                        >
                          {screwAHint}
                        </div>
                      </div>
                      <div className="rounded-lg bg-slate-50 border border-slate-200 p-2">
                        <div className="text-[10px] text-slate-500 font-bold">手前左 (X)</div>
                        <div
                          className={`font-bold mt-0.5 ${
                            screwBHint === 'OK' ? 'text-emerald-700' : 'text-[#B45309]'
                          }`}
                        >
                          {screwBHint}
                        </div>
                      </div>
                      <div className="rounded-lg bg-slate-50 border border-slate-200 p-2">
                        <div className="text-[10px] text-slate-500 font-bold">手前右 (X)</div>
                        <div
                          className={`font-bold mt-0.5 ${
                            screwCHint === 'OK' ? 'text-emerald-700' : 'text-[#B45309]'
                          }`}
                        >
                          {screwCHint}
                        </div>
                      </div>
                    </div>
                  </div>
                </>
              )}

              {/* Instrument Environment & Laser Plummet */}
              <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-2 text-xs">
                <div className="flex items-center justify-between font-mono text-[11px] text-slate-600">
                  <span>
                    気象: {telemetry.tempC.toFixed(1)}°C / {telemetry.pressureHpa.toFixed(1)} hPa
                  </span>
                  <span>PPM: {telemetry.ppm >= 0 ? `+${telemetry.ppm.toFixed(1)}` : telemetry.ppm.toFixed(1)}</span>
                </div>

                {!isSimulator && !isFtConnect && (
                  <div className="space-y-1 text-[11px] font-mono text-slate-500 border-t border-slate-100 pt-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span>
                        {telemetry.tiltXRaw !== undefined && telemetry.tiltYRaw !== undefined
                          ? `0x64 Raw: X=${telemetry.tiltXRaw} / Y=${telemetry.tiltYRaw} · Comp:0x${(
                              telemetry.compensatorStatus ?? 0
                            )
                              .toString(16)
                              .padStart(2, '0')
                              .toUpperCase()}`
                          : `0x64 受信数: ${rxCount}`}
                      </span>
                      <span className="font-sans font-bold text-[#B45309] shrink-0">
                        {telemetry.tiltZeroCalibrated ? '較正済' : '実機生値 (10⁻⁷gon)'}
                      </span>
                    </div>
                    {telemetry.lastStreamFrameHex && (
                      <div className="text-[9.5px] text-slate-400 truncate">
                        {telemetry.lastStreamFrameHex}
                      </div>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2 pt-1">
                  {isSimulator && onToggleLaserPlummet && (
                    <button
                      type="button"
                      onClick={onToggleLaserPlummet}
                      className={`min-h-[44px] rounded-xl font-bold border flex items-center justify-center gap-1.5 transition-colors ${
                        telemetry.laserPlummet
                          ? 'bg-red-600 border-red-600 text-white'
                          : 'bg-slate-50 hover:bg-slate-100 border-slate-300 text-slate-800'
                      }`}
                    >
                      <span
                        className={`w-2.5 h-2.5 rounded-full ${
                          telemetry.laserPlummet ? 'bg-white' : 'bg-red-500'
                        }`}
                      />
                      <span>レーザー求心 {telemetry.laserPlummet ? 'ON' : 'OFF'}</span>
                    </button>
                  )}

                  {!isSimulator && onToggleLaserPointer && (
                    <button
                      type="button"
                      onClick={onToggleLaserPointer}
                      className={`min-h-[44px] rounded-xl font-bold border flex items-center justify-center gap-1.5 transition-colors ${
                        telemetry.laserPointer
                          ? 'bg-red-600 border-red-600 text-white'
                          : 'bg-slate-50 hover:bg-slate-100 border-slate-300 text-slate-800'
                      } ${isFtConnect ? 'col-span-2' : ''}`}
                    >
                      <span
                        className={`w-2.5 h-2.5 rounded-full ${
                          telemetry.laserPointer ? 'bg-white' : 'bg-red-500'
                        }`}
                      />
                      <span>レーザーポインタ {telemetry.laserPointer ? 'ON' : 'OFF'}</span>
                    </button>
                  )}

                  {!isFtConnect && onCalibrateZero && (
                    <button
                      type="button"
                      onClick={() => {
                        onCalibrateZero();
                        setCalFeedback('現在位置を 0°00′00″ 基準に保存しました');
                        window.setTimeout(() => setCalFeedback(null), 2200);
                      }}
                      className={`min-h-[44px] rounded-xl font-bold border border-[#CA8A04] bg-amber-50 hover:bg-amber-100 text-amber-950 flex items-center justify-center gap-1.5 ${
                        (isSimulator ? !onToggleLaserPlummet : !onToggleLaserPointer) ? 'col-span-2' : ''
                      }`}
                    >
                      <Crosshair className="w-4 h-4 text-[#B45309]" />
                      <span>0°00′00″ 較正</span>
                    </button>
                  )}
                </div>

                {!isSimulator && (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[10.5px] text-slate-600">
                    求心装置: <strong className="text-slate-800">Trimble S5 光学求心 (2.3×)</strong>（整準台内蔵の光学望遠鏡で目視確認。レーザーポインタは本体望遠鏡の照射制御です）
                  </div>
                )}

                {!isSimulator && !isFtConnect && (onRefreshTiltStream || (onResetCalibration && telemetry.tiltZeroCalibrated)) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {onRefreshTiltStream && (
                      <button
                        type="button"
                        onClick={() => {
                          onRefreshTiltStream();
                          setCalFeedback('0x97 / 0x68 / 0x9F センサー更新要求を送信しました');
                          window.setTimeout(() => setCalFeedback(null), 2200);
                        }}
                        className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-800 font-bold flex items-center justify-center gap-1 text-[11px]"
                      >
                        <Target className="w-3.5 h-3.5 text-[#B45309]" />
                        <span>ストリーム再要求</span>
                      </button>
                    )}
                    {onResetCalibration && telemetry.tiltZeroCalibrated && (
                      <button
                        type="button"
                        onClick={() => {
                          onResetCalibration();
                          setCalFeedback('ゼロ基準較正をリセットしました');
                          window.setTimeout(() => setCalFeedback(null), 2200);
                        }}
                        className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-700 font-bold flex items-center justify-center gap-1 text-[11px]"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>較正基準をリセット</span>
                      </button>
                    )}
                  </div>
                )}

                {calFeedback && (
                  <div className="text-[11px] font-bold text-emerald-700 text-center">
                    {calFeedback}
                  </div>
                )}
              </div>

              {/* Simulator Tilt Test Controls */}
              {isSimulator && onSetSimTilt && (
                <div className="bg-amber-50/75 border border-amber-200 rounded-xl p-3 space-y-2 text-xs">
                  <div className="font-bold text-amber-900">
                    DEMO 整準シミュレーションテスト
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[11px] font-bold">
                    <button
                      type="button"
                      onClick={() => onSetSimTilt(0, null)}
                      className="min-h-[38px] px-2 rounded-lg bg-white border border-amber-300 text-emerald-800 hover:bg-emerald-50"
                    >
                      水平 0°00′00″
                    </button>
                    <button
                      type="button"
                      onClick={() => onSetSimTilt(42, -28)}
                      className="min-h-[38px] px-2 rounded-lg bg-white border border-amber-300 text-amber-900 hover:bg-amber-100"
                    >
                      微傾斜 0°00′50″
                    </button>
                    <button
                      type="button"
                      onClick={() => onSetSimTilt(240, 150)}
                      className="min-h-[38px] px-2 rounded-lg bg-white border border-amber-300 text-amber-900 hover:bg-amber-100"
                    >
                      限界付近 0°04′43″
                    </button>
                    <button
                      type="button"
                      onClick={() => onSetSimTilt(-340, -290)}
                      className="min-h-[38px] px-2 rounded-lg bg-white border border-red-300 text-red-700 hover:bg-red-50"
                    >
                      範囲外 (0x8C)
                    </button>
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={onClose}
              className="w-full min-h-[46px] rounded-xl bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold text-sm"
            >
              閉じる
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
