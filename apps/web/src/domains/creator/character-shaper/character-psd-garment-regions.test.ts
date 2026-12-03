import { initializeCanvas, readPsd, type Layer } from "ag-psd";
import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { buildCharacterSemanticPsd } from "./character-shaper-psd-assembly";
import { collectCharacterGarmentRegionGroups } from "./character-psd-garment-region-capture";
import {
  combineCharacterGarmentRegionMasks,
  isCharacterGarmentRegionLegend,
  splitCharacterGarmentRegions,
  type CharacterGarmentRegionLegendEntry,
} from "./character-psd-garment-regions";
import { isCharacterPsdWorkerRequest, CHARACTER_PSD_WORKER_VERSION } from "./character-shaper-psd-worker-protocol";

import type { CharacterSemanticPass, CharacterSemanticPassId } from "./character-shaper-contract";
import type { VRM } from "@pixiv/three-vrm";

initializeCanvas(
  (): HTMLCanvasElement => { throw new Error("캔버스를 만들지 않습니다."); },
  (width: number, height: number): ImageData => ({ colorSpace: "srgb", data: new Uint8ClampedArray(width * height * 4), height, width }),
);

const W = 4;
const H = 1;

function rgba(...pixels: (readonly [number, number, number, number])[]): Uint8ClampedArray {
  return new Uint8ClampedArray(pixels.flat());
}
const pass = (id: CharacterSemanticPassId, data: Uint8ClampedArray): CharacterSemanticPass => ({ id, width: W, height: H, rgba: data });

const LEGEND: readonly CharacterGarmentRegionLegendEntry[] = [
  { index: 1, mask: "mask-top", label: "겉옷 · 깃" },
  { index: 2, mask: "mask-top", label: "겉옷 · 몸판" },
];

describe("G09 PSD 의상 부위 마스크", () => {
  it("영역 마스크를 픽셀마다 알파가 가장 큰 영역 번호로 합친다", () => {
    const collar = rgba([0, 0, 0, 255], [0, 0, 0, 100], [0, 0, 0, 0], [0, 0, 0, 0]);
    const body = rgba([0, 0, 0, 0], [0, 0, 0, 200], [0, 0, 0, 255], [0, 0, 0, 0]);
    const combined = combineCharacterGarmentRegionMasks([collar, body], 4);
    expect(Array.from(combined)).toEqual([1, 0, 0, 255, 2, 0, 0, 255, 2, 0, 0, 255, 0, 0, 0, 0]);
  });

  it("부모 밑색을 부위 레이어와 나머지로 나누고, 다시 합치면 나누기 전과 같다", () => {
    const part = rgba([10, 20, 30, 255], [40, 50, 60, 128], [70, 80, 90, 255], [1, 2, 3, 255]);
    const regionPass = rgba([1, 0, 0, 255], [2, 0, 0, 255], [2, 0, 0, 255], [0, 0, 0, 0]);
    const split = splitCharacterGarmentRegions(part, regionPass, LEGEND, "mask-top");
    expect(split?.regions.map((region) => region.label)).toEqual(["겉옷 · 깃", "겉옷 · 몸판"]);
    const recomposed = new Uint8ClampedArray(part.length);
    for (const layer of [...split!.regions.map((region) => region.pixels), split!.remainder!]) {
      for (let i = 0; i < layer.length; i += 4) if (layer[i + 3]! > 0) recomposed.set(layer.subarray(i, i + 4), i);
    }
    expect(Array.from(recomposed)).toEqual(Array.from(part));
    // 부위가 하나뿐인 부모는 나누지 않는다.
    expect(splitCharacterGarmentRegions(part, regionPass, LEGEND, "mask-bottom")).toBeNull();
  });

  it("조립된 PSD 의 「밑색 › 상의」가 부위 레이어 묶음이 된다", async () => {
    const opaque = rgba([200, 30, 30, 255], [30, 30, 200, 255], [30, 30, 200, 255], [0, 0, 0, 0]);
    const passes = [
      pass("beauty", opaque.slice()), pass("flat", opaque.slice()),
      pass("mask-top", rgba([0, 0, 0, 255], [0, 0, 0, 255], [0, 0, 0, 255], [0, 0, 0, 0])),
      pass("garment-regions", rgba([1, 0, 0, 255], [2, 0, 0, 255], [2, 0, 0, 255], [0, 0, 0, 0])),
    ];
    const { blob, receipt } = buildCharacterSemanticPsd(passes, [], { title: "G09", garmentRegions: LEGEND });
    const parsed = readPsd(new Uint8Array(await blob.arrayBuffer()), { skipCompositeImageData: true, skipThumbnail: true, useImageData: true });
    const flats = parsed.children?.find((layer) => layer.name === "캐릭터")?.children?.find((layer) => layer.name === "밑색");
    const top = flats?.children?.find((layer: Layer) => layer.name === "상의");
    // ag-psd 는 아래부터 나열한다: 몸판(아래) → 깃(위).
    expect(top?.children?.map((layer) => layer.name)).toEqual(["겉옷 · 몸판", "겉옷 · 깃"]);
    const collar = top?.children?.[1]?.imageData?.data;
    expect(Array.from(collar ?? []).slice(0, 8)).toEqual([200, 30, 30, 255, 0, 0, 0, 0]);
    expect(receipt.layerNames).toContain("겉옷 · 깃");
    // 범례가 없으면 예전처럼 「상의」 한 장이다.
    const plain = buildCharacterSemanticPsd(passes, [], { title: "G09" });
    expect(plain.receipt.layerNames).not.toContain("겉옷 · 깃");
    expect(plain.receipt.layerNames).toContain("상의");
  });

  it("작업자 요청은 범례를 받아들이고, 모양이 틀린 범례는 거절한다", () => {
    const request = {
      version: CHARACTER_PSD_WORKER_VERSION, kind: "assemble", requestId: 1, title: "G09", skipped: [],
      passes: [{ id: "garment-regions", width: W, height: H, rgba: new Uint8ClampedArray(W * H * 4) }],
    };
    expect(isCharacterPsdWorkerRequest({ ...request, garmentRegions: LEGEND })).toBe(true);
    expect(isCharacterPsdWorkerRequest({ ...request, garmentRegions: [{ index: 0, mask: "mask-top", label: "x" }] })).toBe(false);
    expect(isCharacterGarmentRegionLegend([{ index: 1, mask: "mask-face", label: "x" }])).toBe(false);
    expect(isCharacterGarmentRegionLegend([...LEGEND, { index: 1, mask: "mask-top", label: "중복" }])).toBe(false);
  });

  it("캡처 대상: 절차형 의상은 색 영역, 원본 의상은 재질 영역 — 부모에 부위가 둘 이상일 때만", () => {
    const material = (region: string) => {
      const m = new THREE.MeshBasicMaterial();
      m.userData.studioVrmGarmentPart = { colorRegion: region };
      return m;
    };
    const garment = new THREE.Mesh(new THREE.BoxGeometry(), [material("body"), material("collar"), material("button")]);
    garment.name = "wardrobe:outer:blazer";
    const shoes = new THREE.Mesh(new THREE.BoxGeometry(), material("sole"));
    shoes.name = "wardrobe:shoes:loafers:leftFoot";
    const root = new THREE.Group();
    const vrm = { scene: root } as unknown as VRM;
    const groups = collectCharacterGarmentRegionGroups(vrm, [garment, shoes]);
    expect(groups.map((group) => [group.mask, group.label])).toEqual([
      ["mask-top", "겉옷 · 몸판"], ["mask-top", "겉옷 · 깃"], ["mask-top", "겉옷 · 단추"],
    ]);
    expect(groups[1]?.targets).toEqual([{ mesh: garment, slots: new Set([1]) }]);
    garment.visible = false;
    expect(collectCharacterGarmentRegionGroups(vrm, [garment, shoes])).toEqual([]);
  });
});
