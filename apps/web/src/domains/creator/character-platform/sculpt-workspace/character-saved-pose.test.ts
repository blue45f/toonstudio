import { Quaternion } from "three";
import { describe, expect, it } from "vitest";

import { vrmPoserHostFixture } from "../runtime/__fixtures__/vrm-poser-host.test-fixture";
import { CharacterAuthoringAuthority } from "../application/character-authoring-authority";
import { createCharacterDocumentV2, projectCharacterRecipeV1 } from "../document/character-document";
import { migrateCharacterDocumentV2ToV3 } from "../document/character-document-document";
import { captureCharacterPoseRuntimeV3 } from "../pose-document/character-pose-runtime-adapter";
import { createAuthoringPoseVrm } from "../runtime/__fixtures__/character-authoring-vrm";
import { lowestCharacterPoseHeight } from "../runtime/character-pose-floor";
import { EXTRA_POSE_PRESETS } from "../../studio-pose-presets";
import { loadBundledCharacter } from "../../vrm/studio-vrm-bundled-character.test-fixture";
import { studioVrmPoseHeightOnFloor } from "../../vrm/studio-vrm-pose-floor";
import { EMPTY_STUDIO_VRM_POSE_TRANSLATIONS } from "../../vrm/studio-vrm-pose-translations";
import { applyPoserVisualState } from "../../vrm/studio-vrm-poser-utils";
import { applyCharacterSavedPose } from "./character-saved-pose";
import { createEmptyCharacterRecipe } from "./character-sculpt-recipe";

import type { StudioPoseScope } from "../../vrm/humanoid-bones";
import type { CustomPose } from "../../vrm/StudioVrmPoserTypes";

function fixture(lockedPoseBones: readonly string[] = [], changes: Partial<CustomPose> = {}, vrm = createAuthoringPoseVrm()) {
  const capture = () => captureCharacterPoseRuntimeV3({ source: vrm, poseId: "before", generationId: 0, includeFingers: true });
  const recipe = createEmptyCharacterRecipe();
  const authority = new CharacterAuthoringAuthority({
    ...migrateCharacterDocumentV2ToV3(createCharacterDocumentV2({
      documentId: "character:saved-poses", model: { assetId: "hero", assetVersion: "1", contentSha256: null,
        mode: "canonical", topologyFamily: "toon-standard", topologyRevision: "v1", rigRevision: "v1", morphRevision: "v1", rendererRevision: "v1" },
      compatibility: { grade: "canonical", supported: [], partial: [], unsupported: [], sourceRevision: "v1" },
      recipe: projectCharacterRecipeV1(recipe), colors: recipe.colors, now: "2026-09-27T00:00:00.000Z",
    })),
    pose: capture(),
  });
  const saved: CustomPose = {
    id: "custom-1", label: "작별 인사", yOffset: 0.4, expressionWeights: { happy: 0.7 },
    poseTranslations: { ...EMPTY_STUDIO_VRM_POSE_TRANSLATIONS, root: [1, 0, -2] },
    bones: {
      leftHand: { rotation: [0.15, 0.1, -0.6] }, leftIndexProximal: { rotation: [0, 0.1, 0.55] },
      rightIndexProximal: { rotation: [0, 0.1, -0.6] }, leftUpperArm: { rotation: [0.2, 0.3, 0.4] },
      rightUpperLeg: { rotation: [0.4, 0, 0] },
    },
    ...changes,
  };
  const h = {
    vrm, status: "ready", activeModelId: "hero", lockedPoseBones, preserveExpression: false,
    savedPoses: [saved], savedPosesRef: { current: [saved] },
  };
  const snapshot = authority.getSnapshot();
  const owner = { authority, snapshot, hydrated: true, dispatch: authority.dispatch.bind(authority) };
  const apply = (scope: StudioPoseScope = "full", percent?: number) =>
    applyCharacterSavedPose(vrmPoserHostFixture(h), owner, ["happy"], saved, scope, "작별 인사", percent);
  return { authority, h, saved, capture, apply, before: snapshot.document };
}

describe("기본 캐릭터 작업실에서 내 포즈 적용", () => {
  it("저장할 때 자동으로 둔 손목의 보이는 각도를 팔과 함께 기록하고 한 번에 되돌린다", () => {
    const vrm = createAuthoringPoseVrm();
    const wrist = vrm.humanoid.getNormalizedBoneNode("leftHand");
    if (!wrist) throw new Error("왼손목이 없어요.");
    const bones: CustomPose["bones"] = {
      leftUpperArm: { rotation: [0, 0, -1.2] }, leftLowerArm: { rotation: [0.01, -0.3, 0] },
    };
    applyPoserVisualState(vrm, { bones });
    const automatic = wrist.quaternion.clone();
    wrist.rotation.set(1.22, 0.15, -0.45, "YXZ");
    const manual = wrist.quaternion.clone();
    const saved = { bones, poseBasis: "canonical-positive-z-v1" as const };
    for (const percent of [50, 100]) {
      const f = fixture([], saved, vrm);
      expect(f.apply("upper", percent)).toEqual({ ok: true, skipped: 0 });
      const { document, historyLength } = f.authority.getSnapshot();
      const after = new Quaternion(...document.pose.bones.leftHand);
      expect(after.angleTo(manual.clone().slerp(automatic, percent / 100))).toBeLessThan(1e-6);
      expect(document.pose.bones.rightHand).toEqual(f.before.pose.bones.rightHand);
      expect(f.capture()).toEqual(f.before.pose);
      expect(historyLength).toBe(1);
      expect(f.authority.undo()).toBe(true);
      expect(f.authority.getSnapshot().document.pose).toEqual(f.before.pose);
      expect(f.authority.redo()).toBe(true);
      expect(f.authority.getSnapshot().document.pose).toEqual(document.pose);
    }
    const locked = fixture(["leftHand"], saved, vrm);
    expect(locked.apply("full")).toEqual({ ok: true, skipped: 1 });
    expect(locked.authority.getSnapshot().document.pose.bones.leftHand).toEqual(locked.before.pose.bones.leftHand);
  });

  it("저장한 왼손을 적용하면 오른손만 다음 포즈를 따라가고 한 번에 되돌린다", () => {
    const { authority, before, h, saved } = fixture();
    authority.replaceDocument({ ...before, pose: { ...before.pose, presetHands: ["left", "right"] } });
    const owner = { authority, snapshot: authority.getSnapshot(), hydrated: true, dispatch: authority.dispatch.bind(authority) };
    expect(applyCharacterSavedPose(vrmPoserHostFixture(h), owner, [], saved, "left-hand", "인사", 50))
      .toEqual({ ok: true, skipped: 0 });
    expect(authority.getSnapshot().document.pose.presetHands).toEqual(["right"]);
    expect(authority.undo()).toBe(true);
    expect(authority.getSnapshot().document.pose.presetHands).toEqual(["left", "right"]);
  });

  it("왼손만 고르면 손목과 손가락을 한 명령으로 적용하고 나머지 관절·표정·위치는 지킨다", () => {
    const f = fixture();
    const original = structuredClone(f.saved);
    expect(f.apply("left-hand")).toEqual({ ok: true, skipped: 0 });
    const { document: after, historyLength } = f.authority.getSnapshot();
    expect(historyLength).toBe(1);
    const { leftHand, leftIndexProximal, ...remaining } = after.pose.bones;
    expect(leftHand).not.toEqual(f.before.pose.bones.leftHand);
    expect(leftIndexProximal).not.toEqual(f.before.pose.bones.leftIndexProximal);
    expect({ ...remaining, leftHand: f.before.pose.bones.leftHand, leftIndexProximal: f.before.pose.bones.leftIndexProximal })
      .toEqual(f.before.pose.bones);
    expect(after.expression).toEqual(f.before.expression);
    expect(after.pose.root).toEqual(f.before.pose.root);
    expect(f.capture()).toEqual(f.before.pose);
    expect(f.h.savedPoses).toEqual([original]);
    const owner = { authority: f.authority, snapshot: f.authority.getSnapshot(), hydrated: true, dispatch: f.authority.dispatch.bind(f.authority) };
    expect(applyCharacterSavedPose(vrmPoserHostFixture(f.h), owner, [], f.saved, "left-hand", "작별 인사"))
      .toEqual({ ok: true, skipped: 0, unchanged: true });
    expect(f.authority.getSnapshot().historyLength).toBe(1);
    expect(f.authority.undo()).toBe(true);
    expect(f.authority.getSnapshot().document.pose).toEqual(f.before.pose);
    expect(f.authority.redo()).toBe(true);
    expect(f.authority.getSnapshot().document.pose).toEqual(after.pose);
  });

  it("전신은 저장한 위치와 표정까지 복원하며 잠긴 팔은 유지한다", () => {
    const f = fixture(["leftUpperArm"]);
    expect(f.apply()).toEqual({ ok: true, skipped: 1 });
    const { document } = f.authority.getSnapshot();
    expect(document.pose.bones.leftUpperArm).toEqual(f.before.pose.bones.leftUpperArm);
    expect(document.pose.bones.rightUpperLeg).not.toEqual(f.before.pose.bones.rightUpperLeg);
    expect(document.pose.root.position).toEqual([1, 0.4, -2]);
    expect(document.expression.weights).toEqual({ happy: 0.7 });
    expect(f.apply("right-hand")).toEqual({ ok: false, reason: "busy" });
    expect(f.authority.getSnapshot().historyLength).toBe(1);
    f.authority.undo();
    expect(f.authority.getSnapshot().document.expression).toEqual(f.before.expression);
  });

  it("저장한 표정에 이 캐릭터에 없는 이름이 섞여 있으면 있는 표정만으로 적용하고, 하나도 없을 때만 거절한다", () => {
    const weights = { happy: 0.7, browInnerUp: 0.4 };
    const webcam = fixture([], { expressionWeights: weights });
    expect(webcam.apply()).toEqual({ ok: true, skipped: 0 });
    expect(webcam.authority.getSnapshot().document.expression.weights).toEqual(weights);
    const unknown = fixture([], { expressionWeights: { surprised: 1, happy: 0 } });
    expect(unknown.apply()).toEqual({ ok: false, reason: "expression" });
    const calm = fixture([], { expressionWeights: { surprised: 0 } });
    expect(calm.apply()).toEqual({ ok: true, skipped: 0 });
    expect(calm.authority.getSnapshot().document.expression.weights).toEqual({});
    const broken = fixture([], { expressionWeights: { happy: 0.7, browInnerUp: 1.5 } });
    expect(broken.apply()).toEqual({ ok: false, reason: "expression" });
    expect(unknown.authority.getSnapshot().document).toBe(unknown.before);
  });

  it("0%는 명령을 만들지 않고 50%는 직전 자세와 목표 사이의 관절·위치·표정을 한 번만 저장한다", () => {
    const f = fixture(["leftIndexProximal"]);
    const full = fixture(["leftIndexProximal"]);
    expect(f.apply("full", 0)).toEqual({ ok: true, skipped: 0, unchanged: true });
    expect(f.apply("full", Number.NaN).ok).toBe(false);
    expect(f.authority.getSnapshot().document).toBe(f.before);
    expect(f.authority.getSnapshot().historyLength).toBe(0);
    expect(full.apply("full", 100)).toEqual({ ok: true, skipped: 1 });
    expect(f.apply("full", 50)).toEqual({ ok: true, skipped: 1 });
    const { document: mixed, historyLength } = f.authority.getSnapshot();
    expect(historyLength).toBe(1);
    const target = full.authority.getSnapshot().document.pose;
    for (const name of ["leftHand", "rightIndexProximal", "leftUpperArm", "rightUpperLeg"]) {
      const from = new Quaternion(...f.before.pose.bones[name]);
      const to = new Quaternion(...target.bones[name]);
      const half = new Quaternion(...mixed.pose.bones[name]);
      expect(half.angleTo(from)).toBeCloseTo(from.angleTo(to) / 2, 5);
      expect(half.angleTo(to)).toBeCloseTo(from.angleTo(to) / 2, 5);
    }
    expect(mixed.pose.bones.leftIndexProximal).toEqual(f.before.pose.bones.leftIndexProximal);
    expect(mixed.pose.root.position).toEqual([0.5, 0.2, -1]);
    expect(mixed.expression.weights.happy).toBeCloseTo(0.35);
    expect(f.authority.undo()).toBe(true);
    expect(f.authority.getSnapshot().document.pose).toEqual(f.before.pose);
    expect(f.authority.getSnapshot().document.expression).toEqual(f.before.expression);
    expect(f.authority.redo()).toBe(true);
    expect(f.authority.getSnapshot().document.pose).toEqual(mixed.pose);
  });

  it("앉은 자세를 반만 섞어도 다리가 바닥에 묻히지 않고, 저장한 높이는 100%에서 그대로다", async () => {
    const vrm = await loadBundledCharacter("sample.vrm");
    const bones = EXTRA_POSE_PRESETS.find((pose) => pose.id === "xp_sit_floor")!.bones;
    const saved = { bones, yOffset: studioVrmPoseHeightOnFloor(vrm, { bones }) + 0.1, poseTranslations: EMPTY_STUDIO_VRM_POSE_TRANSLATIONS, expressionWeights: {} };
    const [half, full] = [50, 100].map((percent) => {
      const f = fixture([], saved, vrm);
      expect(lowestCharacterPoseHeight(vrm, f.before.pose)).toBeCloseTo(0, 2);
      expect(f.apply("full", percent)).toMatchObject({ ok: true });
      return f.authority.getSnapshot().document.pose;
    });
    expect(lowestCharacterPoseHeight(vrm, half!)).toBeCloseTo(0.05, 2);
    expect(full!.root.position[1]).toBeCloseTo(saved.yOffset, 6);
  });

  it("다른 모델로 전환하거나 같은 ID의 저장 항목이 교체되면 오래된 요청을 취소한다", () => {
    const f = fixture();
    f.h.activeModelId = "guest";
    expect(f.apply().ok).toBe(false);
    f.h.activeModelId = "hero";
    f.h.savedPosesRef.current = [{ ...f.saved, label: "다른 자세" }];
    expect(f.apply().ok).toBe(false);
    expect(f.authority.getSnapshot().historyLength).toBe(0);
    expect(f.authority.getSnapshot().document).toBe(f.before);
  });

  it("대상 부위가 모두 잠겼거나 문서에 기록할 수 없는 이동이면 전신을 일부만 적용하지 않는다", () => {
    const f = fixture(["leftHand", "leftIndexProximal"], {
      poseTranslations: { ...EMPTY_STUDIO_VRM_POSE_TRANSLATIONS, hips: [0.1, 0, 0] },
    });
    expect(f.apply("left-hand")).toEqual({ ok: false, reason: "unavailable" });
    expect(f.apply()).toEqual({ ok: false, reason: "translations" });
    expect(f.authority.getSnapshot().historyLength).toBe(0);
    expect(f.authority.getSnapshot().document).toBe(f.before);
    expect(f.apply("right-hand").ok).toBe(true);
  });
});
