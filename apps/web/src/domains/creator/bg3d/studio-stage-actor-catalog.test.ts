import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Group } from "three";
import { describe, expect, it } from "vitest";

import { createBgCustomModelInstance } from "../workspace/background-3d-model";
import { findStudioBg3dEssentialAsset, listStudioBg3dEssentialAssetsByCategory } from "./studio-bg3d-essential-pose-prop-catalog";
import { placeStudioBg3dImportedModel } from "./studio-bg3d-import-placement";
import { measureStudioBg3dPlacementAsset } from "./studio-bg3d-model-metric-placement";
import { computeStudioBg3dAutoFitScale } from "./studio-bg3d-model-scale-contract";
import { STUDIO_STAGE_QUICK_PROP_CATALOG } from "./studio-stage-actor-catalog";
import { loadStageMesh, reopenStageActors } from "./studio-stage-actor.test-fixture";

import { STAGE_SEARCH_PROPS } from "./studio-stage-prop-search";

const objects = STUDIO_STAGE_QUICK_PROP_CATALOG.filter(entry => entry.besideCast);

describe("인물 곁에 놓는 실물 크기 소품", () => {
  it("바로 놓기와 원본 카탈로그에서 같은 네 소품을 찾을 수 있다", () => {
    expect(objects.map(entry => entry.id)).toEqual([
      "stage-prop-school-desk", "stage-prop-vending-machine", "stage-prop-neon-bench", "stage-prop-rune-chest",
    ]);
    for (const entry of objects) {
      expect(entry).toMatchObject({ kind: "stage-prop", rightsLicenseTier: "CC0-1.0", defaultHeightMeters: null });
      expect(entry.furnitureHeightMeters).toBeUndefined();
      expect(findStudioBg3dEssentialAsset(entry.essentialCatalogId ?? "")).toMatchObject({
        labelKo: entry.labelKo, labelEn: entry.labelEn,
        category: "original-scene-prop-3d", glbUrl: entry.assetUrl, license: entry.rightsLicenseTier, mount: "floor",
      });
    }
  });

  it.each([...objects, ...STAGE_SEARCH_PROPS])("$labelKo 원본의 경계로 빈자리를 확인하고 다시 연 장면에서도 크기와 배치 기준점을 유지한다", async entry => {
    const bytes = readFileSync(join(import.meta.dirname, "../../../../public", entry.assetUrl));
    expect(bytes.byteLength).toBe(entry.byteLength);
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(entry.sha256);
    const { root } = await loadStageMesh(entry.assetUrl);
    const { size } = measureStudioBg3dPlacementAsset(root);
    expect(entry.besideCast?.radiusMeters).toBe(Math.ceil(Math.hypot(size[0], size[2]) * 50) / 100);
    expect(entry.besideCast?.heightMeters).toBeCloseTo(size[1], 4);

    const normalizationScale = computeStudioBg3dAutoFitScale(size);
    root.scale.setScalar(normalizationScale);
    const source = createBgCustomModelInstance(entry.id, 1, [1, 1, 1]);
    const lift = entry.besideCast?.liftMeters ?? 0;
    const placed = placeStudioBg3dImportedModel(source, { root, normalizationScale, joints: [] }, entry.mount ?? "floor", {
      classification: "prop", label: entry.labelKo,
      ...(entry.mount === "free" && { position: [source.position[0], lift, source.position[2]] as const }),
    });
    const [restored] = reopenStageActors([placed], [entry]);
    if (!restored) throw new Error(entry.labelKo + " 복원 누락");
    expect(restored.parentId ?? null).toBeNull();
    expect(restored.handGrip).toBeUndefined();
    const group = new Group().add(root);
    group.position.fromArray(restored.position);
    group.scale.fromArray(restored.scale);
    group.rotation.set(...restored.rotation);
    const measured = measureStudioBg3dPlacementAsset(group);
    expect(measured.size).toEqual(size.map(value => expect.closeTo(value, 5)));
    expect(measured.localInsertionPoint).toEqual([
      expect.closeTo(source.position[0], 5), expect.closeTo(lift, 5), expect.closeTo(source.position[2], 5),
    ]);
  });

  it("공중·벽·탁상 소품과 착용 소품에는 바닥 맞춤을 강제하지 않는다", () => {
    const free = listStudioBg3dEssentialAssetsByCategory("original-scene-prop-3d").filter(entry => !entry.mount);
    expect(free.map(entry => entry.id)).toEqual([
      "original-3d-cyberpunk-hoverbike", "original-3d-steampunk-airship", "original-3d-scifi-drone-bot",
      "original-3d-bonsai-tree", "original-3d-hanging-sign", "original-3d-paper-lantern", "original-3d-tea-set",
    ]);
    expect(listStudioBg3dEssentialAssetsByCategory("original-hand-wear-prop-3d").some(entry => entry.mount)).toBe(false);
  });
});
