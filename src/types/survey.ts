export type PointType = 'control' | 'station' | 'backsight' | 'measured' | 'stakeout';

export type EdmMode = 'STD' | 'TRK' | 'FSTD' | 'DR';

export type TrackingMode = 'MANUAL' | 'AUTOLOCK' | 'FINELOCK';

export type ConnectionMode =
  | 'simulator'
  | 'web_ble'
  | 'android_bt'
  | 'android_ftconnect';

export type ConnectionState = 'disconnected' | 'connecting' | 'connected' | 'error';

export type AppTab =
  | 'home'
  | 'jobs'
  | 'observe'
  | 'fieldbook'
  | 'cross_section'
  | 'stakeout'
  | 'cogo'
  | 'browse'
  | 'traverse'
  | 'exchange'
  | 'settings'
  | 'map'
  | 'plane_table'
  | 'camera'
  | 'tie'
  | 'setup'
  | 'inspect';

export type SokurimoStyle = 'blue' | 'red' | 'light';

export type HomeIconStyle = 'vivid' | 'pop' | 'scene';

export type BackgroundMapType =
  | 'grid'
  | 'gsi_pale'
  | 'gsi_std'
  | 'gsi_photo'
  | 'gsi_blank'
  | 'osm';

export type SoundEffectMode = 'none' | 'beep';
export type VoiceSoundMode = 'none' | 'beep' | 'voice';
export type VoiceGender = 'female' | 'male';

export interface SoundSettings {
  uiTap: SoundEffectMode;
  measureSuccess: SoundEffectMode;
  errorAlert: SoundEffectMode;
  originComplete: SoundEffectMode;
  measuringTone?: SoundEffectMode;
  voiceGender: VoiceGender;
  stakeDistanceGuide: VoiceSoundMode;
  observeRecordGuide: VoiceSoundMode;
  originTieGuide: VoiceSoundMode;
  connectionGuide?: VoiceSoundMode;
  beepVolume?: number;
  voiceVolume?: number;
  voiceRate?: number;
  voicePitch?: number;
  voiceName?: string;
  vibrationEnabled?: boolean;
}

export type RemoteShutterAction =
  | 'none'
  | 'measure_store'
  | 'measure_only'
  | 'search_prism'
  | 'toggle_tracking'
  | 'change_face'
  | 'next_target'
  | 'prev_target'
  | 'toggle_tracklight'
  | 'toggle_laser'
  | 'toggle_level';

export interface RemoteButtonBinding {
  id: string;
  name: string;
  key: string;
  altKeys?: string[];
  action: RemoteShutterAction;
}

export interface BluetoothShutterConfig {
  enabled: boolean;
  triggerKey: string;
  triggerLabel: string;
  debounceMs: number;
  bindings?: RemoteButtonBinding[];
}

export interface ImportSettings {
  coordOrder: 'XY' | 'YX';
  skipHeader: boolean;
  scaleFactor: number;
  defaultPointType: PointType;
  replaceExisting: boolean;
}

export interface ServoSlewSpeeds {
  fineHaDegS: number;
  fineVaDegS: number;
  standardHaDegS: number;
  standardVaDegS: number;
  highHaDegS: number;
  highVaDegS: number;
}

export const DEFAULT_SERVO_SLEW_SPEEDS: ServoSlewSpeeds = {
  fineHaDegS: 1.5,
  fineVaDegS: 1.2,
  standardHaDegS: 15,
  standardVaDegS: 10,
  highHaDegS: 40,
  highVaDegS: 25,
};

function clampSpeed(val: unknown, fallback: number, min: number, max: number): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.round(Math.min(max, Math.max(min, n)) * 10) / 10;
}

export function normalizeServoSlewSpeeds(raw?: Partial<ServoSlewSpeeds>): ServoSlewSpeeds {
  return {
    fineHaDegS: clampSpeed(raw?.fineHaDegS, DEFAULT_SERVO_SLEW_SPEEDS.fineHaDegS, 0.1, 15),
    fineVaDegS: clampSpeed(raw?.fineVaDegS, DEFAULT_SERVO_SLEW_SPEEDS.fineVaDegS, 0.1, 12),
    standardHaDegS: clampSpeed(raw?.standardHaDegS, DEFAULT_SERVO_SLEW_SPEEDS.standardHaDegS, 0.5, 40),
    standardVaDegS: clampSpeed(raw?.standardVaDegS, DEFAULT_SERVO_SLEW_SPEEDS.standardVaDegS, 0.5, 25),
    highHaDegS: clampSpeed(raw?.highHaDegS, DEFAULT_SERVO_SLEW_SPEEDS.highHaDegS, 1, 40),
    highVaDegS: clampSpeed(raw?.highVaDegS, DEFAULT_SERVO_SLEW_SPEEDS.highVaDegS, 1, 25),
  };
}

export interface AppSettings {
  checksumEnabled: boolean;
  defaultTwoFace: boolean;
  stakeToleranceMm: number;
  inspectToleranceMm: number;
  backsightToleranceMm: number;
  twoFaceToleranceSec: number;
  tiltToleranceSec: number;
  tempC?: number;
  pressureHpa?: number;
  curvatureRefraction?: boolean;
  coordDecimals: 3 | 4;
  beepOnMeasure: boolean;
  voiceGuidance: boolean;
  sokurimoStyle?: SokurimoStyle;
  iconStyle?: HomeIconStyle;
  backgroundMap: BackgroundMapType;
  showConfirmOnRecord?: boolean;
  obsResultAutoClose1s?: boolean;
  continuousIntervalMs?: number;
  targetPresets?: PrismPreset[];
  htPresets?: number[];
  pointPrefixPresets?: string[];
  featureCodes?: string[];
  codePrefixLinks?: Record<string, string>;
  linkCodePrefixEnabled?: boolean;
  perPrefixNumbering?: boolean;
  avoidDuplicatePointName?: boolean;
  stakeAutoAdvance?: 'next' | 'nearest' | 'off';
  stakeOnlyUnstaked?: boolean;
  radialPointKinds?: string[];
  defaultObsPointName?: string;
  defaultFieldbookPointName?: string;
  defaultCrossSectionName?: string;
  servoSpeeds?: ServoSlewSpeeds;
  sound: SoundSettings;
  shutter: BluetoothShutterConfig;
  importSettings: ImportSettings;
}

export type LineStyleType = 'boundary' | 'road' | 'center' | 'structure';

export type PrismTargetKind = 'prism' | 'nonprism' | 'sheet';

export interface PrismPreset {
  id: string;
  name: string;
  kind: PrismTargetKind;
  constantMm: number;
  defaultHt: number;
  isNonPrism?: boolean;
}

export interface SurveyPoint {
  id: string;
  name: string;
  x: number; // North (X in Japanese surveying)
  y: number; // East (Y in Japanese surveying)
  z: number; // Elevation (H)
  code: string;
  type: PointType;
  createdAt: string;
  note?: string;
  staked?: boolean;
  stakedDeltaMm?: number;
  photoDataUrl?: string;
  stationSessionId?: string;
  stationName?: string;
}

export interface SurveyLine {
  id: string;
  name: string;
  style: LineStyleType;
  color?: string;
  pointIds: string[];
  coords?: Array<{x: number; y: number}>;
}

export const LINE_COLOR_PRESETS = [
  {hex: '#DC2626', label: '赤', swatchClass: 'bg-red-600'},
  {hex: '#2563EB', label: '青', swatchClass: 'bg-blue-600'},
  {hex: '#16A34A', label: '緑', swatchClass: 'bg-green-600'},
  {hex: '#D97706', label: '橙', swatchClass: 'bg-amber-600'},
  {hex: '#7C3AED', label: '紫', swatchClass: 'bg-violet-600'},
  {hex: '#0891B2', label: '水色', swatchClass: 'bg-cyan-600'},
  {hex: '#EC4899', label: '桃', swatchClass: 'bg-pink-500'},
  {hex: '#334155', label: '濃灰', swatchClass: 'bg-slate-700'},
] as const;

export interface JobPhoto {
  id: string;
  name: string;
  dataUrl: string;
  pointId?: string;
  pointName?: string;
  note?: string;
  sizeKb: number;
  quality: 'standard' | 'light';
  createdAt: string;
}

export interface MapOverlayConfig {
  imageDataUrl: string;
  fileName: string;
  opacity: number;
  // Center world coordinates & meters per pixel & rotation radians
  centerX: number;
  centerY: number;
  metersPerPixel: number;
  rotationRad: number;
  visible: boolean;
}

export type TraverseMethod =
  | 'closed'
  | 'open'
  | 'connecting'
  | 'two_point'
  | 'three_point'
  | 'radial';

export interface TraverseLegInput {
  id: string;
  toName: string;
  haDeg: number;
  haMin: number;
  haSec: number;
  hd: number;
  vd: number;
}

export interface TraverseCalculatedPoint {
  name: string;
  azimuthRad: number;
  rawX: number;
  rawY: number;
  rawZ: number;
  adjX: number;
  adjY: number;
  adjZ: number;
  hd: number;
}

export interface TraverseRecord {
  id: string;
  method: TraverseMethod;
  startPointName: string;
  backsightName: string;
  endPointName?: string;
  closingRatioText: string;
  closureDx: number;
  closureDy: number;
  closureDist: number;
  totalLength: number;
  scaleFactor: number;
  adjustmentMode?: 'compass' | 'transit';
  angleMisclosureSec?: number;
  angleAdjusted?: boolean;
  thirdPointCheck?: {
    name: string;
    dX: number;
    dY: number;
    distMm: number;
  };
  points: TraverseCalculatedPoint[];
  createdAt: string;
}

export interface TieDistanceRecord {
  id: string;
  fromName: string;
  toName: string;
  hd: number;
  sd: number;
  dz: number;
  azimuthRad: number;
  slopePct: number;
  createdAt: string;
}

export interface InspectionRecord {
  id: string;
  pointAName: string;
  pointBName: string;
  coordDist: number;
  measuredDist: number;
  diffMm: number;
  passed: boolean;
  timestamp: string;
}

export interface RawObservation {
  id: string;
  targetName: string;
  code: string;
  face: 1 | 2;
  haRad: number;
  vaRad: number;
  sd: number;
  hd: number;
  vd: number;
  ht: number;
  htUnset?: boolean;
  x: number;
  y: number;
  z: number;
  edmMode: EdmMode;
  prismConstMm: number;
  pattern?: string;
  pointId?: string;
  twoFaceCheck?: {
    dHzSec: number;
    dVaSec: number;
    dHdMm: number;
    exceeded: boolean;
  };
  stationSessionId?: string;
  stationName?: string;
  backsightName?: string;
  timestamp: string;
}

export interface ResectionInput {
  id: string;
  pointId: string;
  pointName: string;
  x: number;
  y: number;
  z: number;
  haRad: number;
  vaRad: number;
  sd: number;
  ht: number;
  htUnset?: boolean;
  prismConstMm?: number;
  ppm?: number;
}

export interface StationSetup {
  isOriented: boolean;
  setupConfirmed?: boolean;
  method: 'known_backsight' | 'resection';
  stationName: string;
  stationX: number;
  stationY: number;
  stationZ: number;
  hi: number;
  hiUnset?: boolean;
  backsightName?: string;
  backsightX?: number;
  backsightY?: number;
  backsightZ?: number;
  backsightAzimuthRad: number;
  backsightZeroOffsetRad: number;
  residuals?: {
    dX: number;
    dY: number;
    dZ: number;
    dHzSec: number;
  };
  resectionObs?: ResectionInput[];
  backsightObs?: {
    haRad: number;
    vaRad: number;
    sd: number;
    ht: number;
    htUnset?: boolean;
  };
  sessionId?: string;
  setupAt?: string;
}

export interface S5Telemetry {
  haRad: number;
  vaRad: number;
  sd: number;
  hd: number;
  vd: number;
  tiltXSec: number;
  tiltYSec: number;
  batteryPct: number;
  tempC: number;
  pressureHpa: number;
  ppm: number;
  prismLocked: boolean;
  edmMode: EdmMode;
  trackingMode: TrackingMode;
  targetKind?: 'prism' | 'sheet' | 'nonprism';
  face: 1 | 2;
  laserPointer: boolean;
  tracklight: boolean;
  laserPlummet: boolean;
  isMeasuring: boolean;
  isSearching: boolean;
  isSlewing: boolean;
  targetAngleHaRad?: number;
  targetAngleVaRad?: number;
  s5Verified?: boolean;
  instrumentModel?: string;
  instrumentSerial?: string;
  tiltOutOfRange?: boolean;
  compensatorStatus?: number;
  tiltXRaw?: number;
  tiltYRaw?: number;
  tiltZeroCalibrated?: boolean;
  streamRxCount?: number;
  measShotId?: number;
  measCompleted?: boolean;
  lastStreamFrameHex?: string;
  lastWarning?: string;
  lastMeasureError?: string;
}

export interface CadMemo {
  id: string;
  x: number;
  y: number;
  text: string;
  strokes?: Array<Array<{x: number; y: number}>>;
  color?: string;
  createdAt: string;
}

export interface RoundObservationEntry {
  targetName: string;
  targetX?: number;
  targetY?: number;
  targetZ?: number;
  roundNumber: number;
  f1HaRad: number;
  f1VaRad: number;
  f1Sd: number;
  f2HaRad: number;
  f2VaRad: number;
  f2Sd: number;
  meanHaRad: number;
  meanVaRad: number;
  meanSd: number;
  dHzSec: number;
  dHdMm: number;
  ht: number;
  htUnset?: boolean;
}

export interface RoundObservationRecord {
  id: string;
  grade: '2級基準点' | '3級基準点' | '4級基準点' | '応用測量';
  stationName: string;
  stationSessionId?: string;
  backsightName?: string;
  roundCount: number;
  entries: RoundObservationEntry[];
  createdAt: string;
}

export interface CrossSectionSample {
  id: string;
  pointName: string;
  kind?: string;
  offsetM: number; // Left negative, Right positive from centerline
  hOffsetM?: number; // Manual pole horizontal offset preserved on dynamic re-projection
  elevationZ: number;
  x: number;
  y: number;
  note?: string;
  haRad?: number;
  vaRad?: number;
  sd?: number;
  hd?: number;
  vd?: number;
  ht?: number;
  htUnset?: boolean;
}

export interface CrossSectionRecord {
  id: string;
  mode: 'longitudinal' | 'cross' | 'radial_cross';
  stationLabel: string; // e.g. NO.0+10.0
  stationName?: string;
  stationSessionId?: string;
  chainageM: number;
  centerX: number;
  centerY: number;
  centerZ: number;
  samples: CrossSectionSample[];
  createdAt: string;
}

export interface AlignmentRoute {
  name: string;
  pointIds: string[];
  intervalM: number;
}

export type CadStructureKind = 'gutter_u' | 'gutter_l' | 'catch_basin' | 'manhole' | 'cb';

export interface CadStructure {
  id: string;
  kind: CadStructureKind;
  label: string;
  pointId?: string;
  pointName?: string;
  x: number;
  y: number;
  topZ: number;
  widthMm: number;
  depthMm: number;
  thicknessMm?: number;
  tiers?: number;
  heightOrDiaMm?: number;
  sumpMm?: number;
  pipeDiaMm?: number;
  invertZ?: number;
  memo: string;
  sketchStrokes?: Array<Array<{x: number; y: number}>>;
  createdAt: string;
}

export interface SurveyJob {
  id: string;
  name: string;
  zone: number;
  scaleFactor: number;
  createdAt: string;
  points: SurveyPoint[];
  lines: SurveyLine[];
  observations: RawObservation[];
  inspections: InspectionRecord[];
  station: StationSetup;
  stationHistory?: StationSetup[];
  photos: JobPhoto[];
  mapOverlay?: MapOverlayConfig | null;
  traverseHistory: TraverseRecord[];
  tieHistory: TieDistanceRecord[];
  memos?: CadMemo[];
  structures?: CadStructure[];
  rounds?: RoundObservationRecord[];
  crossSections?: CrossSectionRecord[];
  alignmentRoute?: AlignmentRoute | null;
  hiddenPointIds?: string[];
}

export interface CommLogEntry {
  id: string;
  direction: 'TX' | 'RX' | 'SYS';
  message: string;
  timestamp: string;
}

export interface StakeoutGuidance {
  targetPoint: SurveyPoint;
  targetAzimuthRad: number;
  targetHaRad: number;
  targetVaRad: number;
  targetHd: number;
  dHaRad: number;
  inOut: number;
  leftRight: number;
  cutFill: number;
  radialError: number;
}

export type GisLayerKind = 'geojson' | 'csv' | 'pmtiles';

export type CsvCoordMode = 'auto' | 'wgs84' | 'plane_rect';

export interface GisFeatureCoord {
  x: number; // JGD2011 Plane Rectangular North (m)
  y: number; // JGD2011 Plane Rectangular East (m)
  z: number; // Elevation (m)
  lat?: number;
  lon?: number;
  fromPlaneRect?: boolean;
  usedTransformed?: boolean;
}

export interface GisFeatureItem {
  id: string;
  layerId: string;
  name: string;
  code?: string;
  geometryType: 'Point' | 'LineString' | 'Polygon';
  coords: GisFeatureCoord[];
  anchor: GisFeatureCoord;
  properties: Record<string, string | number | boolean | null>;
}

export interface GisLayerBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minLat?: number;
  maxLat?: number;
  minLon?: number;
  maxLon?: number;
}

export interface GisPmtilesMeta {
  tileType: 'mvt' | 'raster' | 'unknown';
  minZoom: number;
  maxZoom: number;
  centerLat: number;
  centerLon: number;
  vectorLayers?: string[];
  sourceType: 'file' | 'url';
  sourceUrl?: string;
  fileSizeBytes?: number;
}

export interface GisLayer {
  id: string;
  name: string;
  kind: GisLayerKind;
  visible: boolean;
  opacity: number;
  color: string;
  createdAt: string;
  bounds?: GisLayerBounds;
  features: GisFeatureItem[];
  pmtilesMeta?: GisPmtilesMeta;
  transformedCount?: number;
}

export interface GpsLocationState {
  lat: number;
  lon: number;
  alt: number | null;
  accuracyM: number;
  headingDeg: number | null;
  speedMps: number | null;
  x: number;
  y: number;
  timestamp: number;
  isSimulated?: boolean;
}

