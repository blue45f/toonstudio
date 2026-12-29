import { Bone, Matrix3, Vector3, type Object3D } from "three";

import { illustrated } from "./studio-stage-illustrated-models";
import { stageWebtoonActorForHash } from "./studio-stage-model-identity";
import { findStageWebtoonSkin } from "./studio-stage-seat-support";
import type { WebtoonStageActor } from "./studio-stage-webtoon-scenes";

/**
 * 중립 자세의 Head 원점에서 두 홍채 중심까지의 평균 변위(mm). 좌표축은 원본 배역 기준이다.
 * 홍채 표면을 보정한 두 해상도의 정면 UV에서 홍채를 짚고, 각 중심 ±2mm의 25개 광선이 만나는 표면 깊이의
 * 중앙값을 사용했다. 눈 본이 없는 이 배역들은 정수리까지의 거리와 실제 눈높이가 비례하지 않는다.
 */
const eyeOffsets: Record<WebtoonStageActor, readonly [number, number, number]> = {
  seoyun: [2.7, 96.3, 101.5], dojin: [-0.4, 102.3, 100.9],
  miryeo: [0, 89.3, 121], hajun: [3.3, 115.7, 103],
  eunha: [3, 92.3, 120.2], taeoh: [0, 106, 107],
  seoha: [-4.7, 92, 112.6], yugyeom: [-9.3, 51, 101.2],
  haeri: [-9, 54.7, 97.4], dohun: [-6, 102, 128.3],
  hyeonju: [-5.7, 73, 91.8], harim: [-10.3, 72.3, 82.7],
  "chaeon-ink": [-0.4, 56.4, 86.9], "kyohan-ink": [-6.55, 37.95, 80.1],
  hyeon: [-3, 32.7, 78], sian: [-3.4, 39, 67.9],
  dahye: [-4, 14.7, 69.9], taekyung: [10.3, 45.3, 89.4],
  hwayun: [-0.4, 57, 86.1], minjun: [-6.6, 49.7, 81],
  yeonhwa: [6.7, 71, 90.8], wonjae: [-14.3, 113.7, 123.4],
};

/** 이름이 같아도 실제 측정한 두 해상도의 원본 해시만 허용한다. */
export function stageWebtoonEyeOffset(hash: string | null | undefined) {
  const actor = stageWebtoonActorForHash(hash);
  if (!actor) return;
  const { desktop, mobile } = illustrated[actor];
  if (hash !== "sha256:" + desktop.sha256 && hash !== "sha256:" + mobile.sha256) return;
  return new Vector3(...eyeOffsets[actor]).multiplyScalar(0.001);
}

/** 월드 행렬에서 목·머리의 현재 회전을 읽되, 측정한 변위에 스켈레톤의 기본축을 두 번 적용하지 않는다. */
export function readWebtoonEyes(root: Object3D, hash: string | null | undefined) {
  const offset = stageWebtoonEyeOffset(hash);
  if (!offset) return;
  const skin = findStageWebtoonSkin(root);
  if (!skin || skin.body.skeleton.bones.length !== 65) return;
  const { bones, boneInverses } = skin.body.skeleton;
  const index = bones.findIndex(bone => bone.name === "mixamorigHead");
  const head = bones[index], inverse = boneInverses[index];
  if (!head || !inverse || !inverse.determinant()) return;
  let armature: Object3D | null = head;
  while (armature instanceof Bone) armature = armature.parent;
  if (!armature?.parent) return;
  head.updateWorldMatrix(true, false);
  const basis = new Matrix3().setFromMatrix4(armature.matrix);
  const world = armature.parent.matrixWorld;
  if (!basis.determinant() || !world.determinant()) return;
  const point = offset.clone().applyMatrix3(basis.invert())
    .applyMatrix3(new Matrix3().setFromMatrix4(inverse)).applyMatrix4(head.matrixWorld);
  if (!point.toArray().every(Number.isFinite)) return;
  return { offset, point: point.toArray(), worldToModel: world.clone().invert() };
}
