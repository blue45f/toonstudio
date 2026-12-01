import { describe, expect, it } from "vitest";

import { sha256Hex } from "./cleanroom-sha256";
import {
  AR_USDZ_EXPORT_CREDITS,
  CHARACTER_RIGGING_FACE_CAP,
  MERCH_PROTOTYPE_KINDS,
  RETEXTURE_SKIN_PRESET_IDS,
  UV_UNWRAP_FACE_CAP,
  plan3dMerchPrototypePack,
  planCharacterVrmAndArPitchKit,
  planRetextureSkinPack,
  planUvWhiteModelPaintPrep,
} from "./index";

const BASE_GLB_HASH = sha256Hex("shared-hanok-courtyard-glb");
const ARTWORK_HASH = sha256Hex("character-3view-turnaround");
const CHAR_GLB_HASH = sha256Hex("character-tpose-glb");

describe("mcp-3d-merch-retexture-vrm-workflows", () => {
  it("1. planRetextureSkinPack: 공용 GLB 1개에 4~5종 스킨 변주, 상호 배타 스타일 검증, 2K/4K(10cr) vs 8K(15cr)", () => {
    const pack5 = planRetextureSkinPack({
      baseGlbAssetId: "bg-hanok-01",
      baseGlbSha256: BASE_GLB_HASH,
      resolution: "4K",
      textStylePrompt: "Korean webtoon painted courtyard",
    });
    expect(pack5.sharedGeometryCount).toBe(1);
    expect(pack5.variants).toHaveLength(5);
    expect(pack5.variants.map((v) => v.skinId)).toEqual([...RETEXTURE_SKIN_PRESET_IDS]);
    expect(pack5.removeLighting).toBe(true);
    expect(pack5.enableOriginalUv).toBe(true);
    expect(pack5.unitCredits).toBe(10);
    expect(pack5.totalCredits).toBe(50);

    const pack4HiRes = planRetextureSkinPack({
      baseGlbAssetId: "bg-hanok-01",
      baseGlbSha256: BASE_GLB_HASH,
      skinIds: ["day-clear", "golden-sunset", "rainy-night", "watercolor-atelier"],
      resolution: "8K",
      imageStyleUrl: "https://cdn.toonstudio.cloud/refs/watercolor-palette.png",
    });
    expect(pack4HiRes.variants).toHaveLength(4);
    expect(pack4HiRes.styleInputKind).toBe("image-style");
    expect(pack4HiRes.unitCredits).toBe(15);
    expect(pack4HiRes.totalCredits).toBe(60);

    // 상호 배타 위반 (text + imageStyleUrl 동시 지정) 차단
    expect(() =>
      planRetextureSkinPack({
        baseGlbAssetId: "bg-hanok-01",
        baseGlbSha256: BASE_GLB_HASH,
        textStylePrompt: "night",
        imageStyleUrl: "https://cdn.toonstudio.cloud/refs/night.png",
      }),
    ).toThrow(RangeError);

    // 스타일 미지정 차단
    expect(() =>
      planRetextureSkinPack({
        baseGlbAssetId: "bg-hanok-01",
        baseGlbSha256: BASE_GLB_HASH,
      }),
    ).toThrow(RangeError);
  });

  it("2. planUvWhiteModelPaintPrep: 4만 면 초과 시 선행 remesh(5cr) 자동 삽입 후 uv-unwrap(5cr) 산출", () => {
    const direct = planUvWhiteModelPaintPrep({ assetId: "prop-teapot", faceCount: UV_UNWRAP_FACE_CAP });
    expect(direct.requiresPreRemesh).toBe(false);
    expect(direct.steps.map((s) => s.stepId)).toEqual(["uv-unwrap"]);
    expect(direct.totalCredits).toBe(5);
    expect(direct.brushPaintReady).toBe(true);

    const needsRemesh = planUvWhiteModelPaintPrep({ assetId: "hero-statue", faceCount: 120_000 });
    expect(needsRemesh.requiresPreRemesh).toBe(true);
    expect(needsRemesh.steps.map((s) => s.stepId)).toEqual(["remesh", "uv-unwrap"]);
    expect(needsRemesh.totalCredits).toBe(10);
    expect(needsRemesh.finalExpectedFaceCount).toBeLessThanOrEqual(UV_UNWRAP_FACE_CAP);

    expect(() => planUvWhiteModelPaintPrep({ assetId: "bad", faceCount: Number.NaN })).toThrow(RangeError);
    expect(() => planUvWhiteModelPaintPrep({ assetId: "bad", faceCount: -10 })).toThrow(RangeError);
  });

  it("3. plan3dMerchPrototypePack: 7종 단가(36cr vs keycap 62cr), keycap 10..40mm, 무료 출력성 검사(0cr), 다색 3MF(+10cr), 수밀/두께/오버행 게이트", () => {
    for (const merchType of MERCH_PROTOTYPE_KINDS) {
      const plan = plan3dMerchPrototypePack({
        assetId: `merch-${merchType}`,
        merchType,
        ...(merchType === "keycap" ? { headSizeMm: 18 } : {}),
        includeMulticolor3mf: true,
        maxColors: 4,
        geometryCheck: { isWatertight: true, minWallThicknessMm: 2.0, maxOverhangDeg: 35 },
      });
      const baseCost = merchType === "keycap" ? 62 : 36;
      expect(plan.basePrototypeCredits).toBe(baseCost);
      expect(plan.printabilityCheckCredits).toBe(0);
      expect(plan.multicolor3mfCredits).toBe(10);
      expect(plan.totalCredits).toBe(baseCost + 10);
      expect(plan.printabilityGate.status).toBe("cleared");
      expect(plan.exportReady).toBe(true);
    }

    // keycap headSizeMm 범위 외 차단
    expect(() =>
      plan3dMerchPrototypePack({
        assetId: "merch-kc-bad",
        merchType: "keycap",
        headSizeMm: 45,
        geometryCheck: { isWatertight: true, minWallThicknessMm: 2, maxOverhangDeg: 20 },
      }),
    ).toThrow(RangeError);

    // 수밀/두께/오버행 불량 시 게이트 차단
    const failedPrint = plan3dMerchPrototypePack({
      assetId: "merch-thin-figure",
      merchType: "figure",
      includeMulticolor3mf: false,
      geometryCheck: { isWatertight: false, minWallThicknessMm: 0.6, maxOverhangDeg: 68 },
    });
    expect(failedPrint.totalCredits).toBe(36);
    expect(failedPrint.printabilityGate.status).toBe("blocked");
    expect(failedPrint.printabilityGate.issuesKo).toHaveLength(3);
    expect(failedPrint.exportReady).toBe(false);
  });

  it("4. planCharacterVrmAndArPitchKit: t-pose 강제, 300K 리깅 상한, 30포즈·보행/질주 무료, USDZ(1cr), Rights BOM paid-api-commercial 게이트", () => {
    const readyKit = planCharacterVrmAndArPitchKit({
      characterId: "char-seoyeon",
      characterNameKo: "서연(주인공)",
      turnaroundImageCount: 3,
      faceCount: 180_000,
      requestedPoseMode: "t-pose",
      licenseTier: "paid-api-commercial",
      no3dAiTrainingClause: true,
      sourceArtworkSha256: ARTWORK_HASH,
      outputGlbSha256: CHAR_GLB_HASH,
    });
    expect(readyKit.status).toBe("ready");
    expect(readyKit.exportReady).toBe(true);
    expect(readyKit.poseMode).toBe("t-pose");
    expect(readyKit.vrmMtoonSpec.poseCatalogCount).toBe(30);
    expect(readyKit.vrmMtoonSpec.includedFreeLocomotion).toEqual(["walk", "run"]);
    expect(readyKit.vrmMtoonSpec.locomotionCredits).toBe(0);
    expect(readyKit.arPitchKit.format).toBe("usdz");
    expect(readyKit.arPitchKit.creditCost).toBe(AR_USDZ_EXPORT_CREDITS);
    expect(readyKit.arPitchKit.dealRoomShareable).toBe(true);
    expect(readyKit.rightsBomGate.clearanceStatus).toBe("cleared");

    // 비 T-Pose 강제 거부
    expect(() =>
      planCharacterVrmAndArPitchKit({
        characterId: "char-apose",
        characterNameKo: "에이포즈",
        faceCount: 80_000,
        requestedPoseMode: "a-pose",
        licenseTier: "paid-api-commercial",
        no3dAiTrainingClause: true,
        sourceArtworkSha256: ARTWORK_HASH,
        outputGlbSha256: CHAR_GLB_HASH,
      }),
    ).toThrow(RangeError);

    // 300K 면 초과 + 무료 티어 차단
    const blockedKit = planCharacterVrmAndArPitchKit({
      characterId: "char-free-heavy",
      characterNameKo: "초과메쉬",
      faceCount: CHARACTER_RIGGING_FACE_CAP + 1,
      licenseTier: "non-commercial-restricted",
      no3dAiTrainingClause: true,
      sourceArtworkSha256: ARTWORK_HASH,
      outputGlbSha256: CHAR_GLB_HASH,
    });
    expect(blockedKit.status).toBe("blocked");
    expect(blockedKit.riggingEligible).toBe(false);
    expect(blockedKit.rightsBomGate.commercialExportAllowed).toBe(false);
    expect(blockedKit.arPitchKit.dealRoomShareable).toBe(false);
    expect(blockedKit.exportReady).toBe(false);
    expect(blockedKit.blockReasonsKo.length).toBeGreaterThanOrEqual(2);
  });
});
