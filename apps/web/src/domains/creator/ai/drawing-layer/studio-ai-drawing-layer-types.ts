export type StudioAiDrawingLayerMode = "lineart" | "shadow";
export type StudioAiDrawingLayerScope = "selected" | "visible";
export type StudioAiLineartStyle = "basic" | "preserve";
export const STUDIO_AI_LINEART_STYLES = ["basic", "preserve"] as const;
export type StudioAiShadowDirection = "top-left" | "top-right" | "left" | "right";
export const STUDIO_AI_SHADOW_DIRECTIONS = ["top-left", "top-right", "left", "right"] as const;

/** 요청 모드는 공개된 두 가지 결과 계약만 받는다. */
export function isStudioAiDrawingLayerMode(value: unknown): value is StudioAiDrawingLayerMode {
  return value === "lineart" || value === "shadow";
}
