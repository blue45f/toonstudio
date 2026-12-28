import { describe, expect, it } from "vitest";

import { buildFixedLayoutEpubArchive } from "./studio-epub-fixed-layout";
import { buildPdfFromJpegPages } from "./studio-pdf-export";
import {
  embedProvenanceMetadata,
  readEmbeddedProvenance,
  ProvenanceEmbedUnsupportedError,
} from "./studio-export-provenance-embed";

const INPUT = {
  episodeTitle: "옥상 장면 1화",
  creatorName: "김작가",
  aiContributionSource: "ai-assisted",
  tdmOptOut: true,
} as const;

function expectEmbedded(bytes: Uint8Array, format: string): Uint8Array {
  const result = embedProvenanceMetadata(bytes, format, INPUT);
  expect(result.verified).toBe(true);
  const readBack = readEmbeddedProvenance(result.bytes);
  expect(readBack?.aiIncluded).toBe(true);
  expect(readBack?.aiSourceKind).toBe("ai-assisted");
  expect(readBack?.tdmOptOut).toBe(true);
  expect(readBack?.manifestSha256).toBe(result.receipt.manifestSha256);
  expect(readBack?.badgeKo).toContain("AI");
  return result.bytes;
}

function minimalJpeg(): Uint8Array {
  // SOI + JFIF APP0 + SOS + 본문 + EOI (구조 검사만 하는 최소 픽스처)
  return Uint8Array.from([
    0xff, 0xd8,
    0xff, 0xe0, 0x00, 0x10,
    0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00,
    0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00,
    0x11, 0x22,
    0xff, 0xd9,
  ]);
}

function minimalWebpVp8l(): Uint8Array {
  // VP8L: 서명 0x2f + (폭-1)14bit + (높이-1)14bit + 알파1 + 버전3
  const bits = (799) | (1199 << 14) | (1 << 28);
  const data = new Uint8Array(5);
  data[0] = 0x2f;
  new DataView(data.buffer).setUint32(1, bits, true);
  const chunk = new Uint8Array(8 + data.length + 1);
  chunk.set(new TextEncoder().encode("VP8L"), 0);
  new DataView(chunk.buffer).setUint32(4, data.length, true);
  chunk.set(data, 8);
  const out = new Uint8Array(12 + chunk.length);
  out.set(new TextEncoder().encode("RIFF"), 0);
  new DataView(out.buffer).setUint32(4, 4 + chunk.length, true);
  out.set(new TextEncoder().encode("WEBP"), 8);
  out.set(chunk, 12);
  return out;
}

function minimalPsd(): Uint8Array {
  const header = new Uint8Array(26);
  header.set(new TextEncoder().encode("8BPS"), 0);
  new DataView(header.buffer).setUint16(4, 1, false);
  new DataView(header.buffer).setUint16(12, 3, false);
  new DataView(header.buffer).setUint32(14, 100, false);
  new DataView(header.buffer).setUint32(18, 100, false);
  new DataView(header.buffer).setUint16(22, 8, false);
  new DataView(header.buffer).setUint16(24, 3, false);
  const rest = new Uint8Array(4 + 4 + 4);
  // 색상 모드 길이 0, 이미지 리소스 길이 0, 레이어 길이 0
  const out = new Uint8Array(header.length + rest.length);
  out.set(header, 0);
  out.set(rest, header.length);
  return out;
}

function psdWithXmp(...packets: string[]): Uint8Array {
  const base = minimalPsd();
  const resources = packets.map(text => {
    const bytes = new TextEncoder().encode(text);
    const block = new Uint8Array(12 + bytes.length + bytes.length % 2);
    const view = new DataView(block.buffer);
    view.setUint32(0, 0x3842494d);
    view.setUint16(4, 1060);
    view.setUint32(8, bytes.length);
    block.set(bytes, 12);
    return block;
  });
  const length = resources.reduce((sum, block) => sum + block.length, 0);
  const output = new Uint8Array(base.length + length);
  output.set(base);
  new DataView(output.buffer).setUint32(30, length);
  let offset = 34;
  for (const block of resources) {
    output.set(block, offset);
    offset += block.length;
  }
  output.set(base.subarray(34), offset);
  return output;
}

function minimalTiff(): Uint8Array {
  const out = new Uint8Array(8 + 2 + 12 + 4);
  out.set(new TextEncoder().encode("II"), 0);
  const view = new DataView(out.buffer);
  view.setUint16(2, 42, true);
  view.setUint32(4, 8, true);
  view.setUint16(8, 1, true);
  view.setUint16(10, 256, true); // ImageWidth
  view.setUint16(12, 3, true);
  view.setUint32(14, 1, true);
  view.setUint32(18, 800, true);
  view.setUint32(22, 0, true);
  return out;
}

describe("PNG 외 형식 출처 표시 임베딩", () => {
  it("JPG APP1 XMP를 심고 다시 읽는다", () => {
    const embedded = expectEmbedded(minimalJpeg(), "jpg");
    expect(embedded[0]).toBe(0xff);
    expect(embedded[1]).toBe(0xd8);
    const text = new TextDecoder().decode(embedded);
    expect(text).toContain("http://ns.adobe.com/xap/1.0/");
    // 두 번 심어도 XMP 세그먼트가 늘지 않는다
    const again = embedProvenanceMetadata(embedded, "jpg", INPUT);
    expect(again.bytes.length).toBe(embedded.length);
  });

  it("WebP에 VP8X를 만들어 XMP 청크를 심는다", () => {
    const embedded = expectEmbedded(minimalWebpVp8l(), "webp");
    const text = new TextDecoder().decode(embedded.subarray(0, 64));
    expect(text).toContain("VP8X");
    expect(new TextDecoder().decode(embedded)).toContain("XMP ");
    // VP8X 플래그 XMP 비트
    const vp8xAt = text.indexOf("VP8X");
    expect((embedded[vp8xAt + 8] ?? 0) & 0x04).toBe(0x04);
    const riffSize = new DataView(
      embedded.buffer,
      embedded.byteOffset,
    ).getUint32(4, true);
    expect(riffSize).toBe(embedded.length - 8);
  });

  it("GIF 주석 확장에 심는다", () => {
    const gif = Uint8Array.from([
      ...new TextEncoder().encode("GIF89a"),
      1, 0, 1, 0, 0, 0, 0, 0x3b,
    ]);
    const embedded = expectEmbedded(gif, "gif");
    expect(embedded[embedded.length - 1]).toBe(0x3b);
  });

  it("SVG metadata에 심는다", () => {
    const svg = new TextEncoder().encode(
      '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>',
    );
    const embedded = expectEmbedded(svg, "svg");
    expect(new TextDecoder().decode(embedded)).toContain(
      'data-toonstudio-provenance="true"',
    );
  });

  it("PDF 증분 업데이트로 XMP 스트림을 심는다", () => {
    const pdf = buildPdfFromJpegPages(
      [{ jpegBytes: minimalJpeg(), width: 800, height: 1200 }],
      { title: "옥상 장면" },
    );
    const embedded = expectEmbedded(pdf, "pdf");
    const text = new TextDecoder().decode(embedded);
    expect(text).toContain("/Type /Metadata");
    expect(text).toContain("/Prev ");
    expect(text.trimEnd().endsWith("%%EOF")).toBe(true);
    // 원본 바이트가 앞에 그대로 있다
    expect(embedded.subarray(0, pdf.length)).toEqual(pdf);
  });

  it("PSD 이미지 리소스 1060에 심는다", () => {
    const embedded = expectEmbedded(minimalPsd(), "psd");
    const view = new DataView(embedded.buffer, embedded.byteOffset);
    const resourcesLength = view.getUint32(30, false);
    expect(resourcesLength).toBeGreaterThan(0);
    expect(new TextDecoder().decode(embedded)).toContain("8BIM");
  });

  it("기존 PSD XMP의 문자 참조와 원문을 보존하고 리소스는 하나만 쓴다", () => {
    const source = '<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/">'
      + "<dc:source>공방 &amp; 인물&#13;두 번째 줄</dc:source></rdf:Description>";
    const packet = '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">'
      + source + "</rdf:RDF></x:xmpmeta>";
    const input = psdWithXmp(packet);
    const embedded = expectEmbedded(input, "psd");
    const view = new DataView(embedded.buffer, embedded.byteOffset);
    expect(view.getUint16(38)).toBe(1060);
    const dataSize = view.getUint32(42);
    expect(view.getUint32(30)).toBe(12 + dataSize + dataSize % 2);
    const xml = new TextDecoder().decode(embedded.subarray(46, 46 + dataSize));
    expect(xml.split("<rdf:RDF")).toHaveLength(2);
    expect(xml).toContain(source);
    expect(() => embedProvenanceMetadata(psdWithXmp(packet, packet), "psd", INPUT)).toThrow(ProvenanceEmbedUnsupportedError);
    expect(() => embedProvenanceMetadata(psdWithXmp("<broken>"), "psd", INPUT)).toThrow(ProvenanceEmbedUnsupportedError);
  });

  it("EPUB OPF 설명과 XMP 파일을 함께 심는다", () => {
    const archive = buildFixedLayoutEpubArchive({
      title: "옥상 장면",
      pages: [{
        imageBytes: minimalJpeg(),
        mediaType: "image/jpeg",
        width: 800,
        height: 1200,
      }],
    });
    const embedded = expectEmbedded(archive.epubBytes, "epub");
    const text = new TextDecoder().decode(embedded);
    expect(text).toContain("META-INF/provenance.xmp");
    expect(text).toContain("toonstudio-provenance");
    // mimetype이 첫 항목으로 남는다
    expect(text.indexOf("mimetype")).toBeLessThan(text.indexOf("provenance.xmp"));
  });

  it("ZIP·MP4·TIFF·JSON에 심는다", () => {
    const epub = buildFixedLayoutEpubArchive({
      title: "묶음",
      pages: [{
        imageBytes: minimalJpeg(),
        mediaType: "image/jpeg",
        width: 10,
        height: 10,
      }],
    });
    expectEmbedded(epub.epubBytes, "zip");

    const mp4 = Uint8Array.from([
      0, 0, 0, 24, ...new TextEncoder().encode("ftypisom"),
      0, 0, 0, 0, ...new TextEncoder().encode("isomiso2"),
    ]);
    const embeddedMp4 = expectEmbedded(mp4, "mp4");
    expect(new TextDecoder().decode(embeddedMp4)).toContain("uuid");

    const embeddedTiff = expectEmbedded(minimalTiff(), "tiff");
    const view = new DataView(embeddedTiff.buffer, embeddedTiff.byteOffset);
    const ifdAt = view.getUint32(4, true);
    expect(view.getUint16(ifdAt, true)).toBe(2);

    const embeddedJson = expectEmbedded(
      new TextEncoder().encode('{"title":"옥상"}'),
      "json",
    );
    expect(JSON.parse(new TextDecoder().decode(embeddedJson))).toHaveProperty(
      "toonstudioProvenance.aiIncluded",
      true,
    );
  });

  it("심을 수 없는 형식은 이유와 함께 거부한다", () => {
    expect(() => embedProvenanceMetadata(new Uint8Array([1, 2]), "webm", INPUT))
      .toThrow(ProvenanceEmbedUnsupportedError);
    try {
      embedProvenanceMetadata(new Uint8Array([1, 2]), "webm", INPUT);
    } catch (error) {
      expect((error as ProvenanceEmbedUnsupportedError).reasonKo).toContain("WebM");
    }
    expect(() => embedProvenanceMetadata(new Uint8Array([1, 2]), "jpg", INPUT))
      .toThrow(ProvenanceEmbedUnsupportedError);
  });

  it("표시가 없는 파일은 null로 읽는다", () => {
    expect(readEmbeddedProvenance(minimalJpeg())).toBeNull();
  });
});
