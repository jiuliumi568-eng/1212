import React, {useRef, useState} from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  EyeOff,
  Globe,
  Map as MapIcon,
  Table2,
  Upload,
  X,
} from 'lucide-react';
import {
  IconCoordAdd,
  IconFileApaIn,
  IconFileApaOut,
  IconFileCsvIn,
  IconFileCsvOut,
  IconFileSimaIn,
  IconFileSimaOut,
  IconImportCfg,
  IconObsCsvOut,
} from './SokurimoIcons';
import {
  ImportSettings,
  PointType,
  RawObservation,
  SurveyJob,
  SurveyLine,
  SurveyPoint,
} from '../types/survey';
import {
  exportObservationsToCSV,
  exportToAPA,
  exportToCSV,
  exportToSIMA,
  getApaObservationCount,
  parseAPAFull,
  parseCSV,
  parseSIMAFull,
  readSurveyTextFile,
  triggerFileDownload,
} from '../utils/simaExchange';

interface DataExchangePanelProps {
  job: SurveyJob;
  importSettings: ImportSettings;
  onUpdateImportSettings: (patch: Partial<ImportSettings>) => void;
  onAddPoint: (pt: Omit<SurveyPoint, 'id' | 'createdAt'>) => void;
  onImportData: (result: {
    points: SurveyPoint[];
    lines: SurveyLine[];
    observations?: RawObservation[];
    replaceExisting: boolean;
  }) => void;
  onRestoreJobBackup?: (job: SurveyJob) => void;
  onOpenSettingsGis?: () => void;
  onOpenBrowse: () => void;
  onOpenMap: () => void;
  hiddenPointCount?: number;
  onOpenPointVisibility?: () => void;
}

export const DataExchangePanel: React.FC<DataExchangePanelProps> = ({
  job,
  importSettings,
  onUpdateImportSettings,
  onAddPoint,
  onImportData,
  onRestoreJobBackup,
  onOpenSettingsGis,
  onOpenBrowse,
  onOpenMap,
  hiddenPointCount = 0,
  onOpenPointVisibility,
}) => {
  const [notice, setNotice] = useState<{text: string; showMapLink?: boolean} | null>(null);
  const [modal, setModal] = useState<'register' | 'import_cfg' | null>(null);
  const [importKind, setImportKind] = useState<'apa' | 'sima' | 'csv'>('sima');
  const [exportPreview, setExportPreview] = useState<{
    filename: string;
    content: string;
    mime: string;
    isObsFormat?: boolean;
    obsCount?: number;
  } | null>(null);
  const [copiedPreview, setCopiedPreview] = useState(false);

  // Manual 座標登録 form
  const [ptName, setPtName] = useState('');
  const [ptX, setPtX] = useState('');
  const [ptY, setPtY] = useState('');
  const [ptZ, setPtZ] = useState('0.000');
  const [ptCode, setPtCode] = useState('基準点');
  const [ptType, setPtType] = useState<PointType>('stakeout');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const backupInputRef = useRef<HTMLInputElement | null>(null);

  const totalObsCount = getApaObservationCount(job);

  const showNotice = (text: string, showMapLink = false) => {
    setNotice({text, showMapLink});
  };

  const runExport = (
    filename: string,
    content: string,
    mime = 'text/plain;charset=utf-8',
    isObsFormat = false
  ) => {
    triggerFileDownload(filename, content, mime);
    setCopiedPreview(false);
    setExportPreview({
      filename,
      content,
      mime,
      isObsFormat,
      obsCount: isObsFormat ? totalObsCount : undefined,
    });
  };

  const triggerImport = (kind: 'apa' | 'sima' | 'csv') => {
    setImportKind(kind);
    if (fileInputRef.current) {
      fileInputRef.current.accept =
        kind === 'apa'
          ? '.apa,.txt'
          : kind === 'sima'
          ? '.sim,.sima,.txt'
          : '.csv,.txt';
      fileInputRef.current.click();
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await readSurveyTextFile(file);
    let pts: SurveyPoint[] = [];
    let lns: SurveyLine[] = [];
    let obs: RawObservation[] = [];

    if (importKind === 'apa') {
      const res = parseAPAFull(text, importSettings);
      pts = res.points;
      obs = res.observations;
    } else if (importKind === 'sima') {
      const res = parseSIMAFull(text, importSettings);
      pts = res.points;
      lns = res.lines;
    } else {
      pts = parseCSV(text, importSettings);
    }

    if (pts.length > 0 || obs.length > 0) {
      onImportData({
        points: pts,
        lines: lns,
        observations: obs.length > 0 ? obs : undefined,
        replaceExisting: importSettings.replaceExisting,
      });
      const extra: string[] = [];
      if (lns.length > 0) extra.push(`結線 ${lns.length}本`);
      if (obs.length > 0) extra.push(`観測 ${obs.length}件`);
      const extraMsg = extra.length > 0 ? ` / ${extra.join(' / ')}` : '';
      showNotice(
        `${file.name} (${importKind.toUpperCase()}) から ${pts.length}点${extraMsg}を取り込みました`,
        true
      );
    } else {
      showNotice('有効な座標データが見つかりませんでした。取込設定を確認してください');
    }
    e.target.value = '';
  };

  const handleBackupFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await readSurveyTextFile(file);
      const parsed = JSON.parse(text) as Partial<SurveyJob>;
      if (
        !parsed ||
        typeof parsed.name !== 'string' ||
        !Array.isArray(parsed.points) ||
        !parsed.station ||
        typeof parsed.station.stationX !== 'number'
      ) {
        showNotice('バックアップファイルの形式が正しくありません (.s5job.json)');
        e.target.value = '';
        return;
      }
      const normalizedJob: SurveyJob = {
        id: parsed.id || `job_${Date.now()}`,
        name: parsed.name,
        zone: typeof parsed.zone === 'number' ? parsed.zone : 2,
        scaleFactor: typeof parsed.scaleFactor === 'number' ? parsed.scaleFactor : 1.0,
        createdAt: parsed.createdAt || new Date().toISOString(),
        station: parsed.station,
        points: parsed.points,
        lines: Array.isArray(parsed.lines) ? parsed.lines : [],
        observations: Array.isArray(parsed.observations) ? parsed.observations : [],
        traverseHistory: Array.isArray(parsed.traverseHistory) ? parsed.traverseHistory : [],
        tieHistory: Array.isArray(parsed.tieHistory) ? parsed.tieHistory : [],
        inspections: Array.isArray(parsed.inspections) ? parsed.inspections : [],
        photos: Array.isArray(parsed.photos) ? parsed.photos : [],
        mapOverlay: parsed.mapOverlay ?? null,
        memos: Array.isArray(parsed.memos) ? parsed.memos : [],
        structures: Array.isArray(parsed.structures) ? parsed.structures : [],
        rounds: Array.isArray(parsed.rounds) ? parsed.rounds : [],
        crossSections: Array.isArray(parsed.crossSections) ? parsed.crossSections : [],
        alignmentRoute: parsed.alignmentRoute ?? null,
        hiddenPointIds: Array.isArray(parsed.hiddenPointIds) ? parsed.hiddenPointIds : [],
      };
      onRestoreJobBackup?.(normalizedJob);
      showNotice(
        `現場「${normalizedJob.name}」を復元しました (${normalizedJob.points.length}点)`,
        true
      );
    } catch {
      showNotice('JSONバックアップの読み込みに失敗しました');
    }
    e.target.value = '';
  };

  const handleRegisterSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const x = parseFloat(ptX);
    const y = parseFloat(ptY);
    const z = parseFloat(ptZ) || 0;
    if (!ptName.trim() || Number.isNaN(x) || Number.isNaN(y)) return;
    onAddPoint({
      name: ptName.trim(),
      x,
      y,
      z,
      code: ptCode.trim() || '手入力',
      type: ptType,
    });
    showNotice(`${ptName.trim()} を登録しました`, true);
    setPtName('');
    setPtX('');
    setPtY('');
    setPtZ('0.000');
    setModal(null);
  };

  const tiles: Array<{
    label: string;
    sub: string;
    icon: React.ReactNode;
    onClick: () => void;
  }> = [
    {
      label: 'APA出力',
      sub: `座標${job.points.length} / 観測${totalObsCount}`,
      icon: <IconFileApaOut className="w-12 h-12 sm:w-13 sm:h-13" />,
      onClick: () => {
        const content = exportToAPA(job);
        runExport(`${job.name}.apa`, content, 'text/plain;charset=utf-8', true);
        showNotice(`${job.name}.apa を出力しました（座標 ${job.points.length}点 / 観測 ${totalObsCount}件）`);
      },
    },
    {
      label: 'SIMA出力',
      sub: '.sim 書出',
      icon: <IconFileSimaOut className="w-12 h-12 sm:w-13 sm:h-13" />,
      onClick: () => {
        const content = exportToSIMA(job);
        runExport(`${job.name}.sim`, content);
        showNotice(`${job.name}.sim を出力しました（座標 ${job.points.length}点）`);
      },
    },
    {
      label: 'CSV出力',
      sub: '座標CSV',
      icon: <IconFileCsvOut className="w-12 h-12 sm:w-13 sm:h-13" />,
      onClick: () => {
        const content = exportToCSV(job);
        runExport(`${job.name}.csv`, content, 'text/csv;charset=utf-8');
        showNotice(`${job.name}.csv を出力しました（座標 ${job.points.length}点）`);
      },
    },
    {
      label: 'APA入力',
      sub: '.apa 読込',
      icon: <IconFileApaIn className="w-12 h-12 sm:w-13 sm:h-13" />,
      onClick: () => triggerImport('apa'),
    },
    {
      label: 'SIMA入力',
      sub: '.sim 読込',
      icon: <IconFileSimaIn className="w-12 h-12 sm:w-13 sm:h-13" />,
      onClick: () => triggerImport('sima'),
    },
    {
      label: 'CSV入力',
      sub: '.csv 読込',
      icon: <IconFileCsvIn className="w-12 h-12 sm:w-13 sm:h-13" />,
      onClick: () => triggerImport('csv'),
    },
    {
      label: '座標登録',
      sub: '手入力追加',
      icon: <IconCoordAdd className="w-12 h-12 sm:w-13 sm:h-13" />,
      onClick: () => setModal('register'),
    },
    {
      label: '取込設定',
      sub: `順序 ${importSettings.coordOrder}`,
      icon: <IconImportCfg className="w-12 h-12 sm:w-13 sm:h-13" />,
      onClick: () => setModal('import_cfg'),
    },
    {
      label: '観測CSV出力',
      sub: `${totalObsCount}件`,
      icon: <IconObsCsvOut className="w-12 h-12 sm:w-13 sm:h-13" />,
      onClick: () => {
        const content = exportObservationsToCSV(job);
        runExport(`${job.name}_obs.csv`, content, 'text/csv;charset=utf-8', true);
        showNotice(`観測生データCSVを出力しました (${totalObsCount}件)`);
      },
    },
  ];

  return (
    <div className="h-full flex flex-col justify-between bg-[#F8FAFC] text-slate-900">
      <div className="bg-white border-b border-slate-200 text-slate-900 px-3 py-2 flex items-center justify-between shrink-0 min-h-[44px]">
        <span className="text-sm font-bold">データ入出力 (SIMA / APA / CSV / バックアップ)</span>
        <span className="text-[11px] font-mono tabular-nums text-slate-500">
          座標 {job.points.length}点 · 観測 {totalObsCount}件
        </span>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        onChange={handleFileChange}
        className="hidden"
      />
      <input
        ref={backupInputRef}
        type="file"
        accept=".json,.s5job.json"
        onChange={handleBackupFileChange}
        className="hidden"
      />

      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {/* Import behavior quick switch */}
        <label className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-white border border-slate-300 text-xs font-bold text-slate-700 cursor-pointer">
          <span>既存座標をクリアしてSIMAと入れ替える（別現場の座標取込時に推奨）</span>
          <input
            type="checkbox"
            checked={importSettings.replaceExisting}
            onChange={(e) => onUpdateImportSettings({replaceExisting: e.target.checked})}
            className="w-4 h-4 accent-[#CA8A04] shrink-0"
          />
        </label>

        <div className="grid grid-cols-3 gap-2">
          {tiles.map((t) => (
            <button
              key={t.label}
              type="button"
              onClick={t.onClick}
              className="min-h-[104px] flex flex-col items-center justify-center gap-1.5 p-2 rounded-2xl bg-white hover:bg-[#FEFCE8] border-2 border-slate-200 hover:border-[#CA8A04] shadow-sm active:scale-95 transition-all"
            >
              <div className="flex items-center justify-center">{t.icon}</div>
              <div className="text-center">
                <div className="text-xs font-extrabold text-slate-900 whitespace-nowrap">
                  {t.label}
                </div>
                <div className="text-[10px] text-slate-500 whitespace-nowrap">{t.sub}</div>
              </div>
            </button>
          ))}
        </div>

        {notice && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 rounded-lg bg-emerald-50 border border-emerald-300 text-xs font-bold text-emerald-800">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{notice.text}</span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {notice.showMapLink && onOpenPointVisibility && (
                <button
                  type="button"
                  onClick={onOpenPointVisibility}
                  className="min-h-[36px] px-3 rounded-lg bg-white hover:bg-amber-50 border border-[#CA8A04] text-[#92400E] text-xs font-extrabold flex items-center gap-1 whitespace-nowrap"
                >
                  {hiddenPointCount > 0 ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  <span>表示点を選択 (接頭辞等)</span>
                </button>
              )}
              {notice.showMapLink && (
                <button
                  type="button"
                  onClick={onOpenMap}
                  className="min-h-[36px] px-3 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 text-xs font-extrabold flex items-center gap-1 whitespace-nowrap"
                >
                  <MapIcon className="w-3.5 h-3.5" />
                  <span>現場マップで表示 →</span>
                </button>
              )}
            </div>
          </div>
        )}

        {onOpenPointVisibility && job.points.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs">
            <div className="text-slate-700 font-bold">
              図面・一覧の表示点: <span className="font-mono font-extrabold text-slate-950">{Math.max(0, job.points.length - hiddenPointCount)} / {job.points.length}点</span>
              {hiddenPointCount > 0 && (
                <span className="ml-1.5 text-[#92400E] font-extrabold">({hiddenPointCount}点 非表示中)</span>
              )}
            </div>
            <button
              type="button"
              onClick={onOpenPointVisibility}
              className="min-h-[32px] px-2.5 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-300 text-[#92400E] text-[11px] font-extrabold flex items-center gap-1 whitespace-nowrap"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>表示する点・接頭辞を選択</span>
            </button>
          </div>
        )}

        {exportPreview && (
          <div className="bg-white rounded-xl border border-slate-300 p-3 space-y-2 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-extrabold text-slate-900 truncate">
                出力内容プレビュー: {exportPreview.filename}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(exportPreview.content);
                      setCopiedPreview(true);
                    } catch {
                      setCopiedPreview(false);
                    }
                  }}
                  className="min-h-[32px] px-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 text-[11px] font-bold text-slate-800 flex items-center gap-1"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{copiedPreview ? 'コピー済' : 'コピー'}</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    triggerFileDownload(
                      exportPreview.filename,
                      exportPreview.content,
                      exportPreview.mime
                    )
                  }
                  className="min-h-[32px] px-2.5 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 text-[11px] font-extrabold flex items-center gap-1"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>再保存</span>
                </button>
                <button
                  type="button"
                  onClick={() => setExportPreview(null)}
                  aria-label="プレビューを閉じる"
                  className="p-1 text-slate-500 hover:text-slate-900"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {exportPreview.isObsFormat && exportPreview.obsCount === 0 && (
              <div className="flex items-start gap-2 p-2.5 rounded-lg bg-amber-50 border border-amber-300 text-[11px] text-amber-900 font-bold">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span>
                  観測生データが 0件 のため、APAの観測レコード(F)は 0件 です（座標マスター Gレコード {job.points.length}点のみ出力）。「現況観測」「電子野帳」「縦横断観測」で観測すると Fレコードも出力されます。
                </span>
              </div>
            )}

            <textarea
              readOnly
              value={exportPreview.content}
              rows={7}
              className="w-full p-2.5 rounded-lg bg-slate-50 border border-slate-200 font-mono text-[11px] text-slate-800 leading-relaxed resize-y"
            />
          </div>
        )}

        {/* GIS link to Settings & Connection */}
        {onOpenSettingsGis && (
          <div className="bg-white rounded-xl border border-amber-300 p-3 flex flex-wrap items-center justify-between gap-2 shadow-xs">
            <div>
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#92400E]">
                <Globe className="w-4 h-4 shrink-0" />
                <span>GISデータ管理 (GeoJSON / GIS-CSV / PMTiles)</span>
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                GISデータの取込・管理・既知点登録は「設定・接続」画面で行います
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenSettingsGis}
              className="min-h-[38px] px-3 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 text-xs font-extrabold whitespace-nowrap"
            >
              設定・接続 (GIS) へ →
            </button>
          </div>
        )}

        {/* Full Job JSON Backup & Restore Strip */}
        <div className="bg-white rounded-xl border border-slate-300 p-3 space-y-2">
          <div className="text-[11px] font-bold text-slate-600">
            現場バックアップ（座標・観測生データ・路線・写真・器械設定を一括保存）
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                triggerFileDownload(
                  `${job.name}.s5job.json`,
                  JSON.stringify(job, null, 2),
                  'application/json'
                );
                showNotice(`${job.name}.s5job.json を保存しました`);
              }}
              className="min-h-[46px] px-3 rounded-lg bg-[#1E293B] hover:bg-[#0F172A] text-white text-xs font-bold flex items-center justify-center gap-1.5"
            >
              <Download className="w-4 h-4 shrink-0" />
              <span>現場まるごと保存 (.s5job.json)</span>
            </button>
            <button
              type="button"
              onClick={() => backupInputRef.current?.click()}
              className="min-h-[46px] px-3 rounded-lg border border-slate-400 bg-slate-100 hover:bg-slate-200 text-slate-900 text-xs font-bold flex items-center justify-center gap-1.5"
            >
              <Upload className="w-4 h-4 shrink-0" />
              <span>バックアップ復元</span>
            </button>
          </div>
        </div>
      </div>

      <div className="p-2.5 bg-white border-t border-slate-300 grid grid-cols-2 gap-2 shrink-0">
        <button
          type="button"
          onClick={onOpenBrowse}
          className="min-h-[48px] rounded-lg bg-[#E2E5E9] hover:bg-[#D1D5DB] text-slate-900 text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 whitespace-nowrap"
        >
          <Table2 className="w-4 h-4" />
          <span>データ閲覧 ({job.points.length}点)</span>
        </button>
        <button
          type="button"
          onClick={onOpenMap}
          className="min-h-[48px] rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 text-xs sm:text-sm font-extrabold flex items-center justify-center gap-1.5 whitespace-nowrap"
        >
          <MapIcon className="w-4 h-4" />
          <span>現場マップへ</span>
        </button>
      </div>

      {/* Modal: 座標登録 */}
      {modal === 'register' && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <form
            onSubmit={handleRegisterSubmit}
            className="w-full max-w-sm rounded-t-3xl sm:rounded-xl bg-white shadow-2xl overflow-hidden border border-slate-200 pb-safe"
          >
            <div className="bg-slate-50 border-b border-slate-200 text-slate-900 px-4 py-3 flex items-center justify-between">
              <span className="text-sm font-bold">新規座標登録</span>
              <button type="button" onClick={() => setModal(null)} className="p-1 text-slate-500 hover:text-slate-900">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  required
                  placeholder="点名 (例: P201)"
                  value={ptName}
                  onChange={(e) => setPtName(e.target.value)}
                  className="h-11 px-3 rounded-lg border border-slate-300 font-mono font-bold text-sm"
                />
                <select
                  value={ptType}
                  onChange={(e) => setPtType(e.target.value as PointType)}
                  className="h-11 px-2.5 rounded-lg border border-slate-300 font-bold text-sm"
                >
                  <option value="stakeout">測設点</option>
                  <option value="control">基準点</option>
                  <option value="measured">観測点</option>
                </select>
                <input
                  type="number"
                  step="0.0001"
                  required
                  placeholder="X (北 m)"
                  value={ptX}
                  onChange={(e) => setPtX(e.target.value)}
                  className="h-11 px-3 rounded-lg border border-slate-300 font-mono tabular-nums text-sm"
                />
                <input
                  type="number"
                  step="0.0001"
                  required
                  placeholder="Y (東 m)"
                  value={ptY}
                  onChange={(e) => setPtY(e.target.value)}
                  className="h-11 px-3 rounded-lg border border-slate-300 font-mono tabular-nums text-sm"
                />
                <input
                  type="number"
                  step="0.001"
                  placeholder="Z (標高 m)"
                  value={ptZ}
                  onChange={(e) => setPtZ(e.target.value)}
                  className="h-11 px-3 rounded-lg border border-slate-300 font-mono tabular-nums text-sm"
                />
                <input
                  type="text"
                  placeholder="コード"
                  value={ptCode}
                  onChange={(e) => setPtCode(e.target.value)}
                  className="h-11 px-3 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setModal(null)}
                  className="min-h-[46px] rounded-lg border border-slate-300 font-bold text-sm"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="min-h-[46px] rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold text-sm"
                >
                  登録
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Modal: 取込設定 */}
      {modal === 'import_cfg' && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full max-w-sm rounded-t-3xl sm:rounded-xl bg-white shadow-2xl overflow-hidden border border-slate-200 pb-safe">
            <div className="bg-slate-50 border-b border-slate-200 text-slate-900 px-4 py-3 flex items-center justify-between">
              <span className="text-sm font-bold">取込設定 (APA / SIMA / CSV)</span>
              <button type="button" onClick={() => setModal(null)} className="p-1 text-slate-500 hover:text-slate-900">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-600 mb-1">座標軸の並び順</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => onUpdateImportSettings({coordOrder: 'XY'})}
                    className={`min-h-[44px] rounded-lg border font-bold ${
                      importSettings.coordOrder === 'XY'
                        ? 'bg-[#FACC15] text-slate-950 border-[#CA8A04] font-extrabold'
                        : 'bg-slate-50 border-slate-300'
                    }`}
                  >
                    X (北) → Y (東)
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateImportSettings({coordOrder: 'YX'})}
                    className={`min-h-[44px] rounded-lg border font-bold ${
                      importSettings.coordOrder === 'YX'
                        ? 'bg-[#FACC15] text-slate-950 border-[#CA8A04] font-extrabold'
                        : 'bg-slate-50 border-slate-300'
                    }`}
                  >
                    Y (東) → X (北)
                  </button>
                </div>
              </div>

              <label className="flex items-center justify-between min-h-[42px] font-bold">
                <span>CSV 1行目ヘッダを強制スキップ</span>
                <input
                  type="checkbox"
                  checked={importSettings.skipHeader}
                  onChange={(e) => onUpdateImportSettings({skipHeader: e.target.checked})}
                  className="w-5 h-5 accent-[#CA8A04]"
                />
              </label>

              <label className="flex items-center justify-between min-h-[42px] font-bold">
                <span>既存点をクリアして入替</span>
                <input
                  type="checkbox"
                  checked={importSettings.replaceExisting}
                  onChange={(e) => onUpdateImportSettings({replaceExisting: e.target.checked})}
                  className="w-5 h-5 accent-[#CA8A04]"
                />
              </label>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-bold text-slate-600 mb-1">取込時の点種別</label>
                  <select
                    value={importSettings.defaultPointType}
                    onChange={(e) =>
                      onUpdateImportSettings({defaultPointType: e.target.value as PointType})
                    }
                    className="w-full h-11 px-2.5 rounded-lg border border-slate-300 font-bold"
                  >
                    <option value="control">基準点</option>
                    <option value="stakeout">測設点</option>
                    <option value="measured">観測点</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-600 mb-1">座標縮尺倍率</label>
                  <input
                    type="number"
                    step="0.0001"
                    value={importSettings.scaleFactor}
                    onChange={(e) =>
                      onUpdateImportSettings({
                        scaleFactor: parseFloat(e.target.value) || 1.0,
                      })
                    }
                    className="w-full h-11 px-2.5 rounded-lg border border-slate-300 font-mono tabular-nums font-bold"
                  />
                </div>
              </div>

              <button
                type="button"
                onClick={() => setModal(null)}
                className="w-full min-h-[46px] rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold text-sm"
              >
                閉じる
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
