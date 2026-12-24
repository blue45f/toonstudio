import {
  normalizeStudioDrawingAssistDocument,
  resolveStudioDrawingAssistPreviewDocument,
  type StudioDrawingAssistDocument,
  type StudioDrawingAssistPreviewCandidate,
} from "../brush/studio-drawing-assist-document";
import {
  hasCustomBubbleShape,
  insertBubbleShapePointAtClosestSegment,
  removeBubbleShapePoint,
} from "../lettering/studio-bubble-custom-shape";
import {
  bubbleLetterSpacing,
  bubbleTextBoxWidth,
  bubbleVerticalPaddingTotal,
  fitBubbleBoxHeightToText,
  resolveBubbleFontFamily,
  resolveBubbleFontSize,
  resolveBubbleFontStyle,
  resolveBubbleLineHeight,
} from "../lettering/studio-bubble-text-fit";
import { bubbleBoxBeforeRatio, bubbleHeightAfterRatio } from "../lettering/studio-bubble-glyph-ratio";
import { hasStudioBubbleMarks, studioBubbleMarks } from "../lettering/studio-element-lines";
import { followStudioTextEdit } from "../lettering/studio-text-edit-follow";
import { PANEL_SPLIT_MIN_SIDE_PX, planPanelSplit, type FrameShape } from "../canvas/panel-split";
import { replaceStudioSplitPanel, studioSplitPanelHalf } from "../canvas/panel-split-links";
import { studioKonvaRuntime as KonvaRuntime } from "../render/studio-konva-runtime";
import { studioPageCanvasWidth } from "../canvas/studio-page-canvas-size";
import { CANVAS_W } from "../studio-assets";
import { elBounds } from "../workspace/element-geometry";
import type { BubbleEl, El, FrameEl, ImageEl } from "../studio-element-model";
import { insertFrame } from "../timeline/frame-animation";
import { createFrameFolderGroupForNewFrame } from "../studio-frame-folder";
import { unnamedFrameLabel } from "../comic/studio-frame-folder-name";
import type { LayerGroup } from "../layer/layers";
import type { StudioMacroCommand } from "../studio-macro-recorder";
import type { StudioInsertedRow } from "./studio-host-content-insert-helpers";
import type { PageState } from "../project/page-state";
import type { StudioElementRecords } from "../workspace/page-element-records";
import {
  layoutScenarioPanels,
  scenarioGenerationPreferences,
  scenarioReviewedArtwork,
  type ScenarioPreviewItem,
} from "../workspace/scenario-layout";

export function extractStudioMacroCommandsFromPatch(
  patch: Partial<El>,
): StudioMacroCommand[] {
  const fields = patch as Partial<El> & {
    fontSize?: number;
    color?: string;
    blendMode?: string;
    font?: string;
    opacity?: number;
    hidden?: boolean;
    locked?: boolean;
  };
  const commands: StudioMacroCommand[] = [];
  if (typeof fields.opacity === "number") {
    commands.push({ type: "set-opacity", opacity: fields.opacity });
  }
  if (typeof fields.hidden === "boolean") {
    commands.push({ type: "set-hidden", hidden: fields.hidden });
  }
  if (typeof fields.locked === "boolean") {
    commands.push({ type: "set-locked", locked: fields.locked });
  }
  if (typeof fields.blendMode === "string") {
    commands.push({ type: "set-blend-mode", blendMode: fields.blendMode });
  }
  if (typeof fields.fontSize === "number") {
    commands.push({ type: "lettering-font-size", fontSize: fields.fontSize });
  }
  if (typeof fields.color === "string") {
    commands.push({ type: "lettering-color", color: fields.color });
  }
  if (typeof fields.font === "string") {
    commands.push({ type: "lettering-font", font: fields.font });
  }
  return commands;
}

export function computeStudioBubbleOutlinePointInsert(
  customShapePoints: readonly number[] | undefined,
  selectedPointIndex: number | null,
): { readonly points: number[]; readonly pointIndex: number } | null {
  if (!hasCustomBubbleShape(customShapePoints)) return null;
  const points = customShapePoints;
  const pointCount = points.length / 2;
  let segmentIndex =
    selectedPointIndex !== null &&
    selectedPointIndex >= 0 &&
    selectedPointIndex < pointCount
      ? selectedPointIndex
      : 0;
  if (selectedPointIndex === null) {
    let longestSquared = -1;
    for (let index = 0; index < pointCount; index++) {
      const nextIndex = (index + 1) % pointCount;
      const dx = points[nextIndex * 2]! - points[index * 2]!;
      const dy = points[nextIndex * 2 + 1]! - points[index * 2 + 1]!;
      const lengthSquared = dx * dx + dy * dy;
      if (lengthSquared > longestSquared) {
        longestSquared = lengthSquared;
        segmentIndex = index;
      }
    }
  }
  const nextIndex = (segmentIndex + 1) % pointCount;
  const midpointX = (points[segmentIndex * 2]! + points[nextIndex * 2]!) / 2;
  const midpointY = (points[segmentIndex * 2 + 1]! + points[nextIndex * 2 + 1]!) / 2;
  const inserted = insertBubbleShapePointAtClosestSegment(points, midpointX, midpointY);
  if (!inserted.changed || inserted.pointIndex === null) return null;
  return { points: inserted.points, pointIndex: inserted.pointIndex };
}

export function computeStudioBubbleOutlinePointRemoval(
  customShapePoints: readonly number[] | undefined,
  selectedPointIndex: number,
):
  | { readonly kind: "removed"; readonly points: number[]; readonly nextSelectedIndex: number }
  | { readonly kind: "minimum-points" }
  | { readonly kind: "unchanged" } {
  const removed = removeBubbleShapePoint(customShapePoints ?? [], selectedPointIndex);
  if (removed.changed) {
    const nextCount = removed.points.length / 2;
    return {
      kind: "removed",
      points: removed.points,
      nextSelectedIndex: Math.min(selectedPointIndex, nextCount - 1),
    };
  }
  if (removed.outcome === "minimum-points") return { kind: "minimum-points" };
  return { kind: "unchanged" };
}

/** 비율대로 나눈 두 모양. 간격을 빼면 한쪽이 너무 작아질 때는 null이다. */
function splitFrameShapesByRatio(
  frame: FrameEl, orientation: "horizontal" | "vertical", ratio: number, gutter: number,
): readonly [FrameShape, FrameShape] | null {
  const { x, y, width, height } = frame;
  const stacked = orientation === "horizontal";
  const first = Math.round(((stacked ? height : width) - gutter) * ratio);
  const second = (stacked ? height : width) - gutter - first;
  if (Math.min(first, second, stacked ? width : height) < PANEL_SPLIT_MIN_SIDE_PX) return null;
  if (!frame.points || frame.points.length < 6) {
    const box = { x, y, width, height, points: undefined };
    return stacked
      ? [{ ...box, height: first }, { ...box, y: y + first + gutter, height: second }]
      : [{ ...box, width: first }, { ...box, x: x + first + gutter, width: second }];
  }
  // 기운 컷은 선을 그어 나눌 때와 같은 계산으로 기운 변을 지킨다.
  const at = first + gutter / 2;
  const line = stacked
    ? { a: { x: x - 1, y: y + at }, b: { x: x + width + 1, y: y + at } }
    : { a: { x: x + at, y: y - 1 }, b: { x: x + at, y: y + height + 1 } };
  const plan = planPanelSplit({ frame, line, gutterPx: gutter });
  if (!plan) return null;
  const { shapeA, shapeB } = plan;
  return (stacked ? shapeA.y <= shapeB.y : shapeA.x <= shapeB.x) ? [shapeA, shapeB] : [shapeB, shapeA];
}

export function planStudioSplitFrameSelected(input: {
  readonly frame: Extract<El, { type: "frame" }>;
  readonly orientation: "horizontal" | "vertical";
  readonly panelSplitRatio: number;
  readonly panelGutter: number;
  readonly elements: readonly El[];
  readonly groups: readonly LayerGroup[];
  /** 요소마다 적어 둔 움직임과 저장한 레이어 보기. */
  readonly records?: StudioElementRecords;
  readonly allocateId: () => string;
}): {
  readonly elements: El[];
  readonly groups: LayerGroup[];
  /** 달라진 기록만 든다. */
  readonly records: StudioElementRecords;
  readonly selectedId: string;
} | null {
  const f = input.frame;
  const shapes = splitFrameShapesByRatio(f, input.orientation, input.panelSplitRatio / 100, input.panelGutter);
  if (!shapes) return null;
  const f1 = studioSplitPanelHalf(f, shapes[0], input.allocateId());
  const f2 = studioSplitPanelHalf(f, shapes[1], input.allocateId());
  const splitLabel = f.name?.trim() ? f.name : unnamedFrameLabel();
  const folder1 = createFrameFolderGroupForNewFrame({ frameLabel: splitLabel, groupId: input.allocateId() });
  const folder2 = createFrameFolderGroupForNewFrame({ frameLabel: splitLabel, groupId: input.allocateId() });
  return {
    ...replaceStudioSplitPanel({
      page: { ...input.records, elements: [...input.elements], groups: [...input.groups] }, panelId: f.id, first: f1, second: f2, makeId: input.allocateId,
    }),
    groups: [...input.groups, ...(folder1 ? [folder1] : []), ...(folder2 ? [folder2] : [])],
    selectedId: f1.id,
  };
}

export function planStudioDiagonalSplitFrames(input: {
  readonly elements: readonly El[];
  readonly groups: readonly LayerGroup[];
  readonly canvasHeight: number;
  readonly canvasWidth?: number;
  readonly allocateId: () => string;
}): {
  readonly elements: El[];
  readonly groups: LayerGroup[];
  readonly canvasH: number;
  /** 두 컷이 함께 차지하는 자리. 페이지 값이 아니므로 저장하지 않는다. */
  readonly inserted: StudioInsertedRow;
} {
  const margin = 24;
  const w = Math.max(1, (input.canvasWidth ?? CANVAS_W) - margin * 2);
  const frames = input.elements.filter((e): e is FrameEl => e.type === "frame");
  const bottomFrame = frames.reduce<FrameEl | null>(
    (best, f) => (!best || f.y + f.height > best.y + best.height ? f : best),
    null,
  );
  const top = bottomFrame ? bottomFrame.y + bottomFrame.height + margin : margin;
  const h = 440;
  const g = 18;
  const t1 = Math.round(h * 0.6);
  const t2 = Math.round(h * 0.4);
  const upper: FrameEl = {
    id: input.allocateId(),
    type: "frame",
    x: margin,
    y: top,
    width: w,
    height: t1,
    points: [0, 0, w, 0, w, t2, 0, t1],
  };
  const lowerY = top + t2 + g;
  const lowerH = h - (t2 + g);
  const lower: FrameEl = {
    id: input.allocateId(),
    type: "frame",
    x: margin,
    y: lowerY,
    width: w,
    height: lowerH,
    points: [0, t1 - t2, w, 0, w, lowerH, 0, lowerH],
  };
  const folderUpper = createFrameFolderGroupForNewFrame({ frameLabel: unnamedFrameLabel(), groupId: input.allocateId() });
  const folderLower = createFrameFolderGroupForNewFrame({ frameLabel: unnamedFrameLabel(), groupId: input.allocateId() });
  return {
    elements: [...input.elements, upper, lower],
    groups: [...input.groups, ...(folderUpper ? [folderUpper] : []), ...(folderLower ? [folderLower] : [])],
    // 끌어 놓은 컷은 자리가 소수다. 페이지 크기는 정수로만 정할 수 있으므로 올려 적는다.
    canvasH: Math.ceil(Math.max(input.canvasHeight, top + h + margin)),
    inserted: { top, height: h },
  };
}

export function createStudioFocusLinesElement(id: string): El {
  return {
    id,
    type: "focusLines",
    x: 100,
    y: 100,
    width: 360,
    height: 360,
    lineCount: 80,
    innerRadius: 100,
    outerRadius: 360,
    stroke: "#16100c",
    strokeWidth: 2.5,
    noise: 20,
    rotation: 0,
  };
}

export function createStudioSpeedLinesElement(id: string): El {
  return {
    id,
    type: "speedLines",
    x: 50,
    y: 200,
    width: 500,
    height: 180,
    lineCount: 50,
    direction: "horizontal",
    stroke: "#16100c",
    strokeWidth: 2.5,
    rotation: 0,
  };
}

export type StudioScenarioApplyLayerImage = Omit<ImageEl, "id"> & { readonly name: string };

export function computeStudioScenarioDraftRelayout(input: {
  readonly items: readonly ScenarioPreviewItem[];
  readonly target: "current-page" | "new-page";
  readonly elements: readonly El[];
  readonly canvasWidth: number;
  readonly canvasHeight: number;
}): {
  readonly nextCanvasH: number;
  readonly items: ScenarioPreviewItem[];
} {
  const existingFrames =
    input.target === "current-page"
      ? input.elements.filter((element): element is FrameEl => element.type === "frame")
      : [];
  const layout = layoutScenarioPanels(
    existingFrames,
    // 새 페이지도 지금 페이지와 같은 너비로 만든다.
    input.canvasWidth,
    input.target === "current-page" ? input.canvasHeight : 1080,
    input.items.map((item) => ({
      sourceScript: item.sourceScript,
      worldPlaceSnapshot: item.worldPlaceSnapshot,
      comicArtStyleId: item.comicArtStyleId,
      beatType: item.beatType,
      summary: item.summary,
      imagePrompt: item.imagePrompt,
      dialogue: item.dialogue,
      continuity: item.continuity, coverText: item.coverText,
    })),
  );
  return {
    nextCanvasH: layout.nextCanvasH,
    items: layout.panels.map((panel, index) => {
      const source = input.items[index];
      const manifest = source?.layerManifest;
      // 레거시 적용 래퍼가 말풍선 배열에 잠시 넣은 분리 이미지만 새 프레임으로 옮긴다.
      const decorations = source?.bubbles as readonly (ScenarioPreviewItem["bubbles"][number] | StudioScenarioApplyLayerImage)[] | undefined;
      const images = manifest?.editable ? decorations?.flatMap((item) =>
        item.type === "image" && manifest.layers.some((layer) => layer.imageDataUrl === item.src && layer.name === item.name)
          ? [{ ...item, ...panel.frame }]
          : [],
      ) ?? [] : [];
      return {
        ...panel,
        ...scenarioReviewedArtwork(source),
        ...scenarioGenerationPreferences(source ?? {}),
        ...(images.length > 0 ? { bubbles: [...images, ...panel.bubbles] as unknown as ScenarioPreviewItem["bubbles"] } : {}),
      };
    }),
  };
}

export function applyStudioScenarioScenePatch(
  items: readonly ScenarioPreviewItem[],
  index: number,
  patch: Partial<ScenarioPreviewItem>,
): ScenarioPreviewItem[] {
  return items.map((item, itemIndex) => {
    if (itemIndex !== index) return item;
    const generationInputChanged =
      (typeof patch.imagePrompt === "string" && patch.imagePrompt !== item.imagePrompt)
      || ("continuity" in patch && patch.continuity !== item.continuity);
    return {
      ...item,
      ...patch,
      ...(generationInputChanged
        ? { imageDataUrl: undefined, imageError: undefined, imageProvenance: undefined }
        : {}),
    };
  });
}

export function measureStudioBubbleCommitHeight(
  el: BubbleEl,
  finalValue: string,
  webtoonTheme: "classic" | "soft" | "vivid",
): number | undefined {
  if (el.autoShrinkText) return undefined;
  const fontSize = resolveBubbleFontSize(el.fontSize);
  const fontFamily = resolveBubbleFontFamily(el.font);
  const fontStyle = resolveBubbleFontStyle(el.fontStyle);
  const lineHeight = resolveBubbleLineHeight({
    lineHeight: el.lineHeight,
    vertical: el.vertical,
    theme: webtoonTheme,
  });
  const letterSpacing = bubbleLetterSpacing(webtoonTheme);
  const { boxWidth, boxHeight } = bubbleBoxBeforeRatio(el, fontSize);
  const inBubble = (height: number) => Math.max(el.height, Math.ceil(bubbleHeightAfterRatio(el, fontSize, height)));
  // 루비와 구간 서식은 고친 글의 제 글자로 옮긴 뒤의 줄로 잰다.
  const marks = studioBubbleMarks(followStudioTextEdit(el, { ...el, text: finalValue }), fontSize);
  if (el.vertical || hasStudioBubbleMarks(marks)) {
    return inBubble(fitBubbleBoxHeightToText({
      text: finalValue,
      ...marks,
      boxWidth,
      fontSize,
      fontFamily,
      fontStyle,
      lineHeight,
      letterSpacing,
      vertical: el.vertical,
      minHeight: boxHeight,
    }));
  }
  const measure = new KonvaRuntime.Text({
    text: finalValue || " ",
    width: bubbleTextBoxWidth(boxWidth, fontSize),
    fontSize,
    fontFamily,
    fontStyle,
    align: el.align ?? "center",
    lineHeight,
    letterSpacing,
  });
  const height = inBubble(Math.ceil(measure.height()) + bubbleVerticalPaddingTotal(fontSize));
  measure.destroy();
  return height;
}

export function planStudioAnimFrameCaptureElements(input: {
  readonly elements: readonly El[];
  readonly target: ImageEl;
  readonly capturedElementIds: ReadonlySet<string>;
  readonly newFrameId: string;
  readonly src: string;
}): El[] {
  const bbox = {
    x: input.target.x,
    y: input.target.y,
    w: input.target.width,
    h: input.target.height,
  };
  const overlaps = (b: { x: number; y: number; w: number; h: number }) =>
    b.x < bbox.x + bbox.w && b.x + b.w > bbox.x && b.y < bbox.y + bbox.h && b.y + b.h > bbox.y;
  const newStrokeIds = new Set(
    input.elements
      .filter((e) => e.type === "draw" && !input.capturedElementIds.has(e.id) && overlaps(elBounds(e)))
      .map((e) => e.id),
  );
  const kept = input.elements.filter((e) => !newStrokeIds.has(e.id));
  return kept.map((e) =>
    e.id === input.target.id
      ? ({
          ...e,
          frames: insertFrame(
            (e as ImageEl).frames ?? [],
            { id: input.newFrameId, src: input.src },
            (e as ImageEl).activeFrameId ?? null,
          ),
          activeFrameId: input.newFrameId,
          src: input.src,
        } as El)
      : e,
  );
}

export function deriveStudioDrawingAssistDocumentSnapshot(input: {
  readonly history: readonly PageState[][];
  readonly historyIndex: number;
  readonly fallbackPages: PageState[];
  readonly currentPageId: string;
  readonly showIsometricOnDraw: boolean;
  readonly preview: StudioDrawingAssistPreviewCandidate | null;
}): {
  readonly document: StudioDrawingAssistDocument;
  readonly persistedDocument: StudioDrawingAssistDocument;
  readonly page: PageState;
  readonly pages: PageState[];
} | null {
  const clampedIndex = Math.max(
    0,
    Math.min(input.historyIndex, Math.max(0, input.history.length - 1)),
  );
  const currentPages = input.history[clampedIndex] ?? input.fallbackPages;
  const page = currentPages.find((candidate) => candidate.id === input.currentPageId);
  if (!page) return null;
  const normalized = normalizeStudioDrawingAssistDocument(page.drawingAssist, {
    canvasWidth: studioPageCanvasWidth(page),
    canvasHeight: page.canvasH,
  });
  const defaulted = page.drawingAssist === undefined && input.showIsometricOnDraw
    ? { ...normalized, isometric: { ...normalized.isometric, active: true } }
    : normalized;
  return {
    document: resolveStudioDrawingAssistPreviewDocument({
      preview: input.preview,
      pageId: page.id,
      source: page.drawingAssist,
      fallback: defaulted,
      viewport: { canvasWidth: studioPageCanvasWidth(page), canvasHeight: page.canvasH },
    }),
    persistedDocument: defaulted,
    page,
    pages: currentPages,
  };
}
