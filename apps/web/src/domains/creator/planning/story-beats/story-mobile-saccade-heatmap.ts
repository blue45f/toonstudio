/**
 * 375px 모바일 웹툰 시선 도약(Saccade Eye-Tracking) 체류 시간 시뮬레이터 및
 * 한 손 엄지 스크롤 가림 사각지대(Right-Thumb Occlusion Arc) 인체공학 진단 · 1클릭 재배치 엔진.
 *
 * - 컷별 말풍선 -> 인물 안면 -> 효과음(SFX) 시선 고정점(Fixation Node) 연쇄를 375px 가상 뷰포트 위에 투영하고,
 *   급격한 좌우 지그재그 도약(|Δx| >= 215px, Δy <= 185px)과 우하단 엄지 아크 가림 위험을 정량 평가한다.
 */
import type { PlotrCameraSide, PlotrCutCard, PlotrDocumentState } from "./story-beat-types";

export const MOBILE_SACCADE_VIEWPORT_W = 375;

export type SaccadeFixationKind = "balloon" | "face" | "sfx";

export interface MobileSaccadeFixationNode {
  readonly cutId: string;
  readonly cutNumber: number;
  readonly kind: SaccadeFixationKind;
  readonly x: number;
  readonly y: number;
  readonly dwellMs: number;
  readonly thumbOccluded: boolean;
  readonly whiplashFromPrev: boolean;
}

export interface MobileSaccadeEyeFlowReport {
  readonly viewportWidthPx: number;
  readonly totalStripHeightPx: number;
  readonly fixations: readonly MobileSaccadeFixationNode[];
  readonly totalDwellSec: number;
  readonly whiplashJumpCount: number;
  readonly thumbOcclusionCount: number;
  readonly eyeFlowScore: number;
  readonly summaryKo: string;
}

function resolveSideAnchorX(side: PlotrCameraSide, kind: SaccadeFixationKind): number {
  if (kind === "balloon") {
    // 말풍선은 일반적으로 피사체 반대편 여백이나 상단에 배치됨; 우측 치우침 시 우하단 엄지 가림 발생 가능
    if (side === "right") return 296;
    if (side === "left") return 82;
    return 188;
  }
  if (kind === "sfx") {
    if (side === "left") return 288;
    if (side === "right") return 88;
    return 154;
  }
  if (side === "left") return 96;
  if (side === "right") return 282;
  return 188;
}

function estimatePanelHeight375(cut: PlotrCutCard): number {
  const weight = Math.max(0.7, Math.min(1.8, cut.panelHeightWeight ?? 1));
  const base =
    cut.panelType === "scroll-action"
      ? 340
      : cut.panelType === "establishing"
        ? 290
        : cut.framingPreset === "closeup"
          ? 240
          : 260;
  return Math.round(base * weight);
}

/** 오른손 엄지 스크롤 호(우하단 중심 342, panelH*0.86, 반경 108px) 내부 가림 여부 판정. */
function isInsideRightThumbOcclusionZone(x: number, localY: number, panelH: number): boolean {
  const cx = 342;
  const cy = panelH * 0.86;
  const dx = x - cx;
  const dy = localY - cy;
  return x >= 248 && localY >= panelH * 0.56 && dx * dx + dy * dy <= 116 * 116;
}

/**
 * 회차 전체 컷의 375px 모바일 시선 도약 경로, 인지 체류 시간(ms), 좌우 채찍질 피로도 및 엄지 가림 건수를 분석한다.
 */
export function analyzeMobileSaccadeEyeFlow(doc: PlotrDocumentState): MobileSaccadeEyeFlowReport {
  if (doc.cuts.length === 0) {
    return {
      viewportWidthPx: MOBILE_SACCADE_VIEWPORT_W,
      totalStripHeightPx: 0,
      fixations: [],
      totalDwellSec: 0,
      whiplashJumpCount: 0,
      thumbOcclusionCount: 0,
      eyeFlowScore: 100,
      summaryKo: "컷이 생성되면 모바일 시선 도약 경로와 엄지 가림 진단을 계산해요.",
    };
  }

  const fixations: MobileSaccadeFixationNode[] = [];
  let cursorY = 24;
  let whiplashJumpCount = 0;
  let thumbOcclusionCount = 0;
  let totalDwellMs = 0;

  const checkWhiplash = (nx: number, ny: number): boolean => {
    const prev = fixations[fixations.length - 1];
    if (!prev) return false;
    const dx = Math.abs(nx - prev.x);
    const dy = Math.max(1, ny - prev.y);
    // 375×812 한 화면 반경(dy <= 360px) 안에서 화면 폭 절반 이상(|Δx| >= 180px) 좌우 급도약 시 피로 유발
    return dx >= 180 && dy <= 360;
  };

  doc.cuts.forEach((cut, idx) => {
    const cutNumber = idx + 1;
    const panelH = estimatePanelHeight375(cut);
    const dialogueChars = cut.dialogues.reduce((acc, d) => acc + d.text.trim().length, 0);

    // 1) 상단/하단 대사 말풍선 시선 고정점 (다중 대사 또는 하단 배치 컷은 하단으로 내려가 엄지 가림 위험 점검)
    if (dialogueChars > 0) {
      const bx = resolveSideAnchorX(cut.cameraSide, "balloon");
      const localBy = cut.dialogues.length >= 2 || cut.cameraSide === "right" ? panelH * 0.72 : panelH * 0.24;
      const by = Math.round(cursorY + localBy);
      const dwellMs = Math.round(240 + dialogueChars * 52);
      const thumbOccluded = isInsideRightThumbOcclusionZone(bx, localBy, panelH);
      const whiplash = checkWhiplash(bx, by);
      if (thumbOccluded) thumbOcclusionCount += 1;
      if (whiplash) whiplashJumpCount += 1;
      totalDwellMs += dwellMs;
      fixations.push({
        cutId: cut.id,
        cutNumber,
        kind: "balloon",
        x: bx,
        y: by,
        dwellMs,
        thumbOccluded,
        whiplashFromPrev: whiplash,
      });
    }

    // 2) 피사체 안면/액션 중심 시선 고정점
    const fx = resolveSideAnchorX(cut.cameraSide, "face");
    const localFy = cut.framingPreset === "high-angle" ? panelH * 0.64 : panelH * 0.48;
    const fy = Math.round(cursorY + localFy);
    const faceDwellMs = Math.round(340 + cut.tensionScore * 4.2);
    const faceThumb = isInsideRightThumbOcclusionZone(fx, localFy, panelH);
    const faceWhiplash = checkWhiplash(fx, fy);
    if (faceThumb) thumbOcclusionCount += 1;
    if (faceWhiplash) whiplashJumpCount += 1;
    totalDwellMs += faceDwellMs;
    fixations.push({
      cutId: cut.id,
      cutNumber,
      kind: "face",
      x: fx,
      y: fy,
      dwellMs: faceDwellMs,
      thumbOccluded: faceThumb,
      whiplashFromPrev: faceWhiplash,
    });

    // 3) 효과음(SFX) 시선 고정점
    if (cut.sfxText.trim().length > 0) {
      const sx = resolveSideAnchorX(cut.cameraSide, "sfx");
      const localSy = panelH * 0.78;
      const sy = Math.round(cursorY + localSy);
      const sfxDwellMs = 210;
      const sfxThumb = isInsideRightThumbOcclusionZone(sx, localSy, panelH);
      const sfxWhiplash = checkWhiplash(sx, sy);
      if (sfxThumb) thumbOcclusionCount += 1;
      if (sfxWhiplash) whiplashJumpCount += 1;
      totalDwellMs += sfxDwellMs;
      fixations.push({
        cutId: cut.id,
        cutNumber,
        kind: "sfx",
        x: sx,
        y: sy,
        dwellMs: sfxDwellMs,
        thumbOccluded: sfxThumb,
        whiplashFromPrev: sfxWhiplash,
      });
    }

    const gutterPx = cut.tensionScore >= 80 ? 78 : 54;
    cursorY += panelH + gutterPx;
  });

  const penalty = whiplashJumpCount * 11 + thumbOcclusionCount * 14;
  const eyeFlowScore = Math.max(24, Math.min(100, 100 - penalty));
  const totalDwellSec = Number((totalDwellMs / 1000).toFixed(1));

  const summaryKo =
    whiplashJumpCount === 0 && thumbOcclusionCount === 0
      ? `시선 고정점 ${fixations.length}곳(총 체류 ${totalDwellSec}초)이 엄지 사각지대 없이 매끄러운 S자 흐름(${eyeFlowScore}점)을 이루고 있어요.`
      : `시선 급도약 ${whiplashJumpCount}곳 · 우하단 엄지 가림 위험 ${thumbOcclusionCount}곳이 감지됐어요(흐름 ${eyeFlowScore}점 · 총 체류 ${totalDwellSec}초).`;

  return {
    viewportWidthPx: MOBILE_SACCADE_VIEWPORT_W,
    totalStripHeightPx: cursorY,
    fixations,
    totalDwellSec,
    whiplashJumpCount,
    thumbOcclusionCount,
    eyeFlowScore,
    summaryKo,
  };
}

/**
 * 우하단 엄지 가림 영역에 걸린 컷과 급격한 좌우 지그재그 도약(`left <-> right` 직접 충돌)을
 * 완충 중앙 축(`center`) 또는 좌측 안전선(`left`)으로 부드럽게 재배치한다(3D 직접 블로킹 컷은 보존).
 */
export function reflowEpisodeForThumbSafeEyeFlow(doc: PlotrDocumentState): {
  readonly nextDocument: PlotrDocumentState;
  readonly adjustedCutCount: number;
} {
  let adjustedCutCount = 0;
  let prevSide: PlotrCameraSide = "center";

  const nextCuts = doc.cuts.map((cut) => {
    if (cut.blocking3d) {
      prevSide = cut.cameraSide;
      return cut;
    }
    let nextSide: PlotrCameraSide = cut.cameraSide;
    const hasDialogue = cut.dialogues.length > 0;
    const hasSfx = cut.sfxText.trim().length > 0;

    // 우하단 엄지 가림 회피: 우측 치우침 대사 컷 또는 좌측 치우침(우하단 대칭 SFX 유발) 효과음 컷을 안전 축으로 이동
    if (nextSide === "right" && hasDialogue) {
      nextSide = prevSide === "left" || hasSfx ? "center" : "left";
    } else if (nextSide === "left" && hasSfx) {
      nextSide = "center";
    } else if (
      (prevSide === "left" && nextSide === "right") ||
      (prevSide === "right" && nextSide === "left")
    ) {
      nextSide = "center";
    }

    let nextWeight = cut.panelHeightWeight ?? 1;
    if (cut.dialogues.length >= 2 && nextWeight < 1.15) {
      nextWeight = 1.18;
    }

    prevSide = nextSide;
    if (nextSide !== cut.cameraSide || nextWeight !== (cut.panelHeightWeight ?? 1)) {
      adjustedCutCount += 1;
      return {
        ...cut,
        cameraSide: nextSide,
        panelHeightWeight: Number(nextWeight.toFixed(2)),
      };
    }
    return cut;
  });

  if (adjustedCutCount === 0) return { nextDocument: doc, adjustedCutCount: 0 };
  return {
    nextDocument: {
      ...doc,
      cuts: nextCuts,
      updatedAtIso: new Date().toISOString(),
    },
    adjustedCutCount,
  };
}
