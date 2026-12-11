import React, {useCallback, useEffect, useState} from 'react';
import {
  AlertCircle,
  Bluetooth,
  BluetoothSearching,
  Loader2,
  RefreshCw,
  Settings,
  ShieldAlert,
  X,
} from 'lucide-react';
import {
  AndroidBluetoothDevice,
  AndroidBluetoothStatus,
  TrimbleS5Driver,
} from '../services/trimbleS5Driver';

export interface AndroidBtConnectOptions {
  viaFtConnect?: boolean;
  deviceType?: number;
}

interface AndroidBtModalProps {
  isOpen: boolean;
  connectingAddress: string | null;
  errorMessage: string | null;
  onSelectDevice: (device: AndroidBluetoothDevice, options?: AndroidBtConnectOptions) => void;
  onCancelConnect?: () => void;
  onClose: () => void;
}

export const AndroidBtModal: React.FC<AndroidBtModalProps> = ({
  isOpen,
  connectingAddress,
  errorMessage,
  onSelectDevice,
  onCancelConnect,
  onClose,
}) => {
  const [status, setStatus] = useState<AndroidBluetoothStatus>({
    supported: true,
    enabled: false,
    hasPermission: false,
    devices: [],
  });
  const [scanned, setScanned] = useState<AndroidBluetoothDevice[]>([]);
  const [isScanning, setIsScanning] = useState(false);
  const [ftConnectInstalled, setFtConnectInstalled] = useState(false);
  const [useFtConnect, setUseFtConnect] = useState(false);
  const [ftDeviceType, setFtDeviceType] = useState<number>(2); // 0=FOCUS 35, 1=FOCUS 50, 2=S5/S9

  const refreshStatus = useCallback(() => {
    const bridge = TrimbleS5Driver.getAndroidBridge();
    if (!bridge) return;
    try {
      const parsed = JSON.parse(bridge.getBluetoothStatusJson()) as AndroidBluetoothStatus;
      setStatus(parsed);
    } catch {
      // ignore parse error
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    refreshStatus();
    const installed = TrimbleS5Driver.isFtConnectAvailable();
    setFtConnectInstalled(installed);
    if (installed) {
      setUseFtConnect(true);
    }

    const win = window as unknown as {
      __onAndroidBtPermissionsResult?: (granted: boolean) => void;
      __onAndroidBtDeviceFound?: (dev: AndroidBluetoothDevice) => void;
      __onAndroidBtScanFinished?: () => void;
    };

    win.__onAndroidBtPermissionsResult = () => {
      refreshStatus();
    };
    win.__onAndroidBtDeviceFound = (dev: AndroidBluetoothDevice) => {
      setScanned((prev) => {
        const idx = prev.findIndex((d) => d.address === dev.address);
        if (idx >= 0) {
          const next = [...prev];
          const prevDev = next[idx];
          const mergedType =
            prevDev.deviceType === 'SPP' && dev.deviceType === 'BLE'
              ? 'DUAL'
              : prevDev.deviceType === 'DUAL'
              ? 'DUAL'
              : dev.deviceType === 'UNKNOWN'
              ? prevDev.deviceType
              : dev.deviceType;
          next[idx] = {
            ...prevDev,
            ...dev,
            name: dev.name === 'BLE機器' && prevDev.name ? prevDev.name : dev.name,
            deviceType: mergedType,
          };
          return next;
        }
        return [...prev, dev];
      });
    };
    win.__onAndroidBtScanFinished = () => {
      setIsScanning(false);
    };

    return () => {
      TrimbleS5Driver.getAndroidBridge()?.stopBluetoothScan();
      setIsScanning(false);
    };
  }, [isOpen, refreshStatus]);

  if (!isOpen) return null;

  const bridge = TrimbleS5Driver.getAndroidBridge();

  const handleStartScan = () => {
    if (!bridge) return;
    setScanned([]);
    setIsScanning(true);
    bridge.startBluetoothScan();
  };

  const handleStopScan = () => {
    bridge?.stopBluetoothScan();
    setIsScanning(false);
  };

  // Merge paired + newly discovered devices without duplicates, prioritizing active S5 ConnectBlue SPP (00:12:F3)
  const allDevices: AndroidBluetoothDevice[] = [...status.devices];
  for (const s of scanned) {
    if (!allDevices.some((d) => d.address === s.address)) {
      allDevices.push(s);
    }
  }
  const devicePriority = (d: AndroidBluetoothDevice): number => {
    const mac = d.address.toUpperCase();
    const nm = d.name.toUpperCase();
    if (mac.startsWith('00:12:F3')) return 0; // Active ConnectBlue / S5 SPP port
    if (/^\d{6,}$/.test(nm.trim()) && d.deviceType !== 'BLE') return 1;
    if (nm.includes('PARANI') || nm.includes('S50')) return 2;
    if (mac.startsWith('00:01:95')) return 4; // Secondary S5 BT adapter (often silent RX=0)
    if (nm.includes('TRIMBLE')) return 3;
    return 5;
  };
  allDevices.sort((a, b) => devicePriority(a) - devicePriority(b) || a.name.localeCompare(b.name));

  return (
    <div
      className="fixed inset-0 z-[60] bg-slate-900/55 flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md rounded-t-2xl sm:rounded-xl bg-white text-slate-900 border border-slate-200 shadow-2xl overflow-hidden pb-safe max-h-[88dvh] flex flex-col"
      >
        <div className="bg-[#FEF9C3] text-slate-950 border-b-2 border-[#CA8A04] px-4 py-3 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <Bluetooth className="w-5 h-5 text-[#92400E] shrink-0" />
            <div>
              <div className="text-sm font-extrabold text-slate-950 tracking-tight">
                Bluetooth 接続先を選択 (SPP / BLE)
              </div>
              <div className="text-xs font-semibold text-slate-800">
                Trimble S5 / 無線モデム / Bluetoothシリアル変換
              </div>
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

        <div className="p-3.5 space-y-3 overflow-y-auto text-xs flex-1">
          {!status.hasPermission && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 space-y-2">
              <div className="flex items-start gap-2 text-amber-900 font-bold">
                <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <span>
                  Bluetooth接続の権限がまだ許可されていません。下のボタンから許可してください。
                </span>
              </div>
              <button
                type="button"
                onClick={() => bridge?.requestBluetoothPermissions()}
                className="w-full min-h-[40px] rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 font-extrabold"
              >
                Bluetooth権限を許可する
              </button>
            </div>
          )}

          {status.hasPermission && !status.enabled && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-300 space-y-2">
              <div className="flex items-start gap-2 text-red-800 font-bold">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>端末のBluetoothがOFFになっています。ONにしてください。</span>
              </div>
              <button
                type="button"
                onClick={() => bridge?.openBluetoothSettings()}
                className="w-full min-h-[40px] rounded-lg bg-amber-100 hover:bg-amber-200 border border-amber-400 text-slate-900 font-bold"
              >
                Android Bluetooth設定を開く
              </button>
            </div>
          )}

          {/* Action Toolbar */}
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={refreshStatus}
              className="min-h-[38px] px-2 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 font-bold flex items-center justify-center gap-1"
            >
              <RefreshCw className="w-3.5 h-3.5 text-slate-700" />
              <span>再読込</span>
            </button>
            <button
              type="button"
              onClick={isScanning ? handleStopScan : handleStartScan}
              disabled={!status.hasPermission || !status.enabled}
              className={`min-h-[38px] px-2 rounded-lg font-bold flex items-center justify-center gap-1 border transition-colors ${
                isScanning
                  ? 'bg-amber-500 border-amber-600 text-slate-950'
                  : 'bg-[#FACC15] hover:bg-[#EAB308] border-[#CA8A04] text-slate-950 disabled:opacity-40'
              }`}
            >
              {isScanning ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>停止</span>
                </>
              ) : (
                <>
                  <BluetoothSearching className="w-3.5 h-3.5" />
                  <span>周囲をスキャン</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => bridge?.openBluetoothSettings()}
              className="min-h-[38px] px-2 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 font-bold flex items-center justify-center gap-1"
            >
              <Settings className="w-3.5 h-3.5 text-slate-700" />
              <span>OS設定</span>
            </button>
          </div>

          {/* Connection Protocol Switch: Direct SLIP vs FTConnect IPC */}
          <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-slate-700">通信方式</span>
              <span
                className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                  ftConnectInstalled
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-slate-200 text-slate-600'
                }`}
              >
                {ftConnectInstalled ? 'FTConnect 検出済' : 'FTConnect 未導入'}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                disabled={!ftConnectInstalled}
                onClick={() => setUseFtConnect(true)}
                className={`min-h-[38px] px-2 rounded-lg border text-left transition-colors ${
                  useFtConnect && ftConnectInstalled
                    ? 'bg-[#FEF9C3] border-[#CA8A04] text-[#92400E] font-extrabold'
                    : 'bg-white border-slate-300 text-slate-700 disabled:opacity-45'
                }`}
              >
                <div className="text-[11px] leading-tight">FTConnect サービス経由</div>
                <div className="text-[9.5px] font-normal text-slate-500">S5/S9 測距・自動追尾</div>
              </button>
              <button
                type="button"
                onClick={() => setUseFtConnect(false)}
                className={`min-h-[38px] px-2 rounded-lg border text-left transition-colors ${
                  !useFtConnect || !ftConnectInstalled
                    ? 'bg-[#FEF9C3] border-[#CA8A04] text-[#92400E] font-extrabold'
                    : 'bg-white border-slate-300 text-slate-700'
                }`}
              >
                <div className="text-[11px] leading-tight">直接 SLIP (SPP / BLE)</div>
                <div className="text-[9.5px] font-normal text-slate-500">単体バイナリ直結</div>
              </button>
            </div>
            {useFtConnect && ftConnectInstalled && (
              <div className="flex items-center gap-2 pt-0.5">
                <label className="text-[10.5px] font-bold text-slate-600 shrink-0">
                  機種種別:
                </label>
                <select
                  value={ftDeviceType}
                  onChange={(e) => setFtDeviceType(Number(e.target.value))}
                  className="flex-1 h-8 px-2 rounded-lg border border-slate-300 bg-white text-[11px] font-bold text-slate-800"
                >
                  <option value={2}>Trimble S5 / S9</option>
                  <option value={1}>Spectra FOCUS 50</option>
                  <option value={0}>Spectra FOCUS 35</option>
                </select>
              </div>
            )}
          </div>

          {connectingAddress && (
            <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-bold">
                <Loader2 className="w-4 h-4 text-[#B45309] animate-spin shrink-0" />
                <span>Bluetooth 接続中... ({connectingAddress})</span>
              </div>
              {onCancelConnect && (
                <button
                  type="button"
                  onClick={onCancelConnect}
                  className="px-2.5 py-1 rounded-lg bg-white border border-amber-300 text-amber-900 font-bold hover:bg-amber-100 shrink-0"
                >
                  中止
                </button>
              )}
            </div>
          )}

          {errorMessage && (
            <div className="p-2.5 rounded-xl bg-red-50 border border-red-300 text-red-800 space-y-1">
              <div className="font-bold flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>接続エラー</span>
              </div>
              <div className="text-[11px] leading-relaxed break-all">{errorMessage}</div>
              <div className="text-[10.5px] text-red-700/90 pt-0.5 leading-relaxed">
                ヒント: Parani等のBluetoothシリアルアダプタ（例: S50）またはS5本体が接続待機中か確認し、未ペアリング機器は「OS設定」でPIN(1234/0000)ペアリング後に接続してください。
              </div>
            </div>
          )}

          {/* Device List */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-bold text-slate-500">
              <span>検出されたBluetooth機器 ({allDevices.length}件)</span>
              {isScanning && <span className="text-[#B45309]">Classic / BLE 検索中...</span>}
            </div>

            {allDevices.length === 0 ? (
              <div className="p-5 rounded-xl border border-dashed border-slate-300 bg-slate-50 text-center text-slate-500 space-y-1.5">
                <div>ペアリング済み機器が見つかりません</div>
                <div className="text-[11px]">
                  「周囲をスキャン」を押すか、「OS設定」からTrimble S5をペアリングしてください。
                </div>
              </div>
            ) : (
              <div className="space-y-1.5">
                {allDevices.map((dev) => {
                  const isBusy = connectingAddress === dev.address;
                  const isDisabled = connectingAddress !== null;
                  const upperMac = dev.address.toUpperCase();
                  const isRecommendedSpp = upperMac.startsWith('00:12:F3');
                  const isSilentSecondary = upperMac.startsWith('00:01:95');
                  return (
                    <button
                      key={dev.address}
                      type="button"
                      disabled={isDisabled}
                      onClick={() =>
                        onSelectDevice(
                          dev,
                          useFtConnect && ftConnectInstalled
                            ? {viaFtConnect: true, deviceType: ftDeviceType}
                            : {viaFtConnect: false}
                        )
                      }
                      className={`w-full min-h-[54px] px-3 py-2 rounded-xl border text-left flex items-center justify-between gap-2 transition-colors ${
                        isBusy
                          ? 'bg-[#FEF9C3] border-[#CA8A04] ring-1 ring-[#CA8A04]'
                          : isRecommendedSpp
                          ? 'bg-emerald-50/50 hover:bg-emerald-50 border-emerald-400 hover:border-emerald-600 disabled:opacity-60'
                          : 'bg-white hover:bg-amber-50/60 border-slate-200 hover:border-[#CA8A04] disabled:opacity-60'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 truncate flex flex-wrap items-center gap-1.5">
                          <span>{dev.name}</span>
                          {isRecommendedSpp && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[9.5px] font-bold">
                              推奨SPP (S5本体)
                            </span>
                          )}
                          {isSilentSecondary && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[9.5px] font-bold">
                              副ポート (無応答注意)
                            </span>
                          )}
                          {dev.bonded && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[9.5px] font-bold">
                              ペア済
                            </span>
                          )}
                        </div>
                        <div className="text-[11.5px] font-mono font-semibold text-slate-700 flex items-center gap-2">
                          <span>{dev.address}</span>
                          {dev.rssi !== undefined && <span>{dev.rssi} dBm</span>}
                        </div>
                        {isSilentSecondary && (
                          <div className="text-[10px] text-amber-800 mt-0.5">
                            ※ 応答が無い場合はシリアル番号表記（例: 36610038 / 00:12:F3:...）側を選択してください
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold ${
                            dev.deviceType === 'BLE'
                              ? 'bg-indigo-100 text-indigo-800'
                              : dev.deviceType === 'DUAL'
                              ? 'bg-amber-100 text-amber-900'
                              : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {dev.deviceType}
                        </span>
                        {isBusy && <Loader2 className="w-4 h-4 text-[#B45309] animate-spin" />}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
