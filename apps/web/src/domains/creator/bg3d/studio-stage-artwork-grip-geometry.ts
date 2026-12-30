import { Euler, InstancedMesh, Matrix4, Quaternion, SkinnedMesh, Vector3, type Mesh } from "three";

import { roundSurface, stageRoundGrips } from "./studio-stage-round-grip";

/** 캐시 정규화와 장면 배율을 제외한 원화 소품의 미터 단위 치수. 형상은 출처나 권리의 근거가 아니다. */
export interface StageArtworkGripGeometry {
  /** 손가락을 맞추는 데 빌릴 자세. 소품의 카탈로그 ID는 바뀌지 않는다. */
  readonly kind: "phone" | "cup";
  /** 소품 원점에서 쥐는 지점까지의 벡터. */
  readonly center: readonly [number, number, number];
  /** 쥐는 지점에서의 좌우 폭과 앞뒤 두께, 소품 전체 높이. */
  readonly width: number;
  readonly depth: number;
  readonly height: number;
  /** 바닥에서 잰 연속 접촉 구간. */
  readonly bottom: number;
  readonly top: number;
  /** 손가락 계산기에만 곱할 배율. 모델이나 장면의 크기에는 곱하지 않는다. */
  readonly scale: number;
  /** 그림의 앞면을 +Z 쪽으로 맞추기 위한 Y축 회전(라디안). */
  readonly yaw: number;
  /** 판형 원화에서만 손을 맞출 때 쓴다. 원고에는 계산한 자세와 소품 좌표만 남긴다. */
  readonly plate?: StageArtworkPlate;
}

/** 쥐는 점을 원점으로 두고, 계산기에 이미 곱하는 폭 배율을 제거한 단면이다. */
export interface StageArtworkPlate {
  readonly bottom: number;
  readonly top: number;
  readonly rows: readonly {
    readonly left: number;
    readonly right: number;
    readonly front: Float32Array;
    readonly back: Float32Array;
  }[];
}

const cupHeight = stageRoundGrips.cup.height;
const cupDiameter = 2 * roundSurface("cup", cupHeight);
const phoneWidth = 0.072;
const sectionCount = 37;
const up = new Vector3(0, 1, 0);

interface Section {
  readonly y: number;
  readonly outline: number[];
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  twiceArea: number;
}

/** 앞판·뒤판·옆면에 서로 다른 UV를 쓰는 이음선은 좌표만 합쳐서 본다. */
function readVertices(mesh: Mesh) {
  const { geometry } = mesh;
  const position = geometry.getAttribute("position");
  const index = geometry.index;
  if (!position || position.itemSize !== 3 || !index || index.itemSize !== 1
    || index.count < 12 || index.count % 3 || index.count > 300_000 || position.count > 65_536
    || geometry.drawRange.start !== 0 || geometry.drawRange.count < index.count) return;
  // 캐시의 부모 배율과 렌더러의 matrixWorld를 쓰거나 갱신하지 않는다.
  const local = mesh.matrixAutoUpdate
    ? new Matrix4().compose(mesh.position, mesh.quaternion, mesh.scale) : mesh.matrix.clone();
  const yaw = -Math.atan2(local.elements[8], local.elements[10]) || 0;
  const aligned = new Matrix4().makeRotationY(yaw).multiply(local);
  const m = aligned.elements;
  if (!m.every(Number.isFinite) || m[0] <= 0 || m[5] <= 0 || m[10] <= 0 || m[15] !== 1
    || [1, 2, 3, 4, 6, 7, 8, 9, 11].some(i => Math.abs(m[i]) > 1e-7)) return;
  const vertices: Vector3[] = [];
  const ids = new Map<string, number>();
  const welded = new Uint32Array(position.count);
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, bottom = Infinity, height = -Infinity;
  const p = new Vector3();
  for (let i = 0; i < position.count; i++) {
    p.fromBufferAttribute(position, i).applyMatrix4(aligned);
    if (!Number.isFinite(p.x + p.y + p.z) || p.y < -1e-6 || p.y > 0.25 || Math.max(Math.abs(p.x), Math.abs(p.z)) > 0.07) return;
    const key = Math.round(p.x * 1e6) + "/" + Math.round(p.y * 1e6) + "/" + Math.round(p.z * 1e6);
    const existing = ids.get(key);
    if (existing !== undefined) { welded[i] = existing; continue; }
    welded[i] = vertices.length;
    ids.set(key, vertices.length);
    vertices.push(p.clone());
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
    bottom = Math.min(bottom, p.y); height = Math.max(height, p.y);
  }
  // 닫힌 삼각형 껍질 하나에서 구멍이 없다면 V - E + F = V - F/2 = 2다.
  // 아래에서 실제로 한 덩어리인지, 각 모서리의 양쪽 면이 반대 방향인지도 검사한다.
  if (vertices.length - index.count / 6 !== 2 || Math.abs(bottom) > 1e-6 || height < 0.09
    || Math.abs(minX + maxX) > 2e-6 || Math.abs(minZ + maxZ) > 2e-6) return;
  const width = maxX - minX, depth = maxZ - minZ;
  if (width < 0.05 || width > 0.118 || depth < 0.0025 || depth > 0.118) return;
  return { vertices, index, welded, yaw, height, width, depth };
}

// 면이 수평 절단선을 가로지르는 두 점을 방향대로 잇는다. 오목하거나 잘린 부분의 면적을 채우지 않는다.
function intersect(section: Section, a: Vector3, b: Vector3, c: Vector3) {
  const { y } = section;
  const t = (y - a.y) / (b.y - a.y), u = (y - a.y) / (c.y - a.y);
  const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
  const xx = a.x + (c.x - a.x) * u, zz = a.z + (c.z - a.z) * u;
  section.twiceArea += (a.y > y ? 1 : -1) * (x * zz - xx * z);
  section.minX = Math.min(section.minX, x, xx); section.maxX = Math.max(section.maxX, x, xx);
  section.minZ = Math.min(section.minZ, z, zz); section.maxZ = Math.max(section.maxZ, z, zz);
  section.outline.push(x, z, (x + xx) / 2, (z + zz) / 2, xx, zz);
}

function readSections(shape: NonNullable<ReturnType<typeof readVertices>>) {
  const { vertices, index, welded, height } = shape;
  const step = height / sectionCount;
  const sections: Section[] = Array.from({ length: sectionCount }, (_, i) => ({
    y: (i + 0.5) * step, minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity,
    twiceArea: 0, outline: [],
  }));
  const count = vertices.length;
  const parent = Uint32Array.from(vertices, (_, i) => i);
  const find = (n: number) => {
    while (parent[n] !== n) {
      parent[n] = parent[parent[n]];
      n = parent[n];
    }
    return n;
  };
  const edges = new Map<number, number>();
  const connect = (from: number, to: number) => {
    if (from === to) return false;
    const key = Math.min(from, to) * count + Math.max(from, to);
    const previous = edges.get(key), sign = from < to ? 1 : -1;
    if (previous !== undefined && previous !== -sign) return false;
    edges.set(key, previous === undefined ? sign : 0);
    if (previous === undefined) parent[find(from)] = find(to);
    return true;
  };
  // 원화 격자는 대개 한 면이 한 단면만 지난다. 모든 면이 전체 높이를 지나는 입력에 상한을 둔다.
  let segments = 0;
  for (let i = 0; i < index.count; i += 3) {
    const ia = welded[index.getX(i)], ib = welded[index.getX(i + 1)], ic = welded[index.getX(i + 2)];
    const a = vertices[ia], b = vertices[ib], c = vertices[ic];
    if (!a || !b || !c || !connect(ia, ib) || !connect(ib, ic) || !connect(ic, ia)) return;
    const start = Math.max(0, Math.floor(Math.min(a.y, b.y, c.y) / step));
    const end = Math.min(sectionCount - 1, Math.floor(Math.max(a.y, b.y, c.y) / step));
    for (let j = start; j <= end; j++) {
      const section = sections[j], y = section.y;
      const aboveA = a.y > y, aboveB = b.y > y, aboveC = c.y > y;
      if (aboveA === aboveB && aboveB === aboveC) continue;
      if (++segments > 100_000) return;
      if (aboveB === aboveC) intersect(section, a, b, c);
      else if (aboveC === aboveA) intersect(section, b, c, a);
      else intersect(section, c, a, b);
    }
  }
  const root = find(0);
  if (2 * edges.size !== index.count || parent.some((_, i) => find(i) !== root)) return;
  return sections;
}

function dimensions(s: Section) {
  const width = s.maxX - s.minX, depth = s.maxZ - s.minZ;
  return { width, depth, x: (s.maxX + s.minX) / 2, z: (s.maxZ + s.minZ) / 2 };
}

/** 최대 두께로 양면을 덮으면 얇아지는 모서리에서 손이 뜬다. 절단선마다 실제 앞판과 뒤판을 따로 잰다. */
function plateProfile(sections: readonly Section[], center: Vector3, height: number, scale: number): StageArtworkPlate {
  const steps = 64;
  const rows = sections.map(({ minX, maxX, outline }) => {
    const left = (minX - center.x) / scale, right = (maxX - center.x) / scale;
    const front = new Float32Array(steps + 1).fill(-Infinity), back = new Float32Array(steps + 1).fill(Infinity);
    const units = steps / (maxX - minX);
    // 한 삼각형에서 얻은 두 끝점을 가로지르는 열만 채운다. 수직인 옆면에서는 양 끝이 모두 필요하다.
    for (let i = 0; i < outline.length; i += 6) {
      const a = (outline[i] - minX) * units, b = (outline[i + 4] - minX) * units;
      const u = (outline[i + 1] - center.z) / scale, v = (outline[i + 5] - center.z) / scale;
      const start = Math.ceil(Math.min(a, b) - 1e-7), end = Math.floor(Math.max(a, b) + 1e-7);
      for (let j = start; j <= end; j++) {
        const z = Math.abs(a - b) < 1e-7 ? u : u + (v - u) * Math.max(0, Math.min(1, (j - a) / (b - a)));
        front[j] = Math.max(front[j], z, Math.abs(a - b) < 1e-7 ? v : z);
        back[j] = Math.min(back[j], z, Math.abs(a - b) < 1e-7 ? v : z);
      }
    }
    return { left, right, front, back };
  });
  return { bottom: -center.y / scale, top: (height - center.y) / scale, rows };
}

/** 손가락이 닿는 폭 전체에서 외곽·속이 찬 면적·쥐는 축의 흔들림을 함께 확인한다. */
function fits(
  section: Section, center: Vector3, kind: StageArtworkGripGeometry["kind"], scale: number,
) {
  const { width, depth, x, z } = dimensions(section);
  const fill = Math.abs(section.twiceArea) / (2 * width * depth);
  const flat = kind === "phone";
  if (!(fill >= 0.68 && fill <= (flat ? 1.001 : 0.87))
    || Math.hypot(x - center.x, z - center.z) > 0.0025 * scale) return false;
  if (flat && (Math.abs(width / scale - phoneWidth) > 0.004 || depth / scale < 0.003 || depth / scale > 0.015)) return false;
  const radius = (width + depth) / 4;
  const contact = flat ? 0 : roundSurface("cup", cupHeight + (section.y - center.y) / scale);
  const outline = section.outline;
  for (let i = 0; i < outline.length; i += 2) {
    const dx = (outline[i] - center.x) / scale, dz = (outline[i + 1] - center.z) / scale;
    if (flat) {
      if (Math.abs(Math.max(Math.abs(dx) - phoneWidth / 2, Math.abs(dz) - 0.0036)) > 0.004) return false;
    } else {
      const distance = Math.hypot(dx, dz);
      if (Math.abs(distance - radius / scale) > 0.0036 || Math.abs(distance - contact) > 0.0058) return false;
    }
  }
  return true;
}

/**
 * readStudioBg3dArtworkPropMesh로 확인한 한 장짜리 원화 메시만 받는다.
 * 매 프레임이 아니라 쥐기 요청 시 원본에 대해 계산한다. 실패하면 크기나 자세를 바꾸지 않는다.
 */
export function readStageArtworkGripGeometry(mesh: Mesh): StageArtworkGripGeometry | null {
  if (mesh instanceof InstancedMesh || mesh instanceof SkinnedMesh || !mesh.visible
    || mesh.children.length || mesh.animations.length || mesh.morphTargetInfluences?.length) return null;
  const shape = readVertices(mesh);
  if (!shape) return null;
  const { height, yaw } = shape;
  const flat = shape.depth < 0.024;
  if (!flat && Math.abs(shape.width - shape.depth) > 0.018) return null;
  const kind = flat ? "phone" : "cup";
  const sections = readSections(shape);
  if (!sections) return null;
  // 기존 쥐기 자세의 엄지와 나머지 손가락이 닿는 높이에 가까운 구간부터 살핀다.
  const preferred = height * (flat ? 0.40 : 0.56);
  const candidates = [...sections].sort((a, b) => Math.abs(a.y - preferred) - Math.abs(b.y - preferred));
  for (const at of candidates) {
    const { width, depth, x, z } = dimensions(at);
    const scale = flat ? width / phoneWidth : (width + depth) / (2 * cupDiameter);
    if (!(scale >= 0.72 && scale <= 1.35) || height / scale < 0.106 || height / scale > 0.225
      || shape.width > width * 1.14 || shape.depth > depth * 1.16) continue;
    // 어깨가 넓고 목이 가는 꽃병이나 위아래에 큰 덩어리가 있는 모양은 컵처럼 쥐지 않는다.
    if (sections.some(s => s.y > height * 0.10 && s.y < height * 0.90 && s.maxX - s.minX < width * 0.78)) continue;
    const center = new Vector3(x, at.y, z);
    const bottom = at.y - 0.04 * scale, top = at.y + 0.04 * scale;
    if (bottom < 0.005 * scale || top > height - 0.005 * scale) continue;
    if (sections.some(s => s.y >= bottom && s.y <= top && !fits(s, center, kind, scale))) continue;
    const plate = flat ? plateProfile(sections, center, height, scale) : undefined;
    if (yaw) center.applyAxisAngle(up, -yaw);
    return { kind, center: center.toArray(), width, depth, height, bottom, top, scale, yaw, plate };
  }
  return null;
}

type Triple = readonly [number, number, number];

/**
 * 기존 자세 계산기의 월드 좌표에서 쥐는 점은 유지하고, 원화의 바닥 원점만 옮긴다.
 * originalPropScale은 장면 배율 × 캐시 정규화 배율이다. 계산기에 넘긴 손맞춤 배율은 여기서 다시 곱하지 않는다.
 */
export function alignStageArtworkGrip(
  geometry: StageArtworkGripGeometry,
  placement: { readonly position: Triple; readonly rotation: Triple },
  originalPropScale: number,
): { position: [number, number, number]; rotation: [number, number, number] } | null {
  if (!Number.isFinite(originalPropScale) || originalPropScale <= 0 || !(geometry.scale > 0)
    || !placement.position.every(Number.isFinite) || !placement.rotation.every(Number.isFinite)) return null;
  const grip = new Quaternion().setFromEuler(new Euler(...placement.rotation));
  const height = geometry.kind === "phone" ? 0.058 : cupHeight;
  const anchor = new Vector3(0, height * geometry.scale * originalPropScale, 0).applyQuaternion(grip);
  const orientation = grip.multiply(new Quaternion().setFromAxisAngle(up, geometry.yaw));
  const origin = new Vector3(...geometry.center).multiplyScalar(originalPropScale).applyQuaternion(orientation);
  const position = new Vector3(...placement.position).add(anchor).sub(origin).toArray();
  const rotation = new Euler().setFromQuaternion(orientation);
  return position.every(Number.isFinite) && [rotation.x, rotation.y, rotation.z].every(Number.isFinite)
    ? { position, rotation: [rotation.x, rotation.y, rotation.z] } : null;
}
