import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { createStudioVrmGarmentMToonMaterial, disposeStudioVrmGarmentOwnedMatcap } from "./studio-vrm-custom-part-material";
import { generateGarmentPatternTile } from "./studio-vrm-garment-pattern";
import {
  applyGarmentRegionMaterial,
  garmentMaterialVertexIndices,
  primeGarmentPatternImage,
  setGarmentBoxUv,
} from "./studio-vrm-garment-region-material";
import { FALLBACK_WARDROBE_METRICS, buildGarmentParts, createWardrobeEquip, type WardrobeEquip } from "./studio-vrm-wardrobe";
import { applyWardrobeRegionStyle } from "./studio-vrm-wardrobe-regions";

import type { GarmentPattern } from "../contracts/character-document/character-garment-look";
import type { MToonMaterial } from "@pixiv/three-vrm";

const TARTAN: GarmentPattern = { kind: "tartan", colors: ["#b91c1c", "#14532d"], scale: 1, rotation: 0, offset: [0, 0], projection: "auto", density: 0.5 };

function shirtMaterials(equip: WardrobeEquip) {
  const parts = buildGarmentParts("shirt", FALLBACK_WARDROBE_METRICS, 1);
  const materials = parts.map((part) => createStudioVrmGarmentMToonMaterial(part, "#cccccc", equip.fabricId, null));
  for (const material of materials) applyGarmentRegionMaterial({ material }, equip, null);
  return { parts, materials };
}

function snapshot(material: MToonMaterial) {
  return {
    color: material.color.getHexString(),
    shade: material.shadeColorFactor.getHexString(),
    toony: material.shadingToonyFactor,
    shift: material.shadingShiftFactor,
    map: material.map,
    shadeMap: material.shadeMultiplyTexture,
  };
}

function shirtEquip(): WardrobeEquip {
  const equip = createWardrobeEquip("shirt");
  if (!equip) throw new Error("shirt");
  return { ...equip, color: "#2b3a5e" };
}

describe("G09 영역 색 · 무늬 재질 적용", () => {
  it("영역 색은 그 영역 조각의 재질만 바꾼다", () => {
    const base = shirtEquip();
    const { parts, materials } = shirtMaterials(base);
    const before = materials.map(snapshot);
    const collared = applyWardrobeRegionStyle({ top: base }, { slot: "top", region: "collar" }, { color: "#ff0000" }).top!;
    for (const material of materials) applyGarmentRegionMaterial({ material }, collared, null);
    const after = materials.map(snapshot);
    parts.forEach((part, index) => {
      if (part.colorRegion === "collar") expect(after[index]!.color).toBe("ff0000");
      else expect(after[index], `${part.colorRegion} ${index}`).toEqual(before[index]);
    });
    // 셔츠 앞여밈(디자인색 장식선)은 옷 색이 아니라 디자인색 그대로다.
    const trim = parts.findIndex((part) => part.colorRegion === "trim");
    expect(after[trim]!.color).toBe("d8dce4");
  });

  it("무늬는 기본색 · 음영 곱 텍스처에만 들어가고 셀 경계 값은 그대로다(그 영역 텍셀만 바뀐다)", () => {
    const base = shirtEquip();
    const { parts, materials } = shirtMaterials(base);
    const before = materials.map(snapshot);
    const patterned = applyWardrobeRegionStyle({ top: base }, { slot: "top", region: "body" }, { pattern: TARTAN }).top!;
    for (const material of materials) applyGarmentRegionMaterial({ material }, patterned, null);
    const expected = generateGarmentPatternTile(TARTAN, "#2b3a5e");
    parts.forEach((part, index) => {
      const material = materials[index]!;
      if (part.colorRegion !== "body") {
        expect(snapshot(material)).toEqual(before[index]);
        return;
      }
      expect(material.map).toBeInstanceOf(THREE.DataTexture);
      expect(material.shadeMultiplyTexture).toBe(material.map);
      expect(material.color.getHexString()).toBe("ffffff");
      expect(material.shadingToonyFactor).toBe(before[index]!.toony);
      expect(material.shadingShiftFactor).toBe(before[index]!.shift);
      expect(Array.from((material.map as THREE.DataTexture).image.data as Uint8Array)).toEqual(Array.from(expected.rgba));
      // 반복 횟수가 MToon 유니폼까지 간다(의상 재질은 VRM update() 를 거치지 않는다).
      const repeat = (material.map as THREE.Texture).repeat;
      expect(repeat.x).toBeGreaterThan(2);
      const uniforms = material.uniforms as unknown as Record<string, { value: THREE.Matrix3 }>;
      expect(uniforms.mapUvTransform!.value.elements[0]).toBeCloseTo(repeat.x, 5);
      expect(uniforms.shadeMultiplyTextureUvTransform!.value.elements[4]).toBeCloseTo(repeat.y, 5);
      // 음영 색은 영역 색의 음영 ÷ 영역 색 — 밝은 면은 무늬, 어두운 면은 무늬 × 같은 비율.
      const shadeBefore = new THREE.Color(`#${before[index]!.shade}`);
      const baseColor = new THREE.Color("#2b3a5e");
      // 스냅숏은 8비트 HEX 로 반올림돼 있으므로 그 오차(어두운 채널에서 약 1%)만큼 허용한다.
      expect(Math.abs(material.shadeColorFactor.r - shadeBefore.r / baseColor.r)).toBeLessThan(0.02);
    });
    // 무늬를 지우면 텍스처를 정리하고 원래 재질로 돌아간다.
    const cleared = applyWardrobeRegionStyle({ top: patterned }, { slot: "top", region: "body" }, { pattern: null }).top!;
    for (const material of materials) applyGarmentRegionMaterial({ material }, cleared, null);
    expect(materials.map(snapshot)).toEqual(before);
    materials.forEach((material) => disposeStudioVrmGarmentOwnedMatcap(material));
  });

  it("사용자 이미지 무늬는 디코드가 끝난 뒤 입혀진다", () => {
    const dataUrl = "data:image/png;base64,AAAA";
    const base = shirtEquip();
    const { parts, materials } = shirtMaterials(base);
    const withImage = applyWardrobeRegionStyle({ top: base }, { slot: "top", region: "body" },
      { pattern: { ...TARTAN, kind: "image", colors: [], image: { dataUrl, mode: "tile" } } }).top!;
    const body = parts.findIndex((part) => part.colorRegion === "body");
    primeGarmentPatternImage(dataUrl, { width: 1, height: 1, rgba: new Uint8ClampedArray([10, 20, 30, 255]) });
    const result = applyGarmentRegionMaterial({ material: materials[body]! }, withImage, null);
    expect(result).toEqual({ patterned: true, pendingImage: false });
    expect(Array.from(((materials[body]!.map as THREE.DataTexture).image.data as Uint8Array).subarray(0, 4))).toEqual([10, 20, 30, 255]);
  });
});

describe("G09 삼평면(박스) UV", () => {
  function twoGroupGeometry(): THREE.BufferGeometry {
    const box = new THREE.BoxGeometry(0.2, 0.3, 0.1).toNonIndexed();
    const count = box.getAttribute("position").count;
    box.clearGroups();
    box.addGroup(0, count / 2, 0);
    box.addGroup(count / 2, count / 2, 1);
    return box;
  }

  it("고른 재질 번호의 정점 UV 만 바꾸고, 끄면 원래 UV 로 되돌린다", () => {
    const geometry = twoGroupGeometry();
    const original = Float32Array.from(geometry.getAttribute("uv").array as Float32Array);
    const second = garmentMaterialVertexIndices(geometry, 1);
    expect(second.length).toBe(geometry.getAttribute("position").count / 2);
    expect(setGarmentBoxUv(geometry, second, true)).toBe(true);
    const uv = geometry.getAttribute("uv").array as Float32Array;
    const firstHalf = second[0]! * 2;
    expect(Array.from(uv.subarray(0, firstHalf))).toEqual(Array.from(original.subarray(0, firstHalf)));
    expect(Array.from(uv.subarray(firstHalf))).not.toEqual(Array.from(original.subarray(firstHalf)));
    // 박스 투영 좌표는 위치(미터)다: +X 면 정점의 UV = (z, y).
    const position = geometry.getAttribute("position");
    const normal = geometry.getAttribute("normal");
    for (const vertex of second) {
      if (Math.abs(normal.getX(vertex)) > 0.9) expect([uv[vertex * 2], uv[vertex * 2 + 1]]).toEqual([position.getZ(vertex), position.getY(vertex)]);
    }
    expect(setGarmentBoxUv(geometry, second, true)).toBe(false);
    expect(setGarmentBoxUv(geometry, second, false)).toBe(true);
    expect(Array.from(geometry.getAttribute("uv").array as Float32Array)).toEqual(Array.from(original));
  });

  it("삼평면이 필요한 조각(상자 주머니)에 무늬를 주면 그 조각 UV 만 박스 투영이 된다", () => {
    const parts = buildGarmentParts("labcoat", FALLBACK_WARDROBE_METRICS, 1);
    const pocketIndex = parts.findIndex((part) => part.colorRegion === "pocket");
    const geometry = twoGroupGeometry();
    const original = Float32Array.from(geometry.getAttribute("uv").array as Float32Array);
    const equip = createWardrobeEquip("labcoat")!;
    const material = createStudioVrmGarmentMToonMaterial(parts[pocketIndex]!, equip.color, equip.fabricId, null);
    const patterned = applyWardrobeRegionStyle({ outer: equip }, { slot: "outer", region: "pocket" }, { pattern: { ...TARTAN, kind: "dots", colors: ["#ffffff"] } }).outer!;
    applyGarmentRegionMaterial({ material, geometry, materialIndex: 1 }, patterned, null);
    expect(geometry.getAttribute("uv").array).not.toEqual(original);
    applyGarmentRegionMaterial({ material, geometry, materialIndex: 1 }, equip, null);
    expect(Array.from(geometry.getAttribute("uv").array as Float32Array)).toEqual(Array.from(original));
  });
});

it.each(["cotton", "knit"] as const)("%s는 어두운 색을 골라도 옷 가장자리가 흰색으로 뜨지 않는다", fabric => {
  const color = new THREE.Color("#172034");
  const part = buildGarmentParts("shirt", FALLBACK_WARDROBE_METRICS)[0]!;
  const material = createStudioVrmGarmentMToonMaterial(part, "#172034", fabric, null);
  try {
    const rim = material.parametricRimColorFactor;
    expect(material.color.equals(color)).toBe(true);
    expect(Math.max(rim.r, rim.g, rim.b)).toBeLessThan(0.035);
    expect(material.parametricRimLiftFactor).toBeLessThanOrEqual(0.02);
    expect(rim.b).toBeGreaterThan(rim.r);
  } finally {
    material.dispose();
  }
});
