/**
 * A tiny, bounded bridge between destructive raster strokes and Konva image presentation.
 *
 * The document remains authoritative through its immutable PNG `src`. The cached canvas is only
 * accepted for that exact string, so undo/redo, collaboration, page changes, and stale mutations
 * fail closed without introducing a second document model. Keeping the just-encoded surface lets
 * the next stroke skip PNG decode and lets Konva present the exact pixels while its canonical
 * `Image` continues decoding in the background.
 */

const STUDIO_RASTER_SURFACE_CACHE_MAX_ENTRIES = 2;
const STUDIO_RASTER_SURFACE_CACHE_MAX_PIXELS = 24 * 1024 * 1024;
const STUDIO_RASTER_SURFACE_CACHE_IDLE_MS = 45_000;

interface StudioRasterEditSurfaceEntry {
  readonly height: number;
  readonly pixels: number;
  readonly surface: HTMLCanvasElement;
  readonly width: number;
}

const entries = new Map<string, StudioRasterEditSurfaceEntry>();
const listeners = new Set<() => void>();
let idleTimer: ReturnType<typeof setTimeout> | null = null;

function notifyStudioRasterEditSurfaceListeners(): void {
  for (const listener of listeners) listener();
}

function cancelStudioRasterEditSurfaceIdleTimer(): void {
  if (idleTimer === null) return;
  clearTimeout(idleTimer);
  idleTimer = null;
}

function scheduleStudioRasterEditSurfaceIdleClear(): void {
  cancelStudioRasterEditSurfaceIdleTimer();
  if (entries.size === 0) return;
  idleTimer = setTimeout(() => {
    idleTimer = null;
    if (entries.size === 0) return;
    entries.clear();
    notifyStudioRasterEditSurfaceListeners();
  }, STUDIO_RASTER_SURFACE_CACHE_IDLE_MS);
}

function touchStudioRasterEditSurfaceEntry(
  src: string,
  entry: StudioRasterEditSurfaceEntry,
): void {
  entries.delete(src);
  entries.set(src, entry);
  scheduleStudioRasterEditSurfaceIdleClear();
}

function trimStudioRasterEditSurfaceCache(): void {
  let pixels = 0;
  for (const entry of entries.values()) pixels += entry.pixels;
  while (
    entries.size > STUDIO_RASTER_SURFACE_CACHE_MAX_ENTRIES
    || pixels > STUDIO_RASTER_SURFACE_CACHE_MAX_PIXELS
  ) {
    const oldest = entries.entries().next().value as
      | [string, StudioRasterEditSurfaceEntry]
      | undefined;
    if (!oldest) break;
    entries.delete(oldest[0]);
    pixels -= oldest[1].pixels;
  }
}

/**
 * 등록한 뒤 크기가 바뀐 캔버스는 내용이 지워진 것이므로 항목을 버리고 없는 것으로 다룬다. 화면은 정본 PNG로
 * 넘어간다. 렌더 도중에도 부르므로 구독자에게 알리지 않는다(다시 읽어도 결과는 같다).
 */
function readStudioRasterEditSurfaceEntry(src: string): StudioRasterEditSurfaceEntry | null {
  const entry = entries.get(src);
  if (!entry) return null;
  if (entry.surface.width === entry.width && entry.surface.height === entry.height) return entry;
  entries.delete(src);
  return null;
}

/** Pure snapshot used by `useSyncExternalStore`; it deliberately does not mutate LRU order. */
export function getStudioRasterEditSurfaceSnapshot(src: string): HTMLCanvasElement | null {
  return readStudioRasterEditSurfaceEntry(src)?.surface ?? null;
}

/** Operation-time lookup. A hit refreshes the short idle lease and LRU order. */
export function takeStudioRasterEditSurface(src: string): HTMLCanvasElement | null {
  const entry = readStudioRasterEditSurfaceEntry(src);
  if (!entry) return null;
  touchStudioRasterEditSurfaceEntry(src, entry);
  return entry.surface;
}

/**
 * Publishes an immutable, fully rendered canvas for its exact encoded PNG authority string.
 * Callers must not mutate the canvas after registering it.
 */
export function rememberStudioRasterEditSurface(
  src: string,
  surface: HTMLCanvasElement,
): void {
  const width = Number(surface.width);
  const height = Number(surface.height);
  const pixels = width * height;
  if (
    !src
    || !Number.isSafeInteger(width)
    || !Number.isSafeInteger(height)
    || width <= 0
    || height <= 0
    || !Number.isSafeInteger(pixels)
    || pixels > STUDIO_RASTER_SURFACE_CACHE_MAX_PIXELS
  ) return;

  const current = entries.get(src);
  if (current?.surface === surface && current.width === width && current.height === height) {
    touchStudioRasterEditSurfaceEntry(src, current);
    return;
  }
  entries.delete(src);
  entries.set(src, { height, pixels, surface, width });
  trimStudioRasterEditSurfaceCache();
  scheduleStudioRasterEditSurfaceIdleClear();
  notifyStudioRasterEditSurfaceListeners();
}

export function subscribeStudioRasterEditSurfaces(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function clearStudioRasterEditSurfaces(): void {
  cancelStudioRasterEditSurfaceIdleTimer();
  if (entries.size === 0) return;
  entries.clear();
  notifyStudioRasterEditSurfaceListeners();
}

/** Deterministic diagnostics for unit tests and the browser performance verifier. */
export function studioRasterEditSurfaceCacheStats(): {
  readonly entries: number;
  readonly pixels: number;
} {
  let pixels = 0;
  for (const entry of entries.values()) pixels += entry.pixels;
  return { entries: entries.size, pixels };
}

if (import.meta.hot) {
  import.meta.hot.dispose(clearStudioRasterEditSurfaces);
}
