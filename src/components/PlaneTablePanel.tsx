import React, {useMemo, useState} from 'react';
import {CheckCircle2, Eye, EyeOff, Home, Move, Redo2, Ruler, Trash2, Undo2} from 'lucide-react';
import {
  BackgroundMapType,
  CadMemo,
  CadStructure,
  CadStructureKind,
  GisLayer,
  JobPhoto,
  LINE_COLOR_PRESETS,
  LineStyleType,
  MapOverlayConfig,
  S5Telemetry,
  StationSetup,
  SurveyLine,
  SurveyPoint,
} from '../types/survey';
import {calcAzimuthAndDist, calcPolygonArea, formatDMS} from '../utils/surveyMath';
import {
  IconCadDelete,
  IconCadLine,
  IconCadMemo,
  IconCadParallel,
  IconCadPoint,
  IconCadRect,
  IconCadStructure,
} from './SokurimoIcons';
import {SurveyPlanMap} from './SurveyPlanMap';
import {StructureSectionModal} from './StructureSectionModal';

interface PlaneTablePanelProps {
  points: SurveyPoint[];
  lines: SurveyLine[];
  memos: CadMemo[];
  structures: CadStructure[];
  photos: JobPhoto[];
  zone: number;
  coordDecimals: 3 | 4;
  backgroundMap: BackgroundMapType;
  onChangeBackgroundMap: (bg: BackgroundMapType) => void;
  mapOverlay?: MapOverlayConfig | null;
  onUpdateMapOverlay?: (overlay: MapOverlayConfig | null) => void;
  gisLayers?: GisLayer[];
  onAddGisLayer?: (layer: GisLayer) => void;
  onUpdateGisLayer?: (layerId: string, patch: Partial<GisLayer>) => void;
  onDeleteGisLayer?: (layerId: string) => void;
  onImportGisKnownPoints?: (layer: GisLayer) => number;
  onPromoteGisFeature?: (
    pt: Omit<SurveyPoint, 'id' | 'createdAt'>,
    action: 'register' | 'station' | 'backsight'
  ) => SurveyPoint | void;
  onRegisterGpsPoint?: (
    pt: Omit<SurveyPoint, 'id' | 'createdAt'>,
    action: 'register' | 'station'
  ) => SurveyPoint | void;
  onAddLine: (line: Omit<SurveyLine, 'id'>) => void;
  onUpdateLine?: (lineId: string, patch: Partial<SurveyLine>) => void;
  onDeleteLine: (lineId: string) => void;
  onAddPointFromMap: (pt: {x: number; y: number}) => void;
  onAddCadPolyline: (
    coords: Array<{x: number; y: number}>,
    name: string,
    style: LineStyleType,
    closed?: boolean,
    color?: string
  ) => void;
  onAddMemo: (memo: Omit<CadMemo, 'id' | 'createdAt'>) => void;
  onDeleteMemo: (id: string) => void;
  onAddStructure: (params: {
    kind: CadStructureKind;
    x: number;
    y: number;
    topZ: number;
    pointId?: string;
    pointName?: string;
  }) => CadStructure;
  onUpdateStructure: (updated: CadStructure) => void;
  onDeleteStructure: (id: string) => void;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  onOpenCamera?: () => void;
  onOpenCameraForPoint?: (pt: SurveyPoint) => void;
  onUnlinkPointPhotos?: (pt: SurveyPoint) => void;
  onExitToHome?: () => void;
  totalPointCount?: number;
  hiddenPointCount?: number;
  onOpenPointVisibility?: () => void;
}

type PlaneTableMode =
  | 'pan'
  | 'draw_line'
  | 'add_point'
  | 'draw_rect'
  | 'parallel_line'
  | 'add_memo'
  | 'place_structure'
  | 'delete_item'
  | 'measure_tape';

const INERT_STATION: StationSetup = {
  method: 'known_backsight',
  stationName: '',
  stationX: 0,
  stationY: 0,
  stationZ: 0,
  hi: 0,
  backsightAzimuthRad: 0,
  backsightZeroOffsetRad: 0,
  isOriented: false,
};

const INERT_TELEMETRY: S5Telemetry = {
  haRad: 0,
  vaRad: Math.PI / 2,
  sd: 0,
  hd: 0,
  vd: 0,
  tiltXSec: 0,
  tiltYSec: 0,
  batteryPct: 100,
  tempC: 20,
  pressureHpa: 1013.2,
  ppm: 0,
  prismLocked: false,
  edmMode: 'STD',
  trackingMode: 'MANUAL',
  face: 1,
  laserPointer: false,
  tracklight: false,
  laserPlummet: false,
  isMeasuring: false,
  isSearching: false,
  isSlewing: false,
};

export const PlaneTablePanel: React.FC<PlaneTablePanelProps> = ({
  points,
  lines,
  memos,
  structures,
  photos,
  zone,
  coordDecimals,
  backgroundMap,
  onChangeBackgroundMap,
  mapOverlay = null,
  onUpdateMapOverlay,
  gisLayers = [],
  onAddGisLayer,
  onUpdateGisLayer,
  onDeleteGisLayer,
  onImportGisKnownPoints,
  onPromoteGisFeature,
  onRegisterGpsPoint,
  onAddLine,
  onUpdateLine,
  onDeleteLine,
  onAddPointFromMap,
  onAddCadPolyline,
  onAddMemo,
  onDeleteMemo,
  onAddStructure,
  onUpdateStructure,
  onDeleteStructure,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  onOpenCamera,
  onOpenCameraForPoint,
  onUnlinkPointPhotos,
  onExitToHome,
  totalPointCount,
  hiddenPointCount = 0,
  onOpenPointVisibility,
}) => {
  const [activeTool, setActiveTool] = useState<PlaneTableMode>('pan');
  const [activeLineColor, setActiveLineColor] = useState<string | null>(null);
  const [mapModeReq, setMapModeReq] = useState<{
    mode:
      | 'pan'
      | 'draw_line'
      | 'add_point'
      | 'draw_rect'
      | 'parallel_line'
      | 'delete_item'
      | 'add_memo'
      | 'place_structure';
    seq: number;
  } | null>(null);
  const [tapeIds, setTapeIds] = useState<string[]>([]);
  const [structureModalId, setStructureModalId] = useState<string | null>(null);
  const [showPointLabels, setShowPointLabels] = useState<boolean>(true);
  const [notice, setNotice] = useState<string | null>(null);

  const flashNotice = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(null), 2200);
  };

  const selectTool = (tool: PlaneTableMode) => {
    setActiveTool(tool);
    if (tool === 'measure_tape') {
      setMapModeReq((prev) => ({mode: 'pan', seq: (prev?.seq ?? 0) + 1}));
    } else {
      setTapeIds([]);
      setMapModeReq((prev) => ({mode: tool, seq: (prev?.seq ?? 0) + 1}));
    }
  };

  const tapePoints = useMemo(
    () =>
      tapeIds
        .map((id) => points.find((p) => p.id === id))
        .filter((p): p is SurveyPoint => !!p),
    [tapeIds, points]
  );

  const tapeStats = useMemo(() => {
    if (tapePoints.length < 2) return null;
    let totalHd = 0;
    for (let i = 0; i < tapePoints.length - 1; i++) {
      const a = tapePoints[i];
      const b = tapePoints[i + 1];
      totalHd += Math.hypot(b.x - a.x, b.y - a.y);
    }
    const lastSeg = calcAzimuthAndDist(
      tapePoints[tapePoints.length - 2].x,
      tapePoints[tapePoints.length - 2].y,
      tapePoints[tapePoints.length - 2].z,
      tapePoints[tapePoints.length - 1].x,
      tapePoints[tapePoints.length - 1].y,
      tapePoints[tapePoints.length - 1].z
    );
    const poly = tapePoints.length >= 3 ? calcPolygonArea(tapePoints) : null;
    return {totalHd, lastSeg, poly};
  }, [tapePoints]);

  const pickedBadges = useMemo(() => {
    if (activeTool !== 'measure_tape') return undefined;
    const map: Record<string, {label: string; color?: string}> = {};
    tapeIds.forEach((id, idx) => {
      map[id] = {label: String(idx + 1), color: '#0284C7'};
    });
    return map;
  }, [activeTool, tapeIds]);

  const previewSegments = useMemo(() => {
    if (activeTool !== 'measure_tape' || tapePoints.length < 2) return undefined;
    const segs: Array<{
      from: {x: number; y: number};
      to: {x: number; y: number};
      dashed?: boolean;
      color?: string;
    }> = [];
    for (let i = 0; i < tapePoints.length - 1; i++) {
      segs.push({from: tapePoints[i], to: tapePoints[i + 1], color: '#0284C7'});
    }
    if (tapePoints.length >= 3) {
      segs.push({
        from: tapePoints[tapePoints.length - 1],
        to: tapePoints[0],
        dashed: true,
        color: '#0284C7',
      });
    }
    return segs;
  }, [activeTool, tapePoints]);

  const activeStructure = structureModalId
    ? structures.find((s) => s.id === structureModalId) ?? null
    : null;

  return (
    <div className="h-full flex flex-col bg-[#F6F5F0] text-slate-900 overflow-hidden">
      {/* Top Field Drafting Palette (2-row 6-col grid including Undo/Redo) */}
      <div className="bg-white border-b border-amber-300 px-2 py-1.5 shrink-0 shadow-2xs">
        <div className="grid grid-cols-6 gap-1">
          {onExitToHome && (
            <button
              type="button"
              onClick={onExitToHome}
              aria-label="ホームへ戻る"
              className="min-h-[46px] px-1 py-1 rounded-xl border border-slate-300 bg-slate-100 hover:bg-slate-200 text-slate-900 text-[10.5px] font-extrabold flex flex-col items-center justify-center gap-0.5 leading-tight transition-colors"
            >
              <Home className="w-5 h-5 shrink-0" />
              <span className="truncate max-w-full">ホーム</span>
            </button>
          )}
          <button
            type="button"
            disabled={!canUndo || !onUndo}
            onClick={() => {
              onUndo?.();
              flashNotice('1つ前の状態に戻しました');
            }}
            aria-label="戻る"
            className="min-h-[46px] px-1 py-1 rounded-xl border border-slate-300 bg-white hover:bg-amber-50 disabled:opacity-35 disabled:hover:bg-white text-slate-800 text-[10.5px] font-bold flex flex-col items-center justify-center gap-0.5 leading-tight transition-colors"
          >
            <Undo2 className="w-5 h-5 shrink-0" />
            <span className="truncate max-w-full">戻る</span>
          </button>
          <button
            type="button"
            disabled={!canRedo || !onRedo}
            onClick={() => {
              onRedo?.();
              flashNotice('やり直しました');
            }}
            aria-label="進む"
            className="min-h-[46px] px-1 py-1 rounded-xl border border-slate-300 bg-white hover:bg-amber-50 disabled:opacity-35 disabled:hover:bg-white text-slate-800 text-[10.5px] font-bold flex flex-col items-center justify-center gap-0.5 leading-tight transition-colors"
          >
            <Redo2 className="w-5 h-5 shrink-0" />
            <span className="truncate max-w-full">進む</span>
          </button>
          <button
            type="button"
            onClick={() => selectTool('pan')}
            className={`min-h-[46px] px-1 py-1 rounded-xl border text-[10.5px] font-bold flex flex-col items-center justify-center gap-0.5 leading-tight transition-colors ${
              activeTool === 'pan'
                ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 shadow-xs'
                : 'bg-slate-50 border-slate-200 text-slate-800 hover:bg-amber-50'
            }`}
          >
            <Move className="w-5 h-5 shrink-0" />
            <span className="truncate max-w-full">選択/移動</span>
          </button>

          <button
            type="button"
            onClick={() => selectTool('draw_line')}
            className={`min-h-[46px] px-1 py-1 rounded-xl border text-[10.5px] font-bold flex flex-col items-center justify-center gap-0.5 leading-tight transition-colors ${
              activeTool === 'draw_line'
                ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 shadow-xs'
                : 'bg-slate-50 border-slate-200 text-slate-800 hover:bg-amber-50'
            }`}
          >
            <IconCadLine className="w-5 h-5 shrink-0" />
            <span className="truncate max-w-full">結線</span>
          </button>

          <button
            type="button"
            onClick={() => selectTool('add_point')}
            className={`min-h-[46px] px-1 py-1 rounded-xl border text-[10.5px] font-bold flex flex-col items-center justify-center gap-0.5 leading-tight transition-colors ${
              activeTool === 'add_point'
                ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 shadow-xs'
                : 'bg-slate-50 border-slate-200 text-slate-800 hover:bg-amber-50'
            }`}
          >
            <IconCadPoint className="w-5 h-5 shrink-0" />
            <span className="truncate max-w-full">点作成</span>
          </button>

          <button
            type="button"
            onClick={() => selectTool('draw_rect')}
            className={`min-h-[46px] px-1 py-1 rounded-xl border text-[10.5px] font-bold flex flex-col items-center justify-center gap-0.5 leading-tight transition-colors ${
              activeTool === 'draw_rect'
                ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 shadow-xs'
                : 'bg-slate-50 border-slate-200 text-slate-800 hover:bg-amber-50'
            }`}
          >
            <IconCadRect className="w-5 h-5 shrink-0" />
            <span className="truncate max-w-full">矩形</span>
          </button>

          <button
            type="button"
            onClick={() => selectTool('parallel_line')}
            className={`min-h-[46px] px-1 py-1 rounded-xl border text-[10.5px] font-bold flex flex-col items-center justify-center gap-0.5 leading-tight transition-colors ${
              activeTool === 'parallel_line'
                ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 shadow-xs'
                : 'bg-slate-50 border-slate-200 text-slate-800 hover:bg-amber-50'
            }`}
          >
            <IconCadParallel className="w-5 h-5 shrink-0" />
            <span className="truncate max-w-full">平行線</span>
          </button>

          <button
            type="button"
            onClick={() => selectTool('add_memo')}
            className={`min-h-[46px] px-1 py-1 rounded-xl border text-[10.5px] font-bold flex flex-col items-center justify-center gap-0.5 leading-tight transition-colors ${
              activeTool === 'add_memo'
                ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 shadow-xs'
                : 'bg-slate-50 border-slate-200 text-slate-800 hover:bg-amber-50'
            }`}
          >
            <IconCadMemo className="w-5 h-5 shrink-0" />
            <span className="truncate max-w-full">手書メモ</span>
          </button>

          <button
            type="button"
            onClick={() => selectTool('place_structure')}
            className={`min-h-[46px] px-1 py-1 rounded-xl border text-[10.5px] font-bold flex flex-col items-center justify-center gap-0.5 leading-tight transition-colors ${
              activeTool === 'place_structure'
                ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 shadow-xs'
                : 'bg-slate-50 border-slate-200 text-slate-800 hover:bg-amber-50'
            }`}
          >
            <IconCadStructure className="w-5 h-5 shrink-0" />
            <span className="truncate max-w-full">構造物</span>
          </button>

          <button
            type="button"
            onClick={() => selectTool('measure_tape')}
            className={`min-h-[46px] px-1 py-1 rounded-xl border text-[10.5px] font-bold flex flex-col items-center justify-center gap-0.5 leading-tight transition-colors ${
              activeTool === 'measure_tape'
                ? 'bg-sky-600 border-sky-700 text-white shadow-xs'
                : 'bg-slate-50 border-slate-200 text-slate-800 hover:bg-sky-50'
            }`}
          >
            <Ruler className="w-5 h-5 shrink-0" />
            <span className="truncate max-w-full">距離・面積</span>
          </button>

          <button
            type="button"
            onClick={() => selectTool('delete_item')}
            className={`min-h-[46px] px-1 py-1 rounded-xl border text-[10.5px] font-bold flex flex-col items-center justify-center gap-0.5 leading-tight transition-colors ${
              activeTool === 'delete_item'
                ? 'bg-red-600 border-red-700 text-white shadow-xs'
                : 'bg-slate-50 border-slate-200 text-red-700 hover:bg-red-50'
            }`}
          >
            <IconCadDelete className="w-5 h-5 shrink-0" />
            <span className="truncate max-w-full">削除</span>
          </button>
        </div>

        {/* Persistent Line Color Bar */}
        <div className="mt-1.5 px-2 py-1 rounded-xl bg-amber-50/90 border border-amber-200 flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-extrabold text-amber-950 shrink-0">結線色:</span>
            <button
              type="button"
              onClick={() => setActiveLineColor(null)}
              className={`h-6 px-2 rounded-md border text-[10.5px] font-bold whitespace-nowrap transition-colors ${
                activeLineColor === null
                  ? 'bg-slate-900 border-slate-950 text-[#FEF08A]'
                  : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-100'
              }`}
            >
              標準
            </button>
            <div className="flex flex-wrap items-center gap-1" role="group" aria-label="電子平板結線カラー">
              {LINE_COLOR_PRESETS.map((preset) => {
                const selected = activeLineColor === preset.hex;
                return (
                  <button
                    key={preset.hex}
                    type="button"
                    onClick={() => setActiveLineColor(preset.hex)}
                    aria-label={`線色: ${preset.label}`}
                    title={preset.label}
                    style={{backgroundColor: preset.hex}}
                    className={`w-6 h-6 rounded-md border ${
                      selected
                        ? 'border-slate-950 ring-2 ring-slate-900 ring-offset-1'
                        : 'border-white/90 opacity-90 hover:opacity-100'
                    }`}
                  />
                );
              })}
            </div>
          </div>
          <div className="flex items-center gap-1.5 ml-auto">
            {onOpenPointVisibility && (
              <button
                type="button"
                onClick={onOpenPointVisibility}
                title="図面・一覧に表示する座標点を選択"
                className={`h-6 px-2 rounded-md border text-[10.5px] font-extrabold flex items-center gap-1 whitespace-nowrap ${
                  hiddenPointCount > 0
                    ? 'bg-amber-200 border-[#CA8A04] text-slate-950'
                    : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                }`}
              >
                {hiddenPointCount > 0 ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                <span>
                  表示点 {points.length}
                  {typeof totalPointCount === 'number' && totalPointCount !== points.length
                    ? `/${totalPointCount}`
                    : ''}
                </span>
              </button>
            )}
            <span className="text-[10.5px] font-bold text-slate-600 whitespace-nowrap">
              {activeLineColor
                ? `選択中: ${LINE_COLOR_PRESETS.find((p) => p.hex === activeLineColor)?.label ?? activeLineColor}`
                : '選択中: 線種標準色'}
            </span>
          </div>
        </div>
      </div>

      {/* Main Plane Table Canvas */}
      <div className="relative flex-1 min-h-0 flex flex-col">
        <SurveyPlanMap
          points={points}
          lines={lines}
          memos={memos}
          structures={structures}
          observations={[]}
          photos={photos}
          station={INERT_STATION}
          telemetry={INERT_TELEMETRY}
          simPrism={{x: 0, y: 0, z: 0}}
          stakeoutTargetId={null}
          isSimulator={false}
          planeTableOnly={true}
          zone={zone}
          backgroundMap={backgroundMap}
          onChangeBackgroundMap={onChangeBackgroundMap}
          mapOverlay={mapOverlay}
          onUpdateMapOverlay={onUpdateMapOverlay}
          gisLayers={gisLayers}
          onAddGisLayer={onAddGisLayer}
          onUpdateGisLayer={onUpdateGisLayer}
          onDeleteGisLayer={onDeleteGisLayer}
          onImportGisKnownPoints={onImportGisKnownPoints}
          onPromoteGisFeature={onPromoteGisFeature}
          onRegisterGpsPoint={onRegisterGpsPoint}
          showLayerTools={true}
          cadPalette={true}
          cadLineColor={activeLineColor}
          onChangeCadLineColor={setActiveLineColor}
          hideTopToolbar={true}
          hideFloatingCadButton={true}
          externalModeReq={mapModeReq}
          onInteractionModeChange={(modeStr) => {
            if (activeTool !== 'measure_tape' && modeStr !== activeTool) {
              setActiveTool(modeStr as PlaneTableMode);
            }
          }}
          showPointLabels={showPointLabels}
          onTogglePointLabels={() => setShowPointLabels((v) => !v)}
          pickModeLabel={
            activeTool === 'measure_tape'
              ? `図上の点を順にタップして距離・面積を計算 (${tapePoints.length}点)`
              : null
          }
          onPickPointOnMap={
            activeTool === 'measure_tape'
              ? (pt) =>
                  setTapeIds((prev) =>
                    prev.includes(pt.id) ? prev.filter((id) => id !== pt.id) : [...prev, pt.id]
                  )
              : undefined
          }
          pickedPointBadges={pickedBadges}
          previewLineSegments={previewSegments}
          onSelectPoint={() => {}}
          onMoveSimPrism={() => {}}
          onAddLine={(ln) => {
            onAddLine(ln);
            flashNotice(`「${ln.name}」を結線しました`);
          }}
          onUpdateLine={(lineId, patch) => {
            onUpdateLine?.(lineId, patch);
            flashNotice('結線の色・線種を更新しました');
          }}
          onDeleteLine={onDeleteLine}
          onAddPointFromMap={(pt) => {
            onAddPointFromMap(pt);
            flashNotice('図面上に新規点を追加しました');
          }}
          onAddCadPolyline={(coords, name, style, closed, color) => {
            onAddCadPolyline(coords, name, style, closed, color);
            flashNotice(`「${name}」を作図しました`);
          }}
          onAddMemo={onAddMemo}
          onDeleteMemo={onDeleteMemo}
          onPlaceStructure={(params) => {
            const created = onAddStructure(params);
            setStructureModalId(created.id);
          }}
          onOpenStructure={(st) => setStructureModalId(st.id)}
          onDeleteStructure={onDeleteStructure}
          onOpenCamera={onOpenCamera}
          onOpenCameraForPoint={onOpenCameraForPoint}
          onUnlinkPointPhotos={onUnlinkPointPhotos}
          className="h-full border-0 rounded-none"
        />

        {/* Tape / Area Quick Readout Strip (overlay so canvas never shifts) */}
        {activeTool === 'measure_tape' && (
          <div className="absolute bottom-2 left-2 right-2 z-20 rounded-xl bg-white/95 border border-sky-300 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs shadow-lg">
            <div className="min-w-0 space-y-0.5">
              {!tapeStats ? (
                <div className="font-bold text-slate-600">
                  図面上の点を2点以上タップすると距離・方向角・面積を表示します
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono tabular-nums">
                  <span className="font-extrabold text-sky-800">
                    最終辺 {tapeStats.lastSeg.hd.toFixed(3)}m ({formatDMS(tapeStats.lastSeg.azimuthRad)})
                  </span>
                  {tapePoints.length >= 3 && tapeStats.poly && (
                    <span className="font-extrabold text-[#B45309]">
                      面積 {tapeStats.poly.areaM2.toFixed(2)}㎡ ({tapeStats.poly.tsubo.toFixed(2)}坪)
                    </span>
                  )}
                  <span className="text-slate-600">延長 {tapeStats.totalHd.toFixed(3)}m</span>
                </div>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              {tapePoints.length >= 2 && (
                <>
                  <div className="flex items-center gap-1" role="group" aria-label="結線カラー">
                    <button
                      type="button"
                      onClick={() => setActiveLineColor(null)}
                      className={`h-5 px-1.5 rounded border text-[10px] font-bold ${
                        activeLineColor === null
                          ? 'bg-slate-900 border-slate-950 text-[#FEF08A]'
                          : 'bg-white border-slate-300 text-slate-600'
                      }`}
                    >
                      標準
                    </button>
                    {LINE_COLOR_PRESETS.map((preset) => {
                      const selected = activeLineColor === preset.hex;
                      return (
                        <button
                          key={preset.hex}
                          type="button"
                          onClick={() => setActiveLineColor(preset.hex)}
                          aria-label={`線色: ${preset.label}`}
                          title={preset.label}
                          style={{backgroundColor: preset.hex}}
                          className={`w-5 h-5 rounded-md ${preset.swatchClass} border ${
                            selected ? 'border-slate-950 ring-2 ring-slate-900 ring-offset-1' : 'border-white/80 opacity-85'
                          }`}
                        />
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const closed = tapePoints.length >= 3;
                      onAddLine({
                        name: closed ? `平面結線_${lines.length + 1}` : `測線_${lines.length + 1}`,
                        style: closed ? 'boundary' : 'road',
                        color: activeLineColor ?? undefined,
                        pointIds: closed ? [...tapeIds, tapeIds[0]] : tapeIds,
                      });
                      setTapeIds([]);
                      flashNotice('計測順路を結線として保存しました');
                    }}
                    className="min-h-[34px] px-2.5 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold text-[11px] whitespace-nowrap"
                  >
                    このまま結線
                  </button>
                </>
              )}
              {tapeIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setTapeIds([])}
                  className="min-h-[34px] px-2.5 rounded-lg bg-slate-100 border border-slate-300 text-slate-700 font-bold text-[11px] flex items-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>クリア</span>
                </button>
              )}
            </div>
          </div>
        )}

        {notice && (
          <div
            className={`absolute left-1/2 -translate-x-1/2 z-30 px-3 py-1.5 rounded-full bg-emerald-700 text-white shadow-lg text-xs font-extrabold flex items-center gap-1.5 pointer-events-none ${
              activeTool === 'measure_tape' ? 'bottom-16' : 'bottom-12'
            }`}
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}
      </div>

      {activeStructure && (
        <StructureSectionModal
          structure={activeStructure}
          coordDecimals={coordDecimals}
          onSave={(updated) => {
            onUpdateStructure(updated);
            setStructureModalId(null);
            flashNotice(`${updated.label} を保存しました`);
          }}
          onDelete={(id) => {
            onDeleteStructure(id);
            setStructureModalId(null);
          }}
          onClose={() => setStructureModalId(null)}
        />
      )}
    </div>
  );
};
