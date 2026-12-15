import "./story-native-stage-i18n";
import { translateNow as t } from "@/shared/lib/i18n";
import { appendStoryNativePages } from "./story-native-editor-pages";
import { storyDocumentContentKey } from "./story-document-validation";
import { materializeStoryNativeStagePage, recoverStoryNativeStageFromPage, storyNativeStagePageHasReceipt } from "./story-native-stage-page";
import { assertStoryNativeStageAccess, storyNativeStageReferenceOfCut } from "./story-native-stage-reference";
import { readStoryNativeStage, saveStoryNativeStage, StoryNativeStageMissingError } from "./story-native-stage-store";
import type { StoryNativeStageSnapshot } from "./story-native-stage-capture";
import type { StoryNativeStageAccess } from "./story-native-stage-reference";
import type { StoryNativeHandoff } from "./story-native-editor-handoff";
import type { PageState } from "../../project/page-state";

export interface PreparedStoryNativeStagePages {
  readonly token: string;
  readonly owner: string;
  readonly documentId: string;
  readonly contentKey: string;
  readonly captures: ReadonlyMap<string, StoryNativeStageSnapshot>;
}

/** 비동기 저장·복구를 원고 명령 전에 마친다. 기존 원고·히스토리는 여기서 변경하지 않는다. */
export async function prepareStoryNativeStagePages(handoff: StoryNativeHandoff, access: StoryNativeStageAccess, recoveryPages: readonly PageState[] = []): Promise<PreparedStoryNativeStagePages> {
  assertStoryNativeStageAccess(access);
  const captures = new Map<string, StoryNativeStageSnapshot>();
  let totalChars = 0;
  for (const cut of handoff.document.cuts) {
    const reference = storyNativeStageReferenceOfCut(cut);
    if (!reference) continue;
    const scope = { owner: handoff.owner, projectId: handoff.projectId, cutId: cut.id };
    let snapshot: StoryNativeStageSnapshot;
    try { snapshot = await readStoryNativeStage(scope, reference, access); }
    catch (cause) {
      // 저장 손상·권한 실패를 복구 성공으로 바꾸지 않는다. 없는 원본만 실제 원고에서 복구한다.
      if (!(cause instanceof StoryNativeStageMissingError)) throw cause;
      assertStoryNativeStageAccess(access);
      const candidates = recoveryPages.filter((page) => storyNativeStagePageHasReceipt(page, reference));
      if (candidates.length !== 1 || !candidates[0]) throw cause;
      snapshot = await saveStoryNativeStage(recoverStoryNativeStageFromPage(candidates[0], scope, reference), access);
    }
    assertStoryNativeStageAccess(access);
    const image = cut.generatedImage;
    if (!image || image.dataUrl !== snapshot.record.composite.dataUrl || image.width !== reference.width || image.height !== reference.height) {
      throw new Error(t("storyNativeStage.error.changedStoryImage"));
    }
    totalChars += JSON.stringify(snapshot.record).length;
    if (totalChars > 96 * 1024 * 1024) throw new RangeError(t("storyNativeStage.error.handoffSize"));
    captures.set(cut.id, snapshot);
  }
  assertStoryNativeStageAccess(access);
  return { token: handoff.token, owner: handoff.owner, documentId: handoff.documentId,
    contentKey: storyDocumentContentKey(handoff.document), captures };
}

/** 기존 editor.apply 한 번에서 호출하며 전체 페이지 계획이 실패하면 아무것도 반환하지 않는다. */
export function appendPreparedStoryNativeStagePages(current: readonly PageState[], handoff: StoryNativeHandoff, prepared: PreparedStoryNativeStagePages, canvasWidth?: number): PageState[] | null {
  if (prepared.token !== handoff.token || prepared.owner !== handoff.owner || prepared.documentId !== handoff.documentId
    || prepared.contentKey !== storyDocumentContentKey(handoff.document)) throw new Error(t("storyNativeStage.error.changedHandoff"));
  const next = appendStoryNativePages(current, handoff, canvasWidth);
  if (!next) return null;
  return next.map((page, pageIndex) => {
    if (pageIndex < current.length) return page;
    const cut = handoff.document.cuts[pageIndex - current.length];
    if (!cut) throw new Error(t("storyNativeStage.error.changedOrder"));
    const reference = storyNativeStageReferenceOfCut(cut);
    if (!reference) return page;
    const snapshot = prepared.captures.get(cut.id);
    if (!snapshot || snapshot.reference.recordHash !== reference.recordHash) throw new Error(t("storyNativeStage.error.missingPreparedReceipt"));
    return materializeStoryNativeStagePage({ page, snapshot, imageElementId: `${page.id}-image` });
  });
}
