import {BackgroundMapType} from '../types/survey';
import {latLonToTile} from './japanGeo';

const TILE_IDB_NAME = 's5_sokurimo_map_tiles_v1';
const TILE_IDB_VERSION = 1;
const STORE_TILES = 'tiles';
const AUTO_CACHE_KEY = 's5_offline_tile_autocache_v1';
const MAX_PREFETCH_TILES = 600;

export const MAX_TILE_ZOOM_BY_TYPE: Record<BackgroundMapType, number> = {
  gsi_pale: 18,
  gsi_std: 18,
  gsi_photo: 18,
  gsi_blank: 14,
  osm: 18,
  grid: 18,
};

interface CachedTileRecord {
  key: string;
  mapType: BackgroundMapType;
  z: number;
  x: number;
  y: number;
  blob: Blob;
  sizeBytes: number;
  savedAt: number;
}

export interface OfflineTileCacheStats {
  count: number;
  totalBytes: number;
  byMap: Partial<Record<BackgroundMapType, number>>;
}

export interface PrefetchProgress {
  done: number;
  total: number;
  downloaded: number;
  skipped: number;
  failed: number;
}

const tileObjectUrls = new Map<string, string>();
const inFlightResolves = new Map<string, Promise<string | null>>();
const missingTileKeys = new Set<string>();

export function buildBgTileUrl(
  type: BackgroundMapType,
  z: number,
  x: number,
  y: number
): string | null {
  switch (type) {
    case 'gsi_pale':
      return `https://cyberjapandata.gsi.go.jp/xyz/pale/${z}/${x}/${y}.png`;
    case 'gsi_std':
      return `https://cyberjapandata.gsi.go.jp/xyz/std/${z}/${x}/${y}.png`;
    case 'gsi_photo':
      return `https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/${z}/${x}/${y}.jpg`;
    case 'gsi_blank':
      return `https://cyberjapandata.gsi.go.jp/xyz/blank/${z}/${x}/${y}.png`;
    case 'osm':
      return `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;
    case 'grid':
    default:
      return null;
  }
}

export function getAutoCacheEnabled(): boolean {
  try {
    const raw = localStorage.getItem(AUTO_CACHE_KEY);
    return raw === null ? true : raw === 'true';
  } catch {
    return true;
  }
}

export function setAutoCacheEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(AUTO_CACHE_KEY, String(enabled));
  } catch {
    // ignore
  }
}

function openTileDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(TILE_IDB_NAME, TILE_IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_TILES)) {
        db.createObjectStore(STORE_TILES, {keyPath: 'key'});
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function getTileFromIdb(key: string): Promise<CachedTileRecord | null> {
  try {
    const db = await openTileDb();
    const res = await new Promise<CachedTileRecord | null>((resolve, reject) => {
      const tx = db.transaction(STORE_TILES, 'readonly');
      const req = tx.objectStore(STORE_TILES).get(key);
      req.onsuccess = () => resolve((req.result as CachedTileRecord) ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return res;
  } catch {
    return null;
  }
}

async function putTileToIdb(record: CachedTileRecord): Promise<void> {
  try {
    const db = await openTileDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_TILES, 'readwrite');
      tx.objectStore(STORE_TILES).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore quota errors
  }
}

async function getAllCachedTileKeys(): Promise<Set<string>> {
  try {
    const db = await openTileDb();
    const keys = await new Promise<string[]>((resolve, reject) => {
      const tx = db.transaction(STORE_TILES, 'readonly');
      const req = tx.objectStore(STORE_TILES).getAllKeys();
      req.onsuccess = () => resolve((req.result as string[]) ?? []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return new Set(keys);
  } catch {
    return new Set();
  }
}

function parseTileKey(key: string): {
  mapType: BackgroundMapType;
  z: number;
  x: number;
  y: number;
} | null {
  const m = key.match(/^(gsi_pale|gsi_std|gsi_photo|gsi_blank|osm)_(\d+)_(\d+)_(\d+)$/);
  if (!m) return null;
  return {
    mapType: m[1] as BackgroundMapType,
    z: parseInt(m[2], 10),
    x: parseInt(m[3], 10),
    y: parseInt(m[4], 10),
  };
}

export function getSyncCachedTileSrc(key: string): string | null {
  return tileObjectUrls.get(key) ?? null;
}

export function isKnownMissingTile(key: string): boolean {
  return missingTileKeys.has(key);
}

/**
 * Resolves a map tile URL:
 * 1) Memory ObjectURL cache
 * 2) IndexedDB persisted Blob cache (works 100% offline, including Android WebView)
 * 3) If online and auto-cache enabled, fetches via CORS and persists into IndexedDB
 */
export async function resolveMapTileSrc(
  key: string,
  remoteUrl: string
): Promise<string | null> {
  const mem = tileObjectUrls.get(key);
  if (mem) return mem;

  const existingPromise = inFlightResolves.get(key);
  if (existingPromise) return existingPromise;

  const task = (async (): Promise<string | null> => {
    const stored = await getTileFromIdb(key);
    if (stored?.blob) {
      const objUrl = URL.createObjectURL(stored.blob);
      tileObjectUrls.set(key, objUrl);
      missingTileKeys.delete(key);
      return objUrl;
    }

    const online = typeof navigator === 'undefined' ? true : navigator.onLine;
    if (!online) {
      return null;
    }

    if (!getAutoCacheEnabled()) {
      return remoteUrl;
    }

    try {
      const resp = await fetch(remoteUrl, {mode: 'cors'});
      if (!resp.ok) {
        if (resp.status === 404) {
          missingTileKeys.add(key);
        }
        return null;
      }
      const blob = await resp.blob();
      if (blob.size === 0) return null;
      const parsed = parseTileKey(key);
      if (parsed) {
        await putTileToIdb({
          key,
          mapType: parsed.mapType,
          z: parsed.z,
          x: parsed.x,
          y: parsed.y,
          blob,
          sizeBytes: blob.size,
          savedAt: Date.now(),
        });
      }
      const objUrl = URL.createObjectURL(blob);
      tileObjectUrls.set(key, objUrl);
      missingTileKeys.delete(key);
      return objUrl;
    } catch {
      // Fallback to direct URL if CORS fetch failed while online
      return remoteUrl;
    }
  })();

  inFlightResolves.set(key, task);
  try {
    return await task;
  } finally {
    inFlightResolves.delete(key);
  }
}

export function estimatePrefetchTiles(params: {
  mapType: BackgroundMapType;
  centerLat: number;
  centerLon: number;
  radiusMeters: number;
  minZoom?: number;
  maxZoom?: number;
}): Array<{key: string; url: string; z: number; x: number; y: number}> {
  const {mapType, centerLat, centerLon, radiusMeters} = params;
  if (mapType === 'grid') return [];
  if (!Number.isFinite(centerLat) || !Number.isFinite(centerLon)) return [];

  const maxAllowed = MAX_TILE_ZOOM_BY_TYPE[mapType] ?? 18;
  const maxZoom = Math.min(maxAllowed, params.maxZoom ?? maxAllowed);
  const minZoom = Math.max(5, Math.min(maxZoom, params.minZoom ?? Math.max(10, maxZoom - 4)));

  const cosLat = Math.max(0.2, Math.cos((centerLat * Math.PI) / 180));
  const dLat = radiusMeters / 111320;
  const dLon = radiusMeters / (111320 * cosLat);

  const list: Array<{key: string; url: string; z: number; x: number; y: number}> = [];

  for (let z = minZoom; z <= maxZoom; z++) {
    const nw = latLonToTile(centerLat + dLat, centerLon - dLon, z);
    const se = latLonToTile(centerLat - dLat, centerLon + dLon, z);
    const nTiles = Math.pow(2, z);
    const minTx = Math.max(0, Math.min(nw.tx, se.tx));
    const maxTx = Math.min(nTiles - 1, Math.max(nw.tx, se.tx));
    const minTy = Math.max(0, Math.min(nw.ty, se.ty));
    const maxTy = Math.min(nTiles - 1, Math.max(nw.ty, se.ty));

    for (let tx = minTx; tx <= maxTx; tx++) {
      for (let ty = minTy; ty <= maxTy; ty++) {
        const url = buildBgTileUrl(mapType, z, tx, ty);
        if (!url) continue;
        list.push({
          key: `${mapType}_${z}_${tx}_${ty}`,
          url,
          z,
          x: tx,
          y: ty,
        });
        if (list.length >= MAX_PREFETCH_TILES) {
          return list;
        }
      }
    }
  }
  return list;
}

export async function prefetchTileArea(params: {
  mapType: BackgroundMapType;
  centerLat: number;
  centerLon: number;
  radiusMeters: number;
  minZoom?: number;
  maxZoom?: number;
  signal?: AbortSignal;
  onProgress?: (progress: PrefetchProgress) => void;
}): Promise<PrefetchProgress> {
  const tiles = estimatePrefetchTiles(params);
  const total = tiles.length;
  if (total === 0) {
    const empty = {done: 0, total: 0, downloaded: 0, skipped: 0, failed: 0};
    params.onProgress?.(empty);
    return empty;
  }

  const cachedKeys = await getAllCachedTileKeys();
  let done = 0;
  let downloaded = 0;
  let skipped = 0;
  let failed = 0;

  const queue: typeof tiles = [];
  for (const t of tiles) {
    if (cachedKeys.has(t.key)) {
      skipped++;
      done++;
    } else {
      queue.push(t);
    }
  }
  params.onProgress?.({done, total, downloaded, skipped, failed});

  const concurrency = 4;
  let cursor = 0;

  const worker = async () => {
    while (cursor < queue.length) {
      if (params.signal?.aborted) return;
      const idx = cursor++;
      const tile = queue[idx];
      try {
        const resp = await fetch(tile.url, {
          mode: 'cors',
          signal: params.signal,
        });
        if (resp.ok) {
          const blob = await resp.blob();
          if (blob.size > 0) {
            await putTileToIdb({
              key: tile.key,
              mapType: params.mapType,
              z: tile.z,
              x: tile.x,
              y: tile.y,
              blob,
              sizeBytes: blob.size,
              savedAt: Date.now(),
            });
            const objUrl = URL.createObjectURL(blob);
            tileObjectUrls.set(tile.key, objUrl);
            missingTileKeys.delete(tile.key);
            downloaded++;
          } else {
            failed++;
          }
        } else {
          failed++;
        }
      } catch {
        if (params.signal?.aborted) return;
        failed++;
      }
      done++;
      params.onProgress?.({done, total, downloaded, skipped, failed});
    }
  };

  await Promise.all(
    Array.from({length: Math.min(concurrency, queue.length)}, () => worker())
  );

  const summary = {done, total, downloaded, skipped, failed};
  params.onProgress?.(summary);
  return summary;
}

export async function getOfflineTileCacheStats(): Promise<OfflineTileCacheStats> {
  try {
    const db = await openTileDb();
    const stats = await new Promise<OfflineTileCacheStats>((resolve, reject) => {
      const tx = db.transaction(STORE_TILES, 'readonly');
      const req = tx.objectStore(STORE_TILES).openCursor();
      let count = 0;
      let totalBytes = 0;
      const byMap: Partial<Record<BackgroundMapType, number>> = {};

      req.onsuccess = () => {
        const cursor = req.result;
        if (cursor) {
          const val = cursor.value as CachedTileRecord;
          count++;
          totalBytes += val.sizeBytes || val.blob?.size || 0;
          if (val.mapType) {
            byMap[val.mapType] = (byMap[val.mapType] ?? 0) + 1;
          }
          cursor.continue();
        } else {
          resolve({count, totalBytes, byMap});
        }
      };
      req.onerror = () => reject(req.error);
    });
    db.close();
    return stats;
  } catch {
    return {count: 0, totalBytes: 0, byMap: {}};
  }
}

export async function clearOfflineTileCache(mapType?: BackgroundMapType): Promise<void> {
  try {
    const db = await openTileDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_TILES, 'readwrite');
      const store = tx.objectStore(STORE_TILES);
      if (!mapType) {
        store.clear();
      } else {
        const req = store.openCursor();
        req.onsuccess = () => {
          const cursor = req.result;
          if (cursor) {
            const val = cursor.value as CachedTileRecord;
            if (val.mapType === mapType) {
              cursor.delete();
            }
            cursor.continue();
          }
        };
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }

  for (const [k, url] of tileObjectUrls.entries()) {
    if (!mapType || k.startsWith(`${mapType}_`)) {
      URL.revokeObjectURL(url);
      tileObjectUrls.delete(k);
    }
  }
  if (!mapType) {
    missingTileKeys.clear();
  }
}

export function formatBytesCompact(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
