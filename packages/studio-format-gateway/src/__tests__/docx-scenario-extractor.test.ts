import { deflateRawSync } from "node:zlib";

import { describe, expect, it } from "vitest";

import {
  extractScenarioDocumentFromInput,
  parseToneStyleFileContent,
  serializeToneStyleFileContent,
} from "../docx-scenario-extractor";

function crc32(bytes: Uint8Array): number {
  let crc = 0xffff_ffff;
  for (let i = 0; i < bytes.byteLength; i += 1) {
    crc ^= bytes[i]!;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc & 1) === 1 ? 0xedb8_8320 ^ (crc >>> 1) : crc >>> 1;
    }
  }
  return (crc ^ 0xffff_ffff) >>> 0;
}

function buildValidZipArchive(
  entries: readonly { readonly path: string; readonly content: string; readonly deflate?: boolean }[],
): Uint8Array {
  const enc = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const item of entries) {
    const pathBytes = enc.encode(item.path);
    const raw = enc.encode(item.content);
    const method = item.deflate ? 8 : 0;
    const payload = item.deflate ? new Uint8Array(deflateRawSync(raw)) : raw;
    const sum = crc32(raw);

    const localHeader = new Uint8Array(30 + pathBytes.byteLength);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, method, true);
    lv.setUint32(14, sum, true);
    lv.setUint32(18, payload.byteLength, true);
    lv.setUint32(22, raw.byteLength, true);
    lv.setUint16(26, pathBytes.byteLength, true);
    lv.setUint16(28, 0, true);
    localHeader.set(pathBytes, 30);

    const centralHeader = new Uint8Array(46 + pathBytes.byteLength);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, method, true);
    cv.setUint32(16, sum, true);
    cv.setUint32(20, payload.byteLength, true);
    cv.setUint32(24, raw.byteLength, true);
    cv.setUint16(28, pathBytes.byteLength, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(pathBytes, 46);

    localParts.push(localHeader, payload);
    centralParts.push(centralHeader);
    offset += localHeader.byteLength + payload.byteLength;
  }

  const centralBytes = centralParts.reduce((s, p) => s + p.byteLength, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralBytes, true);
  ev.setUint32(16, offset, true);

  const total = offset + centralBytes + eocd.byteLength;
  const out = new Uint8Array(total);
  let cursor = 0;
  for (const part of [...localParts, ...centralParts, eocd]) {
    out.set(part, cursor);
    cursor += part.byteLength;
  }
  return out;
}

describe("docx-scenario-extractor (OOXML Word .docx & .ton parser)", () => {
  it("extracts Korean screenplay scenes and dialogues from DEFLATE-compressed Word .docx archives", async () => {
    const ooxml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body>
          <w:p><w:r><w:t>S#1. 중앙역 승강장 (밤)</w:t></w:r></w:p>
          <w:p><w:r><w:t>주은이 시계를 확인하며 숨을 고른다.</w:t></w:r></w:p>
          <w:p><w:r><w:t>주은: &quot;열차가 도착하기 전에 3번 씬을 고쳐야 해.&quot;</w:t></w:r></w:p>
          <w:p><w:r><w:t>S#2. 기록보관실 (실내)</w:t></w:r></w:p>
          <w:p><w:r><w:t>도윤: &quot;원고와 콘티 모두 준비됐어.&quot;</w:t></w:r></w:p>
        </w:body>
      </w:document>`;

    const docxBytes = buildValidZipArchive([
      {
        path: "[Content_Types].xml",
        content: `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>`,
        deflate: true,
      },
      {
        path: "word/document.xml",
        content: ooxml,
        deflate: true,
      },
    ]);

    const extracted = await extractScenarioDocumentFromInput(docxBytes, "episode-script.docx");
    expect(extracted.sourceFormat).toBe("docx");
    expect(extracted.paragraphs).toHaveLength(5);
    expect(extracted.paragraphs[0]).toBe("S#1. 중앙역 승강장 (밤)");
    expect(extracted.paragraphs[2]).toBe('주은: "열차가 도착하기 전에 3번 씬을 고쳐야 해."');
    expect(extracted.normalizedText).toContain("S#2. 기록보관실 (실내)");
  });

  it("rejects malformed zip archives missing word/document.xml with an explicit message", async () => {
    const zipWithoutWord = buildValidZipArchive([
      { path: "readme.txt", content: "not a word doc", deflate: false },
    ]);
    await expect(
      extractScenarioDocumentFromInput(zipWithoutWord, "broken.docx"),
    ).rejects.toThrow(/word\/document\.xml/u);
  });

  it("parses and round-trips JSON and key-value .ton writing style profiles", () => {
    const kvParsed = parseToneStyleFileContent(
      "이름: 시네마틱 누아르\n문체: 단문 누아르\n지침: 불필요한 형용사를 덜어내고 빛과 그림자의 동작만 남긴다.",
      "cinema-noir.ton",
    );
    expect(kvParsed.fileName).toBe("cinema-noir.ton");
    expect(kvParsed.sentenceCadence).toBe("concise-hardboiled");

    const serialized = serializeToneStyleFileContent(kvParsed);
    const roundTripped = parseToneStyleFileContent(serialized, "cinema-noir.ton");
    expect(roundTripped).toEqual(kvParsed);
  });
});
