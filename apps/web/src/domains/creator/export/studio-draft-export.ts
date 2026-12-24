/**
 * 내보낼 때 밑그림을 함께 낼지 뺄지. 화면을 찍는 길과 원고 자료를 읽는 길이 여기서 같은 답을 본다.
 *
 * 빼는 동안에는 밑그림을 숨긴 것으로 넘긴다. 모든 형식이 숨긴 레이어를 이미 빼므로, 작가가 밑그림을 모두 숨기고
 * 내보낸 것과 같은 그림이 나간다. 원고는 바꾸지 않는다.
 */
import { isEffectivelyHidden, type LayerGroup } from "../layer/layers";
import { isStudioDraftElement, STUDIO_EMPTY_LAYER_SRC, type StudioDraftCandidate } from "../layer/studio-draft-layers";
import { chooseStudioAction, type StudioDestructiveActionRequest } from "../workspace/destructive-action-preview";

import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

/** `ask`면 밑그림이 처음 나가려 할 때 한 번 묻고, 그 답을 이 원고를 닫을 때까지 쓴다. */
export type StudioDraftExportChoice = "ask" | "include" | "exclude";

export interface StudioDraftExportPage {
  readonly elements: readonly (StudioDraftCandidate & { readonly id: string; readonly hidden?: boolean; readonly src?: string })[];
  readonly groups?: readonly LayerGroup[];
}

let choice: StudioDraftExportChoice = "ask";
/** 밑그림을 빼고 내보내는 중인 작업 수. */
let excluding = 0;
const listeners = new Set<() => void>();
const announce = (): void => { for (const listener of listeners) listener(); };

export function subscribeStudioDraftExport(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export const getStudioDraftExportChoice = (): StudioDraftExportChoice => choice;
export const isExcludingStudioDrafts = (): boolean => excluding > 0;

export function setStudioDraftExportChoice(next: StudioDraftExportChoice): void {
  if (choice === next) return;
  choice = next;
  announce();
}

/** 보이는 밑그림. 레이어 템플릿을 펼치고 아직 그리지 않은 자리는 보이는 것이 없으므로 세지 않는다. */
export function visibleStudioDraftIds({ elements, groups = [] }: StudioDraftExportPage): readonly string[] {
  return elements.flatMap((element) =>
    (element.src !== STUDIO_EMPTY_LAYER_SRC && isStudioDraftElement(element, groups) && !isEffectivelyHidden(element, groups) ? [element.id] : []));
}

export const countVisibleStudioDrafts = (pages: readonly StudioDraftExportPage[]): number =>
  pages.reduce((total, page) => total + visibleStudioDraftIds(page).length, 0);

/** 화면을 찍어 나가는 페이지에 보이는 밑그림 수. 전체 페이지 공통 요소는 그것을 쓰는 페이지가 있을 때만 센다. */
export const countDrawnStudioDrafts = (
  pages: readonly (StudioDraftExportPage & { readonly hideMaster?: boolean })[], masterElements: StudioDraftExportPage["elements"],
): number => countVisibleStudioDrafts(pages.some(({ hideMaster }) => !hideMaster) ? [{ elements: masterElements }, ...pages] : pages);

/** 보이는 밑그림을 숨긴 것으로 적은 사본. 밑그림이 없으면 받은 것 그대로다. */
export function hideStudioDrafts<Page extends StudioDraftExportPage>(page: Page): Page {
  const drafts = new Set(visibleStudioDraftIds(page));
  if (drafts.size === 0) return page;
  return { ...page, elements: page.elements.map((element) => (drafts.has(element.id) ? { ...element, hidden: true } : element)) };
}

/** 내보내기가 읽을 페이지. 밑그림을 빼는 중이 아니면 받은 것 그대로다. */
export const studioExportedPage = <Page extends StudioDraftExportPage>(page: Page): Page => (isExcludingStudioDrafts() ? hideStudioDrafts(page) : page);

/** `text`는 글만 담는 파일, `publish`는 게시, `live`는 이미 공개된 공동 작품의 저장이다. 뒤의 둘은 독자에게 바로 보인다. */
export type StudioDraftExportPurpose = "export" | "text" | "publish" | "live";

function draftExportRequest(count: number, purpose: StudioDraftExportPurpose): StudioDestructiveActionRequest & { readonly dismissLabel: string } {
  const text = (ko: string, en: string) => translateBilingualPair("studio.draftExport", ko, en);
  const words = {
    export: () => ({
      intro: text(
        "빼고 내보내면 밑그림을 모두 숨긴 것과 같은 그림이 나가요. 고른 대로 계속 내보내고, 내보내기 창에서 바꿀 수 있어요.",
        "If you leave them out, you get the same picture as with every draft hidden. We'll keep using your choice; change it in the export window.",
      ),
      confirmLabel: text("밑그림 빼고 내보내기", "Export without drafts"),
      cancelLabel: text("밑그림과 함께 내보내기", "Export with drafts"),
      dismissLabel: text("내보내지 않기", "Don't export"),
    }),
    text: () => ({
      ...words.export(),
      intro: text(
        "빼고 내보내면 밑그림에 적은 글이 파일에 들어가지 않아요. 고른 대로 계속 내보내고, 내보내기 창에서 바꿀 수 있어요.",
        "If you leave them out, text written in drafts stays out of the file. We'll keep using your choice; change it in the export window.",
      ),
    }),
    publish: () => ({
      intro: text(
        "빼고 게시하면 밑그림을 모두 숨긴 것과 같은 그림이 독자에게 보여요.",
        "If you leave them out, readers see the same picture as with every draft hidden.",
      ),
      confirmLabel: text("밑그림 빼고 게시하기", "Publish without drafts"),
      cancelLabel: text("밑그림과 함께 게시하기", "Publish with drafts"),
      dismissLabel: text("게시하지 않기", "Don't publish"),
    }),
    live: () => ({
      intro: text(
        "이미 공개된 작품이라 저장하면 독자에게 바로 보여요. 빼고 저장하면 밑그림을 모두 숨긴 것과 같은 그림이 보이고, 원고에는 밑그림이 그대로 있어요.",
        "This work is already public, so readers see what you save right away. If you leave them out, they see the same picture as with every draft hidden; your page keeps them.",
      ),
      confirmLabel: text("밑그림 빼고 저장하기", "Save without drafts"),
      cancelLabel: text("밑그림과 함께 저장하기", "Save with drafts"),
      dismissLabel: text("저장하지 않기", "Don't save"),
    }),
  };
  return {
    id: `studio.drafts.${purpose}`,
    title: text("보이는 밑그림이 {count}개 있어요", "Drafts are visible ({count})").replace("{count}", String(count)),
    losses: [],
    reversibility: "document-untouched",
    ...words[purpose](),
  };
}

async function leaveStudioDraftsOut<Result>(run: () => Promise<Result>): Promise<Result> {
  excluding += 1;
  announce();
  try {
    return await run();
  } finally {
    excluding -= 1;
    announce();
  }
}

/** 묻지 않고 이미 고른 대로 한다. 물음보다 위에 뜨는 창에서 쓰며, 그 창이 밑그림이 나가는지 알린다. */
export const exportAsStudioDraftChoice = <Result>(run: () => Promise<Result>): Promise<Result> =>
  (choice === "exclude" ? leaveStudioDraftsOut(run) : run());

/** 고르지 않고 창을 닫았다는 답. 아무것도 내보내지 않았고 다음에 다시 묻는다. */
export const STUDIO_DRAFT_EXPORT_DISMISSED: unique symbol = Symbol("studio-draft-export-dismissed");

/**
 * 나갈 밑그림이 있으면 작가가 고른 대로 내보낸다. 아직 고르지 않았으면 먼저 묻는다.
 * 독자에게 바로 보이는 게시와 공개된 작품의 저장은 내보낼 때 고른 것을 따르지 않고 매번 묻는다.
 */
export async function exportWithStudioDraftChoice<Result>(
  draftCount: number, run: () => Promise<Result>, purpose: StudioDraftExportPurpose = "export",
): Promise<Result | typeof STUDIO_DRAFT_EXPORT_DISMISSED> {
  if (draftCount === 0) return run();
  const readersSeeIt = purpose === "publish" || purpose === "live";
  let excludes = choice === "exclude";
  if (readersSeeIt || choice === "ask") {
    const answer = await chooseStudioAction(draftExportRequest(draftCount, purpose));
    if (answer === null) return STUDIO_DRAFT_EXPORT_DISMISSED;
    excludes = answer === "confirm";
    if (!readersSeeIt) setStudioDraftExportChoice(excludes ? "exclude" : "include");
  }
  return excludes ? leaveStudioDraftsOut(run) : run();
}
