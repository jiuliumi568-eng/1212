import React, {useEffect, useRef, useState} from 'react';
import {ArrowLeftRight} from 'lucide-react';
import {StakeoutGuidance, SurveyPoint} from '../types/survey';
import {normalizeRad} from '../utils/surveyMath';
import {
  IconCadTsSlew,
  IconDemoMovePrism,
  IconZoomInColor,
  IconZoomOutColor,
} from './SokurimoIcons';

interface StakeoutRadarViewProps {
  target: SurveyPoint;
  stationName: string;
  stationX: number;
  stationY: number;
  guidance: StakeoutGuidance;
  currentPos: {x: number; y: number; z: number};
  toleranceMm: number;
  isSimulator: boolean;
  onMoveSimPrism: (x: number, y: number, z?: number) => void;
}

type OrientMode = 'mirror' | 'compass' | 'instrument';

const RANGE_STEPS_M = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100];

function pickAutoRangeM(distM: number): number {
  if (distM <= 0.1) return 0.1;
  if (distM <= 1.0) return 1.0;
  if (distM <= 5.0) return 5.0;
  const needed = Math.max(6, distM * 1.25);
  for (const s of RANGE_STEPS_M) {
    if (s >= needed) return s;
  }
  return RANGE_STEPS_M[RANGE_STEPS_M.length - 1];
}

function getFieldPocketScaleLabel(distM: number, manualRangeM: number | null): string {
  if (manualRangeM !== null) {
    return manualRangeM < 1
      ? `手動 ${Math.round(manualRangeM * 100)}cm`
      : `手動 ${manualRangeM}m`;
  }
  if (distM > 5.0) return '5m以上';
  if (distM > 1.0) return '5m以内';
  if (distM > 0.1) return '1m以内';
  return '0.1m以内';
}

export const StakeoutRadarView: React.FC<StakeoutRadarViewProps> = ({
  target,
  stationName,
  stationX,
  stationY,
  guidance,
  currentPos,
  toleranceMm,
  isSimulator,
  onMoveSimPrism,
}) => {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [size, setSize] = useState<{w: number; h: number}>({w: 360, h: 360});
  const [orientMode, setOrientMode] = useState<OrientMode>('mirror');
  const [manualRangeM, setManualRangeM] = useState<number | null>(null);
  const [isDraggingSim, setIsDraggingSim] = useState(false);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const update = () => {
      const w = Math.max(220, Math.round(el.clientWidth));
      const h = Math.max(200, Math.round(el.clientHeight));
      setSize((prev) => (prev.w === w && prev.h === h ? prev : {w, h}));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const distM = guidance.radialError;
  const radialMm = Math.round(distM * 1000);
  const inTol = radialMm <= toleranceMm;
  const maxRangeM = manualRangeM ?? pickAutoRangeM(distM);
  const isFarChevronMode = distM > 5.0 && manualRangeM === null;
  const scaleLabel = getFieldPocketScaleLabel(distM, manualRangeM);

  // Determine screen UP world azimuth based on FIELD-POCKET orientation mode:
  // - mirror: user holding prism facing TS -> screen UP = toward TS (targetAzimuth + PI)
  // - compass: North-up -> screen UP = 0
  // - instrument: from TS toward target -> screen UP = targetAzimuth
  const upAzRad =
    orientMode === 'compass'
      ? 0
      : orientMode === 'instrument'
      ? guidance.targetAzimuthRad
      : normalizeRad(guidance.targetAzimuthRad + Math.PI);

  const ux = Math.cos(upAzRad);
  const uy = Math.sin(upAzRad);
  const rx = -Math.sin(upAzRad);
  const ry = Math.cos(upAzRad);

  // Move vector FROM current prism TO target
  const dN = target.x - currentPos.x;
  const dE = target.y - currentPos.y;
  const moveUpM = dN * ux + dE * uy; // > 0 => move ⬆ (screen up)
  const moveRightM = dN * rx + dE * ry; // > 0 => move ➡ (screen right)

  // Reserve room for right-side red move cards cleanly on radar
  const radarCenterOffsetX = size.w >= 340 ? -34 : -24;
  const cx = size.w / 2 + radarCenterOffsetX;
  const cy = size.h / 2;
  const radarRadiusPx = Math.max(66, Math.min((size.w - 92) / 2, size.h / 2 - 26));
  const pxPerMeter = radarRadiusPx / maxRangeM;

  // Target is centered at (cx, cy). Target -> Prism offset in screen coordinates:
  // Prism is to the LEFT (-dx) if operator must move RIGHT (moveRightM > 0)
  // Prism is BELOW (+dy in SVG) if operator must move UP (moveUpM > 0)
  const rawDxPx = -moveRightM * pxPerMeter;
  const rawDyPx = moveUpM * pxPerMeter;
  const rawPxDist = Math.hypot(rawDxPx, rawDyPx);
  const isClamped = rawPxDist > radarRadiusPx - 6;
  const clampedScale = isClamped ? (radarRadiusPx - 6) / rawPxDist : 1;
  const prismSx = cx + rawDxPx * clampedScale;
  const prismSy = cy + rawDyPx * clampedScale;

  // Compute screen angle (degrees, 0 = UP) for large green chevron pointing toward target
  const chevronDeg = (Math.atan2(moveRightM, moveUpM) * 180) / Math.PI;

  // North arrow angle in current view (0 = North UP)
  const northArrowDeg = (-upAzRad * 180) / Math.PI;

  // TS direction badge around outer circle
  const azToTs = Math.atan2(stationY - target.y, stationX - target.x);
  const tsDirRight = Math.cos(azToTs) * rx + Math.sin(azToTs) * ry;
  const tsDirUp = Math.cos(azToTs) * ux + Math.sin(azToTs) * uy;
  const tsBadgeX = cx + (radarRadiusPx + 14) * tsDirRight;
  const tsBadgeY = cy - (radarRadiusPx + 14) * tsDirUp;

  const tolRadiusPx = Math.max(
    4,
    Math.min(radarRadiusPx * 0.65, (toleranceMm / 1000) * pxPerMeter)
  );

  // Interactive simulator tap/drag on white radar
  const moveSimFromPointer = (clientX: number, clientY: number) => {
    if (!isSimulator || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const sx = ((clientX - rect.left) / rect.width) * size.w;
    const sy = ((clientY - rect.top) / rect.height) * size.h;
    const effPpm = isFarChevronMode ? radarRadiusPx / 15 : pxPerMeter;
    const mRight = (sx - cx) / effPpm;
    const mUp = -(sy - cy) / effPpm;

    const worldX = target.x + mUp * ux + mRight * rx;
    const worldY = target.y + mUp * uy + mRight * ry;
    onMoveSimPrism(Number(worldX.toFixed(3)), Number(worldY.toFixed(3)), target.z);
  };

  const stepRange = (dir: -1 | 1) => {
    const cur = manualRangeM ?? pickAutoRangeM(distM);
    const idx = RANGE_STEPS_M.findIndex((s) => s >= cur);
    const baseIdx = idx === -1 ? RANGE_STEPS_M.length - 1 : idx;
    const nextIdx = Math.max(0, Math.min(RANGE_STEPS_M.length - 1, baseIdx + dir));
    setManualRangeM(RANGE_STEPS_M[nextIdx]);
  };

  const cycleOrientMode = () => {
    setOrientMode((m) =>
      m === 'mirror' ? 'compass' : m === 'compass' ? 'instrument' : 'mirror'
    );
  };

  const orientLabel =
    orientMode === 'mirror'
      ? 'ミラー'
      : orientMode === 'compass'
      ? 'コンパス'
      : '器械';

  const lrZero = Math.abs(moveRightM) * 1000 <= toleranceMm;
  const udZero = Math.abs(moveUpM) * 1000 <= toleranceMm;

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-white text-slate-900">
      {/* Top Control Strip on Radar (Pattern A) */}
      <div className="px-2.5 py-1.5 bg-[#F6F5F0] text-slate-900 border-b border-amber-200 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-[11px] font-bold text-slate-500 shrink-0">画面上方向</span>
          <button
            type="button"
            onClick={cycleOrientMode}
            className="min-h-[34px] px-2.5 rounded-xl bg-white hover:bg-[#FEF9C3] border-2 border-amber-300 text-xs font-extrabold text-[#92400E] flex items-center gap-1.5 whitespace-nowrap shadow-2xs"
          >
            <IconCadTsSlew className="w-4 h-4 shrink-0" />
            <span>{orientLabel}</span>
            <ArrowLeftRight className="w-3 h-3 text-slate-500" />
          </button>
          <span
            className={`px-2 py-1 rounded-xl font-mono text-[11px] font-extrabold tabular-nums ${
              inTol
                ? 'bg-emerald-600 text-white'
                : 'bg-[#FEF9C3] text-[#92400E] border border-[#EAB308]'
            }`}
          >
            {inTol ? `✓ OK (${radialMm}mm)` : `残 ${distM >= 1 ? `${distM.toFixed(2)}m` : `${radialMm}mm`}`}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {manualRangeM !== null && (
            <button
              type="button"
              onClick={() => setManualRangeM(null)}
              className="min-h-[32px] px-2.5 rounded-xl bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-[11px] font-extrabold text-slate-950 whitespace-nowrap"
            >
              自動
            </button>
          )}
          <button
            type="button"
            onClick={() => stepRange(-1)}
            aria-label="レーダー拡大"
            className="w-8 h-8 rounded-xl bg-white hover:bg-[#FEF9C3] border-2 border-amber-300 text-slate-900 flex items-center justify-center shadow-2xs"
          >
            <IconZoomInColor className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => stepRange(1)}
            aria-label="レーダー縮小"
            className="w-8 h-8 rounded-xl bg-white hover:bg-[#FEF9C3] border-2 border-amber-300 text-slate-900 flex items-center justify-center shadow-2xs"
          >
            <IconZoomOutColor className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Main High-Contrast Sunlight-Readable White Radar Canvas */}
      <div
        ref={wrapRef}
        className="relative flex-1 min-h-[210px] bg-white touch-none select-none overflow-hidden"
      >
        <svg
          ref={svgRef}
          viewBox={`0 0 ${size.w} ${size.h}`}
          preserveAspectRatio="none"
          className={`w-full h-full block ${isSimulator ? 'cursor-crosshair' : ''}`}
          onPointerDown={(e) => {
            if (!isSimulator) return;
            (e.currentTarget as Element).setPointerCapture(e.pointerId);
            setIsDraggingSim(true);
            moveSimFromPointer(e.clientX, e.clientY);
          }}
          onPointerMove={(e) => {
            if (!isSimulator || !isDraggingSim) return;
            moveSimFromPointer(e.clientX, e.clientY);
          }}
          onPointerUp={() => setIsDraggingSim(false)}
          onPointerCancel={() => setIsDraggingSim(false)}
        >
          <rect x="0" y="0" width={size.w} height={size.h} fill="#FFFFFF" />

          {/* Top-left North Compass Indicator */}
          <g transform={`translate(22, 24) rotate(${northArrowDeg})`}>
            <circle r="13" fill="#F8FAFC" stroke="#94A3B8" strokeWidth="1.2" />
            <polygon points="0,-9 3.5,2 0,-0.5 -3.5,2" fill="#DC2626" />
            <text
              x="0"
              y="10"
              textAnchor="middle"
              fontSize="7.5"
              fontWeight="800"
              fill="#334155"
            >
              N
            </text>
          </g>

          {isFarChevronMode ? (
            /* FIELD-POCKET "5m以上" Green Directional Chevron View */
            <g>
              <g transform={`translate(${cx}, ${cy}) rotate(${chevronDeg})`}>
                <polygon
                  points="0,-78 54,48 0,16 -54,48"
                  fill="#16A34A"
                  stroke="#14532D"
                  strokeWidth="2.5"
                  strokeLinejoin="round"
                />
              </g>
              <text
                x={cx}
                y={cy + 88}
                textAnchor="middle"
                fontSize="24"
                fontWeight="900"
                fill="#0F172A"
                className="font-mono"
              >
                {distM.toFixed(1)} m
              </text>
              <text
                x={cx}
                y={cy + 108}
                textAnchor="middle"
                fontSize="11"
                fontWeight="700"
                fill="#15803D"
              >
                緑矢印の方向へ直進 ({target.name})
              </text>
            </g>
          ) : (
            /* FIELD-POCKET Bullseye Circle Radar (5m以内 / 1m以内 / 0.1m以内) */
            <g>
              {/* Outer Black Ring + Inner Dashed Half-Ring */}
              <circle
                cx={cx}
                cy={cy}
                r={radarRadiusPx}
                fill="#FFFFFF"
                stroke="#0F172A"
                strokeWidth="2"
              />
              <circle
                cx={cx}
                cy={cy}
                r={radarRadiusPx * 0.5}
                fill="none"
                stroke="#94A3B8"
                strokeWidth="1.2"
                strokeDasharray="4 4"
              />

              {/* Black Crosshair */}
              <line
                x1={cx - radarRadiusPx}
                y1={cy}
                x2={cx + radarRadiusPx}
                y2={cy}
                stroke="#334155"
                strokeWidth="1.2"
              />
              <line
                x1={cx}
                y1={cy - radarRadiusPx}
                x2={cx}
                y2={cy + radarRadiusPx}
                stroke="#334155"
                strokeWidth="1.2"
              />

              {/* Tolerance Bullseye Circle */}
              <circle
                cx={cx}
                cy={cy}
                r={tolRadiusPx}
                fill={inTol ? 'rgba(22, 163, 74, 0.25)' : 'rgba(22, 163, 74, 0.12)'}
                stroke="#16A34A"
                strokeWidth={inTol ? '2.5' : '1.4'}
              />

              {/* TS Direction Tag */}
              <g transform={`translate(${tsBadgeX}, ${tsBadgeY})`}>
                <rect
                  x="-22"
                  y="-9"
                  width="44"
                  height="17"
                  rx="4"
                  fill="#0F172A"
                />
                <text
                  x="0"
                  y="3"
                  textAnchor="middle"
                  fontSize="9"
                  fontWeight="800"
                  fill="#FACC15"
                >
                  TS {stationName.slice(0, 4)}
                </text>
              </g>

              {/* Target Point at Bullseye Center */}
              <circle
                cx={cx}
                cy={cy}
                r="5.5"
                fill={inTol ? '#16A34A' : '#FFFFFF'}
                stroke="#0F172A"
                strokeWidth="2.2"
              />
              <text
                x={cx + 8}
                y={cy - 8}
                fontSize="12"
                fontWeight="800"
                fill="#0F172A"
                paintOrder="stroke"
                stroke="#FFFFFF"
                strokeWidth="3"
                className="font-mono"
              >
                {target.name}
              </text>

              {/* Guide Vector Line */}
              {Math.hypot(prismSx - cx, prismSy - cy) > 4 && (
                <line
                  x1={prismSx}
                  y1={prismSy}
                  x2={cx}
                  y2={cy}
                  stroke={inTol ? '#16A34A' : '#DC2626'}
                  strokeWidth="2"
                  strokeDasharray="5 3"
                />
              )}

              {/* Prism Red Dot (turns Green when inTol) */}
              <g transform={`translate(${prismSx}, ${prismSy})`}>
                <circle
                  r="13"
                  fill={inTol ? '#16A34A' : '#DC2626'}
                  fillOpacity="0.18"
                  stroke={inTol ? '#16A34A' : '#DC2626'}
                  strokeWidth="1.8"
                />
                <circle
                  r="6"
                  fill={inTol ? '#16A34A' : '#DC2626'}
                  stroke="#FFFFFF"
                  strokeWidth="2"
                />
                <text
                  x="10"
                  y="14"
                  fontSize="13"
                  fontWeight="900"
                  fill={inTol ? '#15803D' : '#DC2626'}
                  paintOrder="stroke"
                  stroke="#FFFFFF"
                  strokeWidth="3.5"
                  className="font-mono"
                >
                  {distM.toFixed(3)}
                </text>
              </g>
            </g>
          )}
        </svg>

        {/* FIELD-POCKET Right-Side Vivid Red Move Cards (⬅/➡ & ⬆/⬇) */}
        <div className="absolute right-2 top-1/2 -translate-y-1/2 z-10 flex flex-col gap-2 w-[92px] sm:w-[104px] pointer-events-none">
          <div
            className={`rounded-xl px-2 py-2 text-center shadow-lg border ${
              lrZero
                ? 'bg-[#16A34A] border-emerald-700 text-white'
                : 'bg-[#DC2626] border-red-800 text-white'
            }`}
          >
            <div className="text-[11px] font-extrabold leading-none mb-0.5 opacity-95">
              {lrZero ? '✓ 左右OK' : moveRightM >= 0 ? '右へ ➡' : '⬅ 左へ'}
            </div>
            <div className="font-mono text-lg sm:text-xl font-black tabular-nums leading-tight">
              {Math.abs(moveRightM).toFixed(3)}
            </div>
          </div>

          <div
            className={`rounded-xl px-2 py-2 text-center shadow-lg border ${
              udZero
                ? 'bg-[#16A34A] border-emerald-700 text-white'
                : 'bg-[#DC2626] border-red-800 text-white'
            }`}
          >
            <div className="text-[11px] font-extrabold leading-none mb-0.5 opacity-95">
              {udZero ? '✓ 前後OK' : moveUpM >= 0 ? '前(上) ⬆' : '⬇ 後(下)'}
            </div>
            <div className="font-mono text-lg sm:text-xl font-black tabular-nums leading-tight">
              {Math.abs(moveUpM).toFixed(3)}
            </div>
          </div>
        </div>

        {/* Bottom-Left: Elevation Cut/Fill + Simulator Hint */}
        <div className="absolute left-2 bottom-2 z-10 flex flex-col gap-1 pointer-events-none">
          <div
            className={`px-2.5 py-1 rounded-lg text-xs font-mono font-extrabold shadow border ${
              Math.abs(guidance.cutFill) * 1000 <= toleranceMm
                ? 'bg-emerald-600 border-emerald-700 text-white'
                : guidance.cutFill >= 0
                ? 'bg-emerald-50 border-emerald-400 text-emerald-800'
                : 'bg-red-50 border-red-400 text-red-700'
            }`}
          >
            高低: {guidance.cutFill >= 0 ? '盛 +' : '切 '}
            {Math.abs(guidance.cutFill).toFixed(3)}m
          </div>
          {isSimulator && (
            <div className="px-2 py-1 rounded-xl bg-white/95 border border-[#EAB308] text-[10px] text-[#92400E] font-extrabold flex items-center gap-1 shadow-sm">
              <IconDemoMovePrism className="w-4 h-4 shrink-0" />
              <span>タップ/ドラッグで移動</span>
            </div>
          )}
        </div>

        {/* Bottom-Right: Distance Range Mode Badge */}
        <div className="absolute right-2 bottom-2 z-10 px-2.5 py-1 rounded-xl bg-white/95 border-2 border-amber-300 text-slate-900 text-xs font-extrabold font-mono shadow-sm pointer-events-none">
          {scaleLabel}
        </div>
      </div>
    </div>
  );
};
