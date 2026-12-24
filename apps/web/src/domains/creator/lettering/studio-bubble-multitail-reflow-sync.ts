/**
 * Studio Bubble Multilingual Reflow & Tail Coupling Engine.
 *
 * `ko | en | ja | es` 4개 국어 및 일본어 세로쓰기(`vertical-rl` Tategaki) 대사 리플로우 시
 * 말풍선 본체 `(x, y, width, height, fontSize, lineHeight, vertical)`를 소속 컷 안전 영역(`12px` 여백)과
 * 화자 입 회피선 안에서 동적 확장·종횡비 전환하고, 주 꼬리·보조 `extraTails`(합창 다중 꼬리)를
 * 화자 입 앵커로 즉시 재스냅한다.
 *
 * DOM/Konva 런타임 무의존 순수 코어.
 */
import { isEffectivelyLocked } from "../layer/layers";
import {
  BUBBLE_SAFE_PADDING_RATIO,
  LOCALE_TYPOGRAPHY_PROFILES,
  solveMultilingualBubbleReflow,
  type BubbleReflowLocale,
  type MultilingualBubbleReflowResult,
} from "./multilingual-bubble-reflow-solver";
import {
  autoSnapMultiSpeakerPageBubbles,
  computeMultiSpeakerBubbleTails,
  findContainingBubbleFrame,
  NON_TAILED_BUBBLE_VARIANTS,
  sameBubbleTailSpecs,
  type MultiSpeakerAnchorTarget,
} from "./studio-bubble-multitail-snap";
import { shrinksTextInOwnOutline } from "./studio-bubble-outline-scale";
import {
  normalizeExtraTails,
  type BubbleTailDirection,
  type BubbleTailSpec,
} from "./studio-bubble-path";
import {
  DEFAULT_KONVA_CANVAS_WIDTH_PX,
  KONVA_VIEWPORT_TAIL_SAFE_MARGIN_PX,
  type ViewportSafeRect,
} from "./studio-bubble-viewport-tail-snap";
import {
  collectSpatialFrames,
  type DialoguePageLike,
  type DialogueReplaceScope,
} from "./studio-dialogue-batch";

export {
  autoSnapMultiSpeakerPageBubbles,
  computeMultiSpeakerBubbleTails,
  inferMultiSpeakerAnchorPoints,
  parseMultiSpeakerNames,
  type MultiSpeakerAnchorTarget,
  type MultiSpeakerBubbleTailPatch,
  type MultiSpeakerPageAutoSnapResult,
} from "./studio-bubble-multitail-snap";

export interface LocalizedBubbleReflowSnapInput {
  readonly cutId?: string;
  readonly bubbleId?: string;
  readonly text: string;
  readonly locale: BubbleReflowLocale;
  readonly jaTategaki?: boolean;
  readonly bubble: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    readonly rotation?: number;
    readonly fontSize?: number;
    readonly lineHeight?: number;
    readonly vertical?: boolean;
    readonly tail?: "left" | "right" | "none";
    readonly tailDirection?: BubbleTailDirection;
    readonly tailXRatio?: number;
    readonly tailHeight?: number;
    readonly tailAnchorId?: string;
    readonly tailAnchorPoint?: { readonly x: number; readonly y: number };
    readonly extraTails?: readonly BubbleTailSpec[];
    readonly extraTailAnchorIds?: readonly string[];
    readonly extraTailAnchorPoints?: readonly { readonly x: number; readonly y: number }[];
  };
  readonly panel?: ViewportSafeRect | null;
  readonly speakerTargets?: readonly MultiSpeakerAnchorTarget[];
  readonly canvasWidth?: number;
  readonly canvasHeight?: number;
}

export interface LocalizedBubbleReflowSnapPatch {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly fontSize: number;
  readonly lineHeight: number;
  readonly vertical: boolean;
  readonly tail: "left" | "right" | "none";
  readonly tailDirection: BubbleTailDirection;
  readonly tailXRatio: number;
  readonly tailHeight: number;
  readonly extraTails: BubbleTailSpec[];
  readonly tailAnchorId?: string;
  readonly tailAnchorPoint?: { readonly x: number; readonly y: number };
  readonly extraTailAnchorIds?: readonly string[];
  readonly extraTailAnchorPoints?: readonly { readonly x: number; readonly y: number }[];
  readonly totalTailCount: number;
  readonly reflow: MultilingualBubbleReflowResult;
  readonly resized: boolean;
  readonly tailResnapped: boolean;
  readonly speakerMouthProtected: boolean;
}

export interface PageLocaleReflowSnapResult {
  readonly pages: readonly DialoguePageLike[];
  readonly updatedBubbleCount: number;
  readonly resizedBubbleCount: number;
  readonly multiTailResnappedCount: number;
  readonly overflowCount: number;
  readonly lockedSkipped: number;
  /** 직접 만든 테두리 안에서 글자가 줄어들어 크기를 그대로 둔 말풍선 수. */
  readonly keptOutlineCount: number;
}

const LOCALE_PREVIEW_EXPANSION_SAMPLE: Readonly<Record<BubbleReflowLocale, (src: string) => string>> = {
  ko: (src) => src,
  en: (src) =>
    /[A-Za-z]{4,}/u.test(src)
      ? src
      : `${src} — We have to move right now before the gate closes completely!`,
  ja: (src) =>
    /[\u3040-\u30ff]/u.test(src) ? src : `「${src}…本当に今すぐ行こう——！」`,
  es: (src) =>
    /[áéíóúñ¿¡]/iu.test(src)
      ? src
      : `¡${src} — Tenemos que cruzar juntos antes de que cierren la puerta principal!`,
};

function clamp(value: number, min: number, max: number): number {
  if (max < min) return (min + max) * 0.5;
  return Math.min(max, Math.max(min, value));
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/**
 * 다국어(`ko | en | ja | es` + 일본어 세로쓰기) 대사 리플로우에 맞춰 말풍선 본체 크기를
 * 컷 안전 영역 및 화자 입 회피선 안에서 자동 조절하고, 주 꼬리 + 보조 `extraTails`를 동시 재스냅한다.
 */
export function reflowAndSnapLocalizedBubble(
  input: LocalizedBubbleReflowSnapInput,
): LocalizedBubbleReflowSnapPatch {
  const canvasWidth = input.canvasWidth ?? DEFAULT_KONVA_CANVAS_WIDTH_PX;
  const { bubble, locale } = input;
  const useVertical = locale === "ja" && (input.jaTategaki ?? true);
  const writingMode = useVertical ? "vertical-rl" : "horizontal-tb";
  const baseFont = Math.max(12, bubble.fontSize ?? 22);
  const mobileReadableFloorPx = Math.min(
    baseFont,
    Math.max(15, Math.ceil((11 * canvasWidth) / 390)),
  );
  const profile = LOCALE_TYPOGRAPHY_PROFILES[locale];
  const margin = KONVA_VIEWPORT_TAIL_SAFE_MARGIN_PX;

  const maxSafeWidth = input.panel
    ? Math.max(110, input.panel.width - margin * 2)
    : canvasWidth - margin * 2;
  const maxSafeHeight = input.panel
    ? Math.max(88, Math.floor(input.panel.height * 0.62))
    : 420;

  let nextWidth = bubble.width;
  let nextHeight = bubble.height;

  // 1) 세로쓰기 <-> 가로쓰기 전환 시 종횡비 자동 스왑
  if (useVertical && !bubble.vertical && bubble.width > bubble.height * 1.15) {
    const area = bubble.width * bubble.height;
    nextHeight = Math.round(clamp(Math.sqrt(area * 1.48), 164, maxSafeHeight));
    nextWidth = Math.round(clamp(area / Math.max(120, nextHeight), 116, Math.min(260, maxSafeWidth)));
  } else if (!useVertical && bubble.vertical && bubble.height > bubble.width * 1.15) {
    const area = bubble.width * bubble.height;
    nextWidth = Math.round(clamp(Math.sqrt(area * 1.85), 180, maxSafeWidth));
    nextHeight = Math.round(clamp(area / Math.max(160, nextWidth), 88, maxSafeHeight));
  }

  // 2) 초기 리플로우 측정 후 넘침 또는 390px 모바일 가독성 하한 미달 시 말풍선 크기 확장
  const initialProbe = solveMultilingualBubbleReflow({
    cutId: input.cutId,
    bubbleId: input.bubbleId,
    text: input.text,
    locale,
    boxWidthPx: nextWidth,
    boxHeightPx: nextHeight,
    baseFontSizePx: baseFont,
    minFontSizePx: mobileReadableFloorPx,
    lineHeight: locale === "ko" ? bubble.lineHeight : profile.defaultLineHeight,
    writingMode,
  });

  const innerFactor = Math.max(0.4, 1 - BUBBLE_SAFE_PADDING_RATIO * 2);
  if (initialProbe.fitStatus === "overflow" || initialProbe.utilizationRatio > 0.92) {
    if (useVertical) {
      const neededOuterW = Math.ceil((initialProbe.requiredExtentPx + 8) / innerFactor);
      nextWidth = Math.round(clamp(Math.max(nextWidth, neededOuterW), 116, maxSafeWidth));
      const recheck = solveMultilingualBubbleReflow({
        cutId: input.cutId,
        bubbleId: input.bubbleId,
        text: input.text,
        locale,
        boxWidthPx: nextWidth,
        boxHeightPx: nextHeight,
        baseFontSizePx: baseFont,
        minFontSizePx: mobileReadableFloorPx,
        writingMode,
      });
      if (recheck.fitStatus === "overflow") {
        nextHeight = Math.round(clamp(nextHeight + recheck.overflowPx + 24, nextHeight, maxSafeHeight));
      }
    } else {
      const widened = Math.round(clamp(nextWidth * 1.22, nextWidth, Math.min(maxSafeWidth, 440)));
      nextWidth = widened;
      const widenedProbe = solveMultilingualBubbleReflow({
        cutId: input.cutId,
        bubbleId: input.bubbleId,
        text: input.text,
        locale,
        boxWidthPx: nextWidth,
        boxHeightPx: nextHeight,
        baseFontSizePx: baseFont,
        minFontSizePx: mobileReadableFloorPx,
        lineHeight: locale === "ko" ? bubble.lineHeight : profile.defaultLineHeight,
        writingMode,
      });
      const neededOuterH = Math.ceil((widenedProbe.requiredExtentPx + 10) / innerFactor);
      nextHeight = Math.round(clamp(Math.max(nextHeight, neededOuterH), 84, maxSafeHeight));
    }
  }

  // 3) 중심축 유지 배치 + 소속 컷 프레임 안전 클램프 + 화자 입(얼굴) 침범 회피
  const origCenterX = bubble.x + bubble.width * 0.5;
  let nextX = Math.round(origCenterX - nextWidth * 0.5);
  let nextY = Math.round(bubble.y);

  const collectedTargets: MultiSpeakerAnchorTarget[] =
    input.speakerTargets && input.speakerTargets.length > 0
      ? [...input.speakerTargets]
      : [
          ...(bubble.tailAnchorPoint ? [{ id: bubble.tailAnchorId, point: bubble.tailAnchorPoint }] : []),
          ...(bubble.extraTailAnchorPoints ?? []).map((pt, idx) => ({
            id: bubble.extraTailAnchorIds?.[idx],
            point: pt,
          })),
        ];

  const minBoundX = input.panel ? input.panel.x + margin : margin;
  const maxBoundX = input.panel
    ? input.panel.x + input.panel.width - margin - nextWidth
    : canvasWidth - margin - nextWidth;
  const minBoundY = input.panel ? input.panel.y + margin : margin;
  const maxBoundY = input.panel
    ? input.panel.y + input.panel.height - margin - nextHeight
    : input.canvasHeight && input.canvasHeight > 0
      ? input.canvasHeight - margin - nextHeight
      : nextY + 400;

  nextX = Math.round(clamp(nextX, minBoundX, Math.max(minBoundX, maxBoundX)));
  nextY = Math.round(clamp(nextY, minBoundY, Math.max(minBoundY, maxBoundY)));

  let speakerMouthProtected = false;
  const lowerSpeakers = collectedTargets.filter(
    (t) => t.point.y >= bubble.y + bubble.height * 0.5,
  );
  if (lowerSpeakers.length > 0) {
    const highestMouthY = Math.min(...lowerSpeakers.map((t) => t.point.y));
    const safeBottomLimit = highestMouthY - 18;
    if (nextY + nextHeight > safeBottomLimit) {
      const shiftedY = Math.max(minBoundY, safeBottomLimit - nextHeight);
      if (shiftedY !== nextY) {
        nextY = Math.round(shiftedY);
        speakerMouthProtected = true;
      }
      if (nextY + nextHeight > safeBottomLimit && safeBottomLimit - nextY >= 76) {
        nextHeight = Math.round(safeBottomLimit - nextY);
        speakerMouthProtected = true;
      }
    }
  }

  // 4) 최종 확정된 말풍선 크기에서 정밀 리플로우 재계산
  const finalReflow = solveMultilingualBubbleReflow({
    cutId: input.cutId,
    bubbleId: input.bubbleId,
    text: input.text,
    locale,
    boxWidthPx: nextWidth,
    boxHeightPx: nextHeight,
    baseFontSizePx: baseFont,
    minFontSizePx: 11,
    lineHeight: locale === "ko" ? bubble.lineHeight : profile.defaultLineHeight,
    writingMode,
  });

  // 5) 변경된 말풍선 본체(x, y, width, height) 기준으로 주 꼬리 + 보조 extraTails 동시 재스냅
  const tailSnap =
    bubble.tail === "none" || collectedTargets.length === 0
      ? null
      : computeMultiSpeakerBubbleTails({
          bubble: {
            x: nextX,
            y: nextY,
            width: nextWidth,
            height: nextHeight,
            rotation: bubble.rotation ?? 0,
            tail: bubble.tail,
          },
          speakerTargets: collectedTargets,
          panel: input.panel,
          canvasWidth,
          canvasHeight: input.canvasHeight,
        });

  const nextExtraTails = tailSnap ? tailSnap.extraTails : normalizeExtraTails(bubble.extraTails);
  const resized =
    nextX !== Math.round(bubble.x) ||
    nextY !== Math.round(bubble.y) ||
    nextWidth !== Math.round(bubble.width) ||
    nextHeight !== Math.round(bubble.height) ||
    useVertical !== Boolean(bubble.vertical);
  const tailResnapped = Boolean(
    tailSnap &&
      (tailSnap.tailDirection !== (bubble.tailDirection ?? "bottom") ||
        tailSnap.tailXRatio !== (bubble.tailXRatio ?? 0.35) ||
        tailSnap.tailHeight !== (bubble.tailHeight ?? 30) ||
        !sameBubbleTailSpecs(bubble.extraTails, tailSnap.extraTails)),
  );

  return {
    x: nextX,
    y: nextY,
    width: nextWidth,
    height: nextHeight,
    fontSize: finalReflow.fittedFontSizePx,
    lineHeight: finalReflow.fittedLineHeight,
    vertical: useVertical,
    tail: tailSnap ? tailSnap.tail : (bubble.tail ?? "left"),
    tailDirection: tailSnap ? tailSnap.tailDirection : (bubble.tailDirection ?? "bottom"),
    tailXRatio: tailSnap ? tailSnap.tailXRatio : (bubble.tailXRatio ?? 0.35),
    tailHeight: tailSnap ? tailSnap.tailHeight : (bubble.tailHeight ?? 30),
    extraTails: nextExtraTails,
    tailAnchorId: tailSnap ? tailSnap.tailAnchorId : bubble.tailAnchorId,
    tailAnchorPoint: tailSnap ? tailSnap.tailAnchorPoint : bubble.tailAnchorPoint,
    extraTailAnchorIds: tailSnap ? tailSnap.extraTailAnchorIds : bubble.extraTailAnchorIds,
    extraTailAnchorPoints: tailSnap ? tailSnap.extraTailAnchorPoints : bubble.extraTailAnchorPoints,
    totalTailCount: bubble.tail === "none" ? 0 : 1 + nextExtraTails.length,
    reflow: finalReflow,
    resized,
    tailResnapped,
    speakerMouthProtected,
  };
}

/**
 * 페이지 내 말풍선들을 지정 로케일(`ko | en | ja | es`)로 일괄 리플로우·크기 조절·다중 꼬리 재스냅한다.
 */
export function reflowAndSnapPagesForLocale(
  pages: readonly DialoguePageLike[],
  options: {
    readonly locale: BubbleReflowLocale;
    readonly jaTategaki?: boolean;
    readonly scope?: DialogueReplaceScope;
    readonly currentPageId?: string;
    readonly canvasWidth?: number;
    readonly simulateExpansionWhenUntranslated?: boolean;
    readonly localizedTextByElementId?: Readonly<Record<string, string>>;
  },
): PageLocaleReflowSnapResult {
  const scope = options.scope ?? "all";
  const canvasWidth = options.canvasWidth ?? DEFAULT_KONVA_CANVAS_WIDTH_PX;
  let updatedBubbleCount = 0;
  let resizedBubbleCount = 0;
  let multiTailResnappedCount = 0;
  let overflowCount = 0;
  let lockedSkipped = 0;
  let keptOutlineCount = 0;
  let anyPageChanged = false;

  const snappedFirst = autoSnapMultiSpeakerPageBubbles(pages, {
    scope,
    currentPageId: options.currentPageId,
    canvasWidth,
  });

  const nextPages = snappedFirst.pages.map((page) => {
    if (scope === "current" && page.id !== options.currentPageId) return page;
    const groups = page.groups ?? [];
    const frames = collectSpatialFrames(page.elements);
    let pageChanged = page !== pages.find((orig) => orig.id === page.id);

    const nextElements = page.elements.map((el) => {
      if (el.type !== "bubble" || typeof el.text !== "string") return el;
      if (isEffectivelyLocked(el, groups)) {
        lockedSkipped += 1;
        return el;
      }
      if (
        !isFiniteNumber(el.x) ||
        !isFiniteNumber(el.y) ||
        !isFiniteNumber(el.width) ||
        !isFiniteNumber(el.height)
      ) {
        return el;
      }

      const panel = findContainingBubbleFrame(el, frames);
      const explicitLocalized = options.localizedTextByElementId?.[el.id];
      const effectiveText =
        explicitLocalized ??
        (options.simulateExpansionWhenUntranslated
          ? LOCALE_PREVIEW_EXPANSION_SAMPLE[options.locale](el.text)
          : el.text);
      if (shrinksTextInOwnOutline(el)) {
        keptOutlineCount += 1;
        if (effectiveText === el.text) return el;
        updatedBubbleCount += 1;
        pageChanged = true;
        return { ...el, text: effectiveText };
      }

      const patch = reflowAndSnapLocalizedBubble({
        cutId: el.frameId ?? page.id,
        bubbleId: el.id,
        text: effectiveText,
        locale: options.locale,
        jaTategaki: options.jaTategaki,
        bubble: {
          x: el.x,
          y: el.y,
          width: el.width,
          height: el.height,
          rotation: el.rotation ?? 0,
          fontSize: el.fontSize ?? 22,
          lineHeight: el.lineHeight,
          vertical: el.vertical,
          tail: el.variant && NON_TAILED_BUBBLE_VARIANTS.has(el.variant) ? "none" : el.tail,
          tailDirection: el.tailDirection,
          tailXRatio: el.tailXRatio,
          tailHeight: el.tailHeight,
          tailAnchorId: el.tailAnchorId,
          tailAnchorPoint: el.tailAnchorPoint,
          extraTails: el.extraTails,
          extraTailAnchorIds: el.extraTailAnchorIds,
          extraTailAnchorPoints: el.extraTailAnchorPoints,
        },
        panel,
        canvasWidth,
      });

      if (patch.reflow.fitStatus === "overflow") overflowCount += 1;
      if (patch.resized) resizedBubbleCount += 1;
      if (patch.extraTails.length > 0) multiTailResnappedCount += 1;
      updatedBubbleCount += 1;
      pageChanged = true;

      return {
        ...el,
        text: effectiveText,
        x: patch.x,
        y: patch.y,
        width: patch.width,
        height: patch.height,
        fontSize: patch.fontSize,
        lineHeight: patch.lineHeight,
        vertical: patch.vertical,
        ...(el.variant && NON_TAILED_BUBBLE_VARIANTS.has(el.variant)
          ? {}
          : {
              tail: patch.tail,
              tailDirection: patch.tailDirection,
              tailXRatio: patch.tailXRatio,
              tailHeight: patch.tailHeight,
              extraTails: patch.extraTails.length > 0 ? patch.extraTails : undefined,
              tailAnchorId: patch.tailAnchorId,
              tailAnchorPoint: patch.tailAnchorPoint,
              extraTailAnchorIds: patch.extraTailAnchorIds,
              extraTailAnchorPoints: patch.extraTailAnchorPoints,
            }),
      };
    });

    if (!pageChanged) return page;
    anyPageChanged = true;
    return { ...page, elements: nextElements };
  });

  return {
    pages: anyPageChanged ? nextPages : pages,
    updatedBubbleCount,
    resizedBubbleCount,
    multiTailResnappedCount,
    overflowCount,
    lockedSkipped,
    keptOutlineCount,
  };
}
