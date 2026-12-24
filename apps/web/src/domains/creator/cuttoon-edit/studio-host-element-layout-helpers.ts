import type { MutableRefObject } from "react";
import type { StudioExportStageLike } from "../canvas/studio-stage-handle-types";

import { STUDIO_CANVAS_MAX_HEIGHT } from "@toonstudio/contracts/studio-authoring-geometry";
import { isStudioLegacyPigmentArchivedElement } from "@toonstudio/contracts/studio-legacy-pigment-archive";

import {
  bubbleMergeUnavailableReason,
  mergeStudioBubbles,
} from "../lettering/studio-bubble-merge";
import {
  bubbleLetterSpacing,
  resolveBubbleFontFamily,
  resolveBubbleFontSize,
  resolveBubbleFontStyle,
  resolveBubbleLineHeight,
} from "../lettering/studio-bubble-text-fit";
import { bubbleBoxBeforeRatio, bubbleHeightAfterRatio } from "../lettering/studio-bubble-glyph-ratio";
import { studioBubbleMarks } from "../lettering/studio-element-lines";
import type {
  StudioDialogueImportApplyResult,
  StudioDialogueImportMatchMode,
  StudioDialogueInterchangeDocument,
} from "../lettering/studio-dialogue-interchange";
import { readStudioAuthoritativeStageFrame } from "../render/studio-raster-handoff-authority";
import { setKeyframe, type AnimationTimelineDoc } from "../timeline/anim-tracks";
import { svgToDataUrl } from "../contracts/character-model";
import type {
  StudioElementLike,
  StudioPageInsertState,
  StudioPageSelectedFrame,
} from "../workspace/quick-comic-shipped";
import type { BubbleEl, El, FrameEl, ImageEl } from "../studio-element-model";
import { elBounds } from "../workspace/element-geometry";
import { uid } from "../workspace/studio-id";
import { planStudioEmeresUnderlayElement } from "../workspace/emeres-underlay-placement";
import { estimateBubbleHeight } from "../studio-fit";
import {
  applySharedGutterDragPlan,
  applyVerticalGapDragPlan,
  planSharedGutterDrag,
  planVerticalGapDrag,
  sharedGutterSegmentKey,
  verticalGapDragKey,
  type SharedGutterSegment,
  type VerticalGapDragPlan,
} from "../studio-frame-folder";
import {
  createCanvasImageElement,
  type CanvasImagePlacement,
} from "../studio-image-placement";
import { isEffectivelyLocked, type LayerGroup } from "../layer/layers";
import type { PageState } from "../project/page-state";
import { planStudioAnimFrameCaptureElements } from "./studio-host-canvas-element-helpers";

import { formatI18nTemplate, translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

export type StudioWebtoonTheme = "classic" | "soft" | "vivid";

export interface StudioGutterDragSession {
  /** 끌기마다 다르다. 같은 간격을 다시 끌면 되돌리기도 따로 된다. */
  readonly id: string;
  readonly elements: El[];
  readonly segment: SharedGutterSegment;
  readonly canvasH: number;
  /** 이 끌기가 되돌리기 단계를 이미 만들었는지. */
  committed: boolean;
}

export function beginStudioGutterDrag(elements: readonly El[], segment: SharedGutterSegment, canvasH: number): StudioGutterDragSession {
  return { id: uid(), elements: [...elements], segment, canvasH, committed: false };
}

/** 이어지는 끌기를 한 단계로 묶는 커밋. 페이지 높이도 같은 단계에 넣을 수 있다. */
type CommitGutterDrag = (next: El[], key: string, patch?: Pick<PageState, "canvasH">) => void;

/** 옮긴 것이 없으면 되돌리기 단계를 만들지 않는다. 이미 만든 끌기는 제자리로 돌려놓아야 하므로 넣는다. */
function pushGutterDrag(session: StudioGutterDragSession, name: string, moved: number, next: El[], commitCoalesced: CommitGutterDrag, patch?: Pick<PageState, "canvasH">): void {
  if (moved === 0 && !session.committed) return;
  session.committed = true;
  commitCoalesced(next, `${name}:${session.id}`, patch);
}

export async function runStudioCaptureAnimFrame<
  TTicket,
  TStage extends StudioExportStageLike = StudioExportStageLike,
>(input: {
  readonly elId: string;
  readonly element: El | undefined;
  readonly elements: El[];
  readonly stage: TStage | null;
  readonly effScale: number;
  readonly capturedElementIdsRef: MutableRefObject<Set<string>>;
  readonly captureMutationTicket: () => TTicket;
  readonly canApplyMutation: (ticket: TTicket) => boolean;
  readonly setError: (message: string) => void;
  readonly clearSelection: () => void;
  readonly readStageInDocumentView: <T>(stage: TStage, reader: () => T, scale: number) => T;
  readonly revokeRasterHandoff: () => void;
  readonly allocateId: () => string;
  readonly markDocumentChanged: () => boolean;
  readonly commit: (next: El[]) => boolean;
}): Promise<void> {
  const mutationTicket = input.captureMutationTicket();
  const el = input.element;
  if (!el || el.type !== "image") return;
  if (el.rotation) {
    input.setError("회전이 0°인 셀만 프레임을 캡처할 수 있어요.");
    return;
  }
  const stage = input.stage;
  if (!stage) return;
  input.clearSelection();
  await new Promise((resolve) => setTimeout(resolve, 60));
  if (!input.canApplyMutation(mutationTicket)) return;
  const src = input.readStageInDocumentView(stage, () => readStudioAuthoritativeStageFrame({
    revokeRasterHandoff: input.revokeRasterHandoff,
    drawStage: () => stage.draw(),
    read: () => stage.toDataURL({
      x: el.x * input.effScale,
      y: el.y * input.effScale,
      width: el.width * input.effScale,
      height: el.height * input.effScale,
      pixelRatio: 2 / input.effScale,
    }),
  }), 2);
  const next = planStudioAnimFrameCaptureElements({
    elements: input.elements,
    target: el,
    capturedElementIds: input.capturedElementIdsRef.current,
    newFrameId: input.allocateId(),
    src,
  });
  if (!input.markDocumentChanged()) return;
  input.commit(next);
  input.capturedElementIdsRef.current = new Set(next.map((item) => item.id));
}

export async function runStudioCaptureTimelineKeyframe<
  TTicket,
  TStage extends StudioExportStageLike = StudioExportStageLike,
>(input: {
  readonly trackId: string;
  readonly frameIndex: number;
  readonly element: El | undefined;
  readonly stage: TStage | null;
  readonly effScale: number;
  readonly animTimeline: AnimationTimelineDoc;
  readonly captureMutationTicket: () => TTicket;
  readonly canApplyMutation: (ticket: TTicket) => boolean;
  readonly setError: (message: string) => void;
  readonly clearSelection: () => void;
  readonly readStageInDocumentView: <T>(stage: TStage, reader: () => T, scale: number) => T;
  readonly revokeRasterHandoff: () => void;
  readonly allocateId: () => string;
  readonly markDocumentChanged: () => boolean;
  readonly updateActivePage: (patch: { animTimeline: AnimationTimelineDoc }) => void;
}): Promise<void> {
  const mutationTicket = input.captureMutationTicket();
  const el = input.element;
  if (!el || el.type !== "image") return;
  if (el.rotation) {
    input.setError("회전이 0°인 레이어만 키프레임을 캡처할 수 있어요.");
    return;
  }
  const stage = input.stage;
  if (!stage) return;
  input.clearSelection();
  await new Promise((resolve) => setTimeout(resolve, 60));
  if (!input.canApplyMutation(mutationTicket)) return;
  const b = elBounds(el);
  const src = input.readStageInDocumentView(stage, () => readStudioAuthoritativeStageFrame({
    revokeRasterHandoff: input.revokeRasterHandoff,
    drawStage: () => stage.draw(),
    read: () => stage.toDataURL({
      x: b.x * input.effScale,
      y: b.y * input.effScale,
      width: b.w * input.effScale,
      height: b.h * input.effScale,
      pixelRatio: 2 / input.effScale,
    }),
  }), 2);
  if (!input.markDocumentChanged()) return;
  input.updateActivePage({
    animTimeline: setKeyframe(input.animTimeline, input.trackId, input.frameIndex, {
      id: input.allocateId(),
      src,
    }),
  });
}

export function planStudioLayerItemsPatch(
  elements: readonly El[],
  ids: readonly string[],
  resolvePatch: (element: El) => Partial<El>,
): El[] | null {
  const idSet = new Set(ids);
  if (idSet.size === 0) return null;
  let changed = false;
  const next = elements.map((element) => {
    if (!idSet.has(element.id) || isStudioLegacyPigmentArchivedElement(element)) return element;
    const patch = resolvePatch(element);
    if (Object.keys(patch).every((key) => Object.is(element[key as keyof El], patch[key as keyof El]))) {
      return element;
    }
    changed = true;
    return { ...element, ...patch } as El;
  });
  return changed ? next : null;
}

export async function runStudioMergeSelectedBubbles<TTicket>(input: {
  readonly activeSurfaceReviewLocked: boolean;
  readonly marqueeIds: readonly string[];
  readonly elements: readonly El[];
  readonly webtoonTheme: StudioWebtoonTheme;
  readonly captureMutationTicket: () => TTicket;
  readonly canApplyMutation: (ticket: TTicket) => boolean;
  readonly commit: (next: El[]) => boolean;
  readonly setMarqueeIds: (ids: string[]) => void;
  readonly setSelectedId: (id: string | null) => void;
  readonly setError: (message: string | null) => void;
}): Promise<void> {
  if (input.activeSurfaceReviewLocked) {
    input.setError("이 페이지는 검토 잠금 상태예요. 잠금을 해제한 뒤 말풍선을 병합해 주세요.");
    return;
  }
  const idSet = new Set(input.marqueeIds);
  const bubbles = input.elements.filter(
    (el): el is BubbleEl => idSet.has(el.id) && el.type === "bubble",
  );
  const gate = bubbleMergeUnavailableReason(bubbles);
  if (gate) {
    input.setError(gate);
    return;
  }
  const mutationTicket = input.captureMutationTicket();
  const result = await mergeStudioBubbles(bubbles, input.webtoonTheme);
  if (!input.canApplyMutation(mutationTicket)) return;
  if (!result.ok) {
    input.setError(result.reason);
    return;
  }
  const removedSet = new Set(result.removedIds);
  const nextElements = input.elements
    .filter((el) => !removedSet.has(el.id))
    .map((el) => (el.id === result.survivorId ? ({ ...el, ...result.patch } as El) : el));
  if (!input.commit(nextElements)) return;
  input.setMarqueeIds([]);
  input.setSelectedId(result.survivorId);
  input.setError(null);
}

/** 실제로 옮긴 만큼을 돌려준다. 컷이 더 줄어들 수 없으면 0이다. */
export function runStudioPreviewSharedGutterDrag(session: StudioGutterDragSession | null, delta: number, commitCoalesced: CommitGutterDrag): number {
  if (!session) return 0;
  const { segment, elements } = session;
  const frames = elements.filter((el): el is FrameEl & El => el.type === "frame");
  const plan = planSharedGutterDrag({ segment, framesById: new Map(frames.map((frame) => [frame.id, frame])), delta, elements });
  if (!plan) return 0;
  pushGutterDrag(session, `shared-gutter:${sharedGutterSegmentKey(segment)}`, plan.appliedDelta, applySharedGutterDragPlan(elements, plan) as El[], commitCoalesced);
  return plan.appliedDelta;
}

/** 맨 아래 컷과 페이지 끝 사이에 남기는 여백. */
const BELOW_LAST_CUT = 24;

interface StudioGapDrag {
  readonly elements: El[];
  readonly canvasH: number;
  /** 실제로 벌리거나 좁힌 만큼. */
  readonly moved: number;
  /** 페이지를 더 늘릴 수 없어 끈 만큼 벌리지 못했으면 그 한도다. */
  readonly stoppedAt: number | null;
}

/** 끈 만큼 아래를 옮긴 결과. 페이지는 모자란 만큼 늘리고, 페이지가 가질 수 있는 높이까지만 벌린다. */
function planStudioGapDrag({ elements, segment, canvasH }: StudioGutterDragSession, delta: number): StudioGapDrag | null {
  const frames = elements.filter((el): el is FrameEl & El => el.type === "frame");
  const planAt = (by: number) => planVerticalGapDrag({ segment, frames, delta: by, elements });
  const needs = (plan: VerticalGapDragPlan): number => Math.ceil(plan.framePatches.reduce((most, { y, height }) => Math.max(most, y + height), 0) + BELOW_LAST_CUT);
  const asked = planAt(delta), tallest = Math.max(canvasH, STUDIO_CANVAS_MAX_HEIGHT);
  const over = asked && delta > 0 ? needs(asked) - tallest : 0;
  const plan = over > 0 ? planAt(Math.max(0, delta - over)) : asked;
  if (!plan) return null;
  return {
    elements: applyVerticalGapDragPlan(elements, plan) as El[], moved: plan.appliedDelta, stoppedAt: over > 0 ? tallest : null,
    canvasH: plan.appliedDelta > 0 ? Math.max(canvasH, needs(plan)) : canvasH,
  };
}

export function runStudioPreviewVerticalGapDrag(session: StudioGutterDragSession | null, delta: number, commitCoalesced: CommitGutterDrag): void {
  const drag = session && planStudioGapDrag(session, delta);
  if (drag) pushGutterDrag(session, verticalGapDragKey(session.segment), drag.moved, drag.elements, commitCoalesced);
}

/** 끌고 난 뒤의 알림. 바뀐 것이 없으면 null이다. */
function gapDragNotice({ moved, stoppedAt }: StudioGapDrag): string | null {
  const say = (ko: string, en: string) => formatI18nTemplate(translateBilingualPair("studio.gapDrag", ko, en), { limit: (stoppedAt ?? 0).toLocaleString("en-US") });
  if (stoppedAt !== null) {
    return moved > 0
      ? say("페이지가 가장 긴 {limit}px에 닿아 여기까지만 벌렸어요.", "The page reached its longest height, {limit}px, so the gap stops here.")
      : say("페이지가 이미 가장 긴 {limit}px라 간격을 더 벌릴 수 없어요.", "The page is already at its longest height, {limit}px, so the gap can't grow.");
  }
  return moved === 0 ? null : say("컷 사이 간격을 바꿨어요. 아래에 있는 것도 함께 옮겼어요.", "Changed the gap between cuts. Everything below moved with it.");
}

/** 손을 떼면 옮긴 자리와 늘어난 페이지를 한 단계로 넣는다. 높이를 따로 넣으면 되돌리기를 두 번 눌러야 한다. */
export function runStudioCommitVerticalGapDrag({ sessionRef, delta, commitCoalesced, announceDrawingShortcut }: {
  readonly sessionRef: MutableRefObject<StudioGutterDragSession | null>;
  readonly delta: number;
  readonly commitCoalesced: CommitGutterDrag;
  readonly announceDrawingShortcut: (message: string) => void;
}): void {
  const session = sessionRef.current, drag = session && planStudioGapDrag(session, delta);
  sessionRef.current = null;
  if (!drag) return;
  pushGutterDrag(session, verticalGapDragKey(session.segment), drag.moved, drag.elements, commitCoalesced, drag.canvasH === session.canvasH ? undefined : { canvasH: drag.canvasH });
  const notice = gapDragNotice(drag);
  if (notice) announceDrawingShortcut(notice);
}

export function buildStudioInsertState(input: {
  readonly elements: El[];
  readonly canvasW: number;
  readonly canvasH: number;
  readonly selected: El | null;
  readonly viewCenter: { x: number; y: number };
}): StudioPageInsertState {
  const selectedFrame: StudioPageSelectedFrame | null =
    input.selected?.type === "frame"
      ? {
          type: "frame",
          x: input.selected.x,
          y: input.selected.y,
          width: input.selected.width,
          height: input.selected.height,
        }
      : null;
  return {
    elements: input.elements as StudioElementLike[],
    canvasH: input.canvasH,
    canvasW: input.canvasW,
    selected: selectedFrame,
    viewCenter: input.viewCenter,
  };
}

export function computeStudioBubbleFitHeight(input: {
  readonly selected: El | null;
  readonly groups: LayerGroup[];
  readonly webtoonTheme: StudioWebtoonTheme;
}): { readonly id: string; readonly height: number } | null {
  if (!input.selected || input.selected.type !== "bubble" || isEffectivelyLocked(input.selected, input.groups)) {
    return null;
  }
  const fontSize = resolveBubbleFontSize(input.selected.fontSize);
  const height = estimateBubbleHeight(
    input.selected.text,
    bubbleBoxBeforeRatio(input.selected, fontSize).boxWidth,
    fontSize,
    resolveBubbleLineHeight({
      lineHeight: input.selected.lineHeight,
      vertical: input.selected.vertical,
      theme: input.webtoonTheme,
    }),
    {
      fontFamily: resolveBubbleFontFamily(input.selected.font),
      fontStyle: resolveBubbleFontStyle(input.selected.fontStyle),
      letterSpacing: bubbleLetterSpacing(input.webtoonTheme),
      vertical: input.selected.vertical,
      marks: studioBubbleMarks(input.selected, fontSize),
    },
  );
  return { id: input.selected.id, height: bubbleHeightAfterRatio(input.selected, fontSize, height) };
}

export function buildStudioFxOverlayImageElement(input: {
  readonly id: string;
  readonly svgMarkup: string;
  readonly width: number;
  readonly height: number;
  readonly canvasW: number;
  readonly canvasH: number;
  readonly placement: CanvasImagePlacement;
}): ImageEl {
  return createCanvasImageElement({
    id: input.id,
    src: svgToDataUrl(input.svgMarkup),
    canvasWidth: input.canvasW,
    canvasHeight: input.canvasH,
    sourceWidth: input.width,
    sourceHeight: input.height,
    horizontalInset: 100,
    placement: input.placement,
  });
}

export async function runStudioAddToneElement<TTicket>(input: {
  readonly svg: string;
  readonly selected: El | null;
  readonly canvasW: number;
  readonly canvasH: number;
  readonly closeMenu: () => void;
  readonly captureMutationTicket: () => TTicket;
  readonly canApplyMutation: (ticket: TTicket) => boolean;
  readonly allocateId: () => string;
  readonly nextPlacement: () => CanvasImagePlacement;
  readonly addEl: (el: El) => boolean;
}): Promise<void> {
  input.closeMenu();
  const mutationTicket = input.captureMutationTicket();
  const { TONE_DEFAULT_SIZE, toneDataUrl } = await import("../workspace/tones");
  if (!input.canApplyMutation(mutationTicket)) return;
  const src = toneDataUrl(input.svg);
  if (input.selected?.type === "frame") {
    input.addEl({
      id: input.allocateId(),
      type: "image",
      src,
      x: input.selected.x,
      y: input.selected.y,
      width: input.selected.width,
      height: input.selected.height,
      rotation: 0,
      opacity: 0.9,
    });
    return;
  }
  input.addEl({
    ...createCanvasImageElement({
      id: input.allocateId(),
      src,
      canvasWidth: input.canvasW,
      canvasHeight: input.canvasH,
      sourceWidth: TONE_DEFAULT_SIZE.width,
      sourceHeight: TONE_DEFAULT_SIZE.height,
      placement: input.nextPlacement(),
    }),
    opacity: 0.9,
  });
}

export function runStudioInsertEmeresUnderlay(input: {
  readonly src: string;
  readonly sourceWidth: number;
  readonly sourceHeight: number;
  readonly emeresSourceId: string;
  readonly opacity: number;
  readonly selected: El | null;
  readonly elements: El[];
  readonly canvasW: number;
  readonly canvasH: number;
  readonly closeMenu: () => void;
  readonly allocateId: () => string;
  readonly nextPlacement: () => CanvasImagePlacement;
  readonly commit: (next: El[]) => boolean;
  readonly clearSelection: () => void;
  readonly activatePenTool: () => void;
}): void {
  input.closeMenu();
  const frame = input.selected?.type === "frame" ? input.selected : null;
  const el = planStudioEmeresUnderlayElement({
    id: input.allocateId(),
    src: input.src,
    sourceWidth: input.sourceWidth,
    sourceHeight: input.sourceHeight,
    opacity: input.opacity,
    emeresSourceId: input.emeresSourceId,
    frame,
    canvasWidth: input.canvasW,
    canvasHeight: input.canvasH,
    placement: frame ? undefined : input.nextPlacement(),
  });
  input.commit([...input.elements, el]);
  input.clearSelection();
  input.activatePenTool();
}

export async function runStudioImportDialogueInterchange<TTicket>(input: {
  readonly document: StudioDialogueInterchangeDocument;
  readonly mode: StudioDialogueImportMatchMode;
  readonly pages: PageState[];
  readonly locked: boolean;
  readonly captureMutationTicket: () => TTicket;
  readonly canApplyMutation: (ticket: TTicket) => boolean;
  readonly commitPages: (pages: PageState[]) => void;
}): Promise<StudioDialogueImportApplyResult> {
  const sourcePages = input.pages;
  if (input.locked) {
    return {
      pages: sourcePages,
      matched: 0,
      changed: 0,
      locked: input.document.cues.length,
      missing: 0,
      droppedMetadata: 0,
    };
  }
  const mutationTicket = input.captureMutationTicket();
  const { applyStudioDialogueInterchangeToPages } = await import("../lettering/studio-dialogue-interchange");
  if (!input.canApplyMutation(mutationTicket)) {
    return {
      pages: sourcePages,
      matched: 0,
      changed: 0,
      locked: 0,
      missing: input.document.cues.length,
      droppedMetadata: 0,
    };
  }
  const result = applyStudioDialogueInterchangeToPages(sourcePages, input.document, input.mode);
  if (result.pages !== sourcePages) input.commitPages(result.pages as PageState[]);
  return result;
}
