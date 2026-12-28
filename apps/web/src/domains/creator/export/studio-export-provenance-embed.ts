/**
 * PNG 외 출고 형식에 AI 출처 표시를 파일 안에 넣는다.
 *
 * 형식마다 표준 메타데이터 자리를 쓴다. 서명된 출처 매니페스트(JUMBF)를
 * 새로 만드는 것이 아니라, 기존 출처 기록의 XMP 패킷(AI 포함 여부·
 * AI 학습 거부·매니페스트 해시)을 각 컨테이너 규격대로 심고 다시 읽어
 * 확인한다. PNG는 기존 iTXt 경로(studio-export-c2pa-embedder)가 맡는다.
 *
 * - JPG: APP1 XMP 세그먼트
 * - WebP: RIFF `XMP ` 청크 (+ VP8X 플래그)
 * - GIF: 주석 확장(Comment Extension)
 * - SVG: `<metadata>` 안 RDF
 * - PDF: 증분 업데이트로 Catalog `/Metadata` XMP 스트림 + Info
 * - PSD: 이미지 리소스 1060(XMP)
 * - EPUB·ZIP·ORA: 아카이브 안 XMP 파일 (EPUB은 OPF 설명도 함께)
 * - MP4: XMP UUID 박스
 * - TIFF: IFD 태그 700(XMP)
 * - JSON: 최상위 출처 필드
 */

import {
  buildExportC2paReceipt,
  injectPngC2paMetadataChunk,
  type ExportC2paProvenanceInput,
  type ExportC2paSidecarReceipt,
} from "./studio-export-c2pa-embedder";
import {
  embedJson,
  embedMp4,
  embedTiff,
  embedZipFamily,
} from "./studio-export-provenance-archive";
import { ProvenanceEmbedUnsupportedError } from "./studio-export-provenance-error";
import { PROVENANCE_EMBED_CAPABILITIES } from "./studio-export-provenance-capabilities";
import { mergePsdProvenanceXmp, PSD_EXPORT_MAX_FILE_BYTES } from "./studio-psd-xmp";

export {
  PROVENANCE_EMBED_CAPABILITIES,
  type ProvenanceEmbedCapability,
} from "./studio-export-provenance-capabilities";

export { ProvenanceEmbedUnsupportedError } from "./studio-export-provenance-error";

export interface ProvenanceEmbedResult {
  readonly bytes: Uint8Array;
  readonly format: string;
  readonly methodKo: string;
  readonly receipt: ExportC2paSidecarReceipt;
  /** 심은 뒤 다시 읽어 확인했는지. */
  readonly verified: boolean;
}

export interface EmbeddedProvenance {
  readonly aiIncluded: boolean;
  readonly aiSourceKind: string;
  readonly tdmOptOut: boolean;
  readonly manifestSha256: string;
  readonly badgeKo: string | null;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: false });
const XMP_MARKER = "<c2pa:manifestSha256>";

function concat(parts: readonly Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let cursor = 0;
  for (const part of parts) {
    out.set(part, cursor);
    cursor += part.length;
  }
  return out;
}

function asciiBytes(text: string): Uint8Array {
  return Uint8Array.from(text, (char) => char.charCodeAt(0) & 0x7f);
}

function startsWithAscii(bytes: Uint8Array, offset: number, text: string): boolean {
  if (offset + text.length > bytes.length) return false;
  for (let i = 0; i < text.length; i += 1) {
    if (bytes[offset + i] !== text.charCodeAt(i)) return false;
  }
  return true;
}

function indexOfAscii(bytes: Uint8Array, text: string, from = 0): number {
  const needle = asciiBytes(text);
  outer: for (let i = from; i + needle.length <= bytes.length; i += 1) {
    for (let j = 0; j < needle.length; j += 1) {
      if (bytes[i + j] !== needle[j]) continue outer;
    }
    return i;
  }
  return -1;
}

function lastIndexOfAscii(bytes: Uint8Array, text: string): number {
  const needle = asciiBytes(text);
  outer: for (let i = bytes.length - needle.length; i >= 0; i -= 1) {
    for (let j = 0; j < needle.length; j += 1) {
      if (bytes[i + j] !== needle[j]) continue outer;
    }
    return i;
  }
  return -1;
}

function u16be(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset] ?? 0) << 8) | (bytes[offset + 1] ?? 0);
}

function u32be(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] ?? 0) << 24)
    | ((bytes[offset + 1] ?? 0) << 16)
    | ((bytes[offset + 2] ?? 0) << 8)
    | (bytes[offset + 3] ?? 0)
  ) >>> 0;
}

function u16le(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] ?? 0) | ((bytes[offset + 1] ?? 0) << 8);
}

function u32le(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset] ?? 0)
    | ((bytes[offset + 1] ?? 0) << 8)
    | ((bytes[offset + 2] ?? 0) << 16)
    | ((bytes[offset + 3] ?? 0) << 24)
  ) >>> 0;
}

function writeU16be(target: Uint8Array, offset: number, value: number): void {
  target[offset] = (value >>> 8) & 0xff;
  target[offset + 1] = value & 0xff;
}

function writeU32be(target: Uint8Array, offset: number, value: number): void {
  target[offset] = (value >>> 24) & 0xff;
  target[offset + 1] = (value >>> 16) & 0xff;
  target[offset + 2] = (value >>> 8) & 0xff;
  target[offset + 3] = value & 0xff;
}

function writeU32le(target: Uint8Array, offset: number, value: number): void {
  target[offset] = value & 0xff;
  target[offset + 1] = (value >>> 8) & 0xff;
  target[offset + 2] = (value >>> 16) & 0xff;
  target[offset + 3] = (value >>> 24) & 0xff;
}

function unsupported(format: string, reasonKo: string): never {
  throw new ProvenanceEmbedUnsupportedError(format, reasonKo);
}


/** GIF 주석 확장은 255바이트 블록으로 쪼개지므로 이어 붙여 읽는다. */
function gifCommentBytes(bytes: Uint8Array): Uint8Array | null {
  if (!startsWithAscii(bytes, 0, "GIF8") || bytes.length < 13) return null;
  const packed = bytes[10] ?? 0;
  let offset = 13 + ((packed & 0x80) !== 0 ? 3 * 2 ** ((packed & 0x07) + 1) : 0);
  const comments: Uint8Array[] = [];
  const readSubBlocks = (collect: boolean): boolean => {
    while (offset < bytes.length) {
      const size = bytes[offset] ?? 0;
      offset += 1;
      if (size === 0) return true;
      if (offset + size > bytes.length) return false;
      if (collect) comments.push(bytes.subarray(offset, offset + size));
      offset += size;
    }
    return false;
  };
  while (offset < bytes.length) {
    const introducer = bytes[offset] ?? 0;
    offset += 1;
    if (introducer === 0x3b) break;
    if (introducer === 0x21) {
      const label = bytes[offset] ?? 0;
      offset += 1;
      if (!readSubBlocks(label === 0xfe)) return null;
    } else if (introducer === 0x2c) {
      if (offset + 9 > bytes.length) return null;
      const imagePacked = bytes[offset + 8] ?? 0;
      offset += 9 + ((imagePacked & 0x80) !== 0
        ? 3 * 2 ** ((imagePacked & 0x07) + 1)
        : 0);
      offset += 1; // LZW 최소 코드 크기
      if (!readSubBlocks(false)) return null;
    } else {
      return null;
    }
  }
  return comments.length > 0 ? concat(comments) : null;
}

/**
 * 파일 안에 심긴 출처 표시를 다시 읽는다.
 * 심는 쪽이 모두 평문 XMP를 쓰므로 형식과 무관하게 같은 방식으로 읽는다.
 */
export function readEmbeddedProvenance(
  sourceBytes: Uint8Array,
): EmbeddedProvenance | null {
  const bytes = gifCommentBytes(sourceBytes) ?? sourceBytes;
  const markerAt = indexOfAscii(bytes, XMP_MARKER);
  if (markerAt < 0) return null;
  const windowStart = Math.max(0, markerAt - 4096);
  const text = decoder.decode(bytes.subarray(windowStart, markerAt + 4096));
  const field = (tag: string): string | null => {
    const match = text.match(new RegExp(`<${tag}>([^<]*)</${tag}>`));
    return match?.[1] ?? null;
  };
  const manifestSha256 = field("c2pa:manifestSha256");
  if (!manifestSha256) return null;
  return {
    aiIncluded: field("c2pa:aiIncluded") === "true",
    aiSourceKind: field("c2pa:aiSourceKind") ?? "human",
    tdmOptOut: field("tdm:reservation") === "1",
    manifestSha256,
    badgeKo: field("dc:description"),
  };
}

/* JPG: APP1 XMP 세그먼트. 기존 XMP 세그먼트는 갈아 끼운다. */
function embedJpeg(bytes: Uint8Array, xmp: Uint8Array): Uint8Array {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    unsupported("jpg", "JPG 파일 헤더가 아니에요.");
  }
  const header = asciiBytes("http://ns.adobe.com/xap/1.0/\0");
  const segmentLength = 2 + header.length + xmp.length;
  if (segmentLength > 0xffff) {
    unsupported("jpg", "출처 표시가 JPG 세그먼트 한도를 넘어요.");
  }
  const segment = new Uint8Array(2 + segmentLength);
  segment[0] = 0xff;
  segment[1] = 0xe1;
  writeU16be(segment, 2, segmentLength);
  segment.set(header, 4);
  segment.set(xmp, 4 + header.length);

  // SOI 뒤 세그먼트를 훑어 기존 XMP APP1을 빼고, JFIF APP0 뒤에 넣는다.
  const kept: Uint8Array[] = [bytes.subarray(0, 2)];
  let insertAt = 1;
  let offset = 2;
  while (offset + 4 <= bytes.length && bytes[offset] === 0xff) {
    const marker = bytes[offset + 1] ?? 0;
    if (marker === 0xda || marker === 0xd9) break; // SOS·EOI부터는 본문
    const length = u16be(bytes, offset + 2);
    if (length < 2 || offset + 2 + length > bytes.length) break;
    const isXmp = marker === 0xe1
      && startsWithAscii(bytes, offset + 4, "http://ns.adobe.com/xap/1.0/");
    if (!isXmp) {
      kept.push(bytes.subarray(offset, offset + 2 + length));
      if (marker === 0xe0 && kept.length === 2) insertAt = 2;
    }
    offset += 2 + length;
  }
  kept.splice(insertAt, 0, segment);
  kept.push(bytes.subarray(offset));
  return concat(kept);
}

/* WebP: RIFF 청크. 단순 VP8/VP8L은 VP8X를 만들어 XMP 플래그를 켠다. */
function webpCanvasSize(chunkType: string, data: Uint8Array): {
  width: number;
  height: number;
  alpha: boolean;
} | null {
  if (chunkType === "VP8L" && data.length >= 5 && data[0] === 0x2f) {
    const bits = u32le(data, 1);
    return {
      width: (bits & 0x3fff) + 1,
      height: ((bits >>> 14) & 0x3fff) + 1,
      alpha: ((bits >>> 28) & 1) === 1,
    };
  }
  if (
    chunkType === "VP8 " && data.length >= 10
    && data[3] === 0x9d && data[4] === 0x01 && data[5] === 0x2a
  ) {
    return {
      width: u16le(data, 6) & 0x3fff,
      height: u16le(data, 8) & 0x3fff,
      alpha: false,
    };
  }
  return null;
}

function riffChunk(type: string, data: Uint8Array): Uint8Array {
  const padded = data.length + (data.length % 2);
  const chunk = new Uint8Array(8 + padded);
  chunk.set(asciiBytes(type), 0);
  writeU32le(chunk, 4, data.length);
  chunk.set(data, 8);
  return chunk;
}

function embedWebp(bytes: Uint8Array, xmp: Uint8Array): Uint8Array {
  if (!startsWithAscii(bytes, 0, "RIFF") || !startsWithAscii(bytes, 8, "WEBP")) {
    unsupported("webp", "WebP 파일 헤더가 아니에요.");
  }
  const chunks: { type: string; raw: Uint8Array; data: Uint8Array }[] = [];
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const type = decoder.decode(bytes.subarray(offset, offset + 4));
    const size = u32le(bytes, offset + 4);
    const end = offset + 8 + size + (size % 2);
    if (end > bytes.length) unsupported("webp", "WebP 청크 길이가 손상됐어요.");
    if (type !== "XMP ") {
      chunks.push({
        type,
        raw: bytes.subarray(offset, end),
        data: bytes.subarray(offset + 8, offset + 8 + size),
      });
    }
    offset = end;
  }
  const vp8x = chunks.find((chunk) => chunk.type === "VP8X");
  const parts: Uint8Array[] = [];
  if (vp8x) {
    const data = new Uint8Array(vp8x.data);
    data[0] = (data[0] ?? 0) | 0x04; // XMP 플래그
    for (const chunk of chunks) {
      parts.push(chunk.type === "VP8X" ? riffChunk("VP8X", data) : chunk.raw);
    }
  } else {
    const image = chunks.find((chunk) => chunk.type === "VP8 " || chunk.type === "VP8L");
    const size = image ? webpCanvasSize(image.type, image.data) : null;
    if (!size || size.width <= 0 || size.height <= 0) {
      unsupported("webp", "WebP 캔버스 크기를 읽지 못해 XMP를 심지 못했어요.");
    }
    const vp8xData = new Uint8Array(10);
    vp8xData[0] = 0x04 | (size.alpha ? 0x10 : 0);
    const widthMinusOne = size.width - 1;
    const heightMinusOne = size.height - 1;
    vp8xData[4] = widthMinusOne & 0xff;
    vp8xData[5] = (widthMinusOne >>> 8) & 0xff;
    vp8xData[6] = (widthMinusOne >>> 16) & 0xff;
    vp8xData[7] = heightMinusOne & 0xff;
    vp8xData[8] = (heightMinusOne >>> 8) & 0xff;
    vp8xData[9] = (heightMinusOne >>> 16) & 0xff;
    parts.push(riffChunk("VP8X", vp8xData), ...chunks.map((chunk) => chunk.raw));
  }
  parts.push(riffChunk("XMP ", xmp));
  const body = concat(parts);
  const header = new Uint8Array(12);
  header.set(asciiBytes("RIFF"), 0);
  writeU32le(header, 4, 4 + body.length);
  header.set(asciiBytes("WEBP"), 8);
  return concat([header, body]);
}

/* GIF: 주석 확장 블록(255바이트 단위)을 종료 바이트 앞에 넣는다. */
function embedGif(bytes: Uint8Array, xmp: Uint8Array): Uint8Array {
  if (!startsWithAscii(bytes, 0, "GIF8") || bytes[bytes.length - 1] !== 0x3b) {
    unsupported("gif", "GIF 파일 구조를 확인하지 못했어요.");
  }
  const blocks: Uint8Array[] = [bytes.subarray(0, bytes.length - 1)];
  const intro = new Uint8Array([0x21, 0xfe]);
  blocks.push(intro);
  for (let offset = 0; offset < xmp.length; offset += 255) {
    const slice = xmp.subarray(offset, Math.min(xmp.length, offset + 255));
    blocks.push(Uint8Array.from([slice.length]), slice);
  }
  blocks.push(new Uint8Array([0x00, 0x3b]));
  return concat(blocks);
}

/* SVG: 여는 태그 바로 뒤 metadata. 기존 출처 metadata는 갈아 끼운다. */
function embedSvg(bytes: Uint8Array, xmpText: string): Uint8Array {
  const text = decoder.decode(bytes);
  const withoutOld = text.replace(
    /<metadata[^>]*data-toonstudio-provenance="true"[^>]*>[\s\S]*?<\/metadata>/,
    "",
  );
  const openTag = withoutOld.match(/<svg\b[^>]*>/);
  if (!openTag || openTag.index === undefined) {
    unsupported("svg", "SVG 여는 태그를 찾지 못했어요.");
  }
  const insertAt = openTag.index + openTag[0].length;
  const metadata = `<metadata data-toonstudio-provenance="true">${xmpText}</metadata>`;
  return encoder.encode(
    withoutOld.slice(0, insertAt) + metadata + withoutOld.slice(insertAt),
  );
}

/* PDF: 증분 업데이트. 원본을 건드리지 않고 새 Catalog·Info·Metadata를 덧붙인다. */
function pdfHexText(value: string): string {
  let hex = "FEFF";
  for (let i = 0; i < value.length; i += 1) {
    hex += value.charCodeAt(i).toString(16).toUpperCase().padStart(4, "0");
  }
  return `<${hex}>`;
}

function embedPdf(
  bytes: Uint8Array,
  xmp: Uint8Array,
  receipt: ExportC2paSidecarReceipt,
): Uint8Array {
  if (!startsWithAscii(bytes, 0, "%PDF-")) {
    unsupported("pdf", "PDF 파일 헤더가 아니에요.");
  }
  const trailerAt = lastIndexOfAscii(bytes, "trailer");
  const startxrefAt = lastIndexOfAscii(bytes, "startxref");
  if (trailerAt < 0 || startxrefAt < 0) {
    unsupported("pdf", "압축된 상호참조 표를 쓰는 PDF는 아직 출처 표시를 심지 못해요.");
  }
  const trailerText = decoder.decode(bytes.subarray(trailerAt, startxrefAt));
  if (trailerText.includes("/Encrypt")) {
    unsupported("pdf", "암호화된 PDF에는 출처 표시를 심지 못해요.");
  }
  const rootMatch = trailerText.match(/\/Root\s+(\d+)\s+0\s+R/);
  const sizeMatch = trailerText.match(/\/Size\s+(\d+)/);
  const infoMatch = trailerText.match(/\/Info\s+(\d+)\s+0\s+R/);
  const prevMatch = decoder
    .decode(bytes.subarray(startxrefAt, startxrefAt + 64))
    .match(/startxref\s+(\d+)/);
  if (!rootMatch || !sizeMatch || !prevMatch) {
    unsupported("pdf", "PDF 문서 구조를 읽지 못해 출처 표시를 심지 못했어요.");
  }
  const rootNum = Number(rootMatch[1]);
  const size = Number(sizeMatch[1]);
  const prevXref = Number(prevMatch[1]);
  const metadataNum = size;
  const infoNum = infoMatch ? Number(infoMatch[1]) : size + 1;
  const newSize = Math.max(size + 1, infoNum + 1);

  // Catalog에서 /Pages 참조를 그대로 이어받는다.
  const catalogAt = indexOfAscii(bytes, `${rootNum} 0 obj`);
  const catalogText = catalogAt >= 0
    ? decoder.decode(bytes.subarray(catalogAt, catalogAt + 2048))
    : "";
  const pagesMatch = catalogText.match(/\/Pages\s+(\d+)\s+0\s+R/);
  if (!pagesMatch) {
    unsupported("pdf", "PDF 페이지 구조를 읽지 못해 출처 표시를 심지 못했어요.");
  }
  // 기존 Info 제목은 보존한다.
  let titleEntry = "";
  if (infoMatch) {
    const infoAt = indexOfAscii(bytes, `${infoNum} 0 obj`);
    const infoText = infoAt >= 0
      ? decoder.decode(bytes.subarray(infoAt, infoAt + 2048))
      : "";
    const titleMatch = infoText.match(/\/Title\s+(<[^>]*>|\([^)]*\))/);
    if (titleMatch) titleEntry = `/Title ${titleMatch[1]} `;
  }

  const parts: Uint8Array[] = [bytes];
  if (bytes[bytes.length - 1] !== 0x0a) parts.push(asciiBytes("\n"));
  let offset = parts.reduce((sum, part) => sum + part.length, 0);
  const objectOffsets = new Map<number, number>();
  const pushObject = (num: number, body: Uint8Array): void => {
    objectOffsets.set(num, offset);
    const head = asciiBytes(`${num} 0 obj\n`);
    const tail = asciiBytes("\nendobj\n");
    parts.push(head, body, tail);
    offset += head.length + body.length + tail.length;
  };

  pushObject(metadataNum, concat([
    asciiBytes(`<< /Type /Metadata /Subtype /XML /Length ${xmp.length} >>\nstream\n`),
    xmp,
    asciiBytes("\nendstream"),
  ]));
  pushObject(infoNum, asciiBytes(
    `<< ${titleEntry}/Producer (ToonStudio Studio) `
    + `/Keywords ${pdfHexText(receipt.provenanceSummaryBadgeKo)} `
    + `/Creator ${pdfHexText(receipt.provenanceSummaryBadgeKo)} >>`,
  ));
  pushObject(rootNum, asciiBytes(
    `<< /Type /Catalog /Pages ${pagesMatch[1]} 0 R /Metadata ${metadataNum} 0 R >>`,
  ));

  const xrefOffset = offset;
  const sorted = [...objectOffsets.keys()].sort((a, b) => a - b);
  let xref = "xref\n";
  let runStart = sorted[0] ?? 0;
  let run: number[] = [];
  const flushRun = (): void => {
    if (run.length === 0) return;
    xref += `${runStart} ${run.length}\n`;
    for (const num of run) {
      xref += `${String(objectOffsets.get(num) ?? 0).padStart(10, "0")} 00000 n \n`;
    }
    run = [];
  };
  for (const num of sorted) {
    if (run.length > 0 && num !== runStart + run.length) flushRun();
    if (run.length === 0) runStart = num;
    run.push(num);
  }
  flushRun();
  xref += `trailer\n<< /Size ${newSize} /Root ${rootNum} 0 R /Info ${infoNum} 0 R `
    + `/Prev ${prevXref} >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  parts.push(asciiBytes(xref));
  return concat(parts);
}

/** PSD의 이미지 리소스 1060은 하나만 두고 기존 설명과 이번 출처를 함께 보존한다. */
function embedPsd(bytes: Uint8Array, xmp: Uint8Array): Uint8Array {
  if (!startsWithAscii(bytes, 0, "8BPS")) {
    unsupported("psd", "PSD 파일 헤더가 아니에요.");
  }
  if (u16be(bytes, 4) !== 1) {
    unsupported("psd", "큰 문서 형식(PSB)은 아직 출처 표시를 심지 못해요.");
  }
  const colorModeLength = u32be(bytes, 26);
  const resourcesLengthAt = 30 + colorModeLength;
  if (resourcesLengthAt + 4 > bytes.length) {
    unsupported("psd", "PSD 구조가 손상됐어요.");
  }
  const resourcesLength = u32be(bytes, resourcesLengthAt);
  const resourcesStart = resourcesLengthAt + 4;
  const resourcesEnd = resourcesStart + resourcesLength;
  if (resourcesEnd > bytes.length) unsupported("psd", "PSD 구조가 손상됐어요.");

  const kept: Uint8Array[] = [];
  let priorXmp: Uint8Array | undefined;
  let priorSize = 0;
  let offset = resourcesStart;
  while (offset + 4 <= resourcesEnd) {
    const signature = decoder.decode(bytes.subarray(offset, offset + 4));
    if (signature !== "8BIM" && signature !== "MeSa" && signature !== "PHUT") break;
    if (offset + 7 > resourcesEnd) unsupported("psd", "PSD 이미지 리소스가 잘렸어요.");
    const id = u16be(bytes, offset + 4);
    const nameLength = bytes[offset + 6] ?? 0;
    const nameFieldLength = Math.max(2, 1 + nameLength + ((1 + nameLength) % 2));
    const sizeAt = offset + 6 + nameFieldLength;
    if (sizeAt + 4 > resourcesEnd) unsupported("psd", "PSD 이미지 리소스가 잘렸어요.");
    const dataSize = u32be(bytes, sizeAt);
    const total = 6 + nameFieldLength + 4 + dataSize + (dataSize % 2);
    if (offset + total > resourcesEnd) unsupported("psd", "PSD 이미지 리소스가 잘렸어요.");
    if (id === 1060) {
      if (priorXmp) unsupported("psd", "PSD에 출처 정보가 여러 개 있어 덮어쓰지 않았어요.");
      priorXmp = bytes.subarray(sizeAt + 4, sizeAt + 4 + dataSize);
      priorSize = total;
    } else kept.push(bytes.subarray(offset, offset + total));
    offset += total;
  }
  // 해석하지 못한 꼬리는 그대로 둔다.
  const tail = bytes.subarray(offset, resourcesEnd);

  if (bytes.length > PSD_EXPORT_MAX_FILE_BYTES) unsupported("psd", "PSD 출력 용량을 초과했어요.");
  const metadata = priorXmp ? mergePsdProvenanceXmp(priorXmp, xmp) : xmp;
  const length = 12 + metadata.length + (metadata.length % 2);
  if (bytes.length - priorSize + length > PSD_EXPORT_MAX_FILE_BYTES) unsupported("psd", "출처 표시를 넣으면 PSD 출력 용량을 초과해요.");
  const resource = new Uint8Array(length);
  resource.set(asciiBytes("8BIM"), 0);
  writeU16be(resource, 4, 1060);
  // 이름 없음: 길이 0 + 패딩 1바이트
  writeU32be(resource, 8, metadata.length);
  resource.set(metadata, 12);

  const resources = concat([...kept, resource, tail]);
  const lengthField = new Uint8Array(4);
  writeU32be(lengthField, 0, resources.length);
  return concat([
    bytes.subarray(0, resourcesLengthAt),
    lengthField,
    resources,
    bytes.subarray(resourcesEnd),
  ]);
}

/**
 * 형식에 맞는 표준 자리로 출처 표시를 심고, 다시 읽어 확인한다.
 * 심을 수 없으면 이유를 담은 ProvenanceEmbedUnsupportedError를 던진다.
 */
export function embedProvenanceMetadata(
  bytes: Uint8Array,
  format: string,
  input: ExportC2paProvenanceInput = {},
): ProvenanceEmbedResult {
  const normalized = format.trim().toLowerCase().replace(/^\./, "");
  const capability = PROVENANCE_EMBED_CAPABILITIES[normalized];
  if (!capability) {
    unsupported(normalized, `${normalized.toUpperCase()} 형식은 출처 표시를 심는 경로가 없어요.`);
  }
  if (!capability.supported) {
    unsupported(normalized, capability.reasonKo ?? "출처 표시를 심지 못해요.");
  }

  if (normalized === "png") {
    const injected = injectPngC2paMetadataChunk(bytes, input);
    return {
      bytes: injected.bytes,
      format: normalized,
      methodKo: capability.methodKo,
      receipt: injected.receipt,
      verified: readEmbeddedProvenance(injected.bytes)?.manifestSha256
        === injected.receipt.manifestSha256,
    };
  }

  // 이미 심긴 파일은 그대로 둔다(중복 방지).
  const existing = readEmbeddedProvenance(bytes);
  const receipt = buildExportC2paReceipt(bytes, input);
  if (existing) {
    return {
      bytes,
      format: normalized,
      methodKo: capability.methodKo,
      receipt,
      verified: true,
    };
  }

  const xmp = encoder.encode(receipt.xmpTdmOptOutXml);
  let embedded: Uint8Array;
  switch (normalized) {
    case "jpg":
    case "jpeg":
      embedded = embedJpeg(bytes, xmp);
      break;
    case "webp":
      embedded = embedWebp(bytes, xmp);
      break;
    case "gif":
      embedded = embedGif(bytes, xmp);
      break;
    case "svg":
      embedded = embedSvg(bytes, receipt.xmpTdmOptOutXml);
      break;
    case "pdf":
      embedded = embedPdf(bytes, xmp, receipt);
      break;
    case "psd":
      embedded = embedPsd(bytes, xmp);
      break;
    case "epub":
    case "zip":
    case "ora":
      embedded = embedZipFamily(bytes, normalized, xmp, receipt);
      break;
    case "mp4":
      embedded = embedMp4(bytes, xmp);
      break;
    case "tif":
    case "tiff":
      embedded = embedTiff(bytes, xmp);
      break;
    case "json":
      embedded = embedJson(bytes, receipt);
      break;
    default:
      unsupported(normalized, "출처 표시를 심는 경로가 없어요.");
  }

  const readBack = readEmbeddedProvenance(embedded);
  const verified = readBack?.manifestSha256 === receipt.manifestSha256
    && readBack.aiIncluded === receipt.aiIncluded
    && readBack.tdmOptOut === receipt.tdmOptOut;
  if (!verified) {
    unsupported(normalized, "출처 표시를 심은 뒤 다시 읽어 확인하지 못했어요.");
  }
  return {
    bytes: embedded,
    format: normalized,
    methodKo: capability.methodKo,
    receipt,
    verified,
  };
}
