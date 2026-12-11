import {
  ImportSettings,
  PointType,
  RawObservation,
  SurveyJob,
  SurveyLine,
  SurveyPoint,
} from '../types/survey';
import {calcAzimuthAndDist, normalizeRad, radToDeg} from './surveyMath';

/**
 * Decodes uploaded SIMA / APA / CSV file cleanly supporting both UTF-8 and Japanese Shift_JIS (CP932)
 */
export async function readSurveyTextFile(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const utf8 = new TextDecoder('utf-8', {fatal: false}).decode(buf);
  if (utf8.includes('\uFFFD')) {
    try {
      return new TextDecoder('shift-jis').decode(buf);
    } catch {
      return utf8;
    }
  }
  return utf8;
}

export interface SimaExportOptions {
  datumLabel?: string; // e.g. '省略' | '測地成果2011' | '測地成果2024'
  pointIds?: string[];
  includeLines?: boolean;
}

/**
 * Generates authentic Japanese SIMA (.sim) coordinate + optional boundary/route file
 */
export function exportToSIMA(job: SurveyJob, options?: SimaExportOptions): string {
  const targetPts = options?.pointIds?.length
    ? job.points.filter((p) => options.pointIds!.includes(p.id))
    : job.points;
  const datumSuffix =
    options?.datumLabel && options.datumLabel !== '省略' ? `,${options.datumLabel}` : '';

  const lines: string[] = [];
  lines.push(`G00,01,${job.name}${datumSuffix},`);
  lines.push(`Z00,座標データ,${targetPts.length},`);
  lines.push('A00,');

  const ptNumById = new Map<string, number>();
  targetPts.forEach((pt, idx) => {
    const num = idx + 1;
    ptNumById.set(pt.id, num);
    const xStr = pt.x.toFixed(3);
    const yStr = pt.y.toFixed(3);
    const zStr = pt.z.toFixed(3);
    lines.push(`A01,${num},${pt.name},${xStr},${yStr},${zStr},`);
  });

  lines.push('A99,');

  if (options?.includeLines && job.lines.length > 0) {
    const ptById = new Map(targetPts.map((p) => [p.id, p]));
    job.lines.forEach((ln, lIdx) => {
      const validIds = ln.pointIds.filter((id) => ptById.has(id));
      if (validIds.length < 2) return;
      lines.push(`B00,${lIdx + 1},${ln.name},`);
      validIds.forEach((id) => {
        const pt = ptById.get(id)!;
        const num = ptNumById.get(id) ?? 0;
        lines.push(`B01,${num},${pt.name},`);
      });
      lines.push('B99,');
    });
  }

  lines.push('G99,');
  return lines.join('\r\n');
}

/**
 * Parses Japanese SIMA (.sim) file including A01 coordinates and optional B00/B01 boundary polylines.
 * Supports both standard 6-col (A01,点番,点名,X,Y,Z) and 5-col CAD variants (A01,点名,X,Y,Z) + Shift-JIS.
 */
export function parseSIMAFull(
  text: string,
  importCfg?: Partial<ImportSettings>
): {points: SurveyPoint[]; lines: SurveyLine[]} {
  const rawLines = text.split(/\r?\n/);
  const parsed: SurveyPoint[] = [];
  const parsedLines: SurveyLine[] = [];
  const now = new Date().toISOString();
  const isYx = importCfg?.coordOrder === 'YX';
  const scale = importCfg?.scaleFactor ?? 1.0;
  const defaultType: PointType = importCfg?.defaultPointType ?? 'stakeout';

  let currentParcelName: string | null = null;
  let currentParcelPtNames: string[] = [];
  const rawParcels: Array<{name: string; ptNames: string[]}> = [];

  for (const raw of rawLines) {
    const line = raw.trim();
    if (!line) continue;
    const cols = line.split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
    const recType = cols[0]?.toUpperCase();

    if (recType === 'A01') {
      // Variant A: A01, num, name, X, Y, Z  (standard SIMA)
      // Variant B: A01, name, X, Y, Z       (no point number)
      let name = '';
      let c1 = NaN;
      let c2 = NaN;
      let z = 0;

      const stdX = parseFloat(cols[3] ?? '');
      const stdY = parseFloat(cols[4] ?? '');
      if (cols.length >= 5 && !Number.isNaN(stdX) && !Number.isNaN(stdY)) {
        name = cols[2] || cols[1] || `PT-${parsed.length + 1}`;
        c1 = stdX;
        c2 = stdY;
        const zVal = parseFloat(cols[5] ?? '');
        z = Number.isNaN(zVal) ? 0 : zVal;
      } else if (cols.length >= 4) {
        const altX = parseFloat(cols[2] ?? '');
        const altY = parseFloat(cols[3] ?? '');
        if (!Number.isNaN(altX) && !Number.isNaN(altY)) {
          name = cols[1] || `PT-${parsed.length + 1}`;
          c1 = altX;
          c2 = altY;
          const zVal = parseFloat(cols[4] ?? '');
          z = Number.isNaN(zVal) ? 0 : zVal;
        }
      }

      if (Number.isNaN(c1) || Number.isNaN(c2)) continue;

      parsed.push({
        id: `sim_${Date.now()}_${parsed.length}`,
        name,
        x: (isYx ? c2 : c1) * scale,
        y: (isYx ? c1 : c2) * scale,
        z,
        code: 'SIMA読込',
        type: defaultType,
        createdAt: now,
      });
    } else if (recType === 'B00' || recType === 'D00') {
      if (currentParcelName !== null && currentParcelPtNames.length >= 2) {
        rawParcels.push({name: currentParcelName, ptNames: currentParcelPtNames});
      }
      currentParcelName = cols[2] || cols[1] || `画地_${rawParcels.length + 1}`;
      currentParcelPtNames = [];
    } else if ((recType === 'B01' || recType === 'D01') && currentParcelName !== null) {
      const ptName = cols[2] || cols[1];
      if (ptName) currentParcelPtNames.push(ptName);
    } else if ((recType === 'B99' || recType === 'D99') && currentParcelName !== null) {
      if (currentParcelPtNames.length >= 2) {
        rawParcels.push({name: currentParcelName, ptNames: currentParcelPtNames});
      }
      currentParcelName = null;
      currentParcelPtNames = [];
    }
  }

  if (currentParcelName !== null && currentParcelPtNames.length >= 2) {
    rawParcels.push({name: currentParcelName, ptNames: currentParcelPtNames});
  }

  const byName = new Map<string, SurveyPoint>();
  parsed.forEach((p) => {
    if (!byName.has(p.name)) byName.set(p.name, p);
  });

  rawParcels.forEach((parcel, idx) => {
    const ptIds = parcel.ptNames
      .map((n) => byName.get(n)?.id)
      .filter((id): id is string => !!id);
    if (ptIds.length >= 2) {
      parsedLines.push({
        id: `sim_ln_${Date.now()}_${idx}`,
        name: parcel.name,
        style: 'boundary',
        pointIds: ptIds,
      });
    }
  });

  return {points: parsed, lines: parsedLines};
}

export function parseSIMA(text: string, importCfg?: Partial<ImportSettings>): SurveyPoint[] {
  return parseSIMAFull(text, importCfg).points;
}

function radToPackedDms(rad: number): string {
  const degFloat = ((radToDeg(rad) % 360) + 360) % 360;
  const totalSec = Math.round(degFloat * 3600);
  const d = Math.floor(totalSec / 3600) % 360;
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${d}.${String(m).padStart(2, '0')}${String(s).padStart(2, '0')}`;
}

function packedDmsToDeg(val: string): number {
  const num = parseFloat(val);
  if (Number.isNaN(num)) return 0;
  const d = Math.trunc(num);
  const frac = Math.abs(num - d) * 100;
  const m = Math.trunc(frac + 1e-6);
  const s = (frac - m) * 100;
  return (d < 0 ? -1 : 1) * (Math.abs(d) + m / 60 + s / 3600);
}

interface ApaObsRow {
  targetName: string;
  face: 1 | 2;
  haRad: number;
  vaRad: number;
  sd: number;
  hd: number;
  vd: number;
  ht: number;
  x: number;
  y: number;
  z: number;
  code: string;
  timestamp: string;
  isBacksight?: boolean;
  roundNumber?: number;
  stationName?: string;
  backsightName?: string;
}

function collectApaObservationRows(job: SurveyJob): ApaObsRow[] {
  const rows: ApaObsRow[] = [];
  const seenTargetNames = new Set<string>();
  const st = job.station;
  const zeroOff = st.backsightZeroOffsetRad ?? 0;

  // 1. Backsight or Resection shots first (standard fieldbook order under Station D)
  if (st.resectionObs && st.resectionObs.length > 0) {
    for (let i = 0; i < st.resectionObs.length; i++) {
      const rObs = st.resectionObs[i];
      const hd = Math.abs(rObs.sd * Math.sin(rObs.vaRad));
      const vd = rObs.sd * Math.cos(rObs.vaRad);
      rows.push({
        targetName: rObs.pointName,
        face: 1,
        haRad: rObs.haRad,
        vaRad: rObs.vaRad,
        sd: rObs.sd,
        hd,
        vd,
        ht: rObs.ht,
        x: rObs.x,
        y: rObs.y,
        z: rObs.z,
        code: '後方交会視準',
        timestamp: job.createdAt,
        isBacksight: i === 0,
        stationName: st.stationName,
        backsightName: st.backsightName,
      });
      seenTargetNames.add(rObs.pointName);
    }
  } else if (st.backsightName && st.backsightObs) {
    const bObs = st.backsightObs;
    const hd = Math.abs(bObs.sd * Math.sin(bObs.vaRad));
    const vd = bObs.sd * Math.cos(bObs.vaRad);
    rows.push({
      targetName: st.backsightName,
      face: 1,
      haRad: bObs.haRad,
      vaRad: bObs.vaRad,
      sd: bObs.sd,
      hd,
      vd,
      ht: bObs.ht,
      x: st.backsightX ?? 0,
      y: st.backsightY ?? 0,
      z: st.backsightZ ?? 0,
      code: '後視点',
      timestamp: job.createdAt,
      isBacksight: true,
      stationName: st.stationName,
      backsightName: st.backsightName,
    });
    seenTargetNames.add(st.backsightName);
  } else if (
    st.isOriented &&
    st.backsightName &&
    typeof st.backsightX === 'number' &&
    typeof st.backsightY === 'number'
  ) {
    const bz = st.backsightZ ?? st.stationZ;
    const inv = calcAzimuthAndDist(st.stationX, st.stationY, st.stationZ, st.backsightX, st.backsightY, bz);
    if (inv.hd > 1e-4) {
      const defHt = 1.5;
      const reqVd = bz + defHt - (st.stationZ + st.hi);
      const haRad = normalizeRad(inv.azimuthRad - zeroOff);
      const vaRad = normalizeRad(Math.atan2(inv.hd, reqVd));
      const sd = Math.hypot(inv.hd, reqVd);
      rows.push({
        targetName: st.backsightName,
        face: 1,
        haRad,
        vaRad,
        sd,
        hd: inv.hd,
        vd: reqVd,
        ht: defHt,
        x: st.backsightX,
        y: st.backsightY,
        z: bz,
        code: '後視点',
        timestamp: job.createdAt,
        isBacksight: true,
        stationName: st.stationName,
        backsightName: st.backsightName,
      });
      seenTargetNames.add(st.backsightName);
    }
  }

  // 2. Single / radial observations (chronological order)
  const chronoObs = [...job.observations].reverse();
  for (const obs of chronoObs) {
    rows.push({
      targetName: obs.targetName,
      face: obs.face,
      haRad: obs.haRad,
      vaRad: obs.vaRad,
      sd: obs.sd,
      hd: obs.hd,
      vd: obs.vd,
      ht: obs.ht,
      x: obs.x,
      y: obs.y,
      z: obs.z,
      code: obs.code || '',
      timestamp: obs.timestamp,
      isBacksight: obs.targetName === st.backsightName && !seenTargetNames.has(obs.targetName),
      stationName: obs.stationName || st.stationName,
      backsightName: obs.backsightName || st.backsightName,
    });
    seenTargetNames.add(obs.targetName);
  }

  // 3. Round observations (対回)
  for (const rec of job.rounds ?? []) {
    for (const entry of rec.entries) {
      const f1Hd = Math.abs(entry.f1Sd * Math.sin(entry.f1VaRad));
      const f1Vd = entry.f1Sd * Math.cos(entry.f1VaRad);
      rows.push({
        targetName: entry.targetName,
        face: 1,
        haRad: entry.f1HaRad,
        vaRad: entry.f1VaRad,
        sd: entry.f1Sd,
        hd: f1Hd,
        vd: f1Vd,
        ht: entry.ht,
        x: entry.targetX ?? 0,
        y: entry.targetY ?? 0,
        z: entry.targetZ ?? 0,
        code: `${rec.grade}(R${entry.roundNumber})`,
        timestamp: rec.createdAt,
        roundNumber: entry.roundNumber,
        stationName: rec.stationName || st.stationName,
        backsightName: rec.backsightName || st.backsightName,
      });

      const f2Hd = Math.abs(entry.f2Sd * Math.sin(entry.f2VaRad));
      const f2Vd = entry.f2Sd * Math.cos(entry.f2VaRad);
      rows.push({
        targetName: entry.targetName,
        face: 2,
        haRad: entry.f2HaRad,
        vaRad: entry.f2VaRad,
        sd: entry.f2Sd,
        hd: f2Hd,
        vd: f2Vd,
        ht: entry.ht,
        x: entry.targetX ?? 0,
        y: entry.targetY ?? 0,
        z: entry.targetZ ?? 0,
        code: `${rec.grade}(R${entry.roundNumber})`,
        timestamp: rec.createdAt,
        roundNumber: entry.roundNumber,
        stationName: rec.stationName || st.stationName,
        backsightName: rec.backsightName || st.backsightName,
      });
      seenTargetNames.add(entry.targetName);
    }
  }

  // 4. Cross-section observations
  for (const cs of job.crossSections ?? []) {
    for (const s of cs.samples) {
      if (
        typeof s.sd === 'number' &&
        typeof s.haRad === 'number' &&
        typeof s.vaRad === 'number'
      ) {
        rows.push({
          targetName: s.pointName,
          face: 1,
          haRad: s.haRad,
          vaRad: s.vaRad,
          sd: s.sd,
          hd: s.hd ?? Math.abs(s.sd * Math.sin(s.vaRad)),
          vd: s.vd ?? s.sd * Math.cos(s.vaRad),
          ht: s.ht ?? 0,
          x: s.x,
          y: s.y,
          z: s.elevationZ,
          code: s.kind || cs.stationLabel,
          timestamp: cs.createdAt,
          stationName: cs.stationName || st.stationName,
          backsightName: st.backsightName,
        });
        seenTargetNames.add(s.pointName);
      }
    }
  }

  // 5. Fallback inverse polar observations for any 'measured' points lacking an explicit RawObservation
  if (st.stationName) {
    for (const pt of job.points) {
      if (pt.type !== 'measured') continue;
      if (pt.name === st.stationName || seenTargetNames.has(pt.name)) continue;
      const inv = calcAzimuthAndDist(st.stationX, st.stationY, st.stationZ, pt.x, pt.y, pt.z);
      if (inv.hd < 1e-4 && Math.abs(inv.vd) < 1e-4) continue;
      const defHt = 1.5;
      const reqVd = pt.z + defHt - (st.stationZ + st.hi);
      const haRad = normalizeRad(inv.azimuthRad - zeroOff);
      const vaRad = normalizeRad(Math.atan2(inv.hd, reqVd));
      const sd = Math.hypot(inv.hd, reqVd);
      rows.push({
        targetName: pt.name,
        face: 1,
        haRad,
        vaRad,
        sd,
        hd: inv.hd,
        vd: reqVd,
        ht: defHt,
        x: pt.x,
        y: pt.y,
        z: pt.z,
        code: pt.code || '観測点',
        timestamp: pt.createdAt,
      });
      seenTargetNames.add(pt.name);
    }
  }

  return rows;
}

export function getApaObservationCount(job: SurveyJob): number {
  return collectApaObservationRows(job).length;
}

export interface ApaExportOptions {
  pointIds?: string[];
  includeCoords?: boolean;
  includeObservations?: boolean;
  tempC?: number;
  pressureHpa?: number;
}

/**
 * Generates standard Japanese JSIMA APA (.apa) file (A, B, C, D, E, F, G, Z records)
 * compatible with TREND-ONE / BLUETREND / TOWISE / FIELD-POCKET.
 */
export function exportToAPA(job: SurveyJob, options?: ApaExportOptions): string {
  const includeCoords = options?.includeCoords ?? true;
  const includeObs = options?.includeObservations ?? true;
  const obsRows = includeObs ? collectApaObservationRows(job) : [];
  const targetPts = includeCoords
    ? options?.pointIds?.length
      ? job.points.filter((p) => options.pointIds!.includes(p.id))
      : job.points
    : [];

  const now = new Date();
  const hm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(
    2,
    '0'
  )}`;
  const safeJobName = (job.name || 'S5_JOB').replace(/,/g, ' ');
  const stName = (job.station.stationName || 'ST-1').replace(/,/g, ' ');
  const tempC = options?.tempC ?? 20.0;
  const pressureHpa = options?.pressureHpa ?? 1013.2;
  const roundCount = job.rounds && job.rounds.length > 0 ? job.rounds[0].roundCount : 0;
  const dirCode = String(Math.min(999, Math.max(1, obsRows.length))).padStart(3, '0');
  const dParamCode = roundCount > 0 ? `0${roundCount}11${dirCode}` : `9911${dirCode}`;

  const lines: string[] = [];
  // A: Start block (APA format version)
  lines.push('A,01,Z');
  // B: Group 1 (Job name)
  lines.push(`B,${safeJobName},,,,Z`);
  // C: Group 2 (Atmosphere conditions)
  lines.push(`C,${tempC.toFixed(1)},${pressureHpa.toFixed(1)},,,,Z`);
  // D: Group 3 (Station name, blank, HI, eccentricity=0, round/dir code, start/end time, Z)
  lines.push(`D,${stName},,${job.station.hi.toFixed(3)},0,${dParamCode},${hm},${hm},Z`);

  // E: Group 4 + F: Group 5 (TS raw observation records)
  if (obsRows.length > 0) {
    lines.push('E,0,-');
    let singleSeq = 1;
    obsRows.forEach((obs) => {
      const safeTarget = (obs.targetName || 'PT').replace(/,/g, ' ');
      const prefix = obs.face === 2 ? 'l' : 'r';
      const seqTag =
        obs.roundNumber !== undefined
          ? `${prefix}${obs.roundNumber}${String(singleSeq).padStart(3, '0')}`
          : `${prefix}${9000 + singleSeq}`;
      singleSeq += 1;
      const endMark = obs.isBacksight ? 'L' : '#';
      lines.push(
        `F,${safeTarget},,${obs.ht.toFixed(3)},${seqTag},${radToPackedDms(
          obs.haRad
        )},${radToPackedDms(obs.vaRad)},${obs.sd.toFixed(4)},,,,000,${endMark}`
      );
    });
  }

  // G: Group 6 (Coordinate master records)
  targetPts.forEach((pt) => {
    const safeName = (pt.name || 'PT').replace(/,/g, ' ');
    const safeCode = (pt.code || '').replace(/,/g, ' ');
    lines.push(
      `G,${safeName},${pt.x.toFixed(4)},${pt.y.toFixed(4)},${pt.z.toFixed(4)},${safeCode},Z`
    );
  });

  lines.push('Z,&');
  return lines.join('\r\n');
}

export function parseAPAFull(
  text: string,
  importCfg?: Partial<ImportSettings>
): {points: SurveyPoint[]; observations: RawObservation[]; stationName?: string} {
  const lines = text.split(/\r?\n/);
  const parsed: SurveyPoint[] = [];
  const parsedObs: RawObservation[] = [];
  const now = new Date().toISOString();
  const isYx = importCfg?.coordOrder === 'YX';
  const scale = importCfg?.scaleFactor ?? 1.0;
  const defaultType: PointType = importCfg?.defaultPointType ?? 'stakeout';

  let stationName = '';
  let stationX = 0;
  let stationY = 0;
  let stationZ = 0;
  let stationHi = 1.5;

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    const cols = line.split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
    const rec = cols[0]?.toUpperCase();

    if (rec === 'D') {
      if (cols[1]) stationName = cols[1];
      const hiVal = parseFloat(cols[3] ?? '');
      if (Number.isFinite(hiVal)) stationHi = hiVal;
    } else if (rec === 'B01') {
      if (cols[1]) stationName = cols[1];
      const hiVal = parseFloat(cols[2] ?? '');
      if (Number.isFinite(hiVal)) stationHi = hiVal;
    } else if (rec === 'G') {
      // JSIMA APA coordinate row: G, name, X, Y, Z, code, Z
      const name = cols[1] || `APA-${parsed.length + 1}`;
      const c1 = parseFloat(cols[2] ?? '');
      const c2 = parseFloat(cols[3] ?? '');
      const z = cols[4] !== undefined && cols[4] !== '' ? parseFloat(cols[4]) : 0;
      if (Number.isNaN(c1) || Number.isNaN(c2)) continue;
      const px = (isYx ? c2 : c1) * scale;
      const py = (isYx ? c1 : c2) * scale;
      const pz = Number.isNaN(z) ? 0 : z;
      if (stationName && name === stationName) {
        stationX = px;
        stationY = py;
        stationZ = pz;
      }
      parsed.push({
        id: `apa_${Date.now()}_${parsed.length}`,
        name,
        x: px,
        y: py,
        z: pz,
        code: cols[5] && cols[5] !== 'Z' ? cols[5] : 'APA読込',
        type: stationName && name === stationName ? 'station' : defaultType,
        createdAt: now,
      });
    } else if (rec === 'F') {
      // JSIMA APA observation row: F, targetName, code, ht, faceTag, ha(DDD.MMSS), va(DDD.MMSS), sd, ...
      const targetName = cols[1] || `O-${parsedObs.length + 1}`;
      const endFlag = cols[12] || cols[cols.length - 1] || '';
      const code = cols[2] || (endFlag === 'L' ? '後視点' : 'APA観測');
      const htVal = parseFloat(cols[3] ?? '0');
      const ht = Number.isFinite(htVal) ? htVal : 0;
      const faceTag = (cols[4] || '').toLowerCase();
      const face: 1 | 2 =
        faceTag.startsWith('l') || faceTag === 'r2' || faceTag === '2' ? 2 : 1;
      const haDeg = packedDmsToDeg(cols[5] || '0');
      const vaDeg = packedDmsToDeg(cols[6] || '90');
      const sdVal = parseFloat(cols[7] ?? '0');
      const haRad = (haDeg * Math.PI) / 180;
      const vaRad = (vaDeg * Math.PI) / 180;
      const effHaRad = face === 2 ? normalizeRad(haRad - Math.PI) : normalizeRad(haRad);
      const effVaRad = face === 2 ? normalizeRad(Math.PI * 2 - vaRad) : normalizeRad(vaRad);
      const sd = Number.isFinite(sdVal) ? sdVal : 0;
      const hdCol = parseFloat(cols[8] ?? '');
      const vdCol = parseFloat(cols[9] ?? '');
      const hd = Number.isFinite(hdCol) ? hdCol : Math.abs(sd * Math.sin(effVaRad));
      const vd = Number.isFinite(vdCol) ? vdCol : sd * Math.cos(effVaRad);
      const calcX = Number((stationX + hd * Math.cos(effHaRad)).toFixed(4));
      const calcY = Number((stationY + hd * Math.sin(effHaRad)).toFixed(4));
      const calcZ = Number((stationZ + stationHi + vd - ht).toFixed(4));

      parsedObs.push({
        id: `apa_obs_${Date.now()}_${parsedObs.length}`,
        targetName,
        code,
        face,
        haRad,
        vaRad,
        sd,
        hd,
        vd,
        ht,
        x: calcX,
        y: calcY,
        z: calcZ,
        edmMode: 'STD',
        prismConstMm: 0,
        timestamp: now.slice(11, 19),
        stationName: stationName || undefined,
      });
    } else if (rec === 'A01') {
      if (cols.length < 5) continue;
      const name = cols[2] || `APA-${parsed.length + 1}`;
      const c1 = parseFloat(cols[3] ?? '');
      const c2 = parseFloat(cols[4] ?? '');
      const z = cols[5] !== undefined && cols[5] !== '' ? parseFloat(cols[5]) : 0;
      if (Number.isNaN(c1) || Number.isNaN(c2)) continue;
      parsed.push({
        id: `apa_${Date.now()}_${parsed.length}`,
        name,
        x: (isYx ? c2 : c1) * scale,
        y: (isYx ? c1 : c2) * scale,
        z: Number.isNaN(z) ? 0 : z,
        code: cols[6] || 'APA読込',
        type: defaultType,
        createdAt: now,
      });
    } else if (rec === 'O01') {
      if (cols.length >= 8) {
        const haDeg = packedDmsToDeg(cols[4] || '0');
        const vaDeg = packedDmsToDeg(cols[5] || '90');
        const sd = parseFloat(cols[6] || '0');
        const hd = parseFloat(cols[7] || '0');
        const vd = parseFloat(cols[8] || '0');
        const ht = parseFloat(cols[9] || '0');
        const haRad = (haDeg * Math.PI) / 180;
        const vaRad = (vaDeg * Math.PI) / 180;
        if (!Number.isNaN(hd) && hd > 0) {
          parsedObs.push({
            id: `apa_obs_${Date.now()}_${parsedObs.length}`,
            targetName: cols[2] || `O-${parsedObs.length + 1}`,
            code: cols[10] || 'APA観測',
            face: cols[3] === '2' ? 2 : 1,
            haRad,
            vaRad,
            sd: Number.isFinite(sd) ? sd : hd,
            hd,
            vd: Number.isFinite(vd) ? vd : 0,
            ht: Number.isFinite(ht) ? ht : 0,
            x: Number((hd * Math.cos(haRad)).toFixed(4)),
            y: Number((hd * Math.sin(haRad)).toFixed(4)),
            z: 0,
            edmMode: 'STD',
            prismConstMm: 0,
            timestamp: now.slice(11, 19),
            stationName: stationName || undefined,
          });
        }
      }
    }
  }

  // If no G/A01 coordinate records were present, synthesize points from parsed F/O01 observations
  if (parsed.length === 0 && parsedObs.length > 0) {
    parsedObs.forEach((o, i) => {
      parsed.push({
        id: `apa_o_${Date.now()}_${i}`,
        name: o.targetName,
        x: o.x,
        y: o.y,
        z: o.z,
        code: o.code || 'APA観測仮座標',
        type: 'measured',
        createdAt: now,
      });
    });
  }

  return {
    points: parsed,
    observations: parsedObs,
    stationName: stationName || undefined,
  };
}

export function parseAPA(text: string, importCfg?: Partial<ImportSettings>): SurveyPoint[] {
  return parseAPAFull(text, importCfg).points;
}

export function exportToCSV(
  job: SurveyJob,
  options?: {pointIds?: string[]; coordOrder?: 'XY' | 'YX'}
): string {
  const targetPts = options?.pointIds?.length
    ? job.points.filter((p) => options.pointIds!.includes(p.id))
    : job.points;
  const isYx = options?.coordOrder === 'YX';
  const header = isYx ? '点名,Y(E),X(N),Z(H),コード,種別,備考' : '点名,X(N),Y(E),Z(H),コード,種別,備考';
  const rows = targetPts.map((p) => {
    const safeName = p.name.replace(/,/g, ' ');
    const safeCode = (p.code || '').replace(/,/g, ' ');
    const safeNote = (p.note || '').replace(/,/g, ' ');
    const c1 = isYx ? p.y.toFixed(4) : p.x.toFixed(4);
    const c2 = isYx ? p.x.toFixed(4) : p.y.toFixed(4);
    return `${safeName},${c1},${c2},${p.z.toFixed(4)},${safeCode},${p.type},${safeNote}`;
  });
  return '\uFEFF' + [header, ...rows].join('\r\n');
}

export function exportObservationsToCSV(
  job: SurveyJob,
  options?: {stationNameFilter?: string}
): string {
  const header = '器械点,後視点,測点,コード,対回顔,水平角(DDD.MMSS),鉛直角(DDD.MMSS),斜距離(m),水平距離(m),高低差(m),HT(m),X,Y,Z,時刻';
  const rows = collectApaObservationRows(job)
    .filter((o) =>
      options?.stationNameFilter ? (o.stationName || '') === options.stationNameFilter : true
    )
    .map((o) => {
      const stN = (o.stationName || '').replace(/,/g, ' ');
      const bsN = (o.backsightName || '').replace(/,/g, ' ');
      return `${stN},${bsN},${o.targetName},${o.code},F${o.face},${radToPackedDms(o.haRad)},${radToPackedDms(
        o.vaRad
      )},${o.sd.toFixed(4)},${o.hd.toFixed(4)},${o.vd.toFixed(4)},${o.ht.toFixed(3)},${o.x.toFixed(
        4
      )},${o.y.toFixed(4)},${o.z.toFixed(4)},${o.timestamp}`;
    });
  return '\uFEFF' + [header, ...rows].join('\r\n');
}

export function exportCrossSectionsToSIMA(job: SurveyJob): string {
  const sections = job.crossSections ?? [];
  const lines: string[] = [];
  lines.push(`G00,01,${job.name},`);
  lines.push(`Z00,縦横断データ,${sections.length},`);
  sections.forEach((sec, idx) => {
    lines.push(`C00,${idx + 1},${sec.stationLabel},${sec.chainageM.toFixed(3)},`);
    const sorted = [...sec.samples].sort((a, b) => a.offsetM - b.offsetM);
    sorted.forEach((s, sIdx) => {
      lines.push(
        `C01,${sIdx + 1},${s.pointName},${s.offsetM.toFixed(3)},${s.elevationZ.toFixed(3)},${s.x.toFixed(
          3
        )},${s.y.toFixed(3)},${s.kind || ''},`
      );
    });
    lines.push('C99,');
  });
  lines.push('G99,');
  return lines.join('\r\n');
}

export function exportCrossSectionsToCSV(job: SurveyJob): string {
  const header = '種別,測点名,追加距離(m),構成点名,変化点種別,オフセット(m),標高Z(m),X,Y,備考';
  const rows: string[] = [];
  for (const sec of job.crossSections ?? []) {
    for (const s of sec.samples) {
      rows.push(
        `${sec.mode},${sec.stationLabel},${sec.chainageM.toFixed(3)},${s.pointName},${s.kind || ''},${s.offsetM.toFixed(
          3
        )},${s.elevationZ.toFixed(3)},${s.x.toFixed(4)},${s.y.toFixed(4)},${(s.note || '').replace(/,/g, ' ')}`
      );
    }
  }
  return '\uFEFF' + [header, ...rows].join('\r\n');
}

export function parseCSV(text: string, importCfg?: Partial<ImportSettings>): SurveyPoint[] {
  const lines = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((l) => l.trim().length > 0);
  if (lines.length === 0) return [];

  const parsed: SurveyPoint[] = [];
  const now = new Date().toISOString();
  const isYx = importCfg?.coordOrder === 'YX';
  const scale = importCfg?.scaleFactor ?? 1.0;
  const skipFirst = importCfg?.skipHeader ?? false;
  const defaultType: PointType = importCfg?.defaultPointType ?? 'stakeout';

  const firstCols = lines[0].split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
  const normCols = firstCols.map((h) => h.replace(/[\u3000\s_]+/g, '').toLowerCase());
  const headerDetected =
    normCols.some((h) => /[a-z\u3040-\u30ff\u4e00-\u9faf]/.test(h) && Number.isNaN(Number(h))) &&
    normCols.some((h) => h.includes('x') || h.includes('y') || h.includes('変換後'));

  let nameCol = 0;
  let xCol = -1;
  let yCol = -1;
  let zCol = -1;
  let codeCol = 4;
  let typeCol = 5;
  let noteCol = 6;
  let afterXCol = -1;
  let afterYCol = -1;
  let afterZCol = -1;

  if (headerDetected) {
    const findIdx = (fn: (h: string) => boolean) => normCols.findIndex(fn);
    const nIdx = findIdx((h) => h === '点名' || h === '名称' || h === 'name' || h === 'point');
    if (nIdx >= 0) nameCol = nIdx;
    afterXCol = findIdx((h) => h.includes('変換後') && (h.includes('x') || h.includes('北')));
    afterYCol = findIdx((h) => h.includes('変換後') && (h.includes('y') || h.includes('東')));
    afterZCol = findIdx(
      (h) =>
        h.includes('変換後') &&
        (h.includes('z') || h.includes('標高') || h.includes('地盤高') || h.includes('h'))
    );
    xCol = findIdx((h) => !h.includes('変換前') && !h.includes('変換後') && (h.startsWith('x') || h.includes('x座標')));
    yCol = findIdx((h) => !h.includes('変換前') && !h.includes('変換後') && (h.startsWith('y') || h.includes('y座標')));
    zCol = findIdx(
      (h) =>
        !h.includes('変換前') &&
        !h.includes('変換後') &&
        (h.startsWith('z') || h.includes('標高') || h.includes('地盤高'))
    );
    const cIdx = findIdx((h) => h.includes('コード') || h === 'code');
    if (cIdx >= 0) codeCol = cIdx;
    const tIdx = findIdx((h) => h.includes('種別') || h === 'type');
    if (tIdx >= 0) typeCol = tIdx;
    const noteIdx = findIdx((h) => h.includes('備考') || h === 'note');
    if (noteIdx >= 0) noteCol = noteIdx;
  }

  const startIdx = skipFirst || headerDetected ? 1 : 0;

  for (let i = startIdx; i < lines.length; i++) {
    const cols = lines[i].split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
    if (cols.length < 3) continue;
    const name = cols[nameCol] || `CSV-${i + 1}`;

    const aX = afterXCol >= 0 ? parseFloat(cols[afterXCol] ?? '') : NaN;
    const aY = afterYCol >= 0 ? parseFloat(cols[afterYCol] ?? '') : NaN;
    const hasAfterXY = !Number.isNaN(aX) && !Number.isNaN(aY);

    const rawC1 = parseFloat(cols[xCol >= 0 ? xCol : 1] ?? '');
    const rawC2 = parseFloat(cols[yCol >= 0 ? yCol : 2] ?? '');

    let x: number;
    let y: number;
    if (hasAfterXY) {
      x = aX * scale;
      y = aY * scale;
    } else {
      if (Number.isNaN(rawC1) || Number.isNaN(rawC2)) continue;
      x = (isYx ? rawC2 : rawC1) * scale;
      y = (isYx ? rawC1 : rawC2) * scale;
    }

    const aZ = afterZCol >= 0 ? parseFloat(cols[afterZCol] ?? '') : NaN;
    const baseZ = parseFloat(cols[zCol >= 0 ? zCol : 3] ?? '');
    const z = !Number.isNaN(aZ) ? aZ : !Number.isNaN(baseZ) ? baseZ : 0;

    const rawType = cols[typeCol] as PointType | undefined;
    const validTypes: PointType[] = ['control', 'station', 'backsight', 'measured', 'stakeout'];
    const type: PointType = rawType && validTypes.includes(rawType) ? rawType : defaultType;

    const noteBase = cols[noteCol] || '';
    const note = hasAfterXY ? (noteBase ? `${noteBase} · 変換後座標` : '変換後座標') : noteBase;

    parsed.push({
      id: `csv_${Date.now()}_${i}`,
      name,
      x,
      y,
      z,
      code: cols[codeCol] || 'CSV読込',
      type,
      createdAt: now,
      note,
    });
  }
  return parsed;
}

export function triggerFileDownload(filename: string, content: string, mime = 'text/plain;charset=utf-8') {
  const bridge = (
    window as unknown as {
      AndroidS5Bridge?: {
        isAndroidNative?: () => boolean;
        saveTextFile?: (name: string, text: string) => void;
      };
    }
  ).AndroidS5Bridge;
  if (bridge?.isAndroidNative?.() && bridge.saveTextFile) {
    bridge.saveTextFile(filename, content);
    return;
  }
  const blob = new Blob([content], {type: mime});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export function createInitialJob(jobName = 'DEMO_画面一覧_v292', id = 'job_demo_sokurimo'): SurveyJob {
  const now = new Date().toISOString();
  const stationPt: SurveyPoint = {
    id: `${id}_t1`,
    name: 'T-1',
    x: -35420.125,
    y: -18240.48,
    z: 42.185,
    code: '基準点',
    type: 'station',
    createdAt: now,
    note: 'トラバー点1',
  };
  const bsPt: SurveyPoint = {
    id: `${id}_t2`,
    name: 'T-2',
    x: -35378.64,
    y: -18212.91,
    z: 42.94,
    code: '基準点',
    type: 'backsight',
    createdAt: now,
    note: '後視点 トラバー点2',
  };
  const ctrlPt3: SurveyPoint = {
    id: `${id}_t3`,
    name: 'T-3',
    x: -35445.82,
    y: -18195.15,
    z: 41.72,
    code: '基準点',
    type: 'control',
    createdAt: now,
    note: '補助基準点3',
  };

  const dx = bsPt.x - stationPt.x;
  const dy = bsPt.y - stationPt.y;
  let bsAz = Math.atan2(dy, dx);
  if (bsAz < 0) bsAz += Math.PI * 2;

  return {
    id,
    name: jobName,
    zone: 2,
    scaleFactor: 0.9999,
    createdAt: now,
    points: [
      stationPt,
      bsPt,
      ctrlPt3,
      {
        id: `${id}_so1`,
        name: 'No.1+10',
        x: -35398.5,
        y: -18254.2,
        z: 42.45,
        code: '中心線',
        type: 'stakeout',
        createdAt: now,
        note: '計画道路中心杭',
      },
      {
        id: `${id}_so2`,
        name: 'BC-1',
        x: -35389.2,
        y: -18268.8,
        z: 42.62,
        code: '中心線',
        type: 'stakeout',
        createdAt: now,
        note: '曲線始点',
      },
      {
        id: `${id}_so3`,
        name: 'K-101',
        x: -35404.75,
        y: -18276.45,
        z: 42.31,
        code: '境界',
        type: 'stakeout',
        createdAt: now,
        note: '用地境界杭',
      },
      {
        id: `${id}_m1`,
        name: 'P101',
        x: -35407.82,
        y: -18228.14,
        z: 42.365,
        code: '道路端',
        type: 'measured',
        createdAt: now,
      },
      {
        id: `${id}_m2`,
        name: 'P102',
        x: -35396.15,
        y: -18221.6,
        z: 42.512,
        code: '側溝',
        type: 'measured',
        createdAt: now,
      },
    ],
    lines: [
      {
        id: `${id}_line_center`,
        name: '計画中心線',
        style: 'center',
        pointIds: [`${id}_so1`, `${id}_so2`],
      },
      {
        id: `${id}_line_road`,
        name: '現況道路端',
        style: 'road',
        pointIds: [`${id}_m1`, `${id}_m2`],
      },
    ],
    observations: [],
    inspections: [],
    photos: [],
    mapOverlay: null,
    traverseHistory: [],
    tieHistory: [],
    stationHistory: [
      {
        sessionId: `${id}_st_init`,
        setupAt: now.slice(11, 19),
        isOriented: true,
        setupConfirmed: true,
        method: 'known_backsight',
        stationName: stationPt.name,
        stationX: stationPt.x,
        stationY: stationPt.y,
        stationZ: stationPt.z,
        hi: 1.54,
        backsightName: bsPt.name,
        backsightX: bsPt.x,
        backsightY: bsPt.y,
        backsightZ: bsPt.z,
        backsightAzimuthRad: bsAz,
        backsightZeroOffsetRad: 0,
        residuals: {
          dX: 0.002,
          dY: -0.001,
          dZ: 0.003,
          dHzSec: 2,
        },
      },
    ],
    station: {
      sessionId: `${id}_st_init`,
      setupAt: now.slice(11, 19),
      isOriented: true,
      setupConfirmed: true,
      method: 'known_backsight',
      stationName: stationPt.name,
      stationX: stationPt.x,
      stationY: stationPt.y,
      stationZ: stationPt.z,
      hi: 1.54,
      backsightName: bsPt.name,
      backsightX: bsPt.x,
      backsightY: bsPt.y,
      backsightZ: bsPt.z,
      backsightAzimuthRad: bsAz,
      backsightZeroOffsetRad: 0,
      residuals: {
        dX: 0.002,
        dY: -0.001,
        dZ: 0.003,
        dHzSec: 2,
      },
    },
  };
}

export function createEmptyJob(jobName: string, id: string, zone = 2): SurveyJob {
  return {
    id,
    name: jobName,
    zone,
    scaleFactor: 0.9999,
    createdAt: new Date().toISOString(),
    points: [],
    lines: [],
    observations: [],
    inspections: [],
    photos: [],
    mapOverlay: null,
    traverseHistory: [],
    tieHistory: [],
    memos: [],
    structures: [],
    rounds: [],
    crossSections: [],
    alignmentRoute: null,
    stationHistory: [],
    station: {
      isOriented: false,
      setupConfirmed: false,
      method: 'known_backsight',
      stationName: '',
      stationX: 0,
      stationY: 0,
      stationZ: 0,
      hi: 1.5,
      backsightName: '',
      backsightX: 0,
      backsightY: 0,
      backsightZ: 0,
      backsightAzimuthRad: 0,
      backsightZeroOffsetRad: 0,
    },
  };
}
