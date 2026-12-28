import { describe, expect, it } from "vitest";
import {
  buildPngItxtChunk,
  computeCrc32,
  computePerceptualProvenanceDigest,
  extractPngItxtChunks,
  injectPngC2paMetadataChunk,
  parsePngChunks,
  verifyPngC2paChunks,
} from "./studio-export-c2pa-embedder";

function createMinimalValidPng(): Uint8Array {
  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const makeChunk = (type: string, data: Uint8Array): Uint8Array => {
    const out = new Uint8Array(12 + data.length);
    const view = new DataView(out.buffer);
    view.setUint32(0, data.length, false);
    for (let i = 0; i < 4; i += 1) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8);
    view.setUint32(8 + data.length, computeCrc32(out.subarray(4, 8 + data.length)), false);
    return out;
  };
  const ihdr = new Uint8Array([0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0]);
  const idat = new Uint8Array([0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00, 0x05, 0x00, 0x01]);
  const chunks = [sig, makeChunk("IHDR", ihdr), makeChunk("IDAT", idat), makeChunk("IEND", new Uint8Array(0))];
  const full = new Uint8Array(chunks.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of chunks) {
    full.set(part, offset);
    offset += part.length;
  }
  return full;
}

describe("실제 PNG C2PA + 지각적 해시 + XMP TDM 옵트아웃 임베더", () => {
  it("표준 IEEE 802.3 CRC32를 계산하고 iTXt 청크를 생성한다", () => {
    expect(computeCrc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
    const chunk = buildPngItxtChunk("c2pa.manifest", '{"hello":"안"}', "en");
    const type = String.fromCharCode(chunk[4]!, chunk[5]!, chunk[6]!, chunk[7]!);
    expect(type).toBe("iTXt");
    const recordedCrc = new DataView(chunk.buffer).getUint32(chunk.length - 4, false);
    const computedCrc = computeCrc32(chunk.subarray(4, chunk.length - 4));
    expect(recordedCrc).toBe(computedCrc);
  });

  it("PNG에 c2pa.manifest와 XML:com.adobe.xmp TDM opt-out 청크를 무손실 삽입·검증한다", () => {
    const samplePng = createMinimalValidPng();
    const first = injectPngC2paMetadataChunk(samplePng, {
      workId: "ep-12",
      episodeTitle: "옥상 장면 1화",
      creatorName: "김작가",
      aiContributionSource: "ai-assisted",
      aiAssistModel: "line-shading-v1",
      tdmOptOut: true,
    });

    const verification = verifyPngC2paChunks(first.bytes);
    expect(verification.allCrcValid).toBe(true);
    expect(verification.hasC2paManifestChunk).toBe(true);
    expect(verification.hasXmpTdmOptOutChunk).toBe(true);
    expect(verification.tdmOptOutDeclared).toBe(true);
    expect(verification.manifestIntegrityValid).toBe(true);

    const itxt = extractPngItxtChunks(first.bytes);
    expect(itxt.get("c2pa.manifest")?.text).toContain("AI 생성 포함");
    expect(itxt.get("XML:com.adobe.xmp")?.text).toContain("<plus:DataMining>notAllowed</plus:DataMining>");
    expect(first.receipt.perceptualDigest).toBe(computePerceptualProvenanceDigest(samplePng));
    expect(first.receipt.provenanceSummaryBadgeKo).toContain("AI 생성 포함");

    // 재삽입해도 중복 청크를 쌓지 않고 교체한다
    const second = injectPngC2paMetadataChunk(first.bytes, {
      workId: "ep-12",
      episodeTitle: "옥상 장면 1화",
      aiContributionSource: "human",
      tdmOptOut: true,
    });
    const itxtChunks = parsePngChunks(second.bytes).filter((c) => c.type === "iTXt");
    expect(itxtChunks).toHaveLength(2);
    expect(verifyPngC2paChunks(second.bytes).allCrcValid).toBe(true);
    expect(second.receipt.aiIncluded).toBe(false);
    expect(second.receipt.provenanceSummaryBadgeKo).toContain("창작자 직접 작화");
  });

  it("잘리거나 구조가 손상된 PNG 입력을 fail-closed로 거부한다", () => {
    const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const makeChunk = (type: string, data: Uint8Array): Uint8Array => {
      const out = new Uint8Array(12 + data.length);
      const view = new DataView(out.buffer);
      view.setUint32(0, data.length, false);
      for (let i = 0; i < 4; i += 1) out[4 + i] = type.charCodeAt(i);
      out.set(data, 8);
      view.setUint32(8 + data.length, computeCrc32(out.subarray(4, 8 + data.length)), false);
      return out;
    };
    const concat = (parts: readonly Uint8Array[]): Uint8Array => {
      const full = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
      let offset = 0;
      for (const part of parts) {
        full.set(part, offset);
        offset += part.length;
      }
      return full;
    };
    const ihdr = new Uint8Array([0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0]);
    const truncated12 = new Uint8Array([...sig, 0, 0, 0, 13]);
    const missingIend = concat([sig, makeChunk("IHDR", ihdr)]);
    const missingIhdr = concat([sig, makeChunk("IDAT", new Uint8Array([1])), makeChunk("IEND", new Uint8Array(0))]);
    const badIhdrLength = concat([sig, makeChunk("IHDR", new Uint8Array(10)), makeChunk("IEND", new Uint8Array(0))]);
    const nonEmptyIend = concat([sig, makeChunk("IHDR", ihdr), makeChunk("IEND", new Uint8Array([0]))]);
    const badChunkType = concat([sig, makeChunk("I1DR", ihdr), makeChunk("IEND", new Uint8Array(0))]);

    for (const invalid of [sig, truncated12, missingIend, missingIhdr, badIhdrLength, nonEmptyIend, badChunkType]) {
      expect(() => parsePngChunks(invalid)).toThrow();
      expect(() => injectPngC2paMetadataChunk(invalid, { episodeTitle: "거부 검증" })).toThrow();
    }
  });
});
