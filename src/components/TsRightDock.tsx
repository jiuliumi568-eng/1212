import React, {useEffect, useRef, useState} from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  Compass,
  Cpu,
  LayoutGrid,
  X,
} from 'lucide-react';
import {
  ConnectionMode,
  ConnectionState,
  PrismPreset,
  S5Telemetry,
  TrackingMode,
} from '../types/survey';
import {TrimbleS5Driver} from '../services/trimbleS5Driver';
import {degToRad, formatDMS, normalizeRad, PRISM_PRESETS} from '../utils/surveyMath';
import {
  DockIconAutoLock,
  DockIconBluetooth,
  DockIconConstant,
  DockIconFaceFlip,
  DockIconLaser,
  DockIconManualAim,
  DockIconNonPrism,
  DockIconPrism,
  DockIconSearch,
  DockIconSheet,
  DockIconSlew,
  DockIconTracklight,
} from './SokurimoIcons';

interface TsRightDockProps {
  telemetry: S5Telemetry;
  connectionMode: ConnectionMode;
  connectionState: ConnectionState;
  connectionError: string | null;
  selectedPrism: PrismPreset;
  ht: number;
  htUnset?: boolean;
  prismPresets?: PrismPreset[];
  isTieActive: boolean;
  mobileSheetOpen?: boolean;
  onCloseMobileSheet?: () => void;
  onConnectSimulator: () => void;
  onConnectWebBle: () => void;
  onSetTrackingMode: (mode: TrackingMode) => void;
  onSelectPrism: (preset: PrismPreset) => void;
  onUpdateCustomPrismConst: (
    constantMm: number,
    newHt: number,
    nextKind?: PrismPreset['kind'],
    htUnset?: boolean
  ) => void;
  onToggleLaserPointer: () => void;
  onToggleTracklight: () => void;
  onSearchPrism: () => void;
  onChangeFace: () => void;
  onJogServo: (dHaDeg: number, dVaDeg: number) => void;
  onStartJog?: (haDegPerSec: number, vaDegPerSec: number, speedLevelOverride?: 1 | 2 | 3) => void;
  onStopServo?: () => void;
  onTurnToAngles: (haRad: number, vaRad: number) => void;
  onOpenTieDistance: () => void;
  onGoHome: () => void;
  onUiClick?: () => void;
}

export const TsRightDock: React.FC<TsRightDockProps> = ({
  telemetry,
  connectionMode,
  connectionState,
  connectionError,
  selectedPrism,
  ht,
  htUnset = false,
  prismPresets: customPrismPresets,
  isTieActive,
  mobileSheetOpen = false,
  onCloseMobileSheet,
  onConnectSimulator,
  onConnectWebBle,
  onSetTrackingMode,
  onSelectPrism,
  onUpdateCustomPrismConst,
  onToggleLaserPointer,
  onToggleTracklight,
  onSearchPrism,
  onChangeFace,
  onJogServo,
  onStartJog,
  onStopServo,
  onTurnToAngles,
  onOpenTieDistance,
  onGoHome,
  onUiClick,
}) => {
  const effectivePrismPresets =
    customPrismPresets && customPrismPresets.length > 0 ? customPrismPresets : PRISM_PRESETS;
  const [activeModal, setActiveModal] = useState<'connect' | 'constant' | 'slew' | null>(null);
  const [constInput, setConstInput] = useState(selectedPrism.constantMm.toString());
  const [htInput, setHtInput] = useState(ht.toString());
  const [turnDeg, setTurnDeg] = useState('0');
  const [turnMin, setTurnMin] = useState('0');
  const [turnSec, setTurnSec] = useState('0');
  const [invertVa, setInvertVa] = useState<boolean>(() => {
    try {
      return localStorage.getItem('s5_slew_invert_va_v1') === '1';
    } catch {
      return false;
    }
  });
  const [slewPerspective, setSlewPerspective] = useState<'ts' | 'mirror'>(() => {
    try {
      return localStorage.getItem('s5_slew_perspective_v1') === 'mirror' ? 'mirror' : 'ts';
    } catch {
      return 'ts';
    }
  });
  const [slewMode, setSlewMode] = useState<'fine' | 'standard'>(() => {
    try {
      const saved = localStorage.getItem('s5_slew_mode_v1');
      return saved === 'fine' || saved === 'standard' ? saved : 'standard';
    } catch {
      return 'standard';
    }
  });
  const [highSpeedEnabled, setHighSpeedEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('s5_slew_high_speed_v1') === '1';
    } catch {
      return false;
    }
  });
  const activeJogHoldRef = useRef(false);
  const activePointerIdRef = useRef<number | null>(null);
  const jogHoldStartedAtRef = useRef(0);
  const jogReleaseTimerRef = useRef<number | null>(null);
  const stopButtonJogRef = useRef<(pointerId?: number) => void>(() => {});

  const jogSpeed =
    slewMode === 'fine'
      ? {ha: 2, va: 2, level: 1 as const}
      : highSpeedEnabled
      ? {ha: 40, va: 25, level: 3 as const}
      : {ha: 15, va: 12, level: 2 as const};

  const selectSlewMode = (mode: 'fine' | 'standard') => {
    onUiClick?.();
    setSlewMode(mode);
    try {
      localStorage.setItem('s5_slew_mode_v1', mode);
    } catch {
      // ignore
    }
  };

  const toggleHighSpeed = (checked: boolean) => {
    onUiClick?.();
    setHighSpeedEnabled(checked);
    if (checked) {
      setSlewMode('standard');
    }
    try {
      localStorage.setItem('s5_slew_high_speed_v1', checked ? '1' : '0');
      if (checked) localStorage.setItem('s5_slew_mode_v1', 'standard');
    } catch {
      // ignore
    }
  };

  const selectSlewPerspective = (next: 'ts' | 'mirror') => {
    onUiClick?.();
    setSlewPerspective(next);
    try {
      localStorage.setItem('s5_slew_perspective_v1', next);
    } catch {
      // ignore
    }
  };

  const beginButtonJog = (
    haSpeed: number,
    vaSpeed: number,
    fallbackHa: number,
    fallbackVa: number,
    level: 1 | 2 | 3 = jogSpeed.level,
    pointerId?: number
  ) => {
    if (pointerId !== undefined) {
      activePointerIdRef.current = pointerId;
    }
    const effHaSpeed = slewPerspective === 'mirror' ? -haSpeed : haSpeed;
    const effFallbackHa = slewPerspective === 'mirror' ? -fallbackHa : fallbackHa;
    if (onStartJog) {
      if (jogReleaseTimerRef.current !== null) {
        window.clearTimeout(jogReleaseTimerRef.current);
        jogReleaseTimerRef.current = null;
      }
      activeJogHoldRef.current = true;
      jogHoldStartedAtRef.current = Date.now();
      onStartJog(effHaSpeed, vaSpeed, level);
    } else {
      onJogServo(effFallbackHa, fallbackVa);
    }
  };

  const stopButtonJog = (pointerId?: number) => {
    if (
      pointerId !== undefined &&
      activePointerIdRef.current !== null &&
      pointerId !== activePointerIdRef.current
    ) {
      return;
    }
    activePointerIdRef.current = null;
    if (!activeJogHoldRef.current) return;
    activeJogHoldRef.current = false;
    const elapsed = Date.now() - jogHoldStartedAtRef.current;
    if (elapsed < 160) {
      jogReleaseTimerRef.current = window.setTimeout(() => {
        jogReleaseTimerRef.current = null;
        onStopServo?.();
      }, 160 - elapsed);
    } else {
      onStopServo?.();
    }
  };
  stopButtonJogRef.current = stopButtonJog;

  useEffect(() => {
    if (activeModal !== 'slew') return;
    try {
      setInvertVa(localStorage.getItem('s5_slew_invert_va_v1') === '1');
      setSlewPerspective(
        localStorage.getItem('s5_slew_perspective_v1') === 'mirror' ? 'mirror' : 'ts'
      );
      const savedMode = localStorage.getItem('s5_slew_mode_v1');
      if (savedMode === 'fine' || savedMode === 'standard') setSlewMode(savedMode);
      setHighSpeedEnabled(localStorage.getItem('s5_slew_high_speed_v1') === '1');
    } catch {
      // ignore
    }
    const handleGlobalUp = (e: PointerEvent) => {
      stopButtonJogRef.current(e.pointerId);
    };
    const handleForceStop = () => {
      stopButtonJogRef.current();
    };
    window.addEventListener('pointerup', handleGlobalUp);
    window.addEventListener('pointercancel', handleGlobalUp);
    window.addEventListener('blur', handleForceStop);
    return () => {
      window.removeEventListener('pointerup', handleGlobalUp);
      window.removeEventListener('pointercancel', handleGlobalUp);
      window.removeEventListener('blur', handleForceStop);
    };
  }, [activeModal]);

  const toggleInvertVa = () => {
    setInvertVa((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('s5_slew_invert_va_v1', next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  };

  const isAutoLock = telemetry.trackingMode !== 'MANUAL';
  const prismPresets = effectivePrismPresets.filter((p) => p.kind === 'prism');
  const nonPrismPreset =
    effectivePrismPresets.find((p) => p.kind === 'nonprism') ??
    PRISM_PRESETS.find((p) => p.kind === 'nonprism')!;
  const sheetPreset =
    effectivePrismPresets.find((p) => p.kind === 'sheet') ??
    PRISM_PRESETS.find((p) => p.kind === 'sheet')!;

  const openConstantModal = () => {
    onUiClick?.();
    setConstInput(selectedPrism.constantMm.toString());
    setHtInput(ht.toFixed(3));
    onCloseMobileSheet?.();
    setActiveModal('constant');
  };

  const openConnectModal = () => {
    onUiClick?.();
    onCloseMobileSheet?.();
    setActiveModal('connect');
  };

  const openSlewModal = () => {
    onUiClick?.();
    onCloseMobileSheet?.();
    setActiveModal('slew');
  };

  const handleTurnSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const d = parseFloat(turnDeg) || 0;
    const m = parseFloat(turnMin) || 0;
    const s = parseFloat(turnSec) || 0;
    const haRad = degToRad(d + m / 60 + s / 3600);
    onTurnToAngles(haRad, degToRad(90));
    setActiveModal(null);
  };

  const prismConstLabel =
    selectedPrism.kind === 'prism'
      ? `${selectedPrism.constantMm > 0 ? '+' : ''}${selectedPrism.constantMm}mm`
      : '0mm';

  const sheetConstLabel =
    selectedPrism.kind === 'sheet'
      ? `${selectedPrism.constantMm > 0 ? '+' : ''}${selectedPrism.constantMm}mm`
      : '0mm';

  return (
    <>
      {/* Desktop / Tablet Persistent Right TS Control Dock (md and up) */}
      <aside
        aria-label="TSコントロール・ドック"
        className="hidden md:flex w-[84px] shrink-0 bg-[#2F3338] text-white flex-col justify-between select-none border-l border-[#1E2124] overflow-y-auto"
      >
        <div className="flex flex-col items-stretch p-1 gap-1">
          {/* 1. TS接続 */}
          <button
            type="button"
            onClick={openConnectModal}
            className={`min-h-[48px] rounded-md px-1 py-1 flex flex-col items-center justify-center gap-0.5 text-white font-bold shadow-sm transition-colors ${
              connectionMode !== 'simulator' && connectionState === 'connected'
                ? 'bg-emerald-600 hover:bg-emerald-700'
                : 'bg-[#0E9AA7] hover:bg-[#0B828D]'
            }`}
          >
            <DockIconBluetooth className="w-5 h-5" />
            <span className="text-[10px] leading-tight whitespace-nowrap">TS接続</span>
          </button>

          {/* 2. 自動視準 */}
          <button
            type="button"
            onClick={() => {
              onUiClick?.();
              onSetTrackingMode('AUTOLOCK');
            }}
            className={`min-h-[46px] rounded-md px-1 py-1 flex flex-col items-center justify-center gap-0.5 transition-colors ${
              isAutoLock
                ? 'bg-[#FACC15] text-slate-950 shadow-inner'
                : 'bg-[#3A3F45] hover:bg-[#464C53] text-slate-200'
            }`}
          >
            <DockIconAutoLock className="w-5 h-5" />
            <span className="text-[10px] font-bold leading-tight whitespace-nowrap">自動視準</span>
          </button>

          {/* 3. 手動視準 */}
          <button
            type="button"
            onClick={() => {
              onUiClick?.();
              onSetTrackingMode('MANUAL');
            }}
            className={`min-h-[46px] rounded-md px-1 py-1 flex flex-col items-center justify-center gap-0.5 transition-colors ${
              !isAutoLock
                ? 'bg-[#FACC15] text-slate-950 shadow-inner'
                : 'bg-[#3A3F45] hover:bg-[#464C53] text-slate-200'
            }`}
          >
            <DockIconManualAim className="w-5 h-5" />
            <span className="text-[10px] font-bold leading-tight whitespace-nowrap">手動視準</span>
          </button>

          {/* 4. プリズム */}
          <button
            type="button"
            onClick={() => {
              onUiClick?.();
              const defPrism = prismPresets[0] ?? PRISM_PRESETS[0];
              onSelectPrism(selectedPrism.kind === 'prism' ? selectedPrism : defPrism);
            }}
            className={`min-h-[52px] rounded-md px-1 py-1 flex flex-col items-center justify-center transition-colors ${
              selectedPrism.kind === 'prism'
                ? 'bg-[#FACC15] text-slate-950 ring-1 ring-[#CA8A04]'
                : 'bg-[#3A3F45] hover:bg-[#464C53] text-slate-200'
            }`}
          >
            <DockIconPrism className="w-5 h-5" />
            <span className="text-[10px] font-bold leading-tight mt-0.5 whitespace-nowrap">
              プリズム
            </span>
            <span className="text-[9px] font-mono opacity-90 leading-none">{prismConstLabel}</span>
          </button>

          {/* 5. ノンプリ */}
          <button
            type="button"
            onClick={() => {
              onUiClick?.();
              onSelectPrism(nonPrismPreset);
            }}
            className={`min-h-[46px] rounded-md px-1 py-1 flex flex-col items-center justify-center gap-0.5 transition-colors ${
              selectedPrism.kind === 'nonprism'
                ? 'bg-[#B91C1C] text-white ring-1 ring-red-300/60'
                : 'bg-[#3A3F45] hover:bg-[#464C53] text-slate-200'
            }`}
          >
            <DockIconNonPrism className="w-5 h-5" />
            <span className="text-[10px] font-bold leading-tight whitespace-nowrap">ノンプリ</span>
          </button>

          {/* 6. シート */}
          <button
            type="button"
            onClick={() => {
              onUiClick?.();
              onSelectPrism(sheetPreset);
            }}
            className={`min-h-[50px] rounded-md px-1 py-1 flex flex-col items-center justify-center transition-colors ${
              selectedPrism.kind === 'sheet'
                ? 'bg-[#FACC15] text-slate-950 ring-1 ring-[#CA8A04]'
                : 'bg-[#3A3F45] hover:bg-[#464C53] text-slate-200'
            }`}
          >
            <DockIconSheet className="w-5 h-5" />
            <span className="text-[10px] font-bold leading-tight mt-0.5 whitespace-nowrap">
              シート
            </span>
            <span className="text-[9px] font-mono opacity-80 leading-none">{sheetConstLabel}</span>
          </button>

          {/* 7. + 定数 */}
          <button
            type="button"
            onClick={openConstantModal}
            className="min-h-[38px] rounded-md px-1 py-1 bg-[#3A3F45] hover:bg-[#464C53] text-slate-100 flex items-center justify-center gap-1 text-[10px] font-bold whitespace-nowrap"
          >
            <DockIconConstant className="w-4 h-4" />
            <span>定数</span>
          </button>

          <div className="my-0.5 border-t border-[#4B5563]" />

          {/* 8. レーザー */}
          <button
            type="button"
            onClick={() => {
              onUiClick?.();
              onToggleLaserPointer();
            }}
            className={`min-h-[48px] rounded-md px-1 py-1 flex flex-col items-center justify-center transition-colors ${
              telemetry.laserPointer
                ? 'bg-red-700 text-white'
                : 'bg-[#3A3F45] hover:bg-[#464C53] text-slate-200'
            }`}
          >
            <DockIconLaser className="w-5 h-5" />
            <span className="text-[10px] font-bold leading-tight whitespace-nowrap">レーザー</span>
            <span className="text-[9px] opacity-80 leading-none">
              {telemetry.laserPointer ? '照射ON' : 'OFF'}
            </span>
          </button>

          {/* 9. ガイドライト */}
          <button
            type="button"
            onClick={() => {
              onUiClick?.();
              onToggleTracklight();
            }}
            className={`min-h-[48px] rounded-md px-1 py-1 flex flex-col items-center justify-center transition-colors ${
              telemetry.tracklight
                ? 'bg-amber-600 text-white'
                : 'bg-[#3A3F45] hover:bg-[#464C53] text-slate-200'
            }`}
          >
            <DockIconTracklight className="w-5 h-5" />
            <span className="text-[9.5px] font-bold leading-tight whitespace-nowrap">
              ガイドライト
            </span>
            <span className="text-[9px] opacity-85 leading-none">
              {telemetry.tracklight ? '点灯ON' : 'OFF'}
            </span>
          </button>

          {/* 10. サーチ */}
          <button
            type="button"
            onClick={() => {
              onUiClick?.();
              onSearchPrism();
            }}
            className={`min-h-[44px] rounded-md px-1 py-1 flex flex-col items-center justify-center gap-0.5 transition-colors ${
              telemetry.isSearching
                ? 'bg-[#0E9AA7] text-white'
                : 'bg-[#3A3F45] hover:bg-[#464C53] text-slate-200'
            }`}
          >
            <DockIconSearch className="w-5 h-5" />
            <span className="text-[10px] font-bold leading-tight whitespace-nowrap">
              {telemetry.isSearching ? '探索中' : 'サーチ'}
            </span>
          </button>

          {/* 11. 反転 */}
          <button
            type="button"
            onClick={() => {
              onUiClick?.();
              onChangeFace();
            }}
            className="min-h-[44px] rounded-md px-1 py-1 bg-[#3A3F45] hover:bg-[#464C53] text-slate-200 flex flex-col items-center justify-center gap-0.5"
          >
            <DockIconFaceFlip className="w-5 h-5" />
            <span className="text-[10px] font-bold leading-tight whitespace-nowrap">
              反転 F{telemetry.face}
            </span>
          </button>

          {/* 12. 旋回 */}
          <button
            type="button"
            onClick={openSlewModal}
            className="min-h-[44px] rounded-md px-1 py-1 bg-[#3A3F45] hover:bg-[#464C53] text-slate-200 flex flex-col items-center justify-center gap-0.5"
          >
            <DockIconSlew className="w-5 h-5" />
            <span className="text-[10px] font-bold leading-tight whitespace-nowrap">旋回</span>
          </button>
        </div>

        {/* Bottom Dock Buttons: 対辺測定 + ホーム */}
        <div className="p-1.5 pt-1 flex flex-col items-center gap-2 border-t border-[#4B5563]">
          <button
            type="button"
            onClick={() => {
              onUiClick?.();
              onOpenTieDistance();
            }}
            className={`w-full min-h-[38px] rounded-md px-1 py-1 text-[10px] font-bold flex flex-col items-center justify-center leading-tight whitespace-nowrap shadow-sm ${
              isTieActive
                ? 'bg-[#FACC15] text-slate-950'
                : 'bg-[#E5E7EB] hover:bg-white text-slate-900'
            }`}
          >
            <span>▽ 対辺測定</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onUiClick?.();
              onGoHome();
            }}
            aria-label="ホーム（機能一覧）へ戻る"
            className="w-11 h-11 rounded-full bg-[#4B5563] hover:bg-[#6B7280] active:scale-95 text-white flex items-center justify-center shadow"
          >
            <svg viewBox="0 0 24 24" className="w-5 h-5 fill-current" aria-hidden="true">
              <circle cx="6" cy="6" r="1.8" />
              <circle cx="12" cy="6" r="1.8" />
              <circle cx="18" cy="6" r="1.8" />
              <circle cx="6" cy="12" r="1.8" />
              <circle cx="12" cy="12" r="1.8" />
              <circle cx="18" cy="12" r="1.8" />
              <circle cx="6" cy="18" r="1.8" />
              <circle cx="12" cy="18" r="1.8" />
              <circle cx="18" cy="18" r="1.8" />
            </svg>
          </button>
        </div>
      </aside>

      {/* Smartphone TS Control Bottom Sheet Drawer (< md) */}
      {mobileSheetOpen && (
        <div
          className="md:hidden fixed inset-0 z-40 bg-black/55 flex flex-col justify-end"
          onClick={() => onCloseMobileSheet?.()}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full rounded-t-3xl bg-[#2A2E33] text-white border-t border-slate-600 shadow-2xl pb-safe max-h-[85dvh] flex flex-col"
          >
            {/* Drag Handle */}
            <div className="pt-2.5 pb-1 flex justify-center shrink-0">
              <div className="w-10 h-1 rounded-full bg-slate-500" />
            </div>

            {/* Header */}
            <div className="px-4 pb-2.5 flex items-center justify-between border-b border-slate-700 shrink-0">
              <div className="min-w-0">
                <div className="text-sm font-bold tracking-tight">TSコントロール</div>
                <div className="text-[11px] font-mono text-slate-300 truncate">
                  {selectedPrism.name} · HT {htUnset ? '設定なし' : `${ht.toFixed(2)}m`} ·{' '}
                  {telemetry.trackingMode} · F{telemetry.face}
                </div>
              </div>
              <button
                type="button"
                onClick={() => onCloseMobileSheet?.()}
                aria-label="TSコントロールを閉じる"
                className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center text-slate-300 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Touch Tile Grid */}
            <div className="p-3 overflow-y-auto space-y-3">
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={openConnectModal}
                  className={`min-h-[58px] rounded-xl px-2 py-1.5 flex flex-col items-center justify-center gap-1 font-bold active:scale-[0.98] transition-transform ${
                    connectionMode !== 'simulator' && connectionState === 'connected'
                      ? 'bg-emerald-600 text-white'
                      : 'bg-[#0E9AA7] text-white'
                  }`}
                >
                  <DockIconBluetooth className="w-5 h-5" />
                  <span className="text-xs whitespace-nowrap">TS接続</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onUiClick?.();
                    onSetTrackingMode('AUTOLOCK');
                  }}
                  className={`min-h-[58px] rounded-xl px-2 py-1.5 flex flex-col items-center justify-center gap-1 font-bold active:scale-[0.98] transition-transform ${
                    isAutoLock ? 'bg-[#FACC15] text-slate-950' : 'bg-[#3A3F45] text-slate-200'
                  }`}
                >
                  <DockIconAutoLock className="w-5 h-5" />
                  <span className="text-xs whitespace-nowrap">自動視準</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onUiClick?.();
                    onSetTrackingMode('MANUAL');
                  }}
                  className={`min-h-[58px] rounded-xl px-2 py-1.5 flex flex-col items-center justify-center gap-1 font-bold active:scale-[0.98] transition-transform ${
                    !isAutoLock ? 'bg-[#FACC15] text-slate-950' : 'bg-[#3A3F45] text-slate-200'
                  }`}
                >
                  <DockIconManualAim className="w-5 h-5" />
                  <span className="text-xs whitespace-nowrap">手動視準</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onUiClick?.();
                    const defPrism = prismPresets[0] ?? PRISM_PRESETS[0];
                    onSelectPrism(selectedPrism.kind === 'prism' ? selectedPrism : defPrism);
                  }}
                  className={`min-h-[58px] rounded-xl px-2 py-1.5 flex flex-col items-center justify-center font-bold active:scale-[0.98] transition-transform ${
                    selectedPrism.kind === 'prism'
                      ? 'bg-[#FACC15] text-slate-950 ring-1 ring-[#CA8A04]'
                      : 'bg-[#3A3F45] text-slate-200'
                  }`}
                >
                  <DockIconPrism className="w-5 h-5" />
                  <span className="text-xs mt-0.5 whitespace-nowrap">プリズム</span>
                  <span className="text-[10px] font-mono opacity-85 leading-none">
                    {prismConstLabel}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onUiClick?.();
                    onSelectPrism(nonPrismPreset);
                  }}
                  className={`min-h-[58px] rounded-xl px-2 py-1.5 flex flex-col items-center justify-center gap-1 font-bold active:scale-[0.98] transition-transform ${
                    selectedPrism.kind === 'nonprism'
                      ? 'bg-[#B91C1C] text-white ring-1 ring-red-300/60'
                      : 'bg-[#3A3F45] text-slate-200'
                  }`}
                >
                  <DockIconNonPrism className="w-5 h-5" />
                  <span className="text-xs whitespace-nowrap">ノンプリ</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onUiClick?.();
                    onSelectPrism(sheetPreset);
                  }}
                  className={`min-h-[58px] rounded-xl px-2 py-1.5 flex flex-col items-center justify-center font-bold active:scale-[0.98] transition-transform ${
                    selectedPrism.kind === 'sheet'
                      ? 'bg-[#FACC15] text-slate-950 ring-1 ring-[#CA8A04]'
                      : 'bg-[#3A3F45] text-slate-200'
                  }`}
                >
                  <DockIconSheet className="w-5 h-5" />
                  <span className="text-xs mt-0.5 whitespace-nowrap">シート</span>
                  <span className="text-[10px] font-mono opacity-85 leading-none">
                    {sheetConstLabel}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={openConstantModal}
                  className="min-h-[58px] rounded-xl px-2 py-1.5 bg-[#3A3F45] text-slate-100 flex flex-col items-center justify-center gap-1 font-bold active:scale-[0.98]"
                >
                  <DockIconConstant className="w-5 h-5" />
                  <span className="text-xs whitespace-nowrap">定数・HT</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onUiClick?.();
                    onToggleLaserPointer();
                  }}
                  className={`min-h-[58px] rounded-xl px-2 py-1.5 flex flex-col items-center justify-center font-bold active:scale-[0.98] transition-transform ${
                    telemetry.laserPointer ? 'bg-red-700 text-white' : 'bg-[#3A3F45] text-slate-200'
                  }`}
                >
                  <DockIconLaser className="w-5 h-5" />
                  <span className="text-xs mt-0.5 whitespace-nowrap">レーザー</span>
                  <span className="text-[10px] opacity-85 leading-none">
                    {telemetry.laserPointer ? '照射ON' : 'OFF'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onUiClick?.();
                    onToggleTracklight();
                  }}
                  className={`min-h-[58px] rounded-xl px-2 py-1.5 flex flex-col items-center justify-center font-bold active:scale-[0.98] transition-transform ${
                    telemetry.tracklight ? 'bg-amber-600 text-white' : 'bg-[#3A3F45] text-slate-200'
                  }`}
                >
                  <DockIconTracklight className="w-5 h-5" />
                  <span className="text-xs mt-0.5 whitespace-nowrap">ガイドライト</span>
                  <span className="text-[10px] opacity-85 leading-none">
                    {telemetry.tracklight ? '点灯ON' : 'OFF'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onUiClick?.();
                    onSearchPrism();
                  }}
                  className={`min-h-[58px] rounded-xl px-2 py-1.5 flex flex-col items-center justify-center gap-1 font-bold active:scale-[0.98] transition-transform ${
                    telemetry.isSearching ? 'bg-[#0E9AA7] text-white' : 'bg-[#3A3F45] text-slate-200'
                  }`}
                >
                  <DockIconSearch className="w-5 h-5" />
                  <span className="text-xs whitespace-nowrap">
                    {telemetry.isSearching ? '探索中' : 'サーチ'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onUiClick?.();
                    onChangeFace();
                  }}
                  className="min-h-[58px] rounded-xl px-2 py-1.5 bg-[#3A3F45] text-slate-200 flex flex-col items-center justify-center gap-1 font-bold active:scale-[0.98]"
                >
                  <DockIconFaceFlip className="w-5 h-5" />
                  <span className="text-xs whitespace-nowrap">反転 F{telemetry.face}</span>
                </button>

                <button
                  type="button"
                  onClick={openSlewModal}
                  className="min-h-[58px] rounded-xl px-2 py-1.5 bg-[#3A3F45] text-slate-200 flex flex-col items-center justify-center gap-1 font-bold active:scale-[0.98]"
                >
                  <DockIconSlew className="w-5 h-5" />
                  <span className="text-xs whitespace-nowrap">サーボ旋回</span>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1 border-t border-slate-700">
                <button
                  type="button"
                  onClick={() => {
                    onUiClick?.();
                    onOpenTieDistance();
                    onCloseMobileSheet?.();
                  }}
                  className={`min-h-[48px] rounded-xl px-3 text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap ${
                    isTieActive
                      ? 'bg-[#FACC15] text-slate-950'
                      : 'bg-[#E5E7EB] text-slate-900'
                  }`}
                >
                  <span>▽ 対辺測定 (MLM)</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onUiClick?.();
                    onGoHome();
                    onCloseMobileSheet?.();
                  }}
                  className="min-h-[48px] rounded-xl px-3 bg-[#4B5563] text-white text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <LayoutGrid className="w-4 h-4" />
                  <span>機能一覧へ</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal 1: TS接続 */}
      {activeModal === 'connect' && (
        <div
          className="fixed inset-0 z-50 bg-black/55 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setActiveModal(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-xl bg-white text-slate-900 shadow-2xl overflow-hidden border border-slate-200 pb-safe max-h-[90dvh] flex flex-col"
          >
            <div className="bg-slate-50 border-b border-slate-200 text-slate-900 px-4 py-3 flex items-center justify-between shrink-0">
              <span className="text-sm font-bold">TS接続 (Trimble S5)</span>
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                className="min-w-[40px] min-h-[40px] -mr-2 flex items-center justify-center text-slate-500 hover:text-slate-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-2.5 text-xs overflow-y-auto">
              {!TrimbleS5Driver.isAndroidNative() && (
                <button
                  type="button"
                  onClick={() => {
                    onConnectSimulator();
                    setActiveModal(null);
                  }}
                  className={`w-full min-h-[54px] px-3 rounded-xl border text-left flex items-center gap-3 ${
                    connectionMode === 'simulator'
                      ? 'bg-amber-50 border-amber-500 text-amber-900 font-bold'
                      : 'bg-slate-50 border-slate-300'
                  }`}
                >
                  <Cpu className="w-5 h-5 text-amber-700 shrink-0" />
                  <div>
                    <div className="font-bold">DEMO・練習専用シミュレータ</div>
                    <div className="text-[11px] text-slate-500">実機には接続せず仮想S5で練習</div>
                  </div>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  onConnectWebBle();
                  setActiveModal(null);
                }}
                className={`w-full min-h-[54px] px-3 rounded-xl border text-left flex items-center gap-3 ${
                  (connectionMode === 'web_ble' ||
                    connectionMode === 'android_bt' ||
                    connectionMode === 'android_ftconnect') &&
                  connectionState === 'connected'
                    ? 'bg-emerald-50 border-emerald-600 text-emerald-900 font-bold'
                    : 'bg-slate-50 border-slate-300'
                }`}
              >
                <DockIconBluetooth className="w-6 h-6 shrink-0" />
                <div>
                  <div className="font-bold">
                    {connectionMode === 'android_ftconnect'
                      ? 'Bluetooth 接続 (FTConnect経由)'
                      : TrimbleS5Driver.isAndroidNative()
                      ? 'Bluetooth 接続 (SPP / BLE / FTConnect)'
                      : 'Bluetooth / BLE ブリッジ'}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {TrimbleS5Driver.isAndroidNative()
                      ? TrimbleS5Driver.isFtConnectAvailable()
                        ? 'FTConnectサービス経由または直接接続を選択'
                        : 'ペアリング済 / スキャンから選択'
                      : TrimbleS5Driver.isWebBluetoothSupported()
                      ? '無線シリアルアダプタ接続'
                      : 'Bluetooth非対応ブラウザ'}
                  </div>
                </div>
              </button>

              {connectionError && (
                <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-[11px]">
                  {connectionError}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal 2: 定数・プリズム高 */}
      {activeModal === 'constant' && (
        <div
          className="fixed inset-0 z-50 bg-black/55 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setActiveModal(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-xl bg-white text-slate-900 shadow-2xl overflow-hidden border border-slate-200 pb-safe max-h-[90dvh] flex flex-col"
          >
            <div className="bg-slate-50 border-b border-slate-200 text-slate-900 px-4 py-3 flex items-center justify-between shrink-0">
              <span className="text-sm font-bold">ターゲット定数・目標高設定</span>
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                className="min-w-[40px] min-h-[40px] -mr-2 flex items-center justify-center text-slate-500 hover:text-slate-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3 text-xs overflow-y-auto">
              <div>
                <div className="font-bold text-slate-600 mb-1.5">プリズム種別プリセット</div>
                <div className="grid grid-cols-2 gap-1.5">
                  {effectivePrismPresets.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        onSelectPrism(p);
                        setConstInput(p.constantMm.toString());
                        setHtInput(p.defaultHt.toFixed(3));
                      }}
                      className={`min-h-[44px] px-2.5 rounded-lg border text-left text-[11px] font-bold flex items-center gap-1.5 ${
                        selectedPrism.id === p.id
                          ? 'bg-[#FACC15] text-slate-950 border-[#CA8A04]'
                          : 'bg-slate-50 border-slate-300 text-slate-800 hover:bg-amber-50'
                      }`}
                    >
                      {p.kind === 'nonprism' ? (
                        <DockIconNonPrism className="w-5 h-5 shrink-0" />
                      ) : p.kind === 'sheet' ? (
                        <DockIconSheet className="w-5 h-5 shrink-0" />
                      ) : (
                        <DockIconPrism className="w-5 h-5 shrink-0" />
                      )}
                      <span className="truncate">{p.name}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-bold text-slate-600 mb-1">プリズム定数 (mm)</label>
                  <input
                    type="number"
                    step="0.5"
                    value={constInput}
                    onChange={(e) => setConstInput(e.target.value)}
                    className="w-full h-11 px-2.5 rounded-lg border border-slate-300 font-mono font-bold text-sm"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="font-bold text-slate-600">目標高 HT (m)</label>
                    <button
                      type="button"
                      onClick={() => setHtInput((prev) => (prev === '__UNSET__' ? (selectedPrism.defaultHt || 1.5).toFixed(3) : '__UNSET__'))}
                      className={`px-1.5 py-0.5 rounded border text-[10px] font-extrabold ${
                        htInput === '__UNSET__'
                          ? 'bg-slate-800 border-slate-900 text-white'
                          : 'bg-slate-100 border-slate-300 text-slate-700'
                      }`}
                    >
                      設定なし
                    </button>
                  </div>
                  <input
                    type="number"
                    step="0.01"
                    value={htInput === '__UNSET__' ? '' : htInput}
                    placeholder={htInput === '__UNSET__' ? '設定なし' : '1.500'}
                    disabled={htInput === '__UNSET__'}
                    onChange={(e) => setHtInput(e.target.value)}
                    className={`w-full h-11 px-2.5 rounded-lg border border-slate-300 font-mono font-bold text-sm ${
                      htInput === '__UNSET__' ? 'bg-slate-100 text-slate-400' : 'bg-white'
                    }`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setActiveModal(null)}
                  className="min-h-[46px] rounded-lg border border-slate-300 font-bold"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const isUnset = htInput === '__UNSET__';
                    onUpdateCustomPrismConst(
                      parseFloat(constInput) || 0,
                      isUnset ? 0 : Math.max(0, parseFloat(htInput) || 0),
                      undefined,
                      isUnset
                    );
                    setActiveModal(null);
                  }}
                  className="min-h-[46px] rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold"
                >
                  確定
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal 3: サーボ旋回ジョグ */}
      {activeModal === 'slew' && (
        <div
          className="fixed inset-0 z-50 bg-black/55 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setActiveModal(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-xl bg-white text-slate-900 shadow-2xl overflow-hidden border border-slate-200 pb-safe max-h-[90dvh] flex flex-col"
          >
            <div className="bg-slate-50 border-b border-slate-200 text-slate-900 px-4 py-3 flex items-center justify-between shrink-0">
              <span className="text-sm font-bold">サーボ旋回 (MagDrive)</span>
              <button
                type="button"
                onClick={() => setActiveModal(null)}
                className="min-w-[40px] min-h-[40px] -mr-2 flex items-center justify-center text-slate-500 hover:text-slate-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3 text-xs overflow-y-auto">
              <div className="p-2.5 rounded-lg bg-slate-100 font-mono flex items-center justify-between gap-2">
                <span>HA: {formatDMS(telemetry.haRad)}</span>
                <span>VA: {formatDMS(telemetry.vaRad)}</span>
                <span className="px-1.5 py-0.5 rounded bg-white border border-slate-300 text-[10px] font-bold">
                  F{telemetry.face}
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => selectSlewMode('fine')}
                    className={`min-h-[30px] px-2.5 rounded-lg border text-[11px] font-bold ${
                      slewMode === 'fine'
                        ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                        : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    微動
                  </button>
                  <button
                    type="button"
                    onClick={() => selectSlewMode('standard')}
                    className={`min-h-[30px] px-2.5 rounded-lg border text-[11px] font-bold ${
                      slewMode === 'standard'
                        ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                        : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    標準
                  </button>
                  <label
                    className={`min-h-[30px] px-2 rounded-lg border text-[11px] font-bold flex items-center gap-1 cursor-pointer select-none ${
                      highSpeedEnabled
                        ? 'bg-amber-100 border-[#CA8A04] text-amber-950'
                        : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={highSpeedEnabled}
                      onChange={(e) => toggleHighSpeed(e.target.checked)}
                      className="w-3.5 h-3.5 accent-[#CA8A04]"
                    />
                    <span>高速</span>
                  </label>
                </div>
                <div className="flex items-center gap-1">
                  <div
                    role="group"
                    aria-label="旋回の向き"
                    className="inline-flex min-h-[30px] rounded-lg border border-slate-300 bg-white overflow-hidden text-[10.5px] font-bold"
                  >
                    <button
                      type="button"
                      onClick={() => selectSlewPerspective('ts')}
                      className={`px-2 ${
                        slewPerspective === 'ts'
                          ? 'bg-[#FACC15] text-slate-950'
                          : 'bg-white text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      TS側
                    </button>
                    <button
                      type="button"
                      onClick={() => selectSlewPerspective('mirror')}
                      className={`px-2 border-l border-slate-300 ${
                        slewPerspective === 'mirror'
                          ? 'bg-[#FACC15] text-slate-950'
                          : 'bg-white text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      ミラー側
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={toggleInvertVa}
                    className={`min-h-[30px] px-2 rounded-lg border text-[10.5px] font-bold flex items-center gap-1 ${
                      invertVa
                        ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                        : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <ArrowUpDown className="w-3 h-3" />
                    <span>上下反転 {invertVa ? 'ON' : 'OFF'}</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => onJogServo(slewPerspective === 'mirror' ? 45 : -45, 0)}
                  className="min-h-[44px] rounded-lg border border-slate-300 font-mono font-bold hover:bg-slate-100"
                >
                  ◀ 45°
                </button>
                <button
                  type="button"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    try {
                      e.currentTarget.setPointerCapture?.(e.pointerId);
                    } catch {
                      // ignore on WebViews that reject pointer capture
                    }
                    const sign = invertVa ? 1 : -1;
                    beginButtonJog(0, sign * jogSpeed.va, 0, sign * 10, jogSpeed.level, e.pointerId);
                  }}
                  onPointerUp={(e) => stopButtonJog(e.pointerId)}
                  onPointerCancel={(e) => stopButtonJog(e.pointerId)}
                  onContextMenu={(e) => e.preventDefault()}
                  className="min-h-[48px] rounded-lg bg-slate-800 active:bg-[#CA8A04] text-white font-bold flex items-center justify-center gap-1 select-none touch-none"
                >
                  <ArrowUp className="w-4 h-4" /> 上
                </button>
                <button
                  type="button"
                  onClick={() => onJogServo(slewPerspective === 'mirror' ? -45 : 45, 0)}
                  className="min-h-[44px] rounded-lg border border-slate-300 font-mono font-bold hover:bg-slate-100"
                >
                  45° ▶
                </button>
                <button
                  type="button"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    try {
                      e.currentTarget.setPointerCapture?.(e.pointerId);
                    } catch {
                      // ignore on WebViews that reject pointer capture
                    }
                    beginButtonJog(-jogSpeed.ha, 0, -15, 0, jogSpeed.level, e.pointerId);
                  }}
                  onPointerUp={(e) => stopButtonJog(e.pointerId)}
                  onPointerCancel={(e) => stopButtonJog(e.pointerId)}
                  onContextMenu={(e) => e.preventDefault()}
                  className="min-h-[48px] rounded-lg bg-slate-800 active:bg-[#CA8A04] text-white font-bold flex items-center justify-center gap-1 select-none touch-none"
                >
                  <ArrowLeft className="w-4 h-4" /> 左
                </button>
                <div className="grid grid-cols-1 gap-1">
                  {onStopServo && (
                    <button
                      type="button"
                      onClick={() => {
                        activeJogHoldRef.current = false;
                        if (jogReleaseTimerRef.current !== null) {
                          window.clearTimeout(jogReleaseTimerRef.current);
                          jogReleaseTimerRef.current = null;
                        }
                        onStopServo();
                      }}
                      className="min-h-[26px] rounded-md bg-red-600 text-white font-bold text-[10.5px]"
                    >
                      停止 (0x5B)
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const f1Ha =
                        telemetry.face === 1
                          ? telemetry.haRad
                          : normalizeRad(telemetry.haRad - Math.PI);
                      onTurnToAngles(f1Ha, degToRad(90));
                    }}
                    className={`${
                      onStopServo ? 'min-h-[22px] text-[10.5px] rounded-md' : 'min-h-[48px] rounded-lg'
                    } border border-slate-300 font-bold hover:bg-slate-100`}
                  >
                    水平90°
                  </button>
                </div>
                <button
                  type="button"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    try {
                      e.currentTarget.setPointerCapture?.(e.pointerId);
                    } catch {
                      // ignore on WebViews that reject pointer capture
                    }
                    beginButtonJog(jogSpeed.ha, 0, 15, 0, jogSpeed.level, e.pointerId);
                  }}
                  onPointerUp={(e) => stopButtonJog(e.pointerId)}
                  onPointerCancel={(e) => stopButtonJog(e.pointerId)}
                  onContextMenu={(e) => e.preventDefault()}
                  className="min-h-[48px] rounded-lg bg-slate-800 active:bg-[#CA8A04] text-white font-bold flex items-center justify-center gap-1 select-none touch-none"
                >
                  右 <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onJogServo(slewPerspective === 'mirror' ? 1 / 60 : -1 / 60, 0)}
                  className="min-h-[44px] rounded-lg border border-slate-300 font-bold"
                >
                  ◀ 1′
                </button>
                <button
                  type="button"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    try {
                      e.currentTarget.setPointerCapture?.(e.pointerId);
                    } catch {
                      // ignore on WebViews that reject pointer capture
                    }
                    const sign = invertVa ? -1 : 1;
                    beginButtonJog(0, sign * jogSpeed.va, 0, sign * 10, jogSpeed.level, e.pointerId);
                  }}
                  onPointerUp={(e) => stopButtonJog(e.pointerId)}
                  onPointerCancel={(e) => stopButtonJog(e.pointerId)}
                  onContextMenu={(e) => e.preventDefault()}
                  className="min-h-[48px] rounded-lg bg-slate-800 active:bg-[#CA8A04] text-white font-bold flex items-center justify-center gap-1 select-none touch-none"
                >
                  <ArrowDown className="w-4 h-4" /> 下
                </button>
                <button
                  type="button"
                  onClick={() => onJogServo(slewPerspective === 'mirror' ? -1 / 60 : 1 / 60, 0)}
                  className="min-h-[44px] rounded-lg border border-slate-300 font-bold"
                >
                  1′ ▶
                </button>
              </div>

              <form onSubmit={handleTurnSubmit} className="pt-2 border-t border-slate-200 space-y-2">
                <div className="font-bold text-slate-700">指定水平角へ旋回</div>
                <div className="grid grid-cols-4 gap-1.5">
                  <input
                    type="number"
                    value={turnDeg}
                    onChange={(e) => setTurnDeg(e.target.value)}
                    placeholder="度"
                    className="h-11 px-2 rounded-lg border border-slate-300 font-mono text-center"
                  />
                  <input
                    type="number"
                    value={turnMin}
                    onChange={(e) => setTurnMin(e.target.value)}
                    placeholder="分"
                    className="h-11 px-2 rounded-lg border border-slate-300 font-mono text-center"
                  />
                  <input
                    type="number"
                    value={turnSec}
                    onChange={(e) => setTurnSec(e.target.value)}
                    placeholder="秒"
                    className="h-11 px-2 rounded-lg border border-slate-300 font-mono text-center"
                  />
                  <button
                    type="submit"
                    className="h-11 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold flex items-center justify-center gap-1"
                  >
                    <Compass className="w-3.5 h-3.5" />
                    <span>旋回</span>
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
