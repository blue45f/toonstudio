import type { El } from "../studio-element-model";
import type { PageState } from "../project/page-state";
import { insertBlankPageAt } from "../workspace/pages";
import type { ScenarioPreviewItem } from "../workspace/scenario-layout";
import type { StudioTextAiProvenance } from "./studio-ai-response-parsing";
import { buildStudioComicCoverTextElements } from "./studio-comic-cover-text";

export interface StudioComicSourcePage {
  readonly sourcePage: number | null;
  readonly indexes: readonly number[];
}

/** 연속한 원문 페이지만 묶는다. 다른 원고를 뒤에 붙여 같은 번호가 다시 나와도 합치지 않는다. */
export function groupStudioComicSourcePages(items: readonly ScenarioPreviewItem[]): StudioComicSourcePage[] {
  const groups: { sourcePage: number | null; indexes: number[] }[] = [];
  for (const [index, item] of items.entries()) {
    const sourcePage = item.sourceScript?.page ?? null;
    const last = groups.at(-1);
    if (last && last.sourcePage === sourcePage) last.indexes.push(index);
    else groups.push({ sourcePage, indexes: [index] });
  }
  return groups;
}

/** 기존 적용과 같은 네이티브 프레임·말풍선·표지 글자를 만든다. */
export function buildStudioComicNativeElements(
  items: readonly ScenarioPreviewItem[], allocateId: () => string, textAiProvenance?: StudioTextAiProvenance | null,
): El[] {
  const elements: El[] = [];
  for (const item of items) {
    elements.push({
      id: allocateId(), type: "frame", ...item.frame,
      storyBeat: { type: item.beatType, summary: item.summary,
        ...(item.continuity ? { continuity: item.continuity } : {}),
        ...(textAiProvenance ? { textAiProvenance } : {}),
      },
      ...(item.imageProvenance ? { aiProvenance: item.imageProvenance } : {}),
      ...(item.imageDataUrl ? { bg: item.imageDataUrl } : {}),
    });
    elements.push(...item.bubbles.map(bubble => ({ id: allocateId(), ...bubble })));
    elements.push(...buildStudioComicCoverTextElements(item, allocateId));
  }
  return elements;
}

/** 호출자는 반환한 pages를 한 번의 commitPages로 적용한다. 기존 페이지와 원고는 바꾸지 않는다. */
export function planStudioComicNativePageInsertion(input: {
  readonly pages: readonly PageState[];
  readonly afterPageId: string;
  readonly items: readonly ScenarioPreviewItem[];
  readonly nextCanvasH: number;
  readonly allocateId: () => string;
  readonly textAiProvenance?: StudioTextAiProvenance | null;
}): { readonly pages: PageState[]; readonly firstPageId: string; readonly insertedPageIds: readonly string[] } {
  const afterIndex = input.pages.findIndex(page => page.id === input.afterPageId);
  if (afterIndex < 0 || !input.items.length) throw Error("원고를 추가할 페이지와 컷을 다시 확인해 주세요.");
  const groups = groupStudioComicSourcePages(input.items);
  let pages = [...input.pages];
  const insertedPageIds: string[] = [];
  for (const [groupIndex, group] of groups.entries()) {
    const selected = input.items.filter((_item, index) => group.indexes.includes(index));
    const offset = groups.length === 1 ? 0 : 24 - Math.min(...selected.map(item => item.frame.y));
    const translated = selected.map(item => ({ ...item, frame: { ...item.frame, y: item.frame.y + offset },
      bubbles: item.bubbles.map(bubble => ({ ...bubble, y: bubble.y + offset })),
    }));
    const canvasH = groups.length === 1 ? Math.max(1080, input.nextCanvasH)
      : Math.max(1080, ...translated.map(item => item.frame.y + item.frame.height + 24));
    if (!Number.isFinite(canvasH) || translated.some(item => Object.values(item.frame).some(value => !Number.isFinite(value))))
      throw Error("원고의 컷 배치를 확인할 수 없어요. 기존 페이지는 유지했어요.");
    const insertionIndex = afterIndex + groupIndex + 1;
    pages = insertBlankPageAt(pages, insertionIndex, input.allocateId, canvasH, input.pages[afterIndex]?.canvasW);
    const inserted = pages[insertionIndex];
    if (!inserted) throw Error("새 원고 페이지를 준비하지 못했어요.");
    const elements = buildStudioComicNativeElements(translated, input.allocateId, input.textAiProvenance);
    pages = pages.map(page => page.id === inserted.id ? { ...page, elements, canvasH,
      ...(group.sourcePage === null ? {} : { name: `${group.sourcePage}페이지 원고` }),
    } : page);
    insertedPageIds.push(inserted.id);
  }
  const firstPageId = insertedPageIds[0];
  if (!firstPageId) throw Error("추가할 원고 페이지가 없어요.");
  return { pages, firstPageId, insertedPageIds };
}
