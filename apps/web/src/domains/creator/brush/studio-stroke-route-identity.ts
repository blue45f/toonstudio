import type { StudioStrokeSurfaceRouteKind } from "./studio-stroke-surface-route";

const ROUTE_PROVIDER_PREFIX = "stroke-route-";

/**
 * Provider id under which a stroke-surface lane races in the tournament and
 * kill switch. Matches the shadow planner's registry ids (`stroke-route-*`)
 * so winner/kill state written against the shadow's provider space projects
 * onto this evidence set without translation.
 */
export function studioStrokeRouteProviderId(
  kind: StudioStrokeSurfaceRouteKind,
): string {
  return `${ROUTE_PROVIDER_PREFIX}${kind}`;
}

/**
 * Normalizes a brush family for bucket use: lowercased, trimmed, and every
 * run of characters outside [a-z0-9-] collapsed to a single dash so the
 * bucket separator (`|`) can never be injected. Empty input reads "unknown".
 */
export function studioStrokeRouteBrushFamilyKey(brushFamily: string): string {
  const normalized = brushFamily
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/gu, "-")
    .replace(/^-+|-+$/gu, "");
  return normalized.length > 0 ? normalized : "unknown";
}
