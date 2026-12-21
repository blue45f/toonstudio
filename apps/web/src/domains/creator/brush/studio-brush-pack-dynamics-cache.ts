/**
 * Canonical template cache and O(1) detached cloner for Studio Brush Pack runtime snapshots.
 *
 * Catalogue rows and procedural custom tip motifs are immutable across a session. Caching the
 * encoded Base64 tip payloads and canonical normalized dynamics templates avoids repeating
 * 64×64 procedural sampling, Base64 decode/re-encode round-trips, Bezier LUT builds, and carrier
 * quality passes on every brush selection while still returning a completely detached mutable
 * snapshot to callers.
 */

import type { NormalizedStudioBrushDynamicsSettings } from "./studio-brush-dynamics";
import type { StudioBrushPackCatalogId } from "./studio-brush-pack-id";

const CUSTOM_TIP_BASE64_CACHE_LIMIT = 512;
const customTipBase64Cache = new Map<string, string>();
const packDynamicsTemplateCache = new Map<
  StudioBrushPackCatalogId,
  NormalizedStudioBrushDynamicsSettings
>();

export function memoizeStudioBrushPackCustomTipBase64(
  motif: string,
  variant: number,
  size: number,
  buildEncoded: () => string,
): string {
  const seed = Number.isFinite(variant) ? Math.trunc(variant) : 0;
  const key = `${motif}:${seed}:${size}`;
  const cached = customTipBase64Cache.get(key);
  if (cached !== undefined) return cached;
  const encoded = buildEncoded();
  if (customTipBase64Cache.size >= CUSTOM_TIP_BASE64_CACHE_LIMIT) {
    const oldest = customTipBase64Cache.keys().next().value;
    if (oldest !== undefined) customTipBase64Cache.delete(oldest);
  }
  customTipBase64Cache.set(key, encoded);
  return encoded;
}

function cloneDetachedValue<T>(value: T): T {
  if (value === null || typeof value !== "object") return value;
  if (value instanceof Float32Array) {
    return new Float32Array(value) as unknown as T;
  }
  if (value instanceof Uint8Array) {
    return new Uint8Array(value) as unknown as T;
  }
  if (Array.isArray(value)) {
    const length = value.length;
    const out = new Array<unknown>(length);
    for (let i = 0; i < length; i += 1) {
      out[i] = cloneDetachedValue(value[i]);
    }
    return out as unknown as T;
  }
  const src = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key in src) {
    if (Object.prototype.hasOwnProperty.call(src, key)) {
      out[key] = cloneDetachedValue(src[key]);
    }
  }
  return out as T;
}

export function getOrBuildStudioBrushPackDynamics(
  catalogId: StudioBrushPackCatalogId,
  build: () => NormalizedStudioBrushDynamicsSettings,
): NormalizedStudioBrushDynamicsSettings {
  let template = packDynamicsTemplateCache.get(catalogId);
  if (!template) {
    template = build();
    packDynamicsTemplateCache.set(catalogId, template);
  }
  return cloneDetachedValue(template);
}

export function resetStudioBrushPackDynamicsCacheForTests(): void {
  customTipBase64Cache.clear();
  packDynamicsTemplateCache.clear();
}
