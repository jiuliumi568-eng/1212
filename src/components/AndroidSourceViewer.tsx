import React, {useState} from 'react';
import {Check, Copy, Download, FileCode2} from 'lucide-react';
import settingsGradleRaw from '../../android/settings.gradle.kts?raw';
import rootBuildGradleRaw from '../../android/build.gradle.kts?raw';
import appBuildGradleRaw from '../../android/app/build.gradle.kts?raw';
import manifestRaw from '../../android/app/src/main/AndroidManifest.xml?raw';
import transportRaw from '../../android/app/src/main/java/com/fieldsurvey/s5/transport/S5Transport.kt?raw';
import ftConnectTransportRaw from '../../android/app/src/main/java/com/fieldsurvey/s5/transport/FtConnectTransport.kt?raw';
import protocolRaw from '../../android/app/src/main/java/com/fieldsurvey/s5/protocol/TrimbleS5Protocol.kt?raw';
import mathRaw from '../../android/app/src/main/java/com/fieldsurvey/s5/math/SurveyMath.kt?raw';
import mainScreenRaw from '../../android/app/src/main/java/com/fieldsurvey/s5/ui/MainScreen.kt?raw';
import mainActivityRaw from '../../android/app/src/main/java/com/fieldsurvey/s5/MainActivity.kt?raw';
import readmeRaw from '../../android/README.md?raw';
import {triggerFileDownload} from '../utils/simaExchange';

interface AndroidFileItem {
  id: string;
  label: string;
  path: string;
  filename: string;
  content: string;
}

const ANDROID_FILES: AndroidFileItem[] = [
  {
    id: 'transport',
    label: 'S5Transport.kt (BT SPP / BLE)',
    path: 'app/src/main/java/com/fieldsurvey/s5/transport/S5Transport.kt',
    filename: 'S5Transport.kt',
    content: transportRaw,
  },
  {
    id: 'ftconnect',
    label: 'FtConnectTransport.kt (FTConnect IPC)',
    path: 'app/src/main/java/com/fieldsurvey/s5/transport/FtConnectTransport.kt',
    filename: 'FtConnectTransport.kt',
    content: ftConnectTransportRaw,
  },
  {
    id: 'protocol',
    label: 'TrimbleS5Protocol.kt (SDK)',
    path: 'app/src/main/java/com/fieldsurvey/s5/protocol/TrimbleS5Protocol.kt',
    filename: 'TrimbleS5Protocol.kt',
    content: protocolRaw,
  },
  {
    id: 'main_activity',
    label: 'MainActivity.kt',
    path: 'app/src/main/java/com/fieldsurvey/s5/MainActivity.kt',
    filename: 'MainActivity.kt',
    content: mainActivityRaw,
  },
  {
    id: 'main_screen',
    label: 'MainScreen.kt (Compose UI)',
    path: 'app/src/main/java/com/fieldsurvey/s5/ui/MainScreen.kt',
    filename: 'MainScreen.kt',
    content: mainScreenRaw,
  },
  {
    id: 'math',
    label: 'SurveyMath.kt (座標・SIMA)',
    path: 'app/src/main/java/com/fieldsurvey/s5/math/SurveyMath.kt',
    filename: 'SurveyMath.kt',
    content: mathRaw,
  },
  {
    id: 'manifest',
    label: 'AndroidManifest.xml',
    path: 'app/src/main/AndroidManifest.xml',
    filename: 'AndroidManifest.xml',
    content: manifestRaw,
  },
  {
    id: 'app_gradle',
    label: 'app/build.gradle.kts',
    path: 'app/build.gradle.kts',
    filename: 'app-build.gradle.kts',
    content: appBuildGradleRaw,
  },
  {
    id: 'settings_gradle',
    label: 'settings.gradle.kts',
    path: 'settings.gradle.kts',
    filename: 'settings.gradle.kts',
    content: settingsGradleRaw,
  },
  {
    id: 'root_gradle',
    label: 'build.gradle.kts',
    path: 'build.gradle.kts',
    filename: 'build.gradle.kts',
    content: rootBuildGradleRaw,
  },
  {
    id: 'readme',
    label: 'README.md (手順)',
    path: 'README.md',
    filename: 'README.md',
    content: readmeRaw,
  },
];

export const AndroidSourceViewer: React.FC = () => {
  const [selectedId, setSelectedId] = useState<string>(ANDROID_FILES[0].id);
  const [copied, setCopied] = useState(false);

  const currentFile = ANDROID_FILES.find((f) => f.id === selectedId) ?? ANDROID_FILES[0];

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(currentFile.content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleDownloadBundle = () => {
    const bundle = ANDROID_FILES.map(
      (f) => `================================================================\nFILE: ${f.path}\n================================================================\n${f.content}\n`
    ).join('\n');
    triggerFileDownload('S5FieldSurvey_Android_Kotlin_Bundle.txt', bundle);
  };

  return (
    <div className="space-y-3">
      <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800 dark:text-slate-100">
            <FileCode2 className="w-4 h-4 text-[#B45309] dark:text-amber-400" />
            <span>Android Studio Kotlin プロジェクト</span>
          </div>
          <button
            type="button"
            onClick={handleDownloadBundle}
            className="min-h-[36px] px-3 rounded-lg bg-[#FACC15] hover:bg-[#EAB308] border border-[#CA8A04] text-slate-950 text-xs font-extrabold flex items-center gap-1.5 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>全ソース一括DL</span>
          </button>
        </div>
        <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
          Bluetooth Classic SPP / BLE・FTConnect IPC・Trimble Precision SDK
          (`.aar`) 連携用の Android ネイティブ Kotlin ソース一式です。
        </p>
      </div>

      {/* File Selector */}
      <div className="flex items-center gap-2">
        <select
          value={selectedId}
          onChange={(e) => setSelectedId(e.target.value)}
          className="flex-1 h-10 px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono font-semibold text-slate-900 dark:text-white"
        >
          {ANDROID_FILES.map((f) => (
            <option key={f.id} value={f.id}>
              {f.label}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={handleCopy}
          className="min-h-[40px] px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1 whitespace-nowrap"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
          <span>{copied ? 'コピー済' : 'コピー'}</span>
        </button>
        <button
          type="button"
          onClick={() => triggerFileDownload(currentFile.filename, currentFile.content)}
          aria-label="このファイルをダウンロード"
          className="min-h-[40px] min-w-[40px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center"
        >
          <Download className="w-4 h-4" />
        </button>
      </div>

      {/* Code Preview */}
      <div className="rounded-xl bg-slate-950 border border-slate-800 overflow-hidden">
        <div className="px-3 py-1.5 bg-slate-900 border-b border-slate-800 text-[11px] font-mono text-slate-400 truncate">
          android/{currentFile.path}
        </div>
        <pre className="p-3 max-h-60 overflow-auto text-[11px] leading-relaxed font-mono text-slate-200">
          <code>{currentFile.content}</code>
        </pre>
      </div>
    </div>
  );
};
