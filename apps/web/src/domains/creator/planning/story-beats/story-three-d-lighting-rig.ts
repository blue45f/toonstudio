/**
 * 3D 블로킹 무대용 주광원(Key Light) 태양 경로·바닥 투영 그림자(Planar Ground Cast-Shadow) 솔버 및
 * 고전 시네마토그래피 명암비(렘브란트 사광 · 역광 림라이트 · 스플릿 측면광 · 소프트 정면광) 진단기.
 */
import type { PlotrLightingMoodId, StoryThreeDBlockingState } from "./story-beat-types";

export type CinematographicLightingPattern =
  | "rembrandt"
  | "rim-backlight"
  | "split-chiaroscuro"
  | "soft-frontal";

export const LIGHTING_PATTERN_LABELS_KO: Readonly<Record<CinematographicLightingPattern, string>> =
  Object.freeze({
    rembrandt: "렘브란트 45° 입체 사광",
    "rim-backlight": "역광 실루엣 · 림라이트",
    "split-chiaroscuro": "측면 스플릿 키아로스쿠로",
    "soft-frontal": "소프트 정면 주광",
  });

export interface ProjectedActorShadow2D {
  readonly actorId: "actor-a" | "actor-b";
  readonly footX: number;
  readonly footY: number;
  readonly tipX: number;
  readonly tipY: number;
  readonly spreadPx: number;
}

export interface SolvedThreeDLightingRig {
  readonly pattern: CinematographicLightingPattern;
  readonly patternLabelKo: string;
  readonly lightAzimuthDeg: number;
  readonly lightElevationDeg: number;
  readonly litFaceRatio: number;
  readonly cameraLightAngleDeg: number;
  readonly shadows: readonly ProjectedActorShadow2D[];
}

interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

function norm3(v: Vec3): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

function cross3(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function dot3(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

const MOOD_LIGHT_VECTORS: Readonly<
  Record<PlotrLightingMoodId, { readonly azimuthDeg: number; readonly elevationDeg: number }>
> = Object.freeze({
  sunny: Object.freeze({ azimuthDeg: 38, elevationDeg: 52 }),
  sunset: Object.freeze({ azimuthDeg: -68, elevationDeg: 17 }),
  rain: Object.freeze({ azimuthDeg: 14, elevationDeg: 62 }),
  "neon-night": Object.freeze({ azimuthDeg: 148, elevationDeg: 22 }),
});

/**
 * 3D 블로킹 상태와 조명 무드로부터 카메라-광원 위상각, 명암 패턴, 바닥(`Y = 0`) 투영 그림자 좌표를 계산한다.
 */
export function solveThreeDStageLightingRig(
  state: StoryThreeDBlockingState,
  lightingMood: PlotrLightingMoodId = "sunset",
  viewWidth = 240,
  viewHeight = 160,
): SolvedThreeDLightingRig {
  const preset = MOOD_LIGHT_VECTORS[lightingMood];
  const lightAzimuthDeg = preset.azimuthDeg;
  const lightElevationDeg = preset.elevationDeg;

  const [actorA, actorB] = state.actors;
  const midX = (actorA.x + actorB.x) * 0.5;
  const midZ = (actorA.z + actorB.z) * 0.5;
  const lookTarget: Vec3 = { x: midX, y: 48, z: midZ };

  const camAzRad = (state.cameraAzimuthDeg * Math.PI) / 180;
  const camElRad = (Math.max(-28, Math.min(58, state.cameraElevationDeg)) * Math.PI) / 180;
  const orbitRadius = 112;
  const eye: Vec3 = {
    x: midX + Math.sin(camAzRad) * Math.cos(camElRad) * orbitRadius,
    y: Math.max(6, 48 + Math.sin(camElRad) * orbitRadius),
    z: midZ + Math.cos(camAzRad) * Math.cos(camElRad) * orbitRadius,
  };

  const fwd = norm3({
    x: lookTarget.x - eye.x,
    y: lookTarget.y - eye.y,
    z: lookTarget.z - eye.z,
  });
  const rightRaw = cross3(fwd, { x: 0, y: 1, z: 0 });
  const right =
    Math.hypot(rightRaw.x, rightRaw.y, rightRaw.z) < 1e-4 ? { x: 1, y: 0, z: 0 } : norm3(rightRaw);
  const up = norm3(cross3(right, fwd));

  // 피사체에서 광원을 향하는 단위벡터 toLight
  const lAzRad = (lightAzimuthDeg * Math.PI) / 180;
  const lElRad = (Math.max(8, lightElevationDeg) * Math.PI) / 180;
  const toLight = norm3({
    x: Math.sin(lAzRad) * Math.cos(lElRad),
    y: Math.sin(lElRad),
    z: Math.cos(lAzRad) * Math.cos(lElRad),
  });

  // 피사체에서 카메라를 향하는 수평 단위벡터 toCamXZ
  const toCamXZ = norm3({ x: -fwd.x, y: 0, z: -fwd.z });
  const toLightXZ = norm3({ x: toLight.x, y: 0, z: toLight.z });
  const cosPhase = Math.max(-1, Math.min(1, toCamXZ.x * toLightXZ.x + toCamXZ.z * toLightXZ.z));
  const cameraLightAngleDeg = Math.round((Math.acos(cosPhase) * 180) / Math.PI);
  const litFaceRatio = Number((0.5 * (1 + cosPhase)).toFixed(2));

  const pattern: CinematographicLightingPattern =
    cameraLightAngleDeg >= 130
      ? "rim-backlight"
      : cameraLightAngleDeg >= 78
        ? "split-chiaroscuro"
        : cameraLightAngleDeg >= 28
          ? "rembrandt"
          : "soft-frontal";

  const safeFocalMm = Math.max(18, Math.min(120, state.focalLengthMm));
  const focalPx = (viewWidth / 36) * safeFocalMm;
  const cx = viewWidth * 0.5;
  const cy = viewHeight * 0.5;
  const nearZ = 8;

  const toCam = (pt: Vec3): Vec3 => {
    const rel = { x: pt.x - eye.x, y: pt.y - eye.y, z: pt.z - eye.z };
    return { x: dot3(rel, right), y: dot3(rel, up), z: dot3(rel, fwd) };
  };
  const projCam = (c: Vec3): { readonly x: number; readonly y: number } => ({
    x: Number((cx + (c.x / Math.max(nearZ, c.z)) * focalPx).toFixed(2)),
    y: Number((cy - (c.y / Math.max(nearZ, c.z)) * focalPx).toFixed(2)),
  });

  // 머리 꼭대기(Y = 66)에서 바닥(Y = 0)으로 떨어지는 평면 그림자 선분(근평면 z = nearZ 클리핑 포함)
  const shadowScale = 66 / Math.max(0.18, toLight.y);
  const shadows: ProjectedActorShadow2D[] = [];
  for (const actor of state.actors) {
    let cFoot = toCam({ x: actor.x, y: 0, z: actor.z });
    let cTip = toCam({
      x: actor.x - toLight.x * shadowScale,
      y: 0,
      z: actor.z - toLight.z * shadowScale,
    });
    if (cFoot.z < nearZ && cTip.z < nearZ) continue;
    const baseDepth = Math.max(nearZ, cFoot.z);
    if (cFoot.z < nearZ) {
      const t = (nearZ - cFoot.z) / Math.max(1e-5, cTip.z - cFoot.z);
      cFoot = { x: cFoot.x + (cTip.x - cFoot.x) * t, y: cFoot.y + (cTip.y - cFoot.y) * t, z: nearZ };
    } else if (cTip.z < nearZ) {
      const t = (nearZ - cTip.z) / Math.max(1e-5, cFoot.z - cTip.z);
      cTip = { x: cTip.x + (cFoot.x - cTip.x) * t, y: cTip.y + (cFoot.y - cTip.y) * t, z: nearZ };
    }
    const footProj = projCam(cFoot);
    const tipProj = projCam(cTip);
    const spreadPx = Number(Math.max(3.5, Math.min(18, (8.5 / baseDepth) * focalPx)).toFixed(2));
    shadows.push({
      actorId: actor.id,
      footX: footProj.x,
      footY: footProj.y,
      tipX: tipProj.x,
      tipY: tipProj.y,
      spreadPx,
    });
  }

  return {
    pattern,
    patternLabelKo: LIGHTING_PATTERN_LABELS_KO[pattern],
    lightAzimuthDeg,
    lightElevationDeg,
    litFaceRatio,
    cameraLightAngleDeg,
    shadows,
  };
}
