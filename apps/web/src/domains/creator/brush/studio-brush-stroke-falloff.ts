/**
 * Procreate Stroke path › Fall Off (Handbook v5.4), our reading: opacity halves every
 * 4096·(1 − amount)² + 16 px of stroke length. Distance-only, so a live prefix never changes.
 */

/** Normalizer field: amount 0..1, omitted at 0 so legacy canonical JSON is unchanged. */
export function studioBrushStrokeFalloffField(value: unknown): { strokeFalloff?: number } {
  const amount = typeof value === "number" ? Math.min(1, Math.max(0, value)) : 0;
  return amount > 0 ? { strokeFalloff: amount } : {};
}

/** Opacity multiplier after `distance` px of stroke; exactly 1 without fall off. */
export function studioBrushStrokeFalloffOpacity(amount: number | undefined, distance: number): number {
  if (!amount || !(distance > 0)) return 1;
  return 2 ** (-distance / (4096 * (1 - amount) ** 2 + 16));
}
