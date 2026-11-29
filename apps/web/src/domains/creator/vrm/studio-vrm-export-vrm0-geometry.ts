/**
 * VRM 1.0 → 0.0 변환의 기하 부분. 순수 함수이며 glTF JSON 과 BIN 바이트만 다룬다.
 *
 * VRM 0.0 은 UniVRM 관례대로 모델이 glTF 의 −Z 를 바라본다(VRM 1.0 은 +Z). 두 좌표계는 Y 축 180° 회전
 * R = diag(−1, 1, −1) 관계라, 정점·법선·모프 델타는 R·v, 노드 로컬 변환은 R·M·R, 역바인드 행렬도
 * R·IBM·R 로 바꾸면 스킨 결과가 R·(원래 결과) 가 된다. three-vrm 은 VRM 0.0 을 돌려 놓지 않으므로
 * 앱이 `VRMUtils.rotateVRM0` 으로 다시 R 을 곱하면 VRM 1.0 과 같은 자리로 돌아온다.
 *
 * Unity 좌표(VRM 0.0 의 콜라이더 오프셋·1인칭 오프셋·중력 방향)는 VRM 1.0 glTF 의 x 만 뒤집은 값이다.
 */

import { studioVrmExportError } from "./studio-vrm-export-error";

type Json = Record<string, unknown>;
export type StudioVrm0Vec3 = readonly [number, number, number];

const FLOAT = 5126;
const UNSIGNED_BYTE = 5121;
const UNSIGNED_SHORT = 5123;
const COMPONENTS: Readonly<Record<string, number>> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const COMPONENT_BYTES: Readonly<Record<number, number>> = { [UNSIGNED_BYTE]: 1, [UNSIGNED_SHORT]: 2, [FLOAT]: 4 };
/** R = diag(−1, 1, −1, 1). R·M·R 는 성분 (행 i, 열 j) 에 SIGN[i]·SIGN[j] 를 곱한다. */
const SIGN = [-1, 1, -1, 1] as const;

function asArray(value: unknown): Json[] {
  return Array.isArray(value) ? (value as Json[]) : [];
}

function asNumbers(value: unknown): number[] | null {
  return Array.isArray(value) && value.every((entry) => typeof entry === "number") ? (value as number[]) : null;
}

/** VRM 1.0 glTF 벡터 → VRM 0.0 이 저장하는 Unity 벡터. */
export function studioVrm0UnityVector(vector: readonly number[] | undefined, fallback: StudioVrm0Vec3): {
  x: number;
  y: number;
  z: number;
} {
  const [x, y, z] = vector && vector.length >= 3 ? vector : fallback;
  return { x: -(x ?? 0) || 0, y: y ?? 0, z: z ?? 0 };
}

type AccessorView = {
  readonly view: DataView;
  readonly count: number;
  readonly components: number;
  readonly componentType: number;
  readonly stride: number;
  readonly offset: number;
};

function accessorView(json: Json, binary: Uint8Array, index: number): AccessorView {
  const accessor = asArray(json.accessors)[index];
  if (!accessor || accessor.sparse !== undefined) throw studioVrmExportError("mesh-invalid", { accessor: index });
  const components = COMPONENTS[String(accessor.type)];
  const componentType = Number(accessor.componentType);
  const componentBytes = COMPONENT_BYTES[componentType];
  const viewIndex = accessor.bufferView;
  if (!components || !componentBytes || typeof viewIndex !== "number") {
    throw studioVrmExportError("mesh-invalid", { accessor: index });
  }
  const bufferView = asArray(json.bufferViews)[viewIndex];
  if (!bufferView || (bufferView.buffer ?? 0) !== 0) throw studioVrmExportError("mesh-invalid", { accessor: index });
  const count = Number(accessor.count);
  const stride = typeof bufferView.byteStride === "number" ? bufferView.byteStride : components * componentBytes;
  const offset = Number(bufferView.byteOffset ?? 0) + Number(accessor.byteOffset ?? 0);
  if (!Number.isInteger(count) || count < 0 || offset + stride * Math.max(0, count - 1) + components * componentBytes > binary.byteLength) {
    throw studioVrmExportError("accessor-length-mismatch", { accessor: index });
  }
  return {
    view: new DataView(binary.buffer, binary.byteOffset, binary.byteLength),
    count,
    components,
    componentType,
    stride,
    offset,
  };
}

function readComponent(target: AccessorView, element: number, component: number): number {
  const at = target.offset + element * target.stride + component * COMPONENT_BYTES[target.componentType]!;
  if (target.componentType === FLOAT) return target.view.getFloat32(at, true);
  if (target.componentType === UNSIGNED_SHORT) return target.view.getUint16(at, true);
  return target.view.getUint8(at);
}

function writeComponent(target: AccessorView, element: number, component: number, value: number): void {
  const at = target.offset + element * target.stride + component * COMPONENT_BYTES[target.componentType]!;
  if (target.componentType === FLOAT) target.view.setFloat32(at, value, true);
  else if (target.componentType === UNSIGNED_SHORT) target.view.setUint16(at, value, true);
  else target.view.setUint8(at, value);
}

/** x·z 성분을 뒤집는다(VEC3·VEC4 float). min·max 도 같이 뒤집어 맞춘다. */
function flipVectorAccessor(json: Json, binary: Uint8Array, index: number): void {
  const target = accessorView(json, binary, index);
  if (target.componentType !== FLOAT || target.components < 3) throw studioVrmExportError("mesh-invalid", { accessor: index });
  for (let element = 0; element < target.count; element += 1) {
    for (const component of [0, 2]) writeComponent(target, element, component, -readComponent(target, element, component));
  }
  const accessor = asArray(json.accessors)[index]!;
  const min = asNumbers(accessor.min);
  const max = asNumbers(accessor.max);
  if (min && max) {
    for (const component of [0, 2]) {
      const low = min[component]!;
      min[component] = -max[component]!;
      max[component] = -low;
    }
  }
}

/** 열 우선 4×4 행렬 accessor(MAT4 float) 를 R·M·R 로 바꾼다. */
function conjugateMatrixAccessor(json: Json, binary: Uint8Array, index: number): void {
  const target = accessorView(json, binary, index);
  if (target.componentType !== FLOAT || target.components !== 16) throw studioVrmExportError("skin-invalid", { accessor: index });
  for (let element = 0; element < target.count; element += 1) {
    for (let k = 0; k < 16; k += 1) {
      const sign = SIGN[k % 4]! * SIGN[Math.floor(k / 4)]!;
      if (sign < 0) writeComponent(target, element, k, -readComponent(target, element, k));
    }
  }
}

function conjugateNode(node: Json): void {
  const translation = asNumbers(node.translation);
  if (translation && translation.length === 3) node.translation = [-translation[0]! || 0, translation[1]!, -translation[2]! || 0];
  const rotation = asNumbers(node.rotation);
  if (rotation && rotation.length === 4) node.rotation = [-rotation[0]! || 0, rotation[1]!, -rotation[2]! || 0, rotation[3]!];
  const matrix = asNumbers(node.matrix);
  if (matrix && matrix.length === 16) {
    node.matrix = matrix.map((value, k) => (SIGN[k % 4]! * SIGN[Math.floor(k / 4)]! < 0 ? -value || 0 : value));
  }
}

/**
 * 모든 기하를 Y 축 180° 돌린다. 같은 accessor 를 여러 곳이 써도 한 번만 바꾼다.
 * 정점 속성(POSITION·NORMAL·TANGENT)과 모프 델타, 노드 로컬 변환, 스킨 역바인드 행렬이 대상이다.
 */
export function rotateStudioVrmGlbToVrm0Space(json: Json, binary: Uint8Array): void {
  const vectors = new Set<number>();
  for (const mesh of asArray(json.meshes)) {
    for (const primitive of asArray(mesh.primitives)) {
      const attributes = (primitive.attributes ?? {}) as Json;
      for (const key of ["POSITION", "NORMAL", "TANGENT"]) {
        if (typeof attributes[key] === "number") vectors.add(attributes[key] as number);
      }
      for (const target of asArray(primitive.targets)) {
        for (const key of ["POSITION", "NORMAL", "TANGENT"]) {
          if (typeof target[key] === "number") vectors.add(target[key] as number);
        }
      }
    }
  }
  for (const index of vectors) flipVectorAccessor(json, binary, index);
  const matrices = new Set<number>();
  for (const skin of asArray(json.skins)) {
    if (typeof skin.inverseBindMatrices === "number") matrices.add(skin.inverseBindMatrices);
  }
  for (const index of matrices) conjugateMatrixAccessor(json, binary, index);
  for (const node of asArray(json.nodes)) conjugateNode(node);
}

/**
 * 스프링 체인 끝 노드에 실린 스킨 가중치를 그 부모 마디로 옮긴다.
 *
 * VRM 1.0 의 스프링은 (마디, 다음 마디) 짝마다 조인트를 만들어 끝 노드 자체는 돌리지 않는다. 그래서 끝
 * 노드의 스킨 행렬은 부모 마디의 것과 같다(W_끝·IBM_끝 = W_부모·L·L⁻¹·IBM_부모). VRM 0.0 은 루트 아래
 * **모든** 노드를 조인트로 만들고, 자식이 없는 끝 노드에는 7cm 가상 꼬리를 달아 돌린다. 가중치를 부모로
 * 옮기면 VRM 1.0 에서는 같은 결과이고, VRM 0.0 에서는 가중치 없는 끝 노드만 돌아 화면이 바뀌지 않는다.
 *
 * @param tipToParent 끝 노드 인덱스 → 부모 마디 노드 인덱스
 */
export function moveStudioVrmSpringTipWeights(
  json: Json,
  binary: Uint8Array,
  tipToParent: ReadonlyMap<number, number>,
): void {
  if (tipToParent.size === 0) return;
  const nodes = asArray(json.nodes);
  const skins = asArray(json.skins);
  const remapBySkin = skins.map((skin) => {
    const joints = asNumbers(skin.joints) ?? [];
    const remap = new Map<number, number>();
    for (const [tip, parent] of tipToParent) {
      const from = joints.indexOf(tip);
      const to = joints.indexOf(parent);
      if (from >= 0 && to >= 0) remap.set(from, to);
    }
    return remap;
  });
  const done = new Set<string>();
  nodes.forEach((node) => {
    if (typeof node.mesh !== "number" || typeof node.skin !== "number") return;
    const remap = remapBySkin[node.skin];
    if (!remap || remap.size === 0) return;
    const mesh = asArray(json.meshes)[node.mesh];
    for (const primitive of asArray(mesh?.primitives)) {
      const attributes = (primitive.attributes ?? {}) as Json;
      for (let set = 0; typeof attributes[`JOINTS_${set}`] === "number"; set += 1) {
        const jointsIndex = attributes[`JOINTS_${set}`] as number;
        const weightsIndex = attributes[`WEIGHTS_${set}`];
        const key = `${node.skin}:${jointsIndex}:${String(weightsIndex)}`;
        if (typeof weightsIndex !== "number" || done.has(key)) continue;
        done.add(key);
        remapVertexJoints(json, binary, jointsIndex, weightsIndex, remap);
      }
    }
  });
}

function remapVertexJoints(
  json: Json,
  binary: Uint8Array,
  jointsIndex: number,
  weightsIndex: number,
  remap: ReadonlyMap<number, number>,
): void {
  const joints = accessorView(json, binary, jointsIndex);
  const weights = accessorView(json, binary, weightsIndex);
  if (weights.componentType !== FLOAT || joints.count !== weights.count || joints.components !== 4 || weights.components !== 4) {
    throw studioVrmExportError("skin-invalid", { accessor: jointsIndex });
  }
  for (let vertex = 0; vertex < joints.count; vertex += 1) {
    for (let slot = 0; slot < 4; slot += 1) {
      const to = remap.get(readComponent(joints, vertex, slot));
      if (to === undefined) continue;
      const weight = readComponent(weights, vertex, slot);
      // 같은 정점이 이미 부모 마디를 쓰고 있으면 그 칸에 합치고 이 칸은 비운다.
      let merged = false;
      for (let other = 0; other < 4; other += 1) {
        if (other === slot || readComponent(joints, vertex, other) !== to) continue;
        writeComponent(weights, vertex, other, readComponent(weights, vertex, other) + weight);
        writeComponent(weights, vertex, slot, 0);
        merged = true;
        break;
      }
      if (!merged) writeComponent(joints, vertex, slot, to);
    }
  }
}

function nodeTranslation(node: Json | undefined): [number, number, number] {
  const matrix = asNumbers(node?.matrix);
  if (matrix && matrix.length === 16) return [matrix[12]!, matrix[13]!, matrix[14]!];
  const [x = 0, y = 0, z = 0] = asNumbers(node?.translation) ?? [];
  return [x, y, z];
}

function shiftNode(node: Json, by: StudioVrm0Vec3): void {
  const matrix = asNumbers(node.matrix);
  if (matrix && matrix.length === 16) {
    node.matrix = matrix.map((value, k) => (k >= 12 && k <= 14 ? value - by[k - 12]! : value));
    return;
  }
  const [x, y, z] = nodeTranslation(node);
  node.translation = [x - by[0], y - by[1], z - by[2]];
}

/**
 * VRM 0.x 는 chest·neck 을 필수 휴머노이드 본으로 둔다(1.0 은 선택이다). 생성 리그처럼 척추에서 위팔·머리로 바로
 * 이어지면, 척추와 어깨선 사이 가운데에 chest, 어깨선 높이에 neck 노드를 끼운다. 새 노드는 회전·크기가 없어서 옮긴
 * 자식의 이동량에서 그만큼 빼면 월드 자세와 스킨 결과가 그대로다. 새 노드에는 스킨 가중치를 싣지 않는다.
 *
 * @param bones 1.0 휴머노이드 본 이름 → 노드 인덱스
 * @returns 더한 휴머노이드 본 이름 → 새 노드 인덱스. 끼울 수 없는 구조면 비어 있다.
 */
export function insertStudioVrm0ChestAndNeck(json: Json, bones: Readonly<Record<string, number>>): Record<string, number> {
  const added: Record<string, number> = {};
  const { spine, head } = bones;
  if (spine === undefined || head === undefined) return added;
  if (bones.chest !== undefined || bones.upperChest !== undefined || bones.neck !== undefined) return added;
  const nodes = asArray(json.nodes);
  const spineNode = nodes[spine];
  const children = asNumbers(spineNode?.children) ?? [];
  if (!spineNode || !children.includes(head)) return added;
  const armRoots = ["leftShoulder", "rightShoulder", "leftUpperArm", "rightUpperArm"]
    .map((name) => bones[name])
    .filter((index): index is number => index !== undefined && children.includes(index));
  const headY = nodeTranslation(nodes[head])[1];
  const shoulderY = armRoots.length > 0
    ? armRoots.reduce((sum, index) => sum + nodeTranslation(nodes[index])[1], 0) / armRoots.length
    : 0.6 * headY;
  if (!(shoulderY > 0) || !(headY > shoulderY)) return added;
  const names = new Set(nodes.map((node) => node.name));
  const fresh = (name: string) => (names.has(name) ? `${name}_vrm0` : name);
  const chest: StudioVrm0Vec3 = [0, shoulderY / 2, 0];
  const neck: StudioVrm0Vec3 = [0, shoulderY / 2, 0];
  for (const index of armRoots) shiftNode(nodes[index]!, chest);
  shiftNode(nodes[head]!, [0, shoulderY, 0]);
  added.chest = nodes.length;
  added.neck = nodes.length + 1;
  spineNode.children = [...children.filter((index) => index !== head && !armRoots.includes(index)), added.chest];
  nodes.push({ name: fresh("chest"), translation: [...chest], children: [...armRoots, added.neck] });
  nodes.push({ name: fresh("neck"), translation: [...neck], children: [head] });
  return added;
}

type Mat4 = number[];

function composeTrs(node: Json): Mat4 {
  const matrix = asNumbers(node.matrix);
  if (matrix && matrix.length === 16) return [...matrix];
  const [tx, ty, tz] = asNumbers(node.translation) ?? [0, 0, 0];
  const [x, y, z, w] = asNumbers(node.rotation) ?? [0, 0, 0, 1];
  const [sx, sy, sz] = asNumbers(node.scale) ?? [1, 1, 1];
  const qx = x!, qy = y!, qz = z!, qw = w!;
  return [
    (1 - 2 * (qy * qy + qz * qz)) * sx!, 2 * (qx * qy + qz * qw) * sx!, 2 * (qx * qz - qy * qw) * sx!, 0,
    2 * (qx * qy - qz * qw) * sy!, (1 - 2 * (qx * qx + qz * qz)) * sy!, 2 * (qy * qz + qx * qw) * sy!, 0,
    2 * (qx * qz + qy * qw) * sz!, 2 * (qy * qz - qx * qw) * sz!, (1 - 2 * (qx * qx + qy * qy)) * sz!, 0,
    tx!, ty!, tz!, 1,
  ];
}

function multiply(a: Mat4, b: Mat4): Mat4 {
  const out = new Array<number>(16).fill(0);
  for (let col = 0; col < 4; col += 1) {
    for (let row = 0; row < 4; row += 1) {
      let sum = 0;
      for (let k = 0; k < 4; k += 1) sum += a[k * 4 + row]! * b[col * 4 + k]!;
      out[col * 4 + row] = sum;
    }
  }
  return out;
}

/** 정지 자세의 노드 월드 행렬(열 우선). 장면 루트부터 내려가며 곱한다. */
export function studioVrm0RestWorldMatrices(json: Json): readonly (Mat4 | undefined)[] {
  const nodes = asArray(json.nodes);
  const world: (Mat4 | undefined)[] = new Array(nodes.length);
  const visit = (index: number, parent: Mat4 | null, depth: number) => {
    const node = nodes[index];
    if (!node || world[index] || depth > nodes.length) return;
    const local = composeTrs(node);
    world[index] = parent ? multiply(parent, local) : local;
    for (const child of asNumbers(node.children) ?? []) visit(child, world[index]!, depth + 1);
  };
  const scene = asArray(json.scenes)[typeof json.scene === "number" ? json.scene : 0];
  for (const root of asNumbers(scene?.nodes) ?? []) visit(root, null, 0);
  return world;
}

export function studioVrm0TransformPoint(matrix: Mat4, point: StudioVrm0Vec3): StudioVrm0Vec3 {
  const [x, y, z] = point;
  return [
    matrix[0]! * x + matrix[4]! * y + matrix[8]! * z + matrix[12]!,
    matrix[1]! * x + matrix[5]! * y + matrix[9]! * z + matrix[13]!,
    matrix[2]! * x + matrix[6]! * y + matrix[10]! * z + matrix[14]!,
  ];
}
