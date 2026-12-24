/**
 * 내보낼 때 밑그림을 함께 낼지 뺄지. 화면을 찍는 길과 원고 자료를 읽는 길이 여기서 같은 답을 본다.
 *
 * 빼는 동안에는 밑그림을 숨긴 것으로 넘긴다. 모든 형식이 숨긴 레이어를 이미 빼므로, 작가가 밑그림을 모두 숨기고
 * 내보낸 것과 같은 그림이 나간다. 원고는 바꾸지 않는다.
 */
import { isEffectivelyHidden, type LayerGroup } from "../layer/layers";
import { isStudioDraftElement, STUDIO_EMPTY_LAYER_SRC, type StudioDraftCandidate } from "../layer/studio-draft-layers";
import { chooseStudioAction, confirmStudioDestructiveAction, type StudioDestructiveActionRequest } from "../workspace/destructive-action-preview";

import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

/** `ask`면 밑그림이 처음 나가려 할 때 한 번 묻고, 그 답을 이 원고를 닫을 때까지 쓴다. */
export type StudioDraftExportChoice = "ask" | "include" | "exclude";

export interface StudioDraftExportPage {
  readonly elements: readonly (StudioDraftCandidate & { readonly id: string; readonly hidden?: boolean; readonly src?: string })[];
  readonly groups?: readonly LayerGroup[];
}

let choice: StudioDraftExportChoice = "ask";
let manuscriptEpoch = 0;
/** 같은 캔버스를 다른 내보내기와 동시에 바꾸지 않도록 한 작업이 소유한다. */
export interface StudioDraftExportScope { readonly exclude: boolean }
let activeScope: StudioDraftExportScope | null = null;
const listeners = new Set<() => void>();
const announce = (): void => { for (const listener of listeners) listener(); };

export function subscribeStudioDraftExport(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export const getStudioDraftExportChoice = (): StudioDraftExportChoice => choice;
export const isExcludingStudioDrafts = (): boolean => activeScope?.exclude === true;
export const isStudioDraftExportInProgress = (): boolean => activeScope !== null;
const busyError = () => new DOMException(translateBilingualPair("studio.draftExport", "다른 내보내기가 끝난 뒤 다시 시도해 주세요.", "Try again after the other export finishes."), "AbortError");

/** 캡처는 자신이 시작한 작업의 토큰만 사용할 수 있다. */
export function assertStudioDraftExportScope(scope?: StudioDraftExportScope): void {
  if (activeScope !== (scope ?? null)) throw busyError();
}

/** 직접 호출하는 캡처(AI·검토 등)도 같은 캔버스의 사용권을 갖고, 이미 가진 작업은 그 권한으로 이어 간다. */
export async function withStudioDraftExportScope<Result>(
  scope: StudioDraftExportScope | undefined, run: (owned: StudioDraftExportScope) => Promise<Result>,
): Promise<Result> {
  assertStudioDraftExportScope(scope);
  if (scope) return run(scope);
  const owned = { exclude: false };
  activeScope = owned;
  try { return await run(owned); } finally { activeScope = null; announce(); }
}

export function setStudioDraftExportChoice(next: StudioDraftExportChoice): void {
  if (choice === next) return;
  choice = next;
  announce();
}

/** 작품/원고가 바뀌면 이전 물음의 답은 새 원고에 쓰지 않는다. */
export function resetStudioDraftExportChoice(): void {
  manuscriptEpoch += 1;
  setStudioDraftExportChoice("ask");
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

/** 게시 원본의 자료는 숨겨진 밑그림과 마스터까지 공개될 수 있어 모두 세어야 한다. */
export const countStudioPublicationDrafts = (
  pages: readonly StudioDraftExportPage[], masterElements: StudioDraftExportPage["elements"],
): number => [...pages, { elements: masterElements }].reduce((total, page) =>
  total + page.elements.filter((element) => isStudioDraftElement(element, page.groups ?? [])).length, 0);

/** 보이는 밑그림을 숨긴 것으로 적은 사본. 밑그림이 없으면 받은 것 그대로다. */
export function hideStudioDrafts<Page extends StudioDraftExportPage>(page: Page): Page {
  const drafts = new Set(visibleStudioDraftIds(page));
  if (drafts.size === 0) return page;
  return { ...page, elements: page.elements.map((element) => (drafts.has(element.id) ? { ...element, hidden: true } : element)) };
}

/** 내보내기가 읽을 페이지. 밑그림을 빼는 중이 아니면 받은 것 그대로다. */
export const studioExportedPage = <Page extends StudioDraftExportPage>(page: Page): Page => (isExcludingStudioDrafts() ? hideStudioDrafts(page) : page);

/** `text`는 글만 담는 파일, `publish`는 게시, `live`는 이미 공개된 공동 작품의 저장이다. 뒤의 둘은 독자에게 바로 보인다. */
export type StudioDraftExportPurpose = "export" | "text" | "publish" | "live" | "handoff";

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
        "빼고 게시하면 밑그림을 숨긴 그림만 독자에게 보이고 밑그림 원본 자료도 공개되지 않아요. 함께 게시하면 숨긴 밑그림의 자료도 공개될 수 있어요.",
        "Publishing without drafts hides them in the reader image and keeps their source data private. Publishing with drafts may also expose hidden draft data.",
      ),
      confirmLabel: text("밑그림 빼고 게시하기", "Publish without drafts"),
      cancelLabel: text("밑그림과 함께 게시하기", "Publish with drafts"),
      dismissLabel: text("게시하지 않기", "Don't publish"),
    }),
    handoff: () => ({
      ...words.publish(),
      intro: text(
        "밑그림을 빼면 게시된 원고와 공개 리믹스에는 선택한 그림만 전달하고 편집 원본은 공개하지 않아요. 내 원고와 팀 원고는 그대로 남아요. 함께 게시하면 원본 자료도 공개될 수 있어요.",
        "Without drafts, only the selected rendered images are published and available for public remix; your private and team manuscript is kept. Publishing with drafts may also expose source data.",
      ),
    }),
    live: () => ({
      intro: text(
        "이미 공개된 작품이라 저장하면 독자에게 바로 보여요. 빼고 저장하면 밑그림 그림과 원본 자료는 공개되지 않고 원고에는 그대로 남아요. 함께 저장하면 숨긴 밑그림의 자료도 공개될 수 있어요.",
        "This work is already public, so readers see what you save right away. Saving without drafts keeps their images and source data private; your manuscript keeps them. Saving with drafts may also expose hidden draft data.",
      ),
      confirmLabel: text("밑그림 빼고 저장하기", "Save without drafts"),
      cancelLabel: text("밑그림과 함께 저장하기", "Save with drafts"),
      dismissLabel: text("저장하지 않기", "Don't save"),
    }),
  };
  return {
    id: `studio.drafts.${purpose}`,
    title: (purpose === "text"
      ? text("글이 든 밑그림이 {count}개 있어요", "Drafts with text ({count})")
      : purpose === "handoff" && count === 0
        ? text("어떤 자료를 게시할까요?", "What should be published?")
      : purpose === "publish" || purpose === "live" || purpose === "handoff"
        ? text("원고에 밑그림이 {count}개 있어요", "Drafts in manuscript ({count})")
        : text("보이는 밑그림이 {count}개 있어요", "Drafts are visible ({count})")).replace("{count}", String(count)),
    losses: [],
    reversibility: "document-untouched",
    ...words[purpose](),
  };
}

/** 묻지 않고 이미 고른 대로 한다. 직접 호출하는 캡처도 별도 소유권과 겹치지 않는다. */
export function withStudioDraftProjectionChoice<Result>(decision: "include" | "exclude", run: (scope: StudioDraftExportScope) => Promise<Result>): Promise<Result> {
  return withStudioDraftExportScope(undefined, async (scope) => {
    (scope as { exclude: boolean }).exclude = decision === "exclude";
    announce();
    return run(scope);
  });
}

export const exportAsStudioDraftChoice = <Result>(run: (scope: StudioDraftExportScope) => Promise<Result>): Promise<Result> =>
  withStudioDraftProjectionChoice(choice === "exclude" ? "exclude" : "include", run);

/** 고르지 않고 창을 닫았다는 답. 아무것도 내보내지 않았고 다음에 다시 묻는다. */
export const STUDIO_DRAFT_EXPORT_DISMISSED: unique symbol = Symbol("studio-draft-export-dismissed");

/**
 * 나갈 밑그림이 있으면 작가가 고른 대로 내보낸다. 아직 고르지 않았으면 먼저 묻는다.
 * 독자에게 바로 보이는 게시와 공개된 작품의 저장은 내보낼 때 고른 것을 따르지 않고 매번 묻는다.
 */
export async function exportWithStudioDraftChoice<Result>(
  draftCount: number, run: (scope: StudioDraftExportScope) => Promise<Result>, purpose: StudioDraftExportPurpose = "export",
  ownerRequiredChoice?: "include" | "exclude",
): Promise<Result | typeof STUDIO_DRAFT_EXPORT_DISMISSED> {
  if (activeScope) throw busyError();
  const epoch = manuscriptEpoch;
  return withStudioDraftExportScope(undefined, async (scope) => {
    const readersSeeIt = purpose === "publish" || purpose === "live" || purpose === "handoff";
    let excludes = choice === "exclude";
    if (ownerRequiredChoice) {
      const { dismissLabel: _, ...request } = draftExportRequest(draftCount, "live");
      const approved = await confirmStudioDestructiveAction({
        ...request,
        intro: ownerRequiredChoice === "exclude"
          ? translateBilingualPair("studio.draftExport", "작품 소유자가 밑그림 원본을 공개하지 않도록 정했어요. 그 상태로 저장하며 포함 변경은 소유자에게 요청하세요.", "The owner chose to keep draft source data private. Save with that choice; ask the owner to change it.")
          : translateBilingualPair("studio.draftExport", "작품 소유자가 밑그림 원본을 함께 공개하도록 정했어요. 그 상태로 저장하며 제외 변경은 소유자에게 요청하세요.", "The owner chose to publish with draft source data. Save with that choice; ask the owner to change it."),
        confirmLabel: ownerRequiredChoice === "exclude" ? request.confirmLabel : request.cancelLabel,
        cancelLabel: translateBilingualPair("studio.draftExport", "저장하지 않기", "Don't save"),
      });
      if (!approved || epoch !== manuscriptEpoch) return STUDIO_DRAFT_EXPORT_DISMISSED;
      excludes = ownerRequiredChoice === "exclude";
    } else if (purpose === "handoff" || (draftCount > 0 && (readersSeeIt || choice === "ask"))) {
      const answer = await chooseStudioAction(draftExportRequest(draftCount, purpose));
      if (answer === null || epoch !== manuscriptEpoch) return STUDIO_DRAFT_EXPORT_DISMISSED;
      excludes = answer === "confirm";
      if (!readersSeeIt) setStudioDraftExportChoice(excludes ? "exclude" : "include");
    }
    (scope as { exclude: boolean }).exclude = (ownerRequiredChoice !== undefined || purpose === "handoff" || draftCount > 0) && excludes;
    announce();
    return run(scope);
  });
}
