/**
 * Pure, deterministic export & web-player packaging utilities for Slice 08.
 * Decoupled from React/DOM so layout, scheduling, atlas manifests, filenames,
 * and embed code are unit-tested cleanly with `node:test`.
 */

export interface SpriteFrameRect {
  index: number;
  timeSec: number;
  col: number;
  row: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SpriteSheetLayout {
  frameCount: number;
  columns: number;
  rows: number;
  frameWidth: number;
  frameHeight: number;
  sheetWidth: number;
  sheetHeight: number;
  frames: SpriteFrameRect[];
}

export interface HayatSpriteAtlasV1 {
  format: 'HAYAT2D_SPRITE_ATLAS';
  version: 1;
  projectId: string;
  clipName: string;
  fps: number;
  durationSec: number;
  sheetWidth: number;
  sheetHeight: number;
  frameWidth: number;
  frameHeight: number;
  columns: number;
  rows: number;
  frames: SpriteFrameRect[];
}

export interface ExportFrameStep {
  index: number;
  timeSec: number;
  dtSec: number;
}

/**
 * Computes a deterministic frame capture schedule across `[0, duration)` at `fps`,
 * bounded by `maxFrames` so sprite sheets stay GPU-texture friendly.
 */
export function computeExportFrameSchedule(params: {
  durationSec: number;
  fps: number;
  maxFrames?: number;
}): ExportFrameStep[] {
  const safeDuration = Math.max(0.1, params.durationSec);
  const safeFps = Math.max(1, Math.min(60, Math.round(params.fps)));
  const cap = Math.max(1, Math.min(120, params.maxFrames ?? 48));

  const rawCount = Math.max(1, Math.round(safeDuration * safeFps));
  const frameCount = Math.min(cap, rawCount);
  const dtSec = safeDuration / frameCount;

  const steps: ExportFrameStep[] = [];
  for (let i = 0; i < frameCount; i++) {
    steps.push({
      index: i,
      timeSec: Number((i * dtSec).toFixed(5)),
      dtSec: i === 0 ? 0 : dtSec,
    });
  }
  return steps;
}

/**
 * Computes compact power-of-two-friendly grid dimensions and pixel rectangles for a
 * transparent PNG sprite sheet.
 */
export function computeSpriteSheetLayout(params: {
  frameCount: number;
  frameWidth: number;
  frameHeight: number;
  fps: number;
  durationSec: number;
  maxColumns?: number;
}): SpriteSheetLayout {
  const frameCount = Math.max(1, Math.floor(params.frameCount));
  const frameWidth = Math.max(16, Math.floor(params.frameWidth));
  const frameHeight = Math.max(16, Math.floor(params.frameHeight));
  const maxCols = Math.max(1, Math.floor(params.maxColumns ?? 8));

  const columns = Math.min(frameCount, Math.min(maxCols, Math.ceil(Math.sqrt(frameCount))));
  const rows = Math.ceil(frameCount / columns);
  const dtSec = Math.max(0.001, params.durationSec) / frameCount;

  const frames: SpriteFrameRect[] = [];
  for (let i = 0; i < frameCount; i++) {
    const col = i % columns;
    const row = Math.floor(i / columns);
    frames.push({
      index: i,
      timeSec: Number((i * dtSec).toFixed(5)),
      col,
      row,
      x: col * frameWidth,
      y: row * frameHeight,
      width: frameWidth,
      height: frameHeight,
    });
  }

  return {
    frameCount,
    columns,
    rows,
    frameWidth,
    frameHeight,
    sheetWidth: columns * frameWidth,
    sheetHeight: rows * frameHeight,
    frames,
  };
}

export function buildSpriteAtlasManifest(params: {
  projectId: string;
  clipName: string;
  fps: number;
  durationSec: number;
  layout: SpriteSheetLayout;
}): HayatSpriteAtlasV1 {
  return {
    format: 'HAYAT2D_SPRITE_ATLAS',
    version: 1,
    projectId: params.projectId,
    clipName: params.clipName,
    fps: params.fps,
    durationSec: params.durationSec,
    sheetWidth: params.layout.sheetWidth,
    sheetHeight: params.layout.sheetHeight,
    frameWidth: params.layout.frameWidth,
    frameHeight: params.layout.frameHeight,
    columns: params.layout.columns,
    rows: params.layout.rows,
    frames: params.layout.frames,
  };
}

export function buildExportFilename(
  projectId: string,
  suffix: string,
  extension: string
): string {
  const safeBase =
    projectId
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'hayat-project';
  const cleanExt = extension.replace(/^\.+/, '');
  const cleanSuffix = suffix.trim().replace(/[^a-z0-9-_]+/gi, '-');
  return cleanSuffix ? `${safeBase}-${cleanSuffix}.${cleanExt}` : `${safeBase}.${cleanExt}`;
}

export function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function buildPlayerEmbedSnippet(params: {
  origin: string;
  fixtureOrSource?: string;
  width?: number;
  height?: number;
  autoplay?: boolean;
  interactive?: boolean;
  backdrop?: 'transparent' | 'dark' | 'light';
}): string {
  const origin = params.origin.replace(/\/+$/, '');
  const query = new URLSearchParams();
  if (params.fixtureOrSource === 'studio') {
    query.set('source', 'studio');
  } else {
    query.set('fixture', params.fixtureOrSource || 'coral-puppet');
  }
  query.set('embed', '1');
  if (params.autoplay !== undefined) query.set('autoplay', params.autoplay ? '1' : '0');
  if (params.interactive !== undefined) query.set('track', params.interactive ? '1' : '0');
  if (params.backdrop) query.set('backdrop', params.backdrop);

  const w = Math.max(160, Math.round(params.width ?? 480));
  const h = Math.max(160, Math.round(params.height ?? 480));
  const src = `${origin}/player?${query.toString()}`;
  return `<iframe src="${src}" width="${w}" height="${h}" style="border:0;background:transparent;" allow="autoplay" title="Hayat2D Interactive Rig"></iframe>`;
}

/**
 * Local IndexedDB handoff store so Studio can launch the live `/player?source=studio`
 * page with the exact authored `HAYAT2D_RUNTIME` v1 bundle (even multi-MB custom PSD rigs).
 */
const PLAYER_DB_NAME = 'hayat2d-runtime-handoff-v1';
const PLAYER_STORE = 'bundles';
const PLAYER_KEY = 'active-studio-runtime';

function openPlayerHandoffDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable'));
      return;
    }
    const req = indexedDB.open(PLAYER_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(PLAYER_STORE)) {
        db.createObjectStore(PLAYER_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open handoff DB'));
  });
}

export async function saveStudioRuntimeHandoff(bundleJson: string): Promise<boolean> {
  try {
    const db = await openPlayerHandoffDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(PLAYER_STORE, 'readwrite');
      tx.objectStore(PLAYER_STORE).put(
        { bundleJson, savedAt: new Date().toISOString() },
        PLAYER_KEY
      );
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to save runtime handoff'));
    });
    db.close();
    return true;
  } catch {
    return false;
  }
}

export async function loadStudioRuntimeHandoff(): Promise<string | null> {
  try {
    const db = await openPlayerHandoffDb();
    const record = await new Promise<{ bundleJson?: string } | undefined>((resolve, reject) => {
      const tx = db.transaction(PLAYER_STORE, 'readonly');
      const req = tx.objectStore(PLAYER_STORE).get(PLAYER_KEY);
      req.onsuccess = () => resolve(req.result as { bundleJson?: string } | undefined);
      req.onerror = () => reject(req.error ?? new Error('Failed to load runtime handoff'));
    });
    db.close();
    return typeof record?.bundleJson === 'string' ? record.bundleJson : null;
  } catch {
    return null;
  }
}
