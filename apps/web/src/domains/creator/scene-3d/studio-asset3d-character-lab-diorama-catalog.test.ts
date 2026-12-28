import { describe, expect, it } from "vitest";

import {
  STUDIO_ASSET3D_CHARACTER_LAB_MODULAR_ITEMS,
  STUDIO_ASSET3D_ISOMETRIC_DIORAMA_SCENES,
  STUDIO_ASSET3D_MOTION_PRESETS,
  STUDIO_ASSET3D_CHARACTER_ARCHETYPES,
  STUDIO_ASSET3D_WEBTOON_PROP_ASSETS,
  composeAsset3dCharacterLabLoadout,
  evaluateAsset3dDioramaScenePlacement,
  mapAsset3dDioramaToBg3dTemplateId,
  resolveAsset3dArchetypeMannequinApplication,
  suggestDioramaProps,
} from "./studio-asset3d-character-lab-diorama-catalog";

describe("studio-asset3d-character-lab-diorama-catalog", () => {
  it("참고 목록의 140개 고유 식별자와 18개 동작을 유지하고 외부 작업과 파일은 노출하지 않는다", () => {
    expect(STUDIO_ASSET3D_CHARACTER_LAB_MODULAR_ITEMS).toHaveLength(20);
    expect(STUDIO_ASSET3D_CHARACTER_ARCHETYPES).toHaveLength(77);
    expect(STUDIO_ASSET3D_ISOMETRIC_DIORAMA_SCENES).toHaveLength(22);
    expect(STUDIO_ASSET3D_WEBTOON_PROP_ASSETS).toHaveLength(21);
    expect(
      STUDIO_ASSET3D_CHARACTER_LAB_MODULAR_ITEMS.length +
        STUDIO_ASSET3D_CHARACTER_ARCHETYPES.length +
        STUDIO_ASSET3D_ISOMETRIC_DIORAMA_SCENES.length +
        STUDIO_ASSET3D_WEBTOON_PROP_ASSETS.length,
    ).toBe(140);

    const entries = [
      ...STUDIO_ASSET3D_CHARACTER_LAB_MODULAR_ITEMS, ...STUDIO_ASSET3D_CHARACTER_ARCHETYPES,
      ...STUDIO_ASSET3D_ISOMETRIC_DIORAMA_SCENES, ...STUDIO_ASSET3D_WEBTOON_PROP_ASSETS,
    ];
    expect(new Set(entries.map((entry) => entry.id)).size).toBe(140);
    expect(STUDIO_ASSET3D_MOTION_PRESETS).toHaveLength(18);
    expect(new Set(STUDIO_ASSET3D_MOTION_PRESETS.map((item) => item.id)).size).toBe(18);
    for (const entry of [...entries, ...STUDIO_ASSET3D_MOTION_PRESETS]) {
      expect(JSON.stringify(entry)).not.toMatch(/taskId|\.glb|\/api\/objects|https?:|리깅 완료|[a-f0-9]{8}-[a-f0-9-]{27}|[a-f0-9]{32}/iu);
    }
    for (const motion of STUDIO_ASSET3D_MOTION_PRESETS) {
      const preset = resolveAsset3dArchetypeMannequinApplication({ archetypeId: motion.archetypeId, motionId: motion.id });
      expect(preset.archetype.id).toBe(motion.archetypeId);
      expect(preset.motionPreset).toBe(motion);
    }
  });

  it("체형과 부품을 조합해 고정 위치와 예상 삼각형 수를 구한다", () => {
    const loadout = composeAsset3dCharacterLabLoadout({
      archetypeId: "char_rofan_villainess_empress",
      itemIds: [
        "charlab_wig_rofan_hime_wave",
        "charlab_outfit_rofan_crimson_gown",
        "charlab_acc_rofan_ruby_tiara",
        "charlab_weapon_paladin_greatsword",
        "charlab_wings_archangel_six",
      ],
    });

    expect(loadout.archetype.id).toBe("char_rofan_villainess_empress");
    expect(loadout.selectedItems).toHaveLength(5);
    expect(loadout.totalPolygonBudget).toBe(65000 + 22400 + 48000 + 12400 + 16800 + 28400);
    expect(loadout.anchorBones).toEqual([
      "mixamorig:Head",
      "mixamorig:Spine2",
      "mixamorig:RightHand",
    ]);
    expect(loadout.genreSynergyScore).toBe(100);
    expect(loadout).not.toHaveProperty("primaryTurnaround");
  });

  it("같은 슬롯의 마지막 선택을 유지하고 미등록 부품의 이미지나 작업 결과를 만들어내지 않는다", () => {
    const prior = STUDIO_ASSET3D_CHARACTER_LAB_MODULAR_ITEMS[0]!;
    const selected = STUDIO_ASSET3D_CHARACTER_LAB_MODULAR_ITEMS[1]!;
    const result = composeAsset3dCharacterLabLoadout({
      archetypeId: "char_student_council_president", itemIds: [prior.id, "missing", selected.id],
    });
    expect(result.selectedItems).toEqual([selected]);
    expect(composeAsset3dCharacterLabLoadout({
      archetypeId: "char_rofan_villainess_empress", itemIds: [selected.id],
    }).genreSynergyScore).toBe(0);
    for (const item of STUDIO_ASSET3D_CHARACTER_LAB_MODULAR_ITEMS) {
      expect(item.availability).toBe("plan-only");
      expect(item).not.toHaveProperty("multiviewTurnaround");
      expect(item).not.toHaveProperty("referenceImagePath");
    }
  });

  it("복도 배경의 장면 구도와 소품 면적을 실제 배치 계산에 맞춰 유지한다", () => {
    const plan = evaluateAsset3dDioramaScenePlacement({
      dioramaId: "diorama_school_hallway",
      propIds: ["prop_school_desk_chair", "prop_school_steel_lockers"],
    });

    expect(plan.diorama.id).toBe("diorama_school_hallway");
    expect(plan).not.toHaveProperty("turnaroundSheet");
    expect(plan.props).toHaveLength(2);
    expect(plan.totalFootprintAreaSqMeters).toBe(1.16);
    expect(plan.recommendedShadowBias).toBe(-0.0006);
    expect(plan.mappedBg3dTemplateId).toBe("corridor");
    expect(plan.props.map((prop) => prop.id)).toEqual(["prop_school_desk_chair", "prop_school_steel_lockers"]);
  });

  it("배경 원고의 템플릿과 인형 체형·포즈를 로컬 식별자로 연결한다", () => {
    expect(mapAsset3dDioramaToBg3dTemplateId("diorama_rofan_imperial_ballroom")).toBe(
      "rofan-palace-ballroom",
    );
    expect(mapAsset3dDioramaToBg3dTemplateId("diorama_school_hallway")).toBe(
      "corridor",
    );
    expect(mapAsset3dDioramaToBg3dTemplateId("diorama_murim_sect_courtyard")).toBe(
      "murim-bamboo-pavilion",
    );

    const applied = resolveAsset3dArchetypeMannequinApplication({
      archetypeId: "char_inkwash_wandering_swordsman_rigged",
      motionId: "char_student_council_president:sprint",
    });
    expect(applied.archetype.id).toBe("char_inkwash_wandering_swordsman_rigged");
    expect(applied.posePresetId).toBe("running");
    expect(applied.mannequinSliders.heightCm).toBeGreaterThan(165);
  });

  it("모든 배경과 소품의 구도 계산은 원본 다운로드나 외부 계정 링크에 의존하지 않는다", () => {
    const propIds = STUDIO_ASSET3D_WEBTOON_PROP_ASSETS.map((prop) => prop.id);
    for (const scene of STUDIO_ASSET3D_ISOMETRIC_DIORAMA_SCENES) {
      const plan = evaluateAsset3dDioramaScenePlacement({ dioramaId: scene.id, propIds });
      expect(plan.diorama.id).toBe(scene.id);
      const suggested = suggestDioramaProps(scene.id);
      expect(new Set(suggested).size).toBe(suggested.length);
      for (const prop of suggested) expect(propIds).toContain(prop);
      expect(plan.props.map((prop) => prop.id)).toEqual(propIds);
      expect(plan.totalFootprintAreaSqMeters).toBeGreaterThan(0);
      expect(JSON.stringify(plan)).not.toMatch(/\.glb|\/myAssets\/|\/api\/objects\/|taskId/iu);
    }
  });
});
