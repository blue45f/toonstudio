/**
 * 웹툰 채색·마감 미채색 구멍(Pinhole)·선화 삐져나옴(Color-Bleed) 검사 공용 타입 계약.
 *
 * `wasm64/runtime-bridge/studio-wasm64-natural-media-bridge`가 상위
 * `auto-qa-pixel-engine`을 역참조하지 않도록 순수 타입을 리프 레이어에 둔다.
 */

export type PixelDefectKind = "pinhole" | "color-bleed";
export type PinholeFillReason = "transparent" | "pure-white" | "mixed";

export interface PixelBoundingBox {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly width: number;
  readonly height: number;
}

export interface AutoRedlinePinPayload {
  readonly id: string;
  readonly defectKind: PixelDefectKind;
  readonly xPx: number;
  readonly yPx: number;
  readonly radiusPx: number;
  readonly pixelCount: number;
  readonly label: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly stage: "coloring";
  readonly severity: "high" | "medium";
}

export interface PinholeDefect {
  readonly id: string;
  readonly centerX: number;
  readonly centerY: number;
  readonly pixelCount: number;
  readonly bounds: PixelBoundingBox;
  readonly pixelIndices: readonly number[];
  readonly reason: PinholeFillReason;
  readonly redlinePin: AutoRedlinePinPayload;
}

export interface ColorBleedDefect {
  readonly id: string;
  readonly centerX: number;
  readonly centerY: number;
  readonly pixelCount: number;
  readonly protrusionPx: number;
  readonly bounds: PixelBoundingBox;
  readonly pixelIndices: readonly number[];
  readonly dominantRgba: readonly [number, number, number, number];
  readonly redlinePin: AutoRedlinePinPayload;
}

export interface ResolvedPinholeBleedScanOptions {
  readonly lineartAlphaThreshold: number;
  readonly lineartMaxLuminance: number;
  readonly flatAlphaThreshold: number;
  readonly pureWhiteLuminanceThreshold: number;
  readonly minPinholePixels: number;
  readonly maxPinholePixels: number;
  readonly minBleedDistancePx: number;
  readonly maxBleedDistancePx: number;
  readonly maxBleedContactGapPx: number;
}

export interface PinholeBleedScanResult {
  readonly width: number;
  readonly height: number;
  readonly options: ResolvedPinholeBleedScanOptions;
  readonly lineartPixelCount: number;
  readonly interiorPixelCount: number;
  readonly pinholes: readonly PinholeDefect[];
  readonly colorBleeds: readonly ColorBleedDefect[];
  readonly totalPinholePixels: number;
  readonly totalBleedPixels: number;
  readonly totalDefectCount: number;
  readonly redlinePins: readonly AutoRedlinePinPayload[];
  readonly elapsedMs: number;
}

export interface AutoSealTrimResult {
  readonly rgba: Uint8ClampedArray;
  readonly sealedPinholeCount: number;
  readonly sealedPixelCount: number;
  readonly trimmedBleedCount: number;
  readonly trimmedPixelCount: number;
  readonly modifiedPixelCount: number;
  readonly unresolvedPinholeCount: number;
}
