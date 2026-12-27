import {
  studioWorldManifestFromTiled,
  type StudioTiledMapLike,
} from "./studio-virtual-space-tiled-adapter";
import {
  DEFAULT_STUDIO_WORLD_MANIFEST,
  validateStudioWorldManifest,
  type StudioVirtualSpaceWorldManifest,
} from "./studio-virtual-space-world-manifest";

export const DEFAULT_STUDIO_TILED_MAP_URL = "/assets/virtual-studio/world/default-world.json";
export const DEFAULT_STUDIO_WORLD_MANIFEST_TIMEOUT_MS = 4_000;

type FetchLike = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Pick<Response, "ok" | "json">>;

const TIMEOUT_SENTINEL = Symbol("world-manifest-timeout");

function createLinkedAbortController(signal?: AbortSignal): {
  readonly controller: AbortController;
  readonly cleanup: () => void;
} {
  const controller = new AbortController();
  if (!signal) return { controller, cleanup: () => undefined };
  if (signal.aborted) {
    controller.abort();
    return { controller, cleanup: () => undefined };
  }
  const onAbort = () => controller.abort();
  signal.addEventListener("abort", onAbort, { once: true });
  return {
    controller,
    cleanup: () => signal.removeEventListener("abort", onAbort),
  };
}

function isStudioTiledMapLike(value: unknown): value is StudioTiledMapLike {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const candidate = value as Record<string, unknown>;
  return Number.isFinite(candidate.width)
    && Number.isFinite(candidate.height)
    && Number.isFinite(candidate.tilewidth)
    && Number.isFinite(candidate.tileheight)
    && Number(candidate.width) > 0
    && Number(candidate.height) > 0
    && Number(candidate.tilewidth) > 0
    && Number(candidate.tileheight) > 0;
}

export async function loadStudioVirtualSpaceWorldManifest(
  url = DEFAULT_STUDIO_TILED_MAP_URL,
  fetcher: FetchLike = globalThis.fetch.bind(globalThis),
  signal?: AbortSignal,
  timeoutMs = DEFAULT_STUDIO_WORLD_MANIFEST_TIMEOUT_MS,
): Promise<StudioVirtualSpaceWorldManifest> {
  if (signal?.aborted) return DEFAULT_STUDIO_WORLD_MANIFEST;
  const { controller, cleanup } = createLinkedAbortController(signal);
  let timer: ReturnType<typeof globalThis.setTimeout> | null = null;
  try {
    const safeTimeoutMs = Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : DEFAULT_STUDIO_WORLD_MANIFEST_TIMEOUT_MS;
    const timeoutPromise = new Promise<typeof TIMEOUT_SENTINEL>((resolve) => {
      timer = globalThis.setTimeout(() => {
        controller.abort();
        resolve(TIMEOUT_SENTINEL);
      }, safeTimeoutMs);
    });
    const fetchResult = await Promise.race([
      (async (): Promise<StudioVirtualSpaceWorldManifest> => {
        const response = await fetcher(url, { signal: controller.signal });
        if (!response.ok) return DEFAULT_STUDIO_WORLD_MANIFEST;
        const raw: unknown = await response.json();
        if (!isStudioTiledMapLike(raw)) return DEFAULT_STUDIO_WORLD_MANIFEST;
        const manifest = studioWorldManifestFromTiled(raw, DEFAULT_STUDIO_WORLD_MANIFEST);
        return validateStudioWorldManifest(manifest).length === 0
          ? manifest
          : DEFAULT_STUDIO_WORLD_MANIFEST;
      })(),
      timeoutPromise,
    ]);
    return fetchResult === TIMEOUT_SENTINEL ? DEFAULT_STUDIO_WORLD_MANIFEST : fetchResult;
  } catch {
    return DEFAULT_STUDIO_WORLD_MANIFEST;
  } finally {
    if (timer !== null) globalThis.clearTimeout(timer);
    cleanup();
  }
}
