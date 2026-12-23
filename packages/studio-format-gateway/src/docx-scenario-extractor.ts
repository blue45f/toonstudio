import {
  readFormatZipArchive,
  type FormatZipReaderSource,
} from "./bounded-zip";
import {
  extractLinesFromOoxmlDocumentXml,
  SCENARIO_DOCUMENT_LIMITS,
} from "./ooxml-scenario-reader";
import { inflateZlib } from "./zlib-inflate";

export {
  extractParagraphsFromOoxmlDocumentXml,
  SCENARIO_DOCUMENT_LIMITS,
} from "./ooxml-scenario-reader";
export {
  MAX_TONE_FILE_BYTES,
  parseToneStyleFileContent,
  serializeToneStyleFileContent,
  type ParsedToneFilePayload,
} from "./tone-style-file";

export interface ExtractedScenarioDocument {
  readonly sourceFormat: "docx" | "plain-text";
  readonly paragraphs: readonly string[];
  readonly normalizedText: string;
}

function plainTextDocument(source: string): ExtractedScenarioDocument {
  if (
    source.length > SCENARIO_DOCUMENT_LIMITS.textBytes ||
    new TextEncoder().encode(source).byteLength >
      SCENARIO_DOCUMENT_LIMITS.textBytes
  ) {
    throw new Error("시나리오 텍스트는 2MB 이하여야 해요.");
  }
  const normalizedText = source
    .replace(/^\uFEFF/u, "")
    .replace(/\r\n?/gu, "\n")
    .trim();
  const paragraphs = normalizedText
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  if (paragraphs.length > SCENARIO_DOCUMENT_LIMITS.paragraphs)
    throw new Error("시나리오 문단 수 제한을 넘었어요.");
  return { sourceFormat: "plain-text", paragraphs, normalizedText };
}

async function boundedBytes(
  source: FormatZipReaderSource,
  isDocx: boolean
): Promise<Uint8Array> {
  const size =
    source instanceof Uint8Array || source instanceof ArrayBuffer
      ? source.byteLength
      : source.size;
  const limit = isDocx
    ? SCENARIO_DOCUMENT_LIMITS.archiveBytes
    : SCENARIO_DOCUMENT_LIMITS.textBytes;
  if (size > limit)
    throw new Error(
      isDocx
        ? "워드 파일은 32MB 이하여야 해요."
        : "시나리오 텍스트는 2MB 이하여야 해요."
    );
  if (source instanceof Uint8Array) return source;
  if (source instanceof ArrayBuffer) return new Uint8Array(source);
  return new Uint8Array(await source.arrayBuffer());
}

function hasZipSignature(bytes: Uint8Array): boolean {
  return (
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04
  );
}

export async function extractScenarioDocumentFromInput(
  source: FormatZipReaderSource | string,
  fileNameHint = "scenario.docx"
): Promise<ExtractedScenarioDocument> {
  if (typeof source === "string") return plainTextDocument(source);
  const isDocx = fileNameHint.toLowerCase().endsWith(".docx");
  const bytes = await boundedBytes(source, isDocx);
  if (!isDocx && !hasZipSignature(bytes)) {
    return plainTextDocument(
      new TextDecoder("utf-8", { fatal: true }).decode(bytes)
    );
  }
  const archive = await readFormatZipArchive(bytes, {
    pathPolicy: "memory",
    limits: {
      maxArchiveBytes: SCENARIO_DOCUMENT_LIMITS.archiveBytes,
      maxEntryCompressedBytes: SCENARIO_DOCUMENT_LIMITS.archiveBytes,
      maxEntryUncompressedBytes: SCENARIO_DOCUMENT_LIMITS.xmlBytes,
      maxTotalUncompressedBytes: SCENARIO_DOCUMENT_LIMITS.archiveBytes,
    },
    inflateRaw: async (compressed, { expectedBytes }) => {
      const wrapped = new Uint8Array(compressed.byteLength + 6);
      wrapped[0] = 0x78;
      wrapped[1] = 0x9c;
      wrapped.set(compressed, 2);
      // ZIP은 CRC-32로 검증하므로 RFC 1950 래퍼의 Adler-32만 생략한다.
      return inflateZlib(wrapped, {
        maxOutputBytes: Math.max(expectedBytes, 64),
        expectedBytes,
        skipChecksum: true,
        maxBlocks: 65_536,
      }).output;
    },
  });
  const document = archive.getEntry("word/document.xml");
  if (!document)
    throw new Error(
      "유효한 워드(.docx) 문서가 아니에요. word/document.xml 항목을 찾을 수 없어요."
    );
  const xmlBytes = await archive.readEntry(document);
  const encoding =
    xmlBytes[0] === 0xff && xmlBytes[1] === 0xfe
      ? "utf-16le"
      : xmlBytes[0] === 0xfe && xmlBytes[1] === 0xff
      ? "utf-16be"
      : "utf-8";
  const xml = new TextDecoder(encoding, { fatal: true }).decode(xmlBytes);
  // 텍스트 파일과 같이, 이어 붙인 글에는 장면을 나누는 빈 줄을 남긴다.
  const lines = extractLinesFromOoxmlDocumentXml(xml);
  return {
    sourceFormat: "docx",
    paragraphs: lines.filter(Boolean),
    normalizedText: lines.join("\n").trim(),
  };
}
