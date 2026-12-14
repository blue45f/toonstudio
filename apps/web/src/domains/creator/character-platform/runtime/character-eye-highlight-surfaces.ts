/**
 * 눈 하이라이트(G10)가 그려질 눈 표면 — 눈 흰자 · 홍채 그리기와 눈마다의 기준 틀을 모델에서 찾는다.
 *
 * - 그리기는 재질 이름(없으면 메시 이름)으로 고른다. 흰자는 white · sclera, 홍채는 iris · pupil 이나 다른 표시가 없는
 *   eye 재질이다. 속눈썹 · 아이라인 · 눈썹 · 하이라이트 · 추가 효과 재질과 툰 외곽선은 뺀다. 여러 재질 메시는 재질
 *   칸 단위로 고른다.
 * - 좌우는 캐릭터 자신의 기준이다. 사람형 눈 본이 둘 다 있으면 가까운 눈 본으로, 없으면(생성 아바타처럼 표정으로
 *   시선을 움직이는 모델) 머리 위쪽 × 얼굴 정면 방향으로 가른다.
 * - 눈마다 기준 틀은 그 눈 홍채 정점이 가장 많이 묶인 본이다(VRoid 는 눈 본, 생성 아바타는 머리 본). 정점은 바인드
 *   자세에서 그 본의 로컬 좌표로 옮겨 두고, 프레임마다 본 행렬과 현재 모프 영향도만 곱한다. 그래서 측정이 지금 포즈 ·
 *   시선과 무관하고, 눈 깜빡임 · 표정 시선 · 눈 크기 모프로 홍채가 움직이면 중심도 따라간다.
 * - 시선(정면)은 두 눈 정점 법선 평균의 수평 성분(모델 공간)이다. 눈 표면은 얼굴 곡면을 따라 바깥으로 기울어 있어(VRoid 홍채
 *   약 20°) 한 눈의 법선을 그대로 쓰면 두 눈의 각막 중심이 서로 반대로 밀린다. 위는 모델 공간 +Y 다. 둘 다 기준 본 로컬로 옮긴다.
 */
import * as THREE from "three";

import type { CharacterEyeSide } from "../../contracts/character-document-v3/character-eye-highlight";
import type { CharacterEyeFrame } from "./character-eye-highlight-placement";

export type CharacterEyeSurfaceRole = "white" | "iris";

/** 하이라이트를 얹을 그리기 하나. `slots` 가 null 이면 메시 전체(재질 하나). */
export interface CharacterEyeSurfaceDraw {
  readonly mesh: THREE.Mesh;
  readonly role: CharacterEyeSurfaceRole;
  readonly slots: readonly number[] | null;
}

/** 한 눈의 측정 원본(바인드 자세, 기준 본 로컬). */
export interface CharacterEyeSideRig {
  readonly side: CharacterEyeSide;
  readonly mesh: THREE.Mesh;
  readonly frame: THREE.Object3D;
  readonly geometry: THREE.BufferGeometry;
  /** 기준 본 로컬의 정점 평균 · 정면 · 위 · 반지름. */
  readonly localCenter: THREE.Vector3;
  readonly localForward: THREE.Vector3;
  readonly localUp: THREE.Vector3;
  readonly localRadius: number;
  /** 모프 타깃마다 이 눈 정점들의 평균 이동(기하 공간, 상대 모프 기준). */
  readonly morphCenterDeltas: readonly THREE.Vector3[];
  /** 기하 공간 → 기준 본 로컬(바인드 자세). */
  readonly geometryToLocal: THREE.Matrix4;
}

export interface CharacterEyeHighlightRig {
  readonly draws: readonly CharacterEyeSurfaceDraw[];
  readonly sides: Readonly<Record<CharacterEyeSide, CharacterEyeSideRig>> | null;
  /** 모델에 따로 있는 하이라이트 재질(숨기기 대상). */
  readonly modelHighlights: readonly THREE.Material[];
  /** 그릴 수 없는 이유(있으면 sides 는 null). */
  readonly reason: string | null;
}

export const CHARACTER_EYE_HIGHLIGHT_NO_EYES = "이 모델에서는 눈 흰자 · 홍채 재질을 이름으로 찾지 못해 하이라이트를 그릴 수 없어요.";
export const CHARACTER_EYE_HIGHLIGHT_ONE_EYE = "두 눈을 나눌 수 없어 하이라이트를 그릴 수 없어요.";

/** 오버레이가 자기 메시에 붙이는 표시. 다른 장면 순회(PSD · 얼굴 카드)가 이 메시를 건너뛴다. */
export const CHARACTER_EYE_HIGHLIGHT_MARKER = "toonstudioEyeHighlightOverlay";

const WHITE_NAMES = /(white|sclera|shirome)/u;
const IRIS_NAMES = /(iris|pupil|hitomi|doukou)/u;
const EYE_NAMES = /eye/u;
const NOT_SURFACE = /(line|lash|lid|matsuge|mastuge|brow|mayu|highlight|extra|shadow|outline)/u;
const MODEL_HIGHLIGHT = /highlight/u;
const MODEL_HIGHLIGHT_EYE = /(eye|iris|hitomi|pupil)/u;

type OutlineFlag = { readonly isOutline?: boolean };

export function isCharacterEyeHighlightOverlay(object: THREE.Object3D): boolean {
  return object.userData?.[CHARACTER_EYE_HIGHLIGHT_MARKER] === true;
}

function materialsOf(mesh: THREE.Mesh): (THREE.Material | null | undefined)[] {
  return Array.isArray(mesh.material) ? mesh.material : [mesh.material];
}

function roleOf(name: string): CharacterEyeSurfaceRole | null {
  const text = name.toLowerCase();
  if (!text || NOT_SURFACE.test(text)) return null;
  if (WHITE_NAMES.test(text)) return "white";
  if (IRIS_NAMES.test(text)) return "iris";
  return EYE_NAMES.test(text) ? "iris" : null;
}

function isModelHighlight(name: string): boolean {
  const text = name.toLowerCase();
  return MODEL_HIGHLIGHT.test(text) && MODEL_HIGHLIGHT_EYE.test(text);
}

/** 그리기가 실제로 쓰는 정점(재질 칸이 있으면 그 칸의 인덱스 구간만). */
function drawVertices(mesh: THREE.Mesh, slots: readonly number[] | null): number[] {
  const geometry = mesh.geometry;
  const index = geometry.getIndex();
  const position = geometry.getAttribute("position");
  if (!position) return [];
  const totalElements = index ? index.count : position.count;
  const slotSet = slots !== null ? new Set(slots) : null;
  const ranges = slotSet === null || geometry.groups.length === 0
    ? slotSet === null || slotSet.has(0)
      ? [{ start: 0, count: totalElements }]
      : []
    : geometry.groups.filter((group) => slotSet.has(group.materialIndex ?? 0));
  const used = new Set<number>();
  for (const range of ranges) {
    const start = Math.max(0, range.start);
    const rawCount = Number.isFinite(range.count) ? range.count : totalElements;
    const end = Math.min(start + Math.max(0, rawCount), totalElements);
    for (let item = start; item < end; item += 1) used.add(index ? index.getX(item) : item);
  }
  return [...used];
}

function collectDraws(scene: THREE.Object3D): { draws: CharacterEyeSurfaceDraw[]; highlights: THREE.Material[] } {
  const draws: CharacterEyeSurfaceDraw[] = [];
  const highlights = new Set<THREE.Material>();
  scene.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || isCharacterEyeHighlightOverlay(mesh)) return;
    const materials = materialsOf(mesh);
    const bySlot: { role: CharacterEyeSurfaceRole; slot: number }[] = [];
    materials.forEach((material, slot) => {
      if (!material || (material as OutlineFlag).isOutline === true) return;
      if (isModelHighlight(material.name) || (materials.length === 1 && isModelHighlight(mesh.name))) {
        highlights.add(material);
        return;
      }
      const role = roleOf(material.name) ?? (materials.length === 1 ? roleOf(mesh.name) : null);
      if (role) bySlot.push({ role, slot });
    });
    for (const role of ["iris", "white"] as const) {
      const slots = bySlot.filter((entry) => entry.role === role).map((entry) => entry.slot);
      if (slots.length === 0) continue;
      draws.push({ mesh, role, slots: Array.isArray(mesh.material) ? slots : null });
    }
  });
  return { draws, highlights: [...highlights] };
}

interface Humanoid {
  getRawBoneNode?(name: string): THREE.Object3D | null;
  getNormalizedBoneNode?(name: string): THREE.Object3D | null;
}

export interface CharacterEyeHighlightRigSource {
  readonly scene: THREE.Object3D;
  readonly humanoid?: Humanoid | null;
  readonly meta?: { readonly metaVersion?: string } | null;
}

function worldPositionOf(mesh: THREE.Mesh, vertex: number, target: THREE.Vector3): THREE.Vector3 {
  return mesh.getVertexPosition(vertex, target).applyMatrix4(mesh.matrixWorld);
}

type SideOf = (point: THREE.Vector3) => CharacterEyeSide;

/**
 * 월드 점의 좌우(캐릭터 기준). 사람형 눈 본이 둘 다 있으면 가까운 눈 본 쪽이다. 없으면 눈 정점 전체의 중심을 기준으로
 * 머리 위 × 얼굴 정면(= 캐릭터의 왼쪽) 방향 성분의 부호를 본다. 정면은 머리 본에서 눈 중심으로 가는 방향의 수평 성분이다.
 */
function sideClassifier(points: readonly THREE.Vector3[], source: CharacterEyeHighlightRigSource): SideOf {
  const left = source.humanoid?.getRawBoneNode?.("leftEye") ?? null;
  const right = source.humanoid?.getRawBoneNode?.("rightEye") ?? null;
  if (left && right) {
    const l = left.getWorldPosition(new THREE.Vector3());
    const r = right.getWorldPosition(new THREE.Vector3());
    if (l.distanceToSquared(r) > 1e-10) return (point) => point.distanceToSquared(l) <= point.distanceToSquared(r) ? "left" : "right";
  }
  const head = source.humanoid?.getRawBoneNode?.("head") ?? source.humanoid?.getNormalizedBoneNode?.("head") ?? null;
  const origin = head ? head.getWorldPosition(new THREE.Vector3()) : new THREE.Vector3();
  const up = head ? new THREE.Vector3(0, 1, 0).transformDirection(head.matrixWorld) : new THREE.Vector3(0, 1, 0);
  const centroid = points.reduce((sum, point) => sum.add(point), new THREE.Vector3()).divideScalar(Math.max(1, points.length));
  const forward = centroid.clone().sub(origin);
  forward.addScaledVector(up, -forward.dot(up));
  if (forward.lengthSq() < 1e-12) forward.set(0, 0, 1);
  const leftAxis = up.clone().cross(forward.normalize()).normalize();
  return (point) => point.clone().sub(centroid).dot(leftAxis) >= 0 ? "left" : "right";
}

interface SideFrame {
  readonly frame: THREE.Object3D;
  /** 기하 공간 → 모델 공간(스킨 메시는 바인드 행렬, 아니면 장면 루트 기준 메시 행렬). */
  readonly geometryToModel: THREE.Matrix4;
  /** 모델 공간 → 기준 본 로컬(스킨 메시는 본 역행렬, 아니면 메시 행렬의 역). */
  readonly modelToLocal: THREE.Matrix4;
}

/** 가장 많은 정점이 가장 큰 가중치로 묶인 본(스킨 메시가 아니면 메시 자신)과 좌표 변환. 모두 바인드 자세라 포즈와 무관하다. */
function frameOf(mesh: THREE.Mesh, vertices: readonly number[], root: THREE.Object3D): SideFrame {
  const skinned = mesh as THREE.SkinnedMesh;
  const skinIndex = mesh.geometry.getAttribute("skinIndex");
  const skinWeight = mesh.geometry.getAttribute("skinWeight");
  if (skinned.isSkinnedMesh && skinned.skeleton && skinIndex && skinWeight) {
    const votes = new Map<number, number>();
    for (const vertex of vertices) {
      let best = -1;
      let bestWeight = 0;
      for (let component = 0; component < 4; component += 1) {
        const weight = skinWeight.getComponent(vertex, component);
        if (weight > bestWeight) { bestWeight = weight; best = skinIndex.getComponent(vertex, component); }
      }
      if (best >= 0) votes.set(best, (votes.get(best) ?? 0) + 1);
    }
    const [boneIndex] = [...votes.entries()].sort((a, b) => b[1] - a[1])[0] ?? [-1];
    const bone = skinned.skeleton.bones[boneIndex];
    const inverse = skinned.skeleton.boneInverses[boneIndex];
    if (bone && inverse) return { frame: bone, geometryToModel: skinned.bindMatrix.clone(), modelToLocal: inverse.clone() };
  }
  const geometryToModel = root.matrixWorld.clone().invert().multiply(mesh.matrixWorld);
  return { frame: mesh, geometryToModel, modelToLocal: geometryToModel.clone().invert() };
}

/** 이 눈 정점 법선의 평균(모델 공간, 단위). 법선이 없으면 null. */
function modelNormal(mesh: THREE.Mesh, vertices: readonly number[], frame: SideFrame): THREE.Vector3 | null {
  const normal = mesh.geometry.getAttribute("normal");
  if (!normal) return null;
  const toModel = new THREE.Matrix3().setFromMatrix4(frame.geometryToModel);
  const sum = new THREE.Vector3();
  const item = new THREE.Vector3();
  for (const vertex of vertices) sum.add(item.fromBufferAttribute(normal, vertex).applyMatrix3(toModel).normalize());
  return sum.lengthSq() > 1e-12 ? sum.normalize() : null;
}

/**
 * 두 눈이 함께 보는 시선(모델 공간). 눈 표면은 얼굴 곡면을 따라 바깥으로 기울어 있으므로(VRoid 홍채는 약 20°) 두 눈 법선의
 * 평균을 쓰고, 쉬는 자세의 VRM 은 정면을 수평으로 보므로 위 성분을 뺀다. 법선이 없으면 VRM 관례(VRM1 +Z, VRM0 −Z)로 짐작한다.
 */
function commonGaze(normals: readonly (THREE.Vector3 | null)[], fallbackSign: 1 | -1): THREE.Vector3 {
  const sum = normals.reduce<THREE.Vector3>((total, normal) => normal ? total.add(normal) : total, new THREE.Vector3());
  sum.y = 0;
  return sum.lengthSq() > 1e-8 ? sum.normalize() : new THREE.Vector3(0, 0, fallbackSign);
}

function measureSide(
  side: CharacterEyeSide,
  mesh: THREE.Mesh,
  vertices: readonly number[],
  frameInfo: SideFrame,
  gaze: THREE.Vector3,
  whiteHalfHeight: number | null,
): CharacterEyeSideRig {
  const geometry = mesh.geometry;
  const geometryToLocal = new THREE.Matrix4().multiplyMatrices(frameInfo.modelToLocal, frameInfo.geometryToModel);
  const modelToLocal3 = new THREE.Matrix3().setFromMatrix4(frameInfo.modelToLocal);
  const position = geometry.getAttribute("position");
  const point = new THREE.Vector3();
  const local = vertices.map((vertex) => point.fromBufferAttribute(position, vertex).applyMatrix4(geometryToLocal).clone());
  const center = local.reduce((sum, item) => sum.add(item), new THREE.Vector3()).divideScalar(Math.max(1, local.length));
  const forward = gaze.clone().applyMatrix3(modelToLocal3).normalize();
  const up = new THREE.Vector3(0, 1, 0).applyMatrix3(modelToLocal3).normalize();
  up.addScaledVector(forward, -up.dot(forward)).normalize();
  const right = up.clone().cross(forward).normalize();
  let halfWidth = 0;
  let halfHeight = 0;
  for (const item of local) {
    const offset = item.clone().sub(center);
    halfWidth = Math.max(halfWidth, Math.abs(offset.dot(right)));
    halfHeight = Math.max(halfHeight, Math.abs(offset.dot(up)));
  }
  // 홍채 덮개(투명한 바깥 포함)가 보이는 눈보다 큰 모델이 있어 흰자 높이로도 자른다.
  const localRadius = Math.max(1e-5, Math.min(halfWidth, halfHeight, whiteHalfHeight ?? Number.POSITIVE_INFINITY));
  const morphs = geometry.morphAttributes.position ?? [];
  const morphCenterDeltas = morphs.map((attribute) => {
    const delta = new THREE.Vector3();
    for (const vertex of vertices) {
      point.fromBufferAttribute(attribute, vertex);
      if (!geometry.morphTargetsRelative) point.sub(new THREE.Vector3().fromBufferAttribute(position, vertex));
      delta.add(point);
    }
    return delta.divideScalar(Math.max(1, vertices.length));
  });
  return { side, mesh, frame: frameInfo.frame, geometry, localCenter: center, localForward: forward, localUp: up, localRadius, morphCenterDeltas, geometryToLocal };
}

interface SideVertices {
  readonly mesh: THREE.Mesh;
  readonly vertices: readonly number[];
}

/**
 * 한 역할(홍채 · 흰자)의 그리기들을 좌우로 나누고, 눈마다 정점이 가장 많은 메시 하나를 고른다. 한 메시에 두 눈이
 * 함께 있는 모델(VRoid)과 눈마다 메시가 따로 있는 모델을 같은 길로 다룬다.
 */
function sidesOf(draws: readonly CharacterEyeSurfaceDraw[], source: CharacterEyeHighlightRigSource): Record<CharacterEyeSide, SideVertices> | null {
  const items = draws.flatMap((draw) => drawVertices(draw.mesh, draw.slots).map((vertex) => ({
    mesh: draw.mesh, vertex, point: worldPositionOf(draw.mesh, vertex, new THREE.Vector3()),
  })));
  if (items.length === 0) return null;
  const sideOf = sideClassifier(items.map((item) => item.point), source);
  const buckets = new Map<THREE.Mesh, Record<CharacterEyeSide, number[]>>();
  for (const item of items) {
    const bucket = buckets.get(item.mesh) ?? { left: [], right: [] };
    bucket[sideOf(item.point)].push(item.vertex);
    buckets.set(item.mesh, bucket);
  }
  const pick = (side: CharacterEyeSide): SideVertices | null => {
    let best: SideVertices | null = null;
    for (const [mesh, bucket] of buckets) if (bucket[side].length > (best?.vertices.length ?? 0)) best = { mesh, vertices: bucket[side] };
    return best;
  };
  const left = pick("left");
  const right = pick("right");
  return left && right ? { left, right } : null;
}

/** 눈마다 흰자의 반 높이(흰자의 기준 본 로컬, 두 눈 공통 시선의 위쪽 축). */
function whiteHalfHeights(draws: readonly CharacterEyeSurfaceDraw[], source: CharacterEyeHighlightRigSource, gaze: THREE.Vector3): Record<CharacterEyeSide, number> | null {
  const sides = sidesOf(draws.filter((draw) => draw.role === "white"), source);
  if (!sides) return null;
  const height = ({ mesh, vertices }: SideVertices) => {
    const rig = measureSide("left", mesh, vertices, frameOf(mesh, vertices, source.scene), gaze, null);
    const position = mesh.geometry.getAttribute("position");
    const point = new THREE.Vector3();
    let half = 0;
    for (const vertex of vertices) {
      point.fromBufferAttribute(position, vertex).applyMatrix4(rig.geometryToLocal).sub(rig.localCenter);
      half = Math.max(half, Math.abs(point.dot(rig.localUp)));
    }
    return half;
  };
  return { left: height(sides.left), right: height(sides.right) };
}

function metaFrontSign(source: CharacterEyeHighlightRigSource): 1 | -1 {
  return source.meta?.metaVersion === "0" ? -1 : 1;
}

/** 모델의 눈 표면 · 눈마다 기준 틀 · 따로 있는 하이라이트 재질. 장면 행렬은 호출자가 갱신해 둔다. */
export function analyzeCharacterEyeHighlightRig(source: CharacterEyeHighlightRigSource): CharacterEyeHighlightRig {
  const { draws, highlights } = collectDraws(source.scene);
  if (draws.length === 0) return { draws, sides: null, modelHighlights: highlights, reason: CHARACTER_EYE_HIGHLIGHT_NO_EYES };
  const irises = draws.filter((draw) => draw.role === "iris");
  const role = irises.length > 0 ? "iris" : "white";
  const split = sidesOf(draws.filter((draw) => draw.role === role), source);
  if (!split) return { draws, sides: null, modelHighlights: highlights, reason: CHARACTER_EYE_HIGHLIGHT_ONE_EYE };
  const frames = {
    left: frameOf(split.left.mesh, split.left.vertices, source.scene),
    right: frameOf(split.right.mesh, split.right.vertices, source.scene),
  };
  const gaze = commonGaze([modelNormal(split.left.mesh, split.left.vertices, frames.left),
    modelNormal(split.right.mesh, split.right.vertices, frames.right)], metaFrontSign(source));
  const white = role === "iris" ? whiteHalfHeights(draws, source, gaze) : null;
  // 흰자로만 재는 모델은 흰자 높이의 절반쯤을 눈동자 반지름으로 본다.
  const scale = role === "white" ? 0.55 : 1;
  const side = (name: CharacterEyeSide) => {
    const measured = measureSide(name, split[name].mesh, split[name].vertices, frames[name], gaze, white?.[name] ?? null);
    return { ...measured, localRadius: measured.localRadius * scale };
  };
  return { draws, sides: { left: side("left"), right: side("right") }, modelHighlights: highlights, reason: null };
}

const _eyeMorphDelta = new THREE.Vector3();
const _eyeGeomToLocalMat3 = new THREE.Matrix3();
const _eyeWorldScale = new THREE.Vector3();
const _eyeFallbackUp = new THREE.Vector3(0, 1, 0);
const _eyeFallbackRight = new THREE.Vector3(1, 0, 0);

/** 이 눈의 이번 프레임 측정값(월드). 모프 영향도는 측정한 메시의 현재 값이다. */
export function measureCharacterEyeFrame(side: CharacterEyeSideRig, target?: Partial<CharacterEyeFrame>): CharacterEyeFrame {
  const center = (target?.center ?? new THREE.Vector3()).copy(side.localCenter);
  const influences = side.mesh.morphTargetInfluences;
  const morphDeltas = side.morphCenterDeltas;
  if (influences && morphDeltas.length > 0) {
    _eyeMorphDelta.set(0, 0, 0);
    let hasActiveMorph = false;
    const count = Math.min(morphDeltas.length, influences.length);
    for (let index = 0; index < count; index += 1) {
      const weight = influences[index] ?? 0;
      if (Number.isFinite(weight) && Math.abs(weight) > 1e-7) {
        _eyeMorphDelta.addScaledVector(morphDeltas[index]!, weight);
        hasActiveMorph = true;
      }
    }
    if (hasActiveMorph) {
      _eyeGeomToLocalMat3.setFromMatrix4(side.geometryToLocal);
      center.add(_eyeMorphDelta.applyMatrix3(_eyeGeomToLocalMat3));
    }
  }
  const world = side.frame.matrixWorld;
  center.applyMatrix4(world);
  const forward = (
    target?.forward && target.forward !== center ? target.forward : new THREE.Vector3()
  ).copy(side.localForward).transformDirection(world);
  if (!Number.isFinite(forward.lengthSq()) || forward.lengthSq() < 1e-8) {
    forward.set(0, 0, 1);
  }
  const up = (
    target?.up && target.up !== center && target.up !== forward ? target.up : new THREE.Vector3()
  ).copy(side.localUp).transformDirection(world);
  up.addScaledVector(forward, -up.dot(forward));
  if (!Number.isFinite(up.lengthSq()) || up.lengthSq() < 1e-8) {
    const fallback = Math.abs(forward.dot(_eyeFallbackUp)) < 0.9 ? _eyeFallbackUp : _eyeFallbackRight;
    up.copy(fallback).addScaledVector(forward, -fallback.dot(forward));
  }
  up.normalize();
  _eyeWorldScale.setFromMatrixScale(world);
  const maxScale = Math.max(_eyeWorldScale.x, _eyeWorldScale.y, _eyeWorldScale.z);
  const radius = Number.isFinite(maxScale) && maxScale > 0 ? side.localRadius * maxScale : side.localRadius;
  if (target && target.center === center && target.forward === forward && target.up === up) {
    const mutableTarget = target as { center: THREE.Vector3; forward: THREE.Vector3; up: THREE.Vector3; radius: number };
    mutableTarget.radius = radius;
    return mutableTarget;
  }
  return { center, forward, up, radius };
}
