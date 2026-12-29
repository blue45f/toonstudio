import type { StudioAiGeneratedAssetProvenance } from "../ai/studio-ai-generated-asset-model";

/** 한국 웹툰 7.5등신 포즈 프리셋 6종. */
export const CUT_POSE_PRESETS = [
  "standing-front",
  "three-quarter",
  "walking",
  "action-leap",
  "seated-dialogue",
  "close-up-bust",
] as const;

export type CutPosePreset = (typeof CUT_POSE_PRESETS)[number];

export const CUT_POSE_LABELS: Readonly<Record<CutPosePreset, string>> = Object.freeze({
  "standing-front": "정면 입식",
  "three-quarter": "반측면 기본",
  walking: "보행 동작",
  "action-leap": "도약 액션",
  "seated-dialogue": "착석 대화",
  "close-up-bust": "상반신 클로즈업",
});

/** 조명·무드 프리셋 5종. */
export const CUT_LIGHTING_MOODS = [
  "neutral-day",
  "warm-sunset",
  "cool-night",
  "dramatic-rim",
  "soft-romance",
] as const;

export type CutLightingMood = (typeof CUT_LIGHTING_MOODS)[number];

export const CUT_LIGHTING_LABELS: Readonly<Record<CutLightingMood, string>> = Object.freeze({
  "neutral-day": "주간 기본광",
  "warm-sunset": "노을 역광",
  "cool-night": "야간 청광",
  "dramatic-rim": "강조 림라이트",
  "soft-romance": "부드러운 산란광",
});

/** PSD 5폴더 표준 구조(위→아래 표시 순서). */
export const CUT_PSD_FOLDERS = Object.freeze({
  foregroundFx: "01 전경 연출",
  bubblesDialogue: "02 말풍선·대사",
  characterColor: "03 캐릭터 채색",
  backgroundCrowd: "04 배경·군중",
  roughSketch: "05 러프 스케치",
} as const);

export type CutPsdFolderKey = keyof typeof CUT_PSD_FOLDERS;
export type CutPsdFolderName = (typeof CUT_PSD_FOLDERS)[CutPsdFolderKey];

export const CUT_PSD_FOLDER_ORDER_TOP_DOWN: readonly CutPsdFolderName[] = Object.freeze([
  CUT_PSD_FOLDERS.foregroundFx,
  CUT_PSD_FOLDERS.bubblesDialogue,
  CUT_PSD_FOLDERS.characterColor,
  CUT_PSD_FOLDERS.backgroundCrowd,
  CUT_PSD_FOLDERS.roughSketch,
]);

export type CutBlendMode = "normal" | "multiply" | "screen" | "overlay";

export type CutProductionLayerRole =
  | "rough-sketch"
  | "lineart"
  | "base-color"
  | "cel-shadow"
  | "highlight"
  | "background"
  | "foreground-fx";

export interface CutRgbaBuffer {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
}

export interface CutRgb {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

export interface CutPerspectiveGuide {
  readonly horizonYRatio?: number;
  readonly vanishingXRatio?: number;
  readonly gridDensity?: number;
}

export interface CutCharacterPalette {
  readonly hair: string;
  readonly skin: string;
  readonly primaryOutfit: string;
  readonly secondaryOutfit?: string;
  readonly accent?: string;
  readonly inkColor?: string;
}

export const DEFAULT_CUT_CHARACTER_PALETTE: Required<CutCharacterPalette> = Object.freeze({
  hair: "#2E2A38",
  skin: "#F6D8C6",
  primaryOutfit: "#3E5D82",
  secondaryOutfit: "#293242",
  accent: "#D96B6B",
  inkColor: "#1E1C24",
});

export const DEFAULT_CUT_BLUELINE_HEX = "#3B82C4";
export const DEFAULT_CUT_INK_HEX = "#1E1C24";
export const CUT_MAX_DIMENSION_PX = 4096;

/** 레이어 생성 출처 및 권리 메타. 로컬 엔진 결과는 반드시 `isServerAi: false`. */
export interface CutLayerSourceMeta {
  readonly isServerAi: boolean;
  readonly provider?: string;
  readonly model?: string;
  readonly transport?: "server" | "byok";
  readonly createdAt?: string;
}

export interface CutProductionLayer {
  readonly id: string;
  readonly name: string;
  readonly role: CutProductionLayerRole;
  readonly folder: CutPsdFolderName;
  readonly rgba: CutRgbaBuffer;
  readonly blendMode: CutBlendMode;
  readonly opacity: number;
  readonly clipBelow: boolean;
  readonly visible: boolean;
  readonly source: CutLayerSourceMeta;
}

export interface CutSketchDraftRequest {
  readonly width: number;
  readonly height: number;
  readonly pose: CutPosePreset;
  readonly perspective?: CutPerspectiveGuide;
  readonly paletteHint?: Partial<CutCharacterPalette>;
  readonly reshootGuideRgba?: CutRgbaBuffer;
  readonly lineColor?: string;
  readonly seed?: number;
}

export interface CutLineartOptions {
  readonly blueSuppressThreshold?: number;
  readonly lineWidth?: number;
  readonly taper?: number;
  readonly detail?: number;
  readonly inkColor?: string;
}

export interface CutColoringOptions {
  readonly palette?: Partial<CutCharacterPalette>;
  readonly mood?: CutLightingMood;
  readonly gapCloseRadius?: number;
  readonly shadowOffset?: { readonly x: number; readonly y: number };
  readonly shadowStrength?: number;
  readonly highlightStrength?: number;
}

export interface CutProductionPipelineResult {
  readonly width: number;
  readonly height: number;
  readonly pose: CutPosePreset;
  readonly mood: CutLightingMood;
  readonly sketchLayer: CutProductionLayer;
  readonly lineartLayer: CutProductionLayer;
  readonly baseColorLayer: CutProductionLayer;
  readonly celShadowLayer: CutProductionLayer;
  readonly highlightLayer: CutProductionLayer;
  readonly layers: readonly CutProductionLayer[];
}

export interface CutServerAiFailure {
  readonly ok: false;
  readonly code:
    | "invalid_input"
    | "network_error"
    | "http_error"
    | "parse_error"
    | "cancelled"
    | "unconfigured";
  readonly message: string;
  readonly status?: number;
}

export interface CutServerAiSuccess<T> {
  readonly ok: true;
  readonly data: T;
}

export type CutServerAiResult<T> = CutServerAiSuccess<T> | CutServerAiFailure;

export interface CutServerAiImagePayload {
  readonly dataUrl: string;
  readonly width: number;
  readonly height: number;
  readonly provider: string;
  readonly model: string;
}

export type CutServerAiImageClient = (input: {
  readonly prompt: string;
  readonly referenceRgba?: CutRgbaBuffer;
  readonly operationId: string;
  readonly endpoint: string;
  readonly signal?: AbortSignal;
}) => Promise<CutServerAiResult<CutServerAiImagePayload>>;

export interface CutServerAiAdapterDeps {
  readonly fetchFn?: typeof fetch;
  readonly client?: CutServerAiImageClient;
  readonly signal?: AbortSignal;
  readonly now?: () => Date;
  readonly decodeDataUrl?: (
    dataUrl: string,
    width: number,
    height: number,
  ) => Promise<CutRgbaBuffer>;
  readonly encodeReferenceDataUrl?: (buffer: CutRgbaBuffer) => string;
}

export interface CutServerAiSketchRequest extends CutSketchDraftRequest {
  readonly prompt: string;
  readonly endpoint?: string;
  readonly operationId?: string;
}

export interface CutServerAiLineartRequest {
  readonly sketchRgba: CutRgbaBuffer;
  readonly prompt?: string;
  readonly options?: CutLineartOptions;
  readonly endpoint?: string;
  readonly operationId?: string;
}

export interface CutServerAiRasterOutput {
  readonly layer: CutProductionLayer;
  readonly dataUrl: string;
  readonly provenance: StudioAiGeneratedAssetProvenance;
}

export function createCutRgbaBuffer(width: number, height: number): CutRgbaBuffer {
  assertCutDimensions(width, height);
  return {
    width,
    height,
    data: new Uint8ClampedArray(width * height * 4),
  };
}

export function assertCutDimensions(width: number, height: number): void {
  if (
    !Number.isSafeInteger(width)
    || !Number.isSafeInteger(height)
    || width < 1
    || height < 1
    || width > CUT_MAX_DIMENSION_PX
    || height > CUT_MAX_DIMENSION_PX
  ) {
    throw new RangeError(`컷 버퍼 크기는 1~${CUT_MAX_DIMENSION_PX}px 정수여야 해요.`);
  }
}

export function assertCutRgbaBuffer(buffer: CutRgbaBuffer): void {
  assertCutDimensions(buffer.width, buffer.height);
  if (!(buffer.data instanceof Uint8ClampedArray) || buffer.data.length !== buffer.width * buffer.height * 4) {
    throw new RangeError("RGBA 버퍼 길이가 가로×세로×4와 맞지 않아요.");
  }
}

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

export function parseHexRgb(
  hex: string | undefined,
  fallback: CutRgb = { r: 30, g: 28, b: 36 },
): CutRgb {
  if (typeof hex !== "string") return fallback;
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/iu.exec(hex.trim());
  const raw = match?.[1];
  if (!raw) return fallback;
  const expanded = raw.length === 3
    ? raw.split("").map((ch) => `${ch}${ch}`).join("")
    : raw;
  return {
    r: Number.parseInt(expanded.slice(0, 2), 16),
    g: Number.parseInt(expanded.slice(2, 4), 16),
    b: Number.parseInt(expanded.slice(4, 6), 16),
  };
}

export function resolveCharacterPalette(
  partial?: Partial<CutCharacterPalette>,
): Required<CutCharacterPalette> {
  return {
    hair: partial?.hair?.trim() || DEFAULT_CUT_CHARACTER_PALETTE.hair,
    skin: partial?.skin?.trim() || DEFAULT_CUT_CHARACTER_PALETTE.skin,
    primaryOutfit: partial?.primaryOutfit?.trim() || DEFAULT_CUT_CHARACTER_PALETTE.primaryOutfit,
    secondaryOutfit: partial?.secondaryOutfit?.trim() || DEFAULT_CUT_CHARACTER_PALETTE.secondaryOutfit,
    accent: partial?.accent?.trim() || DEFAULT_CUT_CHARACTER_PALETTE.accent,
    inkColor: partial?.inkColor?.trim() || DEFAULT_CUT_CHARACTER_PALETTE.inkColor,
  };
}
