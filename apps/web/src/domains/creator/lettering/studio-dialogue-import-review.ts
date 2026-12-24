/**
 * 대사 파일을 넣기 전에 원고의 어떤 글이 바뀌는지 미리 셈한다.
 *
 * 파일의 글은 말풍선에 있던 글을 대신한다. 번역본을 넣으면 원래 말이 원고에서 사라지므로,
 * 실제로 넣을 때와 같은 함수로 먼저 셈해 보여 주고 작가에게 묻는다.
 */
import { collectDialogueItems, type DialoguePageLike } from "./studio-dialogue-batch";
import {
  applyStudioDialogueInterchangeToPages,
  type StudioDialogueImportMatchMode,
  type StudioDialogueInterchangeDocument,
  type StudioDialogueInterchangeResult,
} from "./studio-dialogue-interchange";

export interface PendingDialogueImport {
  readonly fileName: string;
  readonly parsed: StudioDialogueInterchangeResult;
}

export interface DialogueImportRewrite {
  readonly pageId: string;
  readonly elementId: string;
  readonly pageNumber: number;
  readonly before: string;
  readonly after: string;
}

export interface DialogueImportReview {
  /** 이미 있던 글이 다른 글로 바뀌는 자리(읽는 순서). */
  readonly rewrites: readonly DialogueImportRewrite[];
  /** 비어 있던 말풍선에 새로 들어가는 글. 잃는 것이 없어 묻지 않는다. */
  readonly filled: number;
  readonly locked: number;
  readonly missing: number;
}

export function reviewDialogueImport(
  pages: readonly DialoguePageLike[],
  document: StudioDialogueInterchangeDocument,
  mode: StudioDialogueImportMatchMode,
): DialogueImportReview {
  const result = applyStudioDialogueInterchangeToPages(pages, document, mode);
  // 글만 바뀌므로 읽는 순서는 그대로다. 다른 페이지에 같은 id가 있어도 섞이지 않게 자리로 견준다.
  const next = collectDialogueItems(result.pages);
  const rewrites: DialogueImportRewrite[] = [];
  let filled = 0;
  collectDialogueItems(pages).forEach((item, index) => {
    const after = next[index]?.text;
    if (after === undefined || after === item.text) return;
    if (item.text.trim() === "") {
      filled += 1;
      return;
    }
    rewrites.push({
      pageId: item.pageId,
      elementId: item.id,
      pageNumber: item.pageIndex + 1,
      before: item.text,
      after,
    });
  });
  return { rewrites, filled, locked: result.locked, missing: result.missing };
}
