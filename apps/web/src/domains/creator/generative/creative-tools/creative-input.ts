import type { CreativeArtifact, CreativeReference } from "./creative-provider-schema";

export const CREATIVE_INPUT_LIMITS = Object.freeze({
  imageBytes: 8 * 1024 * 1024,
  videoBytes: 50_000_000 - 1,
  audioBytes: 15_000_000,
  totalBytes: 64 * 1024 * 1024,
  maxPixels: 16_777_216,
  maxEdge: 8192,
  maxDurationSec: 120,
});
type MediaKind = CreativeReference["kind"];
type ImageSize = { width: number; height: number };
const MIME_KINDS: Readonly<Record<string, MediaKind>> = {
  "image/png": "image", "image/jpeg": "image", "image/webp": "image",
  "video/mp4": "video", "video/webm": "video", "audio/wav": "audio", "audio/mpeg": "audio",
};
const DECODE_TIMEOUT_MS = 15_000;

function abortError(): DOMException { return new DOMException("파일 처리를 취소했어요.", "AbortError"); }
function active(signal?: AbortSignal): void { if (signal?.aborted) throw abortError(); }
function ascii(bytes: Uint8Array, offset: number, length: number): string {
  return String.fromCharCode(...bytes.subarray(offset, offset + length));
}
function starts(bytes: Uint8Array, signature: readonly number[]): boolean {
  return signature.every((value, index) => bytes[index] === value);
}
function canonicalMime(mime: string): string {
  const normalized = mime.toLowerCase().split(";")[0]?.trim() ?? "";
  if (normalized === "image/jpg") return "image/jpeg";
  if (["audio/wave", "audio/x-wav"].includes(normalized)) return "audio/wav";
  return normalized === "audio/mp3" ? "audio/mpeg" : normalized;
}
function sniffMime(bytes: Uint8Array): string {
  if (starts(bytes, [137, 80, 78, 71, 13, 10, 26, 10])) return "image/png";
  if (starts(bytes, [255, 216, 255])) return "image/jpeg";
  if (ascii(bytes, 0, 4) === "RIFF") {
    if (ascii(bytes, 8, 4) === "WEBP") return "image/webp";
    if (ascii(bytes, 8, 4) === "WAVE") return "audio/wav";
  }
  if (bytes.length >= 16 && ascii(bytes, 4, 4) === "ftyp") return "video/mp4";
  if (starts(bytes, [26, 69, 223, 163]) && ascii(bytes, 0, Math.min(bytes.length, 4096)).includes("webm")) return "video/webm";
  const second = bytes[1] ?? 0; const third = bytes[2] ?? 0;
  if (ascii(bytes, 0, 3) === "ID3" || (bytes[0] === 255 && (second & 224) === 224
    && (second & 24) !== 8 && (second & 6) !== 0 && (third & 240) !== 240 && (third & 12) !== 12)) return "audio/mpeg";
  throw new Error("PNG·JPEG·WebP 이미지, MP4·WebM 영상, WAV·MP3 음원만 가져올 수 있어요.");
}
function checkBytes(kind: MediaKind, size: number): void {
  const maximum = CREATIVE_INPUT_LIMITS[`${kind}Bytes`];
  if (!Number.isSafeInteger(size) || size <= 0 || size > maximum) throw new Error("파일이 비어 있거나 해당 형식의 용량 한도를 넘었어요.");
}
export function assertCreativeImageSize(width: number, height: number): void {
  if (![width, height].every((value) => Number.isSafeInteger(value) && value > 0 && value <= CREATIVE_INPUT_LIMITS.maxEdge)
    || width * height > CREATIVE_INPUT_LIMITS.maxPixels) throw new Error("이미지는 한 변 8192픽셀, 전체 16메가픽셀 이내여야 해요.");
}

/** 압축 폭탄을 디코더에 넘기기 전에 이미지 헤더의 크기도 검사한다. */
function checkImageHeader(bytes: Uint8Array, mime: string): void {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let size: ImageSize | undefined;
  if (mime === "image/png" && bytes.length >= 24 && ascii(bytes, 12, 4) === "IHDR") {
    size = { width: view.getUint32(16), height: view.getUint32(20) };
  } else if (mime === "image/webp" && bytes.length >= 30) {
    const chunk = ascii(bytes, 12, 4);
    const little24 = (offset: number) => (bytes[offset] ?? 0) + ((bytes[offset + 1] ?? 0) << 8) + ((bytes[offset + 2] ?? 0) << 16);
    if (chunk === "VP8X") size = { width: little24(24) + 1, height: little24(27) + 1 };
    else if (chunk === "VP8 " && ascii(bytes, 23, 3) === "\u009d\u0001\u002a") size = { width: view.getUint16(26, true) & 16383, height: view.getUint16(28, true) & 16383 };
    else if (chunk === "VP8L" && bytes[20] === 47) {
      const bits = view.getUint32(21, true); size = { width: (bits & 16383) + 1, height: ((bits >>> 14) & 16383) + 1 };
    }
  } else if (mime === "image/jpeg") {
    let offset = 2;
    while (offset + 4 <= bytes.length) {
      if (bytes[offset] !== 255) break;
      while (bytes[offset] === 255) offset += 1;
      const marker = bytes[offset]; offset += 1;
      if (marker === undefined || marker === 217 || marker === 218) break;
      if (marker === 1 || (marker >= 208 && marker <= 215)) continue;
      if (offset + 2 > bytes.length) break;
      const length = view.getUint16(offset);
      if (length < 2 || offset + length > bytes.length) break;
      if (marker >= 192 && marker <= 207 && ![196, 200, 204].includes(marker) && length >= 7) {
        size = { height: view.getUint16(offset + 3), width: view.getUint16(offset + 5) }; break;
      }
      offset += length;
    }
  }
  if (!size) throw new Error("이미지 헤더의 실제 크기를 확인할 수 없어요.");
  assertCreativeImageSize(size.width, size.height);
}

function readBlob(blob: Blob, mode: "buffer" | "data-url", signal?: AbortSignal): Promise<ArrayBuffer | string> {
  active(signal);
  return new Promise((resolve, reject) => {
    const reader = new FileReader(); let settled = false;
    const cleanup = () => { reader.onload = null; reader.onerror = null; reader.onabort = null; signal?.removeEventListener("abort", cancel); };
    const fail = (error: Error) => { if (settled) return; settled = true; cleanup(); reject(error); };
    const cancel = () => { fail(abortError()); if (reader.readyState === FileReader.LOADING) reader.abort(); };
    reader.onload = () => {
      if (settled) return;
      const result = reader.result;
      if (!(result instanceof ArrayBuffer) && typeof result !== "string") { fail(new Error("파일을 읽을 수 없어요.")); return; }
      settled = true; cleanup(); resolve(result);
    };
    reader.onerror = () => fail(new Error("파일을 읽지 못했어요.")); reader.onabort = () => fail(abortError());
    signal?.addEventListener("abort", cancel, { once: true });
    if (signal?.aborted) { cancel(); return; }
    try { if (mode === "buffer") reader.readAsArrayBuffer(blob); else reader.readAsDataURL(blob); } catch (error) { fail(error instanceof Error ? error : new Error("파일을 읽지 못했어요.")); }
  });
}
export async function creativeBlobDataUrl(blob: Blob, signal?: AbortSignal): Promise<string> {
  const result = await readBlob(blob, "data-url", signal); active(signal);
  if (typeof result !== "string") throw new Error("이미지 데이터 주소를 만들지 못했어요.");
  return result;
}

function parseDataUrl(reference: CreativeReference): { mime: string; payload: string; size: number } {
  const comma = reference.dataUrl.indexOf(",");
  const header = reference.dataUrl.slice(0, comma);
  const mime = header.startsWith("data:") && header.endsWith(";base64") ? header.slice(5, -7) : "";
  const kind = MIME_KINDS[mime];
  if (comma < 0 || !kind || kind !== reference.kind) throw new Error("로컬 원본의 파일 형식을 확인해 주세요.");
  const payload = reference.dataUrl.slice(comma + 1);
  if (payload.length > Math.ceil(CREATIVE_INPUT_LIMITS[`${kind}Bytes`] / 3) * 4 || payload.length % 4 !== 0
    || !/^[A-Za-z0-9+/]+={0,2}$/.test(payload)) throw new Error("원본의 인코딩 또는 용량을 확인해 주세요.");
  const padding = payload.endsWith("==") ? 2 : payload.endsWith("=") ? 1 : 0;
  const size = payload.length / 4 * 3 - padding; checkBytes(kind, size);
  return { mime, payload, size };
}
export function assertCreativeReferenceTotal(references: readonly CreativeReference[]): void {
  if (references.length > 32) throw new Error("한 번에 가져오는 파일은 32개 이내여야 해요.");
  let total = 0;
  for (const reference of references) {
    total += parseDataUrl(reference).size;
    if (total > CREATIVE_INPUT_LIMITS.totalBytes) throw new Error("요청에 담는 원본의 합계는 64MiB 이내여야 해요.");
  }
}
export function creativeReferenceByteLength(reference: CreativeReference): number { return parseDataUrl(reference).size; }

export function creativeReferenceBlob(reference: CreativeReference): Blob {
  const { mime, payload } = parseDataUrl(reference); const decoded = atob(payload);
  const bytes = new Uint8Array(decoded.length);
  for (let index = 0; index < decoded.length; index += 1) bytes[index] = decoded.charCodeAt(index);
  if (sniffMime(bytes) !== mime) throw new Error("원본의 파일 서명과 형식이 일치하지 않아요.");
  if (reference.kind === "image") checkImageHeader(bytes, mime);
  return new Blob([bytes.buffer], { type: mime });
}

function decodeImage(blob: Blob, signal?: AbortSignal): Promise<HTMLImageElement> {
  active(signal);
  return new Promise((resolve, reject) => {
    const image = new Image(); const url = URL.createObjectURL(blob); let settled = false;
    const cleanup = () => { clearTimeout(timer); image.onload = null; image.onerror = null; signal?.removeEventListener("abort", cancel); URL.revokeObjectURL(url); };
    const fail = (error: Error) => { if (settled) return; settled = true; cleanup(); image.removeAttribute("src"); reject(error); };
    const cancel = () => fail(abortError());
    const timer = setTimeout(() => fail(new Error("이미지를 여는 데 시간이 너무 오래 걸려요.")), DECODE_TIMEOUT_MS);
    image.decoding = "async";
    image.onload = () => {
      if (settled) return;
      try { assertCreativeImageSize(image.naturalWidth, image.naturalHeight); active(signal); } catch (error) { fail(error instanceof Error ? error : new Error("이미지를 열지 못했어요.")); return; }
      settled = true; cleanup(); resolve(image);
    };
    image.onerror = () => fail(new Error("브라우저에서 이미지 원본을 해석할 수 없어요."));
    signal?.addEventListener("abort", cancel, { once: true });
    if (signal?.aborted) cancel(); else image.src = url;
  });
}
/** 반환한 이미지는 사용한 쪽에서 src를 제거해 디코딩 메모리를 해제한다. */
export async function decodeCreativeImage(source: CreativeReference, signal?: AbortSignal): Promise<HTMLImageElement> {
  active(signal);
  if (source.kind !== "image") throw new Error("이미지 원본을 먼저 선택해 주세요.");
  return decodeImage(creativeReferenceBlob(source), signal);
}
function mediaMetadata(blob: Blob, kind: "audio" | "video", signal?: AbortSignal): Promise<{ durationSec: number; width?: number; height?: number }> {
  active(signal);
  return new Promise((resolve, reject) => {
    const media = document.createElement(kind); const url = URL.createObjectURL(blob); let settled = false;
    const cleanup = () => {
      clearTimeout(timer); media.onloadedmetadata = null; media.onerror = null; signal?.removeEventListener("abort", cancel);
      media.removeAttribute("src"); media.load(); URL.revokeObjectURL(url);
    };
    const fail = (error: Error) => { if (settled) return; settled = true; cleanup(); reject(error); };
    const cancel = () => fail(abortError());
    const timer = setTimeout(() => fail(new Error("영상·음원의 길이를 확인하지 못했어요.")), DECODE_TIMEOUT_MS);
    media.preload = "metadata";
    media.onloadedmetadata = () => {
      if (settled) return;
      const durationSec = media.duration;
      if (!Number.isFinite(durationSec) || durationSec <= 0 || durationSec > CREATIVE_INPUT_LIMITS.maxDurationSec) { fail(new Error("영상·음원은 실제 길이가 0초보다 크고 120초 이내여야 해요.")); return; }
      let size: ImageSize | undefined;
      if (media instanceof HTMLVideoElement) {
        size = { width: media.videoWidth, height: media.videoHeight };
        try { assertCreativeImageSize(size.width, size.height); } catch (error) { fail(error instanceof Error ? error : new Error("영상 크기를 확인하지 못했어요.")); return; }
      }
      settled = true; cleanup(); resolve({ durationSec, ...size });
    };
    media.onerror = () => fail(new Error("브라우저에서 지원하는 영상·음원 원본인지 확인해 주세요."));
    signal?.addEventListener("abort", cancel, { once: true });
    if (signal?.aborted) cancel(); else { media.src = url; media.load(); }
  });
}

export async function readCreativeReference(file: File, role: CreativeReference["role"], signal?: AbortSignal): Promise<CreativeReference> {
  active(signal);
  if (!Number.isSafeInteger(file.size) || file.size <= 0 || file.size > CREATIVE_INPUT_LIMITS.videoBytes) throw new Error("파일이 비어 있거나 가져오기 용량 한도를 넘었어요.");
  const buffer = await readBlob(file, "buffer", signal); active(signal);
  if (!(buffer instanceof ArrayBuffer)) throw new Error("원본 바이트를 읽지 못했어요.");
  const bytes = new Uint8Array(buffer); const mime = sniffMime(bytes); const kind = MIME_KINDS[mime];
  if (!kind) throw new Error("지원하는 원본 형식이 아니에요.");
  checkBytes(kind, bytes.byteLength);
  const declared = canonicalMime(file.type);
  if (declared && declared !== "application/octet-stream" && declared !== mime) throw new Error("파일의 표시 형식과 실제 바이트가 달라요.");
  if (kind !== "image" && !["source", "reference"].includes(role)) throw new Error("마스크·첫 프레임·끝 프레임에는 이미지만 사용할 수 있어요.");
  const blob = new Blob([buffer], { type: mime });
  let metadata: { width?: number; height?: number; durationSec?: number };
  if (kind === "image") {
    checkImageHeader(bytes, mime); const image = await decodeImage(blob, signal);
    metadata = { width: image.naturalWidth, height: image.naturalHeight }; image.removeAttribute("src");
  } else metadata = await mediaMetadata(blob, kind, signal);
  const dataUrl = await creativeBlobDataUrl(blob, signal); active(signal);
  return { id: crypto.randomUUID(), name: file.name, kind, role, dataUrl, ...metadata };
}

export function creativeCanvasPng(canvas: HTMLCanvasElement, signal?: AbortSignal): Promise<Blob> {
  active(signal);
  return new Promise((resolve, reject) => {
    let settled = false;
    const cancel = () => { if (settled) return; settled = true; signal?.removeEventListener("abort", cancel); reject(abortError()); };
    signal?.addEventListener("abort", cancel, { once: true });
    if (signal?.aborted) { cancel(); return; }
    try {
      canvas.toBlob((blob) => {
        if (settled) return; settled = true; signal?.removeEventListener("abort", cancel);
        if (!blob || blob.type !== "image/png" || blob.size === 0) reject(new Error("PNG 결과를 만들지 못했어요.")); else resolve(blob);
      }, "image/png");
    } catch (error) { if (settled) return; settled = true; signal?.removeEventListener("abort", cancel); reject(error); }
  });
}
export async function resizeCreativeImage(source: CreativeReference, width: number, height: number, fit: "contain" | "cover", signal?: AbortSignal): Promise<CreativeArtifact> {
  active(signal); assertCreativeImageSize(width, height);
  if (fit !== "contain" && fit !== "cover") throw new Error("이미지 맞춤 방식을 확인해 주세요.");
  const image = await decodeCreativeImage(source, signal); const canvas = document.createElement("canvas");
  try {
    active(signal); canvas.width = width; canvas.height = height;
    const context = canvas.getContext("2d"); if (!context) throw new Error("이 브라우저에서 이미지 크기를 변경할 수 없어요.");
    const scale = fit === "contain" ? Math.min(width / image.naturalWidth, height / image.naturalHeight) : Math.max(width / image.naturalWidth, height / image.naturalHeight);
    const drawWidth = image.naturalWidth * scale; const drawHeight = image.naturalHeight * scale;
    context.clearRect(0, 0, width, height); context.imageSmoothingEnabled = true; context.imageSmoothingQuality = "high";
    context.drawImage(image, (width - drawWidth) / 2, (height - drawHeight) / 2, drawWidth, drawHeight);
    const blob = await creativeCanvasPng(canvas, signal); active(signal);
    const stem = Array.from(source.name.replace(/\.[^.]+$/, ""), (character) => character.charCodeAt(0) < 32 || character === "/" || character === "\\" ? "_" : character).join("").slice(0, 140) || "image";
    return { blob, name: `${stem}-resized.png`, kind: "image" };
  } finally { image.removeAttribute("src"); canvas.width = 0; canvas.height = 0; }
}
