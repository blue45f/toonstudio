import { describe, expect, it } from "vitest";

import { planStudioFreeLayerEditCommit, planStudioFreeLayerEditNewLayer } from "../ai/studio-free-image-layer-edit-plan";
import { planStudioAutoColorResultBundle } from "../export/studio-auto-color-result-plan";
import { DEFAULT_NORMAL_LIGHTING } from "../shading/studio-normal-lighting";
import { planStudioShadingCommit } from "../shading/studio-shading-layer-commit-plan";
import { parseStudioProjectFile, serializeStudioProjectFile } from "../project/project-file";
import { AUTO_COLOR_TEST_PNG, autoColorPairProject, createAutoColorPairFixture } from "./studio-auto-color-layer-pair-test-fixture";

import type { El } from "../studio-element-model";

describe("채색 결과에서 파생한 이미지의 저장 관계", () => {
  it.each(["new-layer", "ai-backup", "normal-backup"] as const)("%s는 새 ID에 이전 결과 역할을 복사하지 않고 원래 묶음과 저장을 보존한다", kind => {
    const original = createAutoColorPairFixture();
    const before = JSON.stringify(original);
    const target = original.find(element => element.autoColorLayerPair?.role === "color");
    if (!target) throw new Error("밑색 결과 없음");
    let next: readonly El[];
    if (kind === "new-layer") {
      next = planStudioFreeLayerEditNewLayer({
        elements: original, groups: [], targetId: target.id, snapshot: target,
        id: "derived-image", src: AUTO_COLOR_TEST_PNG, name: "새 편집 결과",
      });
    } else if (kind === "ai-backup") {
      const plan = planStudioFreeLayerEditCommit({
        elements: original, groups: [], targetId: target.id, expectedSrc: target.src,
        nextSrc: AUTO_COLOR_TEST_PNG, keepBackup: true, backupName: "편집 전 원본",
      });
      if (!plan.ok) throw new Error(plan.reason);
      next = plan.elements;
    } else {
      let sequence = 0;
      const plan = planStudioShadingCommit(original, {
        kind: "bake", targetId: target.id, expectedSrc: target.src, bakedSrc: AUTO_COLOR_TEST_PNG, backupName: "조명 전 원본",
        normalLighting: { settings: DEFAULT_NORMAL_LIGHTING, normalSrc: AUTO_COLOR_TEST_PNG, sourceSrc: target.src, expectedSource: null, expectedNormal: null },
      }, { masterEditMode: false, groups: [], newId: () => "lighting-" + ++sequence });
      if (!plan.ok) throw new Error(plan.reason);
      next = plan.elements;
    }
    const previousIds = new Set(original.map(element => element.id));
    const additions = next.filter(element => !previousIds.has(element.id));
    expect(additions.length).toBeGreaterThan(0);
    expect(additions.every(element => element.type !== "image" || element.autoColorLayerPair === undefined)).toBe(true);
    expect(next.find(element => element.id === target.id)).toMatchObject({ autoColorLayerPair: target.autoColorLayerPair });
    expect(planStudioAutoColorResultBundle(next, target.id).slots.map(slot => slot.layer.id)).toEqual(original.map(element => element.id));
    const restored = parseStudioProjectFile(JSON.parse(serializeStudioProjectFile(autoColorPairProject(next))));
    expect(restored.pagesList[0]?.elements).toEqual(next);
    expect(JSON.stringify(original)).toBe(before);
  });
});
