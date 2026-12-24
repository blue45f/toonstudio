import { resolveStudioHokusaiLivePreset } from "../render/studio-hokusai-live-brush-router";

/**
 * Product-promotion verdict copied from the committed 1000px full-size comparison artifact.
 *
 * This is deliberately a fail-closed policy input rather than a claim that libmypaint is wired
 * into the product. libmypaint remains a benchmark reference only. Hokusai may not replace an
 * existing product route automatically until a new committed artifact proves both visual parity
 * and the required 1.2x throughput for the exact preset being promoted.
 */
export const STUDIO_HOKUSAI_FULLSIZE_PROMOTION_GATE = Object.freeze({
  artifact: "tests/benchmarks/results/libmypaint-fullsize.json" as const,
  workload: "1000px-full-size-natural-media-corpus" as const,
  requiredThroughputRatio: 1.2 as const,
  observedMinimumThroughputRatio: 0.096991 as const,
  allQualityParityPass: false as const,
  hokusaiPasses20pctGate: false as const,
  verdict: "retain-libmypaint-reference" as const,
  libmypaintRole: "benchmark-reference-only-not-product-fallback" as const,
});

export type StudioHokusaiProductLivePresetId = Exclude<
  ReturnType<typeof resolveStudioHokusaiLivePreset>,
  null
>;

export interface StudioHokusaiPresetPromotionEvidence {
  readonly identity: string;
  readonly presetId: StudioHokusaiProductLivePresetId;
  readonly artifact: string;
  readonly allQualityParityPass: true;
  readonly hokusaiPasses20pctGate: true;
  readonly approvedForAutomaticProductRoute: true;
}

/**
 * Only evidence committed here can promote an exact preset into the automatic product route.
 * The current full-size corpus failed, so the list must remain empty.
 */
export const STUDIO_HOKUSAI_PRODUCT_PROMOTED_PRESETS:
readonly StudioHokusaiPresetPromotionEvidence[] = Object.freeze([]);

export interface StudioHokusaiProductLiveAdmissionInput {
  readonly brushId: string;
  readonly catalogId?: string | null;
  /** User-facing experimental choice for this invocation; never inferred from brush identity. */
  readonly explicitExperimentalOptIn?: boolean;
}

export type StudioHokusaiProductLiveAdmission =
  | Readonly<{
      status: "admitted";
      mode: "experimental-explicit-opt-in" | "preset-quality-promoted";
      presetId: StudioHokusaiProductLivePresetId;
      userVisibleStatus: "experimental" | "quality-promoted";
    }>
  | Readonly<{
      status: "blocked";
      reason: "identity-not-supported" | "fullsize-quality-gate-failed";
      retainBackend: "existing-exact-product-route";
      userVisibleStatus: "experimental-quality-gate-blocked";
      noProductLibmypaintFallback: true;
    }>;

/**
 * Product admission boundary for Hokusai live rendering.
 *
 * Mapping an identity to a Hokusai preset is not promotion evidence. The caller must either carry
 * an explicit, user-visible experimental opt-in for this invocation or the exact identity must
 * have a committed per-preset promotion receipt above. A blocked decision keeps the existing
 * product renderer; it never pretends that the benchmark-only libmypaint reference is available.
 */
export function resolveStudioHokusaiProductLiveAdmission(
  input: StudioHokusaiProductLiveAdmissionInput,
): StudioHokusaiProductLiveAdmission {
  const presetId = resolveStudioHokusaiLivePreset(input.brushId, input.catalogId);
  if (presetId === null) {
    return Object.freeze({
      status: "blocked",
      reason: "identity-not-supported",
      retainBackend: "existing-exact-product-route",
      userVisibleStatus: "experimental-quality-gate-blocked",
      noProductLibmypaintFallback: true,
    });
  }

  const identity = input.catalogId?.trim() || input.brushId.trim();
  const promotion = STUDIO_HOKUSAI_PRODUCT_PROMOTED_PRESETS.find((entry) =>
    entry.identity === identity
    && entry.presetId === presetId
    && entry.allQualityParityPass
    && entry.hokusaiPasses20pctGate
    && entry.approvedForAutomaticProductRoute);
  if (promotion) {
    return Object.freeze({
      status: "admitted",
      mode: "preset-quality-promoted",
      presetId,
      userVisibleStatus: "quality-promoted",
    });
  }
  if (input.explicitExperimentalOptIn === true) {
    return Object.freeze({
      status: "admitted",
      mode: "experimental-explicit-opt-in",
      presetId,
      userVisibleStatus: "experimental",
    });
  }
  return Object.freeze({
    status: "blocked",
    reason: "fullsize-quality-gate-failed",
    retainBackend: "existing-exact-product-route",
    userVisibleStatus: "experimental-quality-gate-blocked",
    noProductLibmypaintFallback: true,
  });
}
