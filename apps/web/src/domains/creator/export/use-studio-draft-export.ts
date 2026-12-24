import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";

import {
  getStudioDraftExportChoice, hideStudioDrafts, resetStudioDraftExportChoice, subscribeStudioDraftExport, type StudioDraftExportChoice, type StudioDraftExportPage,
} from "./studio-draft-export";

export const useStudioDraftExportChoice = (): StudioDraftExportChoice =>
  useSyncExternalStore(subscribeStudioDraftExport, getStudioDraftExportChoice, getStudioDraftExportChoice);

/** 다른 원고를 열면 밑그림을 다시 묻는다. 작품이 그대로여도 프로젝트 파일을 열어 페이지가 모두 바뀌면 다른 원고다. */
export function useStudioDraftChoicePerManuscript(workKey: string, pages: readonly { readonly id: string }[]): void {
  const lastPages = useRef(pages);
  useEffect(() => {
    const before = new Set(lastPages.current.map(({ id }) => id));
    lastPages.current = pages;
    if (!pages.some(({ id }) => before.has(id))) resetStudioDraftExportChoice();
  }, [pages]);
  useEffect(() => () => resetStudioDraftExportChoice(), [workKey]);
}

/** 내보내기 창이 보여 주고 세는 페이지. 빼기로 골랐으면 밑그림이 없는 모습이다. */
export function useStudioExportedPages<Page extends object>(pages: readonly Page[] | null): readonly Page[] | null {
  const choice = useStudioDraftExportChoice();
  return useMemo(
    () => (choice === "exclude" && pages ? pages.map((page) => hideStudioDrafts(page as Page & StudioDraftExportPage)) : pages),
    [choice, pages],
  );
}
