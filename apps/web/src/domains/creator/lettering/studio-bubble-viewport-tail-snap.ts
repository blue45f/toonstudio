/**
 * Studio Bubble Viewport Tail Auto-Snap — Konva 2D 뷰포트·컷 프레임 경계 클램프 및 화자 입 마그네틱 스냅 순수 코어.
 *
 * 역할:
 * 1) 웹툰 컷 프레임(`FrameEl`) 내부 안전 여백(기본 12px)과 Konva 2D 원고 폭(`720px`) 안으로
 *    화자 앵커 및 말풍선 꼬리 끝점을 클램프해 꼬리가 컷 테두리를 뚫고 나가지 않게 보장한다.
 * 2) `StudioKonvaBubbleNode`의 `tail: "right"` 상·하단 `1 - tailXRatio` 렌더 규약과 1:1 정합되도록
 *    `computeBubbleAnchorTail(..., { mirrorRightTail: true })` 기반 패치를 생성한다.
 * 3) 캐릭터/인물 이미지 레이어의 상단 32% 얼굴·입 지점 마그네틱 스냅(`36px` 반경) 및
 *    전 페이지/현재 페이지 일괄 말풍선 꼬리 자동 스냅(`autoSnapPageBubbleTails`)을 제공한다.
 *
 * DOM/Konva 런타임 의존성 없음(정적 번들 및 순수 단위 테스트 안전).
 */
import { isEffectivelyLocked } from "../studio-layers";
import {
  BUBBLE_ANCHOR_LENGTH_RANGE,
  computeBubbleAnchorTail,
  type AnchorBubbleShape,
  type AnchorTargetBounds,
  type BubbleAnchorTailResult,
} from "./studio-bubble-anchor";
import type { BubbleTailDirection } from "./studio-bubble-path";
import {
  collectSpatialFrames,
  inferredFrameRank,
  type DialogueElementLike,
  type DialoguePageLike,
  type DialogueReplaceScope,
  type SpatialFrame,
} from "./studio-dialogue-batch";

export const KONVA_VIEWPORT_TAIL_SAFE_MARGIN_PX = 12 as const;
export const KONVA_SPEAKER_MAGNETIC_SNAP_RADIUS_PX = 36 as const;
export const KONVA_CHARACTER_MOUTH_ZONE_RATIO = 0.32 as const;
export const DEFAULT_KONVA_CANVAS_WIDTH_PX = 720 as const;

export type SpeakerAnchorPreset =
  | "dialogue-alternating"
  | "left"
  | "center-closeup"
  | "right"
  | "chorus-dual";

export interface ViewportSafeRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface SpeakerSnapTarget {
  readonly id: string;
  readonly mouthPoint: { readonly x: number; readonly y: number };
  readonly bounds?: AnchorTargetBounds;
  readonly label?: string;
}

export interface KonvaBubbleTailSnapPatch {
  readonly tail: "left" | "right";
  readonly tailDirection: BubbleTailDirection;
  readonly tailXRatio: number;
  readonly tailHeight: number;
  readonly tailAnchorId?: string;
  readonly tailAnchorPoint?: { readonly x: number; readonly y: number };
  readonly clampedToFrame: boolean;
}

export interface PageBubbleTailAutoSnapResult {
  readonly pages: readonly DialoguePageLike[];
  readonly snappedCount: number;
  readonly frameClampedCount: number;
  readonly lockedSkipped: number;
}

const NON_TAILED_VARIANTS = new Set<string>(["box", "system", "heart", "caption"]);

function clamp(value: number, min: number, max: number): number {
  if (max < min) return (min + max) / 2;
  return Math.min(max, Math.max(min, value));
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/** 인물·캐릭터 바운즈에서 실제 말풍선 꼬리가 겨냥할 입·얼굴 중심 좌표를 계산한다. */
export function resolveElementSpeakerMouthPoint(
  bounds: AnchorTargetBounds,
  elementType?: string,
): { x: number; y: number } {
  const isCharacterLike =
    elementType === "image" && bounds.h >= 80 && bounds.h >= bounds.w * 0.75;
  const mouthRatio = isCharacterLike ? KONVA_CHARACTER_MOUTH_ZONE_RATIO : 0.5;
  return {
    x: Math.round(bounds.x + bounds.w * 0.5),
    y: Math.round(bounds.y + bounds.h * mouthRatio),
  };
}

/** 컷 지문(샷 코드)과 화자 순번·프리셋으로 컷 프레임 내부 화자 입 좌표를 추론한다. */
export function inferPanelSpeakerAnchorPoint(input: {
  readonly frame: ViewportSafeRect;
  readonly dialogueIndex: number;
  readonly directionNote?: string;
  readonly preset?: SpeakerAnchorPreset;
  readonly speakerSlotIndex?: number;
}): { readonly x: number; readonly y: number; readonly tailSide: "left" | "right" } {
  const { frame, dialogueIndex, directionNote = "", preset = "dialogue-alternating" } = input;
  const upperNote = directionNote.toUpperCase();
  const isCloseUp =
    preset === "center-closeup" ||
    /\b(?:CU|ECU|클로즈업)\b/u.test(upperNote) ||
    directionNote.includes("클로즈업");
  const isOverTheShoulder =
    /\bOTS\b/u.test(upperNote) || directionNote.includes("오버더숄더");

  let xRatio: number;
  let tailSide: "left" | "right";

  if (preset === "left") {
    xRatio = 0.3;
    tailSide = "left";
  } else if (preset === "right") {
    xRatio = 0.7;
    tailSide = "right";
  } else if (preset === "center-closeup") {
    xRatio = 0.5;
    tailSide = dialogueIndex % 2 === 1 ? "right" : "left";
  } else if (isCloseUp) {
    xRatio = dialogueIndex % 2 === 1 ? 0.56 : 0.44;
    tailSide = dialogueIndex % 2 === 1 ? "right" : "left";
  } else {
    const slot = input.speakerSlotIndex ?? dialogueIndex;
    const rightTurn = slot % 2 === 1;
    xRatio = isOverTheShoulder ? (rightTurn ? 0.66 : 0.34) : rightTurn ? 0.7 : 0.3;
    tailSide = rightTurn ? "right" : "left";
  }

  const yRatio = isCloseUp ? 0.56 : Math.min(0.76, 0.58 + Math.min(dialogueIndex, 3) * 0.05);
  const safeMargin = KONVA_VIEWPORT_TAIL_SAFE_MARGIN_PX + 8;

  return {
    x: Math.round(
      clamp(
        frame.x + frame.width * xRatio,
        frame.x + safeMargin,
        frame.x + frame.width - safeMargin,
      ),
    ),
    y: Math.round(
      clamp(
        frame.y + frame.height * yRatio,
        frame.y + safeMargin,
        frame.y + frame.height - safeMargin,
      ),
    ),
    tailSide,
  };
}

/** 목표 좌표를 소속 컷 프레임(있을 때)과 Konva 2D 원고 안전 영역 안으로 클램프한다. */
export function clampPointToPanelOrViewportSafeBox(
  point: { readonly x: number; readonly y: number },
  options: {
    readonly panel?: ViewportSafeRect | null;
    readonly canvasWidth?: number;
    readonly canvasHeight?: number;
    readonly marginPx?: number;
  } = {},
): { readonly x: number; readonly y: number; readonly clamped: boolean } {
  const margin = Math.max(0, options.marginPx ?? KONVA_VIEWPORT_TAIL_SAFE_MARGIN_PX);
  const canvasW = Math.max(120, options.canvasWidth ?? DEFAULT_KONVA_CANVAS_WIDTH_PX);
  const canvasH = options.canvasHeight && options.canvasHeight > 0 ? options.canvasHeight : 200_000;

  let minX = margin;
  let maxX = canvasW - margin;
  let minY = margin;
  let maxY = canvasH - margin;

  if (options.panel && options.panel.width > margin * 2 && options.panel.height > margin * 2) {
    minX = Math.max(minX, options.panel.x + margin);
    maxX = Math.min(maxX, options.panel.x + options.panel.width - margin);
    minY = Math.max(minY, options.panel.y + margin);
    maxY = Math.min(maxY, options.panel.y + options.panel.height - margin);
  }

  const x = Math.round(clamp(point.x, minX, maxX));
  const y = Math.round(clamp(point.y, minY, maxY));
  return {
    x,
    y,
    clamped: x !== Math.round(point.x) || y !== Math.round(point.y),
  };
}

/** 말풍선 꼬리가 컷/뷰포트 테두리를 넘어가지 않도록 방향별 최대 꼬리 길이를 클램프한다. */
function clampTailHeightToSafeBox(
  bubble: AnchorBubbleShape,
  result: BubbleAnchorTailResult,
  safeBox: ViewportSafeRect | null,
  canvasWidth: number,
  canvasHeight?: number,
): { readonly tailHeight: number; readonly clamped: boolean } {
  if ((bubble.rotation ?? 0) !== 0) {
    return { tailHeight: result.tailHeight, clamped: false };
  }
  const margin = KONVA_VIEWPORT_TAIL_SAFE_MARGIN_PX;
  const minX = safeBox ? safeBox.x + margin : margin;
  const maxX = safeBox ? safeBox.x + safeBox.width - margin : canvasWidth - margin;
  const minY = safeBox ? safeBox.y + margin : margin;
  const maxY = safeBox
    ? safeBox.y + safeBox.height - margin
    : canvasHeight && canvasHeight > 0
      ? canvasHeight - margin
      : Number.POSITIVE_INFINITY;

  let available: number;
  if (result.tailDirection === "bottom") {
    available = Math.floor(maxY - (bubble.y + bubble.height));
  } else if (result.tailDirection === "top") {
    available = Math.floor(bubble.y - minY);
  } else if (result.tailDirection === "left") {
    available = Math.floor(bubble.x - minX);
  } else {
    available = Math.floor(maxX - (bubble.x + bubble.width));
  }

  if (!Number.isFinite(available)) {
    return { tailHeight: result.tailHeight, clamped: false };
  }
  const bounded = clamp(
    Math.min(result.tailHeight, available),
    BUBBLE_ANCHOR_LENGTH_RANGE.min,
    BUBBLE_ANCHOR_LENGTH_RANGE.max,
  );
  return {
    tailHeight: bounded,
    clamped: bounded !== result.tailHeight,
  };
}

/**
 * 단일 Konva 말풍선에 대해 화자 마그네틱 스냅 + 컷/뷰포트 경계 안전 클램프가 반영된 꼬리 패치를 계산한다.
 */
export function computeKonvaViewportBubbleTailSnap(input: {
  readonly bubble: AnchorBubbleShape;
  readonly targetPoint: { readonly x: number; readonly y: number };
  readonly panel?: ViewportSafeRect | null;
  readonly speakerTargets?: readonly SpeakerSnapTarget[];
  readonly snapRadiusPx?: number;
  readonly canvasWidth?: number;
  readonly canvasHeight?: number;
}): KonvaBubbleTailSnapPatch | null {
  const { bubble } = input;
  if (bubble.tail === "none") return null;

  const canvasWidth = input.canvasWidth ?? DEFAULT_KONVA_CANVAS_WIDTH_PX;
  const snapRadius = input.snapRadiusPx ?? KONVA_SPEAKER_MAGNETIC_SNAP_RADIUS_PX;

  let matchedSpeaker: SpeakerSnapTarget | null = null;
  let bestDist = snapRadius;
  for (const candidate of input.speakerTargets ?? []) {
    const dist = Math.hypot(
      candidate.mouthPoint.x - input.targetPoint.x,
      candidate.mouthPoint.y - input.targetPoint.y,
    );
    if (dist <= bestDist) {
      bestDist = dist;
      matchedSpeaker = candidate;
    }
  }

  const rawTarget = matchedSpeaker ? matchedSpeaker.mouthPoint : input.targetPoint;
  const safeTarget = clampPointToPanelOrViewportSafeBox(rawTarget, {
    panel: input.panel,
    canvasWidth,
    canvasHeight: input.canvasHeight,
  });

  const centerX = bubble.x + bubble.width * 0.5;
  const inferredTailSide: "left" | "right" =
    bubble.tail === "left" || bubble.tail === "right"
      ? bubble.tail
      : safeTarget.x >= centerX
        ? "right"
        : "left";

  // 외곽 양수 거리(outward signed distance) 기반 변 판정:
  // 화자가 넓은 가로 말풍선 아래(localY > h)에 있을 때 |localX - w| < localY - h 때문에
  // 옆변(right/left)으로 꼬리가 꺾이는 왜곡을 방지한다.
  const rotRad = (-(bubble.rotation ?? 0) * Math.PI) / 180;
  const relX = safeTarget.x - bubble.x;
  const relY = safeTarget.y - bubble.y;
  const localX = relX * Math.cos(rotRad) - relY * Math.sin(rotRad);
  const localY = relX * Math.sin(rotRad) + relY * Math.cos(rotRad);
  const outBot = localY - bubble.height;
  const outTop = -localY;
  const outLeft = -localX;
  const outRight = localX - bubble.width;
  const maxOut = Math.max(outBot, outTop, outLeft, outRight);

  let anchorResult: BubbleAnchorTailResult | null;
  if (maxOut > 0) {
    let dir: BubbleTailDirection;
    let rawRatio: number;
    let rawDist: number;
    if (maxOut === outBot) {
      dir = "bottom";
      rawRatio = clamp(localX / bubble.width, 0.15, 0.85);
      rawDist = outBot;
    } else if (maxOut === outTop) {
      dir = "top";
      rawRatio = clamp(localX / bubble.width, 0.15, 0.85);
      rawDist = outTop;
    } else if (maxOut === outLeft) {
      dir = "left";
      rawRatio = clamp(localY / bubble.height, 0.15, 0.85);
      rawDist = outLeft;
    } else {
      dir = "right";
      rawRatio = clamp(localY / bubble.height, 0.15, 0.85);
      rawDist = outRight;
    }
    if (inferredTailSide === "right" && (dir === "bottom" || dir === "top")) {
      rawRatio = 1 - rawRatio;
    }
    anchorResult = {
      tailDirection: dir,
      tailXRatio: Math.round(rawRatio * 100) / 100,
      tailHeight: clamp(
        Math.round(rawDist * 0.55),
        BUBBLE_ANCHOR_LENGTH_RANGE.min,
        BUBBLE_ANCHOR_LENGTH_RANGE.max,
      ),
    };
  } else {
    anchorResult = computeBubbleAnchorTail(
      { ...bubble, tail: inferredTailSide },
      { x: safeTarget.x, y: safeTarget.y },
      { mirrorRightTail: true },
    );
  }
  if (!anchorResult) return null;

  const heightClamp = clampTailHeightToSafeBox(
    bubble,
    anchorResult,
    input.panel ?? null,
    canvasWidth,
    input.canvasHeight,
  );

  return {
    tail: inferredTailSide,
    tailDirection: anchorResult.tailDirection,
    tailXRatio: anchorResult.tailXRatio,
    tailHeight: heightClamp.tailHeight,
    ...(matchedSpeaker
      ? { tailAnchorId: matchedSpeaker.id, tailAnchorPoint: undefined }
      : { tailAnchorId: undefined, tailAnchorPoint: { x: safeTarget.x, y: safeTarget.y } }),
    clampedToFrame: safeTarget.clamped || heightClamp.clamped,
  };
}

function findContainingSpatialFrame(
  el: DialogueElementLike,
  frames: readonly SpatialFrame[],
): ViewportSafeRect | null {
  if (frames.length === 0) return null;
  const rank = inferredFrameRank(el, frames);
  const matched = frames[rank];
  if (!matched) return null;
  return {
    x: matched.x,
    y: matched.y,
    width: matched.width,
    height: matched.height,
  };
}

/**
 * 페이지 내 잠기지 않은 모든 대사 말풍선의 꼬리를 소속 컷 캐릭터/화자 앵커 방향으로 일괄 자동 스냅한다.
 * 변경 사항이 없는 페이지·요소는 참조 동일성을 그대로 유지한다.
 */
export function autoSnapPageBubbleTails(
  pages: readonly DialoguePageLike[],
  options: {
    readonly scope?: DialogueReplaceScope;
    readonly currentPageId?: string;
    readonly canvasWidth?: number;
    readonly presetOverride?: SpeakerAnchorPreset;
  } = {},
): PageBubbleTailAutoSnapResult {
  const scope = options.scope ?? "all";
  const canvasWidth = options.canvasWidth ?? DEFAULT_KONVA_CANVAS_WIDTH_PX;
  let snappedCount = 0;
  let frameClampedCount = 0;
  let lockedSkipped = 0;
  let anyPageChanged = false;

  const nextPages = pages.map((page) => {
    if (scope === "current" && page.id !== options.currentPageId) return page;

    const groups = page.groups ?? [];
    const frames = collectSpatialFrames(page.elements);
    const elementById = new Map<string, DialogueElementLike>();
    const speakerTargetsByFrameRank = new Map<number, SpeakerSnapTarget[]>();

    for (const el of page.elements) {
      elementById.set(el.id, el);
      if (
        el.type === "image" &&
        isFiniteNumber(el.x) &&
        isFiniteNumber(el.y) &&
        isFiniteNumber(el.width) &&
        isFiniteNumber(el.height) &&
        el.width > 0 &&
        el.height > 0
      ) {
        const rank = inferredFrameRank(el, frames);
        const list = speakerTargetsByFrameRank.get(rank) ?? [];
        const bounds: AnchorTargetBounds = {
          x: el.x,
          y: el.y,
          w: el.width,
          h: el.height,
        };
        list.push({
          id: el.id,
          bounds,
          mouthPoint: resolveElementSpeakerMouthPoint(bounds, el.type),
          label: el.name,
        });
        speakerTargetsByFrameRank.set(rank, list);
      }
    }

    const dialogueCounterByFrame = new Map<number, number>();
    let pageChanged = false;

    const nextElements = page.elements.map((el) => {
      if (el.type !== "bubble") return el;
      if (el.variant && NON_TAILED_VARIANTS.has(el.variant)) return el;
      if (el.tail === "none") return el;
      if (isEffectivelyLocked(el, groups)) {
        lockedSkipped += 1;
        return el;
      }
      if (
        !isFiniteNumber(el.x) ||
        !isFiniteNumber(el.y) ||
        !isFiniteNumber(el.width) ||
        !isFiniteNumber(el.height) ||
        el.width <= 0 ||
        el.height <= 0
      ) {
        return el;
      }

      const frameRank = inferredFrameRank(el, frames);
      const dialogueIndex = dialogueCounterByFrame.get(frameRank) ?? 0;
      dialogueCounterByFrame.set(frameRank, dialogueIndex + 1);

      const panel = findContainingSpatialFrame(el, frames);
      const frameTargets = speakerTargetsByFrameRank.get(frameRank) ?? [];
      const frameEl = frames[frameRank] ? elementById.get(frames[frameRank]!.id) : undefined;

      // 1) 명시 tailAnchorId 대상이 살아 있으면 해당 요소 입 좌표 사용
      let targetPoint: { x: number; y: number } | null = null;
      let explicitTargets: readonly SpeakerSnapTarget[] = frameTargets;

      if (el.tailAnchorId) {
        const linked = elementById.get(el.tailAnchorId);
        if (
          linked &&
          linked.id !== el.id &&
          isFiniteNumber(linked.x) &&
          isFiniteNumber(linked.y) &&
          isFiniteNumber(linked.width) &&
          isFiniteNumber(linked.height)
        ) {
          const bounds = { x: linked.x, y: linked.y, w: linked.width, h: linked.height };
          const mouth = resolveElementSpeakerMouthPoint(bounds, linked.type);
          targetPoint = mouth;
          explicitTargets = [{ id: linked.id, bounds, mouthPoint: mouth, label: linked.name }];
        }
      }

      // 2) 프리셋 오버라이드가 없을 때 기존 tailAnchorPoint 또는 프레임 내 가장 가까운 인물 입 선택
      if (!targetPoint && !options.presetOverride && el.tailAnchorPoint) {
        targetPoint = el.tailAnchorPoint;
      }
      if (!targetPoint && !options.presetOverride && frameTargets.length > 0) {
        const bubbleCx = el.x + el.width * 0.5;
        const sorted = [...frameTargets].sort(
          (a, b) => Math.abs(a.mouthPoint.x - bubbleCx) - Math.abs(b.mouthPoint.x - bubbleCx),
        );
        targetPoint = sorted[0]!.mouthPoint;
      }

      // 3) 컷 프레임 화자 슬롯 추론 폴백
      const fallbackFrame: ViewportSafeRect = panel ?? {
        x: 48,
        y: Math.max(0, el.y - 32),
        width: canvasWidth - 96,
        height: 560,
      };
      const inferred = inferPanelSpeakerAnchorPoint({
        frame: fallbackFrame,
        dialogueIndex,
        directionNote: frameEl?.name ?? "",
        preset: options.presetOverride ?? "dialogue-alternating",
      });
      const effectiveTarget = targetPoint ?? { x: inferred.x, y: inferred.y };
      const preferredTail =
        options.presetOverride
          ? inferred.tailSide
          : el.tail === "left" || el.tail === "right"
            ? el.tail
            : el.x + el.width * 0.5 > fallbackFrame.x + fallbackFrame.width * 0.5
              ? "right"
              : "left";

      const snapPatch = computeKonvaViewportBubbleTailSnap({
        bubble: {
          x: el.x,
          y: el.y,
          width: el.width,
          height: el.height,
          rotation: el.rotation ?? 0,
          tail: preferredTail,
        },
        targetPoint: effectiveTarget,
        panel,
        speakerTargets: options.presetOverride ? [] : explicitTargets,
        canvasWidth,
      });

      if (!snapPatch) return el;

      const unchanged =
        el.tail === snapPatch.tail &&
        el.tailDirection === snapPatch.tailDirection &&
        el.tailXRatio === snapPatch.tailXRatio &&
        el.tailHeight === snapPatch.tailHeight &&
        el.tailAnchorId === snapPatch.tailAnchorId &&
        el.tailAnchorPoint?.x === snapPatch.tailAnchorPoint?.x &&
        el.tailAnchorPoint?.y === snapPatch.tailAnchorPoint?.y;

      if (unchanged) return el;

      pageChanged = true;
      snappedCount += 1;
      if (snapPatch.clampedToFrame) frameClampedCount += 1;

      return {
        ...el,
        tail: snapPatch.tail,
        tailDirection: snapPatch.tailDirection,
        tailXRatio: snapPatch.tailXRatio,
        tailHeight: snapPatch.tailHeight,
        tailAnchorId: snapPatch.tailAnchorId,
        tailAnchorPoint: snapPatch.tailAnchorPoint,
      };
    });

    if (!pageChanged) return page;
    anyPageChanged = true;
    return { ...page, elements: nextElements };
  });

  return {
    pages: anyPageChanged ? nextPages : pages,
    snappedCount,
    frameClampedCount,
    lockedSkipped,
  };
}
