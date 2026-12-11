export interface CadLabelCandidateInput {
  id: string;
  kind: 'point' | 'structure' | 'gis';
  text: string;
  badgeText?: string;
  sx: number;
  sy: number;
  markerRadius: number;
  priority: number;
  alwaysShow?: boolean;
  fontSize: number;
  fontWeight: number;
  fill: string;
  badgeFill?: string;
  badgeBg?: string;
  meta?: unknown;
}

export interface CadObstacleRect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  softPenalty?: number;
}

export interface CadPlacedLabel {
  id: string;
  kind: 'point' | 'structure' | 'gis';
  text: string;
  badgeText?: string;
  anchorSx: number;
  anchorSy: number;
  labelX: number;
  labelY: number;
  textAnchor: 'start' | 'middle' | 'end';
  boxX: number;
  boxY: number;
  boxW: number;
  boxH: number;
  fontSize: number;
  fontWeight: number;
  fill: string;
  badgeFill?: string;
  badgeBg?: string;
  hasLeader: boolean;
  leaderFromX: number;
  leaderFromY: number;
  leaderToX: number;
  leaderToY: number;
  meta?: unknown;
}

export interface CadLabelLayoutResult {
  placed: CadPlacedLabel[];
  hiddenCount: number;
}

/**
 * Estimates pixel width of mixed Japanese / ASCII label strings.
 */
export function estimateCadTextWidth(text: string, fontSize: number): number {
  let w = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (
      (code >= 0x3000 && code <= 0x9fff) ||
      (code >= 0xff00 && code <= 0xffef) ||
      (code >= 0x20000 && code <= 0x2fa1f)
    ) {
      w += fontSize * 0.98;
    } else if (code >= 0x30 && code <= 0x39) {
      w += fontSize * 0.62;
    } else if (code === 0x2e || code === 0x2d || code === 0x5f || code === 0x20) {
      w += fontSize * 0.36;
    } else {
      w += fontSize * 0.65;
    }
  }
  return w;
}

interface Box {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

function overlapArea(a: Box, b: Box): number {
  const ix = Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1);
  if (ix <= 0) return 0;
  const iy = Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1);
  if (iy <= 0) return 0;
  return ix * iy;
}

function clampLeaderAnchorOnBox(
  sx: number,
  sy: number,
  box: Box
): {x: number; y: number} {
  const cx = Math.max(box.x1, Math.min(box.x2, sx));
  const cy = Math.max(box.y1, Math.min(box.y2, sy));
  return {x: cx, y: cy};
}

export function computeCadLabelLayout(params: {
  items: CadLabelCandidateInput[];
  viewWidth: number;
  viewHeight: number;
  markerObstacles: CadObstacleRect[];
  extraObstacles?: CadObstacleRect[];
  avoidOverlap?: boolean;
}): CadLabelLayoutResult {
  const {
    items,
    viewWidth,
    viewHeight,
    markerObstacles,
    extraObstacles = [],
    avoidOverlap = true,
  } = params;

  if (items.length === 0) {
    return {placed: [], hiddenCount: 0};
  }

  // Fallback legacy/all-labels mode when user turns overlap avoidance off
  if (!avoidOverlap) {
    const placed: CadPlacedLabel[] = items.map((item) => {
      const badgeW = item.badgeText
        ? estimateCadTextWidth(item.badgeText, Math.max(9.5, item.fontSize - 2)) + 10
        : 0;
      const textW = estimateCadTextWidth(item.text, item.fontSize);
      const boxW = Math.max(badgeW + (badgeW > 0 ? 4 : 0) + textW, 18) + 8;
      const boxH = item.fontSize + 6;
      const lx = item.sx + item.markerRadius + 5;
      const ly = item.sy + item.fontSize * 0.35;
      return {
        id: item.id,
        kind: item.kind,
        text: item.text,
        badgeText: item.badgeText,
        anchorSx: item.sx,
        anchorSy: item.sy,
        labelX: lx,
        labelY: ly,
        textAnchor: 'start',
        boxX: lx - 4,
        boxY: item.sy - boxH / 2,
        boxW,
        boxH,
        fontSize: item.fontSize,
        fontWeight: item.fontWeight,
        fill: item.fill,
        badgeFill: item.badgeFill,
        badgeBg: item.badgeBg,
        hasLeader: false,
        leaderFromX: item.sx,
        leaderFromY: item.sy,
        leaderToX: lx,
        leaderToY: item.sy,
        meta: item.meta,
      };
    });
    return {placed, hiddenCount: 0};
  }

  // Sort higher priority first; stable tie-breaker near viewport center
  const midX = viewWidth / 2;
  const midY = viewHeight / 2;
  const sorted = [...items].sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    const da = Math.hypot(a.sx - midX, a.sy - midY);
    const db = Math.hypot(b.sx - midX, b.sy - midY);
    return da - db;
  });

  const maxItemsToPlace = 240;
  const evalItems =
    sorted.length > maxItemsToPlace ? sorted.slice(0, maxItemsToPlace) : sorted;
  const placedBoxes: Box[] = [];
  const placed: CadPlacedLabel[] = [];
  let hiddenCount = Math.max(0, sorted.length - evalItems.length);

  const padX = 4;
  const padY = 3;
  const safeTop = 4;
  const safeBottom = Math.max(32, viewHeight - 26);
  const safeLeft = 4;
  const safeRight = Math.max(40, viewWidth - 4);

  // Direction offsets: (ux, uy, textAnchor, baselineShift)
  // Ordered to keep classic right-side preference when open, then neat diagonal/vertical/left quadrants
  const directions: Array<{
    ux: number;
    uy: number;
    anchor: 'start' | 'middle' | 'end';
    vBias: 'middle' | 'top' | 'bottom';
  }> = [
    {ux: 1, uy: 0, anchor: 'start', vBias: 'middle'},
    {ux: 0.78, uy: -0.78, anchor: 'start', vBias: 'top'},
    {ux: 0.78, uy: 0.78, anchor: 'start', vBias: 'bottom'},
    {ux: 0, uy: -1, anchor: 'middle', vBias: 'top'},
    {ux: 0, uy: 1, anchor: 'middle', vBias: 'bottom'},
    {ux: -1, uy: 0, anchor: 'end', vBias: 'middle'},
    {ux: -0.78, uy: -0.78, anchor: 'end', vBias: 'top'},
    {ux: -0.78, uy: 0.78, anchor: 'end', vBias: 'bottom'},
  ];

  for (const item of evalItems) {
    const badgeFontSize = Math.max(9.5, item.fontSize - 2);
    const badgeW = item.badgeText ? estimateCadTextWidth(item.badgeText, badgeFontSize) + 10 : 0;
    const textW = estimateCadTextWidth(item.text, item.fontSize);
    const contentW = badgeW > 0 ? badgeW + 4 + textW : textW;
    const boxW = Math.max(18, contentW) + padX * 2;
    const boxH = item.fontSize + padY * 2 + 1;

    const r1 = item.markerRadius + 5;
    const r2 = item.markerRadius + 21;
    const r3 = item.markerRadius + 38;
    const rings = item.alwaysShow
      ? [
          {dist: r1, isLeader: false, ringPenalty: 0},
          {dist: r2, isLeader: true, ringPenalty: 120},
          {dist: r3, isLeader: true, ringPenalty: 280},
        ]
      : [
          {dist: r1, isLeader: false, ringPenalty: 0},
          {dist: r2, isLeader: true, ringPenalty: 140},
        ];

    let bestCandidate: {
      box: Box;
      labelX: number;
      labelY: number;
      anchor: 'start' | 'middle' | 'end';
      hasLeader: boolean;
      score: number;
      labelOverlap: number;
    } | null = null;

    for (let ringIdx = 0; ringIdx < rings.length; ringIdx++) {
      const ring = rings[ringIdx];
      for (let dirIdx = 0; dirIdx < directions.length; dirIdx++) {
        const dir = directions[dirIdx];
        const px = item.sx + dir.ux * ring.dist;
        const py = item.sy + dir.uy * ring.dist;

        let boxX: number;
        if (dir.anchor === 'start') {
          boxX = px - padX;
        } else if (dir.anchor === 'end') {
          boxX = px - boxW + padX;
        } else {
          boxX = px - boxW / 2;
        }

        let boxY: number;
        if (dir.vBias === 'top') {
          boxY = py - boxH;
        } else if (dir.vBias === 'bottom') {
          boxY = py;
        } else {
          boxY = py - boxH / 2;
        }

        const box: Box = {
          x1: boxX,
          y1: boxY,
          x2: boxX + boxW,
          y2: boxY + boxH,
        };

        // Bounds check against viewport edges
        const outOfBounds =
          box.x1 < safeLeft ||
          box.x2 > safeRight ||
          box.y1 < safeTop ||
          box.y2 > safeBottom;

        if (outOfBounds && !item.alwaysShow) {
          continue;
        }

        // Check overlap against already placed labels
        let labelOverlap = 0;
        for (let i = 0; i < placedBoxes.length; i++) {
          const area = overlapArea(box, placedBoxes[i]);
          if (area > 0) {
            labelOverlap += area;
            if (!item.alwaysShow) break;
          }
        }

        if (labelOverlap > 0 && !item.alwaysShow) {
          continue;
        }

        // Check overlap against point/structure markers
        let markerPenalty = 0;
        let markerHardHit = false;
        for (let i = 0; i < markerObstacles.length; i++) {
          const m = markerObstacles[i];
          const area = overlapArea(box, m);
          if (area > 0) {
            markerPenalty += area * 12;
            // If it covers more than ~35% of another marker, avoid in non-critical cases
            const mArea = Math.max(1, (m.x2 - m.x1) * (m.y2 - m.y1));
            if (area / mArea > 0.35) {
              markerHardHit = true;
            }
          }
        }

        if (markerHardHit && !item.alwaysShow && ringIdx === 0) {
          // Try another quadrant or Ring 2 first before touching another marker
          continue;
        }

        // Check soft/hard HUD & memo obstacles
        let extraPenalty = 0;
        for (let i = 0; i < extraObstacles.length; i++) {
          const ex = extraObstacles[i];
          const area = overlapArea(box, ex);
          if (area > 0) {
            extraPenalty += area * (ex.softPenalty ?? 8);
          }
        }

        const oobPenalty = outOfBounds
          ? (Math.max(0, safeLeft - box.x1) +
              Math.max(0, box.x2 - safeRight) +
              Math.max(0, safeTop - box.y1) +
              Math.max(0, box.y2 - safeBottom)) *
            40
          : 0;

        const totalScore =
          labelOverlap * 100 +
          markerPenalty +
          extraPenalty +
          oobPenalty +
          ring.ringPenalty +
          dirIdx * 2;

        const labelY = boxY + boxH / 2 + item.fontSize * 0.34;
        const labelX =
          dir.anchor === 'start'
            ? boxX + padX
            : dir.anchor === 'end'
            ? boxX + boxW - padX
            : boxX + boxW / 2;

        if (!bestCandidate || totalScore < bestCandidate.score) {
          bestCandidate = {
            box,
            labelX,
            labelY,
            anchor: dir.anchor,
            hasLeader: ring.isLeader,
            score: totalScore,
            labelOverlap,
          };
        }

        // Perfect clean slot in Ring 1 without hitting any marker/HUD → take immediately
        if (ringIdx === 0 && labelOverlap === 0 && markerPenalty === 0 && extraPenalty === 0 && !outOfBounds) {
          break;
        }
      }

      if (
        bestCandidate &&
        bestCandidate.labelOverlap === 0 &&
        bestCandidate.score < 200
      ) {
        break;
      }
    }

    if (!bestCandidate) {
      hiddenCount++;
      continue;
    }

    const chosen = bestCandidate;
    placedBoxes.push(chosen.box);

    const boxCenterX = (chosen.box.x1 + chosen.box.x2) / 2;
    const boxCenterY = (chosen.box.y1 + chosen.box.y2) / 2;
    const targetEdge = clampLeaderAnchorOnBox(item.sx, item.sy, chosen.box);
    const dx = targetEdge.x - item.sx;
    const dy = targetEdge.y - item.sy;
    const dist = Math.hypot(dx, dy);
    const startOffset = Math.min(dist, item.markerRadius + 1);
    const leaderFromX = dist > 1 ? item.sx + (dx / dist) * startOffset : item.sx;
    const leaderFromY = dist > 1 ? item.sy + (dy / dist) * startOffset : item.sy;
    // Slight inset if box edge vs center
    const leaderToX = targetEdge.x || boxCenterX;
    const leaderToY = targetEdge.y || boxCenterY;

    placed.push({
      id: item.id,
      kind: item.kind,
      text: item.text,
      badgeText: item.badgeText,
      anchorSx: item.sx,
      anchorSy: item.sy,
      labelX: chosen.labelX,
      labelY: chosen.labelY,
      textAnchor: chosen.anchor,
      boxX: chosen.box.x1,
      boxY: chosen.box.y1,
      boxW: chosen.box.x2 - chosen.box.x1,
      boxH: chosen.box.y2 - chosen.box.y1,
      fontSize: item.fontSize,
      fontWeight: item.fontWeight,
      fill: item.fill,
      badgeFill: item.badgeFill,
      badgeBg: item.badgeBg,
      hasLeader: chosen.hasLeader && dist > item.markerRadius + 8,
      leaderFromX,
      leaderFromY,
      leaderToX,
      leaderToY,
      meta: item.meta,
    });
  }

  return {placed, hiddenCount};
}
