import { Box3, Group, Sphere, Vector3, type Object3D } from "three";
import { describe, expect, it, vi } from "vitest";

import { DEFAULT_STAGE_BODY_PROPORTIONS, type StageBodyProportions } from "../contracts/studio-stage-body-proportions";
import { createStudioBg3dEditableThreeClone, type BgCustomModelInstance } from "../workspace/background-3d-model";
import { collectStudioBg3dThreeJoints } from "./studio-background-3d-rig";
import { cloneStudioBg3dPoseRig, groundBgCustomModelPose } from "./studio-bg3d-pose-grounding";
import { DEFAULT_STUDIO_BG3D_POSE_LAYER } from "./studio-bg3d-scene-document";
import { loadStageActor } from "./studio-stage-actor.test-fixture";
import { stageBodyRig } from "./studio-stage-body-rig";
import { inheritStageFaceMesh, isStageFaceLayer } from "./studio-stage-face-binding";
import { prepareStageFaceOffsets } from "./studio-stage-face-offsets";
import { findStageWebtoonSkin, measureStageWebtoonSoleY } from "./studio-stage-seat-support";

const wide: StageBodyProportions = {
  headScale: 0.84, legRatio: 1.16, torsoRatio: 0.92, shoulderRatio: 1.12, armRatio: 0.9,
};
const compact: StageBodyProportions = {
  headScale: 1.28, legRatio: 0.86, torsoRatio: 1.1, shoulderRatio: 0.9, armRatio: 1.12,
};

function inspect(root: Object3D | null) {
  const skin = root && findStageWebtoonSkin(root);
  if (!skin) throw new Error("배역의 스킨을 찾을 수 없습니다.");
  const { body } = skin;
  const named = new Map(body.skeleton.bones.map(bone => [bone.name.replace(/^mixamorig:?/u, ""), bone]));
  function point(name: string) {
    const bone = named.get(name);
    if (!bone) throw new Error("관절을 찾을 수 없습니다. " + name);
    return new Vector3().setFromMatrixPosition(bone.matrixWorld);
  }
  const ray = (base: string, end: string) => point(end).sub(point(base));
  const span = ray("RightArm", "LeftArm").projectOnPlane(ray("Spine2", "Neck").normalize()).length();
  const snapshot = () => ({
    transforms: body.skeleton.bones.map(bone => [...bone.position.toArray(), ...bone.quaternion.toArray(), ...bone.scale.toArray()]),
    inverses: body.skeleton.boneInverses.map(matrix => matrix.toArray()),
  });
  return { root, body, point, ray, span, snapshot, floor: measureStageWebtoonSoleY(skin) };
}

describe("내장 배역의 체형별 기준 골격", () => {
  it.each(["desktop", "mobile"] as const)("%s의 두 골격 방향에서 실제 관절 길이와 밑창을 바꾸고 손·발은 보존한다", async profile => {
    const shape = profile === "desktop" ? wide : compact;
    for (const name of ["seoyun", "wonjae"] as const) {
      const { root, entry } = await loadStageActor(name, profile);
      root.scale.setScalar(1.19);
      root.updateMatrixWorld(true);
      const original = inspect(root);
      const before = original.snapshot();
      const box = new Box3(), sphere = new Sphere();
      original.body.boundingBox = box;
      original.body.boundingSphere = sphere;
      const copy = stageBodyRig(root, "sha256:" + entry.sha256, shape);
      if (!copy) throw new Error(name + "의 체형을 적용하지 못했습니다.");
      const result = inspect(copy);
      expect(copy).not.toBe(root);
      expect(copy.scale.toArray()).toEqual(root.scale.toArray());
      expect(result.body.skeleton).not.toBe(original.body.skeleton);
      expect(result.body.skeleton.boneInverses).not.toBe(original.body.skeleton.boneInverses);
      expect(result.body.geometry).toBe(original.body.geometry);
      expect(result.body.material).toBe(original.body.material);
      expect(result.body.boundingBox).toBeNull();
      expect(result.body.boundingSphere).toBeNull();
      expect(original.body.boundingBox).toBe(box);
      expect(original.body.boundingSphere).toBe(sphere);
      expect(result.snapshot().inverses).toEqual(before.inverses);
      expect(result.point("Hips").distanceTo(original.point("Hips"))).toBeLessThan(1e-7);
      expect(result.span / original.span).toBeCloseTo(shape.shoulderRatio, 5);
      const lengthRatio = (base: string, end: string) => result.ray(base, end).length() / original.ray(base, end).length();
      expect(lengthRatio("Hips", "Neck")).toBeCloseTo(shape.torsoRatio, 6);
      expect(lengthRatio("Head", name === "seoyun" ? "TS_HeadCrown" : "TS_PortraitCrown")).toBeCloseTo(shape.headScale, 6);
      for (const side of ["Left", "Right"]) {
        expect(lengthRatio(side + "UpLeg", side + "Leg")).toBeCloseTo(shape.legRatio, 6);
        expect(lengthRatio(side + "Leg", side + "Foot")).toBeCloseTo(shape.legRatio, 6);
        expect(lengthRatio(side + "Arm", side + "ForeArm")).toBeCloseTo(shape.armRatio, 6);
        expect(lengthRatio(side + "ForeArm", side + "Hand")).toBeCloseTo(shape.armRatio, 6);
        for (const [base, end] of [["Hand", "HandMiddle4"], ["Foot", "ToeBase"]] as const) {
          expect(result.ray(side + base, side + end).distanceTo(original.ray(side + base, side + end))).toBeLessThan(1e-7);
        }
      }
      expect((original.floor - result.floor) * Math.sign(shape.legRatio - 1)).toBeGreaterThan(0.02);
      const keys = (node: Object3D) => collectStudioBg3dThreeJoints(node).map(item => [item.canonicalKey, item.parentKey]);
      expect(keys(copy)).toEqual(keys(root));
      expect(original.snapshot()).toEqual(before);
    }
  });

  it("같은 파일도 원본과 다섯 수치로 구별하고 캐시에서 빠진 골격의 화면 자원은 편집기가 해제한다", async () => {
    const { root, entry } = await loadStageActor("seoha", "mobile");
    const hash = "sha256:" + entry.sha256;
    const other = cloneStudioBg3dPoseRig(root)?.copy;
    if (!other) throw new Error("두 번째 배역을 준비할 수 없습니다.");
    const first = stageBodyRig(root, hash, wide);
    if (!first) throw new Error("첫 체형을 적용할 수 없습니다.");
    expect(stageBodyRig(root, hash, { ...wide })).toBe(first);
    expect(stageBodyRig(first, hash, wide)).toBe(first);
    expect(stageBodyRig(first, hash, compact)).toBeNull();
    expect(stageBodyRig(other, hash, wide)).not.toBe(first);

    const source = inspect(root).body;
    const sharedReleased = vi.fn(), textureReleased = vi.fn();
    source.geometry.addEventListener("dispose", sharedReleased);
    const material = Array.isArray(source.material) ? source.material[0] : source.material;
    material.addEventListener("dispose", sharedReleased);
    const editable = await createStudioBg3dEditableThreeClone(first);
    try {
      const { skeleton } = inspect(editable.root).body;
      skeleton.computeBoneTexture();
      skeleton.boneTexture?.addEventListener("dispose", textureReleased);
      for (const key of ["headScale", "legRatio", "torsoRatio", "shoulderRatio", "armRatio"] as const) {
        const next = stageBodyRig(root, hash, { ...wide, [key]: 1 });
        expect(next).not.toBeNull();
        expect(next).not.toBe(first);
      }
      const again = stageBodyRig(root, hash, wide);
      expect(again).not.toBe(first);
      expect(inspect(again).snapshot()).toEqual(inspect(first).snapshot());
      expect(inspect(first).body.skeleton.boneTexture).toBeNull();
      expect(textureReleased).not.toHaveBeenCalled();
    } finally {
      editable.dispose();
    }
    editable.dispose();
    expect(textureReleased).toHaveBeenCalledTimes(1);
    expect(sharedReleased).not.toHaveBeenCalled();
  });

  it("원본에 표정이 늦게 등록되어도 같은 얼굴 정점을 쓰는 체형에서만 접지용 표정을 인정한다", async () => {
    const { root, entry } = await loadStageActor("seoyun", "mobile");
    const hash = "sha256:" + entry.sha256;
    const smile = { enabled: true, weight: 1, targets: [{ targetKey: "mesh-0:target-0", weightOffset: 0.6 }] };
    const early = stageBodyRig(root, hash, wide);
    expect(early).not.toBeNull();
    expect(isStageFaceLayer(early ?? undefined, smile)).toBe(false);
    prepareStageFaceOffsets(root, hash);
    expect(isStageFaceLayer(root, smile)).toBe(true);
    const ready = stageBodyRig(root, hash, wide);
    if (!ready) throw new Error("표정이 있는 배역에 체형을 적용할 수 없습니다.");
    expect(ready).not.toBe(early);
    expect(stageBodyRig(root, hash, { ...wide })).toBe(ready);
    expect(isStageFaceLayer(ready, smile)).toBe(true);
    expect(isStageFaceLayer(ready, { ...smile, targets: [{ targetKey: "mesh-0:target-4", weightOffset: 1 }] })).toBe(false);
    const original = inspect(root).body, derived = inspect(ready).body;
    expect(derived.geometry).toBe(original.geometry);
    expect(derived.morphTargetInfluences).not.toBe(original.morphTargetInfluences);
    const standing: BgCustomModelInstance = {
      id: "actor", modelId: entry.id, position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1],
      bodyProportions: wide, morph: smile,
    };
    const jump = { ...standing, pose: { ...DEFAULT_STUDIO_BG3D_POSE_LAYER, enabled: true, weight: 1, soleLift: 0.15 } };
    expect(groundBgCustomModelPose(standing, jump, ready, hash).position[1]).toBeCloseTo(0.15, 7);

    const unregistered = cloneStudioBg3dPoseRig(root)?.copy;
    if (!unregistered) throw new Error("미등록 골격을 준비할 수 없습니다.");
    const other = stageBodyRig(unregistered, hash, wide);
    if (!other) throw new Error("미등록 골격에 체형을 적용할 수 없습니다.");
    expect(isStageFaceLayer(other, smile)).toBe(false);
    expect(groundBgCustomModelPose(standing, jump, other, hash)).toBe(jump);
    const foreign = inspect(unregistered).body;
    expect(inheritStageFaceMesh(root, unregistered, derived)).toBe(false);
    foreign.geometry = foreign.geometry.clone();
    try {
      expect(inheritStageFaceMesh(root, unregistered, foreign)).toBe(false);
      expect(isStageFaceLayer(unregistered, smile)).toBe(false);
    } finally {
      foreign.geometry.dispose();
    }
  });

  it("미지정·기본은 원본을 쓰고 미등록 해시나 잘못된 수치·관절은 적용하지 않는다", async () => {
    const { root, entry } = await loadStageActor("dojin", "mobile");
    const hash = "sha256:" + entry.sha256;
    expect(stageBodyRig(root, undefined)).toBe(root);
    expect(stageBodyRig(root, null, { ...DEFAULT_STAGE_BODY_PROPORTIONS })).toBe(root);
    expect(stageBodyRig(root, null, wide)).toBeNull();
    expect(stageBodyRig(root, "sha256:" + "0".repeat(64), wide)).toBeNull();
    expect(stageBodyRig(root, hash, { ...wide, headScale: 1.29 })).toBeNull();
    expect(stageBodyRig(root, hash, { ...wide, legRatio: NaN })).toBeNull();
    expect(stageBodyRig(new Group(), hash, wide)).toBeNull();
    const broken = cloneStudioBg3dPoseRig(root)?.copy;
    if (!broken) throw new Error("검사용 골격을 복제할 수 없습니다.");
    const { skeleton } = inspect(broken).body;
    const inverses = skeleton.boneInverses;
    const clone = vi.spyOn(broken, "clone");
    for (const sample of [[], inverses.slice(1)]) {
      const length = sample.length;
      skeleton.boneInverses = sample;
      expect(stageBodyRig(broken, hash, wide)).toBeNull();
      expect(sample).toHaveLength(length);
    }
    skeleton.boneInverses = inverses;
    const own = skeleton.bones[0];
    for (const invalid of [skeleton.bones[1], inspect(root).body.skeleton.bones[0]]) {
      skeleton.bones[0] = invalid;
      expect(stageBodyRig(broken, hash, wide)).toBeNull();
    }
    skeleton.bones[0] = own;
    expect(clone).not.toHaveBeenCalled();
    clone.mockRestore();
    const elbow = skeleton.bones.find(bone => bone.name.endsWith("LeftForeArm"));
    if (!elbow) throw new Error("팔꿈치를 찾을 수 없습니다.");
    broken.add(elbow);
    expect(stageBodyRig(broken, hash, wide)).toBeNull();
  });
});
