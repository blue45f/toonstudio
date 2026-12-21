import { createSha256Portable } from "../studio-sha256";
import { rememberStudioVrmAuthoringPositions, studioVrmAuthoringPositionRows } from "./studio-vrm-authoring-positions";

import type { repairStudioVrmBlazerSurface } from "./studio-vrm-blazer-surface";
import type { BufferAttribute, Mesh, Object3D, SkinnedMesh } from "three";

const garments = [
  {
    file: "romance-female", name: "knit-cardigan", count: 3000,
    hash: "5d6279f2748b8b23f69989023a603908ffc61b6563dc5b225fa4459044d85e5c",
    geometry: "8180637c5161d9bb339dcd99c4e97d6a7680dac2c697335446c912e666336ef8",
    lining: 1238, end: 1552, seam: 1.34, center: -0.006,
  },
  {
    file: "romance-male", name: "trench-coat", count: 4228,
    hash: "da0fda1a3eda886e85cb1e3ef9c4911f36b1e15cbe3242bbd8e6425ea0cb83b7",
    geometry: "262ea74d7cc519ab73d3264517fb9a5b737bae689c627b5c1bbafff5e3795040",
    lining: 640, end: 898, seam: 1.46, center: -0.009,
  },
  {
    file: "rofan-duke", name: "imperial-uniform-coat", count: 3258,
    hash: "23d60b6daeed3db5e980592295f3a7de024fc36868e2e5989e1e7e4cf5249f07",
    geometry: "5eee27a510fe82ffd9a9bac1fc6b3c967abcf9e3a15acf34de0d563a8e21c897",
    lining: 620, end: 880, seam: 1.46, center: -0.006,
  },
] as const;
const epaulettes = "044bc498618fb10e7f6976d0e6d4e5ef54c021a42e5fe60f90d3fb51461dcc21";

function skinned(object: Object3D | undefined): object is SkinnedMesh {
  return !!object && "isSkinnedMesh" in object && object.isSkinnedMesh === true;
}

function isMesh(object: Object3D): object is Mesh {
  return "isMesh" in object && object.isMesh === true;
}

// 장면 복제 전 한 번만 처리한다. 다른 부위와 위치 버퍼를 공유하거나 이미 편집한 경우에는 건드리지 않는다.
function editable(root: Object3D, name: string, count: number, digest?: string) {
  const mesh = root.getObjectByName("TS_HeroGar_" + name);
  if (!skinned(mesh)) return;
  const { attributes: { position, normal, tangent }, index, morphAttributes } = mesh.geometry;
  if (!position || !normal || !index || tangent || morphAttributes.position?.length || morphAttributes.normal?.length
    || "isInterleavedBufferAttribute" in position || "isInterleavedBufferAttribute" in normal
    || position.itemSize !== 3 || normal.itemSize !== 3 || position.count !== count || normal.count !== count
    || !(position.array instanceof Float32Array) || !(normal.array instanceof Float32Array)
    || !(index.array instanceof Uint16Array) || position.version || studioVrmAuthoringPositionRows(mesh.geometry)) return;
  if (digest) {
    const hash = createSha256Portable();
    for (const a of [position.array, normal.array, index.array]) {
      hash.update(new Uint8Array(a.buffer, a.byteOffset, a.byteLength));
    }
    if (hash.finalizeHex() !== digest) return;
  }
  let shared = false;
  root.traverse(other => {
    if (other !== mesh && isMesh(other) && other.geometry.attributes.position?.array === position.array) shared = true;
  });
  return shared ? undefined : position;
}

type Move = (distance: number, y: number, z: number, i: number) => readonly [number, number] | undefined;

function stitch(position: BufferAttribute, start: number, end: number, move: Move) {
  const rows: number[] = [];
  for (let i = start; i < end; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    const next = move(Math.abs(x), y, z, i);
    if (!next || (next[0] === y && next[1] === z)) continue;
    rows.push(i, x, y, z);
    position.setXYZ(i, x, next[0], next[1]);
  }
  if (!rows.length) return;
  position.needsUpdate = true;
  rememberStudioVrmAuthoringPositions(position, new Float32Array(rows));
}

const unit = (t: number) => Math.max(0, Math.min(1, t));

// 어깨에서 안감 윗단이 겉감보다 높으면 MToon 뒷면 외곽선이 검은 삼각형으로 보인다.
// 목 중심과 소매는 유지하고 봉제선의 중복 정점을 포함해 안감을 아래와 몸통 안쪽으로 넣는다.
function lining(distance: number, y: number, z: number, seam: number, center: number): ReturnType<Move> {
  if (y <= seam || distance <= 0.035) return;
  const t = unit((distance - 0.035) / 0.03);
  const amount = t * t * (3 - 2 * t);
  return [y - 0.01 * amount * unit((y - seam) / 0.024),
    z - amount * Math.max(-0.005, Math.min(0.005, (z - center) * 0.7))];
}

// 금속판은 좌우 각 84개 정점이고, 나머지 190개는 판 끝의 술이다.
// 어깨 경사에 맞춰 판과 술을 같이 내리고 판의 아랫단만 원단 안으로 잇는다.
const fitBadge: Move = (distance, y, z, i) => {
  const edge = unit((distance - 0.084) / 0.104);
  const bottom = 1.542 + (distance - 0.084) * 0.096;
  const fold = (i - 302) % 274 < 84 ? unit((bottom + 0.01 - y) / 0.007) : 0;
  return [y - 0.008 * edge - 0.019 * fold, z];
};

export function prepareStudioVrmShoulderSurface(
  root: Object3D, source: Parameters<typeof repairStudioVrmBlazerSurface>[1], blazer: boolean,
): void {
  if (blazer) {
    // 직전 교복 보정이 배포 경로·해시와 원본 지문을 검증하고 몸판을 전용으로 복제했다.
    // 3,805개 정점의 남학생 교복은 눈꺼풀과 함께 별도 보정한다.
    const jacket = editable(root, "school-blazer_main", 3848);
    if (jacket) stitch(jacket, 1230, 1525, (x, y, z) => lining(x, y, z, 1.242, -0.009));
    return;
  }
  const garment = garments.find(g => "bundledUrl" in source
    ? source.bundledUrl === "/vrm/toonstudio-hero-v1/" + g.file + ".vrm"
    : source.contentHash === "sha256:" + g.hash);
  if (!garment) return;
  const { name, count, geometry, end, seam, center } = garment;
  const shell = editable(root, name + "_main", count, geometry);
  if (!shell) return;
  const uniform = name === "imperial-uniform-coat";
  const accent = uniform ? editable(root, name + "_accent", 2074, epaulettes) : undefined;
  if (uniform && !accent) return;
  if (name === "trench-coat") {
    const strap = root.getObjectByName("TS_HeroGar_trench-coat_trim");
    if (!skinned(strap) || !studioVrmAuthoringPositionRows(strap.geometry)) return;
  }
  stitch(shell, uniform ? 262 : name === "trench-coat" ? 326 : garment.lining, end, (x, y, z, i) => {
    if (i >= garment.lining) return lining(x, y, z, seam, center);
    // 제복 몸판의 어깨선을 견장 아래까지 올리고, 안쪽 셔츠가 보이는 깃 밑을 겉감으로 잇는다.
    if (uniform && i < 320) return [y + 0.052 * unit((x - 0.105) / 0.065), z];
    if (i < (uniform ? 356 : 377) && y > 1.53) return [y + (uniform ? 0.008 : 0.005) * unit((x - 0.02) / 0.023), z];
    return;
  });
  if (accent) stitch(accent, 302, 850, fitBadge);
}
