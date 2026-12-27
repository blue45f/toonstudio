export interface StudioBrushCrayonFamilyPassVerdict {
  readonly ok: boolean;
  readonly freeze: boolean;
  readonly elapsedMs: number;
  readonly failure: string | null;
}

export interface StudioBrushCrayonFamilyPairWindow {
  readonly shortElapsedMs: number;
  readonly longElapsedMs: number;
}

export function combineStudioBrushCrayonFamilyLegVerdict<Row extends StudioBrushCrayonFamilyPassVerdict>(
  short: Row,
  long: Row,
): Row {
  if (short.ok && !short.freeze) return long;
  const reason =
    short.failure ??
    (short.freeze ? `short-leg-freeze(${short.elapsedMs.toFixed(1)}ms)` : "short-leg-failed");
  return {
    ...long,
    ok: false,
    freeze: long.freeze || short.freeze,
    failure: long.failure ?? reason,
  };
}

export function finalizeStudioBrushCrayonFamilyVerdict<
  Row extends StudioBrushCrayonFamilyPassVerdict,
  Growth extends { readonly growth: number },
>(
  reducedPass: Row,
  growthSummary: Growth,
  maxGrowth: number,
): Row & Growth {
  const growthExceeded =
    !Number.isFinite(growthSummary.growth) || growthSummary.growth > maxGrowth;
  return {
    ...reducedPass,
    ...growthSummary,
    ok: reducedPass.ok && !growthExceeded,
    failure:
      reducedPass.failure ??
      (growthExceeded
        ? `growth x${growthSummary.growth.toFixed(2)} exceeded max x${maxGrowth}`
        : null),
  };
}
