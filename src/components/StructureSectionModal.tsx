import React, {useRef, useState} from 'react';
import {ArrowLeft, Minus, Pencil, Plus, Trash2, Undo2} from 'lucide-react';
import {CadStructure, CadStructureKind} from '../types/survey';

interface StructureSectionModalProps {
  structure: CadStructure;
  coordDecimals?: 3 | 4;
  onSave: (updated: CadStructure) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}

const STRUCTURE_LABELS: Record<CadStructureKind, string> = {
  gutter_u: 'U型側溝',
  gutter_l: 'L型側溝',
  catch_basin: '溜桝',
  manhole: '人孔・桝',
  cb: 'CB',
};

export const StructureSectionModal: React.FC<StructureSectionModalProps> = ({
  structure,
  coordDecimals = 3,
  onSave,
  onDelete,
  onClose,
}) => {
  const [kind, setKind] = useState<CadStructureKind>(structure.kind);
  const [label, setLabel] = useState<string>(structure.label);
  const [topZStr, setTopZStr] = useState<string>(structure.topZ.toFixed(coordDecimals));
  const [widthStr, setWidthStr] = useState<string>(String(structure.widthMm));
  const [depthStr, setDepthStr] = useState<string>(String(structure.depthMm));
  const [thicknessStr, setThicknessStr] = useState<string>(
    String(structure.thicknessMm ?? (structure.kind === 'cb' ? 120 : 50))
  );
  const [tiersStr, setTiersStr] = useState<string>(String(structure.tiers ?? 3));
  const [extraDimStr, setExtraDimStr] = useState<string>(
    String(structure.heightOrDiaMm ?? (structure.kind === 'catch_basin' ? 400 : 50))
  );
  const [sumpStr, setSumpStr] = useState<string>(String(structure.sumpMm ?? 150));
  const [pipeDiaStr, setPipeDiaStr] = useState<string>(String(structure.pipeDiaMm ?? 150));
  const [invertZStr, setInvertZStr] = useState<string>(
    (
      structure.invertZ ??
      Number((structure.topZ - structure.depthMm / 1000).toFixed(coordDecimals))
    ).toFixed(coordDecimals)
  );
  const [memo, setMemo] = useState<string>(structure.memo ?? '');
  const [sketchMode, setSketchMode] = useState<boolean>(false);
  const [sketchStrokes, setSketchStrokes] = useState<Array<Array<{x: number; y: number}>>>(
    structure.sketchStrokes ?? []
  );
  const [draftStroke, setDraftStroke] = useState<Array<{x: number; y: number}>>([]);
  const draftStrokeRef = useRef<Array<{x: number; y: number}>>([]);
  const drawingRef = useRef(false);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const isGutter = kind === 'gutter_u' || kind === 'gutter_l';
  const isCb = kind === 'cb';

  const thicknessMm = Math.max(40, parseFloat(thicknessStr) || (isCb ? 120 : 50));
  const tiers = Math.max(1, Math.min(25, Math.round(parseFloat(tiersStr) || 3)));
  const widthMm = Math.max(50, parseFloat(widthStr) || 300);
  const depthMm = Math.max(50, parseFloat(depthStr) || (isCb ? tiers * 200 : 300));
  const extraDimMm = Math.max(0, parseFloat(extraDimStr) || 0);
  const sumpMm = Math.max(0, parseFloat(sumpStr) || 0);
  const pipeDiaMm = Math.max(0, parseFloat(pipeDiaStr) || 0);
  const topZ = parseFloat(topZStr) || 0;
  const bottomZ = topZ - depthMm / 1000;
  const invertZ = Number.isFinite(parseFloat(invertZStr)) ? parseFloat(invertZStr) : bottomZ;

  const handleKindChange = (nextKind: CadStructureKind) => {
    setKind(nextKind);
    if (nextKind === 'cb') {
      const nextTiers = Math.max(1, Math.round(parseFloat(tiersStr) || 3));
      if (!thicknessStr || thicknessStr === '50') setThicknessStr('120');
      setTiersStr(String(nextTiers));
      setDepthStr(String(nextTiers * 200));
      setInvertZStr((topZ - (nextTiers * 200) / 1000).toFixed(coordDecimals));
    } else if (nextKind === 'catch_basin' && (extraDimStr === '50' || extraDimStr === '0')) {
      setExtraDimStr('400');
    } else if ((nextKind === 'gutter_u' || nextKind === 'gutter_l') && extraDimStr === '400') {
      setExtraDimStr('50');
    }
  };

  const handleTiersChange = (nextTiers: number) => {
    const clamped = Math.max(1, Math.min(25, nextTiers));
    const nextDepth = clamped * 200;
    setTiersStr(String(clamped));
    setDepthStr(String(nextDepth));
    setInvertZStr((topZ - nextDepth / 1000).toFixed(coordDecimals));
  };

  const getSvgPt = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return {x: 160, y: 100};
    const r = svg.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(320, Number((((clientX - r.left) / r.width) * 320).toFixed(1)))),
      y: Math.max(0, Math.min(200, Number((((clientY - r.top) / r.height) * 200).toFixed(1)))),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!sketchMode) return;
    e.stopPropagation();
    try {
      (e.currentTarget as SVGSVGElement).setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    const pt = getSvgPt(e.clientX, e.clientY);
    drawingRef.current = true;
    draftStrokeRef.current = [pt];
    setDraftStroke([pt]);
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!sketchMode || !drawingRef.current) return;
    const pt = getSvgPt(e.clientX, e.clientY);
    const prev = draftStrokeRef.current;
    const last = prev[prev.length - 1];
    if (last && Math.hypot(pt.x - last.x, pt.y - last.y) < 2) return;
    const next = [...prev, pt];
    draftStrokeRef.current = next;
    setDraftStroke(next);
  };

  const handlePointerUp = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    const stroke = draftStrokeRef.current;
    if (stroke.length >= 2) {
      setSketchStrokes((prev) => [...prev, stroke]);
    }
    draftStrokeRef.current = [];
    setDraftStroke([]);
  };

  const handleSave = () => {
    onSave({
      ...structure,
      kind,
      label: label.trim() || STRUCTURE_LABELS[kind],
      topZ: Number(topZ.toFixed(4)),
      widthMm: isCb ? thicknessMm : widthMm,
      depthMm,
      thicknessMm: isCb ? thicknessMm : isGutter ? extraDimMm : undefined,
      tiers: isCb ? tiers : undefined,
      heightOrDiaMm: isCb ? thicknessMm : extraDimMm,
      sumpMm: isGutter || isCb ? undefined : sumpMm,
      pipeDiaMm: isGutter || isCb ? undefined : pipeDiaMm,
      invertZ: Number(invertZ.toFixed(4)),
      memo: memo.trim(),
      sketchStrokes,
    });
  };

  // Compute proportional box geometry inside SVG 320x200
  const maxInnerW = 140;
  const maxInnerH = 96;
  const scale = Math.min(maxInnerW / Math.max(150, widthMm), maxInnerH / Math.max(150, depthMm));
  const innerW = Math.max(48, Math.min(maxInnerW, widthMm * scale));
  const innerH = Math.max(48, Math.min(maxInnerH, depthMm * scale));
  const wallT = 14;
  const cx = 156;
  const topY = 40;
  const leftX = cx - innerW / 2;
  const rightX = cx + innerW / 2;
  const botY = topY + innerH;
  const sumpH =
    !isGutter && !isCb && depthMm > 0
      ? Math.min(innerH * 0.45, (sumpMm / depthMm) * innerH)
      : 0;
  const pipeY = botY - sumpH;

  // CB cross-section geometry
  const cbCourseDrawCount = Math.min(10, Math.max(1, tiers));
  const cbWallH = 104;
  const cbWallW = Math.max(18, Math.min(46, Math.round((thicknessMm / 150) * 30)));
  const cbLeftX = cx - cbWallW / 2;
  const cbRightX = cx + cbWallW / 2;
  const cbBotY = topY + cbWallH;
  const cbCourseH = cbWallH / cbCourseDrawCount;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md rounded-t-2xl sm:rounded-xl bg-white text-slate-900 border border-slate-200 shadow-2xl overflow-hidden pb-safe max-h-[92vh] flex flex-col"
      >
        {/* Header */}
        <div className="bg-[#FACC15] border-b border-[#CA8A04] text-slate-950 px-2.5 py-2 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-1 min-w-0">
            <button
              type="button"
              onClick={onClose}
              aria-label="閉じる"
              className="min-w-[40px] min-h-[40px] rounded-lg hover:bg-black/10 flex items-center justify-center shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <div className="text-sm font-extrabold truncate">
                {STRUCTURE_LABELS[kind]} 断面図
              </div>
              {structure.pointName && (
                <div className="text-[10.5px] text-amber-950 font-mono truncate">
                  測点 {structure.pointName} · 天端EL {topZ.toFixed(coordDecimals)}m
                </div>
              )}
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => onDelete(structure.id)}
              aria-label="構造物を削除"
              className="min-w-[38px] min-h-[38px] rounded-lg bg-red-600/90 hover:bg-red-600 text-white flex items-center justify-center"
            >
              <Trash2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="min-h-[38px] px-4 rounded-lg bg-slate-900 text-[#FACC15] hover:bg-slate-800 text-xs font-extrabold"
            >
              保存
            </button>
          </div>
        </div>

        <div className="p-3 space-y-3 text-xs overflow-y-auto">
          {/* Structure Kind + Name */}
          <div className="grid grid-cols-5 gap-1">
            {(Object.keys(STRUCTURE_LABELS) as CadStructureKind[]).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => handleKindChange(k)}
                className={`min-h-[38px] px-1 rounded-lg border text-[11px] font-bold transition-colors ${
                  kind === k
                    ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 font-extrabold'
                    : 'bg-slate-50 border-slate-300 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {STRUCTURE_LABELS[k]}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <label className="text-[11px] font-bold text-slate-600 shrink-0">名称</label>
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              className="flex-1 h-10 px-2.5 rounded-lg bg-slate-50 border border-slate-300 font-bold text-slate-900 text-sm"
            />
          </div>

          {/* Interactive SVG Cross-Section Diagram + Sketch Overlay */}
          <div className="rounded-xl border border-slate-300 bg-slate-50 overflow-hidden">
            <div className="px-2.5 py-1.5 bg-slate-100 border-b border-slate-200 flex items-center justify-between gap-2">
              <span className="text-[11px] font-extrabold text-slate-700">断面形状・手書きメモ</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setSketchMode((v) => !v)}
                  className={`min-h-[32px] px-2.5 rounded-lg border text-[11px] font-bold flex items-center gap-1 ${
                    sketchMode
                      ? 'bg-red-600 border-red-600 text-white'
                      : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>{sketchMode ? '手書き中' : '手書き'}</span>
                </button>
                {sketchStrokes.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSketchStrokes((prev) => prev.slice(0, -1))}
                    className="min-h-[32px] px-2.5 rounded-lg bg-white border border-slate-300 text-[11px] font-bold text-slate-700 flex items-center gap-1"
                  >
                    <Undo2 className="w-3.5 h-3.5" />
                    <span>戻す</span>
                  </button>
                )}
              </div>
            </div>

            <svg
              ref={svgRef}
              viewBox="0 0 320 200"
              className={`w-full h-44 block bg-white ${
                sketchMode ? 'cursor-crosshair touch-none' : ''
              }`}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
            >
              {isCb ? (
                /* CB (コンクリートブロック積み) 断面 */
                <>
                  {/* Ground lines left/right */}
                  <line
                    x1="18"
                    y1={cbBotY - 10}
                    x2={cbLeftX}
                    y2={cbBotY - 10}
                    stroke="#94A3B8"
                    strokeWidth="1.5"
                    strokeDasharray="4 3"
                  />
                  <line
                    x1={cbRightX}
                    y1={topY + cbWallH * 0.45}
                    x2="302"
                    y2={topY + cbWallH * 0.45}
                    stroke="#94A3B8"
                    strokeWidth="1.5"
                    strokeDasharray="4 3"
                  />

                  {/* Concrete footing base */}
                  <rect
                    x={cbLeftX - 18}
                    y={cbBotY}
                    width={cbWallW + 36}
                    height="12"
                    rx="1"
                    fill="#94A3B8"
                    stroke="#334155"
                    strokeWidth="1.8"
                  />

                  {/* Stacked CB courses */}
                  {Array.from({length: cbCourseDrawCount}).map((_, i) => {
                    const cy = topY + i * cbCourseH;
                    return (
                      <g key={i}>
                        <rect
                          x={cbLeftX}
                          y={cy}
                          width={cbWallW}
                          height={cbCourseH}
                          fill={i % 2 === 0 ? '#E2E8F0' : '#CBD5E1'}
                          stroke="#334155"
                          strokeWidth="1.6"
                        />
                        <rect
                          x={cbLeftX + cbWallW * 0.28}
                          y={cy + Math.max(1.5, cbCourseH * 0.22)}
                          width={cbWallW * 0.44}
                          height={Math.max(2, cbCourseH * 0.56)}
                          fill="#F8FAFC"
                          stroke="#64748B"
                          strokeWidth="0.8"
                        />
                      </g>
                    );
                  })}

                  {/* Thickness dimension line at top */}
                  <line
                    x1={cbLeftX}
                    y1={topY - 12}
                    x2={cbRightX}
                    y2={topY - 12}
                    stroke="#CA8A04"
                    strokeWidth="1.4"
                  />
                  <line
                    x1={cbLeftX}
                    y1={topY - 16}
                    x2={cbLeftX}
                    y2={topY - 4}
                    stroke="#CA8A04"
                    strokeWidth="1.2"
                  />
                  <line
                    x1={cbRightX}
                    y1={topY - 16}
                    x2={cbRightX}
                    y2={topY - 4}
                    stroke="#CA8A04"
                    strokeWidth="1.2"
                  />
                  <text
                    x={cx}
                    y={topY - 18}
                    textAnchor="middle"
                    fontSize="10"
                    fontWeight="800"
                    fill="#92400E"
                    className="font-mono"
                  >
                    厚 t {thicknessMm}mm
                  </text>

                  {/* Height & Courses dimension line on left */}
                  <line
                    x1={cbLeftX - 24}
                    y1={topY}
                    x2={cbLeftX - 24}
                    y2={cbBotY}
                    stroke="#CA8A04"
                    strokeWidth="1.4"
                  />
                  <line
                    x1={cbLeftX - 28}
                    y1={topY}
                    x2={cbLeftX - 20}
                    y2={topY}
                    stroke="#CA8A04"
                    strokeWidth="1.4"
                  />
                  <line
                    x1={cbLeftX - 28}
                    y1={cbBotY}
                    x2={cbLeftX - 20}
                    y2={cbBotY}
                    stroke="#CA8A04"
                    strokeWidth="1.4"
                  />
                  <text
                    x={cbLeftX - 30}
                    y={(topY + cbBotY) / 2 - 2}
                    textAnchor="end"
                    fontSize="10.5"
                    fontWeight="800"
                    fill="#92400E"
                    className="font-mono"
                  >
                    {tiers}段
                  </text>
                  <text
                    x={cbLeftX - 30}
                    y={(topY + cbBotY) / 2 + 11}
                    textAnchor="end"
                    fontSize="9.5"
                    fontWeight="800"
                    fill="#475569"
                    className="font-mono"
                  >
                    H {depthMm}
                  </text>

                  {/* Elevation callouts */}
                  <text
                    x="14"
                    y={topY - 8}
                    fontSize="10"
                    fontWeight="800"
                    fill="#0F172A"
                    className="font-mono"
                  >
                    天端 {topZ.toFixed(coordDecimals)}m
                  </text>
                  <text
                    x={cx}
                    y={cbBotY + 26}
                    textAnchor="middle"
                    fontSize="10.5"
                    fontWeight="800"
                    fill="#047857"
                    className="font-mono"
                  >
                    底面 {bottomZ.toFixed(coordDecimals)}m
                  </text>
                </>
              ) : (
                <>
                  {/* Ground line */}
                  <line
                    x1="14"
                    y1={topY}
                    x2={leftX - wallT}
                    y2={topY}
                    stroke="#94A3B8"
                    strokeWidth="1.5"
                    strokeDasharray="4 3"
                  />
                  <line
                    x1={rightX + wallT}
                    y1={topY}
                    x2="306"
                    y2={topY}
                    stroke="#94A3B8"
                    strokeWidth="1.5"
                    strokeDasharray="4 3"
                  />

                  {kind === 'gutter_l' ? (
                    /* L型側溝断面 */
                    <path
                      d={`M ${leftX - wallT} ${topY - 22} L ${leftX} ${topY - 22} L ${leftX} ${
                        botY - 8
                      } L ${rightX + wallT} ${botY} L ${rightX + wallT} ${botY + wallT} L ${
                        leftX - wallT
                      } ${botY + wallT} Z`}
                      fill="#CBD5E1"
                      stroke="#334155"
                      strokeWidth="2"
                      strokeLinejoin="round"
                    />
                  ) : (
                    /* U型側溝 / 溜桝 / 人孔 断面 */
                    <>
                      <path
                        d={`M ${leftX - wallT} ${topY} L ${leftX} ${topY} L ${leftX} ${botY} L ${rightX} ${botY} L ${rightX} ${topY} L ${
                          rightX + wallT
                        } ${topY} L ${rightX + wallT} ${botY + wallT} L ${leftX - wallT} ${
                          botY + wallT
                        } Z`}
                        fill="#CBD5E1"
                        stroke="#334155"
                        strokeWidth="2"
                        strokeLinejoin="round"
                      />
                      {/* Grate / Lid */}
                      <rect
                        x={leftX - wallT + 2}
                        y={topY - 6}
                        width={innerW + wallT * 2 - 4}
                        height="6"
                        fill={isGutter ? '#94A3B8' : '#64748B'}
                        stroke="#334155"
                        strokeWidth="1.2"
                      />
                      {/* Sump & Pipe for Catch Basin / Manhole */}
                      {!isGutter && pipeDiaMm > 0 && (
                        <g>
                          <rect
                            x={rightX}
                            y={Math.max(topY + 8, pipeY - 14)}
                            width={wallT + 22}
                            height="14"
                            fill="#FEF3C7"
                            stroke="#D97706"
                            strokeWidth="1.5"
                          />
                          <text
                            x={rightX + wallT + 24}
                            y={Math.max(topY + 18, pipeY - 3)}
                            fontSize="9.5"
                            fontWeight="800"
                            fill="#92400E"
                            className="font-mono"
                          >
                            φ{pipeDiaMm}
                          </text>
                        </g>
                      )}
                      {!isGutter && sumpH > 4 && (
                        <rect
                          x={leftX + 1}
                          y={pipeY}
                          width={innerW - 2}
                          height={sumpH - 1}
                          fill="#FEF3C7"
                          fillOpacity="0.8"
                        />
                      )}
                    </>
                  )}

                  {/* Width dimension line */}
                  <line
                    x1={leftX}
                    y1={topY + innerH * 0.45}
                    x2={rightX}
                    y2={topY + innerH * 0.45}
                    stroke="#CA8A04"
                    strokeWidth="1.4"
                  />
                  <rect
                    x={cx - 28}
                    y={topY + innerH * 0.45 - 8}
                    width="56"
                    height="15"
                    rx="3"
                    fill="rgba(255,255,255,0.92)"
                  />
                  <text
                    x={cx}
                    y={topY + innerH * 0.45 + 3}
                    textAnchor="middle"
                    fontSize="10"
                    fontWeight="800"
                    fill="#92400E"
                    className="font-mono"
                  >
                    W {widthMm}
                  </text>

                  {/* Depth dimension line */}
                  <line
                    x1={leftX - wallT - 16}
                    y1={topY}
                    x2={leftX - wallT - 16}
                    y2={botY}
                    stroke="#CA8A04"
                    strokeWidth="1.4"
                  />
                  <line
                    x1={leftX - wallT - 20}
                    y1={topY}
                    x2={leftX - wallT - 12}
                    y2={topY}
                    stroke="#CA8A04"
                    strokeWidth="1.4"
                  />
                  <line
                    x1={leftX - wallT - 20}
                    y1={botY}
                    x2={leftX - wallT - 12}
                    y2={botY}
                    stroke="#CA8A04"
                    strokeWidth="1.4"
                  />
                  <text
                    x={leftX - wallT - 22}
                    y={(topY + botY) / 2 + 3}
                    textAnchor="end"
                    fontSize="10"
                    fontWeight="800"
                    fill="#92400E"
                    className="font-mono"
                  >
                    H {depthMm}
                  </text>

                  {/* Elevation callouts */}
                  <text
                    x="14"
                    y={topY - 8}
                    fontSize="10"
                    fontWeight="800"
                    fill="#0F172A"
                    className="font-mono"
                  >
                    天端 {topZ.toFixed(coordDecimals)}m
                  </text>
                  <text
                    x={cx}
                    y={botY + wallT + 15}
                    textAnchor="middle"
                    fontSize="10.5"
                    fontWeight="800"
                    fill="#047857"
                    className="font-mono"
                  >
                    {isGutter ? '敷高' : '桝底'} {bottomZ.toFixed(coordDecimals)}m
                    {!isGutter ? ` / 管底 ${invertZ.toFixed(coordDecimals)}m` : ''}
                  </text>
                </>
              )}

              {/* Handwritten sketch annotations */}
              {sketchStrokes.map((st, idx) => (
                <polyline
                  key={idx}
                  points={st.map((p) => `${p.x},${p.y}`).join(' ')}
                  fill="none"
                  stroke="#DC2626"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  pointerEvents="none"
                />
              ))}
              {draftStroke.length >= 2 && (
                <polyline
                  points={draftStroke.map((p) => `${p.x},${p.y}`).join(' ')}
                  fill="none"
                  stroke="#DC2626"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  pointerEvents="none"
                />
              )}
            </svg>
          </div>

          {/* Numeric Dimension Inputs */}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[10.5px] font-bold text-slate-600 mb-0.5">
                天端高 EL (m)
              </label>
              <input
                type="number"
                step="0.001"
                value={topZStr}
                onChange={(e) => setTopZStr(e.target.value)}
                className="w-full h-10 px-2.5 rounded-lg bg-slate-50 border border-slate-300 font-mono font-bold text-right text-sm"
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-0.5">
                <label className="text-[10.5px] font-bold text-slate-600">
                  {isCb ? '底面高 EL (m)' : isGutter ? '敷高 EL (m)' : '管底高 EL (m)'}
                </label>
                <button
                  type="button"
                  onClick={() => setInvertZStr((topZ - depthMm / 1000).toFixed(coordDecimals))}
                  className="text-[10.5px] font-bold text-[#92400E] hover:underline"
                >
                  Hから計算
                </button>
              </div>
              <input
                type="number"
                step="0.001"
                value={invertZStr}
                onChange={(e) => setInvertZStr(e.target.value)}
                className="w-full h-10 px-2.5 rounded-lg bg-slate-50 border border-slate-300 font-mono font-bold text-right text-sm"
              />
            </div>

            {isCb ? (
              <>
                <div>
                  <div className="flex items-center justify-between mb-0.5">
                    <label className="text-[10.5px] font-bold text-slate-600">厚み t (mm)</label>
                    <div className="flex gap-1">
                      {[100, 120, 150].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setThicknessStr(String(preset))}
                          className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold ${
                            thicknessMm === preset
                              ? 'bg-[#FACC15] border border-[#CA8A04] text-slate-950 font-extrabold'
                              : 'bg-slate-200 text-slate-700'
                          }`}
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                  </div>
                  <input
                    type="number"
                    step="10"
                    value={thicknessStr}
                    onChange={(e) => setThicknessStr(e.target.value)}
                    className="w-full h-10 px-2.5 rounded-lg bg-slate-50 border border-slate-300 font-mono font-bold text-right text-sm"
                  />
                </div>
                <div>
                  <label className="block text-[10.5px] font-bold text-slate-600 mb-0.5">
                    段数 (段 · 1段=200mm)
                  </label>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      aria-label="段数を減らす"
                      onClick={() => handleTiersChange(tiers - 1)}
                      className="w-10 h-10 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 flex items-center justify-center text-slate-800 shrink-0"
                    >
                      <Minus className="w-4 h-4" />
                    </button>
                    <input
                      type="number"
                      min={1}
                      max={25}
                      step="1"
                      value={tiersStr}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setTiersStr(raw);
                        const n = parseInt(raw, 10);
                        if (Number.isFinite(n) && n >= 1) {
                          const d = Math.min(25, n) * 200;
                          setDepthStr(String(d));
                          setInvertZStr((topZ - d / 1000).toFixed(coordDecimals));
                        }
                      }}
                      className="flex-1 min-w-0 h-10 px-2 rounded-lg bg-slate-50 border border-slate-300 font-mono font-bold text-center text-sm"
                    />
                    <button
                      type="button"
                      aria-label="段数を増やす"
                      onClick={() => handleTiersChange(tiers + 1)}
                      className="w-10 h-10 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 flex items-center justify-center text-slate-800 shrink-0"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                <div className="col-span-2">
                  <div className="flex items-center justify-between mb-0.5">
                    <label className="text-[10.5px] font-bold text-slate-600">
                      高さ H (mm)
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        const d = tiers * 200;
                        setDepthStr(String(d));
                        setInvertZStr((topZ - d / 1000).toFixed(coordDecimals));
                      }}
                      className="text-[10.5px] font-bold text-[#92400E] hover:underline"
                    >
                      段数×200mmに戻す
                    </button>
                  </div>
                  <input
                    type="number"
                    step="10"
                    value={depthStr}
                    onChange={(e) => setDepthStr(e.target.value)}
                    className="w-full h-10 px-2.5 rounded-lg bg-slate-50 border border-slate-300 font-mono font-bold text-right text-sm"
                  />
                </div>
              </>
            ) : (
              <>
                <div>
                  <label className="block text-[10.5px] font-bold text-slate-600 mb-0.5">
                    {kind === 'manhole' ? '内径 W (mm)' : '内幅 W (mm)'}
                  </label>
                  <input
                    type="number"
                    step="10"
                    value={widthStr}
                    onChange={(e) => setWidthStr(e.target.value)}
                    className="w-full h-10 px-2.5 rounded-lg bg-slate-50 border border-slate-300 font-mono font-bold text-right text-sm"
                  />
                </div>
                <div>
                  <label className="block text-[10.5px] font-bold text-slate-600 mb-0.5">
                    深さ H (mm)
                  </label>
                  <input
                    type="number"
                    step="10"
                    value={depthStr}
                    onChange={(e) => setDepthStr(e.target.value)}
                    className="w-full h-10 px-2.5 rounded-lg bg-slate-50 border border-slate-300 font-mono font-bold text-right text-sm"
                  />
                </div>

                <div>
                  <label className="block text-[10.5px] font-bold text-slate-600 mb-0.5">
                    {isGutter ? '蓋厚 t (mm)' : '奥行 D (mm)'}
                  </label>
                  <input
                    type="number"
                    step="10"
                    value={extraDimStr}
                    onChange={(e) => setExtraDimStr(e.target.value)}
                    className="w-full h-10 px-2.5 rounded-lg bg-slate-50 border border-slate-300 font-mono font-bold text-right text-sm"
                  />
                </div>
                {!isGutter && (
                  <div>
                    <label className="block text-[10.5px] font-bold text-slate-600 mb-0.5">
                      泥溜深 (mm) / 管径φ
                    </label>
                    <div className="grid grid-cols-2 gap-1">
                      <input
                        type="number"
                        step="10"
                        value={sumpStr}
                        onChange={(e) => setSumpStr(e.target.value)}
                        aria-label="泥溜深"
                        className="w-full h-10 px-1.5 rounded-lg bg-slate-50 border border-slate-300 font-mono font-bold text-right text-sm"
                      />
                      <input
                        type="number"
                        step="25"
                        value={pipeDiaStr}
                        onChange={(e) => setPipeDiaStr(e.target.value)}
                        aria-label="管径"
                        className="w-full h-10 px-1.5 rounded-lg bg-slate-50 border border-slate-300 font-mono font-bold text-right text-sm"
                      />
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Text Memo */}
          <div>
            <label className="block text-[10.5px] font-bold text-slate-600 mb-0.5">メモ</label>
            <textarea
              rows={2}
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
              placeholder={
                isCb
                  ? '例: CB120 3段積み・フェンス基礎兼用'
                  : '例: U300蓋付・φ150塩ビ接続・泥堆積あり'
              }
              className="w-full px-2.5 py-2 rounded-lg bg-slate-50 border border-slate-300 text-xs font-bold text-slate-900 resize-none"
            />
          </div>

          <button
            type="button"
            onClick={handleSave}
            className="w-full min-h-[46px] rounded-xl bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold text-sm"
          >
            保存して閉じる
          </button>
        </div>
      </div>
    </div>
  );
};
