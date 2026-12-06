/**
 * Studio Kinetic Lines (`focusLines` · `speedLines`) Shot-Emotion Recommender &
 * Balloon-Safe Konva Geometry Seed Engine.
 *
 * 역할:
 * 1) 콘티 컷별 카메라 샷(`ECU`/`CU`/`MCU`/`MS`/`WS`/`EWS`/`OTS`/`LOW`/`HIGH`)과 대사 감정·행동 지문을 분석해
 *    Konva 네이티브 `focusLines`(방사형 집중선), `speedLines`(가로/세로 속도선), 또는 `"none"`(여백 유지)을 추천한다.
 * 2) 말풍선 박스들과 겹치지 않도록 집중선의 수렴 중심(`centerXRatio`, `centerYRatio`)과 내경(`innerRadius`) 안전 공백을
 *    자동 확장해 대사 가독성을 100% 보호한다.
 * 3) `render/studio-radial-line-geometry`의 `planStudioFocusLineSegments` / `planStudioSpeedLineSegments`와
 *    동일한 선분 계획을 반환해 720px 콘티 SVG 프리뷰·Konva 2D 캔버스·WebGPU/SVG 내보내기 간 기하 정합을 보장한다.
 * 4) 스토리 에디터에서 1클릭으로 컷 프레임별 비충돌 집중선·스피드선을 프레임 직후(말풍선 아래 z-order)에 배치한다.
 */
import { isEffectivelyLocked } from "../studio-layers";
import {
  planStudioFocusLineSegments,
  planStudioSpeedLineSegments,
  placeStudioLineSegment,
  type StudioLinePlanOptions,
  type StudioLineSegment,
} from "../render/studio-radial-line-geometry";
import {
  DEFAULT_KONVA_CANVAS_WIDTH_PX,
  type ViewportSafeRect,
} from "./studio-bubble-viewport-tail-snap";
import {
  collectSpatialFrames,
  inferredFrameRank,
  type DialogueElementLike,
  type DialoguePageLike,
  type DialogueReplaceScope,
} from "./studio-dialogue-batch";
import {
  inferCameraShotFromDirection,
  type CanonicalShotCode,
} from "./studio-sfx-shot-curve-seed";

export type CutKineticPresetId =
  | "none"
  | "focusLines"
  | "speedHorizontal"
  | "speedVertical";

export const CUT_KINETIC_PRESET_OPTIONS: readonly {
  readonly id: CutKineticPresetId;
  readonly labelKo: string;
}[] = [
  { id: "none", labelKo: "없음" },
  { id: "focusLines", labelKo: "집중선" },
  { id: "speedHorizontal", labelKo: "가로 스피드선" },
  { id: "speedVertical", labelKo: "세로 스피드선" },
] as const;

const VALID_KINETIC_PRESETS = new Set<string>(
  CUT_KINETIC_PRESET_OPTIONS.map((opt) => opt.id),
);

export function isValidKineticPresetId(value: unknown): value is CutKineticPresetId {
  return typeof value === "string" && VALID_KINETIC_PRESETS.has(value);
}

export interface CutKineticRecommendationInput {
  readonly cameraShotCode?: CanonicalShotCode | string | null;
  readonly directionNote?: string;
  readonly actionDirectionKo?: string;
  readonly dialogueKind?: string;
  readonly dialogueText?: string;
}

export interface CutKineticRecommendation {
  readonly resolvedShotCode: CanonicalShotCode;
  readonly presetId: CutKineticPresetId;
  readonly lineCount: number;
  readonly strokeWidth: number;
  readonly opacity: number;
  readonly noise: number;
  readonly reasonKo: string;
}

export interface BuildKonvaKineticLinesInput {
  readonly elementId: string;
  readonly frameElementId?: string;
  readonly frame: ViewportSafeRect;
  readonly occupiedBoxes?: readonly ViewportSafeRect[];
  readonly focalPoint?: { readonly x: number; readonly y: number };
  readonly presetOverride?: CutKineticPresetId;
  readonly recommendationInput?: CutKineticRecommendationInput;
}

export interface AutoInjectKineticLinesResult {
  readonly pages: readonly DialoguePageLike[];
  readonly injectedCount: number;
  readonly updatedCount: number;
  readonly lockedSkipped: number;
}

const SHOT_KINETIC_BLUEPRINTS: Readonly<
  Record<
    CanonicalShotCode,
    {
      readonly presetId: CutKineticPresetId;
      readonly lineCount: number;
      readonly strokeWidth: number;
      readonly opacity: number;
      readonly noise: number;
      readonly tagKo: string;
    }
  >
> = {
  ECU: {
    presetId: "focusLines",
    lineCount: 84,
    strokeWidth: 2.2,
    opacity: 0.34,
    noise: 20,
    tagKo: "ECU 감정 초밀착 집중선",
  },
  CU: {
    presetId: "focusLines",
    lineCount: 72,
    strokeWidth: 2.1,
    opacity: 0.3,
    noise: 22,
    tagKo: "CU 표정 집중선",
  },
  LOW: {
    presetId: "focusLines",
    lineCount: 88,
    strokeWidth: 2.5,
    opacity: 0.36,
    noise: 26,
    tagKo: "LOW 압박 방사 집중선",
  },
  HIGH: {
    presetId: "speedVertical",
    lineCount: 54,
    strokeWidth: 2.1,
    opacity: 0.28,
    noise: 18,
    tagKo: "HIGH 부감 수직 스피드선",
  },
  MS: {
    presetId: "speedHorizontal",
    lineCount: 48,
    strokeWidth: 2.0,
    opacity: 0.25,
    noise: 16,
    tagKo: "MS 동작 가로 스피드선",
  },
  OTS: {
    presetId: "speedHorizontal",
    lineCount: 44,
    strokeWidth: 1.9,
    opacity: 0.24,
    noise: 16,
    tagKo: "OTS 시선 교차 스피드선",
  },
  MCU: {
    presetId: "none",
    lineCount: 56,
    strokeWidth: 1.9,
    opacity: 0.24,
    noise: 18,
    tagKo: "MCU 대화 여백 유지",
  },
  WS: {
    presetId: "none",
    lineCount: 48,
    strokeWidth: 1.9,
    opacity: 0.22,
    noise: 16,
    tagKo: "WS 공간 배경 여백 유지",
  },
  EWS: {
    presetId: "none",
    lineCount: 48,
    strokeWidth: 1.9,
    opacity: 0.22,
    noise: 16,
    tagKo: "EWS 전경 여백 유지",
  },
};

function clamp(value: number, min: number, max: number): number {
  if (max < min) return (min + max) * 0.5;
  return Math.min(max, Math.max(min, value));
}

function roundRatio(value: number): number {
  return Math.round(clamp(value, 0.16, 0.84) * 1000) / 1000;
}

export function isKineticLinesElement(el: DialogueElementLike): boolean {
  return el.type === "focusLines" || el.type === "speedLines";
}

/**
 * 카메라 샷 코드·연출 지문·대사 감정을 결합해 컷별 최적 집중선/스피드선 프리셋을 결정론적으로 추천한다.
 */
export function recommendCutKineticLinesPreset(
  input: CutKineticRecommendationInput,
): CutKineticRecommendation {
  const resolvedShotCode = inferCameraShotFromDirection(
    input.cameraShotCode || input.directionNote,
  );
  const base = SHOT_KINETIC_BLUEPRINTS[resolvedShotCode];
  const corpus = [
    input.directionNote ?? "",
    input.actionDirectionKo ?? "",
    input.dialogueText ?? "",
  ].join(" ");

  if (input.dialogueKind !== "shout" && /정적|고요|침묵|숨죽|평온/u.test(corpus)) {
    return {
      resolvedShotCode,
      presetId: "none",
      lineCount: base.lineCount,
      strokeWidth: base.strokeWidth,
      opacity: base.opacity,
      noise: base.noise,
      reasonKo: `${resolvedShotCode} 정적 호흡 · 여백 유지`,
    };
  }

  if (
    input.dialogueKind === "shout" ||
    /폭발|충격|각성|깨어나|푸른빛|섬광|콰광|쾅|정체|경악/u.test(corpus)
  ) {
    return {
      resolvedShotCode,
      presetId: "focusLines",
      lineCount: Math.max(84, base.lineCount),
      strokeWidth: Math.max(2.4, base.strokeWidth),
      opacity: 0.36,
      noise: 24,
      reasonKo: `${resolvedShotCode} 감정 폭발 · 고밀도 집중선`,
    };
  }

  if (/낙하|추락|점프|도약|솟구|내리치|쏟아지|계단|수직/u.test(corpus)) {
    return {
      resolvedShotCode,
      presetId: "speedVertical",
      lineCount: 58,
      strokeWidth: 2.2,
      opacity: 0.3,
      noise: 18,
      reasonKo: `${resolvedShotCode} 수직 동세 · 세로 스피드선`,
    };
  }

  if (/질주|달려|추격|돌진|복도|휘몰아|가르며|스쳐|급히/u.test(corpus)) {
    return {
      resolvedShotCode,
      presetId: "speedHorizontal",
      lineCount: 56,
      strokeWidth: 2.1,
      opacity: 0.28,
      noise: 16,
      reasonKo: `${resolvedShotCode} 수평 속도감 · 가로 스피드선`,
    };
  }

  if (base.presetId === "none" && input.dialogueKind === "thought") {
    return {
      resolvedShotCode,
      presetId: "focusLines",
      lineCount: 60,
      strokeWidth: 1.8,
      opacity: 0.24,
      noise: 20,
      reasonKo: `${resolvedShotCode} 독백 몰입 · 소프트 집중선`,
    };
  }

  return {
    resolvedShotCode,
    presetId: base.presetId,
    lineCount: base.lineCount,
    strokeWidth: base.strokeWidth,
    opacity: base.opacity,
    noise: base.noise,
    reasonKo: base.tagKo,
  };
}

function pointInsideRect(
  px: number,
  py: number,
  rect: ViewportSafeRect,
  pad = 12,
): boolean {
  return (
    px >= rect.x - pad &&
    px <= rect.x + rect.width + pad &&
    py >= rect.y - pad &&
    py <= rect.y + rect.height + pad
  );
}

/**
 * 말풍선 박스를 침범하지 않도록 집중선 중심 비율(`centerXRatio`, `centerYRatio`)과
 * 안전 내경(`innerRadius`) 및 외경(`outerRadius`)을 계산한다.
 */
export function solveBalloonSafeFocusGeometry(params: {
  readonly frame: ViewportSafeRect;
  readonly occupiedBoxes?: readonly ViewportSafeRect[];
  readonly focalPoint?: { readonly x: number; readonly y: number };
  readonly shotCode?: CanonicalShotCode;
}): {
  readonly centerXRatio: number;
  readonly centerYRatio: number;
  readonly innerRadius: number;
  readonly outerRadius: number;
} {
  const { frame, occupiedBoxes = [], focalPoint, shotCode = "CU" } = params;
  const w = Math.max(160, frame.width);
  const h = Math.max(160, frame.height);
  const minDim = Math.min(w, h);

  let cx = focalPoint ? focalPoint.x : frame.x + w * 0.5;
  let cy = focalPoint ? focalPoint.y : frame.y + h * 0.58;
  cx = clamp(cx, frame.x + w * 0.2, frame.x + w * 0.8);
  cy = clamp(cy, frame.y + h * 0.22, frame.y + h * 0.82);

  // 초점이 말풍선 내부에 떨어지면 상·하단 빈 주연 구역으로 부드럽게 회피
  const collidingBubble = occupiedBoxes.find((box) => pointInsideRect(cx, cy, box, 14));
  if (collidingBubble) {
    const bubbleCenterY = collidingBubble.y + collidingBubble.height * 0.5;
    cy =
      bubbleCenterY < frame.y + h * 0.52
        ? frame.y + h * 0.68
        : frame.y + h * 0.34;
  }

  const baseRatio =
    shotCode === "LOW" ? 0.29 : shotCode === "ECU" ? 0.31 : 0.34;
  let innerRadius = Math.round(minDim * baseRatio);

  // 초점 근처에 말풍선이 있으면 내경 공백을 넓혀 대사 본문 위 선 겹침을 억제
  for (const box of occupiedBoxes) {
    const bx = box.x + box.width * 0.5;
    const by = box.y + box.height * 0.5;
    const dist = Math.hypot(bx - cx, by - cy);
    const halfSpan = Math.min(box.width, box.height) * 0.52;
    if (dist < innerRadius + halfSpan) {
      innerRadius = Math.max(innerRadius, Math.round(dist + halfSpan * 0.45));
    }
  }

  const maxSafeInner = Math.round(minDim * 0.46);
  const clampedInner = Math.round(clamp(innerRadius, 84, Math.max(96, maxSafeInner)));
  const outerRadius = Math.max(
    clampedInner + 120,
    Math.ceil(Math.hypot(w, h) * 0.86),
  );

  return {
    centerXRatio: roundRatio((cx - frame.x) / w),
    centerYRatio: roundRatio((cy - frame.y) / h),
    innerRadius: clampedInner,
    outerRadius,
  };
}

/**
 * Konva `StudioFocusLinesNode` / `StudioSpeedLinesNode`와 1:1 호환되는 연출선 요소를 생성한다.
 * 프리셋이 `"none"`이면 `null`을 반환한다.
 */
export function buildKonvaKineticLinesElement(
  input: BuildKonvaKineticLinesInput,
): DialogueElementLike | null {
  const rec = recommendCutKineticLinesPreset(input.recommendationInput ?? {});
  const presetId = input.presetOverride ?? rec.presetId;
  if (presetId === "none") return null;

  const { frame } = input;
  if (presetId === "focusLines") {
    const geom = solveBalloonSafeFocusGeometry({
      frame,
      occupiedBoxes: input.occupiedBoxes,
      focalPoint: input.focalPoint,
      shotCode: rec.resolvedShotCode,
    });
    return {
      id: input.elementId,
      type: "focusLines",
      name: `집중선 · ${rec.resolvedShotCode}`,
      frameId: input.frameElementId,
      order: 0,
      x: frame.x,
      y: frame.y,
      width: frame.width,
      height: frame.height,
      lineCount: rec.lineCount,
      innerRadius: geom.innerRadius,
      outerRadius: geom.outerRadius,
      stroke: "#1f1a16",
      strokeWidth: rec.strokeWidth,
      noise: rec.noise,
      rotation: 0,
      opacity: rec.opacity,
      centerXRatio: geom.centerXRatio,
      centerYRatio: geom.centerYRatio,
    };
  }

  const direction = presetId === "speedVertical" ? "vertical" : "horizontal";
  return {
    id: input.elementId,
    type: "speedLines",
    name: `${direction === "vertical" ? "세로" : "가로"} 스피드선 · ${rec.resolvedShotCode}`,
    frameId: input.frameElementId,
    order: 0,
    x: frame.x,
    y: frame.y,
    width: frame.width,
    height: frame.height,
    lineCount: Math.min(64, Math.max(44, rec.lineCount)),
    direction,
    stroke: "#1f1a16",
    strokeWidth: rec.strokeWidth,
    noise: rec.noise,
    rotation: 0,
    opacity: rec.opacity,
  };
}

/**
 * Konva `studio-radial-line-geometry`와 완전히 동일한 요소 로컬(또는 프레임 로컬) 선분 목록을 계산한다.
 */
export function buildKineticElementSvgSegments(
  element: DialogueElementLike,
  frameOrigin?: { readonly x: number; readonly y: number },
  options?: StudioLinePlanOptions,
): StudioLineSegment[] {
  if (!isKineticLinesElement(element)) return [];
  const localSegments =
    element.type === "focusLines"
      ? planStudioFocusLineSegments(
          {
            id: element.id,
            width: element.width,
            height: element.height,
            lineCount: element.lineCount,
            innerRadius: element.innerRadius,
            outerRadius: element.outerRadius,
            noise: element.noise,
            centerXRatio: element.centerXRatio,
            centerYRatio: element.centerYRatio,
          },
          options,
        )
      : planStudioSpeedLineSegments(
          {
            id: element.id,
            width: element.width,
            height: element.height,
            lineCount: element.lineCount,
            direction: element.direction,
          },
          options,
        );

  const offsetX = (element.x ?? 0) - (frameOrigin?.x ?? element.x ?? 0);
  const offsetY = (element.y ?? 0) - (frameOrigin?.y ?? element.y ?? 0);
  const rotationDeg = element.rotation ?? 0;
  if (offsetX === 0 && offsetY === 0 && rotationDeg === 0) {
    return localSegments;
  }
  return localSegments.map((seg) =>
    placeStudioLineSegment(seg, { x: offsetX, y: offsetY, rotationDeg }),
  );
}

/**
 * 스토리 에디터 페이지 내 각 컷 프레임 직후(말풍선·텍스트 아래 레이어)에
 * 카메라 샷·대사 감정 맞춤 집중선·스피드선을 비충돌 배치하거나 기존 연출선 기하를 갱신한다.
 */
export function autoInjectKineticLinesInPages(
  pages: readonly DialoguePageLike[],
  options: {
    readonly scope?: DialogueReplaceScope;
    readonly currentPageId?: string;
    readonly canvasWidth?: number;
    readonly fallbackPresetWhenSilent?: CutKineticPresetId;
  } = {},
): AutoInjectKineticLinesResult {
  const scope = options.scope ?? "all";
  const canvasWidth = options.canvasWidth ?? DEFAULT_KONVA_CANVAS_WIDTH_PX;
  const fallbackSilent = options.fallbackPresetWhenSilent ?? "focusLines";
  let injectedCount = 0;
  let updatedCount = 0;
  let lockedSkipped = 0;
  let anyPageChanged = false;

  const nextPages = pages.map((page) => {
    if (scope === "current" && page.id !== options.currentPageId) return page;
    const groups = page.groups ?? [];
    const frames = collectSpatialFrames(page.elements);
    if (frames.length === 0) {
      const hasAnyDialogue = page.elements.some(
        (el) => el.type === "bubble" || el.type === "text",
      );
      if (!hasAnyDialogue) return page;
      const existingKinetic = page.elements.find(isKineticLinesElement);
      if (existingKinetic && isEffectivelyLocked(existingKinetic, groups)) {
        lockedSkipped += 1;
        return page;
      }
      const virtualFrame: ViewportSafeRect = {
        x: 48,
        y: 120,
        width: canvasWidth - 96,
        height: 560,
      };
      const occupied = page.elements
        .filter((el) => el.type === "bubble" || el.type === "text")
        .map((el) => ({
          x: el.x ?? 80,
          y: el.y ?? 140,
          width: el.width ?? 300,
          height: el.height ?? 96,
        }));
      const built = buildKonvaKineticLinesElement({
        elementId: existingKinetic?.id ?? `${page.id}-kinetic-1`,
        frame: virtualFrame,
        occupiedBoxes: occupied,
        presetOverride: fallbackSilent,
      });
      if (!built) return page;
      anyPageChanged = true;
      if (existingKinetic) {
        updatedCount += 1;
        return {
          ...page,
          elements: page.elements.map((el) =>
            el.id === existingKinetic.id ? { ...el, ...built } : el,
          ),
        };
      }
      injectedCount += 1;
      return { ...page, elements: [built, ...page.elements] };
    }

    const frameElementById = new Map<string, DialogueElementLike>();
    for (const el of page.elements) {
      if (el.type === "frame") frameElementById.set(el.id, el);
    }

    let pageChanged = false;
    const nextElements: DialogueElementLike[] = [];
    const handledKineticIds = new Set<string>();

    const existingKineticByRank = new Map<number, DialogueElementLike>();
    page.elements.forEach((el) => {
      if (!isKineticLinesElement(el)) return;
      const rank = inferredFrameRank(el, frames);
      if (!existingKineticByRank.has(rank)) {
        existingKineticByRank.set(rank, el);
      }
    });

    const newOrUpdatedByFrameId = new Map<string, DialogueElementLike>();

    frames.forEach((frame, rank) => {
      const frameMeta = frameElementById.get(frame.id);
      const existing = existingKineticByRank.get(rank);
      if (
        (frameMeta && isEffectivelyLocked(frameMeta, groups)) ||
        (existing && isEffectivelyLocked(existing, groups))
      ) {
        lockedSkipped += 1;
        return;
      }

      const childDialogues = page.elements.filter(
        (el) =>
          (el.type === "bubble" || el.type === "text") &&
          inferredFrameRank(el, frames) === rank,
      );
      const occupied = childDialogues.map((d) => ({
        x: d.x ?? frame.x + 28,
        y: d.y ?? frame.y + 32,
        width: d.width ?? 300,
        height: d.height ?? 96,
      }));
      const primaryBubble = childDialogues.find((d) => d.type === "bubble");
      const dialogueKind =
        primaryBubble?.variant === "shout"
          ? "shout"
          : primaryBubble?.variant === "thought"
            ? "thought"
            : "speech";
      const recInput: CutKineticRecommendationInput = {
        directionNote: frameMeta?.name ?? "",
        dialogueKind,
        dialogueText: childDialogues.map((d) => d.text ?? "").join(" "),
      };
      const recommended = recommendCutKineticLinesPreset(recInput);
      const effectivePreset =
        existing?.type === "focusLines"
          ? "focusLines"
          : existing?.type === "speedLines"
            ? existing.direction === "vertical"
              ? "speedVertical"
              : "speedHorizontal"
            : recommended.presetId === "none"
              ? fallbackSilent
              : recommended.presetId;

      const built = buildKonvaKineticLinesElement({
        elementId: existing?.id ?? `${page.id}-kinetic-${rank + 1}`,
        frameElementId: frame.id,
        frame: {
          x: frame.x,
          y: frame.y,
          width: frame.width,
          height: frame.height,
        },
        occupiedBoxes: occupied,
        focalPoint: primaryBubble?.tailAnchorPoint,
        presetOverride: effectivePreset,
        recommendationInput: recInput,
      });

      if (!built) return;
      if (existing) {
        handledKineticIds.add(existing.id);
        updatedCount += 1;
      } else {
        injectedCount += 1;
      }
      newOrUpdatedByFrameId.set(frame.id, existing ? { ...existing, ...built } : built);
      pageChanged = true;
    });

    if (!pageChanged) return page;
    anyPageChanged = true;

    for (const el of page.elements) {
      if (handledKineticIds.has(el.id)) continue;
      nextElements.push(el);
      if (el.type === "frame") {
        const kineticForFrame = newOrUpdatedByFrameId.get(el.id);
        if (kineticForFrame) {
          nextElements.push(kineticForFrame);
          newOrUpdatedByFrameId.delete(el.id);
        }
      }
    }
    for (const leftover of newOrUpdatedByFrameId.values()) {
      nextElements.push(leftover);
    }

    return { ...page, elements: nextElements };
  });

  return {
    pages: anyPageChanged ? nextPages : pages,
    injectedCount,
    updatedCount,
    lockedSkipped,
  };
}
