import * as THREE from "three";

import { isStudioVrmCustomPart, STUDIO_VRM_CUSTOM_PART_OUTLINE_KEY } from "./studio-vrm-authored-attachment";
import { readStudioVrmMorphedPosition } from "./studio-vrm-morphed-position";
import { classifyMeshName } from "./studio-vrm-costume";
import { HAIR_CLIP_ANCHORS } from "./studio-vrm-prop-anchors";
import { resolvePropAttachment, type VrmPropRigMetrics } from "./studio-vrm-prop-rig";
import type { PropDef, PropInstance } from "./studio-vrm-props";

interface SurfaceProbe {
  readonly position: THREE.Vector3;
  surfaceZ: number;
}

const PROBE_CELL = 0.005;
const MAX_VERTICES = 100_000;
const MAX_TRIANGLES = 160_000;
const MAX_CORRECTION = 0.012;
const MAX_PROBES = 120;
const MAX_PROBE_TESTS = 400_000;
const FORWARD = new THREE.Vector3(0, 0, 1);
const CLIP_PLANES = 0b11_1111;
const VERTEX_READY = 1 << 6;

interface TempleContactFit {
  distance: number;
  tilt: THREE.Quaternion;
}

/** 실제 꽃잎 뒷면에서 5mm 구역마다 한 점을 고른다. 금속 집게·진주·윤곽선은 간섭 판정 대상에서 뺀다. */
function flowerContactPoints(asset: THREE.Object3D): THREE.Vector3[] {
  const points = new Map<string, THREE.Vector3>();
  let references = 0, invalid = false;
  asset.updateWorldMatrix(true, true);
  const toAsset = asset.matrixWorld.clone().invert();
  const position = new THREE.Vector3();
  asset.traverseVisible((node) => {
    const mesh = node as THREE.Mesh;
    if (invalid || !mesh.isMesh || mesh.userData[STUDIO_VRM_CUSTOM_PART_OUTLINE_KEY]) return;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const tintable = materials.map((material) => material.visible && material.userData.toonspectrum_tintable === true);
    if (!tintable.some(Boolean)) return;
    const geometry = mesh.geometry;
    const attribute = geometry.getAttribute("position");
    if (!attribute || attribute.itemSize < 3 || attribute.count > MAX_VERTICES) { invalid = true; return; }
    const matrix = toAsset.clone().multiply(mesh.matrixWorld);
    const index = geometry.index;
    const visited = index ? new Uint8Array(attribute.count) : null;
    const groups = Array.isArray(mesh.material) ? geometry.groups : [{ start: 0, count: index?.count ?? attribute.count, materialIndex: 0 }];
    for (const group of groups) {
      if (!tintable[group.materialIndex ?? 0]) continue;
      const end = Math.min(group.start + group.count, index?.count ?? attribute.count);
      references += end - group.start;
      if (references > MAX_TRIANGLES * 3 || group.start < 0 || !Number.isInteger(group.start)) { invalid = true; return; }
      for (let i = group.start; i < end; i++) {
        const vertex = index ? index.getX(i) : i;
        if (!Number.isInteger(vertex) || vertex < 0 || vertex >= attribute.count) { invalid = true; return; }
        if (visited) {
          if (visited[vertex]) continue;
          visited[vertex] = 1;
        }
        position.fromBufferAttribute(attribute, vertex).applyMatrix4(matrix);
        if (!Number.isFinite(position.lengthSq()) || points.size > MAX_PROBES) { invalid = true; return; }
        const key = `${Math.floor(position.x / PROBE_CELL)},${Math.floor(position.y / PROBE_CELL)}`;
        const previous = points.get(key);
        if (!previous || previous.z > position.z) points.set(key, position.clone());
      }
    }
  });
  return invalid || points.size > MAX_PROBES ? [] : [...points.values()];
}

function surfaceMaterial(mesh: THREE.Mesh, material: THREE.Material): boolean {
  if (!material.visible || material.side === THREE.BackSide) return false;
  if (mesh.userData.toonstudioComponent === "hair") return true;
  const kind = classifyMeshName(material.name, mesh.name).protected;
  return kind === "hair" || kind === "skin" || kind === "face" || kind === "body";
}

interface TempleVertexBuffer {
  positions: Float32Array;
  clipCodes: Uint8Array;
}

/** 측정 시점의 본 행렬은 표면의 모든 정점에서 같다. Three.js와 같은 순서로 모프·본 가중치·바인드 역행렬을 적용한다. */
function skinnedTempleVertexReader(mesh: THREE.SkinnedMesh, matrix: THREE.Matrix4) {
  const geometry = mesh.geometry;
  const position = geometry.getAttribute("position");
  const indices = geometry.getAttribute("skinIndex"), weights = geometry.getAttribute("skinWeight");
  if (!mesh.skeleton || !indices || !weights || indices.itemSize !== 4 || weights.itemSize !== 4
    || indices.count < position.count || weights.count < position.count) return null;
  const hasMorph = mesh.morphTargetInfluences?.some(Boolean);
  const standardSkinning = mesh.getVertexPosition === THREE.SkinnedMesh.prototype.getVertexPosition
    && mesh.getVertexAttribute === THREE.SkinnedMesh.prototype.getVertexAttribute
    && mesh.applyBoneTransform === THREE.SkinnedMesh.prototype.applyBoneTransform;
  const bindToClip = matrix.clone().multiply(mesh.bindMatrixInverse);
  const boneMatrices: THREE.Matrix4[] = [], rigidMatrices: THREE.Matrix4[] = [];
  const bound = new THREE.Vector4(), transformed = new THREE.Vector4();
  return (i: number, point: THREE.Vector3): boolean => {
    if (!hasMorph && weights.getX(i) === 1 && weights.getY(i) === 0 && weights.getZ(i) === 0 && weights.getW(i) === 0) {
      const bone = indices.getX(i);
      const node = mesh.skeleton.bones[bone], inverse = mesh.skeleton.boneInverses[bone];
      if (!node || !inverse) return false;
      const rigid = rigidMatrices[bone] ??= bindToClip.clone().multiply(node.matrixWorld).multiply(inverse).multiply(mesh.bindMatrix);
      point.fromBufferAttribute(position, i).applyMatrix4(rigid);
      return true;
    }
    if (standardSkinning) {
      if (hasMorph) readStudioVrmMorphedPosition(mesh, i, point);
      else point.fromBufferAttribute(position, i);
      bound.set(point.x, point.y, point.z, 1).applyMatrix4(mesh.bindMatrix);
      point.set(0, 0, 0);
    }
    for (let slot = 0; slot < 4; slot++) {
      const weight = weights.getComponent(i, slot);
      if (!Number.isFinite(weight) || weight < 0) return false;
      if (weight === 0) continue;
      const bone = indices.getComponent(i, slot);
      const node = mesh.skeleton.bones[bone], inverse = mesh.skeleton.boneInverses[bone];
      if (!node || !inverse) return false;
      if (standardSkinning) {
        const transform = boneMatrices[bone] ??= new THREE.Matrix4().multiplyMatrices(node.matrixWorld, inverse);
        point.addScaledVector(transformed.copy(bound).applyMatrix4(transform), weight);
      }
    }
    if (standardSkinning) point.applyMatrix4(mesh.bindMatrixInverse);
    else mesh.getVertexPosition(i, point);
    point.applyMatrix4(matrix);
    return true;
  };
}

/**
 * 보이는 정점의 현재 스키닝·모프를 한 번 적용해 핀 로컬 공간으로 옮긴다. 각 탐침의 앞쪽 삼각형과
 * 만나는 실제 깊이를 보간한다. 모델 전체에 탐침 수만큼 스킨 레이캐스트하는 비용을 피한다.
 */
function sampleTempleMesh(mesh: THREE.Mesh, toClip: THREE.Matrix4, probes: SurfaceProbe[], scale: number, buffer: TempleVertexBuffer, budget: { probeTests: number; triangles: number }): boolean {
  const geometry = mesh.geometry;
  const position = geometry.getAttribute("position");
  const index = geometry.getIndex();
  const count = index?.count ?? position.count;
  if (position.itemSize < 3 || !Number.isInteger(geometry.drawRange.start) || geometry.drawRange.start < 0
    || !(geometry.drawRange.count >= 0)) return false;
  const start = geometry.drawRange.start;
  const end = Math.min(count, geometry.drawRange.start + geometry.drawRange.count);
  const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  const surfaces = materials.map((material) => surfaceMaterial(mesh, material));
  const groups = Array.isArray(mesh.material) ? geometry.groups : [{ start: 0, count, materialIndex: 0 }];
  const matrix = toClip.clone().multiply(mesh.matrixWorld);
  const { positions: vertices, clipCodes } = buffer;
  clipCodes.fill(0, 0, position.count);
  const width = 0.04 * scale, height = 0.023 * scale;
  const point = new THREE.Vector3();
  const skinned = mesh as THREE.SkinnedMesh;
  const readSkin = skinned.isSkinnedMesh ? skinnedTempleVertexReader(skinned, matrix) : null;
  if (skinned.isSkinnedMesh && !readSkin) return false;
  if (geometry.morphAttributes.position?.some((attr) => attr.itemSize < 3 || attr.count < position.count)) return false;
  function vertex(offset: number): number {
    const i = index ? index.getX(offset) : offset;
    if (!Number.isInteger(i) || i < 0 || i >= position.count) return -1;
    if (!clipCodes[i]) {
      if (readSkin) {
        if (!readSkin(i, point)) return -1;
      } else mesh.getVertexPosition(i, point).applyMatrix4(matrix);
      if (!Number.isFinite(point.lengthSq())) return -1;
      const offset = 3 * i;
      point.toArray(vertices, offset);
      // 삼각형 보간에 쓰는 반올림된 좌표로 여섯 경계면 바깥쪽을 기록한다.
      const x = vertices[offset]!, y = vertices[offset + 1]!, z = vertices[offset + 2]!;
      let outside = 0;
      if (x < -width) outside |= 1;
      if (x > width) outside |= 2;
      if (y < -height) outside |= 4;
      if (y > height) outside |= 8;
      if (z < -0.03) outside |= 16;
      if (z > 0.03) outside |= 32;
      clipCodes[i] = outside | VERTEX_READY;
    }
    return i;
  }
  for (const group of groups) {
    if (!surfaces[group.materialIndex ?? 0]) continue;
    if (!Number.isInteger(group.start) || group.start < 0 || !Number.isInteger(group.count) || group.count < 0
      || group.start + group.count > count) return false;
    const first = Math.max(start, group.start), stop = Math.min(end, group.start + group.count);
    budget.triangles += Math.max(0, Math.floor((stop - first) / 3));
    if (budget.triangles > MAX_TRIANGLES) return false;
    for (let i = first; i + 2 < stop; i += 3) {
      const ai = vertex(i), bi = vertex(i + 1), ci = vertex(i + 2);
      if (ai < 0 || bi < 0 || ci < 0) return false;
      // 세 꼭짓점이 같은 경계면 밖에 있는 삼각형만 제외한다. 큰 삼각형이 탐침을 가로지를 수 있다.
      if ((clipCodes[ai]! & clipCodes[bi]! & clipCodes[ci]! & CLIP_PLANES) !== 0) continue;
      const a = 3 * ai, b = 3 * bi, c = 3 * ci;
      const ax = vertices[a]!, bx = vertices[b]!, cx = vertices[c]!;
      const minX = Math.min(ax, bx, cx), maxX = Math.max(ax, bx, cx);
      const ay = vertices[a + 1]!, by = vertices[b + 1]!, cy = vertices[c + 1]!;
      const minY = Math.min(ay, by, cy), maxY = Math.max(ay, by, cy);
      const az = vertices[a + 2]!, bz = vertices[b + 2]!, cz = vertices[c + 2]!;
      const dx1 = bx - ax, dx2 = cx - ax, dy1 = by - ay, dy2 = cy - ay;
      const determinant = dx1 * dy2 - dx2 * dy1;
      if (Math.abs(determinant) < 1e-12) continue;
      budget.probeTests += probes.length;
      if (budget.probeTests > MAX_PROBE_TESTS) return false;
      for (const probe of probes) {
        const { x, y } = probe.position;
        if (x < minX || x > maxX || y < minY || y > maxY) continue;
        const u = ((x - ax) * dy2 - (y - ay) * dx2) / determinant;
        const v = (dx1 * (y - ay) - dy1 * (x - ax)) / determinant;
        if (u < 0 || v < 0 || u + v > 1) continue;
        const z = az + u * (bz - az) + v * (cz - az);
        if (Math.abs(z) <= 0.03) probe.surfaceZ = Math.max(probe.surfaceZ, z);
      }
    }
  }
  return true;
}

/** 집게는 표면에 붙이고 보이는 꽃잎 뒷면이 모발을 뚫는 만큼만 바깥쪽 여유를 준다. */
export function measureStudioVrmTempleContact(
  scene: THREE.Object3D, socket: THREE.Vector3, rotation: THREE.Quaternion, scale: number, petalPoints: readonly THREE.Vector3[],
): TempleContactFit {
  const fit = { distance: 0, tilt: new THREE.Quaternion() };
  if (!petalPoints.length || petalPoints.length > MAX_PROBES || !Number.isFinite(scale) || scale <= 0) return fit;
  const probes = [new THREE.Vector3(), ...petalPoints.map((p) => p.clone().multiplyScalar(scale))]
    .map((position) => ({ position, surfaceZ: -Infinity }));
  const toClip = new THREE.Matrix4().makeRotationFromQuaternion(rotation).setPosition(socket).invert();
  const meshes: THREE.Mesh[] = [];
  let vertices = 0, triangles = 0, largestMesh = 0;
  scene.updateWorldMatrix(true, true);
  scene.traverseVisible((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh || mesh.userData[STUDIO_VRM_CUSTOM_PART_OUTLINE_KEY]) return;
    if (mesh.userData.toonstudioComponent !== "hair" && isStudioVrmCustomPart(mesh)) return;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    if (!materials.some((material) => surfaceMaterial(mesh, material))) return;
    const count = mesh.geometry.getAttribute("position")?.count ?? 0;
    if (!count) return;
    largestMesh = Math.max(largestMesh, count);
    // VRM0가 여러 프리미티브에 같은 위치 버퍼를 참조시켜도 본 프리미티브의 인덱스만 읽는다.
    const references = mesh.geometry.index?.count ?? count;
    vertices += Math.min(count, references); triangles += references / 3;
    if (count > MAX_VERTICES) vertices = Infinity;
    meshes.push(mesh);
  });
  if (vertices > MAX_VERTICES || triangles > MAX_TRIANGLES) return fit;
  const budget = { probeTests: 0, triangles: 0 };
  // 같은 VRM0 위치 버퍼를 참조하는 수십 개 프리미티브도 작업 배열 한 쌍을 돌려 쓴다.
  const buffer = { positions: new Float32Array(largestMesh * 3), clipCodes: new Uint8Array(largestMesh) };
  for (const mesh of meshes) if (!sampleTempleMesh(mesh, toClip, probes, scale, buffer, budget)) return fit;
  const center = probes[0]!.surfaceZ;
  const petals = probes.slice(1).filter((p) => Number.isFinite(p.surfaceZ));
  if (!Number.isFinite(center) || !petals.length) return fit;
  // 집게를 띄우는 대신 먼저 모발의 기울기를 따를 수 있다. 가능한 작은 기울기부터 비교해,
  // 근소한 거리 차이로 장식 방향이 뒤집히지 않게 한다. 두 축을 함께 써도 약 18° 이내다.
  const tilt = new THREE.Quaternion(), normal = new THREE.Vector3(), depthAxis = new THREE.Vector3();
  let best = Infinity;
  for (const x of [0, -0.12, 0.12, -0.24, 0.24]) {
    for (const y of [0, -0.12, 0.12, -0.24, 0.24]) {
      normal.set(x, y, 1).normalize();
      tilt.setFromUnitVectors(FORWARD, normal);
      depthAxis.set(-normal.x, -normal.y, normal.z);
      let required = center - 0.0006;
      for (const petal of petals) {
        required = Math.max(required, petal.surfaceZ - depthAxis.dot(petal.position) + 0.0005);
      }
      const score = required + 0.004 * scale * Math.hypot(x, y);
      if (score >= best) continue;
      best = score;
      fit.distance = THREE.MathUtils.clamp(required, -MAX_CORRECTION, MAX_CORRECTION);
      fit.tilt.copy(tilt);
    }
  }
  return fit;
}

// 별과 초승달의 두께가 다르다. 오른쪽에서만 접촉을 맞춘 뒤 바깥으로 뜨는 끝을 안쪽으로 돌린다.
const RIGHT_LUNAR_CLIP_TURN = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(-8));

interface TempleReference {
  readonly position: THREE.Vector3;
  readonly rotation: THREE.Quaternion;
  readonly ornamentTurn?: THREE.Quaternion;
}

/** 수동 델타를 제외한 원래 안착점. 사용자가 움직이거나 돌린 양은 최종 변환에 그대로 남긴다. */
export function studioVrmTempleReference(definition: PropDef, instance: PropInstance, metrics: VrmPropRigMetrics): TempleReference | null {
  const rig = instance.rig;
  if (!rig || rig.mode !== "auto" || !metrics.faceSocket.surfaceMeasured) return null;
  const neutral = resolvePropAttachment(definition, { ...instance, rig: { ...rig, deltaPosition: [0, 0, 0], deltaRotationDeg: [0, 0, 0] } }, metrics);
  const [x, y, z] = neutral.rotationDeg;
  return {
    position: new THREE.Vector3(...neutral.socketPosition),
    ...(definition.id === "lunarHairClip" && rig.anchorId === HAIR_CLIP_ANCHORS.right
      ? { ornamentTurn: RIGHT_LUNAR_CLIP_TURN } : {}),
    rotation: new THREE.Quaternion().setFromEuler(new THREE.Euler(THREE.MathUtils.degToRad(x), THREE.MathUtils.degToRad(y), THREE.MathUtils.degToRad(z))),
  };
}

/** 머리 회전 중에는 저장한 거리와 기울기만 적용한다. 헤어나 중립 안착점이 달라질 때 다시 잰다. */
export function createStudioVrmTempleContact(scene: THREE.Object3D, head: THREE.Object3D, asset: THREE.Object3D) {
  const petals = flowerContactPoints(asset);
  const normal = new THREE.Vector3(), center = new THREE.Vector3();
  const basis = new THREE.Quaternion(), correction = new THREE.Quaternion();
  const lastPosition = new THREE.Vector3(), lastRotation = new THREE.Quaternion();
  let previousHair: THREE.Object3D | undefined;
  let previousScale = Number.NaN;
  let fit: TempleContactFit | undefined;
  return (socket: THREE.Vector3, rotation: THREE.Quaternion, scale: number, neutral: TempleReference) => {
    const hair = head.children.find((child) => child.userData.toonSpectrumAvatarForge === true)?.children[0];
    head.getWorldQuaternion(basis).multiply(neutral.rotation);
    if (!fit || previousScale !== scale || previousHair !== hair || !lastPosition.equals(neutral.position) || !lastRotation.equals(neutral.rotation)) {
      previousScale = scale; previousHair = hair;
      lastPosition.copy(neutral.position); lastRotation.copy(neutral.rotation);
      head.localToWorld(center.copy(neutral.position));
      fit = measureStudioVrmTempleContact(scene, center, basis, scale, petals);
    }
    socket.addScaledVector(normal.set(0, 0, 1).applyQuaternion(basis), fit.distance);
    rotation.premultiply(correction.copy(basis).multiply(fit.tilt).multiply(basis.invert()));
    if (neutral.ornamentTurn) rotation.multiply(neutral.ornamentTurn);
  };
}
