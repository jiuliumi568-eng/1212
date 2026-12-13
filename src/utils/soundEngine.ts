import {SoundSettings, VoiceGender} from '../types/survey';

export const DEFAULT_BEEP_VOLUME = 80;
export const DEFAULT_VOICE_VOLUME = 100;
export const DEFAULT_VOICE_RATE = 1.05;
export const DEFAULT_VOICE_PITCH = 1.0;

let sharedAudioCtx: AudioContext | null = null;
let pendingSpeechTimer: number | null = null;
let lastCancelAt = 0;
let activeUtterance: SpeechSynthesisUtterance | null = null;
let speechErrorListener: ((msg: string) => void) | null = null;

export function setSpeechErrorListener(listener: ((msg: string) => void) | null) {
  speechErrorListener = listener;
}

function clampVolumePct(val: number | undefined, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(0, Math.min(100, val));
}

function clampRange(val: number | undefined, fallback: number, min: number, max: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.round(Math.max(min, Math.min(max, val)) * 100) / 100;
}

export function getBeepVolumePct(sound?: SoundSettings): number {
  return clampVolumePct(sound?.beepVolume, DEFAULT_BEEP_VOLUME);
}

export function getVoiceVolumePct(sound?: SoundSettings): number {
  return clampVolumePct(sound?.voiceVolume, DEFAULT_VOICE_VOLUME);
}

export function getVoiceRate(sound?: SoundSettings): number {
  return clampRange(sound?.voiceRate, DEFAULT_VOICE_RATE, 0.6, 1.6);
}

export function getVoicePitch(sound?: SoundSettings): number {
  return clampRange(sound?.voicePitch, DEFAULT_VOICE_PITCH, 0.7, 1.4);
}

export function getVoiceName(sound?: SoundSettings): string {
  return sound?.voiceName?.trim() || 'auto';
}

function getAudioCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as {webkitAudioContext?: typeof AudioContext}).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctx();
  }
  return sharedAudioCtx;
}

if (typeof window !== 'undefined') {
  const unlockAudioAndSpeech = () => {
    try {
      const ctx = getAudioCtx();
      if (ctx && ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      if ('speechSynthesis' in window) {
        window.speechSynthesis.getVoices();
        window.speechSynthesis.resume?.();
      }
    } catch {
      // ignore
    }
  };
  window.addEventListener('pointerdown', unlockAudioAndSpeech, {passive: true});
  window.addEventListener('touchstart', unlockAudioAndSpeech, {passive: true});
  window.addEventListener('keydown', unlockAudioAndSpeech, {passive: true});
}

function scheduleToneOnCtx(
  ctx: AudioContext,
  freq: number,
  durationSec: number,
  scaledPeak: number,
  delaySec: number,
  wave: OscillatorType
) {
  const now = ctx.currentTime + delaySec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = wave;
  osc.frequency.setValueAtTime(freq, now);
  gain.gain.setValueAtTime(0.001, now);
  gain.gain.linearRampToValueAtTime(scaledPeak, now + 0.012);
  gain.gain.setValueAtTime(scaledPeak, now + Math.max(0.018, durationSec - 0.02));
  gain.gain.exponentialRampToValueAtTime(0.001, now + durationSec);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + durationSec + 0.015);
}

function playTone(
  freq: number,
  durationSec: number,
  gainPeak = 0.08,
  delaySec = 0,
  beepVolumePct = DEFAULT_BEEP_VOLUME,
  wave: OscillatorType = 'triangle'
) {
  const vol = clampVolumePct(beepVolumePct, DEFAULT_BEEP_VOLUME);
  if (vol <= 0) return;
  const scaledPeak = Math.min(0.85, Math.max(0.002, gainPeak * (vol / 80) * 3.8));
  try {
    const ctx = getAudioCtx();
    if (!ctx) return;
    if (ctx.state === 'running') {
      scheduleToneOnCtx(ctx, freq, durationSec, scaledPeak, delaySec, wave);
    } else {
      ctx
        .resume()
        .then(() => {
          if (ctx.state === 'running') {
            scheduleToneOnCtx(ctx, freq, durationSec, scaledPeak, delaySec, wave);
          }
        })
        .catch(() => {});
    }
  } catch {
    // ignore audio restrictions
  }
}

export function isVibrationEnabled(sound?: SoundSettings): boolean {
  return sound?.vibrationEnabled !== false;
}

export function vibrateDevice(
  pattern: number | number[] = [70, 45, 110],
  sound?: SoundSettings,
  force = false
): boolean {
  if (!force && !isVibrationEnabled(sound)) return false;
  try {
    if (typeof window !== 'undefined') {
      const bridge = (
        window as unknown as {
          AndroidS5Bridge?: {
            vibrateMs?: (durationMs: number) => void;
            vibratePattern?: (csvDurationsMs: string) => void;
          };
        }
      ).AndroidS5Bridge;
      if (Array.isArray(pattern)) {
        const csv = pattern.map((n) => Math.max(0, Math.round(n))).join(',');
        if (bridge?.vibratePattern) {
          bridge.vibratePattern(csv);
          return true;
        }
      } else {
        const ms = Math.max(5, Math.round(pattern));
        if (bridge?.vibrateMs) {
          bridge.vibrateMs(ms);
          return true;
        }
        if (bridge?.vibratePattern) {
          bridge.vibratePattern(String(ms));
          return true;
        }
      }
    }
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      return Boolean(navigator.vibrate(pattern));
    }
  } catch {
    // ignore unsupported vibration environments
  }
  return false;
}

export function playUiBeep(sound?: SoundSettings, force = false) {
  vibrateDevice(14, sound, force);
  if (!force && sound && sound.uiTap === 'none') return;
  playTone(1320, 0.075, 0.05, 0, getBeepVolumePct(sound), 'triangle');
}

export function playMeasuringBeep(sound?: SoundSettings, force = false) {
  vibrateDevice(18, sound, force);
  if (!force && sound && sound.measuringTone === 'none') return;
  playTone(1760, 0.07, 0.06, 0, getBeepVolumePct(sound), 'triangle');
}

export function playSuccessBeep(sound?: SoundSettings, force = false) {
  vibrateDevice([40, 35, 65], sound, force);
  if (!force && sound && sound.measureSuccess === 'none') return;
  const vol = getBeepVolumePct(sound);
  playTone(987.77, 0.1, 0.08, 0, vol, 'triangle');
  playTone(1318.51, 0.16, 0.09, 0.1, vol, 'triangle');
}

export function playErrorBeep(sound?: SoundSettings, force = false) {
  vibrateDevice([85, 45, 85, 45, 110], sound, force);
  if (!force && sound && sound.errorAlert === 'none') return;
  const vol = getBeepVolumePct(sound);
  playTone(392, 0.16, 0.1, 0, vol, 'triangle');
  playTone(293.66, 0.22, 0.1, 0.17, vol, 'triangle');
}

export function playOriginBeep(sound?: SoundSettings, force = false) {
  vibrateDevice([50, 40, 80], sound, force);
  if (!force && sound && sound.originComplete === 'none') return;
  const vol = getBeepVolumePct(sound);
  playTone(880, 0.09, 0.075, 0, vol, 'triangle');
  playTone(1108.73, 0.09, 0.075, 0.095, vol, 'triangle');
  playTone(1318.51, 0.18, 0.09, 0.19, vol, 'triangle');
}

export function playPrismLockBeep(sound?: SoundSettings, force = false) {
  if (
    !force &&
    sound &&
    sound.connectionGuide === 'none' &&
    sound.measureSuccess === 'none'
  ) {
    return;
  }
  const vol = getBeepVolumePct(sound);
  playTone(1046.5, 0.08, 0.085, 0, vol, 'triangle');
  playTone(1396.91, 0.08, 0.09, 0.085, vol, 'triangle');
  playTone(1760.0, 0.16, 0.095, 0.17, vol, 'triangle');
}

export function playGuideCategoryBeep(
  sound: SoundSettings | undefined,
  category: 'stakeDistanceGuide' | 'observeRecordGuide' | 'originTieGuide' | 'connectionGuide',
  force = false
) {
  const vol = getBeepVolumePct(sound);
  if (category === 'stakeDistanceGuide') {
    if (!force && sound && sound.stakeDistanceGuide !== 'beep') return;
    playTone(1174.66, 0.12, 0.075, 0, vol, 'triangle');
  } else if (category === 'observeRecordGuide') {
    if (!force && sound && sound.observeRecordGuide !== 'beep') return;
    playTone(1567.98, 0.14, 0.075, 0, vol, 'triangle');
  } else if (category === 'originTieGuide') {
    if (!force && sound && sound.originTieGuide !== 'beep') return;
    playTone(1480, 0.14, 0.08, 0, vol, 'triangle');
  } else {
    if (!force && sound && (sound.connectionGuide ?? 'voice') !== 'beep') return;
    playTone(1244.51, 0.1, 0.07, 0, vol, 'triangle');
    playTone(1567.98, 0.13, 0.07, 0.12, vol, 'triangle');
  }
}

if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
  try {
    window.speechSynthesis.getVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', () => {
      window.speechSynthesis.getVoices();
    });
  } catch {
    // ignore
  }
}

export function stopAllSpeech() {
  if (typeof window === 'undefined') return;
  if (pendingSpeechTimer !== null) {
    window.clearTimeout(pendingSpeechTimer);
    pendingSpeechTimer = null;
  }
  const androidBridge = (
    window as unknown as {
      AndroidS5Bridge?: {stopSpeech?: () => void};
    }
  ).AndroidS5Bridge;
  try {
    androidBridge?.stopSpeech?.();
  } catch {
    // ignore
  }
  if ('speechSynthesis' in window) {
    try {
      const synth = window.speechSynthesis;
      if (synth.speaking || synth.pending) {
        synth.cancel();
        lastCancelAt = Date.now();
      }
    } catch {
      // ignore
    }
  }
  activeUtterance = null;
}

export interface AvailableJaVoice {
  name: string;
  label: string;
  lang: string;
  source: 'android' | 'web';
}

export function getAvailableJaVoices(): AvailableJaVoice[] {
  if (typeof window === 'undefined') return [];
  const androidBridge = (
    window as unknown as {
      AndroidS5Bridge?: {
        getJaVoicesJson?: () => string;
      };
    }
  ).AndroidS5Bridge;
  if (androidBridge?.getJaVoicesJson) {
    try {
      const raw = androidBridge.getJaVoicesJson();
      const parsed = JSON.parse(raw) as Array<{name?: string; label?: string; lang?: string}>;
      if (Array.isArray(parsed)) {
        return parsed
          .filter((v) => typeof v.name === 'string' && v.name.trim().length > 0)
          .map((v) => ({
            name: v.name!.trim(),
            label: v.label?.trim() || v.name!.trim(),
            lang: v.lang?.trim() || 'ja-JP',
            source: 'android' as const,
          }));
      }
    } catch {
      // fall through
    }
  }
  if ('speechSynthesis' in window) {
    try {
      const voices = window.speechSynthesis.getVoices();
      const ja = voices.filter((v) => v.lang.toLowerCase().startsWith('ja'));
      return ja.map((v) => ({
        name: v.name,
        label: v.name,
        lang: v.lang,
        source: 'web' as const,
      }));
    } catch {
      return [];
    }
  }
  return [];
}

export interface SpeakJaOptions {
  rate?: number;
  pitch?: number;
  voiceName?: string;
}

export function speakJa(
  text: string,
  genderOrSound: VoiceGender | SoundSettings = 'female',
  voiceVolumePct?: number,
  options?: SpeakJaOptions
) {
  if (typeof window === 'undefined' || !text.trim()) return;
  const isSoundObj = typeof genderOrSound === 'object' && genderOrSound !== null;
  const gender: VoiceGender = isSoundObj ? genderOrSound.voiceGender : genderOrSound;
  const vol = clampVolumePct(
    isSoundObj ? voiceVolumePct ?? getVoiceVolumePct(genderOrSound) : voiceVolumePct,
    DEFAULT_VOICE_VOLUME
  );
  if (vol <= 0) return;
  const volFloat = vol / 100;
  const rate = clampRange(
    options?.rate ?? (isSoundObj ? getVoiceRate(genderOrSound) : DEFAULT_VOICE_RATE),
    DEFAULT_VOICE_RATE,
    0.6,
    1.6
  );
  const pitchMul = clampRange(
    options?.pitch ?? (isSoundObj ? getVoicePitch(genderOrSound) : DEFAULT_VOICE_PITCH),
    DEFAULT_VOICE_PITCH,
    0.7,
    1.4
  );
  const voiceName =
    options?.voiceName ?? (isSoundObj ? getVoiceName(genderOrSound) : 'auto');
  const effectivePitch = Math.max(
    0.5,
    Math.min(2.0, (gender === 'male' ? 0.85 : 1.08) * pitchMul)
  );

  // Prefer Android native TextToSpeech when running inside Android APK WebView
  const androidBridge = (
    window as unknown as {
      AndroidS5Bridge?: {
        speakJa?: (text: string, gender: string) => void;
        speakJaWithVolume?: (text: string, gender: string, volume: number) => void;
        speakJaWithOptions?: (
          text: string,
          gender: string,
          volume: number,
          rate: number,
          pitch: number,
          voiceName: string
        ) => void;
      };
    }
  ).AndroidS5Bridge;
  if (androidBridge?.speakJaWithOptions) {
    try {
      androidBridge.speakJaWithOptions(text, gender, volFloat, rate, effectivePitch, voiceName);
      return;
    } catch {
      // fall through
    }
  }
  if (androidBridge?.speakJaWithVolume) {
    try {
      androidBridge.speakJaWithVolume(text, gender, volFloat);
      return;
    } catch {
      // fall through
    }
  }
  if (androidBridge?.speakJa) {
    try {
      androidBridge.speakJa(text, gender);
      return;
    } catch {
      // fall through to Web Speech API
    }
  }

  if (!('speechSynthesis' in window)) {
    speechErrorListener?.('この端末/ブラウザは音声読み上げ（Web Speech API）に非対応です');
    return;
  }

  try {
    const synth = window.speechSynthesis;

    const runSpeak = () => {
      const utt = new SpeechSynthesisUtterance(text);
      utt.lang = 'ja-JP';
      const voices = synth.getVoices();
      const jaVoices = voices.filter((v) => v.lang.toLowerCase().startsWith('ja'));
      if (voiceName !== 'auto') {
        const chosen =
          jaVoices.find((v) => v.name === voiceName) ||
          voices.find((v) => v.name === voiceName);
        if (chosen) {
          utt.voice = chosen;
        }
      }
      if (!utt.voice && jaVoices.length > 0) {
        if (gender === 'male') {
          const male =
            jaVoices.find((v) => /otoya|ichiro|keita|naoki|male|man|jad/i.test(v.name)) ||
            jaVoices[jaVoices.length - 1];
          utt.voice = male;
        } else {
          const female =
            jaVoices.find((v) => /kyoko|nanami|haruka|sayaka|female|woman|jac/i.test(v.name)) ||
            jaVoices[0];
          utt.voice = female;
        }
      }
      utt.pitch = effectivePitch;
      utt.rate = rate;
      utt.volume = volFloat;

      activeUtterance = utt;
      utt.onend = () => {
        if (activeUtterance === utt) activeUtterance = null;
      };
      utt.onerror = (ev) => {
        if (activeUtterance === utt) activeUtterance = null;
        const errCode = (ev as unknown as {error?: string})?.error;
        if (errCode && errCode !== 'interrupted' && errCode !== 'canceled') {
          speechErrorListener?.(
            voices.length === 0
              ? 'このブラウザに日本語音声エンジンが見つかりません（Androidアプリ版または端末のTTS設定をご確認ください）'
              : `音声再生エラー (${errCode})`
          );
        }
      };

      if (synth.paused) {
        synth.resume?.();
      }
      synth.speak(utt);
      if (synth.paused) {
        synth.resume?.();
      }
    };

    if (pendingSpeechTimer !== null) {
      window.clearTimeout(pendingSpeechTimer);
      pendingSpeechTimer = null;
    }

    const sinceCancel = Date.now() - lastCancelAt;
    if (synth.speaking || synth.pending) {
      synth.cancel();
      lastCancelAt = Date.now();
      pendingSpeechTimer = window.setTimeout(() => {
        pendingSpeechTimer = null;
        runSpeak();
      }, 110);
    } else if (sinceCancel < 110) {
      pendingSpeechTimer = window.setTimeout(() => {
        pendingSpeechTimer = null;
        runSpeak();
      }, 110 - sinceCancel);
    } else {
      runSpeak();
    }
  } catch {
    // ignore speech errors
  }
}

export function triggerObserveFeedback(sound: SoundSettings, pointName: string) {
  const beepVol = getBeepVolumePct(sound);
  if (sound.measureSuccess === 'beep') {
    playSuccessBeep(sound);
  } else {
    vibrateDevice([40, 35, 65], sound);
  }
  if (sound.observeRecordGuide === 'voice') {
    speakJa(`${pointName}、記録しました`, sound);
  } else if (sound.observeRecordGuide === 'beep') {
    playTone(1567.98, 0.14, 0.075, 0.22, beepVol, 'triangle');
  }
}

export function triggerStakeGuideFeedback(sound: SoundSettings, phrase: string) {
  const beepVol = getBeepVolumePct(sound);
  vibrateDevice([35, 30, 55], sound);
  if (sound.stakeDistanceGuide === 'beep') {
    playTone(1174.66, 0.12, 0.075, 0, beepVol, 'triangle');
  } else if (sound.stakeDistanceGuide === 'voice') {
    speakJa(phrase, sound);
  }
}

export function triggerOriginTieFeedback(sound: SoundSettings, phrase: string) {
  const beepVol = getBeepVolumePct(sound);
  if (sound.originComplete === 'beep') {
    playOriginBeep(sound);
  } else {
    vibrateDevice([50, 40, 80], sound);
  }
  if (sound.originTieGuide === 'voice') {
    speakJa(phrase, sound);
  } else if (sound.originTieGuide === 'beep') {
    playTone(1480, 0.14, 0.08, 0.25, beepVol, 'triangle');
  }
}

export function triggerConnectionFeedback(
  sound: SoundSettings,
  kind: 'connected' | 'verified' | 'disconnected' | 'error' | 'info',
  phrase: string
) {
  const mode = sound.connectionGuide ?? 'voice';
  const beepVol = getBeepVolumePct(sound);
  if (kind === 'connected') {
    playSuccessBeep(sound);
  } else if (kind === 'verified') {
    playOriginBeep(sound);
  } else if (kind === 'disconnected' || kind === 'error') {
    playErrorBeep(sound);
  } else {
    vibrateDevice(22, sound);
    if (mode === 'beep') {
      playTone(1244.51, 0.1, 0.07, 0, beepVol, 'triangle');
    }
  }

  if (mode === 'voice') {
    speakJa(phrase, sound);
  } else if (mode === 'beep' && (kind === 'connected' || kind === 'verified')) {
    playTone(1567.98, 0.13, 0.075, 0.22, beepVol, 'triangle');
  }
}

export function triggerPrismLockFeedback(
  sound: SoundSettings,
  phrase = 'プリズムをキャッチしました'
) {
  const mode = sound.connectionGuide ?? 'voice';
  playPrismLockBeep(sound);
  vibrateDevice([70, 45, 110], sound);
  if (mode === 'voice') {
    speakJa(phrase, sound);
  }
}

export interface SoundEffectPreviewItem {
  id: 'uiTap' | 'measuringTone' | 'measureSuccess' | 'errorAlert' | 'originComplete';
  label: string;
  desc: string;
}

export const SOUND_EFFECT_PREVIEW_LIST: SoundEffectPreviewItem[] = [
  {id: 'uiTap', label: '通常操作音', desc: 'ボタン・タブ操作時のタップ音 (1320Hz)'},
  {id: 'measuringTone', label: '測距中の音', desc: '測距待機中の連続ビープ (1760Hz×2)'},
  {id: 'measureSuccess', label: '測定・保存・接続完了', desc: '記録・接続成功の2音チャイム'},
  {id: 'errorAlert', label: 'エラー・測距ミス・接続切れ', desc: '警告・エラー時の低音アラート'},
  {id: 'originComplete', label: '原点確定・観測終了', desc: '水平角セット・応答確認の3音チャイム'},
];

export interface VoicePreviewItem {
  id: string;
  category: 'stakeDistanceGuide' | 'observeRecordGuide' | 'originTieGuide' | 'connectionGuide';
  categoryLabel: string;
  label: string;
  phrase: string;
  connKind?: 'connected' | 'verified' | 'disconnected' | 'error' | 'info';
}

export const VOICE_GUIDE_PREVIEW_LIST: VoicePreviewItem[] = [
  {
    id: 'voice_stake_in_tol',
    category: 'stakeDistanceGuide',
    categoryLabel: '測設距離案内',
    label: '測設 許容範囲内',
    phrase: '許容範囲内です。打設位置です。',
  },
  {
    id: 'voice_obs_record',
    category: 'observeRecordGuide',
    categoryLabel: '観測・記録',
    label: '観測ポイント記録',
    phrase: 'P101、記録しました',
  },
  {
    id: 'voice_obs_angle',
    category: 'observeRecordGuide',
    categoryLabel: '観測・記録',
    label: '角度のみ記録 (HV)',
    phrase: 'P101 角度記録、記録しました',
  },
  {
    id: 'voice_obs_stake_done',
    category: 'observeRecordGuide',
    categoryLabel: '観測・記録',
    label: '測設完了記録',
    phrase: 'P101 測設完了、記録しました',
  },
  {
    id: 'voice_origin_hzero',
    category: 'originTieGuide',
    categoryLabel: '原点移動・対辺測定',
    label: '水平角 0セット',
    phrase: '水平角をゼロにセットしました',
  },
  {
    id: 'voice_tie_start',
    category: 'originTieGuide',
    categoryLabel: '原点移動・対辺測定',
    label: '対辺 始点測定',
    phrase: '対辺始点を測定しました',
  },
  {
    id: 'voice_tie_dist',
    category: 'originTieGuide',
    categoryLabel: '原点移動・対辺測定',
    label: '対辺 水平距離読み上げ',
    phrase: '水平距離 12.34 メートル',
  },
  {
    id: 'voice_conn_demo',
    category: 'connectionGuide',
    categoryLabel: '接続・追尾・機器状態',
    label: 'デモ接続完了',
    phrase: 'デモモードに接続しました',
    connKind: 'connected',
  },
  {
    id: 'voice_conn_bt_ok',
    category: 'connectionGuide',
    categoryLabel: '接続・追尾・機器状態',
    label: 'Bluetooth 接続完了',
    phrase: 'ブルートゥースで接続しました',
    connKind: 'connected',
  },
  {
    id: 'voice_conn_s5_verified',
    category: 'connectionGuide',
    categoryLabel: '接続・追尾・機器状態',
    label: 'S5 応答確認',
    phrase: 'トリンブルS5の応答を確認しました',
    connKind: 'verified',
  },
  {
    id: 'voice_conn_bt_err',
    category: 'connectionGuide',
    categoryLabel: '接続・追尾・機器状態',
    label: 'Bluetooth 接続失敗',
    phrase: 'ブルートゥース接続に失敗しました',
    connKind: 'error',
  },
  {
    id: 'voice_conn_lost',
    category: 'connectionGuide',
    categoryLabel: '接続・追尾・機器状態',
    label: 'TS 接続切断',
    phrase: 'TSとの接続が切れました',
    connKind: 'disconnected',
  },
  {
    id: 'voice_conn_searching',
    category: 'connectionGuide',
    categoryLabel: '接続・追尾・機器状態',
    label: 'プリズムサーチ開始',
    phrase: 'プリズムをサーチします',
    connKind: 'info',
  },
  {
    id: 'voice_conn_locked',
    category: 'connectionGuide',
    categoryLabel: '接続・追尾・機器状態',
    label: 'プリズムロック',
    phrase: 'プリズムをロックしました',
    connKind: 'info',
  },
  {
    id: 'voice_conn_not_found',
    category: 'connectionGuide',
    categoryLabel: '接続・追尾・機器状態',
    label: 'プリズム未検出',
    phrase: 'プリズムが見つかりませんでした',
    connKind: 'info',
  },
  {
    id: 'voice_conn_track_auto',
    category: 'connectionGuide',
    categoryLabel: '接続・追尾・機器状態',
    label: '自動追尾切替',
    phrase: '自動追尾に切り替えました',
    connKind: 'info',
  },
  {
    id: 'voice_conn_track_fine',
    category: 'connectionGuide',
    categoryLabel: '接続・追尾・機器状態',
    label: 'ファインロック切替',
    phrase: 'ファインロックに切り替えました',
    connKind: 'info',
  },
  {
    id: 'voice_conn_track_manual',
    category: 'connectionGuide',
    categoryLabel: '接続・追尾・機器状態',
    label: '手動視準切替',
    phrase: '手動視準に切り替えました',
    connKind: 'info',
  },
  {
    id: 'voice_conn_face',
    category: 'connectionGuide',
    categoryLabel: '接続・追尾・機器状態',
    label: '正反反転',
    phrase: '反転、F2',
    connKind: 'info',
  },
  {
    id: 'voice_conn_tilt_warn',
    category: 'connectionGuide',
    categoryLabel: '接続・追尾・機器状態',
    label: 'チルト範囲外警告',
    phrase: 'チルトが範囲外です。整準を確認してください',
    connKind: 'error',
  },
];
