/**
 * 3D 구도 선행 배치용 풀프레임(36x24mm) 핀홀 원근 투영 카메라 행렬 · 근평면 클리핑 ·
 * 마네킹 깊이 정렬 뷰파인더 엔진 및 180° 안전 반구 보존 리버스 샷 대칭 전환 솔버.
 */
import type { StoryThreeDBlockingState, StoryThreeDCutawaySurface } from "./story-beat-types";

export interface ProjectedLine2D {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  readonly ghosted: boolean;
  readonly kind: "grid" | "wall" | "ceiling" | "eyeline";
}

export interface ProjectedActorMannequin2D {
  readonly id: "actor-a" | "actor-b";
  readonly tag: "A" | "B";
  readonly labelKo: string;
  readonly depth: number;
  readonly headX: number;
  readonly headY: number;
  readonly headRadiusPx: number;
  readonly neckY: number;
  readonly hipX: number;
  readonly hipY: number;
  readonly footX: number;
  readonly footY: number;
  readonly shoulderHalfWidthPx: number;
  readonly gazeTargetX: number;
  readonly gazeTargetY: number;
}

export interface ProjectedViewfinderScene {
  readonly viewWidth: number;
  readonly viewHeight: number;
  readonly horizonY: number;
  readonly fovHorizontalDeg: number;
  readonly lines: readonly ProjectedLine2D[];
  readonly actorsBackToFront: readonly ProjectedActorMannequin2D[];
}

interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

interface CameraBasis {
  readonly eye: Vec3;
  readonly right: Vec3;
  readonly up: Vec3;
  readonly fwd: Vec3;
  readonly focalPx: number;
  readonly cx: number;
  readonly cy: number;
}

const NEAR_Z = 8;

function sub3(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function dot3(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function cross3(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function norm3(v: Vec3): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

function toCamSpace(world: Vec3, cam: CameraBasis): Vec3 {
  const rel = sub3(world, cam.eye);
  return {
    x: dot3(rel, cam.right),
    y: dot3(rel, cam.up),
    z: dot3(rel, cam.fwd),
  };
}

function projectCamPoint(camPt: Vec3, cam: CameraBasis): { readonly x: number; readonly y: number } {
  const z = Math.max(NEAR_Z, camPt.z);
  return {
    x: Number((cam.cx + (camPt.x / z) * cam.focalPx).toFixed(2)),
    y: Number((cam.cy - (camPt.y / z) * cam.focalPx).toFixed(2)),
  };
}

function clipAndProjectSegment(
  aWorld: Vec3,
  bWorld: Vec3,
  cam: CameraBasis,
  ghosted: boolean,
  kind: ProjectedLine2D["kind"],
): ProjectedLine2D | null {
  let a = toCamSpace(aWorld, cam);
  let b = toCamSpace(bWorld, cam);
  if (a.z < NEAR_Z && b.z < NEAR_Z) return null;
  if (a.z < NEAR_Z) {
    const t = (NEAR_Z - a.z) / Math.max(1e-5, b.z - a.z);
    a = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: NEAR_Z };
  } else if (b.z < NEAR_Z) {
    const t = (NEAR_Z - b.z) / Math.max(1e-5, a.z - b.z);
    b = { x: b.x + (a.x - b.x) * t, y: b.y + (a.y - b.y) * t, z: NEAR_Z };
  }
  const pa = projectCamPoint(a, cam);
  const pb = projectCamPoint(b, cam);
  return { x1: pa.x, y1: pa.y, x2: pb.x, y2: pb.y, ghosted, kind };
}

/**
 * 3D 블로킹 상태(인물 A·B 위치, 초점거리 24~85mm, 방위각, 고도각, 실내 방/컷어웨이)를
 * 실제 풀프레임 핀홀 원근 카메라 뷰파인더 2D 투영 장면으로 변환한다.
 */
export function projectThreeDBlockingViewfinder(
  state: StoryThreeDBlockingState,
  viewWidth = 240,
  viewHeight = 160,
): ProjectedViewfinderScene {
  const [actorA, actorB] = state.actors;
  const midX = (actorA.x + actorB.x) * 0.5;
  const midZ = (actorA.z + actorB.z) * 0.5;
  const lookTarget: Vec3 = { x: midX, y: 48, z: midZ };

  const azRad = (state.cameraAzimuthDeg * Math.PI) / 180;
  const elRad = (Math.max(-28, Math.min(58, state.cameraElevationDeg)) * Math.PI) / 180;
  const orbitRadius = 112;
  const eye: Vec3 = {
    x: midX + Math.sin(azRad) * Math.cos(elRad) * orbitRadius,
    y: Math.max(6, 48 + Math.sin(elRad) * orbitRadius),
    z: midZ + Math.cos(azRad) * Math.cos(elRad) * orbitRadius,
  };

  const fwd = norm3(sub3(lookTarget, eye));
  const worldUp: Vec3 = { x: 0, y: 1, z: 0 };
  const rightRaw = cross3(fwd, worldUp);
  const right = Math.hypot(rightRaw.x, rightRaw.y, rightRaw.z) < 1e-4 ? { x: 1, y: 0, z: 0 } : norm3(rightRaw);
  const up = norm3(cross3(right, fwd));

  const safeFocalMm = Math.max(18, Math.min(120, state.focalLengthMm));
  const focalPx = (viewWidth / 36) * safeFocalMm;
  const fovHorizontalDeg = Number(((2 * Math.atan(18 / safeFocalMm) * 180) / Math.PI).toFixed(1));
  const cam: CameraBasis = {
    eye,
    right,
    up,
    fwd,
    focalPx,
    cx: viewWidth * 0.5,
    cy: viewHeight * 0.5,
  };

  // 무한 원점 수평선 Y 좌표 추정
  const farHorizon = toCamSpace({ x: eye.x + fwd.x * 2000, y: eye.y, z: eye.z + fwd.z * 2000 }, cam);
  const horizonY = Math.max(8, Math.min(viewHeight - 8, projectCamPoint(farHorizon, cam).y));

  const lines: ProjectedLine2D[] = [];
  const pushSeg = (a: Vec3, b: Vec3, ghosted: boolean, kind: ProjectedLine2D["kind"]) => {
    const seg = clipAndProjectSegment(a, b, cam, ghosted, kind);
    if (seg) lines.push(seg);
  };

  // 바닥 원근 그리드 (Y = 0)
  for (let gx = 40; gx <= 320; gx += 56) {
    pushSeg({ x: gx, y: 0, z: 16 }, { x: gx, y: 0, z: 164 }, false, "grid");
  }
  for (let gz = 24; gz <= 160; gz += 34) {
    pushSeg({ x: 32, y: 0, z: gz }, { x: 328, y: 0, z: gz }, false, "grid");
  }

  // 실내 방 와이어프레임 (컷어웨이된 벽·천장은 점선 고스트로 표시해 카메라 투과 시야 확인)
  const roomPreset = state.roomPreset ?? "none";
  const hidden = new Set<StoryThreeDCutawaySurface>(state.hiddenSurfaces ?? []);
  if (roomPreset !== "none") {
    const rx0 = roomPreset === "corridor" ? 46 : 34;
    const rz0 = roomPreset === "corridor" ? 44 : 20;
    const rx1 = rx0 + (roomPreset === "corridor" ? 268 : 292);
    const rz1 = rz0 + (roomPreset === "corridor" ? 92 : 140);
    const ceilY = roomPreset === "corridor" ? 96 : 108;

    const wallFaces: readonly {
      readonly surface: StoryThreeDCutawaySurface;
      readonly p0: Vec3;
      readonly p1: Vec3;
    }[] = [
      { surface: "north", p0: { x: rx0, y: 0, z: rz0 }, p1: { x: rx1, y: 0, z: rz0 } },
      { surface: "south", p0: { x: rx0, y: 0, z: rz1 }, p1: { x: rx1, y: 0, z: rz1 } },
      { surface: "west", p0: { x: rx0, y: 0, z: rz0 }, p1: { x: rx0, y: 0, z: rz1 } },
      { surface: "east", p0: { x: rx1, y: 0, z: rz0 }, p1: { x: rx1, y: 0, z: rz1 } },
    ];
    for (const wf of wallFaces) {
      const isHidden = hidden.has(wf.surface);
      pushSeg(wf.p0, wf.p1, isHidden, "wall");
      pushSeg({ ...wf.p0, y: ceilY }, { ...wf.p1, y: ceilY }, isHidden || hidden.has("ceiling"), "ceiling");
      pushSeg(wf.p0, { ...wf.p0, y: ceilY }, isHidden, "wall");
    }
  }

  // 두 인물 간 3D 시선(Eyeline) 연결 광선
  pushSeg({ x: actorA.x, y: 60, z: actorA.z }, { x: actorB.x, y: 60, z: actorB.z }, false, "eyeline");

  // 마네킹 A · B 투영 및 깊이 정렬(뒤->앞 페인터 순서)
  const rawActors: ProjectedActorMannequin2D[] = (
    [
      { actor: actorA, other: actorB, tag: "A" as const },
      { actor: actorB, other: actorA, tag: "B" as const },
    ]
  )
    .map(({ actor, other, tag }) => {
      const headCam = toCamSpace({ x: actor.x, y: 60, z: actor.z }, cam);
      if (headCam.z < NEAR_Z * 0.8) return null;
      const head2d = projectCamPoint(headCam, cam);
      const neck2d = projectCamPoint(toCamSpace({ x: actor.x, y: 50, z: actor.z }, cam), cam);
      const hip2d = projectCamPoint(toCamSpace({ x: actor.x, y: 29, z: actor.z }, cam), cam);
      const foot2d = projectCamPoint(toCamSpace({ x: actor.x, y: 0, z: actor.z }, cam), cam);
      const gazeDir = norm3({ x: other.x - actor.x, y: 0, z: other.z - actor.z });
      const gazeTip = projectCamPoint(
        toCamSpace({ x: actor.x + gazeDir.x * 18, y: 60, z: actor.z + gazeDir.z * 18 }, cam),
        cam,
      );
      const headRadiusPx = Math.max(4, Math.min(96, (7.6 / Math.max(NEAR_Z, headCam.z)) * focalPx));
      return {
        id: actor.id,
        tag,
        labelKo: actor.labelKo,
        depth: Number(headCam.z.toFixed(2)),
        headX: head2d.x,
        headY: head2d.y,
        headRadiusPx: Number(headRadiusPx.toFixed(2)),
        neckY: neck2d.y,
        hipX: hip2d.x,
        hipY: hip2d.y,
        footX: foot2d.x,
        footY: foot2d.y,
        shoulderHalfWidthPx: Number((headRadiusPx * 1.45).toFixed(2)),
        gazeTargetX: gazeTip.x,
        gazeTargetY: gazeTip.y,
      };
    })
    .filter((item): item is ProjectedActorMannequin2D => item !== null)
    .sort((a, b) => b.depth - a.depth);

  return {
    viewWidth,
    viewHeight,
    horizonY: Number(horizonY.toFixed(1)),
    fovHorizontalDeg,
    lines,
    actorsBackToFront: rawActors,
  };
}

/**
 * 180° 대화 축(AB 직선)을 절대 넘지 않는 같은 안전 반구 안에서
 * 수직 이등분선을 기준으로 카메라 방위각을 대칭 반사(Over-the-Shoulder A <-> B 리버스 샷)시킨다.
 */
export function reflectSafeReverseShotBlocking(state: StoryThreeDBlockingState): StoryThreeDBlockingState {
  const [actorA, actorB] = state.actors;
  const dx = actorB.x - actorA.x;
  const dz = actorB.z - actorA.z;
  const len = Math.hypot(dx, dz);
  if (len < 1e-3) {
    return { ...state, cameraAzimuthDeg: -state.cameraAzimuthDeg };
  }
  const ux = dx / len;
  const uz = dz / len;
  // AB에 수직인 반구 법선 벡터 n = (-uz, ux)
  const nx = -uz;
  const nz = ux;

  const rad = (state.cameraAzimuthDeg * Math.PI) / 180;
  const vx = Math.sin(rad);
  const vz = Math.cos(rad);

  const alongAxis = vx * ux + vz * uz;
  let acrossAxis = vx * nx + vz * nz;
  if (Math.abs(acrossAxis) < 0.18) {
    acrossAxis = acrossAxis >= 0 ? 0.35 : -0.35;
  }

  // AB 축 방향 성분만 부호 반전(-alongAxis), 수직 반구 성분(acrossAxis)은 동일 부호 유지 -> 180° 축 교차 0건 보장!
  const rx = -alongAxis * ux + acrossAxis * nx;
  const rz = -alongAxis * uz + acrossAxis * nz;
  const nextDeg = Math.max(-160, Math.min(160, Math.round((Math.atan2(rx, rz) * 180) / Math.PI)));

  return {
    ...state,
    cameraAzimuthDeg: nextDeg,
  };
}
