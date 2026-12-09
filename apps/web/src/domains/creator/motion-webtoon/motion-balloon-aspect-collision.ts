/**
 * 세로 스크롤 웹툰 말풍선 안전영역(`CutBalloonSafeZonePlacement`)과
 * 숏폼 플랫폼 화면비 프리셋(`9:16`·`3:4`·`1:1`) 네이티브 UI 가림 인셋 교차 검증·리플로우 엔진.
 *
 * - `computeBalloonPlatformObstructionIoB`: 말풍선 배제 박스 면적 대비 플랫폼 헤더·우측 액션 레일·하단 캡션 바에
 *   가려지는 겹침 비율(`IoB`, Intersection-over-Balloon, `0..1`)을 계산한다.
 * - `auditEpisodeBalloonAspectCollisions`: 회차 전체 컷 중 목표 화면비 네이티브 UI와 충돌하는 컷을 탐지한다.
 * - `reflowEpisodeBalloonSafeZonesForAspect`: 충돌 말풍선 박스를 플랫폼 안전 프레임 내부로 비파괴 클램핑하고,
 *   상보적 피사체 포커스(`subjectFocus`, `focusStart`, `focusEnd`)를 함께 재배치한다.
 * - `resolveSafeSubtitleStyleForCut`: 말풍선 박스가 하단 번인 자막 영역을 점유할 때 자막 위치를 상단 안전선으로 자동 전환한다.
 */

import type { BalloonSafeZoneNormBox } from "../ai/studio-comfy-balloon-safezone-mask";

import {
  DEFAULT_MOTION_ASPECT_RATIO,
  getMotionAspectRatioPreset,
  type MotionAspectRatioId,
  type MotionSafeZoneInsetsRatio,
} from "./motion-webtoon-aspect-safezone";
import { clampCameraFocusPoint } from "./motion-webtoon-camera-focus";
import type { CaptionStyle } from "./motion-webtoon-captions";
import type {
  CutBalloonSafeZonePlacement,
  CutCameraFocusPoint,
  MotionCut,
  MotionEpisode,
} from "./motion-webtoon-model";

export const BALLOON_OBSTRUCTION_WARN_IOB = 0.12;

export type PlatformObstructedBandId = "top" | "right" | "bottom" | "left";

export interface CutBalloonAspectCollision {
  readonly cutIndex: number;
  readonly cutId: string;
  readonly maxIoB: number;
  readonly obstructedBands: readonly PlatformObstructedBandId[];
  readonly obstructedBandsLabelKo: string;
}

export interface EpisodeBalloonAspectCollisionReport {
  readonly aspectRatio: MotionAspectRatioId;
  readonly checkedBalloonCutCount: number;
  readonly collidingCuts: readonly CutBalloonAspectCollision[];
  readonly maxEpisodeIoB: number;
  readonly readyForShortFormAspect: boolean;
}

interface NormRect {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function boxToRect(box: BalloonSafeZoneNormBox): NormRect {
  const x0 = Math.max(0, Math.min(1, box.xNorm));
  const y0 = Math.max(0, Math.min(1, box.yNorm));
  const x1 = Math.max(x0, Math.min(1, box.xNorm + Math.max(0, box.widthNorm)));
  const y1 = Math.max(y0, Math.min(1, box.yNorm + Math.max(0, box.heightNorm)));
  return { x0, y0, x1, y1 };
}

function rectArea(rect: NormRect): number {
  return Math.max(0, rect.x1 - rect.x0) * Math.max(0, rect.y1 - rect.y0);
}

function intersectionArea(a: NormRect, b: NormRect): number {
  const x0 = Math.max(a.x0, b.x0);
  const y0 = Math.max(a.y0, b.y0);
  const x1 = Math.min(a.x1, b.x1);
  const y1 = Math.min(a.y1, b.y1);
  if (x1 <= x0 || y1 <= y0) return 0;
  return (x1 - x0) * (y1 - y0);
}

function buildPlatformBandRects(
  insets: MotionSafeZoneInsetsRatio,
): Readonly<Record<PlatformObstructedBandId, NormRect>> {
  const top = Math.max(0, Math.min(0.45, insets.top));
  const bottom = Math.max(0, Math.min(0.45, insets.bottom));
  const left = Math.max(0, Math.min(0.45, insets.left));
  const right = Math.max(0, Math.min(0.45, insets.right));
  return {
    top: { x0: 0, y0: 0, x1: 1, y1: top },
    bottom: { x0: 0, y0: 1 - bottom, x1: 1, y1: 1 },
    left: { x0: 0, y0: top, x1: left, y1: 1 - bottom },
    right: { x0: 1 - right, y0: top, x1: 1, y1: 1 - bottom },
  };
}

function bandLabelKo(band: PlatformObstructedBandId): string {
  switch (band) {
    case "top":
      return "상단 헤더";
    case "right":
      return "우측 액션 레일";
    case "bottom":
      return "하단 캡션 바";
    case "left":
      return "좌측 여백";
  }
}

/** 단일 컷의 말풍선 배제 박스가 플랫폼 네이티브 UI 인셋에 가려지는 최대 `IoB`(`0..1`)를 계산한다. */
export function computeBalloonPlatformObstructionIoB(
  cut: MotionCut,
  aspectRatio: MotionAspectRatioId = DEFAULT_MOTION_ASPECT_RATIO,
): {
  readonly maxIoB: number;
  readonly obstructedBands: readonly PlatformObstructedBandId[];
} {
  const placement = cut.balloonSafeZone;
  if (!placement || placement.layout === "none" || placement.boxes.length === 0) {
    return { maxIoB: 0, obstructedBands: [] };
  }

  const preset = getMotionAspectRatioPreset(aspectRatio);
  const safeRect: NormRect = {
    x0: preset.safeInsetsRatio.left,
    y0: preset.safeInsetsRatio.top,
    x1: 1 - preset.safeInsetsRatio.right,
    y1: 1 - preset.safeInsetsRatio.bottom,
  };
  const bands = buildPlatformBandRects(preset.safeInsetsRatio);
  const hitBands = new Set<PlatformObstructedBandId>();
  let maxIoB = 0;

  for (const box of placement.boxes) {
    const rect = boxToRect(box);
    const area = rectArea(rect);
    if (area <= 0.0001) continue;
    const safeOverlap = intersectionArea(rect, safeRect);
    const obstructedRatio = Math.max(0, Math.min(1, (area - safeOverlap) / area));
    if (obstructedRatio > maxIoB) {
      maxIoB = obstructedRatio;
    }
    for (const bandId of ["top", "right", "bottom", "left"] as const) {
      const bandOverlap = intersectionArea(rect, bands[bandId]) / area;
      if (bandOverlap >= 0.04) {
        hitBands.add(bandId);
      }
    }
  }

  return {
    maxIoB: round4(maxIoB),
    obstructedBands: [...hitBands],
  };
}

/** 회차 전체의 말풍선 안전영역 × 목표 화면비 플랫폼 UI 충돌을 감사한다. */
export function auditEpisodeBalloonAspectCollisions(
  episode: MotionEpisode,
  aspectRatio: MotionAspectRatioId = DEFAULT_MOTION_ASPECT_RATIO,
): EpisodeBalloonAspectCollisionReport {
  let checkedBalloonCutCount = 0;
  let maxEpisodeIoB = 0;
  const collidingCuts: CutBalloonAspectCollision[] = [];

  episode.cuts.forEach((cut, cutIndex) => {
    if (
      !cut.balloonSafeZone ||
      cut.balloonSafeZone.layout === "none" ||
      cut.balloonSafeZone.boxes.length === 0
    ) {
      return;
    }
    checkedBalloonCutCount += 1;
    const { maxIoB, obstructedBands } = computeBalloonPlatformObstructionIoB(
      cut,
      aspectRatio,
    );
    if (maxIoB > maxEpisodeIoB) {
      maxEpisodeIoB = maxIoB;
    }
    if (maxIoB >= BALLOON_OBSTRUCTION_WARN_IOB) {
      collidingCuts.push({
        cutIndex,
        cutId: cut.id,
        maxIoB,
        obstructedBands,
        obstructedBandsLabelKo:
          obstructedBands.map(bandLabelKo).join("·") || "플랫폼 UI 인셋",
      });
    }
  });

  return {
    aspectRatio,
    checkedBalloonCutCount,
    collidingCuts,
    maxEpisodeIoB: round4(maxEpisodeIoB),
    readyForShortFormAspect: collidingCuts.length === 0,
  };
}

function clampBoxInsideSafeFrame(
  box: BalloonSafeZoneNormBox,
  insets: MotionSafeZoneInsetsRatio,
): BalloonSafeZoneNormBox {
  const safeMinX = insets.left + 0.01;
  const safeMaxX = 1 - insets.right - 0.01;
  const safeMinY = insets.top + 0.01;
  const safeMaxY = 1 - insets.bottom - 0.01;

  const availW = Math.max(0.18, safeMaxX - safeMinX);
  const availH = Math.max(0.16, safeMaxY - safeMinY);
  const widthNorm = round4(Math.min(box.widthNorm, availW * 0.82));
  const heightNorm = round4(Math.min(box.heightNorm, availH * 0.42));
  const xNorm = round4(
    Math.min(Math.max(box.xNorm, safeMinX), safeMaxX - widthNorm),
  );
  const yNorm = round4(
    Math.min(Math.max(box.yNorm, safeMinY), safeMaxY - heightNorm),
  );

  return {
    xNorm,
    yNorm,
    widthNorm,
    heightNorm,
    roleKo: box.roleKo,
  };
}

function computeComplementarySafeFocus(
  boxes: readonly BalloonSafeZoneNormBox[],
  insets: MotionSafeZoneInsetsRatio,
): CutCameraFocusPoint {
  const safeCenterX = (insets.left + (1 - insets.right)) / 2;
  const safeCenterY = (insets.top + (1 - insets.bottom)) / 2;
  if (boxes.length === 0) {
    return clampCameraFocusPoint({
      x: round4(safeCenterX),
      y: round4(safeCenterY),
    });
  }

  let weightedX = 0;
  let weightedY = 0;
  let areaSum = 0;
  for (const box of boxes) {
    const area = Math.max(0.001, box.widthNorm * box.heightNorm);
    weightedX += (box.xNorm + box.widthNorm / 2) * area;
    weightedY += (box.yNorm + box.heightNorm / 2) * area;
    areaSum += area;
  }
  const avgBalloonX = weightedX / areaSum;
  const avgBalloonY = weightedY / areaSum;

  const safeMinX = insets.left + 0.1;
  const safeMaxX = 1 - insets.right - 0.1;
  const safeMinY = insets.top + 0.1;
  const safeMaxY = 1 - insets.bottom - 0.1;

  const targetX =
    avgBalloonX >= safeCenterX
      ? Math.max(safeMinX, safeCenterX - 0.12)
      : Math.min(safeMaxX, safeCenterX + 0.12);
  const targetY =
    avgBalloonY <= safeCenterY
      ? Math.min(safeMaxY, safeCenterY + 0.11)
      : Math.max(safeMinY, safeCenterY - 0.11);

  return clampCameraFocusPoint({
    x: round4(targetX),
    y: round4(targetY),
  });
}

/** 목표 화면비의 플랫폼 UI 가림 인셋 안쪽으로 충돌 말풍선 안전영역과 피사체 포커스를 일괄 리플로우한다. */
export function reflowEpisodeBalloonSafeZonesForAspect(
  episode: MotionEpisode,
  aspectRatio: MotionAspectRatioId = DEFAULT_MOTION_ASPECT_RATIO,
): {
  readonly episode: MotionEpisode;
  readonly reflowedCutCount: number;
} {
  const preset = getMotionAspectRatioPreset(aspectRatio);
  let reflowedCutCount = 0;

  const nextCuts: MotionCut[] = episode.cuts.map((cut) => {
    const placement = cut.balloonSafeZone;
    if (!placement || placement.layout === "none" || placement.boxes.length === 0) {
      return cut;
    }
    const { maxIoB } = computeBalloonPlatformObstructionIoB(cut, aspectRatio);
    if (maxIoB < BALLOON_OBSTRUCTION_WARN_IOB) {
      return cut;
    }

    reflowedCutCount += 1;
    const clampedBoxes = placement.boxes.map((box) =>
      clampBoxInsideSafeFrame(box, preset.safeInsetsRatio),
    );
    const subjectFocus = computeComplementarySafeFocus(
      clampedBoxes,
      preset.safeInsetsRatio,
    );
    const nextPlacement: CutBalloonSafeZonePlacement = {
      layout: placement.layout,
      boxes: clampedBoxes,
      subjectFocus,
    };

    return {
      ...cut,
      balloonSafeZone: nextPlacement,
      direction: {
        ...cut.direction,
        focusStart: cut.direction.focusStart ?? subjectFocus,
        focusEnd: subjectFocus,
      },
    };
  });

  if (reflowedCutCount === 0) {
    return { episode, reflowedCutCount: 0 };
  }
  return {
    episode: {
      ...episode,
      cuts: nextCuts,
    },
    reflowedCutCount,
  };
}

/** 말풍선 배제 박스가 번인 자막 목표 위치(하단 또는 상단)와 더 크게 겹치면 반대쪽 안전 위치로 자동 전환한다. */
export function resolveSafeSubtitleStyleForCut(
  cut: MotionCut | undefined,
  style: CaptionStyle,
  aspectRatio: MotionAspectRatioId = DEFAULT_MOTION_ASPECT_RATIO,
): CaptionStyle {
  const placement = cut?.balloonSafeZone;
  if (!placement || placement.layout === "none" || placement.boxes.length === 0) {
    return style;
  }

  const { safeInsetsRatio } = getMotionAspectRatioPreset(aspectRatio);
  const bottomZoneStart = 1 - safeInsetsRatio.bottom - 0.18;
  const topZoneEnd = safeInsetsRatio.top + 0.18;

  let bottomPressure = 0;
  let topPressure = 0;
  for (const box of placement.boxes) {
    const boxBottom = box.yNorm + box.heightNorm;
    if (boxBottom > bottomZoneStart) {
      bottomPressure +=
        (boxBottom - Math.max(box.yNorm, bottomZoneStart)) * box.widthNorm;
    }
    if (box.yNorm < topZoneEnd) {
      topPressure +=
        (Math.min(boxBottom, topZoneEnd) - box.yNorm) * box.widthNorm;
    }
  }

  if (
    style.position === "bottom" &&
    bottomPressure > 0.01 &&
    bottomPressure >= topPressure * 0.85
  ) {
    return { ...style, position: "top" };
  }
  if (
    style.position === "top" &&
    topPressure > 0.01 &&
    topPressure >= bottomPressure * 0.85
  ) {
    return { ...style, position: "bottom" };
  }
  return style;
}
