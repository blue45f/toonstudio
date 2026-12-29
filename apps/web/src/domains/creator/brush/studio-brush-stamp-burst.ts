/**
 * Deterministic burst satellite droplets for splatter stamp presets.
 *
 * Uses equal-area polar disk scatter (`sqrt(u)`) and power-law radius decay
 * seeded strictly by station index so live drawing, replay, and planning stay identical.
 * High-bit satellite indices avoid colliding with primary `stampIndex` values (< 100,000).
 */

export interface StudioStampBurstSatellite {
  x: number;
  y: number;
  radius: number;
  index: number;
}

const SCRATCH_SATELLITE: StudioStampBurstSatellite = {
  x: 0,
  y: 0,
  radius: 0,
  index: 0,
};

/** High-bit deterministic index namespace — never collides with primary station indices. */
export function stampBurstSatelliteIndex(stationIndex: number, drop: number): number {
  return (0x4000_0000 | (Math.imul(stationIndex + 1, 31) ^ Math.imul(drop + 1, 0x0045_d9f3))) >>> 0;
}

/** Writes deterministic satellite geometry into a reusable scratch object (zero-GC hot path). */
export function fillStampBurstSatellite(
  stationIndex: number,
  drop: number,
  cx: number,
  cy: number,
  baseRadius: number,
  scatterAmount: number,
  jitter: (seed: number, salt: number) => number,
  out: StudioStampBurstSatellite = SCRATCH_SATELLITE,
): StudioStampBurstSatellite {
  const reach = baseRadius * Math.max(0.6, scatterAmount);
  const dist = reach * Math.sqrt(jitter(stationIndex, 131 + drop * 17));
  const angle = jitter(stationIndex, 197 + drop * 17) * Math.PI * 2;
  out.x = cx + Math.cos(angle) * dist;
  out.y = cy + Math.sin(angle) * dist;
  out.radius = Math.max(
    0.75,
    baseRadius * (0.14 + 0.42 * (jitter(stationIndex, 251 + drop * 17) ** 2.1)),
  );
  out.index = stampBurstSatelliteIndex(stationIndex, drop);
  return out;
}
