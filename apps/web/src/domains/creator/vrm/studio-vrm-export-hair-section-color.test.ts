import { MToonMaterial, VRMLoaderPlugin, type VRM } from "@pixiv/three-vrm";
import { SkinnedMesh } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createAvatarForgeState } from "./studio-vrm-avatar-forge";
import { createLocalStudioVrmGenerateMcpHost, generateStudioVrmCharacter } from "./studio-vrm-generate-mcp";
import { createStudioVrmGenerateRecipe, exportStudioVrmFromGenerateRecipe } from "./studio-vrm-generate-recipe";

describe("생성한 VRM의 재질 색상", () => {
  beforeEach(() => { vi.stubGlobal("self", globalThis); });
  afterEach(() => { vi.unstubAllGlobals(); });
  it("파츠 색이 같은 앞·옆머리를 하나의 재질로 내보내고 VRM 재로드 후에도 색과 스키닝을 유지한다", async () => {
    const state = createAvatarForgeState("soft-bob");
    state.hair = { ...state.hair, frontTint: "#579ad0", sideTint: "#579ad0", backTint: "#913172" };
    const bytes = exportStudioVrmFromGenerateRecipe(createStudioVrmGenerateRecipe({ state }));
    const loader = new GLTFLoader().register((parser) => new VRMLoaderPlugin(parser));
    const { userData } = await loader.parseAsync(bytes.buffer, "");
    const vrm: VRM = userData.vrm;
    const colors = new Map<string, string>();
    vrm.scene.traverse((node) => {
      if (!(node instanceof SkinnedMesh)) return;
      const materials = Array.isArray(node.material) ? node.material : [node.material];
      for (const material of materials) {
        if (!(material instanceof MToonMaterial) || material.isOutline || !material.name.startsWith("Hair")) continue;
        expect(node.geometry.getAttribute("skinWeight").count).toBe(node.geometry.getAttribute("position").count);
        colors.set(material.name, material.color.getHexString());
      }
    });
    expect(colors.size).toBe(3);
    expect(colors.get("Hair_579ad0")).toBe("579ad0");
    expect(colors.get("Hair_913172")).toBe("913172");
    expect(colors.has("Hair")).toBe(true);
  });

  it("새 캐릭터는 저장한 레시피로 같은 VRM을 재생성하며 재로드 후 기본색·부분 염색·음영이 팔레트와 일치한다", async () => {
    const state = createAvatarForgeState("mint-bob");
    state.hair = { ...state.hair, sideTint: "#579ad0" };
    const generated = await generateStudioVrmCharacter({ state }, { host: createLocalStudioVrmGenerateMcpHost() });
    if (generated.status !== "ok") throw new Error(generated.message);
    expect(generated.recipe).toMatchObject({ version: 2, paletteColorSpace: "srgb" });
    const replay = exportStudioVrmFromGenerateRecipe(structuredClone(generated.recipe));
    expect(Buffer.from(replay).equals(generated.bytes)).toBe(true);

    const loader = new GLTFLoader().register((parser) => new VRMLoaderPlugin(parser));
    const { userData } = await loader.parseAsync(replay.buffer, "");
    const vrm: VRM = userData.vrm;
    const materials = (vrm.materials ?? []).filter((material): material is MToonMaterial => material instanceof MToonMaterial && !material.isOutline);
    const baseColors = Object.fromEntries(materials.map((material) => [material.name, material.color.getHexString()]));
    expect(baseColors).toMatchObject({
      Skin: "f4d5c4", Face_EyeWhite: "fbfbfd", Face_Iris: "5eead4", Face_Brow: "134e4a", Face_Mouth: "b4525a",
      Hair: "134e4a", Hair_579ad0: "579ad0", Tops: "bf7d8f", Bottoms: "6f483e", Shoes: "345051",
    });
    const shades = Object.fromEntries(materials.map((material) => [material.name, material.shadeColorFactor.getHexString()]));
    expect(shades).toMatchObject({ Skin: "dcae9b", Face_EyeWhite: "d8dce8" });
  });
});
