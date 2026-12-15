/**
 * 백플레이트 투시 결과를 셰이퍼 카메라 설정에 적용하고, 발 위치 클릭을 바닥 평면 교차로 바꾼다.
 *
 * 카메라 설정은 뷰포트 API(`readCamera` / `restoreCamera`)의 저장 형식을 그대로 쓴다. 요(수평 방향)·
 * 궤도 중심·거리는 지금 값을 유지하고 화각·피치·롤만 바꾼다. 롤은 `up` 벡터를 시선축으로 돌려 표현한다.
 */
import type { BackplatePoint, BackplateSurfaceSize } from "./backplate-perspective";
import type { StudioVrmCameraSettings } from "../../vrm/studio-vrm-scene-document";

type Vec3 = readonly [number, number, number];

const DEG = Math.PI / 180;

function sub(a: Vec3, b: Vec3): Vec3 { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function add(a: Vec3, b: Vec3): Vec3 { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
function scale(a: Vec3, s: number): Vec3 { return [a[0] * s, a[1] * s, a[2] * s]; }
function dot(a: Vec3, b: Vec3): number { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function length(a: Vec3): number { return Math.hypot(a[0], a[1], a[2]); }
function normalize(a: Vec3): Vec3 {
  const l = length(a);
  return l > 0 ? scale(a, 1 / l) : [0, 0, 0];
}

/** 시선 방향과 롤로 카메라 기저(오른쪽·위)를 만든다. 롤 0 이면 위는 월드 y 쪽이다. */
export function backplateCameraBasis(forward: Vec3, rollDeg: number): { readonly right: Vec3; readonly up: Vec3 } {
  const right0 = normalize(cross(forward, [0, 1, 0]));
  const up0 = cross(right0, forward);
  const roll = rollDeg * DEG;
  const up = normalize(sub(scale(up0, Math.cos(roll)), scale(right0, Math.sin(roll))));
  const right = normalize(cross(forward, up));
  return { right, up };
}

/** 지금 카메라의 화면 기준 피치·롤(도). 시험과 결과 표시에 쓴다. */
export function readBackplateCameraAngles(settings: StudioVrmCameraSettings): { pitchDeg: number; rollDeg: number } {
  const forward = normalize(sub(settings.target, settings.position));
  const pitchDeg = Math.asin(Math.max(-1, Math.min(1, forward[1]))) / DEG;
  const right0 = normalize(cross(forward, [0, 1, 0]));
  const up0 = cross(right0, forward);
  const upInput = normalize(settings.up as Vec3);
  // lookAt 은 시선에 수직인 성분만 쓴다.
  const up = normalize(sub(upInput, scale(forward, dot(upInput, forward))));
  const rollDeg = Math.atan2(-dot(up, right0), dot(up, up0)) / DEG;
  return { pitchDeg, rollDeg };
}

/** 투시 결과(화각·피치·롤)를 지금 카메라의 요·궤도 중심·거리 위에 얹는다. */
export function applyBackplatePerspectiveToCamera(
  current: StudioVrmCameraSettings,
  solve: { readonly fovDeg: number; readonly pitchDeg: number; readonly rollDeg: number },
): StudioVrmCameraSettings {
  const offset = sub(current.position, current.target);
  const distance = length(offset) || 2.5;
  const currentForward = normalize(sub(current.target, current.position));
  let horizontal: Vec3 = [currentForward[0], 0, currentForward[2]];
  if (length(horizontal) < 1e-6) horizontal = [0, 0, -1];
  horizontal = normalize(horizontal);
  const pitch = Math.max(-85, Math.min(85, solve.pitchDeg)) * DEG;
  const forward: Vec3 = [horizontal[0] * Math.cos(pitch), Math.sin(pitch), horizontal[2] * Math.cos(pitch)];
  const { up } = backplateCameraBasis(forward, solve.rollDeg);
  const position = sub(current.target, scale(forward, distance));
  return {
    ...current,
    position: [position[0], position[1], position[2]],
    up: [up[0], up[1], up[2]],
    fovDegrees: solve.fovDeg,
  };
}

export type BackplateGroundPlacement =
  | { readonly ok: true; readonly camera: StudioVrmCameraSettings; readonly hit: Vec3 }
  | { readonly ok: false; readonly message: string };

/** 화면 점(왼쪽 위 원점 CSS 픽셀)을 지나는 시선 광선. */
export function backplateViewRay(
  camera: StudioVrmCameraSettings,
  size: BackplateSurfaceSize,
  point: BackplatePoint,
): { readonly origin: Vec3; readonly direction: Vec3 } {
  const forward = normalize(sub(camera.target, camera.position));
  const upInput = normalize(camera.up as Vec3);
  const right = normalize(cross(forward, upInput));
  const up = cross(right, forward);
  const focal = size.height / 2 / Math.tan((camera.fovDegrees * DEG) / 2);
  const x = point.x - size.width / 2;
  const y = size.height / 2 - point.y;
  const direction = normalize(add(add(scale(forward, focal), scale(right, x)), scale(up, y)));
  return { origin: camera.position, direction };
}

/**
 * 발 위치 클릭: 광선을 캐릭터 발 높이의 수평면과 교차시키고, 교차점에 캐릭터가 서 보이도록 카메라와
 * 궤도 중심을 함께 수평 이동한다. 장면의 캐릭터 문서(위치·포즈)는 바꾸지 않는다.
 */
export function placeBackplateCharacterOnGround(input: {
  readonly camera: StudioVrmCameraSettings;
  readonly size: BackplateSurfaceSize;
  readonly point: BackplatePoint;
  /** 캐릭터 루트의 월드 위치(발 높이 = y). */
  readonly characterRoot: Vec3;
}): BackplateGroundPlacement {
  const { camera, size, point, characterRoot } = input;
  if (!(size.width > 0 && size.height > 0)) return { ok: false, message: "화면 크기를 읽지 못했어요." };
  const ray = backplateViewRay(camera, size, point);
  const height = characterRoot[1] - ray.origin[1];
  if (Math.abs(ray.direction[1]) < 1e-6 || height / ray.direction[1] <= 0) {
    return { ok: false, message: "바닥이 보이지 않는 곳이에요. 수평선 아래의 발 위치를 눌러 주세요." };
  }
  const t = height / ray.direction[1];
  const hit = add(ray.origin, scale(ray.direction, t));
  if (t > 500) return { ok: false, message: "수평선에 너무 가까워요. 조금 더 아래를 눌러 주세요." };
  const delta: Vec3 = [characterRoot[0] - hit[0], 0, characterRoot[2] - hit[2]];
  const position = add(camera.position, delta);
  const target = add(camera.target, delta);
  return {
    ok: true,
    hit,
    camera: {
      ...camera,
      position: [position[0], position[1], position[2]],
      target: [target[0], target[1], target[2]],
    },
  };
}
