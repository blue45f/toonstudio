import { describe, expect, it } from "vitest";

import { STUDIO_STAGE_QUICK_PROP_CATALOG } from "../bg3d/studio-stage-actor-catalog";
import { listStudioBg3dEssentialAssetsByCategory } from "../bg3d/studio-bg3d-essential-pose-prop-catalog";
import { isStudioFloorPropEntry, studioFloorPropId } from "../contracts/studio-floor-prop";
import { isStudioSceneOnlyProp } from "./studio-vrm-scene-objects";
import { propDefById, VRM_PROPS } from "./studio-vrm-props";

describe("캐릭터와 함께 놓는 장면 물체", () => {
  it("인물 편집에서 고른 파일과 같은 원본만 바닥에 놓는다", () => {
    const entries = STUDIO_STAGE_QUICK_PROP_CATALOG.filter(entry => entry.besideCast);
    const targets = VRM_PROPS.filter(item => studioFloorPropId(item.id));
    expect(targets.map(item => studioFloorPropId(item.id)).sort()).toEqual(entries.map(entry => entry.id).sort());
    expect(targets).toHaveLength(4);
    for (const item of targets) {
      expect(isStudioSceneOnlyProp(item.id)).toBe(true);
      const target = entries.find(entry => entry.id === studioFloorPropId(item.id));
      expect(target).toMatchObject({ kind: "stage-prop", rightsLicenseTier: "CC0-1.0" });
      expect(item.geometrySource).toMatchObject({ kind: "gltf", url: target?.assetUrl });
      expect(isStudioFloorPropEntry(target?.id ?? "")).toBe(true);
    }
    expect(isStudioFloorPropEntry("blender_school_desk")).toBe(false);
    expect(isStudioFloorPropEntry("stage-prop-desk-set")).toBe(false);
    expect(studioFloorPropId("constructor")).toBeUndefined();
  });

  it("기존 배경 모델과 개선된 모델을 구분하고 손에 드는 등롱은 제외한다", () => {
    const entries = listStudioBg3dEssentialAssetsByCategory("original-scene-prop-3d");
    const ids = VRM_PROPS.filter(def => isStudioSceneOnlyProp(def.id)).map(def => def.id);
    expect(ids).toHaveLength(27);
    for (const id of ids) {
      const original = id.replace(/_v8$/u, "");
      const source = propDefById(original)?.geometrySource;
      if (source?.kind !== "gltf") throw new Error(original);
      expect(isStudioSceneOnlyProp(original)).toBe(true);
      expect(entries.some(entry => entry.glbUrl === source.url), original).toBe(true);
    }
    for (const id of ["blender_paper_lantern", "blender_fox_mask_v8", "pencil", "backpack", "blender_unknown"]) {
      expect(isStudioSceneOnlyProp(id)).toBe(false);
      expect(studioFloorPropId(id)).toBeUndefined();
    }
  });
});
