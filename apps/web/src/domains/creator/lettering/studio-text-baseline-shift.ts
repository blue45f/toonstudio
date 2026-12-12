export const STUDIO_TEXT_BASELINE_SHIFT_LIMIT_PX = 80;

export type StudioTextDominantBaseline = "alphabetic" | "central" | "hanging" | "ideographic";

/** 글꼴이 표의 기준선을 알려 주지 않을 때의 내림. 글자 크기의 5분의 1이다. */
export function studioTextIdeographicFallbackOffsetPx(fontSize: number): number {
  const size = Number.isFinite(fontSize) && fontSize > 0 ? fontSize : 0;
  return size * -0.2;
}

/** 캔버스가 재는 알파벳 기준과 표의 기준의 차. 0이면 글꼴이 기준을 안 알려 준 것이다. */
export function studioTextIdeographicOffsetFromMetrics(
  fontSize: number,
  metrics: { readonly alphabeticBaseline: number; readonly ideographicBaseline: number } | null,
): number {
  if (
    metrics
    && Number.isFinite(metrics.alphabeticBaseline)
    && Number.isFinite(metrics.ideographicBaseline)
    && metrics.ideographicBaseline !== metrics.alphabeticBaseline
  ) {
    return metrics.ideographicBaseline - metrics.alphabeticBaseline;
  }
  return studioTextIdeographicFallbackOffsetPx(fontSize);
}

const ideographicOffsetCache = new Map<string, number>();

function measureIdeographicBaselines(font: string): { alphabeticBaseline: number; ideographicBaseline: number } | null {
  const canvas = typeof OffscreenCanvas !== "undefined"
    ? new OffscreenCanvas(8, 8)
    : typeof document !== "undefined" ? document.createElement("canvas") : null;
  const context = canvas?.getContext("2d");
  if (!context) return null;
  context.font = font;
  const metrics = context.measureText("한");
  const alphabeticBaseline = metrics.alphabeticBaseline;
  const ideographicBaseline = metrics.ideographicBaseline;
  if (typeof alphabeticBaseline !== "number" || typeof ideographicBaseline !== "number") return null;
  return { alphabeticBaseline, ideographicBaseline };
}

/** 글꼴이 알려 주는 표의 기준선. 없으면 글자 크기의 5분의 1만큼 내린다. */
export function measureStudioIdeographicOffsetPx(fontSize: number, fontFamily: string, fontStyle = "bold"): number {
  const size = Number.isFinite(fontSize) && fontSize > 0 ? fontSize : 0;
  const key = `${fontStyle}|${size}|${fontFamily}`;
  const cached = ideographicOffsetCache.get(key);
  if (cached !== undefined) return cached;
  const offset = studioTextIdeographicOffsetFromMetrics(size, measureIdeographicBaselines(`${fontStyle} ${size}px ${fontFamily}`));
  ideographicOffsetCache.set(key, offset);
  return offset;
}

/** 글자 크기에 비례한 기준 올림. 알파벳 기준은 0이다. 표의 기준은 글꼴 측정이 따로 한다. */
export function studioTextDominantBaselineOffsetPx(baseline: unknown, fontSize: number): number {
  const size = Number.isFinite(fontSize) && fontSize > 0 ? fontSize : 0;
  if (baseline === "central") return size * 0.35;
  if (baseline === "hanging") return size * 0.8;
  if (baseline === "ideographic") return studioTextIdeographicFallbackOffsetPx(size);
  return 0;
}

/** 픽셀 이동과 기준 종류를 합친 올림량. 양수면 글자가 올라간다. */
export function studioTextRaisedPx(input: {
  readonly baselineShift?: unknown;
  readonly dominantBaseline?: unknown;
  readonly fontSize: number;
  readonly font?: string;
  readonly fontStyle?: string;
}): number {
  const dominant = input.dominantBaseline === "ideographic" && input.font
    ? measureStudioIdeographicOffsetPx(input.fontSize, input.font, input.fontStyle ?? "bold")
    : studioTextDominantBaselineOffsetPx(input.dominantBaseline, input.fontSize);
  return studioTextBaselineShiftPx(input.baselineShift) + dominant;
}

/** 양수는 글자를 위로, 음수는 아래로. 상자 위치는 바꾸지 않는다. */
export function studioTextBaselineShiftPx(value: unknown): number {
  const numeric = typeof value === "number" ? value : Number.NaN;
  if (!Number.isFinite(numeric)) return 0;
  return Math.min(
    STUDIO_TEXT_BASELINE_SHIFT_LIMIT_PX,
    Math.max(-STUDIO_TEXT_BASELINE_SHIFT_LIMIT_PX, numeric),
  );
}
