/**
 * 눈 하이라이트(G10) 위치 계산 — 장면 · 렌더러 없이 벡터만 다루는 순수 함수.
 *
 * 눈에 고정 · 조명 기준 · 공간 기준은 각막을 구로 근사한다. 구의 앞 꼭짓점이 보이는 눈동자 중심이고, 반지름은 눈동자
 * 반지름의 `CORNEA_RADIUS_FACTOR` 배다. 하이라이트 중심은 이 구 위에서 법선이 n 인 점이다.
 *
 *  - eye(눈에 고정): n = 눈의 정면(시선). 눈 본이 돌면 함께 돈다.
 *  - light(조명 기준): n = normalize(L + V). L 은 주광 방향, V 는 카메라 방향(블린 반사점).
 *  - world(공간 기준): n = 장면의 정면(+Z). 고개를 돌려도 같은 공간 방향을 본다.
 *  - screen(화면 기준): 구를 쓰지 않는다. 눈동자 중심에서 카메라의 오른쪽 · 위 축(카메라 공간의 고정 방향)으로 오프셋만큼
 *    옮긴 점이다. 그래서 고개를 돌려도 화면에서 눈동자와의 상대 위치가 컷마다 같다. 눈이 카메라를 등지면 사라진다.
 *
 * 구를 쓰는 기준의 가로 · 세로 위치는 그 기준의 오른쪽 · 위 축으로 n 을 기울인다(±1 이 45°). 모양은 카메라에서 본 평면에
 * 그린다. 평면의 위쪽은 화면 · 조명 기준이 카메라 위, 눈 기준이 눈의 위, 공간 기준이 장면의 위를 화면에 투영한 방향이다.
 * 그래서 고개를 기울이면 눈 기준 하이라이트만 함께 기운다. 모양 좌표는 투영 행렬을 쓰지 않으므로 타일로 나눠 찍는
 * 캡처(투영을 자르는 렌더)에서도 같은 자리에 같은 크기로 그려진다.
 */
import { Vector3 } from "three";

import type { CharacterEyeHighlightMode, CharacterEyeHighlightSpotV3 } from "../../contracts/character-document-v3/character-eye-highlight";

/** 각막 구 반지름 ÷ 눈동자 반지름. 1.6 이면 위치 ±1(45°)이 눈동자 반지름만큼 옮긴다. */
export const CORNEA_RADIUS_FACTOR = 1.6;
/** 카메라를 등진 정도에 따라 사라지는 구간(하이라이트 점의 법선 · 카메라 방향, 화면 기준은 시선 · 카메라 방향). */
const FADE_FROM = 0.05;
const FADE_TO = 0.3;

/** 한 눈의 이번 프레임 측정값(월드 좌표). */
export interface CharacterEyeFrame {
  /** 보이는 눈동자 중심. */
  readonly center: Vector3;
  /** 눈이 보는 방향(단위). */
  readonly forward: Vector3;
  /** 눈의 위쪽(단위, forward 에 수직). */
  readonly up: Vector3;
  /** 눈동자 반지름(미터). */
  readonly radius: number;
}

export interface CharacterEyeHighlightView {
  readonly cameraPosition: Vector3;
  readonly cameraRight: Vector3;
  readonly cameraUp: Vector3;
  /** 카메라 뒤쪽 축(보는 방향의 반대, 단위). */
  readonly cameraBack: Vector3;
  /** 주광으로 가는 방향(단위). 없으면 조명 기준은 카메라 방향을 쓴다. */
  readonly lightDirection: Vector3 | null;
}

export interface CharacterEyeHighlightPlacement {
  /** 모양 상자 중심(월드). */
  readonly anchor: Vector3;
  /** 모양 상자의 가로 · 세로 축(월드, 단위, 시선에 수직). 회전 · 뒤집기를 반영한다. */
  readonly axisX: Vector3;
  readonly axisY: Vector3;
  /** 모양 상자 반 폭(미터). */
  readonly halfSize: number;
  /** 카메라를 향하는 정도(0 이면 그리지 않는다). */
  readonly fade: number;
  /** 하이라이트 점의 법선(구를 쓰는 기준) 또는 카메라 뒤쪽 축(화면 기준). */
  readonly normal: Vector3;
}

const WORLD_FRONT = new Vector3(0, 0, 1);
const WORLD_RIGHT = new Vector3(1, 0, 0);
const WORLD_UP = new Vector3(0, 1, 0);

function smoothstep(from: number, to: number, value: number): number {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

/** `vector` 에서 단위 벡터 `axis` 성분을 뺀 단위 벡터. 거의 평행이면 null. */
function perpendicular(vector: Vector3, axis: Vector3): Vector3 | null {
  const result = vector.clone().addScaledVector(axis, -vector.dot(axis));
  return result.lengthSq() < 1e-10 ? null : result.normalize();
}

interface SphereBasis {
  readonly normal: Vector3;
  readonly right: Vector3;
  readonly up: Vector3;
}

/** 구를 쓰는 기준의 기준 법선과 오프셋 축. */
function sphereBasis(mode: Exclude<CharacterEyeHighlightMode, "screen">, eye: CharacterEyeFrame, view: CharacterEyeHighlightView, cornea: Vector3): SphereBasis {
  if (mode === "eye") {
    // 오른쪽 = 위 × 정면. 정면에서 보면 화면 오른쪽이다.
    return { normal: eye.forward.clone(), right: eye.up.clone().cross(eye.forward).normalize(), up: eye.up.clone() };
  }
  if (mode === "world") return { normal: WORLD_FRONT.clone(), right: WORLD_RIGHT.clone(), up: WORLD_UP.clone() };
  const toCamera = view.cameraPosition.clone().sub(cornea);
  const towardCamera = toCamera.lengthSq() > 1e-12 ? toCamera.normalize() : eye.forward.clone();
  const half = view.lightDirection ? view.lightDirection.clone().add(towardCamera) : towardCamera.clone();
  const normal = half.lengthSq() > 1e-10 ? half.normalize() : towardCamera;
  const up = perpendicular(view.cameraUp, normal) ?? view.cameraUp.clone();
  return { normal, right: up.clone().cross(normal).normalize(), up };
}

/** 하이라이트 중심, 그 점의 법선, 카메라를 향하는 정도. */
function anchorOf(
  mode: CharacterEyeHighlightMode,
  spot: CharacterEyeHighlightSpotV3,
  eye: CharacterEyeFrame,
  view: CharacterEyeHighlightView,
): { readonly anchor: Vector3; readonly normal: Vector3; readonly facing: number } {
  if (mode === "screen") {
    const anchor = eye.center.clone()
      .addScaledVector(view.cameraRight, spot.offsetX * eye.radius)
      .addScaledVector(view.cameraUp, spot.offsetY * eye.radius);
    const towardCamera = view.cameraPosition.clone().sub(eye.center).normalize();
    return { anchor, normal: view.cameraBack.clone(), facing: eye.forward.dot(towardCamera) };
  }
  const corneaRadius = eye.radius * CORNEA_RADIUS_FACTOR;
  const cornea = eye.center.clone().addScaledVector(eye.forward, -corneaRadius);
  const basis = sphereBasis(mode, eye, view, cornea);
  const normal = basis.normal.addScaledVector(basis.right, spot.offsetX).addScaledVector(basis.up, spot.offsetY).normalize();
  const towardCamera = view.cameraPosition.clone().sub(cornea).normalize();
  return { anchor: cornea.addScaledVector(normal, corneaRadius), normal, facing: normal.dot(towardCamera) };
}

/** 모양 평면의 위쪽 기준. */
function shapeUpOf(mode: CharacterEyeHighlightMode, eye: CharacterEyeFrame, view: CharacterEyeHighlightView): Vector3 {
  if (mode === "eye") return eye.up;
  return mode === "world" ? WORLD_UP : view.cameraUp;
}

/**
 * 한 눈의 하이라이트 자리. `extent` 는 모양 상자 반 폭(크기 1, 눈동자 반지름 단위)이다.
 * 반환하는 축은 시선(앵커 → 카메라)에 수직이라 모양은 화면에서 찌그러지지 않는다.
 */
export function placeCharacterEyeHighlight(
  mode: CharacterEyeHighlightMode,
  spot: CharacterEyeHighlightSpotV3,
  extent: number,
  eye: CharacterEyeFrame,
  view: CharacterEyeHighlightView,
): CharacterEyeHighlightPlacement {
  const { anchor, normal, facing } = anchorOf(mode, spot, eye, view);
  const toCamera = view.cameraPosition.clone().sub(anchor);
  const sight = toCamera.lengthSq() > 1e-12 ? toCamera.normalize() : eye.forward.clone();
  const upAxis = perpendicular(shapeUpOf(mode, eye, view), sight) ?? perpendicular(view.cameraUp, sight) ?? WORLD_UP.clone();
  const rightAxis = upAxis.clone().cross(sight).normalize();
  const radians = (spot.rotation * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const axisX = rightAxis.clone().multiplyScalar(cos).addScaledVector(upAxis, sin);
  const axisY = upAxis.clone().multiplyScalar(cos).addScaledVector(rightAxis, -sin);
  if (spot.flip) axisX.negate();
  return {
    anchor,
    axisX,
    axisY,
    halfSize: Math.max(1e-6, spot.size * extent * eye.radius),
    fade: smoothstep(FADE_FROM, FADE_TO, facing),
    normal,
  };
}

/** 앵커를 지나 시선에 수직인 평면에서 점 `point` 의 모양 상자 좌표([-1, 1]² 이 상자). 셰이더와 같은 식이다. */
export function characterEyeHighlightBoxCoordinate(placement: CharacterEyeHighlightPlacement, point: Vector3): readonly [number, number] {
  const offset = point.clone().sub(placement.anchor);
  return [offset.dot(placement.axisX) / placement.halfSize, offset.dot(placement.axisY) / placement.halfSize];
}
