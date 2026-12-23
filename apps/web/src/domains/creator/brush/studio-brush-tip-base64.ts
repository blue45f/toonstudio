/** 칸마다 한 바이트인 촉 그림을 base64 글자로 옮긴다. 획과 저장한 브러시가 이 글자를 그대로 들고 다닌다. */

export const STUDIO_BRUSH_CUSTOM_TIP_ALPHA_MAP_MAX_SIZE = 64;
/** Largest decoded custom tip accepted at the document boundary (64 x 64 alpha bytes). */
export const STUDIO_BRUSH_TIP_ALPHA_MAP_MAX_BYTES = STUDIO_BRUSH_CUSTOM_TIP_ALPHA_MAP_MAX_SIZE ** 2;
/** Padded base64 character budget for the largest supported alpha map. */
export const STUDIO_BRUSH_TIP_ALPHA_MAP_BASE64_MAX_CHARS = Math.ceil(STUDIO_BRUSH_TIP_ALPHA_MAP_MAX_BYTES / 3) * 4;
/** Raw input guard preventing unbounded whitespace scans before compact encoded-length validation. */
export const STUDIO_BRUSH_TIP_ALPHA_MAP_BASE64_SOURCE_MAX_CHARS = STUDIO_BRUSH_TIP_ALPHA_MAP_BASE64_MAX_CHARS * 2;
/**
 * Covers the complete bundled catalogue plus active dual/layer variants. At the 128² procedural
 * default this is about 16 MiB of R32 alpha data and avoids regenerating material maps while an
 * artist switches across the library; byte-heavy destination RGBA surfaces keep a separate budget.
 */
export const STUDIO_BRUSH_TIP_ALPHA_MAP_CACHE_LIMIT = 256;

const BASE64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const BASE64_DECODE_LUT = (() => {
  const lut = new Int8Array(128).fill(-1);
  for (let i = 0; i < BASE64_ALPHABET.length; i += 1) lut[BASE64_ALPHABET.charCodeAt(i)] = i;
  return lut;
})();

const canonicalBase64BytesCache = new Map<string, Uint8Array>();

/** 이 모듈이 적은 글자면 다시 풀지 않고 그 바이트를 돌려준다. */
export function knownStudioBrushTipAlphaBytes(encoded: string): Uint8Array | undefined {
  return canonicalBase64BytesCache.get(encoded);
}

/** Encode raw alpha bytes (0..255) into a URL-safe-enough standard base64 payload. */
export function encodeStudioBrushTipAlphaMapBase64(bytes: Uint8Array): string {
  let output = "";
  for (let index = 0; index < bytes.length; index += 3) {
    const a = bytes[index] ?? 0;
    const b = index + 1 < bytes.length ? bytes[index + 1]! : 0;
    const c = index + 2 < bytes.length ? bytes[index + 2]! : 0;
    const triple = (a << 16) | (b << 8) | c;
    output += BASE64_ALPHABET[(triple >> 18) & 63];
    output += BASE64_ALPHABET[(triple >> 12) & 63];
    output += index + 1 < bytes.length ? BASE64_ALPHABET[(triple >> 6) & 63] : "=";
    output += index + 2 < bytes.length ? BASE64_ALPHABET[triple & 63] : "=";
  }
  if (bytes.length > 0 && bytes.length <= STUDIO_BRUSH_TIP_ALPHA_MAP_MAX_BYTES && !canonicalBase64BytesCache.has(output)) {
    if (canonicalBase64BytesCache.size >= STUDIO_BRUSH_TIP_ALPHA_MAP_CACHE_LIMIT) {
      const oldest = canonicalBase64BytesCache.keys().next().value;
      if (oldest !== undefined) canonicalBase64BytesCache.delete(oldest);
    }
    canonicalBase64BytesCache.set(output, bytes.slice());
  }
  return output;
}

/** Decode standard base64 (with or without padding) into raw bytes. Invalid input returns null. */
export function decodeStudioBrushTipAlphaMapBase64(value: unknown): Uint8Array | null {
  if (
    typeof value !== "string"
    || value.length === 0
    || value.length > STUDIO_BRUSH_TIP_ALPHA_MAP_BASE64_SOURCE_MAX_CHARS
  ) return null;
  let cleaned = value;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 32 || code >= 128) { cleaned = value.replace(/\s+/g, ""); break; }
  }
  const len = cleaned.length;
  if (len === 0 || len > STUDIO_BRUSH_TIP_ALPHA_MAP_BASE64_MAX_CHARS || (len & 3) !== 0) return null;
  const pad = cleaned.charCodeAt(len - 1) === 61 ? (cleaned.charCodeAt(len - 2) === 61 ? 2 : 1) : 0;
  const decodedLength = (len >> 2) * 3 - pad;
  if (decodedLength > STUDIO_BRUSH_TIP_ALPHA_MAP_MAX_BYTES) return null;
  const output = new Uint8Array(decodedLength);
  let write = 0;
  const fullEnd = pad > 0 ? len - 4 : len;
  for (let index = 0; index < fullEnd; index += 4) {
    const k0 = cleaned.charCodeAt(index), k1 = cleaned.charCodeAt(index + 1);
    const k2 = cleaned.charCodeAt(index + 2), k3 = cleaned.charCodeAt(index + 3);
    if ((k0 | k1 | k2 | k3) >= 128) return null;
    const c0 = BASE64_DECODE_LUT[k0]!, c1 = BASE64_DECODE_LUT[k1]!;
    const c2 = BASE64_DECODE_LUT[k2]!, c3 = BASE64_DECODE_LUT[k3]!;
    if ((c0 | c1 | c2 | c3) < 0) return null;
    const triple = (c0 << 18) | (c1 << 12) | (c2 << 6) | c3;
    output[write++] = (triple >> 16) & 255;
    output[write++] = (triple >> 8) & 255;
    output[write++] = triple & 255;
  }
  if (pad > 0) {
    const k0 = cleaned.charCodeAt(fullEnd), k1 = cleaned.charCodeAt(fullEnd + 1);
    if ((k0 | k1) >= 128) return null;
    const c0 = BASE64_DECODE_LUT[k0]!, c1 = BASE64_DECODE_LUT[k1]!;
    if ((c0 | c1) < 0) return null;
    const c2 = pad === 2 ? -1 : (cleaned.charCodeAt(fullEnd + 2) < 128 ? BASE64_DECODE_LUT[cleaned.charCodeAt(fullEnd + 2)]! : -1);
    if (pad === 1 && c2 < 0) return null;
    const triple = (c0 << 18) | (c1 << 12) | ((c2 < 0 ? 0 : c2) << 6);
    output[write++] = (triple >> 16) & 255;
    if (pad === 1) output[write++] = (triple >> 8) & 255;
  }
  return write === output.length ? output : null;
}
