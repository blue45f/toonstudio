import { createSha256Portable } from "../studio-sha256";
import { rememberStudioVrmAuthoringPositions } from "./studio-vrm-authoring-positions";
import { studioVrmPortraitFile, type StudioVrmPortraitSource } from "./studio-vrm-portrait-source";

import type { Object3D, SkinnedMesh } from "three";

// 같은 루미도 작업실의 combineSkeletons를 거치면 장면과 관절 번호·본 순서가 달라진다.
const sceneBody = "75a777924ded8e0f57a1a9f514be9589b621648b255f8ba59d32d300e00ac367";
const avatarBody = "4ca0e1b9d2629652d1a8c01df24c445d63a3f42174c06aee0df842744b001095";

// 원래 자세에서 왼손 기준 변위(mm)와 양손의 정점 번호다. UV 이음선과 손톱 양면은
// 같은 거리만큼 옮기되 반대 방향을 보는 법선을 합치지 않는다.
const shifts = [
  // 자뼈 쪽 돌출과 바로 아래 패인 단면을 서로 가까이 붙인다.
  [0, 0, 1.06, 222, 681],
  [0, 0, 1.22, 220, 679],
  [0, 0, -1.75, 217, 676, 2367, 3524],
  [0, 0, -1.10, 221, 680, 2371, 3528],
  // 엄지 지문 쪽 살은 유지하고 끝에서 앞으로 삐져나온 손톱만 곡면을 따라 줄인다.
  [-0.37, 0.09, -0.99, 4443, 5036, 5242, 5306],
  [-0.38, 0.07, -0.88, 4441, 5035, 5241, 5305],
  [-0.33, 0.03, -0.48, 4445, 5038, 5240, 5304],
  [-0.30, 0.02, -0.39, 4444, 5037, 5239, 5303],
  [-0.38, 0.02, -0.48, 5235, 5299],
  [-0.40, 0, -0.31, 4442, 5034],
] as const;

function skinned(object: Object3D | undefined): object is SkinnedMesh {
  return !!object && "isSkinnedMesh" in object && object.isSkinnedMesh === true;
}

/** 원고와 작업실에서 원본을 처음 읽을 때만 양손 윤곽을 다듬는다. */
export function prepareStudioVrmHandContour(root: Object3D, source: StudioVrmPortraitSource): void {
  if (studioVrmPortraitFile(source) !== "sample.vrm") return;
  const body = root.getObjectByName("Body_1");
  if (!skinned(body) || !body.skeleton?.bones.length) return;
  const { attributes: { position, normal, uv, skinIndex, skinWeight, tangent }, index, morphAttributes } = body.geometry;
  if (!position || !normal || !uv || !skinIndex || !skinWeight || !index || tangent
    || Object.values(morphAttributes).some(list => list?.length)
    || "isInterleavedBufferAttribute" in position || position.version
    || position.itemSize !== 3 || normal.itemSize !== 3 || uv.itemSize !== 2
    || skinIndex.itemSize !== 4 || skinWeight.itemSize !== 4 || index.itemSize !== 1 || index.count !== 26592
    || [position, normal, uv, skinIndex, skinWeight].some(a => "isInterleavedBufferAttribute" in a || a.normalized || a.count !== 5307)
    || !(position.array instanceof Float32Array) || !(normal.array instanceof Float32Array) || !(uv.array instanceof Float32Array)
    || !(skinWeight.array instanceof Float32Array) || !(skinIndex.array instanceof Uint16Array) || !(index.array instanceof Uint32Array)) return;
  const hash = createSha256Portable();
  for (const a of [position, normal, uv, skinWeight, index, skinIndex]) {
    hash.update(new Uint8Array(a.array.buffer, a.array.byteOffset, a.array.byteLength));
  }
  hash.update(new TextEncoder().encode(body.skeleton.bones.map(b => b.name).join("\0")));
  const digest = hash.finalizeHex();
  if (digest !== sceneBody && digest !== avatarBody) return;

  const corrected = body.geometry.clone();
  const target = corrected.attributes.position;
  if (!target || "isInterleavedBufferAttribute" in target) return;
  const rows: number[][] = [];
  for (const [dx, dy, dz, ...vertices] of shifts) {
    for (const i of vertices) {
      const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
      rows.push([i, x, y, z]);
      target.setXYZ(i, x + Math.sign(x) * dx / 1000, y + dy / 1000, z + dz / 1000);
    }
  }
  target.needsUpdate = true;
  rememberStudioVrmAuthoringPositions(target, new Float32Array(rows.sort((a, b) => a[0] - b[0]).flat()));
  body.geometry = corrected;
}
