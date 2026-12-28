import { STUDIO_STAGE_AUTO_FRAMING_PROFILE, STUDIO_STAGE_SHOT_FRAMING_PROFILE } from "./studio-bg3d-shot-framing-contract";
import { describe, expect, it } from "vitest";
import { createStudioBg3dShotBatchPlan, hydrateStudioBg3dShotBatchPlan, isStudioBg3dShotBatchPlan } from "./studio-bg3d-shot-batch-plan";
import { createStudioBg3dShotBatchPublicRenderPlan, isStudioBg3dShotBatchPublicRenderPlan,
  projectStudioBg3dShotBatchPlanForPublicArchive, STUDIO_BG3D_SHOT_BATCH_APP_IMPLEMENTATION_PROFILE_V1 } from "./studio-bg3d-shot-batch";
import { verifyStudioBg3dShotBatchPublicRenderDigest } from "./studio-bg3d-shot-batch-public-digest";
import { FRAMING_OWNER, shotAspectDocument, shotAspectPlanInput } from "./studio-bg3d-shot-framing.test-fixture";

async function validPlan(input = shotAspectPlanInput()) {
  const result = await createStudioBg3dShotBatchPlan(input.shots, input);
  if (!result.ok) throw new Error(JSON.stringify(result));
  return result.plan;
}

describe("컷별 안전 프레임 배치 계획", () => {
  it("정사각·세로·자동 비율을 각각 동결하고 공개 ZIP 명세까지 같은 digest로 왕복한다", async () => {
    const input = shotAspectPlanInput(), plan = await validPlan(input);
    expect(plan.shots.map(shot => [shot.capture.width, shot.capture.height])).toEqual([[640, 640], [360, 640], [1138, 640]]);
    expect(plan.shots.map(shot => shot.capture.exportAspectRatio)).toEqual([1, 9 / 16, null]);
    expect(await hydrateStudioBg3dShotBatchPlan(JSON.parse(JSON.stringify(plan)))).toEqual(plan);
    const publicPlan = await projectStudioBg3dShotBatchPlanForPublicArchive(plan, {
      appProfileId: STUDIO_BG3D_SHOT_BATCH_APP_IMPLEMENTATION_PROFILE_V1, sourceRevision: input.sourceRevision,
    });
    expect(createStudioBg3dShotBatchPublicRenderPlan(publicPlan)).toEqual(publicPlan);
    expect(publicPlan.shots.map(shot => shot.capture.exportAspectRatio)).toEqual([1, 9 / 16, null]);
    expect(await verifyStudioBg3dShotBatchPublicRenderDigest(publicPlan)).toBe(true);
    expect(Object.isFrozen(publicPlan.shots[0]?.capture)).toBe(true);
  });

  it("같은 정수 해상도여도 다른 프레임은 복구 키와 공개 렌더 digest를 공유하지 않는다", async () => {
    const input = shotAspectPlanInput(shotAspectDocument([1]));
    const plan = await validPlan(input), slightlyDifferent = await validPlan(shotAspectPlanInput(shotAspectDocument([1.000001])));
    expect(plan.shots[0]?.capture.width).toBe(slightlyDifferent.shots[0]?.capture.width);
    expect(plan.resumeKey).not.toBe(slightlyDifferent.resumeKey);
    const publicPlan = await projectStudioBg3dShotBatchPlanForPublicArchive(plan, {
      appProfileId: STUDIO_BG3D_SHOT_BATCH_APP_IMPLEMENTATION_PROFILE_V1, sourceRevision: input.sourceRevision,
    });
    const forged = { ...publicPlan, shots: publicPlan.shots.map(shot => ({ ...shot, capture: { ...shot.capture, exportAspectRatio: 1.000001 } })) };
    expect(isStudioBg3dShotBatchPublicRenderPlan(forged)).toBe(true);
    expect(await verifyStudioBg3dShotBatchPublicRenderDigest(forged)).toBe(false);
  });

  it("같은 장면도 편집창 중앙을 자르는 컷과 촬영 비율로 펼친 구도를 섞어 복구하지 않는다", async () => {
    const doc = shotAspectDocument([16 / 9, 9 / 16, null]);
    const source = shotAspectPlanInput(doc, { ...FRAMING_OWNER, framingProfileId: STUDIO_STAGE_SHOT_FRAMING_PROFILE });
    const stage = await validPlan(source), crop = await validPlan(shotAspectPlanInput(doc));
    expect(stage.resumeKey).not.toBe(crop.resumeKey);
    expect(stage.shots.map(s => s.capture)).toEqual(crop.shots.map(s => s.capture));
    expect(await hydrateStudioBg3dShotBatchPlan(JSON.parse(JSON.stringify(stage)))).toEqual(stage);
    const plan = await projectStudioBg3dShotBatchPlanForPublicArchive(stage, {
      appProfileId: STUDIO_BG3D_SHOT_BATCH_APP_IMPLEMENTATION_PROFILE_V1, sourceRevision: source.sourceRevision,
    });
    expect(plan.captureProfile.framingProfileId).toBe(STUDIO_STAGE_SHOT_FRAMING_PROFILE);
    expect(isStudioBg3dShotBatchPublicRenderPlan(plan)).toBe(true);
    expect(await verifyStudioBg3dShotBatchPublicRenderDigest(plan)).toBe(true);
    expect(await verifyStudioBg3dShotBatchPublicRenderDigest({
      ...plan, captureProfile: { ...plan.captureProfile, framingProfileId: FRAMING_OWNER.framingProfileId },
    })).toBe(false);
  });

  it("자동 구도의 바깥 비율만 달라져도 같은 크기의 이전 픽셀은 복구하지 않는다", async () => {
    const doc = shotAspectDocument([9 / 16, null, undefined]);
    const source = shotAspectPlanInput(doc, { ...FRAMING_OWNER, framingProfileId: STUDIO_STAGE_SHOT_FRAMING_PROFILE });
    const withViewport = (aspect: number) => validPlan({ ...source, capture: {
      owner: { ...source.capture.owner, framingProfileId: STUDIO_STAGE_AUTO_FRAMING_PROFILE, exportAspectRatio: aspect },
      shots: source.capture.shots.map(shot => shot.exportAspectRatio === null ? { ...shot, width: Math.round(640 * aspect) } : shot),
    } });
    const plan = await withViewport(4 / 3), resized = await withViewport(4 / 3 + 0.000001);
    expect(plan.shots.map(shot => [shot.capture.exportAspectRatio, shot.capture.width]))
      .toEqual([[9 / 16, 360], [null, 853], [16 / 9, 1138]]);
    expect(plan.shots).toEqual(resized.shots);
    expect(plan.resumeKey).not.toBe(resized.resumeKey);
    expect((await withViewport(16 / 9)).resumeKey).not.toBe((await validPlan(source)).resumeKey);
    expect(await hydrateStudioBg3dShotBatchPlan(JSON.parse(JSON.stringify(plan)))).toEqual(plan);
    const { exportAspectRatio: _aspect, ...missing } = plan.captureOwner;
    expect(isStudioBg3dShotBatchPlan({ ...plan, captureOwner: missing })).toBe(false);
    const manifest = await projectStudioBg3dShotBatchPlanForPublicArchive(plan, {
      appProfileId: STUDIO_BG3D_SHOT_BATCH_APP_IMPLEMENTATION_PROFILE_V1, sourceRevision: source.sourceRevision,
    });
    expect(isStudioBg3dShotBatchPublicRenderPlan(manifest)).toBe(true);
    expect(await verifyStudioBg3dShotBatchPublicRenderDigest(manifest)).toBe(true);
    expect(await verifyStudioBg3dShotBatchPublicRenderDigest({
      ...manifest, captureProfile: { ...manifest.captureProfile, exportAspectRatio: 4 / 3 + 0.000001 },
    })).toBe(false);
  });

  it("새 프로필의 누락·왜곡 비율과 알 수 없는 프로필을 거부한다", async () => {
    const input = shotAspectPlanInput();
    const missing = input.capture.shots.map(({ exportAspectRatio: _aspect, ...shot }) => shot);
    expect((await createStudioBg3dShotBatchPlan(input.shots, { ...input, capture: { ...input.capture, shots: missing } })).ok).toBe(false);
    const plan = await validPlan(input);
    expect(isStudioBg3dShotBatchPlan({ ...plan, shots: plan.shots.map(shot => ({ ...shot, capture: { ...shot.capture, exportAspectRatio: 0.75 } })) })).toBe(false);
    expect(isStudioBg3dShotBatchPlan({ ...plan, captureOwner: { ...plan.captureOwner, framingProfileId: "unreviewed" } })).toBe(false);
    const publicPlan = await projectStudioBg3dShotBatchPlanForPublicArchive(plan, {
      appProfileId: STUDIO_BG3D_SHOT_BATCH_APP_IMPLEMENTATION_PROFILE_V1, sourceRevision: input.sourceRevision,
    });
    expect(isStudioBg3dShotBatchPublicRenderPlan({ ...publicPlan, shots: publicPlan.shots.map(shot => {
      const { exportAspectRatio: _aspect, ...capture } = shot.capture; return { ...shot, capture };
    }) })).toBe(false);
  });

  it("기존 v2 계획의 누락 필드와 해석을 보존하고 새 crop 계획과 복구 결과를 섞지 않는다", async () => {
    const { framingProfileId: _profile, ...legacyOwner } = FRAMING_OWNER;
    const document = shotAspectDocument([undefined, undefined]);
    const legacy = await validPlan(shotAspectPlanInput(document, legacyOwner));
    expect(legacy.version).toBe(2);
    expect(legacy.captureOwner).not.toHaveProperty("framingProfileId");
    expect(legacy.shots.every(shot => !Object.hasOwn(shot.capture, "exportAspectRatio"))).toBe(true);
    expect(await hydrateStudioBg3dShotBatchPlan(JSON.parse(JSON.stringify(legacy)))).toEqual(legacy);
    const current = await validPlan(shotAspectPlanInput(document));
    expect(current.shots.map(shot => [shot.capture.width, shot.capture.height])).toEqual(legacy.shots.map(shot => [shot.capture.width, shot.capture.height]));
    expect(current.resumeKey).not.toBe(legacy.resumeKey);
    const mixedLegacy = shotAspectPlanInput(shotAspectDocument([1, 9 / 16]), legacyOwner);
    expect((await createStudioBg3dShotBatchPlan(mixedLegacy.shots, mixedLegacy)).ok).toBe(false);
  });
});
