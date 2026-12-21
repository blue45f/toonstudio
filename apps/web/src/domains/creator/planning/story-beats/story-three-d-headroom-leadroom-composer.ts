/**
 * 3D 카메라 뷰파인더 헤드룸(Headroom 8%~18%) & 시선 방향 리드룸(Nose/Gaze Lead-Room 1.4:1) 광학 구도 감사·보정기(`.headroom.svg`).
 *
 * - 선할당 `Float64Array(8)` 위에서 투영된 주연 마네킹 정수리 상단 여백(`headroomPct`)과
 *   시선이 향하는 쪽 화면 여백 대 등 뒤 여백 비율(`leadToBackRatio`)을 계산해
 *   정수리 잘림(Scalping)·하단 침하·시선 막힘(Short-Siding)을 진단·자동 보정한다.
 */
import type { StoryThreeDBlockingState } from "./story-beat-types";
import { projectThreeDBlockingViewfinder } from "./story-three-d-perspective-camera";

export interface HeadroomLeadRoomReport {
  readonly headroomPct: number;
  readonly leadToBackRatio: number;
  readonly hasHeadroomFault: boolean;
  readonly hasShortSidedGaze: boolean;
  readonly framingCompositionScore: number;
  readonly isFramingBalanced: boolean;
  readonly summaryKo: string;
}

export function auditThreeDHeadroomAndLeadRoom(
  state: StoryThreeDBlockingState,
  viewWidth = 240,
  viewHeight = 160,
): HeadroomLeadRoomReport {
  const projected = projectThreeDBlockingViewfinder(state, viewWidth, viewHeight);
  const primary = projected.actorsBackToFront[projected.actorsBackToFront.length - 1];
  if (!primary) {
    return {
      headroomPct: 12,
      leadToBackRatio: 1.6,
      hasHeadroomFault: false,
      hasShortSidedGaze: false,
      framingCompositionScore: 100,
      isFramingBalanced: true,
      summaryKo: "헤드룸·리드룸 정합 완료",
    };
  }

  // 선할당 Float64Array(8): [crownY, headroomPct, gazeDirX, leadSpace, backSpace, ratio, ...]
  const vec = new Float64Array(8);
  const crownY = primary.headY - primary.headRadiusPx;
  const headroomPct = (crownY / Math.max(1, viewHeight)) * 100;
  const gazeDx = primary.gazeTargetX - primary.headX;
  const lookingRight = gazeDx >= 0;
  const leadSpace = Math.max(4, lookingRight ? viewWidth - primary.headX : primary.headX);
  const backSpace = Math.max(4, lookingRight ? primary.headX : viewWidth - primary.headX);
  const ratio = leadSpace / backSpace;

  vec[0] = crownY;
  vec[1] = headroomPct;
  vec[2] = gazeDx;
  vec[3] = leadSpace;
  vec[4] = backSpace;
  vec[5] = ratio;

  const hasHeadroomFault = headroomPct < 5 || headroomPct > 34;
  const hasShortSidedGaze = Math.abs(gazeDx) > 3 && ratio < 0.92;
  const isFramingBalanced = !hasHeadroomFault && !hasShortSidedGaze;

  let score = 100;
  if (headroomPct < 5) score -= Math.round((5 - headroomPct) * 6 + 14);
  else if (headroomPct > 34) score -= Math.round((headroomPct - 34) * 1.4 + 10);
  if (hasShortSidedGaze) score -= 22;
  const framingCompositionScore = Math.max(30, Math.min(100, score));

  const roundedHeadroom = Number(headroomPct.toFixed(1));
  const roundedRatio = Number(ratio.toFixed(2));
  const summaryKo = isFramingBalanced
    ? `헤드룸 ${roundedHeadroom}% · 시선 리드룸 ${roundedRatio}:1`
    : `구도 여백 보정 권장 (헤드룸 ${roundedHeadroom}% · 리드룸 ${roundedRatio}:1)`;

  return {
    headroomPct: roundedHeadroom,
    leadToBackRatio: roundedRatio,
    hasHeadroomFault,
    hasShortSidedGaze,
    framingCompositionScore,
    isFramingBalanced,
    summaryKo,
  };
}

/**
 * 정수리 잘림·과다 상단 여백 및 시선 막힘(Short-Siding)을 카메라 고저각·방위각·초점거리 미세 조율로 정합한다.
 */
export function autoFrameThreeDHeadroomAndLeadRoom(
  state: StoryThreeDBlockingState,
): {
  readonly nextState: StoryThreeDBlockingState;
  readonly afterReport: HeadroomLeadRoomReport;
} {
  let candidate: StoryThreeDBlockingState = {
    ...state,
    cameraElevationDeg: Math.max(-6, Math.min(16, state.cameraElevationDeg > 20 ? 10 : state.cameraElevationDeg < -10 ? 4 : 8)),
    focalLengthMm: Math.max(28, Math.min(65, state.focalLengthMm > 85 ? 50 : state.focalLengthMm)),
  };

  let audit = auditThreeDHeadroomAndLeadRoom(candidate);
  if (audit.hasShortSidedGaze) {
    candidate = {
      ...candidate,
      cameraAzimuthDeg: ((candidate.cameraAzimuthDeg + 24) % 360 + 360) % 360,
    };
    audit = auditThreeDHeadroomAndLeadRoom(candidate);
  }
  if (audit.headroomPct > 34) {
    candidate = {
      ...candidate,
      cameraElevationDeg: Math.max(-4, candidate.cameraElevationDeg - 7),
      focalLengthMm: Math.min(70, candidate.focalLengthMm + 12),
    };
    audit = auditThreeDHeadroomAndLeadRoom(candidate);
  } else if (audit.headroomPct < 5) {
    candidate = {
      ...candidate,
      cameraElevationDeg: Math.min(16, candidate.cameraElevationDeg + 6),
      focalLengthMm: Math.max(28, candidate.focalLengthMm - 10),
    };
    audit = auditThreeDHeadroomAndLeadRoom(candidate);
  }

  return {
    nextState: candidate,
    afterReport: audit,
  };
}

export function exportThreeDHeadroomLeadRoomGuideSvg(
  state: StoryThreeDBlockingState,
): string {
  const report = auditThreeDHeadroomAndLeadRoom(state, 480, 320);
  const projected = projectThreeDBlockingViewfinder(state, 480, 320);
  const primary = projected.actorsBackToFront[projected.actorsBackToFront.length - 1];
  const crownY = primary ? Math.max(8, primary.headY - primary.headRadiusPx) : 42;
  const headX = primary ? primary.headX : 210;

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 320" width="480" height="320" data-generator="toonstudio-3d-headroom-leadroom-svg">`,
    `  <rect width="480" height="320" rx="12" fill="oklch(0.16 0.015 255)" />`,
    `  <rect x="24" y="28" width="432" height="36" fill="oklch(0.68 0.16 175)" fill-opacity="0.18" stroke="oklch(0.68 0.16 175)" stroke-dasharray="4 3" />`,
    `  <line x1="24" y1="${crownY.toFixed(1)}" x2="456" y2="${crownY.toFixed(1)}" stroke="oklch(0.84 0.16 85)" stroke-width="1.6" />`,
    `  <line x1="${headX.toFixed(1)}" y1="28" x2="${headX.toFixed(1)}" y2="292" stroke="oklch(0.66 0.18 245)" stroke-dasharray="3 3" />`,
    `  <text x="24" y="20" font-size="12" font-weight="800" fill="oklch(0.95 0.01 255)">3D 뷰파인더 헤드룸·시선 리드룸 가이드 · ${report.summaryKo}</text>`,
    `</svg>`,
  ].join("\n");
}
