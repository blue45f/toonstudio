/**
 * 3D 펜선 획의 파츠 범위 판정(G12) — 그릴 때 맞은 메시 · 삼각형이 어느 파츠 위인지 정한다.
 *
 * 메시 단위 분류는 시맨틱 PSD 와 같은 단서를 같은 순서로 쓴다.
 *  1. 조상 노드 이름: 절차형 의상 `wardrobe:<슬롯>:…` → 의상 슬롯, 소품 `prop:<id>` → 액세서리 인스턴스.
 *  2. 생성기가 붙인 표식 `userData.toonstudioComponent === "hair"` → 헤어.
 *  3. 그 삼각형의 재질 이름, 없으면 메시 이름을 의상 시스템의 이름 분류(`classifyMeshName`)로 읽는다.
 *     VRoid 처럼 얼굴 · 눈 · 눈썹을 한 메시에 재질로 나눠 담은 모델도 삼각형마다 재질이 다르므로 맞게 갈린다.
 * 얼굴 피부 위의 획은 얼굴 기준점으로 세운 표준 좌표(`character-face-canonical-frame.ts`)로 눈 · 눈가 주름 ·
 * 눈썹 · 코 · 입 · 볼 · 이마 · 귀를 가른다. 눈썹 · 입 재질은 이름이 바로 영역을 말해 준다. 기준점에는 속눈썹 ·
 * 아이라인 · 눈썹 재질의 정점(위 눈꺼풀 선과 눈썹 띠)도 함께 잰다.
 *
 * 한 획의 범위는 표면점마다 판정한 값의 다수결이다. 판정할 수 없으면 범위 없음(undefined)이다.
 */
import { Matrix4, Mesh, SkinnedMesh, Vector3 } from "three";

import { studioVrmAuthoringIndex } from "../../vrm/studio-vrm-blazer-surface";
import { classifyMeshName } from "../../vrm/studio-vrm-costume";
import { inspectStudioVrmAdaptiveFaceLandmarks } from "../../vrm/studio-vrm-adaptive-face-deformer";

import {
  characterFaceFrameFromLandmarks,
  characterFaceSideAt,
  classifyCharacterFaceRegion,
  type CharacterFaceFrame,
  type CharacterFacePoint,
  type CharacterFaceVec3,
} from "./character-face-canonical-frame";
import { characterSurfaceObjectPath, characterSurfaceSourceMap } from "./character-surface-ink-three-mesh";

import type { CharacterInkGarmentSlot, CharacterInkSide, CharacterSurfaceInkPartScope } from "../../contracts/character-document/character-surface-ink-part-scope";
import type { CharacterSurfaceInkAnchor } from "./character-surface-ink";
import type { StudioVrmHeadMeasureTarget } from "../../vrm/studio-vrm-head-measure";
import type { Material, Object3D, Scene } from "three";

/** 메시 · 삼각형 단위 분류. head 는 얼굴 영역 판정 대상, skin 은 얼굴 기준점 밖이면 몸이다. */
type CharacterInkMeshPart =
  | { readonly kind: "hair" }
  | { readonly kind: "garment"; readonly slot: CharacterInkGarmentSlot }
  | { readonly kind: "accessory"; readonly instanceId: string }
  | { readonly kind: "head"; readonly hint?: "eyes" | "brows" | "mouth" }
  | { readonly kind: "skin" }
  | { readonly kind: "unknown" };

export interface CharacterInkPartContext {
  /** 얼굴 표준 좌표계. 얼굴 기준점을 잡지 못한 모델은 null. */
  readonly frame: CharacterFaceFrame | null;
  /** 메시 로컬 → 모델 좌표(얼굴 기준점과 같은 좌표). */
  modelMatrix(mesh: Mesh): Matrix4;
}

const WARDROBE_ROOT = /^wardrobe:(inner|outer|top|bottom|legwear|shoes)\b/u;
const PROP_ROOT = /^prop:(.+)$/u;
const ANCESTRY_DEPTH = 32;
const WARDROBE_SLOT: Readonly<Record<string, CharacterInkGarmentSlot>> = Object.freeze({
  inner: "top", outer: "top", top: "top", bottom: "bottom", legwear: "bottom", shoes: "shoes",
});
const COSTUME_SLOT: Readonly<Record<string, CharacterInkGarmentSlot>> = Object.freeze({
  outer: "top", tops: "top", onepiece: "top", innerwear: "top", bottoms: "bottom", shoes: "shoes",
});

function normalizeName(value: string): string {
  return value
    .normalize("NFKC")
    .replace(/([a-z0-9])([A-Z])/gu, "$1 $2")
    .toLocaleLowerCase("en-US")
    .replace(/[^a-z0-9가-힣]+/gu, " ")
    .trim();
}

/** 눈썹 · 입 · 눈 재질 이름이 말해 주는 얼굴 영역. */
function headHint(name: string): "eyes" | "brows" | "mouth" | undefined {
  const normalized = normalizeName(name);
  if (/(brow|mayu|눈썹)/u.test(normalized)) return "brows";
  if (/(mouth|lip|teeth|tooth|tongue|kuchi|입술)/u.test(normalized)) return "mouth";
  if (/(lash|eye ?line|eyeline|iris|pupil|sclera|eye ?white|highlight|hitomi|matsuge|eyeball|\beye\b)/u.test(normalized)) return "eyes";
  return undefined;
}

function materialsOf(mesh: Mesh): readonly Material[] {
  return (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).filter((material): material is Material => Boolean(material));
}

/** 삼각형이 쓰는 재질. 그룹이 없으면 첫 재질이다. */
function characterTriangleMaterial(mesh: Mesh, triangleIndex: number): Material | null {
  const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  if (!Array.isArray(mesh.material) || mesh.geometry.groups.length === 0) return materials[0] ?? null;
  const offset = triangleIndex * 3;
  for (const group of mesh.geometry.groups) {
    if (offset >= group.start && offset < group.start + group.count) return materials[group.materialIndex ?? 0] ?? null;
  }
  return null;
}

function ancestryPart(object: Object3D): CharacterInkMeshPart | null {
  let node: Object3D | null = object;
  for (let depth = 0; node && depth < ANCESTRY_DEPTH; depth += 1) {
    const name = node.name ?? "";
    const wardrobe = WARDROBE_ROOT.exec(name)?.[1];
    if (wardrobe) return { kind: "garment", slot: WARDROBE_SLOT[wardrobe] ?? "top" };
    const prop = PROP_ROOT.exec(name)?.[1];
    if (prop) return { kind: "accessory", instanceId: `prop:${prop.slice(0, 120)}` };
    node = node.parent;
  }
  return null;
}

function partFromNames(names: readonly string[], fallbackInstance: string): CharacterInkMeshPart | null {
  const classification = classifyMeshName(...names);
  if (classification.protected === "hair") return { kind: "hair" };
  if (classification.slot && !classification.protected) {
    const slot = COSTUME_SLOT[classification.slot];
    return slot ? { kind: "garment", slot } : { kind: "accessory", instanceId: fallbackInstance };
  }
  if (classification.protected === "face" || classification.protected === "eye") {
    const hint = names.map(headHint).find(Boolean);
    return hint ? { kind: "head", hint } : { kind: "head" };
  }
  if (classification.protected === "skin" || classification.protected === "body") return { kind: "skin" };
  return null;
}

/** 메시 · 삼각형이 어느 파츠 종류인지. 펜선 표면 판정과 다른 두상 재투영 후보 고르기에 같이 쓴다. */
export function classifyCharacterInkMeshPart(mesh: Mesh, triangleIndex?: number): CharacterInkMeshPart {
  const fromAncestry = ancestryPart(mesh);
  if (fromAncestry) return fromAncestry;
  if (mesh.userData.toonstudioComponent === "hair") return { kind: "hair" };
  const path = characterSurfaceObjectPath(mesh);
  const instance = `costume:${(mesh.name || path).slice(0, 120)}`;
  if (triangleIndex !== undefined) {
    const material = characterTriangleMaterial(mesh, triangleIndex);
    // 재질 이름이 더 구체적이다(합쳐진 몸 메시의 옷 재질, 얼굴 메시의 눈썹 재질).
    const fromMaterial = material?.name ? partFromNames([material.name], instance) : null;
    if (fromMaterial) {
      if (fromMaterial.kind !== "head" || fromMaterial.hint) return fromMaterial;
      const fromMesh = partFromNames([mesh.name], instance);
      return fromMesh?.kind === "head" && fromMesh.hint ? fromMesh : fromMaterial;
    }
  }
  const names = [mesh.name, ...materialsOf(mesh).map((material) => material.name)].filter(Boolean);
  // 의상 재질만 분명하면(몸 이름의 의상 메시) 의상으로 본다. 보호 재질이 섞여 있으면 메시 이름이 정한다.
  const materialClasses = materialsOf(mesh).map((material) => classifyMeshName(material.name));
  const explicitSlot = materialClasses.find((entry) => entry.slot !== null && entry.protected === null)?.slot ?? null;
  if (explicitSlot && !materialClasses.some((entry) => entry.protected !== null)) {
    const slot = COSTUME_SLOT[explicitSlot];
    return slot ? { kind: "garment", slot } : { kind: "accessory", instanceId: instance };
  }
  return partFromNames(mesh.name ? [mesh.name] : names, instance) ?? partFromNames(names, instance) ?? { kind: "unknown" };
}

/** 메시 로컬 → 모델 좌표. 스킨 메시는 바인드 행렬, 일반 메시는 모델 루트 기준 월드 행렬(얼굴 기준점과 같은 규약). */
export function characterInkModelMatrix(root: Object3D | null, mesh: Mesh): Matrix4 {
  if (mesh instanceof SkinnedMesh) return mesh.bindMatrix.clone();
  mesh.updateWorldMatrix(true, false);
  if (!root) return mesh.matrixWorld.clone();
  root.updateWorldMatrix(true, false);
  return new Matrix4().copy(root.matrixWorld).invert().multiply(mesh.matrixWorld);
}

/** 판정에 쓸 얼굴 기준점과 좌표 변환을 만든다. 얼굴 기준점을 못 잡아도 메시 분류는 된다. */
const LID_NAMES = /(lash|eye ?line|matsuge|mastuge)/u;
const BROW_NAMES = /(brow|mayu|눈썹)/u;
const FEATURE_POINT_LIMIT = 400;

type FeatureSides = Partial<Record<CharacterInkSide, CharacterFacePoint[]>>;

/** 좌우마다 많아야 400 점으로 고르게 줄인다. */
function thin(sides: FeatureSides): Readonly<Partial<Record<CharacterInkSide, readonly CharacterFacePoint[]>>> | undefined {
  const result: Partial<Record<CharacterInkSide, readonly CharacterFacePoint[]>> = {};
  for (const side of ["left", "right"] as const) {
    const points = sides[side];
    if (!points || points.length === 0) continue;
    const stride = Math.max(1, Math.ceil(points.length / FEATURE_POINT_LIMIT));
    result[side] = Object.freeze(points.filter((_, index) => index % stride === 0));
  }
  return Object.keys(result).length > 0 ? Object.freeze(result) : undefined;
}

/** 속눈썹 · 아이라인 · 눈썹 재질 정점을 모델 좌표로 모은다(헤어 메시 · 얼굴에서 먼 정점 제외). */
function measureFeatureLines(root: Object3D, frame: CharacterFaceFrame, toModel: (mesh: Mesh) => Matrix4) {
  const lids: FeatureSides = {};
  const brows: FeatureSides = {};
  const point = new Vector3();
  const eyeDepth = ((frame.eyes.left.center[2] + frame.eyes.right.center[2]) / 2) * frame.frontSign;
  root.traverse((object) => {
    if (!(object instanceof Mesh) || object.userData.toonstudioSurfaceInk === true) return;
    // instanceof 로 좁힌 Mesh 는 형식 인자가 비어 있으므로 기본 형식으로 다시 묶는다.
    const mesh: Mesh = object;
    if (classifyCharacterInkMeshPart(mesh).kind === "hair") return;
    const geometry = mesh.geometry;
    const position = geometry.getAttribute("position");
    if (!position) return;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const ranges = Array.isArray(mesh.material) && geometry.groups.length > 0
      ? geometry.groups.map((group) => ({ start: group.start, count: group.count, material: materials[group.materialIndex ?? 0] }))
      : [{ start: 0, count: geometry.index?.count ?? position.count, material: materials[0] }];
    const matrix = toModel(mesh);
    for (const range of ranges) {
      const names = normalizeName(`${mesh.name} ${range.material?.name ?? ""}`);
      const target = BROW_NAMES.test(names) ? brows : LID_NAMES.test(names) ? lids : null;
      if (!target) continue;
      for (let item = range.start; item < range.start + range.count; item += 1) {
        point.fromBufferAttribute(position, geometry.index ? geometry.index.getX(item) : item).applyMatrix4(matrix);
        const side: CharacterInkSide = (point.x - frame.midX) * frame.frontSign >= 0 ? "left" : "right";
        const eye = frame.eyes[side];
        if (Math.abs(point.x - eye.center[0]) > eye.halfWidth * 2.5 || Math.abs(point.y - eye.center[1]) > frame.unit * 1.2
          || point.z * frame.frontSign < eyeDepth - frame.unit) continue;
        (target[side] ??= []).push([point.x, point.y]);
      }
    }
  });
  return { lids: thin(lids), brows: thin(brows) };
}

function measureFaceFrame(vrm: StudioVrmHeadMeasureTarget | null | undefined, toModel: (mesh: Mesh) => Matrix4): CharacterFaceFrame | null {
  try {
    const frame = characterFaceFrameFromLandmarks(vrm ? inspectStudioVrmAdaptiveFaceLandmarks(vrm) : null);
    if (!frame || !vrm) return frame;
    const { lids, brows } = measureFeatureLines(vrm.scene, frame, toModel);
    return Object.freeze({ ...frame, ...(lids ? { lids } : {}), ...(brows ? { brows } : {}) });
  } catch {
    return null;
  }
}

export function createCharacterInkPartContext(vrm: StudioVrmHeadMeasureTarget | null | undefined): CharacterInkPartContext {
  const root = vrm?.scene ?? null;
  const modelMatrix = (mesh: Mesh) => characterInkModelMatrix(root, mesh);
  return Object.freeze({ frame: measureFaceFrame(vrm, modelMatrix), modelMatrix });
}

/** 표면점의 모델 좌표(모프 · 스킨을 걸지 않은 바인드 모양). 삼각형이 없으면 null. */
export function characterInkAnchorModelPoint(
  mesh: Mesh,
  anchor: Pick<CharacterSurfaceInkAnchor, "triangleIndex" | "barycentric">,
  toModel: Matrix4,
): CharacterFaceVec3 | null {
  const position = mesh.geometry.getAttribute("position");
  const index = studioVrmAuthoringIndex(mesh.geometry);
  const triangle = anchor.triangleIndex;
  if (!position || !Number.isSafeInteger(triangle) || triangle < 0 || triangle * 3 + 2 >= (index?.count ?? position.count)) return null;
  const point = new Vector3();
  const corner = new Vector3();
  for (let vertex = 0; vertex < 3; vertex += 1) {
    const offset = triangle * 3 + vertex;
    const id = index ? index.getX(offset) : offset;
    corner.fromBufferAttribute(position, id);
    point.addScaledVector(corner, anchor.barycentric[vertex] ?? 0);
  }
  point.applyMatrix4(toModel);
  return [point.x, point.y, point.z].every(Number.isFinite) ? [point.x, point.y, point.z] : null;
}

function anchorScope(
  part: CharacterInkMeshPart,
  point: CharacterFaceVec3 | null,
  frame: CharacterFaceFrame | null,
): CharacterSurfaceInkPartScope | null {
  switch (part.kind) {
    case "hair": return { kind: "hair" };
    case "garment": return { kind: "garment", slot: part.slot };
    case "accessory": return { kind: "accessory", instanceId: part.instanceId };
    default: break;
  }
  const hit = frame && point ? classifyCharacterFaceRegion(frame, point) : null;
  // 재질 이름이 영역을 말해 주는 눈 · 눈썹은 좌우를 위치로만 정한다.
  const side = frame && point ? characterFaceSideAt(frame, point[0]) : undefined;
  if (part.kind === "head") {
    if (part.hint === "mouth") return { kind: "face", region: "mouth" };
    if (part.hint === "brows") return { kind: "face", region: "brows", ...(side ? { side } : {}) };
    // 속눈썹 · 아이라인 위에 그린 쌍꺼풀 선은 기준점 판정(눈가 주름)을 따른다.
    if (part.hint === "eyes" && hit?.region !== "eye-creases") return { kind: "face", region: "eyes", ...(side ? { side } : {}) };
    return hit ? { kind: "face", ...hit } : { kind: "face", region: "face" };
  }
  if (hit) return { kind: "face", ...hit };
  return part.kind === "skin" ? { kind: "body" } : null;
}

function scopeKey(scope: CharacterSurfaceInkPartScope): string {
  return JSON.stringify(scope);
}

/** 한 획의 파츠 범위(표면점 다수결). 메시를 찾지 못하거나 판정할 수 없으면 undefined. */
export function classifyCharacterSurfaceInkStroke(
  stroke: { readonly anchors: readonly CharacterSurfaceInkAnchor[] },
  mesh: Mesh,
  context: CharacterInkPartContext,
): CharacterSurfaceInkPartScope | undefined {
  const toModel = context.modelMatrix(mesh);
  const votes = new Map<string, { scope: CharacterSurfaceInkPartScope; count: number; order: number }>();
  stroke.anchors.forEach((anchor, order) => {
    const part = classifyCharacterInkMeshPart(mesh, anchor.triangleIndex);
    const needsPoint = part.kind === "head" || part.kind === "skin" || part.kind === "unknown";
    const scope = anchorScope(part, needsPoint ? characterInkAnchorModelPoint(mesh, anchor, toModel) : null, context.frame);
    if (!scope) return;
    const key = scopeKey(scope);
    const vote = votes.get(key);
    if (vote) vote.count += 1;
    else votes.set(key, { scope, count: 1, order });
  });
  let best: { scope: CharacterSurfaceInkPartScope; count: number; order: number } | undefined;
  for (const vote of votes.values()) {
    if (!best || vote.count > best.count || (vote.count === best.count && vote.order < best.order)) best = vote;
  }
  if (!best) return undefined;
  const scope = best.scope;
  if (scope.kind !== "face" || !scope.side) return Object.freeze(scope);
  // 같은 영역의 표면점이 양쪽에 고르게 걸치면(정중선을 가로지른 선) 좌우를 적지 않는다.
  let sameRegion = 0;
  for (const vote of votes.values()) {
    if (vote.scope.kind === "face" && vote.scope.region === scope.region) sameRegion += vote.count;
  }
  return Object.freeze(best.count >= sameRegion * 0.7 ? scope : { kind: "face" as const, region: scope.region });
}

/** 장면에서 획의 메시를 찾아 범위를 판정한다. 실패는 범위 없음이다(그리기를 막지 않는다). */
export function classifyCharacterSurfaceInkStrokeInScene(
  stroke: { readonly meshAssetId: string; readonly anchors: readonly CharacterSurfaceInkAnchor[] },
  scene: Scene,
  vrm: StudioVrmHeadMeasureTarget | null | undefined,
): CharacterSurfaceInkPartScope | undefined {
  try {
    const mesh = characterSurfaceSourceMap(scene).get(stroke.meshAssetId);
    if (!(mesh instanceof Mesh)) return undefined;
    return classifyCharacterSurfaceInkStroke(stroke, mesh, createCharacterInkPartContext(vrm));
  } catch {
    return undefined;
  }
}
