import { BufferAttribute, Mesh, Vector3, type Object3D } from "three";

import { illustrated } from "./studio-stage-illustrated-models";

const { desktop, mobile } = illustrated.patisserie;
const desktopHash = "sha256:" + desktop.sha256;
const mobileHash = "sha256:" + mobile.sha256;

// 두 파일 모두 벽등과 꽃상자의 마감 면이 출입문 반대편까지 늘어났다.
// UV 경계로 분리한 끝점 쌍과 원래 붙어 있어야 할 밑면 세 꼭짓점이다.
const caps = [
  {
    tips: [16786, 17423],
    point: [-0.6320263, 0.855192, 2.7274275],
    rim: [
      [16784, -2.9454854, 1.8841536, 2.8569016],
      [16785, -2.9659307, 1.8841536, 2.8637121],
      [16787, -2.9761531, 1.9080039, 2.8569016],
    ],
    faces: [[21469, 16784, 16785, 16786], [21470, 16784, 16786, 16787], [21950, 17422, 17423, 17424]],
  },
  {
    tips: [15569, 17263],
    point: [-2.7376502, 1.5059608, 2.318567],
    rim: [
      [15568, -1.1635435, 0.7938637, 2.7512777],
      [15562, -1.1396931, 0.7972758, 2.7444673],
      [17262, -1.156726, 0.763203, 2.6729164],
    ],
    faces: [[20202, 15568, 15562, 15569], [21863, 17262, 17261, 17263], [21864, 17262, 17263, 17264]],
  },
] as const;

function matchesSurface(position: BufferAttribute, index: BufferAttribute) {
  const matches = (i: number, x: number, y: number, z: number) =>
    Math.abs(position.getX(i) - x) < 1e-6 && Math.abs(position.getY(i) - y) < 1e-6
    && Math.abs(position.getZ(i) - z) < 1e-6;
  for (const cap of caps) {
    const [px, py, pz] = cap.point;
    if (!cap.tips.every(i => matches(i, px, py, pz))) return false;
    if (!cap.rim.every(([i, x, y, z]) => matches(i, x, y, z))) return false;
    if (!cap.faces.every(([face, a, b, c]) => index.getX(face * 3) === a
      && index.getX(face * 3 + 1) === b && index.getX(face * 3 + 2) === c)) return false;
  }
  for (const [copy, rim] of [[17422, 16787], [17424, 16785], [17261, 15568], [17264, 15562]]) {
    if (!matches(copy, position.getX(rim), position.getY(rim), position.getZ(rim))) return false;
  }
  // 다른 면까지 함께 끌어당기지 않도록 여섯 면 밖의 참조도 거절한다.
  const tips = new Set<number>(caps.flatMap(cap => cap.tips));
  let count = 0;
  for (const vertex of index.array) if (tips.has(vertex)) count++;
  return count === 6;
}

/** 검증한 원본을 디코드한 직후 한 번만 적용한다. UV·법선·인덱스와 원본 바이트는 유지한다. */
export function repairStagePatisserieSurface(root: Object3D, contentHash: string | undefined): boolean {
  if (contentHash !== desktopHash && contentHash !== mobileHash) return false;
  const [mesh] = root.children;
  if (root.children.length !== 1 || !(mesh instanceof Mesh) || mesh.name !== "mesh_0" || mesh.children.length) return false;
  const { attributes: { position }, index } = mesh.geometry;
  if (!(position instanceof BufferAttribute) || position.normalized || position.itemSize !== 3 || position.count !== 17747
    || !(position.array instanceof Float32Array) || !(index instanceof BufferAttribute) || index.normalized || index.itemSize !== 1
    || !(index.array instanceof Uint16Array) || index.count !== 66534 || !matchesSurface(position, index)) return false;

  const vertex = new Vector3();
  for (const { rim, tips } of caps) {
    const center = new Vector3();
    for (const [i] of rim) center.add(vertex.fromBufferAttribute(position, i));
    center.divideScalar(rim.length);
    for (const i of tips) position.setXYZ(i, center.x, center.y, center.z);
  }
  position.needsUpdate = true;
  return true;
}
