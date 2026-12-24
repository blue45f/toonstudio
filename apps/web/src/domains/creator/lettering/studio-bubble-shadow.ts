import type { BubbleEl } from "../studio-element-model";

/** 도형 뒤에 지는 그림자. 불투명도는 도형의 불투명도에 곱해진다. */
export interface StudioBubbleShadow {
  readonly color: string;
  readonly blur: number;
  readonly offsetX: number;
  readonly offsetY: number;
  readonly opacity: number;
}

/** 그림자를 처음 켤 때의 모습이고, 저장본에 빠진 값을 채우는 값이다. */
export const STUDIO_BUBBLE_SHADOW: StudioBubbleShadow = { color: "#000000", blur: 6, offsetX: 2, offsetY: 3, opacity: 0.15 };

type ShadowFields = Pick<BubbleEl, "shadowColor" | "shadowBlur" | "shadowOffsetX" | "shadowOffsetY" | "shadowOpacity">;

const finite = (value: number | undefined, fallback: number): number => (typeof value === "number" && Number.isFinite(value) ? value : fallback);

/** 속성 패널에 보이는 값. 켜지 않았으면 null이다. */
export function readStudioBubbleShadow({ shadowColor, shadowBlur, shadowOffsetX, shadowOffsetY, shadowOpacity }: ShadowFields): StudioBubbleShadow | null {
  if (shadowColor === undefined) return null;
  return {
    color: shadowColor || STUDIO_BUBBLE_SHADOW.color,
    blur: Math.max(0, finite(shadowBlur, STUDIO_BUBBLE_SHADOW.blur)),
    offsetX: finite(shadowOffsetX, STUDIO_BUBBLE_SHADOW.offsetX),
    offsetY: finite(shadowOffsetY, STUDIO_BUBBLE_SHADOW.offsetY),
    opacity: Math.min(1, Math.max(0, finite(shadowOpacity, STUDIO_BUBBLE_SHADOW.opacity))),
  };
}
