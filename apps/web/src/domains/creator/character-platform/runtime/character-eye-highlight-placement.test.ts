/**
 * 눈 하이라이트 위치 기준 4종(G10)의 정의를 벡터로 확인한다: 눈에 고정은 눈과 함께 돌고, 화면 기준은 고개를 돌려도
 * 화면에서 각막 중심과의 상대 위치가 같고, 조명 기준은 법선이 normalize(L + V) 이고, 공간 기준은 장면 정면을 본다.
 */
import { Euler, Matrix4, Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";

import { DEFAULT_CHARACTER_EYE_HIGHLIGHT_SPOT, type CharacterEyeHighlightMode } from "../../contracts/character-document-v3/character-eye-highlight";

import {
  CORNEA_RADIUS_FACTOR,
  characterEyeHighlightBoxCoordinate,
  placeCharacterEyeHighlight,
  type CharacterEyeFrame,
  type CharacterEyeHighlightView,
} from "./character-eye-highlight-placement";

const RADIUS = 0.012;
const CENTER = new Vector3(0.04, 1.45, 0.08);

/** 머리를 `yaw`(도)만큼 돌린 눈. 눈 중심은 머리 원점(0, 1.4, 0) 둘레로 돈다. */
function eyeAt(yaw: number, pitch = 0): CharacterEyeFrame {
  const rotation = new Quaternion().setFromEuler(new Euler((pitch * Math.PI) / 180, (yaw * Math.PI) / 180, 0, "YXZ"));
  const origin = new Vector3(0, 1.4, 0);
  return {
    center: CENTER.clone().sub(origin).applyQuaternion(rotation).add(origin),
    forward: new Vector3(0, 0, 1).applyQuaternion(rotation),
    up: new Vector3(0, 1, 0).applyQuaternion(rotation),
    radius: RADIUS,
  };
}

function viewFrom(position: Vector3, light: Vector3 | null = null): CharacterEyeHighlightView {
  const look = new Matrix4().lookAt(position, new Vector3(0, 1.45, 0), new Vector3(0, 1, 0));
  return {
    cameraPosition: position,
    cameraRight: new Vector3().setFromMatrixColumn(look, 0).normalize(),
    cameraUp: new Vector3().setFromMatrixColumn(look, 1).normalize(),
    cameraBack: new Vector3().setFromMatrixColumn(look, 2).normalize(),
    lightDirection: light ? light.clone().normalize() : null,
  };
}

const FRONT = viewFrom(new Vector3(0, 1.45, 1.2));
const spot = (patch: Partial<typeof DEFAULT_CHARACTER_EYE_HIGHLIGHT_SPOT> = {}) => ({ ...DEFAULT_CHARACTER_EYE_HIGHLIGHT_SPOT, ...patch });
const cornea = (eye: CharacterEyeFrame) => eye.center.clone().addScaledVector(eye.forward, -eye.radius * CORNEA_RADIUS_FACTOR);

/** 카메라 오른쪽 · 위 축에 투영한, 각막 중심에서 앵커까지의 화면 오프셋(눈동자 반지름 단위). */
function screenOffset(mode: CharacterEyeHighlightMode, eye: CharacterEyeFrame, view = FRONT, patch = {}): readonly [number, number] {
  const placement = placeCharacterEyeHighlight(mode, spot(patch), 1, eye, view);
  const delta = placement.anchor.clone().sub(cornea(eye));
  return [delta.dot(view.cameraRight) / RADIUS, delta.dot(view.cameraUp) / RADIUS];
}

describe("눈 하이라이트 위치 기준", () => {
  it("화면 기준: 고개를 돌려도 눈동자 중심에서 카메라 오른쪽 · 위 축으로 잰 자리가 오프셋 그대로이고, 등지면 사라진다", () => {
    for (const yaw of [0, -35, -15, 20, 40]) {
      const eye = eyeAt(yaw, 10);
      const placement = placeCharacterEyeHighlight("screen", spot(), 1, eye, FRONT);
      const delta = placement.anchor.clone().sub(eye.center);
      expect(delta.dot(FRONT.cameraRight) / RADIUS).toBeCloseTo(-0.3, 9);
      expect(delta.dot(FRONT.cameraUp) / RADIUS).toBeCloseTo(0.35, 9);
      expect(placement.fade).toBe(1);
    }
    expect(placeCharacterEyeHighlight("screen", spot(), 1, eyeAt(180), FRONT).fade).toBe(0);
  });

  it("눈에 고정: 눈이 돌면 하이라이트가 각막 위에서 함께 돈다", () => {
    for (const yaw of [0, 25, -30]) {
      const eye = eyeAt(yaw);
      const placement = placeCharacterEyeHighlight("eye", spot({ offsetX: 0, offsetY: 0 }), 1, eye, FRONT);
      expect(placement.normal.dot(eye.forward)).toBeCloseTo(1, 6);
      expect(placement.anchor.distanceTo(eye.center)).toBeLessThan(1e-9);
    }
    // 같은 오프셋은 눈의 오른쪽 · 위 축을 따른다: 고개를 돌리면 화면 위치가 바뀐다.
    expect(screenOffset("eye", eyeAt(30))[0]).not.toBeCloseTo(screenOffset("eye", eyeAt(0))[0], 1);
  });

  it("조명 기준: 오프셋 0 의 법선은 normalize(L + V) 이고, 조명을 옮기면 하이라이트가 따라간다", () => {
    const eye = eyeAt(0);
    const light = new Vector3(1, 1, 1);
    const view = viewFrom(new Vector3(0, 1.45, 1.2), light);
    const placement = placeCharacterEyeHighlight("light", spot({ offsetX: 0, offsetY: 0 }), 1, eye, view);
    const toCamera = view.cameraPosition.clone().sub(cornea(eye)).normalize();
    const expected = light.clone().normalize().add(toCamera).normalize();
    expect(placement.normal.distanceTo(expected)).toBeLessThan(1e-9);
    expect(placement.anchor.distanceTo(cornea(eye).addScaledVector(expected, RADIUS * CORNEA_RADIUS_FACTOR))).toBeLessThan(1e-9);
    const right = screenOffset("light", eye, viewFrom(new Vector3(0, 1.45, 1.2), new Vector3(1, 0.4, 1)), { offsetX: 0, offsetY: 0 });
    const left = screenOffset("light", eye, viewFrom(new Vector3(0, 1.45, 1.2), new Vector3(-1, 0.4, 1)), { offsetX: 0, offsetY: 0 });
    expect(right[0]).toBeGreaterThan(0.3);
    expect(left[0]).toBeLessThan(-0.3);
    // 조명이 없으면 카메라 방향(화면 기준과 같은 점)으로 대신 놓는다.
    const fallback = placeCharacterEyeHighlight("light", spot({ offsetX: 0, offsetY: 0 }), 1, eye, FRONT);
    expect(fallback.normal.distanceTo(toCamera)).toBeLessThan(1e-9);
  });

  it("공간 기준: 고개를 돌려도 장면의 정면(+Z)을 보고, 정면에서 멀어지면 사라진다", () => {
    for (const yaw of [0, 30]) {
      const placement = placeCharacterEyeHighlight("world", spot({ offsetX: 0, offsetY: 0 }), 1, eyeAt(yaw), FRONT);
      expect(placement.normal.distanceTo(new Vector3(0, 0, 1))).toBeLessThan(1e-9);
    }
    const behind = placeCharacterEyeHighlight("world", spot({ offsetX: 0, offsetY: 0 }), 1, eyeAt(0), viewFrom(new Vector3(0, 1.45, -1.2)));
    expect(behind.fade).toBe(0);
    expect(placeCharacterEyeHighlight("world", spot(), 1, eyeAt(0), FRONT).fade).toBe(1);
  });

  it("모양 축은 시선에 수직이고 크기 · 회전 · 뒤집기를 반영한다", () => {
    const eye = eyeAt(15);
    const base = placeCharacterEyeHighlight("screen", spot({ size: 2 }), 1.1, eye, FRONT);
    const sight = FRONT.cameraPosition.clone().sub(base.anchor).normalize();
    expect(Math.abs(base.axisX.dot(sight))).toBeLessThan(1e-9);
    expect(Math.abs(base.axisY.dot(sight))).toBeLessThan(1e-9);
    expect(base.halfSize).toBeCloseTo(2 * 1.1 * RADIUS, 12);
    expect(characterEyeHighlightBoxCoordinate(base, base.anchor)).toEqual([0, 0]);
    const corner = characterEyeHighlightBoxCoordinate(base, base.anchor.clone().addScaledVector(base.axisX, base.halfSize));
    expect(corner[0]).toBeCloseTo(1, 9);
    const turned = placeCharacterEyeHighlight("screen", spot({ size: 2, rotation: 90 }), 1.1, eye, FRONT);
    expect(turned.axisX.distanceTo(base.axisY)).toBeLessThan(1e-9);
    const flipped = placeCharacterEyeHighlight("screen", spot({ size: 2, flip: true }), 1.1, eye, FRONT);
    expect(flipped.axisX.distanceTo(base.axisX.clone().negate())).toBeLessThan(1e-9);
  });
});
