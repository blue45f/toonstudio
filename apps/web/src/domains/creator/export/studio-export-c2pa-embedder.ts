import {
  addRegion,
  buildDisclosureManifest,
  createContentCredential,
  formatDisclosureBadge,
  type AiContentSource,
} from "../ai-content-credentials/ai-content-credentials";
import {
  buildC2paProvenanceManifest,
  verifyC2paManifestIntegrity,
  type C2paProvenanceManifest,
  type C2paTrainingMiningUse,
} from "../publishing/open-standards/c2pa-provenance-and-standards";
import { isValidPngBytes } from "./studio-png-rights-chunk-codec";

const PNG_SIGNATURE_LENGTH = 8;
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder("utf-8", { fatal: false });

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let crc = i;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc & 1) !== 0 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
    }
    table[i] = crc >>> 0;
  }
  return table;
})();

export function computeCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ (bytes[i] ?? 0)) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] ?? 0) << 24) |
    ((bytes[offset + 1] ?? 0) << 16) |
    ((bytes[offset + 2] ?? 0) << 8) |
    (bytes[offset + 3] ?? 0)
  ) >>> 0;
}

function writeUint32BE(target: Uint8Array, offset: number, value: number): void {
  target[offset] = (value >>> 24) & 0xff;
  target[offset + 1] = (value >>> 16) & 0xff;
  target[offset + 2] = (value >>> 8) & 0xff;
  target[offset + 3] = value & 0xff;
}

function encodeAscii(text: string): Uint8Array {
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i += 1) {
    out[i] = text.charCodeAt(i) & 0x7f;
  }
  return out;
}

function decodeAscii(bytes: Uint8Array): string {
  let result = "";
  for (let i = 0; i < bytes.length; i += 1) {
    result += String.fromCharCode(bytes[i] ?? 0);
  }
  return result;
}

export interface PngChunkRecord {
  readonly type: string;
  readonly data: Uint8Array;
  readonly expectedCrc: number;
  readonly actualCrc: number;
  readonly crcValid: boolean;
}

export function parsePngChunks(pngBytes: Uint8Array): readonly PngChunkRecord[] {
  if (!isValidPngBytes(pngBytes)) {
    throw new Error("유효한 PNG 파일 헤더가 아니에요.");
  }
  if (pngBytes.length < PNG_SIGNATURE_LENGTH + 12) {
    throw new Error("손상되거나 잘린 PNG 파일이에요.");
  }
  const chunks: PngChunkRecord[] = [];
  let offset = PNG_SIGNATURE_LENGTH;
  let sawEnd = false;
  while (offset + 12 <= pngBytes.length) {
    const length = readUint32BE(pngBytes, offset);
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > pngBytes.length) {
      throw new Error("손상된 PNG 청크 길이가 감지됐어요.");
    }
    const type = decodeAscii(pngBytes.subarray(offset + 4, dataStart));
    if (!/^[A-Za-z]{4}$/u.test(type)) {
      throw new Error("손상된 PNG 청크 형식이 감지됐어요.");
    }
    const data = pngBytes.subarray(dataStart, dataEnd);
    const expectedCrc = readUint32BE(pngBytes, dataEnd);
    const actualCrc = computeCrc32(pngBytes.subarray(offset + 4, dataEnd));
    chunks.push({
      type,
      data,
      expectedCrc,
      actualCrc,
      crcValid: expectedCrc === actualCrc,
    });
    offset = dataEnd + 4;
    if (type === "IEND") {
      if (length !== 0) {
        throw new Error("손상된 PNG IEND 청크가 감지됐어요.");
      }
      sawEnd = true;
      break;
    }
  }
  if (chunks.length === 0 || !sawEnd) {
    throw new Error("손상되거나 잘린 PNG 파일이에요.");
  }
  if (chunks[0]?.type !== "IHDR" || chunks[0].data.length !== 13) {
    throw new Error("유효한 PNG IHDR 청크가 없어요.");
  }
  return chunks;
}

/** PNG 1.2 iTXt 청크 바이너리를 조립한다 (Uncompressed UTF-8 + CRC32). */
export function buildPngItxtChunk(keyword: string, text: string, languageTag = ""): Uint8Array {
  const kwBytes = encodeAscii(keyword.slice(0, 79));
  const langBytes = encodeAscii(languageTag);
  const textBytes = textEncoder.encode(text);
  // Keyword + \0 + compFlag(1) + compMethod(1) + langTag + \0 + translatedKw(\0) + text
  const dataLength = kwBytes.length + 1 + 2 + langBytes.length + 1 + 1 + textBytes.length;
  const chunk = new Uint8Array(12 + dataLength);
  writeUint32BE(chunk, 0, dataLength);
  chunk.set(encodeAscii("iTXt"), 4);

  let cursor = 8;
  chunk.set(kwBytes, cursor);
  cursor += kwBytes.length;
  chunk[cursor++] = 0; // null after keyword
  chunk[cursor++] = 0; // compression flag = 0 (uncompressed)
  chunk[cursor++] = 0; // compression method = 0
  chunk.set(langBytes, cursor);
  cursor += langBytes.length;
  chunk[cursor++] = 0; // null after language tag
  chunk[cursor++] = 0; // empty translated keyword + null
  chunk.set(textBytes, cursor);

  const crc = computeCrc32(chunk.subarray(4, 8 + dataLength));
  writeUint32BE(chunk, 8 + dataLength, crc);
  return chunk;
}

export function extractPngItxtChunks(
  pngBytes: Uint8Array,
): ReadonlyMap<string, { readonly text: string; readonly crcValid: boolean }> {
  const result = new Map<string, { readonly text: string; readonly crcValid: boolean }>();
  for (const chunk of parsePngChunks(pngBytes)) {
    if (chunk.type !== "iTXt") continue;
    const nul1 = chunk.data.indexOf(0);
    if (nul1 <= 0 || nul1 + 3 >= chunk.data.length) continue;
    const keyword = decodeAscii(chunk.data.subarray(0, nul1));
    let cursor = nul1 + 3; // skip compFlag + compMethod
    const nulLang = chunk.data.indexOf(0, cursor);
    if (nulLang === -1) continue;
    cursor = nulLang + 1;
    const nulTrans = chunk.data.indexOf(0, cursor);
    if (nulTrans === -1) continue;
    cursor = nulTrans + 1;
    const text = textDecoder.decode(chunk.data.subarray(cursor));
    result.set(keyword, { text, crcValid: chunk.crcValid });
  }
  return result;
}

/** 픽셀/바이너리 버퍼에서 결정적 64비트 지각적 핑거프린트(16자 hex)를 계산한다. */
export function computePerceptualProvenanceDigest(bytes: Uint8Array): string {
  const buckets = new Float64Array(64);
  const step = Math.max(1, Math.floor(bytes.length / 64));
  let sumAll = 0;
  for (let i = 0; i < 64; i += 1) {
    const start = Math.min(bytes.length - 1, i * step);
    const val = bytes[start] ?? 0;
    buckets[i] = val;
    sumAll += val;
  }
  const mean = sumAll / 64;
  let hex = "";
  for (let nibbleIdx = 0; nibbleIdx < 16; nibbleIdx += 1) {
    let nibble = 0;
    for (let bit = 0; bit < 4; bit += 1) {
      if ((buckets[nibbleIdx * 4 + bit] ?? 0) >= mean) {
        nibble |= 1 << (3 - bit);
      }
    }
    hex += nibble.toString(16);
  }
  return `phash64:${hex}`;
}

export interface ExportC2paProvenanceInput {
  readonly workId?: string;
  readonly episodeTitle?: string;
  readonly creatorName?: string;
  readonly creatorHandle?: string;
  readonly aiContributionSource?: AiContentSource;
  readonly aiAssistModel?: string;
  readonly layerCount?: number;
  readonly aiTrainingPolicy?: C2paTrainingMiningUse;
  readonly dataMiningPolicy?: C2paTrainingMiningUse;
  readonly tdmOptOut?: boolean;
}

export interface ExportC2paSidecarReceipt {
  readonly schema: "toonstudio.c2pa-export-receipt.v1";
  readonly exportedAtIso: string;
  readonly provenanceSummaryBadgeKo: string;
  readonly aiIncluded: boolean;
  readonly tdmOptOut: boolean;
  readonly perceptualDigest: string;
  readonly manifestSha256: string;
  readonly manifest: C2paProvenanceManifest;
  readonly disclosureManifestJson: string;
  readonly xmpTdmOptOutXml: string;
}

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function buildXmpTdmOptOutPacket(options: {
  readonly title: string;
  readonly creatorName: string;
  readonly tdmOptOut: boolean;
  readonly perceptualDigest: string;
  readonly manifestSha256: string;
  readonly aiIncluded?: boolean;
  readonly aiSourceKind?: string;
  readonly provenanceSummaryBadgeKo?: string;
}): string {
  const tdmReservation = options.tdmOptOut ? "1" : "0";
  const miningUse = options.tdmOptOut ? "notAllowed" : "allowed";
  return [
    '<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?>',
    '<x:xmpmeta xmlns:x="adobe:ns:meta/">',
    '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"',
    ' xmlns:dc="http://purl.org/dc/elements/1.1/"',
    ' xmlns:tdm="http://www.w3.org/ns/tdmrep/"',
    ' xmlns:plus="http://ns.useplus.org/ldf/xmp/1.0/"',
    ' xmlns:c2pa="https://c2pa.org/ns/1.0/">',
    '<rdf:Description rdf:about="">',
    `<dc:title>${escapeXml(options.title)}</dc:title>`,
    `<dc:creator>${escapeXml(options.creatorName)}</dc:creator>`,
    `<tdm:reservation>${tdmReservation}</tdm:reservation>`,
    `<plus:DataMining>${miningUse}</plus:DataMining>`,
    `<c2pa:aiTraining>${miningUse}</c2pa:aiTraining>`,
    `<c2pa:perceptualDigest>${escapeXml(options.perceptualDigest)}</c2pa:perceptualDigest>`,
    `<c2pa:manifestSha256>${escapeXml(options.manifestSha256)}</c2pa:manifestSha256>`,
    `<c2pa:aiIncluded>${options.aiIncluded ? "true" : "false"}</c2pa:aiIncluded>`,
    `<c2pa:aiSourceKind>${escapeXml(options.aiSourceKind ?? "human")}</c2pa:aiSourceKind>`,
    ...(options.provenanceSummaryBadgeKo
      ? [`<dc:description>${escapeXml(options.provenanceSummaryBadgeKo)}</dc:description>`]
      : []),
    "</rdf:Description>",
    "</rdf:RDF>",
    "</x:xmpmeta>",
    '<?xpacket end="r"?>',
  ].join("");
}

export function buildExportC2paReceipt(
  assetBytes: Uint8Array,
  input: ExportC2paProvenanceInput = {},
): ExportC2paSidecarReceipt {
  const workId = input.workId?.trim() || "toonstudio-work";
  const episodeTitle = input.episodeTitle?.trim() || "ToonStudio Cut Export";
  const creatorName = input.creatorName?.trim() || "ToonStudio Creator";
  const creatorHandle = input.creatorHandle?.trim() || "@toonstudio";
  const tdmOptOut = input.tdmOptOut ?? true;
  const aiPolicy: C2paTrainingMiningUse = tdmOptOut ? "notAllowed" : input.aiTrainingPolicy ?? "allowed";
  const miningPolicy: C2paTrainingMiningUse = tdmOptOut ? "notAllowed" : input.dataMiningPolicy ?? "allowed";
  const sourceKind: AiContentSource = input.aiContributionSource ?? "human";
  const perceptualDigest = computePerceptualProvenanceDigest(assetBytes);

  const exportedAtIso = new Date().toISOString();
  const baseCred = createContentCredential(workId, "ToonStudio Exporter", {
    generatedAt: exportedAtIso,
    c2paCompatible: true,
  });
  const withRegion = addRegion(baseCred, {
    regionId: "canvas-primary",
    source: sourceKind,
    toolName: "ToonStudio Studio Canvas",
    createdAt: exportedAtIso,
    ...(sourceKind !== "human" && input.aiAssistModel ? { modelName: input.aiAssistModel } : {}),
  });
  const disclosureManifestJson = buildDisclosureManifest(withRegion, { showAiDisclosure: true });
  const aiBadge = formatDisclosureBadge(withRegion, "ko", { showDisclosure: true });
  const provenanceSummaryBadgeKo =
    sourceKind === "human"
      ? `창작자 직접 작화 · AI 학습 거부(${tdmOptOut ? "TDM Opt-Out" : "미설정"})`
      : `${aiBadge || "AI 생성 포함"} · ${tdmOptOut ? "TDM/AI 학습 거부" : "TDM 허용"}`;

  const manifest = buildC2paProvenanceManifest({
    workId,
    episodeTitle,
    creatorName,
    creatorHandle,
    aiTrainingPolicy: aiPolicy,
    dataMiningPolicy: miningPolicy,
    layers: [
      {
        layerId: "export-composite",
        name: episodeTitle,
        kind: "raster",
        contentSha256: perceptualDigest,
        authoredBy: sourceKind === "human" ? "creator" : "creator+ai",
        toolName: "ToonStudio",
      },
    ],
    rightsBom: [],
  });

  const xmpTdmOptOutXml = buildXmpTdmOptOutPacket({
    title: episodeTitle,
    creatorName,
    tdmOptOut,
    perceptualDigest,
    manifestSha256: manifest.claimSha256,
    aiIncluded: sourceKind !== "human",
    aiSourceKind: sourceKind,
    provenanceSummaryBadgeKo,
  });

  return {
    schema: "toonstudio.c2pa-export-receipt.v1",
    exportedAtIso,
    provenanceSummaryBadgeKo,
    aiIncluded: sourceKind !== "human",
    tdmOptOut,
    perceptualDigest,
    manifestSha256: manifest.claimSha256,
    manifest,
    disclosureManifestJson,
    xmpTdmOptOutXml,
  };
}

export interface PngC2paInjectResult {
  readonly bytes: Uint8Array;
  readonly receipt: ExportC2paSidecarReceipt;
  readonly injectedKeywords: readonly ["c2pa.manifest", "XML:com.adobe.xmp"];
}

/**
 * PNG 바이너리에 실제 `c2pa.manifest` 및 `XML:com.adobe.xmp` iTXt 청크를 CRC32 검증 포함으로 삽입한다.
 */
export function injectPngC2paMetadataChunk(
  pngBytes: Uint8Array,
  input: ExportC2paProvenanceInput = {},
): PngC2paInjectResult {
  const chunks = parsePngChunks(pngBytes);
  const nonC2paChunks = chunks.filter((chunk) => {
    if (chunk.type === "IEND") return false;
    if (chunk.type === "iTXt") {
      const nul = chunk.data.indexOf(0);
      const kw = nul > 0 ? decodeAscii(chunk.data.subarray(0, nul)) : "";
      if (kw === "c2pa.manifest" || kw === "XML:com.adobe.xmp") return false;
    }
    return true;
  });

  const receipt = buildExportC2paReceipt(pngBytes, input);
  const c2paJsonPayload = JSON.stringify({
    schema: receipt.schema,
    provenanceSummaryBadgeKo: receipt.provenanceSummaryBadgeKo,
    aiIncluded: receipt.aiIncluded,
    tdmOptOut: receipt.tdmOptOut,
    perceptualDigest: receipt.perceptualDigest,
    manifestSha256: receipt.manifestSha256,
    manifest: receipt.manifest,
    disclosure: JSON.parse(receipt.disclosureManifestJson) as unknown,
  });

  const c2paChunk = buildPngItxtChunk("c2pa.manifest", c2paJsonPayload, "en");
  const xmpChunk = buildPngItxtChunk("XML:com.adobe.xmp", receipt.xmpTdmOptOutXml, "");

  const rebuiltChunks: Uint8Array[] = [];
  for (const chunk of nonC2paChunks) {
    const raw = new Uint8Array(12 + chunk.data.length);
    writeUint32BE(raw, 0, chunk.data.length);
    raw.set(encodeAscii(chunk.type), 4);
    raw.set(chunk.data, 8);
    writeUint32BE(raw, 8 + chunk.data.length, computeCrc32(raw.subarray(4, 8 + chunk.data.length)));
    rebuiltChunks.push(raw);
  }
  const iendChunk = buildChunkRaw("IEND", new Uint8Array(0));
  const parts = [pngBytes.subarray(0, PNG_SIGNATURE_LENGTH), ...rebuiltChunks, c2paChunk, xmpChunk, iendChunk];
  const totalLength = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(totalLength);
  let cursor = 0;
  for (const part of parts) {
    out.set(part, cursor);
    cursor += part.length;
  }

  return {
    bytes: out,
    receipt,
    injectedKeywords: ["c2pa.manifest", "XML:com.adobe.xmp"],
  };
}

function buildChunkRaw(type: string, data: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(12 + data.length);
  writeUint32BE(chunk, 0, data.length);
  chunk.set(encodeAscii(type), 4);
  chunk.set(data, 8);
  writeUint32BE(chunk, 8 + data.length, computeCrc32(chunk.subarray(4, 8 + data.length)));
  return chunk;
}

export function verifyPngC2paChunks(pngBytes: Uint8Array): {
  readonly allCrcValid: boolean;
  readonly hasC2paManifestChunk: boolean;
  readonly hasXmpTdmOptOutChunk: boolean;
  readonly tdmOptOutDeclared: boolean;
  readonly manifestIntegrityValid: boolean;
} {
  const chunks = parsePngChunks(pngBytes);
  const allCrcValid = chunks.length > 0 && chunks.every((chunk) => chunk.crcValid);
  const itxtMap = extractPngItxtChunks(pngBytes);
  const c2pa = itxtMap.get("c2pa.manifest");
  const xmp = itxtMap.get("XML:com.adobe.xmp");

  let manifestIntegrityValid = false;
  if (c2pa?.text) {
    try {
      const parsed = JSON.parse(c2pa.text) as { readonly manifest?: C2paProvenanceManifest };
      if (parsed.manifest) {
        manifestIntegrityValid = verifyC2paManifestIntegrity(parsed.manifest).valid;
      }
    } catch {
      manifestIntegrityValid = false;
    }
  }

  const xmpText = xmp?.text ?? "";
  const tdmOptOutDeclared =
    xmpText.includes("<tdm:reservation>1</tdm:reservation>") &&
    xmpText.includes("<plus:DataMining>notAllowed</plus:DataMining>") &&
    xmpText.includes("<c2pa:aiTraining>notAllowed</c2pa:aiTraining>");

  return {
    allCrcValid,
    hasC2paManifestChunk: Boolean(c2pa?.crcValid),
    hasXmpTdmOptOutChunk: Boolean(xmp?.crcValid),
    tdmOptOutDeclared,
    manifestIntegrityValid,
  };
}
