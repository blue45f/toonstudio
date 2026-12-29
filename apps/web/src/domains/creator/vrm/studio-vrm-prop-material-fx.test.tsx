// @vitest-environment jsdom

import { MToonMaterial, type VRM } from "@pixiv/three-vrm";
import { act, cleanup, renderHook } from "@testing-library/react";
import * as THREE from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createAuthoringPoseVrm } from "../character-platform/runtime/__fixtures__/character-authoring-vrm";
import { StudioVrmPropAttachment } from "./StudioVrmWardrobePropsProjection";
import { restoreVrmShadeColor, syncVrmSkinToneShade } from "./studio-vrm-custom-color-target";
import { applyStudioVrmMtoonControlsToVrm, sampleStudioVrmBodyMtoonProfile } from "./studio-vrm-custom-part-material";
import { DEFAULT_STUDIO_VRM_MTOON_CONTROLS } from "./studio-vrm-mtoon-controls";
import { applyVrmCustomColors, applyVrmMaterialFx, DEFAULT_VRM_MATERIAL_FX } from "./studio-vrm-poser-utils";
import type { StudioVrmPropAssetLease } from "./studio-vrm-prop-asset-runtime";
import { DEFAULT_VRM_PROP_RIG_METRICS } from "./studio-vrm-prop-rig";
import { createPropInstance, propDefById } from "./studio-vrm-props";

const acquire = vi.hoisted(() => vi.fn());
vi.mock("@react-three/fiber", async original => ({
  ...await original<typeof import("@react-three/fiber")>(), useFrame: () => undefined,
  // 실제 재질·지오메트리를 검증하지만 WebGL Canvas를 만들지 않는 단위 fixture다.
  useThree: (selector: (state: { gl: undefined }) => unknown) => selector({ gl: undefined }),
}));
vi.mock(import("./studio-vrm-prop-asset-runtime"), async original => ({
  ...await original(), acquireStudioVrmPropAsset: acquire,
}));

const lighting = {
  shadeColor: "#6256b4", outlineColor: "#175bd4", rimColor: "#f3a185", rimIntensity: 0.79,
  emissiveColor: "#cd4811", emissiveIntensity: 0.68,
};

const resources = new Set<THREE.Material | THREE.BufferGeometry>();
afterEach(() => {
  cleanup();
  acquire.mockReset();
  for (const resource of resources) resource.dispose();
  resources.clear();
});

function actor(skin?: string) {
  const vrm = createAuthoringPoseVrm();
  const material = new MToonMaterial({
    shadeColorFactor: new THREE.Color("#a6babe"), outlineColorFactor: new THREE.Color("#241d35"),
    outlineWidthMode: "worldCoordinates", outlineWidthFactor: 0.0015,
    parametricRimColorFactor: new THREE.Color("#bfe7d9"), rimLightingMixFactor: 0.25,
  });
  material.name = "Face_Skin";
  if (skin) syncVrmSkinToneShade(material, material.name, skin);
  const body = new THREE.Mesh(new THREE.BoxGeometry(), material);
  resources.add(material).add(body.geometry);
  vrm.scene.add(body);
  return vrm;
}

function asset() {
  const geometry = new THREE.BoxGeometry();
  const material = new THREE.MeshStandardMaterial({ color: "#d6e8ee", emissive: "#162026", emissiveIntensity: 0.14 });
  material.userData.toonspectrum_tintable = true;
  resources.add(material).add(geometry);
  const root = new THREE.Group();
  root.add(new THREE.Mesh(geometry, material), new THREE.Mesh(geometry, material));
  root.children[1].position.x = 1;
  return { root, material, geometry };
}

function attach(vrm: VRM, id: string, root: THREE.Group, color = "#842a63") {
  const item = createPropInstance(id);
  const source = propDefById(id)?.geometrySource;
  if (!item || source?.kind !== "gltf") throw new Error("장착할 GLB 소품이 없습니다.");
  const pending = Promise.withResolvers<StudioVrmPropAssetLease>();
  const release = vi.fn();
  const object = root.clone(true);
  acquire.mockReturnValueOnce(pending.promise);
  const view = renderHook((props: { vrm: VRM; color: string }) => StudioVrmPropAttachment({
    vrm: props.vrm, instance: { ...item, color: props.color }, metrics: DEFAULT_VRM_PROP_RIG_METRICS,
  }), { initialProps: { vrm, color } });
  return {
    ...view, object, release,
    finish: () => act(async () => { pending.resolve({ object, release, released: false, source }); }),
  };
}

function surface(object: THREE.Group): { body: MToonMaterial; outline: MToonMaterial; geometry: THREE.BufferGeometry } {
  const body = object.children[0], outline = body?.children[0];
  if (!(body instanceof THREE.Mesh) || !(body.material instanceof MToonMaterial) || !(body.geometry instanceof THREE.BufferGeometry)
    || !(outline instanceof THREE.Mesh) || !(outline.material instanceof MToonMaterial)) {
    throw new Error("소품 본체와 외곽선 재질을 확인할 수 없습니다.");
  }
  return { body: body.material, outline: outline.material, geometry: body.geometry };
}

function expectOriginalParts(object: THREE.Group, source: ReturnType<typeof asset>) {
  expect(object.children).toHaveLength(2);
  for (const part of object.children) {
    if (!(part instanceof THREE.Mesh)) throw new Error("원래 소품 부품이 없습니다.");
    expect(part.material).toBe(source.material);
    expect(part.geometry).toBe(source.geometry);
    expect(part.children).toHaveLength(0);
  }
}

function paint({ body, outline }: ReturnType<typeof surface>) {
  return [body, outline].map(material => ({
    color: material.color.getHexString(), shade: material.shadeColorFactor.getHexString(),
    outline: material.outlineColorFactor.getHexString(), width: material.outlineWidthFactor,
    rim: material.parametricRimColorFactor.getHexString(), mix: material.rimLightingMixFactor,
    glow: material.emissive.getHexString(), intensity: material.emissiveIntensity,
  }));
}

describe("스마트 소품의 재질 효과", () => {
  it.each(["book", "mug", "glasses", "petalHairClip"])("%s 로딩 중 바꾼 효과와 개별 색을 원래 명암과 구분한다", async id => {
    const vrm = actor(), other = actor(), source = asset();
    const reference = attach(other, id, source.root);
    await reference.finish();
    const initial = paint(surface(reference.object));
    const held = attach(vrm, id, source.root);
    new THREE.Scene().add(vrm.scene, other.scene, held.object, reference.object);
    applyVrmMaterialFx(vrm, { ...lighting, emissiveColor: "#0000ff" });
    applyVrmMaterialFx(vrm, lighting);
    await held.finish();
    expect(held.object.children).toHaveLength(id === "petalHairClip" ? 2 : 1);
    const active = surface(held.object);
    const traverse = vi.spyOn(held.object, "traverse");
    for (let i = 0; i < 2; i++) {
      const [body, outline] = paint(active);
      expect(body).toMatchObject({
        color: "842a63", shade: "6256b4", outline: "175bd4", rim: "f3a185", mix: 0.79, glow: "cd4811", intensity: 0.68,
      });
      expect(outline.outline).toBe("175bd4");
      expect(outline.glow).toBe(initial[1].glow);
      expect(paint(surface(reference.object))).toEqual(initial);
      applyVrmMaterialFx(vrm, DEFAULT_VRM_MATERIAL_FX);
      expect(paint(active)).toEqual(initial);
      applyVrmMaterialFx(vrm, lighting);
    }
    expect(traverse).not.toHaveBeenCalled();
    expect(source.material.color.getHexString()).toBe("d6e8ee");
    expect(source.material.emissive.getHexString()).toBe("162026");
    expect(source.root.children).toHaveLength(2);
  });

  it("피부색을 바꾼 뒤 효과를 켠 상태에서 도착해도 소품의 기본 명암은 같다", async () => {
    const early = actor("#cd7153"), late = actor("#cd7153"), source = asset();
    const base = (vrm: VRM) => sampleStudioVrmBodyMtoonProfile(vrm, undefined, true).shadeTintHex;
    const initial = base(early);
    expect(initial).not.toEqual(base(actor()));
    const before = attach(early, "book", source.root);
    await before.finish();
    applyVrmMaterialFx(late, lighting);
    const held = attach(late, "book", source.root);
    await held.finish();
    expect(base(late)).toBe(initial);
    expect(sampleStudioVrmBodyMtoonProfile(late).shadeTintHex).not.toBe(initial);
    expect(paint(surface(held.object))[0].shade).toBe("6256b4");
    applyVrmMaterialFx(late, DEFAULT_VRM_MATERIAL_FX);
    expect(base(late)).toBe(initial);
    expect(paint(surface(held.object))).toEqual(paint(surface(before.object)));
  });

  it.each(["피부색", "그림자 효과"])("%s 먼저 바꿔도 장착한 소품과 다시 연 소품의 명암이 같다", async first => {
    const vrm = actor(), reopened = actor(), source = asset();
    const held = attach(vrm, "book", source.root);
    await held.finish();
    const active = surface(held.object), initial = paint(active);
    const skin = { body: "#cd7153" };
    applyVrmCustomColors(reopened, skin);
    const reference = attach(reopened, "book", source.root);
    await reference.finish();
    const expected = paint(surface(reference.object));
    expect(expected[0].shade).not.toBe(initial[0].shade);
    expect(expected[1].shade).toBe(expected[0].shade);

    if (first === "그림자 효과") applyVrmMaterialFx(vrm, lighting);
    applyVrmCustomColors(vrm, skin);
    if (first === "피부색") {
      expect(paint(active)).toEqual(expected);
      applyVrmMaterialFx(vrm, lighting);
    }
    expect(paint(active).map(part => part.shade)).toEqual(["6256b4", "6256b4"]);
    applyVrmMaterialFx(vrm, DEFAULT_VRM_MATERIAL_FX);
    expect(paint(active)).toEqual(expected);
    applyVrmCustomColors(vrm, {});
    expect(paint(active)).toEqual(initial);
    expect(paint(surface(reference.object))).toEqual(expected);
    expect(acquire).toHaveBeenCalledTimes(2);
    const current = surface(held.object);
    expect(current.geometry).toBe(active.geometry);
    expect(current.body).toBe(active.body);
    expect(current.outline).toBe(active.outline);
    held.unmount();
    applyVrmCustomColors(vrm, skin);
    expect(paint(active)).toEqual(initial);
    expectOriginalParts(held.object, source);
  });

  it("피부색을 밝게 바꿀 때도 효과 해제와 최초 염색에 같은 채널 상한을 쓴다", () => {
    const original = new THREE.Color(0.9, 0.6, 0.4);
    const skin = { shadeColorFactor: original.clone(), userData: { __vrmCustomColorOriginal: new THREE.Color("#808080") } };
    syncVrmSkinToneShade(skin, "Face_Skin", "#ffcfb9");
    const expected = skin.shadeColorFactor.clone();
    expect(expected.r).toBe(1);
    skin.shadeColorFactor.set("#6256b4");
    restoreVrmShadeColor(skin, original);
    expect(skin.shadeColorFactor).toEqual(expected);
  });

  it("재채색·인물 교체·해제 후에는 살아 있는 복제본의 재질에만 반영한다", async () => {
    const vrm = actor(), next = actor(), source = asset();
    const held = attach(vrm, "book", source.root);
    const second = attach(vrm, "mug", source.root);
    await held.finish();
    await second.finish();
    const original = surface(held.object);
    expect(original.geometry).not.toBe(source.geometry);
    const disposed = [original.body, original.outline, original.geometry].map(resource => vi.spyOn(resource, "dispose"));
    applyVrmMaterialFx(vrm, lighting);
    const frozen = paint(original);
    held.rerender({ vrm, color: "#377181" });
    const dyed = surface(held.object);
    for (const dispose of disposed) expect(dispose).toHaveBeenCalledOnce();
    expect(dyed.body).not.toBe(original.body);
    expect(paint(dyed)[0]).toMatchObject({ color: "377181", glow: "cd4811" });
    applyVrmMaterialFx(vrm, DEFAULT_VRM_MATERIAL_FX);
    expect(paint(original)).toEqual(frozen);
    expect(paint(dyed)[0]).toMatchObject({ color: "377181", glow: "162026", intensity: 0.14 });
    const clean = paint(dyed);
    held.rerender({ vrm: next, color: "#377181" });
    const moved = surface(held.object);
    applyVrmMaterialFx(vrm, lighting);
    expect(paint(moved)).toEqual(clean);
    expect(paint(dyed)).toEqual(clean);
    expect(paint(surface(second.object))[0].glow).toBe("cd4811");
    applyVrmMaterialFx(next, lighting);
    const last = paint(moved);
    expect(last[0].glow).toBe("cd4811");
    held.unmount();
    applyVrmMaterialFx(next, DEFAULT_VRM_MATERIAL_FX);
    expect(paint(moved)).toEqual(last);
    expect(held.release).toHaveBeenCalledOnce();
    expectOriginalParts(held.object, source);
  });

  it("외곽선 설정을 반복해서 바꿔도 새 소품에 이전 선 색이나 굵기가 남지 않는다", async () => {
    const vrm = actor(), source = asset();
    const held = attach(vrm, "glasses", source.root);
    await held.finish();
    const before = paint(surface(held.object));
    const controls = DEFAULT_STUDIO_VRM_MTOON_CONTROLS;
    applyStudioVrmMtoonControlsToVrm(vrm, {
      ...controls, outline: { ...controls.outline, enabled: true, color: "#334fe9", worldWidthMeters: 0.007 },
    });
    const other = attach(vrm, "book", source.root);
    await other.finish();
    for (const target of [held, other]) {
      expect(paint(surface(target.object))[1]).toMatchObject({ outline: "334fe9", width: 0.007 });
    }
    applyStudioVrmMtoonControlsToVrm(vrm, controls);
    for (const target of [held, other]) expect(paint(surface(target.object))).toEqual(before);
  });

  it("장착을 취소한 뒤 도착한 복제본에는 현재 효과를 입히지 않는다", async () => {
    const vrm = actor(), source = asset(), held = attach(vrm, "book", source.root);
    held.unmount();
    applyVrmMaterialFx(vrm, lighting);
    await held.finish();
    expect(held.release).toHaveBeenCalledOnce();
    expectOriginalParts(held.object, source);
    expect(source.material.emissive.getHexString()).toBe("162026");
  });
});
