import {SurveyPoint} from '../types/survey';

/**
 * Normalize full-width ASCII characters (e.g. Ｇ, ＧＴ, １) and full-width spaces/dashes
 * into canonical half-width ASCII for reliable prefix extraction & comparison.
 */
export function normalizePointMatchText(text: string): string {
  return text
    .replace(/[\uFF01-\uFF5E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
    .replace(/\u3000/g, ' ')
    .replace(/[－―‐−]/g, '-')
    .trim();
}

export const NUMERIC_ONLY_PREFIX_KEY = '__NUMERIC_ONLY__';

/**
 * Extracts the point-name prefix strictly distinguishing tokens like "G" vs "GT".
 * Examples:
 * - "G1", "G-1", "G01", "Ｇ１" -> "G"
 * - "GT1", "GT-1", "GT01", "ＧＴ１" -> "GT"
 * - "ST-A1" -> "ST-A"
 * - "No.1" -> "No"
 * - "101" -> "" (numeric-only)
 */
export function extractPointPrefix(name: string): string {
  const n = normalizePointMatchText(name);
  if (!n) return '';
  if (/^\d/.test(n)) return '';
  const match = n.match(/^([^\d\s/()]+?(?:[-_.]+[^\d\s/()]+)*?)(?=[-_.]*\d|$)/);
  if (!match) return '';
  return match[1].replace(/[-_.]+$/, '');
}

/**
 * Checks whether a single normalized prefix token matches a point name strictly.
 * Critical rule: "G" (or "Ｇ") matches "G1", "G-1", "G_01", "G",
 * and NEVER matches "GT1", "GT-1", "GM1" (where the next char is another letter).
 */
function matchSinglePrefixToken(pointName: string, rawToken: string): boolean {
  const token = normalizePointMatchText(rawToken);
  if (!token) return false;
  const n = normalizePointMatchText(pointName);
  if (!n) return false;

  if (token === NUMERIC_ONLY_PREFIX_KEY || token === '(数字のみ)') {
    return /^\d/.test(n);
  }

  const qUpper = token.toUpperCase();
  const nUpper = n.toUpperCase();
  if (!nUpper.startsWith(qUpper)) return false;

  const rest = nUpper.slice(qUpper.length);
  if (rest === '') return true;

  const lastQueryChar = qUpper.charAt(qUpper.length - 1);
  const nextChar = rest.charAt(0);

  // If the query ended with a separator (- _ . /), any following char is valid
  if (/^[-_./\s]$/.test(lastQueryChar)) {
    return true;
  }

  // If the query ended with a digit (e.g. "P1"), avoid matching "P10" while matching "P1-2" or "P1A"
  if (/^\d$/.test(lastQueryChar)) {
    return !/^\d/.test(nextChar);
  }

  // Query ends with a letter/word char (e.g. "G", "GT", "基準"):
  // Next char must be a digit, separator, or bracket — NOT another letter/word char!
  return /^[\d\-_./\s()[\]]$/.test(nextChar);
}

/**
 * Supports comma / Japanese-comma / whitespace separated prefix queries (e.g. "G" or "G, K").
 * Strictly distinguishes "G" from "GT" and treats full-width "Ｇ" identically to "G".
 */
export function matchPointPrefixStrict(pointName: string, rawQuery: string): boolean {
  const tokens = rawQuery
    .split(/[,、\s]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  if (tokens.length === 0) return false;
  return tokens.some((tok) => matchSinglePrefixToken(pointName, tok));
}

export function isSimaImportedPoint(pt: SurveyPoint): boolean {
  return pt.code === 'SIMA読込' || pt.id.startsWith('sim_');
}

export function getVisiblePoints(
  points: SurveyPoint[],
  hiddenPointIds?: string[]
): SurveyPoint[] {
  if (!hiddenPointIds || hiddenPointIds.length === 0) return points;
  const hiddenSet = new Set(hiddenPointIds);
  return points.filter((p) => !hiddenSet.has(p.id));
}

export interface PointPrefixGroup {
  key: string;
  label: string;
  points: SurveyPoint[];
  visibleCount: number;
  simaCount: number;
}

export function buildPointPrefixGroups(
  points: SurveyPoint[],
  hiddenSet: Set<string>
): PointPrefixGroup[] {
  const map = new Map<string, PointPrefixGroup>();
  for (const pt of points) {
    const rawPrefix = extractPointPrefix(pt.name);
    const key = rawPrefix ? rawPrefix.toUpperCase() : NUMERIC_ONLY_PREFIX_KEY;
    const label = rawPrefix || '(数字のみ)';
    let grp = map.get(key);
    if (!grp) {
      grp = {
        key,
        label,
        points: [],
        visibleCount: 0,
        simaCount: 0,
      };
      map.set(key, grp);
    }
    grp.points.push(pt);
    if (!hiddenSet.has(pt.id)) grp.visibleCount += 1;
    if (isSimaImportedPoint(pt)) grp.simaCount += 1;
  }

  return Array.from(map.values()).sort((a, b) => {
    if (a.key === NUMERIC_ONLY_PREFIX_KEY) return 1;
    if (b.key === NUMERIC_ONLY_PREFIX_KEY) return -1;
    return a.label.localeCompare(b.label, 'ja', {numeric: true});
  });
}
