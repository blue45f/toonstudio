import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { harmonizeStudioVrmPropObject } from "./studio-vrm-custom-part-harmonizer";
import {
  createStudioVrmGarmentMToonMaterial,
  disposeStudioVrmGarmentOwnedMatcap,
  STUDIO_VRM_CUSTOM_PART_MATERIAL_KEY,
} from "./studio-vrm-custom-part-material";
import { applyGarmentRegionMaterial } from "./studio-vrm-garment-region-material";
import { applyVrmCustomColors, repairVrmTexturedNearBlackLitFactors } from "./studio-vrm-poser-utils";
import { applyStudioVrmPropTint } from "./studio-vrm-prop-material";
import { createPropInstance, parseVrmProps, serializeVrmProps } from "./studio-vrm-props";
import {
  buildGarmentParts, createWardrobeEquip, FALLBACK_WARDROBE_METRICS, parseWardrobe,
  serializeWardrobe, type GarmentPart, type WardrobeEquip,
} from "./studio-vrm-wardrobe";

function garment(itemId: string, color: string): WardrobeEquip {
  const equip = createWardrobeEquip(itemId);
  if (!equip) throw new Error(itemId);
  return { ...equip, color };
}

function garmentMaterial(equip: WardrobeEquip, matches: (part: GarmentPart) => boolean) {
  const part = buildGarmentParts(equip.itemId, FALLBACK_WARDROBE_METRICS).find(matches);
  if (!part) throw new Error(equip.itemId);
  const material = createStudioVrmGarmentMToonMaterial(part, "#ffffff", equip.fabricId, null);
  applyGarmentRegionMaterial({ material }, equip, null);
  return material;
}

function color(material: { color: THREE.Color }) {
  return material.color.getHexString();
}

describe("캐릭터와 착용한 의상·소품의 색 분리", () => {
  it("저장한 의상과 머리핀을 다시 입힌 뒤 인물 색을 바꾸거나 초기화해도 부위별 색을 유지한다", () => {
    const saved = serializeWardrobe({
      outer: { ...garment("cardigan", "#d57670"), regions: { button: { color: "#ffe1ac" } } },
      bottom: garment("pants", "#eadbc2"),
      shoes: garment("longboots", "#46593c"),
    });
    const clip = createPropInstance("petalHairClip", "flower");
    if (!clip) throw new Error("동백 머리핀을 찾을 수 없습니다.");
    const props = serializeVrmProps([{ ...clip, color: "#e35161" }]);
    if (!saved || !props) throw new Error("저장할 의상이나 머리핀이 없습니다.");
    const { outer, bottom, shoes } = parseWardrobe(JSON.parse(JSON.stringify(saved)));
    const [pin] = parseVrmProps(JSON.parse(JSON.stringify(props))).items;
    if (!outer || !bottom || !shoes || !pin?.color) throw new Error("의상이나 머리핀이 누락됐습니다.");

    const scene = new THREE.Group();
    const sleeve = garmentMaterial(outer, part => part.bone === "leftUpperArm");
    const button = garmentMaterial(outer, part => part.colorRegion === "button");
    const trouser = garmentMaterial(bottom, part => part.bone === "rightLowerLeg");
    const boot = garmentMaterial(shoes, part => part.bone === "leftFoot");
    const geometry = new THREE.BoxGeometry();
    const cardigan = new THREE.Mesh(geometry, [sleeve, button]);
    cardigan.name = "wardrobe:outer:cardigan";
    const pants = new THREE.Mesh(geometry, trouser);
    pants.name = "wardrobe:bottom:pants";
    const boots = new THREE.Mesh(geometry, boot);
    boots.name = "wardrobe:shoes:longboots:leftFoot";
    const accessory = new THREE.Group();
    accessory.name = `prop:${pin.propId}`;
    const enamel = new THREE.MeshStandardMaterial({ name: "HairClip" });
    enamel.userData.toonspectrum_tintable = true;
    const flower = new THREE.Mesh(geometry, enamel);
    accessory.add(flower);
    scene.add(cardigan, pants, boots, accessory);
    const restoreTint = applyStudioVrmPropTint(accessory, pin.propId, pin.color);
    const restoreMaterial = harmonizeStudioVrmPropObject(accessory, null, { includeOutlines: false });
    const colors = () => [sleeve, button, trouser, boot, flower.material].map(color);
    try {
      const expected = ["d57670", "ffe1ac", "eadbc2", "46593c", "e35161"];
      expect(colors()).toEqual(expected);
      applyVrmCustomColors({ scene }, { body: "#f5d4bc", hair: "#54352e", bottoms: "#eadbc2" });
      expect(colors()).toEqual(expected);
      applyGarmentRegionMaterial({ material: sleeve }, { ...outer, color: "#569a72" }, null);
      applyVrmCustomColors({ scene }, { body: "#ae7453", hair: "#a95420", bottoms: "#829abc" });
      expect(colors()).toEqual(["569a72", ...expected.slice(1)]);
      applyVrmCustomColors({ scene }, {});
      expect(colors()).toEqual(["569a72", ...expected.slice(1)]);
      expect(sleeve.userData.__vrmCustomColorOriginal).toBeUndefined();
    } finally {
      restoreMaterial();
      restoreTint();
      for (const material of [sleeve, button, trouser, boot]) {
        disposeStudioVrmGarmentOwnedMatcap(material);
        material.dispose();
      }
      geometry.dispose();
      enamel.dispose();
    }
  });

  it("같은 메시에서도 피부·눈·헤어·기본 의상만 칠하고 별도 색을 가진 재질은 보존한다", () => {
    const scene = new THREE.Group();
    const native = ["Body_SKIN", "Face_SKIN", "EyeIris", "Hair_Top", "Tops_CLOTH", "Bottoms_CLOTH"]
      .map(name => new THREE.MeshStandardMaterial({ name, color: "#c6ab86" }));
    const [skin, face, eye, hair] = native;
    if (!skin || !face || !eye || !hair) throw new Error("캐릭터 재질이 누락됐습니다.");
    const strands = new THREE.MeshStandardMaterial({ name: "ToonStudioAvatarForgeHair_MToon", vertexColors: true });
    strands.userData[STUDIO_VRM_CUSTOM_PART_MATERIAL_KEY] = { role: "hair" };
    const sleeve = new THREE.MeshStandardMaterial({ name: "wardrobe-mtoon:leftUpperArm", color: "#ab4245" });
    const clip = new THREE.MeshStandardMaterial({ name: "HairClip", color: "#6a9755" });
    sleeve.userData[STUDIO_VRM_CUSTOM_PART_MATERIAL_KEY] = { role: "garment" };
    clip.userData[STUDIO_VRM_CUSTOM_PART_MATERIAL_KEY] = { role: "prop" };
    const attached = [strands, sleeve, clip];
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), [...native, ...attached]);
    mesh.name = "Body";
    scene.add(mesh);
    applyVrmCustomColors({ scene }, { body: "#f5d4bc", hair: "#54352e", tops: "#114477", bottoms: "#447711" });
    expect(native.map(color)).toEqual(["f5d4bc", "f5d4bc", "c6ab86", "54352e", "114477", "447711"]);
    expect(attached.map(color)).toEqual(["ffffff", "ab4245", "6a9755"]);
    applyVrmCustomColors({ scene }, { body: "#ae7453", face: "#6688aa", hair: "#ce744d" });
    expect([skin, face, eye, hair].map(color)).toEqual(["ae7453", "6688aa", "6688aa", "ce744d"]);
    expect(attached.map(color)).toEqual(["ffffff", "ab4245", "6a9755"]);
    applyVrmCustomColors({ scene }, {});
    expect(native.map(color)).toEqual(native.map(() => "c6ab86"));
    expect(attached.map(color)).toEqual(["ffffff", "ab4245", "6a9755"]);
  });

  it("장착 그룹 안의 원본 재질과 따로 표시한 소품은 다음 프레임의 검은 텍스처 보정에서도 제외한다", () => {
    const scene = new THREE.Group();
    const map = new THREE.Texture();
    function dark(parent: THREE.Object3D) {
      const material = new THREE.MeshStandardMaterial({ name: "Body_SKIN", color: "#080a12", map });
      parent.add(new THREE.Mesh(new THREE.BufferGeometry(), material));
      return material;
    }
    const native = dark(scene);
    const clip = dark(scene);
    clip.userData[STUDIO_VRM_CUSTOM_PART_MATERIAL_KEY] = { role: "prop" };
    const nested = ["prop:petalHairClip", "wardrobe:shoes:longboots"].map(name => {
      const root = new THREE.Group();
      root.name = name;
      const child = new THREE.Group();
      root.add(child);
      scene.add(root);
      return dark(child);
    });
    expect(repairVrmTexturedNearBlackLitFactors({ scene })).toBe(1);
    expect(color(native)).toBe("ffffff");
    applyVrmCustomColors({ scene }, { body: "#ebbe9b" });
    expect(repairVrmTexturedNearBlackLitFactors({ scene })).toBe(0);
    for (const item of [clip, ...nested]) {
      expect(color(item)).toBe("080a12");
      expect(item.map).toBe(map);
      expect(item.userData.__vrmCustomColorApplied).toBeUndefined();
    }
    map.dispose();
  });
});
