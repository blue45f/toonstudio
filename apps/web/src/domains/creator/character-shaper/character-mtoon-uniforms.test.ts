import { MToonMaterial } from "@pixiv/three-vrm";
import { MToonNodeMaterial } from "@pixiv/three-vrm/nodes";
import { BufferGeometry, Mesh, Scene } from "three";
import { describe, expect, it } from "vitest";

import { applyToonMaterialUniformsToVrm, DEFAULT_TOON_MATERIAL_SETTINGS, resetToonMaterialUniformsOnVrm } from "./character-toon-material-uniforms";

describe.each([
  ["WebGL", () => new MToonMaterial()],
  ["WebGPU", () => new MToonNodeMaterial()],
] as const)("셰이퍼 %s 재질 재동기화", (_, makeMaterial) => {
  it("같은 값의 추가 프레임은 재질 버전을 올리지 않고 외부 편집·셰이더 변경·새 재질을 감지한다", () => {
    const current = makeMaterial();
    current.shadeColorFactor.set("#204060");
    const scene = new Scene();
    scene.add(new Mesh(new BufferGeometry(), current));
    const settings = { ...DEFAULT_TOON_MATERIAL_SETTINGS, shadeColorHex: "#806040" };
    const sync = () => applyToonMaterialUniformsToVrm({ scene }, settings);
    const start = current.version;
    expect(sync().updatedMaterials).toBe(1);
    const first = current.version;
    expect(first).toBe(start + 1);
    expect(sync().updatedMaterials).toBe(1);
    expect(current.version).toBe(first);

    current.shadeColorFactor.r += 0.000001;
    sync();
    expect(current.version).toBe(first + 1);
    const shift = current.shadingShiftFactor;
    current.shadingShiftFactor += 0.2;
    sync();
    expect(current.version).toBe(first + 2);
    expect(current.shadingShiftFactor).toBe(shift);

    const defines = Object.assign(current, { defines: { CUSTOM_OUTLINE: 1 } }).defines;
    sync();
    expect(current.version).toBe(first + 3);
    defines.CUSTOM_OUTLINE = 2;
    sync();
    expect(current.version).toBe(first + 4);
    const added = makeMaterial();
    const addedVersion = added.version;
    scene.add(new Mesh(new BufferGeometry(), added));
    sync();
    expect(added.version).toBe(addedVersion + 1);
    expect(current.version).toBe(first + 4);

    applyToonMaterialUniformsToVrm({ scene }, { ...settings, shaderMode: "modeling" });
    expect(current.version).toBe(first + 5);
    expect(current.shadeColorFactor.getHexString()).toBe("204060");
    expect(resetToonMaterialUniformsOnVrm({ scene })).toBe(2);
    expect(current.shadeColorFactor.getHexString()).toBe("204060");
    const reset = current.version;
    sync();
    expect(current.version).toBe(reset + 1);
    expect(current.shadeColorFactor.getHexString()).toBe("806040");
  });
});
