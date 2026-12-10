import { isStoredStoryCover, readStoryCover } from "./story-workspace-cover";
import { assertStoryWorkspaceBudget, serializeStoryWorkspaceBackup, type StoryWorkspaceDocument } from "./story-workspace-document";

/** 서버 표지도 실제 이미지로 넣어 백업을 다른 문서에서 열 수 있게 한다. */
export async function createPortableStoryBackup(document: StoryWorkspaceDocument, canContinue: () => boolean): Promise<string | null> {
  if (!canContinue()) return null;
  let portable = document;
  if (document.cover?.kind === "stored") {
    if (!isStoredStoryCover(document.cover.source, document.cover.workId)) throw new Error("백업할 표지의 서버 연결을 확인하지 못했습니다.");
    const response = await fetch(document.cover.source, { credentials: "same-origin" });
    if (!canContinue()) return null;
    if (!response.ok) throw new Error("서버 표지를 내려받지 못해 완전한 백업을 만들지 않았습니다. 다시 시도해 주세요.");
    const blob = await response.blob();
    if (!canContinue()) return null;
    const cover = await readStoryCover(new File([blob], "story-cover", { type: blob.type }));
    if (!canContinue()) return null;
    portable = { ...document, cover: { ...cover, altText: document.cover.altText } };
  }
  assertStoryWorkspaceBudget(portable);
  return serializeStoryWorkspaceBackup(portable);
}
