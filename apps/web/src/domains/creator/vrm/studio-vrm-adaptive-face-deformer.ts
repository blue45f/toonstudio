import * as THREE from "three";

import {
  measureStudioVrmAdaptiveFaceLandmarks,
  type StudioVrmAdaptiveFaceLandmarks,
  type StudioVrmAdaptiveFaceLandmarkSource,
  type StudioVrmAdaptiveFaceMeshRole,
} from "./studio-vrm-adaptive-face-landmarks";
import { isStudioAuthoredAttachment, STUDIO_VRM_CUSTOM_PART_OUTLINE_KEY } from "./studio-vrm-authored-attachment";

import type {
  AvatarForgeSemanticFaceMorphId,
  AvatarForgeSemanticFaceMorphState,
} from "./studio-vrm-avatar-forge";
import type { StudioVrmFacePreviewAcquire } from "./studio-vrm-face-preview";
import type { StudioVrmHeadMeasureTarget } from "./studio-vrm-head-measure";
import type { VRMHumanBoneName } from "@pixiv/three-vrm";

/**
 * 얼굴 조형 런타임이 읽는 VRM 의 일부(장면 그래프와 사람형 본 조회). 라이브 VRM 과 셰이퍼 얼굴 카드
 * 썸네일의 격리된 머리 복제본(G11)이 같은 함수를 쓰도록 구조 타입으로 받는다.
 */
export type StudioVrmFaceRuntimeTarget = Readonly<{
  scene: THREE.Object3D;
  humanoid?: Readonly<{
    getNormalizedBoneNode(name: VRMHumanBoneName): THREE.Object3D | null;
    getRawBoneNode(name: VRMHumanBoneName): THREE.Object3D | null;
  }> | null;
}>;

export type { StudioVrmAdaptiveFaceMeshRole } from "./studio-vrm-adaptive-face-landmarks";

export type StudioVrmAdaptiveFaceCapability = Readonly<{
  id: AvatarForgeSemanticFaceMorphId;
  meshCount: number;
  roles: readonly StudioVrmAdaptiveFaceMeshRole[];
}>;

export type StudioVrmAdaptiveFaceProfile = Readonly<{
  status: "ready" | "unavailable";
  capabilities: readonly StudioVrmAdaptiveFaceCapability[];
  meshCount: number;
  message: string;
}>;

type FaceMesh = THREE.Mesh<THREE.BufferGeometry, THREE.Material | THREE.Material[]>;

type MeshBinding = StudioVrmAdaptiveFaceLandmarkSource & Readonly<{
  mesh: FaceMesh;
  /** 모델 좌표의 이동량을 메시 로컬로 되돌리는 선형 변환. */
  toLocal: THREE.Matrix3;
}>;

/** 역할 메시 정점과 같은 자리를 공유하는(용접된) 다른 메시. 이음매가 벌어지지 않게 같은 장을 따른다. */
type FollowerBinding = Readonly<{
  mesh: FaceMesh;
  toModel: THREE.Matrix4;
  toLocal: THREE.Matrix3;
}>;

type Discovery = Readonly<{
  bindings: readonly MeshBinding[];
  followers: readonly FollowerBinding[];
  landmarks: StudioVrmAdaptiveFaceLandmarks | null;
}>;

const FACE_CONTROL_IDS: readonly AvatarForgeSemanticFaceMorphId[] = Object.freeze([
  "eyeSize",
  "eyeSpacing",
  "eyeTilt",
  "irisSize",
  "noseHeight",
  "noseWidth",
  "mouthWidth",
  "lipFullness",
  "earSize",
]);

const SKIN_CONTROLS = new Set<AvatarForgeSemanticFaceMorphId>([
  "eyeSize",
  "eyeSpacing",
  "eyeTilt",
  "noseHeight",
  "noseWidth",
  "mouthWidth",
  "lipFullness",
  "earSize",
]);

/** 조형이 바꿔 끼운 지오메트리 → 조형 전 원본. 머리 복제본이 라이브 조형이 걸린 순간에도 원본에서 시작하게 한다. */
const adaptiveSourceGeometries = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();

/** 적응형 조형이 지금 끼워 둔 지오메트리면 조형 전 원본을, 아니면 그대로 돌려준다(읽기 전용). */
export function resolveStudioVrmAdaptiveFaceSourceGeometry(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  let current = geometry;
  let source = adaptiveSourceGeometries.get(current);
  while (source) {
    current = source;
    source = adaptiveSourceGeometries.get(current);
  }
  return current;
}

function normalizeName(value: string): string {
  return value
    .normalize("NFKC")
    .replace(/([a-z0-9])([A-Z])/gu, "$1 $2")
    .toLocaleLowerCase("en-US")
    .replace(/[^a-z0-9]+/gu, " ")
    .trim();
}

function materialNames(mesh: FaceMesh): string[] {
  const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  return materials
    .map((material) => material?.name ?? "")
    .filter(Boolean);
}

/**
 * 메시 역할. 속눈썹·아이라인은 눈과 함께 움직여야 해서(눈만 커지고 속눈썹이 남으면 어긋난다)
 * 눈 역할로, 하이라이트·눈 장식은 홍채와 같이 커지도록 홍채 역할로 둔다. 눈썹은 조형하지 않는다.
 */
function meshRole(names: string): StudioVrmAdaptiveFaceMeshRole | null {
  if (/(hair|bang|fringe|brow|cloth|dress|shirt|jacket|accessory|weapon)/u.test(names)) {
    return null;
  }
  if (/(iris|pupil|hitomi|doukou|highlight|eye extra)/u.test(names)) return "iris";
  if (/(eye|eyeball|whiteeye|sclera|lash|mastuge|matsuge)/u.test(names)) return "eye";
  if (/(ear|ears|mimi)/u.test(names)) return "ear";
  if (/(face|head|skin|body|avatar|base)/u.test(names)) return "skin";
  return null;
}

function isFaceMesh(object: THREE.Object3D): object is FaceMesh {
  const mesh = object as FaceMesh;
  const position = mesh.geometry?.getAttribute?.("position");
  return Boolean(mesh.isMesh && position && position.itemSize >= 3 && position.count >= 12);
}

/**
 * 메시 로컬 → 모델 좌표. 스킨 메시는 바인드 행렬(포즈·시선과 무관한 바인드 공간)을, 일반 메시는
 * 장면 기준 월드 행렬을 쓴다. VRM0 회전(`rotateVRM0`)이 장면에 걸려 있어도 결과는 파일 좌표다.
 */
function modelMatrix(vrm: StudioVrmHeadMeasureTarget, mesh: FaceMesh): THREE.Matrix4 {
  if (mesh instanceof THREE.SkinnedMesh) return mesh.bindMatrix.clone();
  mesh.updateWorldMatrix(true, false);
  return new THREE.Matrix4().copy(vrm.scene.matrixWorld).invert().multiply(mesh.matrixWorld);
}

function usedVertices(geometry: THREE.BufferGeometry, visit: (vertex: number) => boolean): boolean {
  const index = geometry.index;
  const count = geometry.getAttribute("position")?.count ?? 0;
  if (index) {
    // 인접 삼각형이 공유하는 정점은 이음매 해시와 적용 증거를 한 번만 계산한다.
    const seen = index.count > count ? new Uint8Array(count) : null;
    for (let item = 0; item < index.count; item += 1) {
      const vertex = index.getX(item);
      if (seen) {
        if (seen[vertex]) continue;
        seen[vertex] = 1;
      }
      if (visit(vertex)) return true;
    }
    return false;
  }
  for (let vertex = 0; vertex < count; vertex += 1) if (visit(vertex)) return true;
  return false;
}

/**
 * 위치 해시(1µm 격자). 같은 자리의 분할 정점은 메시가 달라도 같은 값이 된다. 충돌하면 따라 움직일
 * 메시가 하나 늘 뿐(같은 장을 따르므로 모양은 그대로)이라 문자열 키 대신 빠른 정수 해시를 쓴다.
 */
function positionKey(point: THREE.Vector3): number {
  const x = Math.round(point.x * 1e6);
  const y = Math.round(point.y * 1e6);
  const z = Math.round(point.z * 1e6);
  return (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) >>> 0;
}

/** 얼굴 장(field)이 닿을 수 있는 범위(눈 사이 중점 기준 구)와 메시 상자가 겹치는지. */
function nearFace(
  mesh: FaceMesh,
  toModel: THREE.Matrix4,
  landmarks: StudioVrmAdaptiveFaceLandmarks,
): boolean {
  if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
  const box = mesh.geometry.boundingBox;
  if (!box) return false;
  const center = landmarks.eyes[0].center.clone().add(landmarks.eyes[1].center).multiplyScalar(0.5);
  return box.clone().applyMatrix4(toModel).intersectsSphere(new THREE.Sphere(center, landmarks.unit * 2.5));
}

function findFollowers(
  bindings: readonly MeshBinding[],
  allCandidates: readonly FollowerBinding[],
  landmarks: StudioVrmAdaptiveFaceLandmarks,
): FollowerBinding[] {
  const candidates = allCandidates.filter((candidate) => nearFace(candidate.mesh, candidate.toModel, landmarks));
  if (candidates.length === 0) return [];
  const keys = new Set<number>();
  const point = new THREE.Vector3();
  for (const binding of bindings) {
    if (!nearFace(binding.mesh, binding.toModel, landmarks)) continue;
    const position = binding.mesh.geometry.getAttribute("position");
    usedVertices(binding.mesh.geometry, (vertex) => {
      keys.add(positionKey(point.fromBufferAttribute(position, vertex).applyMatrix4(binding.toModel)));
      return false;
    });
  }
  return candidates.filter((candidate) => {
    const position = candidate.mesh.geometry.getAttribute("position");
    return usedVertices(candidate.mesh.geometry, (vertex) =>
      keys.has(positionKey(point.fromBufferAttribute(position, vertex).applyMatrix4(candidate.toModel))));
  });
}

type SampleBuffer = Uint32Array | Uint8Array;

export function faceBufferWords(array: THREE.TypedArray): SampleBuffer {
  return array.byteOffset % 4 === 0 && array.byteLength % 4 === 0
    ? new Uint32Array(array.buffer, array.byteOffset, array.byteLength / 4)
    : new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
}

type FaceMeasurements = Readonly<{
  key: readonly unknown[];
  buffers: readonly (readonly [SampleBuffer, SampleBuffer])[];
  landmarks: StudioVrmAdaptiveFaceLandmarks;
  followers: ReadonlySet<number>;
}>;

// 한 장면의 마지막 실측만 기억한다. 시선·머리 본이나 장면 전체 상자에 의존하는 추정값은 재사용하지 않는다.
const measurements = new WeakMap<THREE.Object3D, FaceMeasurements>();

function measurementInputs(
  vrm: StudioVrmHeadMeasureTarget, bindings: readonly MeshBinding[], candidates: readonly FollowerBinding[],
) {
  const front = vrm.lookAt?.faceFront?.z, version = vrm.meta?.metaVersion;
  if (version !== "0" && version !== "1" && !(typeof front === "number" && Math.abs(front) > 0.5)) return null;
  const key: unknown[] = [front, version, bindings.length];
  const arrays = new Set<THREE.TypedArray>();
  for (const binding of [...bindings, ...candidates]) {
    const { mesh, toModel } = binding;
    const geometry = mesh.geometry;
    if (adaptiveSourceGeometries.has(geometry)) return null;
    key.push(mesh.id, geometry.id, ...toModel.elements);
    if ("role" in binding && "names" in binding) key.push(binding.role, binding.names);
    for (const attribute of [geometry.getAttribute("position"), geometry.index]) {
      if (!attribute) continue;
      key.push(attribute, attribute.array, attribute.itemSize, attribute.count, attribute.normalized);
      if ("data" in attribute) key.push(attribute.data.version, attribute.data.stride, attribute.offset);
      else key.push(attribute.version);
      arrays.add(attribute.array);
    }
    const box = geometry.boundingBox;
    if (box) key.push(box.min.x, box.min.y, box.min.z, box.max.x, box.max.y, box.max.z);
  }
  let bytes = 0;
  for (const data of arrays) bytes += data.byteLength;
  return bytes <= 4 * 1024 * 1024 ? { key, arrays } : null;
}

function matchesMeasurements(cached: FaceMeasurements, key: readonly unknown[]): boolean {
  if (cached.key.length !== key.length || !key.every((value, index) => value === cached.key[index])) return false;
  // setXYZ 등으로 직접 쓴 직후에는 needsUpdate 전이라도 재측정한다.
  for (const [array, copy] of cached.buffers) {
    if (array.length !== copy.length) return false;
    for (let i = 0; i < array.length; i++) if (array[i] !== copy[i]) return false;
  }
  return true;
}

function discover(vrm: StudioVrmHeadMeasureTarget | null | undefined, withFollowers = false): Discovery {
  if (!vrm) return { bindings: [], followers: [], landmarks: null };
  vrm.scene.updateMatrixWorld(true);
  const bindings: MeshBinding[] = [];
  const candidates: FollowerBinding[] = [];
  vrm.scene.traverse((object) => {
    // 본에 붙인 소품·의상(`prop:`·`wardrobe:` 아래)은 아바타 얼굴이 아니다. 곰 인형 외곽선
    // (`teddyBear:outline`)처럼 이름이 귀·머리 패턴에 걸려도 기준점·조형·추종 어디에도 넣지 않는다.
    if (!isFaceMesh(object) || isStudioAuthoredAttachment(object)) return;
    const toModel = modelMatrix(vrm, object);
    if (Math.abs(toModel.determinant()) < 1e-12) return;
    const toLocal = new THREE.Matrix3().setFromMatrix4(toModel.clone().invert());
    const names = normalizeName([object.name, ...materialNames(object)].join(" "));
    // 외곽선 셸은 원본 메시를 부풀린 복제라 스스로 역할을 갖지 않는다. 이름 앞의 원본 ID
    // (`bear:outline`)가 귀 패턴에 걸려도 기준점을 만들지 않고, 원본과 정점을 공유할 때만 추종 메시로 함께 움직인다.
    const role = object.userData[STUDIO_VRM_CUSTOM_PART_OUTLINE_KEY] === true ? null : meshRole(names);
    if (role) bindings.push(Object.freeze({ mesh: object, role, toModel, toLocal, names }));
    else if (withFollowers) candidates.push(Object.freeze({ mesh: object, toModel, toLocal }));
  });
  if (bindings.length === 0) {
    if (withFollowers) measurements.delete(vrm.scene);
    return { bindings, followers: [], landmarks: null };
  }
  const previous = withFollowers ? measurements.get(vrm.scene) : null;
  if (previous) {
    const inputs = measurementInputs(vrm, bindings, candidates);
    if (inputs && matchesMeasurements(previous, inputs.key)) {
      return { bindings, followers: candidates.filter(item => previous.followers.has(item.mesh.id)), landmarks: previous.landmarks };
    }
    measurements.delete(vrm.scene);
  }
  const landmarks = measureStudioVrmAdaptiveFaceLandmarks(vrm, bindings);
  const followers = landmarks ? findFollowers(bindings, candidates, landmarks) : [];
  if (withFollowers && landmarks?.source === "mesh") {
    const inputs = measurementInputs(vrm, bindings, candidates);
    if (inputs) {
      const buffers = Array.from(inputs.arrays, array => {
        const bytes = faceBufferWords(array);
        return [bytes, bytes.slice()] as const;
      });
      measurements.set(vrm.scene, { key: inputs.key, buffers, followers: new Set(followers.map(item => item.mesh.id)), landmarks });
    }
  }
  return { bindings, followers, landmarks };
}

/** 조형 기준점(모델 좌표). 진단·테스트용이며 기준점을 못 잡으면 null. */
export function inspectStudioVrmAdaptiveFaceLandmarks(
  vrm: StudioVrmHeadMeasureTarget | null | undefined,
): StudioVrmAdaptiveFaceLandmarks | null {
  return discover(vrm).landmarks;
}

function supports(binding: Pick<MeshBinding, "role">, id: AvatarForgeSemanticFaceMorphId): boolean {
  if (binding.role === "skin") return SKIN_CONTROLS.has(id);
  if (binding.role === "eye") return id === "eyeSize" || id === "eyeSpacing" || id === "eyeTilt";
  if (binding.role === "iris") {
    return id === "irisSize" || id === "eyeSize" || id === "eyeSpacing" || id === "eyeTilt";
  }
  return id === "earSize";
}

export function inspectStudioVrmAdaptiveFaceProfile(
  vrm: StudioVrmFaceRuntimeTarget | null | undefined,
): StudioVrmAdaptiveFaceProfile {
  const { bindings: discovered, landmarks } = discover(vrm);
  const bindings = landmarks ? discovered : [];
  const capabilities = FACE_CONTROL_IDS.flatMap((id) => {
    const matching = bindings.filter((binding) => supports(binding, id));
    if (matching.length === 0) return [];
    return [Object.freeze({
      id,
      meshCount: matching.length,
      roles: Object.freeze([...new Set(matching.map((binding) => binding.role))]),
    })];
  });
  return Object.freeze({
    status: capabilities.length > 0 ? "ready" : "unavailable",
    capabilities: Object.freeze(capabilities),
    meshCount: bindings.length,
    message: capabilities.length > 0
      ? `머리 랜드마크와 얼굴 메시를 기준으로 적응형 조형 ${capabilities.length}종을 준비했어요.`
      : "조형 가능한 얼굴 메시나 머리 랜드마크를 찾지 못했어요.",
  });
}

function clampSemanticValue(value: unknown): number {
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numeric)) return 0;
  return Math.min(1, Math.max(-1, numeric));
}

/**
 * 타원체 마스크 가중치. 정규화 거리 `plateau` 안은 1(그 안은 강체처럼 같이 움직인다), 1 밖은 0,
 * 사이는 smoothstep 이라 위치·기울기가 모두 이어진다.
 */
function ellipsoidWeight(
  relative: THREE.Vector3,
  depth: number,
  radiusX: number,
  radiusY: number,
  radiusDepth: number,
  plateau: number,
): number {
  const x = relative.x / Math.max(1e-6, radiusX);
  const y = relative.y / Math.max(1e-6, radiusY);
  const z = depth / Math.max(1e-6, radiusDepth);
  const distance = Math.sqrt(x * x + y * y + z * z);
  if (distance >= 1) return 0;
  if (distance <= plateau) return 1;
  const t = (1 - distance) / (1 - plateau);
  return t * t * (3 - 2 * t);
}

/** 정점마다 새 벡터를 만들지 않도록 쓰는 작업용 벡터(장 계산은 동기·단일 스레드다). */
const SCRATCH_RELATIVE = new THREE.Vector3();

type FieldInput = Readonly<{
  landmarks: StudioVrmAdaptiveFaceLandmarks;
  state: AvatarForgeSemanticFaceMorphState;
  /** 홍채 크기는 홍채 메시에만 건다. 나머지 항은 역할과 무관한 같은 위치 함수다. */
  iris: boolean;
}>;

// 한 번의 조형에서 모든 정점에 적용할 강도는 같다. 정점마다 집합 조회와 범위 제한을 반복하지 않는다.
function fieldValues(state: AvatarForgeSemanticFaceMorphState, excluded?: ReadonlySet<AvatarForgeSemanticFaceMorphId>) {
  const values: AvatarForgeSemanticFaceMorphState = {};
  for (const id of FACE_CONTROL_IDS) values[id] = excluded?.has(id) ? 0 : clampSemanticValue(state[id]);
  return values;
}

function addEyeField(point: THREE.Vector3, input: FieldInput, delta: THREE.Vector3): void {
  const { landmarks } = input;
  const unit = landmarks.unit;
  const { eyeSize: size = 0, eyeSpacing: spacing = 0, eyeTilt: tilt = 0 } = input.state;
  if (size === 0 && spacing === 0 && tilt === 0) return;
  const relative = SCRATCH_RELATIVE;
  for (const eye of landmarks.eyes) {
    relative.subVectors(point, eye.center);
    const depth = relative.z * landmarks.frontSign;
    const radiusX = Math.max(eye.halfWidth * 1.3, unit * 0.3);
    const weight = ellipsoidWeight(
      relative,
      depth,
      radiusX,
      Math.max(eye.halfHeight * 1.5, unit * 0.22),
      unit * 0.38,
      0.35,
    );
    if (weight <= 0) continue;
    // 눈 크기: 눈 중심 기준 확대 + 살짝 앞으로. 간격: 바깥(+side)으로 평행 이동. 꼬리: 바깥쪽만 위로.
    delta.x += relative.x * 0.22 * size * weight + eye.side * unit * 0.08 * spacing * weight;
    delta.y += relative.y * 0.22 * size * weight;
    delta.z += landmarks.frontSign * unit * 0.02 * size * weight;
    const outer = Math.max(-1, Math.min(1, (relative.x * eye.side) / radiusX));
    delta.y += unit * 0.06 * outer * tilt * weight;
  }
}

function addIrisField(point: THREE.Vector3, input: FieldInput, delta: THREE.Vector3): void {
  const { landmarks } = input;
  const size = input.iris ? input.state.irisSize ?? 0 : 0;
  if (size === 0) return;
  const eyes = landmarks.irises.length === 2 ? landmarks.irises : landmarks.eyes;
  const relative = SCRATCH_RELATIVE;
  for (const eye of eyes) {
    relative.subVectors(point, eye.center);
    const depth = relative.z * landmarks.frontSign;
    const weight = ellipsoidWeight(
      relative,
      depth,
      eye.halfWidth * 1.6,
      eye.halfHeight * 1.6,
      landmarks.unit * 0.4,
      0.7,
    );
    if (weight <= 0) continue;
    delta.x += relative.x * 0.3 * size * weight;
    delta.y += relative.y * 0.3 * size * weight;
  }
}

function addNoseMouthField(point: THREE.Vector3, input: FieldInput, delta: THREE.Vector3): void {
  const { landmarks } = input;
  const unit = landmarks.unit;
  const relative = SCRATCH_RELATIVE;
  const { noseHeight = 0, noseWidth = 0, mouthWidth = 0, lipFullness = 0 } = input.state;
  if (noseHeight !== 0 || noseWidth !== 0) {
    relative.subVectors(point, landmarks.nose);
    const weight = ellipsoidWeight(relative, relative.z * landmarks.frontSign, unit * 0.22, unit * 0.34, unit * 0.32, 0.3);
    if (weight > 0) {
      delta.y += unit * 0.07 * noseHeight * weight;
      delta.x += (point.x - landmarks.midX) * 0.3 * noseWidth * weight;
    }
  }
  if (mouthWidth !== 0 || lipFullness !== 0) {
    relative.subVectors(point, landmarks.mouth);
    // 입안(치아·혀)은 표면보다 3~4cm 뒤에 있어 깊이 반경을 넉넉히 둔다.
    const weight = ellipsoidWeight(
      relative,
      relative.z * landmarks.frontSign,
      Math.max(landmarks.mouthHalfWidth * 1.5, unit * 0.3),
      unit * 0.22,
      unit * 0.55,
      0.3,
    );
    if (weight > 0) {
      delta.x += (point.x - landmarks.midX) * 0.25 * mouthWidth * weight;
      delta.y += relative.y * 0.16 * lipFullness * weight;
      delta.z += landmarks.frontSign * unit * 0.04 * lipFullness * weight;
    }
  }
}

function addEarField(point: THREE.Vector3, input: FieldInput, delta: THREE.Vector3): void {
  const { landmarks } = input;
  const size = input.state.earSize ?? 0;
  if (size === 0) return;
  const unit = landmarks.unit;
  const relative = SCRATCH_RELATIVE;
  for (const ear of landmarks.ears) {
    relative.subVectors(point, ear.center);
    const depth = relative.z * landmarks.frontSign;
    const weight = ellipsoidWeight(relative, depth, unit * 0.3, unit * 0.45, unit * 0.4, 0.3);
    if (weight <= 0) continue;
    // 귀뿌리(rootX)보다 바깥만 옆으로 키워 두피 안쪽으로 파고들지 않게 한다.
    const outward = Math.max(0, (point.x - ear.rootX) * ear.side);
    delta.x += ear.side * outward * 0.3 * size * weight;
    delta.y += relative.y * 0.25 * size * weight;
    delta.z += relative.z * 0.2 * size * weight;
  }
}

/** 모델 좌표 한 점의 이동량. 같은 위치면 어느 메시의 정점이든 같은 값을 돌려준다(이음매 보존). */
function fieldDelta(point: THREE.Vector3, input: FieldInput, delta: THREE.Vector3): THREE.Vector3 {
  delta.set(0, 0, 0);
  addEyeField(point, input, delta);
  addIrisField(point, input, delta);
  addNoseMouthField(point, input, delta);
  addEarField(point, input, delta);
  const maximum = input.landmarks.unit * 0.12;
  if (delta.lengthSq() > maximum * maximum) delta.setLength(maximum);
  return delta;
}

/**
 * 모델 좌표 한 점을 런타임 정점 변형과 같은 장(field)으로 옮긴 새 점. 홍채 크기 항은 넣지 않는다(홍채 메시 전용).
 * 얼굴 파츠 추천(G05)의 중립 두상 색인이 메시 밖 표식점(코끝 · 콧방울)을 같은 식으로 옮길 때 쓴다.
 */
export function displaceStudioVrmAdaptiveFacePoint(
  landmarks: StudioVrmAdaptiveFaceLandmarks,
  state: AvatarForgeSemanticFaceMorphState,
  point: THREE.Vector3,
): THREE.Vector3 {
  const input: FieldInput = { landmarks, state: fieldValues(state), iris: false };
  return point.clone().add(fieldDelta(point, input, new THREE.Vector3()));
}

type DeformTarget = Readonly<{
  mesh: FaceMesh;
  role?: StudioVrmAdaptiveFaceMeshRole;
  toModel: THREE.Matrix4;
  toLocal: THREE.Matrix3;
  iris: boolean;
}>;

type DeformedBuffer = Readonly<{ attribute: THREE.BufferAttribute; moved: Uint8Array }> | null;

/**
 * 정점 버퍼 하나를 장(field)에 따라 옮긴다. VRoid 처럼 여러 프리미티브가 한 버퍼를 나눠 쓰면 같은
 * 결과를 재사용하고, 결과 속성도 원본처럼 그 프리미티브들이 함께 쓴다.
 */
function deformBuffer(source: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, target: DeformTarget, input: FieldInput): DeformedBuffer {
  const attribute = new THREE.Float32BufferAttribute(source.count * 3, 3);
  const positions = attribute.array;
  const moved = new Uint8Array(source.count);
  const local = new THREE.Vector3();
  const model = new THREE.Vector3();
  const delta = new THREE.Vector3();
  let any = false;
  for (let index = 0; index < source.count; index += 1) {
    local.set(source.getX(index), source.getY(index), source.getZ(index));
    model.copy(local).applyMatrix4(target.toModel);
    fieldDelta(model, input, delta);
    if (delta.x !== 0 || delta.y !== 0 || delta.z !== 0) {
      any = true;
      moved[index] = 1;
      local.add(delta.applyMatrix3(target.toLocal));
    }
    positions[index * 3] = local.x;
    positions[index * 3 + 1] = local.y;
    positions[index * 3 + 2] = local.z;
  }
  return any ? { attribute, moved } : null;
}

type FaceProjectionCheck = { current: (() => boolean) | null };
type FaceProjection = {
  scene: THREE.Object3D;
  pending: Set<AvatarForgeSemanticFaceMorphId>;
  checks: Array<() => boolean>;
};

// 공유 장면에 들어갈 때만, 각 조절값이 실제로 그려지는 정점을 움직였는지 한 번 확인한다.
// 같은 버퍼를 공유해도 현재 프리미티브의 인덱스 밖이거나 이음매 추종용인 정점은 근거로 쓰지 않는다.
function recordProjectedFace(
  projection: FaceProjection,
  binding: DeformTarget,
  input: FieldInput,
  original: THREE.BufferGeometry,
  deformed: THREE.BufferGeometry,
  buffer: NonNullable<DeformedBuffer>,
): void {
  const { mesh, role } = binding;
  const { attribute, moved } = buffer;
  const { version, array } = attribute;
  const samples: Array<readonly [number, THREE.Vector3]> = [];
  if (role && projection.pending.size) {
    const source = original.getAttribute("position");
    const point = new THREE.Vector3(), delta = new THREE.Vector3();
    for (const id of projection.pending) {
      if (!supports({ role }, id)) continue;
      const field = { ...input, state: { [id]: input.state[id] } };
      const matched = usedVertices(original, (index) => {
        if (!moved[index]) return false;
        point.fromBufferAttribute(source, index);
        const x = attribute.getX(index), y = attribute.getY(index), z = attribute.getZ(index);
        if (point.x === x && point.y === y && point.z === z) return false;
        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return false;
        point.applyMatrix4(binding.toModel);
        if (!(fieldDelta(point, field, delta).lengthSq() > 0)) return false;
        samples.push([index, new THREE.Vector3(x, y, z)]);
        return true;
      });
      if (matched) projection.pending.delete(id);
    }
  }
  projection.checks.push(() => {
    if (mesh.geometry !== deformed || adaptiveSourceGeometries.get(deformed) !== original
      || deformed.getAttribute("position") !== attribute || attribute.version !== version || attribute.array !== array) return false;
    if (!samples.length) return true;
    let node: THREE.Object3D | null = mesh;
    while (node && node !== projection.scene && node.visible) node = node.parent;
    return node === projection.scene && samples.every(([i, point]) =>
      attribute.getX(i) === point.x && attribute.getY(i) === point.y && attribute.getZ(i) === point.z);
  });
}

/**
 * 조형은 기본 위치만 바꾼다. 표정 채널은 셰이더가 읽기만 하고 Three.js가 지오메트리별로
 * 별도 텍스처를 만들므로 매번 모든 표정 정점을 복제할 필요가 없다. 반면 인덱스와 일반 속성은
 * dispose 때 GPU 버퍼도 함께 해제되므로 원본과 독립시킨다.
 */
function deformedGeometry(original: THREE.BufferGeometry, position: THREE.BufferAttribute): THREE.BufferGeometry {
  if (original.type !== "BufferGeometry") {
    const copy = original.clone().setAttribute("position", position);
    copy.computeBoundingBox();
    copy.computeBoundingSphere();
    return copy;
  }
  const copy = new THREE.BufferGeometry();
  copy.name = original.name;
  if (original.index) copy.setIndex(original.index.clone());
  const interleaved = {};
  for (const [name, attribute] of Object.entries(original.attributes)) {
    if (name === "position") continue;
    copy.setAttribute(name, "isInterleavedBufferAttribute" in attribute ? attribute.clone(interleaved) : attribute.clone());
  }
  copy.setAttribute("position", position);
  copy.morphTargetsRelative = original.morphTargetsRelative;
  copy.morphAttributes = Object.fromEntries(Object.entries(original.morphAttributes).map(([name, list]) => [name, list?.slice()]));
  for (const group of original.groups) copy.addGroup(group.start, group.count, group.materialIndex);
  copy.setDrawRange(original.drawRange.start, original.drawRange.count);
  copy.userData = original.userData;
  // 새 위치의 경계는 원본 값을 물려받지 않는다. Three.js와 카메라 맞춤에서 필요할 때 계산한다.
  return copy;
}

function prepareTarget(
  binding: DeformTarget,
  input: FieldInput,
  cache: Map<unknown, Map<string, DeformedBuffer>>,
) {
  const originalGeometry = binding.mesh.geometry;
  const source = originalGeometry.getAttribute("position");
  if (!source) return null;
  let perSource = cache.get(source);
  if (!perSource) {
    perSource = new Map();
    cache.set(source, perSource);
  }
  const key = `${binding.iris ? "iris" : "face"}:${binding.toModel.elements.join(",")}`;
  let buffer = perSource.get(key);
  if (buffer === undefined) {
    buffer = deformBuffer(source, binding, input);
    perSource.set(key, buffer);
  }
  const deformedBuffer = buffer;
  if (!deformedBuffer || !usedVertices(originalGeometry, (vertex) => deformedBuffer.moved[vertex] === 1)) return null;

  return {
    mesh: binding.mesh, source: originalGeometry, position: deformedBuffer.attribute,
    binding, input, buffer: deformedBuffer,
  };
}

/**
 * Applies bounded, smooth, reversible geometry-space corrections when a model does not expose a
 * dedicated native morph. Native semantic channels are passed through `excludedSemanticIds` and
 * therefore always win. The original geometry object is restored byte-for-byte on release.
 * 기준점은 보이는 눈·피부 메시에서 잰다(`studio-vrm-adaptive-face-landmarks.ts`).
 */
export function applyStudioVrmAdaptiveFaceMorphs(
  vrm: StudioVrmFaceRuntimeTarget | null | undefined,
  state: AvatarForgeSemanticFaceMorphState | null | undefined,
  excludedSemanticIds: ReadonlySet<AvatarForgeSemanticFaceMorphId> = new Set(),
  projectionCheckRef?: FaceProjectionCheck,
  preview?: StudioVrmFacePreviewAcquire,
): () => void {
  if (projectionCheckRef) projectionCheckRef.current = null;
  if (!vrm || !state) return () => undefined;
  const values = fieldValues(state, excludedSemanticIds);
  if (!FACE_CONTROL_IDS.some(id => Math.abs(values[id] ?? 0) > 1e-5)) {
    return () => undefined;
  }
  const { bindings, followers, landmarks } = discover(vrm, true);
  if (!landmarks) return () => undefined;
  // 역할마다 켜는 항을 다르게 두면 메시 경계에서 같은 자리의 정점이 갈라진다. 위치 함수는 하나로 두고
  // 홍채 크기만 홍채 메시에 건다. 고유 morph 가 있는 항(excludedSemanticIds)은 어디에도 걸지 않는다.
  const enabled = new Set(FACE_CONTROL_IDS.filter((id) => !excludedSemanticIds.has(id)));
  const targets: DeformTarget[] = [
    ...bindings
      .filter((binding) => FACE_CONTROL_IDS.some((id) => supports(binding, id) && enabled.has(id)))
      .filter((binding) => nearFace(binding.mesh, binding.toModel, landmarks))
      .map((binding) => ({ ...binding, iris: binding.role === "iris" })),
    ...followers.map((follower) => ({ ...follower, iris: false })),
  ];
  const cache = new Map<unknown, Map<string, DeformedBuffer>>();
  const projection: FaceProjection | undefined = projectionCheckRef ? {
    scene: vrm.scene, pending: new Set([...enabled].filter(id => values[id] !== 0)), checks: [],
  } : undefined;
  const prepared = targets
    .map((target) => prepareTarget(target, { landmarks, state: values, iris: target.iris }, cache))
    .filter(target => target !== null);
  const batch = !projection && prepared.length ? preview?.(prepared, deformedGeometry) : undefined;
  const releases: Array<() => void> = [];
  function release() {
    if (projectionCheckRef) projectionCheckRef.current = null;
    for (let index = releases.length - 1; index >= 0; index -= 1) releases[index]();
    batch?.release();
  }
  try {
    prepared.forEach(({ mesh, source, position, binding, input, buffer }, index) => {
      // 원본 법선을 유지해야 UV 이음매의 음영이 갈라지지 않는다.
      const deformed = batch?.geometries[index] ?? deformedGeometry(source, position);
      releases.push(() => {
        if (mesh.geometry === deformed) mesh.geometry = source;
        adaptiveSourceGeometries.delete(deformed);
        if (!batch) deformed.dispose();
      });
      mesh.geometry = deformed;
      adaptiveSourceGeometries.set(deformed, source);
      if (projection) recordProjectedFace(projection, binding, input, source, deformed, buffer);
    });
  } catch (error) {
    release();
    throw error;
  }
  if (projectionCheckRef && projection && projection.pending.size === 0 && projection.checks.length > 0) {
    projectionCheckRef.current = () => projection.checks.every(check => check());
  }
  return release;
}
