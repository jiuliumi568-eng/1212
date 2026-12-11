import {
  BluetoothShutterConfig,
  RemoteButtonBinding,
  RemoteShutterAction,
} from '../types/survey';

export const REMOTE_SHUTTER_ACTIONS: Array<{
  id: RemoteShutterAction;
  label: string;
  shortLabel: string;
}> = [
  {id: 'measure_store', label: '観測＆記録（測設時は測設記録）', shortLabel: '観測・記録'},
  {id: 'measure_only', label: '単発測距のみ（記録なし）', shortLabel: '単発測距'},
  {id: 'search_prism', label: 'プリズムサーチ', shortLabel: 'サーチ'},
  {id: 'toggle_tracking', label: '追尾モード切替 (Auto/Fine/手動)', shortLabel: '追尾切替'},
  {id: 'change_face', label: '正反反転 (F1 ⇔ F2)', shortLabel: '正反反転'},
  {id: 'next_target', label: '次の点へ（測点+1 / 測設次点）', shortLabel: '次点 +1'},
  {id: 'prev_target', label: '前の点へ（測点-1 / 測設前点）', shortLabel: '前点 -1'},
  {id: 'toggle_tracklight', label: 'ガイドライト ON / OFF', shortLabel: 'ガイド光'},
  {id: 'toggle_laser', label: 'レーザーポインタ ON / OFF', shortLabel: 'レーザー'},
  {id: 'toggle_level', label: '電子気泡管 表示 / 閉じる', shortLabel: '気泡管'},
  {id: 'none', label: '割り当てなし', shortLabel: 'なし'},
];

export const DEFAULT_REMOTE_BINDINGS: RemoteButtonBinding[] = [
  {
    id: 'vol_up',
    name: 'VOL_UP (音量＋)',
    key: 'AudioVolumeUp',
    altKeys: ['VolumeUp'],
    action: 'measure_store',
  },
  {
    id: 'vol_down',
    name: 'VOL_DOWN (音量－)',
    key: 'AudioVolumeDown',
    altKeys: ['VolumeDown'],
    action: 'search_prism',
  },
  {
    id: 'track_prev',
    name: '曲戻り (⏮)',
    key: 'MediaTrackPrevious',
    altKeys: ['MediaPreviousTrack'],
    action: 'prev_target',
  },
  {
    id: 'track_next',
    name: '曲送り (⏭)',
    key: 'MediaTrackNext',
    altKeys: ['MediaNextTrack'],
    action: 'next_target',
  },
  {
    id: 'media_stop',
    name: '停止 (⏹ / ⏯)',
    key: 'MediaStop',
    altKeys: ['MediaPlayPause', 'MediaPlay', 'MediaPause', 'Pause'],
    action: 'toggle_tracking',
  },
  {
    id: 'hid_enter',
    name: 'シャッター / Enter',
    key: 'Enter',
    altKeys: ['Camera'],
    action: 'measure_store',
  },
];

export function cloneDefaultRemoteBindings(): RemoteButtonBinding[] {
  return DEFAULT_REMOTE_BINDINGS.map((b) => ({
    ...b,
    altKeys: b.altKeys ? [...b.altKeys] : undefined,
  }));
}

export function normalizeShutterConfig(
  raw?: Partial<BluetoothShutterConfig>
): BluetoothShutterConfig & {bindings: RemoteButtonBinding[]} {
  const baseBindings = cloneDefaultRemoteBindings();

  let bindings: RemoteButtonBinding[];
  if (Array.isArray(raw?.bindings) && raw.bindings.length > 0) {
    const byId = new Map(raw.bindings.map((b) => [b.id, b]));
    const mergedDefaults = baseBindings.map((def) => {
      const saved = byId.get(def.id);
      return saved ? {...def, ...saved} : def;
    });
    const defaultIds = new Set(baseBindings.map((d) => d.id));
    const extras = raw.bindings.filter((b) => !defaultIds.has(b.id));
    bindings = [...mergedDefaults, ...extras];
  } else {
    bindings = baseBindings;
    // Migrate legacy single triggerKey if user previously assigned a custom key (e.g. Space)
    if (raw?.triggerKey && raw.triggerKey !== 'Enter' && raw.triggerKey !== 'AudioVolumeUp') {
      const customExists = bindings.some(
        (b) => b.key === raw.triggerKey || b.altKeys?.includes(raw.triggerKey!)
      );
      if (!customExists) {
        bindings.push({
          id: 'custom_legacy',
          name: raw.triggerLabel || raw.triggerKey,
          key: raw.triggerKey,
          action: 'measure_store',
        });
      }
    }
  }

  const measureBinding = bindings.find((b) => b.action === 'measure_store');
  return {
    enabled: raw?.enabled ?? true,
    triggerKey: measureBinding?.key ?? raw?.triggerKey ?? 'Enter',
    triggerLabel: measureBinding?.name ?? raw?.triggerLabel ?? 'Enter (標準HID)',
    debounceMs: raw?.debounceMs ?? 600,
    bindings,
  };
}

export function formatRemoteKeyDisplay(key: string): string {
  switch (key) {
    case ' ':
      return 'Space';
    case 'AudioVolumeUp':
    case 'VolumeUp':
      return 'VOL_UP (AudioVolumeUp)';
    case 'AudioVolumeDown':
    case 'VolumeDown':
      return 'VOL_DOWN (AudioVolumeDown)';
    case 'MediaTrackPrevious':
    case 'MediaPreviousTrack':
      return '曲戻り (MediaTrackPrevious)';
    case 'MediaTrackNext':
    case 'MediaNextTrack':
      return '曲送り (MediaTrackNext)';
    case 'MediaStop':
      return '停止 (MediaStop)';
    case 'MediaPlayPause':
      return '再生/一時停止 (MediaPlayPause)';
    default:
      return key;
  }
}

export function matchRemoteBinding(
  bindings: RemoteButtonBinding[],
  eventKey: string
): RemoteButtonBinding | undefined {
  const lower = eventKey.toLowerCase();
  return bindings.find((b) => {
    if (b.key === eventKey || b.key.toLowerCase() === lower) return true;
    return b.altKeys?.some((alt) => alt === eventKey || alt.toLowerCase() === lower) ?? false;
  });
}

export function getActionShortLabel(action: RemoteShutterAction): string {
  return REMOTE_SHUTTER_ACTIONS.find((a) => a.id === action)?.shortLabel ?? action;
}
