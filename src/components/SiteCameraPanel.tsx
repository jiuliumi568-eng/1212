import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  Camera,
  CheckSquare,
  ChevronLeft,
  Download,
  FolderInput,
  Link2,
  MapPin,
  Pencil,
  RefreshCw,
  Square,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {JobPhoto, SurveyJob, SurveyPoint} from '../types/survey';
import {PhotoEditorModal} from './PhotoEditorModal';

interface SiteCameraPanelProps {
  activeJob: SurveyJob;
  allJobs: SurveyJob[];
  preselectedPoint?: SurveyPoint | null;
  autoOpenCapture?: boolean;
  backLabel?: string;
  onAddPhoto: (photo: JobPhoto) => void;
  onUpdatePhoto?: (photo: JobPhoto) => void;
  onDeletePhotos: (photoIds: string[]) => void;
  onMovePhotosToJob: (photoIds: string[], targetJobId: string) => void;
  onBackToMap: () => void;
}

function resizeDataUrl(
  srcUrl: string,
  maxDim: number
): Promise<{dataUrl: string; sizeKb: number}> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0, w, h);
        const out = canvas.toDataURL('image/jpeg', 0.85);
        const bytes = Math.round((out.length * 3) / 4);
        resolve({dataUrl: out, sizeKb: Math.max(1, Math.round(bytes / 1024))});
      } else {
        resolve({dataUrl: srcUrl, sizeKb: 42});
      }
    };
    img.src = srcUrl;
  });
}

export const SiteCameraPanel: React.FC<SiteCameraPanelProps> = ({
  activeJob,
  allJobs,
  preselectedPoint = null,
  autoOpenCapture = false,
  backLabel = 'マップ',
  onAddPhoto,
  onUpdatePhoto,
  onDeletePhotos,
  onMovePhotosToJob,
  onBackToMap,
}) => {
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [quality, setQuality] = useState<'standard' | 'light'>('standard');
  const [targetPointId, setTargetPointId] = useState<string>(preselectedPoint?.id ?? '');
  const [filterLinkedOnly, setFilterLinkedOnly] = useState<boolean>(false);
  const [moveModalOpen, setMoveModalOpen] = useState(false);
  const [previewPhoto, setPreviewPhoto] = useState<JobPhoto | null>(null);
  const [editingPhoto, setEditingPhoto] = useState<JobPhoto | null>(null);
  const [liveCameraOpen, setLiveCameraOpen] = useState(false);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    if (preselectedPoint) {
      setTargetPointId(preselectedPoint.id);
      if (autoOpenCapture) {
        setLiveCameraOpen(true);
      }
    }
  }, [preselectedPoint, autoOpenCapture]);

  const targetPoint = useMemo(
    () => activeJob.points.find((p) => p.id === targetPointId) ?? null,
    [activeJob.points, targetPointId]
  );

  const visiblePhotos = useMemo(() => {
    if (!filterLinkedOnly || !targetPoint) return activeJob.photos;
    return activeJob.photos.filter(
      (ph) => ph.pointId === targetPoint.id || ph.pointName === targetPoint.name
    );
  }, [activeJob.photos, filterLinkedOnly, targetPoint]);

  const stopLiveStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  };

  useEffect(() => {
    if (!liveCameraOpen) {
      stopLiveStream();
      return;
    }
    let cancelled = false;
    setCameraError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('カメラAPI非対応のブラウザです。下のファイル選択から写真を追加してください。');
      return;
    }
    navigator.mediaDevices
      .getUserMedia({video: {facingMode}, audio: false})
      .then((stream) => {
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCameraError('カメラへのアクセスが拒否されたか未接続です。画像ファイル読込をご利用ください。');
        }
      });

    return () => {
      cancelled = true;
      stopLiveStream();
    };
  }, [liveCameraOpen, facingMode]);

  const buildPhotoName = (stamp: string) =>
    targetPoint ? `${targetPoint.name}_${stamp}.jpg` : `SITE_${stamp}.jpg`;

  const handleCaptureLiveFrame = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    const maxDim = quality === 'standard' ? 2400 : 1200;
    const scale = Math.min(1, maxDim / Math.max(video.videoWidth, video.videoHeight));
    const w = Math.max(1, Math.round(video.videoWidth * scale));
    const h = Math.max(1, Math.round(video.videoHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.drawImage(video, 0, 0, w, h);
    }
    const out = canvas.toDataURL('image/jpeg', 0.85);
    const now = new Date();
    const stamp = now.toISOString().replace(/[-:T]/g, '').slice(0, 14);
    onAddPhoto({
      id: `ph_${Date.now()}`,
      name: buildPhotoName(stamp),
      dataUrl: out,
      pointId: targetPoint?.id,
      pointName: targetPoint?.name,
      sizeKb: Math.max(10, Math.round((out.length * 3) / 4 / 1024)),
      quality,
      createdAt: now.toLocaleString('ja-JP', {hour12: false}),
    });
    setLiveCameraOpen(false);
  };

  const downloadPhoto = (ph: JobPhoto) => {
    const a = document.createElement('a');
    a.href = ph.dataUrl;
    a.download = ph.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const handleCaptureFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      if (typeof reader.result !== 'string') return;
      const maxDim = quality === 'standard' ? 2400 : 1200;
      const resized = await resizeDataUrl(reader.result, maxDim);
      const now = new Date();
      const stamp = now.toISOString().replace(/[-:T]/g, '').slice(0, 14);
      onAddPhoto({
        id: `ph_${Date.now()}`,
        name: buildPhotoName(stamp),
        dataUrl: resized.dataUrl,
        pointId: targetPoint?.id,
        pointName: targetPoint?.name,
        sizeKb: resized.sizeKb,
        quality,
        createdAt: now.toLocaleString('ja-JP', {hour12: false}),
      });
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const createStampedSitePhoto = () => {
    const canvas = document.createElement('canvas');
    canvas.width = 960;
    canvas.height = 640;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#334155';
      ctx.fillRect(0, 0, 960, 640);
      ctx.fillStyle = '#64748B';
      ctx.fillRect(0, 420, 960, 220);
      ctx.fillStyle = '#F8FAFC';
      ctx.fillRect(435, 310, 90, 170);
      ctx.fillStyle = '#DC2626';
      ctx.fillRect(435, 310, 90, 38);
      // Digital blackboard stamp
      ctx.fillStyle = '#064E3B';
      ctx.fillRect(36, 40, 390, 200);
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 4;
      ctx.strokeRect(36, 40, 390, 200);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 22px sans-serif';
      ctx.fillText(`現場: ${activeJob.name}`, 52, 80);
      ctx.font = 'bold 20px monospace';
      if (targetPoint) {
        ctx.fillText(`測点: ${targetPoint.name} (${targetPoint.code || '観測点'})`, 52, 118);
        ctx.font = '17px monospace';
        ctx.fillText(`X:${targetPoint.x.toFixed(3)} Y:${targetPoint.y.toFixed(3)}`, 52, 152);
        ctx.fillText(`Z:${targetPoint.z.toFixed(3)}m`, 52, 182);
      } else {
        ctx.fillText(`器械点: ${activeJob.station.stationName}`, 52, 118);
        ctx.font = '17px monospace';
        ctx.fillText(
          `座標 X:${activeJob.station.stationX.toFixed(3)}`,
          52,
          152
        );
      }
      ctx.fillText(
        `撮影: ${new Date().toLocaleTimeString('ja-JP', {hour12: false})}`,
        52,
        214
      );
    }
    const out = canvas.toDataURL('image/jpeg', 0.85);
    const now = new Date();
    const stamp = now.toISOString().replace(/[-:T]/g, '').slice(0, 14);
    onAddPhoto({
      id: `ph_${Date.now()}`,
      name: buildPhotoName(stamp),
      dataUrl: out,
      pointId: targetPoint?.id,
      pointName: targetPoint?.name,
      sizeKb: Math.max(18, Math.round((out.length * 3) / 4 / 1024)),
      quality,
      createdAt: now.toLocaleString('ja-JP', {hour12: false}),
    });
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const otherJobs = allJobs.filter((j) => j.id !== activeJob.id);

  return (
    <div className="h-full flex flex-col justify-between bg-[#F8FAFC] text-slate-900">
      {/* Header */}
      <div className="bg-white border-b border-slate-200 text-slate-900 px-3 py-2 flex items-center justify-between shrink-0 min-h-[44px]">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onBackToMap}
            className="min-h-[34px] px-2.5 rounded-lg bg-slate-100 border border-slate-300 text-slate-700 text-xs font-bold flex items-center gap-0.5 shrink-0"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>{backLabel}</span>
          </button>
          <span className="text-sm sm:text-base font-bold truncate">現場カメラ・リンク写真</span>
        </div>
        <span className="text-[11px] font-mono tabular-nums text-slate-500 shrink-0">
          {visiblePhotos.length}/{activeJob.photos.length}枚
        </span>
      </div>

      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleCaptureFile}
        className="hidden"
      />

      {/* Point Selection & Quality Toolbar */}
      <div className="bg-white border-b border-slate-300 px-3 py-2 space-y-2 shrink-0 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 flex-1 min-w-[200px]">
            <MapPin className="w-4 h-4 text-[#B45309] shrink-0" />
            <span className="font-bold text-slate-600 shrink-0">撮影・リンク点:</span>
            <select
              aria-label="紐づける点を選択"
              value={targetPointId}
              onChange={(e) => {
                setTargetPointId(e.target.value);
                if (!e.target.value) setFilterLinkedOnly(false);
              }}
              className="flex-1 min-w-0 h-9 px-2 rounded-lg border border-slate-300 bg-amber-50/70 font-mono font-bold text-[#92400E]"
            >
              <option value="">指定なし (現場全体)</option>
              {activeJob.points.map((pt) => (
                <option key={pt.id} value={pt.id}>
                  {pt.name} {pt.code ? `(${pt.code})` : ''}
                </option>
              ))}
            </select>
          </div>

          {targetPoint && (
            <button
              type="button"
              onClick={() => setFilterLinkedOnly((v) => !v)}
              className={`min-h-[34px] px-2.5 rounded-lg border font-bold whitespace-nowrap ${
                filterLinkedOnly
                  ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 font-extrabold'
                  : 'bg-slate-50 border-slate-300 text-slate-700'
              }`}
            >
              {filterLinkedOnly ? `${targetPoint.name}のみ表示中` : '選択点で絞込'}
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="font-bold text-slate-600">画質:</span>
            <select
              value={quality}
              onChange={(e) => setQuality(e.target.value as 'standard' | 'light')}
              className="h-9 px-2 rounded-lg border border-slate-300 bg-slate-50 font-bold"
            >
              <option value="standard">標準 (最大2400px)</option>
              <option value="light">軽量 (1200px)</option>
            </select>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedIds(visiblePhotos.map((p) => p.id))}
              className="min-h-[34px] px-2.5 rounded-lg border border-slate-300 bg-slate-50 font-bold"
            >
              全選択
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="min-h-[34px] px-2.5 rounded-lg border border-slate-300 bg-slate-50 font-bold"
            >
              解除
            </button>
          </div>
        </div>
      </div>

      {/* Album Grid */}
      <div className="flex-1 overflow-y-auto p-3">
        {visiblePhotos.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center p-6 space-y-3 text-slate-500">
            <Camera className="w-12 h-12 text-slate-300" />
            <div className="text-xs font-bold">
              {targetPoint
                ? `測点「${targetPoint.name}」に紐づく写真はまだありません`
                : '現場写真はまだ撮影されていません'}
            </div>
            <p className="text-[11px] max-w-xs">
              上の「撮影・リンク点」で測点を選んで下の「撮影」から写真を撮ると、図面ピンとして自動紐づけされます。
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {visiblePhotos.map((ph) => {
              const checked = selectedIds.includes(ph.id);
              return (
                <div
                  key={ph.id}
                  className={`rounded-lg overflow-hidden bg-white border-2 ${
                    checked ? 'border-[#CA8A04]' : 'border-slate-300'
                  } shadow-sm`}
                >
                  <div className="relative aspect-[4/3] bg-slate-200">
                    <img
                      src={ph.dataUrl}
                      alt={ph.name}
                      onClick={() => setPreviewPhoto(ph)}
                      className="w-full h-full object-cover cursor-pointer"
                    />
                    <button
                      type="button"
                      onClick={() => toggleSelect(ph.id)}
                      className="absolute top-1.5 left-1.5 w-7 h-7 rounded bg-black/60 text-white flex items-center justify-center"
                    >
                      {checked ? (
                        <CheckSquare className="w-4 h-4 text-[#FACC15]" />
                      ) : (
                        <Square className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                  <div className="px-2 py-1.5 text-[10px] font-mono text-slate-700 space-y-0.5">
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-bold truncate">{ph.name}</span>
                      <button
                        type="button"
                        onClick={() => downloadPhoto(ph)}
                        aria-label={`${ph.name}を保存`}
                        className="text-slate-500 hover:text-[#B45309] shrink-0"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="flex justify-between text-slate-500 gap-1">
                      <span className="truncate font-sans font-bold text-[#92400E]">
                        {ph.pointName ? `点 ${ph.pointName}` : `${ph.sizeKb} KB`}
                      </span>
                      <span className="shrink-0">
                        {ph.pointName ? `${ph.sizeKb}KB` : ph.createdAt.split(' ')[1] || ''}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Bottom Action Bar: 削除 / 写真移動 / 黒板生成 / 撮影 */}
      <div className="p-2.5 bg-white border-t border-slate-300 grid grid-cols-2 sm:grid-cols-4 gap-2 shrink-0 text-xs font-bold">
        <button
          type="button"
          disabled={selectedIds.length === 0}
          onClick={() => {
            onDeletePhotos(selectedIds);
            setSelectedIds([]);
          }}
          className="min-h-[46px] rounded-lg border border-red-300 bg-red-50 disabled:opacity-40 text-red-700 flex items-center justify-center gap-1"
        >
          <Trash2 className="w-4 h-4" />
          <span>削除</span>
        </button>
        <button
          type="button"
          disabled={selectedIds.length === 0 || otherJobs.length === 0}
          onClick={() => setMoveModalOpen(true)}
          className="min-h-[46px] rounded-lg border border-slate-300 bg-slate-100 disabled:opacity-40 text-slate-800 flex items-center justify-center gap-1 whitespace-nowrap"
        >
          <FolderInput className="w-4 h-4" />
          <span>写真移動</span>
        </button>
        <button
          type="button"
          onClick={createStampedSitePhoto}
          className="min-h-[46px] rounded-lg border border-[#CA8A04] bg-[#FEF9C3] hover:bg-[#FEF08A] text-[#92400E] flex items-center justify-center gap-1 whitespace-nowrap"
        >
          <Camera className="w-4 h-4" />
          <span>{targetPoint ? `黒板 (${targetPoint.name})` : '黒板生成'}</span>
        </button>
        <button
          type="button"
          onClick={() => setLiveCameraOpen(true)}
          className="min-h-[46px] rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold flex items-center justify-center gap-1 whitespace-nowrap"
        >
          <Camera className="w-4 h-4" />
          <span>{targetPoint ? `撮影 (${targetPoint.name})` : '撮影'}</span>
        </button>
      </div>

      {/* WebRTC Live Camera Modal */}
      {liveCameraOpen && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full max-w-md rounded-t-3xl sm:rounded-xl bg-slate-900 text-white overflow-hidden shadow-2xl border border-slate-700 pb-safe">
            <div className="px-4 py-3 bg-[#383C42] flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-sm font-bold truncate">
                  {targetPoint ? `測点撮影: ${targetPoint.name}` : '現場カメラ撮影'}
                </div>
                {targetPoint && (
                  <div className="text-[10px] font-mono text-amber-300 truncate">
                    X {targetPoint.x.toFixed(3)} · Y {targetPoint.y.toFixed(3)} · Z {targetPoint.z.toFixed(3)}
                  </div>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))
                  }
                  className="min-h-[34px] px-2.5 rounded-lg bg-slate-700 text-xs font-bold flex items-center gap-1"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>切替</span>
                </button>
                <button type="button" onClick={() => setLiveCameraOpen(false)} className="p-1">
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
            <div className="relative aspect-[4/3] bg-black flex items-center justify-center">
              {cameraError ? (
                <div className="p-4 text-center space-y-3 text-xs text-slate-200">
                  <p>{cameraError}</p>
                  <button
                    type="button"
                    onClick={() => {
                      setLiveCameraOpen(false);
                      cameraInputRef.current?.click();
                    }}
                    className="min-h-[44px] px-4 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold inline-flex items-center gap-1.5"
                  >
                    <Upload className="w-4 h-4" />
                    <span>端末カメラ / 画像選択を開く</span>
                  </button>
                </div>
              ) : (
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full h-full object-cover"
                />
              )}
            </div>
            <div className="p-3 bg-slate-800 flex items-center justify-between gap-2 text-xs">
              <button
                type="button"
                onClick={() => {
                  setLiveCameraOpen(false);
                  cameraInputRef.current?.click();
                }}
                className="min-h-[46px] px-3.5 rounded-lg bg-slate-700 text-white font-bold flex items-center gap-1 whitespace-nowrap"
              >
                <Upload className="w-4 h-4" />
                <span>ファイル読込</span>
              </button>
              <button
                type="button"
                disabled={!!cameraError}
                onClick={handleCaptureLiveFrame}
                className="flex-1 min-h-[46px] rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] disabled:opacity-40 text-slate-950 font-extrabold flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <Camera className="w-4 h-4" />
                <span>シャッター撮影</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Move Modal */}
      {moveModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full max-w-xs rounded-t-3xl sm:rounded-xl bg-white shadow-2xl overflow-hidden border border-slate-200 pb-safe">
            <div className="bg-slate-50 border-b border-slate-200 text-slate-900 px-4 py-3 flex items-center justify-between">
              <span className="text-sm font-bold">移動先現場を選択 ({selectedIds.length}枚)</span>
              <button
                type="button"
                onClick={() => setMoveModalOpen(false)}
                className="p-1 text-slate-500 hover:text-slate-900"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="divide-y divide-slate-200 max-h-64 overflow-y-auto">
              {otherJobs.map((j) => (
                <button
                  key={j.id}
                  type="button"
                  onClick={() => {
                    onMovePhotosToJob(selectedIds, j.id);
                    setSelectedIds([]);
                    setMoveModalOpen(false);
                  }}
                  className="w-full min-h-[48px] px-4 py-3 text-left hover:bg-amber-50 text-xs font-bold"
                >
                  {j.name}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Preview & Link Edit Modal (基本操作-119 プレビュー → [編集]) */}
      {previewPhoto && (
        <div
          onClick={() => setPreviewPhoto(null)}
          className="fixed inset-0 z-50 bg-black/90 flex flex-col items-center justify-center p-3 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg flex flex-col items-center gap-3"
          >
            <img
              src={previewPhoto.dataUrl}
              alt={previewPhoto.name}
              className="max-w-full max-h-[65dvh] rounded-lg shadow-2xl object-contain"
            />
            <div className="w-full bg-slate-900/95 border border-slate-700 rounded-xl p-3 space-y-2.5 text-white text-xs">
              <div className="flex items-center justify-between gap-2 font-mono">
                <span className="font-bold truncate">{previewPhoto.name}</span>
                <span className="text-slate-400 shrink-0">{previewPhoto.sizeKb} KB</span>
              </div>

              {onUpdatePhoto && (
                <div className="flex items-center gap-2">
                  <Link2 className="w-4 h-4 text-amber-400 shrink-0" />
                  <span className="text-slate-300 font-bold shrink-0">リンク点:</span>
                  <select
                    value={previewPhoto.pointId ?? ''}
                    onChange={(e) => {
                      const pt = activeJob.points.find((p) => p.id === e.target.value);
                      const updated: JobPhoto = {
                        ...previewPhoto,
                        pointId: pt?.id,
                        pointName: pt?.name,
                      };
                      onUpdatePhoto(updated);
                      setPreviewPhoto(updated);
                    }}
                    className="flex-1 h-8 px-2 rounded bg-slate-800 border border-slate-600 text-white font-mono text-xs"
                  >
                    <option value="">リンクなし</option>
                    {activeJob.points.map((pt) => (
                      <option key={pt.id} value={pt.id}>
                        {pt.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-3 gap-2 font-sans">
                {onUpdatePhoto && (
                  <button
                    type="button"
                    onClick={() => setEditingPhoto(previewPhoto)}
                    className="min-h-[38px] rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold flex items-center justify-center gap-1"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    <span>編集</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => downloadPhoto(previewPhoto)}
                  className="min-h-[38px] rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold flex items-center justify-center gap-1"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>保存</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewPhoto(null)}
                  className="min-h-[38px] rounded-lg bg-slate-700 hover:bg-slate-600 text-white font-bold"
                >
                  閉じる
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Photo Annotation Editor Modal (基本操作-119〜124) */}
      {editingPhoto && onUpdatePhoto && (
        <PhotoEditorModal
          photo={editingPhoto}
          onSave={(updatedDataUrl, sizeKb) => {
            const updated: JobPhoto = {
              ...editingPhoto,
              dataUrl: updatedDataUrl,
              sizeKb,
            };
            onUpdatePhoto(updated);
            setPreviewPhoto(updated);
            setEditingPhoto(null);
          }}
          onClose={() => setEditingPhoto(null)}
        />
      )}
    </div>
  );
};
