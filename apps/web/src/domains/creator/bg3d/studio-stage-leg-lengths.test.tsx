// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Bone, Group, Matrix4, Skeleton, SkinnedMesh } from "three";
import { afterEach, expect, it, vi } from "vitest";

import { StudioUnifiedStageRigAndCroquisSection } from "./StudioUnifiedStageRigAndCroquisSection";
import { collectStudioBg3dThreeJoints } from "./studio-background-3d-rig";
import { measureStageLegLengths } from "./studio-stage-leg-lengths";
import { resolveStageHumanoidJointMap } from "./studio-stage-pose-presets";
import { solveFootPinnedPelvisIkPose } from "./studio-stage-proportion-ik-rig";
import type { StudioUnifiedStageHostLike } from "./studio-unified-stage-inspector-types";

afterEach(cleanup);

// 원본 파일의 정규화와 배치 배율이 다른 작은 리그로 실제 관절 수집 경로를 거친다.
function fixture(legRatio = 1) {
  const root = new Group(), mesh = new SkinnedMesh(), hips = new Bone();
  root.scale.setScalar(0.5);
  root.position.set(0.8, 0, 2);
  root.add(mesh);
  mesh.add(hips);
  hips.name = "J_Bip_C_Hips";
  const bones = [hips];
  for (const side of ["L", "R"]) {
    const hip = new Bone(), knee = new Bone(), ankle = new Bone();
    hip.name = "J_Bip_" + side + "_UpperLeg";
    knee.name = "J_Bip_" + side + "_LowerLeg";
    ankle.name = "J_Bip_" + side + "_Foot";
    hip.position.set(side === "L" ? 0.2 : -0.2, 2, 0);
    knee.position.y = -0.8 * legRatio;
    ankle.position.y = -0.72 * legRatio;
    hips.add(hip);
    hip.add(knee);
    knee.add(ankle);
    bones.push(hip, knee, ankle);
  }
  mesh.bind(new Skeleton(bones));
  const joints = collectStudioBg3dThreeJoints(root);
  mesh.skeleton.dispose();
  mesh.geometry.dispose();
  if (!Array.isArray(mesh.material)) mesh.material.dispose();
  root.remove(mesh);
  const actor = { id: "cast", modelId: "model", scale: [1, 1.25, 1] as const };
  return { root, joints, actor, slots: resolveStageHumanoidJointMap(joints) };
}

it("체형이 들어간 관절 길이에 원본 정규화와 배치 배율만 한 번씩 곱한다", () => {
  const bends = [1, 1.12].map(ratio => {
    const { slots, actor, root, joints } = fixture(ratio);
    const lengths = measureStageLegLengths(slots, root, actor);
    expect(lengths?.thighLengthM).toBeCloseTo(0.5 * ratio, 8);
    expect(lengths?.calfLengthM).toBeCloseTo(0.45 * ratio, 8);
    return solveFootPinnedPelvisIkPose(joints, {
      ...lengths, pelvisDropMeters: 0.18, weightShiftXMeters: 0, torsoForwardLeanDeg: 0,
    }).kneeBendLeftDeg;
  });
  // 허벅지 50cm, 종아리 45cm, 목표 거리 77cm일 때 굽힘각의 코사인은 0.312다.
  expect(bends[0]).toBeCloseTo(Math.acos(0.312) * 180 / Math.PI, 3);
  expect(bends[1]).toBeLessThan(bends[0]);
});

it("회전한 인물과 부모의 비균일 배율을 순서대로 반영하고 평행 이동은 무시한다", () => {
  const { slots, root } = fixture();
  root.rotation.z = Math.PI / 2;
  root.updateMatrix();
  root.matrixAutoUpdate = false;
  const actor = { parentId: "platform", rotation: [0, 0, -Math.PI / 2], scale: [2, 1, 1] } as const;
  const parent = new Matrix4().makeScale(1, 0.75, 1).setPosition(2, 3, 4);
  const lengths = measureStageLegLengths(slots, root, actor, parent);
  expect(lengths?.thighLengthM).toBeCloseTo(0.6, 8);
  expect(lengths?.calfLengthM).toBeCloseTo(0.54, 8);
  expect(measureStageLegLengths(slots, root, actor)).toBeUndefined();
  expect(measureStageLegLengths(new Map(), root, actor, parent)).toBeUndefined();
  expect(measureStageLegLengths(slots, root, { scale: [1, Number.NaN, 1] })).toBeUndefined();
});

it("무릎 조절 슬라이더가 선택 배역의 실제 분절 길이로 계산한 각도를 전달한다", () => {
  const { actor, root, joints, slots } = fixture();
  const update = vi.fn<NonNullable<StudioUnifiedStageHostLike["updateCustomModelPose"]>>();
  const host = {
    selectedIds: new Set([actor.id]), selectedCustomModel: actor, customModels: [actor],
    selectedModelCacheEntry: { root, record: { id: actor.modelId, byteSize: 1, contentHash: "sha256:" + "b".repeat(64) } },
    selectedModelJoints: joints, genericModelClassifications: new Map([[actor.modelId, "character"]]),
    updateCustomModelPose: update,
  } satisfies StudioUnifiedStageHostLike;
  render(<StudioUnifiedStageRigAndCroquisSection h={host} busy={false} />);
  expect(screen.getByText(/발 위치는 고정되지 않아요/)).toBeTruthy();
  fireEvent.change(screen.getByRole("slider", { name: /골반 낮추기/ }), { target: { value: "18" } });
  expect(update).toHaveBeenCalledOnce();
  const changes = update.mock.calls[0]?.[1]({ joints: [] });
  const rotation = changes?.joints.find(item => item.jointKey === slots.get("leftLowerLeg")?.key)?.rotation;
  if (!rotation) throw Error("왼쪽 무릎에 적용할 회전이 없습니다.");
  expect(2 * Math.atan2(Math.abs(rotation[0]), rotation[3])).toBeCloseTo(Math.acos(0.312), 4);
});

it("실측한 짧거나 긴 분절을 일반 길이 한계로 바꾸지 않는다", () => {
  for (const ratio of [0.5, 1.5]) {
    const { slots, actor, root, joints } = fixture(ratio);
    const lengths = measureStageLegLengths(slots, root, actor);
    if (!lengths) throw new Error("실측 분절 길이가 없습니다.");
    const { thighLengthM: thigh, calfLengthM: calf } = lengths;
    const drop = 0.1;
    const reach = thigh + calf - drop;
    const expected = Math.acos((reach * reach - thigh * thigh - calf * calf) / (2 * thigh * calf)) * 180 / Math.PI;
    expect(solveFootPinnedPelvisIkPose(joints, {
      ...lengths, pelvisDropMeters: drop, weightShiftXMeters: 0, torsoForwardLeanDeg: 0,
    }).kneeBendLeftDeg).toBeCloseTo(expected, 3);
  }
});

it("부모 변환이 없으면 추정 분절 길이로 포즈를 저장하지 않는다", () => {
  const { actor, root, joints } = fixture();
  const selected = { ...actor, parentId: "missing-parent" };
  const update = vi.fn<NonNullable<StudioUnifiedStageHostLike["updateCustomModelPose"]>>();
  const notice = vi.fn();
  const host = {
    selectedIds: new Set([selected.id]), selectedCustomModel: selected, customModels: [selected],
    selectedModelCacheEntry: { root, record: { id: selected.modelId, byteSize: 1, contentHash: "sha256:" + "b".repeat(64) } },
    selectedModelJoints: joints, genericModelClassifications: new Map([[selected.modelId, "character"]]),
    updateCustomModelPose: update,
  } satisfies StudioUnifiedStageHostLike;
  render(<StudioUnifiedStageRigAndCroquisSection h={host} busy={false} onNotice={notice} />);
  const slider = screen.getByRole("slider", { name: /골반 낮추기/ });
  fireEvent.change(slider, { target: { value: "18" } });
  expect(update).not.toHaveBeenCalled();
  expect(notice).toHaveBeenCalledWith(expect.stringContaining("실제 다리 길이"));
  expect((slider as HTMLInputElement).value).toBe("0");
});
