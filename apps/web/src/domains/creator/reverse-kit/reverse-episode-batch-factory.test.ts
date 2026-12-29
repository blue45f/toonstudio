import { describe, expect, it, vi } from "vitest";

import {
  SERIAL_ASSET_PROVENANCE_KV_NAMESPACE,
  listSerialReverseAssetMetadata,
  type SerialReverseAssetWriteDatabase,
} from "../assets/serial-reverse-asset-store";
import type { PanelDetectResult } from "../panel-detect/panel-detect-types";
import { createPanelImportRights } from "../panel-detect/panel-import-rights";
import type { PanelSourceImage } from "../panel-detect/panel-source-image";
import type { StudioAsyncKeyValueStore } from "../workspace/local-database";
import { listRecurringLocations } from "./recurring-location-bank-store";
import {
  batchSaveEpisodeReverseAssets,
  clusterSimilarEpisodeCuts,
  computePerceptualDHash,
  decomposeEpisodeToCuts,
  extractSubRasterRgba,
  hammingDistance64,
  type DecomposedEpisodeCut,
} from "./reverse-episode-batch-factory";

const PNG_1PX = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

function makeKvStore(defaultNamespace = SERIAL_ASSET_PROVENANCE_KV_NAMESPACE): StudioAsyncKeyValueStore & SerialReverseAssetWriteDatabase {
  const map = new Map<string, string>();
  return {
    async get(key) { return map.get(`${defaultNamespace}:${key}`) ?? null; },
    async set(key, value) { map.set(`${defaultNamespace}:${key}`, value); },
    async delete(key) { map.delete(`${defaultNamespace}:${key}`); },
    async kvGet(namespace, key) {
      return map.get(`${namespace}:${key}`) ?? null;
    },
    async kvCompareAndSet(namespace, key, expected, next) {
      const fullKey = `${namespace}:${key}`;
      if ((map.get(fullKey) ?? null) !== expected) return false;
      if (next === null) map.delete(fullKey);
      else map.set(fullKey, next);
      return true;
    },
  };
}

function buildPatternRgba(width: number, height: number, mode: "sunset" | "sunset-slight" | "checker-night"): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      if (mode === "sunset" || mode === "sunset-slight") {
        // 왼쪽에서 오른쪽으로 어두워지고 위쪽 하늘이 밝은 노을 장면
        const shift = mode === "sunset-slight" ? 3 : 0;
        const r = Math.max(0, Math.min(255, Math.round(240 - (x / width) * 140 + shift)));
        const g = Math.max(0, Math.min(255, Math.round(160 - (y / height) * 90)));
        const b = Math.max(0, Math.min(255, Math.round(90 + (y / height) * 40)));
        rgba[i] = r;
        rgba[i + 1] = g;
        rgba[i + 2] = b;
        rgba[i + 3] = 255;
      } else {
        // 오른쪽이 밝고 강한 격자 무늬의 밤 실내 장면(dHash 완전히 다름)
        const bright = ((Math.floor(x / 6) + Math.floor(y / 6)) % 2 === 0 ? 40 : 210) + Math.round((x / width) * 45);
        rgba[i] = Math.min(255, Math.round(bright * 0.4));
        rgba[i + 1] = Math.min(255, Math.round(bright * 0.6));
        rgba[i + 2] = Math.min(255, bright);
        rgba[i + 3] = 255;
      }
    }
  }
  return rgba;
}

describe("reverse-episode-batch-factory", () => {
  it("64비트 dHash 와 해밍 거리는 유사 이미지를 가깝게, 다른 이미지를 멀게 구분한다", () => {
    const sunsetA = buildPatternRgba(72, 64, "sunset");
    const sunsetB = buildPatternRgba(72, 64, "sunset-slight");
    const night = buildPatternRgba(72, 64, "checker-night");

    const hashA = computePerceptualDHash(sunsetA, 72, 64);
    const hashB = computePerceptualDHash(sunsetB, 72, 64);
    const hashNight = computePerceptualDHash(night, 72, 64);

    expect(hashA).toMatch(/^[0-9a-f]{16}$/u);
    expect(hammingDistance64(hashA, hashB)).toBeLessThanOrEqual(4);
    expect(hammingDistance64(hashA, hashNight)).toBeGreaterThan(10);
    expect(hammingDistance64("0000000000000000", "ffffffffffffffff")).toBe(64);
    expect(() => hammingDistance64("not-hex!", "0")).toThrow(/dHash/);
  });

  it("권리 미확인 시 디코딩·컷 감지를 실행하지 않고 fail-closed 로 차단한다", async () => {
    const loadSource = vi.fn();
    const detectPanels = vi.fn();
    const file = new File([new Uint8Array([1, 2, 3])], "ep1.png", { type: "image/png" });

    await expect(
      decomposeEpisodeToCuts(
        { file, confirmedRights: false, episodeNumber: 1 },
        { loadSource, detectPanels },
      ),
    ).rejects.toThrow(/권리/);

    expect(loadSource).not.toHaveBeenCalled();
    expect(detectPanels).not.toHaveBeenCalled();
  });

  it("세로 회차 이미지를 컷 단위로 분해·군집화하고 반복 로케이션과 역자산을 일괄 저장한다", async () => {
    const width = 72;
    const cutHeight = 64;
    const totalHeight = cutHeight * 3;
    const fullRgba = new Uint8ClampedArray(width * totalHeight * 4);
    fullRgba.set(buildPatternRgba(width, cutHeight, "sunset"), 0);
    fullRgba.set(buildPatternRgba(width, cutHeight, "checker-night"), width * cutHeight * 4);
    fullRgba.set(buildPatternRgba(width, cutHeight, "sunset-slight"), width * cutHeight * 2 * 4);

    const dispose = vi.fn();
    const fakeSource: PanelSourceImage = {
      fileName: "episode-03.png",
      mimeType: "image/png",
      sizeBytes: 4_096,
      width,
      height: totalHeight,
      sha256: "f".repeat(64),
      drawable: { width, height: totalHeight, canvasImage: null, readRgba: () => fullRgba, close: dispose },
      readRaster: async () => ({ width, height: totalHeight, data: fullRgba }),
      receipt: () => ({
        fileName: "episode-03.png",
        mimeType: "image/png",
        sizeBytes: 4_096,
        width,
        height: totalHeight,
        sha256: "f".repeat(64),
      }),
      dispose,
    };

    const fakeDetect: PanelDetectResult = {
      version: 1,
      width,
      height: totalHeight,
      analysis: { width, height: totalHeight, step: 1 },
      gutter: { kind: "white", color: { r: 255, g: 255, b: 255 }, tolerance: 28, votes: 20 },
      readingOrder: "webtoon",
      panels: [
        { id: "p-3", order: 3, x: 0, y: cutHeight * 2, width, height: cutHeight, confidence: 0.9, level: "high", warnings: [] },
        { id: "p-1", order: 1, x: 0, y: 0, width, height: cutHeight, confidence: 0.95, level: "high", warnings: [] },
        { id: "p-2", order: 2, x: 0, y: cutHeight, width, height: cutHeight, confidence: 0.92, level: "high", warnings: [] },
      ],
      undetectable: [],
      ignored: [],
      suggestions: [],
      confidence: 0.92,
      level: "high",
      warnings: [],
    };

    const file = new File([new Uint8Array([137, 80, 78, 71])], "episode-03.png", { type: "image/png" });
    const decomposed = await decomposeEpisodeToCuts(
      {
        file,
        confirmedRights: true,
        episodeNumber: 3,
        nowIso: "2026-12-28T09:00:00.000Z",
      },
      {
        loadSource: async () => fakeSource,
        detectPanels: async () => fakeDetect,
        cropCutToPng: async (raster, rect) => {
          const { rgba, width: cw, height: ch } = extractSubRasterRgba(raster, rect);
          return {
            dataUrl: PNG_1PX,
            bytes: Uint8Array.from([137, 80, 78, 71, rect.y & 0xff]),
            rgba,
            width: cw,
            height: ch,
          };
        },
      },
    );

    expect(dispose).toHaveBeenCalledTimes(1);
    expect(decomposed.cuts.map((c) => c.order)).toEqual([1, 2, 3]);
    expect(decomposed.cuts[0]!.paletteHex.length).toBeGreaterThan(0);

    // 1컷과 3컷(노을)이 하나의 반복 로케이션 클러스터로 묶이고 2컷(밤)은 별도 클러스터
    expect(decomposed.clusters).toHaveLength(2);
    const recurringCluster = decomposed.clusters.find((c) => c.isRecurring);
    expect(recurringCluster).toBeDefined();
    expect(recurringCluster?.cutOrders).toEqual([1, 3]);

    // 일괄 저장 검증 (PNG 자산 저장소 + 메타데이터 + 반복 로케이션 연결)
    const serialStore = makeKvStore();
    const locationStore = makeKvStore();
    const persistedImages: { id: string; dataUrl: string; width: number; height: number; kind?: string }[] = [];
    const saveAssetMock = async (input: { name: string; dataUrl: string; width: number; height: number; kind?: string }) => {
      const id = `stored-bg-${persistedImages.length + 1}`;
      persistedImages.push({ id, dataUrl: input.dataUrl, width: input.width, height: input.height, kind: input.kind });
      return {
        id,
        name: input.name,
        dataUrl: input.dataUrl,
        width: input.width,
        height: input.height,
        kind: input.kind,
        createdAt: 5_000,
        contentHash: `sha256:${String(persistedImages.length).repeat(64).slice(0, 64)}` as const,
      };
    };
    const saved = await batchSaveEpisodeReverseAssets(
      {
        episodeNumber: decomposed.episodeNumber,
        episodeLabel: decomposed.episodeLabel,
        sourceRights: decomposed.sourceRights,
        selectedCuts: decomposed.cuts.map((cut) => ({ cut })),
        selectedClusters: [
          { cluster: recurringCluster!, nameKo: "학교 옥상 노을", lightingNote: "서쪽 역광" },
        ],
        now: () => 5_000,
      },
      { serialStore, locationStore, saveAsset: saveAssetMock },
    );

    expect(persistedImages).toHaveLength(3);
    expect(persistedImages.every((img) => img.dataUrl === PNG_1PX && img.kind === "serial-bg")).toBe(true);
    expect(saved.savedAssets).toHaveLength(3);
    expect(saved.savedAssets.map((a) => a.assetId)).toEqual(["stored-bg-1", "stored-bg-2", "stored-bg-3"]);
    expect(saved.savedLocations).toHaveLength(1);
    expect(saved.savedLocations[0]!.nameKo).toBe("학교 옥상 노을");
    expect(saved.savedLocations[0]!.appearances).toEqual([3]);
    expect(saved.savedLocations[0]!.bgAssetIds).toEqual(["stored-bg-1", "stored-bg-3"]);
    expect(saved.savedLocations[0]!.cameraEstimate).toBeDefined();
    expect(saved.savedLocations[0]!.verifiedCommercial).toBe(false);

    expect(await listSerialReverseAssetMetadata("serial-bg", serialStore)).toHaveLength(3);
    expect(await listRecurringLocations(locationStore)).toHaveLength(1);

    // 반복 장소를 선택해도 일부 컷 또는 모든 컷을 자산 저장에서 제외할 수 있다.
    for (const selectedCuts of [[decomposed.cuts[0]!], []]) {
      const partialSerial = makeKvStore();
      const partialLocations = makeKvStore();
      const previousCount = persistedImages.length;
      const partial = await batchSaveEpisodeReverseAssets({
        episodeNumber: decomposed.episodeNumber,
        sourceRights: decomposed.sourceRights,
        selectedCuts: selectedCuts.map((cut) => ({ cut })),
        selectedClusters: [{ cluster: recurringCluster!, nameKo: "학교 옥상 노을" }],
      }, { serialStore: partialSerial, locationStore: partialLocations, saveAsset: saveAssetMock });
      expect(persistedImages).toHaveLength(previousCount + selectedCuts.length);
      expect(partial.savedAssets).toHaveLength(selectedCuts.length);
      expect(partial.savedLocations[0]?.bgAssetIds).toEqual(partial.savedAssets.map((asset) => asset.assetId));
      expect(partial.savedLocations[0]?.appearanceCount).toBe(2);
      expect((await listRecurringLocations(partialLocations))[0]?.bgAssetIds)
        .toEqual(partial.savedAssets.map((asset) => asset.assetId));
    }
  });

  it("clusterSimilarEpisodeCuts 는 임계값 이하 컷만 반복 군집으로 묶는다", () => {
    const baseCut = (order: number, dHash: string): DecomposedEpisodeCut => ({
      cutId: `cut-${order}`,
      panelId: `p-${order}`,
      order,
      rect: { x: 0, y: 0, width: 64, height: 64 },
      width: 64,
      height: 64,
      confidence: 0.9,
      dataUrl: PNG_1PX,
      contentHash: `sha256:${"a".repeat(64)}`,
      paletteHex: ["#112233"],
      dHash,
      cameraEstimate: {
        perspectiveKind: "one-point",
        horizonYRatio: 0.5,
        pitchDeg: 0,
        angleId: "eye-level",
        fovDegrees: 40,
        lensId: "standard",
        confidence: 0.7,
      },
    });
    const clusters = clusterSimilarEpisodeCuts([
      baseCut(1, "0000000000000000"),
      baseCut(2, "000000000000000f"), // 해밍 거리 4 <= 10
      baseCut(3, "ffffffffffffffff"), // 해밍 거리 64 > 10
    ], 10);
    expect(clusters).toHaveLength(2);
    expect(clusters[0]!.cutIds).toEqual(["cut-1", "cut-2"]);
    expect(clusters[0]!.isRecurring).toBe(true);
    expect(clusters[1]!.cutIds).toEqual(["cut-3"]);
    expect(clusters[1]!.isRecurring).toBe(false);
  });

  it("1화·2화를 연속 일괄 저장하면 동일 로케이션의 appearances가 [1, 2]로 누적되고 양쪽 bgAssetIds를 모두 보존한다", async () => {
    const makeCut = (episode: number, order: number, hashChar: string): DecomposedEpisodeCut => ({
      cutId: `ep${episode}-cut-0${order}-${hashChar.repeat(8)}`,
      panelId: `p-${episode}-${order}`,
      order,
      rect: { x: 0, y: 0, width: 72, height: 64 },
      width: 72,
      height: 64,
      confidence: 0.95,
      dataUrl: PNG_1PX,
      contentHash: `sha256:${hashChar.repeat(64)}`,
      paletteHex: [episode === 1 ? "#d97757" : "#334155"],
      dHash: "0000000000000000",
      cameraEstimate: {
        perspectiveKind: "one-point",
        horizonYRatio: 0.5,
        pitchDeg: 0,
        angleId: "eye-level",
        fovDegrees: 42,
        lensId: "standard",
        confidence: 0.8,
      },
    });

    const ep1Cut1 = makeCut(1, 1, "1");
    const ep1Cut2 = makeCut(1, 2, "2");
    const ep2Cut1 = makeCut(2, 1, "3");
    const ep2Cut2 = makeCut(2, 2, "4");
    const sourceRights = createPanelImportRights({
      confirmed: true,
      attestedAt: "2026-12-28T09:00:00.000Z",
      note: "연재 원고 자기 확인",
      source: {
        fileName: "ep.png",
        mimeType: "image/png",
        sizeBytes: 1024,
        width: 72,
        height: 128,
        sha256: "e".repeat(64),
      },
    });

    const serialStore = makeKvStore();
    const locationStore = makeKvStore();
    const saveAssetMock = async (input: { name: string; dataUrl: string; width: number; height: number; kind?: string }) => ({
      id: `stored-${input.name}`,
      name: input.name,
      dataUrl: input.dataUrl,
      width: input.width,
      height: input.height,
      kind: input.kind,
      createdAt: 1_000,
      contentHash: `sha256:${"f".repeat(64)}` as const,
    });

    const ep1Saved = await batchSaveEpisodeReverseAssets(
      {
        episodeNumber: 1,
        sourceRights,
        selectedCuts: [{ cut: ep1Cut1 }, { cut: ep1Cut2 }],
        selectedClusters: [
          {
            cluster: {
              clusterId: "cluster-1",
              suggestedNameKo: "반복 장소 후보 1",
              cutIds: [ep1Cut1.cutId, ep1Cut2.cutId],
              cutOrders: [1, 2],
              representativeCutId: ep1Cut1.cutId,
              representativeDataUrl: PNG_1PX,
              paletteHex: ["#d97757"],
              cameraEstimate: ep1Cut1.cameraEstimate,
              isRecurring: true,
            },
            nameKo: "학교 옥상",
            lightingNote: "노을 역광",
          },
        ],
        now: () => 1_000,
      },
      { serialStore, locationStore, saveAsset: saveAssetMock },
    );

    const ep2Saved = await batchSaveEpisodeReverseAssets(
      {
        episodeNumber: 2,
        sourceRights,
        selectedCuts: [{ cut: ep2Cut1 }, { cut: ep2Cut2 }],
        selectedClusters: [
          {
            cluster: {
              clusterId: "cluster-1",
              suggestedNameKo: "반복 장소 후보 1",
              cutIds: [ep2Cut1.cutId, ep2Cut2.cutId],
              cutOrders: [1, 2],
              representativeCutId: ep2Cut1.cutId,
              representativeDataUrl: PNG_1PX,
              paletteHex: ["#334155"],
              cameraEstimate: ep2Cut1.cameraEstimate,
              isRecurring: true,
            },
            nameKo: "학교 옥상",
          },
        ],
        now: () => 2_000,
      },
      { serialStore, locationStore, saveAsset: saveAssetMock },
    );

    expect(ep2Saved.savedLocations).toHaveLength(1);
    const merged = ep2Saved.savedLocations[0]!;
    expect(merged.appearances).toEqual([1, 2]);
    expect(merged.appearanceCount).toBe(4);
    expect(merged.bgAssetIds).toEqual(
      [...ep1Saved.savedAssets, ...ep2Saved.savedAssets].map((a) => a.assetId).sort(),
    );
    expect(merged.lightingNote).toBe("노을 역광");
    expect(merged.paletteHex).toEqual(["#334155", "#d97757"]);

    const stored = await listRecurringLocations(locationStore);
    expect(stored).toHaveLength(1);
    expect(stored[0]!.appearances).toEqual([1, 2]);
    expect(stored[0]!.bgAssetIds).toEqual(merged.bgAssetIds);
  });
});
