import { createSha256Portable } from "../studio-sha256";

import type { BufferGeometry, Matrix4, Object3D, SkinnedMesh } from "three";

// 기본 머리와 두 부품의 위치·법선·인덱스를 모두 확인한 뒤 같은 형상을 공유하는 복제본까지 허용한다.
const sourceHash = "sha256:9b02a08a7323dadd901eba7f348a3a5b3703c7169450be6e75b717ca7bad44d4";
const surfaceHash = "ec5106f7c5664b0ddfa6ba02f8621a7c9aa68daa90ddc56c5e9c7d46c897ac45";
const verified = new WeakMap<BufferGeometry, { accent: BufferGeometry; base: Matrix4 }>();
const active = new WeakMap<SkinnedMesh, Matrix4>();

function part(root: Object3D, name: string): SkinnedMesh | undefined {
  const mesh = root.getObjectByName(name) as SkinnedMesh | undefined;
  return mesh?.isSkinnedMesh && mesh.bindMode === "attached" ? mesh : undefined;
}

// 두 부품의 모든 정점이 머리 본 하나에 고정돼 있다. 머리 회전·얼굴 배율보다 먼저 적용하는
// 착용 위치만 바꾼다. 정점, 펜선 지문, 본과 바인드 역행렬은 그대로 둔다.
function place(mesh: SkinnedMesh, matrix: Matrix4) {
  mesh.bindMatrix.copy(matrix);
  if (mesh.boundingBox) mesh.computeBoundingBox();
  if (mesh.boundingSphere) mesh.computeBoundingSphere();
}

export function prepareStudioVrmTiara(
  root: Object3D,
  source: { readonly bundledUrl: string } | { readonly contentHash: string },
) {
  if ("bundledUrl" in source
    ? source.bundledUrl !== "/vrm/toonstudio-hero-v1/rofan-empress.vrm"
    : source.contentHash !== sourceHash) return;
  const main = part(root, "TS_HeroGar_rofan-tiara_main");
  const accent = part(root, "TS_HeroGar_rofan-tiara_accent");
  const hair = part(root, "TS_HeroHair_rofan-empress");
  if (!main || !accent || !hair) return;

  const base = main.bindMatrix.clone().identity();
  const hash = createSha256Portable();
  for (const mesh of [main, accent, hair]) {
    const { attributes: { position, normal, skinIndex, skinWeight }, index } = mesh.geometry;
    if (!position || !normal || !index || "isInterleavedBufferAttribute" in position || "isInterleavedBufferAttribute" in normal
      || position.itemSize !== 3 || normal.itemSize !== 3 || index.itemSize !== 1
      || position.count !== (mesh === main ? 1046 : mesh === accent ? 720 : 1475)
      || normal.count !== position.count || !(position.array instanceof Float32Array)
      || !(normal.array instanceof Float32Array) || !(index.array instanceof Uint16Array)) return;
    if (mesh !== hair) {
      if (!base.equals(mesh.bindMatrix) || !skinIndex || !skinWeight || skinWeight.itemSize !== 4) return;
      const joint = skinIndex.getX(0);
      const inverse = mesh.skeleton?.boneInverses[joint];
      if (!inverse || Math.abs(inverse.elements[13] + HEAD_Y) > 0.0001) return;
      for (let i = 0; i < position.count; i++) {
        if (skinIndex.getX(i) !== joint || skinWeight.getX(i) !== 1
          || skinWeight.getY(i) || skinWeight.getZ(i) || skinWeight.getW(i)) return;
      }
    }
    for (const array of [position.array, normal.array, index.array]) {
      hash.update(new Uint8Array(array.buffer, array.byteOffset, array.byteLength));
    }
  }
  if (hash.finalizeHex() !== surfaceHash) return;
  // 양쪽 앞머리와 관자놀이에 아래 테가 닿는 기본 위치. 좌우 대칭과 두 부품 사이 간격은 보존한다.
  base.makeTranslation(0, 0.006, FORWARD);
  verified.set(main.geometry, { accent: accent.geometry, base });
  place(main, base);
  place(accent, base);
}

// 원본의 머리 본과 밑테 중심. 테는 20개 구간의 타원호이며 머리 본과 z 중심이 같다.
const HEAD_Y = 1.47321;
const BAND_Y = 1.6204;
const BAND_Z = -0.008;
const FORWARD = 0.005;
const stations = Array.from({ length: 41 }, (_, i) => {
  const angle = (i - 20) * Math.PI * 0.031;
  return { x: 0.0705 * Math.sin(angle), z: 0.07896 * Math.cos(angle) };
});

// 머리 본의 로컬 공간에서 밑테의 각 단면과 그 사이를 수직으로 투영해 가장 높은 모발을 잰다.
function support(geometry: BufferGeometry, rotation: Matrix4) {
  const { index, attributes: { position: p } } = geometry;
  if (!index || !p || "isInterleavedBufferAttribute" in p || p.itemSize !== 3 || p.normalized) return [];
  const vertices = p.array, triangles = index.array;
  const e = rotation.elements;
  const points = stations.map(({ x, z }) => ({
    x: e[0] * x + e[8] * z, z: FORWARD + e[2] * x + e[10] * z, offset: e[1] * x + e[9] * z, y: 0,
  }));
  for (let i = 0; i < index.count; i += 3) {
    const a = triangles[i] * 3, b = triangles[i + 1] * 3, c = triangles[i + 2] * 3;
    const ay = vertices[a + 1], by = vertices[b + 1], cy = vertices[c + 1];
    if (Math.max(ay, by, cy) < 0.12) continue;
    const az = vertices[a + 2], bz = vertices[b + 2], cz = vertices[c + 2];
    if (Math.max(az, bz, cz) < -0.04) continue;
    const ax = vertices[a], bx = vertices[b], cx = vertices[c];
    const x0 = Math.min(ax, bx, cx), x1 = Math.max(ax, bx, cx);
    const z0 = Math.min(az, bz, cz), z1 = Math.max(az, bz, cz);
    // 허용한 기울기까지 고려해 밑테 타원에 닿지 않는 삼각형을 먼저 거른다.
    if ((Math.max(x0, 0, -x1) / 0.0705) ** 2 + (Math.max(z0 - FORWARD, 0, FORWARD - z1) / 0.07896) ** 2 > 1.05
      || (Math.max(-x0, x1) / 0.0705) ** 2 + (Math.max(FORWARD - z0, z1 - FORWARD) / 0.07896) ** 2 < 0.93) continue;
    const det = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
    if (Math.abs(det) < 1e-12) continue;
    for (const point of points) {
      if (point.x < x0 || point.x > x1 || point.z < z0 || point.z > z1) continue;
      const dx = point.x - ax, dz = point.z - az;
      const u = (dx * (cz - az) - dz * (cx - ax)) / det;
      const v = (dz * (bx - ax) - dx * (bz - az)) / det;
      if (u < 0 || v < 0 || u + v > 1) continue;
      // 높게 묶은 번이나 삐침머리 끝은 밑테를 받치는 두상에서 제외한다.
      const y = ay + u * (by - ay) + v * (cy - ay);
      if (y <= 0.24 && y > point.y) point.y = y;
    }
  }
  return points;
}

function fit(geometry: BufferGeometry, matrix: Matrix4) {
  const points = support(geometry, matrix);
  if (!points.length || points.some(p => p.y < 0.12)) return;
  // 무게중심이 낮으면서 눈에 띄게 기울지 않는 자세를 찾는다. 좌우 약 4도, 앞뒤 약 10도까지 허용한다.
  let pitch = 0, roll = 0, score = Infinity;
  for (let step = 0.1; step >= 0.002; step *= 0.5) {
    const x = roll, z = pitch;
    for (const dx of [-step, 0, step]) for (const dz of [-step, 0, step]) {
      const r = Math.min(0.064, Math.max(-0.064, x + dx));
      const t = Math.min(0.18, Math.max(-0.18, z + dz));
      let height = 0;
      for (const p of points) height = Math.max(height, p.y - r * p.x - t * (p.z - FORWARD));
      const cost = height + t * 0.037 + 0.035 * (r * r + t * t);
      if (cost < score) { score = cost; pitch = t; roll = r; }
    }
  }
  // 실제 회전한 위치로 다시 투영한다. 아래 테 반지름 3.6mm 중 안쪽 절반이 머리에 걸친다.
  matrix.makeRotationX(-pitch).multiply(matrix.clone().makeRotationZ(roll));
  const hits = support(geometry, matrix);
  const y = Math.max(...hits.map(p => p.y - p.offset)) + HEAD_Y + 0.00025;
  if (!Number.isFinite(y) || y < BAND_Y || y > BAND_Y + 0.09) return;
  const e = matrix.elements;
  return matrix.setPosition(
    -e[4] * BAND_Y - e[8] * BAND_Z,
    y - e[5] * BAND_Y - e[9] * BAND_Z,
    BAND_Z + FORWARD - e[6] * BAND_Y - e[10] * BAND_Z,
  );
}

/** 생성 모발 형상이 바뀔 때만 다시 맞춘다. 교체·취소 시 해당 미리보기가 소유한 배치만 복구한다. */
export function fitStudioVrmTiara(root: Object3D, hair: BufferGeometry | undefined) {
  if (!hair) return;
  const main = part(root, "TS_HeroGar_rofan-tiara_main");
  if (!main) return;
  const pair = verified.get(main.geometry);
  if (!pair) return;
  const accent = part(root, "TS_HeroGar_rofan-tiara_accent");
  const expected = active.get(main) ?? pair.base;
  if (!accent || pair.accent !== accent.geometry || !main.bindMatrix.equals(expected) || !accent.bindMatrix.equals(expected)) return;
  const placement = fit(hair, pair.base.clone().identity());
  if (!placement) return;
  active.set(main, placement);
  place(main, placement);
  place(accent, placement);
  return () => {
    if (active.get(main) !== placement) return;
    active.delete(main);
    if (main.bindMatrix.equals(placement)) place(main, pair.base);
    if (accent.bindMatrix.equals(placement)) place(accent, pair.base);
  };
}
