import * as THREE from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createStudioVrmGarmentMToonMaterial, disposeStudioVrmGarmentOwnedMatcap } from "./studio-vrm-custom-part-material";
import {
  applyGarmentRegionMaterial,
  primeGarmentPatternImage,
  readGarmentPatternImage,
} from "./studio-vrm-garment-region-material";
import { buildGarmentParts, FALLBACK_WARDROBE_METRICS } from "./studio-vrm-wardrobe";

import type { GarmentPattern } from "../contracts/character-document/character-garment-look";

const pixel = (red: number) => ({ width: 1, height: 1, rgba: new Uint8ClampedArray([red, 21, 34, 255]) });
const fabric = { color: "#2b3a5e", fabricId: "satin" } as const;

function printed(dataUrl: string, rotation = 0): GarmentPattern {
  return {
    kind: "image", colors: [], scale: 1, rotation, offset: [0, 0], projection: "uv", density: 0.5,
    image: { dataUrl, mode: "tile" },
  };
}

function delayedImage() {
  const loaded = vi.fn();
  const pending: { onload?: () => void; onerror?: () => void }[] = [];
  vi.stubGlobal("Image", class {
    naturalWidth = 1;
    naturalHeight = 1;
    onload?: () => void;
    onerror?: () => void;
    set src(url: string) {
      loaded(url);
      pending.push(this);
    }
  });
  vi.stubGlobal("document", {
    createElement: () => ({
      getContext: () => ({ drawImage() {}, getImageData: () => ({ width: 1, height: 1, data: pixel(62).rgba }) }),
    }),
  });
  return { loaded, pending };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("의상 이미지 디코드", () => {
  it("두 배우와 색 조절 직후의 구독자가 같은 이미지를 한 번만 읽고 각각 한 번씩 다시 칠한다", () => {
    const { loaded, pending } = delayedImage();
    const url = "data:image/png;base64,AAAw";
    const retired = vi.fn();
    const current = vi.fn();
    const other = vi.fn();
    for (const refresh of [retired, current, current, other]) expect(readGarmentPatternImage(url, refresh)).toBeNull();
    expect(loaded).toHaveBeenCalledTimes(1);
    pending[0]?.onload?.();
    for (const refresh of [retired, current, other]) expect(refresh).toHaveBeenCalledTimes(1);
    expect(readGarmentPatternImage(url)).toEqual(pixel(62));
  });

  it("이미지 읽기 실패를 모두에게 알리고 무한 재시도하지 않는다", () => {
    const { loaded, pending } = delayedImage();
    const url = "data:image/png;base64,AAAx";
    const first = vi.fn();
    const second = vi.fn();
    readGarmentPatternImage(url, first);
    readGarmentPatternImage(url, second);
    pending[0]?.onerror?.();
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
    expect(readGarmentPatternImage(url, second)).toBeNull();
    expect(loaded).toHaveBeenCalledTimes(1);
  });

  it("디코드 도중에 확보한 픽셀을 늦게 도착한 응답으로 덮지 않는다", () => {
    const { pending } = delayedImage();
    const url = "data:image/png;base64,AAAy";
    const repaint = vi.fn();
    readGarmentPatternImage(url, repaint);
    primeGarmentPatternImage(url, pixel(117));
    expect(repaint).toHaveBeenCalledTimes(1);
    pending[0]?.onload?.();
    expect(readGarmentPatternImage(url)).toEqual(pixel(117));
    expect(repaint).toHaveBeenCalledTimes(1);
  });

  it("최근에 다시 쓴 이미지는 남기고 오래된 디코드 결과를 정리한다", () => {
    const { loaded, pending } = delayedImage();
    const active = "data:image/png;base64,AAAz";
    primeGarmentPatternImage(active, pixel(7));
    for (let i = 0; i < 100; i += 1) {
      primeGarmentPatternImage(`data:image/png;base64,${String(i).padStart(4, "0")}`, pixel(i));
      expect(readGarmentPatternImage(active)).toEqual(pixel(7));
    }
    expect(readGarmentPatternImage("data:image/png;base64,0000")).toBeNull();
    expect(loaded).toHaveBeenCalledTimes(1);
    pending[0]?.onerror?.();
  });
});

describe("의상 조절 중 재질 갱신", () => {
  it("끝과 길이가 같은 이미지도 픽셀이 다르면 교체하고 사용자의 원본은 재질에 남기지 않는다", () => {
    const material = createStudioVrmGarmentMToonMaterial(null, fabric.color, fabric.fabricId, null);
    const cloth = (url: string) => ({ ...fabric, regions: { body: { pattern: printed(url) } } });
    const tail = "A".repeat(56);
    const url = "data:image/png;base64,AAAA" + tail;
    const another = "data:image/png;base64,BAAA" + tail;
    primeGarmentPatternImage(url, pixel(240));
    primeGarmentPatternImage(another, pixel(85));
    try {
      applyGarmentRegionMaterial({ material }, cloth(url), null);
      const prior = material.map;
      if (!(prior instanceof THREE.DataTexture)) throw new Error("첫 이미지 무늬 누락");
      const dispose = vi.spyOn(prior, "dispose");
      applyGarmentRegionMaterial({ material }, cloth(another), null);
      const current = material.map;
      if (!(current instanceof THREE.DataTexture)) throw new Error("교체할 이미지 무늬 누락");
      expect(current.image.data?.[0]).toBe(85);
      expect(dispose).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(current.userData)).not.toContain(another);
    } finally {
      disposeStudioVrmGarmentOwnedMatcap(material);
      material.dispose();
    }
  });

  it("무늬를 돌리면 타일을 다시 그리지 않고 밝은 면과 그늘의 UV만 바꾼다", () => {
    const material = createStudioVrmGarmentMToonMaterial(null, fabric.color, fabric.fabricId, null);
    const url = "data:image/png;base64,AABb";
    let reads = 0;
    const source = pixel(211);
    primeGarmentPatternImage(url, { ...source, get rgba() { reads += 1; return source.rgba; } });
    try {
      const paint = (degrees: number) => applyGarmentRegionMaterial({ material },
        { ...fabric, regions: { body: { pattern: printed(url, degrees) } } }, null);
      paint(0);
      const start = { reads, version: material.version };
      const texture = material.map;
      if (!(texture instanceof THREE.DataTexture)) throw new Error("이미지 무늬 누락");
      material.uniformsNeedUpdate = false;
      paint(25);
      paint(90);
      expect(reads).toBe(start.reads);
      expect(material.version).toBe(start.version);
      expect(material.uniformsNeedUpdate).toBe(true);
      expect(material.map).toBe(texture);
      expect(material.shadeMultiplyTexture).toBe(texture);
      expect(texture.rotation).toBeCloseTo(Math.PI / 2);
      expect(texture.matrix.elements[0]).toBeCloseTo(0);
      expect(material.uniforms.mapUvTransform?.value).toEqual(texture.matrix);
      expect(material.uniforms.shadeMultiplyTextureUvTransform?.value).toEqual(texture.matrix);
      applyGarmentRegionMaterial({ material }, fabric, null);
      expect(material.version).toBeGreaterThan(start.version);
    } finally {
      disposeStudioVrmGarmentOwnedMatcap(material);
      material.dispose();
    }
  });

  it("색을 50회 고르는 동안 정점을 훑거나 광택 맵과 셰이더를 교체하지 않는다", () => {
    const part = buildGarmentParts("shirt", FALLBACK_WARDROBE_METRICS).find(entry => entry.colorRegion === "body");
    if (!part) throw new Error("셔츠 몸판 누락");
    const material = createStudioVrmGarmentMToonMaterial(part, fabric.color, fabric.fabricId, null);
    const geometry = new THREE.BoxGeometry();
    if (!material.matcapTexture || !geometry.index) throw new Error("광택 맵 또는 상자 인덱스 누락");
    const matcap = material.matcapTexture;
    const dispose = vi.spyOn(matcap, "dispose");
    const read = vi.spyOn(geometry.index, "getX");
    try {
      const version = material.version;
      material.uniformsNeedUpdate = false;
      for (let i = 0; i < 50; i += 1) {
        applyGarmentRegionMaterial({ material, geometry }, { ...fabric, color: "#" + (0x112200 + i).toString(16) }, null);
      }
      expect(material.color.getHexString()).toBe("112231");
      expect(read).not.toHaveBeenCalled();
      expect(material.version).toBe(version);
      expect(material.uniformsNeedUpdate).toBe(true);
      expect(material.matcapTexture).toBe(matcap);
      expect(dispose).not.toHaveBeenCalled();
      applyGarmentRegionMaterial({ material, geometry }, { ...fabric, fabricId: "cotton" }, null);
      expect(material.matcapTexture).toBeNull();
      expect(dispose).toHaveBeenCalledTimes(1);
      expect(material.version).toBeGreaterThan(version);
    } finally {
      disposeStudioVrmGarmentOwnedMatcap(material);
      geometry.dispose();
      material.dispose();
    }
  });
});
