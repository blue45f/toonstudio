/**
 * 스토리 에디터·5-Lens 콘티 시드(`DialoguePageLike[]`)를 실제 열린 Konva 2D `PageState[]`로
 * 비파괴 병합·변환하는 순수 어댑터(실행취소 히스토리 `commitPages`와 100% 호환).
 */
import type { DialogueElementLike, DialoguePageLike } from "../lettering/studio-dialogue-batch";
import type { BubbleVariant } from "../studio-assets";
import type { BubbleEl, El, FrameEl, TextEl } from "../studio-element-model";
import type { PageState } from "../studio-page-state";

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

function toKonvaElement(el: DialogueElementLike, yOffset: number, frameIdRemap: ReadonlyMap<string, string>): El | null {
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
      bg: "#ffffff",
      stroke: "#111111",
      strokeWidth: 4,
      ...(el.name ? { name: el.name } : {}),
      ...(el.hidden !== undefined ? { hidden: el.hidden } : {}),
      ...(el.locked !== undefined ? { locked: el.locked } : {}),
    };
    return frame;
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

function patchExistingElement(existing: El, updated: DialogueElementLike): El {
  if (existing.type === "bubble" && updated.type === "bubble") {
    return {
      ...existing,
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
    };
  }
  if (existing.type === "text" && updated.type === "text") {
    return {
      ...existing,
      ...(updated.text !== undefined ? { text: updated.text } : {}),
      ...(updated.x !== undefined ? { x: updated.x } : {}),
      ...(updated.y !== undefined ? { y: updated.y } : {}),
      ...(updated.width !== undefined ? { width: updated.width } : {}),
      ...(updated.fontSize !== undefined ? { fontSize: updated.fontSize } : {}),
      ...(updated.lineHeight !== undefined ? { lineHeight: updated.lineHeight } : {}),
      ...(updated.vertical !== undefined ? { vertical: updated.vertical } : {}),
    };
  }
  return existing;
}

function measureContentBottomY(elements: readonly El[]): number {
  let maxBottom = 0;
  for (const el of elements) {
    if ("y" in el && typeof el.y === "number") {
      const h = "height" in el && typeof el.height === "number" ? el.height : 120;
      maxBottom = Math.max(maxBottom, el.y + h);
    }
  }
  return maxBottom;
}

/**
 * 시드/편집된 `DialoguePageLike[]`를 현재 열린 Konva 2D `PageState[]`에 비파괴 병합한다.
 * - 기존 페이지 ID와 일치하는 항목: 배경·작화 레이어를 보존한 채 대사·말풍선·신규 시드 요소만 패치/추가
 * - 신규 콘티 시드 페이지: 현재 활성 페이지의 기존 레이어 아래(또는 빈 페이지 상단)에 프레임·다중 꼬리 말풍선 삽입 후
 *   초과 시드 페이지는 새 페이지로 이어 붙인다.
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
      const patched = page.elements.map((el) => {
        const update = incomingElMap.get(el.id);
        return update ? patchExistingElement(el, update) : el;
      });
      const appended = match.elements
        .filter((el) => !existingIds.has(el.id))
        .map((el) => toKonvaElement(el, 0, new Map()))
        .filter((el): el is El => el !== null);
      const nextElements = appended.length > 0 ? [...patched, ...appended] : patched;
      const bottomY = measureContentBottomY(nextElements);
      return {
        ...page,
        elements: nextElements,
        canvasH: Math.max(page.canvasH, match.canvasH ?? 0, bottomY + 120),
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

  // 새 콘티 시드 페이지들을 현재 활성 페이지에 비파괴 주입 (기존 작화·프레임 보존)
  const targetIdx = Math.max(
    0,
    existingPages.findIndex((page) => page.id === currentPageId),
  );
  const targetPage = existingPages[targetIdx]!;
  const existingElIds = new Set(targetPage.elements.map((el) => el.id));
  const firstIncoming = incomingPages[0]!;
  const existingBottomY = targetPage.elements.length > 0 ? measureContentBottomY(targetPage.elements) : 0;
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
