/** GPU 강모 붓의 한도. 버퍼의 배치는 `studio-gpu-bristle-contract.ts`에 있다. */

import { STUDIO_FLUID_PAINT_BRUSH } from "../brush/studio-fluid-paint-reference";

/* -------------------------------------------------------------------------------------------- */
/* paint.js constants that `studio-fluid-paint-reference.ts` does not already carry               */
/* -------------------------------------------------------------------------------------------- */

/**
 * `paint.js` painting constants. Only the ones this lane consumes are declared; anything already
 * present in `STUDIO_FLUID_PAINT_BRUSH` / `_SPLAT` / `_DISPLAY` is read from `studio-fluid-paint-reference.ts` instead.
 */
export const STUDIO_GPU_BRISTLE_DLI_PAINTING = Object.freeze({
  /** `BRUSH_HEIGHT` — head height above the canvas plane, in units of the brush scale. */
  brushHeight: 2.0,
  /** `Z_THRESHOLD` — a vertex deposits only inside this band above the plane. */
  zThreshold: 0.13333,
  /** `SPLAT_RADIUS` — capsule radius in units of the brush scale. */
  splatRadius: 0.05,
  /** `SPLAT_VELOCITY_SCALE` — how much head speed widens a capsule. */
  splatVelocityScale: 0.14,
  /** `MIN_BRISTLE_COUNT` / `MAX_BRISTLE_COUNT`. */
  minBristleCount: 10,
  maxBristleCount: 100,
  /** `THIN_MIN_ALPHA` / `THIN_MAX_ALPHA` — the deposit alpha band. */
  thinMinAlpha: 0.002,
  thinMaxAlpha: 0.08,
} as const);

/* -------------------------------------------------------------------------------------------- */
/* Lane limits                                                                                    */
/* -------------------------------------------------------------------------------------------- */

/**
 * Hard caps for the lane. `bristleCount ≤ 128` because the render lane caps hairs at
 * `BRISTLE_MAX_HAIRS = 44` (`../workspace/fx-brush.ts`), 128 leaves headroom, and 128 is inside the
 * universal `maxComputeInvocationsPerWorkgroup` floor of 256 — so one workgroup holds the whole
 * tuft and the twenty Gauss-Seidel iterations need no barrier.
 */
export const STUDIO_GPU_BRISTLE_LIMITS = Object.freeze({
  maxBristleCount: 128,
  minBristleCount: 1,
  /** dli `VERTICES_PER_BRISTLE`. Fixed — the layout tables below encode it. */
  verticesPerBristle: STUDIO_FLUID_PAINT_BRUSH.verticesPerBristle,
  /** One compute workgroup covers the whole tuft. */
  workgroupSize: 128,
  /** Stations uploaded per batch; also the splat-slot stride. */
  maxStationsPerBatch: 256,
  /** Guard rails on the per-station timestep so a stalled pointer cannot explode the integrator. */
  minStationDtMs: 1 / 16,
  maxStationDtMs: 64,
  /** Used only when a caller supplies a non-finite `dtMs`; never derived from the station index. */
  retainedStationDtMs: 1000 / 60,
} as const);

/** Clamp a requested hair count into the lane's supported range. */
export function clampStudioGpuBristleCount(requested: number): number {
  if (!Number.isFinite(requested)) return STUDIO_GPU_BRISTLE_DLI_PAINTING.minBristleCount;
  const rounded = Math.round(requested);
  if (rounded < STUDIO_GPU_BRISTLE_LIMITS.minBristleCount) {
    return STUDIO_GPU_BRISTLE_LIMITS.minBristleCount;
  }
  return rounded > STUDIO_GPU_BRISTLE_LIMITS.maxBristleCount
    ? STUDIO_GPU_BRISTLE_LIMITS.maxBristleCount
    : rounded;
}
