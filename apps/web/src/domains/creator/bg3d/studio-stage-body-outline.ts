import { Matrix4, Vector3, type Object3D, type SkinnedMesh } from "three";

import type { StageBodyProportions } from "../contracts/studio-stage-body-proportions";
import { createStudioBg3dThreePoseController } from "./studio-background-3d-rig";
import { cloneStudioBg3dPoseRig } from "./studio-bg3d-pose-grounding";
import { stageBodyRig } from "./studio-stage-body-rig";
import { stageWebtoonActorForHash } from "./studio-stage-model-identity";
import { buildStagePoseJointOverrides, STUDIO_STAGE_ACTING_POSE_PRESETS } from "./studio-stage-pose-presets";
import { findStageWebtoonSkin } from "./studio-stage-seat-support";

const standing = STUDIO_STAGE_ACTING_POSE_PRESETS.find(p => p.id === "relaxed-stand");
const width = 224;
const height = 280;
const outlines = new WeakMap<Object3D, string>();

/** 같은 선 자세에서 옷까지 비교한다. 텍스처를 읽거나 화면의 포즈·카메라를 바꾸지 않는다. */
export function stageBodyOutline(root: Object3D, hash: string, shape?: StageBodyProportions) {
  if (!standing || !stageWebtoonActorForHash(hash) || root.parent) return null;
  try {
    const source = stageBodyRig(root, hash, shape);
    if (!source) return null;
    const cached = outlines.get(source);
    if (cached) return cached;
    const rig = cloneStudioBg3dPoseRig(source);
    const skin = rig && findStageWebtoonSkin(rig.copy);
    if (!rig || !skin || rig.copies.length !== 1) return null;
    const pose = createStudioBg3dThreePoseController(rig.copy);
    const joints = buildStagePoseJointOverrides(pose.joints, standing)
      .map(({ jointKey, rotation }) => ({ jointKey, rotationOffset: rotation }));
    if (!joints.length) return null;
    pose.applyFromRestPose({ enabled: true, weight: 1, joints });
    rig.copy.updateMatrixWorld(true);
    const right = skin.right.hip.getWorldPosition(new Vector3());
    const across = skin.left.hip.getWorldPosition(new Vector3()).sub(right).setY(0).normalize();
    if (across.lengthSq() < 0.99) return null;
    const path = projectSkin(skin.body, across);
    if (path) outlines.set(source, path);
    return path;
  } catch {
    // 미리보기용 복제본이 준비되지 않아도 키와 수치 조절은 계속 사용할 수 있다.
    return null;
  }
}

function projectSkin(mesh: SkinnedMesh, across: Vector3) {
  const { geometry, skeleton } = mesh;
  const vertices = geometry.getAttribute("position");
  const weights = geometry.getAttribute("skinWeight");
  const ids = geometry.getAttribute("skinIndex");
  const index = geometry.index;
  if (!vertices || !weights || !ids || !index || weights.itemSize !== 4 || ids.itemSize !== 4
    || vertices.count !== weights.count || vertices.count !== ids.count || skeleton.bones.length !== 65
    || vertices.count > 250_000 || index.count > 900_000) return null;

  // 직교 투영에 쓸 두 행을 관절마다 한 번만 구한다. 각 정점마다 행렬을 다시 곱하지 않는다.
  const basis = new Matrix4().multiplyMatrices(mesh.matrixWorld, mesh.bindMatrixInverse);
  const m = new Matrix4();
  const rows = new Float64Array(8 * skeleton.bones.length);
  skeleton.bones.forEach((bone, i) => {
    const v = m.multiplyMatrices(basis, bone.matrixWorld).multiply(skeleton.boneInverses[i]).multiply(mesh.bindMatrix).elements;
    for (let k = 0; k < 4; k++) {
      rows[8 * i + k] = v[4 * k] * across.x + v[4 * k + 2] * across.z;
      rows[8 * i + k + 4] = v[4 * k + 1];
    }
  });
  const xs = new Float32Array(vertices.count), ys = new Float32Array(vertices.count);
  let minY = Infinity, maxY = -Infinity, minX = Infinity, maxX = -Infinity;
  for (let i = 0; i < vertices.count; i++) {
    const x = vertices.getX(i), y = vertices.getY(i), z = vertices.getZ(i);
    let u = 0, v = 0;
    for (let k = 0; k < 4; k++) {
      const amount = weights.getComponent(i, k);
      if (!amount) continue;
      const a = ids.getComponent(i, k) * 8;
      u += amount * (x * rows[a] + y * rows[a + 1] + z * rows[a + 2] + rows[a + 3]);
      v += amount * (x * rows[a + 4] + y * rows[a + 5] + z * rows[a + 6] + rows[a + 7]);
    }
    xs[i] = u;
    ys[i] = v;
    minX = Math.min(minX, u); maxX = Math.max(maxX, u);
    minY = Math.min(minY, v); maxY = Math.max(maxY, v);
  }
  const scale = (height - 2) / (maxY - minY);
  if (!(scale > 0 && Number.isFinite(scale) && (maxX - minX) * scale <= width - 2)) return null;
  const center = (minX + maxX) / 2;
  for (let i = 0; i < xs.length; i++) {
    xs[i] = width / 2 + scale * (xs[i] - center);
    ys[i] = 1 + scale * (maxY - ys[i]);
  }
  return projectTriangles(xs, ys, index.array);
}

/** 삼각형이 채우는 가로 구간만 합친다. 팔·몸통 사이와 치맛자락 아래의 빈틈은 그대로 남긴다. */
function projectTriangles(xs: Float32Array, ys: Float32Array, triangles: ArrayLike<number>) {
  const mask = new Uint8Array(width * height);
  for (let t = 0; t < triangles.length; t += 3) {
    let a = triangles[t], b = triangles[t + 1], c = triangles[t + 2];
    if (ys[a] > ys[b]) [a, b] = [b, a];
    if (ys[b] > ys[c]) [b, c] = [c, b];
    if (ys[a] > ys[b]) [a, b] = [b, a];
    for (let y = Math.ceil(ys[a]); y < ys[c]; y++) {
      const start = y < ys[b] ? a : b, end = y < ys[b] ? b : c;
      const p = xs[a] + (xs[c] - xs[a]) * (y - ys[a]) / (ys[c] - ys[a]);
      const q = xs[start] + (xs[end] - xs[start]) * (y - ys[start]) / (ys[end] - ys[start]);
      const last = Math.floor(Math.max(p, q));
      for (let x = Math.ceil(Math.min(p, q)); x <= last; x++) mask[y * width + x] = 1;
    }
  }
  let path = "";
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue;
    const start = i;
    while (mask[i + 1]) i++;
    path += "M" + (start % width) + " " + Math.floor(start / width) + "h" + (i - start + 1) + "v1H" + (start % width) + "Z";
  }
  return path || null;
}
