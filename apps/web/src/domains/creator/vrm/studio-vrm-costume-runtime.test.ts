import { readFileSync } from "node:fs";

import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { STUDIO_VRM_CUSTOM_PART_OUTLINE_KEY } from "./studio-vrm-authored-attachment";
import {
  applyStudioVrmCostumeState,
  collectStudioVrmCostumeMeshes,
  listStudioVrmCostumeRegions,
} from "./studio-vrm-costume-runtime";
import { harmonizeStudioVrmPropObject } from "./studio-vrm-custom-part-harmonizer";
import { readStudioVrmPoserImplementationSource } from "./studio-vrm-poser-implementation-source";
import { applyWardrobeSet, createWardrobeEquip, mergeWardrobeCostumeVisibility, WARDROBE_SETS } from "./studio-vrm-wardrobe";

import type { VRM } from "@pixiv/three-vrm";

function createVrm(scene: THREE.Group): VRM {
  return { scene } as VRM;
}

function namedMesh(name: string, materialName: string): THREE.Mesh {
  const material = new THREE.MeshStandardMaterial({ color: "#5577aa" });
  material.name = materialName;
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material);
  mesh.name = name;
  return mesh;
}

/** 원본 아바타: 피부·얼굴은 의상이 아니고 상의·치마·모자는 원본(베이크드) 의상이다. 본은 소품·의상이 붙는 자리다. */
function createCostumedAvatar() {
  const scene = new THREE.Group();
  const tops = namedMesh("Tops", "Tops_Cloth");
  const skirt = namedMesh("Skirt", "Bottoms_Cloth");
  const leftUpperArm = new THREE.Group();
  leftUpperArm.name = "J_Bip_L_UpperArm";
  const head = new THREE.Group();
  head.name = "J_Bip_C_Head";
  scene.add(
    namedMesh("Body", "Body_SKIN"),
    namedMesh("Face", "Face_SKIN"),
    tops,
    skirt,
    namedMesh("Hat", "Accessory_Hat"),
    leftUpperArm,
    head,
  );
  return { vrm: createVrm(scene), tops, skirt, leftUpperArm, head };
}

/** 목록을 비교할 수 있는 값으로 바꾼다(키·이름·슬롯과 메시 식별자). */
function costumeRows(vrm: VRM) {
  return collectStudioVrmCostumeMeshes(vrm).map(({ key, label, slot, mesh }) => ({ key, label, slot, mesh: mesh.uuid }));
}

/**
 * 의사 가운 세트를 실장착한 장면. 스킨 의상은 장면 루트에, 강체 부품은 본에 붙는다(재질 `wardrobe-mtoon:<본·원단>`,
 * 외곽선 셸 `wardrobe:outline`). 이름에 든 "wardrobe" 가 원피스 패턴(robe)에 걸려, 목록에 들어가면 상의·하의
 * 자동 숨김 대상이 된다.
 */
function mountDoctorWardrobe(vrm: VRM, leftUpperArm: THREE.Object3D): THREE.Mesh[] {
  const shirt = namedMesh("wardrobe:top:scrubs", "wardrobe-mtoon:leftUpperArm");
  const pants = namedMesh("wardrobe:bottom:scrubpants", "wardrobe-mtoon:cotton");
  const coat = new THREE.Group();
  coat.name = "wardrobe:outer:labcoat:leftUpperArm";
  const sleeve = namedMesh("", "wardrobe-mtoon:leftUpperArm");
  const sleeveOutline = namedMesh("wardrobe:outline", "wardrobe:outline");
  sleeveOutline.userData[STUDIO_VRM_CUSTOM_PART_OUTLINE_KEY] = true;
  sleeve.add(sleeveOutline);
  coat.add(sleeve);
  leftUpperArm.add(coat);
  vrm.scene.add(shirt, pants);
  return [shirt, pants, sleeve, sleeveOutline];
}

/** 화면과 같이 본 아래에 소품을 붙이고 MToon 통합(외곽선 `<본체 이름 또는 소품 ID>:outline`)을 거친다. */
function mountProp(bone: THREE.Object3D, rootName: string | null, propId: string, body: THREE.Mesh): () => void {
  const root = new THREE.Group();
  if (rootName !== null) root.name = rootName;
  root.add(body);
  bone.add(root);
  const restore = harmonizeStudioVrmPropObject(root, null, { propId });
  return () => {
    restore();
    root.removeFromParent();
  };
}

describe("Studio VRM baked costume runtime", () => {
  it("목폴라를 입으면 개별 목 장식만 가리고 탈의하면 직접 숨긴 상태와 배색을 복원한다", () => {
    const scene = new THREE.Group();
    const cloth = "F00_001_01_AccessoryNeck_01_CLOTH";
    const neck = namedMesh("Bodybaked_5", cloth), hat = namedMesh("Hat", "Accessory_Hat");
    const mixed = namedMesh("Mixed", cloth), pin = namedMesh("Ornament", "AccessoryNeck_01_METAL");
    const withOutline = new THREE.MeshStandardMaterial({ name: cloth + " (Outline)" });
    neck.material = [neck.material, withOutline].flat();
    mixed.material = [mixed.material, new THREE.MeshStandardMaterial({ name: "AccessoryEars" })].flat();
    scene.add(neck, hat, mixed, pin);
    try {
      const entries = collectStudioVrmCostumeMeshes(createVrm(scene));
      expect(entries.filter(entry => entry.neckwear).map(entry => entry.key)).toEqual(["Bodybaked_5"]);
      const sweater = createWardrobeEquip("sweater"), shirt = createWardrobeEquip("shirt");
      if (!sweater || !shirt) throw new Error("상의 프리셋 누락");
      const authored = { hidden: ["Hat"], recolor: { Bodybaked_5: "#936a33" } };
      const covered = mergeWardrobeCostumeVisibility(authored, { top: sweater }, entries, true);
      expect(covered.hidden).toEqual(["Hat", "Bodybaked_5"]);
      expect(mergeWardrobeCostumeVisibility(authored, { top: sweater }, entries, false)).toEqual(authored);
      expect(mergeWardrobeCostumeVisibility(authored, { top: shirt }, entries, true)).toEqual(authored);
      applyStudioVrmCostumeState(entries, covered);
      expect(neck.visible).toBe(false);
      expect(mixed.visible && pin.visible).toBe(true);
      const restored = mergeWardrobeCostumeVisibility(authored, {}, entries, true);
      applyStudioVrmCostumeState(entries, restored);
      expect(neck.visible).toBe(true);
      expect(hat.visible).toBe(false);
      expect(restored.recolor).toEqual({ Bodybaked_5: "#936a33" });
      expect(authored.hidden).toEqual(["Hat"]);
    } finally {
      for (const node of [neck, hat, mixed, pin]) {
        node.geometry.dispose();
        for (const mat of Array.isArray(node.material) ? node.material : [node.material]) mat.dispose();
      }
    }
  });

  it("keeps authored materials on load, then isolates once at the first recolor", () => {
    const scene = new THREE.Group();
    const geometry = new THREE.BoxGeometry();
    const sharedMaterial = new THREE.MeshStandardMaterial({ color: "#336699" });
    sharedMaterial.name = "Jacket";
    const mesh = new THREE.Mesh(geometry, sharedMaterial);
    mesh.name = "Body";
    scene.add(mesh);
    const vrm = createVrm(scene);

    const firstEntries = collectStudioVrmCostumeMeshes(vrm);
    expect(firstEntries).toHaveLength(1);
    expect(firstEntries[0]).toMatchObject({ key: "Body", label: "Body", slot: "outer" });
    expect(mesh.material).toBe(sharedMaterial);

    const secondEntries = collectStudioVrmCostumeMeshes(vrm);
    expect(mesh.material).toBe(sharedMaterial);
    expect(secondEntries[0]?.mesh).toBe(mesh);

    applyStudioVrmCostumeState(secondEntries, {
      hidden: ["Body"],
      recolor: { Body: "#cc3300" },
    });
    const isolatedMaterial = mesh.material as THREE.MeshStandardMaterial;
    expect(mesh.visible).toBe(false);
    expect(isolatedMaterial).not.toBe(sharedMaterial);
    expect(isolatedMaterial.color.getHexString()).not.toBe("336699");
    expect(sharedMaterial.color.getHexString()).toBe("336699");

    applyStudioVrmCostumeState(secondEntries, { hidden: [], recolor: {} });
    expect(mesh.visible).toBe(true);
    expect(isolatedMaterial.color.getHexString()).toBe("336699");

    geometry.dispose();
    isolatedMaterial.dispose();
    sharedMaterial.dispose();
  });

  it("keeps the Poser on the shared non-React runtime without moving rest-pose measurement", () => {
    const poserSource = readStudioVrmPoserImplementationSource();
    const runtimeSource = readFileSync(
      new URL("./studio-vrm-costume-runtime.ts", import.meta.url),
      "utf8",
    );

    expect(poserSource).toContain('from "./studio-vrm-costume-runtime"');
    expect(poserSource).toContain("collectStudioVrmCostumeMeshes(");
    expect(poserSource).toContain("applyStudioVrmCostumeState(");
    const viewport = readFileSync(new URL("./StudioVrmPoserViewport.tsx", import.meta.url), "utf8");
    const shadowDeps = viewport.match(/<StudioVrmDemandShadowController[^>]*sceneDeps=\{\[([^\]]+)\]/u)?.[1];
    expect(shadowDeps).toContain("h.costumeState");
    expect(shadowDeps).toContain("h.wardrobeAutoHide");
    expect(poserSource).not.toMatch(/\b(?:interface|type) CostumeMeshEntry\b/u);
    expect(poserSource).not.toMatch(/\bfunction collectCostumeMeshes\b/u);
    expect(poserSource).not.toMatch(/\bfunction applyCostumeState\b/u);
    expect(runtimeSource).not.toMatch(
      /["'](?:react(?:-dom)?|@react-three\/[^"']+|\.\/StudioVrmPoser)["']/u,
    );
    expect(runtimeSource).not.toContain("StudioVrmPoser");

    const installStart = poserSource.indexOf("function installVrm(");
    // 2026-08-21 의도적 변경: beginModelLoad 가 use-studio-vrm-model-loading.ts 로 옮겨가,
    // installVrm 다음 선언인 handlePoseSelect 를 종료 마커로 쓴다(잘라내는 구간은 동일).
    const installEnd = poserSource.indexOf("function handlePoseSelect(", installStart);
    const installSource = poserSource.slice(installStart, installEnd);
    expect(installStart).toBeGreaterThanOrEqual(0);
    expect(installEnd).toBeGreaterThan(installStart);
    expect(installSource.indexOf("measureVrmWardrobeMetrics(nextVrm)")).toBeLessThan(
      installSource.indexOf("collectStudioVrmCostumeMeshes(nextVrm)"),
    );
    expect(installSource.indexOf("measureVrmPropRigMetrics(nextVrm)")).toBeLessThan(
      installSource.indexOf("collectStudioVrmCostumeMeshes(nextVrm)"),
    );
  });
});

describe("원본 의상 목록은 아바타 자신의 메시만 모은다", () => {
  it("머리 본에 붙인 소품(prop:strawHat·prop:beret)의 본체와 외곽선은 원본 의상·재질 영역이 아니다", () => {
    const { vrm, head } = createCostumedAvatar();
    const bare = costumeRows(vrm);
    const bareRegions = listStudioVrmCostumeRegions(collectStudioVrmCostumeMeshes(vrm)).map(({ key }) => key);
    expect(bare.map(({ key, slot }) => [key, slot])).toEqual([["Tops", "tops"], ["Skirt", "bottoms"], ["Hat", "accessory"]]);
    // Tripo 밀짚모자는 팩 GLB 라 본체 이름이 지워지고 외곽선만 `strawHat:outline` 이다.
    const releaseStrawHat = mountProp(head, "prop:strawHat", "strawHat", namedMesh("", ""));
    // Blender 아틀리에 베레모는 내보내기 이름(`beret:BeretV5_WoolFelt`)이 남는다.
    const releaseBeret = mountProp(head, "prop:beret", "beret", namedMesh("beret:BeretV5_WoolFelt", "BeretV5_WoolFelt"));
    try {
      const propMeshes: string[] = [];
      head.traverse((node) => {
        if (node instanceof THREE.Mesh) propMeshes.push(node.name);
      });
      expect(propMeshes).toEqual(["", "strawHat:outline", "beret:BeretV5_WoolFelt", "beret:BeretV5_WoolFelt:outline"]);
      expect(costumeRows(vrm)).toEqual(bare);
      expect(listStudioVrmCostumeRegions(collectStudioVrmCostumeMeshes(vrm)).map(({ key }) => key)).toEqual(bareRegions);
    } finally {
      releaseStrawHat();
      releaseBeret();
    }
  });

  it("실장착 워드로브 의상(wardrobe:…)과 그 외곽선 셸은 원본 의상 목록에 들어가지 않는다", () => {
    const { vrm, leftUpperArm } = createCostumedAvatar();
    const bare = costumeRows(vrm);
    mountDoctorWardrobe(vrm, leftUpperArm);
    expect(costumeRows(vrm)).toEqual(bare);
  });

  it("포즈 복원 자동 숨김은 원본 상의·치마만 숨기고 실장착 워드로브 의상은 숨기지 않는다", () => {
    const { vrm, tops, skirt, leftUpperArm } = createCostumedAvatar();
    const garments = mountDoctorWardrobe(vrm, leftUpperArm);
    // 포즈 라이브러리 복원은 실장착 워드로브와 같은 부위의 원본 의상을 숨긴다(상의·하의는 원피스까지).
    const doctor = WARDROBE_SETS.find((set) => set.id === "doctor");
    if (!doctor) throw new Error("의사 가운 세트가 없다");
    const entries = collectStudioVrmCostumeMeshes(vrm);
    applyStudioVrmCostumeState(
      entries,
      mergeWardrobeCostumeVisibility({ hidden: [], recolor: {} }, applyWardrobeSet(doctor), entries, true),
    );
    expect([tops.visible, skirt.visible]).toEqual([false, false]);
    expect(garments.map((mesh) => [mesh.name || "(이름 없는 소매)", mesh.visible])).toEqual(
      garments.map((mesh) => [mesh.name || "(이름 없는 소매)", true]),
    );
  });

  it("장면 소품(SceneProp3D)처럼 이름 없는 그룹에 붙은 소품의 외곽선 셸도 원본 의상이 아니다", () => {
    const { vrm, head } = createCostumedAvatar();
    const bare = costumeRows(vrm);
    // 장면 소품은 `prop:` 접두사 없는 그룹으로 본에 붙고 외곽선만 `<소품 ID>:outline` 이다. 지금 장면 소품 ID 는
    // 의상 단어와 겹치지 않지만, 모자처럼 겹치는 ID 가 생겨도 외곽선 셸은 원본 의상이 아니다.
    const release = mountProp(head, null, "sunHat", namedMesh("", ""));
    try {
      expect(costumeRows(vrm)).toEqual(bare);
    } finally {
      release();
    }
  });

  it("원본 아바타의 머리 장식과 셰이퍼 정식 파츠(CanonicalPart:)는 예전처럼 원본 의상으로 모은다", () => {
    const { vrm, head } = createCostumedAvatar();
    // 원본 VRM 의 머리 장식은 머리 본 아래에 있어도 원본 의상이다.
    head.add(namedMesh("Ribbon", "Accessory_Ribbon"));
    // 셰이퍼 정식 파츠는 isStudioVrmCustomPart 로는 「추가 파츠」지만 의상 패널이 다루는 의상이다.
    const canonical = namedMesh("CanonicalPart:Tops", "Tops_Cloth");
    canonical.userData.characterCanonicalPart = true;
    vrm.scene.add(canonical);
    expect(costumeRows(vrm).map(({ key, slot }) => [key, slot])).toEqual([
      ["Tops", "tops"],
      ["Skirt", "bottoms"],
      ["Hat", "accessory"],
      ["Ribbon", "accessory"],
      ["CanonicalPart:Tops", "tops"],
    ]);
  });
});
