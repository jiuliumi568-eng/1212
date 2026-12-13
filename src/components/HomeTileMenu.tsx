import React, {useState} from 'react';
import {
  ArrowRight,
  Bell,
  Info,
  Loader2,
  Pin,
  Settings,
} from 'lucide-react';
import {
  AppTab,
  ConnectionMode,
  ConnectionState,
  S5Telemetry,
  StationSetup,
} from '../types/survey';
import {PWAInstallButton} from './PWAInstallButton';
import {
  DockIconBluetooth,
  IconBrowseTile,
  IconCogoTool,
  IconCrossSectionTile,
  IconExchangeTool,
  IconFieldbookTile,
  IconInspectTool,
  IconJobsTile,
  IconMapTool,
  IconObserveTile,
  IconPlaneTableTool,
  IconStakeoutTile,
  IconTraverseTool,
} from './SokurimoIcons';

interface HomeTileMenuProps {
  jobName: string;
  station: StationSetup;
  telemetry?: S5Telemetry;
  connectionMode?: ConnectionMode;
  connectionState?: ConnectionState;
  isAndroidApp?: boolean;
  pointCount: number;
  obsCount: number;
  lastActiveTab: AppTab;
  isScreenPinned?: boolean;
  onToggleScreenPinning?: () => void;
  onOpenFtConnect?: () => void;
  onStationClick?: () => void;
  onSelectTab: (tab: AppTab) => void;
  onConnectTs?: () => void;
}

const SCREEN_LABELS: Record<AppTab, string> = {
  home: 'ホーム',
  jobs: '現場管理',
  observe: '現況観測',
  fieldbook: '電子野帳',
  cross_section: '縦横断',
  stakeout: '測設',
  cogo: '座標計算',
  browse: 'データ管理',
  traverse: 'トラバース',
  exchange: 'データ交換',
  settings: '設定・接続',
  map: '図面マップ',
  plane_table: '電子平板',
  camera: '写真リンク',
  tie: '検測・辺長',
  setup: '器械設置',
  inspect: '検測・辺長',
};

export const HomeTileMenu: React.FC<HomeTileMenuProps> = ({
  jobName,
  station,
  telemetry,
  connectionMode = 'simulator',
  connectionState = 'disconnected',
  isAndroidApp = false,
  pointCount,
  obsCount,
  lastActiveTab,
  isScreenPinned = false,
  onToggleScreenPinning,
  onOpenFtConnect,
  onStationClick,
  onSelectTab,
  onConnectTs,
}) => {
  const [showInfo, setShowInfo] = useState<'bell' | 'info' | null>(null);
  const resumeTab: AppTab =
    lastActiveTab === 'home'
      ? 'observe'
      : lastActiveTab === 'tie'
      ? 'inspect'
      : lastActiveTab;

  const isRealConnected =
    connectionState === 'connected' && connectionMode !== 'simulator';
  const isConnecting = connectionState === 'connecting';
  const isDemoConnected =
    !isAndroidApp &&
    connectionState === 'connected' &&
    connectionMode === 'simulator';

  const cardSurfaceClass =
    'bg-white hover:bg-[#FEFCE8] border-slate-300 hover:border-[#EAB308]';

  const unifiedIconClass = 'w-10 h-10 sm:w-11 sm:h-11 md:w-12 md:h-12 lg:w-14 lg:h-14 shrink-0';

  const menuTiles: Array<{
    id: AppTab;
    label: string;
    sub: string;
    glyph: React.ReactNode;
  }> = [
    {
      id: 'jobs',
      label: '現場管理',
      sub: `座標 ${pointCount}点`,
      glyph: <IconJobsTile className={unifiedIconClass} />,
    },
    {
      id: 'browse',
      label: 'データ管理',
      sub: `観測 ${obsCount}件`,
      glyph: <IconBrowseTile className={unifiedIconClass} />,
    },
    {
      id: 'fieldbook',
      label: '電子野帳',
      sub: '対回・単回',
      glyph: <IconFieldbookTile className={unifiedIconClass} />,
    },
    {
      id: 'observe',
      label: '現況観測',
      sub: '単回・対回・放射',
      glyph: <IconObserveTile className={unifiedIconClass} />,
    },
    {
      id: 'cross_section',
      label: '縦横断',
      sub: '縦断・横断',
      glyph: <IconCrossSectionTile className={unifiedIconClass} />,
    },
    {
      id: 'stakeout',
      label: '測設',
      sub: '誘導・路線',
      glyph: <IconStakeoutTile className={unifiedIconClass} />,
    },
    {
      id: 'inspect',
      label: '検測・辺長',
      sub: '比較・対辺',
      glyph: <IconInspectTool className={unifiedIconClass} />,
    },
    {
      id: 'cogo',
      label: '座標計算',
      sub: '交点・逆打',
      glyph: <IconCogoTool className={unifiedIconClass} />,
    },
    {
      id: 'exchange',
      label: '入出力',
      sub: 'SIMA・CSV',
      glyph: <IconExchangeTool className={unifiedIconClass} />,
    },
    {
      id: 'plane_table',
      label: '電子平板',
      sub: '現場作図',
      glyph: <IconPlaneTableTool className={unifiedIconClass} />,
    },
    {
      id: 'map',
      label: '図面マップ',
      sub: 'GIS・既知点',
      glyph: <IconMapTool className={unifiedIconClass} />,
    },
    {
      id: 'traverse',
      label: 'トラバース',
      sub: '閉合・結合',
      glyph: <IconTraverseTool className={unifiedIconClass} />,
    },
  ];

  return (
    <div className="h-full flex flex-col justify-between bg-[#F6F5F0] text-slate-950 select-none overflow-hidden">
      {/* Trimble Yellow Instrument Top Header */}
      <header className="bg-white text-slate-950 border-b-[3px] border-[#EAB308] px-2 min-h-[48px] py-1 flex items-center justify-between gap-1.5 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          <img
            src="/pwa-192x192.png"
            alt="S5 FieldSurvey"
            className="w-8 h-8 rounded-lg border border-amber-300 bg-[#EAEAEA] object-cover shrink-0"
          />
          <button
            type="button"
            onClick={() => (onStationClick ? onStationClick() : onSelectTab('setup'))}
            title="タップして現在の器械点・後視点を確認"
            className="flex flex-col justify-center min-w-0 flex-1 text-left hover:opacity-85 active:opacity-75 leading-tight py-0.5"
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="px-1 py-0.5 rounded bg-amber-100 border border-amber-300 text-[10px] font-extrabold text-slate-900 shrink-0 leading-none">
                器械点
              </span>
              <span className="text-[15px] sm:text-[17px] font-mono font-black tracking-tight text-slate-950 truncate leading-tight">
                {station.stationName || '未設定'}
              </span>
              {!station.isOriented && (
                <span className="px-1 py-0.5 rounded text-[9.5px] font-extrabold shrink-0 leading-none bg-amber-100 text-amber-900 border border-amber-300">
                  未設置
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 min-w-0 mt-0.5">
              <span className="px-1 py-0.5 rounded bg-slate-100 border border-slate-300 text-[10px] font-extrabold text-slate-700 shrink-0 leading-none">
                後視点
              </span>
              <span className="text-[15px] sm:text-[17px] font-mono font-black tracking-tight text-slate-900 truncate leading-tight">
                {station.method === 'resection'
                  ? station.backsightName || '後方交会'
                  : station.backsightName || '未設定'}
              </span>
            </div>
          </button>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {onOpenFtConnect && (
            <button
              type="button"
              onClick={onOpenFtConnect}
              aria-label="FTConnectを開く"
              title="FTConnectを開く（気泡管）"
              className="min-w-[34px] min-h-[34px] rounded-lg border border-sky-400 bg-sky-50 hover:bg-sky-100 flex items-center justify-center transition-colors shrink-0"
            >
              <svg viewBox="0 0 22 22" className="w-5 h-5 shrink-0" aria-hidden="true">
                <circle cx="11" cy="11" r="9" fill="#ECFDF5" stroke="#0369A1" strokeWidth="1.7" />
                <circle cx="11" cy="11" r="5" fill="#FFFFFF" stroke="#0284C7" strokeWidth="1.2" />
                <path d="M11 2V5M11 17V20M2 11H5M17 11H20" stroke="#0369A1" strokeWidth="1.2" strokeLinecap="round" />
                <circle cx="11" cy="11" r="2.8" fill="#10B981" stroke="#047857" strokeWidth="0.9" />
                <circle cx="10.1" cy="10.1" r="0.9" fill="#FFFFFF" fillOpacity="0.85" />
              </svg>
            </button>
          )}
          {onToggleScreenPinning && (
            <button
              type="button"
              onClick={onToggleScreenPinning}
              aria-label={isScreenPinned ? '画面固定を解除' : '画面固定を開始'}
              title={
                isScreenPinned
                  ? '画面固定中（タップして解除）'
                  : '画面固定（ホーム・履歴への誤操作を防止）'
              }
              className={`min-w-[34px] min-h-[34px] rounded-lg border flex items-center justify-center transition-colors shrink-0 ${
                isScreenPinned
                  ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950 shadow-2xs'
                  : 'bg-amber-50 hover:bg-amber-100 border-amber-300 text-slate-900'
              }`}
            >
              <Pin className={`w-4 h-4 shrink-0 ${isScreenPinned ? 'fill-slate-950' : 'text-[#B45309]'}`} />
            </button>
          )}
          <PWAInstallButton />
          <button
            type="button"
            onClick={() => setShowInfo((v) => (v === 'bell' ? null : 'bell'))}
            aria-label="お知らせ・設置状態"
            className={`min-w-[34px] min-h-[34px] rounded-lg flex items-center justify-center transition-colors ${
              showInfo === 'bell'
                ? 'bg-amber-200 text-slate-950'
                : 'text-slate-700 hover:bg-amber-100 hover:text-slate-950'
            }`}
          >
            <Bell className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setShowInfo((v) => (v === 'info' ? null : 'info'))}
            aria-label="アプリ情報"
            className={`min-w-[34px] min-h-[34px] rounded-lg flex items-center justify-center transition-colors ${
              showInfo === 'info'
                ? 'bg-amber-200 text-slate-950'
                : 'text-slate-700 hover:bg-amber-100 hover:text-slate-950'
            }`}
          >
            <Info className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => onSelectTab('settings')}
            aria-label="設定・接続"
            className="min-w-[34px] min-h-[34px] rounded-lg flex items-center justify-center text-slate-700 hover:bg-amber-100 hover:text-slate-950 transition-colors"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </header>

      <div className="relative flex-1 min-h-0 flex flex-col overflow-hidden">
        {showInfo && (
          <div className="absolute top-0 left-0 right-0 z-20 bg-[#FEF9C3] text-slate-950 border-b border-amber-400 px-3 py-2 text-xs flex items-center justify-between gap-2 shadow-md">
            {showInfo === 'bell' ? (
              <div className="space-y-0.5 min-w-0">
                <div className="font-extrabold text-slate-950 truncate">現場: {jobName}</div>
                <div className="font-mono font-bold text-slate-800 truncate">
                  器械:{station.stationName} / 後視:{station.backsightName || '未設定'} ·{' '}
                  {station.isOriented ? '設置完了' : '要後視確認'}
                </div>
              </div>
            ) : (
              <div className="space-y-0.5 min-w-0">
                <div className="font-extrabold text-slate-950">S5 FieldSurvey (Trimble S5対応)</div>
                <div className="text-slate-800 font-medium truncate">
                  SIMA/APA/CSV/図面CAD・対回観測・杭打ち誘導・縦横断対応
                </div>
              </div>
            )}
            <button
              type="button"
              onClick={() => (onStationClick ? onStationClick() : onSelectTab('setup'))}
              className="px-2.5 py-1 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#B45309] text-slate-950 font-extrabold shrink-0 whitespace-nowrap"
            >
              器械点確認
            </button>
          </div>
        )}

        {/* Main Precision 12-Item Grid (3x4 phone / 4x3 tablet) */}
        <div className="flex-1 min-h-0 overflow-y-auto px-2.5 py-1.5 md:px-6 md:py-4 flex flex-col items-center justify-center">
        <div className="w-full max-w-md md:max-w-5xl space-y-2 md:space-y-3">
          {/* 1-Click TS Bluetooth Connection Strip */}
          {onConnectTs && (
            <button
              type="button"
              onClick={onConnectTs}
              className={`w-full min-h-[40px] md:min-h-[48px] px-2.5 md:px-4 py-1 rounded-xl border flex items-center justify-between gap-2 text-left transition-colors shadow-2xs ${
                isRealConnected
                  ? 'bg-emerald-50 hover:bg-emerald-100 border-emerald-500 text-emerald-950'
                  : isConnecting
                  ? 'bg-amber-50 border-amber-500 text-amber-950'
                  : isDemoConnected
                  ? 'bg-amber-50/90 hover:bg-amber-100 border-amber-400 text-amber-950'
                  : 'bg-white hover:bg-[#FFFDF5] border-[#CA8A04] text-slate-950'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                {isConnecting ? (
                  <Loader2 className="w-4 h-4 text-[#B45309] animate-spin shrink-0" />
                ) : (
                  <DockIconBluetooth className="w-5 h-5 shrink-0" />
                )}
                <span className="text-[11.5px] md:text-[13.5px] font-extrabold truncate">
                  {isRealConnected
                    ? `接続済: ${
                        telemetry?.instrumentModel ||
                        (connectionMode === 'android_ftconnect' ? 'FTConnect連携' : 'Trimble S5')
                      }`
                    : isConnecting
                    ? 'TS Bluetooth 接続中...'
                    : isDemoConnected
                    ? 'DEMO動作中 · タップして接続画面へ'
                    : 'TS未接続 (タップして接続画面へ)'}
                </span>
              </div>
              <span
                className={`px-2.5 py-0.5 md:px-3 md:py-1 rounded-lg text-[11px] md:text-xs font-extrabold shrink-0 whitespace-nowrap border ${
                  isRealConnected
                    ? 'bg-emerald-600 border-emerald-700 text-white'
                    : 'bg-[#FACC15] border-[#B45309] text-slate-950'
                }`}
              >
                {isRealConnected ? '接続中' : '接続画面'}
              </span>
            </button>
          )}

          <div className="grid grid-cols-3 md:grid-cols-4 gap-2 md:gap-3">
            {menuTiles.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => onSelectTab(t.id)}
                className={`group min-h-[86px] sm:min-h-[96px] md:min-h-[118px] lg:min-h-[132px] rounded-2xl ${cardSurfaceClass} border px-1.5 py-2 md:px-3 md:py-3 flex flex-col items-center justify-center gap-1.5 md:gap-2 transition-colors duration-150 shadow-[0_2px_6px_rgba(15,23,42,0.06)]`}
              >
                <div className="flex items-center justify-center">
                  {t.glyph}
                </div>
                <div className="text-center leading-tight w-full px-0.5">
                  <div className="text-[12px] sm:text-[13px] md:text-[15px] font-extrabold text-slate-950 tracking-tight leading-tight truncate">
                    {t.label}
                  </div>
                  <div className="text-[9.5px] sm:text-[10px] md:text-[11.5px] font-mono font-bold tabular-nums text-slate-600 mt-0.5 leading-none truncate">
                    {t.sub}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>
        </div>
      </div>

      {/* Bottom Resume Action Bar */}
      <div className="px-2.5 py-1.5 md:px-6 md:py-2 bg-white border-t border-slate-300 shrink-0 pb-safe">
        <button
          type="button"
          onClick={() => onSelectTab(resumeTab)}
          className="w-full max-w-md md:max-w-5xl mx-auto min-h-[42px] md:min-h-[50px] rounded-xl bg-[#FACC15] hover:bg-[#FDE047] active:bg-[#EAB308] text-slate-950 border-2 border-[#B45309] font-black text-[13px] md:text-[15px] flex items-center justify-center gap-1.5 transition-colors shadow-xs"
        >
          <span>前回の画面を開く</span>
          <span className="text-[11.5px] md:text-[13.5px] font-bold text-slate-900">
            · {SCREEN_LABELS[resumeTab]}
          </span>
          <ArrowRight className="w-3.5 h-3.5 md:w-4 md:h-4 text-slate-950" />
        </button>
      </div>
    </div>
  );
};
