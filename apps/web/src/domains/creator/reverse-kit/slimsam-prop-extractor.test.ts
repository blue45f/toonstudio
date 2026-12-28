import { describe, expect, it, vi } from "vitest";

import { createPanelImportRights } from "../panel-detect/panel-import-rights";
import {
  SERIAL_ASSET_PROVENANCE_KV_NAMESPACE,
  listSerialReverseAssetMetadata,
  type SerialReverseAssetWriteDatabase,
} from "../assets/serial-reverse-asset-store";
import type { StudioAsyncKeyValueStore } from "../workspace/local-database";
import {
  PropExtractorError,
  REVERSE_EXTRACTED_STAMPS_KEY,
  REVERSE_EXTRACTED_STAMPS_REVISION,
  computeMaskBoundingBox,
  cropMaskedRgbaPixels,
  deleteExtractedPropStamp,
  extractPropWithSlimSam,
  listExtractedPropStamps,
  saveExtractedPropStamp,
  validateSourceDimensions,
} from "./slimsam-prop-extractor";

const VALID_PNG_DATA_URL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const SAMPLE_SHA256 = "a".repeat(64);

function makeMemoryStore(): StudioAsyncKeyValueStore & SerialReverseAssetWriteDatabase {
  const map = new Map<string, string>();
  return {
    async get(key) { return map.get(key) ?? null; },
    async set(key, value) { map.set(key, value); },
    async delete(key) { map.delete(key); },
    async kvGet(namespace, key) {
      expect(namespace).toBe(SERIAL_ASSET_PROVENANCE_KV_NAMESPACE);
      return map.get(key) ?? null;
    },
    async kvCompareAndSet(namespace, key, expected, next) {
      expect(namespace).toBe(SERIAL_ASSET_PROVENANCE_KV_NAMESPACE);
      if ((map.get(key) ?? null) !== expected) return false;
      if (next === null) map.delete(key);
      else map.set(key, next);
      return true;
    },
  };
}

function confirmedRights() {
  return createPanelImportRights({
    confirmed: true,
    attestedAt: "2026-12-28T00:00:00.000Z",
    note: "자체 제작 원고",
    source: { fileName: "ep1.png", mimeType: "image/png", sizeBytes: 1200, width: 4, height: 4, sha256: SAMPLE_SHA256 },
  });
}

describe("slimsam-prop-extractor", () => {
  it("sourceRights.confirmed!==true 이면 모델 로드/디코드 전에 fail-closed 로 거부한다", async () => {
    const segmentPoint = vi.fn();
    const decodeImageRgba = vi.fn();

    await expect(
      extractPropWithSlimSam(
        {
          sourceDataUrl: VALID_PNG_DATA_URL,
          name: "검",
          role: "serial-prop",
          point: { x: 1, y: 1 },
          sourceRights: null,
        },
        { segmentPoint, decodeImageRgba },
      ),
    ).rejects.toMatchObject({ code: "rights-not-confirmed" });

    await expect(
      extractPropWithSlimSam(
        {
          sourceDataUrl: VALID_PNG_DATA_URL,
          name: "검",
          role: "serial-prop",
          point: { x: 1, y: 1 },
          sourceRights: { ...confirmedRights(), confirmed: false },
        },
        { segmentPoint, decodeImageRgba },
      ),
    ).rejects.toBeInstanceOf(PropExtractorError);

    expect(segmentPoint).not.toHaveBeenCalled();
    expect(decodeImageRgba).not.toHaveBeenCalled();
  });

  it("4096² 상한 초과·SVG data URL·빈 마스크를 거부한다", async () => {
    expect(() => validateSourceDimensions(4097, 4096)).toThrowError(PropExtractorError);
    expect(() => validateSourceDimensions(4096, 4096)).not.toThrow();

    await expect(
      extractPropWithSlimSam({
        sourceDataUrl: "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=",
        name: "위장 SVG",
        role: "serial-prop",
        point: { x: 1, y: 1 },
        sourceRights: confirmedRights(),
      }),
    ).rejects.toMatchObject({ code: "invalid-source" });

    expect(() => computeMaskBoundingBox(new Uint8Array(16), 4, 4)).toThrowError(/물체 영역/);
  });

  it("바운딩박스 크롭·투명 배경·트랙 A 팔레트·SHA-256·스탬프 KV 저장과 serial-prop 연동을 수행한다", async () => {
    const rgba = new Uint8ClampedArray(4 * 4 * 4);
    const mask = new Uint8Array(4 * 4);
    // (1,1)과 (2,2)만 파란색 전경으로 표시
    for (const [x, y] of [[1, 1], [2, 2]] as const) {
      const idx = y * 4 + x;
      mask[idx] = 255;
      rgba[idx * 4] = 24;
      rgba[idx * 4 + 1] = 100;
      rgba[idx * 4 + 2] = 220;
      rgba[idx * 4 + 3] = 255;
    }

    const box = computeMaskBoundingBox(mask, 4, 4, 0);
    expect(box).toEqual({ minX: 1, minY: 1, maxX: 2, maxY: 2, width: 2, height: 2, pixelCount: 2 });
    const cropped = cropMaskedRgbaPixels(rgba, 4, 4, mask, box);
    expect(cropped[3]).toBe(255); // (1,1)
    expect(cropped[7]).toBe(0); // (2,1) 투명

    const fakeBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const stages: string[] = [];
    const result = await extractPropWithSlimSam(
      {
        sourceDataUrl: VALID_PNG_DATA_URL,
        name: "  파란  검  ",
        role: "serial-prop",
        point: { x: 1, y: 1 },
        paddingPx: 0,
        sourceRights: confirmedRights(),
        onProgress: (stage) => stages.push(stage),
        now: () => 1_700_000_000_000,
      },
      {
        decodeImageRgba: async () => ({ width: 4, height: 4, rgba }),
        segmentPoint: async () => ({ width: 4, height: 4, mask, score: 0.94, executionProvider: "wasm" }),
        encodeRgbaToPng: async () => ({ bytes: fakeBytes, dataUrl: VALID_PNG_DATA_URL }),
      },
    );

    expect(stages).toEqual(["validating", "loading-model", "segmenting", "cropping", "done"]);
    expect(result.name).toBe("파란 검");
    expect(result.width).toBe(2);
    expect(result.height).toBe(2);
    expect(result.contentHash).toMatch(/^sha256:[0-9a-f]{64}$/u);
    expect(result.palette.length).toBeGreaterThan(0);

    const stampStore = makeMemoryStore();
    const serialStore = makeMemoryStore();
    await saveExtractedPropStamp(result, { store: stampStore, serialStore });
    expect(await listExtractedPropStamps(stampStore)).toHaveLength(1);
    const serialList = await listSerialReverseAssetMetadata("serial-prop", serialStore);
    expect(serialList).toHaveLength(1);
    expect(serialList[0]?.assetId).toBe(result.stampId);

    expect(await deleteExtractedPropStamp(result.stampId, stampStore)).toBe(true);
    expect(await listExtractedPropStamps(stampStore)).toHaveLength(0);
  });

  it("손상된 스탬프 저장소는 부분 복원하지 않고 오류로 거부한다", async () => {
    const stampStore = makeMemoryStore();
    await stampStore.set(
      REVERSE_EXTRACTED_STAMPS_KEY,
      JSON.stringify({ revision: REVERSE_EXTRACTED_STAMPS_REVISION, records: [{ bad: true }] }),
    );
    await expect(listExtractedPropStamps(stampStore)).rejects.toMatchObject({ code: "corrupt-store" });
  });
});
