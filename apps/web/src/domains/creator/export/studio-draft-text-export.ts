/**
 * 대사와 글을 파일로 내보낼 때의 밑그림. 그림과 같은 창으로 묻고 같은 답을 쓴다.
 *
 * 그림은 밑그림을 숨긴 것으로 넘기면 빠지지만, 대사 파일에는 숨긴 글도 담긴다. 그래서 여기서는 밑그림을 덜어 낸다.
 */
import { useMemo } from "react";

import { isStudioDraftElement } from "../layer/studio-draft-layers";
import { collectDialogueItems, type DialoguePageLike } from "../lettering/studio-dialogue-batch";
import {
  exportWithStudioDraftChoice, getStudioDraftExportChoice, STUDIO_DRAFT_EXPORT_DISMISSED,
} from "./studio-draft-export";
import { useStudioDraftExportChoice } from "./use-studio-draft-export";

const withoutDrafts = <Page extends DialoguePageLike>(page: Page): Page => {
  const elements = page.elements.filter((element) => !isStudioDraftElement(element, page.groups ?? []));
  return elements.length === page.elements.length ? page : { ...page, elements };
};

/** 지금 고른 대로 글을 읽을 페이지. */
export const studioDialoguePagesAsChosen = <Page extends DialoguePageLike>(pages: readonly Page[]): readonly Page[] =>
  (getStudioDraftExportChoice() === "exclude" ? pages.map(withoutDrafts) : pages);

/** 글을 내보내는 칸이 보여 주고 세는 페이지. 고른 것이 바뀌면 따라 바뀐다. */
export function useStudioDialoguePages<Page extends DialoguePageLike>(pages: readonly Page[] | null): readonly Page[] | null {
  const choice = useStudioDraftExportChoice();
  return useMemo(() => (pages && choice === "exclude" ? pages.map(withoutDrafts) : pages), [choice, pages]);
}

/** 글을 내보내기 직전에 읽을 페이지. 그 페이지들에 글이 든 밑그림이 보이면 먼저 묻는다. 창을 닫았으면 `null`이다. */
export async function askStudioDialoguePages<Page extends DialoguePageLike>(
  pages: readonly Page[], pageIndices: readonly number[],
): Promise<readonly Page[] | null> {
  const written = pageIndices.flatMap((index) => {
    const page = pages[index];
    if (!page) return [];
    const texts = new Set(collectDialogueItems([page]).map(({ id }) => id));
    return [{ groups: page.groups, elements: page.elements.filter(({ id }) => texts.has(id)) }];
  });
  const chosen = await exportWithStudioDraftChoice(
    written.reduce((count, page) => count + page.elements.filter((element) => isStudioDraftElement(element, page.groups ?? [])).length, 0),
    async (scope) => (scope.exclude ? pages.map(withoutDrafts) : pages), "text",
  );
  return chosen === STUDIO_DRAFT_EXPORT_DISMISSED ? null : chosen;
}
