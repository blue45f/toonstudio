/** 보통 합성은 생략해 이전 획과 프리셋의 저장 형식을 그대로 유지한다. */
export const STUDIO_BRUSH_BLEND_LABELS = {
  multiply: "곱하기", screen: "스크린", overlay: "오버레이", darken: "어둡게", lighten: "밝게",
  "color-dodge": "색상 닷지", "color-burn": "색상 번", "hard-light": "하드 라이트", "soft-light": "소프트 라이트",
  difference: "차이", exclusion: "제외", hue: "색조", saturation: "채도", color: "색상", luminosity: "광도",
} as const;

export type StudioBrushBlendMode = keyof typeof STUDIO_BRUSH_BLEND_LABELS;

export function isStudioBrushBlendMode(mode: unknown): mode is StudioBrushBlendMode {
  return typeof mode === "string" && Object.hasOwn(STUDIO_BRUSH_BLEND_LABELS, mode);
}

export function studioBrushBlendFromSettings(settings: unknown): StudioBrushBlendMode | undefined {
  if (typeof settings !== "object" || settings === null || !("strokeBlendMode" in settings)) return undefined;
  return isStudioBrushBlendMode(settings.strokeBlendMode) ? settings.strokeBlendMode : undefined;
}
