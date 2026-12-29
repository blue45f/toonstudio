import type { BubbleVariant } from "../studio-assets";
import type { BubbleEl } from "../studio-element-model";

// 기본 몸통이 없는 모양은 새로 넣을 때 편집 가능한 점으로 만든다.
// 렌더러가 저장된 원고의 모양을 다시 해석하지 않도록 점은 삽입·모양 변경 때만 만든다.
function roundedOutline(samples: number, radius: (angle: number, i: number) => number): number[] {
  const points: number[] = [];
  for (let i = 0; i < samples; i += 1) {
    const angle = Math.PI * 2 * (i / samples - 0.25);
    const r = radius(angle, i) / 2;
    const coordinate = (v: number) => 0.5 + r * Math.sign(v) * Math.abs(v) ** 0.72;
    points.push(coordinate(Math.cos(angle)), coordinate(Math.sin(angle)));
  }
  return points;
}

const PROFILES: Partial<Record<BubbleVariant, readonly number[]>> = {
  explosive: roundedOutline(32, (_, i) => i % 2 === 0 ? 1 : 0.72 + 0.1 * Math.cos(i * 2)),
  "cloud-soft": roundedOutline(96, (angle) => 0.935 + 0.065 * Math.cos(12 * angle)),
  "digital-code": [
    0, 0.22, 0.1, 0, 0.66, 0, 0.7, 0.07, 0.88, 0.07, 0.92, 0, 1, 0,
    1, 0.78, 0.9, 1, 0.34, 1, 0.3, 0.93, 0.12, 0.93, 0.08, 1, 0, 1,
  ],
  "sparkle-magical": roundedOutline(64, (angle) => 0.78 + 0.22 * Math.abs(Math.cos(4 * angle)) ** 8),
  "comic-narrative": [0, 0, 1, 0, 0.92, 0.5, 1, 1, 0, 1, 0.08, 0.5],
};

export function bubbleInsertOutline(variant: BubbleVariant, width: number, height: number): number[] | undefined {
  return PROFILES[variant]?.map((v, i) => v * (i % 2 === 0 ? width : height));
}

/** 사용자가 직접 옮긴 점은 그대로 둔다. 원래 윤곽은 크기를 바꾼 뒤의 부동소수점 오차만 허용한다. */
export function bubbleVariantPatch(
  current: Pick<BubbleEl, "variant" | "width" | "height" | "customShapePoints">,
  variant: BubbleVariant,
): Pick<BubbleEl, "variant" | "customShapePoints"> {
  const { customShapePoints, width, height } = current;
  if (customShapePoints?.length) {
    const original = bubbleInsertOutline(current.variant, width, height);
    if (!original || original.length !== customShapePoints.length ||
      !original.every((v, i) => Math.abs(v - customShapePoints[i]!) < 1e-6)) return { variant };
  }
  const next = bubbleInsertOutline(variant, width, height);
  return next || customShapePoints?.length ? { variant, customShapePoints: next } : { variant };
}
