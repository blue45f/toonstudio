/**
 * 스토리 에디터·5-Lens 콘티 시드(`DialoguePageLike[]`)를 실제 열린 Konva 2D `PageState[]`로
 * 비파괴 병합·변환하는 순수 어댑터(실행취소 히스토리 `commitPages`와 100% 호환).
 */
import { hasCustomBubbleShape } from "../lettering/studio-bubble-custom-shape";
import { shrinksTextInOwnOutline, withScaledBubbleOutline } from "../lettering/studio-bubble-outline-scale";
import { translateStudioElementBody } from "../workspace/element-translate";

import type { DialogueElementLike, DialoguePageLike } from "../lettering/studio-dialogue-batch";
import type { BubbleVariant } from "../studio-assets";
import type {
  BubbleEl,
  DrawEl,
  El,
  FocusLinesEl,
  FrameEl,
  SpeedLinesEl,
  TextEl,
} from "../studio-element-model";
import type { PageState } from "../project/page-state";

const VALID_BUBBLE_VARIANTS = new Set<BubbleVariant>([
  "speech",
  "double",
  "thought",
  "shout",
  "box",
  "whisper",
  "scared",
  "system",
  "heart",
  "phone",
  "angry",
  "explosive",
  "cloud-soft",
  "digital-code",
  "sparkle-magical",
  "comic-narrative",
]);

const BUBBLE_VARIANT_ALIASES: Record<string, BubbleVariant> = {
  round: "speech",
  oval: "speech",
  cloud: "cloud-soft",
  burst: "explosive",
  flash: "explosive",
  caption: "comic-narrative",
  square: "box",
  wavy: "scared",
};

function normalizeBubbleVariant(raw: string | undefined): BubbleVariant {
  if (!raw) return "speech";
  if (VALID_BUBBLE_VARIANTS.has(raw as BubbleVariant)) return raw as BubbleVariant;
  return BUBBLE_VARIANT_ALIASES[raw] ?? "speech";
}

function toKonvaElement(
  el: DialogueElementLike,
  yOffset: number,
  frameIdRemap: ReadonlyMap<string, string>,
): El | null {
  const mappedFrameId = el.frameId ? (frameIdRemap.get(el.frameId) ?? el.frameId) : undefined;
  const x = typeof el.x === "number" && Number.isFinite(el.x) ? el.x : 48;
  const y = (typeof el.y === "number" && Number.isFinite(el.y) ? el.y : 120) + yOffset;

  if (el.type === "frame") {
    const frame: FrameEl & { name?: string; hidden?: boolean; locked?: boolean } = {
      id: el.id,
      type: "frame",
      x,
      y,
      width: typeof el.width === "number" && el.width > 0 ? el.width : 624,
      height: typeof el.height === "number" && el.height > 0 ? el.height : 560,
      bgColor: el.bgColor ?? "#ffffff",
      stroke: "#111111",
      strokeWidth: 4,
      ...(el.points && el.points.length >= 6 ? { points: [...el.points] } : {}),
      ...(el.name ? { name: el.name } : {}),
      ...(el.hidden !== undefined ? { hidden: el.hidden } : {}),
      ...(el.locked !== undefined ? { locked: el.locked } : {}),
    };
    return frame;
  }

  if (el.type === "draw" && el.kind === "rect") {
    const w = typeof el.width === "number" && el.width > 0 ? el.width : 624;
    const h = typeof el.height === "number" && el.height > 0 ? el.height : 560;
    const drawRect: DrawEl = {
      id: el.id,
      type: "draw",
      kind: "rect",
      points: [x, y, x + w, y + h],
      stroke: el.stroke ?? "transparent",
      strokeWidth: typeof el.strokeWidth === "number" ? el.strokeWidth : 1,
      ...(el.fill ? { fill: el.fill } : {}),
      ...(el.gradient ? { gradient: el.gradient } : {}),
      ...(typeof el.opacity === "number" ? { opacity: el.opacity } : {}),
      ...(el.name ? { name: el.name } : {}),
      ...(mappedFrameId ? { frameClipId: mappedFrameId } : {}),
      ...(el.groupId ? { groupId: el.groupId } : {}),
      ...(el.hidden !== undefined ? { hidden: el.hidden } : {}),
      ...(el.locked !== undefined ? { locked: el.locked } : {}),
    };
    return drawRect;
  }

  if (el.type === "focusLines") {
    const focusEl: FocusLinesEl & {
      name?: string;
      frameClipId?: string;
      hidden?: boolean;
      locked?: boolean;
      groupId?: string;
    } = {
      id: el.id,
      type: "focusLines",
      x,
      y,
      width: typeof el.width === "number" && el.width > 0 ? el.width : 624,
      height: typeof el.height === "number" && el.height > 0 ? el.height : 560,
      lineCount: typeof el.lineCount === "number" ? el.lineCount : 72,
      innerRadius: typeof el.innerRadius === "number" ? el.innerRadius : 140,
      outerRadius: typeof el.outerRadius === "number" ? el.outerRadius : 620,
      stroke: el.stroke ?? "#1f1a16",
      strokeWidth: typeof el.strokeWidth === "number" ? el.strokeWidth : 2.1,
      noise: typeof el.noise === "number" ? el.noise : 22,
      rotation: typeof el.rotation === "number" ? el.rotation : 0,
      ...(typeof el.opacity === "number" ? { opacity: el.opacity } : {}),
      ...(typeof el.centerXRatio === "number" ? { centerXRatio: el.centerXRatio } : {}),
      ...(typeof el.centerYRatio === "number" ? { centerYRatio: el.centerYRatio } : {}),
      ...(el.name ? { name: el.name } : {}),
      ...(mappedFrameId ? { frameClipId: mappedFrameId } : {}),
      ...(el.groupId ? { groupId: el.groupId } : {}),
      ...(el.hidden !== undefined ? { hidden: el.hidden } : {}),
      ...(el.locked !== undefined ? { locked: el.locked } : {}),
    };
    return focusEl;
  }

  if (el.type === "speedLines") {
    const speedEl: SpeedLinesEl & {
      name?: string;
      frameClipId?: string;
      hidden?: boolean;
      locked?: boolean;
      groupId?: string;
    } = {
      id: el.id,
      type: "speedLines",
      x,
      y,
      width: typeof el.width === "number" && el.width > 0 ? el.width : 624,
      height: typeof el.height === "number" && el.height > 0 ? el.height : 560,
      lineCount: typeof el.lineCount === "number" ? el.lineCount : 48,
      direction: el.direction === "vertical" ? "vertical" : "horizontal",
      stroke: el.stroke ?? "#1f1a16",
      strokeWidth: typeof el.strokeWidth === "number" ? el.strokeWidth : 2,
      ...(typeof el.noise === "number" ? { noise: el.noise } : {}),
      rotation: typeof el.rotation === "number" ? el.rotation : 0,
      ...(typeof el.opacity === "number" ? { opacity: el.opacity } : {}),
      ...(el.name ? { name: el.name } : {}),
      ...(mappedFrameId ? { frameClipId: mappedFrameId } : {}),
      ...(el.groupId ? { groupId: el.groupId } : {}),
      ...(el.hidden !== undefined ? { hidden: el.hidden } : {}),
      ...(el.locked !== undefined ? { locked: el.locked } : {}),
    };
    return speedEl;
  }

  if (el.type === "bubble") {
    const shiftedAnchor = el.tailAnchorPoint
      ? { x: el.tailAnchorPoint.x, y: el.tailAnchorPoint.y + yOffset }
      : undefined;
    const shiftedExtraAnchors = el.extraTailAnchorPoints
      ? el.extraTailAnchorPoints.map((pt) => ({ x: pt.x, y: pt.y + yOffset }))
      : undefined;
    const bubble: BubbleEl & {
      name?: string;
      frameClipId?: string;
      hidden?: boolean;
      locked?: boolean;
      groupId?: string;
    } = {
      id: el.id,
      type: "bubble",
      variant: normalizeBubbleVariant(el.variant),
      text: el.text ?? "",
      x,
      y,
      width: typeof el.width === "number" && el.width > 0 ? el.width : 280,
      height: typeof el.height === "number" && el.height > 0 ? el.height : 104,
      fill: el.fill ?? "#ffffff",
      textFill: el.textFill ?? "#111111",
      rotation: typeof el.rotation === "number" ? el.rotation : 0,
      fontSize: typeof el.fontSize === "number" ? el.fontSize : 22,
      ...(typeof el.lineHeight === "number" ? { lineHeight: el.lineHeight } : {}),
      ...(el.vertical !== undefined ? { vertical: el.vertical } : {}),
      ...(el.tail ? { tail: el.tail } : {}),
      ...(el.tailDirection ? { tailDirection: el.tailDirection } : {}),
      ...(typeof el.tailXRatio === "number" ? { tailXRatio: el.tailXRatio } : {}),
      ...(typeof el.tailHeight === "number" ? { tailHeight: el.tailHeight } : {}),
      ...(el.extraTails && el.extraTails.length > 0 ? { extraTails: el.extraTails } : {}),
      ...(el.tailAnchorId ? { tailAnchorId: el.tailAnchorId } : {}),
      ...(shiftedAnchor ? { tailAnchorPoint: shiftedAnchor } : {}),
      ...(el.extraTailAnchorIds && el.extraTailAnchorIds.length > 0
        ? { extraTailAnchorIds: [...el.extraTailAnchorIds] }
        : {}),
      ...(shiftedExtraAnchors && shiftedExtraAnchors.length > 0
        ? { extraTailAnchorPoints: shiftedExtraAnchors }
        : {}),
      ...(el.name ? { name: el.name } : {}),
      ...(mappedFrameId ? { frameClipId: mappedFrameId } : {}),
      ...(el.groupId ? { groupId: el.groupId } : {}),
      ...(el.hidden !== undefined ? { hidden: el.hidden } : {}),
      ...(el.locked !== undefined ? { locked: el.locked } : {}),
    };
    return bubble;
  }

  if (el.type === "text") {
    const textEl: TextEl & {
      name?: string;
      frameClipId?: string;
      hidden?: boolean;
      locked?: boolean;
      groupId?: string;
    } = {
      id: el.id,
      type: "text",
      text: el.text ?? "",
      x,
      y,
      width: typeof el.width === "number" && el.width > 0 ? el.width : 300,
      fontSize: typeof el.fontSize === "number" ? el.fontSize : 20,
      fill: el.textFill ?? el.fill ?? "#111111",
      rotation: typeof el.rotation === "number" ? el.rotation : 0,
      ...(el.font ? { font: el.font } : {}),
      ...(el.fontStyle ? { fontStyle: el.fontStyle } : {}),
      ...(el.stroke ? { stroke: el.stroke } : {}),
      ...(typeof el.strokeWidth === "number" ? { strokeWidth: el.strokeWidth } : {}),
      ...(typeof el.letterSpacing === "number" ? { letterSpacing: el.letterSpacing } : {}),
      ...(el.textPath ? { textPath: el.textPath } : {}),
      ...(el.sfxPresetId ? { sfxPresetId: el.sfxPresetId } : {}),
      ...(typeof el.lineHeight === "number" ? { lineHeight: el.lineHeight } : {}),
      ...(el.vertical !== undefined ? { vertical: el.vertical } : {}),
      ...(el.name ? { name: el.name } : {}),
      ...(mappedFrameId ? { frameClipId: mappedFrameId } : {}),
      ...(el.groupId ? { groupId: el.groupId } : {}),
      ...(el.hidden !== undefined ? { hidden: el.hidden } : {}),
      ...(el.locked !== undefined ? { locked: el.locked } : {}),
    };
    return textEl;
  }

  return null;
}

/** 도구가 옮긴 만큼만 옮긴다. 그림과 획의 나머지는 대사 도구가 다루지 않는 값이라 그대로 둔다. */
function followMove<E extends El>(existing: E, updated: DialogueElementLike): E {
  if (existing.type !== "draw") {
    const { x = existing.x, y = existing.y } = updated;
    return x === existing.x && y === existing.y ? existing : { ...existing, x, y };
  }
  const [fromX = 0, fromY = 0] = existing.points, [toX, toY] = updated.points ?? [];
  if (toX === undefined || toY === undefined || updated.points?.length !== existing.points.length) return existing;
  return translateStudioElementBody(existing, toX - fromX, toY - fromY);
}

const BOX_KEYS = ["x", "y", "width", "height"];
const TAIL_KEYS = ["tail", "tailDirection", "tailXRatio", "tailHeight", "extraTails", "tailAnchorId", "tailAnchorPoint", "extraTailAnchorIds", "extraTailAnchorPoints"];

/**
 * 도구가 정한 상자와 꼬리를 직접 만든 테두리에 맞게 고친다. 옮긴 것은 따라가고, 글에 맞춰 키운 것은 테두리와 함께 커질 수 있을 때만 따른다.
 * 테두리에는 꼬리까지 그려져 있다. 꼬리 값을 덮어쓰면 보이는 것은 그대로인데, 다음에 꼬리를 바꿀 때 그린 선이 잘린다.
 */
function insideOwnOutline(existing: BubbleEl, patch: Partial<BubbleEl>): Partial<BubbleEl> {
  if (!hasCustomBubbleShape(existing.customShapePoints)) return patch;
  const without = (...keys: readonly string[]): Partial<BubbleEl> => Object.fromEntries(Object.entries(patch).filter(([key]) => !keys.includes(key)));
  const { width = existing.width, height = existing.height } = patch;
  // 도구는 크기를 정수로 다듬는다. 1px이 안 되는 차이는 키운 것이 아니다.
  if (Math.abs(width - existing.width) < 1 && Math.abs(height - existing.height) < 1) return without("width", "height", ...TAIL_KEYS);
  if (shrinksTextInOwnOutline(existing)) return without(...BOX_KEYS, ...TAIL_KEYS);
  return withScaledBubbleOutline(existing, without(...TAIL_KEYS)) as Partial<BubbleEl>;
}

function patchExistingElement(existing: El, updated: DialogueElementLike): El {
  if (existing.type === "bubble" && updated.type === "bubble") {
    return { ...existing, ...insideOwnOutline(existing, {
      ...(updated.variant !== undefined ? { variant: normalizeBubbleVariant(updated.variant) } : {}),
      ...(updated.text !== undefined ? { text: updated.text } : {}),
      ...(updated.x !== undefined ? { x: updated.x } : {}),
      ...(updated.y !== undefined ? { y: updated.y } : {}),
      ...(updated.width !== undefined ? { width: updated.width } : {}),
      ...(updated.height !== undefined ? { height: updated.height } : {}),
      ...(updated.fontSize !== undefined ? { fontSize: updated.fontSize } : {}),
      ...(updated.lineHeight !== undefined ? { lineHeight: updated.lineHeight } : {}),
      ...(updated.vertical !== undefined ? { vertical: updated.vertical } : {}),
      ...(updated.tail !== undefined ? { tail: updated.tail } : {}),
      ...(updated.tailDirection !== undefined ? { tailDirection: updated.tailDirection } : {}),
      ...(updated.tailXRatio !== undefined ? { tailXRatio: updated.tailXRatio } : {}),
      ...(updated.tailHeight !== undefined ? { tailHeight: updated.tailHeight } : {}),
      ...(updated.extraTails !== undefined ? { extraTails: updated.extraTails } : {}),
      ...(updated.tailAnchorId !== undefined ? { tailAnchorId: updated.tailAnchorId } : {}),
      ...(updated.tailAnchorPoint !== undefined ? { tailAnchorPoint: updated.tailAnchorPoint } : {}),
      ...(updated.extraTailAnchorIds !== undefined
        ? { extraTailAnchorIds: [...updated.extraTailAnchorIds] }
        : {}),
      ...(updated.extraTailAnchorPoints !== undefined
        ? { extraTailAnchorPoints: updated.extraTailAnchorPoints.map((pt) => ({ ...pt })) }
        : {}),
    }) };
  }
  if (existing.type === "text" && updated.type === "text") {
    return {
      ...existing,
      ...(updated.text !== undefined ? { text: updated.text } : {}),
      ...(updated.x !== undefined ? { x: updated.x } : {}),
      ...(updated.y !== undefined ? { y: updated.y } : {}),
      ...(updated.width !== undefined ? { width: updated.width } : {}),
      ...(updated.fontSize !== undefined ? { fontSize: updated.fontSize } : {}),
      ...(updated.textPath !== undefined ? { textPath: updated.textPath } : {}),
      ...(updated.stroke !== undefined ? { stroke: updated.stroke } : {}),
      ...(updated.strokeWidth !== undefined ? { strokeWidth: updated.strokeWidth } : {}),
      ...(updated.font !== undefined ? { font: updated.font } : {}),
      ...(updated.fontStyle !== undefined ? { fontStyle: updated.fontStyle } : {}),
      ...(updated.lineHeight !== undefined ? { lineHeight: updated.lineHeight } : {}),
      ...(updated.vertical !== undefined ? { vertical: updated.vertical } : {}),
    };
  }
  if (existing.type === "frame" && updated.type === "frame") {
    const nextFrame: FrameEl = {
      ...existing,
      ...(updated.x !== undefined ? { x: updated.x } : {}),
      ...(updated.y !== undefined ? { y: updated.y } : {}),
      ...(updated.width !== undefined ? { width: updated.width } : {}),
      ...(updated.height !== undefined ? { height: updated.height } : {}),
      ...(updated.bgColor !== undefined ? { bgColor: updated.bgColor } : {}),
      ...(updated.points && updated.points.length >= 6 ? { points: [...updated.points] } : {}),
    };
    if (updated.slantPresetId === "rect" && (!updated.points || updated.points.length < 6)) {
      delete nextFrame.points;
    }
    return nextFrame;
  }
  if (existing.type === "draw" && updated.type === "draw" && updated.kind === "rect") {
    return {
      ...followMove(existing, updated),
      ...(updated.name !== undefined ? { name: updated.name } : {}),
      ...(updated.fill !== undefined ? { fill: updated.fill } : {}),
      ...(updated.gradient !== undefined ? { gradient: updated.gradient } : {}),
      ...(updated.opacity !== undefined ? { opacity: updated.opacity } : {}),
      ...(updated.points !== undefined ? { points: [...updated.points] } : {}),
    };
  }
  if (existing.type === "focusLines" && updated.type === "focusLines") {
    return {
      ...existing,
      ...(updated.stroke !== undefined ? { stroke: updated.stroke } : {}),
      ...(updated.x !== undefined ? { x: updated.x } : {}),
      ...(updated.y !== undefined ? { y: updated.y } : {}),
      ...(updated.width !== undefined ? { width: updated.width } : {}),
      ...(updated.height !== undefined ? { height: updated.height } : {}),
      ...(updated.lineCount !== undefined ? { lineCount: updated.lineCount } : {}),
      ...(updated.innerRadius !== undefined ? { innerRadius: updated.innerRadius } : {}),
      ...(updated.outerRadius !== undefined ? { outerRadius: updated.outerRadius } : {}),
      ...(updated.centerXRatio !== undefined ? { centerXRatio: updated.centerXRatio } : {}),
      ...(updated.centerYRatio !== undefined ? { centerYRatio: updated.centerYRatio } : {}),
      ...(updated.opacity !== undefined ? { opacity: updated.opacity } : {}),
    };
  }
  if (existing.type === "speedLines" && updated.type === "speedLines") {
    return {
      ...existing,
      ...(updated.stroke !== undefined ? { stroke: updated.stroke } : {}),
      ...(updated.x !== undefined ? { x: updated.x } : {}),
      ...(updated.y !== undefined ? { y: updated.y } : {}),
      ...(updated.width !== undefined ? { width: updated.width } : {}),
      ...(updated.height !== undefined ? { height: updated.height } : {}),
      ...(updated.lineCount !== undefined ? { lineCount: updated.lineCount } : {}),
      ...(updated.direction !== undefined ? { direction: updated.direction } : {}),
      ...(updated.opacity !== undefined ? { opacity: updated.opacity } : {}),
    };
  }
  return existing.type === updated.type ? followMove(existing, updated) : existing;
}

function measureContentBottomY(elements: readonly El[]): number {
  let maxBottom = 0;
  for (const el of elements) {
    if ("y" in el && typeof el.y === "number") {
      const h = "height" in el && typeof el.height === "number" ? el.height : 120;
      maxBottom = Math.max(maxBottom, el.y + h);
    } else if (el.type === "draw" && el.kind === "rect" && el.points.length >= 4) {
      maxBottom = Math.max(maxBottom, el.points[1]!, el.points[3]!);
    }
  }
  return maxBottom;
}

/**
 * 시드/편집된 `DialoguePageLike[]`를 현재 열린 Konva 2D `PageState[]`에 비파괴 병합한다.
 */
export function mergeSeededDialoguePagesIntoLiveCanvasPages(
  existingPages: readonly PageState[],
  currentPageId: string,
  incomingPages: readonly (DialoguePageLike & { readonly canvasH?: number })[],
): PageState[] {
  if (incomingPages.length === 0) return [...existingPages];
  if (existingPages.length === 0) {
    return incomingPages.map((incoming, idx) => {
      const converted = incoming.elements
        .map((el) => toKonvaElement(el, 0, new Map()))
        .filter((el): el is El => el !== null);
      const bottomY = measureContentBottomY(converted);
      return {
        id: incoming.id || `page-seed-${idx + 1}`,
        elements: converted,
        bg: "#ffffff",
        bgGrad: null,
        canvasH: Math.max(incoming.canvasH ?? 1280, bottomY + 120),
      };
    });
  }

  const existingById = new Map(existingPages.map((page) => [page.id, page]));
  const matchesExistingIds = incomingPages.some((page) => existingById.has(page.id));

  if (matchesExistingIds) {
    const incomingById = new Map(incomingPages.map((page) => [page.id, page]));
    const updatedExisting = existingPages.map((page) => {
      const match = incomingById.get(page.id);
      if (!match) return page;
      const incomingElMap = new Map(match.elements.map((el) => [el.id, el]));
      const existingIds = new Set(page.elements.map((el) => el.id));
      const patched = page.elements
        .filter((el) => {
          if (incomingElMap.has(el.id)) return true;
          const name = "name" in el && typeof el.name === "string" ? el.name : "";
          return !(el.type === "draw" && el.kind === "rect" && /^\s*여백\s*브리지/u.test(name));
        })
        .map((el) => {
          const update = incomingElMap.get(el.id);
          return update ? patchExistingElement(el, update) : el;
        });
      const newKineticByFrameId = new Map<string, El[]>();
      const appendedTail: El[] = [];
      for (const rawNew of match.elements) {
        if (existingIds.has(rawNew.id)) continue;
        const converted = toKonvaElement(rawNew, 0, new Map());
        if (!converted) continue;
        if (
          (converted.type === "focusLines" ||
            converted.type === "speedLines" ||
            (converted.type === "draw" && converted.kind === "rect")) &&
          rawNew.frameId
        ) {
          const list = newKineticByFrameId.get(rawNew.frameId) ?? [];
          list.push(converted);
          newKineticByFrameId.set(rawNew.frameId, list);
        } else {
          appendedTail.push(converted);
        }
      }
      const orderedElements: El[] = [];
      for (const el of patched) {
        orderedElements.push(el);
        if (el.type === "frame") {
          const kinetics = newKineticByFrameId.get(el.id);
          if (kinetics) {
            orderedElements.push(...kinetics);
            newKineticByFrameId.delete(el.id);
          }
        }
      }
      for (const rem of newKineticByFrameId.values()) orderedElements.push(...rem);
      orderedElements.push(...appendedTail);
      // 고치기 전부터 페이지 끝에 닿던 그림은 페이지만 한 색이나 바탕이라 세지 않는다. 그런 그림이 넘친 만큼은 도구가 정한 높이에 들어 있다.
      const sheets = new Set(page.elements.filter((el) => el.type === "image" && measureContentBottomY([el]) >= page.canvasH - 2).map(({ id }) => id));
      const bottomY = measureContentBottomY(orderedElements.filter(({ id }) => !sheets.has(id)));
      return {
        ...page,
        elements: orderedElements,
        // 페이지 안에 다 들어 있으면 늘리지 않는다. 늘리면 페이지를 덮던 바탕 아래에 빈 띠가 생긴다.
        canvasH: Math.max(page.canvasH, match.canvasH ?? 0, bottomY > page.canvasH ? bottomY + 120 : 0),
      };
    });

    const extraNewPages = incomingPages
      .filter((page) => !existingById.has(page.id))
      .map((incoming) => {
        const converted = incoming.elements
          .map((el) => toKonvaElement(el, 0, new Map()))
          .filter((el): el is El => el !== null);
        const bottomY = measureContentBottomY(converted);
        return {
          id: incoming.id,
          elements: converted,
          bg: "#ffffff",
          bgGrad: null,
          canvasH: Math.max(incoming.canvasH ?? 1280, bottomY + 120),
        };
      });

    return [...updatedExisting, ...extraNewPages];
  }

  const targetIdx = Math.max(
    0,
    existingPages.findIndex((page) => page.id === currentPageId),
  );
  const targetPage = existingPages[targetIdx]!;
  const existingElIds = new Set(targetPage.elements.map((el) => el.id));
  const firstIncoming = incomingPages[0]!;
  const existingBottomY =
    targetPage.elements.length > 0 ? measureContentBottomY(targetPage.elements) : 0;
  const yOffset = existingBottomY > 0 ? Math.max(0, existingBottomY + 48 - 120) : 0;
  const suffix = `s${Date.now().toString(36).slice(-4)}`;
  const frameIdRemap = new Map<string, string>();
  const dedupedElements = firstIncoming.elements.map((el) => {
    if (!existingElIds.has(el.id)) return el;
    const nextId = `${el.id}-${suffix}`;
    if (el.type === "frame") frameIdRemap.set(el.id, nextId);
    return { ...el, id: nextId };
  });

  const injectedFirstElements = dedupedElements
    .map((el) => toKonvaElement(el, yOffset, frameIdRemap))
    .filter((el): el is El => el !== null);

  const mergedFirstElements = [...targetPage.elements, ...injectedFirstElements];
  const mergedBottomY = measureContentBottomY(mergedFirstElements);

  const nextPages = existingPages.map((page, idx) =>
    idx === targetIdx
      ? {
          ...page,
          elements: mergedFirstElements,
          canvasH: Math.max(page.canvasH, firstIncoming.canvasH ?? 0, mergedBottomY + 120),
        }
      : page,
  );

  for (let i = 1; i < incomingPages.length; i += 1) {
    const incoming = incomingPages[i]!;
    const converted = incoming.elements
      .map((el) => toKonvaElement(el, 0, new Map()))
      .filter((el): el is El => el !== null);
    const bottomY = measureContentBottomY(converted);
    nextPages.push({
      id: existingById.has(incoming.id) ? `${incoming.id}-${suffix}` : incoming.id,
      elements: converted,
      bg: targetPage.bg || "#ffffff",
      bgGrad: targetPage.bgGrad ?? null,
      canvasH: Math.max(incoming.canvasH ?? 1280, bottomY + 120),
    });
  }

  return nextPages;
}
