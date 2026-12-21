import { BoxGeometry, Group, Mesh, PerspectiveCamera, Scene, Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";

import { createStudioVrmSceneDocument } from "../vrm/studio-vrm-scene-document";
import { createStudioShared3dSceneSession } from "../workspace/shared-3d-scene-bridge";
import { createHost } from "./studio-bg3d-assistant-test-host";
import { registerStudioSixPassActor } from "./studio-bg3d-six-pass-cast";
import { commitSeatedFloorShift } from "./studio-stage-floor-frame";
import { computeAutoFitScale, createBgCustomModelInstance, measureBg3dObjectSize } from "../workspace/background-3d-model";
import { collectStudioBg3dThreeJoints, createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { placeStudioBg3dImportedModel } from "./studio-bg3d-import-placement";
import { measureStudioBg3dModelBounds } from "./studio-bg3d-model-bounds";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT as document } from "./studio-bg3d-scene-document";
import { planStudioBg3dSelectionNudge } from "./studio-bg3d-selection-nudge";
import { loadStageActor } from "./studio-stage-actor.test-fixture";
import { resolveStageCameraSubjects } from "./studio-stage-dialogue-pair";
import { seatedShift, stageFloorMovingIds, stageFootHeight, stageSeatedCompanion } from "./studio-stage-floor-contact";
import { stageFloorStep, type StagePlanShift } from "./studio-stage-floor-axis";
import { resolveStageFloorTarget } from "./studio-stage-floor-target";
import { readStageVerticalExtent, rememberStageModelFootprint } from "./studio-stage-model-contact";
import { measureStageSeatSupport } from "./studio-stage-seat-support";
import { webtoonStageModel } from "./studio-stage-webtoon-scenes";

async function pose(poseId: string) {
  const { root, entry } = await loadStageActor("seoyun", "desktop");
  const normalizationScale = computeAutoFitScale(measureBg3dObjectSize(root));
  root.scale.setScalar(normalizationScale);
  root.updateMatrixWorld(true);
  const model = placeStudioBg3dImportedModel(createBgCustomModelInstance(entry.id, 0),
    { root, normalizationScale, joints: collectStudioBg3dThreeJoints(root) }, undefined, {
      classification: "character", heightMeters: entry.defaultHeightMeters ?? undefined,
      poseId, position: [0, 0.16, 0], rotationYRadians: 0,
    });
  const group = new Group().add(root);
  group.position.set(...model.position);
  group.scale.set(...model.scale);
  group.rotation.set(...model.rotation);
  group.updateMatrixWorld(true);
  // 화면에서도 먼저 기본 외곽을 기록한 뒤 원고에 저장한 관절을 입힌다.
  rememberStageModelFootprint(group, measureStudioBg3dModelBounds(root), root);
  createStudioBg3dThreePoseController(root).applyFromRestPose(model.pose);
  group.updateMatrixWorld(true);
  const host = {
    customModels: [model], genericModelClassifications: new Map([[model.modelId, "character"]]),
    primitiveObjectsRef: { current: new Map([[model.id, group]]) },
  };
  const [actor] = resolveStageCameraSubjects(host).actors;
  if (!actor) throw new Error("인물 배치 실패");
  return { root, model, group, host, actor };
}

async function seatedFixture() {
  const { group, root, host, model } = await pose("chair-seated");
  const seat = measureStageSeatSupport(root);
  if (!seat) throw new Error("좌판 높이 누락");
  const entry = webtoonStageModel("linden-stool", "desktop");
  const stool = createBgCustomModelInstance(entry.id, 1);
  const [x, y, z] = seat.center;
  const height = y - seat.floorY;
  const leg = new Group().add(new Mesh(new BoxGeometry(0.3, height, 0.3)));
  leg.position.set(x, y - height / 2, z);
  leg.updateMatrixWorld(true);
  host.primitiveObjectsRef.current.set(stool.id, leg);
  const h = { ...host, customModels: [model, stool],
    modelLibrary: [{ id: entry.id, name: entry.labelKo, canUse: true, thumbnail: null, contentHash: "sha256:" + entry.sha256 }],
  };
  return { group, root, h, height, leg, model, seat, stool, x, z };
}

const shift: StagePlanShift = { kind: "plan", right: { x: 1, z: 0 }, toward: { x: 0, z: 1 }, across: 5, depth: -3, rise: 0.12 };

describe("현재 발 높이와 의자 접촉을 유지하는 화면 이동", () => {
  it.each(["chair-seated", "dramatic-point", "relaxed-stand"])("%s 자세로 16cm 높은 바닥에 서서 1m 옆을 찍으면 깊이가 유지된다", async id => {
    const { group, host, actor } = await pose(id);
    const y = stageFootHeight(host, actor, group);
    expect(y).toBeCloseTo(0.16, 4);
    if (id === "chair-seated") expect(readStageVerticalExtent(group)?.base.y).toBeLessThan(-0.1);
    const camera = new PerspectiveCamera(54, 16 / 9, 0.1, 100);
    camera.position.set(0, 1.5, 6);
    camera.lookAt(0, 0.5, 0);
    camera.updateMatrixWorld(true);
    const target = new Vector3(1, 0.16, 0).project(camera);
    expect(resolveStageFloorTarget(camera, [0, y, 0], (1 + target.x) / 2, (1 - target.y) / 2)?.shift)
      .toMatchObject({ across: 10, depth: 0 });
  });

  it("앉은 인물과 의자 한 개만 같은 명령으로 단차를 건너고, 다른 의자와 잠금은 보호한다", async () => {
    const { group, h, height, leg, model, seat, stool, x, z } = await seatedFixture();
    const attached = stageSeatedCompanion(h, group);
    if (!attached || attached === "blocked") throw new Error("같이 옮길 의자가 없습니다.");
    const command = seatedShift(attached, shift);
    if (!command) throw new Error("의자 이동 불가");
    expect(command.seatId).toBe(stool.id);
    const ids = new Set([model.id]);
    const targets = stageFloorMovingIds(h, h.customModels, ids, command, 1);
    expect(targets).toEqual(new Set([model.id, stool.id]));
    expect(ids.size).toBe(1);
    const next = planStudioBg3dSelectionNudge({ document, primitives: [], customModels: h.customModels }, targets, command, 1);
    if (!next) throw new Error("위치 변경 실패");
    expect(next.customModels).toHaveLength(2);
    for (const [index, moved] of next.customModels.entries()) {
      const original = h.customModels[index];
      for (const [axis, amount] of [0.5, 0.12, -0.3].entries()) {
        expect(moved.position[axis] - original.position[axis]).toBeCloseTo(amount, 5);
      }
      expect(moved.rotation).toEqual(original.rotation);
      expect(moved.pose).toBe(original.pose);
    }
    expect(seatedShift({ ...attached, others: [{
      kind: "linden-stool", position: [x + 0.5, seat.floorY + 0.12, z - 0.3], heightMeters: height, id: "other", fixed: false,
    }] }, shift)).toBeNull();
    expect(stageFloorMovingIds(h, [model, { ...stool, locked: true }], ids, command, 1).size).toBe(0);
    expect(stageFloorMovingIds(h, h.customModels, ids, { ...command, seatId: "other" }, 1).size).toBe(0);
    leg.position.x += 1;
    leg.updateMatrixWorld(true);
    expect(stageFloorMovingIds(h, h.customModels, ids, command, 1).size).toBe(0);
  });

  it("원고 지정을 바꾸거나 다른 좌판을 전달하면 인물과 가구를 모두 보존한다", async () => {
    const { group, h, model, root, stool } = await seatedFixture();
    const { characters: [lead] } = createStudioShared3dSceneSession([{
      elementId: "hero", scene: createStudioVrmSceneDocument(), label: "서윤",
      stageTransform: { position: model.position, rotationY: model.rotation[1] },
    }]);
    if (!lead) throw new Error("원고 인물 누락");
    const commit = vi.fn(() => true);
    const camera = new PerspectiveCamera();
    root.userData.studioShared3dCharacterElementId = lead.elementId;
    new Scene().add(camera, group);
    const remove = registerStudioSixPassActor(group, lead);
    try {
      const actor = createHost({
        ...h, customModels: [stool], captureRef: { current: { camera } },
        selectedIdsRef: { current: new Set() }, sharedCharacters: [lead],
        sharedCharacterCaptureElementIds: [lead.elementId], sharedCharacterStatuses: { [lead.runtimeKey]: "ready" },
        effectiveSelectedSharedCharacter: lead, effectiveSelectedSharedCharacterElementId: lead.elementId,
        commitStageFormation: commit,
      });
      const plan = { ...shift, seatId: stool.id };
      expect(commitSeatedFloorShift(actor, lead, { ...plan, seatId: "other" })).toBe(false);
      expect(commitSeatedFloorShift(actor, { ...lead, placementHash: "sha256:moved" }, plan)).toBe(false);
      expect(commitSeatedFloorShift({ ...actor, sharedCharacterCaptureElementIds: [] }, lead, plan)).toBe(false);
      expect(commitSeatedFloorShift({ ...actor, customModels: [{ ...stool, locked: true }] }, lead, plan)).toBe(false);
      expect(commit).not.toHaveBeenCalled();
      expect(commitSeatedFloorShift(actor, lead, plan)).toBe(true);
      const moved = ([x, y, z]: readonly number[]) => [x + 0.5, y + 0.12, z - 0.3];
      expect(commit).toHaveBeenCalledExactlyOnceWith({
        linked: [expect.objectContaining({ elementId: lead.elementId, before: lead.stageTransform,
          after: { position: moved(lead.stageTransform.position), rotationY: lead.stageTransform.rotationY } })],
        models: [expect.objectContaining({ id: stool.id,
          after: { position: moved(stool.position), rotationY: stool.rotation[1] } })],
      });
    } finally {
      remove?.();
    }
  });

  it("단차는 ±20cm 범위에서만 허용하고 방향을 반대로 하면 높이 차도 뒤집는다", () => {
    expect(stageFloorStep(shift, -1)).toEqual({ x: -0.5, z: 0.3, y: -0.12 });
    for (const rise of [Number.NaN, Infinity, -0.21, 0.201]) expect(stageFloorStep({ ...shift, rise }, 1)).toBeNull();
  });
});
