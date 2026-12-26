import { Euler, Group, MathUtils, PerspectiveCamera, Quaternion, Vector3 } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createBgCustomModelInstance, disposeStudioBg3dThreeResources } from "../workspace/background-3d-model";
import { collectStudioBg3dThreeJoints, createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { applyBgCustomModelPoseUpdate } from "./studio-bg3d-custom-model-updaters";
import { readStageActorEyeline } from "./studio-stage-actor-eyeline";
import { loadStageActor, reopenStageActors } from "./studio-stage-actor.test-fixture";
import { STUDIO_STAGE_ATTACHED_MODELS } from "./studio-stage-attached-models";
import { applyStageCharacterGaze } from "./studio-stage-character-gaze";
import { resolveStageCast } from "./studio-stage-dialogue-pair";
import { stageWebtoonEyeOffset } from "./studio-stage-webtoon-eyes";
import { WEBTOON_STAGE_CAST, webtoonStageModel } from "./studio-stage-webtoon-scenes";
import type { StudioUnifiedStageHostLike as Host } from "./studio-unified-stage-inspector-types";

const roots: Group[] = [];
afterEach(() => { disposeStudioBg3dThreeResources(roots.splice(0)); });

async function actor(name: "sian" | "dahye", profile: "desktop" | "mobile") {
  const { root, entry } = await loadStageActor(name, profile);
  roots.push(root);
  const joints = collectStudioBg3dThreeJoints(root);
  const controller = createStudioBg3dThreePoseController(root);
  const head = root.getObjectByName("mixamorigHead");
  if (!head) throw new Error("머리 관절을 찾을 수 없어요.");
  const inverseRest = head.matrixWorld.clone().invert();
  // 앱의 보정 함수를 통하지 않고 원본 정면에서 측정한 두 눈의 중점과 머리의 실제 변형을 비교한다.
  const center = new Vector3().setFromMatrixPosition(head.matrixWorld).add(name === "sian"
    ? new Vector3(-0.0034, 0.039, 0.0679) : new Vector3(-0.004, 0.0147, 0.0699));
  const model = createBgCustomModelInstance(entry.id, 0);
  const group = new Group().add(root);
  const measure = () => {
    controller.applyFromRestPose(model.pose);
    group.updateWorldMatrix(true, true);
    const deformation = head.matrixWorld.clone().multiply(inverseRest);
    const eyes = center.clone().applyMatrix4(deformation);
    const forward = new Vector3(0, 0, 1).transformDirection(deformation);
    return { eyes, forward };
  };
  return { root, entry, model, group, joints, measure };
}

type Actor = Awaited<ReturnType<typeof actor>>;

function stage(selected: Actor, other?: Actor) {
  const actors = other ? [selected, other] : [selected];
  const camera = new PerspectiveCamera();
  const updateCustomModelPose = vi.fn<NonNullable<Host["updateCustomModelPose"]>>((id, change) => {
    expect(id).toBe(selected.model.id);
    selected.model.pose = applyBgCustomModelPoseUpdate(selected.model, change).pose;
  });
  const h = {
    selectedCustomModel: selected.model, selectedIds: new Set([selected.model.id]),
    customModels: actors.map(item => item.model), selectedModelJoints: selected.joints,
    modelLibrary: actors.map(item => ({ id: item.entry.id, contentHash: "sha256:" + item.entry.sha256 })),
    primitiveObjectsRef: { current: new Map(actors.map(item => [item.model.id, item.group])) },
    captureRef: { current: { camera } }, updateCustomModelPose,
  } satisfies Host;
  const cast = resolveStageCast(h);
  const pair = { cast, selection: undefined, keys: undefined, choose: vi.fn(), remember: vi.fn() };
  return { h, pair, camera, updateCustomModelPose };
}

function checkAim(actor: Actor, target: Vector3) {
  const { eyes, forward } = actor.measure();
  expect(MathUtils.radToDeg(forward.angleTo(target.clone().sub(eyes)))).toBeLessThan(0.2);
  return eyes;
}

describe("실측한 웹툰 배역의 눈높이와 고개 방향", () => {
  it("정면에서 측정한 22명의 두 해상도만 식별하고 첨부 원본과 임의 해시는 제외한다", () => {
    const hashes = new Set<string>();
    for (const name of WEBTOON_STAGE_CAST) {
      for (const profile of ["desktop", "mobile"] as const) {
        const hash = "sha256:" + webtoonStageModel(name, profile).sha256;
        const offset = stageWebtoonEyeOffset(hash);
        expect(offset?.y).toBeGreaterThan(0);
        expect(offset?.z).toBeGreaterThan(0);
        hashes.add(hash);
      }
    }
    expect(hashes.size).toBe(44);
    for (const asset of STUDIO_STAGE_ATTACHED_MODELS) {
      expect(stageWebtoonEyeOffset("sha256:" + asset.sha256)).toBeUndefined();
    }
    expect(stageWebtoonEyeOffset("sha256:" + "d".repeat(64))).toBeUndefined();
  });

  it.each(["desktop", "mobile"] as const)("상향·하향과 몸통 편집을 반영하고 반복 적용해도 고개가 누적되지 않는다 · %s", async profile => {
    const a = await actor("sian", profile);
    a.root.scale.setScalar(1.18);
    a.group.scale.set(0.83, 0.97, 0.77);
    a.group.rotation.set(0.06, -0.21, 0.02);
    const parent = new Group().add(a.group);
    parent.position.set(0.1, 0.12, -0.3);
    parent.rotation.y = 0.32;
    const joints = ["Spine1", "Spine2", "LeftHandIndex1"].map((part, i) => {
      const joint = a.joints.find(item => item.name === "mixamorig" + part);
      if (!joint) throw new Error(part);
      const angles = new Euler(0.07, 0.12 - i * 0.04, -0.13);
      return { jointKey: joint.key, rotationOffset: new Quaternion().setFromEuler(angles).toArray() };
    });
    a.model.pose = { enabled: true, weight: 0.6, joints };
    const { h, pair, camera } = stage(a);
    const selected = pair.cast.selected;
    if (!selected) throw new Error("시선을 바꿀 배역이 없어요.");
    const { eyes } = a.measure();
    for (const y of [0.75, -0.75]) {
      camera.position.copy(eyes).add(new Vector3(0.4, y, 2.1));
      expect(applyStageCharacterGaze(h, pair, "camera")).toBe(true);
      const actual = checkAim(a, camera.position);
      const anchor = readStageActorEyeline(h, selected);
      if (!anchor) throw new Error("눈 중심을 잴 수 없어요.");
      expect(new Vector3(...anchor.point).distanceTo(actual)).toBeLessThan(0.00001);
      const pose = a.model.pose;
      expect(pose.weight).toBe(0.6);
      expect(pose.joints.slice(0, 3)).toEqual(joints);
      expect(applyStageCharacterGaze(h, pair, "camera")).toBe(true);
      expect(a.model.pose).toEqual(pose);
    }
    reopenStageActors([a.model], [a.entry]);
    h.modelLibrary[0].contentHash = "sha256:" + "d".repeat(64);
    const cast = resolveStageCast(h);
    const unknown = cast.selected;
    if (!unknown) throw new Error("교체한 배역이 없어요.");
    const fallback = readStageActorEyeline(h, unknown);
    expect(fallback?.webtoon).toBeUndefined();
    expect(fallback?.point).toEqual(a.root.getObjectByName("mixamorigHead")?.getWorldPosition(new Vector3()).toArray());
    expect(applyStageCharacterGaze(h, pair, "camera")).toBe(false);
    expect(applyStageCharacterGaze(h, { ...pair, cast }, "camera")).toBe(true);
  });

  it("시안이 상대의 실제 눈을 보고 새 몸 연기와 시선만 한 번에 적용한다", async () => {
    const a = await actor("sian", "desktop"), b = await actor("dahye", "mobile");
    b.group.position.set(0.5, 0.43, 1.38);
    b.group.rotation.y = -2.8;
    const partner = b.measure();
    const { h, pair, camera, updateCustomModelPose } = stage(a, b);
    expect(applyStageCharacterGaze(h, pair, "partner", "dialogue-explain")).toBe(true);
    const eyes = checkAim(a, partner.eyes);
    expect(b.measure()).toEqual(partner);
    expect(b.model.pose).toBeUndefined();
    expect(a.model.pose?.joints.length).toBeGreaterThan(2);
    expect(pair.remember).toHaveBeenCalledOnce();
    camera.position.copy(eyes);
    expect(applyStageCharacterGaze(h, pair, "camera")).toBe(false);
    camera.position.set(0, 2, -2);
    expect(applyStageCharacterGaze(h, pair, "camera")).toBe(false);
    expect(updateCustomModelPose).toHaveBeenCalledOnce();
  });
});
