import { normalizedDataOrNull } from "@toonstudio/contracts/studio-vrm-scene-fields";
import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { parseCostumeState, serializeCostume, type CostumeState } from "./studio-vrm-costume";
import { applyCostumeRegionStyle, costumeRegionColor, costumeRegionLabel } from "./studio-vrm-costume-regions";
import { applyStudioVrmCostumeState, collectStudioVrmCostumeMeshes, listStudioVrmCostumeRegions } from "./studio-vrm-costume-runtime";
import { pickGarmentRegion, resolveGarmentRegionIntersection } from "./studio-vrm-garment-region-pick";
import { STUDIO_VRM_CUSTOM_PART_OUTLINE_KEY } from "./studio-vrm-authored-attachment";

import type { VRM } from "@pixiv/three-vrm";

function costumeScene() {
  const outer = new THREE.MeshStandardMaterial({ color: "#2b3a5e", name: "Tops_Outer" });
  const inner = new THREE.MeshStandardMaterial({ color: "#2b3a5e", name: "Tops_Inner" });
  const ribbon = new THREE.MeshStandardMaterial({ color: "#d8475e", name: "Tops_Ribbon" });
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const shirt = new THREE.Mesh<THREE.BufferGeometry, THREE.Material[]>(geometry, [outer, inner, ribbon]);
  shirt.name = "Cloth_Top";
  const root = new THREE.Group();
  root.add(shirt);
  const vrm = { scene: root } as unknown as VRM;
  return { vrm, shirt, outer, inner, ribbon };
}

describe("G09 원본 의상 재질 영역", () => {
  it("메시의 재질마다 영역을 만들고 재질 이름을 기본 이름으로 쓴다", () => {
    const { vrm } = costumeScene();
    const regions = listStudioVrmCostumeRegions(collectStudioVrmCostumeMeshes(vrm));
    expect(regions.map((region) => [region.key, region.defaultLabel, region.baseHex])).toEqual([
      ["Cloth_Top#m0", "Tops_Outer", "#2b3a5e"],
      ["Cloth_Top#m1", "Tops_Inner", "#2b3a5e"],
      ["Cloth_Top#m2", "Tops_Ribbon", "#d8475e"],
    ]);
  });

  it("MToon 외곽선 재질은 영역으로 내놓지 않는다", () => {
    const { vrm, shirt } = costumeScene();
    const outline = new THREE.MeshStandardMaterial({ name: "Tops_Outer (Outline)" }) as THREE.MeshStandardMaterial & { isOutline: boolean };
    outline.isOutline = true;
    shirt.material = [...shirt.material, outline];
    expect(listStudioVrmCostumeRegions(collectStudioVrmCostumeMeshes(vrm)).map((region) => region.key)).not.toContain("Cloth_Top#m3");
  });

  it("영역 색은 그 재질만 바꾸고, 같은 색 영역 함께 바꾸기는 같은 실효 색 영역만 바꾼다", () => {
    const { vrm, outer, inner, ribbon } = costumeScene();
    const entries = collectStudioVrmCostumeMeshes(vrm);
    const regions = listStudioVrmCostumeRegions(entries);
    const empty: CostumeState = { hidden: [], recolor: {} };
    const alone = applyCostumeRegionStyle(empty, regions, "Cloth_Top#m1", { color: "#ff0000" });
    applyStudioVrmCostumeState(entries, alone);
    const [m0, m1, m2] = (entries[0]!.mesh.material as THREE.MeshStandardMaterial[]);
    expect(m0!.color.getHexString()).toBe(outer.color.getHexString());
    expect(m1!.color.getHexString()).not.toBe(inner.color.getHexString());
    expect(m2!.color.getHexString()).toBe(ribbon.color.getHexString());

    const together = applyCostumeRegionStyle(empty, regions, "Cloth_Top#m1", { color: "#00ff00" }, { matchSameColor: true });
    expect(Object.keys(together.regions ?? {}).sort()).toEqual(["Cloth_Top#m0", "Cloth_Top#m1"]);
    expect(costumeRegionColor(together, regions[2]!)).toBe("#d8475e");
  });

  it("이름 바꾸기와 기본값 되돌리기, 문서 왕복(추가형 필드)", () => {
    const { vrm } = costumeScene();
    const regions = listStudioVrmCostumeRegions(collectStudioVrmCostumeMeshes(vrm));
    let state: CostumeState = { hidden: [], recolor: { Cloth_Top: "#111111" } };
    state = applyCostumeRegionStyle(state, regions, "Cloth_Top#m2", { label: "  넥  리본 " });
    expect(costumeRegionLabel(state, regions[2]!)).toBe("넥 리본");
    expect(costumeRegionColor(state, regions[0]!)).toBe("#111111");
    const reparsed = parseCostumeState(JSON.parse(JSON.stringify(serializeCostume(state))));
    expect(reparsed).toEqual(state);
    // 장면 문서 정규 데이터는 `#` 가 든 객체 키를 거절한다 — 영역은 배열로 직렬화해 의상 상태 전체가 버려지지 않는다.
    const canonical = normalizedDataOrNull(JSON.parse(JSON.stringify(serializeCostume(state))));
    expect(canonical).not.toBeNull();
    expect(parseCostumeState(canonical)).toEqual(state);
    expect(parseCostumeState({ hidden: [], recolor: {} })).toEqual({ hidden: [], recolor: {} });
    const cleared = applyCostumeRegionStyle(state, regions, "Cloth_Top#m2", { label: null });
    expect(cleared.regions).toBeUndefined();
  });
});

describe("G09 뷰포트 영역 고르기", () => {
  it("절차형 의상: 맞은 면의 재질 번호 → 조각의 색 영역, 원본 의상: 메시 키 + 재질 번호", () => {
    const collar = new THREE.MeshBasicMaterial();
    collar.userData.studioVrmGarmentPart = { colorRegion: "collar" };
    const body = new THREE.MeshBasicMaterial();
    body.userData.studioVrmGarmentPart = { colorRegion: "body" };
    const garment = new THREE.Mesh(new THREE.BoxGeometry(), [body, collar]);
    garment.name = "wardrobe:top:shirt";
    expect(resolveGarmentRegionIntersection({ object: garment, face: { a: 0, b: 1, c: 2, normal: new THREE.Vector3(), materialIndex: 1 } }, new Map()))
      .toEqual({ kind: "wardrobe", slot: "top", region: "collar" });
    const { shirt } = costumeScene();
    expect(resolveGarmentRegionIntersection({ object: shirt, face: { a: 0, b: 1, c: 2, normal: new THREE.Vector3(), materialIndex: 2 } }, new Map([[shirt, "Cloth_Top"]])))
      .toEqual({ kind: "costume", key: "Cloth_Top#m2" });
    const skin = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    expect(resolveGarmentRegionIntersection({ object: skin, face: null }, new Map())).toBeNull();
  });

  it("광선은 맨 앞 표면만 본다 — 외곽선 껍데기 · 숨긴 메시는 건너뛰고 피부가 앞이면 고르지 않는다", () => {
    const root = new THREE.Group();
    const garmentMaterial = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    garmentMaterial.userData.studioVrmGarmentPart = { colorRegion: "sleeve" };
    const garment = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), garmentMaterial);
    garment.name = "wardrobe:outer:blazer:leftUpperArm";
    const hull = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    hull.userData[STUDIO_VRM_CUSTOM_PART_OUTLINE_KEY] = true;
    hull.position.z = 0.5;
    const hidden = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    hidden.position.z = 0.4;
    hidden.visible = false;
    root.add(garment, hull, hidden);
    const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
    camera.position.set(0, 0, 5);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld(true);
    root.updateMatrixWorld(true);
    expect(pickGarmentRegion(root, camera, { x: 0, y: 0 }, new Map())).toEqual({ kind: "wardrobe", slot: "outer", region: "sleeve" });
    const skin = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    skin.position.z = 1;
    root.add(skin);
    root.updateMatrixWorld(true);
    expect(pickGarmentRegion(root, camera, { x: 0, y: 0 }, new Map())).toBeNull();
  });
});
