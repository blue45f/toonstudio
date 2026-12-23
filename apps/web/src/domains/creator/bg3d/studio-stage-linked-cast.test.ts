/** 작업실이 발을 바닥에 맞춘 높이 때문에 첫 장소의 하늘·원경·구도가 빠지지 않는지 실제 캐릭터로 확인한다. */
import { VRMUtils, type VRM } from "@pixiv/three-vrm";
import { PerspectiveCamera, Scene } from "three";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { EXTRA_POSE_PRESETS } from "../studio-pose-presets";
import { loadBundledCharacter } from "../vrm/studio-vrm-bundled-character.test-fixture";
import { studioVrmPoseHeightOnFloor } from "../vrm/studio-vrm-pose-floor";
import { buildStudioVrmSpawnPose } from "../vrm/studio-vrm-poser-helpers";
import {
  STUDIO_VRM_LINKED_APPEARANCE_PROJECTION_PLAN_KIND, STUDIO_VRM_LINKED_APPEARANCE_PROJECTION_PLAN_VERSION,
} from "../vrm/studio-vrm-linked-appearance-projection-plan";
import { applyPoserVisualState } from "../vrm/studio-vrm-poser-utils";
import { retargetStudioVrmPresetPose } from "../vrm/studio-vrm-preset-retarget";
import { rememberStagePortraitRig } from "./studio-bg3d-portrait-framing";
import { registerStudioSixPassActor } from "./studio-bg3d-six-pass-cast";
import { canFrameIncomingCast } from "./studio-stage-linked-cast";

type Position = readonly [number, number, number];

const canFrameAt = (position: Position, rotationY = 0) => canFrameIncomingCast({
  operation: "insert", sharedCharacterCaptureElementIds: ["lead"], primitives: [], customModels: [],
  sharedCharacters: [{
    elementId: "lead", label: "주연", runtimeKey: "lead", placementHash: "sha256:test", stageTransform: { position, rotationY },
  }],
});

describe.each(["toonstudio-hero-v1/academy-female.vrm", "sample.vrm", "Teddy.vrm"])("%s를 처음 보낸 장면", file => {
  let vrm: VRM;
  beforeAll(async () => { vrm = await loadBundledCharacter(file); });
  afterAll(() => { VRMUtils.deepDispose(vrm.scene); });

  const heightOf = (id: string) => {
    const preset = EXTRA_POSE_PRESETS.find(pose => pose.id === id);
    if (!preset) throw new Error("없는 자세입니다: " + id);
    return studioVrmPoseHeightOnFloor(vrm, { bones: retargetStudioVrmPresetPose(vrm, preset.bones) });
  };

  it("발을 바닥에 맞춘 높이가 있어도 선 인물에는 시작 구도를 쓴다", () => {
    const heights = [...["a", "b", "c", "d"].map(id => buildStudioVrmSpawnPose(vrm, id).yOffset), heightOf("xp_wave_greeting")];
    expect(Math.max(...heights)).toBeGreaterThan(0.001);
    for (const y of heights) expect(canFrameAt([0, y, 0]), String(y)).toBe(true);
  });

  it("앉은 인물에는 선 인물용 구도를 쓰지 않는다", () => {
    for (const id of ["xp_chair_sit", "xp_sit_floor"]) expect(canFrameAt([0, heightOf(id), 0]), id).toBe(false);
  });
});

describe("발이 원점보다 20cm 넘게 아래로 내려오는 레이디코이를 처음 보낸 장면", () => {
  const actor = { elementId: "lead", label: "주연", runtimeKey: "lead", sourceHash: "sha256:source", placementHash: "sha256:test",
    compatibility: { roundTrip: "source-authority-preserved", supportedPreview: [], previewOmissions: [], appearanceProjection: {
      kind: STUDIO_VRM_LINKED_APPEARANCE_PROJECTION_PLAN_KIND, version: STUDIO_VRM_LINKED_APPEARANCE_PROJECTION_PLAN_VERSION,
      signature: "sha256:test", wardrobe: { status: "empty" }, handProps: { status: "empty" } } } } as const;
  const camera = new PerspectiveCamera();
  let vrm: VRM;
  beforeAll(async () => {
    vrm = await loadBundledCharacter("LadyKoi.vrm");
    new Scene().add(camera, vrm.scene);
    vrm.scene.userData.studioShared3dCharacterElementId = actor.elementId;
    rememberStagePortraitRig(vrm.scene, vrm.humanoid);
  });
  afterAll(() => { VRMUtils.deepDispose(vrm.scene); });

  /** 화면에 올린 인물을 `y` 높이에 세우고 첫 화면 구도를 써도 되는지 묻는다. */
  const canFrameShown = (pose: Omit<Parameters<typeof applyPoserVisualState>[1], "yOffset">, y: number) => {
    applyPoserVisualState(vrm, { ...pose, yOffset: y });
    vrm.update(0);
    const unregister = registerStudioSixPassActor(vrm.scene, actor);
    try {
      return canFrameIncomingCast({
        operation: "insert", sharedCharacterCaptureElementIds: ["lead"], captureRef: { current: { camera } },
        sharedCharacters: [{ ...actor, stageTransform: { position: [0, y, 0], rotationY: 0 } }],
      });
    } finally {
      unregister?.();
    }
  };

  it("바닥을 딛고 서면 시작 구도를 쓰고, 거기서 띄우거나 화면에 없으면 쓰지 않는다", () => {
    for (const id of ["a", "b", "c", "d"]) {
      const { bones, fingerEdits, yOffset } = buildStudioVrmSpawnPose(vrm, id);
      expect(yOffset).toBeGreaterThan(0.2);
      expect(canFrameShown({ bones, fingerEdits }, yOffset), id).toBe(true);
      expect(canFrameShown({ bones, fingerEdits }, yOffset + 0.1), id).toBe(false);
      expect(canFrameAt([0, yOffset, 0]), id).toBe(false);
    }
  });

  it("의자에 앉으면 선 인물용 구도를 쓰지 않는다", () => {
    const preset = EXTRA_POSE_PRESETS.find(pose => pose.id === "xp_chair_sit");
    if (!preset) throw new Error("앉은 자세가 없습니다.");
    const bones = retargetStudioVrmPresetPose(vrm, preset.bones);
    expect(canFrameShown({ bones }, studioVrmPoseHeightOnFloor(vrm, { bones }))).toBe(false);
  });
});

it("옆으로 옮기거나 돌리거나 띄운 인물의 구도는 그대로 둔다", () => {
  expect(canFrameAt([0, 0, 0])).toBe(true);
  for (const position of [[0.01, 0, 0], [0, 0, -0.01], [0, 0.1, 0], [0, -0.1, 0]] as const) {
    expect(canFrameAt(position), position.join()).toBe(false);
  }
  expect(canFrameAt([0, 0, 0], 0.01)).toBe(false);
});
