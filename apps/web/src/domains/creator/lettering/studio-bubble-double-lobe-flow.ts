/**
 * Studio Bubble Double-Lobe Connected Dialogue & S-Curve Eye-Flow Engine.
 *
 * 역할:
 * 1) 한 화자의 시간차·호흡 분절 대사(`잠깐만… // 방금 저 불빛 봤어?`) 및 같은 컷 내 연속 동일 화자 말풍선 2개를
 *    감지해 Konva 2D `variant: "double"`(위·아래 로브 + 중앙 잘록 허리 연속 벡터 `doubleBubblePathData`)로
 *    자동 병합(`mergeConsecutiveSpeakerBubblesInPages`)하거나 개별 말풍선으로 무손실 재분할(`splitDoubleLobeBubblesInPages`)한다.
 * 2) 모바일 `375px` 세로 스크롤 및 `720px` Konva 원고 폭에서 말풍선 중심점들을 잇는 3차 베지어 S-커브
 *    시선 유도선(`evaluatePageEyeFlow`)을 계산하고, 역방향 시선 점프(Reverse Z-Jump)·수직 일자 정체(Monotone Column)를
 *    진단·자동 스태거 배치(`optimizePageEyeFlowStagger`)한다.
 *
 * DOM/Konva 런타임 무의존 순수 코어.
 */
import { isEffectivelyLocked } from "../studio-layers";
import { findContainingBubbleFrame, parseMultiSpeakerNames } from "./studio-bubble-multitail-snap";
import {
  computeKonvaViewportBubbleTailSnap,
  DEFAULT_KONVA_CANVAS_WIDTH_PX,
  inferPanelSpeakerAnchorPoint,
  KONVA_VIEWPORT_TAIL_SAFE_MARGIN_PX,
  type ViewportSafeRect,
} from "./studio-bubble-viewport-tail-snap";
import {
  collectSpatialFrames,
  inferredFrameRank,
  isDialogueElement,
  type DialogueElementLike,
  type DialoguePageLike,
  type DialogueReplaceScope,
} from "./studio-dialogue-batch";

export interface PacedDialogueBeats {
  readonly isTwoBeat: boolean;
  readonly upperBeat: string;
  readonly lowerBeat: string;
  readonly combinedDoubleText: string;
}

export interface DoubleLobeMergePagesResult {
  readonly pages: readonly DialoguePageLike[];
  readonly mergedPairCount: number;
  readonly beatUpgradedCount: number;
  readonly removedElementIds: readonly string[];
  readonly lockedSkipped: number;
}

export interface DoubleLobeSplitPagesResult {
  readonly pages: readonly DialoguePageLike[];
  readonly splitCount: number;
  readonly createdElementIds: readonly string[];
  readonly lockedSkipped: number;
}

export interface EyeFlowWaypoint {
  readonly stepNumber: number;
  readonly elementId: string;
  readonly cutRank: number;
  readonly x: number;
  readonly y: number;
  readonly isDoubleLobeLower?: boolean;
  readonly saccadeAngleDeg: number | null;
  readonly jumpDistancePx: number | null;
  readonly reverseYViolation: boolean;
  readonly excessiveWhipViolation: boolean;
}

export interface EyeFlowEvaluationReport {
  readonly viewportWidthPx: number;
  readonly waypoints: readonly EyeFlowWaypoint[];
  readonly svgCurvePathD: string;
  readonly reverseJumpCount: number;
  readonly excessiveWhipCount: number;
  readonly monotoneColumnWarning: boolean;
  readonly horizontalSpreadPx: number;
  readonly score: number;
  readonly passed: boolean;
  readonly summaryKo: string;
}

export interface EyeFlowStaggerResult {
  readonly pages: readonly DialoguePageLike[];
  readonly adjustedBubbleCount: number;
  readonly beforeReport: EyeFlowEvaluationReport;
  readonly afterReport: EyeFlowEvaluationReport;
}

const EXPLICIT_BEAT_SPLIT_REGEX = /\s*(?:\/\/|／{2}|\n{2,})\s*/u;
const MERGEABLE_SPEECH_VARIANTS = new Set<string | undefined>([undefined, "round", "speech"]);

function clamp(value: number, min: number, max: number): number {
  if (max < min) return (min + max) * 0.5;
  return Math.min(max, Math.max(min, value));
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/**
 * 단일 대사 문자열 안의 시간차 호흡 구분자(`//` 또는 빈 줄 2줄)를 파싱해
 * `double` 말풍선의 상단 로브·하단 로브 텍스트로 분리한다.
 */
export function splitPacedDialogueBeats(rawText: string): PacedDialogueBeats {
  const normalized = rawText.trim();
  if (!EXPLICIT_BEAT_SPLIT_REGEX.test(normalized)) {
    return {
      isTwoBeat: false,
      upperBeat: normalized,
      lowerBeat: "",
      combinedDoubleText: normalized,
    };
  }
  const parts = normalized
    .split(EXPLICIT_BEAT_SPLIT_REGEX)
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length < 2) {
    return {
      isTwoBeat: false,
      upperBeat: normalized,
      lowerBeat: "",
      combinedDoubleText: normalized,
    };
  }
  const upperBeat = parts[0]!;
  const lowerBeat = parts.slice(1).join(" ");
  return {
    isTwoBeat: true,
    upperBeat,
    lowerBeat,
    combinedDoubleText: `${upperBeat}\n\n${lowerBeat}`,
  };
}

function normalizeSingleSpeakerKey(name: string | undefined): string | null {
  if (!name) return null;
  const speakers = parseMultiSpeakerNames(name);
  if (speakers.length !== 1) return null;
  const key = speakers[0]!.trim();
  if (!key || key === "화자") return null;
  return key;
}

function computeDoubleLobeDimensions(
  upperText: string,
  lowerText: string,
  baseWidth: number,
  panel: ViewportSafeRect | null,
): { readonly width: number; readonly height: number } {
  const margin = KONVA_VIEWPORT_TAIL_SAFE_MARGIN_PX;
  const maxW = panel ? Math.max(160, panel.width - margin * 2) : DEFAULT_KONVA_CANVAS_WIDTH_PX - margin * 2;
  const maxH = panel ? Math.max(156, Math.floor(panel.height * 0.62)) : 360;
  const maxBeatChars = Math.max(
    upperText.replace(/\s+/gu, "").length,
    lowerText.replace(/\s+/gu, "").length,
  );
  const width = Math.round(clamp(Math.max(baseWidth, maxBeatChars > 18 ? 336 : 300), 220, Math.min(400, maxW)));
  const estLinesUpper = Math.max(1, Math.ceil(upperText.replace(/\s+/gu, "").length / 13));
  const estLinesLower = Math.max(1, Math.ceil(lowerText.replace(/\s+/gu, "").length / 13));
  const rawHeight = 96 + (estLinesUpper + estLinesLower) * 28;
  const height = Math.round(clamp(rawHeight, 168, maxH));
  return { width, height };
}

/**
 * 같은 컷 프레임 안에서 같은 단일 화자가 연속 발화한 일반 대사 말풍선 쌍(또는 `//` 시간차 호흡 대사)을
 * Konva `variant: "double"` 이중 로브 연결 말풍선으로 자동 병합하고 하단 로브 꼬리를 화자 입에 재스냅한다.
 */
export function mergeConsecutiveSpeakerBubblesInPages(
  pages: readonly DialoguePageLike[],
  options: {
    readonly scope?: DialogueReplaceScope;
    readonly currentPageId?: string;
    readonly canvasWidth?: number;
  } = {},
): DoubleLobeMergePagesResult {
  const scope = options.scope ?? "all";
  const canvasWidth = options.canvasWidth ?? DEFAULT_KONVA_CANVAS_WIDTH_PX;
  let mergedPairCount = 0;
  let beatUpgradedCount = 0;
  let lockedSkipped = 0;
  const removedElementIds: string[] = [];
  let anyPageChanged = false;

  const nextPages = pages.map((page) => {
    if (scope === "current" && page.id !== options.currentPageId) return page;
    const groups = page.groups ?? [];
    const frames = collectSpatialFrames(page.elements);
    const consumedIds = new Set<string>();
    const replacements = new Map<string, DialogueElementLike>();

    // 프레임별로 말풍선 순서(위->아래, 왼->오른)를 묶어 연속 동일 화자 쌍을 탐지한다.
    const bubblesByFrame = new Map<number, DialogueElementLike[]>();
    for (const el of page.elements) {
      if (el.type !== "bubble" || typeof el.text !== "string") continue;
      const rank = inferredFrameRank(el, frames);
      const bucket = bubblesByFrame.get(rank) ?? [];
      bucket.push(el);
      bubblesByFrame.set(rank, bucket);
    }

    for (const [, bucket] of bubblesByFrame) {
      const sorted = [...bucket].sort(
        (a, b) => (a.order ?? 999) - (b.order ?? 999) || (a.y ?? 0) - (b.y ?? 0) || (a.x ?? 0) - (b.x ?? 0),
      );

      for (let i = 0; i < sorted.length; i += 1) {
        const current = sorted[i]!;
        if (consumedIds.has(current.id)) continue;
        if (isEffectivelyLocked(current, groups)) {
          lockedSkipped += 1;
          continue;
        }
        if (!MERGEABLE_SPEECH_VARIANTS.has(current.variant) || (current.extraTails?.length ?? 0) > 0) {
          continue;
        }

        const panel = findContainingBubbleFrame(current, frames);
        const paced = splitPacedDialogueBeats(current.text ?? "");

        // 1) 단일 말풍선 내 `//` 호흡 분절이 있으면 즉시 double 로브로 승격
        if (paced.isTwoBeat) {
          const dims = computeDoubleLobeDimensions(
            paced.upperBeat,
            paced.lowerBeat,
            current.width ?? 300,
            panel,
          );
          const bx = current.x ?? 76;
          const by = current.y ?? 140;
          const targetPt =
            current.tailAnchorPoint ??
            inferPanelSpeakerAnchorPoint({
              frame: panel ?? { x: 48, y: Math.max(0, by - 32), width: canvasWidth - 96, height: 520 },
              dialogueIndex: i,
            });
          const snap = computeKonvaViewportBubbleTailSnap({
            bubble: {
              x: bx,
              y: by,
              width: dims.width,
              height: dims.height,
              rotation: current.rotation ?? 0,
              tail: current.tail === "right" ? "right" : "left",
            },
            targetPoint: targetPt,
            panel,
            canvasWidth,
          });

          replacements.set(current.id, {
            ...current,
            variant: "double",
            width: dims.width,
            height: dims.height,
            text: paced.combinedDoubleText,
            ...(snap
              ? {
                  tail: snap.tail,
                  tailDirection: snap.tailDirection,
                  tailXRatio: snap.tailXRatio,
                  tailHeight: snap.tailHeight,
                  tailAnchorPoint: snap.tailAnchorPoint,
                }
              : {}),
          });
          beatUpgradedCount += 1;
          continue;
        }

        // 2) 다음 인접 말풍선이 같은 단일 화자의 일반 대사면 하나의 double 로브로 병합
        const next = sorted[i + 1];
        if (!next || consumedIds.has(next.id)) continue;
        if (isEffectivelyLocked(next, groups)) {
          lockedSkipped += 1;
          continue;
        }
        if (!MERGEABLE_SPEECH_VARIANTS.has(next.variant) || (next.extraTails?.length ?? 0) > 0) {
          continue;
        }

        const speakerA = normalizeSingleSpeakerKey(current.name);
        const speakerB = normalizeSingleSpeakerKey(next.name);
        if (!speakerA || speakerA !== speakerB) continue;

        const upperText = (current.text ?? "").trim();
        const lowerText = (next.text ?? "").trim();
        if (!upperText || !lowerText) continue;

        const dims = computeDoubleLobeDimensions(
          upperText,
          lowerText,
          Math.max(current.width ?? 300, next.width ?? 300),
          panel,
        );
        const margin = KONVA_VIEWPORT_TAIL_SAFE_MARGIN_PX;
        const minX = panel ? panel.x + margin : margin;
        const maxX = panel ? panel.x + panel.width - margin - dims.width : canvasWidth - margin - dims.width;
        const mergedX = Math.round(
          clamp(((current.x ?? 80) + (next.x ?? current.x ?? 80)) * 0.5, minX, Math.max(minX, maxX)),
        );
        const mergedY = Math.round(Math.min(current.y ?? 140, next.y ?? 240));
        const anchorPt =
          next.tailAnchorPoint ??
          current.tailAnchorPoint ??
          inferPanelSpeakerAnchorPoint({
            frame: panel ?? { x: 48, y: Math.max(0, mergedY - 32), width: canvasWidth - 96, height: 520 },
            dialogueIndex: i,
          });

        const snap = computeKonvaViewportBubbleTailSnap({
          bubble: {
            x: mergedX,
            y: mergedY,
            width: dims.width,
            height: dims.height,
            rotation: current.rotation ?? 0,
            tail: next.tail === "right" || current.tail === "right" ? "right" : "left",
          },
          targetPoint: anchorPt,
          panel,
          canvasWidth,
        });

        replacements.set(current.id, {
          ...current,
          variant: "double",
          x: mergedX,
          y: mergedY,
          width: dims.width,
          height: dims.height,
          text: `${upperText}\n\n${lowerText}`,
          ...(snap
            ? {
                tail: snap.tail,
                tailDirection: snap.tailDirection,
                tailXRatio: snap.tailXRatio,
                tailHeight: snap.tailHeight,
                tailAnchorPoint: snap.tailAnchorPoint,
              }
            : {}),
        });
        consumedIds.add(next.id);
        removedElementIds.push(next.id);
        mergedPairCount += 1;
        i += 1;
      }
    }

    if (replacements.size === 0 && consumedIds.size === 0) return page;
    anyPageChanged = true;
    const nextElements = page.elements
      .filter((el) => !consumedIds.has(el.id))
      .map((el) => replacements.get(el.id) ?? el);
    return { ...page, elements: nextElements };
  });

  return {
    pages: anyPageChanged ? nextPages : pages,
    mergedPairCount,
    beatUpgradedCount,
    removedElementIds,
    lockedSkipped,
  };
}

/**
 * `variant: "double"` 이중 로브 말풍선을 상단·하단 두 개의 개별 일반 말풍선으로 무손실 재분할한다.
 */
export function splitDoubleLobeBubblesInPages(
  pages: readonly DialoguePageLike[],
  options: {
    readonly scope?: DialogueReplaceScope;
    readonly currentPageId?: string;
    readonly canvasWidth?: number;
  } = {},
): DoubleLobeSplitPagesResult {
  const scope = options.scope ?? "all";
  const canvasWidth = options.canvasWidth ?? DEFAULT_KONVA_CANVAS_WIDTH_PX;
  let splitCount = 0;
  let lockedSkipped = 0;
  const createdElementIds: string[] = [];
  let anyPageChanged = false;

  const nextPages = pages.map((page) => {
    if (scope === "current" && page.id !== options.currentPageId) return page;
    const groups = page.groups ?? [];
    const frames = collectSpatialFrames(page.elements);
    let pageChanged = false;
    const nextElements: DialogueElementLike[] = [];

    for (const el of page.elements) {
      if (el.type !== "bubble" || el.variant !== "double" || typeof el.text !== "string") {
        nextElements.push(el);
        continue;
      }
      if (isEffectivelyLocked(el, groups)) {
        lockedSkipped += 1;
        nextElements.push(el);
        continue;
      }

      const rawParagraphs = el.text
        .split(/\n{2,}|\/\/|\r?\n/u)
        .map((p) => p.trim())
        .filter(Boolean);
      if (rawParagraphs.length < 2) {
        nextElements.push({ ...el, variant: "round" });
        pageChanged = true;
        splitCount += 1;
        continue;
      }

      const upperText = rawParagraphs[0]!;
      const lowerText = rawParagraphs.slice(1).join(" ");
      const panel = findContainingBubbleFrame(el, frames);
      const singleH = Math.max(88, Math.round(((el.height ?? 176) - 16) * 0.52));
      const baseX = el.x ?? 80;
      const baseY = el.y ?? 140;
      const baseW = el.width ?? 300;
      const margin = KONVA_VIEWPORT_TAIL_SAFE_MARGIN_PX;
      const maxX = panel ? panel.x + panel.width - margin - baseW : canvasWidth - margin - baseW;
      const lowerX = Math.round(clamp(baseX + 24, margin, Math.max(margin, maxX)));
      const lowerY = Math.round(baseY + singleH + 14);
      const secondId = `${el.id}-beat-2`;

      const anchorPt =
        el.tailAnchorPoint ??
        inferPanelSpeakerAnchorPoint({
          frame: panel ?? { x: 48, y: Math.max(0, baseY - 32), width: canvasWidth - 96, height: 520 },
          dialogueIndex: 1,
        });
      const lowerSnap = computeKonvaViewportBubbleTailSnap({
        bubble: { x: lowerX, y: lowerY, width: baseW, height: singleH, rotation: 0, tail: el.tail ?? "left" },
        targetPoint: anchorPt,
        panel,
        canvasWidth,
      });

      nextElements.push(
        {
          ...el,
          variant: "round",
          height: singleH,
          text: upperText,
          tail: "none",
          tailAnchorPoint: undefined,
        },
        {
          ...el,
          id: secondId,
          variant: "round",
          x: lowerX,
          y: lowerY,
          height: singleH,
          text: lowerText,
          ...(lowerSnap
            ? {
                tail: lowerSnap.tail,
                tailDirection: lowerSnap.tailDirection,
                tailXRatio: lowerSnap.tailXRatio,
                tailHeight: lowerSnap.tailHeight,
                tailAnchorPoint: lowerSnap.tailAnchorPoint,
              }
            : {}),
        },
      );
      createdElementIds.push(secondId);
      splitCount += 1;
      pageChanged = true;
    }

    if (!pageChanged) return page;
    anyPageChanged = true;
    return { ...page, elements: nextElements };
  });

  return {
    pages: anyPageChanged ? nextPages : pages,
    splitCount,
    createdElementIds,
    lockedSkipped,
  };
}

/** 웨이포인트 배열을 연결하는 부드러운 세로 S-커브 3차 베지어 SVG path `d`를 생성한다. */
export function buildEyeFlowSmoothSvgPath(
  points: readonly { readonly x: number; readonly y: number }[],
): string {
  if (points.length === 0) return "";
  const first = points[0]!;
  if (points.length === 1) return `M ${round1(first.x)} ${round1(first.y)}`;

  const parts: string[] = [`M ${round1(first.x)} ${round1(first.y)}`];
  for (let i = 1; i < points.length; i += 1) {
    const prev = points[i - 1]!;
    const curr = points[i]!;
    const midY = (prev.y + curr.y) * 0.5;
    parts.push(
      `C ${round1(prev.x)} ${round1(midY)}, ${round1(curr.x)} ${round1(midY)}, ${round1(curr.x)} ${round1(curr.y)}`,
    );
  }
  return parts.join(" ");
}

/**
 * 페이지 대사 요소들의 읽기 순서 중심점을 추적해 S-커브 시선 유도선(`svgCurvePathD`),
 * 역방향 Y 역류(`reverseJumpCount`), 급격한 좌우 휙 점프(`excessiveWhipCount`),
 * 수직 일자 정체(`monotoneColumnWarning`), 시선 유도 점수(`0..100`)를 계산한다.
 */
export function evaluatePageEyeFlow(
  page: DialoguePageLike,
  options: { readonly viewportWidthPx?: number; readonly scaleFromCanvasWidthPx?: number } = {},
): EyeFlowEvaluationReport {
  const viewportWidthPx = options.viewportWidthPx ?? 375;
  const sourceWidth = options.scaleFromCanvasWidthPx ?? DEFAULT_KONVA_CANVAS_WIDTH_PX;
  const scale = viewportWidthPx / Math.max(1, sourceWidth);
  const frames = collectSpatialFrames(page.elements);

  const orderedDialogues = page.elements
    .map((el, idx) => ({ el, idx, frameRank: inferredFrameRank(el, frames) }))
    .filter((entry) => isDialogueElement(entry.el))
    .sort(
      (a, b) =>
        a.frameRank - b.frameRank ||
        (a.el.order ?? 999) - (b.el.order ?? 999) ||
        (a.el.y ?? 0) - (b.el.y ?? 0) ||
        (a.el.x ?? 0) - (b.el.x ?? 0) ||
        a.idx - b.idx,
    );

  const rawPoints: {
    elementId: string;
    cutRank: number;
    x: number;
    y: number;
    isDoubleLobeLower?: boolean;
  }[] = [];

  for (const { el, frameRank } of orderedDialogues) {
    const bx = (el.x ?? 80) * scale;
    const by = (el.y ?? 120) * scale;
    const bw = (el.width ?? 300) * scale;
    const bh = (el.height ?? 96) * scale;

    if (el.type === "bubble" && el.variant === "double") {
      rawPoints.push({
        elementId: el.id,
        cutRank: frameRank,
        x: round1(bx + bw * 0.46),
        y: round1(by + bh * 0.24),
      });
      rawPoints.push({
        elementId: el.id,
        cutRank: frameRank,
        x: round1(bx + bw * 0.54),
        y: round1(by + bh * 0.76),
        isDoubleLobeLower: true,
      });
    } else {
      rawPoints.push({
        elementId: el.id,
        cutRank: frameRank,
        x: round1(bx + bw * 0.5),
        y: round1(by + bh * 0.5),
      });
    }
  }

  let reverseJumpCount = 0;
  let excessiveWhipCount = 0;
  const whipThresholdX = viewportWidthPx * 0.64;

  const waypoints: EyeFlowWaypoint[] = rawPoints.map((pt, index) => {
    if (index === 0) {
      return {
        stepNumber: 1,
        elementId: pt.elementId,
        cutRank: pt.cutRank,
        x: pt.x,
        y: pt.y,
        isDoubleLobeLower: pt.isDoubleLobeLower,
        saccadeAngleDeg: null,
        jumpDistancePx: null,
        reverseYViolation: false,
        excessiveWhipViolation: false,
      };
    }
    const prev = rawPoints[index - 1]!;
    const dx = pt.x - prev.x;
    const dy = pt.y - prev.y;
    const dist = round1(Math.hypot(dx, dy));
    const angleDeg = round1((Math.atan2(Math.abs(dx), Math.max(1, dy)) * 180) / Math.PI);
    const reverseY = dy < -6;
    const excessiveWhip = Math.abs(dx) > whipThresholdX && dy < viewportWidthPx * 0.22;
    if (reverseY) reverseJumpCount += 1;
    if (excessiveWhip) excessiveWhipCount += 1;

    return {
      stepNumber: index + 1,
      elementId: pt.elementId,
      cutRank: pt.cutRank,
      x: pt.x,
      y: pt.y,
      isDoubleLobeLower: pt.isDoubleLobeLower,
      saccadeAngleDeg: angleDeg,
      jumpDistancePx: dist,
      reverseYViolation: reverseY,
      excessiveWhipViolation: excessiveWhip,
    };
  });

  const xs = waypoints.map((w) => w.x);
  const horizontalSpreadPx =
    xs.length >= 2 ? round1(Math.max(...xs) - Math.min(...xs)) : 0;
  const monotoneColumnWarning =
    waypoints.length >= 3 && horizontalSpreadPx < viewportWidthPx * 0.1;

  const penalty =
    reverseJumpCount * 22 +
    excessiveWhipCount * 14 +
    (monotoneColumnWarning ? 12 : 0);
  const score = Math.max(0, Math.min(100, 100 - penalty));
  const passed = reverseJumpCount === 0 && excessiveWhipCount === 0 && !monotoneColumnWarning;

  const summaryKo = passed
    ? `시선 유도 S-커브 ${score}점 · 역류 0건 · 좌우 진폭 ${horizontalSpreadPx}px 적정`
    : `시선 유도 ${score}점 · ${
        reverseJumpCount > 0
          ? `상하 역류 ${reverseJumpCount}건`
          : excessiveWhipCount > 0
            ? `과도한 횡점프 ${excessiveWhipCount}건`
            : "수직 일자 정체(S-커브 스태거 권장)"
      }`;

  return {
    viewportWidthPx,
    waypoints,
    svgCurvePathD: buildEyeFlowSmoothSvgPath(waypoints),
    reverseJumpCount,
    excessiveWhipCount,
    monotoneColumnWarning,
    horizontalSpreadPx,
    score,
    passed,
    summaryKo,
  };
}

/**
 * 수직 일자 정체 또는 과도한 좌우 점프가 있는 말풍선들을 컷 안전 영역 안에서
 * 좌(24%) -> 우(72%) -> 좌중(32%) -> 우중(66%) S-커브 리듬으로 자동 스태거 배치하고 꼬리를 재스냅한다.
 */
export function optimizePageEyeFlowStagger(
  pages: readonly DialoguePageLike[],
  options: {
    readonly scope?: DialogueReplaceScope;
    readonly currentPageId?: string;
    readonly canvasWidth?: number;
  } = {},
): EyeFlowStaggerResult {
  const scope = options.scope ?? "all";
  const canvasWidth = options.canvasWidth ?? DEFAULT_KONVA_CANVAS_WIDTH_PX;
  const targetPage =
    (scope === "current"
      ? pages.find((p) => p.id === options.currentPageId)
      : pages[0]) ?? { id: "empty", elements: [] };
  const beforeReport = evaluatePageEyeFlow(targetPage, {
    viewportWidthPx: 375,
    scaleFromCanvasWidthPx: canvasWidth,
  });

  const S_CURVE_CENTER_RATIOS = [0.32, 0.68, 0.36, 0.64] as const;
  let adjustedBubbleCount = 0;
  let anyPageChanged = false;

  const nextPages = pages.map((page) => {
    if (scope === "current" && page.id !== options.currentPageId) return page;
    const groups = page.groups ?? [];
    const frames = collectSpatialFrames(page.elements);
    let stepIdx = 0;
    let pageChanged = false;

    const nextElements = page.elements.map((el) => {
      if (!isDialogueElement(el) || isEffectivelyLocked(el, groups)) return el;
      if (!isFiniteNumber(el.x) || !isFiniteNumber(el.y) || !isFiniteNumber(el.width) || !isFiniteNumber(el.height)) {
        return el;
      }

      const panel = findContainingBubbleFrame(el, frames);
      const frameBox: ViewportSafeRect = panel ?? {
        x: 48,
        y: Math.max(0, el.y - 32),
        width: canvasWidth - 96,
        height: 520,
      };
      const margin = KONVA_VIEWPORT_TAIL_SAFE_MARGIN_PX + 12;
      const targetRatio = S_CURVE_CENTER_RATIOS[stepIdx % S_CURVE_CENTER_RATIOS.length]!;
      stepIdx += 1;

      const desiredX = Math.round(
        clamp(
          frameBox.x + frameBox.width * targetRatio - el.width * 0.5,
          frameBox.x + margin,
          Math.max(frameBox.x + margin, frameBox.x + frameBox.width - margin - el.width),
        ),
      );
      if (Math.abs(desiredX - el.x) < 4) return el;

      pageChanged = true;
      adjustedBubbleCount += 1;

      if (el.type !== "bubble" || el.tail === "none" || (el.extraTails?.length ?? 0) > 0) {
        return { ...el, x: desiredX };
      }

      const targetPt =
        el.tailAnchorPoint ??
        inferPanelSpeakerAnchorPoint({
          frame: frameBox,
          dialogueIndex: stepIdx - 1,
          preset: targetRatio > 0.5 ? "right" : "left",
        });
      const snap = computeKonvaViewportBubbleTailSnap({
        bubble: {
          x: desiredX,
          y: el.y,
          width: el.width,
          height: el.height,
          rotation: el.rotation ?? 0,
          tail: targetRatio > 0.5 ? "right" : "left",
        },
        targetPoint: targetPt,
        panel,
        canvasWidth,
      });

      return {
        ...el,
        x: desiredX,
        ...(snap
          ? {
              tail: snap.tail,
              tailDirection: snap.tailDirection,
              tailXRatio: snap.tailXRatio,
              tailHeight: snap.tailHeight,
              tailAnchorPoint: snap.tailAnchorPoint,
            }
          : {}),
      };
    });

    if (!pageChanged) return page;
    anyPageChanged = true;
    return { ...page, elements: nextElements };
  });

  const updatedTargetPage =
    (scope === "current"
      ? nextPages.find((p) => p.id === options.currentPageId)
      : nextPages[0]) ?? targetPage;
  const afterReport = evaluatePageEyeFlow(updatedTargetPage, {
    viewportWidthPx: 375,
    scaleFromCanvasWidthPx: canvasWidth,
  });

  return {
    pages: anyPageChanged ? nextPages : pages,
    adjustedBubbleCount,
    beforeReport,
    afterReport,
  };
}
