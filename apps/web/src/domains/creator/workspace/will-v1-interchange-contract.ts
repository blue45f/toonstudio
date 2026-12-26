/**
 * Contracts, limits, error types, and scalar guards for the clean-room
 * Wacom WILL v1.0 Annex A protobuf interchange codec.
 */

export const STUDIO_WILL_V1_SPECIFICATION_URL =
  "https://cdn.wacom.com/u/marketplace/INK-SDK/will/170801_WILL_Data_Format_Spec.pdf" as const;
export const STUDIO_WILL_V1_PUBLIC_PATENT_LICENSE_URL =
  "https://cdn.wacom.com/u/marketplace/INK-SDK/will/170801_WILL_Data_Format_Spec_Public_Patent_License.pdf" as const;
export const STUDIO_WILL_V1_PATH_MEDIA_TYPE =
  "application/vnd.willfileformat.path+protobuf" as const;
export const STUDIO_WILL_V1_PROFILE =
  "will-data-format-v1.0/annex-a-protobuf/toonstudio-clean-room-1" as const;

export const STUDIO_WILL_V1_LIMITS = Object.freeze({
  maxStrokesBytes: 32 * 1024 * 1024,
  maxPathMessageBytes: 4 * 1024 * 1024,
  maxPaths: 10_000,
  maxPointsPerPath: 100_000,
  maxTotalPoints: 1_000_000,
  maxDecimalPrecision: 6,
  maxCoordinateMagnitude: 1_000_000,
  maxStrokeWidth: 100_000,
});

export interface StudioWillV1Limits {
  readonly maxStrokesBytes: number;
  readonly maxPathMessageBytes: number;
  readonly maxPaths: number;
  readonly maxPointsPerPath: number;
  readonly maxTotalPoints: number;
  readonly maxDecimalPrecision: number;
  readonly maxCoordinateMagnitude: number;
  readonly maxStrokeWidth: number;
}

export interface StudioWillV1Point {
  readonly x: number;
  readonly y: number;
}

export interface StudioWillV1Rgba {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly a: number;
}

export interface StudioWillV1PathInput {
  /** Four or more Catmull-Rom control positions. N positions describe N - 3 segments. */
  readonly points: readonly StudioWillV1Point[];
  /** Positive widths. A final width is repeated when fewer widths than points are supplied. */
  readonly strokeWidths: readonly number[];
  /** This strict public-v1 profile represents one 8-bit RGBA color per Path. */
  readonly strokeColor: StudioWillV1Rgba;
  readonly startParameter?: number;
  readonly endParameter?: number;
  readonly decimalPrecision?: number;
}

export interface StudioWillV1Path {
  readonly points: readonly StudioWillV1Point[];
  readonly strokeWidths: readonly number[];
  readonly strokeColor: Readonly<StudioWillV1Rgba>;
  readonly startParameter: number;
  readonly endParameter: number;
  readonly decimalPrecision: number;
  readonly segmentCount: number;
}

export type StudioWillV1LossCode =
  | "END_PARAMETER_BINARY32_QUANTIZED"
  | "POSITION_FIXED_POINT_QUANTIZED"
  | "START_PARAMETER_BINARY32_QUANTIZED"
  | "STROKE_WIDTH_FIXED_POINT_QUANTIZED";

export interface StudioWillV1LossItem {
  readonly code: StudioWillV1LossCode;
  readonly pathIndex: number;
  readonly changedValues: number;
  readonly maximumAbsoluteError: number;
  readonly message: string;
}

export interface StudioWillV1LossReport {
  /** `exact` means the supplied model is exactly representable by this bounded v1 profile. */
  readonly status: "declared" | "exact";
  readonly quantization: "truncate-toward-zero";
  readonly items: readonly StudioWillV1LossItem[];
}

export interface StudioWillV1PathEncoding {
  readonly bytes: Uint8Array;
  readonly path: StudioWillV1Path;
  readonly loss: StudioWillV1LossReport;
}

export interface StudioWillV1PathListEncoding {
  readonly bytes: Uint8Array;
  readonly paths: readonly StudioWillV1Path[];
  readonly loss: StudioWillV1LossReport;
}

export interface StudioWillV1ExportOptions {
  readonly limits?: Partial<StudioWillV1Limits>;
}

export type StudioWillV1ImportOptions = StudioWillV1ExportOptions;

export type StudioWillV1ErrorCode =
  | "DELTA_INVALID"
  | "FIXED_POINT_OVERFLOW"
  | "LIMIT_INVALID"
  | "MODEL_INVALID"
  | "PROTOBUF_INVALID"
  | "RESOURCE_LIMIT"
  | "VARINT_INVALID"
  | "WIRE_TYPE_UNSUPPORTED";

const ERROR_MESSAGES: Readonly<Record<StudioWillV1ErrorCode, string>> = Object.freeze({
  DELTA_INVALID: "WILL v1 delta 스트림이 signed 32-bit 범위를 벗어났어요.",
  FIXED_POINT_OVERFLOW: "WILL v1 고정소수점 값이 signed 32-bit 범위를 벗어났어요.",
  LIMIT_INVALID: "WILL v1 처리 한도가 올바르지 않아요.",
  MODEL_INVALID: "WILL v1 Path 모델 값이 올바르지 않아요.",
  PROTOBUF_INVALID: "WILL v1 Annex A protobuf 바이트가 올바르지 않거나 잘렸어요.",
  RESOURCE_LIMIT: "WILL v1 데이터가 안전 처리 한도를 넘었어요.",
  VARINT_INVALID: "WILL v1 Base-128 varint가 올바르지 않거나 비정규 인코딩이에요.",
  WIRE_TYPE_UNSUPPORTED: "WILL v1 strict profile에서 허용하지 않는 protobuf wire type이에요.",
});

export class StudioWillV1InterchangeError extends Error {
  readonly code: StudioWillV1ErrorCode;
  readonly path?: string;

  constructor(
    code: StudioWillV1ErrorCode,
    options: { readonly cause?: unknown; readonly path?: string } = {}
  ) {
    super(ERROR_MESSAGES[code], options.cause === undefined ? undefined : { cause: options.cause });
    this.name = "StudioWillV1InterchangeError";
    this.code = code;
    if (options.path !== undefined) this.path = options.path;
  }
}

export const INT32_MIN = -0x8000_0000;
export const INT32_MAX = 0x7fff_ffff;
export const UINT32_MAX = 0xffff_ffff;
export const PATH_FIELD_START = 1;
export const PATH_FIELD_END = 2;
export const PATH_FIELD_PRECISION = 3;
export const PATH_FIELD_POINTS = 4;
export const PATH_FIELD_WIDTHS = 5;
export const PATH_FIELD_COLOR = 6;
export const WIRE_VARINT = 0;
export const WIRE_LENGTH_DELIMITED = 2;
export const WIRE_FIXED32 = 5;

export interface MutableLossSummary {
  items: StudioWillV1LossItem[];
}

export interface ByteCursor {
  readonly bytes: Uint8Array;
  offset: number;
  readonly end: number;
}

export interface ParsedVarint {
  readonly value: number;
  readonly bytes: number;
}

export interface PreparedPath {
  readonly path: StudioWillV1Path;
  readonly fixedPoints: readonly number[];
  readonly fixedWidths: readonly number[];
  readonly color: readonly number[];
  readonly loss: StudioWillV1LossReport;
}

export function failWillV1(
  code: StudioWillV1ErrorCode,
  options?: { readonly cause?: unknown; readonly path?: string }
): never {
  throw new StudioWillV1InterchangeError(code, options);
}

export function sourceBytes(source: Uint8Array | ArrayBuffer): Uint8Array {
  if (source instanceof Uint8Array) return source;
  if (source instanceof ArrayBuffer) return new Uint8Array(source);
  return failWillV1("PROTOBUF_INVALID");
}

function resolveIntegerLimit(
  supplied: number | undefined,
  hardMaximum: number
): number {
  if (supplied === undefined) return hardMaximum;
  if (!Number.isSafeInteger(supplied) || supplied < 0 || supplied > hardMaximum) {
    return failWillV1("LIMIT_INVALID");
  }
  return supplied;
}

export function resolveWillV1Limits(value?: Partial<StudioWillV1Limits>): StudioWillV1Limits {
  return {
    maxStrokesBytes: resolveIntegerLimit(
      value?.maxStrokesBytes,
      STUDIO_WILL_V1_LIMITS.maxStrokesBytes
    ),
    maxPathMessageBytes: resolveIntegerLimit(
      value?.maxPathMessageBytes,
      STUDIO_WILL_V1_LIMITS.maxPathMessageBytes
    ),
    maxPaths: resolveIntegerLimit(value?.maxPaths, STUDIO_WILL_V1_LIMITS.maxPaths),
    maxPointsPerPath: resolveIntegerLimit(
      value?.maxPointsPerPath,
      STUDIO_WILL_V1_LIMITS.maxPointsPerPath
    ),
    maxTotalPoints: resolveIntegerLimit(
      value?.maxTotalPoints,
      STUDIO_WILL_V1_LIMITS.maxTotalPoints
    ),
    maxDecimalPrecision: resolveIntegerLimit(
      value?.maxDecimalPrecision,
      STUDIO_WILL_V1_LIMITS.maxDecimalPrecision
    ),
    maxCoordinateMagnitude: resolveIntegerLimit(
      value?.maxCoordinateMagnitude,
      STUDIO_WILL_V1_LIMITS.maxCoordinateMagnitude
    ),
    maxStrokeWidth: resolveIntegerLimit(
      value?.maxStrokeWidth,
      STUDIO_WILL_V1_LIMITS.maxStrokeWidth
    ),
  };
}

export function isInt32(value: number): boolean {
  return Number.isInteger(value) && value >= INT32_MIN && value <= INT32_MAX;
}

export function assertFiniteRange(
  value: unknown,
  minimum: number,
  maximum: number
): asserts value is number {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < minimum ||
    value > maximum
  ) {
    failWillV1("MODEL_INVALID");
  }
}
