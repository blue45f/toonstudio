// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Bone, Group, PerspectiveCamera, Scene } from "three";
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
import { createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { planStudioBg3dImportPlacements, snapshotStudioBg3dImportPlacements } from "./studio-bg3d-import-placement";
import { readStageEyeAnchor } from "./studio-bg3d-portrait-framing";
import { registerStudioSixPassActor } from "./studio-bg3d-six-pass-cast";
import { findStudioStageActorCatalogEntry } from "./studio-stage-actor-catalog";
import { dialogueActor } from "./studio-stage-dialogue.test-fixture";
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
    expect(call?.[4]?.some(item => item.guestGazeTarget)).toBe(false);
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

  it("마주 앉을 때 로딩이 끝난 현재 원고 주연의 눈에만 상대역의 시선을 맞춘다", async () => {
    const cast = buildCharacterStageCast({
      ...state, enabled: true, actorCount: 2, activePackId: "duo:rofan-tea-parlor",
      partnerModelId: "ts-vrm-hero-v1-rofan-duke", spacingMeters: 1.46,
    });
    if (!cast) throw new Error("출연진 누락");
    const lead = {
      elementId: "main", stageTransform: cast.lead, label: "지후", runtimeKey: "lead",
      placementHash: "sha256:placement", sourceHash: "sha256:source",
    } as const;
    const { root, model } = await dialogueActor("academy-male", 0, "chair-seated");
    createStudioBg3dThreePoseController(root).applyFromRestPose(model.pose);
    const camera = new PerspectiveCamera(), body = new Group().add(root);
    body.position.fromArray(model.position);
    body.rotation.set(...model.rotation);
    body.scale.fromArray(model.scale);
    body.userData.studioShared3dCharacterElementId = lead.elementId;
    new Scene().add(camera, body);
    body.updateMatrixWorld(true);
    registerStudioSixPassActor(body, lead);
    const eyes = readStageEyeAnchor(body);
    expect(eyes).toBeDefined();
    const importer = vi.fn<NonNullable<StudioStageSpawnerHostLike["importMarketplaceModelFiles"]>>().mockResolvedValue(true);
    const { signal } = new AbortController();
    const host = {
      captureRef: { current: { camera } }, sharedCharacters: [lead], sharedCharacterCaptureElementIds: ["main"],
      sharedCharacterStatuses: { lead: "ready" as const }, importMarketplaceModelFiles: importer,
      beginStageImport: () => ({ signal, isCurrent: () => true, allowInitialCamera: false }),
    };
    expect(await placeStageGuests(host, cast, "main", signal, fetchAsset)).toBe(true);
    const item = importer.mock.calls[0]?.[4]?.[0];
    if (!item) throw new Error("상대역 누락");
    expect(item).toMatchObject({ poseId: "chair-seated", relaxedHands: true, guestGazeTarget: eyes });
    const copy = snapshotStudioBg3dImportPlacements([item], ["glb"])[0];
    expect(copy?.guestGazeTarget).toEqual(eyes);
    expect(copy?.position).not.toBe(item.position);
    expect(() => snapshotStudioBg3dImportPlacements([item, item], ["glb", "glb"])).toThrow();
    expect(await placeStageGuests(host, cast, "main", signal, (url, init) => {
      registerStudioSixPassActor(body, { ...lead, sourceHash: "sha256:another" });
      return fetchAsset(url, init);
    })).toBe(true);
    expect(importer.mock.calls[1]?.[4]?.[0]?.guestGazeTarget).toBeUndefined();
  });

  it("주연 보기는 현재 원고에 등록된 눈 중심을 두 사람에게 한 번만 전달한다", async () => {
    const cast = buildCharacterStageCast({
      ...state, enabled: true, actorCount: 3, activePackId: "ensemble:trio-lead-focus", spacingMeters: 0.95,
    });
    if (!cast) throw new Error("출연진 누락");
    const lead = {
      elementId: "main", stageTransform: cast.lead, label: "주연", runtimeKey: "lead",
      placementHash: "sha256:placement", sourceHash: "sha256:source",
    } as const;
    const camera = new PerspectiveCamera(), body = new Group(), left = new Bone(), right = new Bone();
    left.name = "TS_EyeL";
    right.name = "TS_EyeR";
    left.position.set(-0.03, 1.6, 0.08);
    right.position.set(0.03, 1.58, 0.08);
    body.userData.studioShared3dCharacterElementId = lead.elementId;
    body.add(left, right);
    body.position.set(0.11, 0, 0.25);
    new Scene().add(camera, body);
    const importer = vi.fn<NonNullable<StudioStageSpawnerHostLike["importMarketplaceModelFiles"]>>().mockResolvedValue(true);
    const { signal } = new AbortController();
    const host = {
      captureRef: { current: { camera } }, sharedCharacters: [lead], importMarketplaceModelFiles: importer,
      beginStageImport: () => ({ signal, isCurrent: () => true, allowInitialCamera: false }),
    };
    registerStudioSixPassActor(body, { ...lead, sourceHash: "sha256:previous" });
    expect(await placeStageGuests(host, cast, "main", signal, fetchAsset)).toBe(false);
    registerStudioSixPassActor(body, lead);
    expect(await placeStageGuests({ ...host, sharedCharacterStatuses: { lead: "loading" } }, cast, "main", signal, fetchAsset)).toBe(false);
    const seated = { ...cast, guests: cast.guests.map(guest => ({ ...guest, poseId: "chair-seated" })) };
    expect(await placeStageGuests(host, seated, "main", signal, fetchAsset)).toBe(false);
    expect(await placeStageGuests(host, cast, "main", signal, fetchAsset)).toBe(true);
    expect(importer).toHaveBeenCalledOnce();
    const placements = importer.mock.calls[0]?.[4];
    expect(placements).toHaveLength(2);
    for (const item of placements ?? []) {
      expect(item).toMatchObject({ poseId: "relaxed-stand", relaxedHands: true });
      expect(item.guestGazeTarget).toEqual([expect.closeTo(0.11, 8), expect.closeTo(1.59, 8), expect.closeTo(0.33, 8)]);
    }
  });

  it("주연 눈 위치는 불러오기 직전에 복사하고 다른 포즈와 잘못된 값에는 허용하지 않는다", () => {
    const file = new File([], "guest.glb");
    const options = { classification: "character", poseId: "relaxed-stand", relaxedHands: true } as const;
    const point: [number, number, number] = [0, 1.63, 0.34];
    const planned = planStudioBg3dImportPlacements([file], new Set([file]), [
      { format: "glb", primary: file, primaryPath: file.name },
    ], [{ ...options, guestGazeTarget: point }]);
    point[1] = Number.NaN;
    expect(planned[0]?.guestGazeTarget).toEqual([0, 1.63, 0.34]);
    expect(() => snapshotStudioBg3dImportPlacements([{ ...options, guestGazeTarget: point }], ["glb"])).toThrow();
    expect(() => snapshotStudioBg3dImportPlacements([{
      ...options, poseId: "chair-seated", guestGazeTarget: [0, 1, 0],
    }], ["glb"])).toThrow();
  });
});
