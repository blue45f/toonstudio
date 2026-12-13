import { IDBFactory } from "fake-indexeddb";
import { describe, expect, it } from "vitest";

import {
  acquireStudioBg3dSharedCharacterCaptureAuthorityLease,
  studioBg3dCapturedCharacterDigest,
  type StudioBg3dSharedCharacterCaptureAuthorityInput,
  type StudioBg3dSharedCharacterCaptureIdentity,
} from "./studio-bg3d-shared-character-capture-authority";
import {
  projectStudioBg3dShotBatchPlanForPublicArchive,
  STUDIO_BG3D_SHOT_BATCH_APP_IMPLEMENTATION_PROFILE_V1,
} from "./studio-bg3d-shot-batch";
import {
  createStudioBg3dShotBatchPlan,
  hydrateStudioBg3dShotBatchPlan,
  type StudioBg3dShotBatchPlan,
} from "./studio-bg3d-shot-batch-plan";
import { createStudioBg3dShotBatchRecoveryStore } from "./studio-bg3d-shot-batch-recovery-store";
import { isJobRecord, newJob } from "./studio-bg3d-shot-batch-recovery-validation";
import { shotAspectDocument, shotAspectPlanInput } from "./studio-bg3d-shot-framing.test-fixture";
import { StudioBg3dStreamingPng } from "./studio-bg3d-streaming-png";

const input = shotAspectPlanInput(shotAspectDocument([1, 1]));
const hash = (value: string): `sha256:${string}` => `sha256:${value.repeat(64)}`;
function actor(elementId: string, source = "a", placement = "b", model = "c"): StudioBg3dSharedCharacterCaptureIdentity {
  return {
    elementId, sourceHash: hash(source), placementHash: hash(placement),
    runtimeKey: `${elementId}:${hash(source)}`, modelRuntimeKey: `${elementId}:${hash(model)}`,
  };
}
const lead = actor("private-lead");
const guest = actor("private-guest", "d");
function cast(
  expectedCharacters = [lead, guest],
  includeCharactersInCapture = true,
  revision = 1,
) {
  const authority: StudioBg3dSharedCharacterCaptureAuthorityInput = {
    revision, includeCharactersInCapture, readinessPhase: "ready", expectedCharacters,
    capturableElementIds: expectedCharacters.map(({ elementId }) => elementId),
    pendingElementIds: [], unavailableElementIds: [], previewOnlyElementIds: [],
  };
  const result = acquireStudioBg3dSharedCharacterCaptureAuthorityLease(authority);
  if (!result.ok) throw new Error(result.code);
  return result.lease;
}
async function planFor(lease: ReturnType<typeof cast>, durability: "memory" | "durable" = "memory") {
  const result = await createStudioBg3dShotBatchPlan(input.shots, {
    ...input,
    scope: { ...input.scope, durability, workId: "cast-recovery" },
    characterDigest: studioBg3dCapturedCharacterDigest(lease),
  });
  if (!result.ok) throw new Error(result.subcode);
  return result.plan;
}

async function firstImage(plan: StudioBg3dShotBatchPlan) {
  const first = plan.shots[0];
  if (!first) throw new Error("첫 컷이 필요합니다.");
  const { width, height, requestedHeight, wasReduced } = first.capture;
  const png = new StudioBg3dStreamingPng(width, height);
  await png.appendRows(new Uint8Array(width * height * 4).fill(255), height);
  return {
    shotId: first.shotId, shotName: first.shotName, width, height,
    pass: "beauty" as const, requestedHeight, wasReduced, png: await png.finish(),
  };
}

describe("원고에 연결한 캐릭터와 컷 배치 복구", () => {
  it.each(["memory", "durable"] as const)("%s에서 같은 배경으로 중단한 컷을 같은 인물·위치일 때만 재개한다", async (durability) => {
    const store = createStudioBg3dShotBatchRecoveryStore({
      indexedDB: durability === "durable" ? new IDBFactory() : null,
      storageManager: null, heartbeat: false,
    });
    const lease = cast();
    const plan = await planFor(lease, durability);
    const image = await firstImage(plan);
    const session = await store.acquire(plan, input.sourceRevision);
    try {
      expect(session.mode).toBe(durability);
      const token = await store.startShot(session, image.shotId);
      await store.completeShot(session, token, {
        images: [image], skippedArtifacts: [], layeredPsds: [], psdFallbacks: [],
      });
      await store.startShot(session, "shot-1");
      await store.resetInterrupted(session);
    } finally {
      await store.release(session);
    }

    for (const changed of [
      cast([actor(lead.elementId, "a", "f"), guest]),
      cast([actor(lead.elementId, "f"), guest]),
      cast([actor(lead.elementId, "a", "b", "e"), guest]),
      cast([actor("private-replacement"), guest]),
      cast([guest, lead]),
      cast([lead]),
      cast([lead, guest], false),
      cast([]),
    ]) {
      const nextPlan = await planFor(changed, durability);
      expect(nextPlan.sourceDigest).toBe(plan.sourceDigest);
      expect(nextPlan.scopeDigest).toBe(plan.scopeDigest);
      expect(nextPlan.resumeKey).not.toBe(plan.resumeKey);
      const next = await store.acquire(nextPlan, input.sourceRevision);
      try {
        expect(next.images).toHaveLength(0);
        expect(next.queue.items.map(({ status }) => status)).toEqual(["pending", "pending"]);
      } finally {
        await store.release(next);
      }
    }

    const reopened = cast([lead, guest], true, 7);
    expect(lease.authorityHash).not.toBe(reopened.authorityHash);
    const resumed = await store.acquire(await planFor(reopened, durability), input.sourceRevision);
    try {
      expect(resumed.queue.items.map(({ status }) => status)).toEqual(["succeeded", "pending"]);
      expect(resumed.images.map(({ shotId }) => shotId)).toEqual([image.shotId]);
    } finally {
      await store.release(resumed);
    }
  });

  it("배경 전용 촬영은 숨긴 인물에 무관하며, 배역을 검증하지 않은 복구본을 거부한다", async () => {
    const background = await planFor(cast([]));
    const hidden = await planFor(cast([lead, guest], false, 3));
    expect(background.characterDigest).toBeNull();
    expect(hidden.resumeKey).toBe(background.resumeKey);
    expect(await hydrateStudioBg3dShotBatchPlan(background)).toEqual(background);
    const { characterDigest, ...unverified } = background;
    expect(characterDigest).toBeNull();
    expect(await hydrateStudioBg3dShotBatchPlan(unverified)).toBeNull();
    const invalid = await createStudioBg3dShotBatchPlan(input.shots, { ...input, characterDigest: lead.elementId });
    expect(invalid).toMatchObject({ ok: false, code: "invalid-capture" });
  });

  it("캐시가 같은 키를 주장해도 인물 지문이 바뀐 계획은 거부한다", async () => {
    const plan = await planFor(cast());
    const job = newJob(plan, input.sourceRevision, Date.now());
    const forged = { ...plan, characterDigest: "0".repeat(64) };
    expect(isJobRecord(job, plan)).toBe(true);
    expect(isJobRecord({ ...job, plan: forged }, plan)).toBe(false);
    expect(await hydrateStudioBg3dShotBatchPlan(forged)).toBeNull();
  });

  it("공개 ZIP 명세나 복구 계획에 배역 원본 정보를 노출하지 않는다", async () => {
    const lease = cast();
    const plan = await planFor(lease);
    const projection = await projectStudioBg3dShotBatchPlanForPublicArchive(plan, {
      appProfileId: STUDIO_BG3D_SHOT_BATCH_APP_IMPLEMENTATION_PROFILE_V1,
      sourceRevision: input.sourceRevision,
    });
    const encoded = JSON.stringify(projection);
    if (!plan.characterDigest) throw new Error("촬영한 배역의 지문이 필요합니다.");
    for (const value of ["characterDigest", plan.characterDigest, plan.resumeKey, plan.recoveryDigest, plan.scope.workId]) {
      expect(encoded).not.toContain(value);
    }
    for (const value of [lead.elementId, lead.sourceHash, lead.placementHash, lead.modelRuntimeKey, lease.authorityHash]) {
      expect(encoded).not.toContain(value);
      expect(JSON.stringify(plan)).not.toContain(value);
    }
  });
});
