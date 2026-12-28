import { Box3, Color, DoubleSide, Mesh, MeshStandardMaterial } from "three";
import { describe, expect, it } from "vitest";

import { PRIMITIVE_DEFS } from "./background-3d-metadata";
import { BG_SCENE_TEMPLATES, instantiateSceneTemplate } from "./background-3d-scene-templates";
import { buildPreviewModel } from "./unified-asset-preview-model";
import { buildPreviewScene } from "./unified-asset-preview-scene";

describe("소재 서랍의 3D 미리보기", () => {
  it("평면의 바닥 회전과 양면 재질을 적용하고 카드마다 별도 자원을 만든다", () => {
    const source = { kind: "primitive", primitiveKind: "plane" } as const;
    const first = buildPreviewModel(source);
    const second = buildPreviewModel(source);
    if (!(first instanceof Mesh) || !(second instanceof Mesh)) throw new Error("평면이 만들어지지 않았습니다.");
    expect(first.geometry).not.toBe(second.geometry);
    expect(first.material).not.toBe(second.material);
    expect(first.position.toArray()).toEqual(PRIMITIVE_DEFS.plane.position);
    expect(first.rotation.x).toBe(-Math.PI / 2);
    expect(first.scale.toArray()).toEqual(PRIMITIVE_DEFS.plane.scale);
    expect(first.material).toMatchObject({ side: DoubleSide, roughness: 0.68, metalness: 0.08 });
  });

  it("절차형 연필과 파일에서 읽는 소품을 구분한다", () => {
    const pencil = buildPreviewModel({ kind: "procedural-prop", propId: "pencil" });
    if (!pencil) throw new Error("연필이 만들어지지 않았습니다.");
    expect(pencil.name).toBe("prop:pencil");
    expect(new Box3().setFromObject(pencil).isEmpty()).toBe(false);
    expect(buildPreviewModel({ kind: "procedural-prop", propId: "smartphone" })).toBeNull();
    expect(buildPreviewModel({ kind: "procedural-prop", propId: "missing" })).toBeNull();
  });

  it("교실의 구성, 도형별 변환·그림자·색상을 장면과 일치시킨다", () => {
    const template = BG_SCENE_TEMPLATES.find(item => item.id === "classroom");
    const group = buildPreviewScene("classroom");
    if (!template || !group) throw new Error("교실을 불러오지 못했습니다.");
    const parts = instantiateSceneTemplate(template, 0).filter(item => item.visible !== false);
    expect(group.name).toBe("asset-preview:classroom");
    expect(parts.length).toBeGreaterThan(1);
    expect(group.children).toHaveLength(parts.length);
    parts.forEach((part, index) => {
      const mesh = group.children[index];
      if (!(mesh instanceof Mesh) || !(mesh.material instanceof MeshStandardMaterial)) {
        throw new Error("도형의 표면이 없습니다.");
      }
      expect(mesh.position.toArray()).toEqual(part.position);
      expect(mesh.rotation.toArray().slice(0, 3)).toEqual(part.rotation);
      expect(mesh.scale.toArray()).toEqual(part.scale);
      expect(mesh.castShadow && mesh.receiveShadow).toBe(true);
      expect(mesh.material.color.equals(new Color(part.color))).toBe(true);
      expect(mesh.material).toMatchObject({ side: DoubleSide, roughness: 0.72, metalness: 0.04 });
    });
    expect(buildPreviewScene("missing")).toBeNull();
  });
});
