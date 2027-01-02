/** Character-count sizing estimate, not font shaping, line wrapping, or rendered text proof. */
export interface BalloonTextFitEvidence {
  readonly status: "estimated-fits" | "estimated-overflow" | "unverified";
  readonly reason: "height-overflow" | "no-usable-column" | "invalid-metrics" | null;
  readonly estimatedUsableColumns: number | null;
  readonly requiredHeightPx: number | null;
  readonly availableHeightPx: number | null;
}

/** Never change the placement; classify the existing clipped box using its sizing model. */
export function estimateBalloonTextFit(params: {
  readonly charCount: number;
  readonly charAdvancePx: number;
  readonly lineHeightPx: number;
  readonly padX: number;
  readonly padY: number;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly requiredHeightPx: number;
}): BalloonTextFitEvidence {
  const availableHeightPx = Number.isFinite(params.heightPx) ? params.heightPx : null;
  if (!Object.values(params).every(Number.isFinite) || params.charAdvancePx <= 0 || params.lineHeightPx <= 0) {
    return { status: "unverified", reason: "invalid-metrics", estimatedUsableColumns: null, requiredHeightPx: null, availableHeightPx };
  }
  // Placement historically floors the model to two columns. The evidence may
  // not assume those columns fit when padding consumes the allocated width.
  // Use the existing model's unrounded width; display rounding by a hundredth
  // of a pixel must not invent a whole extra line of estimated overflow.
  const estimatedUsableColumns = Math.max(0, Math.floor((params.widthPx - params.padX * 2) / params.charAdvancePx));
  if (estimatedUsableColumns === 0) {
    return { status: "estimated-overflow", reason: "no-usable-column", estimatedUsableColumns, requiredHeightPx: null, availableHeightPx };
  }
  const requiredHeightPx = Math.round(Math.max(params.requiredHeightPx,
    Math.ceil(params.charCount / estimatedUsableColumns) * params.lineHeightPx + params.padY * 2) * 100) / 100;
  const overflow = requiredHeightPx > params.heightPx;
  return {
    status: overflow ? "estimated-overflow" : "estimated-fits",
    reason: overflow ? "height-overflow" : null,
    estimatedUsableColumns, requiredHeightPx, availableHeightPx,
  };
}
