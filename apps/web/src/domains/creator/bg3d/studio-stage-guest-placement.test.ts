// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";

import {
  CHARACTER_SHAPER_DUO_POSE_PACKS,
  DUO_PARTNER_MODEL_OPTIONS,
  buildCharacterStageCast,
  createDefaultDuoSceneState,
  resolveDuoSceneActors,
} from "../character-platform/sculpt-workspace/character-sculpt-duo-scene";
import { listCharacterSlotEntries } from "../character-platform/sculpt-workspace/character-sculpt-catalog";
import { CAMERA_PRESETS } from "../vrm/studio-vrm-poser-catalogs";
import { findPoseById } from "../vrm/studio-vrm-poser-helpers";
import { findStudioStageActorCatalogEntry } from "./studio-stage-actor-catalog";
import { canFrameIncomingCast } from "./studio-stage-linked-cast";
import { placeStageGuests } from "./studio-stage-guest-placement";
import { STUDIO_STAGE_ACTING_POSE_PRESETS } from "./studio-stage-pose-presets";

import type { StudioStageSpawnerHostLike } from "./studio-stage-actor-spawner";

const state = createDefaultDuoSceneState();
const publicDir = join(dirname(fileURLToPath(import.meta.url)), "../../../../public");
const fetchAsset: typeof fetch = async (input) => {
  const pathname = new URL(String(input), "https://toonstudio.local").pathname;
  return new Response(Uint8Array.from(readFileSync(join(publicDir, pathname))));
};

describe("캐릭터 작업실의 출연진 배치", () => {
  it("원고에 쓸 수 있는 상대역만 배경 카탈로그의 실제 파일에 연결한다", () => {
    expect(buildCharacterStageCast(state)).toBeUndefined();
    expect(DUO_PARTNER_MODEL_OPTIONS).toHaveLength(8);
    for (const option of DUO_PARTNER_MODEL_OPTIONS) {
      expect(findStudioStageActorCatalogEntry(option.id)).toMatchObject({
        kind: "vrm-character", labelKo: option.labelKo, rightsLicenseTier: "CC0-1.0",
      });
    }
  });

  it.each(CHARACTER_SHAPER_DUO_POSE_PACKS)("$labelKo의 주연과 상대역은 각 편집기의 실제 포즈를 사용한다", pack => {
    const active = {
      ...state, enabled: true, activePackId: pack.id, partnerModelId: pack.actors[1]?.modelId ?? "",
      spacingMeters: pack.defaultSpacingMeters,
    };
    const [lead] = resolveDuoSceneActors(active);
    expect(CAMERA_PRESETS.map(item => item.id)).toContain(pack.recommendedCameraId);
    if (!lead) throw new Error("주연 정보 누락");
    expect(findPoseById(lead.poseId)?.id).toBe(lead.poseId);
    expect(listCharacterSlotEntries("pose").some(entry =>
      entry.apply.kind === "pose" && entry.apply.presetId === lead.poseId)).toBe(true);
    const cast = buildCharacterStageCast(active);
    if (!cast) throw new Error("출연진 누락");
    expect(cast.guests).toHaveLength(pack.actors.length - 1);
    for (const guest of cast.guests) {
      expect(STUDIO_STAGE_ACTING_POSE_PRESETS.some(item => item.id === guest.poseId)).toBe(true);
      expect(DUO_PARTNER_MODEL_OPTIONS.some(item => item.id === guest.modelId)).toBe(true);
      expect(Math.abs(cast.lead.position[0] - guest.position[0])).toBeCloseTo(pack.defaultSpacingMeters);
    }
  });

  it("입력한 방향과 간격, 자세를 두 모델에 묶어 한 번 반영한다", async () => {
    const cast = buildCharacterStageCast({
      ...state, enabled: true, activePackId: "ensemble:trio-hero-formation",
      actorCount: 3, spacingMeters: 1.2, swapped: true, supportModelId: "ts-vrm-hero-v1-academy-male",
    });
    if (!cast) throw new Error("출연진 누락");
    const importer = vi.fn<NonNullable<StudioStageSpawnerHostLike["importMarketplaceModelFiles"]>>().mockResolvedValue(true);
    const controller = new AbortController();
    const host = {
      sharedCharacters: [{ elementId: "main", stageTransform: cast.lead, label: "주연", runtimeKey: "lead", placementHash: "sha256:test" }],
      importMarketplaceModelFiles: importer,
      beginStageImport: () => ({ signal: controller.signal, isCurrent: () => true, allowInitialCamera: true }),
    } satisfies StudioStageSpawnerHostLike;
    expect(await placeStageGuests(host, cast, "main", controller.signal, fetchAsset)).toBe(true);
    expect(importer).toHaveBeenCalledTimes(1);
    const [call] = importer.mock.calls;
    expect(call?.[0].map(file => file.name)).toEqual(cast.guests.map(actor => actor.modelId + ".vrm"));
    expect(call?.[4]).toMatchObject([
      { position: [1.2, 0, -0.25], rotationYRadians: -0.22, poseId: "relaxed-stand", relaxedHands: true },
      { position: [-1.2, 0, -0.25], rotationYRadians: 0.22, poseId: "contrapposto-idle", relaxedHands: true },
    ]);
    expect(call?.[5]).toMatchObject({ target: [0, 1.1, 0], fovDegrees: 32 });
    const fresh = {
      ...host, operation: "insert" as const, sharedCharacterCaptureElementIds: ["main"],
      liveSharedSceneSession: { enteringElementId: "main", enteringCast: cast },
    };
    expect(canFrameIncomingCast(fresh)).toBe(true);
    expect(canFrameIncomingCast({ ...fresh, canUndo: true })).toBe(false);
    expect(canFrameIncomingCast({ ...fresh, liveSharedSceneSession: undefined })).toBe(false);
    expect(await placeStageGuests(host, cast, "other", controller.signal, fetchAsset)).toBe(false);
    expect(await placeStageGuests({ ...host, customModels: [{ id: "previous" }] }, cast, "main", controller.signal, fetchAsset)).toBe(false);
    const cancel = new AbortController();
    expect(await placeStageGuests(host, cast, "main", cancel.signal, (url, init) => {
      cancel.abort();
      return fetchAsset(url, init);
    })).toBe(false);
    expect(importer).toHaveBeenCalledTimes(1);
  });
});
