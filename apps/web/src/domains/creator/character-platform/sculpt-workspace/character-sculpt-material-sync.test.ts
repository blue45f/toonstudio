import { MToonMaterial } from "@pixiv/three-vrm";
import { MToonNodeMaterial } from "@pixiv/three-vrm/nodes";
import { BufferGeometry, Group, Mesh, MeshStandardMaterial, Scene } from "three";
import { describe, expect, it, vi } from "vitest";

import { syncCharacterShaperMaterials } from "./character-sculpt-material-sync";
import { DEFAULT_TOON_MATERIAL_SETTINGS } from "./character-toon-material-uniforms";

function fixture() {
  const scene = new Scene();
  const root = new Group();
  const group = new Group();
  const material = new MeshStandardMaterial({ name: "Coat", roughness: 0.1, metalness: 0.6 });
  const mesh = new Mesh(new BufferGeometry(), material);
  mesh.name = "avatar-forge-coat";
  group.add(mesh);
  root.add(group);
  scene.add(root);
  const capture = { gl: {}, scene };
  const invalidate = vi.fn();
  const sync = () => syncCharacterShaperMaterials({ scene: root }, () => capture, DEFAULT_TOON_MATERIAL_SETTINGS, invalidate);
  return { root, group, mesh, material, capture, invalidate, sync };
}

describe("작업실 재질을 적용한 뒤 다음 프레임 확인", () => {
  it("같은 재질과 자식이면 한 번만 그리고 늦은 톤 변경을 바로잡을 때만 추가로 그린다", () => {
    const { sync, invalidate, material } = fixture();
    const settle = sync();
    expect(invalidate).toHaveBeenCalledOnce();
    const roughness = material.roughness;
    expect(roughness).toBeGreaterThan(0.1);
    settle();
    expect(invalidate).toHaveBeenCalledOnce();
    const check = sync();
    invalidate.mockClear();
    material.roughness = 0;
    check();
    expect(material.roughness).toBe(roughness);
    expect(invalidate).toHaveBeenCalledOnce();
  });

  it("같은 재질을 공유한 자식 교체·숨김과 장면에서 떼어낸 파츠도 반영한다", () => {
    const { sync, group, mesh, invalidate } = fixture();
    const replace = sync();
    const next = mesh.clone();
    group.remove(mesh);
    group.add(next);
    replace();
    expect(invalidate).toHaveBeenCalledTimes(2);
    const hide = sync();
    next.visible = false;
    hide();
    expect(invalidate).toHaveBeenCalledTimes(4);
    const remove = sync();
    next.removeFromParent();
    remove();
    expect(invalidate).toHaveBeenCalledTimes(6);
  });

  it("재질 객체가 같아도 색·배우 회전·렌더러가 바뀌면 다음 화면을 요청한다", () => {
    const { sync, root, material, capture, invalidate } = fixture();
    const recolor = sync();
    material.color.set("#6a4878");
    recolor();
    expect(invalidate).toHaveBeenCalledTimes(2);
    const turn = sync();
    root.rotation.y = 0.42;
    turn();
    expect(invalidate).toHaveBeenCalledTimes(4);
    const restore = sync();
    capture.gl = {};
    restore();
    expect(invalidate).toHaveBeenCalledTimes(6);
  });

  it.each([
    ["WebGL", () => new MToonMaterial()],
    ["WebGPU", () => new MToonNodeMaterial()],
  ] as const)("%s에서 늦게 추가한 헤어의 선도 기존 설정에 맞춘다", (_, create) => {
    const { sync, root, invalidate } = fixture();
    const settle = sync();
    const hair = create();
    hair.name = "HairBack";
    hair.outlineWidthMode = "worldCoordinates";
    hair.outlineWidthFactor = 0.0008;
    hair.outlineLightingMixFactor = 1;
    root.add(new Mesh(new BufferGeometry(), hair));
    settle();
    expect(hair.outlineLightingMixFactor).toBe(0.35);
    expect(invalidate).toHaveBeenCalledTimes(2);
    const verify = sync();
    invalidate.mockClear();
    verify();
    expect(invalidate).not.toHaveBeenCalled();
    hair.dispose();
  });
});
