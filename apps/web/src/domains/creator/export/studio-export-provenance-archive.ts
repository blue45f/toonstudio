/**
 * 압축·영상·인쇄 컨테이너에 출처 표시 XMP를 심는 부분.
 * studio-export-provenance-embed가 형식별로 골라 쓴다.
 */

import { calculateStudioCrc32 } from "../wasm64/core-runtime/studio-crc32";
import type { ExportC2paSidecarReceipt } from "./studio-export-c2pa-embedder";
import { ProvenanceEmbedUnsupportedError } from "./studio-export-provenance-error";

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: false });

function concat(parts: readonly Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let cursor = 0;
  for (const part of parts) { out.set(part, cursor); cursor += part.length; }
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
function u16be(b: Uint8Array, o: number): number { return ((b[o] ?? 0) << 8) | (b[o + 1] ?? 0); }
function u16le(b: Uint8Array, o: number): number { return (b[o] ?? 0) | ((b[o + 1] ?? 0) << 8); }
function u32be(b: Uint8Array, o: number): number {
  return (((b[o] ?? 0) << 24) | ((b[o + 1] ?? 0) << 16) | ((b[o + 2] ?? 0) << 8) | (b[o + 3] ?? 0)) >>> 0;
}
function u32le(b: Uint8Array, o: number): number {
  return ((b[o] ?? 0) | ((b[o + 1] ?? 0) << 8) | ((b[o + 2] ?? 0) << 16) | ((b[o + 3] ?? 0) << 24)) >>> 0;
}
function writeU16be(t: Uint8Array, o: number, v: number): void { t[o] = (v >>> 8) & 0xff; t[o + 1] = v & 0xff; }
function writeU32be(t: Uint8Array, o: number, v: number): void {
  t[o] = (v >>> 24) & 0xff; t[o + 1] = (v >>> 16) & 0xff; t[o + 2] = (v >>> 8) & 0xff; t[o + 3] = v & 0xff;
}
function writeU16le(t: Uint8Array, o: number, v: number): void { t[o] = v & 0xff; t[o + 1] = (v >>> 8) & 0xff; }
function writeU32le(t: Uint8Array, o: number, v: number): void {
  t[o] = v & 0xff; t[o + 1] = (v >>> 8) & 0xff; t[o + 2] = (v >>> 16) & 0xff; t[o + 3] = (v >>> 24) & 0xff;
}
function unsupported(format: string, reasonKo: string): never {
  throw new ProvenanceEmbedUnsupportedError(format, reasonKo);
}

/* ZIP 계열(EPUB·ORA 포함): 기존 항목은 원본 압축 바이트 그대로 옮기고
   XMP 항목을 더한다. EPUB은 무압축 OPF에 설명도 넣는다. */
interface ZipEntry {
  readonly name: string;
  readonly method: number;
  readonly localRaw: Uint8Array;
  readonly centralRaw: Uint8Array;
  readonly dataStart: number;
  readonly compressedSize: number;
}

function parseZipEntries(bytes: Uint8Array, format: string): ZipEntry[] {
  const eocdAt = lastIndexOfAscii(bytes, "PK\x05\x06");
  if (eocdAt < 0 || eocdAt + 22 > bytes.length) {
    unsupported(format, "압축 파일 구조를 읽지 못했어요.");
  }
  const count = u16le(bytes, eocdAt + 10);
  const centralStart = u32le(bytes, eocdAt + 16);
  const entries: ZipEntry[] = [];
  let offset = centralStart;
  for (let i = 0; i < count; i += 1) {
    if (u32le(bytes, offset) !== 0x02014b50) {
      unsupported(format, "압축 파일 목록이 손상됐어요.");
    }
    const nameLength = u16le(bytes, offset + 28);
    const extraLength = u16le(bytes, offset + 30);
    const commentLength = u16le(bytes, offset + 32);
    const centralLength = 46 + nameLength + extraLength + commentLength;
    const name = decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLength));
    const method = u16le(bytes, offset + 10);
    const compressedSize = u32le(bytes, offset + 20);
    const localAt = u32le(bytes, offset + 42);
    if (u32le(bytes, localAt) !== 0x04034b50) {
      unsupported(format, "압축 파일 항목이 손상됐어요.");
    }
    const localNameLength = u16le(bytes, localAt + 26);
    const localExtraLength = u16le(bytes, localAt + 28);
    const dataStart = localAt + 30 + localNameLength + localExtraLength;
    entries.push({
      name,
      method,
      localRaw: bytes.subarray(localAt, dataStart + compressedSize),
      centralRaw: bytes.subarray(offset, offset + centralLength),
      dataStart,
      compressedSize,
    });
    offset += centralLength;
  }
  return entries;
}

function storedZipEntry(name: string, data: Uint8Array): {
  local: Uint8Array;
  central: Uint8Array;
} {
  const nameBytes = encoder.encode(name);
  const crc = calculateStudioCrc32(data);
  const local = new Uint8Array(30 + nameBytes.length + data.length);
  writeU32le(local, 0, 0x04034b50);
  writeU16le(local, 4, 20);
  writeU16le(local, 6, 0x0800); // UTF-8 이름
  writeU16le(local, 8, 0);
  writeU16le(local, 12, 0x5521); // 고정 날짜(결정성)
  writeU32le(local, 14, crc);
  writeU32le(local, 18, data.length);
  writeU32le(local, 22, data.length);
  writeU16le(local, 26, nameBytes.length);
  local.set(nameBytes, 30);
  local.set(data, 30 + nameBytes.length);

  const central = new Uint8Array(46 + nameBytes.length);
  writeU32le(central, 0, 0x02014b50);
  writeU16le(central, 4, 20);
  writeU16le(central, 6, 20);
  writeU16le(central, 8, 0x0800);
  writeU16le(central, 14, 0x5521);
  writeU32le(central, 16, crc);
  writeU32le(central, 20, data.length);
  writeU32le(central, 24, data.length);
  writeU16le(central, 28, nameBytes.length);
  central.set(nameBytes, 46);
  return { local, central };
}

function rebuildZip(
  entries: readonly { local: Uint8Array; central: Uint8Array }[],
): Uint8Array {
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const entry of entries) {
    const central = new Uint8Array(entry.central);
    writeU32le(central, 42, offset);
    locals.push(entry.local);
    centrals.push(central);
    offset += entry.local.length;
  }
  const centralBytes = concat(centrals);
  const eocd = new Uint8Array(22);
  writeU32le(eocd, 0, 0x06054b50);
  writeU16le(eocd, 8, entries.length);
  writeU16le(eocd, 10, entries.length);
  writeU32le(eocd, 12, centralBytes.length);
  writeU32le(eocd, 16, offset);
  return concat([...locals, centralBytes, eocd]);
}

function escapeXmlText(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function embedZipFamily(
  bytes: Uint8Array,
  format: string,
  xmp: Uint8Array,
  receipt: ExportC2paSidecarReceipt,
): Uint8Array {
  const entries = parseZipEntries(bytes, format);
  const provenancePath = format === "epub"
    ? "META-INF/provenance.xmp"
    : "toonstudio-provenance.xmp";
  const rebuilt: { local: Uint8Array; central: Uint8Array }[] = [];

  for (const entry of entries) {
    if (entry.name === provenancePath) continue;
    if (format === "epub" && entry.name.endsWith(".opf")) {
      if (entry.method !== 0) {
        unsupported(
          format,
          "압축된 EPUB 설명 파일은 아직 출처 표시를 심지 못해요.",
        );
      }
      const opf = decoder.decode(
        bytes.subarray(entry.dataStart, entry.dataStart + entry.compressedSize),
      );
      if (!opf.includes("toonstudio-provenance")) {
        const meta = `<dc:description>${escapeXmlText(receipt.provenanceSummaryBadgeKo)}</dc:description>`
          + `<meta name="toonstudio-provenance" content="${escapeXmlText(receipt.manifestSha256)}"/>`
          + `<meta name="toonstudio-ai-included" content="${receipt.aiIncluded ? "true" : "false"}"/>`;
        const withMeta = opf.includes("</metadata>")
          ? opf.replace("</metadata>", `    ${meta}\n  </metadata>`)
          : opf;
        rebuilt.push(storedZipEntry(entry.name, encoder.encode(withMeta)));
        continue;
      }
    }
    rebuilt.push({ local: entry.localRaw, central: entry.centralRaw });
  }
  rebuilt.push(storedZipEntry(provenancePath, xmp));
  return rebuildZip(rebuilt);
}

/* MP4: XMP UUID 박스를 파일 끝에 더한다(박스 구조 그대로 유효하다). */
const MP4_XMP_UUID = Uint8Array.from([
  0xbe, 0x7a, 0xcf, 0xcb, 0x97, 0xa9, 0x42, 0xe8,
  0x9c, 0x71, 0x99, 0x94, 0x91, 0xe3, 0xaf, 0xac,
]);

export function embedMp4(bytes: Uint8Array, xmp: Uint8Array): Uint8Array {
  if (bytes.length < 8 || !startsWithAscii(bytes, 4, "ftyp")) {
    unsupported("mp4", "MP4 파일 헤더가 아니에요.");
  }
  const box = new Uint8Array(8 + MP4_XMP_UUID.length + xmp.length);
  writeU32be(box, 0, box.length);
  box.set(asciiBytes("uuid"), 4);
  box.set(MP4_XMP_UUID, 8);
  box.set(xmp, 8 + MP4_XMP_UUID.length);
  return concat([bytes, box]);
}

/* TIFF: 첫 IFD를 복사해 태그 700(XMP)을 더한 새 IFD를 끝에 두고 헤더가 가리키게 한다. */
export function embedTiff(bytes: Uint8Array, xmp: Uint8Array): Uint8Array {
  const littleEndian = startsWithAscii(bytes, 0, "II");
  const bigEndian = startsWithAscii(bytes, 0, "MM");
  if (!littleEndian && !bigEndian) unsupported("tiff", "TIFF 파일 헤더가 아니에요.");
  const u16 = littleEndian ? u16le : u16be;
  const u32 = littleEndian ? u32le : u32be;
  const writeU16 = littleEndian ? writeU16le : writeU16be;
  const writeU32 = littleEndian ? writeU32le : writeU32be;
  if (u16(bytes, 2) !== 42) {
    unsupported("tiff", "큰 TIFF(BigTIFF)는 아직 출처 표시를 심지 못해요.");
  }
  const ifdAt = u32(bytes, 4);
  if (ifdAt + 2 > bytes.length) unsupported("tiff", "TIFF 구조가 손상됐어요.");
  const entryCount = u16(bytes, ifdAt);
  const entriesEnd = ifdAt + 2 + entryCount * 12;
  if (entriesEnd + 4 > bytes.length) unsupported("tiff", "TIFF 구조가 손상됐어요.");
  const nextIfd = u32(bytes, entriesEnd);

  const kept: Uint8Array[] = [];
  for (let i = 0; i < entryCount; i += 1) {
    const at = ifdAt + 2 + i * 12;
    if (u16(bytes, at) !== 700) kept.push(bytes.subarray(at, at + 12));
  }
  const xmpAt = bytes.length + (bytes.length % 2);
  const xmpEntry = new Uint8Array(12);
  writeU16(xmpEntry, 0, 700);
  writeU16(xmpEntry, 2, 7); // UNDEFINED
  writeU32(xmpEntry, 4, xmp.length);
  writeU32(xmpEntry, 8, xmpAt);
  const allEntries = [...kept, xmpEntry].sort(
    (a, b) => u16(a, 0) - u16(b, 0),
  );

  const ifd = new Uint8Array(2 + allEntries.length * 12 + 4);
  writeU16(ifd, 0, allEntries.length);
  allEntries.forEach((entry, index) => ifd.set(entry, 2 + index * 12));
  writeU32(ifd, ifd.length - 4, nextIfd);

  const head = new Uint8Array(bytes.subarray(0, 8));
  const ifdOffset = xmpAt + xmp.length + (xmp.length % 2);
  writeU32(head, 4, ifdOffset);
  const pad = (length: number): Uint8Array => new Uint8Array(length % 2);
  return concat([
    head,
    bytes.subarray(8),
    pad(bytes.length),
    xmp,
    pad(xmp.length),
    ifd,
  ]);
}

/* JSON: 최상위 객체에 출처 필드를 더한다. */
export function embedJson(
  bytes: Uint8Array,
  receipt: ExportC2paSidecarReceipt,
): Uint8Array {
  let parsed: unknown;
  try {
    parsed = JSON.parse(decoder.decode(bytes)) as unknown;
  } catch {
    unsupported("json", "JSON 파일을 읽지 못했어요.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    unsupported("json", "최상위가 객체가 아닌 JSON에는 출처 표시를 심지 못해요.");
  }
  const withProvenance = {
    ...(parsed as Record<string, unknown>),
    toonstudioProvenance: {
      badgeKo: receipt.provenanceSummaryBadgeKo,
      aiIncluded: receipt.aiIncluded,
      tdmOptOut: receipt.tdmOptOut,
      manifestSha256: receipt.manifestSha256,
      perceptualDigest: receipt.perceptualDigest,
      xmp: receipt.xmpTdmOptOutXml,
    },
  };
  return encoder.encode(`${JSON.stringify(withProvenance, null, 2)}\n`);
}

