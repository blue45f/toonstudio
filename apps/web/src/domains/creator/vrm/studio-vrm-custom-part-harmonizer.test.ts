import { MToonMaterial } from "@pixiv/three-vrm";
import { BoxGeometry, type Material, Mesh, MeshStandardMaterial, Texture } from "three";
import { describe, expect, it, vi } from "vitest";

import { harmonizeStudioVrmPropObject } from "./studio-vrm-custom-part-harmonizer";

describe("소품의 선택 텍스처", () => {
  it.each([true, false])("원본 무늬 사용 %s일 때 경고 없이 채색하고 공유 재질을 되돌린다", textured => {
    const textures = [new Texture(), new Texture(), new Texture()];
    const [map, normalMap, emissiveMap] = textures;
    const source = new MeshStandardMaterial(textured ? { map, normalMap, emissiveMap } : {});
    const item = new Mesh<BoxGeometry, Material>(new BoxGeometry(), source);
    const warnings = vi.spyOn(console, "warn");
    try {
      const restore = harmonizeStudioVrmPropObject(item, null);
      try {
        const current = item.material;
        expect(current).toBeInstanceOf(MToonMaterial);
        if (!(current instanceof MToonMaterial)) throw new Error("소품을 툰 재질로 바꾸지 못했어요.");
        expect(current.map).toBe(textured ? map : null);
        expect(current.shadeMultiplyTexture).toBe(textured ? map : null);
        expect(current.normalMap).toBe(textured ? normalMap : null);
        expect(current.emissiveMap).toBe(textured ? emissiveMap : null);
        expect(warnings).not.toHaveBeenCalled();
      } finally {
        restore();
      }
      expect(item.material).toBe(source);
    } finally {
      warnings.mockRestore();
      item.geometry.dispose();
      source.dispose();
      for (const texture of textures) texture.dispose();
    }
  });
});
