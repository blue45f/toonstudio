import { BufferGeometry, Color, Float32BufferAttribute, Mesh, MeshBasicMaterial } from "three";
import { describe, expect, it } from "vitest";

import {
  characterSurfaceInkMeshOutlineColor,
  characterSurfaceInkSessionOutlineColor,
  resolveCharacterSurfaceInkColor,
} from "./character-surface-ink-outline-color";

function mtoon(hex: string, brand: "isMToonMaterial" | "isMToonNodeMaterial" = "isMToonMaterial"): MeshBasicMaterial {
  return Object.assign(new MeshBasicMaterial(), { [brand]: true, outlineColorFactor: new Color(hex) });
}

/** 삼각형 둘: 0번은 그룹 0(재질 0), 1번은 그룹 1(재질 1). */
function twoMaterialMesh(materials: MeshBasicMaterial[]): Mesh {
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 1, 0, 1, 0, 1, 1], 3));
  geometry.setIndex([0, 1, 2, 3, 4, 5]);
  geometry.addGroup(0, 3, 0);
  geometry.addGroup(3, 3, 1);
  return new Mesh(geometry, materials);
}

describe("세션 외곽선 색", () => {
  it("툰 재질 동기화와 같은 규칙으로 #rrggbb 만 받고 모델링 보기에서는 쓰지 않는다", () => {
    expect(characterSurfaceInkSessionOutlineColor({ outlineColorHex: "#A1B2C3" })).toBe("#a1b2c3");
    expect(characterSurfaceInkSessionOutlineColor({ outlineColorHex: "  #00ff00\n", shaderMode: "toon" })).toBe("#00ff00");
    expect(characterSurfaceInkSessionOutlineColor({ outlineColorHex: "#00ff00", shaderMode: "modeling" })).toBeNull();
    for (const value of ["#fff", "00ff00", "#00ff0g", "#00ff000", "", null, undefined]) {
      expect(characterSurfaceInkSessionOutlineColor({ outlineColorHex: value })).toBeNull();
    }
    expect(characterSurfaceInkSessionOutlineColor(null)).toBeNull();
    expect(characterSurfaceInkSessionOutlineColor(undefined)).toBeNull();
  });
});

describe("메시 외곽선 색", () => {
  it("획이 놓인 삼각형을 그리는 재질의 외곽선 색을 먼저 읽는다", () => {
    const mesh = twoMaterialMesh([mtoon("#ff0000"), mtoon("#0000ff", "isMToonNodeMaterial")]);
    expect(characterSurfaceInkMeshOutlineColor(mesh, 0)).toBe("#ff0000");
    expect(characterSurfaceInkMeshOutlineColor(mesh, 1)).toBe("#0000ff");
    expect(characterSurfaceInkMeshOutlineColor(mesh)).toBe("#ff0000");
  });

  it("그 재질에 외곽선 색이 없으면 메시의 첫 MToon 재질, MToon 이 없으면 null", () => {
    const mixed = twoMaterialMesh([mtoon("#00ff00"), new MeshBasicMaterial()]);
    expect(characterSurfaceInkMeshOutlineColor(mixed, 1)).toBe("#00ff00");
    // 브랜드 표식이 없으면 outlineColorFactor 가 있어도 MToon 으로 보지 않는다.
    const unbranded = Object.assign(new MeshBasicMaterial(), { outlineColorFactor: new Color("#ffffff") });
    expect(characterSurfaceInkMeshOutlineColor(new Mesh(new BufferGeometry(), unbranded), 0)).toBeNull();
    expect(characterSurfaceInkMeshOutlineColor(new Mesh(new BufferGeometry(), new MeshBasicMaterial()), 0)).toBeNull();
    const notColor = Object.assign(new MeshBasicMaterial(), { isMToonMaterial: true, outlineColorFactor: [1, 0, 0] });
    expect(characterSurfaceInkMeshOutlineColor(new Mesh(new BufferGeometry(), notColor))).toBeNull();
  });
});

describe("획 색 고르기", () => {
  const mesh = new Mesh(new BufferGeometry(), mtoon("#ff0000"));

  it("고정 색 획은 저장된 색 그대로다", () => {
    expect(resolveCharacterSurfaceInkColor({ color: "#111111" }, { mesh, triangleIndex: 0 }, "#00ff00")).toBe("#111111");
    expect(resolveCharacterSurfaceInkColor({ color: "#111111", colorSource: "fixed" }, { mesh, triangleIndex: 0 }, "#00ff00")).toBe("#111111");
  });

  it("외곽선을 따르는 획은 세션 색 → 메시 외곽선 색 → 저장된 색 순서다", () => {
    const style = { color: "#123456", colorSource: "outline" as const };
    expect(resolveCharacterSurfaceInkColor(style, { mesh, triangleIndex: 0 }, "#00ff00")).toBe("#00ff00");
    expect(resolveCharacterSurfaceInkColor(style, { mesh, triangleIndex: 0 }, null)).toBe("#ff0000");
    expect(resolveCharacterSurfaceInkColor(style, { mesh: null, triangleIndex: null }, null)).toBe("#123456");
    expect(resolveCharacterSurfaceInkColor(style, { mesh: new Mesh(), triangleIndex: 0 }, null)).toBe("#123456");
  });
});
