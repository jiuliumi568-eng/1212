import React, {useRef, useState} from 'react';
import {
  Check,
  Circle,
  Edit3,
  Minus,
  MousePointer,
  PenTool,
  Shapes,
  Square,
  Trash2,
  Type,
  Undo2,
  X,
} from 'lucide-react';
import {JobPhoto} from '../types/survey';

type EditorTool =
  | 'select'
  | 'line'
  | 'polyline'
  | 'leader'
  | 'circle'
  | 'rect'
  | 'mark'
  | 'text'
  | 'memo';

type LineDashKind = 'solid' | 'dashed' | 'dashdot';
type MarkShape = 'circle' | 'cross' | 'triangle' | 'square';

interface DrawElement {
  id: string;
  tool: Exclude<EditorTool, 'select'>;
  color: string;
  width: number; // normalized in 1000-unit canvas width
  dash: LineDashKind;
  pts: Array<{x: number; y: number}>; // normalized 0..1 of image width/height
  text?: string;
  markShape?: MarkShape;
}

interface PhotoEditorModalProps {
  photo: JobPhoto;
  onSave: (updatedDataUrl: string, sizeKb: number) => void;
  onClose: () => void;
}

const COLOR_SWATCHES = [
  {hex: '#EF4444', label: '赤'},
  {hex: '#FACC15', label: '黄'},
  {hex: '#0EA5E9', label: '青'},
  {hex: '#10B981', label: '緑'},
  {hex: '#FFFFFF', label: '白'},
  {hex: '#0F172A', label: '黒'},
];

const SIZE_OPTIONS = [
  {label: '細', value: 3},
  {label: '中', value: 6},
  {label: '太', value: 10},
];

function dashArrayFor(dash: LineDashKind, w: number): string | undefined {
  if (dash === 'dashed') return `${w * 3} ${w * 2}`;
  if (dash === 'dashdot') return `${w * 4} ${w * 1.5} ${w} ${w * 1.5}`;
  return undefined;
}

export const PhotoEditorModal: React.FC<PhotoEditorModalProps> = ({
  photo,
  onSave,
  onClose,
}) => {
  const [elements, setElements] = useState<DrawElement[]>([]);
  const [tool, setTool] = useState<EditorTool>('line');
  const [color, setColor] = useState<string>('#EF4444');
  const [strokeSize, setStrokeSize] = useState<number>(6);
  const [dash, setDash] = useState<LineDashKind>('solid');
  const [markShape, setMarkShape] = useState<MarkShape>('circle');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [imgSize, setImgSize] = useState<{w: number; h: number}>({w: 1000, h: 750});
  const [draftEl, setDraftEl] = useState<DrawElement | null>(null);
  const [polyPts, setPolyPts] = useState<Array<{x: number; y: number}>>([]);
  const [leaderStep, setLeaderStep] = useState<{
    p1: {x: number; y: number};
    p2: {x: number; y: number};
    p3?: {x: number; y: number};
  } | null>(null);
  const [textDialog, setTextDialog] = useState<{
    mode: 'new_text' | 'new_leader' | 'edit_existing';
    pt?: {x: number; y: number};
    leaderPts?: Array<{x: number; y: number}>;
    targetId?: string;
    value: string;
  } | null>(null);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);

  const selectedEl = elements.find((e) => e.id === selectedId) ?? null;

  const getNormPt = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return {x: 0.5, y: 0.5};
    const r = svg.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (clientX - r.left) / Math.max(1, r.width))),
      y: Math.max(0, Math.min(1, (clientY - r.top) / Math.max(1, r.height))),
    };
  };

  const applyAttrToSelected = (patch: Partial<DrawElement>) => {
    if (!selectedId) return;
    setElements((prev) => prev.map((el) => (el.id === selectedId ? {...el, ...patch} : el)));
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (textDialog) return;
    const pt = getNormPt(e.clientX, e.clientY);

    if (tool === 'select') {
      if ((e.target as Element).tagName === 'svg') {
        setSelectedId(null);
      }
      return;
    }

    if (tool === 'mark') {
      const id = `el_${Date.now()}`;
      setElements((prev) => [
        ...prev,
        {
          id,
          tool: 'mark',
          color,
          width: strokeSize,
          dash: 'solid',
          pts: [pt],
          markShape,
        },
      ]);
      return;
    }

    if (tool === 'text') {
      setTextDialog({mode: 'new_text', pt, value: ''});
      return;
    }

    if (tool === 'polyline') {
      setPolyPts((prev) => [...prev, pt]);
      return;
    }

    if (tool === 'leader') {
      (e.currentTarget as Element).setPointerCapture(e.pointerId);
      if (!leaderStep) {
        setLeaderStep({p1: pt, p2: pt});
      } else {
        setLeaderStep({...leaderStep, p3: pt});
      }
      return;
    }

    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const id = `el_${Date.now()}`;
    setDraftEl({
      id,
      tool,
      color,
      width: strokeSize,
      dash,
      pts: tool === 'memo' ? [pt] : [pt, pt],
    });
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const pt = getNormPt(e.clientX, e.clientY);
    if (tool === 'leader' && leaderStep && e.buttons === 1) {
      if (!leaderStep.p3) {
        setLeaderStep({...leaderStep, p2: pt});
      } else {
        setLeaderStep({...leaderStep, p3: pt});
      }
      return;
    }
    if (!draftEl) return;
    if (draftEl.tool === 'memo') {
      setDraftEl({...draftEl, pts: [...draftEl.pts, pt]});
    } else {
      setDraftEl({...draftEl, pts: [draftEl.pts[0], pt]});
    }
  };

  const handlePointerUp = () => {
    if (tool === 'leader' && leaderStep) {
      if (!leaderStep.p3) {
        // Wait for second drag/tap for shoulder line, or auto-extend shoulder horizontally if user just dragged once cleanly
        const dist = Math.hypot(leaderStep.p2.x - leaderStep.p1.x, leaderStep.p2.y - leaderStep.p1.y);
        if (dist < 0.015) {
          setLeaderStep(null);
        }
      } else {
        setTextDialog({
          mode: 'new_leader',
          leaderPts: [leaderStep.p1, leaderStep.p2, leaderStep.p3],
          value: '',
        });
        setLeaderStep(null);
      }
      return;
    }
    if (!draftEl) return;
    if (draftEl.tool === 'memo') {
      if (draftEl.pts.length >= 2) {
        setElements((prev) => [...prev, draftEl]);
      }
    } else if (draftEl.pts.length >= 2) {
      const len = Math.hypot(
        draftEl.pts[1].x - draftEl.pts[0].x,
        draftEl.pts[1].y - draftEl.pts[0].y
      );
      if (len >= 0.012) {
        setElements((prev) => [...prev, draftEl]);
      }
    }
    setDraftEl(null);
  };

  const handleCommitPolyline = () => {
    if (polyPts.length >= 2) {
      setElements((prev) => [
        ...prev,
        {
          id: `el_${Date.now()}`,
          tool: 'polyline',
          color,
          width: strokeSize,
          dash,
          pts: polyPts,
        },
      ]);
    }
    setPolyPts([]);
  };

  const handleSaveFlatten = () => {
    const img = imgRef.current;
    if (!img) return;
    const w = img.naturalWidth || imgSize.w;
    const h = img.naturalHeight || imgSize.h;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(img, 0, 0, w, h);
    const scale = w / 1000;

    const applyDash = (d: LineDashKind, lw: number) => {
      if (d === 'dashed') ctx.setLineDash([lw * 3, lw * 2]);
      else if (d === 'dashdot') ctx.setLineDash([lw * 4, lw * 1.5, lw, lw * 1.5]);
      else ctx.setLineDash([]);
    };

    elements.forEach((el) => {
      const lw = Math.max(1.5, el.width * scale);
      ctx.strokeStyle = el.color;
      ctx.fillStyle = el.color;
      ctx.lineWidth = lw;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      applyDash(el.dash, lw);

      const px = (p: {x: number; y: number}) => ({x: p.x * w, y: p.y * h});

      if (el.tool === 'line' && el.pts.length >= 2) {
        const a = px(el.pts[0]);
        const b = px(el.pts[1]);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      } else if ((el.tool === 'polyline' || el.tool === 'memo') && el.pts.length >= 2) {
        ctx.beginPath();
        el.pts.forEach((p, idx) => {
          const q = px(p);
          if (idx === 0) ctx.moveTo(q.x, q.y);
          else ctx.lineTo(q.x, q.y);
        });
        ctx.stroke();
      } else if (el.tool === 'rect' && el.pts.length >= 2) {
        const a = px(el.pts[0]);
        const b = px(el.pts[1]);
        ctx.strokeRect(
          Math.min(a.x, b.x),
          Math.min(a.y, b.y),
          Math.abs(b.x - a.x),
          Math.abs(b.y - a.y)
        );
      } else if (el.tool === 'circle' && el.pts.length >= 2) {
        const a = px(el.pts[0]);
        const b = px(el.pts[1]);
        const r = Math.hypot(b.x - a.x, b.y - a.y);
        ctx.beginPath();
        ctx.arc(a.x, a.y, r, 0, Math.PI * 2);
        ctx.stroke();
      } else if (el.tool === 'mark' && el.pts.length >= 1) {
        const a = px(el.pts[0]);
        const r = Math.max(12, el.width * 3.2 * scale);
        ctx.setLineDash([]);
        if (el.markShape === 'cross') {
          ctx.beginPath();
          ctx.moveTo(a.x - r, a.y - r);
          ctx.lineTo(a.x + r, a.y + r);
          ctx.moveTo(a.x + r, a.y - r);
          ctx.lineTo(a.x - r, a.y + r);
          ctx.stroke();
        } else if (el.markShape === 'triangle') {
          ctx.beginPath();
          ctx.moveTo(a.x, a.y - r);
          ctx.lineTo(a.x + r * 0.9, a.y + r * 0.8);
          ctx.lineTo(a.x - r * 0.9, a.y + r * 0.8);
          ctx.closePath();
          ctx.stroke();
        } else if (el.markShape === 'square') {
          ctx.strokeRect(a.x - r, a.y - r, r * 2, r * 2);
        } else {
          ctx.beginPath();
          ctx.arc(a.x, a.y, r, 0, Math.PI * 2);
          ctx.stroke();
        }
      } else if (el.tool === 'text' && el.pts.length >= 1 && el.text) {
        const a = px(el.pts[0]);
        const fontPx = Math.round((el.width * 3.4 + 10) * scale);
        ctx.setLineDash([]);
        ctx.font = `bold ${fontPx}px sans-serif`;
        ctx.lineWidth = Math.max(2, fontPx * 0.14);
        ctx.strokeStyle = el.color === '#FFFFFF' ? '#0F172A' : '#FFFFFF';
        ctx.strokeText(el.text, a.x, a.y);
        ctx.fillText(el.text, a.x, a.y);
      } else if (el.tool === 'leader' && el.pts.length >= 3) {
        const p1 = px(el.pts[0]);
        const p2 = px(el.pts[1]);
        const p3 = px(el.pts[2]);
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.lineTo(p3.x, p3.y);
        ctx.stroke();
        // Arrowhead at p1
        const ang = Math.atan2(p2.y - p1.y, p2.x - p1.x);
        const head = Math.max(12, lw * 3.5);
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p1.x + head * Math.cos(ang - 0.45), p1.y + head * Math.sin(ang - 0.45));
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p1.x + head * Math.cos(ang + 0.45), p1.y + head * Math.sin(ang + 0.45));
        ctx.stroke();
        if (el.text) {
          const fontPx = Math.round((el.width * 3.2 + 10) * scale);
          ctx.font = `bold ${fontPx}px sans-serif`;
          ctx.textAlign = p3.x >= p2.x ? 'left' : 'right';
          ctx.lineWidth = Math.max(2, fontPx * 0.14);
          ctx.strokeStyle = el.color === '#FFFFFF' ? '#0F172A' : '#FFFFFF';
          ctx.strokeText(el.text, p3.x + (p3.x >= p2.x ? 6 : -6), p3.y - 4);
          ctx.fillText(el.text, p3.x + (p3.x >= p2.x ? 6 : -6), p3.y - 4);
          ctx.textAlign = 'left';
        }
      }
    });

    const out = canvas.toDataURL('image/jpeg', 0.88);
    const sizeKb = Math.max(10, Math.round((out.length * 3) / 4 / 1024));
    onSave(out, sizeKb);
  };

  const vbW = 1000;
  const vbH = Math.max(200, Math.round((1000 * imgSize.h) / Math.max(1, imgSize.w)));

  const renderElementSvg = (el: DrawElement, isPreview = false) => {
    const isSel = selectedId === el.id && !isPreview;
    const sw = el.width;
    const da = dashArrayFor(el.dash, sw);
    const pt = (p: {x: number; y: number}) => ({x: p.x * vbW, y: p.y * vbH});

    const onSelectClick = (ev: React.MouseEvent) => {
      if (tool !== 'select') return;
      ev.stopPropagation();
      setSelectedId(el.id);
      setColor(el.color);
      setStrokeSize(el.width);
      setDash(el.dash);
    };

    if (el.tool === 'line' && el.pts.length >= 2) {
      const a = pt(el.pts[0]);
      const b = pt(el.pts[1]);
      return (
        <g key={el.id} onClick={onSelectClick} className={tool === 'select' ? 'cursor-pointer' : ''}>
          {isSel && <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#FACC15" strokeWidth={sw + 8} strokeOpacity="0.45" />}
          <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={el.color} strokeWidth={sw} strokeDasharray={da} strokeLinecap="round" />
          {tool === 'select' && <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="transparent" strokeWidth={24} />}
        </g>
      );
    }

    if ((el.tool === 'polyline' || el.tool === 'memo') && el.pts.length >= 2) {
      const ptsAttr = el.pts.map((p) => {
        const q = pt(p);
        return `${q.x},${q.y}`;
      }).join(' ');
      return (
        <g key={el.id} onClick={onSelectClick} className={tool === 'select' ? 'cursor-pointer' : ''}>
          {isSel && <polyline points={ptsAttr} fill="none" stroke="#FACC15" strokeWidth={sw + 8} strokeOpacity="0.45" />}
          <polyline points={ptsAttr} fill="none" stroke={el.color} strokeWidth={sw} strokeDasharray={da} strokeLinecap="round" strokeLinejoin="round" />
          {tool === 'select' && <polyline points={ptsAttr} fill="none" stroke="transparent" strokeWidth={24} />}
        </g>
      );
    }

    if (el.tool === 'rect' && el.pts.length >= 2) {
      const a = pt(el.pts[0]);
      const b = pt(el.pts[1]);
      const rx = Math.min(a.x, b.x);
      const ry = Math.min(a.y, b.y);
      const rw = Math.abs(b.x - a.x);
      const rh = Math.abs(b.y - a.y);
      return (
        <g key={el.id} onClick={onSelectClick} className={tool === 'select' ? 'cursor-pointer' : ''}>
          {isSel && <rect x={rx} y={ry} width={rw} height={rh} fill="none" stroke="#FACC15" strokeWidth={sw + 8} strokeOpacity="0.45" />}
          <rect x={rx} y={ry} width={rw} height={rh} fill="none" stroke={el.color} strokeWidth={sw} strokeDasharray={da} />
        </g>
      );
    }

    if (el.tool === 'circle' && el.pts.length >= 2) {
      const a = pt(el.pts[0]);
      const b = pt(el.pts[1]);
      const r = Math.hypot(b.x - a.x, b.y - a.y);
      return (
        <g key={el.id} onClick={onSelectClick} className={tool === 'select' ? 'cursor-pointer' : ''}>
          {isSel && <circle cx={a.x} cy={a.y} r={r} fill="none" stroke="#FACC15" strokeWidth={sw + 8} strokeOpacity="0.45" />}
          <circle cx={a.x} cy={a.y} r={r} fill="none" stroke={el.color} strokeWidth={sw} strokeDasharray={da} />
        </g>
      );
    }

    if (el.tool === 'mark' && el.pts.length >= 1) {
      const a = pt(el.pts[0]);
      const r = Math.max(12, el.width * 3.2);
      return (
        <g key={el.id} onClick={onSelectClick} className={tool === 'select' ? 'cursor-pointer' : ''}>
          {isSel && <circle cx={a.x} cy={a.y} r={r + 6} fill="none" stroke="#FACC15" strokeWidth="6" strokeOpacity="0.55" />}
          {el.markShape === 'cross' ? (
            <path d={`M ${a.x - r} ${a.y - r} L ${a.x + r} ${a.y + r} M ${a.x + r} ${a.y - r} L ${a.x - r} ${a.y + r}`} stroke={el.color} strokeWidth={sw} strokeLinecap="round" />
          ) : el.markShape === 'triangle' ? (
            <polygon points={`${a.x},${a.y - r} ${a.x + r * 0.9},${a.y + r * 0.8} ${a.x - r * 0.9},${a.y + r * 0.8}`} fill="none" stroke={el.color} strokeWidth={sw} />
          ) : el.markShape === 'square' ? (
            <rect x={a.x - r} y={a.y - r} width={r * 2} height={r * 2} fill="none" stroke={el.color} strokeWidth={sw} />
          ) : (
            <circle cx={a.x} cy={a.y} r={r} fill="none" stroke={el.color} strokeWidth={sw} />
          )}
        </g>
      );
    }

    if (el.tool === 'text' && el.pts.length >= 1) {
      const a = pt(el.pts[0]);
      const fs = el.width * 3.4 + 10;
      return (
        <g key={el.id} onClick={onSelectClick} className={tool === 'select' ? 'cursor-pointer' : ''}>
          <text
            x={a.x}
            y={a.y}
            fontSize={fs}
            fontWeight="800"
            fill={el.color}
            paintOrder="stroke"
            stroke={el.color === '#FFFFFF' ? '#0F172A' : '#FFFFFF'}
            strokeWidth={Math.max(2, fs * 0.14)}
          >
            {el.text}
          </text>
          {isSel && <circle cx={a.x} cy={a.y - fs * 0.3} r={14} fill="none" stroke="#FACC15" strokeWidth="4" />}
        </g>
      );
    }

    if (el.tool === 'leader' && el.pts.length >= 3) {
      const p1 = pt(el.pts[0]);
      const p2 = pt(el.pts[1]);
      const p3 = pt(el.pts[2]);
      const ang = Math.atan2(p2.y - p1.y, p2.x - p1.x);
      const head = Math.max(12, sw * 3.5);
      const fs = el.width * 3.2 + 10;
      return (
        <g key={el.id} onClick={onSelectClick} className={tool === 'select' ? 'cursor-pointer' : ''}>
          <polyline
            points={`${p1.x},${p1.y} ${p2.x},${p2.y} ${p3.x},${p3.y}`}
            fill="none"
            stroke={el.color}
            strokeWidth={sw}
            strokeDasharray={da}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <polyline
            points={`${p1.x + head * Math.cos(ang - 0.45)},${p1.y + head * Math.sin(ang - 0.45)} ${p1.x},${p1.y} ${p1.x + head * Math.cos(ang + 0.45)},${p1.y + head * Math.sin(ang + 0.45)}`}
            fill="none"
            stroke={el.color}
            strokeWidth={sw}
            strokeLinecap="round"
          />
          {el.text && (
            <text
              x={p3.x + (p3.x >= p2.x ? 6 : -6)}
              y={p3.y - 4}
              textAnchor={p3.x >= p2.x ? 'start' : 'end'}
              fontSize={fs}
              fontWeight="800"
              fill={el.color}
              paintOrder="stroke"
              stroke={el.color === '#FFFFFF' ? '#0F172A' : '#FFFFFF'}
              strokeWidth={Math.max(2, fs * 0.14)}
            >
              {el.text}
            </text>
          )}
          {isSel && <circle cx={p2.x} cy={p2.y} r={14} fill="none" stroke="#FACC15" strokeWidth="4" />}
        </g>
      );
    }
    return null;
  };

  return (
    <div className="fixed inset-0 z-[60] bg-slate-950 text-white flex flex-col">
      {/* Header */}
      <div className="bg-slate-900 border-b border-slate-700 px-3 py-2 flex items-center justify-between gap-2 shrink-0">
        <button
          type="button"
          onClick={onClose}
          className="min-h-[36px] px-3 rounded-lg bg-slate-800 border border-slate-600 text-xs font-bold flex items-center gap-1"
        >
          <X className="w-4 h-4" />
          <span>閉じる</span>
        </button>
        <div className="text-xs sm:text-sm font-bold truncate">
          写真編集 {photo.pointName ? `· ${photo.pointName}` : ''}
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={elements.length === 0}
            onClick={() => setElements((prev) => prev.slice(0, -1))}
            aria-label="1つ戻す"
            className="min-h-[36px] px-2.5 rounded-lg bg-slate-800 disabled:opacity-40 border border-slate-600 text-xs font-bold flex items-center gap-1"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleSaveFlatten}
            className="min-h-[36px] px-3 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 text-xs font-extrabold flex items-center gap-1"
          >
            <Check className="w-4 h-4" />
            <span>保存</span>
          </button>
        </div>
      </div>

      {/* Tool Strip: 要素入力 */}
      <div className="bg-slate-900 border-b border-slate-800 px-2 py-1.5 flex items-center gap-1 overflow-x-auto shrink-0">
        {(
          [
            {id: 'select', label: '選択', icon: MousePointer},
            {id: 'line', label: '線', icon: Minus},
            {id: 'polyline', label: '連続線', icon: PenTool},
            {id: 'leader', label: '引出線', icon: Edit3},
            {id: 'circle', label: '円', icon: Circle},
            {id: 'rect', label: '矩形', icon: Square},
            {id: 'mark', label: 'マーク', icon: Shapes},
            {id: 'text', label: '文字', icon: Type},
            {id: 'memo', label: 'メモ', icon: PenTool},
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          const active = tool === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setTool(t.id);
                setPolyPts([]);
                setLeaderStep(null);
                if (t.id !== 'select') setSelectedId(null);
              }}
              className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-bold flex items-center gap-1 whitespace-nowrap border shrink-0 ${
                active
                  ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 font-extrabold'
                  : 'bg-slate-800 border-slate-700 text-slate-200'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* Attribute Bar: 色・線幅/文字サイズ・線種 */}
      <div className="bg-slate-900/90 border-b border-slate-800 px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] shrink-0">
        <div className="flex items-center gap-1.5">
          {COLOR_SWATCHES.map((sw) => (
            <button
              key={sw.hex}
              type="button"
              onClick={() => {
                setColor(sw.hex);
                if (selectedId) applyAttrToSelected({color: sw.hex});
              }}
              aria-label={sw.label}
              className={`w-6 h-6 rounded-full border-2 ${
                color === sw.hex ? 'border-[#FACC15] scale-110' : 'border-slate-500'
              }`}
              style={{backgroundColor: sw.hex}}
            />
          ))}
        </div>

        <div className="flex items-center gap-1">
          {SIZE_OPTIONS.map((sz) => (
            <button
              key={sz.value}
              type="button"
              onClick={() => {
                setStrokeSize(sz.value);
                if (selectedId) applyAttrToSelected({width: sz.value});
              }}
              className={`px-2 py-1 rounded border font-bold ${
                strokeSize === sz.value
                  ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 font-extrabold'
                  : 'bg-slate-800 border-slate-700 text-slate-300'
              }`}
            >
              {sz.label}
            </button>
          ))}
          {(
            [
              {id: 'solid', label: '実線'},
              {id: 'dashed', label: '破線'},
              {id: 'dashdot', label: '鎖線'},
            ] as const
          ).map((d) => (
            <button
              key={d.id}
              type="button"
              onClick={() => {
                setDash(d.id);
                if (selectedId) applyAttrToSelected({dash: d.id});
              }}
              className={`px-2 py-1 rounded border font-bold ${
                dash === d.id
                  ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 font-extrabold'
                  : 'bg-slate-800 border-slate-700 text-slate-300'
              }`}
            >
              {d.label}
            </button>
          ))}
        </div>

        {tool === 'mark' && (
          <div className="flex items-center gap-1">
            {(
              [
                {id: 'circle', label: '○'},
                {id: 'cross', label: '×'},
                {id: 'triangle', label: '△'},
                {id: 'square', label: '□'},
              ] as const
            ).map((ms) => (
              <button
                key={ms.id}
                type="button"
                onClick={() => setMarkShape(ms.id)}
                className={`w-7 h-7 rounded border font-bold ${
                  markShape === ms.id
                    ? 'bg-amber-500 border-amber-400 text-slate-950'
                    : 'bg-slate-800 border-slate-700 text-slate-200'
                }`}
              >
                {ms.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Mode Helper / Polyline Commit / Selected Element Actions */}
      {(tool === 'polyline' && polyPts.length > 0) ||
      (tool === 'leader') ||
      selectedEl ? (
        <div className="bg-slate-800 px-3 py-1.5 flex items-center justify-between gap-2 text-xs shrink-0">
          {selectedEl ? (
            <>
              <span className="text-amber-300 font-bold">要素を選択中 ({selectedEl.tool})</span>
              <div className="flex items-center gap-1.5">
                {(selectedEl.tool === 'text' || selectedEl.tool === 'leader') && (
                  <button
                    type="button"
                    onClick={() =>
                      setTextDialog({
                        mode: 'edit_existing',
                        targetId: selectedEl.id,
                        value: selectedEl.text ?? '',
                      })
                    }
                    className="px-2.5 py-1 rounded bg-[#FACC15] border border-[#CA8A04] text-slate-950 font-extrabold"
                  >
                    文字編集
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setElements((prev) => prev.filter((e) => e.id !== selectedEl.id));
                    setSelectedId(null);
                  }}
                  className="px-2.5 py-1 rounded bg-red-600 text-white font-bold flex items-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>削除</span>
                </button>
              </div>
            </>
          ) : tool === 'polyline' ? (
            <>
              <span className="text-amber-200 font-bold">連続線: {polyPts.length}点タップ済み</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setPolyPts([])}
                  className="px-2.5 py-1 rounded bg-slate-700 text-slate-200 font-bold"
                >
                  取消
                </button>
                <button
                  type="button"
                  disabled={polyPts.length < 2}
                  onClick={handleCommitPolyline}
                  className="px-3 py-1 rounded bg-emerald-600 disabled:opacity-40 text-white font-bold"
                >
                  確定
                </button>
              </div>
            </>
          ) : (
            <span className="text-amber-200 font-bold">
              {!leaderStep
                ? '引出線 ①: 矢印先端から屈曲点へドラッグ'
                : '引出線 ②: 文字を置く線(肩線)をドラッグして文字入力'}
            </span>
          )}
        </div>
      ) : null}

      {/* Main Canvas Stage */}
      <div className="flex-1 min-h-0 flex items-center justify-center p-2 overflow-hidden bg-black">
        <div className="relative max-w-full max-h-full flex items-center justify-center">
          <img
            ref={imgRef}
            src={photo.dataUrl}
            alt={photo.name}
            onLoad={(e) => {
              const im = e.currentTarget;
              if (im.naturalWidth && im.naturalHeight) {
                setImgSize({w: im.naturalWidth, h: im.naturalHeight});
              }
            }}
            className="max-w-full max-h-[70dvh] object-contain select-none block"
          />
          <svg
            ref={svgRef}
            viewBox={`0 0 ${vbW} ${vbH}`}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            className="absolute inset-0 w-full h-full touch-none cursor-crosshair"
          >
            {elements.map((el) => renderElementSvg(el))}
            {draftEl && renderElementSvg(draftEl, true)}
            {polyPts.length >= 1 && (
              <polyline
                points={polyPts.map((p) => `${p.x * vbW},${p.y * vbH}`).join(' ')}
                fill="none"
                stroke={color}
                strokeWidth={strokeSize}
                strokeDasharray={dashArrayFor(dash, strokeSize)}
              />
            )}
            {leaderStep && (
              <polyline
                points={[leaderStep.p1, leaderStep.p2, ...(leaderStep.p3 ? [leaderStep.p3] : [])]
                  .map((p) => `${p.x * vbW},${p.y * vbH}`)
                  .join(' ')}
                fill="none"
                stroke={color}
                strokeWidth={strokeSize}
              />
            )}
          </svg>
        </div>
      </div>

      {/* Text / Leader Label Input Dialog */}
      {textDialog && (
        <div className="fixed inset-0 z-[70] bg-black/65 flex items-center justify-center p-4">
          <div className="w-full max-w-xs rounded-xl bg-white text-slate-900 p-4 space-y-3 shadow-2xl text-xs">
            <div className="font-bold text-sm">
              {textDialog.mode === 'new_leader' ? '引出線文字入力' : '文字入力'}
            </div>
            <input
              type="text"
              autoFocus
              value={textDialog.value}
              onChange={(e) => setTextDialog({...textDialog, value: e.target.value})}
              placeholder="例: 境界杭 No.4 / CB天端"
              className="w-full h-10 px-2.5 rounded-lg border border-slate-300 bg-slate-50 font-bold text-sm"
            />
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setTextDialog(null)}
                className="min-h-[38px] rounded-lg bg-slate-100 border border-slate-300 text-slate-700 font-bold"
              >
                キャンセル
              </button>
              <button
                type="button"
                onClick={() => {
                  const txt = textDialog.value.trim();
                  if (textDialog.mode === 'edit_existing' && textDialog.targetId) {
                    setElements((prev) =>
                      prev.map((el) => (el.id === textDialog.targetId ? {...el, text: txt} : el))
                    );
                  } else if (textDialog.mode === 'new_text' && textDialog.pt && txt) {
                    setElements((prev) => [
                      ...prev,
                      {
                        id: `el_${Date.now()}`,
                        tool: 'text',
                        color,
                        width: strokeSize,
                        dash: 'solid',
                        pts: [textDialog.pt!],
                        text: txt,
                      },
                    ]);
                  } else if (textDialog.mode === 'new_leader' && textDialog.leaderPts) {
                    setElements((prev) => [
                      ...prev,
                      {
                        id: `el_${Date.now()}`,
                        tool: 'leader',
                        color,
                        width: strokeSize,
                        dash,
                        pts: textDialog.leaderPts!,
                        text: txt,
                      },
                    ]);
                  }
                  setTextDialog(null);
                }}
                className="min-h-[38px] rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold"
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
