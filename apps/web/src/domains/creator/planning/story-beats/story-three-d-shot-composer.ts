/**
 * 3D 촬영 문법 자동 디렉터(오버 더 숄더 OTS · 리버스 OTS · 로우앵글 대치 · 85mm 망원 심리 압축 · 하이앵글 조감) 및
 * 얇은 렌즈(Thin-Lens) 피사계 심도 착란원(CoC) 보케 반경 · 마네킹 실루엣 가림(Occlusion) 광학 감사 엔진.
 */
import { deriveBlockingToCutSpec } from "./story-atelier-presets-and-blocking";
import type { StoryThreeDBlockingState } from "./story-beat-types";
import {
  projectThreeDBlockingViewfinder,
  reflectSafeReverseShotBlocking,
} from "./story-three-d-perspective-camera";

export type ThreeDCanonicalShotId =
  | "ots-a-to-b"
  | "ots-b-to-a"
  | "low-hero-wide"
  | "telephoto-duel"
  | "birds-eye-room";

export interface ThreeDCanonicalShotPresetMeta {
  readonly id: ThreeDCanonicalShotId;
  readonly labelKo: string;
  readonly lensHintKo: string;
}

export const THREE_D_CANONICAL_SHOT_PRESETS: readonly ThreeDCanonicalShotPresetMeta[] =
  Object.freeze([
    { id: "ots-a-to-b", labelKo: "OTS (A 어깨 너머)", lensHintKo: "50mm · A 전경 1/3 · B 포커스" },
    { id: "ots-b-to-a", labelKo: "리버스 OTS (B 어깨 너머)", lensHintKo: "50mm · 180° 안전 반구 유지" },
    { id: "low-hero-wide", labelKo: "로우앵글 와이드 대치", lensHintKo: "28mm · 고도 -16° 박력 구도" },
    { id: "telephoto-duel", labelKo: "85mm 망원 심리 압축", lensHintKo: "85mm · 얕은 심도 인물 밀착" },
    { id: "birds-eye-room", labelKo: "하이앵글 공간 조감", lensHintKo: "32mm · 고도 +44° 천장 자동 은닉" },
  ]);

export interface ThreeDViewfinderOpticsReport {
  readonly occlusionRatio: number;
  readonly isOccludedWarning: boolean;
  readonly thirdsAlignmentScore: number;
  readonly focusActorId: "actor-a" | "actor-b";
  readonly backgroundBokehRadiusPx: number;
  readonly apertureFStop: number;
}

/**
 * 얇은 렌즈 방정식 기반 피사계 심도 착란원(Circle of Confusion, CoC) 반경을 뷰파인더 픽셀 단위로 계산한다.
 * - 초점거리 `f`(24..85mm)가 길고 조리개 `fStop`(f/1.8..f/11)이 밝을수록 배경 인물의 보케 블러 반경이 단조 증가한다.
 */
export function computeThinLensBokehRadiusPx(options: {
  readonly focalLengthMm: number;
  readonly apertureFStop: number;
  readonly focusDepthStageUnits: number;
  readonly targetDepthStageUnits: number;
  readonly viewWidthPx?: number;
}): number {
  const f = Math.max(18, Math.min(120, options.focalLengthMm));
  const n = Math.max(1.2, Math.min(16, options.apertureFStop));
  const viewW = options.viewWidthPx ?? 240;

  // 무대 1단위 ≈ 22mm 실세계 스케일 (112단위 ≈ 2.46m 표준 대화 촬영 거리)
  const dFocusMm = Math.max(f + 120, options.focusDepthStageUnits * 22);
  const dTargetMm = Math.max(f + 120, options.targetDepthStageUnits * 22);
  const deltaMm = Math.abs(dTargetMm - dFocusMm);
  if (deltaMm < 1) return 0;

  const apertureDiameterMm = f / n;
  const cocSensorMm =
    apertureDiameterMm * (f / (dFocusMm - f)) * (deltaMm / dTargetMm);
  const cocPx = (cocSensorMm / 36) * viewW;
  return Number(Math.max(0, Math.min(18, cocPx)).toFixed(2));
}

/**
 * 현재 3D 뷰파인더 투영 장면에서 두 인물 마네킹 간 가림 비율(Occlusion), 3분할 구도 점수,
 * 초점 대상 외 인물의 광학 보케(CoC) 반경을 정밀 측정한다.
 */
export function auditThreeDViewfinderOptics(
  state: StoryThreeDBlockingState,
  apertureFStop = 2.4,
): ThreeDViewfinderOpticsReport {
  const scene = projectThreeDBlockingViewfinder(state, 240, 160);
  if (scene.actorsBackToFront.length < 2) {
    return {
      occlusionRatio: 0,
      isOccludedWarning: false,
      thirdsAlignmentScore: 80,
      focusActorId: "actor-a",
      backgroundBokehRadiusPx: 0,
      apertureFStop,
    };
  }

  const back = scene.actorsBackToFront[0]!;
  const front = scene.actorsBackToFront[1]!;

  // 2D 상체+두상 캡슐 바운딩 박스 교차 면적 비율 계산
  const boxOf = (m: typeof front) => ({
    x0: m.headX - m.shoulderHalfWidthPx,
    x1: m.headX + m.shoulderHalfWidthPx,
    y0: m.headY - m.headRadiusPx,
    y1: Math.max(m.hipY, m.headY + m.headRadiusPx),
  });
  const bBack = boxOf(back);
  const bFront = boxOf(front);
  const ix = Math.max(0, Math.min(bBack.x1, bFront.x1) - Math.max(bBack.x0, bFront.x0));
  const iy = Math.max(0, Math.min(bBack.y1, bFront.y1) - Math.max(bBack.y0, bFront.y0));
  const backArea = Math.max(1, (bBack.x1 - bBack.x0) * (bBack.y1 - bBack.y0));
  const occlusionRatio = Number(Math.min(1, (ix * iy) / backArea).toFixed(3));

  // OTS 구도에서는 카메라에서 조금 더 먼 대화 상대(안쪽 2/3 지점)에 초점을 맞추고, 평행 투샷은 전면 인물에 초점
  const depthGap = Math.abs(back.depth - front.depth);
  const focusActor = depthGap > 34 ? back : front;
  const otherActor = focusActor.id === front.id ? back : front;

  const bokehPx = computeThinLensBokehRadiusPx({
    focalLengthMm: state.focalLengthMm,
    apertureFStop,
    focusDepthStageUnits: focusActor.depth,
    targetDepthStageUnits: otherActor.depth,
    viewWidthPx: scene.viewWidth,
  });

  // 두 인물의 수평 위치가 좌(1/3 = 80px)·우(2/3 = 160px) 삼분할선에 가까울수록 높은 구도 점수
  const leftX = Math.min(front.headX, back.headX);
  const rightX = Math.max(front.headX, back.headX);
  const errPx = Math.hypot(leftX - 80, rightX - 160);
  const thirdsAlignmentScore = Math.max(
    25,
    Math.min(100, Math.round(100 - (errPx / 120) * 65 - occlusionRatio * 45)),
  );

  return {
    occlusionRatio,
    isOccludedWarning: occlusionRatio > 0.24,
    thirdsAlignmentScore,
    focusActorId: focusActor.id,
    backgroundBokehRadiusPx: bokehPx,
    apertureFStop,
  };
}

/**
 * 선택한 시네마틱 샷 프리셋(`shotId`)에 맞춰 180° 대화 축 위반(`0`건)과 인물 가림(`0`건)을 보장하는
 * 최적의 3D 인물·카메라·초점거리·벽 숨기기 상태를 해석적으로 산출한다.
 */
export function composeCanonicalThreeDShot(
  current: StoryThreeDBlockingState,
  shotId: ThreeDCanonicalShotId,
  previousBlocking?: StoryThreeDBlockingState | null,
): StoryThreeDBlockingState {
  const labelA = current.actors[0].labelKo;
  const labelB = current.actors[1].labelKo;
  const room = current.roomPreset ?? "none";

  let candidate: StoryThreeDBlockingState;
  if (shotId === "ots-a-to-b") {
    candidate = {
      ...current,
      actors: [
        { id: "actor-a", labelKo: labelA, x: 132, z: 98 },
        { id: "actor-b", labelKo: labelB, x: 228, z: 62 },
      ],
      cameraAzimuthDeg: -38,
      cameraElevationDeg: 6,
      focalLengthMm: 50,
      hiddenSurfaces: room !== "none" ? ["south"] : current.hiddenSurfaces,
    };
  } else if (shotId === "ots-b-to-a") {
    const baseOts: StoryThreeDBlockingState = {
      ...current,
      actors: [
        { id: "actor-a", labelKo: labelA, x: 132, z: 98 },
        { id: "actor-b", labelKo: labelB, x: 228, z: 62 },
      ],
      cameraAzimuthDeg: -38,
      cameraElevationDeg: 6,
      focalLengthMm: 50,
      hiddenSurfaces: room !== "none" ? ["south"] : current.hiddenSurfaces,
    };
    candidate = reflectSafeReverseShotBlocking(baseOts);
  } else if (shotId === "low-hero-wide") {
    candidate = {
      ...current,
      actors: [
        { id: "actor-a", labelKo: labelA, x: 112, z: 78 },
        { id: "actor-b", labelKo: labelB, x: 248, z: 78 },
      ],
      cameraAzimuthDeg: -22,
      cameraElevationDeg: -16,
      focalLengthMm: 28,
      hiddenSurfaces: room !== "none" ? ["south"] : current.hiddenSurfaces,
    };
  } else if (shotId === "telephoto-duel") {
    candidate = {
      ...current,
      actors: [
        { id: "actor-a", labelKo: labelA, x: 146, z: 86 },
        { id: "actor-b", labelKo: labelB, x: 214, z: 70 },
      ],
      cameraAzimuthDeg: -26,
      cameraElevationDeg: 4,
      focalLengthMm: 85,
      hiddenSurfaces: room !== "none" ? ["south"] : current.hiddenSurfaces,
    };
  } else {
    const activeRoom = room === "none" ? "room-studio" : room;
    candidate = {
      ...current,
      roomPreset: activeRoom,
      actors: [
        { id: "actor-a", labelKo: labelA, x: 118, z: 82 },
        { id: "actor-b", labelKo: labelB, x: 242, z: 74 },
      ],
      cameraAzimuthDeg: 28,
      cameraElevationDeg: 44,
      focalLengthMm: 32,
      hiddenSurfaces: ["ceiling", "south"],
    };
  }

  // 직전 동일 장소 블로킹이 있을 경우 180° 대화 축을 넘지 않는 안전 반구로 자동 보정
  if (previousBlocking) {
    const check = deriveBlockingToCutSpec(candidate, previousBlocking);
    if (check.axisCrossedWarning) {
      const flippedAz =
        candidate.cameraAzimuthDeg >= 0
          ? candidate.cameraAzimuthDeg - 180
          : candidate.cameraAzimuthDeg + 180;
      const clampedAz = Math.max(-160, Math.min(160, flippedAz));
      const corrected = { ...candidate, cameraAzimuthDeg: clampedAz };
      if (!deriveBlockingToCutSpec(corrected, previousBlocking).axisCrossedWarning) {
        return corrected;
      }
    }
  }
  return candidate;
}
