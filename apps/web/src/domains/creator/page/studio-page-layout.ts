/**
 * 페이지에 놓인 요소가 눈에 보이는 칸과, 그 요소가 따라다니는 요소를 찾는다.
 *
 * 저장된 x·y·높이만 보면 틀린다. 글자는 높이를 적지 않고, 돌린 그림은 제 칸을 벗어나며, 컷에 담긴 그림은 컷 밖이 잘려 보이지 않는다.
 * 채우기와 번짐은 색이 한 컷에만 있어도 페이지만 한 그림으로 저장된다.
 */
import { studioBrushSymmetryTransforms, transformStudioBrushSymmetryPoint } from "../brush/studio-brush-symmetry";
import { readCutFolderOwners } from "../comic/studio-frame-folder-owner";
import { hasFilterMask } from "../filter/studio-filter-mask";
import { studioClipNodeElements, studioCompositePathOf, studioElementClipTree } from "../layer/studio-clip-base";
import { isEffectivelyHidden } from "../layer/layers";
import { isStudioEraseStroke } from "../layer/studio-layer-erase-scope";
import { BUBBLE_TEXT_MEASURER, verticalBlockAlign, verticalTextLayout } from "../lettering/studio-bubble-text-runtime";
import { studioTextLines } from "../lettering/studio-element-lines";
import { computeTextBoxBackgroundRect, computeTextScaleTransform, readStudioTextBoxStyleFromElement } from "../lettering/studio-text-box-style";
import { isStudioLiveAdjustment } from "../live/live-adjustment";
import { elBounds, elementPointOnPage, panelContainingBounds, visibleElBounds } from "../workspace/element-geometry";

import type { LayerGroup } from "../layer/layers";
import type { El, FrameEl, ImageEl, TextEl } from "../studio-element-model";
import type { StudioPagePoint } from "../workspace/element-translate";

export interface StudioShownBox {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** 그림에서 색이 있는 칸. 그림의 너비와 높이를 1로 본 값이다. */
export type StudioImageInk = StudioShownBox;

/** 사람이 고른 정수와 컷 변의 소수 차이, 얇은 테두리는 이만큼까지 어긋난 것으로 보지 않는다. */
export const STUDIO_PAGE_EDGE = 2;

export interface StudioPageLayout {
  /** 컷에 잘리기 전에 그려지는 칸. 말풍선은 꼬리를 뺀 몸통이고, 직접 그린 말풍선은 그린 윤곽이다. */
  readonly paintedBox: (element: El) => StudioShownBox | null;
  /** 눈에 보이는 칸. 자기 그림이 없는 보정 레이어와, 컷 밖에 있어 모두 잘린 요소는 null이다. */
  readonly shownBox: (element: El) => StudioShownBox | null;
  /** 보이는 칸이 없으면 적힌 자리. */
  readonly boxOf: (element: El) => StudioShownBox;
  /** 이 크기의 페이지 전체를 덮는지. 컷은 덮어도 바탕이 아니다. */
  readonly covers: (element: El, width: number, height: number) => boolean;
  /** 이 요소가 함께 움직여야 하는 요소들. 앞에 있는 묶음부터 본다. */
  readonly leaders: (element: El) => readonly (readonly El[])[];
}

type CutEl = FrameEl & El;

const isCut = (element: El): element is CutEl => element.type === "frame";

/** 3D 장면의 톤과 선, 자동 채색의 색과 선은 한 그림을 나눈 것이다. 장마다 색이 있는 자리를 따로 재면 서로 떨어진다. */
const isOneOfSeveral = (image: ImageEl): boolean => image.bg3dLtBundleId !== undefined || image.autoColorLayerPair !== undefined;

export const isStudioAdjustmentLayer = (element: El): boolean => element.type === "adjustment" || isStudioLiveAdjustment(element);

/** 마스크로 한 곳에만 건 보정. 마스크는 요소의 칸에 그려진다. */
export const isMaskedStudioAdjustment = (element: El): boolean => isStudioAdjustmentLayer(element) && (Boolean(element.maskSrc) || (element.type === "image" && hasFilterMask(element)));

/** 늘려도 모양이 같아, 페이지의 크기가 바뀌면 거기에 맞추는 것: 네모난 단색 도형과 마스크 없는 보정. */
export function followsStudioPageSize(element: El): boolean {
  if (isStudioAdjustmentLayer(element)) return !isMaskedStudioAdjustment(element);
  return element.type === "draw" && element.kind === "rect" && !isStudioEraseStroke(element);
}

/** 페이지를 덮은 도형과 보정을, 페이지가 넓어지거나 좁아진 만큼 맞춘다. */
export function fitStudioElementToPage(element: El, widthDelta: number, heightDelta: number): El {
  if (widthDelta === 0 && heightDelta === 0) return element;
  if (element.type !== "draw") {
    const { width, height } = element as { width: number; height: number };
    return { ...element, width: width + widthDelta, height: height + heightDelta } as El;
  }
  const far = [0, 1].map((axis) => Math.max(...element.points.filter((_, index) => index % 2 === axis)));
  return { ...element, points: element.points.map((value, index) => (value === far[index % 2] ? value + (index % 2 === 0 ? widthDelta : heightDelta) : value)) };
}

function cornersOf({ left, top, right, bottom }: StudioShownBox): StudioPagePoint[] {
  return [{ x: left, y: top }, { x: right, y: top }, { x: right, y: bottom }, { x: left, y: bottom }];
}

function boxAround(points: readonly StudioPagePoint[]): StudioShownBox {
  const xs = points.map(({ x }) => x), ys = points.map(({ y }) => y);
  return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) };
}

function overlap(a: StudioShownBox, b: StudioShownBox): StudioShownBox | null {
  const left = Math.max(a.left, b.left), top = Math.max(a.top, b.top);
  const right = Math.min(a.right, b.right), bottom = Math.min(a.bottom, b.bottom);
  return left <= right && top <= bottom ? { left, top, right, bottom } : null;
}

const cutBox = ({ x, y, width, height }: FrameEl): StudioShownBox => ({ left: x, top: y, right: x + width, bottom: y + height });

/** 상자와 비율을 걷어낸 글이 놓이는 칸. 첫 줄에 큰 글자가 있으면 글의 자리보다 위에서 시작한다. */
function wordsBox(text: TextEl): { readonly top: number; readonly width: number; readonly height: number } {
  const { fontSize, letterSpacing = 0 } = text;
  if (text.vertical) {
    const { width, height } = verticalTextLayout({
      text: text.text, fontSize, letterSpacing, lineHeight: text.lineHeight ?? 1.4,
      fontFamily: text.font ?? "Pretendard, sans-serif", fontStyle: text.fontStyle ?? "bold",
      maxColumnLength: text.width, blockAlign: verticalBlockAlign(text.align),
    });
    return { top: 0, width, height };
  }
  if (text.flowInsideCircle || text.flowInsideTriangle) return { top: 0, width: text.width, height: text.flowEllipseHeight ?? text.width };
  const lines = studioTextLines(text, text.font ?? "Pretendard, sans-serif", BUBBLE_TEXT_MEASURER), top = Math.min(0, lines.top);
  return { top, width: text.width, height: Math.max(fontSize * 1.4, lines.top + lines.height) - top };
}

/** 요소 안에서 그림이 놓인 칸. 돌리고 기울이기 전이다. */
function localBox(element: Exclude<El, { type: "draw" | "adjustment" }>, ink: StudioImageInk | null | undefined): StudioShownBox {
  if (element.type === "text") {
    const { top, width: wide, height: tall } = wordsBox(element);
    const style = readStudioTextBoxStyleFromElement(element);
    const { scaleX, scaleY } = computeTextScaleTransform(style);
    const words = { x: 0, y: top * scaleY, width: wide * scaleX, height: tall * scaleY };
    const { x, y, width, height } = computeTextBoxBackgroundRect(words, style) ?? words;
    return { left: x, top: y, right: x + width, bottom: y + height };
  }
  if (element.type === "sticker") {
    const widths = element.text.split("\n").map((line) => BUBBLE_TEXT_MEASURER.measureWidth(line, element.fontSize, "Arial", "normal"));
    return { left: 0, top: 0, right: Math.max(element.fontSize, ...widths), bottom: element.fontSize * widths.length };
  }
  if (element.type !== "image" || !ink) {
    // 직접 그린 말풍선의 윤곽은 대사 칸 밖으로도 뻗는다.
    const { x, y, w, h } = visibleElBounds(element), left = x - element.x, top = y - element.y;
    return { left, top, right: left + w, bottom: top + h };
  }
  const { width, height } = element;
  const [left, right] = element.flipped ? [1 - ink.right, 1 - ink.left] : [ink.left, ink.right];
  const [top, bottom] = element.flippedY ? [1 - ink.bottom, 1 - ink.top] : [ink.top, ink.bottom];
  return { left: left * width, top: top * height, right: right * width, bottom: bottom * height };
}

export function readStudioPageLayout(
  elements: readonly El[],
  groups: readonly LayerGroup[],
  inkOf: (image: ImageEl) => StudioImageInk | null | undefined = () => null,
): StudioPageLayout {
  const byId = new Map(elements.map((element) => [element.id, element]));
  const orderOf = new Map(elements.map((element, index) => [element, index]));
  const cuts = elements.filter(isCut);
  const shownCuts = cuts.filter((cut) => !isEffectivelyHidden(cut, groups));
  const boxes = new Map<El, StudioShownBox | null>();
  const isolated = new Set(groups.flatMap((group) => (studioCompositePathOf(group) ? [group.id] : [])));
  let clipItems: ReturnType<typeof studioElementClipTree>["items"] | null = null;
  let folderOwners: ReadonlyMap<string, string> | null = null;

  const linkedCut = (element: El): CutEl | undefined => cuts.find(({ id }) => id === element.frameClipId);

  /** 이 요소를 담은 컷. 화면이 자를 컷을 고르는 규칙과 같고, 보이는 컷이 없으면 숨긴 컷에서 찾는다. */
  function cutOf(element: El): CutEl | null {
    if (!isCut(element)) {
      const linked = linkedCut(element);
      if (linked) return linked;
    }
    // 보정은 컷에 이어 두었을 때만 컷에 담긴다.
    if (isStudioAdjustmentLayer(element)) return null;
    return cutAround(element, elBounds(element));
  }

  function cutAround(element: El, bounds: ReturnType<typeof elBounds>): CutEl | null {
    const among = (candidates: readonly CutEl[]): CutEl | null => {
      // 컷 안의 작은 컷은 그것을 품은 더 큰 컷을 따른다.
      const holders = isCut(element) ? candidates.filter((cut) => cut !== element && cut.width * cut.height > bounds.w * bounds.h) : candidates;
      const found = panelContainingBounds(bounds, holders.map((cut) => (cut.hidden ? { ...cut, hidden: false } : cut)));
      return found && (holders.find(({ id }) => id === found.id) ?? null);
    };
    return among(shownCuts) ?? among(cuts);
  }

  /** 이 요소가 따라다닐 컷. 컷에 잘리지 않는 채우기는 페이지만 한 그림이라, 색이 있는 자리를 쟀으면 그 자리로 찾는다. */
  function carrierOf(element: El): CutEl | null {
    const isPainted = element.type === "image" && element.noClip && !element.frameClipId && !isOneOfSeveral(element) && inkOf(element);
    const ink = isPainted ? paintedBox(element) : null;
    return ink ? cutAround(element, { x: ink.left, y: ink.top, w: ink.right - ink.left, h: ink.bottom - ink.top }) : cutOf(element);
  }

  /** 어느 컷에도 놓이지 않은 것이 든 컷 폴더의 컷. 간격으로 나온 말풍선도 제 컷과 떨어지지 않는다. */
  function folderCut(element: El): CutEl | null {
    if (isCut(element) || element.groupId === undefined) return null;
    folderOwners ??= readCutFolderOwners({ cuts, elements, groups, cutOf: (held) => cutOf(held)?.id ?? null });
    const owner = folderOwners.get(element.groupId);
    return cuts.find(({ id }) => id === owner) ?? null;
  }

  function paintedBox(element: El): StudioShownBox | null {
    if (element.type === "adjustment" || isStudioLiveAdjustment(element)) return null;
    if (element.type === "draw") {
      const { x, y, w, h } = elBounds(element);
      const pad = Math.max(0, element.strokeWidth || 0) / 2;
      const base = { left: x - pad, top: y - pad, right: x + w + pad, bottom: y + h + pad };
      return boxAround(studioBrushSymmetryTransforms(element.symmetry).flatMap((copy) =>
        cornersOf(base).map((corner) => {
          const [copyX, copyY] = transformStudioBrushSymmetryPoint(corner.x, corner.y, copy);
          return { x: copyX, y: copyY };
        })));
    }
    // 컷은 각도를 저장하지 않고, 도형에 흘린 글은 도형 안에 그려진다.
    if (element.type === "frame") return cutBox(element);
    const shape = flowShape(element);
    if (shape) {
      const box = paintedBox(shape), { flowShiftX = 0, flowShiftY = 0 } = element as TextEl;
      return box && { left: box.left + flowShiftX, top: box.top + flowShiftY, right: box.right + flowShiftX, bottom: box.bottom + flowShiftY };
    }
    const local = localBox(element, element.type === "image" && !isOneOfSeveral(element) ? inkOf(element) : null);
    return boxAround(cornersOf(local).map(({ x, y }) => elementPointOnPage(element, x, y)));
  }

  function flowShape(element: El): Extract<El, { type: "draw" }> | null {
    const shape = element.type === "text" && element.flowShapeId ? byId.get(element.flowShapeId) : undefined;
    return shape?.type === "draw" ? shape : null;
  }

  function shownBox(element: El): StudioShownBox | null {
    const known = boxes.get(element);
    if (known !== undefined) return known;
    let box = paintedBox(element);
    const cut = box && element.type !== "frame" && !element.noClip ? cutOf(element) : null;
    if (box && cut && (cut.id === element.frameClipId || !isEffectivelyHidden(cut, groups))) box = overlap(box, cutBox(cut));
    boxes.set(element, box);
    return box;
  }

  /** 지우개 획이 지운 그림. 한 장으로 합치는 폴더 안의 지우개는 그 폴더의 그림만 지운다. */
  function erasedBy(eraser: El, index: number): readonly El[] {
    const mark = shownBox(eraser);
    if (!mark) return [];
    const scope = eraser.groupId !== undefined && isolated.has(eraser.groupId) ? eraser.groupId : null;
    return elements.slice(0, index).filter((below) => {
      if ((scope !== null && below.groupId !== scope) || isStudioEraseStroke(below)) return false;
      const box = shownBox(below);
      return box !== null && overlap(mark, box) !== null;
    });
  }

  function leaders(element: El): readonly (readonly El[])[] {
    const shape = flowShape(element);
    if (shape) return [[shape]];
    const index = orderOf.get(element) ?? elements.length;
    clipItems ??= studioElementClipTree(elements, groups).items;
    const base = clipItems[index]?.base ?? null;
    const cut = carrierOf(element) ?? folderCut(element);
    return [
      base ? studioClipNodeElements(base, elements) : [],
      isStudioEraseStroke(element) ? erasedBy(element, index) : [],
      cut ? [cut] : [],
    ].filter((group) => group.length > 0);
  }

  function boxOf(element: El): StudioShownBox {
    const shown = shownBox(element);
    if (shown) return shown;
    const { x, y, w, h } = elBounds(element);
    return { left: x, top: y, right: x + w, bottom: y + h };
  }

  function covers(element: El, width: number, height: number): boolean {
    if (isCut(element)) return false;
    const { left, top, right, bottom } = boxOf(element);
    return left <= STUDIO_PAGE_EDGE && top <= STUDIO_PAGE_EDGE && right >= width - STUDIO_PAGE_EDGE && bottom >= height - STUDIO_PAGE_EDGE;
  }

  return { paintedBox, shownBox, boxOf, covers, leaders };
}
