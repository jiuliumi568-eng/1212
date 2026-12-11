import {
  PrismPreset,
  RawObservation,
  ResectionInput,
  StakeoutGuidance,
  SurveyPoint,
} from '../types/survey';

export const PRISM_PRESETS: PrismPreset[] = [
  {id: 'zero_prism', name: '標準プリズム (0mm)', kind: 'prism', constantMm: 0.0, defaultHt: 1.5},
  {id: 'trimble_360', name: 'Trimble 360° (+2mm)', kind: 'prism', constantMm: 2.0, defaultHt: 1.6},
  {id: 'mt1000', name: 'Trimble MT1000 (+10mm)', kind: 'prism', constantMm: 10.0, defaultHt: 1.8},
  {id: 'mini_30', name: '小型プリズム (-30mm)', kind: 'prism', constantMm: -30.0, defaultHt: 1.5},
  {id: 'dr_nonprism', name: 'ノンプリ DR (0mm)', kind: 'nonprism', constantMm: 0.0, defaultHt: 0.0, isNonPrism: true},
  {id: 'sheet_0', name: '反射シート (0mm)', kind: 'sheet', constantMm: 0.0, defaultHt: 1.5},
];

export const FEATURE_CODES = [
  '境界',
  '道路端',
  '中心線',
  '基準点',
  '構造物',
  '法肩',
  '法尻',
  'マンホール',
  '電柱',
  '側溝',
  '現況',
];

export const DEFAULT_HT_PRESETS: number[] = [0.0, 1.4, 1.6, 2.0];

export const DEFAULT_POINT_PREFIX_PRESETS: string[] = [
  'P',
  'K',
  'T',
  'ST',
  'BM',
  'BP',
  'EP',
  'NO.',
  'H',
  'S',
  'G',
  'M',
  'A',
  'B',
  '',
];

export const DEFAULT_RADIAL_POINT_KINDS: string[] = [
  'CB天',
  '区域内地盤',
  '隣地地盤',
  '舗装面',
  '側溝天',
  'マンホール',
  '構造物',
  '任意',
];

export const JAPAN_JGD_ZONES = Array.from({length: 19}, (_, idx) => ({
  zone: idx + 1,
  label: `第${idx + 1}系`,
}));

export function normalizeRad(rad: number): number {
  const twoPi = Math.PI * 2;
  let r = rad % twoPi;
  if (r < 0) r += twoPi;
  return r;
}

export function signedAngleDiffRad(target: number, current: number): number {
  let diff = normalizeRad(target) - normalizeRad(current);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

export function radToDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

export function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function radToArcSec(rad: number): number {
  return (rad * 180 * 3600) / Math.PI;
}

export function formatDMS(rad: number, showSign = false): string {
  const isNeg = rad < 0;
  const totalSec = Math.round(Math.abs(radToDeg(rad)) * 3600);
  const deg = Math.floor(totalSec / 3600) % 360;
  const min = Math.floor((totalSec % 3600) / 60);
  const sec = totalSec % 60;
  const sign = showSign ? (isNeg ? '-' : '+') : '';
  return `${sign}${String(deg).padStart(3, '0')}°${String(min).padStart(2, '0')}′${String(sec).padStart(2, '0')}″`;
}

export function formatAngleShort(rad: number): string {
  const totalSec = Math.round(radToDeg(normalizeRad(rad)) * 3600);
  const deg = Math.floor(totalSec / 3600) % 360;
  const min = Math.floor((totalSec % 3600) / 60);
  const sec = totalSec % 60;
  return `${deg}°${String(min).padStart(2, '0')}′${String(sec).padStart(2, '0')}″`;
}

export function formatTiltDMS(arcSec: number, showSign = true): string {
  const safe = Number.isFinite(arcSec) ? arcSec : 0;
  const totalSec = Math.round(Math.abs(safe));
  const deg = Math.floor(totalSec / 3600);
  const min = Math.floor((totalSec % 3600) / 60);
  const sec = totalSec % 60;
  const sign = !showSign || totalSec === 0 ? '' : safe < 0 ? '-' : '+';
  return `${sign}${deg}°${String(min).padStart(2, '0')}′${String(sec).padStart(2, '0')}″`;
}

export function calcPPM(tempC: number, pressureHpa: number): number {
  // Trimble S-Series standard refractive index correction
  const ppm = 279.66 - (106.01 * pressureHpa) / (273.15 + tempC);
  return Math.round(ppm * 10) / 10;
}

export function calcAzimuthAndDist(
  x1: number,
  y1: number,
  z1: number,
  x2: number,
  y2: number,
  z2: number
): {azimuthRad: number; hd: number; sd: number; vd: number} {
  const dx = x2 - x1; // North
  const dy = y2 - y1; // East
  const dz = z2 - z1;
  const hd = Math.hypot(dx, dy);
  const sd = Math.hypot(hd, dz);
  const azimuthRad = normalizeRad(Math.atan2(dy, dx));
  return {azimuthRad, hd, sd, vd: dz};
}

export function calcPointFromPolar(params: {
  stationX: number;
  stationY: number;
  stationZ: number;
  hi: number;
  ht: number;
  haRad: number;
  vaRad: number;
  sd: number;
  zeroOffsetRad: number;
  scaleFactor?: number;
  prismConstMm?: number;
  ppm?: number;
  face?: 1 | 2;
  offsetOut?: number; // + 奥へ / - 手前へ
  offsetRight?: number; // + 右へ / - 左へ
  curvatureRefraction?: boolean;
}): {x: number; y: number; z: number; hd: number; vd: number; azimuthRad: number} {
  const {
    stationX,
    stationY,
    stationZ,
    hi,
    ht,
    haRad,
    vaRad,
    sd,
    zeroOffsetRad,
    scaleFactor = 1.0,
    prismConstMm = 0,
    ppm = 0,
    face = 1,
    offsetOut = 0,
    offsetRight = 0,
    curvatureRefraction = true,
  } = params;

  // Normalize Face 2 observation back to Face 1 equivalent
  const effHa = face === 2 ? normalizeRad(haRad - Math.PI) : normalizeRad(haRad);
  const effVa = face === 2 ? normalizeRad(Math.PI * 2 - vaRad) : normalizeRad(vaRad);

  const sdCorr = sd * (1 + ppm * 1e-6) + prismConstMm / 1000;
  const hdRaw = Math.abs(sdCorr * Math.sin(effVa));
  const hd = hdRaw * scaleFactor;
  // Standard Japan surveying Earth curvature & atmospheric refraction correction (k = 0.13, R = 6,371,000m)
  const crCorr = curvatureRefraction ? ((1 - 0.13) * hdRaw * hdRaw) / (2 * 6371000) : 0;
  const vd = sdCorr * Math.cos(effVa) + crCorr;
  const azimuthRad = normalizeRad(effHa + zeroOffsetRad);

  const ux = Math.cos(azimuthRad);
  const uy = Math.sin(azimuthRad);
  const rx = -Math.sin(azimuthRad);
  const ry = Math.cos(azimuthRad);

  const x = stationX + hd * ux + offsetOut * ux + offsetRight * rx;
  const y = stationY + hd * uy + offsetOut * uy + offsetRight * ry;
  const z = stationZ + hi + vd - ht;

  return {x, y, z, hd, vd, azimuthRad};
}

export function calcStakeoutGuidance(params: {
  stationX: number;
  stationY: number;
  stationZ: number;
  hi: number;
  ht: number;
  zeroOffsetRad: number;
  currentHaRad: number;
  currentHd: number;
  currentZ: number;
  target: SurveyPoint;
  scaleFactor?: number;
}): StakeoutGuidance {
  const {
    stationX,
    stationY,
    stationZ,
    hi,
    ht,
    zeroOffsetRad,
    currentHaRad,
    currentHd,
    currentZ,
    target,
    scaleFactor = 1.0,
  } = params;

  const {azimuthRad: targetAzimuthRad, hd: targetHdRaw} = calcAzimuthAndDist(
    stationX,
    stationY,
    stationZ,
    target.x,
    target.y,
    target.z
  );
  const sf = scaleFactor > 0 ? scaleFactor : 1.0;
  const targetHd = targetHdRaw;
  const targetHaRad = normalizeRad(targetAzimuthRad - zeroOffsetRad);

  // Required Zenith VA to hit target elevation with current HI & HT
  const reqVd = target.z + ht - (stationZ + hi);
  const targetVaRad = normalizeRad(Math.atan2(targetHdRaw / sf, reqVd));

  const dHaRad = signedAngleDiffRad(targetHaRad, currentHaRad);

  // Current prism position relative to target in station line-of-sight frame
  const currentAz = normalizeRad(currentHaRad + zeroOffsetRad);
  const curX = stationX + currentHd * Math.cos(currentAz);
  const curY = stationY + currentHd * Math.sin(currentAz);

  const dxToTarget = target.x - curX;
  const dyToTarget = target.y - curY;

  // Radial unit vector along station->target direction
  const ux = Math.cos(targetAzimuthRad);
  const uy = Math.sin(targetAzimuthRad);
  // Rightward perpendicular unit vector (clockwise 90 deg from Azimuth)
  const rx = -Math.sin(targetAzimuthRad);
  const ry = Math.cos(targetAzimuthRad);

  // From prism operator looking toward station:
  // inOut > 0 means target is farther from station than current prism ("奥へ" / Out)
  const inOut = dxToTarget * ux + dyToTarget * uy;
  // leftRight > 0 means target is to the right of current prism along station->target ray
  const leftRight = dxToTarget * rx + dyToTarget * ry;
  const cutFill = target.z - currentZ;
  const radialError = Math.hypot(dxToTarget, dyToTarget);

  return {
    targetPoint: target,
    targetAzimuthRad,
    targetHaRad,
    targetVaRad,
    targetHd,
    dHaRad,
    inOut,
    leftRight,
    cutFill,
    radialError,
  };
}

export function solveResection(
  observations: ResectionInput[],
  hi: number,
  scaleFactor = 1.0,
  defaultPrismConstMm = 0,
  curvatureRefraction = true
): {
  stationX: number;
  stationY: number;
  stationZ: number;
  zeroOffsetRad: number;
  rmsXY: number;
  rmsZ: number;
  pointResiduals: Array<{pointName: string; dX: number; dY: number; dZ: number}>;
} | null {
  if (observations.length < 2) return null;

  // Compute local polar coords for each observed control point
  const obsData = observations.map((o) => {
    const prismConstMm = o.prismConstMm ?? defaultPrismConstMm;
    const ppm = o.ppm ?? 0;
    const sdCorr = o.sd * (1 + ppm * 1e-6) + prismConstMm / 1000;
    const hdRaw = Math.abs(sdCorr * Math.sin(o.vaRad));
    const hd = hdRaw * scaleFactor;
    const crCorr = curvatureRefraction ? ((1 - 0.13) * hdRaw * hdRaw) / (2 * 6371000) : 0;
    const vd = sdCorr * Math.cos(o.vaRad) + crCorr;
    return {
      ...o,
      hd,
      vd,
      lx: hd * Math.cos(o.haRad),
      ly: hd * Math.sin(o.haRad),
    };
  });

  // Centroids of control points and local observed vectors
  const n = obsData.length;
  const meanGX = obsData.reduce((s, p) => s + p.x, 0) / n;
  const meanGY = obsData.reduce((s, p) => s + p.y, 0) / n;
  const meanLX = obsData.reduce((s, p) => s + p.lx, 0) / n;
  const meanLY = obsData.reduce((s, p) => s + p.ly, 0) / n;

  // Solve 2D rigid rotation (Helmert without scale change) for zeroOffsetRad
  let num = 0;
  let den = 0;
  for (const p of obsData) {
    const dgx = p.x - meanGX;
    const dgy = p.y - meanGY;
    const dlx = p.lx - meanLX;
    const dly = p.ly - meanLY;
    num += dlx * dgy - dly * dgx;
    den += dlx * dgx + dly * dgy;
  }

  const zeroOffsetRad = normalizeRad(Math.atan2(num, den));
  const cosO = Math.cos(zeroOffsetRad);
  const sinO = Math.sin(zeroOffsetRad);

  // Station X, Y
  const stationX = meanGX - (meanLX * cosO - meanLY * sinO);
  const stationY = meanGY - (meanLX * sinO + meanLY * cosO);

  // Station Z average: Z0 = Z_pt - HI - VD + HT
  const zEstimates = obsData.map((p) => p.z - hi - p.vd + p.ht);
  const stationZ = zEstimates.reduce((s, z) => s + z, 0) / n;

  const pointResiduals = obsData.map((p) => {
    const calcX = stationX + (p.lx * cosO - p.ly * sinO);
    const calcY = stationY + (p.lx * sinO + p.ly * cosO);
    const calcZ = stationZ + hi + p.vd - p.ht;
    return {
      pointName: p.pointName,
      dX: calcX - p.x,
      dY: calcY - p.y,
      dZ: calcZ - p.z,
    };
  });

  const rmsXY = Math.sqrt(
    pointResiduals.reduce((s, r) => s + r.dX * r.dX + r.dY * r.dY, 0) / n
  );
  const rmsZ = Math.sqrt(pointResiduals.reduce((s, r) => s + r.dZ * r.dZ, 0) / n);

  return {
    stationX,
    stationY,
    stationZ,
    zeroOffsetRad,
    rmsXY,
    rmsZ,
    pointResiduals,
  };
}

export function calcPolygonArea(points: SurveyPoint[]): {areaM2: number; tsubo: number; perimeter: number} {
  if (points.length < 3) return {areaM2: 0, tsubo: 0, perimeter: 0};
  let sum = 0;
  let perimeter = 0;
  for (let i = 0; i < points.length; i++) {
    const p1 = points[i];
    const p2 = points[(i + 1) % points.length];
    sum += p1.x * p2.y - p2.x * p1.y;
    perimeter += Math.hypot(p2.x - p1.x, p2.y - p1.y);
  }
  const areaM2 = Math.abs(sum) / 2;
  return {
    areaM2,
    tsubo: areaM2 * 0.3025,
    perimeter,
  };
}

/**
 * 4点交点計算 (直線 P1-P2 と 直線 P3-P4 の交点)
 */
export function calcFourPointIntersection(
  p1: SurveyPoint,
  p2: SurveyPoint,
  p3: SurveyPoint,
  p4: SurveyPoint
): {x: number; y: number; z: number} | null {
  const a1 = p2.x - p1.x;
  const b1 = p2.y - p1.y;
  const a2 = p4.x - p3.x;
  const b2 = p4.y - p3.y;

  const det = a1 * b2 - b1 * a2;
  if (Math.abs(det) < 1e-9) return null; // 平行

  const dx = p3.x - p1.x;
  const dy = p3.y - p1.y;
  const t = (dx * b2 - dy * a2) / det;

  return {
    x: p1.x + t * a1,
    y: p1.y + t * b1,
    z: p1.z + t * (p2.z - p1.z),
  };
}

/**
 * 3点垂直計算 (P3 から 直線 P1-P2 への垂線の足と離れ距離)
 */
export function calcPerpendicularPoint(
  p1: SurveyPoint,
  p2: SurveyPoint,
  p3: SurveyPoint
): {x: number; y: number; z: number; distFromP1: number; offsetRight: number} | null {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-9) return null;

  const len = Math.sqrt(lenSq);
  const ux = dx / len;
  const uy = dy / len;
  const rx = -uy;
  const ry = ux;

  const vx = p3.x - p1.x;
  const vy = p3.y - p1.y;

  const distFromP1 = vx * ux + vy * uy;
  const offsetRight = vx * rx + vy * ry;

  return {
    x: p1.x + distFromP1 * ux,
    y: p1.y + distFromP1 * uy,
    z: p1.z + (distFromP1 / len) * (p2.z - p1.z),
    distFromP1,
    offsetRight,
  };
}

/**
 * 延長点・オフセット点計算 (P1→P2 方向へ延長距離と左右オフセットから座標算出)
 */
export function calcExtensionOffset(
  p1: SurveyPoint,
  p2: SurveyPoint,
  distFromP1: number,
  offsetRight: number
): {x: number; y: number; z: number} | null {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-9) return null;

  const ux = dx / len;
  const uy = dy / len;
  const rx = -uy;
  const ry = ux;

  return {
    x: p1.x + distFromP1 * ux + offsetRight * rx,
    y: p1.y + distFromP1 * uy + offsetRight * ry,
    z: p1.z + (distFromP1 / len) * (p2.z - p1.z),
  };
}

export function splitPointName(name: string): {prefix: string; numStr: string} {
  const m = name.match(/^(.*?)(\d+)$/);
  if (m) return {prefix: m[1], numStr: m[2]};
  return {prefix: name, numStr: ''};
}

export function stepPointName(current: string, delta: 1 | -1): string {
  const m = current.match(/^(.*?)(\d+)$/);
  if (!m) return delta > 0 ? `${current}1` : current;
  const prefix = m[1];
  const width = m[2].length;
  const nextNum = Math.max(1, parseInt(m[2], 10) + delta);
  return `${prefix}${String(nextNum).padStart(width, '0')}`;
}

export function isDuplicatePointName(
  name: string,
  points: SurveyPoint[],
  observations?: RawObservation[]
): boolean {
  const trimmed = name.trim();
  if (!trimmed) return false;
  if (points.some((p) => p.name.trim() === trimmed)) return true;
  if (observations && observations.some((o) => o.targetName.trim() === trimmed)) return true;
  return false;
}

export function resolveUniquePointName(
  candidate: string,
  points: SurveyPoint[],
  delta: 1 | -1 = 1,
  observations?: RawObservation[]
): {name: string; wasDuplicate: boolean} {
  const trimmed = candidate.trim();
  if (!trimmed) return {name: candidate, wasDuplicate: false};
  if (!isDuplicatePointName(trimmed, points, observations)) {
    return {name: trimmed, wasDuplicate: false};
  }
  let curr = trimmed;
  for (let i = 0; i < 5000; i++) {
    const stepped = stepPointName(curr, delta);
    if (stepped === curr) break;
    curr = stepped;
    if (!isDuplicatePointName(curr, points, observations)) {
      return {name: curr, wasDuplicate: true};
    }
  }
  curr = trimmed;
  for (let i = 0; i < 5000; i++) {
    curr = stepPointName(curr, 1);
    if (!isDuplicatePointName(curr, points, observations)) {
      return {name: curr, wasDuplicate: true};
    }
  }
  return {name: `${trimmed}_1`, wasDuplicate: true};
}

export function getNextAvailableNameForPrefix(
  prefix: string,
  points: SurveyPoint[],
  fallbackStartName?: string,
  observations?: RawObservation[]
): string {
  const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`^${escaped}(\\d+)$`);
  let maxNum = 0;
  let width = 1;
  let found = false;

  const inspect = (name: string) => {
    const m = name.trim().match(re);
    if (!m) return;
    const n = parseInt(m[1], 10);
    if (!Number.isFinite(n)) return;
    if (!found || n > maxNum) {
      maxNum = n;
      width = m[1].length;
    }
    found = true;
  };

  for (const p of points) inspect(p.name);
  if (observations) {
    for (const o of observations) inspect(o.targetName);
  }

  let candidate: string;
  if (found) {
    candidate = `${prefix}${String(maxNum + 1).padStart(width, '0')}`;
  } else if (fallbackStartName) {
    const fb = splitPointName(fallbackStartName.trim());
    if (fb.prefix === prefix && fb.numStr) {
      candidate = fallbackStartName.trim();
    } else {
      candidate = `${prefix}1`;
    }
  } else {
    candidate = `${prefix}1`;
  }

  return resolveUniquePointName(candidate, points, 1, observations).name;
}

export interface PolygonVertex {
  x: number;
  y: number;
  z: number;
}

export interface PolygonCutPoint extends PolygonVertex {
  matchedVertexIdx?: number;
}

export interface PolygonSplitResult {
  areaAM2: number;
  areaATsubo: number;
  areaBM2: number;
  areaBTsubo: number;
  totalAreaM2: number;
  cutSegments: Array<{p1: PolygonCutPoint; p2: PolygonCutPoint; length: number; azimuthRad: number}>;
}

function calcPolygonAreaRaw(poly: Array<{x: number; y: number}>): number {
  if (poly.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return sum / 2;
}

function isPointInPolygonXY(px: number, py: number, poly: Array<{x: number; y: number}>): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect =
      yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-18) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function clipPolygonHalfPlane(
  poly: PolygonVertex[],
  origin: {x: number; y: number},
  ux: number,
  uy: number,
  keepSide: 'right' | 'left'
): PolygonVertex[] {
  if (poly.length < 3) return [];
  const rx = -uy;
  const ry = ux;
  const sign = keepSide === 'right' ? 1 : -1;
  const evalSide = (p: PolygonVertex) => sign * ((p.x - origin.x) * rx + (p.y - origin.y) * ry);

  const output: PolygonVertex[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const da = evalSide(a);
    const db = evalSide(b);
    const aIn = da >= -1e-9;
    const bIn = db >= -1e-9;

    const intersect = (): PolygonVertex => {
      const denom = da - db;
      const t = Math.abs(denom) < 1e-12 ? 0.5 : Math.max(0, Math.min(1, da / denom));
      return {
        x: a.x + t * (b.x - a.x),
        y: a.y + t * (b.y - a.y),
        z: a.z + t * (b.z - a.z),
      };
    };

    if (aIn && bIn) {
      output.push(b);
    } else if (aIn && !bIn) {
      output.push(intersect());
    } else if (!aIn && bIn) {
      output.push(intersect());
      output.push(b);
    }
  }

  const deduped: PolygonVertex[] = [];
  for (const pt of output) {
    const prev = deduped[deduped.length - 1];
    if (!prev || Math.hypot(pt.x - prev.x, pt.y - prev.y) > 1e-7) {
      deduped.push(pt);
    }
  }
  if (
    deduped.length >= 2 &&
    Math.hypot(deduped[0].x - deduped[deduped.length - 1].x, deduped[0].y - deduped[deduped.length - 1].y) <= 1e-7
  ) {
    deduped.pop();
  }
  return deduped;
}

export function findLinePolygonIntersections(
  poly: PolygonVertex[],
  origin: {x: number; y: number},
  ux: number,
  uy: number
): Array<{p1: PolygonCutPoint; p2: PolygonCutPoint; length: number; azimuthRad: number}> {
  if (poly.length < 3) return [];
  const rx = -uy;
  const ry = ux;
  const hits: Array<PolygonCutPoint & {tAlong: number}> = [];

  const pushHit = (pt: PolygonCutPoint) => {
    const tAlong = (pt.x - origin.x) * ux + (pt.y - origin.y) * uy;
    const existing = hits.find((h) => Math.abs(h.tAlong - tAlong) < 1e-5);
    if (existing) {
      if (existing.matchedVertexIdx === undefined && pt.matchedVertexIdx !== undefined) {
        existing.matchedVertexIdx = pt.matchedVertexIdx;
        existing.x = pt.x;
        existing.y = pt.y;
        existing.z = pt.z;
      }
      return;
    }
    hits.push({...pt, tAlong});
  };

  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const bIdx = (i + 1) % poly.length;
    const b = poly[bIdx];
    const da = (a.x - origin.x) * rx + (a.y - origin.y) * ry;
    const db = (b.x - origin.x) * rx + (b.y - origin.y) * ry;

    if (Math.abs(da) <= 1e-6) {
      pushHit({x: a.x, y: a.y, z: a.z, matchedVertexIdx: i});
    }
    if (Math.abs(db) <= 1e-6) {
      pushHit({x: b.x, y: b.y, z: b.z, matchedVertexIdx: bIdx});
    }
    if ((da > 1e-6 && db < -1e-6) || (da < -1e-6 && db > 1e-6)) {
      const frac = da / (da - db);
      pushHit({
        x: a.x + frac * (b.x - a.x),
        y: a.y + frac * (b.y - a.y),
        z: a.z + frac * (b.z - a.z),
      });
    }
  }

  if (hits.length < 2) return [];
  hits.sort((a, b) => a.tAlong - b.tAlong);

  const segments: Array<{p1: PolygonCutPoint; p2: PolygonCutPoint; length: number; azimuthRad: number}> = [];
  for (let i = 0; i < hits.length - 1; i++) {
    const h1 = hits[i];
    const h2 = hits[i + 1];
    const len = h2.tAlong - h1.tAlong;
    if (len < 1e-4) continue;
    const midX = (h1.x + h2.x) / 2;
    const midY = (h1.y + h2.y) / 2;
    if (isPointInPolygonXY(midX, midY, poly)) {
      const az = normalizeRad(Math.atan2(h2.y - h1.y, h2.x - h1.x));
      segments.push({
        p1: {x: h1.x, y: h1.y, z: h1.z, matchedVertexIdx: h1.matchedVertexIdx},
        p2: {x: h2.x, y: h2.y, z: h2.z, matchedVertexIdx: h2.matchedVertexIdx},
        length: len,
        azimuthRad: az,
      });
    }
  }
  return segments;
}

export function splitPolygonByLine(
  poly: PolygonVertex[],
  origin: {x: number; y: number},
  ux: number,
  uy: number,
  sideALabel: 'left' | 'right' = 'left'
): PolygonSplitResult {
  const totalAreaM2 = Math.abs(calcPolygonAreaRaw(poly));
  const leftPoly = clipPolygonHalfPlane(poly, origin, ux, uy, 'left');
  const rightPoly = clipPolygonHalfPlane(poly, origin, ux, uy, 'right');
  const leftArea = Math.abs(calcPolygonAreaRaw(leftPoly));
  const rightArea = Math.abs(calcPolygonAreaRaw(rightPoly));
  const areaAM2 = sideALabel === 'left' ? leftArea : rightArea;
  const areaBM2 = sideALabel === 'left' ? rightArea : leftArea;
  const cutSegments = findLinePolygonIntersections(poly, origin, ux, uy);
  return {
    areaAM2,
    areaATsubo: areaAM2 * 0.3025,
    areaBM2,
    areaBTsubo: areaBM2 * 0.3025,
    totalAreaM2,
    cutSegments,
  };
}

export function solveParallelAreaSplit(params: {
  poly: PolygonVertex[];
  baselineP1: {x: number; y: number};
  baselineP2: {x: number; y: number};
  keepSide: 'baseline' | 'opposite';
  mode: 'distance' | 'area';
  offsetDistM?: number;
  targetAreaM2?: number;
  directionSign?: 1 | -1;
}): (PolygonSplitResult & {offsetDistM: number}) | null {
  const {poly, baselineP1, baselineP2, keepSide, mode} = params;
  if (poly.length < 3) return null;
  const dx = baselineP2.x - baselineP1.x;
  const dy = baselineP2.y - baselineP1.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-8) return null;
  const ux = dx / len;
  const uy = dy / len;
  const rx = -uy;
  const ry = ux;

  const sVals = poly.map((p) => (p.x - baselineP1.x) * rx + (p.y - baselineP1.y) * ry);
  const sMin = Math.min(...sVals);
  const sMax = Math.max(...sVals);
  const totalArea = Math.abs(calcPolygonAreaRaw(poly));
  if (totalArea < 1e-6 || sMax - sMin < 1e-6) return null;

  // Choose which side of the baseline P1->P2 the polygon lies predominantly in
  const autoDir: 1 | -1 = Math.abs(sMax) >= Math.abs(sMin) ? 1 : -1;
  const dir = params.directionSign ?? autoDir;

  // Sweep coordinate along dir from baseline edge into polygon
  const evalAtSignedOffset = (signedS: number): PolygonSplitResult => {
    const origin = {
      x: baselineP1.x + signedS * rx,
      y: baselineP1.y + signedS * ry,
    };
    const res = splitPolygonByLine(poly, origin, ux, uy, dir > 0 ? 'left' : 'right');
    // res.areaAM2 is the side closer to s <= signedS along `dir` (the baseline side)
    if (keepSide === 'opposite') {
      return {
        ...res,
        areaAM2: res.areaBM2,
        areaATsubo: res.areaBTsubo,
        areaBM2: res.areaAM2,
        areaBTsubo: res.areaATsubo,
      };
    }
    return res;
  };

  if (mode === 'distance') {
    const d = params.offsetDistM ?? 0;
    const res = evalAtSignedOffset(dir * d);
    return {...res, offsetDistM: d};
  }

  const target = params.targetAreaM2 ?? totalArea / 2;
  if (!(target > 1e-6 && target < totalArea - 1e-6)) return null;

  // Monotone sweep over signedS in [sMin, sMax]
  let lo = sMin;
  let hi = sMax;
  const areaLowSide = (signedS: number) => {
    const origin = {x: baselineP1.x + signedS * rx, y: baselineP1.y + signedS * ry};
    return Math.abs(calcPolygonAreaRaw(clipPolygonHalfPlane(poly, origin, ux, uy, 'left')));
  };
  // Desired area on the 'left' side of (ux, uy):
  // If dir > 0: baseline side is 'left'; opposite side is 'right' (so leftArea = totalArea - target).
  // If dir < 0: baseline side is 'right' (so leftArea = totalArea - target); opposite side is 'left'.
  const wantBaselineSide = keepSide === 'baseline';
  const wantLeft = (dir > 0 && wantBaselineSide) || (dir < 0 && !wantBaselineSide);
  const desiredLeftArea = wantLeft ? target : totalArea - target;

  for (let iter = 0; iter < 60; iter++) {
    const mid = (lo + hi) / 2;
    if (areaLowSide(mid) < desiredLeftArea) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  const solvedS = (lo + hi) / 2;
  const res = evalAtSignedOffset(solvedS);
  return {
    ...res,
    offsetDistM: solvedS * dir,
  };
}

export function solveHingeAreaSplit(params: {
  poly: PolygonVertex[];
  hingeIdx: number;
  keepSide: 'cw' | 'ccw';
  mode: 'angle' | 'area';
  angleOffsetDeg?: number;
  targetAreaM2?: number;
}): (PolygonSplitResult & {angleFromNextDeg: number}) | null {
  const {poly, hingeIdx, keepSide, mode} = params;
  const n = poly.length;
  if (n < 3 || hingeIdx < 0 || hingeIdx >= n) return null;

  const rawArea = calcPolygonAreaRaw(poly);
  const totalArea = Math.abs(rawArea);
  if (totalArea < 1e-6) return null;

  // Normalize vertex ordering to clockwise (rawArea > 0 in X=North, Y=East)
  const cwPoly = rawArea >= 0 ? poly : [...poly].reverse();
  const cwHingeIdx = rawArea >= 0 ? hingeIdx : n - 1 - hingeIdx;
  const origIdxMap =
    rawArea >= 0
      ? poly.map((_, i) => i)
      : poly.map((_, i) => n - 1 - i);

  const v = cwPoly[cwHingeIdx];
  const vNext = cwPoly[(cwHingeIdx + 1) % n];
  const vPrev = cwPoly[(cwHingeIdx - 1 + n) % n];

  const azNext = normalizeRad(Math.atan2(vNext.y - v.y, vNext.x - v.x));
  const azPrev = normalizeRad(Math.atan2(vPrev.y - v.y, vPrev.x - v.x));
  let interiorSpan = normalizeRad(azPrev - azNext);
  if (interiorSpan < 1e-5) interiorSpan = 2 * Math.PI;

  const evalRay = (alpha: number): PolygonSplitResult | null => {
    const az = azNext + alpha;
    const ux = Math.cos(az);
    const uy = Math.sin(az);

    // Closest forward ray intersection against polygon edges not adjacent to cwHingeIdx
    let bestT = Infinity;
    let bestEdgeIdx = -1;
    let bestHit: PolygonCutPoint | null = null;

    for (let k = 0; k < n; k++) {
      const aIdx = (cwHingeIdx + k) % n;
      const bIdx = (aIdx + 1) % n;
      if (aIdx === cwHingeIdx || bIdx === cwHingeIdx) continue;
      const a = cwPoly[aIdx];
      const b = cwPoly[bIdx];
      const ex = b.x - a.x;
      const ey = b.y - a.y;
      const det = ux * ey - uy * ex;
      if (Math.abs(det) < 1e-10) continue;
      const dx = a.x - v.x;
      const dy = a.y - v.y;
      const t = (dx * ey - dy * ex) / det;
      const u = (dx * uy - dy * ux) / det;
      if (t > 1e-5 && u >= -1e-6 && u <= 1 + 1e-6 && t < bestT) {
        bestT = t;
        bestEdgeIdx = aIdx;
        let matchedVertexIdx: number | undefined;
        if (Math.abs(u) <= 1e-5) matchedVertexIdx = origIdxMap[aIdx];
        else if (Math.abs(u - 1) <= 1e-5) matchedVertexIdx = origIdxMap[bIdx];
        bestHit = {
          x: v.x + t * ux,
          y: v.y + t * uy,
          z: a.z + Math.max(0, Math.min(1, u)) * (b.z - a.z),
          matchedVertexIdx,
        };
      }
    }

    if (!bestHit || bestEdgeIdx < 0) return null;

    // Build CW sub-polygon from cwHingeIdx forward to bestEdgeIdx + bestHit
    const subCw: PolygonVertex[] = [v];
    let cur = (cwHingeIdx + 1) % n;
    for (let guard = 0; guard < n; guard++) {
      subCw.push(cwPoly[cur]);
      if (cur === bestEdgeIdx) break;
      cur = (cur + 1) % n;
    }
    if (Math.hypot(bestHit.x - subCw[subCw.length - 1].x, bestHit.y - subCw[subCw.length - 1].y) > 1e-6) {
      subCw.push(bestHit);
    }

    const cwSideArea = Math.min(totalArea, Math.abs(calcPolygonAreaRaw(subCw)));
    const ccwSideArea = Math.max(0, totalArea - cwSideArea);
    const areaAM2 = keepSide === 'cw' ? cwSideArea : ccwSideArea;
    const areaBM2 = keepSide === 'cw' ? ccwSideArea : cwSideArea;

    const p1: PolygonCutPoint = {x: v.x, y: v.y, z: v.z, matchedVertexIdx: origIdxMap[cwHingeIdx]};
    const len = Math.hypot(bestHit.x - p1.x, bestHit.y - p1.y);
    return {
      areaAM2,
      areaATsubo: areaAM2 * 0.3025,
      areaBM2,
      areaBTsubo: areaBM2 * 0.3025,
      totalAreaM2: totalArea,
      cutSegments: [
        {
          p1,
          p2: bestHit,
          length: len,
          azimuthRad: normalizeRad(az),
        },
      ],
    };
  };

  if (mode === 'angle') {
    const rawRad = degToRad(params.angleOffsetDeg ?? radToDeg(interiorSpan) / 2);
    const clampedAlpha = Math.max(1e-3, Math.min(interiorSpan - 1e-3, rawRad));
    const res = evalRay(clampedAlpha);
    if (!res) return null;
    return {...res, angleFromNextDeg: radToDeg(clampedAlpha)};
  }

  const target = params.targetAreaM2 ?? totalArea / 2;
  if (!(target > 1e-6 && target < totalArea - 1e-6)) return null;

  // Coarse sweep (72 steps) to bracket target AreaA accurately even for concave polygons
  const steps = 72;
  let lo = 1e-4;
  let hi = interiorSpan - 1e-4;
  let prevAlpha = lo;
  let prevRes = evalRay(lo);
  let bracketFound = false;

  for (let s = 1; s <= steps; s++) {
    const a = lo + ((hi - lo) * s) / steps;
    const curRes = evalRay(a);
    if (prevRes && curRes) {
      const e1 = prevRes.areaAM2 - target;
      const e2 = curRes.areaAM2 - target;
      if ((e1 <= 0 && e2 >= 0) || (e1 >= 0 && e2 <= 0)) {
        lo = prevAlpha;
        hi = a;
        bracketFound = true;
        break;
      }
    }
    prevAlpha = a;
    prevRes = curRes;
  }

  if (!bracketFound) {
    // Fallback to monotonic bisection on full interior span
    lo = 1e-4;
    hi = interiorSpan - 1e-4;
  }

  const loRes = evalRay(lo);
  const increasing = !loRes || loRes.areaAM2 <= (evalRay(hi)?.areaAM2 ?? totalArea);
  for (let iter = 0; iter < 50; iter++) {
    const mid = (lo + hi) / 2;
    const r = evalRay(mid);
    if (!r) break;
    const goRight = increasing ? r.areaAM2 < target : r.areaAM2 > target;
    if (goRight) lo = mid;
    else hi = mid;
  }

  const finalAlpha = (lo + hi) / 2;
  const finalRes = evalRay(finalAlpha);
  if (!finalRes) return null;
  return {...finalRes, angleFromNextDeg: radToDeg(finalAlpha)};
}



