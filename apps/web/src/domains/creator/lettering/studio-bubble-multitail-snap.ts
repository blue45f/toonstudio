/**
 * Studio Bubble Multi-Tail Auto-Branching Snap — 다중 화자 합창 대사 파서 및 Konva 2D `extraTails` 분기 스냅 순수 코어.
 *
 * 역할:
 * 1) 다중 화자 동시 합창 대사(`민수·서연`, `민수 & 서연`, `민수, 서연`, `합창`, `일동` 또는 `chorus-dual` 프리셋)를
 *    파싱해 최대 `BUBBLE_MAX_TAILS = 3`명의 발화자 목록과 컷 프레임 내부 좌->우 입 좌표를 추론한다.
 * 2) Konva 2D 단일 말풍선에서 주 꼬리(`tailDirection`/`tailXRatio`/`tailHeight` — 우측 미러링 호환)와
 *    보조 `extraTails: BubbleTailSpec[]`(`0..1` 비미러 직접 비율, 변 공유 시 `separateSharedEdgeRatios` 비충돌 이격,
 *    컷 테두리 `12px` 안전 여백 클램프)를 동시 계산한다.
 *
 * DOM/Konva 런타임 무의존 순수 코어.
 */
import { isEffectivelyLocked } from "../layer/layers";
import { BUBBLE_ANCHOR_LENGTH_RANGE } from "./studio-bubble-anchor";
import { hasCustomBubbleShape } from "./studio-bubble-custom-shape";
import {
  BUBBLE_MAX_TAILS,
  normalizeExtraTails,
  type BubbleTailDirection,
  type BubbleTailSide,
  type BubbleTailSpec,
} from "./studio-bubble-path";
import {
  clampPointToPanelOrViewportSafeBox,
  computeKonvaViewportBubbleTailSnap,
  DEFAULT_KONVA_CANVAS_WIDTH_PX,
  inferPanelSpeakerAnchorPoint,
  KONVA_VIEWPORT_TAIL_SAFE_MARGIN_PX,
  resolveElementSpeakerMouthPoint,
  type SpeakerAnchorPreset,
  type SpeakerSnapTarget,
  type ViewportSafeRect,
} from "./studio-bubble-viewport-tail-snap";
import {
  collectSpatialFrames,
  inferredFrameRank,
  type DialogueElementLike,
  type DialoguePageLike,
  type DialogueReplaceScope,
  type SpatialFrame,
} from "./studio-dialogue-batch";

export interface MultiSpeakerAnchorTarget {
  readonly id?: string;
  readonly label?: string;
  readonly point: { readonly x: number; readonly y: number };
}

export interface MultiSpeakerBubbleTailPatch {
  readonly tail: "left" | "right";
  readonly tailDirection: BubbleTailDirection;
  readonly tailXRatio: number;
  readonly tailHeight: number;
  readonly extraTails: BubbleTailSpec[];
  readonly tailAnchorId?: string;
  readonly tailAnchorPoint?: { readonly x: number; readonly y: number };
  readonly extraTailAnchorIds?: readonly string[];
  readonly extraTailAnchorPoints?: readonly { readonly x: number; readonly y: number }[];
  readonly totalTailCount: number;
  readonly clampedToFrame: boolean;
}

export interface MultiSpeakerPageAutoSnapResult {
  readonly pages: readonly DialoguePageLike[];
  readonly snappedCount: number;
  readonly multiTailBubbleCount: number;
  readonly frameClampedCount: number;
  readonly lockedSkipped: number;
}

const NON_SPEAKER_CUES = new Set(["나레이션", "해설", "효과음", "sfx", "내레이션"]);
const CHORUS_GROUP_CUES = new Set(["합창", "일동", "동시에", "다같이", "다 같이", "모두"]);
const MULTI_SPEAKER_SPLIT_REGEX = /\s*(?:[·ㆍ&+/]|,|(?:\s+(?:및|그리고)\s+))\s*/u;
export const NON_TAILED_BUBBLE_VARIANTS = new Set<string>(["box", "system", "heart", "caption"]);

function clamp(value: number, min: number, max: number): number {
  if (max < min) return (min + max) * 0.5;
  return Math.min(max, Math.max(min, value));
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/**
 * 화자 표기(`민수·서연`, `민수 & 서연`, `민수, 서연, 지훈`, `합창`)에서 동시 발화 화자 목록(최대 3명)을 추출한다.
 */
export function parseMultiSpeakerNames(speakerRaw: string | null | undefined): readonly string[] {
  if (!speakerRaw) return [];
  const cleaned = speakerRaw.replace(/\s*대사\s*$/u, "").trim();
  if (!cleaned || NON_SPEAKER_CUES.has(cleaned.toLowerCase())) return [];

  if (CHORUS_GROUP_CUES.has(cleaned)) {
    return ["화자 1", "화자 2"];
  }

  if (MULTI_SPEAKER_SPLIT_REGEX.test(cleaned)) {
    const parts = cleaned
      .split(MULTI_SPEAKER_SPLIT_REGEX)
      .map((part) => part.trim())
      .filter((part) => part.length > 0 && part.length <= 14 && !NON_SPEAKER_CUES.has(part.toLowerCase()));
    const deduped = [...new Set(parts)].slice(0, BUBBLE_MAX_TAILS);
    if (deduped.length >= 2) return deduped;
  }

  return [cleaned];
}

/** 컷 프레임 내 동시 발화 화자(2~3인)의 입 좌표를 좌->우 대칭 구도로 추론한다. */
export function inferMultiSpeakerAnchorPoints(input: {
  readonly frame: ViewportSafeRect;
  readonly speakerCount: number;
  readonly dialogueIndex?: number;
}): readonly { readonly x: number; readonly y: number }[] {
  const count = clamp(Math.round(input.speakerCount), 2, BUBBLE_MAX_TAILS);
  const { frame, dialogueIndex = 0 } = input;
  const safeMargin = KONVA_VIEWPORT_TAIL_SAFE_MARGIN_PX + 10;
  const xRatios = count === 3 ? [0.22, 0.5, 0.78] : [0.28, 0.72];
  const baseYRatio = Math.min(0.78, 0.62 + Math.min(dialogueIndex, 2) * 0.05);

  return xRatios.map((xr, idx) => ({
    x: Math.round(
      clamp(frame.x + frame.width * xr, frame.x + safeMargin, frame.x + frame.width - safeMargin),
    ),
    y: Math.round(
      clamp(
        frame.y + frame.height * (baseYRatio + (count === 3 && idx === 1 ? 0.04 : 0)),
        frame.y + safeMargin,
        frame.y + frame.height - safeMargin,
      ),
    ),
  }));
}

/** 보조 화자 1명을 향한 un-mirrored `BubbleTailSpec`(`0..1` 직접 비율)을 계산한다. */
function computeDirectSecondaryTailSpec(input: {
  readonly bubble: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    readonly rotation?: number;
  };
  readonly safeTarget: { readonly x: number; readonly y: number };
  readonly panel: ViewportSafeRect | null;
  readonly canvasWidth: number;
  readonly canvasHeight?: number;
}): { readonly spec: BubbleTailSpec; readonly clamped: boolean } {
  const { bubble, safeTarget, panel, canvasWidth, canvasHeight } = input;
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

  let direction: BubbleTailDirection;
  let ratio: number;
  let rawDist: number;
  let side: BubbleTailSide = "center";

  if (maxOut > 0) {
    if (maxOut === outBot) {
      direction = "bottom";
      ratio = clamp(localX / bubble.width, 0.18, 0.82);
      rawDist = outBot;
      side = localX < bubble.width * 0.44 ? "left" : localX > bubble.width * 0.56 ? "right" : "center";
    } else if (maxOut === outTop) {
      direction = "top";
      ratio = clamp(localX / bubble.width, 0.18, 0.82);
      rawDist = outTop;
      side = localX < bubble.width * 0.44 ? "left" : localX > bubble.width * 0.56 ? "right" : "center";
    } else if (maxOut === outLeft) {
      direction = "left";
      ratio = clamp(localY / bubble.height, 0.2, 0.8);
      rawDist = outLeft;
    } else {
      direction = "right";
      ratio = clamp(localY / bubble.height, 0.2, 0.8);
      rawDist = outRight;
    }
  } else {
    direction = localY >= bubble.height * 0.5 ? "bottom" : "top";
    ratio = clamp(localX / bubble.width, 0.2, 0.8);
    rawDist = 28;
  }

  const minDim = Math.min(bubble.width, bubble.height);
  const base = Math.round(clamp(minDim * 0.16, 12, 22));
  let length = clamp(
    Math.round(rawDist * 0.55),
    BUBBLE_ANCHOR_LENGTH_RANGE.min,
    Math.min(72, Math.round(minDim * 0.42)),
  );
  let clamped = false;

  if ((bubble.rotation ?? 0) === 0) {
    const margin = KONVA_VIEWPORT_TAIL_SAFE_MARGIN_PX;
    const minX = panel ? panel.x + margin : margin;
    const maxX = panel ? panel.x + panel.width - margin : canvasWidth - margin;
    const minY = panel ? panel.y + margin : margin;
    const maxY = panel
      ? panel.y + panel.height - margin
      : canvasHeight && canvasHeight > 0
        ? canvasHeight - margin
        : Number.POSITIVE_INFINITY;

    const available =
      direction === "bottom"
        ? Math.floor(maxY - (bubble.y + bubble.height))
        : direction === "top"
          ? Math.floor(bubble.y - minY)
          : direction === "left"
            ? Math.floor(bubble.x - minX)
            : Math.floor(maxX - (bubble.x + bubble.width));

    if (Number.isFinite(available)) {
      const nextLen = clamp(Math.min(length, available), BUBBLE_ANCHOR_LENGTH_RANGE.min, 90);
      clamped = nextLen !== length;
      length = nextLen;
    }
  }

  return {
    spec: { direction, ratio: round2(ratio), length, base, side, bend: 0 },
    clamped,
  };
}

/** 같은 변에 놓인 주 꼬리와 보조 `extraTails` 사이의 홈 비율이 겹치지 않도록 최소 간격을 보장한다. */
function separateSharedEdgeRatios(
  primaryUnmirrored: { readonly direction: BubbleTailDirection; readonly ratio: number },
  extraSpecs: readonly BubbleTailSpec[],
  width: number,
  height: number,
): BubbleTailSpec[] {
  if (extraSpecs.length === 0) return [];
  const next = extraSpecs.map((spec) => ({ ...spec }));

  for (const dir of ["bottom", "top", "left", "right"] as const) {
    const span = dir === "bottom" || dir === "top" ? width : height;
    const minGap = clamp(28 / Math.max(80, span), 0.16, 0.28);
    const occupied: number[] =
      primaryUnmirrored.direction === dir ? [primaryUnmirrored.ratio] : [];

    for (const item of next) {
      if (item.direction !== dir) continue;
      let candidate = clamp(item.ratio, 0.18, 0.82);
      for (const taken of occupied) {
        if (Math.abs(candidate - taken) < minGap) {
          const pushRight = candidate >= taken ? taken + minGap : taken - minGap;
          const pushLeft = candidate >= taken ? taken - minGap : taken + minGap;
          candidate =
            pushRight >= 0.18 && pushRight <= 0.82
              ? pushRight
              : clamp(pushLeft, 0.18, 0.82);
        }
      }
      item.ratio = round2(candidate);
      occupied.push(item.ratio);
    }
  }

  return normalizeExtraTails(next);
}

/**
 * 1~3명의 화자 앵커 타깃에 대해 주 꼬리 + 보조 `extraTails`(합창 말풍선 다중 꼬리)를 계산한다.
 */
export function computeMultiSpeakerBubbleTails(input: {
  readonly bubble: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    readonly rotation?: number;
    readonly tail?: "left" | "right" | "none";
  };
  readonly speakerTargets: readonly MultiSpeakerAnchorTarget[];
  readonly panel?: ViewportSafeRect | null;
  readonly canvasWidth?: number;
  readonly canvasHeight?: number;
}): MultiSpeakerBubbleTailPatch | null {
  if (input.bubble.tail === "none" || input.speakerTargets.length === 0) return null;
  const canvasWidth = input.canvasWidth ?? DEFAULT_KONVA_CANVAS_WIDTH_PX;

  const ordered = [...input.speakerTargets]
    .slice(0, BUBBLE_MAX_TAILS)
    .sort((a, b) => a.point.x - b.point.x || a.point.y - b.point.y);

  const primaryTarget = ordered[0]!;
  const primarySnap = computeKonvaViewportBubbleTailSnap({
    bubble: {
      ...input.bubble,
      tail: ordered.length >= 2 ? "left" : input.bubble.tail,
    },
    targetPoint: primaryTarget.point,
    panel: input.panel,
    speakerTargets: primaryTarget.id
      ? [{ id: primaryTarget.id, mouthPoint: primaryTarget.point, label: primaryTarget.label }]
      : [],
    canvasWidth,
    canvasHeight: input.canvasHeight,
  });
  if (!primarySnap) return null;

  if (ordered.length === 1) {
    return {
      tail: primarySnap.tail,
      tailDirection: primarySnap.tailDirection,
      tailXRatio: primarySnap.tailXRatio,
      tailHeight: primarySnap.tailHeight,
      extraTails: [],
      tailAnchorId: primarySnap.tailAnchorId,
      tailAnchorPoint: primarySnap.tailAnchorPoint,
      extraTailAnchorIds: undefined,
      extraTailAnchorPoints: undefined,
      totalTailCount: 1,
      clampedToFrame: primarySnap.clampedToFrame,
    };
  }

  const primaryUnmirroredRatio =
    primarySnap.tail === "right" &&
    (primarySnap.tailDirection === "bottom" || primarySnap.tailDirection === "top")
      ? 1 - primarySnap.tailXRatio
      : primarySnap.tailXRatio;

  const rawExtras: BubbleTailSpec[] = [];
  const extraIds: string[] = [];
  const extraPoints: { x: number; y: number }[] = [];
  let anyExtraClamped = false;

  for (const secondary of ordered.slice(1)) {
    const safeTarget = clampPointToPanelOrViewportSafeBox(secondary.point, {
      panel: input.panel,
      canvasWidth,
      canvasHeight: input.canvasHeight,
    });
    const built = computeDirectSecondaryTailSpec({
      bubble: input.bubble,
      safeTarget,
      panel: input.panel ?? null,
      canvasWidth,
      canvasHeight: input.canvasHeight,
    });
    rawExtras.push(built.spec);
    if (built.clamped || safeTarget.clamped) anyExtraClamped = true;
    if (secondary.id) extraIds.push(secondary.id);
    extraPoints.push({ x: safeTarget.x, y: safeTarget.y });
  }

  const extraTails = separateSharedEdgeRatios(
    { direction: primarySnap.tailDirection, ratio: primaryUnmirroredRatio },
    rawExtras,
    input.bubble.width,
    input.bubble.height,
  );

  return {
    tail: primarySnap.tail,
    tailDirection: primarySnap.tailDirection,
    tailXRatio: primarySnap.tailXRatio,
    tailHeight: primarySnap.tailHeight,
    extraTails,
    tailAnchorId: primarySnap.tailAnchorId,
    tailAnchorPoint: primarySnap.tailAnchorPoint,
    extraTailAnchorIds: extraIds.length > 0 ? extraIds : undefined,
    extraTailAnchorPoints: extraPoints.length > 0 ? extraPoints : undefined,
    totalTailCount: 1 + extraTails.length,
    clampedToFrame: primarySnap.clampedToFrame || anyExtraClamped,
  };
}

export function findContainingBubbleFrame(
  el: DialogueElementLike,
  frames: readonly SpatialFrame[],
): ViewportSafeRect | null {
  if (frames.length === 0) return null;
  const rank = inferredFrameRank(el, frames);
  const matched = frames[rank];
  return matched
    ? { x: matched.x, y: matched.y, width: matched.width, height: matched.height }
    : null;
}

export function sameBubbleTailSpecs(
  left: readonly BubbleTailSpec[] | undefined,
  right: readonly BubbleTailSpec[],
): boolean {
  const a = left ?? [];
  if (a.length !== right.length) return false;
  return a.every(
    (item, idx) =>
      item.direction === right[idx]?.direction &&
      item.ratio === right[idx]?.ratio &&
      item.length === right[idx]?.length &&
      item.base === right[idx]?.base &&
      item.side === right[idx]?.side,
  );
}

/**
 * 페이지 내 대사 말풍선을 스캔해 단일 화자는 1갈래 꼬리, 동시 발화(`민수·서연` / `chorus-dual` / 다중 앵커)는
 * 2~3갈래 합창 꼬리(`extraTails`)로 일괄 자동 스냅한다.
 */
export function autoSnapMultiSpeakerPageBubbles(
  pages: readonly DialoguePageLike[],
  options: {
    readonly scope?: DialogueReplaceScope;
    readonly currentPageId?: string;
    readonly canvasWidth?: number;
    readonly presetOverride?: SpeakerAnchorPreset;
  } = {},
): MultiSpeakerPageAutoSnapResult {
  const scope = options.scope ?? "all";
  const canvasWidth = options.canvasWidth ?? DEFAULT_KONVA_CANVAS_WIDTH_PX;
  let snappedCount = 0;
  let multiTailBubbleCount = 0;
  let frameClampedCount = 0;
  let lockedSkipped = 0;
  let anyPageChanged = false;

  const nextPages = pages.map((page) => {
    if (scope === "current" && page.id !== options.currentPageId) return page;

    const groups = page.groups ?? [];
    const frames = collectSpatialFrames(page.elements);
    const elementById = new Map<string, DialogueElementLike>();
    const speakerTargetsByFrame = new Map<number, SpeakerSnapTarget[]>();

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
        const list = speakerTargetsByFrame.get(rank) ?? [];
        const bounds = { x: el.x, y: el.y, w: el.width, h: el.height };
        list.push({
          id: el.id,
          bounds,
          mouthPoint: resolveElementSpeakerMouthPoint(bounds, el.type),
          label: el.name,
        });
        speakerTargetsByFrame.set(rank, list);
      }
    }

    const dialogueCounterByFrame = new Map<number, number>();
    let pageChanged = false;

    const nextElements = page.elements.map((el) => {
      if (el.type !== "bubble") return el;
      if (el.variant && NON_TAILED_BUBBLE_VARIANTS.has(el.variant)) return el;
      // 직접 만든 테두리에는 꼬리까지 그려져 있어 꼬리 값을 바꿔도 보이는 꼬리는 그대로다.
      if (el.tail === "none" || hasCustomBubbleShape(el.customShapePoints)) return el;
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

      const panel = findContainingBubbleFrame(el, frames);
      const fallbackFrame: ViewportSafeRect = panel ?? {
        x: 48,
        y: Math.max(0, el.y - 32),
        width: canvasWidth - 96,
        height: 560,
      };
      const frameTargets = speakerTargetsByFrame.get(frameRank) ?? [];
      const speakerNames = parseMultiSpeakerNames(el.name);
      const wantsMultiTail =
        options.presetOverride === "chorus-dual" ||
        (!options.presetOverride &&
          (speakerNames.length >= 2 ||
            (el.extraTailAnchorPoints?.length ?? 0) > 0 ||
            (el.extraTailAnchorIds?.length ?? 0) > 0 ||
            (el.extraTails?.length ?? 0) > 0));

      let resolvedTargets: MultiSpeakerAnchorTarget[];

      if (wantsMultiTail) {
        const desiredCount = Math.max(2, Math.min(BUBBLE_MAX_TAILS, speakerNames.length || 2));
        if (!options.presetOverride && el.tailAnchorPoint && (el.extraTailAnchorPoints?.length ?? 0) > 0) {
          resolvedTargets = [
            { point: el.tailAnchorPoint },
            ...(el.extraTailAnchorPoints ?? []).map((pt) => ({ point: pt })),
          ].slice(0, BUBBLE_MAX_TAILS);
        } else if (frameTargets.length >= 2) {
          resolvedTargets = [...frameTargets]
            .sort((a, b) => a.mouthPoint.x - b.mouthPoint.x)
            .slice(0, desiredCount)
            .map((t) => ({ id: t.id, label: t.label, point: t.mouthPoint }));
        } else {
          resolvedTargets = inferMultiSpeakerAnchorPoints({
            frame: fallbackFrame,
            speakerCount: desiredCount,
            dialogueIndex,
          }).map((pt, idx) => ({ label: speakerNames[idx], point: pt }));
        }
      } else {
        let singleTarget: MultiSpeakerAnchorTarget | null = null;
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
            singleTarget = {
              id: linked.id,
              label: linked.name,
              point: resolveElementSpeakerMouthPoint(
                { x: linked.x, y: linked.y, w: linked.width, h: linked.height },
                linked.type,
              ),
            };
          }
        }
        if (!singleTarget && !options.presetOverride && el.tailAnchorPoint) {
          singleTarget = { point: el.tailAnchorPoint };
        }
        if (!singleTarget && !options.presetOverride && frameTargets.length > 0) {
          const cx = el.x + el.width * 0.5;
          const nearest = [...frameTargets].sort(
            (a, b) => Math.abs(a.mouthPoint.x - cx) - Math.abs(b.mouthPoint.x - cx),
          )[0]!;
          singleTarget = { id: nearest.id, label: nearest.label, point: nearest.mouthPoint };
        }
        if (!singleTarget) {
          const frameEl = frames[frameRank] ? elementById.get(frames[frameRank]!.id) : undefined;
          const inferred = inferPanelSpeakerAnchorPoint({
            frame: fallbackFrame,
            dialogueIndex,
            directionNote: frameEl?.name ?? "",
            preset: options.presetOverride ?? "dialogue-alternating",
          });
          singleTarget = { point: { x: inferred.x, y: inferred.y } };
        }
        resolvedTargets = [singleTarget];
      }

      const patch = computeMultiSpeakerBubbleTails({
        bubble: {
          x: el.x,
          y: el.y,
          width: el.width,
          height: el.height,
          rotation: el.rotation ?? 0,
          tail: el.tail,
        },
        speakerTargets: resolvedTargets,
        panel,
        canvasWidth,
      });
      if (!patch) return el;

      const nextExtraOrUndefined = patch.extraTails.length > 0 ? patch.extraTails : undefined;
      const unchanged =
        el.tail === patch.tail &&
        el.tailDirection === patch.tailDirection &&
        el.tailXRatio === patch.tailXRatio &&
        el.tailHeight === patch.tailHeight &&
        sameBubbleTailSpecs(el.extraTails, patch.extraTails) &&
        el.tailAnchorId === patch.tailAnchorId &&
        el.tailAnchorPoint?.x === patch.tailAnchorPoint?.x &&
        el.tailAnchorPoint?.y === patch.tailAnchorPoint?.y;

      if (unchanged) return el;

      pageChanged = true;
      snappedCount += 1;
      if (patch.extraTails.length > 0) multiTailBubbleCount += 1;
      if (patch.clampedToFrame) frameClampedCount += 1;

      return {
        ...el,
        tail: patch.tail,
        tailDirection: patch.tailDirection,
        tailXRatio: patch.tailXRatio,
        tailHeight: patch.tailHeight,
        extraTails: nextExtraOrUndefined,
        tailAnchorId: patch.tailAnchorId,
        tailAnchorPoint: patch.tailAnchorPoint,
        extraTailAnchorIds: patch.extraTailAnchorIds,
        extraTailAnchorPoints: patch.extraTailAnchorPoints,
      };
    });

    if (!pageChanged) return page;
    anyPageChanged = true;
    return { ...page, elements: nextElements };
  });

  return {
    pages: anyPageChanged ? nextPages : pages,
    snappedCount,
    multiTailBubbleCount,
    frameClampedCount,
    lockedSkipped,
  };
}
