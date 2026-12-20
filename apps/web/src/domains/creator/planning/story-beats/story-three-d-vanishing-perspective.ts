/**
 * 3D 블로킹 핀홀 카메라 행렬 기반 건축 소실점(Vanishing Point · 1점/2점/3점 투시 자동 분류) 솔버 및
 * Liang-Barsky 클리핑 방사형 투시 자(Perspective Ruler Fan Rays) SVG 가이드 생성기.
 *
 * - 월드 직교 3축(X · Z · Y)의 무한원점 사영 교점을 해석적으로 계산하고,
 *   이미지 평면과 거의 평행한 축(|d_z| <= 0.055)은 이상적 평행 투시선으로 무특이점 처리한다.
 */
import type { StoryThreeDBlockingState } from "./story-beat-types";

export type PerspectivePointMode = "one-point" | "two-point" | "three-point";

export const PERSPECTIVE_MODE_LABELS_KO: Readonly<Record<PerspectivePointMode, string>> =
  Object.freeze({
    "one-point": "1점 투시 (정면 집중)",
    "two-point": "2점 투시 (입체 공간)",
    "three-point": "3점 투시 (하이·로우 역동)",
  });

export type PerspectiveAxisId = "x" | "z" | "y";

export interface VanishingPointSolution {
  readonly axis: PerspectiveAxisId;
  readonly labelKo: string;
  readonly isInfinite: boolean;
  /** 유한 소실점일 때 뷰파인더 좌표계 상의 위치(px). 무한원점이면 null. */
  readonly x: number | null;
  readonly y: number | null;
  /** 이미지 평면에서의 평행 방향 단위벡터(무한 소실점일 때 사용). */
  readonly dirX: number;
  readonly dirY: number;
  readonly inFrame: boolean;
  readonly obliqueness: number;
}

export interface PerspectiveRulerRay2D {
  readonly axis: PerspectiveAxisId;
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}

export interface SolvedPerspectiveRuler {
  readonly mode: PerspectivePointMode;
  readonly modeLabelKo: string;
  readonly viewWidth: number;
  readonly viewHeight: number;
  readonly horizonY: number;
  readonly vanishingPoints: readonly [
    VanishingPointSolution,
    VanishingPointSolution,
    VanishingPointSolution,
  ];
  readonly rulerRays: readonly PerspectiveRulerRay2D[];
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

/** Liang-Barsky 알고리즘으로 직선 `P + t * D` (`t in [tMin, tMax]`)를 `[0..w] x [0..h]` 사각형에 클리핑한다. */
function clipRayToViewport(
  px: number,
  py: number,
  dx: number,
  dy: number,
  tMinInit: number,
  tMaxInit: number,
  w: number,
  h: number,
): { readonly x1: number; readonly y1: number; readonly x2: number; readonly y2: number } | null {
  let t0 = tMinInit;
  let t1 = tMaxInit;
  const pArr = [-dx, dx, -dy, dy];
  const qArr = [px, w - px, py, h - py];

  for (let i = 0; i < 4; i += 1) {
    const p = pArr[i]!;
    const q = qArr[i]!;
    if (Math.abs(p) < 1e-7) {
      if (q < 0) return null;
    } else {
      const r = q / p;
      if (p < 0) {
        if (r > t1) return null;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return null;
        if (r < t1) t1 = r;
      }
    }
  }
  if (t1 - t0 < 1e-3) return null;
  return {
    x1: Number((px + dx * t0).toFixed(2)),
    y1: Number((py + dy * t0).toFixed(2)),
    x2: Number((px + dx * t1).toFixed(2)),
    y2: Number((py + dy * t1).toFixed(2)),
  };
}

/**
 * 현재 3D 블로킹 카메라의 X/Z/Y 3축 소실점과 1·2·3점 투시 모드, 뷰포트 클리핑 투시 자 광선을 계산한다.
 */
export function solveThreeDVanishingPerspective(
  state: StoryThreeDBlockingState,
  viewWidth = 240,
  viewHeight = 160,
): SolvedPerspectiveRuler {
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

  const fwd = norm3({
    x: lookTarget.x - eye.x,
    y: lookTarget.y - eye.y,
    z: lookTarget.z - eye.z,
  });
  const worldUp: Vec3 = { x: 0, y: 1, z: 0 };
  const rightRaw = cross3(fwd, worldUp);
  const right =
    Math.hypot(rightRaw.x, rightRaw.y, rightRaw.z) < 1e-4 ? { x: 1, y: 0, z: 0 } : norm3(rightRaw);
  const up = norm3(cross3(right, fwd));

  const safeFocalMm = Math.max(18, Math.min(120, state.focalLengthMm));
  const focalPx = (viewWidth / 36) * safeFocalMm;
  const cx = viewWidth * 0.5;
  const cy = viewHeight * 0.5;

  // 수평면 무한원점 Y 좌표
  const horizFwd: Vec3 = norm3({ x: fwd.x, y: 0, z: Math.abs(fwd.z) < 1e-4 && Math.abs(fwd.x) < 1e-4 ? 1 : fwd.z });
  const hz = Math.max(0.08, dot3(horizFwd, fwd));
  const hy = dot3(horizFwd, up);
  const horizonY = Number(Math.max(-viewHeight * 2, Math.min(viewHeight * 3, cy - (hy / hz) * focalPx)).toFixed(1));

  const solveAxis = (axis: PerspectiveAxisId, worldDir: Vec3, labelKo: string): VanishingPointSolution => {
    let dx = dot3(worldDir, right);
    let dy = dot3(worldDir, up);
    let dz = dot3(worldDir, fwd);
    // 카메라 전방 반구(dz >= 0) 쪽 방향을 대표 소실점으로 채택
    if (dz < 0) {
      dx = -dx;
      dy = -dy;
      dz = -dz;
    }
    const obliqueness = Number(dz.toFixed(4));
    if (dz <= 0.055) {
      const pLen = Math.hypot(dx, dy) || 1;
      return {
        axis,
        labelKo,
        isInfinite: true,
        x: null,
        y: null,
        dirX: Number((dx / pLen).toFixed(4)),
        dirY: Number((-dy / pLen).toFixed(4)),
        inFrame: false,
        obliqueness,
      };
    }
    const vx = Number((cx + (dx / dz) * focalPx).toFixed(2));
    const vy = Number((cy - (dy / dz) * focalPx).toFixed(2));
    const pLen = Math.hypot(vx - cx, vy - cy) || 1;
    const inFrame = vx >= -4 && vx <= viewWidth + 4 && vy >= -4 && vy <= viewHeight + 4;
    return {
      axis,
      labelKo,
      isInfinite: false,
      x: vx,
      y: vy,
      dirX: Number(((vx - cx) / pLen).toFixed(4)),
      dirY: Number(((vy - cy) / pLen).toFixed(4)),
      inFrame,
      obliqueness,
    };
  };

  const vpX = solveAxis("x", { x: 1, y: 0, z: 0 }, "가로축 소실점(VP-X)");
  const vpZ = solveAxis("z", { x: 0, y: 0, z: 1 }, "깊이축 소실점(VP-Z)");
  const vpY = solveAxis("y", { x: 0, y: 1, z: 0 }, "수직축 소실점(VP-Y)");

  const horizConverging = (vpX.obliqueness > 0.17 ? 1 : 0) + (vpZ.obliqueness > 0.17 ? 1 : 0);
  const vertConverging = vpY.obliqueness > 0.21;
  const mode: PerspectivePointMode = vertConverging
    ? "three-point"
    : horizConverging >= 2
      ? "two-point"
      : "one-point";

  // 각 축에 대해 앵커 격자점을 통과하는 방사형/평행 투시 자 보조선 생성
  const anchors: readonly { readonly x: number; readonly y: number }[] = [
    { x: viewWidth * 0.18, y: viewHeight * 0.22 },
    { x: viewWidth * 0.82, y: viewHeight * 0.22 },
    { x: viewWidth * 0.5, y: viewHeight * 0.5 },
    { x: viewWidth * 0.18, y: viewHeight * 0.82 },
    { x: viewWidth * 0.82, y: viewHeight * 0.82 },
  ];

  const rulerRays: PerspectiveRulerRay2D[] = [];
  for (const vp of [vpX, vpZ, vpY]) {
    if (vp.axis === "y" && !vertConverging) {
      // 1·2점 투시에서는 수직 보조선 3개 배치
      for (const frac of [0.22, 0.5, 0.78]) {
        const xPos = Number((viewWidth * frac).toFixed(2));
        rulerRays.push({ axis: "y", x1: xPos, y1: 0, x2: xPos, y2: viewHeight });
      }
      continue;
    }
    for (const anchor of anchors) {
      if (vp.isInfinite || vp.x === null || vp.y === null) {
        const clipped = clipRayToViewport(
          anchor.x,
          anchor.y,
          vp.dirX,
          vp.dirY,
          -viewWidth * 2,
          viewWidth * 2,
          viewWidth,
          viewHeight,
        );
        if (clipped) rulerRays.push({ axis: vp.axis, ...clipped });
      } else {
        const rdx = anchor.x - vp.x;
        const rdy = anchor.y - vp.y;
        const rLen = Math.hypot(rdx, rdy);
        if (rLen < 2) continue;
        const ux = rdx / rLen;
        const uy = rdy / rLen;
        const clipped = clipRayToViewport(
          vp.x,
          vp.y,
          ux,
          uy,
          0,
          rLen + Math.hypot(viewWidth, viewHeight) * 2,
          viewWidth,
          viewHeight,
        );
        if (clipped) rulerRays.push({ axis: vp.axis, ...clipped });
      }
    }
  }

  return {
    mode,
    modeLabelKo: PERSPECTIVE_MODE_LABELS_KO[mode],
    viewWidth,
    viewHeight,
    horizonY,
    vanishingPoints: [vpX, vpZ, vpY],
    rulerRays,
  };
}

/** 2D 작화 캔버스 밑그림 레이어로 바로 불러올 수 있는 독립 투시 자(Perspective Ruler) SVG 마크업을 생성한다. */
export function exportThreeDPerspectiveRulerSvg(
  state: StoryThreeDBlockingState,
  exportWidth = 960,
  exportHeight = 640,
): string {
  const solved = solveThreeDVanishingPerspective(state, exportWidth, exportHeight);
  const axisColor: Readonly<Record<PerspectiveAxisId, string>> = {
    x: "oklch(0.62 0.19 22)",
    z: "oklch(0.58 0.17 254)",
    y: "oklch(0.62 0.16 152)",
  };
  const horizonStroke = "oklch(0.56 0.21 292)";

  const rayLines = solved.rulerRays.map(
    (r) =>
      `    <line data-axis="${r.axis}" x1="${r.x1}" y1="${r.y1}" x2="${r.x2}" y2="${r.y2}" stroke="${axisColor[r.axis]}" stroke-width="1.15" stroke-opacity="0.58" />`,
  );
  const vpMarkers = solved.vanishingPoints
    .filter((vp) => !vp.isInfinite && vp.x !== null && vp.y !== null && vp.inFrame)
    .map(
      (vp) =>
        `    <circle cx="${vp.x}" cy="${vp.y}" r="5.5" fill="none" stroke="${axisColor[vp.axis]}" stroke-width="2" />`,
    );

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${exportWidth} ${exportHeight}" width="${exportWidth}" height="${exportHeight}">`,
    `  <title>${solved.modeLabelKo} 투시 자 가이드</title>`,
    `  <line id="HorizonLine" x1="0" y1="${solved.horizonY}" x2="${exportWidth}" y2="${solved.horizonY}" stroke="${horizonStroke}" stroke-width="1.8" stroke-dasharray="8 4" />`,
    `  <g id="PerspectiveRulerRays">`,
    ...rayLines,
    ...vpMarkers,
    `  </g>`,
    `</svg>`,
  ].join("\n");
}
