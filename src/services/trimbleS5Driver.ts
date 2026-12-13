import {
  CommLogEntry,
  ConnectionMode,
  EdmMode,
  S5Telemetry,
  StationSetup,
  TrackingMode,
} from '../types/survey';
import {
  bytesToHex,
  decodeTrimbleS5Packet,
  S5_TILT_COUNTS_PER_ARCSEC,
  S5_VEL_UNITS_PER_DEG_PER_SEC,
  slipEncode,
  SlipStreamDecoder,
} from '../utils/protocolAnalyzer';
import {
  calcAzimuthAndDist,
  calcPPM,
  degToRad,
  formatAngleShort,
  normalizeRad,
  signedAngleDiffRad,
} from '../utils/surveyMath';

// Minimal Web Bluetooth TypeScript declarations for browser APIs
interface BluetoothDeviceLike {
  name?: string;
  addEventListener?: (event: string, cb: () => void) => void;
  gatt?: {
    connect: () => Promise<{
      getPrimaryService: (uuid: string) => Promise<{
        getCharacteristic: (uuid: string) => Promise<{
          startNotifications: () => Promise<void>;
          addEventListener: (event: string, cb: (e: unknown) => void) => void;
          writeValue: (val: BufferSource) => Promise<void>;
        }>;
      }>;
    }>;
    disconnect: () => void;
  };
}

// Nordic UART Service UUIDs commonly used by Trimble / BLE Serial adapters
const NUS_SERVICE_UUID = '6e400001-b5a3-f393-e0a9-e50e24dcca9e';
const NUS_RX_CHAR_UUID = '6e400002-b5a3-f393-e0a9-e50e24dcca9e';
const NUS_TX_CHAR_UUID = '6e400003-b5a3-f393-e0a9-e50e24dcca9e';

// Verified safe ceiling for Trimble S5 0x73 servo velocity commands
const MAX_S5_JOG_HA_DEG_S = 40.0;
const MAX_S5_JOG_VA_DEG_S = 25.0;

// Decoded from real Trimble S5 5 DR Plus (btsnoop_hci.log)
export const S5_KEEPALIVE_FRAME = new Uint8Array([0xff]);

export function buildS5StopFrame(): Uint8Array {
  return new Uint8Array([0x13, 0x07, 0x00, 0x01, 0x02, 0x5b, 0x40]);
}

export function buildS5JogFrame(velHaUnits: number, velVaUnits: number): Uint8Array {
  const buf = new Uint8Array(19);
  const view = new DataView(buf.buffer);
  buf[0] = 0x13;
  view.setUint16(1, 19, true);
  buf[3] = 0x01;
  buf[4] = 0x02;
  buf[5] = 0x73;
  buf[6] = 0x40;
  view.setInt32(7, Math.round(velHaUnits), true);
  view.setInt32(11, Math.round(velVaUnits), true);
  buf[15] = 0x02;
  buf[16] = 0x08;
  buf[17] = 0x00;
  buf[18] = 0x00;
  return buf;
}

export function buildS5DateSyncFrame(date = new Date()): Uint8Array {
  const buf = new Uint8Array(11);
  const view = new DataView(buf.buffer);
  buf[0] = 0x13;
  view.setUint16(1, 11, true);
  buf[3] = 0x01;
  buf[4] = 0x02;
  buf[5] = 0xbf;
  buf[6] = 0x40;
  view.setUint16(7, date.getFullYear(), true);
  buf[9] = date.getMonth() + 1;
  buf[10] = date.getDate();
  return buf;
}

export function buildS5MeasureFrame(modeByte = 0x02): Uint8Array {
  return new Uint8Array([0x13, 0x08, 0x00, 0x01, 0x02, 0x69, 0x40, modeByte & 0xff]);
}

export function buildS5TurnToFrame(haRad: number, vaRad: number): Uint8Array {
  const twoPi = Math.PI * 2;
  const normHa = ((haRad % twoPi) + twoPi) % twoPi;
  const normVa = ((vaRad % twoPi) + twoPi) % twoPi;
  const haUnits = Math.round((normHa / twoPi) * 4_000_000) % 4_000_000;
  const vaUnits = Math.round((normVa / twoPi) * 4_000_000) % 4_000_000;
  const buf = new Uint8Array(20);
  const view = new DataView(buf.buffer);
  buf[0] = 0x13;
  view.setUint16(1, 20, true);
  buf[3] = 0x01;
  buf[4] = 0x02;
  buf[5] = 0x6e;
  buf[6] = 0x40;
  buf[7] = 0x03;
  view.setUint32(8, haUnits, true);
  view.setUint32(12, vaUnits, true);
  buf[16] = 0x64;
  buf[17] = 0x00;
  buf[18] = 0x00;
  buf[19] = 0x00;
  return buf;
}

export function buildS5TrackingModeFrame(modeA: number, modeB: number): Uint8Array {
  return new Uint8Array([0x13, 0x0b, 0x00, 0x01, 0x02, 0x99, 0x40, modeA & 0xff, 0x01, modeB & 0xff, 0x01]);
}

export function buildS5SearchInitFrame(): Uint8Array {
  return new Uint8Array([0x13, 0x07, 0x00, 0x01, 0x02, 0x98, 0x40]);
}

export function buildS5SearchStartFrame(): Uint8Array {
  return new Uint8Array([0x13, 0x0a, 0x00, 0x01, 0x02, 0x6b, 0x40, 0x02, 0x02, 0x01]);
}

export function buildS5EdmConfigFrame(): Uint8Array {
  return new Uint8Array([0x13, 0x0f, 0x00, 0x01, 0x02, 0x78, 0x40, 0x01, 0x00, 0x00, 0x00, 0x7c, 0x15, 0x00, 0x00]);
}

export function buildS5AtmConfigFrame(): Uint8Array {
  return new Uint8Array([
    0x13, 0x18, 0x00, 0x01, 0x02, 0x6d, 0x40,
    0x40, 0x42, 0x0f, 0x00, 0x4b, 0xcd, 0x11, 0x00, 0x00, 0x00, 0x00, 0x00, 0x0b, 0x8b, 0x02, 0x00, 0x00,
  ]);
}

export function buildS5PreSessionFrame(
  op: number,
  endpoint = 0x02,
  from = 0x00,
  to = 0x02
): Uint8Array {
  return new Uint8Array([
    0x0b,
    0x0c,
    0x00,
    from & 0xff,
    to & 0xff,
    op & 0xff,
    endpoint & 0xff,
    0x39,
    0x30,
    0x00,
    0x00,
    0x00,
  ]);
}

export function getS5PreSessionFrames(endpoint = 0x02): Uint8Array[] {
  return [
    buildS5PreSessionFrame(0x09, 0x00, 0x00, 0x00),
    buildS5PreSessionFrame(0x01, endpoint, 0x00, 0x02),
    buildS5PreSessionFrame(0x0b, endpoint, 0x00, 0x02),
  ];
}

const KNOWN_S5_AUTH_CHALLENGES: Record<string, [number, number, number, number]> = {
  '50AFA46B': [0xef, 0x3d, 0x76, 0x09],
  F9CECF37: [0xc1, 0x30, 0x53, 0x27],
  '04AC6A25': [0xe6, 0x39, 0xef, 0xf3],
  '2551D85D': [0x90, 0x7e, 0x58, 0x78],
  E44AE72E: [0x22, 0x16, 0x08, 0xb2],
};

export function computeS5AuthResponse(
  challenge: Uint8Array | number[]
): {response: Uint8Array; matchedKnown: boolean; challengeHex: string} {
  const bytes = Array.from(challenge.slice(0, 4));
  const challengeHex = bytes.map((b) => b.toString(16).padStart(2, '0').toUpperCase()).join('');
  const known = KNOWN_S5_AUTH_CHALLENGES[challengeHex];
  if (known) {
    return {response: new Uint8Array(known), matchedKnown: true, challengeHex};
  }
  return {
    response: new Uint8Array([0xef, 0x3d, 0x76, 0x09]),
    matchedKnown: false,
    challengeHex,
  };
}

export function buildS5AuthResponseFrame(responseBytes: Uint8Array | number[]): Uint8Array {
  const r = Array.from(responseBytes);
  return new Uint8Array([
    0x13,
    0x0b,
    0x00,
    0x01,
    0x02,
    0xa1,
    0x40,
    r[0] ?? 0,
    r[1] ?? 0,
    r[2] ?? 0,
    r[3] ?? 0,
  ]);
}

export function getS5SessionInitFrames(): Uint8Array[] {
  return [
    new Uint8Array([0x13, 0x09, 0x00, 0x01, 0x02, 0xa0, 0x40, 0x64, 0x00]),
    new Uint8Array([0x13, 0x0b, 0x00, 0x01, 0x02, 0xa1, 0x40, 0xef, 0x3d, 0x76, 0x09]),
    buildS5StopFrame(),
    new Uint8Array([0x13, 0x07, 0x00, 0x01, 0x02, 0xab, 0x40]),
    new Uint8Array([0x13, 0x07, 0x00, 0x01, 0x02, 0xa2, 0x40]),
    buildS5DateSyncFrame(),
    new Uint8Array([0x13, 0x08, 0x00, 0x01, 0x02, 0xe4, 0x40, 0x02]),
    new Uint8Array([0x13, 0x07, 0x00, 0x01, 0x02, 0xad, 0x40]),
    new Uint8Array([0x13, 0x08, 0x00, 0x01, 0x02, 0x68, 0x40, 0x05]),
    buildS5TrackingModeFrame(0x01, 0x02),
    new Uint8Array([0x13, 0x07, 0x00, 0x01, 0x02, 0xae, 0x40]),
    new Uint8Array([0x13, 0x07, 0x00, 0x01, 0x02, 0x9f, 0x40]),
    new Uint8Array([0x13, 0x07, 0x00, 0x01, 0x02, 0xbd, 0x40]),
    new Uint8Array([0x13, 0x09, 0x00, 0x01, 0x02, 0x87, 0x40, 0x00, 0x00]),
    buildS5TrackingModeFrame(0x02, 0x02),
    new Uint8Array([0x13, 0x08, 0x00, 0x01, 0x02, 0x97, 0x40, 0x04]),
    new Uint8Array([0x13, 0x08, 0x00, 0x01, 0x02, 0x97, 0x40, 0x01]),
    buildS5AtmConfigFrame(),
  ];
}

export function getS5HandshakeFrames(): Uint8Array[] {
  return [...getS5PreSessionFrames(), ...getS5SessionInitFrames()];
}

export interface SimPrismState {
  x: number;
  y: number;
  z: number;
}

export interface AndroidBluetoothDevice {
  name: string;
  address: string;
  deviceType: 'SPP' | 'BLE' | 'DUAL' | 'UNKNOWN';
  bonded: boolean;
  rssi?: number;
}

export interface AndroidBluetoothStatus {
  supported: boolean;
  enabled: boolean;
  hasPermission: boolean;
  devices: AndroidBluetoothDevice[];
}

export type FtJoystickPresetId =
  | '0123_udlr'
  | '0123_lrud'
  | '1234_udlr'
  | '1234_lrud'
  | 'custom';

export interface FtJoystickConfig {
  presetId: FtJoystickPresetId;
  up: number;
  down: number;
  left: number;
  right: number;
  speedLevels: [number, number, number];
  calibrated: boolean;
}

export const FT_JOYSTICK_CALIB_STORAGE_KEY = 's5_ft_joystick_calib_v1';

export const FT_JOYSTICK_PRESETS: Array<{
  id: Exclude<FtJoystickPresetId, 'custom'>;
  label: string;
  config: FtJoystickConfig;
}> = [
  {
    id: '0123_udlr',
    label: '0始まり 上下左右 (0:上 1:下 2:左 3:右)',
    config: {
      presetId: '0123_udlr',
      up: 0,
      down: 1,
      left: 2,
      right: 3,
      speedLevels: [0, 1, 2],
      calibrated: false,
    },
  },
  {
    id: '0123_lrud',
    label: '0始まり 左右上下 (0:左 1:右 2:上 3:下)',
    config: {
      presetId: '0123_lrud',
      up: 2,
      down: 3,
      left: 0,
      right: 1,
      speedLevels: [0, 1, 2],
      calibrated: false,
    },
  },
  {
    id: '1234_udlr',
    label: '1始まり 上下左右 (1:上 2:下 3:左 4:右)',
    config: {
      presetId: '1234_udlr',
      up: 1,
      down: 2,
      left: 3,
      right: 4,
      speedLevels: [1, 2, 3],
      calibrated: false,
    },
  },
  {
    id: '1234_lrud',
    label: '1始まり 左右上下 (1:左 2:右 3:上 4:下)',
    config: {
      presetId: '1234_lrud',
      up: 3,
      down: 4,
      left: 1,
      right: 2,
      speedLevels: [1, 2, 3],
      calibrated: false,
    },
  },
];

export interface AndroidS5BridgeApi {
  isAndroidNative: () => boolean;
  getBluetoothStatusJson: () => string;
  requestBluetoothPermissions: () => void;
  openBluetoothSettings: () => void;
  startBluetoothScan: () => void;
  stopBluetoothScan: () => void;
  connectBluetooth: (address: string) => void;
  writeBase64: (base64: string) => void;
  disconnect: () => void;
  saveTextFile: (filename: string, content: string) => void;
  shareTextFile: (filename: string, content: string) => void;
  isFtConnectInstalled?: () => boolean;
  openFtConnectApp?: () => boolean;
  connectFtConnectBluetooth?: (address: string, deviceType: number) => void;
  ftConnectObserve?: (requestId: string, withDistance: boolean) => void;
  ftConnectStartTrackingRpc?: (requestId: string, enableAutolock: boolean) => void;
  ftConnectStopTrackingRpc?: (requestId: string) => void;
  ftConnectSearch?: (requestId: string, hRangeDeg: number, vRangeDeg: number) => void;
  ftConnectTurnTo?: (requestId: string, haRad: number, vaRad: number) => void;
  ftConnectTurnBy?: (requestId: string, deltaHaRad: number, deltaVaRad: number) => void;
  ftConnectTurnByNoUnlock?: (requestId: string, deltaHaRad: number, deltaVaRad: number) => void;
  ftConnectJoystick?: (direction: number, speed: number) => void;
  ftConnectStop?: () => void;
  ftConnectStopSearch?: () => void;
  ftConnectStopObserve?: () => void;
  ftConnectGetSettingsRpc?: (requestId: string) => void;
  ftConnectSetLockMode?: (lockMode: number) => void;
  ftConnectSetLockModeRpc?: (requestId: string, lockMode: number) => void;
  ftConnectSetTarget?: (
    targetType: number,
    activeTargetId: number,
    useLaser: boolean,
    guideLight: boolean
  ) => void;
  ftConnectSetTargetRpc?: (
    requestId: string,
    targetType: number,
    activeTargetId: number,
    useLaser: boolean,
    guideLight: boolean
  ) => void;
  ftConnectSetGuideLight?: (enabled: boolean) => void;
  ftConnectSetGuideLightRpc?: (requestId: string, enabled: boolean) => void;
  ftConnectSetStatusLight?: (enabled: boolean) => void;
  ftConnectSetStatusLightRpc?: (requestId: string, enabled: boolean) => void;
  setRemoteShutterIntercept?: (enabled: boolean, captureActive: boolean) => void;
  isScreenPinned?: () => boolean;
  isImmersiveModeEnabled?: () => boolean;
  startScreenPinning?: (enableImmersive: boolean) => void;
  stopScreenPinning?: () => void;
  setImmersiveMode?: (enabled: boolean) => void;
  openScreenPinningSettings?: () => void;
}

function getAndroidBridge(): AndroidS5BridgeApi | null {
  if (typeof window === 'undefined') return null;
  const b = (window as unknown as {AndroidS5Bridge?: AndroidS5BridgeApi}).AndroidS5Bridge;
  return b && typeof b.isAndroidNative === 'function' && b.isAndroidNative() ? b : null;
}

function uint8ToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function base64ToUint8(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

type TelemetryListener = (telemetry: S5Telemetry, simPrism: SimPrismState) => void;
type LogListener = (entry: CommLogEntry) => void;
type DisconnectListener = (reason: string) => void;

export class TrimbleS5Driver {
  private mode: ConnectionMode = 'simulator';
  private bleDevice: BluetoothDeviceLike | null = null;
  private bleWriteChar: {writeValue: (val: BufferSource) => Promise<void>} | null = null;

  private slipDecoder = new SlipStreamDecoder();
  private asciiBuffer = '';
  private keepaliveTimer: number | null = null;
  private simJogTimer: number | null = null;
  private discreteJogStopTimer: number | null = null;
  private jogWatchdogTimer: number | null = null;
  private jogKeepAliveTimer: number | null = null;
  private ftJogKeepAliveTimer: number | null = null;
  private lastFtMonitoringAt = 0;
  private streamRxCount = 0;
  private s5ResponseCount = 0;
  private slewLoopToken = 0;
  private slewLoopActive = false;
  private simSlewResolve: ((ok: boolean) => void) | null = null;
  private handshakeSeq = 0;
  private connectedBtAddress: string | null = null;
  private pendingAndroidConnectCancel: (() => void) | null = null;
  private slipFrameWaiters = new Set<{
    predicate: (frame: Uint8Array, info: ReturnType<typeof decodeTrimbleS5Packet>) => boolean;
    resolve: (frame: Uint8Array | null) => void;
    timer: number;
  }>();
  private ftConnectWaiters = new Map<
    string,
    {resolve: (data: Record<string, unknown>) => void; reject: (err: Error) => void; timer: number}
  >();
  private ftConnectReqSeq = 0;
  private ftConnectConnected = false;
  private ftConnectDeviceType = 2;
  private ftConnectActiveTargetId = 0;
  private ftConnectActiveTargetType: 0 | 1 | 2 = 0;
  private preDrFtConnectTargetType: 0 | 2 = 0;
  private lastFtTiltErrorAt = 0;
  private ftCleanMonitoringCount = 0;
  private continuousTrkActive = false;
  private continuousTrkToken = 0;
  private preTrkEdmMode: EdmMode | null = null;
  private preTrkTrackingMode: TrackingMode | null = null;
  private wireTxChain: Promise<void> = Promise.resolve();
  private wireTxPending = 0;
  private lastWireTxAt = 0;
  private measureChain: Promise<S5Telemetry> | null = null;
  private measureToken = 0;
  private measureAbortedToken = 0;
  private simMeasureTimer: number | null = null;
  private simMeasureResolve: (() => void) | null = null;
  private activeFtObserveReqId: string | null = null;
  private activeSlipMeasureResolvers = new Set<(frame: Uint8Array | null) => void>();
  private searchToken = 0;
  private searchAbortedToken = 0;
  private simSearchTimer: number | null = null;
  private simSearchResolve: (() => void) | null = null;
  private activeFtSearchReqId: string | null = null;
  private ftConnectSettingsSyncUntil = 0;
  private ftInitialSettingsApplied = false;
  private desiredNonDrTargetKind: 'prism' | 'sheet' = 'prism';
  private pendingFtSettingsChain: Promise<unknown> = Promise.resolve();
  private edmConfigSynced = false;
  private preDrTrackingMode: TrackingMode | null = null;
  private jogHoldSeq = 0;
  private jogHoldWanted = false;
  private ftJoystickConfig: FtJoystickConfig = TrimbleS5Driver.loadFtJoystickConfig();
  private ftObservedCodeMap = new Map<number, 'up' | 'down' | 'left' | 'right'>();
  private ftCalibrating = false;
  private activeFtJogMonitor: {
    intendedDir: 'up' | 'down' | 'left' | 'right';
    sentCode: number;
    speedTier: 1 | 2 | 3;
    speedVal: number;
    startHa: number;
    startVa: number;
    startFace: 1 | 2;
    startedAt: number;
    lastHa: number;
    lastVa: number;
    lastMoveAt: number;
    hasMoved: boolean;
    speedBumped: boolean;
    lastResendAt: number;
  } | null = null;

  private static isTiltErrorMessage(msg: string): boolean {
    return /tilt|チルト|整準|補償|範囲外|気泡|水準|傾|水平範囲|level|compens|bubble|plumb|out[\s_-]?of[\s_-]?range|comp/i.test(
      msg
    );
  }

  private telemetryListeners = new Set<TelemetryListener>();
  private logListeners = new Set<LogListener>();
  private disconnectListeners = new Set<DisconnectListener>();
  private simTimer: number | null = null;
  private simManualTilt: {x: number; y: number} | null = null;
  private activeSessionEndpoint = 0x02;
  private activeCmdSrc = 0x01;
  private haCircleOffsetRad = 0;

  private station: StationSetup;
  private simPrism: SimPrismState;
  private prismConstantMm = 2.0;
  private currentHt = 1.6;
  private scaleFactor = 1.0;

  private telemetry: S5Telemetry = {
    haRad: degToRad(34.5),
    vaRad: degToRad(89.1),
    sd: 24.512,
    hd: 24.509,
    vd: 0.385,
    tiltXSec: 1.4,
    tiltYSec: -0.9,
    batteryPct: 86,
    tempC: 21.5,
    pressureHpa: 1013.2,
    ppm: calcPPM(21.5, 1013.2),
    prismLocked: true,
    edmMode: 'STD',
    trackingMode: 'AUTOLOCK',
    targetKind: 'prism',
    face: 1,
    laserPointer: false,
    tracklight: true,
    laserPlummet: false,
    isMeasuring: false,
    isSearching: false,
    isSlewing: false,
  };

  constructor(initialStation: StationSetup) {
    this.station = initialStation;
    this.simPrism = {
      x: initialStation.stationX + 21.5,
      y: initialStation.stationY - 12.8,
      z: initialStation.stationZ + 0.35,
    };
    if (TrimbleS5Driver.isAndroidNative()) {
      this.mode = TrimbleS5Driver.isFtConnectAvailable() ? 'android_ftconnect' : 'android_bt';
      this.telemetry.haRad = 0;
      this.telemetry.vaRad = degToRad(90);
      this.telemetry.sd = 0;
      this.telemetry.hd = 0;
      this.telemetry.vd = 0;
      this.telemetry.tiltXSec = 0;
      this.telemetry.tiltYSec = 0;
      this.telemetry.batteryPct = 0;
      this.telemetry.prismLocked = false;
      this.telemetry.s5Verified = false;
    } else {
      this.syncSimFromPrism();
    }
  }

  public getTelemetry(): S5Telemetry {
    return {...this.telemetry};
  }

  public getSimPrism(): SimPrismState {
    return {...this.simPrism};
  }

  public getMode(): ConnectionMode {
    return this.mode;
  }

  private static isValidDistinctJoystickCodes(
    up: number,
    down: number,
    left: number,
    right: number
  ): boolean {
    const codes = [up, down, left, right];
    if (!codes.every((c) => Number.isInteger(c) && c >= 0 && c <= 4)) return false;
    if (new Set(codes).size !== 4) return false;
    const allZeroBased = codes.every((c) => c >= 0 && c <= 3);
    const allOneBased = codes.every((c) => c >= 1 && c <= 4);
    return allZeroBased || allOneBased;
  }

  private static loadFtJoystickConfig(): FtJoystickConfig {
    const fallback: FtJoystickConfig = {
      ...FT_JOYSTICK_PRESETS[0].config,
      speedLevels: [...FT_JOYSTICK_PRESETS[0].config.speedLevels] as [number, number, number],
    };
    try {
      const raw = localStorage.getItem(FT_JOYSTICK_CALIB_STORAGE_KEY);
      if (!raw) return fallback;
      const p = JSON.parse(raw);
      if (
        typeof p?.up === 'number' &&
        typeof p?.down === 'number' &&
        typeof p?.left === 'number' &&
        typeof p?.right === 'number' &&
        TrimbleS5Driver.isValidDistinctJoystickCodes(p.up, p.down, p.left, p.right) &&
        Array.isArray(p?.speedLevels) &&
        p.speedLevels.length === 3
      ) {
        const s0 = Math.max(0, Math.min(3, Math.round(Number(p.speedLevels[0]) || 0)));
        const s1 = Math.max(0, Math.min(3, Math.round(Number(p.speedLevels[1]) || 1)));
        const s2 = Math.max(0, Math.min(3, Math.round(Number(p.speedLevels[2]) || 2)));
        const isLegacyUncalibratedCustom = p.presetId === 'custom' && !p.calibrated;
        if (!isLegacyUncalibratedCustom) {
          return {
            presetId:
              p.presetId === '0123_udlr' ||
              p.presetId === '0123_lrud' ||
              p.presetId === '1234_udlr' ||
              p.presetId === '1234_lrud'
                ? p.presetId
                : 'custom',
            up: p.up,
            down: p.down,
            left: p.left,
            right: p.right,
            speedLevels: [s0, s1, s2],
            calibrated: Boolean(p.calibrated),
          };
        }
      }
      // Clear previously corrupted duplicate/mixed-base mapping automatically
      localStorage.removeItem(FT_JOYSTICK_CALIB_STORAGE_KEY);
    } catch {
      // ignore storage error
    }
    return fallback;
  }

  private saveFtJoystickConfig(cfg: FtJoystickConfig): void {
    if (!TrimbleS5Driver.isValidDistinctJoystickCodes(cfg.up, cfg.down, cfg.left, cfg.right)) {
      return;
    }
    this.ftJoystickConfig = {
      ...cfg,
      speedLevels: [...cfg.speedLevels] as [number, number, number],
    };
    try {
      localStorage.setItem(FT_JOYSTICK_CALIB_STORAGE_KEY, JSON.stringify(this.ftJoystickConfig));
    } catch {
      // ignore storage error
    }
  }

  public getFtJoystickConfig(): FtJoystickConfig {
    return {
      ...this.ftJoystickConfig,
      speedLevels: [...this.ftJoystickConfig.speedLevels] as [number, number, number],
    };
  }

  public setFtJoystickPreset(presetId: Exclude<FtJoystickPresetId, 'custom'>): FtJoystickConfig {
    const found = FT_JOYSTICK_PRESETS.find((p) => p.id === presetId) ?? FT_JOYSTICK_PRESETS[0];
    this.ftObservedCodeMap.clear();
    const next: FtJoystickConfig = {
      ...found.config,
      speedLevels: [...found.config.speedLevels] as [number, number, number],
      calibrated: true,
    };
    this.saveFtJoystickConfig(next);
    this.log(
      'SYS',
      `FTConnect 旋回方向プリセット切替: ${found.label} (速度=${next.speedLevels.join('/')})`
    );
    this.emitTelemetry();
    return this.getFtJoystickConfig();
  }

  private matchFtPresetId(
    up: number,
    down: number,
    left: number,
    right: number
  ): FtJoystickPresetId {
    const found = FT_JOYSTICK_PRESETS.find(
      (p) =>
        p.config.up === up &&
        p.config.down === down &&
        p.config.left === left &&
        p.config.right === right
    );
    return found ? found.id : 'custom';
  }

  private classifyDeltaDirection(
    startHa: number,
    startVa: number,
    startFace: 1 | 2,
    curHa: number,
    curVa: number,
    minMoveDeg = 0.25
  ): {
    dir: 'up' | 'down' | 'left' | 'right' | null;
    absMoveDeg: number;
    dHaDeg: number;
    physDownDeg: number;
  } {
    const dHaDeg = (signedAngleDiffRad(curHa, startHa) * 180) / Math.PI;
    const dVaDeg = (signedAngleDiffRad(curVa, startVa) * 180) / Math.PI;
    const physDownDeg = startFace === 2 ? -dVaDeg : dVaDeg;
    const absHa = Math.abs(dHaDeg);
    const absVa = Math.abs(physDownDeg);
    const absMoveDeg = Math.max(absHa, absVa);
    if (absMoveDeg < minMoveDeg) {
      return {dir: null, absMoveDeg, dHaDeg, physDownDeg};
    }
    if (absHa > absVa * 1.35) {
      return {
        dir: dHaDeg < 0 ? 'left' : 'right',
        absMoveDeg,
        dHaDeg,
        physDownDeg,
      };
    }
    if (absVa > absHa * 1.35) {
      return {
        dir: physDownDeg < 0 ? 'up' : 'down',
        absMoveDeg,
        dHaDeg,
        physDownDeg,
      };
    }
    return {dir: null, absMoveDeg, dHaDeg, physDownDeg};
  }

  private checkFtJogDirectionFeedback() {
    if (this.mode !== 'android_ftconnect' || this.ftCalibrating) return;
    const mon = this.activeFtJogMonitor;
    if (!mon || !this.jogHoldWanted) return;

    const now = Date.now();
    const stepHaDeg = Math.abs((signedAngleDiffRad(this.telemetry.haRad, mon.lastHa) * 180) / Math.PI);
    const stepVaDeg = Math.abs((signedAngleDiffRad(this.telemetry.vaRad, mon.lastVa) * 180) / Math.PI);
    if (Math.max(stepHaDeg, stepVaDeg) >= 0.03) {
      mon.lastHa = this.telemetry.haRad;
      mon.lastVa = this.telemetry.vaRad;
      mon.lastMoveAt = now;
      mon.hasMoved = true;
      return;
    }

    const f1VaDeg =
      ((this.telemetry.face === 1 ? this.telemetry.vaRad : Math.PI * 2 - this.telemetry.vaRad) *
        180) /
      Math.PI;
    const nearLimit =
      (mon.intendedDir === 'up' && f1VaDeg < 8) ||
      (mon.intendedDir === 'down' && f1VaDeg > 172);
    if (nearLimit) return;

    const bridge = getAndroidBridge();

    // Only react when fresh monitoring telemetry confirms the servo is actually stationary;
    // if FTConnect temporarily pauses monitoring broadcasts while spinning, never interrupt rotation.
    const hasFreshMonitoringSinceStart = this.lastFtMonitoringAt > mon.startedAt + 200;
    const hasFreshMonitoringSinceStop = this.lastFtMonitoringAt > mon.lastMoveAt + 480;

    // Non-destructive speed=0 recovery if the uncalibrated TS ignores speed level 0
    if (
      !mon.hasMoved &&
      !mon.speedBumped &&
      mon.speedVal === 0 &&
      hasFreshMonitoringSinceStart &&
      now - mon.startedAt >= 750
    ) {
      mon.speedBumped = true;
      mon.speedVal = 1;
      mon.lastResendAt = now;
      if (!this.ftJoystickConfig.calibrated && this.ftJoystickConfig.speedLevels[0] === 0) {
        this.saveFtJoystickConfig({
          ...this.ftJoystickConfig,
          speedLevels: [1, 2, 3],
        });
      }
      bridge?.ftConnectJoystick?.(mon.sentCode, 1);
      this.log('TX', `FTConnect 速度0無応答のため speed=1 で再送 (dir=${mon.sentCode})`);
      return;
    }

    // Keep continuous rotation alive if FTConnect finished a timed burst while the user is still holding
    if (
      mon.hasMoved &&
      hasFreshMonitoringSinceStop &&
      now - mon.lastMoveAt >= 480 &&
      now - mon.lastResendAt >= 520
    ) {
      mon.lastResendAt = now;
      bridge?.ftConnectJoystick?.(mon.sentCode, mon.speedVal);
    }
  }

  public async autoCalibrateFtJoystick(): Promise<{
    ok: boolean;
    config: FtJoystickConfig;
    message: string;
  }> {
    if (this.mode === 'simulator') {
      this.log('TX', 'FTConnect 旋回方向チェック (シミュレータ確認)');
      await new Promise((r) => setTimeout(r, 450));
      const cfg: FtJoystickConfig = {
        ...FT_JOYSTICK_PRESETS[0].config,
        speedLevels: [...FT_JOYSTICK_PRESETS[0].config.speedLevels] as [number, number, number],
        calibrated: true,
      };
      this.saveFtJoystickConfig(cfg);
      return {
        ok: true,
        config: this.getFtJoystickConfig(),
        message: 'シミュレータ環境: 旋回方向は正常です (0始まり 上下左右)',
      };
    }

    if (this.mode !== 'android_ftconnect' || !this.ftConnectConnected) {
      return {
        ok: false,
        config: this.getFtJoystickConfig(),
        message: 'FTConnect接続中に実行してください',
      };
    }

    const bridge = getAndroidBridge();
    this.ftCalibrating = true;
    this.cancelActiveSlew();
    this.jogHoldWanted = false;
    this.activeFtJogMonitor = null;
    bridge?.ftConnectStop?.();
    await new Promise((r) => setTimeout(r, 220));

    const discovered: Partial<Record<'up' | 'down' | 'left' | 'right', number>> = {};
    this.ftObservedCodeMap.clear();

    try {
      // Probe joystick direction codes 0..4 using speed=2 (valid in both 0..2 and 1..3)
      for (const code of [0, 1, 2, 3, 4]) {
        if (
          discovered.up !== undefined &&
          discovered.down !== undefined &&
          discovered.left !== undefined &&
          discovered.right !== undefined
        ) {
          break;
        }
        const sHa = this.telemetry.haRad;
        const sVa = this.telemetry.vaRad;
        const sFace = this.telemetry.face;
        bridge?.ftConnectJoystick?.(code, 2);
        await new Promise((r) => setTimeout(r, 320));
        bridge?.ftConnectStop?.();
        await new Promise((r) => setTimeout(r, 220));

        const res = this.classifyDeltaDirection(
          sHa,
          sVa,
          sFace,
          this.telemetry.haRad,
          this.telemetry.vaRad,
          0.2
        );
        this.log(
          'SYS',
          `方向自動チェック dir=${code}: 実動=${res.dir ?? '無応答'} (ΔHA=${res.dHaDeg.toFixed(2)}°, ΔVA=${res.physDownDeg.toFixed(2)}°)`
        );
        if (res.dir) {
          this.ftObservedCodeMap.set(code, res.dir);
          if (discovered[res.dir] === undefined) {
            discovered[res.dir] = code;
          }
        }
      }

      // Check whether speed=0 moves (0..2 scale) vs speed=1..3 scale
      let speedLevels: [number, number, number] = [0, 1, 2];
      const speedTestCode = discovered.left ?? discovered.right ?? discovered.down ?? discovered.up;
      if (speedTestCode !== undefined) {
        const sHa = this.telemetry.haRad;
        const sVa = this.telemetry.vaRad;
        const sFace = this.telemetry.face;
        bridge?.ftConnectJoystick?.(speedTestCode, 0);
        await new Promise((r) => setTimeout(r, 340));
        bridge?.ftConnectStop?.();
        await new Promise((r) => setTimeout(r, 180));
        const res0 = this.classifyDeltaDirection(
          sHa,
          sVa,
          sFace,
          this.telemetry.haRad,
          this.telemetry.vaRad,
          0.08
        );
        if (res0.absMoveDeg < 0.08) {
          speedLevels = [1, 2, 3];
        }
        this.log(
          'SYS',
          `速度自動チェック speed=0: 移動=${res0.absMoveDeg.toFixed(2)}° -> 速度スケール=${speedLevels.join('/')}`
        );
      }

      const foundCount = (['up', 'down', 'left', 'right'] as const).filter(
        (d) => discovered[d] !== undefined
      ).length;

      if (foundCount < 2) {
        return {
          ok: false,
          config: this.getFtJoystickConfig(),
          message: '実機からの角度変化を十分に取得できませんでした（整準・接続を確認してください）',
        };
      }

      // Fill any missing single opposite direction by deduction if 3 found
      const usedSet = new Set(Object.values(discovered));
      const allCodes = Array.from(this.ftObservedCodeMap.keys());
      const pool = allCodes.some((c) => c === 0) ? [0, 1, 2, 3] : [1, 2, 3, 4];
      const remaining = pool.filter((c) => !usedSet.has(c));
      const fillDir = (d: 'up' | 'down' | 'left' | 'right') => {
        if (discovered[d] === undefined && remaining.length > 0) {
          discovered[d] = remaining.shift();
        }
      };
      fillDir('up');
      fillDir('down');
      fillDir('left');
      fillDir('right');

      const up = discovered.up ?? pool[0];
      const down = discovered.down ?? pool[1];
      const left = discovered.left ?? pool[2];
      const right = discovered.right ?? pool[3];
      if (!TrimbleS5Driver.isValidDistinctJoystickCodes(up, down, left, right)) {
        return {
          ok: false,
          config: this.getFtJoystickConfig(),
          message: '方向コードを一意に特定できませんでした。手動でプリセットを選択してください',
        };
      }
      const cfg: FtJoystickConfig = {
        presetId: this.matchFtPresetId(up, down, left, right),
        up,
        down,
        left,
        right,
        speedLevels,
        calibrated: true,
      };
      this.saveFtJoystickConfig(cfg);
      this.telemetry.lastWarning = undefined;
      this.emitTelemetry();
      const summary = `上=${up} 下=${down} 左=${left} 右=${right} (速度 ${speedLevels.join('/')})`;
      this.log('SYS', `FTConnect 旋回方向自動チェック完了: ${summary}`);
      return {
        ok: true,
        config: this.getFtJoystickConfig(),
        message: `自動チェック完了: ${summary}`,
      };
    } finally {
      bridge?.ftConnectStop?.();
      this.ftCalibrating = false;
      this.telemetry.isSlewing = false;
      this.emitTelemetry();
    }
  }

  public updateContext(
    station: StationSetup,
    prismConstantMm: number,
    ht: number,
    scaleFactor = 1.0
  ) {
    this.station = station;
    this.prismConstantMm = prismConstantMm;
    this.currentHt = ht;
    this.scaleFactor = scaleFactor > 0 ? scaleFactor : 1.0;
    if (
      this.mode === 'simulator' &&
      this.telemetry.prismLocked &&
      this.telemetry.trackingMode !== 'MANUAL' &&
      !this.telemetry.isSlewing &&
      !this.slewLoopActive
    ) {
      this.syncSimFromPrism();
      this.emitTelemetry();
    }
  }

  public shiftHorizontalTo(currentDisplayedF1Ha: number, targetF1HaRad = 0): void {
    const delta = normalizeRad(currentDisplayedF1Ha - targetF1HaRad);
    if (this.mode === 'simulator') {
      const nextF1 = normalizeRad(currentDisplayedF1Ha - delta);
      this.telemetry.haRad =
        this.telemetry.face === 1 ? nextF1 : normalizeRad(nextF1 + Math.PI);
      this.log(
        'SYS',
        targetF1HaRad === 0
          ? '水平角 0セットを実行しました (HA=0°00′00″ · SIM)'
          : `水平角セットを実行しました (HA=${formatAngleShort(nextF1)} · SIM)`
      );
      this.emitTelemetry();
      return;
    }
    this.haCircleOffsetRad = normalizeRad(this.haCircleOffsetRad + delta);
    this.telemetry.haRad = normalizeRad(this.telemetry.haRad - delta);
    this.log(
      'SYS',
      targetF1HaRad === 0
        ? '水平角 0セットを実行しました (HA=0°00′00″)'
        : `水平角セットを実行しました (HA=${formatAngleShort(
            this.telemetry.face === 1
              ? this.telemetry.haRad
              : normalizeRad(this.telemetry.haRad - Math.PI)
          )})`
    );
    this.emitTelemetry();
  }

  public zeroHorizontalAt(currentDisplayedF1Ha: number): void {
    this.shiftHorizontalTo(currentDisplayedF1Ha, 0);
  }

  public subscribeTelemetry(cb: TelemetryListener): () => void {
    this.telemetryListeners.add(cb);
    cb(this.getTelemetry(), this.getSimPrism());
    return () => this.telemetryListeners.delete(cb);
  }

  public subscribeLog(cb: LogListener): () => void {
    this.logListeners.add(cb);
    return () => this.logListeners.delete(cb);
  }

  public subscribeConnectionLost(cb: DisconnectListener): () => void {
    this.disconnectListeners.add(cb);
    return () => this.disconnectListeners.delete(cb);
  }

  private emitTelemetry() {
    const t = this.getTelemetry();
    const p = this.getSimPrism();
    this.telemetryListeners.forEach((cb) => cb(t, p));
  }

  private log(direction: 'TX' | 'RX' | 'SYS', message: string) {
    const entry: CommLogEntry = {
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      direction,
      message,
      timestamp: new Date().toLocaleTimeString('ja-JP', {hour12: false}),
    };
    this.logListeners.forEach((cb) => cb(entry));
  }

  public static isAndroidNative(): boolean {
    return getAndroidBridge() !== null;
  }

  public static getAndroidBridge(): AndroidS5BridgeApi | null {
    return getAndroidBridge();
  }

  public static isFtConnectAvailable(): boolean {
    const b = getAndroidBridge();
    return Boolean(b && typeof b.isFtConnectInstalled === 'function' && b.isFtConnectInstalled());
  }

  public static openFtConnectApp(): boolean {
    const b = getAndroidBridge();
    if (!b || typeof b.openFtConnectApp !== 'function') return false;
    return Boolean(b.openFtConnectApp());
  }

  public static isWebBluetoothSupported(): boolean {
    return getAndroidBridge() !== null || (typeof navigator !== 'undefined' && 'bluetooth' in navigator);
  }

  public initAndroidIdleMode(): void {
    if (this.simTimer !== null) {
      window.clearInterval(this.simTimer);
      this.simTimer = null;
    }
    this.mode = TrimbleS5Driver.isFtConnectAvailable() ? 'android_ftconnect' : 'android_bt';
    this.ftConnectConnected = false;
    this.lastFtTiltErrorAt = 0;
    this.ftCleanMonitoringCount = 0;
    this.preDrFtConnectTargetType = 0;
    this.preTrkEdmMode = null;
    this.preTrkTrackingMode = null;
    this.telemetry = {
      ...this.telemetry,
      haRad: 0,
      vaRad: degToRad(90),
      sd: 0,
      hd: 0,
      vd: 0,
      tiltXSec: 0,
      tiltYSec: 0,
      batteryPct: 0,
      prismLocked: false,
      s5Verified: false,
      tiltOutOfRange: false,
      instrumentModel: undefined,
      instrumentSerial: undefined,
      lastWarning: undefined,
      lastMeasureError: undefined,
    };
    this.log('SYS', 'BluetoothでTrimble S5へ接続してください');
    this.emitTelemetry();
  }

  public async connectSimulator(): Promise<void> {
    if (TrimbleS5Driver.isAndroidNative()) {
      this.initAndroidIdleMode();
      return;
    }
    await this.disconnect();
    this.mode = 'simulator';
    this.haCircleOffsetRad = 0;
    this.simManualTilt = null;
    this.telemetry.s5Verified = true;
    this.telemetry.instrumentModel = 'S5 Simulator';
    this.telemetry.instrumentSerial = 'DEMO';
    this.telemetry.compensatorStatus = 0x02;
    this.telemetry.tiltOutOfRange = false;
    this.telemetry.tiltZeroCalibrated = true;
    this.telemetry.streamRxCount = 0;
    this.telemetry.lastStreamFrameHex = undefined;
    this.telemetry.lastWarning = undefined;
    this.startSimulatorLoop();
    this.log('SYS', 'Trimble S5 シミュレータ接続完了 (SLIP Binary / Autolock Ready)');
    this.emitTelemetry();
  }

  public async connectWebBluetooth(): Promise<void> {
    if (!TrimbleS5Driver.isWebBluetoothSupported()) {
      throw new Error('このブラウザは Web Bluetooth API に対応していません');
    }
    await this.disconnect();
    const bt = (
      navigator as unknown as {
        bluetooth: {
          requestDevice: (opts: unknown) => Promise<BluetoothDeviceLike>;
        };
      }
    ).bluetooth;

    const device = await bt.requestDevice({
      acceptAllDevices: true,
      optionalServices: [NUS_SERVICE_UUID],
    });
    const server = await device.gatt?.connect();
    if (!server) throw new Error('Bluetooth GATT サーバーに接続できませんでした');

    const service = await server.getPrimaryService(NUS_SERVICE_UUID);
    const txChar = await service.getCharacteristic(NUS_TX_CHAR_UUID);
    const rxChar = await service.getCharacteristic(NUS_RX_CHAR_UUID);

    this.bleDevice = device;
    this.bleWriteChar = rxChar;
    this.mode = 'web_ble';
    this.slipDecoder.reset();
    this.asciiBuffer = '';
    this.streamRxCount = 0;
    this.edmConfigSynced = false;
    this.wireTxPending = 0;
    this.lastWireTxAt = Date.now();
    this.jogHoldWanted = false;
    this.resetHardwareTiltState();

    device.addEventListener?.('gattserverdisconnected', () => {
      if (this.bleDevice !== device) return;
      this.bleDevice = null;
      this.bleWriteChar = null;
      this.cancelActiveSlew();
      this.telemetry.isSlewing = false;
      this.telemetry.s5Verified = false;
      const reason = 'BLE GATT 接続が切断されました';
      this.log('SYS', reason);
      this.emitTelemetry();
      this.disconnectListeners.forEach((cb) => cb(reason));
    });

    await txChar.startNotifications();
    txChar.addEventListener('characteristicvaluechanged', (ev: unknown) => {
      const target = (ev as {target?: {value?: DataView}}).target;
      if (target?.value) {
        const chunk = new Uint8Array(
          target.value.buffer,
          target.value.byteOffset,
          target.value.byteLength
        );
        this.handleIncomingBytes(chunk);
      }
    });

    this.log('SYS', `BLE シリアルブリッジ接続: ${device.name || 'Trimble S5'} -> S5 SLIP初期化開始`);
    this.startKeepaliveLoop();
    await this.runS5Handshake();
  }

  public async connectAndroidBluetooth(address: string): Promise<string> {
    const bridge = getAndroidBridge();
    if (!bridge) throw new Error('Androidネイティブ通信ブリッジが利用できません');
    await this.disconnect();
    this.connectedBtAddress = address.toUpperCase();
    return this.connectViaAndroidBridge('android_bt', () => bridge.connectBluetooth(address));
  }

  public async connectAndroidFtConnect(address: string, deviceType = 2): Promise<string> {
    const bridge = getAndroidBridge();
    if (!bridge || typeof bridge.connectFtConnectBluetooth !== 'function') {
      throw new Error('Android FTConnectブリッジが利用できません');
    }
    if (!TrimbleS5Driver.isFtConnectAvailable()) {
      throw new Error('FTConnectアプリ (jp.co.fukuicompu.ftconnect) がインストールされていません');
    }
    await this.disconnect();
    this.connectedBtAddress = address.toUpperCase();
    this.ftConnectDeviceType = deviceType;
    return this.connectViaAndroidBridge('android_ftconnect', () =>
      bridge.connectFtConnectBluetooth!(address, deviceType)
    );
  }

  public cancelPendingAndroidConnect() {
    if (this.pendingAndroidConnectCancel) {
      this.pendingAndroidConnectCancel();
      this.pendingAndroidConnectCancel = null;
    }
    getAndroidBridge()?.disconnect();
  }

  private setupFtConnectWindowHooks() {
    const win = window as unknown as {
      __onAndroidFtConnectEvent?: (ev: Record<string, unknown>) => void;
      __onAndroidFtConnectResponse?: (
        reqId: string,
        data: Record<string, unknown> | null,
        error: string | null
      ) => void;
    };

    win.__onAndroidFtConnectResponse = (reqId, data, error) => {
      const waiter = this.ftConnectWaiters.get(reqId);
      if (!waiter) return;
      this.ftConnectWaiters.delete(reqId);
      window.clearTimeout(waiter.timer);
      if (error) {
        waiter.reject(new Error(error));
      } else {
        waiter.resolve(data ?? {});
      }
    };

    win.__onAndroidFtConnectEvent = (ev) => {
      if (this.mode !== 'android_ftconnect' || !ev) return;
      const type = String(ev.type || '');
      const extraTiltText = [ev.extraTilt, ev.extraState]
        .filter((v) => typeof v === 'string' && v.trim().length > 0)
        .join(' ');
      const applyFtTiltNumericIfAny = () => {
        if (typeof ev.tiltXSec === 'number' && Number.isFinite(ev.tiltXSec)) {
          this.telemetry.tiltXSec = Number(ev.tiltXSec.toFixed(1));
        }
        if (typeof ev.tiltYSec === 'number' && Number.isFinite(ev.tiltYSec)) {
          this.telemetry.tiltYSec = Number(ev.tiltYSec.toFixed(1));
        }
        if (
          typeof ev.tiltXSec === 'number' &&
          typeof ev.tiltYSec === 'number' &&
          Math.hypot(ev.tiltXSec, ev.tiltYSec) > 360
        ) {
          this.telemetry.tiltOutOfRange = true;
          this.lastFtTiltErrorAt = Date.now();
          this.ftCleanMonitoringCount = 0;
        }
      };

      if (type === 'monitoring' || type === 'observe') {
        const ha = typeof ev.haRad === 'number' ? ev.haRad : undefined;
        const va = typeof ev.vaRad === 'number' ? ev.vaRad : undefined;
        const sd = typeof ev.sd === 'number' ? ev.sd : undefined;
        if (ha !== undefined) this.telemetry.haRad = normalizeRad(ha - this.haCircleOffsetRad);
        if (va !== undefined) {
          this.telemetry.vaRad = normalizeRad(va);
          this.telemetry.face = this.telemetry.vaRad >= Math.PI ? 2 : 1;
        }
        if (sd !== undefined && Number.isFinite(sd) && sd > 0.001) {
          this.telemetry.sd = sd;
        }
        this.telemetry.hd = Math.abs(this.telemetry.sd * Math.sin(this.telemetry.vaRad));
        this.telemetry.vd = this.telemetry.sd * Math.cos(this.telemetry.vaRad);
        if (typeof ev.prismLocked === 'boolean') {
          this.telemetry.prismLocked =
            this.telemetry.edmMode === 'DR' || this.telemetry.trackingMode === 'MANUAL'
              ? false
              : ev.prismLocked;
        }
        if (typeof ev.batteryPct === 'number') {
          this.telemetry.batteryPct = ev.batteryPct;
        }
        applyFtTiltNumericIfAny();
        this.streamRxCount += 1;
        this.telemetry.streamRxCount = this.streamRxCount;
        this.telemetry.s5Verified = true;
        this.ftConnectConnected = true;
        if (type === 'monitoring') {
          this.lastFtMonitoringAt = Date.now();
          this.checkFtJogDirectionFeedback();
        }

        const evErr = typeof ev.error === 'string' ? ev.error.trim() : '';
        const explicitTiltFlag = ev.tiltOutOfRange === true;
        const extraHasTiltErr = Boolean(
          extraTiltText && TrimbleS5Driver.isTiltErrorMessage(extraTiltText)
        );
        if (evErr || explicitTiltFlag || extraHasTiltErr) {
          const msg =
            evErr ||
            (extraHasTiltErr ? extraTiltText : 'チルト補償範囲外エラー（要整準）');
          this.telemetry.lastWarning = msg;
          if (
            explicitTiltFlag ||
            extraHasTiltErr ||
            TrimbleS5Driver.isTiltErrorMessage(msg)
          ) {
            this.telemetry.tiltOutOfRange = true;
            this.lastFtTiltErrorAt = Date.now();
            this.ftCleanMonitoringCount = 0;
          }
          this.log('SYS', `FTConnectエラー: ${msg}`);
        } else if (type === 'observe' && sd !== undefined && Number.isFinite(sd) && sd > 0.001) {
          this.telemetry.tiltOutOfRange = false;
          this.lastFtTiltErrorAt = 0;
          this.ftCleanMonitoringCount = 0;
          this.telemetry.lastWarning = undefined;
          this.telemetry.lastMeasureError = undefined;
        } else {
          this.ftCleanMonitoringCount += 1;
          if (
            this.telemetry.tiltOutOfRange &&
            this.ftCleanMonitoringCount >= 3 &&
            Date.now() - this.lastFtTiltErrorAt > 2500
          ) {
            this.telemetry.tiltOutOfRange = false;
          }
          if (
            !this.telemetry.tiltOutOfRange &&
            this.telemetry.lastWarning &&
            TrimbleS5Driver.isTiltErrorMessage(this.telemetry.lastWarning)
          ) {
            this.telemetry.lastWarning = undefined;
          }
        }
        this.emitTelemetry();
      } else if (type === 'search_state' || type === 'tracking_state') {
        if (typeof ev.haRad === 'number') {
          this.telemetry.haRad = normalizeRad(ev.haRad - this.haCircleOffsetRad);
        }
        if (typeof ev.vaRad === 'number') {
          this.telemetry.vaRad = normalizeRad(ev.vaRad);
          this.telemetry.face = this.telemetry.vaRad >= Math.PI ? 2 : 1;
        }
        if (typeof ev.sd === 'number' && Number.isFinite(ev.sd) && ev.sd > 0.001) {
          this.telemetry.sd = ev.sd;
        }
        if (typeof ev.haRad === 'number' || typeof ev.vaRad === 'number' || typeof ev.sd === 'number') {
          this.telemetry.hd = Math.abs(this.telemetry.sd * Math.sin(this.telemetry.vaRad));
          this.telemetry.vd = this.telemetry.sd * Math.cos(this.telemetry.vaRad);
        }
        if (typeof ev.batteryPct === 'number') {
          this.telemetry.batteryPct = ev.batteryPct;
        }
        if (typeof ev.prismLocked === 'boolean') {
          this.telemetry.prismLocked =
            this.telemetry.edmMode === 'DR' || this.telemetry.trackingMode === 'MANUAL'
              ? false
              : ev.prismLocked;
        }
        applyFtTiltNumericIfAny();
        const evErr = typeof ev.error === 'string' ? ev.error.trim() : '';
        const explicitTiltFlag = ev.tiltOutOfRange === true;
        const extraHasTiltErr = Boolean(
          extraTiltText && TrimbleS5Driver.isTiltErrorMessage(extraTiltText)
        );
        if (evErr || explicitTiltFlag || extraHasTiltErr) {
          const msg =
            evErr ||
            (extraHasTiltErr ? extraTiltText : 'チルト補償範囲外エラー（要整準）');
          this.telemetry.lastWarning = msg;
          if (
            explicitTiltFlag ||
            extraHasTiltErr ||
            TrimbleS5Driver.isTiltErrorMessage(msg)
          ) {
            this.telemetry.tiltOutOfRange = true;
            this.lastFtTiltErrorAt = Date.now();
            this.ftCleanMonitoringCount = 0;
          }
          this.log('SYS', `FTConnectエラー: ${msg}`);
        }
        this.emitTelemetry();
      } else if (type === 'settings') {
        this.applyFtConnectSettingsSnapshot(ev, false);
      } else if (type === 'ft_log') {
        const msg = String(ev.message || '').trim();
        if (msg) {
          this.log('RX', msg);
        }
      } else if (type === 'linkdown') {
        const reason = String(ev.reason || 'FTConnect経由のTS通信が切断されました');
        this.log('SYS', reason);
        this.ftConnectConnected = false;
        this.ftInitialSettingsApplied = false;
        this.continuousTrkToken += 1;
        this.continuousTrkActive = false;
        this.cancelActiveSlew();
        this.telemetry.isSlewing = false;
        this.telemetry.isSearching = false;
        this.telemetry.s5Verified = false;
        this.emitTelemetry();
        this.disconnectListeners.forEach((cb) => cb(reason));
      } else if (type === 'warning' || type === 'ft_error') {
        applyFtTiltNumericIfAny();
        const msg = String(ev.message || ev.error || extraTiltText || '').trim();
        if (msg || ev.tiltOutOfRange === true) {
          const text = msg || 'チルト補償範囲外エラー（要整準）';
          this.telemetry.lastWarning = text;
          if (ev.tiltOutOfRange === true || TrimbleS5Driver.isTiltErrorMessage(text)) {
            this.telemetry.tiltOutOfRange = true;
            this.lastFtTiltErrorAt = Date.now();
            this.ftCleanMonitoringCount = 0;
          }
          this.log('SYS', text);
          this.emitTelemetry();
        }
      }
    };
  }

  private applyFtConnectSettingsSnapshot(ev: Record<string, unknown>, forceApply: boolean): void {
    if (ev.targetType !== 1 && typeof ev.prismTargetId === 'number' && ev.prismTargetId > 0) {
      this.ftConnectActiveTargetId = ev.prismTargetId;
    } else if (
      typeof ev.activeTargetId === 'number' &&
      (ev.activeTargetId > 0 || ev.targetType === 1)
    ) {
      this.ftConnectActiveTargetId = ev.activeTargetId;
    }

    // Only apply unsolicited settings snapshot once right after connecting;
    // never overwrite the user's chosen mode/target/lights mid-session or during measurement.
    if (
      !forceApply &&
      (this.ftInitialSettingsApplied ||
        this.telemetry.isMeasuring ||
        Date.now() < this.ftConnectSettingsSyncUntil)
    ) {
      this.emitTelemetry();
      return;
    }

    this.ftInitialSettingsApplied = true;
    if (typeof ev.useLaser === 'boolean') this.telemetry.laserPointer = ev.useLaser;
    if (typeof ev.guideLight === 'boolean') this.telemetry.tracklight = ev.guideLight;
    if (typeof ev.targetLockMode === 'number') {
      this.telemetry.trackingMode =
        ev.targetLockMode === 0 ? 'MANUAL' : ev.targetLockMode === 2 ? 'FINELOCK' : 'AUTOLOCK';
    }
    if (ev.targetType === 0 || ev.targetType === 1 || ev.targetType === 2) {
      this.ftConnectActiveTargetType = ev.targetType;
      if (ev.targetType === 1) {
        if (this.telemetry.edmMode !== 'DR') {
          this.preDrTrackingMode = this.telemetry.trackingMode;
        }
        this.telemetry.edmMode = 'DR';
        this.telemetry.targetKind = 'nonprism';
        this.telemetry.trackingMode = 'MANUAL';
        this.telemetry.prismLocked = false;
      } else {
        this.preDrFtConnectTargetType = ev.targetType;
        // Preserve 'sheet' in app UI if user explicitly chose reflective sheet while FTConnect fell back to target_type=0
        if (
          !(
            ev.targetType === 0 &&
            (this.telemetry.targetKind === 'sheet' || this.desiredNonDrTargetKind === 'sheet')
          )
        ) {
          const resolvedKind = ev.targetType === 2 ? 'sheet' : 'prism';
          this.telemetry.targetKind = resolvedKind;
          this.desiredNonDrTargetKind = resolvedKind;
        }
        if (this.telemetry.edmMode === 'DR') {
          this.telemetry.edmMode = 'STD';
          this.telemetry.trackingMode = this.preDrTrackingMode ?? 'AUTOLOCK';
          this.preDrTrackingMode = null;
        }
      }
    }
    if (typeof ev.prismLocked === 'boolean') {
      this.telemetry.prismLocked =
        this.telemetry.edmMode === 'DR' || this.telemetry.trackingMode === 'MANUAL'
          ? false
          : ev.prismLocked;
    }
    this.emitTelemetry();
  }

  private syncInitialFtConnectSettings(): Promise<void> {
    return this.enqueueFtSettings(async () => {
      if (this.mode !== 'android_ftconnect' || !this.ftConnectConnected) return;
      const bridge = getAndroidBridge();
      if (!bridge?.ftConnectGetSettingsRpc) return;
      try {
        const res = await this.callFtConnectRpc(
          (reqId) => bridge.ftConnectGetSettingsRpc!(reqId),
          5500
        );
        if (
          this.mode !== 'android_ftconnect' ||
          !this.ftConnectConnected ||
          this.ftInitialSettingsApplied ||
          this.telemetry.isMeasuring ||
          Date.now() < this.ftConnectSettingsSyncUntil
        ) {
          return;
        }
        this.applyFtConnectSettingsSnapshot(res, true);
        this.log(
          'RX',
          `FTConnect 初期設定同期: targetType=${this.ftConnectActiveTargetType}, targetId=${this.ftConnectActiveTargetId}, lock=${this.telemetry.trackingMode}`
        );
      } catch {
        // initial snapshot from connectBluetooth already handled asynchronously if emitted
      }
    });
  }

  private callFtConnectRpc(
    invoke: (reqId: string) => void,
    timeoutMs = 15000
  ): Promise<Record<string, unknown>> {
    this.setupFtConnectWindowHooks();
    const reqId = `ft_${++this.ftConnectReqSeq}_${Date.now()}`;
    return new Promise((resolve, reject) => {
      const timer = window.setTimeout(() => {
        this.ftConnectWaiters.delete(reqId);
        reject(new Error('FTConnect応答タイムアウト'));
      }, timeoutMs);
      this.ftConnectWaiters.set(reqId, {resolve, reject, timer});
      try {
        invoke(reqId);
      } catch (e) {
        this.ftConnectWaiters.delete(reqId);
        window.clearTimeout(timer);
        reject(e instanceof Error ? e : new Error(String(e)));
      }
    });
  }

  private connectViaAndroidBridge(
    targetMode: 'android_bt' | 'android_ftconnect',
    trigger: () => void
  ): Promise<string> {
    this.setupFtConnectWindowHooks();
    return new Promise((resolve, reject) => {
      const win = window as unknown as {
        __onAndroidS5Bytes?: (b64: string) => void;
        __onAndroidS5Connected?: (mode: string, label: string) => void;
        __onAndroidS5Error?: (msg: string) => void;
        __onAndroidS5Disconnected?: (reason: string) => void;
      };

      let settled = false;
      const timer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          this.pendingAndroidConnectCancel = null;
          getAndroidBridge()?.disconnect();
          reject(new Error('接続がタイムアウトしました (相手機器の電源・距離・ペアリング・通信方式を確認してください)'));
        }
      }, 75000);

      this.pendingAndroidConnectCancel = () => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          getAndroidBridge()?.disconnect();
          reject(new Error('接続をキャンセルしました'));
        }
      };

      win.__onAndroidS5Bytes = (b64: string) => {
        try {
          this.handleIncomingBytes(base64ToUint8(b64));
        } catch {
          // ignore malformed base64
        }
      };

      win.__onAndroidS5Disconnected = (reason: string) => {
        this.log('SYS', reason);
        this.telemetry.isSlewing = false;
        this.cancelActiveSlew();
        this.emitTelemetry();
        this.disconnectListeners.forEach((cb) => cb(reason));
      };

      win.__onAndroidS5Error = (msg: string) => {
        this.log('SYS', `通信エラー: ${msg}`);
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          this.pendingAndroidConnectCancel = null;
          reject(new Error(msg));
        } else {
          this.telemetry.lastWarning = msg;
          this.emitTelemetry();
        }
      };

      win.__onAndroidS5Connected = (_m: string, label: string) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        this.pendingAndroidConnectCancel = null;
        this.mode = targetMode;
        this.slipDecoder.reset();
        this.asciiBuffer = '';
        this.streamRxCount = 0;
        this.s5ResponseCount = 0;
        this.haCircleOffsetRad = 0;
        this.ftConnectActiveTargetId = 0;
        this.ftConnectActiveTargetType = 0;
        this.preDrFtConnectTargetType = 0;
        this.ftInitialSettingsApplied = false;
        this.preTrkEdmMode = null;
        this.preTrkTrackingMode = null;
        this.edmConfigSynced = false;
        this.preDrTrackingMode = null;
        this.wireTxPending = 0;
        this.lastWireTxAt = Date.now();
        this.jogHoldWanted = false;
        this.telemetry.lastMeasureError = undefined;
        this.resetHardwareTiltState();

        if (targetMode === 'android_ftconnect') {
          this.ftConnectConnected = true;
          this.telemetry.s5Verified = true;
          this.telemetry.instrumentModel =
            this.ftConnectDeviceType === 0
              ? 'FOCUS 35 (FTConnect)'
              : this.ftConnectDeviceType === 1
              ? 'FOCUS 50 (FTConnect)'
              : 'Trimble S5/S9 (FTConnect)';
          this.telemetry.instrumentSerial = this.connectedBtAddress ?? undefined;
          this.log('SYS', `${label} IPC接続完了 (FTConnect サービス経由で観測・追尾可能)`);
          this.emitTelemetry();
          this.syncInitialFtConnectSettings().catch(() => {});
          resolve(label);
          return;
        }

        this.ftConnectConnected = false;

        this.telemetry.s5Verified = false;
        this.telemetry.instrumentModel = undefined;
        this.telemetry.instrumentSerial = undefined;
        this.log('SYS', `${label} 接続完了 -> S5 SLIP初期化開始`);
        this.startKeepaliveLoop();
        this.runS5Handshake().catch(() => {});
        this.emitTelemetry();
        resolve(label);
      };

      try {
        trigger();
      } catch (e) {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          this.pendingAndroidConnectCancel = null;
          reject(e);
        }
      }
    });
  }

  private cancelActiveSlew() {
    this.slewLoopToken += 1;
    this.slewLoopActive = false;
    if (this.simSlewResolve) {
      const resolve = this.simSlewResolve;
      this.simSlewResolve = null;
      resolve(false);
    }
    if (this.discreteJogStopTimer !== null) {
      window.clearTimeout(this.discreteJogStopTimer);
      this.discreteJogStopTimer = null;
    }
    if (this.jogWatchdogTimer !== null) {
      window.clearTimeout(this.jogWatchdogTimer);
      this.jogWatchdogTimer = null;
    }
    if (this.jogKeepAliveTimer !== null) {
      window.clearInterval(this.jogKeepAliveTimer);
      this.jogKeepAliveTimer = null;
    }
    if (this.ftJogKeepAliveTimer !== null) {
      window.clearInterval(this.ftJogKeepAliveTimer);
      this.ftJogKeepAliveTimer = null;
    }
    if (this.simJogTimer !== null) {
      window.clearInterval(this.simJogTimer);
      this.simJogTimer = null;
    }
  }

  public async disconnect(): Promise<void> {
    this.handshakeSeq += 1;
    await this.stopTrkContinuous(false);
    this.cancelActiveSlew();
    this.clearSlipFrameWaiters();
    this.ftConnectConnected = false;
    this.ftInitialSettingsApplied = false;
    this.ftConnectWaiters.forEach((w) => {
      window.clearTimeout(w.timer);
      w.reject(new Error('切断されました'));
    });
    this.ftConnectWaiters.clear();
    if (this.pendingAndroidConnectCancel) {
      const cancel = this.pendingAndroidConnectCancel;
      this.pendingAndroidConnectCancel = null;
      cancel();
    }
    if (this.simTimer !== null) {
      window.clearInterval(this.simTimer);
      this.simTimer = null;
    }
    if (this.keepaliveTimer !== null) {
      window.clearInterval(this.keepaliveTimer);
      this.keepaliveTimer = null;
    }
    const wasSlipHardware =
      this.mode === 'web_ble' ||
      this.mode === 'android_bt';
    if (wasSlipHardware) {
      try {
        await this.sendSlipFrame(buildS5StopFrame(), true);
        await this.sendSlipFrame(
          buildS5PreSessionFrame(0x03, this.activeSessionEndpoint),
          true
        );
        await new Promise((r) => setTimeout(r, 150));
      } catch {
        // ignore teardown send errors
      }
    }
    if (
      this.mode === 'android_bt' ||
      this.mode === 'android_ftconnect'
    ) {
      getAndroidBridge()?.disconnect();
    }
    if (this.bleDevice?.gatt) {
      try {
        this.bleDevice.gatt.disconnect();
      } catch {
        // ignore
      }
      this.bleDevice = null;
      this.bleWriteChar = null;
    }
    this.slipDecoder.reset();
    this.asciiBuffer = '';
    this.streamRxCount = 0;
    this.s5ResponseCount = 0;
    this.activeSessionEndpoint = 0x02;
    this.activeCmdSrc = 0x01;
    this.haCircleOffsetRad = 0;
    this.telemetry.isSlewing = false;
    this.telemetry.isSearching = false;
    this.telemetry.s5Verified = false;
    this.connectedBtAddress = null;
    this.edmConfigSynced = false;
    this.preDrTrackingMode = null;
    this.preDrFtConnectTargetType = 0;
    this.preTrkEdmMode = null;
    this.preTrkTrackingMode = null;
    this.lastFtTiltErrorAt = 0;
    this.ftCleanMonitoringCount = 0;
    this.jogHoldWanted = false;
    this.log('SYS', 'トータルステーション切断');
  }

  private clearSlipFrameWaiters() {
    this.slipFrameWaiters.forEach((w) => {
      window.clearTimeout(w.timer);
      w.resolve(null);
    });
    this.slipFrameWaiters.clear();
  }

  private waitForSlipFrame(
    predicate: (frame: Uint8Array, info: ReturnType<typeof decodeTrimbleS5Packet>) => boolean,
    timeoutMs: number
  ): Promise<Uint8Array | null> {
    return new Promise((resolve) => {
      const waiter = {
        predicate,
        resolve: (frame: Uint8Array | null) => {
          window.clearTimeout(waiter.timer);
          this.slipFrameWaiters.delete(waiter);
          resolve(frame);
        },
        timer: 0,
      };
      waiter.timer = window.setTimeout(() => {
        this.slipFrameWaiters.delete(waiter);
        resolve(null);
      }, timeoutMs);
      this.slipFrameWaiters.add(waiter);
    });
  }

  private startKeepaliveLoop() {
    if (this.keepaliveTimer !== null) window.clearInterval(this.keepaliveTimer);
    // On android_bt, MainActivity nativeKeepaliveJob handles 0xFF keepalive atomically over txChannel.
    if (this.mode !== 'web_ble') return;
    this.keepaliveTimer = window.setInterval(() => {
      if (this.mode !== 'web_ble') return;
      if (this.wireTxPending > 0 || Date.now() - this.lastWireTxAt < 1800) return;
      this.sendSlipFrame(S5_KEEPALIVE_FRAME, true).catch(() => {});
    }, 2200);
  }

  private resetHardwareTiltState() {
    this.telemetry.tiltXSec = 0;
    this.telemetry.tiltYSec = 0;
    this.telemetry.compensatorStatus = 0x00;
    this.telemetry.tiltXRaw = undefined;
    this.telemetry.tiltYRaw = undefined;
    this.telemetry.tiltZeroCalibrated = false;
    this.telemetry.tiltOutOfRange = false;
    this.lastFtTiltErrorAt = 0;
    this.ftCleanMonitoringCount = 0;
    this.telemetry.streamRxCount = 0;
    this.telemetry.lastStreamFrameHex = undefined;
    this.telemetry.lastWarning = undefined;
  }

  public async runS5Handshake(): Promise<void> {
    if (this.mode === 'simulator' || this.mode === 'android_ftconnect') return;
    const mySeq = ++this.handshakeSeq;
    this.activeSessionEndpoint = 0x02;
    this.activeCmdSrc = 0x01;
    const initFrames = getS5SessionInitFrames();

    // 1. Pre-session discovery (0x0B op=0x09 -> expect 0x2B 3E serial response)
    let got2B = false;
    let cuOccupied = false;
    const probeFrame = buildS5PreSessionFrame(0x09, 0x00, 0x00, 0x00);
    const waitDiscovery = this.waitForSlipFrame((f) => f.length >= 12 && f[0] === 0x2b, 900);
    await this.sendSlipFrame(probeFrame);
    if (await waitDiscovery) {
      got2B = true;
    } else {
      await this.sendSlipFrame(S5_KEEPALIVE_FRAME, true);
      await new Promise((r) => setTimeout(r, 250));
      if (mySeq !== this.handshakeSeq) return;
      const retryWait = this.waitForSlipFrame((f) => f.length >= 12 && f[0] === 0x2b, 900);
      await this.sendSlipFrame(probeFrame);
      if (await retryWait) got2B = true;
    }

    if (mySeq !== this.handshakeSeq) return;

    // 2. Open Session Endpoint (0B op=0x01 ep=0x02 -> handle 2B status=0x03 BUSY when CU attached)
    const waitOpen = this.waitForSlipFrame(
      (f) => f.length >= 8 && f[0] === 0x2b && (f[5] === 0x02 || f[5] === 0x0a),
      900
    );
    await this.sendSlipFrame(buildS5PreSessionFrame(0x01, 0x02));
    const openReply = await waitOpen;
    if (openReply) {
      got2B = true;
      const openStatus = openReply[6];
      if (openStatus === 0x03) {
        cuOccupied = true;
        this.log(
          'SYS',
          'S5 セッション窓口 0x02 が占有中 (status=03: CU接続中または前回セッション残存) -> 非破壊で代替EP探索'
        );
        let acquired = false;
        for (const ep of [0x03, 0x04, 0x05, 0x06, 0x07, 0x01]) {
          if (mySeq !== this.handshakeSeq) return;
          const waitAlt = this.waitForSlipFrame(
            (f) => f.length >= 8 && f[0] === 0x2b && f[5] === 0x02,
            400
          );
          await this.sendSlipFrame(buildS5PreSessionFrame(0x01, ep));
          const altReply = await waitAlt;
          if (altReply && (altReply[6] === 0x01 || altReply[6] === 0x02)) {
            this.activeSessionEndpoint = altReply[7] || ep;
            acquired = true;
            this.log(
              'SYS',
              `代替セッション窓口 EP=0x${this.activeSessionEndpoint
                .toString(16)
                .padStart(2, '0')
                .toUpperCase()} を確保しました`
            );
            break;
          }
        }
        if (!acquired) {
          this.telemetry.lastWarning =
            'コントローラー(CU)等とチャネル競合中 (2B status=03) — CUを切断せず共有プローブを試行します';
          this.log(
            'SYS',
            '全EPで0x03応答(CU占有中)のため、CUセッションを維持したまま共有プローブを継続します'
          );
        }
      } else if (openStatus === 0x01 || openStatus === 0x02) {
        this.activeSessionEndpoint = openReply[7] || 0x02;
      }
    }

    if (mySeq !== this.handshakeSeq) return;

    // 3. Link confirm (0B op=0x0B ep)
    const waitLink = this.waitForSlipFrame((f) => f.length >= 8 && f[0] === 0x2b, 650);
    await this.sendSlipFrame(buildS5PreSessionFrame(0x0b, this.activeSessionEndpoint));
    if (await waitLink) got2B = true;

    if (mySeq !== this.handshakeSeq) return;
    if (!got2B && this.streamRxCount === 0) {
      await this.waitForSlipFrame((f) => f.length >= 69 && f[5] === 0x64, 650);
    }

    if (mySeq !== this.handshakeSeq) return;
    if (!got2B && this.streamRxCount === 0) {
      const isSecondarySilentMac = this.connectedBtAddress?.startsWith('00:01:95') ?? false;
      this.telemetry.lastWarning = isSecondarySilentMac
        ? '副ポート(00:01:95)は無応答です。00:12:F3 (シリアル番号表記) 側へ接続してください'
        : 'S5からPre-Session応答(0x2B)がありません';
      this.log(
        'SYS',
        isSecondarySilentMac
          ? `警告: ${this.connectedBtAddress} はS5からの応答(RX)が返らないポートです。BT機器選択で「00:12:F3:... (S/N表記)」のConnectBlue SPP側へ接続してください。`
          : '警告: S5本体からPre-Session応答(0x2B)がありません。Bluetooth機器(00:12:F3側)または無線アダプタの電源・ペアリングを確認してください。'
      );
      this.emitTelemetry();
    }

    // FieldPocket waits ~1,050ms after 2B 0C before sending 0xA0 to prevent 0x62 BUSY rejection
    if (got2B) {
      await new Promise((r) => setTimeout(r, 1100));
    }

    // 4. ACK-paced Session Setup (0xA0 Challenge -> 0xA1 Response -> Stream 0x68 / Config)
    let authChallenge: Uint8Array | null = null;
    let authAccepted = false;
    let authRejectedStatus: number | null = null;
    let rejected58Count = 0;

    for (let i = 0; i < initFrames.length; i++) {
      if (mySeq !== this.handshakeSeq) return;
      let frame = initFrames[i];
      const cmdByte = frame[5];

      if (cmdByte === 0xa1 && authChallenge) {
        const computed = computeS5AuthResponse(authChallenge);
        frame = buildS5AuthResponseFrame(computed.response);
        this.log(
          'SYS',
          computed.matchedKnown
            ? `0xA0 チャレンジ ${computed.challengeHex} に対する既知応答を送信`
            : `0xA0 チャレンジ ${computed.challengeHex} を受信 (動的キー演算が未組込のため既定応答を送信)`
        );
      }

      const waitAck = this.waitForSlipFrame(
        (f) => f.length >= 7 && f[5] === cmdByte && f[6] === 0x80,
        cmdByte === 0xa0 || cmdByte === 0xa1 || cmdByte === 0xad ? 950 : 650
      );
      await this.sendSlipFrame(frame);
      let ack = await waitAck;

      // When CU occupies 0x01->0x02, probe alternate source client IDs if 0xA0 got no reply
      if (!ack && cmdByte === 0xa0 && (cuOccupied || this.activeSessionEndpoint !== 0x02)) {
        const candidates = [this.activeSessionEndpoint, 0x03, 0x04, 0x05].filter(
          (v, idx, arr) => v !== 0x01 && arr.indexOf(v) === idx
        );
        for (const srcId of candidates) {
          if (mySeq !== this.handshakeSeq) return;
          this.activeCmdSrc = srcId;
          const waitAltAck = this.waitForSlipFrame(
            (f) => f.length >= 7 && f[5] === 0xa0 && f[6] === 0x80,
            600
          );
          await this.sendSlipFrame(frame);
          ack = await waitAltAck;
          if (ack) {
            this.log('SYS', `コマンド送信元ID src=0x0${srcId} で応答を確認しました`);
            break;
          }
        }
        if (!ack) this.activeCmdSrc = 0x01;
      }

      if (cmdByte === 0xa0) {
        if (ack && ack.length >= 8 && ack[7] === 0x62) {
          this.log('SYS', '0xA0 BUSY(0x62) -> クールダウン後に再送します');
          await new Promise((r) => setTimeout(r, 1100));
          if (mySeq !== this.handshakeSeq) return;
          const waitRetryA0 = this.waitForSlipFrame(
            (f) => f.length >= 7 && f[5] === 0xa0 && f[6] === 0x80,
            950
          );
          await this.sendSlipFrame(frame);
          ack = await waitRetryA0;
        }
        if (ack && ack.length >= 12 && ack[7] === 0x00) {
          authChallenge = ack.slice(8, 12);
        }
        // FieldPocket cadence: ~1,005ms between 0xA0 and 0xA1
        await new Promise((r) => setTimeout(r, 1010));
      } else if (cmdByte === 0xa1) {
        if (ack && ack.length >= 8) {
          if (ack[7] === 0x00) {
            authAccepted = true;
            this.log('SYS', '0xA1 認証成功 (0x00)');
          } else {
            authRejectedStatus = ack[7];
            this.log(
              'SYS',
              `0xA1 認証拒否 (status=0x${ack[7].toString(16).padStart(2, '0').toUpperCase()}) -> 0x64ストリーム・測距はS5側でロックされます`
            );
          }
        }
      } else if (ack && ack.length >= 8 && ack[7] === 0x58) {
        rejected58Count += 1;
      }
    }

    if (mySeq === this.handshakeSeq) {
      if (this.streamRxCount > 0 || (authAccepted && rejected58Count === 0)) {
        this.telemetry.s5Verified = true;
        this.telemetry.lastWarning = undefined;
        this.log(
          'SYS',
          `S5 セッション確立 (${this.telemetry.instrumentModel || 'Trimble S5'} / S/N ${
            this.telemetry.instrumentSerial || '-'
          })`
        );
      } else if (authRejectedStatus !== null || rejected58Count > 0) {
        this.telemetry.s5Verified = false;
        this.telemetry.lastWarning =
          'S5 認証失敗 (0xA1拒否/0x58): 気泡管(0x64)と測距(0x69)がS5にロックされています';
        this.log(
          'SYS',
          '警告: S5が0xA1認証を拒否(0x63/0x58)したため、0x64角度ストリーム（気泡管）およびEDM測距が有効化されていません'
        );
      } else {
        this.telemetry.s5Verified = false;
        this.log('SYS', 'S5 初期化完了 (実機からの認証済みSLIP応答待機中)');
      }
      this.emitTelemetry();
    }
  }

  public async refreshTiltStream(): Promise<void> {
    if (this.mode === 'simulator' || this.mode === 'android_ftconnect') return;
    const frames = [
      new Uint8Array([0x13, 0x08, 0x00, 0x01, 0x02, 0x97, 0x40, 0x01]),
      new Uint8Array([0x13, 0x08, 0x00, 0x01, 0x02, 0x68, 0x40, 0x05]),
      new Uint8Array([0x13, 0x07, 0x00, 0x01, 0x02, 0x9f, 0x40]),
    ];
    for (const f of frames) {
      const cmdByte = f[5];
      const waitAck = this.waitForSlipFrame(
        (rx) => rx.length >= 7 && rx[5] === cmdByte && rx[6] === 0x80,
        500
      );
      await this.sendSlipFrame(f);
      const ack = await waitAck;
      if (ack && ack.length >= 8 && ack[7] === 0x58) {
        this.telemetry.lastWarning =
          '0x68角度/チルトストリーム開始が0x58(未認証)で拒否されました';
        this.log(
          'SYS',
          `警告: 0x${cmdByte.toString(16).padStart(2, '0').toUpperCase()} 要求がS5から0x58(未認証)で拒否されたため気泡管(0x64)を受信できません`
        );
        this.emitTelemetry();
        return;
      }
      await new Promise((r) => setTimeout(r, 100));
    }
  }

  private writeWireBytes(payload: Uint8Array): Promise<void> {
    this.wireTxPending += 1;
    const run = async () => {
      try {
        if (this.mode === 'web_ble') {
          const ch = this.bleWriteChar;
          if (!ch) return;
          // BLE GATT MTU safety chunking (20B)
          for (let i = 0; i < payload.length; i += 20) {
            await ch.writeValue(payload.slice(i, i + 20));
          }
          this.lastWireTxAt = Date.now();
        } else if (this.mode === 'android_bt') {
          getAndroidBridge()?.writeBase64(uint8ToBase64(payload));
          this.lastWireTxAt = Date.now();
        }
      } finally {
        this.wireTxPending = Math.max(0, this.wireTxPending - 1);
      }
    };
    const next = this.wireTxChain.then(run, run);
    this.wireTxChain = next.catch(() => {});
    return next;
  }

  public async sendSlipFrame(frame: Uint8Array, quiet = false): Promise<void> {
    let txFrame = frame;
    if (
      this.activeCmdSrc !== 0x01 &&
      frame.length >= 7 &&
      (frame[0] === 0x13 || frame[0] === 0x12 || frame[0] === 0x02) &&
      frame[4] === 0x02 &&
      frame[6] === 0x40
    ) {
      txFrame = new Uint8Array(frame);
      txFrame[3] = this.activeCmdSrc;
    }
    const encoded = slipEncode(txFrame);
    if (!quiet) {
      const decoded = decodeTrimbleS5Packet(txFrame);
      this.log(
        'TX',
        decoded ? `${decoded.title} | ${bytesToHex(txFrame)}` : bytesToHex(txFrame)
      );
    }
    await this.writeWireBytes(encoded);
  }

  private async sendRawCommand(cmd: string): Promise<void> {
    if (this.mode === 'simulator') {
      this.log('TX', cmd);
      return;
    }
    if (this.telemetry.s5Verified || this.s5ResponseCount > 0 || this.streamRxCount > 0) {
      this.log('SYS', `S5バイナリ接続中 (${cmd} はASCIIコマンドのため送信省略)`);
      return;
    }
    this.log('TX', cmd);
    const payload = new TextEncoder().encode(cmd + '\r\n');
    await this.writeWireBytes(payload);
  }

  private handleIncomingBytes(chunk: Uint8Array) {
    // Decode SLIP frames
    const frames = this.slipDecoder.push(chunk);
    for (const frame of frames) {
      this.handleIncomingSlipFrame(frame);
    }

    // Fallback: also detect plain ASCII GeoCOM/NMEA lines if adapter uses ASCII
    const hasSlipOrBinary = chunk.some((b) => b === 0xc0 || b === 0xdb || b < 0x09);
    if (!hasSlipOrBinary && frames.length === 0) {
      this.asciiBuffer += new TextDecoder().decode(chunk, {stream: true});
      const lines = this.asciiBuffer.split(/\r?\n/);
      this.asciiBuffer = lines.pop() ?? '';
      for (const line of lines) {
        if (line.trim()) this.handleIncomingAsciiFrame(line.trim());
      }
    }
  }

  private handleIncomingSlipFrame(frame: Uint8Array) {
    const info = decodeTrimbleS5Packet(frame);

    if (this.slipFrameWaiters.size > 0) {
      Array.from(this.slipFrameWaiters).forEach((w) => {
        if (w.predicate(frame, info)) {
          w.resolve(frame);
        }
      });
    }

    if (!info) {
      this.s5ResponseCount += 1;
      this.log('RX', bytesToHex(frame));
      return;
    }

    if (info.kind === 'KEEPALIVE') return;

    this.s5ResponseCount += 1;

    if (info.kind === 'PRE_SESSION') {
      if (info.instrumentSerial) {
        this.telemetry.instrumentSerial = info.instrumentSerial;
      }
      if (frame.length >= 20 || (frame.length >= 8 && (frame[6] === 0x01 || frame[6] === 0x02))) {
        this.telemetry.lastWarning = undefined;
      }
      this.log('RX', `${info.title} | ${bytesToHex(frame)}`);
      this.emitTelemetry();
      return;
    }

    if (info.kind === 'CMD_RESP') {
      if (info.instrumentModel) this.telemetry.instrumentModel = info.instrumentModel;
      if (info.instrumentSerial) this.telemetry.instrumentSerial = info.instrumentSerial;
      const st = info.cmdStatus ?? 0;
      if (st === 0x00) {
        if (info.cmdHex !== 'A0') {
          this.telemetry.s5Verified = true;
          this.telemetry.lastWarning = undefined;
        }
      } else if (st === 0x63) {
        this.telemetry.s5Verified = false;
        this.telemetry.lastWarning =
          'S5 認証チャレンジ不一致 (0xA1=0x63): 動的チャレンジ応答キーの解析が必要です';
      } else if (st === 0x58) {
        this.telemetry.s5Verified = false;
        this.telemetry.lastWarning = `S5 未認証拒否 (0x${info.cmdHex}=0x58): 0xA1認証失敗のため気泡管・測距が実行不可`;
      } else if (st === 0x62) {
        this.telemetry.lastWarning = `S5 セッションBUSY (0x${info.cmdHex}=0x62)`;
      }
      this.log('RX', `${info.title} | ${bytesToHex(frame)}`);
      this.emitTelemetry();
      return;
    }

    if (info.kind === 'EVENT') {
      if (info.cmdHex === 'FE') {
        this.telemetry.lastWarning = 'S5 0xFE Abort (非対応電文受信)';
      } else if (info.tiltOutOfRange) {
        this.telemetry.tiltOutOfRange = true;
        this.telemetry.lastWarning = info.title;
      }
      if (info.batteryPct !== undefined) {
        this.telemetry.batteryPct = info.batteryPct;
      }
      if (info.tempC !== undefined) {
        this.telemetry.tempC = info.tempC;
        this.telemetry.ppm = calcPPM(this.telemetry.tempC, this.telemetry.pressureHpa);
      }
      this.log('RX', `${info.title} | ${bytesToHex(frame)}`);
      this.emitTelemetry();
      return;
    }

    if (info.kind === 'STREAM_64') {
      this.streamRxCount += 1;
      this.telemetry.s5Verified = true;
      this.telemetry.streamRxCount = this.streamRxCount;
      this.telemetry.lastStreamFrameHex = bytesToHex(frame);
      const wasSlewing = this.telemetry.isSlewing;
      const wasTiltErr = this.telemetry.tiltOutOfRange;
      if (info.haRad !== undefined) this.telemetry.haRad = normalizeRad(info.haRad - this.haCircleOffsetRad);
      if (info.vaRad !== undefined) {
        this.telemetry.vaRad = normalizeRad(info.vaRad);
        this.telemetry.face = this.telemetry.vaRad >= Math.PI ? 2 : 1;
      }
      if (info.batteryPct !== undefined) {
        this.telemetry.batteryPct = info.batteryPct;
      }
      if (info.sdM !== undefined) this.telemetry.sd = info.sdM;
      if (info.measShotId !== undefined) this.telemetry.measShotId = info.measShotId;
      if (info.measCompleted !== undefined) this.telemetry.measCompleted = info.measCompleted;
      if (info.isMoving !== undefined) {
        this.telemetry.isSlewing = info.isMoving || this.slewLoopActive;
      }
      if (info.trackingA !== undefined && this.telemetry.trackingMode !== 'MANUAL' && info.motorStatus === 0x02) {
        this.telemetry.prismLocked = info.trackingA === 0x02;
      }
      if (info.compensatorStatus !== undefined) {
        this.telemetry.compensatorStatus = info.compensatorStatus;
        this.telemetry.tiltOutOfRange = info.tiltOutOfRange;
        if (info.compensatorOk) {
          this.telemetry.lastWarning = undefined;
        } else if (info.tiltOutOfRange) {
          this.telemetry.lastWarning = 'チルト補償範囲外（要整準）';
        }
      }
      if (info.tiltXRaw !== undefined && info.tiltYRaw !== undefined) {
        this.telemetry.tiltXRaw = info.tiltXRaw;
        this.telemetry.tiltYRaw = info.tiltYRaw;
        const {xSec, ySec, calibrated} = this.convertRawTiltToArcSec(
          info.tiltXRaw,
          info.tiltYRaw
        );
        this.telemetry.tiltXSec = xSec;
        this.telemetry.tiltYSec = ySec;
        this.telemetry.tiltZeroCalibrated = calibrated;
      }
      if (info.tempC !== undefined) this.telemetry.tempC = info.tempC;
      if (info.pressureHpa !== undefined) this.telemetry.pressureHpa = info.pressureHpa;
      if (info.tempC !== undefined || info.pressureHpa !== undefined) {
        this.telemetry.ppm = calcPPM(this.telemetry.tempC, this.telemetry.pressureHpa);
      }
      this.telemetry.hd = Math.abs(this.telemetry.sd * Math.sin(this.telemetry.vaRad));
      this.telemetry.vd = this.telemetry.sd * Math.cos(this.telemetry.vaRad);

      if (
        wasSlewing !== this.telemetry.isSlewing ||
        wasTiltErr !== this.telemetry.tiltOutOfRange ||
        this.streamRxCount % 25 === 1
      ) {
        this.log('RX', info.title);
      }
      this.emitTelemetry();
      return;
    }

    this.log('RX', `${info.title} | ${bytesToHex(frame)}`);
  }

  private getTiltCalStorageKey(): string {
    const serial = (this.telemetry.instrumentSerial || 'default').trim() || 'default';
    return `s5_tilt_zero_cal_${serial}`;
  }

  private loadSavedTiltZero(): {rawX: number; rawY: number; countsPerArcsec: number} | null {
    try {
      const raw = localStorage.getItem(this.getTiltCalStorageKey());
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (
        typeof parsed?.rawX === 'number' &&
        typeof parsed?.rawY === 'number' &&
        Number.isFinite(parsed.rawX) &&
        Number.isFinite(parsed.rawY)
      ) {
        const counts =
          typeof parsed.countsPerArcsec === 'number' &&
          parsed.countsPerArcsec > 100 &&
          Math.abs(parsed.countsPerArcsec - 1000) > 1
            ? parsed.countsPerArcsec
            : S5_TILT_COUNTS_PER_ARCSEC;
        return {rawX: parsed.rawX, rawY: parsed.rawY, countsPerArcsec: counts};
      }
    } catch {
      // ignore storage errors
    }
    return null;
  }

  private convertRawTiltToArcSec(
    rawX: number,
    rawY: number
  ): {xSec: number; ySec: number; calibrated: boolean} {
    const saved = this.loadSavedTiltZero();
    if (saved) {
      return {
        xSec: Number(((rawX - saved.rawX) / saved.countsPerArcsec).toFixed(1)),
        ySec: Number(((rawY - saved.rawY) / saved.countsPerArcsec).toFixed(1)),
        calibrated: true,
      };
    }

    return {
      xSec: Number((rawX / S5_TILT_COUNTS_PER_ARCSEC).toFixed(1)),
      ySec: Number((rawY / S5_TILT_COUNTS_PER_ARCSEC).toFixed(1)),
      calibrated: false,
    };
  }

  public calibrateTiltZero(): boolean {
    if (this.mode === 'simulator') {
      this.simManualTilt = {x: 0, y: 0};
      this.telemetry.tiltXSec = 0.0;
      this.telemetry.tiltYSec = 0.0;
      this.telemetry.compensatorStatus = 0x02;
      this.telemetry.tiltOutOfRange = false;
      this.telemetry.tiltZeroCalibrated = true;
      this.telemetry.lastWarning = undefined;
      this.log('SYS', '電子気泡管 ゼロ基準を較正しました (SIM)');
      this.emitTelemetry();
      return true;
    }

    if (this.telemetry.tiltXRaw === undefined || this.telemetry.tiltYRaw === undefined) {
      return false;
    }
    try {
      localStorage.setItem(
        this.getTiltCalStorageKey(),
        JSON.stringify({
          rawX: this.telemetry.tiltXRaw,
          rawY: this.telemetry.tiltYRaw,
          countsPerArcsec: S5_TILT_COUNTS_PER_ARCSEC,
        })
      );
      this.telemetry.tiltXSec = 0.0;
      this.telemetry.tiltYSec = 0.0;
      this.telemetry.tiltZeroCalibrated = true;
      this.log(
        'SYS',
        `電子気泡管 ゼロ基準を保存しました (Raw X=${this.telemetry.tiltXRaw}, Y=${this.telemetry.tiltYRaw})`
      );
      this.emitTelemetry();
      return true;
    } catch {
      return false;
    }
  }

  public resetTiltCalibration(): void {
    try {
      localStorage.removeItem(this.getTiltCalStorageKey());
    } catch {
      // ignore
    }
    this.telemetry.tiltZeroCalibrated = false;
    if (this.mode === 'simulator') {
      this.simManualTilt = null;
    } else if (this.telemetry.tiltXRaw !== undefined && this.telemetry.tiltYRaw !== undefined) {
      const {xSec, ySec, calibrated} = this.convertRawTiltToArcSec(
        this.telemetry.tiltXRaw,
        this.telemetry.tiltYRaw
      );
      this.telemetry.tiltXSec = xSec;
      this.telemetry.tiltYSec = ySec;
      this.telemetry.tiltZeroCalibrated = calibrated;
    }
    this.emitTelemetry();
  }

  public setSimTilt(tiltXSec: number, tiltYSec: number | null): void {
    if (this.mode !== 'simulator') return;
    if (tiltYSec === null) {
      this.simManualTilt = null;
      this.telemetry.tiltOutOfRange = false;
      this.telemetry.compensatorStatus = 0x02;
      this.telemetry.lastWarning = undefined;
    } else {
      const clampedX = Math.max(-540, Math.min(540, tiltXSec));
      const clampedY = Math.max(-540, Math.min(540, tiltYSec));
      this.simManualTilt = {x: clampedX, y: clampedY};
      this.telemetry.tiltXSec = Number(clampedX.toFixed(1));
      this.telemetry.tiltYSec = Number(clampedY.toFixed(1));
      const out = Math.hypot(clampedX, clampedY) > 360;
      this.telemetry.tiltOutOfRange = out;
      this.telemetry.compensatorStatus = out ? 0x01 : 0x02;
      this.telemetry.lastWarning = out ? 'チルト補償範囲外（要整準）' : undefined;
    }
    this.emitTelemetry();
  }

  public clearTiltAlert(): void {
    this.telemetry.tiltOutOfRange = false;
    this.lastFtTiltErrorAt = 0;
    this.ftCleanMonitoringCount = 0;
    if (
      this.telemetry.lastWarning &&
      TrimbleS5Driver.isTiltErrorMessage(this.telemetry.lastWarning)
    ) {
      this.telemetry.lastWarning = undefined;
    }
    this.emitTelemetry();
  }

  public clearWarning(): void {
    this.telemetry.lastWarning = undefined;
    this.telemetry.lastMeasureError = undefined;
    this.emitTelemetry();
  }

  private handleIncomingAsciiFrame(frame: string) {
    this.log('RX', frame);
    if (frame.startsWith('%R1P')) {
      const dataPart = frame.split(':')[1];
      if (dataPart) {
        const vals = dataPart.split(',').map(Number);
        if (vals.length >= 3 && !vals.some(Number.isNaN)) {
          this.telemetry.haRad = normalizeRad(vals[0] - this.haCircleOffsetRad);
          this.telemetry.vaRad = normalizeRad(vals[1]);
          this.telemetry.sd = vals[2];
          this.telemetry.hd = Math.abs(vals[2] * Math.sin(vals[1]));
          this.telemetry.vd = vals[2] * Math.cos(vals[1]);
          this.emitTelemetry();
        }
      }
    } else if (frame.includes('HA=') && frame.includes('VA=')) {
      const haMatch = frame.match(/HA=([0-9.-]+)/);
      const vaMatch = frame.match(/VA=([0-9.-]+)/);
      const sdMatch = frame.match(/SD=([0-9.-]+)/);
      if (haMatch && vaMatch) {
        this.telemetry.haRad = normalizeRad(degToRad(parseFloat(haMatch[1])) - this.haCircleOffsetRad);
        this.telemetry.vaRad = normalizeRad(degToRad(parseFloat(vaMatch[1])));
        if (sdMatch) {
          const sd = parseFloat(sdMatch[1]);
          this.telemetry.sd = sd;
          this.telemetry.hd = Math.abs(sd * Math.sin(this.telemetry.vaRad));
          this.telemetry.vd = sd * Math.cos(this.telemetry.vaRad);
        }
        this.emitTelemetry();
      }
    }
  }

  private startSimulatorLoop() {
    if (this.simTimer !== null) window.clearInterval(this.simTimer);
    this.simTimer = window.setInterval(() => {
      if (this.simManualTilt) {
        const jitterX = Math.sin(Date.now() / 1900) * 0.15;
        const jitterY = Math.cos(Date.now() / 2300) * 0.15;
        const x = Number((this.simManualTilt.x + jitterX).toFixed(1));
        const y = Number((this.simManualTilt.y + jitterY).toFixed(1));
        this.telemetry.tiltXSec = x;
        this.telemetry.tiltYSec = y;
        const out = Math.hypot(x, y) > 360;
        this.telemetry.tiltOutOfRange = out;
        this.telemetry.compensatorStatus = out ? 0x01 : 0x02;
        this.telemetry.lastWarning = out ? 'チルト補償範囲外（要整準）' : undefined;
      } else {
        this.telemetry.tiltXSec = Number((1.2 + Math.sin(Date.now() / 2400) * 0.4).toFixed(1));
        this.telemetry.tiltYSec = Number((-0.8 + Math.cos(Date.now() / 3100) * 0.4).toFixed(1));
        this.telemetry.tiltOutOfRange = false;
        this.telemetry.compensatorStatus = 0x02;
      }

      if (
        this.telemetry.isSlewing &&
        this.telemetry.targetAngleHaRad !== undefined &&
        this.telemetry.targetAngleVaRad !== undefined
      ) {
        const dHa = signedAngleDiffRad(this.telemetry.targetAngleHaRad, this.telemetry.haRad);
        const dVa = signedAngleDiffRad(this.telemetry.targetAngleVaRad, this.telemetry.vaRad);
        const step = degToRad(18);
        if (Math.abs(dHa) <= step && Math.abs(dVa) <= step) {
          this.telemetry.haRad = normalizeRad(this.telemetry.targetAngleHaRad);
          this.telemetry.vaRad = normalizeRad(this.telemetry.targetAngleVaRad);
          this.telemetry.face = this.telemetry.vaRad >= Math.PI ? 2 : 1;
          this.telemetry.isSlewing = false;
          this.slewLoopActive = false;
          this.telemetry.targetAngleHaRad = undefined;
          this.telemetry.targetAngleVaRad = undefined;
          this.checkSimulatedPrismLock();
          this.log('RX', `SLEW_DONE HA=${formatAngleShort(this.telemetry.haRad)}`);
          if (this.simSlewResolve) {
            const resolve = this.simSlewResolve;
            this.simSlewResolve = null;
            resolve(true);
          }
        } else {
          this.telemetry.haRad = normalizeRad(
            this.telemetry.haRad + Math.sign(dHa) * Math.min(Math.abs(dHa), step)
          );
          this.telemetry.vaRad = normalizeRad(
            this.telemetry.vaRad + Math.sign(dVa) * Math.min(Math.abs(dVa), step)
          );
        }
      } else if (
        this.telemetry.edmMode === 'TRK' &&
        this.telemetry.prismLocked &&
        this.telemetry.trackingMode !== 'MANUAL' &&
        !this.telemetry.isSlewing &&
        !this.slewLoopActive
      ) {
        this.syncSimFromPrism();
      }

      this.emitTelemetry();
    }, 180);
  }

  private syncSimFromPrism() {
    const {azimuthRad, hd, vd} = calcAzimuthAndDist(
      this.station.stationX,
      this.station.stationY,
      this.station.stationZ,
      this.simPrism.x,
      this.simPrism.y,
      this.simPrism.z
    );
    const rawVd = this.simPrism.z + this.currentHt - (this.station.stationZ + this.station.hi);
    const sf = this.scaleFactor > 0 ? this.scaleFactor : 1.0;
    const hdGround = hd / sf;
    const f1Ha = normalizeRad(azimuthRad - this.station.backsightZeroOffsetRad);
    const f1Va = normalizeRad(Math.atan2(hdGround, rawVd));
    const geomSd = Math.hypot(hdGround, rawVd);
    const ppmFactor = 1 + this.telemetry.ppm * 1e-6;
    const rawSd = Math.max(0.05, (geomSd - this.prismConstantMm / 1000) / ppmFactor);

    if (this.telemetry.face === 1) {
      this.telemetry.haRad = f1Ha;
      this.telemetry.vaRad = f1Va;
    } else {
      this.telemetry.haRad = normalizeRad(f1Ha + Math.PI);
      this.telemetry.vaRad = normalizeRad(Math.PI * 2 - f1Va);
    }
    this.telemetry.sd = rawSd;
    this.telemetry.hd = hd;
    this.telemetry.vd = vd + this.currentHt - this.station.hi;
  }

  private checkSimulatedPrismLock() {
    if (this.telemetry.trackingMode === 'MANUAL' || this.telemetry.edmMode === 'DR') {
      this.telemetry.prismLocked = false;
      return;
    }
    const {azimuthRad, hd} = calcAzimuthAndDist(
      this.station.stationX,
      this.station.stationY,
      this.station.stationZ,
      this.simPrism.x,
      this.simPrism.y,
      this.simPrism.z
    );
    const sf = this.scaleFactor > 0 ? this.scaleFactor : 1.0;
    const rawVd = this.simPrism.z + this.currentHt - (this.station.stationZ + this.station.hi);
    const prismHa = normalizeRad(azimuthRad - this.station.backsightZeroOffsetRad);
    const prismVa = normalizeRad(Math.atan2(hd / sf, rawVd));

    const f1Ha =
      this.telemetry.face === 1 ? this.telemetry.haRad : normalizeRad(this.telemetry.haRad - Math.PI);
    const f1Va =
      this.telemetry.face === 1 ? this.telemetry.vaRad : normalizeRad(Math.PI * 2 - this.telemetry.vaRad);

    const dHa = Math.abs(signedAngleDiffRad(prismHa, f1Ha));
    const dVa = Math.abs(signedAngleDiffRad(prismVa, f1Va));

    if (dHa < degToRad(6) && dVa < degToRad(6)) {
      this.telemetry.prismLocked = true;
      this.syncSimFromPrism();
    } else {
      this.telemetry.prismLocked = false;
    }
  }

  public moveSimPrism(x: number, y: number, z?: number) {
    this.simPrism = {
      x,
      y,
      z: z !== undefined ? z : this.simPrism.z,
    };
    if (this.mode === 'simulator' && this.telemetry.trackingMode !== 'MANUAL') {
      this.telemetry.prismLocked = true;
      this.syncSimFromPrism();
      this.emitTelemetry();
    }
  }

  private enqueueFtSettings<T>(task: () => Promise<T>): Promise<T> {
    const run = this.pendingFtSettingsChain.then(task, task);
    this.pendingFtSettingsChain = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }

  public setTargetKind(kind: 'prism' | 'sheet' | 'nonprism'): Promise<boolean> {
    return this.enqueueFtSettings(() => this.setTargetKindImpl(kind));
  }

  private async setTargetKindImpl(kind: 'prism' | 'sheet' | 'nonprism'): Promise<boolean> {
    this.ftConnectSettingsSyncUntil = Date.now() + 8000;
    const prevType = this.ftConnectActiveTargetType;
    const prevPreDrType = this.preDrFtConnectTargetType;
    const prevKind = this.telemetry.targetKind;
    if (kind === 'nonprism') {
      if (this.telemetry.edmMode === 'DR' && this.ftConnectActiveTargetType === 1) {
        this.telemetry.targetKind = 'nonprism';
        this.emitTelemetry();
        return this.setEdmModeImpl('DR', this.mode === 'android_ftconnect' && this.ftConnectConnected);
      }
      // Do NOT pre-mutate ftConnectActiveTargetType=1 before setEdmModeImpl('DR'),
      // otherwise setEdmModeImpl treats targetType as unchanged and may skip the hardware switch.
      this.telemetry.targetKind = 'nonprism';
      this.emitTelemetry();
      const ok = await this.setEdmModeImpl('DR', true);
      if (!ok) {
        this.ftConnectActiveTargetType = prevType;
        this.telemetry.targetKind = prevKind;
        this.emitTelemetry();
      }
      return ok;
    }
    this.desiredNonDrTargetKind = kind;
    const nextType: 0 | 2 = kind === 'sheet' ? 2 : 0;
    const alreadySameTarget =
      this.telemetry.edmMode !== 'DR' &&
      this.ftConnectActiveTargetType === nextType &&
      this.telemetry.targetKind === kind;
    this.preDrFtConnectTargetType = nextType;
    this.ftConnectActiveTargetType = nextType;
    this.telemetry.targetKind = kind;
    this.emitTelemetry();
    if (this.telemetry.edmMode === 'DR') {
      const ok = await this.setEdmModeImpl('STD', true);
      if (!ok) {
        this.ftConnectActiveTargetType = prevType;
        this.preDrFtConnectTargetType = prevPreDrType;
        this.telemetry.targetKind = prevKind;
        this.emitTelemetry();
      }
      return ok;
    }
    if (this.mode !== 'android_ftconnect' || !this.ftConnectConnected || alreadySameTarget) {
      return true;
    }
    const bridge = getAndroidBridge();
    try {
      let appliedType: 0 | 2 = nextType;
      if (bridge?.ftConnectSetTargetRpc) {
        const res = await this.callFtConnectRpc(
          (reqId) =>
            bridge.ftConnectSetTargetRpc!(
              reqId,
              nextType,
              this.ftConnectActiveTargetId,
              this.telemetry.laserPointer,
              this.telemetry.tracklight
            ),
          12000
        );
        if (res.ok === false) {
          throw new Error(
            typeof res.error === 'string' && res.error
              ? res.error
              : 'FTConnect ターゲット設定が拒否されました'
          );
        }
        if (res.targetType === 0 || res.targetType === 2) {
          appliedType = res.targetType;
        }
        if (typeof res.prismTargetId === 'number' && res.prismTargetId > 0) {
          this.ftConnectActiveTargetId = res.prismTargetId;
        } else if (typeof res.activeTargetId === 'number' && res.activeTargetId > 0) {
          this.ftConnectActiveTargetId = res.activeTargetId;
        }
        if (res.targetLockMode === 0 && kind === 'sheet' && this.telemetry.trackingMode !== 'MANUAL') {
          this.telemetry.trackingMode = 'MANUAL';
          this.telemetry.prismLocked = false;
        }
      } else {
        bridge?.ftConnectSetTarget?.(
          nextType,
          this.ftConnectActiveTargetId,
          this.telemetry.laserPointer,
          this.telemetry.tracklight
        );
      }
      this.ftConnectActiveTargetType = appliedType;
      this.telemetry.targetKind = kind;
      this.telemetry.lastWarning = undefined;
      this.log('RX', `FTConnect ターゲット種別設定 -> ${kind === 'sheet' ? '反射シート(2)' : 'プリズム(0)'}`);
      this.emitTelemetry();
      return true;
    } catch (err) {
      this.ftConnectActiveTargetType = prevType;
      this.preDrFtConnectTargetType = prevPreDrType;
      if (prevKind === 'nonprism') {
        this.telemetry.targetKind = prevKind;
      }
      const msg = (err as Error).message;
      this.telemetry.lastWarning = `ターゲット切替失敗: ${msg}`;
      this.log('SYS', `FTConnect ターゲット切替エラー: ${msg}`);
      this.emitTelemetry();
      return false;
    }
  }

  public setEdmMode(mode: EdmMode, forceSync = false): Promise<boolean> {
    if (this.mode === 'android_ftconnect') {
      return this.enqueueFtSettings(() => this.setEdmModeImpl(mode, forceSync));
    }
    return this.setEdmModeImpl(mode, forceSync);
  }

  private async setEdmModeImpl(mode: EdmMode, forceSync = false): Promise<boolean> {
    this.ftConnectSettingsSyncUntil = Date.now() + 5500;
    const prevEdm = this.telemetry.edmMode;
    const prevTracking = this.telemetry.trackingMode;
    const prevLocked = this.telemetry.prismLocked;
    const prevPreDr = this.preDrTrackingMode;
    const prevTargetType = this.ftConnectActiveTargetType;
    const prevPreDrTarget = this.preDrFtConnectTargetType;
    const prevTargetKind = this.telemetry.targetKind;
    this.telemetry.edmMode = mode;
    if (mode === 'DR') {
      if (prevEdm !== 'DR') {
        this.preDrTrackingMode = prevTracking;
        this.preDrFtConnectTargetType = prevTargetType === 2 ? 2 : 0;
        if (prevTargetKind === 'prism' || prevTargetKind === 'sheet') {
          this.desiredNonDrTargetKind = prevTargetKind;
        }
      }
      this.telemetry.trackingMode = 'MANUAL';
      this.telemetry.prismLocked = false;
      this.ftConnectActiveTargetType = 1;
      this.telemetry.targetKind = 'nonprism';
    } else {
      if (prevEdm === 'DR') {
        this.telemetry.trackingMode = prevPreDr ?? 'AUTOLOCK';
        this.preDrTrackingMode = null;
      }
      if (this.ftConnectActiveTargetType === 1) {
        this.ftConnectActiveTargetType = this.preDrFtConnectTargetType;
      }
      this.telemetry.targetKind =
        this.desiredNonDrTargetKind === 'sheet'
          ? 'sheet'
          : this.ftConnectActiveTargetType === 2
          ? 'sheet'
          : 'prism';
    }
    if (this.mode === 'simulator') {
      this.telemetry.lastWarning = undefined;
      this.log('TX', `EDMモード切替 -> ${mode}`);
      this.emitTelemetry();
      return true;
    }
    if (this.mode === 'android_ftconnect') {
      if (!this.ftConnectConnected) {
        this.emitTelemetry();
        return true;
      }
      const targetType: 0 | 1 | 2 =
        mode === 'DR' ? 1 : this.ftConnectActiveTargetType === 2 ? 2 : 0;
      const lockMode =
        mode === 'DR' || this.telemetry.trackingMode === 'MANUAL'
          ? 0
          : this.telemetry.trackingMode === 'FINELOCK'
          ? 2
          : 1;
      const prevLockMode =
        prevEdm === 'DR' || prevTracking === 'MANUAL'
          ? 0
          : prevTracking === 'FINELOCK'
          ? 2
          : 1;
      const targetChanged =
        forceSync || prevTargetType !== targetType || (prevEdm === 'DR') !== (mode === 'DR');
      const lockChanged = forceSync || prevLockMode !== lockMode;

      // FTConnect shares target/lock across STD, FSTD and TRK shots; avoid redundant SET_LOCK_MODE errors
      if (!targetChanged && !lockChanged) {
        this.telemetry.lastWarning = undefined;
        this.log('TX', `FTConnect EDMモード切替 -> ${mode}`);
        this.emitTelemetry();
        return true;
      }

      this.log('TX', `FTConnect EDM/ターゲット設定 -> ${mode} (type=${targetType}, lock=${lockMode})`);
      this.emitTelemetry();
      const bridge = getAndroidBridge();
      let succeeded = false;
      try {
        // When entering DR (targetType=1), FtConnectTransport.setTargetAndLaser atomically sets
        // target_lock_mode=0 BEFORE target_type=1 inside the same opMutex lock (no extra pause/resume cycle).
        if (targetType === 1 && lockChanged && !targetChanged) {
          if (bridge?.ftConnectSetLockModeRpc) {
            await this.callFtConnectRpc(
              (reqId) => bridge.ftConnectSetLockModeRpc!(reqId, 0),
              10000
            );
          } else {
            bridge?.ftConnectSetLockMode?.(0);
          }
        }

        if (targetChanged) {
          if (bridge?.ftConnectSetTargetRpc) {
            const resT = await this.callFtConnectRpc(
              (reqId) =>
                bridge.ftConnectSetTargetRpc!(
                  reqId,
                  targetType,
                  this.ftConnectActiveTargetId,
                  this.telemetry.laserPointer,
                  this.telemetry.tracklight
                ),
              12000
            );
            if (resT.ok === false) {
              throw new Error(
                typeof resT.error === 'string' && resT.error
                  ? resT.error
                  : 'FTConnect ターゲット切替に失敗しました'
              );
            }
            if (resT.targetType === 0 || resT.targetType === 1 || resT.targetType === 2) {
              this.ftConnectActiveTargetType = resT.targetType;
            }
            if (typeof resT.prismTargetId === 'number' && resT.prismTargetId > 0 && resT.targetType !== 1) {
              this.ftConnectActiveTargetId = resT.prismTargetId;
            } else if (
              typeof resT.activeTargetId === 'number' &&
              (resT.activeTargetId > 0 || resT.targetType === 1)
            ) {
              this.ftConnectActiveTargetId = resT.activeTargetId;
            }
          } else {
            bridge?.ftConnectSetTarget?.(
              targetType,
              this.ftConnectActiveTargetId,
              this.telemetry.laserPointer,
              this.telemetry.tracklight
            );
          }
        }

        // When leaving DR or changing lockMode for Prism/Sheet, update lockMode AFTER target_type is valid
        if (targetType !== 1 && lockChanged) {
          if (bridge?.ftConnectSetLockModeRpc) {
            const resL = await this.callFtConnectRpc(
              (reqId) => bridge.ftConnectSetLockModeRpc!(reqId, lockMode),
              7000
            );
            if (resL.ok === false) {
              throw new Error(
                typeof resL.error === 'string' && resL.error
                  ? resL.error
                  : 'FTConnect ロックモード切替に失敗しました'
              );
            }
          } else {
            bridge?.ftConnectSetLockMode?.(lockMode);
          }
        }

        this.telemetry.lastWarning = undefined;
        this.log('RX', `FTConnect EDM設定完了 -> ${mode}`);
        succeeded = true;
      } catch (err) {
        const msg = (err as Error).message;
        this.telemetry.edmMode = prevEdm;
        this.telemetry.trackingMode = prevTracking;
        this.telemetry.prismLocked = prevLocked;
        this.preDrTrackingMode = prevPreDr;
        this.ftConnectActiveTargetType = prevTargetType;
        this.preDrFtConnectTargetType = prevPreDrTarget;
        this.telemetry.targetKind = prevTargetKind;
        this.telemetry.lastWarning = `EDM/ターゲット切替失敗: ${msg}`;
        this.log('SYS', `FTConnect EDM切替エラー: ${msg}`);
      }
      this.emitTelemetry();
      return succeeded;
    }
    this.log('TX', `EDMモード切替 -> ${mode} (SLIP 0x99/0x78)`);
    const modeFrame =
      mode === 'DR'
        ? buildS5TrackingModeFrame(0x01, 0x01)
        : this.telemetry.trackingMode === 'MANUAL'
        ? buildS5TrackingModeFrame(0x01, 0x02)
        : buildS5TrackingModeFrame(0x02, 0x02);
    await this.sendSlipFrame(modeFrame);
    await this.sendSlipFrame(buildS5EdmConfigFrame());
    this.edmConfigSynced = true;
    this.telemetry.lastWarning = undefined;
    this.emitTelemetry();
    return true;
  }

  public setTrackingMode(mode: TrackingMode): Promise<boolean> {
    return this.enqueueFtSettings(() => this.setTrackingModeImpl(mode));
  }

  private async setTrackingModeImpl(mode: TrackingMode): Promise<boolean> {
    if (this.telemetry.edmMode === 'DR' && mode !== 'MANUAL') {
      const msg = 'ノンプリ(DR)モード中は追尾モードへ切替できません（測距モードをプリズムへ変更してください）';
      this.telemetry.lastWarning = msg;
      this.log('SYS', msg);
      this.emitTelemetry();
      return false;
    }
    this.ftConnectSettingsSyncUntil = Date.now() + 4500;
    const prevMode = this.telemetry.trackingMode;
    const prevLocked = this.telemetry.prismLocked;
    this.telemetry.trackingMode = mode;
    if (mode === 'MANUAL') {
      this.telemetry.prismLocked = false;
    } else if (this.mode === 'simulator') {
      this.checkSimulatedPrismLock();
    }
    if (this.mode === 'simulator') {
      this.log('TX', `追尾モード切替 -> ${mode}`);
      this.emitTelemetry();
      return true;
    }
    if (this.mode === 'android_ftconnect') {
      if (!this.ftConnectConnected) {
        this.emitTelemetry();
        return true;
      }
      if (prevMode === mode) {
        this.emitTelemetry();
        return true;
      }
      const lockMode = mode === 'MANUAL' ? 0 : mode === 'FINELOCK' ? 2 : 1;
      this.log('TX', `FTConnect 追尾モード切替 -> ${mode} (${lockMode})`);
      this.emitTelemetry();
      const bridge = getAndroidBridge();
      let ok = false;
      try {
        if (bridge?.ftConnectSetLockModeRpc) {
          const res = await this.callFtConnectRpc(
            (reqId) => bridge.ftConnectSetLockModeRpc!(reqId, lockMode),
            7000
          );
          if (res.ok === false) {
            throw new Error(
              typeof res.error === 'string' && res.error
                ? res.error
                : 'FTConnect 追尾モード切替に失敗しました'
            );
          }
        } else {
          bridge?.ftConnectSetLockMode?.(lockMode);
        }
        this.telemetry.lastWarning = undefined;
        this.log('RX', `FTConnect 追尾モード反映 -> ${mode}`);
        ok = true;
      } catch (err) {
        const msg = (err as Error).message;
        this.telemetry.trackingMode = prevMode;
        this.telemetry.prismLocked = prevLocked;
        this.telemetry.lastWarning = `追尾モード切替失敗: ${msg}`;
        this.log('SYS', `FTConnect 追尾モードエラー: ${msg}`);
      }
      this.emitTelemetry();
      return ok;
    }
    const frame =
      mode === 'MANUAL'
        ? buildS5TrackingModeFrame(0x01, this.telemetry.edmMode === 'DR' ? 0x01 : 0x02)
        : buildS5TrackingModeFrame(0x02, 0x02);
    await this.sendSlipFrame(frame);
    this.emitTelemetry();
    return true;
  }

  public async setAtmosphere(tempC: number, pressureHpa: number): Promise<void> {
    this.telemetry.tempC = tempC;
    this.telemetry.pressureHpa = pressureHpa;
    this.telemetry.ppm = calcPPM(tempC, pressureHpa);
    if (this.mode === 'simulator') {
      this.log('TX', `気象補正適用 ${tempC.toFixed(1)}°C / ${pressureHpa.toFixed(1)}hPa (PPM ${this.telemetry.ppm.toFixed(1)})`);
      this.emitTelemetry();
      return;
    }
    if (this.mode === 'android_ftconnect') {
      this.log('SYS', `気象PPM(${this.telemetry.ppm.toFixed(1)}) をローカル補正に適用`);
      this.emitTelemetry();
      return;
    }
    await this.sendSlipFrame(buildS5AtmConfigFrame());
    this.log('SYS', `気象PPM(${this.telemetry.ppm.toFixed(1)}) をローカル補正・0x6D送信しました`);
    this.emitTelemetry();
  }

  public async toggleLaserPointer(): Promise<void> {
    this.ftConnectSettingsSyncUntil = Date.now() + 4500;
    const prev = this.telemetry.laserPointer;
    const next = !prev;
    this.telemetry.laserPointer = next;
    if (this.mode === 'simulator') {
      this.log('TX', `レーザーポインタ ${next ? 'ON' : 'OFF'}`);
    } else if (this.mode === 'android_ftconnect') {
      if (!this.ftConnectConnected) {
        this.telemetry.laserPointer = prev;
        this.telemetry.lastWarning = 'FTConnect未接続のためレーザーポインタを切替できません';
        this.emitTelemetry();
        return;
      }
      this.log('TX', `FTConnect レーザーポインタ -> ${next ? 'ON' : 'OFF'}`);
      this.emitTelemetry();
      const bridge = getAndroidBridge();
      const activeTargetType =
        this.telemetry.edmMode === 'DR' ? 1 : this.ftConnectActiveTargetType === 2 ? 2 : 0;
      const runOnce = async () => {
        if (bridge?.ftConnectSetTargetRpc) {
          const res = await this.callFtConnectRpc(
            (reqId) =>
              bridge.ftConnectSetTargetRpc!(
                reqId,
                activeTargetType,
                this.ftConnectActiveTargetId,
                next,
                this.telemetry.tracklight
              ),
            7500
          );
          if (res.ok === false) {
            throw new Error(
              typeof res.error === 'string' && res.error
                ? res.error
                : 'FTConnect レーザーポインタ設定に失敗しました'
            );
          }
        } else {
          bridge?.ftConnectSetTarget?.(
            activeTargetType,
            this.ftConnectActiveTargetId,
            next,
            this.telemetry.tracklight
          );
        }
      };
      try {
        try {
          await runOnce();
        } catch {
          await new Promise((r) => setTimeout(r, 150));
          await runOnce();
        }
        this.telemetry.lastWarning = undefined;
        this.log('RX', `FTConnect レーザーポインタ ${next ? 'ON' : 'OFF'} 完了`);
      } catch (err) {
        const msg = (err as Error).message;
        this.telemetry.laserPointer = prev;
        this.telemetry.lastWarning = `レーザーポインタ切替失敗: ${msg}`;
        this.log('SYS', `FTConnect レーザー切替エラー: ${msg}`);
      }
      this.emitTelemetry();
      return;
    } else {
      this.log('SYS', `レーザーポインタ表示切替 (${next ? 'ON' : 'OFF'}) ※直結SLIP非対応のため表示状態のみ変更`);
    }
    this.emitTelemetry();
  }

  public async toggleTracklight(): Promise<void> {
    this.ftConnectSettingsSyncUntil = Date.now() + 4500;
    const prev = this.telemetry.tracklight;
    const next = !prev;
    this.telemetry.tracklight = next;
    if (this.mode === 'simulator') {
      this.log('TX', `ガイドライト ${next ? 'ON' : 'OFF'}`);
    } else if (this.mode === 'android_ftconnect') {
      if (!this.ftConnectConnected) {
        this.telemetry.tracklight = prev;
        this.telemetry.lastWarning = 'FTConnect未接続のためガイドライトを切替できません';
        this.emitTelemetry();
        return;
      }
      this.log('TX', `FTConnect ガイドライト -> ${next ? 'ON' : 'OFF'}`);
      this.emitTelemetry();
      const bridge = getAndroidBridge();
      const runOnce = async () => {
        if (bridge?.ftConnectSetGuideLightRpc) {
          const res = await this.callFtConnectRpc(
            (reqId) => bridge.ftConnectSetGuideLightRpc!(reqId, next),
            9500
          );
          if (res.ok === false) {
            throw new Error(
              typeof res.error === 'string' && res.error
                ? res.error
                : 'FTConnect ガイドライト設定に失敗しました'
            );
          }
        } else {
          bridge?.ftConnectSetGuideLight?.(next);
        }
      };
      try {
        try {
          await runOnce();
        } catch {
          await new Promise((r) => setTimeout(r, 150));
          await runOnce();
        }
        this.telemetry.lastWarning = undefined;
        this.log('RX', `FTConnect ガイドライト ${next ? 'ON' : 'OFF'} 完了`);
      } catch (err) {
        const msg = (err as Error).message;
        this.telemetry.tracklight = prev;
        this.telemetry.lastWarning = `ガイドライト切替失敗: ${msg}`;
        this.log('SYS', `FTConnect ガイドライトエラー: ${msg}`);
      }
      this.emitTelemetry();
      return;
    } else {
      this.log('SYS', `ガイドライト表示切替 (${next ? 'ON' : 'OFF'}) ※直結SLIP非対応のため表示状態のみ変更`);
    }
    this.emitTelemetry();
  }

  public async toggleLaserPlummet(): Promise<void> {
    if (this.mode === 'simulator') {
      this.telemetry.laserPlummet = !this.telemetry.laserPlummet;
      this.log('TX', `レーザー求心 ${this.telemetry.laserPlummet ? 'ON' : 'OFF'}`);
    } else {
      this.telemetry.laserPlummet = false;
      const msg =
        'Trimble S5本体は光学求心仕様のため、レーザー求心制御には非対応です（赤色レーザーは「レーザーポインタ」をご利用ください）';
      this.telemetry.lastWarning = msg;
      this.log('SYS', msg);
    }
    this.emitTelemetry();
  }

  public async startTrkContinuous(onShot?: (t: S5Telemetry) => void): Promise<void> {
    const myToken = ++this.continuousTrkToken;
    this.continuousTrkActive = true;
    const isNonPrism = this.telemetry.edmMode === 'DR';
    if (!isNonPrism) {
      if (this.telemetry.edmMode !== 'TRK') {
        this.preTrkEdmMode = this.telemetry.edmMode;
      }
      this.preTrkTrackingMode = this.telemetry.trackingMode;
      this.telemetry.edmMode = 'TRK';
      if (this.telemetry.trackingMode === 'MANUAL') {
        this.telemetry.trackingMode = 'AUTOLOCK';
      }
    }
    this.log(
      'TX',
      `TRK自動連続測距を開始 (${this.mode === 'android_ftconnect' ? 'FTConnect高速連続モード' : this.mode})`
    );
    this.emitTelemetry();

    if (this.mode === 'android_ftconnect') {
      const bridge = getAndroidBridge();
      if (bridge?.ftConnectStartTrackingRpc && this.ftConnectConnected) {
        try {
          await this.callFtConnectRpc(
            (reqId) => bridge.ftConnectStartTrackingRpc!(reqId, !isNonPrism),
            5500
          );
        } catch (err) {
          this.log('SYS', `FTConnect TRKセッション初期化通知: ${(err as Error).message}`);
        }
      }
    } else if (this.mode === 'android_bt' || this.mode === 'web_ble') {
      if (!isNonPrism) {
        await this.sendSlipFrame(buildS5TrackingModeFrame(0x02, 0x02), true);
      }
      await this.sendSlipFrame(buildS5EdmConfigFrame(), true);
      this.edmConfigSynced = true;
    }

    while (this.continuousTrkActive && myToken === this.continuousTrkToken) {
      if (this.telemetry.isSlewing || this.slewLoopActive || this.telemetry.isSearching) {
        await new Promise((r) => setTimeout(r, 180));
        continue;
      }
      const shot = await this.measureSingle();
      if (!this.continuousTrkActive || myToken !== this.continuousTrkToken) break;
      onShot?.(shot);
      const pauseMs = this.mode === 'simulator' ? 240 : 120;
      await new Promise((r) => setTimeout(r, pauseMs));
    }
  }

  public async stopTrkContinuous(restoreMode = true): Promise<void> {
    const wasActive = this.continuousTrkActive;
    this.continuousTrkToken += 1;
    this.continuousTrkActive = false;
    const savedEdm = this.preTrkEdmMode;
    const savedTrk = this.preTrkTrackingMode;
    this.preTrkEdmMode = null;
    this.preTrkTrackingMode = null;
    if (!wasActive) return;
    this.log('TX', 'TRK自動連続測距を停止');
    if (restoreMode && this.telemetry.edmMode === 'TRK') {
      this.telemetry.edmMode = savedEdm ?? 'STD';
      if (savedTrk) {
        this.telemetry.trackingMode = savedTrk;
      }
    }
    if (this.mode === 'android_ftconnect' && this.ftConnectConnected) {
      const bridge = getAndroidBridge();
      if (bridge?.ftConnectStopTrackingRpc) {
        try {
          await this.callFtConnectRpc((reqId) => bridge.ftConnectStopTrackingRpc!(reqId), 3500);
        } catch {
          // ignore cleanup timeout
        }
      }
    }
    this.emitTelemetry();
  }

  public async changeFace(): Promise<boolean> {
    const targetHa = normalizeRad(this.telemetry.haRad + Math.PI);
    const targetVa = normalizeRad(Math.PI * 2 - this.telemetry.vaRad);
    return this.slewToRawAngles(targetHa, targetVa);
  }

  /**
   * Continuous velocity jog (Trimble S5 0x73 binary command).
   * @param haDegPerSec Horizontal speed in deg/s (negative=Left, positive=Right; clamped to ±40°/s)
   * @param vaDegPerSec Vertical speed in deg/s (negative=Up, positive=Down; clamped to ±25°/s)
   * @param speedLevelOverride Explicit FTConnect speed level (1=Slow, 2=Mid, 3=Fast)
   */
  public async startJog(
    haDegPerSec: number,
    vaDegPerSec: number,
    speedLevelOverride?: 1 | 2 | 3
  ): Promise<void> {
    const myHoldSeq = ++this.jogHoldSeq;
    this.jogHoldWanted = true;
    this.cancelActiveSlew();

    const clampedHaDegPerSec =
      Math.sign(haDegPerSec) * Math.min(MAX_S5_JOG_HA_DEG_S, Math.abs(haDegPerSec));
    const clampedVaDegPerSec =
      Math.sign(vaDegPerSec) * Math.min(MAX_S5_JOG_VA_DEG_S, Math.abs(vaDegPerSec));

    if (clampedHaDegPerSec === 0 && clampedVaDegPerSec === 0) {
      await this.stopJog();
      return;
    }

    // Face 1: 0° Zenith -> -VA moves Up. Face 2: 360° Zenith -> +VA moves Up.
    const effVaDegPerSec = this.telemetry.face === 2 ? -clampedVaDegPerSec : clampedVaDegPerSec;
    const vHaUnits = Math.round(clampedHaDegPerSec * S5_VEL_UNITS_PER_DEG_PER_SEC);
    const vVaUnits = Math.round(effVaDegPerSec * S5_VEL_UNITS_PER_DEG_PER_SEC);
    const frame = buildS5JogFrame(vHaUnits, vVaUnits);
    this.telemetry.isSlewing = vHaUnits !== 0 || vVaUnits !== 0;

    if (this.mode === 'simulator') {
      this.log(
        'TX',
        `連続旋回 0x73 (HA ${clampedHaDegPerSec >= 0 ? '+' : ''}${clampedHaDegPerSec.toFixed(2)}°/s, VA ${
          effVaDegPerSec >= 0 ? '+' : ''
        }${effVaDegPerSec.toFixed(2)}°/s) | ${bytesToHex(frame)}`
      );
      const tickMs = 100;
      const lockedFace = this.telemetry.face;
      const minVa = lockedFace === 2 ? degToRad(181) : degToRad(1);
      const maxVa = lockedFace === 2 ? degToRad(359) : degToRad(179);
      this.simJogTimer = window.setInterval(() => {
        this.telemetry.haRad = normalizeRad(
          this.telemetry.haRad + degToRad((clampedHaDegPerSec * tickMs) / 1000)
        );
        const nextVa = this.telemetry.vaRad + degToRad((effVaDegPerSec * tickMs) / 1000);
        this.telemetry.vaRad = Math.max(minVa, Math.min(maxVa, nextVa));
        this.telemetry.face = lockedFace;
        this.emitTelemetry();
      }, tickMs);
      this.emitTelemetry();
      return;
    }

    if (this.mode === 'android_ftconnect') {
      if (!this.ftConnectConnected) {
        this.telemetry.isSlewing = false;
        this.telemetry.lastWarning = 'FTConnect未接続のため旋回できません';
        this.emitTelemetry();
        return;
      }
      const maxSpd = Math.max(Math.abs(clampedHaDegPerSec), Math.abs(clampedVaDegPerSec));
      const speedTier: 1 | 2 | 3 =
        speedLevelOverride ?? (maxSpd >= 18 ? 3 : maxSpd >= 4.5 ? 2 : 1);
      const speedVal = this.ftJoystickConfig.speedLevels[speedTier - 1];

      // Diagonal jog: FTConnect joystick IPC is single-axis, so use simultaneous turnBy(ΔHA, ΔVA) steps
      // while held, falling back to alternating horizontal/vertical joystick bursts if rejected.
      const isDiagonal = Math.abs(clampedHaDegPerSec) > 0.01 && Math.abs(clampedVaDegPerSec) > 0.01;
      if (isDiagonal) {
        this.activeFtJogMonitor = null;
        this.jogWatchdogTimer = window.setTimeout(() => {
          this.stopJog().catch(() => {});
        }, 15000);
        this.log(
          'TX',
          `FTConnect 斜め旋回開始 (HA ${clampedHaDegPerSec >= 0 ? '+' : ''}${clampedHaDegPerSec.toFixed(1)}°/s, VA ${effVaDegPerSec >= 0 ? '+' : ''}${effVaDegPerSec.toFixed(1)}°/s)`
        );
        this.emitTelemetry();
        const dirHaKey: 'left' | 'right' = clampedHaDegPerSec < 0 ? 'left' : 'right';
        const dirVaKey: 'up' | 'down' = clampedVaDegPerSec < 0 ? 'up' : 'down';
        const stepHa =
          Math.sign(clampedHaDegPerSec) *
          Math.max(0.2, Math.min(10, Math.abs(clampedHaDegPerSec) * 0.35));
        const stepVa =
          Math.sign(effVaDegPerSec) *
          Math.max(0.2, Math.min(7, Math.abs(effVaDegPerSec) * 0.35));
        let useAlternateJoystick = false;
        let sendHaNext = true;
        const bridge = getAndroidBridge();
        while (myHoldSeq === this.jogHoldSeq && this.jogHoldWanted && this.ftConnectConnected) {
          const turnByFn = bridge?.ftConnectTurnByNoUnlock ?? bridge?.ftConnectTurnBy;
          if (!useAlternateJoystick && turnByFn) {
            try {
              const res = await this.callFtConnectRpc(
                (reqId) => turnByFn.call(bridge, reqId, degToRad(stepHa), degToRad(stepVa)),
                6000
              );
              if (res.ok === false) {
                throw new Error(typeof res.error === 'string' ? res.error : 'rejected');
              }
              continue;
            } catch (err) {
              const msg = (err as Error).message;
              if (TrimbleS5Driver.isTiltErrorMessage(msg)) {
                this.telemetry.tiltOutOfRange = true;
                this.telemetry.lastWarning = msg;
                break;
              }
              useAlternateJoystick = true;
              this.log('SYS', 'FTConnect 同時斜め旋回非対応のため水平/鉛直交互ジョイスティックで代替');
            }
          }
          if (myHoldSeq !== this.jogHoldSeq || !this.jogHoldWanted) break;
          const nextKey = sendHaNext ? dirHaKey : dirVaKey;
          sendHaNext = !sendHaNext;
          bridge?.ftConnectJoystick?.(this.ftJoystickConfig[nextKey], speedVal);
          await new Promise((r) => setTimeout(r, 190));
        }
        if (myHoldSeq === this.jogHoldSeq) {
          bridge?.ftConnectStop?.();
          this.telemetry.isSlewing = false;
          this.emitTelemetry();
        }
        return;
      }

      const intendedDir: 'up' | 'down' | 'left' | 'right' =
        Math.abs(clampedHaDegPerSec) >= Math.abs(clampedVaDegPerSec)
          ? clampedHaDegPerSec < 0
            ? 'left'
            : 'right'
          : clampedVaDegPerSec < 0
          ? 'up'
          : 'down';
      const dir = this.ftJoystickConfig[intendedDir];
      const now = Date.now();
      this.activeFtJogMonitor = {
        intendedDir,
        sentCode: dir,
        speedTier,
        speedVal,
        startHa: this.telemetry.haRad,
        startVa: this.telemetry.vaRad,
        startFace: this.telemetry.face,
        startedAt: now,
        lastHa: this.telemetry.haRad,
        lastVa: this.telemetry.vaRad,
        lastMoveAt: now,
        hasMoved: false,
        speedBumped: false,
        lastResendAt: now,
      };
      getAndroidBridge()?.ftConnectJoystick?.(dir, speedVal);
      this.log(
        'TX',
        `FTConnect ジョイスティック旋回 (${intendedDir} -> dir=${dir}, speed=${speedVal}, ${maxSpd.toFixed(1)}°/s)`
      );
      this.ftJogKeepAliveTimer = window.setInterval(() => {
        if (myHoldSeq !== this.jogHoldSeq || !this.jogHoldWanted) {
          if (this.ftJogKeepAliveTimer !== null) {
            window.clearInterval(this.ftJogKeepAliveTimer);
            this.ftJogKeepAliveTimer = null;
          }
          return;
        }
        this.checkFtJogDirectionFeedback();
      }, 500);
      this.jogWatchdogTimer = window.setTimeout(() => {
        this.stopJog().catch(() => {});
      }, 15000);
      this.emitTelemetry();
      return;
    }

    await this.sendSlipFrame(frame);
    if (myHoldSeq !== this.jogHoldSeq || !this.jogHoldWanted) {
      await this.sendSlipFrame(buildS5StopFrame(), true);
      this.telemetry.isSlewing = false;
      this.emitTelemetry();
      return;
    }
    // Re-send 0x73 velocity frame periodically so Trimble S5's dead-man timeout never interrupts hold-to-slew
    this.jogKeepAliveTimer = window.setInterval(() => {
      if (myHoldSeq !== this.jogHoldSeq || !this.jogHoldWanted) {
        if (this.jogKeepAliveTimer !== null) {
          window.clearInterval(this.jogKeepAliveTimer);
          this.jogKeepAliveTimer = null;
        }
        return;
      }
      this.sendSlipFrame(frame, true).catch(() => {});
    }, 180);
    // Safety watchdog: never leave real S5 servo spinning if pointerUp event is missed
    this.jogWatchdogTimer = window.setTimeout(() => {
      this.stopJog().catch(() => {});
    }, 15000);
    this.emitTelemetry();
  }

  /**
   * Stops continuous servo jog (Trimble S5 0x5B binary command).
   */
  public async stopJog(): Promise<void> {
    this.jogHoldSeq += 1;
    this.jogHoldWanted = false;
    this.activeFtJogMonitor = null;
    this.cancelActiveSlew();
    this.telemetry.isSlewing = false;
    this.telemetry.targetAngleHaRad = undefined;
    this.telemetry.targetAngleVaRad = undefined;
    const stopFrame = buildS5StopFrame();

    if (this.mode === 'simulator') {
      this.log('TX', `サーボ停止 0x5B | ${bytesToHex(stopFrame)}`);
      if (this.telemetry.trackingMode !== 'MANUAL' && this.telemetry.edmMode !== 'DR') {
        this.checkSimulatedPrismLock();
      }
      this.emitTelemetry();
      return;
    }

    if (this.mode === 'android_ftconnect') {
      this.telemetry.isSearching = false;
      getAndroidBridge()?.ftConnectStop?.();
      this.log('TX', 'FTConnect サーボ停止');
      this.emitTelemetry();
      return;
    }

    await this.sendSlipFrame(stopFrame);
    this.emitTelemetry();
  }

  public async jogServo(dHaDeg: number, dVaDeg: number): Promise<void> {
    const effDVaDeg = this.telemetry.face === 2 ? -dVaDeg : dVaDeg;
    const speedHa =
      dHaDeg === 0
        ? 0
        : Math.sign(dHaDeg) *
          (Math.abs(dHaDeg) >= 20
            ? MAX_S5_JOG_HA_DEG_S
            : Math.abs(dHaDeg) >= 3
            ? 25.0
            : Math.abs(dHaDeg) >= 0.5
            ? 5.0
            : 0.25);
    const speedVa =
      effDVaDeg === 0
        ? 0
        : Math.sign(effDVaDeg) *
          (Math.abs(effDVaDeg) >= 15
            ? MAX_S5_JOG_VA_DEG_S
            : Math.abs(effDVaDeg) >= 2
            ? 18.0
            : Math.abs(effDVaDeg) >= 0.5
            ? 5.0
            : 0.25);
    const vHaUnits = Math.round(speedHa * S5_VEL_UNITS_PER_DEG_PER_SEC);
    const vVaUnits = Math.round(speedVa * S5_VEL_UNITS_PER_DEG_PER_SEC);
    const frame = buildS5JogFrame(vHaUnits, vVaUnits);

    if (this.mode === 'simulator') {
      this.cancelActiveSlew();
      const lockedFace = this.telemetry.face;
      const minVa = lockedFace === 2 ? degToRad(181) : degToRad(1);
      const maxVa = lockedFace === 2 ? degToRad(359) : degToRad(179);
      this.telemetry.haRad = normalizeRad(this.telemetry.haRad + degToRad(dHaDeg));
      this.telemetry.vaRad = Math.max(
        minVa,
        Math.min(maxVa, this.telemetry.vaRad + degToRad(effDVaDeg))
      );
      this.telemetry.face = lockedFace;
      this.log(
        'TX',
        `S5旋回 0x73 (${dHaDeg >= 0 ? '+' : ''}${dHaDeg.toFixed(2)}°, ${
          effDVaDeg >= 0 ? '+' : ''
        }${effDVaDeg.toFixed(2)}°) | ${bytesToHex(frame)}`
      );
      if (this.telemetry.trackingMode !== 'MANUAL') {
        this.checkSimulatedPrismLock();
      } else {
        const slopeFactor = Math.max(0.15, Math.abs(Math.sin(this.telemetry.vaRad)));
        const estHd = 18.0 + (Math.cos(this.telemetry.haRad) * 6 + 6);
        this.telemetry.hd = estHd;
        this.telemetry.sd = estHd / slopeFactor;
        this.telemetry.vd = this.telemetry.sd * Math.cos(this.telemetry.vaRad);
      }
      this.emitTelemetry();
      return;
    }

    if (this.mode === 'android_ftconnect') {
      if (!this.ftConnectConnected) {
        this.telemetry.lastWarning = 'FTConnect未接続のため微動旋回できません';
        this.emitTelemetry();
        return;
      }
      this.jogHoldWanted = false;
      this.activeFtJogMonitor = null;
      this.cancelActiveSlew();
      const myToken = ++this.slewLoopToken;
      this.telemetry.isSlewing = true;
      this.emitTelemetry();
      try {
        const res = await this.callFtConnectRpc(
          (reqId) => getAndroidBridge()?.ftConnectTurnBy?.(reqId, degToRad(dHaDeg), degToRad(effDVaDeg)),
          18000
        );
        if (res.ok === false) {
          throw new Error(
            typeof res.error === 'string' && res.error
              ? res.error
              : 'FTConnect 相対旋回が拒否されました'
          );
        }
        if (myToken === this.slewLoopToken) {
          this.telemetry.lastWarning = undefined;
        }
        this.log('TX', `FTConnect 相対旋回 (ΔHA=${dHaDeg.toFixed(2)}°, ΔVA=${effDVaDeg.toFixed(2)}°)`);
      } catch (err) {
        const msg = (err as Error).message;
        if (TrimbleS5Driver.isTiltErrorMessage(msg)) {
          this.telemetry.tiltOutOfRange = true;
          this.lastFtTiltErrorAt = Date.now();
          this.ftCleanMonitoringCount = 0;
          this.telemetry.lastWarning = msg;
          this.log('SYS', `FTConnect旋回エラー: ${msg}`);
        } else if (myToken === this.slewLoopToken && (Math.abs(dHaDeg) >= 0.25 || Math.abs(dVaDeg) >= 0.25)) {
          this.log('SYS', `FTConnect 相対旋回(10920)失敗 (${msg}) -> ジョイスティック短時間旋回で代替`);
          const bridge = getAndroidBridge();
          const useHa = Math.abs(dHaDeg) >= Math.abs(dVaDeg);
          const dirKey: 'up' | 'down' | 'left' | 'right' = useHa
            ? dHaDeg < 0
              ? 'left'
              : 'right'
            : dVaDeg < 0
            ? 'up'
            : 'down';
          const degSpan = useHa ? Math.abs(dHaDeg) : Math.abs(dVaDeg);
          const tierIdx: 0 | 1 | 2 = degSpan >= 18 ? 2 : degSpan >= 4 ? 1 : 0;
          const speedVal = this.ftJoystickConfig.speedLevels[tierIdx];
          const estDegPerSec = tierIdx === 2 ? 22 : tierIdx === 1 ? 8 : 2.2;
          const durMs = Math.max(90, Math.min(2800, Math.round((degSpan / estDegPerSec) * 1000)));
          bridge?.ftConnectJoystick?.(this.ftJoystickConfig[dirKey], speedVal);
          await new Promise((r) => setTimeout(r, durMs));
          bridge?.ftConnectStop?.();
          if (myToken === this.slewLoopToken) {
            this.telemetry.lastWarning = undefined;
          }
        } else {
          this.telemetry.lastWarning = msg;
          this.log('SYS', `FTConnect旋回エラー: ${msg}`);
        }
      } finally {
        if (myToken === this.slewLoopToken) {
          this.telemetry.isSlewing = false;
          this.emitTelemetry();
        }
      }
      return;
    }

    // Real S5 with live angle stream: use accurate 0x6E target GoTo for exact step angle
    if (this.streamRxCount > 0) {
      const targetHa = normalizeRad(this.telemetry.haRad + degToRad(dHaDeg));
      const targetVa = normalizeRad(this.telemetry.vaRad + degToRad(effDVaDeg));
      await this.slewToRawAngles(targetHa, targetVa);
      return;
    }

    // Fallback when 0x64 angle stream is not active: timed 0x73 velocity jog + 0x5B stop
    const myHoldSeq = ++this.jogHoldSeq;
    this.jogHoldWanted = true;
    this.cancelActiveSlew();
    const durHa = speedHa !== 0 ? (Math.abs(dHaDeg) / Math.abs(speedHa)) * 1000 : 0;
    const durVa = speedVa !== 0 ? (Math.abs(effDVaDeg) / Math.abs(speedVa)) * 1000 : 0;
    const durationMs = Math.max(50, Math.min(4000, Math.round(Math.max(durHa, durVa))));

    this.telemetry.isSlewing = true;
    await this.sendSlipFrame(frame);
    if (myHoldSeq !== this.jogHoldSeq || !this.jogHoldWanted) {
      await this.sendSlipFrame(buildS5StopFrame(), true);
      this.telemetry.isSlewing = false;
      this.emitTelemetry();
      return;
    }
    this.emitTelemetry();

    this.discreteJogStopTimer = window.setTimeout(() => {
      if (myHoldSeq === this.jogHoldSeq) {
        this.stopJog().catch(() => {});
      }
    }, durationMs);
  }

  public async turnToAngles(haRad: number, vaRad: number): Promise<boolean> {
    const targetHa = this.telemetry.face === 1 ? normalizeRad(haRad) : normalizeRad(haRad + Math.PI);
    const targetVa =
      this.telemetry.face === 1 ? normalizeRad(vaRad) : normalizeRad(Math.PI * 2 - vaRad);
    return this.slewToRawAngles(targetHa, targetVa);
  }

  private async slewToRawAngles(targetHa: number, targetVa: number): Promise<boolean> {
    this.jogHoldWanted = false;
    this.activeFtJogMonitor = null;
    this.cancelActiveSlew();
    if (this.continuousTrkActive && this.telemetry.isMeasuring) {
      this.cancelMeasure();
    }
    const myToken = ++this.slewLoopToken;
    this.slewLoopActive = true;
    this.telemetry.targetAngleHaRad = targetHa;
    this.telemetry.targetAngleVaRad = targetVa;
    this.telemetry.isSlewing = true;
    this.emitTelemetry();

    if (this.mode === 'simulator') {
      return new Promise<boolean>((resolve) => {
        let settled = false;
        const safetyTimer = window.setTimeout(() => {
          if (settled) return;
          settled = true;
          if (this.simSlewResolve === finish) {
            this.simSlewResolve = null;
          }
          if (myToken === this.slewLoopToken) {
            this.slewLoopActive = false;
            this.telemetry.isSlewing = false;
            this.telemetry.targetAngleHaRad = undefined;
            this.telemetry.targetAngleVaRad = undefined;
            this.emitTelemetry();
          }
          resolve(false);
        }, 8000);
        const finish = (ok: boolean) => {
          if (settled) return;
          settled = true;
          window.clearTimeout(safetyTimer);
          resolve(ok && myToken === this.slewLoopToken);
        };
        this.simSlewResolve = finish;
      });
    }

    if (this.mode === 'android_ftconnect') {
      if (!this.ftConnectConnected) {
        this.slewLoopActive = false;
        this.telemetry.isSlewing = false;
        this.telemetry.targetAngleHaRad = undefined;
        this.telemetry.targetAngleVaRad = undefined;
        this.telemetry.lastWarning = 'FTConnect未接続のため旋回できません';
        this.emitTelemetry();
        return false;
      }
      const bridge = getAndroidBridge();
      const hwTargetHa = normalizeRad(targetHa + this.haCircleOffsetRad);
      const radToDeg = (r: number) => (r * 180) / Math.PI;
      const calcResidualsDeg = () => ({
        dHaRad: signedAngleDiffRad(targetHa, this.telemetry.haRad),
        dVaRad: signedAngleDiffRad(targetVa, this.telemetry.vaRad),
        absHaDeg: Math.abs(radToDeg(signedAngleDiffRad(targetHa, this.telemetry.haRad))),
        absVaDeg: Math.abs(radToDeg(signedAngleDiffRad(targetVa, this.telemetry.vaRad))),
      });
      const waitForFreshMonitoring = async (prevStreamCount: number, maxWaitMs: number) => {
        const deadline = Date.now() + maxWaitMs;
        while (myToken === this.slewLoopToken && this.streamRxCount <= prevStreamCount && Date.now() < deadline) {
          await new Promise((r) => setTimeout(r, 80));
        }
      };

      let ok = false;
      let lastErrMsg = '';
      const initErr = calcResidualsDeg();
      const initSumDeg = initErr.absHaDeg + initErr.absVaDeg;

      try {
        this.log(
          'TX',
          `FTConnect 自動旋回 HA=${formatAngleShort(targetHa)} VA=${formatAngleShort(targetVa)}`
        );

        // Tier 1: MSG_ROTATE_START (10900)
        const streamBeforeTurnTo = this.streamRxCount;
        try {
          const res = await this.callFtConnectRpc(
            (reqId) => bridge?.ftConnectTurnTo?.(reqId, hwTargetHa, targetVa),
            18000
          );
          if (res.ok === false) {
            throw new Error(
              typeof res.error === 'string' && res.error
                ? res.error
                : 'FTConnect 自動旋回が拒否されました'
            );
          }
          if (myToken !== this.slewLoopToken) return false;
          await waitForFreshMonitoring(streamBeforeTurnTo, 900);
          if (myToken !== this.slewLoopToken) return false;
          const afterT1 = calcResidualsDeg();
          const movedDeg = Math.max(0, initSumDeg - (afterT1.absHaDeg + afterT1.absVaDeg));
          if (afterT1.absHaDeg <= 2.0 && afterT1.absVaDeg <= 2.0) {
            ok = true;
          } else if (movedDeg >= 1.0 || initSumDeg <= 2.0 || this.streamRxCount === streamBeforeTurnTo) {
            // Either monitoring didn't refresh in time (ack ok), or motor moved significantly toward target
            ok = afterT1.absHaDeg <= 3.0 && afterT1.absVaDeg <= 3.0;
            if (!ok) {
              lastErrMsg = `目標角未到達 (残HA=${afterT1.absHaDeg.toFixed(1)}°, VA=${afterT1.absVaDeg.toFixed(1)}°)`;
            }
          } else {
            lastErrMsg = `ROTATE_START(10900) 応答後も角度変化なし (残HA=${afterT1.absHaDeg.toFixed(1)}°)`;
          }
        } catch (err) {
          lastErrMsg = (err as Error).message;
          if (TrimbleS5Driver.isTiltErrorMessage(lastErrMsg)) {
            throw err;
          }
        }

        // Tier 2 Fallback: MSG_ROTATE_BY_START (10920) relative delta
        if (!ok && myToken === this.slewLoopToken && bridge?.ftConnectTurnBy) {
          const beforeT2 = calcResidualsDeg();
          if (beforeT2.absHaDeg <= 1.5 && beforeT2.absVaDeg <= 1.5) {
            ok = true;
          } else {
            this.log(
              'SYS',
              `FTConnect 自動旋回(10900)未完了 (${lastErrMsg || '再試行'}) -> 相対旋回(10920)へ切替`
            );
            const streamBeforeTurnBy = this.streamRxCount;
            try {
              const res2 = await this.callFtConnectRpc(
                (reqId) => bridge.ftConnectTurnBy!(reqId, beforeT2.dHaRad, beforeT2.dVaRad),
                18000
              );
              if (res2.ok === false) {
                throw new Error(
                  typeof res2.error === 'string' && res2.error
                    ? res2.error
                    : 'FTConnect 相対旋回が拒否されました'
                );
              }
              if (myToken !== this.slewLoopToken) return false;
              await waitForFreshMonitoring(streamBeforeTurnBy, 900);
              if (myToken !== this.slewLoopToken) return false;
              const afterT2 = calcResidualsDeg();
              const movedT2 = Math.max(
                0,
                beforeT2.absHaDeg + beforeT2.absVaDeg - (afterT2.absHaDeg + afterT2.absVaDeg)
              );
              if ((afterT2.absHaDeg <= 2.5 && afterT2.absVaDeg <= 2.5) || movedT2 >= 1.5) {
                ok = afterT2.absHaDeg <= 3.0 && afterT2.absVaDeg <= 3.0;
                if (!ok) {
                  lastErrMsg = `相対旋回後 残差 (HA=${afterT2.absHaDeg.toFixed(1)}°, VA=${afterT2.absVaDeg.toFixed(1)}°)`;
                }
              } else {
                lastErrMsg = '相対旋回(10920)後も角度変化なし';
              }
            } catch (err2) {
              lastErrMsg = (err2 as Error).message;
              if (TrimbleS5Driver.isTiltErrorMessage(lastErrMsg)) {
                throw err2;
              }
            }
          }
        }

        // Tier 3 Fallback: Closed-loop FTConnect Joystick (10700) + monitoring feedback
        if (!ok && myToken === this.slewLoopToken && bridge?.ftConnectJoystick && this.streamRxCount > 0) {
          this.log(
            'SYS',
            `FTConnect ジョイスティック閉ループ旋回へ切替 (${lastErrMsg || 'フォールバック'})`
          );
          const loopStart = Date.now();
          let lastProgAt = loopStart;
          const startRes = calcResidualsDeg();
          let bestErrSum = startRes.absHaDeg + startRes.absVaDeg;
          let activeDirCode: number | null = null;

          while (myToken === this.slewLoopToken) {
            const cur = calcResidualsDeg();
            if (cur.absHaDeg <= 0.35 && cur.absVaDeg <= 0.35) {
              ok = true;
              break;
            }
            const curSum = cur.absHaDeg + cur.absVaDeg;
            if (bestErrSum - curSum > 0.1) {
              bestErrSum = curSum;
              lastProgAt = Date.now();
            } else if (Date.now() - lastProgAt > 2500) {
              lastErrMsg = '旋回中に角度変化を検出できませんでした';
              break;
            }
            if (Date.now() - loopStart > 12000) {
              lastErrMsg = 'FTConnect 旋回タイムアウト';
              break;
            }

            let dirKey: 'up' | 'down' | 'left' | 'right';
            let spanDeg: number;
            if (cur.absHaDeg > 0.35 && cur.absHaDeg >= cur.absVaDeg) {
              dirKey = cur.dHaRad < 0 ? 'left' : 'right';
              spanDeg = cur.absHaDeg;
            } else {
              const physDownDeg = this.telemetry.face === 2 ? -radToDeg(cur.dVaRad) : radToDeg(cur.dVaRad);
              dirKey = physDownDeg < 0 ? 'up' : 'down';
              spanDeg = cur.absVaDeg;
            }
            const dirCode = this.ftJoystickConfig[dirKey];
            const tierIdx: 0 | 1 | 2 = spanDeg >= 20 ? 2 : spanDeg >= 4.5 ? 1 : 0;
            const spdVal = this.ftJoystickConfig.speedLevels[tierIdx];

            if (activeDirCode !== dirCode) {
              if (activeDirCode !== null) {
                bridge.ftConnectStop?.();
                await new Promise((r) => setTimeout(r, 60));
              }
              activeDirCode = dirCode;
            }
            bridge.ftConnectJoystick(dirCode, spdVal);
            await new Promise((r) => setTimeout(r, spanDeg >= 10 ? 220 : 120));
          }
          bridge.ftConnectStop?.();
          if (myToken !== this.slewLoopToken) return false;
          const finalRes = calcResidualsDeg();
          if (finalRes.absHaDeg <= 1.2 && finalRes.absVaDeg <= 1.2) {
            ok = true;
          }
        }

        if (ok) {
          if (myToken === this.slewLoopToken) {
            this.telemetry.lastWarning = undefined;
          }
          this.log('RX', `FTConnect 旋回完了 HA=${formatAngleShort(this.telemetry.haRad)}`);
        } else {
          const finalMsg = lastErrMsg || 'FTConnect 自動旋回を完了できませんでした';
          if (myToken === this.slewLoopToken) {
            this.telemetry.lastWarning = finalMsg;
          }
          this.log('SYS', `FTConnect 自動旋回エラー: ${finalMsg}`);
        }
      } catch (err) {
        const msg = (err as Error).message;
        if (TrimbleS5Driver.isTiltErrorMessage(msg)) {
          this.telemetry.tiltOutOfRange = true;
          this.lastFtTiltErrorAt = Date.now();
          this.ftCleanMonitoringCount = 0;
        }
        if (myToken === this.slewLoopToken) {
          this.telemetry.lastWarning = msg;
        }
        this.log('SYS', `FTConnect 自動旋回エラー: ${msg}`);
      } finally {
        if (myToken === this.slewLoopToken) {
          this.slewLoopActive = false;
          this.telemetry.isSlewing = false;
          this.telemetry.targetAngleHaRad = undefined;
          this.telemetry.targetAngleVaRad = undefined;
          this.emitTelemetry();
        }
      }
      return ok;
    }

    if (this.mode === 'web_ble' && !this.bleWriteChar) {
      this.slewLoopActive = false;
      this.telemetry.isSlewing = false;
      this.telemetry.targetAngleHaRad = undefined;
      this.telemetry.targetAngleVaRad = undefined;
      this.telemetry.lastWarning = 'BLE未接続のため旋回できません';
      this.emitTelemetry();
      return false;
    }

    const computeSignedDeg = (target: number, cur: number) =>
      (signedAngleDiffRad(target, cur) * 180) / Math.PI;

    // 1. Try verified direct S5 binary GoTo (0x5B Stop + 0x6E target HA/VA in 10^-4 gon)
    const hwTargetHa = normalizeRad(targetHa + this.haCircleOffsetRad);
    const gotoFrame = buildS5TurnToFrame(hwTargetHa, targetVa);
    await this.sendSlipFrame(buildS5StopFrame(), true);
    const waitGotoAck = this.waitForSlipFrame(
      (f) => f.length >= 7 && f[5] === 0x6e && f[6] === 0x80,
      900
    );
    await this.sendSlipFrame(gotoFrame);
    const gotoAck = await waitGotoAck;

    if (gotoAck && gotoAck.length >= 8 && gotoAck[7] !== 0x00) {
      const codeHex = gotoAck[7].toString(16).padStart(2, '0').toUpperCase();
      if (gotoAck[7] === 0x58) {
        const msg = '自動旋回(0x6E)が0x58(未認証)で拒否されました (0xA1認証失敗)';
        this.slewLoopActive = false;
        this.telemetry.isSlewing = false;
        this.telemetry.targetAngleHaRad = undefined;
        this.telemetry.targetAngleVaRad = undefined;
        this.telemetry.lastWarning = msg;
        this.log('SYS', msg);
        this.emitTelemetry();
        return false;
      }
      this.log(
        'SYS',
        `自動旋回(0x6E)がエラー 0x${codeHex} を返したため 0x73/0x64 閉ループ旋回へ切替`
      );
    } else if (gotoAck && myToken === this.slewLoopToken) {
      if (this.streamRxCount === 0) {
        await new Promise((r) => setTimeout(r, 900));
        if (myToken === this.slewLoopToken) {
          this.slewLoopActive = false;
          this.telemetry.isSlewing = false;
          this.telemetry.targetAngleHaRad = undefined;
          this.telemetry.targetAngleVaRad = undefined;
          this.telemetry.lastWarning = undefined;
          this.emitTelemetry();
        }
        return true;
      }

      const startedAt = Date.now();
      let lastMoveAt = startedAt;
      let prevErrSum =
        Math.abs(computeSignedDeg(targetHa, this.telemetry.haRad)) +
        Math.abs(computeSignedDeg(targetVa, this.telemetry.vaRad));
      let fallbackToClosedLoop = false;

      while (myToken === this.slewLoopToken) {
        await new Promise((r) => setTimeout(r, 180));
        if (myToken !== this.slewLoopToken) return false;
        const dHaDeg = Math.abs(computeSignedDeg(targetHa, this.telemetry.haRad));
        const dVaDeg = Math.abs(computeSignedDeg(targetVa, this.telemetry.vaRad));
        const curErrSum = dHaDeg + dVaDeg;
        const elapsed = Date.now() - startedAt;

        if (dHaDeg <= 0.15 && dVaDeg <= 0.15) {
          this.slewLoopActive = false;
          this.telemetry.isSlewing = false;
          this.telemetry.targetAngleHaRad = undefined;
          this.telemetry.targetAngleVaRad = undefined;
          this.telemetry.lastWarning = undefined;
          this.log('RX', `0x6E 自動旋回完了 HA=${formatAngleShort(this.telemetry.haRad)}`);
          this.emitTelemetry();
          return true;
        }
        if (Math.abs(prevErrSum - curErrSum) > 0.08) {
          prevErrSum = curErrSum;
          lastMoveAt = Date.now();
        } else if (Date.now() - lastMoveAt > 2200) {
          this.log('SYS', '0x6E 旋回で角度変化が止まったため 0x73/0x64 閉ループ旋回へ切替えます');
          fallbackToClosedLoop = true;
          break;
        }
        if (elapsed > 12000) {
          this.slewLoopActive = false;
          this.telemetry.isSlewing = false;
          this.telemetry.targetAngleHaRad = undefined;
          this.telemetry.targetAngleVaRad = undefined;
          this.telemetry.lastWarning = '0x6E 旋回監視タイムアウト';
          this.log('RX', '0x6E 旋回監視タイムアウト');
          this.emitTelemetry();
          return false;
        }
      }
      if (!fallbackToClosedLoop) {
        if (myToken === this.slewLoopToken) {
          this.slewLoopActive = false;
        }
        return false;
      }
    }

    // 2. Fallback: if no 0x6E ACK and no live 0x64 stream, timed single 0x73 burst + 0x5B stop
    if (this.streamRxCount === 0) {
      const dHaDeg = computeSignedDeg(targetHa, this.telemetry.haRad);
      const dVaDeg = computeSignedDeg(targetVa, this.telemetry.vaRad);
      const speedHa = Math.abs(dHaDeg) > 0.1 ? Math.sign(dHaDeg) * MAX_S5_JOG_HA_DEG_S : 0;
      const speedVa = Math.abs(dVaDeg) > 0.1 ? Math.sign(dVaDeg) * MAX_S5_JOG_VA_DEG_S : 0;
      if (speedHa === 0 && speedVa === 0) {
        this.slewLoopActive = false;
        this.telemetry.isSlewing = false;
        this.telemetry.targetAngleHaRad = undefined;
        this.telemetry.targetAngleVaRad = undefined;
        this.emitTelemetry();
        return true;
      }
      const durHa = speedHa !== 0 ? (Math.abs(dHaDeg) / Math.abs(speedHa)) * 1000 : 0;
      const durVa = speedVa !== 0 ? (Math.abs(dVaDeg) / Math.abs(speedVa)) * 1000 : 0;
      const durMs = Math.max(80, Math.min(4000, Math.round(Math.max(durHa, durVa))));
      this.log(
        'SYS',
        `S5 角度ストリーム(0x64)未受信のため推定時間で 0x73 旋回 (${durMs}ms -> 0x5B停止)`
      );
      const frame = buildS5JogFrame(
        speedHa * S5_VEL_UNITS_PER_DEG_PER_SEC,
        speedVa * S5_VEL_UNITS_PER_DEG_PER_SEC
      );
      await this.sendSlipFrame(frame);
      this.discreteJogStopTimer = window.setTimeout(() => {
        if (myToken === this.slewLoopToken) {
          this.stopJog().catch(() => {});
        }
      }, durMs);
      return true;
    }

    // 3. Fallback: closed-loop 0x73 + 0x64 + 0x5B feedback slew
    const startedAt = Date.now();
    let lastProgressAt = startedAt;
    let prevAbsSum =
      Math.abs(computeSignedDeg(targetHa, this.telemetry.haRad)) +
      Math.abs(computeSignedDeg(targetVa, this.telemetry.vaRad));

    try {
      while (myToken === this.slewLoopToken) {
        const dHaDeg = computeSignedDeg(targetHa, this.telemetry.haRad);
        const dVaDeg = computeSignedDeg(targetVa, this.telemetry.vaRad);
        const absHa = Math.abs(dHaDeg);
        const absVa = Math.abs(dVaDeg);

        if (absHa <= 0.12 && absVa <= 0.12) {
          await this.sendSlipFrame(buildS5StopFrame());
          this.slewLoopActive = false;
          this.telemetry.isSlewing = false;
          this.telemetry.targetAngleHaRad = undefined;
          this.telemetry.targetAngleVaRad = undefined;
          this.log('RX', `SLEW_DONE HA=${formatAngleShort(this.telemetry.haRad)}`);
          this.emitTelemetry();
          return true;
        }

        const elapsed = Date.now() - startedAt;
        if (elapsed > 15000) {
          await this.sendSlipFrame(buildS5StopFrame());
          this.slewLoopActive = false;
          this.telemetry.isSlewing = false;
          this.telemetry.targetAngleHaRad = undefined;
          this.telemetry.targetAngleVaRad = undefined;
          this.telemetry.lastWarning = '旋回タイムアウトのため 0x5B 停止しました';
          this.log('SYS', '旋回タイムアウトのため 0x5B 停止しました');
          this.emitTelemetry();
          return false;
        }

        const curAbsSum = absHa + absVa;
        if (Math.abs(curAbsSum - prevAbsSum) > 0.05) {
          prevAbsSum = curAbsSum;
          lastProgressAt = Date.now();
        } else if (Date.now() - lastProgressAt > 1800) {
          await this.sendSlipFrame(buildS5StopFrame());
          this.slewLoopActive = false;
          this.telemetry.isSlewing = false;
          this.telemetry.targetAngleHaRad = undefined;
          this.telemetry.targetAngleVaRad = undefined;
          this.telemetry.lastWarning = '角度変化が検出されないためサーボ停止(0x5B)しました';
          this.log('SYS', '角度変化が検出されないためサーボ停止(0x5B)しました');
          this.emitTelemetry();
          return false;
        }

        const speedHa =
          absHa <= 0.12
            ? 0
            : Math.sign(dHaDeg) * Math.min(MAX_S5_JOG_HA_DEG_S, Math.max(2.0, absHa * 3.0));
        const speedVa =
          absVa <= 0.12
            ? 0
            : Math.sign(dVaDeg) * Math.min(MAX_S5_JOG_VA_DEG_S, Math.max(2.0, absVa * 3.0));
        const frame = buildS5JogFrame(
          speedHa * S5_VEL_UNITS_PER_DEG_PER_SEC,
          speedVa * S5_VEL_UNITS_PER_DEG_PER_SEC
        );
        await this.sendSlipFrame(frame, elapsed > 200);
        await new Promise((r) => setTimeout(r, 170));
      }
    } finally {
      if (myToken === this.slewLoopToken) {
        this.slewLoopActive = false;
      }
    }
    return false;
  }

  private async runFtConnectSearchRpc(
    hRangeDeg = 15.0,
    vRangeDeg = 15.0,
    isAborted?: () => boolean
  ): Promise<{ok: boolean; error: string}> {
    this.ftConnectSettingsSyncUntil = Math.max(this.ftConnectSettingsSyncUntil, Date.now() + 30000);
    let reqIdOwned: string | null = null;
    try {
      const res = await this.callFtConnectRpc((reqId) => {
        reqIdOwned = reqId;
        this.activeFtSearchReqId = reqId;
        getAndroidBridge()?.ftConnectSearch?.(reqId, hRangeDeg, vRangeDeg);
      }, 30000);
      if (isAborted?.()) return {ok: false, error: 'サーチを中止しました'};
      const ok = Boolean(res.ok);
      const resErr = typeof res.error === 'string' ? res.error.trim() : '';
      this.telemetry.prismLocked = ok;
      if (!ok && resErr && TrimbleS5Driver.isTiltErrorMessage(resErr)) {
        this.telemetry.tiltOutOfRange = true;
        this.lastFtTiltErrorAt = Date.now();
        this.ftCleanMonitoringCount = 0;
      }
      return {ok, error: resErr};
    } catch (err) {
      if (isAborted?.()) return {ok: false, error: 'サーチを中止しました'};
      const msg = (err as Error).message;
      if (/タイムアウト|timeout/i.test(msg)) {
        getAndroidBridge()?.ftConnectStopSearch?.();
      }
      this.telemetry.prismLocked = false;
      if (TrimbleS5Driver.isTiltErrorMessage(msg)) {
        this.telemetry.tiltOutOfRange = true;
        this.lastFtTiltErrorAt = Date.now();
        this.ftCleanMonitoringCount = 0;
      }
      return {ok: false, error: msg};
    } finally {
      if (reqIdOwned && this.activeFtSearchReqId === reqIdOwned) {
        this.activeFtSearchReqId = null;
      }
    }
  }

  public async searchPrism(): Promise<boolean> {
    if (this.telemetry.edmMode === 'DR') {
      const msg = 'ノンプリ(DR)モード中はプリズムサーチできません（測距モードをプリズムへ変更してください）';
      this.telemetry.isSearching = false;
      this.telemetry.lastWarning = msg;
      this.log('SYS', msg);
      this.emitTelemetry();
      return false;
    }
    const myToken = ++this.searchToken;
    const isAborted = () => myToken <= this.searchAbortedToken || myToken !== this.searchToken;
    this.telemetry.isSearching = true;
    this.telemetry.lastWarning = undefined;
    this.emitTelemetry();

    if (this.mode === 'simulator') {
      this.log('TX', 'プリズムサーチ開始 (SIM)');
      await new Promise<void>((resolve) => {
        this.simSearchResolve = resolve;
        this.simSearchTimer = window.setTimeout(() => {
          this.simSearchTimer = null;
          this.simSearchResolve = null;
          resolve();
        }, 750);
      });
      if (isAborted()) return false;
      const {azimuthRad, hd} = calcAzimuthAndDist(
        this.station.stationX,
        this.station.stationY,
        this.station.stationZ,
        this.simPrism.x,
        this.simPrism.y,
        this.simPrism.z
      );
      const rawVd = this.simPrism.z + this.currentHt - (this.station.stationZ + this.station.hi);
      const f1Ha = normalizeRad(azimuthRad - this.station.backsightZeroOffsetRad);
      const f1Va = normalizeRad(Math.atan2(hd, rawVd));
      this.telemetry.targetAngleHaRad =
        this.telemetry.face === 1 ? f1Ha : normalizeRad(f1Ha + Math.PI);
      this.telemetry.targetAngleVaRad =
        this.telemetry.face === 1 ? f1Va : normalizeRad(Math.PI * 2 - f1Va);
      this.telemetry.isSearching = false;
      this.telemetry.isSlewing = true;
      this.telemetry.prismLocked = true;
      this.log('RX', `PRISM_LOCKED HD=${hd.toFixed(3)}m`);
      this.emitTelemetry();
      return true;
    }

    if (this.mode === 'android_ftconnect') {
      if (!this.ftConnectConnected) {
        this.telemetry.isSearching = false;
        this.telemetry.lastWarning = 'FTConnect未接続のためプリズムサーチできません';
        this.emitTelemetry();
        return false;
      }
      try {
        await this.pendingFtSettingsChain;
      } catch {
        // prior settings warning already recorded; proceed to search
      }
      if (isAborted()) {
        this.telemetry.isSearching = false;
        this.emitTelemetry();
        return false;
      }
      if (this.telemetry.trackingMode === 'MANUAL') {
        await this.setTrackingMode('AUTOLOCK');
        if (isAborted()) {
          this.telemetry.isSearching = false;
          this.emitTelemetry();
          return false;
        }
      }
      this.log('TX', 'FTConnect プリズムサーチ開始 (±15°)');
      const {ok, error: resErr} = await this.runFtConnectSearchRpc(15.0, 15.0, isAborted);
      if (isAborted()) return false;
      if (!ok) {
        this.telemetry.lastWarning = resErr || 'プリズムサーチで対象を捕捉できませんでした';
      }
      this.log(
        ok ? 'RX' : resErr ? 'SYS' : 'RX',
        ok
          ? 'FTConnect プリズムサーチ完了 (LOCKED)'
          : resErr
          ? `FTConnect サーチ失敗: ${resErr}`
          : 'FTConnect サーチ対象未検出'
      );
      this.telemetry.isSearching = false;
      this.emitTelemetry();
      return ok;
    }

    // Real S5: ensure Autolock target mode (0x99), send 0x98 prep, then 0x6B scan start
    if (this.telemetry.trackingMode === 'MANUAL') {
      this.telemetry.trackingMode = 'AUTOLOCK';
    }
    this.telemetry.prismLocked = false;
    this.emitTelemetry();

    await this.sendSlipFrame(buildS5TrackingModeFrame(0x02, 0x02));
    if (isAborted()) return false;
    const wait98 = this.waitForSlipFrame(
      (f) => f.length >= 7 && f[5] === 0x98 && f[6] === 0x80,
      600
    );
    await this.sendSlipFrame(buildS5SearchInitFrame());
    const ack98 = await wait98;
    if (isAborted()) return false;
    if (ack98 && ack98.length >= 8 && ack98[7] !== 0x00) {
      const codeHex = ack98[7].toString(16).padStart(2, '0').toUpperCase();
      this.telemetry.lastWarning =
        ack98[7] === 0x58
          ? 'サーチ準備(0x98)が0x58(未認証)で拒否されました'
          : `サーチ準備(0x98)エラー: 0x${codeHex}`;
      this.telemetry.isSearching = false;
      this.emitTelemetry();
      return false;
    }

    const wait6B = this.waitForSlipFrame(
      (f) => f.length >= 7 && f[5] === 0x6b && f[6] === 0x80,
      800
    );
    await this.sendSlipFrame(buildS5SearchStartFrame());
    const ack6B = await wait6B;
    if (isAborted()) return false;
    if (!ack6B) {
      this.telemetry.lastWarning = 'プリズムサーチ(0x6B)の応答がありません';
      this.telemetry.isSearching = false;
      this.emitTelemetry();
      return false;
    }
    if (ack6B.length >= 8 && ack6B[7] !== 0x00) {
      const codeHex = ack6B[7].toString(16).padStart(2, '0').toUpperCase();
      this.telemetry.lastWarning =
        ack6B[7] === 0x58
          ? 'プリズムサーチ(0x6B)が0x58(未認証)で拒否されました'
          : `プリズムサーチ(0x6B)エラー: 0x${codeHex}`;
      this.telemetry.isSearching = false;
      this.emitTelemetry();
      return false;
    }

    if (this.streamRxCount > 0) {
      // Wait briefly for search/motor motion to begin before waiting for stop/lock in 0x64 stream
      const started = await this.waitForSlipFrame(
        (_f, info) => info?.kind === 'STREAM_64' && (info.isMoving || info.trackingA === 0x02),
        900
      );
      if (isAborted()) return false;
      if (started) {
        await this.waitForSlipFrame(
          (_f, info) => info?.kind === 'STREAM_64' && !info.isMoving,
          9000
        );
        if (isAborted()) return false;
      }
    }

    const locked = this.streamRxCount > 0 ? Boolean(this.telemetry.prismLocked) : true;
    this.telemetry.isSearching = false;
    if (!locked && !this.telemetry.lastWarning) {
      this.telemetry.lastWarning = 'プリズムを検出できませんでした';
    }
    this.emitTelemetry();
    return locked;
  }

  public cancelSearch(): void {
    this.searchAbortedToken = this.searchToken;
    if (this.simSearchTimer !== null) {
      window.clearTimeout(this.simSearchTimer);
      this.simSearchTimer = null;
    }
    if (this.simSearchResolve) {
      const resolve = this.simSearchResolve;
      this.simSearchResolve = null;
      resolve();
    }
    if (this.mode === 'android_ftconnect') {
      if (this.activeFtSearchReqId) {
        const reqId = this.activeFtSearchReqId;
        this.activeFtSearchReqId = null;
        const waiter = this.ftConnectWaiters.get(reqId);
        if (waiter) {
          this.ftConnectWaiters.delete(reqId);
          window.clearTimeout(waiter.timer);
          waiter.reject(new Error('サーチを中止しました'));
        }
      }
      const bridge = getAndroidBridge();
      if (bridge?.ftConnectStopSearch) {
        bridge.ftConnectStopSearch();
      } else {
        bridge?.ftConnectStop?.();
      }
    } else if (this.mode === 'android_bt' || this.mode === 'web_ble') {
      this.sendSlipFrame(buildS5StopFrame(), true).catch(() => {});
    }
    if (this.telemetry.isSearching) {
      this.telemetry.isSearching = false;
      this.telemetry.isSlewing = false;
      this.telemetry.lastWarning = undefined;
      this.log('SYS', 'プリズムサーチを中止しました');
      this.emitTelemetry();
    }
  }

  public cancelMeasure(): void {
    this.measureAbortedToken = this.measureToken;
    if (this.simMeasureTimer !== null) {
      window.clearTimeout(this.simMeasureTimer);
      this.simMeasureTimer = null;
    }
    if (this.simMeasureResolve) {
      const resolve = this.simMeasureResolve;
      this.simMeasureResolve = null;
      resolve();
    }
    if (this.mode === 'android_ftconnect') {
      if (this.activeFtObserveReqId) {
        const reqId = this.activeFtObserveReqId;
        this.activeFtObserveReqId = null;
        const waiter = this.ftConnectWaiters.get(reqId);
        if (waiter) {
          this.ftConnectWaiters.delete(reqId);
          window.clearTimeout(waiter.timer);
          waiter.reject(new Error('観測を中止しました'));
        }
      }
      if (this.activeFtSearchReqId && this.telemetry.isMeasuring) {
        const reqId = this.activeFtSearchReqId;
        this.activeFtSearchReqId = null;
        const waiter = this.ftConnectWaiters.get(reqId);
        if (waiter) {
          this.ftConnectWaiters.delete(reqId);
          window.clearTimeout(waiter.timer);
          waiter.reject(new Error('観測を中止しました'));
        }
        const bridge = getAndroidBridge();
        if (bridge?.ftConnectStopSearch) {
          bridge.ftConnectStopSearch();
        } else {
          bridge?.ftConnectStop?.();
        }
      }
      this.telemetry.isSearching = false;
      getAndroidBridge()?.ftConnectStopObserve?.();
    } else if (this.mode === 'android_bt' || this.mode === 'web_ble') {
      this.activeSlipMeasureResolvers.forEach((res) => res(null));
      this.activeSlipMeasureResolvers.clear();
      this.sendSlipFrame(buildS5StopFrame(), true).catch(() => {});
    }
    if (this.telemetry.isMeasuring) {
      this.telemetry.isMeasuring = false;
      this.telemetry.lastMeasureError = '観測を中止しました';
      this.telemetry.lastWarning = undefined;
      this.log('SYS', '観測を中止しました');
      this.emitTelemetry();
    }
  }

  public measureSingle(): Promise<S5Telemetry> {
    if (this.measureChain) return this.measureChain;
    const p = this.measureSingleImpl().finally(() => {
      if (this.measureChain === p) {
        this.measureChain = null;
      }
    });
    this.measureChain = p;
    return p;
  }

  private async measureSingleImpl(): Promise<S5Telemetry> {
    const myToken = ++this.measureToken;
    this.telemetry.lastMeasureError = undefined;
    this.telemetry.isMeasuring = true;
    this.emitTelemetry();

    if (this.mode === 'simulator') {
      this.log('TX', `単発測距 EDM 0x69 (${this.telemetry.edmMode} · SIM)`);
      const delay =
        this.telemetry.edmMode === 'TRK' ? 180 : this.telemetry.edmMode === 'FSTD' ? 420 : 850;
      await new Promise<void>((r) => {
        this.simMeasureResolve = () => {
          this.simMeasureResolve = null;
          this.simMeasureTimer = null;
          r();
        };
        this.simMeasureTimer = window.setTimeout(() => {
          this.simMeasureResolve?.();
        }, delay);
      });
      if (myToken === this.measureAbortedToken) {
        this.telemetry.isMeasuring = false;
        this.telemetry.lastMeasureError = '観測を中止しました';
        this.emitTelemetry();
        return this.getTelemetry();
      }

      if (
        this.telemetry.edmMode !== 'DR' &&
        this.telemetry.prismLocked &&
        !this.telemetry.isSlewing &&
        !this.slewLoopActive
      ) {
        this.syncSimFromPrism();
        const noiseMm = (Math.random() - 0.5) * 0.002;
        const noiseRad = degToRad((Math.random() - 0.5) / 3600);
        this.telemetry.sd = Math.max(0.5, this.telemetry.sd + noiseMm);
        this.telemetry.haRad = normalizeRad(this.telemetry.haRad + noiseRad);
        this.telemetry.hd = Math.abs(this.telemetry.sd * Math.sin(this.telemetry.vaRad));
        this.telemetry.vd = this.telemetry.sd * Math.cos(this.telemetry.vaRad);
      } else {
        const slopeSin = Math.max(0.15, Math.abs(Math.sin(this.telemetry.vaRad)));
        const baseHd = this.telemetry.hd > 1 ? this.telemetry.hd : 22.4;
        this.telemetry.hd = baseHd + (Math.random() - 0.5) * 0.003;
        this.telemetry.sd = this.telemetry.hd / slopeSin;
        this.telemetry.vd = this.telemetry.sd * Math.cos(this.telemetry.vaRad);
      }

      this.log(
        'RX',
        `MEAS HA=${formatAngleShort(this.telemetry.haRad)} VA=${formatAngleShort(
          this.telemetry.vaRad
        )} SD=${this.telemetry.sd.toFixed(4)}m`
      );
      this.telemetry.lastMeasureError = undefined;
      this.telemetry.isMeasuring = false;
      this.emitTelemetry();
      return this.getTelemetry();
    }

    if (this.mode === 'android_ftconnect') {
      if (!this.ftConnectConnected) {
        const msg = 'FTConnect未接続のため測距できません（Bluetooth接続を確認してください）';
        this.telemetry.lastWarning = msg;
        this.telemetry.lastMeasureError = msg;
        this.telemetry.isMeasuring = false;
        this.emitTelemetry();
        return this.getTelemetry();
      }
      if (this.telemetry.isSlewing || this.jogHoldWanted) {
        await this.stopJog();
        await new Promise((r) => setTimeout(r, 250));
        if (myToken === this.measureAbortedToken) {
          this.telemetry.lastMeasureError = '観測を中止しました';
          this.telemetry.isMeasuring = false;
          this.emitTelemetry();
          return this.getTelemetry();
        }
      }
      // Wait for any pending target/EDM/lock switch (e.g. sheet or non-prism DR) to finish before firing EDM
      try {
        await this.pendingFtSettingsChain;
      } catch {
        // errors already logged on telemetry
      }
      if (myToken === this.measureAbortedToken) {
        this.telemetry.lastMeasureError = '観測を中止しました';
        this.telemetry.isMeasuring = false;
        this.emitTelemetry();
        return this.getTelemetry();
      }
      // Guarantee non-prism DR or prism/sheet hardware state is synced before search/observe
      if (this.telemetry.edmMode === 'DR' && this.ftConnectActiveTargetType !== 1) {
        const synced = await this.setEdmMode('DR', true);
        if (!synced || myToken === this.measureAbortedToken) {
          if (myToken === this.measureAbortedToken) {
            this.telemetry.lastMeasureError = '観測を中止しました';
          } else if (!this.telemetry.lastMeasureError) {
            this.telemetry.lastMeasureError =
              this.telemetry.lastWarning || 'ノンプリ(DR)モードへの切替に失敗しました';
          }
          this.telemetry.isMeasuring = false;
          this.emitTelemetry();
          return this.getTelemetry();
        }
      } else if (this.telemetry.edmMode !== 'DR' && this.ftConnectActiveTargetType === 1) {
        const synced = await this.setEdmMode(this.telemetry.edmMode, true);
        if (!synced || myToken === this.measureAbortedToken) {
          if (myToken === this.measureAbortedToken) {
            this.telemetry.lastMeasureError = '観測を中止しました';
          } else if (!this.telemetry.lastMeasureError) {
            this.telemetry.lastMeasureError =
              this.telemetry.lastWarning || 'プリズムモードへの切替に失敗しました';
          }
          this.telemetry.isMeasuring = false;
          this.emitTelemetry();
          return this.getTelemetry();
        }
      }

      const observeRpcTimeoutMs = this.telemetry.edmMode === 'DR' ? 36000 : 30000;
      const shouldAutolockPrism =
        this.telemetry.edmMode !== 'DR' &&
        this.telemetry.trackingMode !== 'MANUAL' &&
        this.telemetry.targetKind !== 'sheet';
      let ranSearchThisMeasure = false;

      const runFtObserveOnce = async (): Promise<{
        ok: boolean;
        errMsg: string;
        aborted: boolean;
        isTilt: boolean;
      }> => {
        this.ftConnectSettingsSyncUntil = Math.max(
          this.ftConnectSettingsSyncUntil,
          Date.now() + observeRpcTimeoutMs
        );
        this.log(
          'TX',
          `FTConnect 測距観測 (OBSERVE_VHSD 10500 · ${this.telemetry.edmMode}/${this.telemetry.targetKind ?? 'prism'})`
        );
        try {
          const res = await this.callFtConnectRpc(
            (reqId) => {
              this.activeFtObserveReqId = reqId;
              getAndroidBridge()?.ftConnectObserve?.(reqId, true);
            },
            observeRpcTimeoutMs
          );
          if (myToken === this.measureAbortedToken) {
            return {ok: false, errMsg: '観測を中止しました', aborted: true, isTilt: false};
          }
          const hasSd =
            typeof res.sd === 'number' && Number.isFinite(res.sd) && (res.sd as number) > 0.001;
          if (typeof res.haRad === 'number') {
            this.telemetry.haRad = normalizeRad(res.haRad - this.haCircleOffsetRad);
          }
          if (typeof res.vaRad === 'number') {
            this.telemetry.vaRad = normalizeRad(res.vaRad);
            this.telemetry.face = this.telemetry.vaRad >= Math.PI ? 2 : 1;
          }
          if (hasSd) this.telemetry.sd = res.sd as number;
          this.telemetry.hd = Math.abs(this.telemetry.sd * Math.sin(this.telemetry.vaRad));
          this.telemetry.vd = this.telemetry.sd * Math.cos(this.telemetry.vaRad);
          if (typeof res.prismLocked === 'boolean') {
            this.telemetry.prismLocked =
              this.telemetry.edmMode === 'DR' || this.telemetry.trackingMode === 'MANUAL'
                ? false
                : res.prismLocked;
          }
          if (typeof res.batteryPct === 'number') this.telemetry.batteryPct = res.batteryPct;

          const resErr = typeof res.error === 'string' ? res.error.trim() : '';
          const explicitFail = res.ok === false;
          const isTilt =
            res.tiltOutOfRange === true || (resErr ? TrimbleS5Driver.isTiltErrorMessage(resErr) : false);
          if (resErr || explicitFail) {
            return {
              ok: false,
              errMsg: resErr || 'FTConnect 測距が拒否されました',
              aborted: false,
              isTilt,
            };
          }
          if (!hasSd) {
            return {
              ok: false,
              errMsg: 'FTConnect 有効な測距値(SD)を取得できませんでした',
              aborted: false,
              isTilt: false,
            };
          }
          return {ok: true, errMsg: '', aborted: false, isTilt: false};
        } catch (err) {
          const msg = (err as Error).message;
          const aborted = myToken === this.measureAbortedToken || /中止/.test(msg);
          if (!aborted && /タイムアウト|timeout/i.test(msg)) {
            getAndroidBridge()?.ftConnectStopObserve?.();
          }
          return {
            ok: false,
            errMsg: aborted ? '観測を中止しました' : msg,
            aborted,
            isTilt: !aborted && TrimbleS5Driver.isTiltErrorMessage(msg),
          };
        } finally {
          this.activeFtObserveReqId = null;
        }
      };

      try {
        // Match PocketField behavior: in Autolock prism mode, ensure prism is locked before firing EDM
        if (shouldAutolockPrism && !this.telemetry.prismLocked) {
          ranSearchThisMeasure = true;
          this.telemetry.isSearching = true;
          this.emitTelemetry();
          this.log('TX', 'FTConnect 自動追尾未ロックのため測距前にプリズムサーチ実行 (±15°)');
          const searchOutcome = await this.runFtConnectSearchRpc(
            15.0,
            15.0,
            () => myToken === this.measureAbortedToken
          );
          this.telemetry.isSearching = false;
          if (myToken === this.measureAbortedToken) {
            this.telemetry.lastMeasureError = '観測を中止しました';
            this.telemetry.lastWarning = undefined;
            return this.getTelemetry();
          }
          if (!searchOutcome.ok) {
            if (searchOutcome.error && TrimbleS5Driver.isTiltErrorMessage(searchOutcome.error)) {
              this.telemetry.lastWarning = searchOutcome.error;
              this.telemetry.lastMeasureError = searchOutcome.error;
              this.telemetry.tiltOutOfRange = true;
              this.lastFtTiltErrorAt = Date.now();
              this.ftCleanMonitoringCount = 0;
              this.log('SYS', `FTConnect チルトエラーにより測距中断: ${searchOutcome.error}`);
              return this.getTelemetry();
            }
            this.log(
              'SYS',
              `FTConnect サーチ結果未確定 (${searchOutcome.error || 'unconfirmed'}) -> OBSERVE_VHSD(10500)を直接実行して測距試行`
            );
          } else {
            this.log('RX', 'FTConnect プリズム捕捉完了 (LOCKED) -> 測距実行');
          }
        }

        let shot = await runFtObserveOnce();

        // If prism was thought locked (or lock was lost right as EDM fired), re-search once and retry observe
        if (!shot.ok && !shot.aborted && !shot.isTilt && shouldAutolockPrism && !ranSearchThisMeasure) {
          ranSearchThisMeasure = true;
          this.log(
            'SYS',
            `FTConnect 自動追尾測距未完了 (${shot.errMsg}) -> プリズム再サーチ後に測距リトライ`
          );
          this.telemetry.isSearching = true;
          this.emitTelemetry();
          const retrySearch = await this.runFtConnectSearchRpc(
            15.0,
            15.0,
            () => myToken === this.measureAbortedToken
          );
          this.telemetry.isSearching = false;
          if (myToken === this.measureAbortedToken) {
            this.telemetry.lastMeasureError = '観測を中止しました';
            this.telemetry.lastWarning = undefined;
            return this.getTelemetry();
          }
          if (retrySearch.ok) {
            shot = await runFtObserveOnce();
          } else if (retrySearch.error) {
            shot = {
              ok: false,
              errMsg: retrySearch.error,
              aborted: false,
              isTilt: TrimbleS5Driver.isTiltErrorMessage(retrySearch.error),
            };
          } else {
            shot = {
              ok: false,
              errMsg: 'プリズムを再捕捉できませんでした（視準・プリズム位置を確認してください）',
              aborted: false,
              isTilt: false,
            };
          }
        }

        if (shot.aborted || myToken === this.measureAbortedToken) {
          this.telemetry.lastMeasureError = '観測を中止しました';
          this.telemetry.lastWarning = undefined;
        } else if (shot.ok) {
          this.telemetry.tiltOutOfRange = false;
          this.lastFtTiltErrorAt = 0;
          this.ftCleanMonitoringCount = 0;
          this.telemetry.lastWarning = undefined;
          this.telemetry.lastMeasureError = undefined;
          this.log(
            'RX',
            `FTConnect 測距完了 HA=${formatAngleShort(this.telemetry.haRad)} VA=${formatAngleShort(
              this.telemetry.vaRad
            )} SD=${this.telemetry.sd.toFixed(5)}m`
          );
        } else {
          this.telemetry.lastWarning = shot.errMsg;
          this.telemetry.lastMeasureError = shot.errMsg;
          if (shot.isTilt) {
            this.telemetry.tiltOutOfRange = true;
            this.lastFtTiltErrorAt = Date.now();
            this.ftCleanMonitoringCount = 0;
          }
          this.log('SYS', `FTConnect 測距エラー: ${shot.errMsg}`);
        }
      } finally {
        this.activeFtObserveReqId = null;
        this.telemetry.isSearching = false;
        this.ftConnectSettingsSyncUntil = Math.max(
          this.ftConnectSettingsSyncUntil,
          Date.now() + 4000
        );
        this.telemetry.isMeasuring = false;
        this.emitTelemetry();
      }
      return this.getTelemetry();
    }

    // Real Trimble S5: SLIP binary EDM measurement (0x78 setup -> 0x69 measure -> 0x64 SD at offset 54)
    const prevShotId = this.telemetry.measShotId ?? 0;
    const prevSd = this.telemetry.sd;

    const trackSlipWaiter = (
      predicate: (frame: Uint8Array, info: ReturnType<typeof decodeTrimbleS5Packet>) => boolean,
      timeoutMs: number
    ) => {
      let resolverRef: ((f: Uint8Array | null) => void) | null = null;
      const rawPromise = this.waitForSlipFrame(predicate, timeoutMs);
      const racePromise = new Promise<Uint8Array | null>((resolve) => {
        resolverRef = (f) => {
          this.activeSlipMeasureResolvers.delete(resolverRef!);
          resolve(f);
        };
        this.activeSlipMeasureResolvers.add(resolverRef);
        rawPromise.then((f) => {
          if (resolverRef) {
            this.activeSlipMeasureResolvers.delete(resolverRef);
            resolve(f);
          }
        });
      });
      return racePromise;
    };

    try {
      if (!this.edmConfigSynced && !this.continuousTrkActive) {
        const wait78 = trackSlipWaiter(
          (f) => f.length >= 7 && f[5] === 0x78 && f[6] === 0x80,
          550
        );
        await this.sendSlipFrame(buildS5EdmConfigFrame());
        const ack78 = await wait78;
        if (myToken === this.measureAbortedToken) {
          this.telemetry.lastMeasureError = '観測を中止しました';
          return this.getTelemetry();
        }
        if (ack78 && ack78.length >= 8 && ack78[7] === 0x58) {
          const msg = '測距設定(0x78)が0x58(未認証)で拒否されました';
          this.telemetry.lastWarning = msg;
          this.telemetry.lastMeasureError = msg;
          this.log('SYS', '測距不可 (0x78 status=0x58): 接続時の0xA1認証が未通過のため測距できません');
          return this.getTelemetry();
        }
        this.edmConfigSynced = true;
      }

      if (this.telemetry.isSlewing || this.jogHoldWanted) {
        await this.stopJog();
        await new Promise((r) => setTimeout(r, 220));
        if (myToken === this.measureAbortedToken) {
          this.telemetry.lastMeasureError = '観測を中止しました';
          return this.getTelemetry();
        }
      }

      const shotTimeoutMs =
        this.telemetry.edmMode === 'TRK' || this.telemetry.edmMode === 'FSTD'
          ? 5000
          : this.telemetry.edmMode === 'DR' || this.telemetry.targetKind === 'sheet'
          ? 15000
          : 9500;
      const shotSentAt = Date.now();
      let gotOkAck69 = false;
      const wait69Ack = trackSlipWaiter(
        (f) => f.length >= 7 && f[5] === 0x69 && f[6] === 0x80,
        1000
      );
      wait69Ack.then((f) => {
        if (f && f.length >= 8 && f[7] === 0x00) {
          gotOkAck69 = true;
        }
      });
      const wait64Shot = trackSlipWaiter(
        (_f, info) =>
          info?.kind === 'STREAM_64' &&
          info.sdM !== undefined &&
          info.sdM > 0.001 &&
          (info.measCompleted === true ||
            (info.measShotId !== undefined && info.measShotId !== 0 && info.measShotId !== prevShotId) ||
            Math.abs(info.sdM - prevSd) > 0.00001 ||
            (gotOkAck69 && !info.isMoving && Date.now() - shotSentAt >= 2200)),
        shotTimeoutMs
      );

      await this.sendSlipFrame(buildS5MeasureFrame(0x02));
      const ack69 = await wait69Ack;
      if (myToken === this.measureAbortedToken) {
        this.telemetry.lastMeasureError = '観測を中止しました';
        return this.getTelemetry();
      }
      if (ack69 && ack69.length >= 8 && ack69[7] !== 0x00) {
        const codeHex = ack69[7].toString(16).padStart(2, '0').toUpperCase();
        const msg =
          ack69[7] === 0x58
            ? '測距(0x69)が0x58(未認証)で拒否されました (0xA1認証失敗)'
            : `測距コマンド(0x69)がエラー 0x${codeHex} で拒否されました`;
        this.telemetry.lastWarning = msg;
        this.telemetry.lastMeasureError = msg;
        this.log(
          'SYS',
          ack69[7] === 0x58
            ? '測距拒否 (0x69 status=0x58): 0xA1認証未完了のためEDM測距を実行できません'
            : `測距コマンド(0x69)エラー応答: status=0x${codeHex}`
        );
        return this.getTelemetry();
      }
      if (!ack69) {
        this.log('SYS', '警告: S5 測距コマンド(0x69)のACKが返りませんでした');
        if (this.streamRxCount === 0) {
          const msg = '測距応答なし (0x69無応答 / 0x64ストリーム未接続)';
          this.telemetry.lastWarning = msg;
          this.telemetry.lastMeasureError = msg;
          return this.getTelemetry();
        }
      }
      const shotFrame = await wait64Shot;
      if (myToken === this.measureAbortedToken) {
        this.telemetry.lastMeasureError = '観測を中止しました';
        return this.getTelemetry();
      }
      if (shotFrame && this.telemetry.sd > 0.001) {
        this.telemetry.lastMeasureError = undefined;
        this.log(
          'RX',
          `S5 測距完了 HA=${formatAngleShort(this.telemetry.haRad)} VA=${formatAngleShort(
            this.telemetry.vaRad
          )} SD=${this.telemetry.sd.toFixed(5)}m`
        );
      } else {
        const msg = '測距タイムアウト: 0x64ストリームから新しい斜距離SDを取得できませんでした';
        this.telemetry.lastWarning = msg;
        this.telemetry.lastMeasureError = msg;
        this.log('SYS', msg);
      }
      return this.getTelemetry();
    } finally {
      this.activeSlipMeasureResolvers.clear();
      this.telemetry.isMeasuring = false;
      this.emitTelemetry();
    }
  }
}
