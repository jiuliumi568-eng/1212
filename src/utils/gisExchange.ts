import {FetchSource, FileSource, PMTiles, TileType} from 'pmtiles';
import {VectorTile} from '@mapbox/vector-tile';
import {PbfReader} from 'pbf';
import {
  CsvCoordMode,
  GisFeatureCoord,
  GisFeatureItem,
  GisLayer,
  GisLayerBounds,
  PointType,
  SurveyPoint,
} from '../types/survey';
import {latLonToPlaneRect, planeRectToLatLon} from './japanGeo';

const GIS_PALETTE = [
  '#0284C7', // Sky Blue
  '#059669', // Emerald
  '#D97706', // Amber
  '#7C3AED', // Violet
  '#DC2626', // Crimson
  '#0D9488', // Teal
];

export function pickNextGisColor(existingCount: number): string {
  return GIS_PALETTE[existingCount % GIS_PALETTE.length];
}

function splitCsvRow(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function toPropRecord(raw: unknown): Record<string, string | number | boolean | null> {
  const out: Record<string, string | number | boolean | null> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (
      typeof v === 'string' ||
      typeof v === 'number' ||
      typeof v === 'boolean' ||
      v === null
    ) {
      out[k] = v;
    } else if (v !== undefined) {
      out[k] = JSON.stringify(v);
    }
  }
  return out;
}

function pickFeatureName(
  props: Record<string, string | number | boolean | null>,
  fallback: string,
  featureId?: string | number
): string {
  const keys = [
    'name',
    'Name',
    'NAME',
    '点名',
    '名称',
    '測点名',
    '基準点名',
    'title',
    'label',
    'pt_name',
    'point_name',
    'id',
    'ID',
    'code',
    'CODE',
  ];
  for (const k of keys) {
    const v = props[k];
    if (v !== undefined && v !== null && String(v).trim() !== '') {
      return String(v).trim();
    }
  }
  if (featureId !== undefined && featureId !== null && String(featureId).trim() !== '') {
    return String(featureId).trim();
  }
  return fallback;
}

function normalizeHeaderKey(raw: string): string {
  return raw
    .replace(/[\u3000\s_]+/g, '')
    .replace(/[（）()]/g, (ch) => (ch === '（' ? '(' : ch === '）' ? ')' : ch))
    .replace(/[Ａ-Ｚａ-ｚ０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .toLowerCase();
}

function parseFiniteNum(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (typeof raw === 'string') {
    const t = raw.trim().replace(/,/g, '');
    if (!t) return null;
    const n = Number(t);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function isTransformedKey(norm: string): boolean {
  return norm.includes('変換後') || norm.includes('補正後') || norm.includes('transformed');
}

function isBeforeTransformKey(norm: string): boolean {
  return norm.includes('変換前') || norm.includes('補正前') || norm.includes('original');
}

function pickPropNumberByPatterns(
  props: Record<string, string | number | boolean | null>,
  patterns: RegExp[],
  requireTransformed: boolean
): number | null {
  for (const [k, v] of Object.entries(props)) {
    const norm = normalizeHeaderKey(k);
    if (requireTransformed && !isTransformedKey(norm)) continue;
    if (!requireTransformed && isBeforeTransformKey(norm)) continue;
    const stripped = norm.replace(/変換後|変換前|補正後|補正前|transformed|original/g, '');
    if (patterns.some((re) => re.test(norm) || re.test(stripped))) {
      const n = parseFiniteNum(v);
      if (n !== null) return n;
    }
  }
  return null;
}

function pickFeatureElevation(
  props: Record<string, string | number | boolean | null>,
  rawZ?: number
): number {
  const transformedZ = pickPropNumberByPatterns(
    props,
    [/^(z|z座標|h|標高|地盤高|elev|elevation|alt|altitude)(\(.*\))?$/],
    true
  );
  if (transformedZ !== null) return transformedZ;
  if (typeof rawZ === 'number' && Number.isFinite(rawZ)) return rawZ;
  const keys = ['z', 'Z', 'elev', 'elevation', 'alt', 'altitude', 'h', 'H', '標高', '地盤高'];
  for (const k of keys) {
    const v = props[k];
    const n = parseFiniteNum(v);
    if (n !== null) return n;
  }
  return 0;
}

function computeAnchor(
  geomType: 'Point' | 'LineString' | 'Polygon',
  coords: GisFeatureCoord[]
): GisFeatureCoord {
  if (coords.length === 0) return {x: 0, y: 0, z: 0};
  if (geomType === 'Point' || coords.length === 1) return coords[0];
  if (geomType === 'LineString') {
    return coords[Math.floor(coords.length / 2)];
  }
  // Polygon centroid (simple average excluding closing duplicate if present)
  const last = coords[coords.length - 1];
  const count =
    coords.length > 2 &&
    Math.abs(coords[0].x - last.x) < 1e-6 &&
    Math.abs(coords[0].y - last.y) < 1e-6
      ? coords.length - 1
      : coords.length;
  let sx = 0;
  let sy = 0;
  let sz = 0;
  let sLat = 0;
  let sLon = 0;
  let hasLatLon = true;
  for (let i = 0; i < count; i++) {
    sx += coords[i].x;
    sy += coords[i].y;
    sz += coords[i].z;
    if (coords[i].lat !== undefined && coords[i].lon !== undefined) {
      sLat += coords[i].lat!;
      sLon += coords[i].lon!;
    } else {
      hasLatLon = false;
    }
  }
  return {
    x: sx / count,
    y: sy / count,
    z: sz / count,
    lat: hasLatLon ? sLat / count : undefined,
    lon: hasLatLon ? sLon / count : undefined,
  };
}

export function computeBoundsFromFeatures(features: GisFeatureItem[]): GisLayerBounds | undefined {
  if (features.length === 0) return undefined;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLon = Infinity;
  let maxLon = -Infinity;
  let hasGeo = false;

  for (const f of features) {
    for (const c of f.coords) {
      if (!Number.isFinite(c.x) || !Number.isFinite(c.y)) continue;
      if (c.x < minX) minX = c.x;
      if (c.x > maxX) maxX = c.x;
      if (c.y < minY) minY = c.y;
      if (c.y > maxY) maxY = c.y;
      if (c.lat !== undefined && c.lon !== undefined) {
        hasGeo = true;
        if (c.lat < minLat) minLat = c.lat;
        if (c.lat > maxLat) maxLat = c.lat;
        if (c.lon < minLon) minLon = c.lon;
        if (c.lon > maxLon) maxLon = c.lon;
      }
    }
  }

  if (!Number.isFinite(minX)) return undefined;
  return {
    minX,
    maxX,
    minY,
    maxY,
    ...(hasGeo ? {minLat, maxLat, minLon, maxLon} : {}),
  };
}

function convertGeoCoord(
  rawCoord: unknown,
  zone: number,
  fallbackZ: number
): GisFeatureCoord | null {
  if (!Array.isArray(rawCoord) || rawCoord.length < 2) return null;
  const c0 = Number(rawCoord[0]);
  const c1 = Number(rawCoord[1]);
  const rawZ = rawCoord.length >= 3 ? Number(rawCoord[2]) : undefined;
  const z = rawZ !== undefined && Number.isFinite(rawZ) ? rawZ : fallbackZ;
  if (!Number.isFinite(c0) || !Number.isFinite(c1)) return null;

  // Standard GeoJSON is [lon, lat]; if outside [-180..180, -90..90], treat as projected [Y_east, X_north]
  if (Math.abs(c0) <= 180 && Math.abs(c1) <= 90) {
    const pr = latLonToPlaneRect(c1, c0, zone);
    return {
      x: Number(pr.x.toFixed(4)),
      y: Number(pr.y.toFixed(4)),
      z: Number(z.toFixed(4)),
      lat: c1,
      lon: c0,
    };
  }
  const geo = planeRectToLatLon(c1, c0, zone);
  return {
    x: Number(c1.toFixed(4)),
    y: Number(c0.toFixed(4)),
    z: Number(z.toFixed(4)),
    lat: geo.lat,
    lon: geo.lon,
    fromPlaneRect: true,
  };
}

function applyTransformedPointProps(
  coord: GisFeatureCoord,
  props: Record<string, string | number | boolean | null>,
  zone: number
): GisFeatureCoord {
  const tX = pickPropNumberByPatterns(
    props,
    [/^(x|x座標|north|northing|北)(\(.*\))?$/],
    true
  );
  const tY = pickPropNumberByPatterns(
    props,
    [/^(y|y座標|east|easting|東)(\(.*\))?$/],
    true
  );
  const tLat = pickPropNumberByPatterns(
    props,
    [/^(緯度|latitude|lat|ido)(\(.*\))?$/],
    true
  );
  const tLon = pickPropNumberByPatterns(
    props,
    [/^(経度|longitude|lon|lng|long|keido)(\(.*\))?$/],
    true
  );
  const tZ = pickPropNumberByPatterns(
    props,
    [/^(z|z座標|h|標高|地盤高|elev|elevation|alt|altitude)(\(.*\))?$/],
    true
  );
  const nextZ = tZ !== null ? Number(tZ.toFixed(4)) : coord.z;

  if (tX !== null && tY !== null) {
    if (tX >= 20 && tX <= 46 && tY >= 122 && tY <= 155) {
      const pr = latLonToPlaneRect(tX, tY, zone);
      return {
        x: Number(pr.x.toFixed(4)),
        y: Number(pr.y.toFixed(4)),
        z: nextZ,
        lat: tX,
        lon: tY,
        usedTransformed: true,
      };
    }
    const geo = planeRectToLatLon(tX, tY, zone);
    return {
      x: Number(tX.toFixed(4)),
      y: Number(tY.toFixed(4)),
      z: nextZ,
      lat: tLat ?? geo.lat,
      lon: tLon ?? geo.lon,
      fromPlaneRect: true,
      usedTransformed: true,
    };
  }

  if (tLat !== null && tLon !== null && Math.abs(tLat) <= 90 && Math.abs(tLon) <= 180) {
    const pr = latLonToPlaneRect(tLat, tLon, zone);
    return {
      x: Number(pr.x.toFixed(4)),
      y: Number(pr.y.toFixed(4)),
      z: nextZ,
      lat: tLat,
      lon: tLon,
      usedTransformed: true,
    };
  }

  if (tZ !== null) {
    return {...coord, z: nextZ, usedTransformed: true};
  }
  return coord;
}

interface RawGeoJsonGeometry {
  type?: string;
  coordinates?: unknown;
  geometries?: RawGeoJsonGeometry[];
}

function flattenGeometry(
  geom: RawGeoJsonGeometry | null | undefined,
  layerId: string,
  baseName: string,
  code: string | undefined,
  props: Record<string, string | number | boolean | null>,
  zone: number,
  seqRef: {n: number}
): GisFeatureItem[] {
  if (!geom || typeof geom.type !== 'string') return [];
  const fallbackZ = pickFeatureElevation(props);

  const pushFeature = (
    geometryType: 'Point' | 'LineString' | 'Polygon',
    coords: GisFeatureCoord[],
    suffix = ''
  ): GisFeatureItem[] => {
    if (coords.length === 0) return [];
    seqRef.n += 1;
    const itemId = `${layerId}_f_${seqRef.n}`;
    return [
      {
        id: itemId,
        layerId,
        name: suffix ? `${baseName}${suffix}` : baseName,
        code,
        geometryType,
        coords,
        anchor: computeAnchor(geometryType, coords),
        properties: props,
      },
    ];
  };

  switch (geom.type) {
    case 'Point': {
      const c = convertGeoCoord(geom.coordinates, zone, fallbackZ);
      return c ? pushFeature('Point', [applyTransformedPointProps(c, props, zone)]) : [];
    }
    case 'MultiPoint': {
      const list = Array.isArray(geom.coordinates) ? geom.coordinates : [];
      return list.flatMap((raw, i) => {
        const c = convertGeoCoord(raw, zone, fallbackZ);
        return c
          ? pushFeature(
              'Point',
              [list.length === 1 ? applyTransformedPointProps(c, props, zone) : c],
              list.length > 1 ? `_${i + 1}` : ''
            )
          : [];
      });
    }
    case 'LineString': {
      const list = Array.isArray(geom.coordinates) ? geom.coordinates : [];
      const coords = list
        .map((r) => convertGeoCoord(r, zone, fallbackZ))
        .filter((c): c is GisFeatureCoord => !!c);
      return coords.length >= 2 ? pushFeature('LineString', coords) : [];
    }
    case 'MultiLineString': {
      const parts = Array.isArray(geom.coordinates) ? geom.coordinates : [];
      return parts.flatMap((part, idx) => {
        const arr = Array.isArray(part) ? part : [];
        const coords = arr
          .map((r) => convertGeoCoord(r, zone, fallbackZ))
          .filter((c): c is GisFeatureCoord => !!c);
        return coords.length >= 2
          ? pushFeature('LineString', coords, parts.length > 1 ? `_${idx + 1}` : '')
          : [];
      });
    }
    case 'Polygon': {
      const rings = Array.isArray(geom.coordinates) ? geom.coordinates : [];
      const outer = Array.isArray(rings[0]) ? rings[0] : [];
      const coords = outer
        .map((r) => convertGeoCoord(r, zone, fallbackZ))
        .filter((c): c is GisFeatureCoord => !!c);
      return coords.length >= 3 ? pushFeature('Polygon', coords) : [];
    }
    case 'MultiPolygon': {
      const polys = Array.isArray(geom.coordinates) ? geom.coordinates : [];
      return polys.flatMap((rings, idx) => {
        const outer = Array.isArray(rings) && Array.isArray(rings[0]) ? rings[0] : [];
        const coords = outer
          .map((r) => convertGeoCoord(r, zone, fallbackZ))
          .filter((c): c is GisFeatureCoord => !!c);
        return coords.length >= 3
          ? pushFeature('Polygon', coords, polys.length > 1 ? `_${idx + 1}` : '')
          : [];
      });
    }
    case 'GeometryCollection': {
      const geoms = Array.isArray(geom.geometries) ? geom.geometries : [];
      return geoms.flatMap((g, idx) =>
        flattenGeometry(
          g,
          layerId,
          geoms.length > 1 ? `${baseName}_${idx + 1}` : baseName,
          code,
          props,
          zone,
          seqRef
        )
      );
    }
    default:
      return [];
  }
}

export function parseGeoJsonToGisLayer(
  fileName: string,
  text: string,
  zone: number,
  color?: string
): GisLayer {
  const clean = text.replace(/^\uFEFF/, '').trim();
  const parsed = JSON.parse(clean) as {
    type?: string;
    features?: Array<{
      id?: string | number;
      properties?: unknown;
      geometry?: RawGeoJsonGeometry | null;
    }>;
    id?: string | number;
    properties?: unknown;
    geometry?: RawGeoJsonGeometry | null;
  } & RawGeoJsonGeometry;

  const layerId = `gis_gj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const rawFeatures =
    parsed.type === 'FeatureCollection' && Array.isArray(parsed.features)
      ? parsed.features
      : parsed.type === 'Feature'
      ? [parsed]
      : [{properties: {}, geometry: parsed as RawGeoJsonGeometry}];

  const items: GisFeatureItem[] = [];
  const seqRef = {n: 0};

  rawFeatures.forEach((feat, idx) => {
    const props = toPropRecord(feat.properties);
    const name = pickFeatureName(props, `GIS-${idx + 1}`, feat.id);
    const codeVal = props.code ?? props['コード'] ?? props['種別'] ?? props.category ?? props.type;
    const code = codeVal !== undefined && codeVal !== null ? String(codeVal) : undefined;
    const extracted = flattenGeometry(feat.geometry, layerId, name, code, props, zone, seqRef);
    items.push(...extracted);
  });

  if (items.length === 0) {
    throw new Error('GeoJSON内に有効な地物（Point / LineString / Polygon）が見つかりませんでした');
  }

  const transformedCount = items.filter((it) => it.anchor.usedTransformed).length;

  return {
    id: layerId,
    name: fileName.replace(/\.(geo)?json$/i, ''),
    kind: 'geojson',
    visible: true,
    opacity: 0.9,
    color: color ?? pickNextGisColor(0),
    createdAt: new Date().toISOString(),
    bounds: computeBoundsFromFeatures(items),
    features: items,
    transformedCount,
  };
}

export function parseCsvToGisLayer(
  fileName: string,
  text: string,
  zone: number,
  coordMode: CsvCoordMode = 'auto',
  color?: string
): {layer: GisLayer; detectedMode: 'wgs84' | 'plane_rect'; transformedCount: number} {
  const lines = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'));

  if (lines.length === 0) {
    throw new Error('CSVファイルにデータ行がありません');
  }

  const delimiter = lines[0].includes('\t') ? '\t' : ',';
  const rows = lines.map((l) => splitCsvRow(l, delimiter));
  const firstRow = rows[0];
  const normHeaders = firstRow.map((h) => normalizeHeaderKey(h));

  const headerLooksText = firstRow.some(
    (cell) =>
      /[a-zA-Z\u3040-\u30ff\u4e00-\u9faf]/.test(cell) &&
      Number.isNaN(Number(cell))
  );

  const findColExactOrIncludes = (
    patterns: RegExp[],
    mode: 'transformed' | 'non_before' | 'any'
  ): number => {
    if (!headerLooksText) return -1;
    for (let i = 0; i < normHeaders.length; i++) {
      const h = normHeaders[i];
      if (mode === 'transformed' && !isTransformedKey(h)) continue;
      if (mode === 'non_before' && (isBeforeTransformKey(h) || isTransformedKey(h))) continue;
      const stripped = h.replace(/変換後|変換前|補正後|補正前|transformed|original/g, '');
      if (patterns.some((re) => re.test(h) || re.test(stripped))) {
        return i;
      }
    }
    return -1;
  };

  const findGeneralCol = (candidates: string[]): number => {
    if (!headerLooksText) return -1;
    const nonBefore = normHeaders.findIndex(
      (h) => !isBeforeTransformKey(h) && candidates.some((c) => h === c || h.includes(c))
    );
    if (nonBefore >= 0) return nonBefore;
    return normHeaders.findIndex((h) => candidates.some((c) => h === c || h.includes(c)));
  };

  let nameCol = findGeneralCol(['点名', '名称', '測点名', 'name', 'point', 'pt', 'label', 'title', 'id', 'no']);
  const codeCol = findGeneralCol(['コード', 'code', '種別', 'type', 'category', '備考', 'note']);

  const latPatterns = [/^(緯度|latitude|lat|ido)(\(.*\))?$/, /緯度|latitude/];
  const lonPatterns = [/^(経度|longitude|lon|lng|long|keido)(\(.*\))?$/, /経度|longitude/];
  const xPatterns = [/^(x|x座標|x\(北\)|north|northing|北)(\(.*\))?$/, /^x座標/, /north/];
  const yPatterns = [/^(y|y座標|y\(東\)|east|easting|東)(\(.*\))?$/, /^y座標/, /east/];
  const zPatterns = [/^(z|z座標|h|標高|地盤高|elev|elevation|alt|altitude)(\(.*\))?$/, /標高|地盤高|elev/];

  // Prioritize 変換後 (transformed) columns explicitly
  const afterLatCol = findColExactOrIncludes(latPatterns, 'transformed');
  const afterLonCol = findColExactOrIncludes(lonPatterns, 'transformed');
  const afterXCol = findColExactOrIncludes(xPatterns, 'transformed');
  const afterYCol = findColExactOrIncludes(yPatterns, 'transformed');
  const afterZCol = findColExactOrIncludes(zPatterns, 'transformed');

  // Fallback original / standard columns (preferring non-変換前 over 変換前)
  let latCol = findColExactOrIncludes(latPatterns, 'non_before');
  if (latCol < 0) latCol = findColExactOrIncludes(latPatterns, 'any');
  let lonCol = findColExactOrIncludes(lonPatterns, 'non_before');
  if (lonCol < 0) lonCol = findColExactOrIncludes(lonPatterns, 'any');
  let xCol = findColExactOrIncludes(xPatterns, 'non_before');
  if (xCol < 0) xCol = findColExactOrIncludes(xPatterns, 'any');
  let yCol = findColExactOrIncludes(yPatterns, 'non_before');
  if (yCol < 0) yCol = findColExactOrIncludes(yPatterns, 'any');
  let zCol = findColExactOrIncludes(zPatterns, 'non_before');
  if (zCol < 0) zCol = findColExactOrIncludes(zPatterns, 'any');

  const dataRows = headerLooksText ? rows.slice(1) : rows;
  const headers = headerLooksText
    ? firstRow
    : firstRow.map((_, idx) => `col_${idx + 1}`);

  if (dataRows.length === 0) {
    throw new Error('CSVファイルに座標データ行がありません');
  }

  // Heuristic fallback when header names are generic or missing
  if (
    afterLatCol < 0 &&
    afterLonCol < 0 &&
    afterXCol < 0 &&
    afterYCol < 0 &&
    latCol < 0 &&
    lonCol < 0 &&
    xCol < 0 &&
    yCol < 0
  ) {
    const sample = dataRows[0];
    const numIndices = sample
      .map((v, idx) => ({idx, num: parseFloat(v)}))
      .filter((item) => Number.isFinite(item.num));

    if (numIndices.length < 2) {
      throw new Error('CSVから座標列を認識できませんでした');
    }
    if (nameCol < 0 && numIndices[0].idx > 0) {
      nameCol = 0;
    }
    const cA = numIndices[0];
    const cB = numIndices[1];
    const aIsLat = cA.num >= 20 && cA.num <= 46;
    const bIsLon = cB.num >= 122 && cB.num <= 155;
    const aIsLon = cA.num >= 122 && cA.num <= 155;
    const bIsLat = cB.num >= 20 && cB.num <= 46;

    if (coordMode === 'wgs84' || (coordMode === 'auto' && ((aIsLat && bIsLon) || (aIsLon && bIsLat)))) {
      if (aIsLon && bIsLat && !(aIsLat && bIsLon)) {
        lonCol = cA.idx;
        latCol = cB.idx;
      } else {
        latCol = cA.idx;
        lonCol = cB.idx;
      }
    } else {
      xCol = cA.idx;
      yCol = cB.idx;
    }
    if (zCol < 0 && numIndices.length >= 3) {
      zCol = numIndices[2].idx;
    }
  }

  const layerId = `gis_csv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const items: GisFeatureItem[] = [];
  let usedWgs84Count = 0;
  let usedPlaneRectCount = 0;
  let transformedCount = 0;

  const buildLatLonCoord = (
    latVal: number,
    lonVal: number,
    zVal: number,
    usedTransformed: boolean
  ): GisFeatureCoord | null => {
    let lat = latVal;
    let lon = lonVal;
    if (lat > 90 && lon <= 90) {
      const tmp = lat;
      lat = lon;
      lon = tmp;
    }
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
    const pr = latLonToPlaneRect(lat, lon, zone);
    usedWgs84Count += 1;
    return {
      x: Number(pr.x.toFixed(4)),
      y: Number(pr.y.toFixed(4)),
      z: Number(zVal.toFixed(4)),
      lat,
      lon,
      usedTransformed,
    };
  };

  const buildPlaneRectCoord = (
    xVal: number,
    yVal: number,
    zVal: number,
    usedTransformed: boolean,
    explicitLat?: number | null,
    explicitLon?: number | null
  ): GisFeatureCoord => {
    const geo = planeRectToLatLon(xVal, yVal, zone);
    usedPlaneRectCount += 1;
    return {
      x: Number(xVal.toFixed(4)),
      y: Number(yVal.toFixed(4)),
      z: Number(zVal.toFixed(4)),
      lat: explicitLat ?? geo.lat,
      lon: explicitLon ?? geo.lon,
      fromPlaneRect: true,
      usedTransformed,
    };
  };

  dataRows.forEach((cols, rowIdx) => {
    const props: Record<string, string | number | boolean | null> = {};
    cols.forEach((val, ci) => {
      const hName = headers[ci] || `col_${ci + 1}`;
      const num = parseFloat(val);
      props[hName] = val !== '' && !Number.isNaN(num) && /^-?\d+(\.\d+)?$/.test(val) ? num : val;
    });

    const rawName =
      nameCol >= 0 && cols[nameCol] ? cols[nameCol].trim() : `CSV-${rowIdx + 1}`;
    const rawCode = codeCol >= 0 && cols[codeCol] ? cols[codeCol].trim() : 'GIS-CSV';

    const afterZ = afterZCol >= 0 ? parseFiniteNum(cols[afterZCol]) : null;
    const baseZ = zCol >= 0 ? parseFiniteNum(cols[zCol]) : null;
    const z = afterZ ?? baseZ ?? 0;

    const aLat = afterLatCol >= 0 ? parseFiniteNum(cols[afterLatCol]) : null;
    const aLon = afterLonCol >= 0 ? parseFiniteNum(cols[afterLonCol]) : null;
    const aX = afterXCol >= 0 ? parseFiniteNum(cols[afterXCol]) : null;
    const aY = afterYCol >= 0 ? parseFiniteNum(cols[afterYCol]) : null;

    let coord: GisFeatureCoord | null = null;

    // 1) Prefer 変換後 coordinates whenever available on this row
    if (coordMode === 'wgs84' && aLat !== null && aLon !== null) {
      coord = buildLatLonCoord(aLat, aLon, z, true);
    } else if (coordMode === 'plane_rect' && aX !== null && aY !== null) {
      coord = buildPlaneRectCoord(aX, aY, z, true, aLat, aLon);
    } else if (aX !== null && aY !== null) {
      // Auto mode with 変換後X/Y: detect if actually WGS84 lat/lon or Plane Rect
      if (aX >= 20 && aX <= 46 && aY >= 122 && aY <= 155) {
        coord = buildLatLonCoord(aX, aY, z, true);
      } else if (aY >= 20 && aY <= 46 && aX >= 122 && aX <= 155) {
        coord = buildLatLonCoord(aY, aX, z, true);
      } else {
        coord = buildPlaneRectCoord(aX, aY, z, true, aLat, aLon);
      }
    } else if (aLat !== null && aLon !== null) {
      coord = buildLatLonCoord(aLat, aLon, z, true);
    }

    // 2) Fallback to standard/non-transformed columns if no 変換後 values on this row
    if (!coord) {
      const sLat = latCol >= 0 ? parseFiniteNum(cols[latCol]) : null;
      const sLon = lonCol >= 0 ? parseFiniteNum(cols[lonCol]) : null;
      const sX = xCol >= 0 ? parseFiniteNum(cols[xCol]) : null;
      const sY = yCol >= 0 ? parseFiniteNum(cols[yCol]) : null;

      if (coordMode === 'wgs84') {
        const lat = sLat ?? sY ?? parseFiniteNum(cols[1]);
        const lon = sLon ?? sX ?? parseFiniteNum(cols[2]);
        if (lat !== null && lon !== null) {
          coord = buildLatLonCoord(lat, lon, z, afterZ !== null);
        }
      } else if (coordMode === 'plane_rect') {
        const x = sX ?? sLat ?? parseFiniteNum(cols[1]);
        const y = sY ?? sLon ?? parseFiniteNum(cols[2]);
        if (x !== null && y !== null) {
          coord = buildPlaneRectCoord(x, y, z, afterZ !== null);
        }
      } else if (sLat !== null && sLon !== null) {
        coord = buildLatLonCoord(sLat, sLon, z, afterZ !== null);
      } else if (sX !== null && sY !== null) {
        if (sX >= 20 && sX <= 46 && sY >= 122 && sY <= 155) {
          coord = buildLatLonCoord(sX, sY, z, afterZ !== null);
        } else if (sY >= 20 && sY <= 46 && sX >= 122 && sX <= 155) {
          coord = buildLatLonCoord(sY, sX, z, afterZ !== null);
        } else {
          coord = buildPlaneRectCoord(sX, sY, z, afterZ !== null);
        }
      }
    }

    if (!coord) return;
    if (coord.usedTransformed) transformedCount += 1;

    items.push({
      id: `${layerId}_r_${rowIdx}`,
      layerId,
      name: rawName,
      code: rawCode,
      geometryType: 'Point',
      coords: [coord],
      anchor: coord,
      properties: props,
    });
  });

  if (items.length === 0) {
    throw new Error('有効な座標行を読み取れませんでした（列構成・座標系を確認してください）');
  }

  const resolvedMode: 'wgs84' | 'plane_rect' =
    usedPlaneRectCount >= usedWgs84Count ? 'plane_rect' : 'wgs84';

  return {
    layer: {
      id: layerId,
      name: fileName.replace(/\.(csv|txt)$/i, ''),
      kind: 'csv',
      visible: true,
      opacity: 0.95,
      color: color ?? pickNextGisColor(1),
      createdAt: new Date().toISOString(),
      bounds: computeBoundsFromFeatures(items),
      features: items,
      transformedCount,
    },
    detectedMode: resolvedMode,
    transformedCount,
  };
}

// =========================================================================
// PMTiles Runtime Registry, Cache, Tile Loader (Raster & Vector MVT)
// =========================================================================

const pmtilesRegistry = new Map<string, PMTiles>();
const rasterUrlCache = new Map<string, string | null>(); // key -> objectURL | null (missing tile)
const rasterPending = new Map<string, Promise<string | null>>();
const vectorTileCache = new Map<string, GisFeatureItem[]>();
const vectorPending = new Map<string, Promise<GisFeatureItem[]>>();

export function getPmtilesInstance(layerId: string): PMTiles | undefined {
  return pmtilesRegistry.get(layerId);
}

export function unregisterPmtilesLayer(layerId: string): void {
  pmtilesRegistry.delete(layerId);
  const prefix = `${layerId}:`;
  for (const [k, url] of rasterUrlCache.entries()) {
    if (k.startsWith(prefix)) {
      if (url) URL.revokeObjectURL(url);
      rasterUrlCache.delete(k);
    }
  }
  for (const k of vectorTileCache.keys()) {
    if (k.startsWith(prefix)) {
      vectorTileCache.delete(k);
    }
  }
}

function buildPmtilesBoundsInZone(
  minLat: number,
  minLon: number,
  maxLat: number,
  maxLon: number,
  centerLat: number,
  centerLon: number,
  zone: number
): GisLayerBounds {
  // Clamp extreme global bounds (e.g. -85..85 / -180..180) around center so Gauss-Krüger projection remains valid
  const safeMinLat = Math.max(centerLat - 3, Math.max(-85, Math.min(85, minLat)));
  const safeMaxLat = Math.min(centerLat + 3, Math.max(-85, Math.min(85, maxLat)));
  const safeMinLon = Math.max(centerLon - 3, Math.max(-180, Math.min(180, minLon)));
  const safeMaxLon = Math.min(centerLon + 3, Math.max(-180, Math.min(180, maxLon)));

  const sw = latLonToPlaneRect(safeMinLat, safeMinLon, zone);
  const ne = latLonToPlaneRect(safeMaxLat, safeMaxLon, zone);
  return {
    minX: Math.min(sw.x, ne.x),
    maxX: Math.max(sw.x, ne.x),
    minY: Math.min(sw.y, ne.y),
    maxY: Math.max(sw.y, ne.y),
    minLat: safeMinLat,
    maxLat: safeMaxLat,
    minLon: safeMinLon,
    maxLon: safeMaxLon,
  };
}

async function initPmtilesLayer(
  pmtiles: PMTiles,
  layerId: string,
  layerName: string,
  zone: number,
  sourceMeta: {sourceType: 'file' | 'url'; sourceUrl?: string; fileSizeBytes?: number},
  color?: string
): Promise<GisLayer> {
  const header = await pmtiles.getHeader();
  let vectorLayers: string[] | undefined;
  try {
    const meta = (await pmtiles.getMetadata()) as {
      vector_layers?: Array<{id?: string}>;
    } | null;
    if (meta && Array.isArray(meta.vector_layers)) {
      vectorLayers = meta.vector_layers
        .map((vl) => vl.id)
        .filter((id): id is string => typeof id === 'string');
    }
  } catch {
    // metadata optional
  }

  const tileType: 'mvt' | 'raster' | 'unknown' =
    header.tileType === TileType.Mvt
      ? 'mvt'
      : header.tileType === TileType.Png ||
        header.tileType === TileType.Jpeg ||
        header.tileType === TileType.Webp ||
        header.tileType === TileType.Avif
      ? 'raster'
      : 'unknown';

  const centerLat = Number.isFinite(header.centerLat)
    ? header.centerLat
    : (header.minLat + header.maxLat) / 2;
  const centerLon = Number.isFinite(header.centerLon)
    ? header.centerLon
    : (header.minLon + header.maxLon) / 2;

  pmtilesRegistry.set(layerId, pmtiles);

  return {
    id: layerId,
    name: layerName,
    kind: 'pmtiles',
    visible: true,
    opacity: tileType === 'raster' ? 0.78 : 0.92,
    color: color ?? pickNextGisColor(2),
    createdAt: new Date().toISOString(),
    bounds: buildPmtilesBoundsInZone(
      header.minLat,
      header.minLon,
      header.maxLat,
      header.maxLon,
      centerLat,
      centerLon,
      zone
    ),
    features: [],
    pmtilesMeta: {
      tileType,
      minZoom: header.minZoom,
      maxZoom: header.maxZoom,
      centerLat,
      centerLon,
      vectorLayers,
      ...sourceMeta,
    },
  };
}

export async function loadPmtilesFromFile(
  file: File,
  zone: number,
  color?: string
): Promise<GisLayer> {
  const layerId = `gis_pm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const pmtiles = new PMTiles(new FileSource(file));
  const layer = await initPmtilesLayer(
    pmtiles,
    layerId,
    file.name.replace(/\.pmtiles$/i, ''),
    zone,
    {sourceType: 'file', fileSizeBytes: file.size},
    color
  );
  await savePmtilesBlobToIdb(layerId, file.name, file);
  return layer;
}

export async function loadPmtilesFromUrl(
  url: string,
  zone: number,
  color?: string
): Promise<GisLayer> {
  const trimmed = url.trim();
  const layerId = `gis_pm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const pmtiles = new PMTiles(new FetchSource(trimmed));
  const urlName = trimmed.split('/').pop()?.split('?')[0] || 'PMTiles(URL)';
  return initPmtilesLayer(
    pmtiles,
    layerId,
    urlName.replace(/\.pmtiles$/i, ''),
    zone,
    {sourceType: 'url', sourceUrl: trimmed},
    color
  );
}

export async function ensurePmtilesRestored(layer: GisLayer): Promise<PMTiles | null> {
  if (layer.kind !== 'pmtiles') return null;
  const existing = pmtilesRegistry.get(layer.id);
  if (existing) return existing;

  if (layer.pmtilesMeta?.sourceType === 'url' && layer.pmtilesMeta.sourceUrl) {
    const pm = new PMTiles(new FetchSource(layer.pmtilesMeta.sourceUrl));
    pmtilesRegistry.set(layer.id, pm);
    return pm;
  }

  const stored = await loadPmtilesBlobFromIdb(layer.id);
  if (stored) {
    const file = new File([stored.blob], stored.fileName);
    const pm = new PMTiles(new FileSource(file));
    pmtilesRegistry.set(layer.id, pm);
    return pm;
  }
  return null;
}

export function getCachedRasterTileUrl(
  layerId: string,
  z: number,
  tx: number,
  ty: number
): string | null | undefined {
  return rasterUrlCache.get(`${layerId}:${z}:${tx}:${ty}`);
}

export async function fetchPmtilesRasterTile(
  layer: GisLayer,
  z: number,
  tx: number,
  ty: number
): Promise<string | null> {
  const key = `${layer.id}:${z}:${tx}:${ty}`;
  if (rasterUrlCache.has(key)) {
    return rasterUrlCache.get(key) ?? null;
  }
  const inFlight = rasterPending.get(key);
  if (inFlight) return inFlight;

  const task = (async () => {
    try {
      const pm = await ensurePmtilesRestored(layer);
      if (!pm) return null;
      const res = await pm.getZxy(z, tx, ty);
      if (!res || !res.data || res.data.byteLength === 0) {
        rasterUrlCache.set(key, null);
        return null;
      }
      const blob = new Blob([res.data]);
      const objUrl = URL.createObjectURL(blob);
      rasterUrlCache.set(key, objUrl);
      return objUrl;
    } catch {
      rasterUrlCache.set(key, null);
      return null;
    } finally {
      rasterPending.delete(key);
    }
  })();

  rasterPending.set(key, task);
  return task;
}

export function getCachedVectorTileFeatures(
  layerId: string,
  z: number,
  tx: number,
  ty: number,
  zone: number
): GisFeatureItem[] | undefined {
  return vectorTileCache.get(`${layerId}:${zone}:${z}:${tx}:${ty}`);
}

export async function fetchPmtilesVectorTile(
  layer: GisLayer,
  z: number,
  tx: number,
  ty: number,
  zone: number
): Promise<GisFeatureItem[]> {
  const key = `${layer.id}:${zone}:${z}:${tx}:${ty}`;
  const cached = vectorTileCache.get(key);
  if (cached) return cached;

  const inFlight = vectorPending.get(key);
  if (inFlight) return inFlight;

  const task = (async () => {
    try {
      const pm = await ensurePmtilesRestored(layer);
      if (!pm) return [];
      const res = await pm.getZxy(z, tx, ty);
      if (!res || !res.data || res.data.byteLength === 0) {
        vectorTileCache.set(key, []);
        return [];
      }

      const vt = new VectorTile(new PbfReader(new Uint8Array(res.data)));
      const out: GisFeatureItem[] = [];
      const seqRef = {n: 0};

      for (const [mvtLayerName, mvtLayer] of Object.entries(vt.layers)) {
        const limit = Math.min(mvtLayer.length, 300);
        for (let i = 0; i < limit; i++) {
          const rawFeat = mvtLayer.feature(i);
          const geo = rawFeat.toGeoJSON(tx, ty, z) as {
            id?: string | number;
            properties?: unknown;
            geometry?: RawGeoJsonGeometry;
          };
          const props = toPropRecord(geo.properties);
          props._layer = mvtLayerName;
          const fallbackName = `${mvtLayerName}_${i + 1}`;
          const name = pickFeatureName(props, fallbackName, geo.id);
          const extracted = flattenGeometry(
            geo.geometry,
            layer.id,
            name,
            mvtLayerName,
            props,
            zone,
            seqRef
          );
          for (const item of extracted) {
            item.id = `${layer.id}_mvt_${z}_${tx}_${ty}_${mvtLayerName}_${i}_${item.id}`;
            out.push(item);
          }
        }
      }

      vectorTileCache.set(key, out);
      return out;
    } catch {
      vectorTileCache.set(key, []);
      return [];
    } finally {
      vectorPending.delete(key);
    }
  })();

  vectorPending.set(key, task);
  return task;
}

export function reprojectGisLayersToZone(layers: GisLayer[], zone: number): GisLayer[] {
  return layers.map((layer) => {
    if (layer.kind === 'pmtiles') {
      if (layer.pmtilesMeta && layer.bounds?.minLat !== undefined && layer.bounds?.maxLat !== undefined) {
        return {
          ...layer,
          bounds: buildPmtilesBoundsInZone(
            layer.bounds.minLat,
            layer.bounds.minLon ?? layer.pmtilesMeta.centerLon,
            layer.bounds.maxLat,
            layer.bounds.maxLon ?? layer.pmtilesMeta.centerLon,
            layer.pmtilesMeta.centerLat,
            layer.pmtilesMeta.centerLon,
            zone
          ),
        };
      }
      return layer;
    }

    const updatedFeatures = layer.features.map((f) => {
      const updatedCoords = f.coords.map((c) => {
        if (!c.fromPlaneRect && c.lat !== undefined && c.lon !== undefined) {
          const pr = latLonToPlaneRect(c.lat, c.lon, zone);
          return {
            ...c,
            x: Number(pr.x.toFixed(4)),
            y: Number(pr.y.toFixed(4)),
          };
        }
        return c;
      });
      return {
        ...f,
        coords: updatedCoords,
        anchor: computeAnchor(f.geometryType, updatedCoords),
      };
    });

    return {
      ...layer,
      features: updatedFeatures,
      bounds: computeBoundsFromFeatures(updatedFeatures),
    };
  });
}

export function gisFeatureToSurveyPoint(
  feature: GisFeatureItem,
  options?: {
    customName?: string;
    customZ?: number;
    vertexIndex?: number | null;
    pointType?: PointType;
  }
): Omit<SurveyPoint, 'id' | 'createdAt'> {
  const coord =
    options?.vertexIndex !== undefined &&
    options?.vertexIndex !== null &&
    feature.coords[options.vertexIndex]
      ? feature.coords[options.vertexIndex]
      : feature.anchor;

  const baseName = options?.customName?.trim() || feature.name || 'GIS点';
  const zVal =
    options?.customZ !== undefined && Number.isFinite(options.customZ)
      ? options.customZ
      : coord.z;

  const noteParts: string[] = [];
  if (coord.usedTransformed) noteParts.push('変換後座標採用');
  if (coord.lat !== undefined && coord.lon !== undefined) {
    noteParts.push(`WGS84 ${coord.lat.toFixed(6)}, ${coord.lon.toFixed(6)}`);
  }

  return {
    name: baseName,
    x: Number(coord.x.toFixed(4)),
    y: Number(coord.y.toFixed(4)),
    z: Number(zVal.toFixed(4)),
    code: feature.code || 'GIS既知点',
    type: options?.pointType ?? 'control',
    note: noteParts.length > 0 ? noteParts.join(' · ') : undefined,
  };
}

// =========================================================================
// IndexedDB Storage for GIS Layers & PMTiles Blobs
// =========================================================================

const IDB_NAME = 's5_sokurimo_gis_db_v1';
const IDB_VERSION = 1;
const STORE_JOB_LAYERS = 'job_layers';
const STORE_PMTILES_BLOBS = 'pmtiles_blobs';

function openGisDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_JOB_LAYERS)) {
        db.createObjectStore(STORE_JOB_LAYERS);
      }
      if (!db.objectStoreNames.contains(STORE_PMTILES_BLOBS)) {
        db.createObjectStore(STORE_PMTILES_BLOBS);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveJobGisLayersToIdb(jobId: string, layers: GisLayer[]): Promise<void> {
  try {
    const db = await openGisDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_JOB_LAYERS, 'readwrite');
      tx.objectStore(STORE_JOB_LAYERS).put(layers, jobId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore storage errors
  }
}

export async function loadJobGisLayersFromIdb(jobId: string): Promise<GisLayer[]> {
  try {
    const db = await openGisDb();
    const res = await new Promise<GisLayer[]>((resolve, reject) => {
      const tx = db.transaction(STORE_JOB_LAYERS, 'readonly');
      const req = tx.objectStore(STORE_JOB_LAYERS).get(jobId);
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return res;
  } catch {
    return [];
  }
}

export async function savePmtilesBlobToIdb(
  layerId: string,
  fileName: string,
  blob: Blob
): Promise<void> {
  try {
    const db = await openGisDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_PMTILES_BLOBS, 'readwrite');
      tx.objectStore(STORE_PMTILES_BLOBS).put({fileName, blob}, layerId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore quota errors
  }
}

export async function loadPmtilesBlobFromIdb(
  layerId: string
): Promise<{fileName: string; blob: Blob} | null> {
  try {
    const db = await openGisDb();
    const res = await new Promise<{fileName: string; blob: Blob} | null>((resolve, reject) => {
      const tx = db.transaction(STORE_PMTILES_BLOBS, 'readonly');
      const req = tx.objectStore(STORE_PMTILES_BLOBS).get(layerId);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return res;
  } catch {
    return null;
  }
}

export async function deletePmtilesBlobFromIdb(layerId: string): Promise<void> {
  try {
    const db = await openGisDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_PMTILES_BLOBS, 'readwrite');
      tx.objectStore(STORE_PMTILES_BLOBS).delete(layerId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}
