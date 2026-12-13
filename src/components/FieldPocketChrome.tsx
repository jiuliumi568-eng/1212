import React, {useEffect, useRef, useState} from 'react';
import {
  ArrowDownLeft,
  ArrowDownRight,
  ArrowLeft,
  ArrowUpDown,
  ArrowUpLeft,
  ArrowUpRight,
  BatteryCharging,
  CheckCircle2,
  Compass,
  Cpu,
  Home,
  Minus,
  MoreVertical,
  Plus,
  RefreshCw,
  RotateCcw,
  SquarePen,
  Target,
  X,
  Zap,
} from 'lucide-react';
import {
  ConnectionMode,
  ConnectionState,
  DEFAULT_SERVO_SLEW_SPEEDS,
  EdmMode,
  normalizeServoSlewSpeeds,
  PrismPreset,
  S5Telemetry,
  ServoSlewSpeeds,
  StationSetup,
  TrackingMode,
} from '../types/survey';
import {
  FT_JOYSTICK_PRESETS,
  FtJoystickConfig,
  FtJoystickPresetId,
  TrimbleS5Driver,
} from '../services/trimbleS5Driver';
import {
  calcPPM,
  degToRad,
  formatDMS,
  normalizeRad,
  PRISM_PRESETS,
} from '../utils/surveyMath';
import {isTiltExceeded} from './ElectronicLevelModal';
import {
  DockIconBluetooth,
  DockIconLaser,
  DockIconNonPrism,
  DockIconPrism,
  DockIconSheet,
  DockIconTracklight,
  HwIconAutoLock,
  HwIconEdmMode,
  HwIconInstrument,
  HwIconObsSettings,
  HwIconRemoteDial,
} from './SokurimoIcons';

export function formatTargetShortLabel(prism: PrismPreset): {
  kindLabel: string;
  constLabel: string;
} {
  const constLabel = `${prism.constantMm > 0 ? '+' : ''}${prism.constantMm}mm`;
  let kindLabel = 'プリズム';
  if (prism.kind === 'nonprism') kindLabel = 'ノンプリ';
  else if (prism.kind === 'sheet') kindLabel = 'シート';
  else if (prism.id === 'trimble_360') kindLabel = '360°';
  else if (prism.id === 'mt1000') kindLabel = 'MT1000';
  else if (prism.id === 'mini_30') kindLabel = '小型';
  else if (prism.id === 'zero_prism') kindLabel = '標準';
  return {kindLabel, constLabel};
}

interface TargetBadgeButtonProps {
  selectedPrism: PrismPreset;
  onClick?: () => void;
  variant?: 'light' | 'dark';
  showFullName?: boolean;
  compact?: boolean;
}

export const TargetBadgeButton: React.FC<TargetBadgeButtonProps> = ({
  selectedPrism,
  onClick,
  variant = 'light',
  showFullName = false,
  compact = false,
}) => {
  const {kindLabel, constLabel} = formatTargetShortLabel(selectedPrism);
  const IconComp =
    selectedPrism.kind === 'nonprism'
      ? DockIconNonPrism
      : selectedPrism.kind === 'sheet'
      ? DockIconSheet
      : DockIconPrism;

  const toneClass =
    variant === 'dark'
      ? selectedPrism.kind === 'nonprism'
        ? 'bg-red-950/90 hover:bg-red-900 border-red-500/70 text-red-100'
        : selectedPrism.kind === 'sheet'
        ? 'bg-amber-950/90 hover:bg-amber-900 border-amber-500/70 text-amber-100'
        : 'bg-slate-800 hover:bg-slate-700 border-slate-600 text-amber-200'
      : selectedPrism.kind === 'nonprism'
      ? 'bg-red-50 hover:bg-red-100 border-red-400 text-red-900'
      : selectedPrism.kind === 'sheet'
      ? 'bg-amber-100 hover:bg-amber-200 border-amber-500 text-slate-950'
      : 'bg-amber-50 hover:bg-amber-100 border-amber-400 text-slate-950';

  return (
    <button
      type="button"
      onClick={onClick}
      title={`${selectedPrism.name} (タップしてターゲット種別・プリズム定数を変更)`}
      className={`min-h-[32px] ${
        compact ? 'px-1.5 py-0.5 text-[10.5px]' : 'px-2 py-0.5 text-[11px]'
      } rounded-lg border font-extrabold flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors ${toneClass}`}
    >
      <IconComp className="w-3.5 h-3.5 shrink-0" />
      {showFullName ? (
        <span>{selectedPrism.name}</span>
      ) : compact ? (
        <>
          <span className="hidden sm:inline">{kindLabel}</span>
          {selectedPrism.kind === 'nonprism' ? (
            <span className="font-mono font-extrabold tabular-nums">
              <span className="sm:hidden">DR</span>
              <span className="hidden sm:inline">{constLabel}</span>
            </span>
          ) : (
            <span className="font-mono font-extrabold tabular-nums">{constLabel}</span>
          )}
        </>
      ) : (
        <>
          <span>{kindLabel}</span>
          <span className="font-mono font-extrabold tabular-nums">{constLabel}</span>
        </>
      )}
    </button>
  );
};

interface TargetPrismModalProps {
  selectedPrism: PrismPreset;
  ht: number;
  htUnset?: boolean;
  prismPresets?: PrismPreset[];
  onSelectPrism: (preset: PrismPreset) => void;
  onApplyCustom: (
    constantMm: number,
    newHt: number,
    kind?: PrismPreset['kind'],
    htUnset?: boolean
  ) => void;
  onClose: () => void;
}

export const TargetPrismModal: React.FC<TargetPrismModalProps> = ({
  selectedPrism,
  ht,
  htUnset = false,
  prismPresets,
  onSelectPrism,
  onApplyCustom,
  onClose,
}) => {
  const effectivePresets = prismPresets && prismPresets.length > 0 ? prismPresets : PRISM_PRESETS;
  const quickConstants = Array.from(
    new Set([-30, -17.5, 0, 2, 10, 34.4, ...effectivePresets.map((p) => p.constantMm)])
  ).sort((a, b) => a - b);
  const [kind, setKind] = useState<PrismPreset['kind']>(selectedPrism.kind);
  const [constInput, setConstInput] = useState<string>(String(selectedPrism.constantMm));
  const [htInput, setHtInput] = useState<string>(ht.toFixed(3));
  const [localHtUnset, setLocalHtUnset] = useState<boolean>(htUnset);

  const parsedConst = Number.isFinite(parseFloat(constInput))
    ? parseFloat(constInput)
    : 0;
  const parsedHt = localHtUnset ? 0 : Math.max(0, parseFloat(htInput) || 0);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-sm md:max-w-xl rounded-t-2xl sm:rounded-xl bg-white text-slate-900 border border-slate-200 shadow-2xl overflow-hidden pb-safe max-h-[90dvh] flex flex-col"
      >
        <div className="bg-[#FEF9C3] text-slate-950 border-b-2 border-[#CA8A04] px-4 py-3 flex items-center justify-between shrink-0">
          <div>
            <div className="text-sm font-extrabold text-slate-950 tracking-tight">
              ターゲット種別・プリズム定数
            </div>
            <div className="text-xs font-semibold text-slate-800">
              現在: {selectedPrism.name} / {htUnset ? 'HT 設定なし' : `HT ${ht.toFixed(3)}m`}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center text-slate-800 hover:bg-amber-200 hover:text-slate-950 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3 text-xs overflow-y-auto">
          {/* Preset Picker */}
          <div>
            <div className="text-slate-900 font-extrabold mb-1.5">ターゲットプリセット</div>
            <div className="grid grid-cols-2 gap-1.5">
              {effectivePresets.map((p) => {
                const isActive =
                  selectedPrism.id === p.id && parsedConst === p.constantMm && kind === p.kind;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      onSelectPrism(p);
                      setKind(p.kind);
                      setConstInput(String(p.constantMm));
                      setHtInput(p.defaultHt.toFixed(3));
                      setLocalHtUnset(false);
                    }}
                    className={`min-h-[44px] px-2.5 py-1.5 rounded-lg text-left font-bold border-2 flex items-center gap-1.5 ${
                      isActive
                        ? p.kind === 'nonprism'
                          ? 'bg-red-600 border-red-700 text-white'
                          : 'bg-[#FDE047] border-[#B45309] text-slate-950'
                        : 'bg-white hover:bg-amber-50 border-slate-300 text-slate-900'
                    }`}
                  >
                    {p.kind === 'nonprism' ? (
                      <DockIconNonPrism className="w-7 h-7 shrink-0" />
                    ) : p.kind === 'sheet' ? (
                      <DockIconSheet className="w-7 h-7 shrink-0" />
                    ) : (
                      <DockIconPrism className="w-7 h-7 shrink-0" />
                    )}
                    <div className="min-w-0 leading-tight">
                      <div className="truncate text-xs font-extrabold">{p.name}</div>
                      <div
                        className={`text-[10.5px] font-mono font-bold ${
                          isActive
                            ? p.kind === 'nonprism'
                              ? 'text-white'
                              : 'text-slate-900'
                            : 'text-slate-700'
                        }`}
                      >
                        HT {p.defaultHt.toFixed(1)}m
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Target Kind Override */}
          <div>
            <div className="text-slate-600 font-bold mb-1">ターゲット種別</div>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  {id: 'prism', label: 'プリズム'},
                  {id: 'nonprism', label: 'ノンプリ(DR)'},
                  {id: 'sheet', label: '反射シート'},
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setKind(item.id);
                    if (item.id === 'nonprism') {
                      setConstInput('0');
                      setHtInput('0.000');
                      setLocalHtUnset(true);
                    }
                  }}
                  className={`min-h-[36px] rounded-lg font-bold border ${
                    kind === item.id
                      ? item.id === 'nonprism'
                        ? 'bg-red-600 border-red-600 text-white'
                        : 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                      : 'bg-slate-50 border-slate-300 text-slate-700'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          {/* Prism Constant + HT */}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-slate-600 font-bold mb-1">プリズム定数 (mm)</label>
              <input
                type="number"
                step="0.5"
                value={constInput}
                onChange={(e) => setConstInput(e.target.value)}
                className="w-full h-10 px-2.5 rounded-lg bg-slate-50 border border-slate-300 font-mono text-sm font-bold text-slate-900 text-right"
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-slate-600 font-bold">目標高 HT (m)</label>
                <button
                  type="button"
                  onClick={() => setLocalHtUnset((u) => !u)}
                  className={`px-2 py-0.5 rounded-md border text-[10px] font-extrabold transition-colors ${
                    localHtUnset
                      ? 'bg-slate-800 border-slate-900 text-white'
                      : 'bg-slate-100 border-slate-300 text-slate-700 hover:bg-amber-50'
                  }`}
                >
                  設定なし
                </button>
              </div>
              {localHtUnset ? (
                <button
                  type="button"
                  onClick={() => setLocalHtUnset(false)}
                  className="w-full h-10 px-2.5 rounded-lg bg-slate-100 border border-slate-300 text-xs font-extrabold text-slate-700 text-center"
                >
                  設定なし (0.000m扱い · タップで入力)
                </button>
              ) : (
                <input
                  type="number"
                  step="0.01"
                  value={htInput}
                  onChange={(e) => setHtInput(e.target.value)}
                  className="w-full h-10 px-2.5 rounded-lg bg-slate-50 border border-slate-300 font-mono text-sm font-bold text-slate-900 text-right"
                />
              )}
            </div>
          </div>

          {/* Quick Constant Chips */}
          <div>
            <div className="text-[10px] text-slate-500 font-bold mb-1">
              よく使うプリズム定数 (mm)
            </div>
            <div className="flex flex-wrap gap-1">
              {quickConstants.map((val) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setConstInput(String(val))}
                  className={`min-h-[30px] px-2 rounded-lg border font-mono text-[10.5px] font-bold ${
                    parsedConst === val
                      ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                      : 'bg-slate-50 border-slate-300 text-slate-700 hover:bg-amber-50'
                  }`}
                >
                  {val > 0 ? `+${val}` : val}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 font-bold"
            >
              キャンセル
            </button>
            <button
              type="button"
              onClick={() => {
                onApplyCustom(parsedConst, parsedHt, kind, localHtUnset);
                onClose();
              }}
              className="min-h-[42px] rounded-xl bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold"
            >
              適用して閉じる
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

interface FieldPocketTopBarProps {
  title: string;
  leftIcon?: 'home' | 'back';
  onLeftClick: () => void;
  station?: StationSetup;
  onStationClick?: () => void;
  rightBadge?: React.ReactNode;
  onMenuClick?: () => void;
  subHeader?: {
    label: string;
    value: string;
    onEdit?: () => void;
    extraRight?: React.ReactNode;
  };
}

export const FieldPocketTopBar: React.FC<FieldPocketTopBarProps> = ({
  title,
  leftIcon = 'back',
  onLeftClick,
  station,
  onStationClick,
  rightBadge,
  onMenuClick,
  subHeader,
}) => {
  return (
    <header className="bg-white text-slate-950 border-b-[3px] border-[#EAB308] shrink-0 select-none">
      <div className="min-h-[48px] px-1.5 sm:px-2.5 py-1 flex items-center justify-between gap-1.5">
        <div className="flex items-center gap-1 min-w-0 flex-1">
          <button
            type="button"
            onClick={onLeftClick}
            aria-label={leftIcon === 'home' ? 'ホームへ戻る' : '戻る'}
            title={`${title} · ホームへ戻る`}
            className="min-w-[34px] min-h-[36px] rounded-lg flex items-center justify-center text-slate-800 hover:bg-amber-100 hover:text-slate-950 active:bg-amber-200 shrink-0 transition-colors"
          >
            {leftIcon === 'home' ? <Home className="w-[18px] h-[18px]" /> : <ArrowLeft className="w-[18px] h-[18px]" />}
          </button>

          {station ? (
            <button
              type="button"
              onClick={onStationClick}
              title="タップして器械設置（器械点・後視点）を開く"
              className="flex flex-col justify-center min-w-0 flex-1 text-left hover:opacity-85 active:opacity-75 leading-tight py-0.5"
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="px-1 py-0.5 rounded bg-amber-100 border border-amber-300 text-[9.5px] sm:text-[10px] font-extrabold text-slate-900 shrink-0 leading-none">
                  器械点
                </span>
                <span className="text-[15px] sm:text-[17px] font-mono font-black tracking-tight text-slate-950 truncate leading-tight">
                  {station.stationName || '未設定'}
                </span>
                {!station.isOriented && (
                  <span className="px-1 py-0.5 rounded text-[9px] sm:text-[9.5px] font-extrabold shrink-0 leading-none bg-amber-100 text-amber-900 border border-amber-300">
                    未設置
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5 min-w-0 mt-0.5">
                <span className="px-1 py-0.5 rounded bg-slate-100 border border-slate-300 text-[9.5px] sm:text-[10px] font-extrabold text-slate-700 shrink-0 leading-none">
                  後視点
                </span>
                <span className="text-[15px] sm:text-[17px] font-mono font-black tracking-tight text-slate-900 truncate leading-tight">
                  {station.method === 'resection'
                    ? station.backsightName || '後方交会'
                    : station.backsightName || '未設定'}
                </span>
              </div>
            </button>
          ) : (
            <h1 className="text-sm sm:text-base font-extrabold tracking-tight text-slate-950 text-center truncate flex-1 min-w-0">
              {title}
            </h1>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {rightBadge}
          {onMenuClick && (
            <button
              type="button"
              onClick={onMenuClick}
              aria-label="条件・メニュー"
              className="min-w-[34px] min-h-[34px] rounded-lg flex items-center justify-center text-slate-800 hover:bg-amber-100 hover:text-slate-950 transition-colors"
            >
              <MoreVertical className="w-5 h-5" />
            </button>
          )}
        </div>
      </div>

      {subHeader && (
        <div className="px-3 py-1 bg-[#FEF9C3] border-t border-amber-300 flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5 min-w-0 font-bold">
            <span className="text-slate-800 shrink-0">{subHeader.label}</span>
            <span className="font-mono font-extrabold text-slate-950 truncate">{subHeader.value}</span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {subHeader.extraRight}
            {subHeader.onEdit && (
              <button
                type="button"
                onClick={subHeader.onEdit}
                aria-label={`${subHeader.label}を編集`}
                className="min-w-[32px] min-h-[30px] rounded border border-amber-500 bg-white hover:bg-amber-100 flex items-center justify-center text-slate-900"
              >
                <SquarePen className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      )}
    </header>
  );
};

interface FieldPocketHardwareBarProps {
  telemetry: S5Telemetry;
  connectionMode: ConnectionMode;
  connectionState: ConnectionState;
  connectionError: string | null;
  selectedPrism: PrismPreset;
  ht: number;
  htUnset?: boolean;
  prismPresets?: PrismPreset[];
  htPresets?: number[];
  onConnectSimulator: () => void;
  onConnectWebBle: () => void;
  onSetEdmMode: (mode: EdmMode) => void;
  onSetTrackingMode: (mode: TrackingMode) => void;
  onSelectPrism: (preset: PrismPreset) => void;
  onUpdateCustomPrismConst: (constantMm: number, newHt: number, nextKind?: PrismPreset['kind'], htUnset?: boolean) => void;
  onToggleLaserPointer: () => void;
  onToggleTracklight: () => void;
  onSearchPrism: () => void;
  onCancelSearch?: () => void;
  onChangeFace: () => void;
  onJogServo: (dHaDeg: number, dVaDeg: number) => void;
  onStartJog?: (haDegPerSec: number, vaDegPerSec: number, speedLevelOverride?: 1 | 2 | 3) => void;
  onStopServo?: () => void;
  onTurnToAngles: (haRad: number, vaRad: number) => Promise<void> | void;
  onObserveInRemote?: () => Promise<string | null> | void;
  onCancelMeasure?: () => void;
  remoteObserveLabel?: string;
  remotePointName?: string;
  remotePointNameDuplicate?: boolean;
  onChangeRemotePointName?: (name: string) => void;
  onStepRemotePointName?: (delta: -1 | 1) => void;
  servoSpeeds?: ServoSlewSpeeds;
  onUpdateServoSpeeds?: (next: ServoSlewSpeeds) => void;
  backsightZeroOffsetRad?: number;
  stationOriented?: boolean;
  tiltToleranceSec?: number;
  tempC?: number;
  pressureHpa?: number;
  onSetAtmosphere?: (tempC: number, pressureHpa: number) => void;
  ftJoystickConfig?: FtJoystickConfig;
  onAutoCalibrateJoystick?: () => Promise<{ok: boolean; message: string}> | void;
  onSelectFtJoystickPreset?: (presetId: Exclude<FtJoystickPresetId, 'custom'>) => void;
  onUiClick?: () => void;
}

function normalizeDeg(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

function wrapSignedDeg(deg: number): number {
  return ((((deg + 180) % 360) + 360) % 360) - 180;
}

function extractCompassHeading(
  e: DeviceOrientationEvent
): {heading: number; absolute: boolean} | null {
  const wk = (e as DeviceOrientationEvent & {webkitCompassHeading?: number})
    .webkitCompassHeading;
  if (typeof wk === 'number' && Number.isFinite(wk)) {
    return {heading: normalizeDeg(wk), absolute: true};
  }
  if (e.alpha === null || !Number.isFinite(e.alpha)) return null;
  const alpha = degToRad(e.alpha);
  const beta = degToRad(e.beta ?? 0);
  const gamma = degToRad(e.gamma ?? 0);

  // Rotate device +X and +Y in Earth frame via Rz(alpha)*Rx(beta)*Ry(gamma)
  const eastX = Math.cos(alpha) * Math.cos(gamma) - Math.sin(alpha) * Math.sin(beta) * Math.sin(gamma);
  const northX = Math.sin(alpha) * Math.cos(gamma) + Math.cos(alpha) * Math.sin(beta) * Math.sin(gamma);
  const eastY = -Math.sin(alpha) * Math.cos(beta);
  const northY = Math.cos(alpha) * Math.cos(beta);
  // Device back-camera (-Z_device) horizontal projection
  const eastBack = -Math.cos(alpha) * Math.sin(gamma) - Math.sin(alpha) * Math.sin(beta) * Math.cos(gamma);
  const northBack = -Math.sin(alpha) * Math.sin(gamma) + Math.cos(alpha) * Math.sin(beta) * Math.cos(gamma);

  // Account for screen orientation angle (portrait=0, landscape=90/270)
  const screenDeg =
    typeof window !== 'undefined' && typeof window.screen?.orientation?.angle === 'number'
      ? window.screen.orientation.angle
      : 0;
  const screenRad = degToRad(screenDeg);
  const topInDevX = Math.sin(screenRad);
  const topInDevY = Math.cos(screenRad);
  const eastTop = eastX * topInDevX + eastY * topInDevY;
  const northTop = northX * topInDevX + northY * topInDevY;

  // Smooth continuous sum of screen-top and back-camera vectors (never jumps at any pitch)
  const east = eastTop + eastBack;
  const north = northTop + northBack;
  if (Math.hypot(east, north) < 1e-4) return null;
  return {
    heading: normalizeDeg((Math.atan2(east, north) * 180) / Math.PI),
    absolute: Boolean(e.absolute),
  };
}

export const FieldPocketHardwareBar: React.FC<FieldPocketHardwareBarProps> = ({
  telemetry,
  connectionMode,
  connectionState,
  connectionError,
  selectedPrism,
  ht,
  htUnset = false,
  prismPresets,
  onConnectSimulator,
  onConnectWebBle,
  onSetEdmMode,
  onSetTrackingMode,
  onSelectPrism,
  onUpdateCustomPrismConst,
  onToggleLaserPointer,
  onToggleTracklight,
  onSearchPrism,
  onCancelSearch,
  onChangeFace,
  onJogServo,
  onStartJog,
  onStopServo,
  onTurnToAngles,
  onObserveInRemote,
  onCancelMeasure,
  remoteObserveLabel,
  remotePointName,
  remotePointNameDuplicate = false,
  onChangeRemotePointName,
  onStepRemotePointName,
  servoSpeeds,
  onUpdateServoSpeeds,
  backsightZeroOffsetRad = 0,
  stationOriented = false,
  tiltToleranceSec = 30,
  tempC,
  pressureHpa,
  onSetAtmosphere,
  ftJoystickConfig,
  onAutoCalibrateJoystick,
  onSelectFtJoystickPreset,
  onUiClick,
}) => {
  const effectivePrismPresets =
    prismPresets && prismPresets.length > 0 ? prismPresets : PRISM_PRESETS;
  const effectiveSpeeds = normalizeServoSlewSpeeds(servoSpeeds);
  const [modal, setModal] = useState<'remote' | 'obs_cfg' | 'connect' | 'edm' | null>(null);
  const [remoteSubSheet, setRemoteSubSheet] = useState<'prism' | 'edm' | null>(null);
  const [remoteHtDraft, setRemoteHtDraft] = useState(ht.toFixed(3));
  const [obsCfgReturnToRemote, setObsCfgReturnToRemote] = useState(false);
  const [speedDraft, setSpeedDraft] = useState<ServoSlewSpeeds>(effectiveSpeeds);
  const [htInput, setHtInput] = useState(ht.toFixed(3));
  const [localHtUnset, setLocalHtUnset] = useState<boolean>(htUnset);
  const [constInput, setConstInput] = useState(String(selectedPrism.constantMm));
  const [tempInput, setTempInput] = useState(String((tempC ?? telemetry.tempC).toFixed(1)));
  const [pressInput, setPressInput] = useState(String((pressureHpa ?? telemetry.pressureHpa).toFixed(1)));
  const [slewDeg, setSlewDeg] = useState('0');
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
  const [remoteObserveMsg, setRemoteObserveMsg] = useState<string | null>(null);
  const remoteMsgTimerRef = useRef<number | null>(null);
  const [highSpeedEnabled, setHighSpeedEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('s5_slew_high_speed_v1') === '1';
    } catch {
      return false;
    }
  });
  const [activeJogStage, setActiveJogStage] = useState<'fine' | 'standard' | 'high' | null>(null);
  const [activeWedgeKey, setActiveWedgeKey] = useState<string | null>(null);
  const holdRef = useRef<{startedAt: number} | null>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const endWedgeHoldRef = useRef<(pointerId?: number) => void>(() => {});
  const tapReleaseTimerRef = useRef<number | null>(null);
  const [ftCalibRunning, setFtCalibRunning] = useState(false);
  const [ftCalibMsg, setFtCalibMsg] = useState<string | null>(null);
  const ftCalibTimerRef = useRef<number | null>(null);
  const [justCaughtPrism, setJustCaughtPrism] = useState(false);
  const prevLockedRef = useRef<boolean>(
    Boolean(telemetry.prismLocked && telemetry.edmMode !== 'DR' && telemetry.trackingMode !== 'MANUAL')
  );
  const caughtTimerRef = useRef<number | null>(null);

  // Smartphone electronic compass slew (コンパス旋回)
  const [compassOpen, setCompassOpen] = useState(false);
  const [compassHeadingDeg, setCompassHeadingDeg] = useState<number | null>(null);
  const [compassAbsolute, setCompassAbsolute] = useState(false);
  const [compassPermState, setCompassPermState] = useState<
    'ready' | 'prompt' | 'granted' | 'denied'
  >('ready');
  const [compassAimMode, setCompassAimMode] = useState<'toward_ts' | 'same_dir'>('toward_ts');
  const [compassOffsetDeg, setCompassOffsetDeg] = useState<number>(() => {
    try {
      const raw = localStorage.getItem('s5_compass_offset_deg_v1');
      const val = raw ? parseFloat(raw) : 0;
      return Number.isFinite(val) ? val : 0;
    } catch {
      return 0;
    }
  });
  const [compassKeepVa, setCompassKeepVa] = useState(true);
  const [compassSearchAfter, setCompassSearchAfter] = useState(false);
  const [compassTestDeg, setCompassTestDeg] = useState(0);
  const [compassStatusMsg, setCompassStatusMsg] = useState<string | null>(null);
  const [compassSlewing, setCompassSlewing] = useState(false);
  const hasAbsoluteEventRef = useRef(false);
  const smoothedCompassVecRef = useRef<{e: number; n: number} | null>(null);

  const isConnected = connectionState === 'connected';
  const isRealConnected = isConnected && connectionMode !== 'simulator';
  const isAutoLock = telemetry.trackingMode !== 'MANUAL';
  const isLocked = telemetry.prismLocked && isAutoLock;

  useEffect(() => {
    if (modal !== 'remote' || !compassOpen) {
      hasAbsoluteEventRef.current = false;
      smoothedCompassVecRef.current = null;
      return;
    }
    const reqPermFn = (
      DeviceOrientationEvent as unknown as {
        requestPermission?: () => Promise<'granted' | 'denied'>;
      }
    )?.requestPermission;
    if (typeof reqPermFn === 'function' && compassPermState !== 'granted') {
      setCompassPermState('prompt');
      return;
    }

    const handleOrientation = (e: DeviceOrientationEvent, isAbsoluteChannel: boolean) => {
      if (isAbsoluteChannel) {
        hasAbsoluteEventRef.current = true;
      } else if (hasAbsoluteEventRef.current && !e.absolute) {
        return;
      }
      const parsed = extractCompassHeading(e);
      if (!parsed) return;
      const rad = degToRad(parsed.heading);
      const rawE = Math.sin(rad);
      const rawN = Math.cos(rad);
      const prev = smoothedCompassVecRef.current;
      const alpha = 0.35;
      const nextE = prev ? prev.e * (1 - alpha) + rawE * alpha : rawE;
      const nextN = prev ? prev.n * (1 - alpha) + rawN * alpha : rawN;
      smoothedCompassVecRef.current = {e: nextE, n: nextN};
      const smoothedDeg = normalizeDeg((Math.atan2(nextE, nextN) * 180) / Math.PI);
      setCompassHeadingDeg(smoothedDeg);
      setCompassAbsolute(parsed.absolute || isAbsoluteChannel);
    };

    const onAbs = (e: Event) => handleOrientation(e as DeviceOrientationEvent, true);
    const onRel = (e: Event) => handleOrientation(e as DeviceOrientationEvent, false);
    window.addEventListener('deviceorientationabsolute', onAbs);
    window.addEventListener('deviceorientation', onRel);
    return () => {
      window.removeEventListener('deviceorientationabsolute', onAbs);
      window.removeEventListener('deviceorientation', onRel);
    };
  }, [modal, compassOpen, compassPermState]);

  const handleRequestCompassPermission = async () => {
    onUiClick?.();
    const reqPermFn = (
      DeviceOrientationEvent as unknown as {
        requestPermission?: () => Promise<'granted' | 'denied'>;
      }
    )?.requestPermission;
    if (typeof reqPermFn !== 'function') {
      setCompassPermState('granted');
      return;
    }
    try {
      const res = await reqPermFn();
      setCompassPermState(res === 'granted' ? 'granted' : 'denied');
      if (res !== 'granted') {
        setCompassStatusMsg('コンパスセンサーの使用が拒否されました');
      }
    } catch {
      setCompassPermState('denied');
      setCompassStatusMsg('コンパスセンサー許可に失敗しました');
    }
  };

  const saveCompassOffset = (nextDeg: number) => {
    const wrapped = Number(wrapSignedDeg(nextDeg).toFixed(2));
    setCompassOffsetDeg(wrapped);
    try {
      localStorage.setItem('s5_compass_offset_deg_v1', String(wrapped));
    } catch {
      // ignore
    }
  };

  const effectivePhoneHeadingDeg = compassHeadingDeg ?? compassTestDeg;
  const rawTargetAzDeg = normalizeDeg(
    effectivePhoneHeadingDeg + (compassAimMode === 'toward_ts' ? 180 : 0)
  );
  const targetWorldAzDeg = normalizeDeg(rawTargetAzDeg + compassOffsetDeg);
  const targetCompassHaRad = normalizeRad(
    degToRad(targetWorldAzDeg) - backsightZeroOffsetRad
  );
  const f1CurrentHaRad =
    telemetry.face === 1 ? telemetry.haRad : normalizeRad(telemetry.haRad - Math.PI);
  const f1CurrentVaRad =
    telemetry.face === 1 ? telemetry.vaRad : normalizeRad(Math.PI * 2 - telemetry.vaRad);
  const currentWorldAzDeg = normalizeDeg(
    (normalizeRad(f1CurrentHaRad + backsightZeroOffsetRad) * 180) / Math.PI
  );
  const targetCompassVaRad = compassKeepVa ? f1CurrentVaRad : degToRad(90);

  const handleCalibrateCompassOffset = () => {
    onUiClick?.();
    const nextOff = wrapSignedDeg(currentWorldAzDeg - rawTargetAzDeg);
    saveCompassOffset(nextOff);
    setCompassStatusMsg(
      `現在のTS向き (${currentWorldAzDeg.toFixed(1)}°) で基準補正しました`
    );
    window.setTimeout(() => setCompassStatusMsg(null), 2600);
  };

  const handleExecuteCompassSlew = async () => {
    onUiClick?.();
    setCompassSlewing(true);
    try {
      await onTurnToAngles(targetCompassHaRad, targetCompassVaRad);
      if (compassSearchAfter && telemetry.edmMode !== 'DR') {
        if (!isAutoLock) {
          onSetTrackingMode('AUTOLOCK');
        }
        onSearchPrism();
        setCompassStatusMsg('スマホ方向へ旋回後、プリズムをサーチします');
      } else {
        setCompassStatusMsg(
          `スマホ方向 (HA ${formatDMS(targetCompassHaRad)}) へ旋回しました`
        );
      }
    } finally {
      setCompassSlewing(false);
      window.setTimeout(() => setCompassStatusMsg(null), 2800);
    }
  };

  const fmtRate = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));
  const dialRates = {
    outerHa: highSpeedEnabled ? effectiveSpeeds.highHaDegS : effectiveSpeeds.standardHaDegS,
    outerVa: highSpeedEnabled ? effectiveSpeeds.highVaDegS : effectiveSpeeds.standardVaDegS,
    outerStepHa: highSpeedEnabled ? 15 : 3,
    outerStepVa: highSpeedEnabled ? 10 : 2,
    fineHa: effectiveSpeeds.fineHaDegS,
    fineVa: effectiveSpeeds.fineVaDegS,
  };
  const diagStage: 'standard' | 'high' = highSpeedEnabled ? 'high' : 'standard';
  const diagHa = Math.max(0.1, Math.round(dialRates.outerHa * 0.707 * 10) / 10);
  const diagVa = Math.max(0.1, Math.round(dialRates.outerVa * 0.707 * 10) / 10);
  const diagStepHa = highSpeedEnabled ? 10 : 2.5;
  const diagStepVa = highSpeedEnabled ? 7 : 1.8;
  const selectedTargetLabel = formatTargetShortLabel(selectedPrism);
  const edmShortName =
    telemetry.edmMode === 'DR'
      ? 'ノンプリ'
      : telemetry.edmMode === 'TRK'
      ? '連続追尾'
      : telemetry.edmMode === 'FSTD'
      ? '高速'
      : '精密';

  const toggleHighSpeed = (checked: boolean) => {
    onUiClick?.();
    setHighSpeedEnabled(checked);
    try {
      localStorage.setItem('s5_slew_high_speed_v1', checked ? '1' : '0');
    } catch {
      // ignore
    }
  };

  const [remoteLayout, setRemoteLayout] = useState<'phone' | 'tablet-portrait' | 'tablet-landscape'>(() => {
    if (typeof window === 'undefined') return 'phone';
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (w >= 600 && h >= 460) {
      return w >= h ? 'tablet-landscape' : 'tablet-portrait';
    }
    return 'phone';
  });

  useEffect(() => {
    const updateLayout = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      if (w >= 600 && h >= 460) {
        setRemoteLayout(w >= h ? 'tablet-landscape' : 'tablet-portrait');
      } else {
        setRemoteLayout('phone');
      }
    };
    updateLayout();
    window.addEventListener('resize', updateLayout);
    window.addEventListener('orientationchange', updateLayout);
    return () => {
      window.removeEventListener('resize', updateLayout);
      window.removeEventListener('orientationchange', updateLayout);
    };
  }, [modal]);

  const isTabletRemote = remoteLayout !== 'phone';
  const isTabletLandscape = remoteLayout === 'tablet-landscape';
  const isTabletPortrait = remoteLayout === 'tablet-portrait';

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

  const selectSlewPerspective = (next: 'ts' | 'mirror') => {
    onUiClick?.();
    setSlewPerspective(next);
    try {
      localStorage.setItem('s5_slew_perspective_v1', next);
    } catch {
      // ignore
    }
  };

  const handleRemoteObservePress = async () => {
    onUiClick?.();
    if (telemetry.isMeasuring) {
      onCancelMeasure?.();
      return;
    }
    if (!onObserveInRemote) return;
    // Flush any pending tap-release stop timer so it cannot cancel the upcoming EDM shot
    const hadPendingServoStop =
      tapReleaseTimerRef.current !== null || holdRef.current !== null || telemetry.isSlewing;
    if (tapReleaseTimerRef.current !== null) {
      window.clearTimeout(tapReleaseTimerRef.current);
      tapReleaseTimerRef.current = null;
    }
    if (holdRef.current !== null || telemetry.isSlewing) {
      holdRef.current = null;
      activePointerIdRef.current = null;
      setActiveJogStage(null);
      setActiveWedgeKey(null);
      onStopServo?.();
    } else if (hadPendingServoStop) {
      onStopServo?.();
    }
    if (hadPendingServoStop) {
      await new Promise((r) => window.setTimeout(r, 180));
    }
    try {
      const msg = await onObserveInRemote();
      if (typeof msg === 'string' && msg) {
        setRemoteObserveMsg(msg);
        if (remoteMsgTimerRef.current !== null) {
          window.clearTimeout(remoteMsgTimerRef.current);
        }
        remoteMsgTimerRef.current = window.setTimeout(() => {
          setRemoteObserveMsg(null);
        }, 3200);
      }
    } catch {
      // errors surfaced via telemetry.lastMeasureError
    }
  };

  const annularWedgePath = (
    cx: number,
    cy: number,
    rIn: number,
    rOut: number,
    startDeg: number,
    endDeg: number
  ) => {
    const s = (startDeg * Math.PI) / 180;
    const e = (endDeg * Math.PI) / 180;
    const largeArc = endDeg - startDeg > 180 ? 1 : 0;
    const x1 = cx + rOut * Math.cos(s);
    const y1 = cy + rOut * Math.sin(s);
    const x2 = cx + rOut * Math.cos(e);
    const y2 = cy + rOut * Math.sin(e);
    const x3 = cx + rIn * Math.cos(e);
    const y3 = cy + rIn * Math.sin(e);
    const x4 = cx + rIn * Math.cos(s);
    const y4 = cy + rIn * Math.sin(s);
    return `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${rOut} ${rOut} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} L ${x3.toFixed(2)} ${y3.toFixed(2)} A ${rIn} ${rIn} 0 ${largeArc} 0 ${x4.toFixed(2)} ${y4.toFixed(2)} Z`;
  };

  const startWedgeHold = (
    wedgeKey: string,
    stage: 'fine' | 'standard' | 'high',
    haRate: number,
    vaRate: number,
    fallbackStepHa: number,
    fallbackStepVa: number,
    pointerId?: number
  ) => {
    onUiClick?.();
    if (pointerId !== undefined) {
      activePointerIdRef.current = pointerId;
    }
    setActiveJogStage(stage);
    setActiveWedgeKey(wedgeKey);
    const effHaRate = slewPerspective === 'mirror' ? -haRate : haRate;
    const effFallbackHa = slewPerspective === 'mirror' ? -fallbackStepHa : fallbackStepHa;
    const effVaRate = invertVa ? -vaRate : vaRate;
    const effFallbackVa = invertVa ? -fallbackStepVa : fallbackStepVa;
    const stageLevel: 1 | 2 | 3 = stage === 'high' ? 3 : stage === 'standard' ? 2 : 1;
    if (onStartJog) {
      if (tapReleaseTimerRef.current !== null) {
        window.clearTimeout(tapReleaseTimerRef.current);
        tapReleaseTimerRef.current = null;
      }
      holdRef.current = {startedAt: Date.now()};
      onStartJog(effHaRate, effVaRate, stageLevel);
    } else {
      onJogServo(effFallbackHa, effFallbackVa);
    }
  };

  const endWedgeHold = (pointerId?: number) => {
    if (
      pointerId !== undefined &&
      activePointerIdRef.current !== null &&
      pointerId !== activePointerIdRef.current
    ) {
      return;
    }
    activePointerIdRef.current = null;
    setActiveJogStage(null);
    setActiveWedgeKey(null);
    if (!holdRef.current) return;
    const elapsed = Date.now() - holdRef.current.startedAt;
    holdRef.current = null;
    if (!onStopServo) return;
    if (elapsed < 170) {
      tapReleaseTimerRef.current = window.setTimeout(() => {
        tapReleaseTimerRef.current = null;
        onStopServo();
      }, 170 - elapsed);
    } else {
      onStopServo();
    }
  };
  endWedgeHoldRef.current = endWedgeHold;

  useEffect(() => {
    if (!activeWedgeKey) return;
    const handleGlobalUp = (e: PointerEvent) => {
      endWedgeHoldRef.current(e.pointerId);
    };
    const handleForceStop = () => {
      endWedgeHoldRef.current();
    };
    window.addEventListener('pointerup', handleGlobalUp);
    window.addEventListener('pointercancel', handleGlobalUp);
    window.addEventListener('blur', handleForceStop);
    return () => {
      window.removeEventListener('pointerup', handleGlobalUp);
      window.removeEventListener('pointercancel', handleGlobalUp);
      window.removeEventListener('blur', handleForceStop);
    };
  }, [activeWedgeKey]);

  const openModal = (
    m: 'remote' | 'obs_cfg' | 'connect' | 'edm' | null,
    fromRemote = false
  ) => {
    onUiClick?.();
    if (m === 'remote') {
      setRemoteSubSheet(null);
      setObsCfgReturnToRemote(false);
    }
    if (m === 'remote' || m === 'obs_cfg') {
      try {
        setInvertVa(localStorage.getItem('s5_slew_invert_va_v1') === '1');
        setSlewPerspective(
          localStorage.getItem('s5_slew_perspective_v1') === 'mirror' ? 'mirror' : 'ts'
        );
      } catch {
        // ignore
      }
    }
    if (m === 'obs_cfg') {
      setObsCfgReturnToRemote(fromRemote);
      setHtInput(ht.toFixed(3));
      setLocalHtUnset(htUnset);
      setConstInput(String(selectedPrism.constantMm));
      setTempInput((tempC ?? telemetry.tempC).toFixed(1));
      setPressInput((pressureHpa ?? telemetry.pressureHpa).toFixed(1));
      setSpeedDraft(normalizeServoSlewSpeeds(servoSpeeds));
    }
    setModal(m);
  };

  const closeObsCfg = () => {
    if (obsCfgReturnToRemote) {
      setObsCfgReturnToRemote(false);
      setModal('remote');
    } else {
      setModal(null);
    }
  };

  useEffect(() => {
    const lockedNow = Boolean(
      telemetry.prismLocked && telemetry.edmMode !== 'DR' && telemetry.trackingMode !== 'MANUAL'
    );
    const wasLocked = prevLockedRef.current;
    prevLockedRef.current = lockedNow;
    if (!wasLocked && lockedNow) {
      setJustCaughtPrism(true);
      if (caughtTimerRef.current !== null) {
        window.clearTimeout(caughtTimerRef.current);
      }
      caughtTimerRef.current = window.setTimeout(() => {
        setJustCaughtPrism(false);
        caughtTimerRef.current = null;
      }, 3400);
    } else if (!lockedNow && justCaughtPrism) {
      setJustCaughtPrism(false);
      if (caughtTimerRef.current !== null) {
        window.clearTimeout(caughtTimerRef.current);
        caughtTimerRef.current = null;
      }
    }
  }, [telemetry.prismLocked, telemetry.edmMode, telemetry.trackingMode, justCaughtPrism]);

  const handleRunFtAutoCalibrate = async () => {
    if (!onAutoCalibrateJoystick || ftCalibRunning) return;
    onUiClick?.();
    setFtCalibRunning(true);
    setFtCalibMsg('FTConnect 旋回方向をチェック中...');
    try {
      const res = await onAutoCalibrateJoystick();
      if (res && typeof res === 'object' && 'message' in res) {
        setFtCalibMsg(res.message);
      } else {
        setFtCalibMsg('旋回方向チェックを完了しました');
      }
    } catch (err) {
      setFtCalibMsg((err as Error).message || '方向チェックに失敗しました');
    } finally {
      setFtCalibRunning(false);
      if (ftCalibTimerRef.current !== null) {
        window.clearTimeout(ftCalibTimerRef.current);
      }
      ftCalibTimerRef.current = window.setTimeout(() => {
        setFtCalibMsg(null);
        ftCalibTimerRef.current = null;
      }, 5000);
    }
  };

  return (
    <>
      {/* Trimble Yellow Instrument 6-Icon Hardware Bottom Bar */}
      <div
        aria-label="TS機器コントロールバー"
        className="bg-white text-slate-950 border-t-[3px] border-[#EAB308] px-1.5 md:px-6 py-1 shrink-0 select-none pb-safe"
      >
        <div className="grid grid-cols-6 gap-1 md:gap-2 items-center md:max-w-5xl md:mx-auto">
        {/* 1. 観測設定 */}
        <button
          type="button"
          onClick={() => openModal('obs_cfg')}
          className="min-h-[52px] rounded-lg flex flex-col items-center justify-center gap-0.5 hover:bg-amber-100/70 active:bg-amber-200/70 transition-colors"
        >
          <HwIconObsSettings className="w-6 h-6" />
          <span className="text-[11px] font-extrabold text-slate-950 leading-none whitespace-nowrap">
            観測設定
          </span>
        </button>

        {/* 2. 接続 */}
        <button
          type="button"
          onClick={() => openModal('connect')}
          className="min-h-[52px] rounded-lg flex flex-col items-center justify-center gap-0.5 hover:bg-amber-100/70 active:bg-amber-200/70 transition-colors"
        >
          <div className="relative">
            <HwIconInstrument className="w-6 h-6" />
            <span
              className={`absolute -right-1.5 -bottom-0.5 w-3.5 h-3.5 rounded text-[9px] font-black flex items-center justify-center border border-white ${
                isRealConnected
                  ? 'bg-emerald-600 text-white'
                  : connectionMode === 'simulator' && isConnected
                  ? 'bg-amber-400 text-slate-950'
                  : 'bg-red-600 text-white'
              }`}
            >
              {isRealConnected ? '○' : connectionMode === 'simulator' && isConnected ? 'D' : '×'}
            </span>
          </div>
          <span className="text-[11px] font-extrabold text-slate-950 leading-none whitespace-nowrap">
            {isRealConnected ? '実機接続' : connectionMode === 'simulator' && isConnected ? 'DEMO' : '未接続'}
          </span>
        </button>

        {/* 3. 自動追尾 */}
        <button
          type="button"
          onClick={() => {
            onUiClick?.();
            if (telemetry.edmMode === 'DR') {
              onSetTrackingMode('AUTOLOCK');
              return;
            }
            if (!isAutoLock) {
              onSetTrackingMode('AUTOLOCK');
              onSearchPrism();
            } else {
              onSearchPrism();
            }
          }}
          className={`min-h-[52px] rounded-lg flex flex-col items-center justify-center gap-0.5 hover:bg-amber-100/70 active:bg-amber-200/70 transition-colors ${
            justCaughtPrism ? 'bg-emerald-100 ring-2 ring-emerald-500 animate-pulse' : ''
          }`}
        >
          <div className="relative">
            <HwIconAutoLock className={`w-6 h-6 ${isAutoLock ? '' : 'opacity-65'}`} />
            <span
              className={`absolute -right-1.5 -bottom-0.5 w-3.5 h-3.5 rounded text-[9px] font-black flex items-center justify-center border border-white ${
                isLocked ? 'bg-emerald-600 text-white' : 'bg-red-600 text-white'
              }`}
            >
              {isLocked ? '○' : '×'}
            </span>
          </div>
          <span className="text-[11px] font-extrabold text-slate-950 leading-none whitespace-nowrap">
            {justCaughtPrism ? 'ロック!' : isAutoLock ? '自動追尾' : '手動視準'}
          </span>
        </button>

        {/* 4. リモコン */}
        <button
          type="button"
          onClick={() => openModal('remote')}
          className="min-h-[52px] rounded-lg flex flex-col items-center justify-center gap-0.5 hover:bg-amber-100/70 active:bg-amber-200/70 transition-colors"
        >
          <HwIconRemoteDial className="w-6 h-6" />
          <span className="text-[11px] font-extrabold text-slate-950 leading-none whitespace-nowrap">
            リモコン
          </span>
        </button>

        {/* 5. 測距モード */}
        <button
          type="button"
          onClick={() => openModal(modal === 'edm' ? null : 'edm')}
          aria-label="測距モード切替"
          aria-expanded={modal === 'edm'}
          className={`min-h-[52px] rounded-lg flex flex-col items-center justify-center gap-0.5 transition-colors ${
            modal === 'edm'
              ? 'bg-amber-200/90'
              : telemetry.edmMode === 'DR'
              ? 'bg-red-50/70 hover:bg-red-100/70'
              : 'hover:bg-amber-100/70 active:bg-amber-200/70'
          }`}
        >
          <div className="relative">
            <HwIconEdmMode className="w-6 h-6" isNonPrism={telemetry.edmMode === 'DR'} />
            <span
              className={`absolute -right-2 -bottom-0.5 px-1 rounded text-[8.5px] font-mono font-black leading-tight border border-white ${
                telemetry.edmMode === 'DR'
                  ? 'bg-red-600 text-white'
                  : telemetry.edmMode === 'TRK'
                  ? 'bg-sky-600 text-white'
                  : telemetry.edmMode === 'FSTD'
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-emerald-600 text-white'
              }`}
            >
              {telemetry.edmMode}
            </span>
          </div>
          <span className="text-[11px] font-extrabold text-slate-950 leading-none whitespace-nowrap">
            測距モード
          </span>
        </button>

        {/* 6. Battery % */}
        <div className="min-h-[50px] flex flex-col items-center justify-center gap-1 text-slate-950">
          <BatteryCharging
            className={`w-5 h-5 ${
              telemetry.batteryPct <= 20
                ? 'text-red-700'
                : telemetry.batteryPct <= 40
                ? 'text-amber-700'
                : 'text-emerald-700'
            }`}
          />
          <span
            className={`text-[11px] font-mono font-extrabold leading-none tabular-nums ${
              telemetry.batteryPct <= 20 ? 'text-red-700' : 'text-slate-950'
            }`}
          >
            {telemetry.batteryPct}%
          </span>
        </div>
        </div>
      </div>

      {/* Modal 1: Trimble Yellow Servo Remote Control (リモコン) */}
      {modal === 'remote' && (
        <div
          className="fixed inset-0 h-[100dvh] z-50 bg-[#F6F5F0] text-slate-950 flex flex-col overflow-hidden"
          role="dialog"
          aria-label="リモコン"
        >
          {/* Remote Header */}
          <div
            className={`bg-white text-slate-950 border-b-2 border-[#EAB308] flex items-center justify-between shrink-0 ${
              isTabletRemote ? 'px-5 py-2 gap-2' : 'px-2 py-1 gap-1'
            }`}
          >
            <button
              type="button"
              onClick={() => {
                onUiClick?.();
                endWedgeHold();
                setRemoteSubSheet(null);
                if (compassOpen) {
                  setCompassOpen(false);
                } else {
                  setModal(null);
                }
              }}
              className={`rounded-md bg-slate-100 hover:bg-slate-200 border border-slate-300 font-extrabold text-slate-950 flex items-center shrink-0 ${
                isTabletRemote ? 'h-9 px-3.5 text-sm gap-1.5 rounded-lg' : 'h-7 px-2 text-[11px] gap-0.5'
              }`}
            >
              {compassOpen ? (
                <>
                  <ArrowLeft className={isTabletRemote ? 'w-4 h-4 shrink-0' : 'w-3 h-3 shrink-0'} />
                  <span>戻る</span>
                </>
              ) : (
                <span>閉じる</span>
              )}
            </button>
            <span
              className={`font-extrabold text-slate-950 tracking-tight truncate ${
                isTabletRemote ? 'text-base' : 'text-xs'
              }`}
            >
              {compassOpen ? 'コンパス旋回' : 'サーボリモコン'}
            </span>
            <div className={`flex items-center shrink-0 ${isTabletRemote ? 'gap-2' : 'gap-1'}`}>
              <button
                type="button"
                onClick={() => {
                  onUiClick?.();
                  endWedgeHold();
                  setRemoteSubSheet(null);
                  setCompassOpen((v) => !v);
                }}
                aria-label={compassOpen ? 'リモコンに戻る' : 'コンパス旋回'}
                className={`border font-extrabold flex items-center transition-colors ${
                  isTabletRemote
                    ? 'h-9 px-3.5 rounded-lg text-sm gap-1.5'
                    : 'h-7 px-1.5 rounded-md text-[10.5px] gap-0.5'
                } ${
                  compassOpen
                    ? 'bg-sky-600 border-sky-700 text-white'
                    : 'bg-sky-50 hover:bg-sky-100 border-sky-300 text-sky-900'
                }`}
              >
                <Compass className={isTabletRemote ? 'w-4 h-4 shrink-0' : 'w-3 h-3 shrink-0'} />
                <span className="whitespace-nowrap">{compassOpen ? 'リモコン' : '方位'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onUiClick?.();
                  onChangeFace();
                }}
                className={`bg-[#FEF08A] hover:bg-[#FDE047] border border-[#B45309] font-mono font-extrabold text-slate-950 flex items-center ${
                  isTabletRemote
                    ? 'h-9 px-3.5 rounded-lg text-sm gap-1.5'
                    : 'h-7 px-1.5 rounded-md text-[11px] gap-0.5'
                }`}
              >
                <RefreshCw className={isTabletRemote ? 'w-4 h-4' : 'w-3 h-3'} />
                <span>F{telemetry.face}</span>
              </button>
            </div>
          </div>

          {/* Top Pinned Angle + Distance + Measurement Record Status Box (always visible above slew dial) */}
          {!compassOpen && (
            <div
              className={`bg-[#F6F5F0] shrink-0 ${
                isTabletLandscape
                  ? 'px-6 pt-2.5 pb-1'
                  : isTabletPortrait
                  ? 'px-5 pt-3 pb-1.5'
                  : 'px-2.5 pt-1.5 pb-0.5'
              }`}
            >
              <div
                className={`w-full mx-auto rounded-xl border-2 border-slate-500 bg-white overflow-hidden font-mono tabular-nums shadow-sm ${
                  isTabletLandscape ? 'max-w-6xl' : isTabletPortrait ? 'max-w-3xl' : 'max-w-sm'
                }`}
              >
                <div
                  className={
                    isTabletLandscape
                      ? 'grid grid-cols-4 divide-x divide-slate-300 border-b-2 border-slate-300'
                      : ''
                  }
                >
                  <div
                    className={
                      isTabletLandscape
                        ? 'contents'
                        : 'grid grid-cols-2 border-b border-slate-300 divide-x divide-slate-300'
                    }
                  >
                    <div
                      className={`flex items-center justify-between gap-1 bg-white ${
                        isTabletPortrait
                          ? 'px-5 py-2.5'
                          : isTabletLandscape
                          ? 'px-4 py-2'
                          : 'px-2.5 py-1'
                      }`}
                    >
                      <span
                        className={`font-sans font-extrabold text-slate-700 ${
                          isTabletRemote ? 'text-sm' : 'text-xs'
                        }`}
                      >
                        HA
                      </span>
                      <span
                        className={`font-black text-slate-950 tracking-tight ${
                          isTabletPortrait
                            ? 'text-2xl'
                            : isTabletLandscape
                            ? 'text-lg lg:text-2xl'
                            : 'text-[15px] sm:text-base'
                        }`}
                      >
                        {formatDMS(normalizeRad(telemetry.haRad))}
                      </span>
                    </div>
                    <div
                      className={`flex items-center justify-between gap-1 bg-white ${
                        isTabletPortrait
                          ? 'px-5 py-2.5'
                          : isTabletLandscape
                          ? 'px-4 py-2'
                          : 'px-2.5 py-1'
                      }`}
                    >
                      <span
                        className={`font-sans font-extrabold text-slate-700 ${
                          isTabletRemote ? 'text-sm' : 'text-xs'
                        }`}
                      >
                        VA
                      </span>
                      <span
                        className={`font-black text-slate-950 tracking-tight ${
                          isTabletPortrait
                            ? 'text-2xl'
                            : isTabletLandscape
                            ? 'text-lg lg:text-2xl'
                            : 'text-[15px] sm:text-base'
                        }`}
                      >
                        {formatDMS(normalizeRad(telemetry.vaRad))}
                      </span>
                    </div>
                  </div>
                  <div
                    className={
                      isTabletLandscape
                        ? 'contents'
                        : 'grid grid-cols-2 border-b-2 border-slate-300 divide-x divide-slate-300 bg-sky-50/50'
                    }
                  >
                    <div
                      className={`flex items-center justify-between gap-1 bg-sky-50/50 ${
                        isTabletPortrait
                          ? 'px-5 py-2.5'
                          : isTabletLandscape
                          ? 'px-4 py-2'
                          : 'px-2.5 py-1'
                      }`}
                    >
                      <span
                        className={`font-sans font-extrabold text-sky-900 ${
                          isTabletRemote ? 'text-sm' : 'text-xs'
                        }`}
                      >
                        SD
                      </span>
                      <span
                        className={`font-black text-sky-950 tracking-tight ${
                          isTabletPortrait
                            ? 'text-2xl'
                            : isTabletLandscape
                            ? 'text-lg lg:text-2xl'
                            : 'text-base sm:text-[17px]'
                        }`}
                      >
                        {telemetry.sd > 0 ? `${telemetry.sd.toFixed(3)}m` : '---'}
                      </span>
                    </div>
                    <div
                      className={`flex items-center justify-between gap-1 bg-sky-50/50 ${
                        isTabletPortrait
                          ? 'px-5 py-2.5'
                          : isTabletLandscape
                          ? 'px-4 py-2'
                          : 'px-2.5 py-1'
                      }`}
                    >
                      <span
                        className={`font-sans font-extrabold text-sky-900 ${
                          isTabletRemote ? 'text-sm' : 'text-xs'
                        }`}
                      >
                        HD
                      </span>
                      <span
                        className={`font-black text-sky-950 tracking-tight ${
                          isTabletPortrait
                            ? 'text-2xl'
                            : isTabletLandscape
                            ? 'text-lg lg:text-2xl'
                            : 'text-base sm:text-[17px]'
                        }`}
                      >
                        {telemetry.hd > 0 ? `${telemetry.hd.toFixed(3)}m` : '---'}
                      </span>
                    </div>
                  </div>
                </div>
                <div
                  className={`px-3 flex items-center justify-center text-center font-sans font-extrabold leading-snug transition-colors overflow-hidden ${
                    isTabletRemote
                      ? 'min-h-[36px] py-1 text-sm'
                      : 'min-h-[28px] py-0.5 text-xs sm:text-[13px]'
                  } ${
                    telemetry.lastWarning || telemetry.lastMeasureError
                      ? 'bg-red-100 text-red-900'
                      : telemetry.isMeasuring
                      ? 'bg-amber-100 text-amber-950'
                      : justCaughtPrism
                      ? 'bg-emerald-600 text-white'
                      : remoteObserveMsg
                      ? 'bg-emerald-100 text-emerald-950'
                      : isLocked
                      ? 'bg-emerald-50 text-emerald-950'
                      : 'bg-slate-100 text-slate-900'
                  }`}
                >
                  {telemetry.isMeasuring ? (
                    <span className="text-amber-950 truncate">測距中...（右下の「中止」で中断可）</span>
                  ) : telemetry.lastWarning ? (
                    <span className="text-red-900 truncate">{telemetry.lastWarning}</span>
                  ) : telemetry.lastMeasureError ? (
                    <span className="text-red-900 truncate">{telemetry.lastMeasureError}</span>
                  ) : remoteObserveMsg ? (
                    <span className={`truncate ${justCaughtPrism ? 'text-white' : 'text-emerald-950'}`}>
                      {remoteObserveMsg}
                    </span>
                  ) : telemetry.isSearching ? (
                    <span className="text-red-900 truncate">プリズム探索中...（中央タップで中止）</span>
                  ) : justCaughtPrism ? (
                    <span className="truncate">★ プリズムをキャッチしました！（自動追尾ロック中）</span>
                  ) : isLocked ? (
                    <span className="text-emerald-950 truncate">プリズムキャッチ中（自動追尾ロック）</span>
                  ) : (
                    <span className="text-amber-900 truncate">
                      {telemetry.trackingMode === 'MANUAL' ? '手動視準モード' : 'プリズム未ロック'}
                    </span>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Center Machined Encoder D-Pad / Compass Slew View */}
          <div
            className={
              compassOpen
                ? `flex-1 min-h-0 flex flex-col items-center justify-start overflow-y-auto overscroll-contain select-none ${
                    isTabletRemote ? 'px-6 py-4 gap-3' : 'px-2.5 py-1 gap-1'
                  }`
                : isTabletLandscape
                ? 'flex-1 min-h-0 w-full max-w-6xl mx-auto px-6 py-3 grid grid-cols-[minmax(300px,1fr)_minmax(280px,46%)] grid-rows-[auto_auto] content-center gap-x-6 gap-y-3 overflow-y-auto overscroll-contain select-none'
                : isTabletPortrait
                ? 'flex-1 min-h-0 w-full max-w-3xl mx-auto px-5 py-2.5 flex flex-col items-stretch justify-between gap-3 overflow-y-auto overscroll-contain select-none'
                : 'flex-1 min-h-0 flex flex-col items-center justify-start px-2.5 py-1 gap-1 overflow-y-auto overscroll-contain select-none'
            }
          >
            {/* Top Controls Group (left-upper column in tablet landscape) */}
            <div
              className={
                compassOpen
                  ? `w-full flex flex-col shrink-0 ${isTabletRemote ? 'max-w-xl gap-2.5' : 'max-w-sm gap-1'}`
                  : isTabletLandscape
                  ? 'w-full flex flex-col gap-3 col-start-1 row-start-1 self-end shrink-0 bg-white/80 rounded-2xl border border-amber-200/90 p-3.5 shadow-2xs'
                  : isTabletPortrait
                  ? 'w-full flex flex-col gap-2.5 shrink-0 bg-white/80 rounded-2xl border border-amber-200/90 p-3.5 shadow-2xs'
                  : 'w-full max-w-sm flex flex-col gap-1 shrink-0'
              }
            >
            {/* Live BT / S5 verification status readout */}
            <div
              className={
                isTabletRemote
                  ? 'w-full flex flex-wrap items-center justify-between gap-2 text-xs font-bold shrink-0'
                  : 'w-full h-6 flex flex-nowrap items-center justify-center gap-1 overflow-x-auto text-[9.5px] font-bold shrink-0'
              }
            >
              {!TrimbleS5Driver.isAndroidNative() && connectionMode === 'simulator' ? (
                <button
                  type="button"
                  onClick={() => setModal('connect')}
                  className={`rounded bg-amber-50 text-amber-900 border border-amber-300 hover:bg-amber-100 whitespace-nowrap shrink-0 ${
                    isTabletRemote ? 'h-9 px-3 rounded-lg' : 'h-6 px-1.5'
                  }`}
                >
                  DEMO (接続)
                </button>
              ) : isRealConnected ? (
                <span
                  className={`rounded border inline-flex items-center whitespace-nowrap shrink-0 ${
                    isTabletRemote ? 'h-9 px-3 rounded-lg' : 'h-6 px-1.5'
                  } ${
                    telemetry.s5Verified
                      ? 'bg-emerald-50 text-emerald-900 border-emerald-300'
                      : 'bg-amber-50 text-amber-900 border-amber-300'
                  }`}
                >
                  {telemetry.s5Verified
                    ? `実機:${telemetry.instrumentModel || 'S5'}`
                    : 'BT接続·待機'}
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => setModal('connect')}
                  className={`rounded bg-red-50 text-red-800 border border-red-300 whitespace-nowrap shrink-0 ${
                    isTabletRemote ? 'h-9 px-3 rounded-lg' : 'h-6 px-1.5'
                  }`}
                >
                  未接続 (接続)
                </button>
              )}
              {isTiltExceeded(telemetry, tiltToleranceSec, connectionMode) && (
                <span
                  className={`rounded bg-red-50 text-red-800 border border-red-300 inline-flex items-center whitespace-nowrap shrink-0 ${
                    isTabletRemote ? 'h-9 px-3 rounded-lg' : 'h-6 px-1.5'
                  }`}
                >
                  要整準
                </span>
              )}
              {!compassOpen && (
                <>
                  <div
                    role="group"
                    aria-label="旋回の向き"
                    className={`inline-flex border border-amber-300 bg-white overflow-hidden font-extrabold shrink-0 ${
                      isTabletRemote ? 'h-9 rounded-lg text-xs' : 'h-6 rounded text-[9.5px]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => selectSlewPerspective('ts')}
                      className={`transition-colors whitespace-nowrap ${
                        isTabletRemote ? 'px-3.5' : 'px-1.5'
                      } ${
                        slewPerspective === 'ts'
                          ? 'bg-[#FACC15] text-slate-950'
                          : 'bg-white text-slate-600 hover:bg-amber-50'
                      }`}
                    >
                      TS側
                    </button>
                    <button
                      type="button"
                      onClick={() => selectSlewPerspective('mirror')}
                      className={`border-l border-amber-200 transition-colors whitespace-nowrap ${
                        isTabletRemote ? 'px-3.5' : 'px-1.5'
                      } ${
                        slewPerspective === 'mirror'
                          ? 'bg-[#FACC15] text-slate-950'
                          : 'bg-white text-slate-600 hover:bg-amber-50'
                      }`}
                    >
                      ミラー側
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={toggleInvertVa}
                    className={`border font-bold flex items-center justify-center whitespace-nowrap shrink-0 ${
                      isTabletRemote
                        ? 'h-9 min-w-[86px] px-3 rounded-lg text-xs gap-1.5'
                        : 'h-6 min-w-[62px] px-1.5 rounded text-[9.5px] gap-0.5'
                    } ${
                      invertVa
                        ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                        : 'bg-white border-amber-200 text-slate-700 hover:bg-amber-50'
                    }`}
                  >
                    <ArrowUpDown className={isTabletRemote ? 'w-3.5 h-3.5' : 'w-2.5 h-2.5'} />
                    <span>反転{invertVa ? 'ON' : 'OFF'}</span>
                  </button>
                </>
              )}
            </div>

            {connectionMode === 'android_ftconnect' && !compassOpen && (
              <div className="relative w-full flex flex-col gap-1 shrink-0">
                <div className={`flex items-center ${isTabletRemote ? 'gap-2' : 'gap-1'}`}>
                  {onAutoCalibrateJoystick && (
                    <button
                      type="button"
                      disabled={ftCalibRunning || !isRealConnected}
                      onClick={handleRunFtAutoCalibrate}
                      className={`rounded-md bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white font-extrabold whitespace-nowrap shrink-0 ${
                        isTabletRemote ? 'h-9 px-3.5 rounded-lg text-xs' : 'h-6 px-2 text-[9.5px]'
                      }`}
                    >
                      {ftCalibRunning ? '方向チェック中...' : '旋回方向自動チェック'}
                    </button>
                  )}
                  {onSelectFtJoystickPreset && (
                    <select
                      aria-label="FTConnect 旋回方向コード配列"
                      value={
                        ftJoystickConfig && ftJoystickConfig.presetId !== 'custom'
                          ? ftJoystickConfig.presetId
                          : 'custom'
                      }
                      onChange={(e) => {
                        const val = e.target.value as FtJoystickPresetId;
                        if (val !== 'custom') {
                          onUiClick?.();
                          onSelectFtJoystickPreset(val);
                        }
                      }}
                      className={`flex-1 min-w-0 border border-slate-300 bg-white font-bold text-slate-800 ${
                        isTabletRemote ? 'h-9 px-2.5 rounded-lg text-xs' : 'h-6 px-1 rounded-md text-[9.5px]'
                      }`}
                    >
                      {FT_JOYSTICK_PRESETS.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.label}
                        </option>
                      ))}
                      {ftJoystickConfig?.presetId === 'custom' && (
                        <option value="custom">
                          {`自動検出 (上:${ftJoystickConfig.up} 下:${ftJoystickConfig.down} 左:${ftJoystickConfig.left} 右:${ftJoystickConfig.right})`}
                        </option>
                      )}
                    </select>
                  )}
                </div>
                {ftCalibMsg && (
                  <div
                    className={`absolute left-0 right-0 top-full mt-1 z-20 rounded bg-sky-50 border border-sky-300 font-bold text-sky-900 text-center truncate shadow-md pointer-events-none ${
                      isTabletRemote ? 'px-3 py-1 text-xs' : 'px-1.5 py-0.5 text-[9.5px]'
                    }`}
                  >
                    {ftCalibMsg}
                  </div>
                )}
              </div>
            )}

            {/* Point Name Quick Input Row */}
            {!compassOpen && onChangeRemotePointName && (
              <div
                className={`w-full flex items-center bg-white border border-slate-300 shadow-2xs shrink-0 ${
                  isTabletRemote ? 'gap-2.5 rounded-xl px-3 py-2' : 'gap-1 rounded-lg px-1.5 py-0.5'
                }`}
              >
                <span
                  className={`font-extrabold text-slate-700 whitespace-nowrap shrink-0 ${
                    isTabletRemote ? 'text-sm' : 'text-[10px]'
                  }`}
                >
                  点名
                </span>
                {onStepRemotePointName && (
                  <button
                    type="button"
                    aria-label="前の点名"
                    onClick={() => {
                      onUiClick?.();
                      onStepRemotePointName(-1);
                    }}
                    className={`bg-slate-100 hover:bg-slate-200 active:bg-amber-200 border border-slate-300 flex items-center justify-center text-slate-900 shrink-0 ${
                      isTabletRemote ? 'w-11 h-11 rounded-lg' : 'w-6 h-6 rounded-md'
                    }`}
                  >
                    <Minus className={isTabletRemote ? 'w-5 h-5' : 'w-3 h-3'} />
                  </button>
                )}
                <input
                  type="text"
                  aria-label="観測点名"
                  value={remotePointName ?? ''}
                  onChange={(e) => onChangeRemotePointName(e.target.value)}
                  placeholder="P101"
                  className={`flex-1 min-w-0 border font-mono font-extrabold text-center tabular-nums focus:outline-none focus:ring-2 focus:ring-[#CA8A04] ${
                    isTabletRemote ? 'h-11 px-3 rounded-lg text-lg' : 'h-6 px-1.5 rounded-md text-xs'
                  } ${
                    remotePointNameDuplicate
                      ? 'bg-amber-50 border-amber-500 text-amber-950'
                      : 'bg-slate-50 border-slate-300 text-slate-950'
                  }`}
                />
                {remotePointNameDuplicate && (
                  <span
                    className={`font-extrabold text-amber-800 bg-amber-100 border border-amber-400 rounded whitespace-nowrap shrink-0 ${
                      isTabletRemote ? 'text-xs px-2 py-1' : 'text-[9px] px-1 py-0.5'
                    }`}
                  >
                    重複
                  </span>
                )}
                {onStepRemotePointName && (
                  <button
                    type="button"
                    aria-label="次の点名"
                    onClick={() => {
                      onUiClick?.();
                      onStepRemotePointName(1);
                    }}
                    className={`bg-slate-100 hover:bg-slate-200 active:bg-amber-200 border border-slate-300 flex items-center justify-center text-slate-900 shrink-0 ${
                      isTabletRemote ? 'w-11 h-11 rounded-lg' : 'w-6 h-6 rounded-md'
                    }`}
                  >
                    <Plus className={isTabletRemote ? 'w-5 h-5' : 'w-3 h-3'} />
                  </button>
                )}
              </div>
            )}

            {/* Quick Instrument Controls: プリズム切替 · 自動追尾 · 測距モード */}
            <div className={`w-full grid grid-cols-3 shrink-0 ${isTabletRemote ? 'gap-2.5' : 'gap-1'}`}>
              {/* 1. プリズム切替 */}
              <button
                type="button"
                onClick={() => {
                  onUiClick?.();
                  endWedgeHold();
                  setRemoteHtDraft(ht.toFixed(3));
                  setRemoteSubSheet((s) => (s === 'prism' ? null : 'prism'));
                }}
                aria-expanded={remoteSubSheet === 'prism'}
                className={`border flex items-center justify-center transition-colors shadow-2xs ${
                  isTabletRemote
                    ? 'min-h-[64px] px-2.5 py-2 rounded-xl gap-2'
                    : 'min-h-[34px] px-1 py-0.5 rounded-lg gap-1'
                } ${
                  selectedPrism.kind === 'nonprism'
                    ? 'bg-red-50 border-red-400 text-red-950'
                    : remoteSubSheet === 'prism'
                    ? 'bg-[#FEF08A] border-[#CA8A04] text-slate-950'
                    : 'bg-white hover:bg-amber-50 border-slate-300 text-slate-950'
                }`}
              >
                {selectedPrism.kind === 'nonprism' ? (
                  <DockIconNonPrism className={isTabletRemote ? 'w-5 h-5 shrink-0' : 'w-3 h-3 shrink-0'} />
                ) : selectedPrism.kind === 'sheet' ? (
                  <DockIconSheet className={isTabletRemote ? 'w-5 h-5 shrink-0' : 'w-3 h-3 shrink-0'} />
                ) : (
                  <DockIconPrism className={isTabletRemote ? 'w-5 h-5 shrink-0' : 'w-3 h-3 shrink-0'} />
                )}
                <div className="min-w-0 text-left leading-tight">
                  <div className={`font-extrabold truncate ${isTabletRemote ? 'text-[13px]' : 'text-[10px]'}`}>
                    {selectedTargetLabel.kindLabel}
                  </div>
                  <div
                    className={`font-mono font-bold text-slate-600 truncate tabular-nums ${
                      isTabletRemote ? 'text-[11px] mt-0.5' : 'text-[8.5px]'
                    }`}
                  >
                    {selectedTargetLabel.constLabel}·{htUnset ? '--' : `${ht.toFixed(2)}m`}
                  </div>
                </div>
              </button>

              {/* 2. 自動追尾 ON/OFF */}
              <button
                type="button"
                onClick={() => {
                  onUiClick?.();
                  setRemoteSubSheet(null);
                  onSetTrackingMode(isAutoLock ? 'MANUAL' : 'AUTOLOCK');
                }}
                className={`border flex items-center justify-center transition-colors shadow-2xs ${
                  isTabletRemote
                    ? 'min-h-[64px] px-2.5 py-2 rounded-xl gap-2'
                    : 'min-h-[34px] px-1 py-0.5 rounded-lg gap-1'
                } ${
                  isLocked
                    ? 'bg-emerald-50 border-emerald-500 text-emerald-950'
                    : isAutoLock
                    ? 'bg-[#FEF9C3] border-[#CA8A04] text-slate-950'
                    : 'bg-white hover:bg-slate-50 border-slate-300 text-slate-700'
                }`}
              >
                <div className="relative shrink-0">
                  <HwIconAutoLock
                    className={`${isTabletRemote ? 'w-5 h-5' : 'w-3 h-3'} ${isAutoLock ? '' : 'opacity-60'}`}
                  />
                  <span
                    className={`absolute -right-0.5 -bottom-0.5 rounded-full border border-white ${
                      isTabletRemote ? 'w-2.5 h-2.5' : 'w-1.5 h-1.5'
                    } ${
                      isLocked
                        ? 'bg-emerald-500'
                        : isAutoLock
                        ? 'bg-amber-500'
                        : 'bg-slate-400'
                    }`}
                  />
                </div>
                <div className="min-w-0 text-left leading-tight">
                  <div className={`font-extrabold truncate ${isTabletRemote ? 'text-[13px]' : 'text-[10px]'}`}>
                    自動追尾
                  </div>
                  <div
                    className={`font-extrabold truncate ${
                      isTabletRemote ? 'text-[11px] mt-0.5' : 'text-[8.5px]'
                    }`}
                  >
                    {isLocked ? 'ロック○' : isAutoLock ? 'ON' : '手動'}
                  </div>
                </div>
              </button>

              {/* 3. 測距モード切替 */}
              <button
                type="button"
                onClick={() => {
                  onUiClick?.();
                  endWedgeHold();
                  setRemoteSubSheet((s) => (s === 'edm' ? null : 'edm'));
                }}
                aria-expanded={remoteSubSheet === 'edm'}
                className={`border flex items-center justify-center transition-colors shadow-2xs ${
                  isTabletRemote
                    ? 'min-h-[64px] px-2.5 py-2 rounded-xl gap-2'
                    : 'min-h-[34px] px-1 py-0.5 rounded-lg gap-1'
                } ${
                  telemetry.edmMode === 'DR'
                    ? 'bg-red-50 border-red-400 text-red-950'
                    : remoteSubSheet === 'edm'
                    ? 'bg-[#FEF08A] border-[#CA8A04] text-slate-950'
                    : 'bg-white hover:bg-amber-50 border-slate-300 text-slate-950'
                }`}
              >
                <HwIconEdmMode
                  className={isTabletRemote ? 'w-5 h-5 shrink-0' : 'w-3 h-3 shrink-0'}
                  isNonPrism={telemetry.edmMode === 'DR'}
                />
                <div className="min-w-0 text-left leading-tight">
                  <div className={`font-extrabold truncate ${isTabletRemote ? 'text-[13px]' : 'text-[10px]'}`}>
                    {edmShortName}
                  </div>
                  <div
                    className={`font-mono font-black truncate ${
                      isTabletRemote ? 'text-[11px] mt-0.5' : 'text-[8.5px]'
                    }`}
                  >
                    <span
                      className={`px-1 rounded ${
                        telemetry.edmMode === 'DR'
                          ? 'bg-red-600 text-white'
                          : telemetry.edmMode === 'TRK'
                          ? 'bg-sky-600 text-white'
                          : telemetry.edmMode === 'FSTD'
                          ? 'bg-amber-500 text-slate-950'
                          : 'bg-emerald-600 text-white'
                      }`}
                    >
                      {telemetry.edmMode}
                    </span>
                  </div>
                </div>
              </button>
            </div>
            </div>

            {compassOpen ? (
              <div
                className={`w-full rounded-2xl bg-white border-2 border-[#EAB308] space-y-2.5 shadow-sm text-xs ${
                  isTabletRemote ? 'max-w-xl p-5' : 'max-w-sm p-3'
                }`}
              >
                {compassPermState === 'prompt' && (
                  <button
                    type="button"
                    onClick={handleRequestCompassPermission}
                    className="w-full min-h-[44px] rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-extrabold text-xs flex items-center justify-center gap-1.5"
                  >
                    <Compass className="w-4 h-4" />
                    <span>スマホのコンパスセンサーを許可する</span>
                  </button>
                )}

                {/* Visual Compass Dial */}
                <div className="flex items-center gap-3">
                  <div className="relative w-[132px] h-[132px] shrink-0">
                    <svg viewBox="0 0 140 140" className="w-full h-full">
                      <circle cx="70" cy="70" r="64" fill="#FFFBEB" stroke="#CA8A04" strokeWidth="2.5" />
                      <circle cx="70" cy="70" r="48" fill="#FFFFFF" stroke="#E2E8F0" strokeWidth="1.2" />
                      {/* Cardinal marks */}
                      <text x="70" y="17" textAnchor="middle" fontSize="11" fontWeight="900" fill="#DC2626">
                        N
                      </text>
                      <text x="125" y="74" textAnchor="middle" fontSize="10" fontWeight="800" fill="#475569">
                        E
                      </text>
                      <text x="70" y="131" textAnchor="middle" fontSize="10" fontWeight="800" fill="#475569">
                        S
                      </text>
                      <text x="15" y="74" textAnchor="middle" fontSize="10" fontWeight="800" fill="#475569">
                        W
                      </text>

                      {/* Current TS Direction (amber dashed line + prism icon) */}
                      <g transform={`rotate(${currentWorldAzDeg} 70 70)`}>
                        <line
                          x1="70"
                          y1="70"
                          x2="70"
                          y2="24"
                          stroke="#D97706"
                          strokeWidth="2.5"
                          strokeDasharray="4 2.5"
                          strokeLinecap="round"
                        />
                        <circle cx="70" cy="24" r="4" fill="#FACC15" stroke="#92400E" strokeWidth="1.5" />
                      </g>

                      {/* Target TS Slew Azimuth (solid red/orange arrow) */}
                      <g transform={`rotate(${targetWorldAzDeg} 70 70)`}>
                        <line
                          x1="70"
                          y1="70"
                          x2="70"
                          y2="22"
                          stroke="#DC2626"
                          strokeWidth="3"
                          strokeLinecap="round"
                        />
                        <polygon points="70,14 75.5,25 64.5,25" fill="#DC2626" />
                      </g>

                      {/* Phone Heading Arrow (sky-blue needle) */}
                      <g transform={`rotate(${effectivePhoneHeadingDeg} 70 70)`}>
                        <line
                          x1="70"
                          y1="70"
                          x2="70"
                          y2="34"
                          stroke="#0284C7"
                          strokeWidth="3"
                          strokeLinecap="round"
                        />
                        <polygon points="70,27 74.5,36 65.5,36" fill="#0284C7" />
                      </g>
                      <circle cx="70" cy="70" r="5" fill="#0F172A" stroke="#FFFFFF" strokeWidth="1.5" />
                    </svg>
                  </div>

                  <div className="flex-1 min-w-0 space-y-1.5 font-mono tabular-nums text-[11px]">
                    <div className="flex items-center justify-between border-b border-amber-100 pb-1">
                      <span className="font-sans font-bold text-sky-800">スマホ方位</span>
                      <span className="text-sm font-extrabold text-sky-900">
                        {effectivePhoneHeadingDeg.toFixed(1)}°
                      </span>
                    </div>
                    <div className="flex items-center justify-between border-b border-amber-100 pb-1">
                      <span className="font-sans font-bold text-red-700">旋回目標HA</span>
                      <span className="text-sm font-extrabold text-red-700">
                        {((targetCompassHaRad * 180) / Math.PI).toFixed(1)}°
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="font-sans font-bold text-amber-800">現在TS方位</span>
                      <span className="font-extrabold text-slate-800">
                        {currentWorldAzDeg.toFixed(1)}°
                      </span>
                    </div>
                    <div className="text-[10px] font-sans font-bold text-slate-500 flex flex-wrap gap-x-2">
                      <span className="text-sky-700">■スマホ</span>
                      <span className="text-red-600">▲旋回先</span>
                      <span className="text-amber-700">●現在TS</span>
                    </div>
                  </div>
                </div>

                {/* Aiming Mode: Mirror side vs TS side */}
                <div className="space-y-1">
                  <div className="text-[10.5px] font-bold text-slate-600">スマホの向け方</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        onUiClick?.();
                        setCompassAimMode('toward_ts');
                      }}
                      className={`min-h-[38px] px-2 rounded-lg border text-[11px] font-extrabold ${
                        compassAimMode === 'toward_ts'
                          ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                          : 'bg-slate-50 border-slate-300 text-slate-700'
                      }`}
                    >
                      ミラー側 (+180°)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onUiClick?.();
                        setCompassAimMode('same_dir');
                      }}
                      className={`min-h-[38px] px-2 rounded-lg border text-[11px] font-extrabold ${
                        compassAimMode === 'same_dir'
                          ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                          : 'bg-slate-50 border-slate-300 text-slate-700'
                      }`}
                    >
                      TS側 (0°)
                    </button>
                  </div>
                </div>

                {/* Calibration Row */}
                <div className="rounded-xl bg-amber-50/70 border border-amber-200 p-2 space-y-1.5">
                  <div className="flex items-center justify-between text-[10.5px]">
                    <span className="font-bold text-slate-700">
                      方位補正 ({stationOriented ? '座標北基準' : '任意基準'})
                    </span>
                    <span className="font-mono font-extrabold text-[#92400E]">
                      {compassOffsetDeg >= 0
                        ? `+${compassOffsetDeg.toFixed(1)}°`
                        : `${compassOffsetDeg.toFixed(1)}°`}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleCalibrateCompassOffset}
                      className="flex-1 min-h-[34px] px-2 rounded-lg bg-white hover:bg-amber-100 border border-amber-300 text-[11px] font-extrabold text-slate-900"
                    >
                      現在TS向きで基準補正
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onUiClick?.();
                        saveCompassOffset(0);
                      }}
                      aria-label="方位補正を0にリセット"
                      className="min-h-[34px] px-2.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-[11px] font-bold text-slate-700 flex items-center gap-1"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>0°</span>
                    </button>
                  </div>
                </div>

                {/* VA & Search Options */}
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <label className="flex items-center gap-1.5 font-bold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={compassKeepVa}
                      onChange={(e) => setCompassKeepVa(e.target.checked)}
                      className="w-4 h-4 accent-[#CA8A04]"
                    />
                    <span>現在鉛直角を維持</span>
                  </label>
                  {telemetry.edmMode !== 'DR' && (
                    <label className="flex items-center gap-1.5 font-bold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={compassSearchAfter}
                        onChange={(e) => setCompassSearchAfter(e.target.checked)}
                        className="w-4 h-4 accent-[#CA8A04]"
                      />
                      <span>旋回後サーチ</span>
                    </label>
                  )}
                </div>

                {/* Manual fallback slider shown only when no live hardware compass event has arrived */}
                {compassHeadingDeg === null ? (
                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-2 space-y-1">
                    <div className="flex items-center justify-between text-[10.5px] font-bold text-slate-600">
                      <span>コンパス待機中 (テスト方位入力可)</span>
                      <span className="font-mono text-slate-900">{compassTestDeg}°</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={359}
                      value={compassTestDeg}
                      onChange={(e) => setCompassTestDeg(Number(e.target.value))}
                      className="w-full accent-[#CA8A04]"
                    />
                  </div>
                ) : (
                  <div className="text-[10.5px] font-bold text-emerald-700 text-center">
                    電子コンパス受信中 ({compassAbsolute ? '真北/磁北絶対角' : '相対角'})
                  </div>
                )}

                {compassStatusMsg && (
                  <div className="px-2.5 py-1.5 rounded-lg bg-emerald-50 border border-emerald-300 text-[11px] font-bold text-emerald-900 text-center">
                    {compassStatusMsg}
                  </div>
                )}

                <button
                  type="button"
                  disabled={compassSlewing || telemetry.isSlewing}
                  onClick={handleExecuteCompassSlew}
                  className="w-full min-h-[46px] rounded-xl bg-[#FACC15] hover:bg-[#EAB308] active:bg-[#CA8A04] disabled:opacity-55 border-2 border-[#CA8A04] text-slate-950 font-extrabold text-sm flex items-center justify-center gap-2 shadow-sm"
                >
                  <Compass className="w-5 h-5" />
                  <span>
                    {compassSlewing || telemetry.isSlewing
                      ? '旋回中...'
                      : compassSearchAfter && telemetry.edmMode !== 'DR'
                      ? 'スマホ方向へ旋回＋サーチ'
                      : 'TSをスマホ方向へ旋回'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onUiClick?.();
                    setCompassOpen(false);
                  }}
                  className="w-full min-h-[38px] rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 font-extrabold text-xs flex items-center justify-center gap-1.5"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>リモコンに戻る</span>
                </button>
              </div>
            ) : (
            <>
            <div
              className={
                isTabletLandscape
                  ? 'w-full h-[min(66dvh,480px)] min-h-[260px] [container-type:size] flex items-center justify-center touch-none select-none col-start-2 row-start-1 row-span-2'
                  : isTabletPortrait
                  ? 'flex-1 min-h-[280px] w-full [container-type:size] flex items-center justify-center touch-none select-none py-1'
                  : 'flex-1 min-h-[210px] w-full max-w-sm [container-type:size] flex items-end justify-center touch-none select-none'
              }
              onContextMenu={(e) => e.preventDefault()}
            >
            <div
              className={`relative select-none shrink-0 touch-none ${
                isTabletLandscape
                  ? 'w-[min(96cqw,96cqh,480px)] h-[min(96cqw,96cqh,480px)]'
                  : isTabletPortrait
                  ? 'w-[min(92cqw,96cqh,500px)] h-[min(92cqw,96cqh,500px)]'
                  : 'w-[min(94cqw,99cqh,348px)] h-[min(94cqw,99cqh,348px)]'
              }`}
            >
              {justCaughtPrism && (
                <div
                  role="status"
                  className="pointer-events-none absolute -top-1 left-1/2 -translate-x-1/2 z-20 px-2.5 py-0.5 rounded-full bg-emerald-600 text-white border border-emerald-800 shadow-md flex items-center gap-1 text-[10px] font-black whitespace-nowrap"
                >
                  <CheckCircle2 className="w-3 h-3 shrink-0" />
                  <span>プリズムをキャッチ！（ロック中）</span>
                </div>
              )}

              {/* 4 Corner Diagonal Slew Buttons (uses active 標準 / 高速 stage) */}
              {(
                [
                  {key: 'diag-ul', label: '左上旋回', pos: 'top-0 left-0', ha: -diagHa, va: -diagVa, sHa: -diagStepHa, sVa: -diagStepVa, Icon: ArrowUpLeft},
                  {key: 'diag-ur', label: '右上旋回', pos: 'top-0 right-0', ha: diagHa, va: -diagVa, sHa: diagStepHa, sVa: -diagStepVa, Icon: ArrowUpRight},
                  {key: 'diag-dl', label: '左下旋回', pos: 'bottom-0 left-0', ha: -diagHa, va: diagVa, sHa: -diagStepHa, sVa: diagStepVa, Icon: ArrowDownLeft},
                  {key: 'diag-dr', label: '右下旋回', pos: 'bottom-0 right-0', ha: diagHa, va: diagVa, sHa: diagStepHa, sVa: diagStepVa, Icon: ArrowDownRight},
                ] as const
              ).map(({key, label, pos, ha, va, sHa, sVa, Icon}) => {
                const isActive = activeWedgeKey === key;
                return (
                  <button
                    key={key}
                    type="button"
                    aria-label={label}
                    onPointerDown={(e) => {
                      e.preventDefault();
                      try {
                        e.currentTarget.setPointerCapture?.(e.pointerId);
                      } catch {
                        // ignore on WebViews that reject pointer capture
                      }
                      startWedgeHold(key, diagStage, ha, va, sHa, sVa, e.pointerId);
                    }}
                    onPointerUp={(e) => endWedgeHold(e.pointerId)}
                    onPointerCancel={(e) => endWedgeHold(e.pointerId)}
                    onContextMenu={(e) => e.preventDefault()}
                    className={`absolute ${pos} z-10 border-2 flex items-center justify-center shadow-sm transition-colors touch-none select-none ${
                      isTabletRemote ? 'w-14 h-14 rounded-2xl' : 'w-11 h-11 rounded-xl'
                    } ${
                      isActive
                        ? diagStage === 'high'
                          ? 'bg-orange-600 border-orange-800 text-white'
                          : 'bg-[#F59E0B] border-[#78350F] text-slate-950'
                        : diagStage === 'high'
                        ? 'bg-amber-100 hover:bg-amber-200 border-orange-500 text-orange-950'
                        : 'bg-[#FEF9C3] hover:bg-[#FEF08A] border-[#B45309] text-slate-950'
                    }`}
                  >
                    <Icon
                      className={`${isTabletRemote ? 'w-6 h-6' : 'w-5 h-5'} pointer-events-none`}
                      strokeWidth={2.6}
                    />
                  </button>
                );
              })}
              <svg
                viewBox="0 0 300 300"
                className="w-full h-full drop-shadow-md touch-none select-none"
                onPointerUp={(e) => endWedgeHold(e.pointerId)}
                onPointerCancel={(e) => endWedgeHold(e.pointerId)}
                onContextMenu={(e) => e.preventDefault()}
              >
                <defs>
                  <linearGradient id="dialOuterGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={highSpeedEnabled ? '#FBBF24' : '#FDE047'} />
                    <stop offset="100%" stopColor={highSpeedEnabled ? '#F59E0B' : '#FACC15'} />
                  </linearGradient>
                  <linearGradient id="dialInnerGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#FFFFFF" />
                    <stop offset="100%" stopColor="#FEF9C3" />
                  </linearGradient>
                </defs>

                {/* Bright Trimble Yellow Outer Bezel with Compass Tick Marks */}
                <circle cx="150" cy="150" r="146" fill="#FFFFFF" stroke="#CA8A04" strokeWidth="2.8" />
                {Array.from({length: 24}).map((_, idx) => {
                  const ang = (idx * 15 * Math.PI) / 180;
                  const r1 = idx % 6 === 0 ? 138 : 140.5;
                  const r2 = 144;
                  return (
                    <line
                      key={idx}
                      x1={150 + Math.cos(ang) * r1}
                      y1={150 + Math.sin(ang) * r1}
                      x2={150 + Math.cos(ang) * r2}
                      y2={150 + Math.sin(ang) * r2}
                      stroke={idx % 6 === 0 ? '#78350F' : '#94A3B8'}
                      strokeWidth={idx % 6 === 0 ? '2.2' : '1.1'}
                    />
                  );
                })}

                {/* 2-Type Concentric Annular Wedges: Outer (標準 / 高速時40°/s: 84..138), Inner (微動: 42..84) */}
                {(
                  [
                    {
                      dir: 'up',
                      startDeg: 225,
                      endDeg: 315,
                      outer: {ha: 0, va: -dialRates.outerVa, sHa: 0, sVa: -dialRates.outerStepVa},
                      fine: {ha: 0, va: -dialRates.fineVa, sHa: 0, sVa: -0.2},
                    },
                    {
                      dir: 'right',
                      startDeg: -45,
                      endDeg: 45,
                      outer: {ha: dialRates.outerHa, va: 0, sHa: dialRates.outerStepHa, sVa: 0},
                      fine: {ha: dialRates.fineHa, va: 0, sHa: 0.2, sVa: 0},
                    },
                    {
                      dir: 'down',
                      startDeg: 45,
                      endDeg: 135,
                      outer: {ha: 0, va: dialRates.outerVa, sHa: 0, sVa: dialRates.outerStepVa},
                      fine: {ha: 0, va: dialRates.fineVa, sHa: 0, sVa: 0.2},
                    },
                    {
                      dir: 'left',
                      startDeg: 135,
                      endDeg: 225,
                      outer: {ha: -dialRates.outerHa, va: 0, sHa: -dialRates.outerStepHa, sVa: 0},
                      fine: {ha: -dialRates.fineHa, va: 0, sHa: -0.2, sVa: 0},
                    },
                  ] as const
                ).map((sector) => {
                  const outerKey = `${sector.dir}-outer`;
                  const fineKey = `${sector.dir}-fine`;
                  const outerStage = highSpeedEnabled ? 'high' : 'standard';
                  return (
                    <g key={sector.dir}>
                      {/* Outer Ring: 標準 (高速チェック時は高速) */}
                      <path
                        d={annularWedgePath(150, 150, 84, 138, sector.startDeg, sector.endDeg)}
                        fill={activeWedgeKey === outerKey ? '#F59E0B' : 'url(#dialOuterGrad)'}
                        stroke={highSpeedEnabled ? '#78350F' : '#92400E'}
                        strokeWidth={highSpeedEnabled ? '2.6' : '2.1'}
                        className="cursor-pointer hover:opacity-95 touch-none select-none"
                        onPointerDown={(e) => {
                          e.preventDefault();
                          try {
                            e.currentTarget.setPointerCapture?.(e.pointerId);
                          } catch {
                            // ignore on WebViews that reject SVGElement pointer capture
                          }
                          startWedgeHold(
                            outerKey,
                            outerStage,
                            sector.outer.ha,
                            sector.outer.va,
                            sector.outer.sHa,
                            sector.outer.sVa,
                            e.pointerId
                          );
                        }}
                        onPointerUp={(e) => endWedgeHold(e.pointerId)}
                        onPointerCancel={(e) => endWedgeHold(e.pointerId)}
                        onContextMenu={(e) => e.preventDefault()}
                      />
                      {/* Inner Ring: 微動 */}
                      <path
                        d={annularWedgePath(150, 150, 42, 84, sector.startDeg, sector.endDeg)}
                        fill={activeWedgeKey === fineKey ? '#FEF08A' : 'url(#dialInnerGrad)'}
                        stroke="#CA8A04"
                        strokeWidth="2.0"
                        className="cursor-pointer hover:opacity-95 touch-none select-none"
                        onPointerDown={(e) => {
                          e.preventDefault();
                          try {
                            e.currentTarget.setPointerCapture?.(e.pointerId);
                          } catch {
                            // ignore on WebViews that reject SVGElement pointer capture
                          }
                          startWedgeHold(
                            fineKey,
                            'fine',
                            sector.fine.ha,
                            sector.fine.va,
                            sector.fine.sHa,
                            sector.fine.sVa,
                            e.pointerId
                          );
                        }}
                        onPointerUp={(e) => endWedgeHold(e.pointerId)}
                        onPointerCancel={(e) => endWedgeHold(e.pointerId)}
                        onContextMenu={(e) => e.preventDefault()}
                      />
                    </g>
                  );
                })}

                {/* High-Contrast 2-Stage Chevrons: Outer(標準 2本 / 高速チェック時 3本) · Inner(微動 1本) */}
                <g
                  fill="none"
                  stroke="#0F172A"
                  strokeWidth="2.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="pointer-events-none"
                >
                  {/* Up: Outer (2 or 3), Inner (1) */}
                  {highSpeedEnabled && <polyline points="140,26 150,19 160,26" />}
                  <polyline points="140,36 150,29 160,36" />
                  <polyline points="140,46 150,39 160,46" />
                  <polyline points="143,91 150,83 157,91" />

                  {/* Down: Outer (2 or 3), Inner (1) */}
                  {highSpeedEnabled && <polyline points="140,274 150,281 160,274" />}
                  <polyline points="140,264 150,271 160,264" />
                  <polyline points="140,254 150,261 160,254" />
                  <polyline points="143,209 150,217 157,209" />

                  {/* Left: Outer (2 or 3), Inner (1) */}
                  {highSpeedEnabled && <polyline points="26,140 19,150 26,160" />}
                  <polyline points="36,140 29,150 36,160" />
                  <polyline points="46,140 39,150 46,160" />
                  <polyline points="91,143 83,150 91,157" />

                  {/* Right: Outer (2 or 3), Inner (1) */}
                  {highSpeedEnabled && <polyline points="274,140 281,150 274,160" />}
                  <polyline points="264,140 271,150 264,160" />
                  <polyline points="254,140 261,150 254,160" />
                  <polyline points="209,143 217,150 209,157" />
                </g>

                {/* Center Circle: サーチ / 探索中(タップで中止) / プリズムキャッチ状態 */}
                <circle
                  cx="150"
                  cy="150"
                  r="40"
                  fill={
                    telemetry.isSearching
                      ? '#DC2626'
                      : justCaughtPrism
                      ? '#10B981'
                      : isLocked
                      ? '#ECFDF5'
                      : '#FFFFFF'
                  }
                  stroke={telemetry.isSearching ? '#7F1D1D' : isLocked ? '#059669' : '#B45309'}
                  strokeWidth={justCaughtPrism || telemetry.isSearching ? '4' : '3'}
                  className="cursor-pointer hover:opacity-95 active:opacity-85"
                  onClick={() => {
                    onUiClick?.();
                    if (telemetry.isSearching) {
                      if (onCancelSearch) {
                        onCancelSearch();
                      } else {
                        onStopServo?.();
                      }
                    } else {
                      onSearchPrism();
                    }
                  }}
                />
                <circle
                  cx="150"
                  cy="150"
                  r="34"
                  fill="none"
                  stroke={
                    telemetry.isSearching || justCaughtPrism
                      ? '#FFFFFF'
                      : isLocked
                      ? '#10B981'
                      : '#CA8A04'
                  }
                  strokeOpacity={telemetry.isSearching || justCaughtPrism ? '0.8' : '0.45'}
                  strokeWidth={telemetry.isSearching || justCaughtPrism ? '2' : '1.2'}
                  className="pointer-events-none"
                />
                {telemetry.isSearching ? (
                  <>
                    <text
                      x="150"
                      y="147"
                      textAnchor="middle"
                      fontSize="13.5"
                      fontWeight="900"
                      fill="#FFFFFF"
                      className="pointer-events-none"
                    >
                      中止
                    </text>
                    <text
                      x="150"
                      y="162"
                      textAnchor="middle"
                      fontSize="9.5"
                      fontWeight="800"
                      fill="#FEE2E2"
                      className="pointer-events-none"
                    >
                      探索中...
                    </text>
                  </>
                ) : isLocked ? (
                  <>
                    <text
                      x="150"
                      y="148"
                      textAnchor="middle"
                      fontSize="13.5"
                      fontWeight="900"
                      fill={justCaughtPrism ? '#FFFFFF' : '#065F46'}
                      className="pointer-events-none"
                    >
                      {justCaughtPrism ? 'キャッチ!' : 'ロック○'}
                    </text>
                    <text
                      x="150"
                      y="163"
                      textAnchor="middle"
                      fontSize="9.5"
                      fontWeight="800"
                      fill={justCaughtPrism ? '#D1FAE5' : '#047857'}
                      className="pointer-events-none"
                    >
                      再サーチ
                    </text>
                  </>
                ) : (
                  <text
                    x="150"
                    y="155"
                    textAnchor="middle"
                    fontSize="15.5"
                    fontWeight="900"
                    fill="#0F172A"
                    className="pointer-events-none"
                  >
                    サーチ
                  </text>
                )}
              </svg>
            </div>
            </div>

            {/* Speed & Quick Step Controls Group (left-lower column in tablet landscape) */}
            <div
              className={
                isTabletLandscape
                  ? 'w-full flex flex-col gap-2.5 col-start-1 row-start-2 self-start shrink-0 bg-white/80 rounded-2xl border border-amber-200/90 p-3.5 shadow-2xs'
                  : isTabletPortrait
                  ? 'w-full flex flex-col gap-2.5 shrink-0'
                  : 'w-full max-w-sm flex flex-col gap-1 shrink-0'
              }
            >
            {/* Combined 高速モード Toggle + Active Jog Indicator + Stop/Cancel Button */}
            <div className={`w-full flex items-center shrink-0 ${isTabletRemote ? 'gap-2.5' : 'gap-1 pt-0.5'}`}>
              {activeJogStage ? (
                <span
                  className={`flex-1 min-w-0 border font-extrabold inline-flex items-center justify-center truncate ${
                    isTabletRemote ? 'h-12 px-3 rounded-xl text-sm' : 'h-7 px-2 rounded-lg text-[10.5px]'
                  } ${
                    activeJogStage === 'high'
                      ? 'bg-orange-500 border-orange-700 text-white'
                      : 'bg-[#FACC15] border-[#B45309] text-slate-950'
                  }`}
                >
                  {activeJogStage === 'high'
                    ? `高速旋回中 (${fmtRate(dialRates.outerHa)}°/s)`
                    : activeJogStage === 'standard'
                    ? `標準旋回中 (${fmtRate(dialRates.outerHa)}°/s)`
                    : `微動旋回中 (${fmtRate(dialRates.fineHa)}°/s)`}
                </span>
              ) : (
                <button
                  type="button"
                  aria-pressed={highSpeedEnabled}
                  onClick={() => toggleHighSpeed(!highSpeedEnabled)}
                  className={`flex-1 min-w-0 border font-extrabold flex items-center justify-center cursor-pointer select-none transition-colors ${
                    isTabletRemote
                      ? 'h-12 px-4 rounded-xl text-sm gap-1.5'
                      : 'h-7 px-2 rounded-lg text-[10.5px] gap-1'
                  } ${
                    highSpeedEnabled
                      ? 'bg-orange-600 border-orange-800 text-white shadow-2xs'
                      : 'bg-white border-slate-300 text-slate-800 hover:bg-orange-50'
                  }`}
                >
                  <Zap
                    className={`${isTabletRemote ? 'w-4 h-4' : 'w-3 h-3'} shrink-0 ${
                      highSpeedEnabled ? 'fill-current' : ''
                    }`}
                  />
                  <span className="whitespace-nowrap">
                    高速 {highSpeedEnabled ? 'ON' : 'OFF'}
                  </span>
                  <span
                    className={`font-mono opacity-85 tabular-nums truncate ${
                      isTabletRemote ? 'text-xs' : 'text-[9.5px]'
                    }`}
                  >
                    (外:{fmtRate(dialRates.outerHa)}° 内:{fmtRate(dialRates.fineHa)}°)
                  </span>
                </button>
              )}
              {(onStopServo || (telemetry.isSearching && onCancelSearch)) && (
                <button
                  type="button"
                  onClick={() => {
                    onUiClick?.();
                    if (telemetry.isSearching) {
                      if (onCancelSearch) {
                        onCancelSearch();
                      } else {
                        onStopServo?.();
                      }
                      return;
                    }
                    endWedgeHold();
                    onStopServo?.();
                  }}
                  className={`bg-red-600 hover:bg-red-700 text-white font-extrabold shrink-0 whitespace-nowrap ${
                    isTabletRemote ? 'h-12 px-5 rounded-xl text-sm' : 'h-7 px-2.5 rounded-lg text-[10.5px]'
                  }`}
                >
                  {telemetry.isSearching ? 'サーチ中止' : '旋回停止'}
                </button>
              )}
            </div>

            {/* Fixed-width 4-column Quick Step Buttons */}
            <div className={`w-full grid grid-cols-4 shrink-0 ${isTabletRemote ? 'gap-2.5' : 'gap-1'}`}>
              {(highSpeedEnabled
                ? ([-90, -30, 30, 90] as const)
                : ([-45, -10, 10, 45] as const)
              ).map((deg) => (
                <button
                  key={deg}
                  type="button"
                  onClick={() => {
                    onUiClick?.();
                    const effDeg = slewPerspective === 'mirror' ? -deg : deg;
                    onJogServo(effDeg, 0);
                  }}
                  className={`bg-slate-800 hover:bg-slate-700 active:bg-[#CA8A04] text-white font-mono font-bold touch-manipulation ${
                    isTabletRemote ? 'h-12 rounded-xl text-sm' : 'h-7 rounded-md text-[10.5px]'
                  }`}
                >
                  {deg < 0 ? `◀ ${Math.abs(deg)}°` : `${deg}° ▶`}
                </button>
              ))}
            </div>
            </div>
            </>
            )}
          </div>

          {/* Compact Bottom Remote Bar (設定 · 小型ガイド · 小型レーザー · ワイド観測/中止) */}
          <div
            className={`bg-white border-t-2 border-[#EAB308] pb-safe shrink-0 ${
              isTabletLandscape ? 'px-6 py-2' : isTabletPortrait ? 'px-5 py-2.5' : 'px-2 py-1'
            }`}
          >
            <div
              className={`w-full mx-auto flex items-center ${
                isTabletLandscape
                  ? 'max-w-6xl gap-3'
                  : isTabletPortrait
                  ? 'max-w-3xl gap-3'
                  : 'max-w-sm gap-1'
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  setRemoteSubSheet(null);
                  openModal('obs_cfg', true);
                }}
                className={`bg-white hover:bg-amber-50 border border-slate-300 text-slate-900 flex flex-col items-center justify-center gap-0.5 shrink-0 ${
                  isTabletRemote ? 'w-24 h-14 rounded-xl' : 'w-10 h-10 rounded-lg'
                }`}
              >
                <HwIconObsSettings className={isTabletRemote ? 'w-5 h-5' : 'w-3.5 h-3.5'} />
                <span className={`font-extrabold leading-none ${isTabletRemote ? 'text-[11px]' : 'text-[8.5px]'}`}>
                  設定
                </span>
              </button>
              <button
                type="button"
                aria-pressed={telemetry.tracklight}
                onClick={() => {
                  onUiClick?.();
                  onToggleTracklight();
                }}
                className={`flex flex-col items-center justify-center gap-0.5 border shrink-0 transition-colors ${
                  isTabletRemote ? 'w-24 h-14 rounded-xl' : 'w-12 h-10 rounded-lg'
                } ${
                  telemetry.tracklight
                    ? 'bg-emerald-100 border-emerald-600 text-emerald-950'
                    : 'bg-slate-50 hover:bg-amber-50 border-slate-300 text-slate-700'
                }`}
              >
                <DockIconTracklight className={isTabletRemote ? 'w-4 h-4' : 'w-3 h-3'} />
                <span
                  className={`font-extrabold leading-none whitespace-nowrap ${
                    isTabletRemote ? 'text-[11px]' : 'text-[8px]'
                  }`}
                >
                  ガイド
                </span>
                <span
                  className={`font-mono font-black leading-none ${
                    isTabletRemote ? 'text-[10px]' : 'text-[7.5px]'
                  } ${
                    telemetry.tracklight ? 'text-emerald-700' : 'text-slate-500'
                  }`}
                >
                  {telemetry.tracklight ? 'ON' : 'OFF'}
                </span>
              </button>
              <button
                type="button"
                aria-pressed={telemetry.laserPointer}
                onClick={() => {
                  onUiClick?.();
                  onToggleLaserPointer();
                }}
                className={`flex flex-col items-center justify-center gap-0.5 border shrink-0 transition-colors ${
                  isTabletRemote ? 'w-24 h-14 rounded-xl' : 'w-12 h-10 rounded-lg'
                } ${
                  telemetry.laserPointer
                    ? 'bg-red-100 border-red-600 text-red-950'
                    : 'bg-slate-50 hover:bg-amber-50 border-slate-300 text-slate-700'
                }`}
              >
                <DockIconLaser className={isTabletRemote ? 'w-4 h-4' : 'w-3 h-3'} />
                <span
                  className={`font-extrabold leading-none whitespace-nowrap ${
                    isTabletRemote ? 'text-[11px]' : 'text-[8px]'
                  }`}
                >
                  レーザー
                </span>
                <span
                  className={`font-mono font-black leading-none ${
                    isTabletRemote ? 'text-[10px]' : 'text-[7.5px]'
                  } ${
                    telemetry.laserPointer ? 'text-red-700' : 'text-slate-500'
                  }`}
                >
                  {telemetry.laserPointer ? 'ON' : 'OFF'}
                </span>
              </button>
              {telemetry.isMeasuring ? (
                <button
                  type="button"
                  onClick={() => {
                    onUiClick?.();
                    onCancelMeasure?.();
                  }}
                  className={`flex-1 bg-red-600 hover:bg-red-700 active:bg-red-800 border border-red-800 text-white flex items-center justify-center shadow-xs ${
                    isTabletRemote ? 'h-14 rounded-xl gap-2' : 'h-10 rounded-lg gap-1'
                  }`}
                >
                  <X className={isTabletRemote ? 'w-5 h-5' : 'w-4 h-4'} />
                  <span className={`font-extrabold ${isTabletRemote ? 'text-base' : 'text-xs'}`}>中止</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!onObserveInRemote}
                  onClick={handleRemoteObservePress}
                  className={`flex-1 bg-[#FACC15] hover:bg-[#EAB308] active:bg-[#CA8A04] disabled:opacity-50 border-2 border-[#CA8A04] text-slate-950 flex items-center justify-center shadow-xs ${
                    isTabletRemote ? 'h-14 rounded-xl gap-2' : 'h-10 rounded-lg gap-1'
                  }`}
                >
                  <Target className={isTabletRemote ? 'w-5 h-5' : 'w-4 h-4'} />
                  <span className={`font-extrabold ${isTabletRemote ? 'text-base' : 'text-xs'}`}>
                    {remoteObserveLabel || '観測'}
                  </span>
                </button>
              )}
            </div>
          </div>

          {/* Inline Remote Sub-Sheet: プリズム / 測距モード クイック切替 */}
          {remoteSubSheet && (
            <div
              className={`absolute inset-0 z-30 bg-slate-900/40 flex items-end justify-center p-2 ${
                isTabletRemote ? 'pb-[80px]' : 'pb-[56px]'
              }`}
              onClick={() => setRemoteSubSheet(null)}
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-md md:max-w-xl rounded-2xl bg-white text-slate-950 border-2 border-[#EAB308] shadow-2xl overflow-hidden"
              >
                {remoteSubSheet === 'prism' ? (
                  <>
                    <div className="bg-[#FEF9C3] border-b border-amber-300 px-3.5 py-2 flex items-center justify-between">
                      <span className="text-xs font-extrabold text-slate-950">
                        プリズム・ターゲット切替
                      </span>
                      <button
                        type="button"
                        onClick={() => setRemoteSubSheet(null)}
                        aria-label="閉じる"
                        className="p-1 rounded hover:bg-amber-200 text-slate-800"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="p-2.5 space-y-2.5 text-xs max-h-[60dvh] overflow-y-auto">
                      <div className="grid grid-cols-2 gap-1.5">
                        {effectivePrismPresets.map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => {
                              onUiClick?.();
                              onSelectPrism(p);
                              setRemoteHtDraft(p.defaultHt.toFixed(3));
                              setRemoteSubSheet(null);
                            }}
                            className={`min-h-[46px] px-2.5 py-1.5 rounded-xl text-left font-bold border-2 flex items-center gap-2 transition-colors ${
                              selectedPrism.id === p.id
                                ? p.kind === 'nonprism'
                                  ? 'bg-red-600 border-red-700 text-white'
                                  : 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                                : 'bg-slate-50 border-slate-200 text-slate-800 hover:bg-amber-50'
                            }`}
                          >
                            {p.kind === 'nonprism' ? (
                              <DockIconNonPrism className="w-5 h-5 shrink-0" />
                            ) : p.kind === 'sheet' ? (
                              <DockIconSheet className="w-5 h-5 shrink-0" />
                            ) : (
                              <DockIconPrism className="w-5 h-5 shrink-0" />
                            )}
                            <div className="min-w-0 leading-tight">
                              <div className="text-[11px] font-extrabold truncate">{p.name}</div>
                              <div
                                className={`text-[10px] font-mono ${
                                  selectedPrism.id === p.id && p.kind === 'nonprism'
                                    ? 'text-red-100'
                                    : 'text-slate-600'
                                }`}
                              >
                                {p.constantMm > 0 ? `+${p.constantMm}` : p.constantMm}mm / HT {p.defaultHt.toFixed(2)}m
                              </div>
                            </div>
                          </button>
                        ))}
                      </div>
                      <div className="flex items-center gap-1.5 pt-1.5 border-t border-slate-200">
                        <span className="text-[11px] font-extrabold text-slate-700 whitespace-nowrap">
                          目標高 HT (m)
                        </span>
                        <input
                          type="number"
                          step="0.01"
                          value={remoteHtDraft}
                          onChange={(e) => setRemoteHtDraft(e.target.value)}
                          className="flex-1 min-w-0 h-9 px-2 rounded-lg border border-slate-300 font-mono font-bold text-right text-sm"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            onUiClick?.();
                            const nextHt = Math.max(0, parseFloat(remoteHtDraft) || 0);
                            onUpdateCustomPrismConst(selectedPrism.constantMm, nextHt, undefined, false);
                            setRemoteSubSheet(null);
                          }}
                          className="h-9 px-3 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold text-xs whitespace-nowrap"
                        >
                          HT適用
                        </button>
                      </div>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="bg-[#FEF9C3] border-b border-amber-300 px-3.5 py-2 flex items-center justify-between">
                      <span className="text-xs font-extrabold text-slate-950">
                        測距モード (EDM) 切替
                      </span>
                      <span className="text-[11px] font-mono font-extrabold text-[#92400E]">
                        現在: {telemetry.edmMode === 'DR' ? 'ノンプリ (DR)' : telemetry.edmMode}
                      </span>
                    </div>
                    <div className="p-2.5 grid grid-cols-4 gap-1.5 text-xs">
                      {(
                        [
                          {id: 'STD', label: '精密', sub: 'STD'},
                          {id: 'FSTD', label: '高速', sub: 'FSTD'},
                          {id: 'TRK', label: '連続追尾', sub: 'TRK'},
                          {id: 'DR', label: 'ノンプリ', sub: 'DR'},
                        ] as Array<{id: EdmMode; label: string; sub: string}>
                      ).map((item) => {
                        const active = telemetry.edmMode === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              onUiClick?.();
                              onSetEdmMode(item.id);
                              setRemoteSubSheet(null);
                            }}
                            className={`min-h-[54px] px-1.5 py-1.5 rounded-xl border-2 flex flex-col items-center justify-center gap-0.5 transition-colors ${
                              active
                                ? item.id === 'DR'
                                  ? 'bg-red-600 border-red-700 text-white'
                                  : 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                                : 'bg-slate-50 hover:bg-amber-50 border-slate-200 text-slate-800'
                            }`}
                          >
                            <span className="text-xs font-extrabold whitespace-nowrap leading-tight">
                              {item.label}
                            </span>
                            <span
                              className={`text-[10px] font-mono font-bold leading-none ${
                                active
                                  ? item.id === 'DR'
                                    ? 'text-red-100'
                                    : 'text-slate-800'
                                  : 'text-slate-500'
                              }`}
                            >
                              {item.sub}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Modal 2: 観測設定 (EDM / 追尾方式 / プリズム定数 / 旋回) */}
      {modal === 'obs_cfg' && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={closeObsCfg}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-sm md:max-w-xl rounded-t-2xl sm:rounded-xl bg-white text-slate-950 border border-slate-300 shadow-2xl overflow-hidden pb-safe max-h-[90dvh] flex flex-col"
          >
            <div className="bg-[#FEF9C3] text-slate-950 border-b-2 border-[#CA8A04] px-4 py-3 flex items-center justify-between">
              <span className="text-sm font-extrabold text-slate-950 tracking-tight">観測設定 (TS条件)</span>
              <button
                type="button"
                onClick={closeObsCfg}
                aria-label="閉じる"
                className="min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center text-slate-800 hover:bg-amber-200 hover:text-slate-950 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3 text-xs overflow-y-auto">
              <div>
                <div className="text-slate-900 font-extrabold mb-1.5">測距モード (EDM)</div>
                <div className="grid grid-cols-4 gap-1.5">
                  {(['STD', 'FSTD', 'TRK', 'DR'] as EdmMode[]).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => onSetEdmMode(m)}
                      className={`min-h-[40px] rounded-lg font-bold border ${
                        telemetry.edmMode === m
                          ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                          : 'bg-slate-100 border-slate-300 text-slate-700'
                      }`}
                    >
                      {m === 'DR' ? 'ノンプリ' : m}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="text-slate-600 font-bold mb-1.5">視準・追尾方式</div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => onSetTrackingMode('AUTOLOCK')}
                    className={`min-h-[40px] rounded-lg font-bold border ${
                      isAutoLock
                        ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                        : 'bg-slate-100 border-slate-300 text-slate-700'
                    }`}
                  >
                    自動追尾 (AUTOLOCK)
                  </button>
                  <button
                    type="button"
                    onClick={() => onSetTrackingMode('MANUAL')}
                    className={`min-h-[40px] rounded-lg font-bold border ${
                      !isAutoLock
                        ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                        : 'bg-slate-100 border-slate-300 text-slate-700'
                    }`}
                  >
                    手動視準 (MANUAL)
                  </button>
                </div>
              </div>

              <div>
                <div className="text-slate-600 font-bold mb-1.5">ターゲット種別・プリズム定数</div>
                <div className="grid grid-cols-2 gap-1.5">
                  {effectivePrismPresets.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        onSelectPrism(p);
                        setConstInput(String(p.constantMm));
                        setHtInput(p.defaultHt.toFixed(3));
                        setLocalHtUnset(false);
                      }}
                      className={`min-h-[42px] px-2 rounded-lg text-left font-bold border flex items-center gap-1.5 ${
                        selectedPrism.id === p.id
                          ? 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                          : 'bg-slate-50 border-slate-300 text-slate-800 hover:bg-amber-50'
                      }`}
                    >
                      {p.kind === 'nonprism' ? (
                        <DockIconNonPrism className="w-6 h-6 shrink-0" />
                      ) : p.kind === 'sheet' ? (
                        <DockIconSheet className="w-6 h-6 shrink-0" />
                      ) : (
                        <DockIconPrism className="w-6 h-6 shrink-0" />
                      )}
                      <span className="truncate">{p.name}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-slate-600 font-bold mb-1">プリズム定数 (mm)</label>
                  <input
                    type="number"
                    step="0.5"
                    value={constInput}
                    onChange={(e) => setConstInput(e.target.value)}
                    className="w-full h-10 px-2 rounded-lg bg-slate-50 border border-slate-300 font-mono text-slate-900 font-bold text-right"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-slate-600 font-bold">目標高 HT (m)</label>
                    <button
                      type="button"
                      onClick={() => setLocalHtUnset((u) => !u)}
                      className={`px-1.5 py-0.5 rounded border text-[10px] font-extrabold ${
                        localHtUnset
                          ? 'bg-slate-800 border-slate-900 text-white'
                          : 'bg-slate-100 border-slate-300 text-slate-700'
                      }`}
                    >
                      設定なし
                    </button>
                  </div>
                  {localHtUnset ? (
                    <button
                      type="button"
                      onClick={() => setLocalHtUnset(false)}
                      className="w-full h-10 px-2 rounded-lg bg-slate-100 border border-slate-300 text-[11px] font-extrabold text-slate-700 text-center"
                    >
                      設定なし (0.000m扱い)
                    </button>
                  ) : (
                    <input
                      type="number"
                      step="0.01"
                      value={htInput}
                      onChange={(e) => setHtInput(e.target.value)}
                      className="w-full h-10 px-2 rounded-lg bg-slate-50 border border-slate-300 font-mono text-slate-900 font-bold text-right"
                    />
                  )}
                </div>
              </div>

              <div className="bg-amber-50/70 border border-amber-200 rounded-lg p-2.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-slate-800 font-extrabold">気象・大気補正 (PPM)</span>
                  <span className="font-mono font-extrabold text-[#92400E]">
                    PPM:{' '}
                    {(() => {
                      const p = calcPPM(
                        Number.isFinite(parseFloat(tempInput)) ? parseFloat(tempInput) : 20,
                        Number.isFinite(parseFloat(pressInput)) ? parseFloat(pressInput) : 1013.2
                      );
                      return p >= 0 ? `+${p.toFixed(1)}` : p.toFixed(1);
                    })()}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-slate-600 font-bold mb-1">気温 (°C)</label>
                    <input
                      type="number"
                      step="0.5"
                      value={tempInput}
                      onChange={(e) => setTempInput(e.target.value)}
                      className="w-full h-9 px-2 rounded-lg bg-white border border-slate-300 font-mono text-slate-900 font-bold text-right"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 font-bold mb-1">気圧 (hPa)</label>
                    <input
                      type="number"
                      step="0.5"
                      value={pressInput}
                      onChange={(e) => setPressInput(e.target.value)}
                      className="w-full h-9 px-2 rounded-lg bg-white border border-slate-300 font-mono text-slate-900 font-bold text-right"
                    />
                  </div>
                </div>
              </div>

              {onUpdateServoSpeeds && (
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-2.5 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-800 font-extrabold">リモコン旋回速度 (°/s)</span>
                    <button
                      type="button"
                      onClick={() => setSpeedDraft({...DEFAULT_SERVO_SLEW_SPEEDS})}
                      className="text-[10.5px] font-bold text-slate-600 hover:text-slate-900 underline"
                    >
                      初期値
                    </button>
                  </div>
                  <div className="grid grid-cols-[52px_1fr_1fr] gap-1.5 items-center text-[10.5px] font-bold text-slate-500">
                    <span />
                    <span className="text-center">水平 HA</span>
                    <span className="text-center">鉛直 VA</span>
                  </div>
                  {(
                    [
                      {label: '微動', haKey: 'fineHaDegS', vaKey: 'fineVaDegS', step: 0.1, maxHa: 15, maxVa: 12},
                      {label: '標準', haKey: 'standardHaDegS', vaKey: 'standardVaDegS', step: 0.5, maxHa: 40, maxVa: 25},
                      {label: '高速', haKey: 'highHaDegS', vaKey: 'highVaDegS', step: 1, maxHa: 40, maxVa: 25},
                    ] as const
                  ).map((row) => (
                    <div key={row.label} className="grid grid-cols-[52px_1fr_1fr] gap-1.5 items-center">
                      <span className="text-[11px] font-extrabold text-slate-800">{row.label}</span>
                      <input
                        type="number"
                        step={row.step}
                        min={0.1}
                        max={row.maxHa}
                        value={speedDraft[row.haKey]}
                        onChange={(e) =>
                          setSpeedDraft((prev) => ({
                            ...prev,
                            [row.haKey]: parseFloat(e.target.value) || 0,
                          }))
                        }
                        className="w-full h-8 px-2 rounded bg-white border border-slate-300 font-mono text-right font-bold text-slate-900"
                      />
                      <input
                        type="number"
                        step={row.step}
                        min={0.1}
                        max={row.maxVa}
                        value={speedDraft[row.vaKey]}
                        onChange={(e) =>
                          setSpeedDraft((prev) => ({
                            ...prev,
                            [row.vaKey]: parseFloat(e.target.value) || 0,
                          }))
                        }
                        className="w-full h-8 px-2 rounded bg-white border border-slate-300 font-mono text-right font-bold text-slate-900"
                      />
                    </div>
                  ))}
                </div>
              )}

              <div>
                <label className="block text-slate-600 font-bold mb-1">水平角指定旋回 (°)</label>
                <div className="flex gap-1">
                  <input
                    type="number"
                    step="0.1"
                    value={slewDeg}
                    onChange={(e) => setSlewDeg(e.target.value)}
                    className="w-full h-10 px-2 rounded-lg bg-slate-50 border border-slate-300 font-mono text-slate-900"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      onTurnToAngles(degToRad(parseFloat(slewDeg) || 0), degToRad(90));
                    }}
                    className="px-3 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-bold whitespace-nowrap"
                  >
                    旋回
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  onUpdateCustomPrismConst(
                    parseFloat(constInput) || 0,
                    localHtUnset ? 0 : Math.max(0, parseFloat(htInput) || 0),
                    undefined,
                    localHtUnset
                  );
                  const nextT = parseFloat(tempInput);
                  const nextP = parseFloat(pressInput);
                  if (onSetAtmosphere && Number.isFinite(nextT) && Number.isFinite(nextP)) {
                    onSetAtmosphere(nextT, nextP);
                  }
                  if (onUpdateServoSpeeds) {
                    onUpdateServoSpeeds(normalizeServoSlewSpeeds(speedDraft));
                  }
                  closeObsCfg();
                }}
                className="w-full min-h-[44px] rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold"
              >
                OK
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal 3: 接続 (DEMO / Bluetooth) */}
      {modal === 'connect' && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setModal(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-sm md:max-w-xl rounded-t-2xl sm:rounded-xl bg-white text-slate-900 border border-slate-200 shadow-2xl overflow-hidden pb-safe"
          >
            <div className="bg-gradient-to-r from-[#FEF9C3] via-[#FFFDF2] to-white text-slate-900 border-b-2 border-[#EAB308] px-4 py-3 flex items-center justify-between">
              <span className="text-sm font-extrabold text-slate-900 tracking-tight">TS接続 (Trimble S5)</span>
              <button
                type="button"
                onClick={() => setModal(null)}
                aria-label="閉じる"
                className="min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center text-slate-600 hover:bg-amber-100 hover:text-slate-900 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-2.5 text-xs">
              {!TrimbleS5Driver.isAndroidNative() && (
                <button
                  type="button"
                  onClick={() => {
                    onConnectSimulator();
                    setModal(null);
                  }}
                  className={`w-full min-h-[52px] px-3 rounded-lg border text-left flex items-center gap-3 ${
                    connectionMode === 'simulator'
                      ? 'bg-amber-50 border-amber-400 text-amber-900 font-bold'
                      : 'bg-slate-50 border-slate-300 text-slate-800'
                  }`}
                >
                  <Cpu className="w-5 h-5 text-amber-600 shrink-0" />
                  <div>
                    <div className="font-bold">DEMO・練習専用シミュレータ</div>
                    <div className="text-[11px] text-slate-500">仮想Trimble S5で全機能を練習</div>
                  </div>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  onConnectWebBle();
                  setModal(null);
                }}
                className={`w-full min-h-[52px] px-3 rounded-lg border text-left flex items-center gap-3 ${
                  (connectionMode === 'web_ble' ||
                    connectionMode === 'android_bt' ||
                    connectionMode === 'android_ftconnect') &&
                  isConnected
                    ? 'bg-emerald-50 border-emerald-400 text-emerald-900 font-bold'
                    : 'bg-slate-50 border-slate-300 text-slate-800'
                }`}
              >
                <DockIconBluetooth className="w-6 h-6 shrink-0" />
                <div>
                  <div className="font-bold">
                    {connectionMode === 'android_ftconnect'
                      ? 'Bluetooth (FTConnect 連携中)'
                      : TrimbleS5Driver.isAndroidNative()
                      ? 'Bluetooth 接続 (SPP / BLE / FTConnect)'
                      : 'Bluetooth / BLE ブリッジ'}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {TrimbleS5Driver.isAndroidNative()
                      ? TrimbleS5Driver.isFtConnectAvailable()
                        ? 'FTConnectサービス経由または直接SPP/BLEを選択'
                        : 'ペアリング済 / スキャンからS5を選択'
                      : TrimbleS5Driver.isWebBluetoothSupported()
                      ? '無線シリアルアダプタ接続'
                      : 'Bluetooth非対応ブラウザ'}
                  </div>
                </div>
              </button>

              {connectionError && (
                <div className="p-2.5 rounded-lg bg-red-50 border border-red-300 text-red-700 text-[11px]">
                  {connectionError}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal 4: 測距モード (EDM) クイック切替 */}
      {modal === 'edm' && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/35 flex items-end justify-center p-2 pb-[68px]"
          onClick={() => setModal(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-label="測距モード切替"
            className="w-full max-w-md md:max-w-xl rounded-2xl bg-white text-slate-950 border-2 border-[#EAB308] shadow-2xl overflow-hidden"
          >
            <div className="bg-[#FEF9C3] border-b border-amber-300 px-3.5 py-2 flex items-center justify-between">
              <span className="text-xs font-extrabold text-slate-950">
                測距モード (EDM) 切替
              </span>
              <span className="text-[11px] font-mono font-extrabold text-[#92400E]">
                現在: {telemetry.edmMode === 'DR' ? 'ノンプリ (DR)' : telemetry.edmMode}
              </span>
            </div>
            <div className="p-2.5 grid grid-cols-4 gap-1.5 text-xs">
              {(
                [
                  {id: 'STD', label: '精密', sub: 'STD'},
                  {id: 'FSTD', label: '高速', sub: 'FSTD'},
                  {id: 'TRK', label: '連続追尾', sub: 'TRK'},
                  {id: 'DR', label: 'ノンプリ', sub: 'DR'},
                ] as Array<{id: EdmMode; label: string; sub: string}>
              ).map((item) => {
                const active = telemetry.edmMode === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onUiClick?.();
                      onSetEdmMode(item.id);
                      setModal(null);
                    }}
                    className={`min-h-[54px] px-1.5 py-1.5 rounded-xl border-2 flex flex-col items-center justify-center gap-0.5 transition-colors ${
                      active
                        ? item.id === 'DR'
                          ? 'bg-red-600 border-red-700 text-white'
                          : 'bg-[#FACC15] border-[#CA8A04] text-slate-950'
                        : 'bg-slate-50 hover:bg-amber-50 border-slate-200 text-slate-800'
                    }`}
                  >
                    <span className="text-xs font-extrabold whitespace-nowrap leading-tight">
                      {item.label}
                    </span>
                    <span
                      className={`text-[10px] font-mono font-bold leading-none ${
                        active
                          ? item.id === 'DR'
                            ? 'text-red-100'
                            : 'text-slate-800'
                          : 'text-slate-500'
                      }`}
                    >
                      {item.sub}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
