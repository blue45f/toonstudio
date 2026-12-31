import type { CharacterPsdExportReceipt, CharacterSemanticPass, CharacterSemanticPassId } from "./character-sculpt-contract";
import type { CharacterSemanticSkip } from "./character-sculpt-psd-assembly";
import { isCharacterGarmentRegionLegend, type CharacterGarmentRegionLegendEntry } from "./character-psd-garment-regions";
import { isCharacterPsdCroppedLayer, type CharacterPsdCroppedLayer } from "./character-psd-eye-highlight";
import { CHARACTER_PSD_MAX_INK_LAYERS, isCharacterPsdInkLayerList, type CharacterPsdInkLayer } from "./character-psd-ink-layers";

export const CHARACTER_PSD_WORKER_VERSION = 5;
// ag-psd's composite RLE scratch allocation truncates width-1 RGB and width-1/2 RGBA.
// Keep admission independent of an alpha scan and refuse both narrow widths consistently.
export const CHARACTER_PSD_MIN_WIDTH = 3;
export const CHARACTER_PSD_MAX_EDGE = 2048;
export const CHARACTER_PSD_MAX_PASSES = 18;
/** 18 RGBA8 passes at 2K (the 18th is the G09 garment-region index pass); assembly temporaries and the PSD writer are additional Worker memory. */
export const CHARACTER_PSD_MAX_INPUT_BYTES = CHARACTER_PSD_MAX_PASSES * CHARACTER_PSD_MAX_EDGE ** 2 * 4;
export const CHARACTER_PSD_MAX_OUTPUT_BYTES = 256 * 1024 * 1024;
const PASS_IDS: ReadonlySet<string> = new Set([
  "beauty", "flat", "shadow", "highlight", "line-outer", "line-inner", "line-ink", "line-hair", "surface-paint",
  "mask-face", "mask-eyes", "mask-hair", "mask-skin", "mask-top", "mask-bottom", "mask-shoes", "mask-accessory",
  "garment-regions",
]);
/** Receipt layer-name budget: the fixed stack plus split garment-region layers, plus one name per G03 ink layer. */
export const CHARACTER_PSD_MAX_LAYER_NAMES = 64 + CHARACTER_PSD_MAX_INK_LAYERS;

export interface CharacterPsdWorkerPass {
  readonly id: CharacterSemanticPassId;
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8ClampedArray<ArrayBuffer>;
}
export interface CharacterPsdWorkerRequest {
  readonly version: typeof CHARACTER_PSD_WORKER_VERSION;
  readonly kind: "assemble";
  readonly requestId: number;
  readonly title: string;
  readonly passes: readonly CharacterPsdWorkerPass[];
  readonly skipped: readonly CharacterSemanticSkip[];
  readonly createHairLayer?: boolean;
  readonly extractedLines?: boolean;
  readonly garmentRegions?: readonly CharacterGarmentRegionLegendEntry[];
  /** G10 눈 하이라이트(잘린 레이어). 패스 수에 넣지 않고 바이트는 같은 입력 예산에서 센다. */
  readonly eyeHighlight?: CharacterPsdCroppedLayer & { readonly rgba: Uint8ClampedArray<ArrayBuffer> };
  readonly outlineCompositeAlpha?: Uint8ClampedArray<ArrayBuffer>;
  /** G03 펜선 레이어마다 잘린 레이어 하나(위가 먼저). 있으면 합친 `line-ink` 패스는 오지 않는다. 바이트는 같은 입력 예산에서 센다. */
  readonly inkLayers?: readonly (CharacterPsdInkLayer & { readonly rgba: Uint8ClampedArray<ArrayBuffer> })[];
}
export type CharacterPsdWorkerResponse =
  | { readonly version: typeof CHARACTER_PSD_WORKER_VERSION; readonly kind: "ready" }
  | { readonly version: typeof CHARACTER_PSD_WORKER_VERSION; readonly kind: "error"; readonly requestId: number; readonly code: "protocol" | "assembly-failed" }
  | { readonly version: typeof CHARACTER_PSD_WORKER_VERSION; readonly kind: "result"; readonly requestId: number; readonly blob: Blob; readonly receipt: CharacterPsdExportReceipt };

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function keys(value: Record<string, unknown>, expected: readonly string[]): boolean {
  return Object.keys(value).length === expected.length && expected.every((key) => Object.hasOwn(value, key));
}
function dimension(value: unknown, minimum = 1): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= minimum && value <= CHARACTER_PSD_MAX_EDGE;
}
function requestId(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1;
}
function validSkipped(value: unknown): value is readonly CharacterSemanticSkip[] {
  if (!Array.isArray(value) || value.length > CHARACTER_PSD_MAX_PASSES) return false;
  const seen = new Set<string>();
  return value.every((entry: unknown) => {
    if (!object(entry) || !keys(entry, ["pass", "reason"]) || typeof entry.pass !== "string"
      || !PASS_IDS.has(entry.pass) || seen.has(entry.pass) || typeof entry.reason !== "string"
      || entry.reason.length < 1 || entry.reason.length > 1024) return false;
    seen.add(entry.pass);
    return true;
  });
}

/** Validate before allocating/copying/transferring. No pixel scan and no renderer imports. */
export function validateCharacterPsdPasses(
  passes: readonly CharacterSemanticPass[], skipped: readonly CharacterSemanticSkip[], title: string,
  eyeHighlight?: CharacterPsdCroppedLayer, inkLayers?: readonly CharacterPsdInkLayer[], outlineCompositeAlpha?: Uint8ClampedArray,
): void {
  if (!Array.isArray(passes) || passes.length < 1 || passes.length > CHARACTER_PSD_MAX_PASSES
    || typeof title !== "string" || title.length > 512 || !validSkipped(skipped)) {
    throw new TypeError("PSD 패스, 제목, 건너뛴 항목이 올바르지 않아요.");
  }
  let width = 0;
  let height = 0;
  let bytes = 0;
  const seen = new Set<string>();
  for (const raw of passes as readonly unknown[]) {
    if (!object(raw) || !keys(raw, ["id", "width", "height", "rgba"]) || typeof raw.id !== "string"
      || !PASS_IDS.has(raw.id) || seen.has(raw.id) || !dimension(raw.width) || !dimension(raw.height)
      || !(raw.rgba instanceof Uint8ClampedArray) || !(raw.rgba.buffer instanceof ArrayBuffer)
      || raw.rgba.byteLength !== raw.width * raw.height * 4) {
      throw new TypeError("PSD 렌더 패스 저장소가 올바르지 않아요.");
    }
    if (raw.width < CHARACTER_PSD_MIN_WIDTH) throw new RangeError("PSD의 가로 크기는 3픽셀 이상이어야 해요.");
    if (seen.size === 0) { width = raw.width; height = raw.height; }
    if (raw.width !== width || raw.height !== height) throw new TypeError("렌더 패스 크기가 서로 달라 PSD를 만들 수 없어요.");
    seen.add(raw.id);
    bytes += raw.rgba.byteLength;
    if (bytes > CHARACTER_PSD_MAX_INPUT_BYTES) throw new RangeError("PSD 패스 바이트 예산을 초과했어요.");
  }
  if (eyeHighlight !== undefined) {
    if (!isCharacterPsdCroppedLayer(eyeHighlight, width, height)) throw new TypeError("눈 하이라이트 레이어가 올바르지 않아요.");
    bytes += eyeHighlight.rgba.byteLength;
    if (bytes > CHARACTER_PSD_MAX_INPUT_BYTES) throw new RangeError("PSD 패스 바이트 예산을 초과했어요.");
  }
  if (outlineCompositeAlpha !== undefined) {
    if (!(outlineCompositeAlpha instanceof Uint8ClampedArray) || !(outlineCompositeAlpha.buffer instanceof ArrayBuffer)
      || outlineCompositeAlpha.byteLength !== width * height || !seen.has("flat")) {
      throw new TypeError("외곽선 기준 알파가 올바르지 않아요.");
    }
    bytes += outlineCompositeAlpha.byteLength;
    if (bytes > CHARACTER_PSD_MAX_INPUT_BYTES) throw new RangeError("PSD 패스 바이트 예산을 초과했어요.");
  }
  if (inkLayers === undefined) return;
  if (!isCharacterPsdInkLayerList(inkLayers, width, height)) throw new TypeError("3D 펜선 레이어가 올바르지 않아요.");
  // 같은 펜선이 합친 패스와 레이어로 두 번 들어가지 않는다.
  if (inkLayers.length > 0 && seen.has("line-ink")) throw new TypeError("3D 펜선이 합친 패스와 레이어로 두 번 들어왔어요.");
  for (const layer of inkLayers) {
    bytes += layer.rgba.byteLength;
    if (bytes > CHARACTER_PSD_MAX_INPUT_BYTES) throw new RangeError("PSD 패스 바이트 예산을 초과했어요.");
  }
}

export function isCharacterPsdWorkerRequest(value: unknown): value is CharacterPsdWorkerRequest {
  try {
    if (!object(value)) return false;
    const required = ["version", "kind", "requestId", "title", "passes", "skipped"] as const;
    const allowed = new Set<string>([...required, "createHairLayer", "extractedLines", "garmentRegions", "eyeHighlight", "inkLayers", "outlineCompositeAlpha"]);
    if (!required.every((key) => Object.hasOwn(value, key))
      || Object.keys(value).some((key) => !allowed.has(key))
      || (value.createHairLayer !== undefined && typeof value.createHairLayer !== "boolean")
      || (value.extractedLines !== undefined && typeof value.extractedLines !== "boolean")
      || (value.garmentRegions !== undefined && !isCharacterGarmentRegionLegend(value.garmentRegions))
      || value.version !== CHARACTER_PSD_WORKER_VERSION || value.kind !== "assemble" || !requestId(value.requestId)) return false;
    validateCharacterPsdPasses(value.passes as readonly CharacterSemanticPass[], value.skipped as readonly CharacterSemanticSkip[], value.title as string,
      value.eyeHighlight as CharacterPsdCroppedLayer | undefined, value.inkLayers as readonly CharacterPsdInkLayer[] | undefined,
      value.outlineCompositeAlpha as Uint8ClampedArray | undefined);
    const buffers = new Set<ArrayBufferLike>();
    const storages = [...(value.passes as readonly CharacterPsdWorkerPass[]).map((pass) => pass.rgba),
      ...(value.eyeHighlight ? [(value.eyeHighlight as CharacterPsdCroppedLayer).rgba] : []),
      ...(value.outlineCompositeAlpha ? [value.outlineCompositeAlpha as Uint8ClampedArray] : []),
      ...((value.inkLayers ?? []) as readonly CharacterPsdInkLayer[]).map((layer) => layer.rgba)];
    for (const rgba of storages) {
      // Wire storage is exact and exclusive: reject aliasing or oversized backing allocations.
      if (rgba.byteOffset !== 0 || rgba.byteLength !== rgba.buffer.byteLength || buffers.has(rgba.buffer)) return false;
      buffers.add(rgba.buffer);
    }
    return true;
  } catch { return false; }
}

export function isCharacterPsdWorkerResponse(value: unknown): value is CharacterPsdWorkerResponse {
  try {
    if (!object(value) || value.version !== CHARACTER_PSD_WORKER_VERSION) return false;
    if (value.kind === "ready") return keys(value, ["version", "kind"]);
    if (!requestId(value.requestId)) return false;
    if (value.kind === "error") return keys(value, ["version", "kind", "requestId", "code"])
      && (value.code === "protocol" || value.code === "assembly-failed");
    if (value.kind !== "result" || !keys(value, ["version", "kind", "requestId", "blob", "receipt"])
      || !(value.blob instanceof Blob) || value.blob.type !== "image/vnd.adobe.photoshop"
      || value.blob.size < 40 || value.blob.size > CHARACTER_PSD_MAX_OUTPUT_BYTES) return false;
    const receipt = value.receipt;
    return object(receipt) && keys(receipt, ["width", "height", "layerNames", "skipped", "byteLength"])
      && dimension(receipt.width, CHARACTER_PSD_MIN_WIDTH) && dimension(receipt.height) && receipt.byteLength === value.blob.size
      && Array.isArray(receipt.layerNames) && receipt.layerNames.length >= 1 && receipt.layerNames.length <= CHARACTER_PSD_MAX_LAYER_NAMES
      && receipt.layerNames.every((name: unknown) => typeof name === "string" && name.length >= 1 && name.length <= 128)
      && validSkipped(receipt.skipped);
  } catch { return false; }
}

/** PSD v1, RGB, 8-bit channels; dimensions must match the admitted capture, not only the receipt. */
export function isCharacterPsdHeader(bytes: Uint8Array, width: number, height: number): boolean {
  if (!dimension(width, CHARACTER_PSD_MIN_WIDTH) || !dimension(height) || bytes.byteLength < 26) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return view.getUint32(0) === 0x38425053 && view.getUint16(4) === 1
    && bytes.subarray(6, 12).every((byte) => byte === 0)
    && (view.getUint16(12) === 3 || view.getUint16(12) === 4)
    && view.getUint32(14) === height && view.getUint32(18) === width
    && view.getUint16(22) === 8 && view.getUint16(24) === 3;
}
