/**
 * 자동 명암 패널의 프리셋과 레이어 출력 결정(순수, REA 9회차에 패널에서 옮김).
 *
 * - 분위기 4종(그림자 색·빛 색), 합성 방식·음영 단차 선택지, 간편 9방향 결과를 엔진 옵션으로 옮기는 함수.
 * - resolveShadingLayerOutput: 초안을 레이어 두 장으로 나눈다. 그림자는 곱하기(또는 일반) 레이어이고 아래 그림으로
 *   클리핑한다. 빛(림·하이라이트)은 스크린 레이어로 따로 낸다. 예전에는 림이 켜지면(기본값) 원본 위에 합성한 그림
 *   전체 사본을 레이어로 넣어, 나중에 원본을 고쳐도 사본이 가렸다(REA 9 반박 검토 확인 6).
 * - 선형 번은 레이어 혼합 목록에 없어 일반 레이어에 미리 합성한다. 다만 그림자가 걸린 픽셀만 그림자 알파로 담는다
 *   (그림 전체 사본이 아니다).
 */
import type { ComputedShadingParams } from "../ai/studio-ai-shading-assist";
import type { StudioImageDataLike } from "../studio-filters";
import type { ShadingAssistBlendMode, ShadingAssistDraft, ShadingAssistOptions } from "../studio-shading-assist";

export interface ShadingMoodPreset {
  readonly id: string;
  readonly label: string;
  readonly shadowColor: readonly [number, number, number];
  readonly rimLightColor: readonly [number, number, number];
  readonly swatchOklch: string;
}

export const SHADING_MOOD_PRESETS: readonly ShadingMoodPreset[] = [
  { id: "day-violet", label: "주간 보라", shadowColor: [88, 80, 160], rimLightColor: [255, 248, 220], swatchOklch: "oklch(0.49 0.12 278)" },
  { id: "warm-dawn", label: "새벽 햇살", shadowColor: [118, 66, 138], rimLightColor: [254, 232, 160], swatchOklch: "oklch(0.46 0.14 316)" },
  { id: "cool-moon", label: "야간 달빛", shadowColor: [46, 62, 118], rimLightColor: [176, 222, 255], swatchOklch: "oklch(0.37 0.11 264)" },
  { id: "sunset-wine", label: "노을 석양", shadowColor: [132, 54, 88], rimLightColor: [255, 198, 134], swatchOklch: "oklch(0.44 0.13 356)" },
] as const;

export const SHADING_BLEND_MODE_OPTIONS: readonly { readonly id: ShadingAssistBlendMode; readonly label: string }[] = [
  { id: "multiply", label: "곱하기" },
  { id: "linear-burn", label: "선형 번" },
  { id: "normal", label: "일반" },
];

export const SHADING_TONE_STEP_OPTIONS: readonly { readonly value: ShadingAssistOptions["toneSteps"]; readonly label: string }[] = [
  { value: 0, label: "부드럽게" },
  { value: 2, label: "2단 셀" },
  { value: 3, label: "3단 셀" },
];

/** "#rrggbb" → [r, g, b]. 형식이 다르면 fallback. */
export function parseHexRgb(hex: string, fallback: readonly [number, number, number]): readonly [number, number, number] {
  const match = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) return fallback;
  const value = Number.parseInt(match[1] ?? "", 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

/** 간편 9방향(StudioShadingAssistPanel) 결과를 엔진 옵션 패치로 옮긴다. */
export function computedShadingParamsToOptionPatch(
  params: ComputedShadingParams,
  fallbackOptions: ShadingAssistOptions,
): Partial<ShadingAssistOptions> {
  const azimuthDeg = ((Math.round(90 - (params.lightAngleRad * 180) / Math.PI) % 360) + 360) % 360;
  const strength = Math.round(Math.min(1, Math.max(0, params.shadow2Opacity)) * 100);
  const offsetMag = Math.hypot(params.shadowOffsetPx.dx, params.shadowOffsetPx.dy);
  const coverage = Math.round(Math.min(100, Math.max(20, (offsetMag / 18) * 70 + 15)));
  const softness = params.promptInstruction.includes("crisp sharp") ? 18 : 48;
  const shadowColor = parseHexRgb(params.shadow1ColorHex, fallbackOptions.shadowColor);
  const rimLightColor = params.rimLightColorHex
    ? parseHexRgb(params.rimLightColorHex, fallbackOptions.rimLightColor ?? SHADING_MOOD_PRESETS[0].rimLightColor)
    : fallbackOptions.rimLightColor;
  const rimLightStrength = params.rimLightColorHex ? Math.max(fallbackOptions.rimLightStrength ?? 0, 35) : 0;
  return { azimuthDeg, strength, coverage, softness, shadowColor, rimLightColor, rimLightStrength };
}

export interface ResolvedShadingLayers {
  /** 곱하기면 그림자 마스크 그대로, 일반이면 마스크, 선형 번이면 그림자 픽셀만 미리 합성한 버퍼. */
  readonly shadow: {
    readonly imageData: StudioImageDataLike;
    readonly blendMode: "multiply" | "source-over";
    readonly name: string;
  };
  /** 빛 레이어(스크린). 빛을 켜지 않았거나 빛이 한 픽셀도 없으면 null. */
  readonly light: { readonly imageData: StudioImageDataLike; readonly name: string } | null;
}

/** 선형 번 그림자를 일반 레이어로 담는다: 그림자가 걸린 픽셀만 max(0, c + s − 255) 색, 알파는 그림자 알파. */
function linearBurnShadowLayer(source: StudioImageDataLike, mask: StudioImageDataLike): StudioImageDataLike {
  const out = new Uint8ClampedArray(mask.data.length);
  for (let offset = 0; offset < out.length; offset += 4) {
    const alpha = mask.data[offset + 3];
    if (alpha === 0) continue;
    for (let channel = 0; channel < 3; channel += 1) {
      out[offset + channel] = Math.max(0, source.data[offset + channel] + mask.data[offset + channel] - 255);
    }
    out[offset + 3] = alpha;
  }
  return { data: out, width: mask.width, height: mask.height };
}

function hasVisiblePixel(image: StudioImageDataLike): boolean {
  for (let offset = 3; offset < image.data.length; offset += 4) if (image.data[offset] > 0) return true;
  return false;
}

/**
 * 초안을 레이어 두 장으로 나눈다(설계 9.1절). source는 초안을 만든 원본 픽셀이다(선형 번에만 쓴다). 레이어 이름은
 * 화면 언어로 옮긴 값을 받는다.
 */
export function resolveShadingLayerOutput(
  draft: Extract<ShadingAssistDraft, { readonly status: "created" }>,
  source: StudioImageDataLike,
  names: { readonly shadow: string; readonly light: string },
  includeLight: boolean,
): ResolvedShadingLayers {
  const blendMode = draft.options.blendMode ?? "multiply";
  const shadow = blendMode === "linear-burn"
    ? { imageData: linearBurnShadowLayer(source, draft.mask), blendMode: "source-over" as const, name: names.shadow }
    : { imageData: draft.mask, blendMode: blendMode === "multiply" ? ("multiply" as const) : ("source-over" as const), name: names.shadow };
  const light = includeLight && draft.light && hasVisiblePixel(draft.light) ? { imageData: draft.light, name: names.light } : null;
  return { shadow, light };
}

/** 그림 레이어의 표시 변형 중 광원 방향에 영향을 주는 것(회전 도·좌우·상하 반전). */
export interface StudioShadingLayerOrientation {
  readonly rotation?: number;
  readonly flipped?: boolean;
  readonly flippedY?: boolean;
}

/**
 * 화면 기준 광원 방위(0=위, 시계 방향 — 광원 볼 규약)를 레이어 픽셀 공간의 방위로 바꾼다. 엔진은 원본 픽셀 좌표에서
 * 계산하고 캔버스는 그 레이어를 반전한 뒤 회전해 그리므로(새 명암 레이어도 같은 변형을 복사한다), 회전을 먼저 되돌리고
 * 반전을 적용한다. 좌우 반전은 360−방위, 상하 반전은 180−방위다. 기울이기는 반영하지 않는다(근사).
 */
export function studioShadingLayerLocalAzimuth(azimuthDeg: number, orientation: StudioShadingLayerOrientation): number {
  let azimuth = azimuthDeg - (orientation.rotation ?? 0);
  if (orientation.flipped === true) azimuth = 360 - azimuth;
  if (orientation.flippedY === true) azimuth = 180 - azimuth;
  return ((azimuth % 360) + 360) % 360;
}
