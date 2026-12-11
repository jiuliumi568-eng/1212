export interface PlaneRectZoneOrigin {
  zone: number;
  label: string;
  lat0Deg: number;
  lon0Deg: number;
}

// Japan Plane Rectangular Coordinate System (JGD2011) Zone Origins (1..19)
// Source: Geospatial Information Authority of Japan (国土地理院)
export const JAPAN_ZONE_ORIGINS: PlaneRectZoneOrigin[] = [
  {zone: 1, label: '第1系 (長崎・鹿児島南)', lat0Deg: 33.0, lon0Deg: 129.5},
  {zone: 2, label: '第2系 (福岡・佐賀・熊本・大分・宮崎・鹿児島)', lat0Deg: 33.0, lon0Deg: 131.0},
  {zone: 3, label: '第3系 (山口・島根・広島)', lat0Deg: 36.0, lon0Deg: 132 + 1 / 6},
  {zone: 4, label: '第4系 (香川・愛媛・徳島・高知)', lat0Deg: 33.0, lon0Deg: 133.5},
  {zone: 5, label: '第5系 (兵庫・鳥取・岡山)', lat0Deg: 36.0, lon0Deg: 134 + 1 / 3},
  {zone: 6, label: '第6系 (京都・大阪・福井・滋賀・三重・奈良・和歌山)', lat0Deg: 36.0, lon0Deg: 136.0},
  {zone: 7, label: '第7系 (石川・富山・岐阜・愛知)', lat0Deg: 36.0, lon0Deg: 137 + 1 / 6},
  {zone: 8, label: '第8系 (新潟・長野・山梨・静岡)', lat0Deg: 36.0, lon0Deg: 138.5},
  {zone: 9, label: '第9系 (東京・福島・栃木・茨城・埼玉・千葉・群馬・神奈川)', lat0Deg: 36.0, lon0Deg: 139 + 50 / 60},
  {zone: 10, label: '第10系 (青森・秋田・山形・岩手・宮城)', lat0Deg: 40.0, lon0Deg: 140 + 50 / 60},
  {zone: 11, label: '第11系 (北海道西: 小樽・函館)', lat0Deg: 44.0, lon0Deg: 140.25},
  {zone: 12, label: '第12系 (北海道中: 札幌・旭川)', lat0Deg: 44.0, lon0Deg: 142.25},
  {zone: 13, label: '第13系 (北海道東: 北見・帯広・釧路)', lat0Deg: 44.0, lon0Deg: 144.25},
  {zone: 14, label: '第14系 (東京都小笠原)', lat0Deg: 26.0, lon0Deg: 142.0},
  {zone: 15, label: '第15系 (沖縄本島)', lat0Deg: 26.0, lon0Deg: 127.5},
  {zone: 16, label: '第16系 (沖縄先島諸島)', lat0Deg: 26.0, lon0Deg: 124.0},
  {zone: 17, label: '第17系 (沖縄大東諸島)', lat0Deg: 26.0, lon0Deg: 131.0},
  {zone: 18, label: '第18系 (沖ノ鳥島)', lat0Deg: 20.0, lon0Deg: 136.0},
  {zone: 19, label: '第19系 (南鳥島)', lat0Deg: 26.0, lon0Deg: 154.0},
];

// GRS80 Ellipsoid constants
const A = 6378137.0;
const INV_F = 298.257222101;
const F = 1 / INV_F;
const M0 = 0.9999;
const N = F / (2 - F);

const n2 = N * N;
const n3 = n2 * N;
const n4 = n3 * N;
const n5 = n4 * N;

// Meridian arc coefficients
const A0 = 1 + n2 / 4 + n4 / 64;
const A1 = -(3 / 2) * (N - n3 / 8 - n5 / 64);
const A2 = (15 / 16) * (n2 - n4 / 4);
const A3 = -(35 / 48) * (n3 - (5 / 16) * n5);
const A4 = (315 / 512) * n4;
const A5 = -(693 / 1280) * n5;
const A_BAR = (A / (1 + N)) * A0;

// Inverse Gauss-Krüger beta coefficients
const B1 = (1 / 2) * N - (2 / 3) * n2 + (37 / 96) * n3 - (1 / 360) * n4 - (81 / 512) * n5;
const B2 = (1 / 48) * n2 + (1 / 15) * n3 - (437 / 1440) * n4 + (46 / 105) * n5;
const B3 = (17 / 480) * n3 - (37 / 840) * n4 - (209 / 4480) * n5;
const B4 = (4397 / 161280) * n4 - (11 / 504) * n5;
const B5 = (4583 / 161280) * n5;

// Geographic to Rectifying latitude delta coefficients
const D1 = 2 * N - (2 / 3) * n2 - 2 * n3 + (116 / 45) * n4 + (26 / 45) * n5;
const D2 = (7 / 3) * n2 - (8 / 5) * n3 - (227 / 45) * n4 + (2704 / 315) * n5;
const D3 = (56 / 15) * n3 - (136 / 35) * n4 - (1262 / 105) * n5;
const D4 = (4279 / 630) * n4 - (332 / 35) * n5;
const D5 = (4174 / 315) * n5;

function atanh(x: number): number {
  return 0.5 * Math.log((1 + x) / (1 - x));
}

function meridianArc(latRad: number): number {
  return (
    (A / (1 + N)) *
    (A0 * latRad +
      A1 * Math.sin(2 * latRad) +
      A2 * Math.sin(4 * latRad) +
      A3 * Math.sin(6 * latRad) +
      A4 * Math.sin(8 * latRad) +
      A5 * Math.sin(10 * latRad))
  );
}

/**
 * Converts Japanese Plane Rectangular Coordinates (X=North, Y=East in meters)
 * into WGS84/JGD2011 Latitude & Longitude (degrees).
 */
export function planeRectToLatLon(
  xNorth: number,
  yEast: number,
  zone: number
): {lat: number; lon: number} {
  const origin = JAPAN_ZONE_ORIGINS.find((z) => z.zone === zone) ?? JAPAN_ZONE_ORIGINS[1];
  const lat0Rad = (origin.lat0Deg * Math.PI) / 180;
  const lon0Rad = (origin.lon0Deg * Math.PI) / 180;

  const s0 = meridianArc(lat0Rad);
  const xi = (xNorth + M0 * s0) / (M0 * A_BAR);
  const eta = yEast / (M0 * A_BAR);

  let xiPrime = xi;
  let etaPrime = eta;
  const betas = [0, B1, B2, B3, B4, B5];
  for (let j = 1; j <= 5; j++) {
    xiPrime -= betas[j] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta);
    etaPrime -= betas[j] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta);
  }

  const chi = Math.asin(Math.sin(xiPrime) / Math.cosh(etaPrime));
  const latRad =
    chi +
    D1 * Math.sin(2 * chi) +
    D2 * Math.sin(4 * chi) +
    D3 * Math.sin(6 * chi) +
    D4 * Math.sin(8 * chi) +
    D5 * Math.sin(10 * chi);

  const dLon = Math.atan(Math.sinh(etaPrime) / Math.cos(xiPrime));
  const lonRad = lon0Rad + dLon;

  return {
    lat: (latRad * 180) / Math.PI,
    lon: (lonRad * 180) / Math.PI,
  };
}

/**
 * Converts WGS84/JGD2011 Latitude & Longitude (degrees)
 * into Japanese Plane Rectangular Coordinates (X=North, Y=East in meters).
 */
export function latLonToPlaneRect(
  latDeg: number,
  lonDeg: number,
  zone: number
): {x: number; y: number} {
  const origin = JAPAN_ZONE_ORIGINS.find((z) => z.zone === zone) ?? JAPAN_ZONE_ORIGINS[1];
  const lat0Rad = (origin.lat0Deg * Math.PI) / 180;
  const lon0Rad = (origin.lon0Deg * Math.PI) / 180;

  const latRad = (latDeg * Math.PI) / 180;
  const lonRad = (lonDeg * Math.PI) / 180;
  const dLon = lonRad - lon0Rad;

  const t = Math.sinh(
    atanh(Math.sin(latRad)) -
      ((2 * Math.sqrt(N)) / (1 + N)) * atanh(((2 * Math.sqrt(N)) / (1 + N)) * Math.sin(latRad))
  );
  const tBar = Math.sqrt(1 + t * t);

  const xiPrime = Math.atan2(t, Math.cos(dLon));
  const etaPrime = atanh(Math.sin(dLon) / Math.sqrt(tBar * tBar + Math.cos(dLon) * Math.cos(dLon) - 1 + 1));
  const sinDlonOver = Math.sin(dLon) / Math.hypot(t, Math.cos(dLon));
  const etaP = Math.asinh(sinDlonOver);

  // Alpha coefficients
  const alpha1 = (1 / 2) * N - (2 / 3) * n2 + (5 / 16) * n3 + (41 / 180) * n4;
  const alpha2 = (13 / 48) * n2 - (3 / 5) * n3 + (557 / 1440) * n4;
  const alpha3 = (61 / 240) * n3 - (103 / 140) * n4;
  const alpha4 = (49561 / 161280) * n4;
  const alphas = [0, alpha1, alpha2, alpha3, alpha4];

  let xi = xiPrime;
  let eta = etaP;
  for (let j = 1; j <= 4; j++) {
    xi += alphas[j] * Math.sin(2 * j * xiPrime) * Math.cosh(2 * j * etaP);
    eta += alphas[j] * Math.cos(2 * j * xiPrime) * Math.sinh(2 * j * etaP);
  }
  void etaPrime;

  const s0 = meridianArc(lat0Rad);
  const x = M0 * A_BAR * xi - M0 * s0;
  const y = M0 * A_BAR * eta;
  return {x, y};
}

export function latLonToTile(latDeg: number, lonDeg: number, zoom: number): {tx: number; ty: number} {
  const n = Math.pow(2, zoom);
  const tx = Math.floor(((lonDeg + 180) / 360) * n);
  const latRad = (latDeg * Math.PI) / 180;
  const ty = Math.floor(
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n
  );
  return {tx, ty};
}

export function tileToLatLon(tx: number, ty: number, zoom: number): {lat: number; lon: number} {
  const n = Math.pow(2, zoom);
  const lon = (tx / n) * 360 - 180;
  const latRad = Math.atan(Math.sinh(Math.PI * (1 - (2 * ty) / n)));
  const lat = (latRad * 180) / Math.PI;
  return {lat, lon};
}

/**
 * Computes exact Japan Plane Rectangular (Gauss-Krüger) projection scale factor
 * at given (X=North, Y=East) in JGD2011 zone.
 */
export function calcPlaneRectScaleFactor(
  xNorth: number,
  yEast: number,
  zone: number
): number {
  const {lat} = planeRectToLatLon(xNorth, yEast, zone);
  const latRad = (lat * Math.PI) / 180;
  const e2 = F * (2 - F);
  const sinLat = Math.sin(latRad);
  const denom = 1 - e2 * sinLat * sinLat;
  // Gaussian mean radius squared Rm * Rn
  const r2 = (A * A * (1 - e2)) / (denom * denom);
  const y2Over2R2 = (yEast * yEast) / (2 * r2);
  const m = M0 * (1 + y2Over2R2 + (y2Over2R2 * y2Over2R2) / 6);
  return Number(m.toFixed(6));
}
