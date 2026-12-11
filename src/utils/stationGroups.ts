import {
  RawObservation,
  RoundObservationRecord,
  StationSetup,
  SurveyJob,
  SurveyPoint,
} from '../types/survey';
import {calcAzimuthAndDist, calcPointFromPolar, normalizeRad} from './surveyMath';

export interface StationGroupSummary {
  key: string;
  sessionId?: string;
  stationName: string;
  backsightName?: string;
  setupAt?: string;
  isCurrent: boolean;
  stationSetup?: StationSetup;
  observations: RawObservation[];
  rounds: RoundObservationRecord[];
  points: SurveyPoint[];
}

export function buildStationGroups(params: {
  station: StationSetup;
  stationHistory?: StationSetup[];
  observations: RawObservation[];
  rounds?: RoundObservationRecord[];
  points?: SurveyPoint[];
}): StationGroupSummary[] {
  const {
    station,
    stationHistory = [],
    observations,
    rounds = [],
    points = [],
  } = params;

  const groupMap = new Map<string, StationGroupSummary>();
  const nameToFirstKey = new Map<string, string>();

  const registerStation = (st: StationSetup, isCurrent: boolean) => {
    if (!st.stationName && !st.sessionId) return;
    const key = st.sessionId || `name:${st.stationName}`;
    const existing = groupMap.get(key);
    if (existing) {
      if (isCurrent) existing.isCurrent = true;
      if (!existing.stationSetup) existing.stationSetup = st;
      if (!existing.backsightName && st.backsightName) existing.backsightName = st.backsightName;
      if (!existing.setupAt && st.setupAt) existing.setupAt = st.setupAt;
      return;
    }
    groupMap.set(key, {
      key,
      sessionId: st.sessionId,
      stationName: st.stationName || '名称未設定',
      backsightName: st.backsightName,
      setupAt: st.setupAt,
      isCurrent,
      stationSetup: st,
      observations: [],
      rounds: [],
      points: [],
    });
    if (st.stationName && !nameToFirstKey.has(st.stationName)) {
      nameToFirstKey.set(st.stationName, key);
    }
  };

  if (station.stationName || station.isOriented) {
    registerStation(station, true);
  }
  for (const hist of stationHistory) {
    const isCur = Boolean(
      (station.sessionId && hist.sessionId && station.sessionId === hist.sessionId) ||
        (!station.sessionId &&
          !hist.sessionId &&
          station.stationName &&
          station.stationName === hist.stationName)
    );
    registerStation(hist, isCur);
  }

  const ensureGroupForItem = (
    sessionId?: string,
    stationName?: string,
    backsightName?: string
  ): StationGroupSummary => {
    if (sessionId && groupMap.has(sessionId)) {
      const grp = groupMap.get(sessionId)!;
      if (!grp.backsightName && backsightName) grp.backsightName = backsightName;
      return grp;
    }
    if (sessionId) {
      const created: StationGroupSummary = {
        key: sessionId,
        sessionId,
        stationName: stationName || '名称未設定',
        backsightName,
        isCurrent: Boolean(station.sessionId && station.sessionId === sessionId),
        observations: [],
        rounds: [],
        points: [],
      };
      groupMap.set(sessionId, created);
      if (stationName && !nameToFirstKey.has(stationName)) {
        nameToFirstKey.set(stationName, sessionId);
      }
      return created;
    }
    if (stationName) {
      const matchedKey = nameToFirstKey.get(stationName) ?? `name:${stationName}`;
      if (!groupMap.has(matchedKey)) {
        groupMap.set(matchedKey, {
          key: matchedKey,
          stationName,
          backsightName,
          isCurrent: station.stationName === stationName,
          observations: [],
          rounds: [],
          points: [],
        });
        nameToFirstKey.set(stationName, matchedKey);
      }
      return groupMap.get(matchedKey)!;
    }
    const unassignedKey = 'unassigned';
    if (!groupMap.has(unassignedKey)) {
      groupMap.set(unassignedKey, {
        key: unassignedKey,
        stationName: '器械点未記録',
        isCurrent: false,
        observations: [],
        rounds: [],
        points: [],
      });
    }
    return groupMap.get(unassignedKey)!;
  };

  for (const obs of observations) {
    const grp = ensureGroupForItem(obs.stationSessionId, obs.stationName, obs.backsightName);
    grp.observations.push(obs);
  }

  for (const r of rounds) {
    const grp = ensureGroupForItem(r.stationSessionId, r.stationName, r.backsightName);
    grp.rounds.push(r);
  }

  for (const pt of points) {
    if (pt.stationSessionId || pt.stationName) {
      const grp = ensureGroupForItem(pt.stationSessionId, pt.stationName);
      grp.points.push(pt);
    }
  }

  return Array.from(groupMap.values()).sort((a, b) => {
    if (a.key === 'unassigned') return 1;
    if (b.key === 'unassigned') return -1;
    if (a.isCurrent !== b.isCurrent) return a.isCurrent ? -1 : 1;
    return 0;
  });
}

export function formatStationChipLabel(grp: StationGroupSummary): string {
  if (grp.key === 'unassigned') return '器械点未記録';
  const bsPart = grp.backsightName ? `→${grp.backsightName}` : '';
  return `${grp.stationName}${bsPart}`;
}

export interface RetroactiveStationEditParams {
  groupKey: string;
  newStation: {
    name: string;
    x: number;
    y: number;
    z: number;
    hi: number;
    hiUnset: boolean;
  };
  newBacksight?: {
    name: string;
    x: number;
    y: number;
    z: number;
  };
  azimuthMode: 'from_backsight' | 'manual_azimuth' | 'keep_zero_offset';
  manualAzimuthRad?: number;
  recalculate: boolean;
  ppm?: number;
  curvatureRefraction?: boolean;
}

export function recalculateStationGroupInJob(
  job: SurveyJob,
  params: RetroactiveStationEditParams
): {job: SurveyJob; updatedObsCount: number; updatedPointCount: number} {
  const {
    groupKey,
    newStation,
    newBacksight,
    azimuthMode,
    manualAzimuthRad,
    recalculate,
    ppm = 0,
    curvatureRefraction = true,
  } = params;

  const groups = buildStationGroups({
    station: job.station,
    stationHistory: job.stationHistory,
    observations: job.observations,
    rounds: job.rounds,
    points: job.points,
  });
  const targetGroup = groups.find((g) => g.key === groupKey);
  const oldSetup: StationSetup | undefined =
    targetGroup?.stationSetup ??
    (targetGroup?.isCurrent || groupKey === 'current' ? job.station : undefined);

  const isCurrentGroup = Boolean(
    targetGroup?.isCurrent ||
      groupKey === 'current' ||
      (job.station.sessionId && targetGroup?.sessionId === job.station.sessionId) ||
      (!job.station.sessionId &&
        targetGroup &&
        targetGroup.stationName === job.station.stationName)
  );

  const sessionId =
    targetGroup?.sessionId ||
    oldSetup?.sessionId ||
    `st_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

  const bsHaRad = oldSetup?.backsightObs
    ? oldSetup.backsightObs.haRad
    : oldSetup
    ? normalizeRad(oldSetup.backsightAzimuthRad - oldSetup.backsightZeroOffsetRad)
    : 0;

  let newBacksightAzimuthRad = oldSetup?.backsightAzimuthRad ?? 0;
  if (azimuthMode === 'manual_azimuth') {
    newBacksightAzimuthRad = normalizeRad(manualAzimuthRad ?? newBacksightAzimuthRad);
  } else if (azimuthMode === 'from_backsight' && newBacksight) {
    newBacksightAzimuthRad = calcAzimuthAndDist(
      newStation.x,
      newStation.y,
      newStation.z,
      newBacksight.x,
      newBacksight.y,
      newBacksight.z
    ).azimuthRad;
  }

  const newZeroOffsetRad =
    azimuthMode === 'keep_zero_offset'
      ? oldSetup?.backsightZeroOffsetRad ?? 0
      : normalizeRad(newBacksightAzimuthRad - bsHaRad);

  const nowTime = new Date().toLocaleTimeString('ja-JP', {hour12: false});
  const nextSetup: StationSetup = {
    ...(oldSetup ?? {
      method: 'known_backsight',
      stationName: newStation.name,
      stationX: newStation.x,
      stationY: newStation.y,
      stationZ: newStation.z,
      hi: newStation.hi,
      hiUnset: newStation.hiUnset,
      backsightAzimuthRad: newBacksightAzimuthRad,
      backsightZeroOffsetRad: newZeroOffsetRad,
      isOriented: true,
    }),
    sessionId,
    setupAt: oldSetup?.setupAt || nowTime,
    setupConfirmed: true,
    isOriented: true,
    method:
      oldSetup?.method === 'resection' && azimuthMode === 'keep_zero_offset'
        ? 'resection'
        : 'known_backsight',
    stationName: newStation.name,
    stationX: Number(newStation.x.toFixed(4)),
    stationY: Number(newStation.y.toFixed(4)),
    stationZ: Number(newStation.z.toFixed(4)),
    hi: newStation.hiUnset ? 0 : Number(newStation.hi.toFixed(4)),
    hiUnset: newStation.hiUnset,
    backsightName:
      newBacksight?.name ??
      (azimuthMode === 'manual_azimuth' ? undefined : oldSetup?.backsightName),
    backsightX:
      newBacksight !== undefined
        ? Number(newBacksight.x.toFixed(4))
        : oldSetup?.backsightX,
    backsightY:
      newBacksight !== undefined
        ? Number(newBacksight.y.toFixed(4))
        : oldSetup?.backsightY,
    backsightZ:
      newBacksight !== undefined
        ? Number(newBacksight.z.toFixed(4))
        : oldSetup?.backsightZ,
    backsightAzimuthRad: newBacksightAzimuthRad,
    backsightZeroOffsetRad: newZeroOffsetRad,
  };

  const targetObsIds = new Set(targetGroup?.observations.map((o) => o.id) ?? []);
  const oldGroupStationName = targetGroup?.stationName;

  const isTargetObs = (o: RawObservation): boolean => {
    if (targetObsIds.has(o.id)) return true;
    if (targetGroup?.sessionId && o.stationSessionId === targetGroup.sessionId) return true;
    if (
      !o.stationSessionId &&
      oldGroupStationName &&
      groupKey === `name:${oldGroupStationName}` &&
      o.stationName === oldGroupStationName
    ) {
      return true;
    }
    if (groupKey === 'unassigned' && !o.stationSessionId && !o.stationName) return true;
    return false;
  };

  const pointUpdates = new Map<string, {x: number; y: number; z: number}>();
  let updatedObsCount = 0;

  const nextObservations = job.observations.map((o) => {
    if (!isTargetObs(o)) return o;
    updatedObsCount++;
    if (!recalculate) {
      return {
        ...o,
        stationSessionId: sessionId,
        stationName: newStation.name,
        backsightName: nextSetup.backsightName,
      };
    }

    if (o.sd > 0) {
      const pos = calcPointFromPolar({
        stationX: nextSetup.stationX,
        stationY: nextSetup.stationY,
        stationZ: nextSetup.stationZ,
        hi: nextSetup.hiUnset ? 0 : nextSetup.hi,
        ht: o.htUnset ? 0 : o.ht,
        haRad: o.haRad,
        vaRad: o.vaRad,
        sd: o.sd,
        zeroOffsetRad: newZeroOffsetRad,
        scaleFactor: job.scaleFactor,
        prismConstMm: o.prismConstMm,
        ppm,
        face: o.face,
        curvatureRefraction,
      });
      const rx = Number(pos.x.toFixed(4));
      const ry = Number(pos.y.toFixed(4));
      const rz = Number(pos.z.toFixed(3));
      if (o.pointId) {
        pointUpdates.set(o.pointId, {x: rx, y: ry, z: rz});
      }
      return {
        ...o,
        stationSessionId: sessionId,
        stationName: newStation.name,
        backsightName: nextSetup.backsightName,
        x: rx,
        y: ry,
        z: rz,
        hd: Number(pos.hd.toFixed(4)),
        vd: Number(pos.vd.toFixed(4)),
      };
    }

    return {
      ...o,
      stationSessionId: sessionId,
      stationName: newStation.name,
      backsightName: nextSetup.backsightName,
    };
  });

  const targetRoundIds = new Set(targetGroup?.rounds.map((r) => r.id) ?? []);
  const nextRounds = (job.rounds ?? []).map((r) =>
    targetRoundIds.has(r.id)
      ? {
          ...r,
          stationSessionId: sessionId,
          stationName: newStation.name,
          backsightName: nextSetup.backsightName,
        }
      : r
  );

  const targetPointIdsFromGroup = new Set(targetGroup?.points.map((p) => p.id) ?? []);
  let updatedPointCount = 0;
  const nextPoints: SurveyPoint[] = job.points.map((pt) => {
    const newCoord = pointUpdates.get(pt.id);
    const belongsToGroup =
      newCoord !== undefined ||
      targetPointIdsFromGroup.has(pt.id) ||
      (targetGroup?.sessionId && pt.stationSessionId === targetGroup.sessionId);
    if (!belongsToGroup) return pt;
    updatedPointCount++;
    return {
      ...pt,
      ...(newCoord ?? {}),
      stationSessionId: sessionId,
      stationName: newStation.name,
    };
  });

  const prevHist = job.stationHistory ?? [];
  const histMatchIdx = prevHist.findIndex(
    (h) =>
      (targetGroup?.sessionId && h.sessionId === targetGroup.sessionId) ||
      h.sessionId === sessionId ||
      (!h.sessionId && oldGroupStationName && h.stationName === oldGroupStationName)
  );
  const nextHistory =
    histMatchIdx >= 0
      ? prevHist.map((h, i) => (i === histMatchIdx ? nextSetup : h))
      : [nextSetup, ...prevHist];

  return {
    job: {
      ...job,
      station: isCurrentGroup ? nextSetup : job.station,
      stationHistory: nextHistory,
      observations: nextObservations,
      rounds: nextRounds,
      points: nextPoints,
    },
    updatedObsCount,
    updatedPointCount,
  };
}
