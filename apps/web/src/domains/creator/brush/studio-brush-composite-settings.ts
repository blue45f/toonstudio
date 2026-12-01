/** 보통 합성은 생략해 이전 획과 프리셋의 저장 형식을 그대로 유지한다. */
export const STUDIO_BRUSH_BLEND_LABELS = {
  multiply: "곱하기", screen: "스크린", overlay: "오버레이", darken: "어둡게", lighten: "밝게",
  "color-dodge": "색상 닷지", "color-burn": "색상 번", "hard-light": "하드 라이트", "soft-light": "소프트 라이트",
  difference: "차이", exclusion: "제외", hue: "색조", saturation: "채도", color: "색상", luminosity: "광도",
  // CSP·ibisPaint 의 더하기(발광)(Add (Glow)) — Canvas lighter: 투명한 곳에도 빛을 더해 발광 브러시에 쓴다.
  lighter: "더하기(발광)",
} as const;

export type StudioBrushBlendMode = keyof typeof STUDIO_BRUSH_BLEND_LABELS;

/** 영어 표시 이름 — 키 그대로가 어색한 모드(더하기(발광) = Add (Glow))만 덮어쓴다. */
export function studioBrushBlendEnglishLabel(mode: string): string {
  return mode === "lighter" ? "add (glow)" : mode.replaceAll("-", " ");
}

export function isStudioBrushBlendMode(mode: unknown): mode is StudioBrushBlendMode {
  return typeof mode === "string" && Object.hasOwn(STUDIO_BRUSH_BLEND_LABELS, mode);
}

export function studioBrushBlendFromSettings(settings: unknown): StudioBrushBlendMode | undefined {
  if (typeof settings !== "object" || settings === null || !("strokeBlendMode" in settings)) return undefined;
  return isStudioBrushBlendMode(settings.strokeBlendMode) ? settings.strokeBlendMode : undefined;
}
