import React, {useState} from 'react';
import {Download, WifiOff} from 'lucide-react';
import {useOnlineStatus, usePWAInstall} from '../hooks/usePWAInstall';

import {TrimbleS5Driver} from '../services/trimbleS5Driver';

export const PWAInstallButton: React.FC = () => {
  const {isInstallable, isInstalled, isIOS, install} = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled || TrimbleS5Driver.isAndroidNative()) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className="min-h-[34px] px-2.5 py-1 rounded-md bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 text-xs font-bold flex items-center gap-1.5 active:scale-[0.98] transition-all whitespace-nowrap shrink-0"
      >
        <Download className="w-3.5 h-3.5" />
        <span>アプリ導入</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="min-h-[34px] px-2.5 py-1 rounded-md bg-white border border-amber-300 text-xs font-semibold text-slate-800 hover:bg-amber-50 whitespace-nowrap shrink-0"
        >
          ホーム画面に追加
        </button>
        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
            <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-xl">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                ホーム画面へのインストール手順
              </h3>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                1. Safari ツールバーの「共有」ボタンをタップします。
                <br />
                2. 下にスクロールして「ホーム画面に追加」を選択してください。
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-4 w-full min-h-[44px] rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-sm font-semibold"
              >
                閉じる
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineBanner: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="fixed top-14 left-1/2 -translate-x-1/2 z-40 flex items-center gap-2 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white shadow-md">
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>オフライン動作中（端末内に自動保存）</span>
    </div>
  );
};
