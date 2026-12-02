/**
 * AI 기본법(2026-01-22 시행) 제31조 생성형 AI 결과물 기계판독 메타데이터(PNG tEXt 청크) 주입·검증기.
 *
 * PNG 표준 사양(ISO/IEC 15948)에 따라 `IEND` 청크 직전에 IEEE 802.3 CRC-32가 포함된
 * `tEXt` 청크(`AI-Generated`, `Generator`, `Compliance`)를 삽입한다.
 */

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const TEXT_CHUNK_TYPE = Buffer.from("tEXt", "latin1");

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let crc = i;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc & 1) !== 0 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
    }
    table[i] = crc >>> 0;
  }
  return table;
})();

export const AI_BASIC_ACT_COMPLIANCE_TAG = "KR-AI-Basic-Act-Art31" as const;

export function computePngCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = (crc >>> 8) ^ (CRC32_TABLE[(crc ^ bytes[i]!) & 0xff] ?? 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function buildPngTextChunk(keyword: string, value: string): Buffer {
  const safeKey = keyword.replace(/\0/gu, "").slice(0, 79);
  const safeValue = value.replace(/\0/gu, "");
  const data = Buffer.concat([
    Buffer.from(safeKey, "latin1"),
    Buffer.from([0x00]),
    Buffer.from(safeValue, "latin1"),
  ]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeAndData = Buffer.concat([TEXT_CHUNK_TYPE, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(computePngCrc32(typeAndData), 0);
  return Buffer.concat([length, typeAndData, crc]);
}

function findPngIendOffset(png: Buffer): number {
  if (png.length < PNG_SIGNATURE.length + 12) return -1;
  if (!png.subarray(0, 8).equals(PNG_SIGNATURE)) return -1;
  let offset = 8;
  while (offset + 12 <= png.length) {
    const length = png.readUInt32BE(offset);
    const type = png.subarray(offset + 4, offset + 8).toString("latin1");
    const chunkTotal = 12 + length;
    if (length > 0x7fffffff || offset + chunkTotal > png.length) return -1;
    if (type === "IEND") return offset;
    offset += chunkTotal;
  }
  return -1;
}

export interface AiPngMetadataInjectionResult {
  readonly base64: string;
  readonly embedded: boolean;
  readonly metadata: Readonly<{
    aiGenerated: "true";
    generator: string;
    compliance: typeof AI_BASIC_ACT_COMPLIANCE_TAG;
  }>;
}

/**
 * PNG 바이너리인 경우 `IEND` 직전에 AI 기본법 제31조 `tEXt` 메타데이터 청크 3종을 주입한다.
 * JPEG·WebP 등 비-PNG 포맷이나 구조가 불완전한 바이트는 원본을 보존한다.
 */
export function injectAiBasicActPngMetadata(
  base64: string,
  generator = "ToonStudio/Cloudflare-FLUX",
): AiPngMetadataInjectionResult {
  const metadata = {
    aiGenerated: "true" as const,
    generator,
    compliance: AI_BASIC_ACT_COMPLIANCE_TAG,
  };
  const bytes = Buffer.from(base64, "base64");
  const iendOffset = findPngIendOffset(bytes);
  if (iendOffset < 0) {
    return { base64, embedded: false, metadata };
  }

  const injected = Buffer.concat([
    bytes.subarray(0, iendOffset),
    buildPngTextChunk("AI-Generated", metadata.aiGenerated),
    buildPngTextChunk("Generator", metadata.generator),
    buildPngTextChunk("Compliance", metadata.compliance),
    bytes.subarray(iendOffset),
  ]);
  return { base64: injected.toString("base64"), embedded: true, metadata };
}

/** PNG 버퍼에서 CRC-32가 유효한 모든 `tEXt` 청크 키/값을 추출한다. */
export function extractVerifiedPngTextMetadata(png: Buffer): Record<string, string> {
  const out: Record<string, string> = {};
  if (png.length < 20 || !png.subarray(0, 8).equals(PNG_SIGNATURE)) return out;
  let offset = 8;
  while (offset + 12 <= png.length) {
    const length = png.readUInt32BE(offset);
    const type = png.subarray(offset + 4, offset + 8).toString("latin1");
    const chunkTotal = 12 + length;
    if (length > 0x7fffffff || offset + chunkTotal > png.length) break;
    if (type === "tEXt") {
      const typeAndData = png.subarray(offset + 4, offset + 8 + length);
      const expectedCrc = png.readUInt32BE(offset + 8 + length);
      if (computePngCrc32(typeAndData) === expectedCrc) {
        const data = png.subarray(offset + 8, offset + 8 + length);
        const sep = data.indexOf(0x00);
        if (sep > 0) {
          out[data.subarray(0, sep).toString("latin1")] = data.subarray(sep + 1).toString("latin1");
        }
      }
    }
    if (type === "IEND") break;
    offset += chunkTotal;
  }
  return out;
}
