export type StudioFreeImageRelightPreset = "daylight" | "sunset" | "moonlight" | "rim";
export type StudioFreeImageRelightDirection = "top-left" | "top-right" | "left" | "right" | "front" | "back";
export type StudioFreeImageRelightStrength = "subtle" | "balanced" | "strong";

export interface StudioFreeImageRelightSettings {
  readonly preset: StudioFreeImageRelightPreset;
  readonly direction: StudioFreeImageRelightDirection;
  readonly strength: StudioFreeImageRelightStrength;
}

export const DEFAULT_FREE_IMAGE_RELIGHT: StudioFreeImageRelightSettings = {
  preset: "daylight", direction: "top-left", strength: "balanced",
};

const LIGHTING: Readonly<Record<StudioFreeImageRelightPreset, string>> = {
  daylight: "soft neutral daylight with gentle natural shadows",
  sunset: "warm golden sunset light with cooler shadow colors",
  moonlight: "cool blue moonlight with readable dark tones",
  rim: "a bright rim light along the subject silhouette with a readable softly filled face",
};
const DIRECTIONS: Readonly<Record<StudioFreeImageRelightDirection, string>> = {
  "top-left": "the upper left", "top-right": "the upper right", left: "the left",
  right: "the right", front: "in front of the subject", back: "behind the subject",
};
const STRENGTHS: Readonly<Record<StudioFreeImageRelightStrength, string>> = {
  subtle: "a subtle change that keeps most of the original tonal balance",
  balanced: "a clear but natural change with balanced highlights and shadows",
  strong: "a strong dramatic change with readable detail in both highlights and shadows",
};

export function isStudioFreeImageRelightSettings(value: unknown): value is StudioFreeImageRelightSettings {
  return typeof value === "object" && value !== null
    && "preset" in value && typeof value.preset === "string" && Object.hasOwn(LIGHTING, value.preset)
    && "direction" in value && typeof value.direction === "string" && Object.hasOwn(DIRECTIONS, value.direction)
    && "strength" in value && typeof value.strength === "string" && Object.hasOwn(STRENGTHS, value.strength);
}

/** 원본 그림 기준의 조명 지시만 만든다. 번역이나 생성 요청은 하지 않는다. */
export function composeStudioFreeImageRelightPrompt(settings: StudioFreeImageRelightSettings): string {
  return [
    "Relight the finished illustration in image 0.",
    "Use " + LIGHTING[settings.preset] + ". Place the main light from " + DIRECTIONS[settings.direction] + ".",
    "Make " + STRENGTHS[settings.strength] + ".",
    "Keep the same characters, faces, pose, objects, composition, line work and art style. Change only lighting, shading and reflected light colors.",
    "Return the entire square reference with exactly the same framing, scale and any white padding. Do not crop, move or add anything.",
    "Do not add text, borders, logos or watermarks.",
  ].join("\n");
}
