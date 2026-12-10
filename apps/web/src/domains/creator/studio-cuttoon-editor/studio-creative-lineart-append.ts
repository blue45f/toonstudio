import { resolveStudioFileImageAppend } from "../layer/studio-file-image-append";
import { CANVAS_W } from "../studio-assets";
import { studioLineartHandoffs } from "../generative/creative-tools/creative-lineart-handoff";
import { placeCreativeLineart, traceCreativeLineart } from "../generative/creative-tools/creative-lineart-trace";
import type { StudioCuttoonEditorViewSession } from "./StudioCuttoonEditorViewSession";

export type StudioLineartEditor = Pick<StudioCuttoonEditorViewSession,
  "studioAuthUserId" | "workId" | "title" | "currentPageId" | "currentPageIdRef" | "pagesHistoryRef" | "pagesHiRef" | "pagesHi"
  | "importWorkspaceReady" | "collaborationDocumentLocked" | "pageEditLocked" | "masterEditMode"
  | "captureStudioMutationTicket" | "canApplyStudioMutation" | "commit" | "setSelectedId" | "setTool">;

export function studioLineartCurrentPage(editor: StudioLineartEditor) {
  return editor.pagesHistoryRef.current[editor.pagesHiRef.current]?.find((page) => page.id === editor.currentPageIdRef.current);
}
export function studioLineartEditorReady(editor: StudioLineartEditor): boolean {
  return Boolean(editor.studioAuthUserId && editor.workId && editor.importWorkspaceReady
    && !editor.collaborationDocumentLocked && !editor.pageEditLocked && !editor.masterEditMode && studioLineartCurrentPage(editor));
}

/** 이 전달만의 명령 어댑터. 비동기 geometry는 제안이며 문서 변경은 기존 commit 하나만 소유한다. */
export async function appendStudioCreativeLineart(input: {
  readonly id: string;
  readonly editor: () => StudioLineartEditor;
  readonly documentKey: () => string | null;
  readonly signal: AbortSignal;
  readonly store?: typeof studioLineartHandoffs;
}): Promise<{ readonly firstId: string; readonly count: number }> {
  const { id, signal } = input; const store = input.store ?? studioLineartHandoffs;
  signal.throwIfAborted();
  const start = input.editor(); const page = studioLineartCurrentPage(start); const documentKey = input.documentKey();
  const historyIndex = start.pagesHiRef.current;
  const owner = start.studioAuthUserId; const pending = store.get(id, owner);
  const ticket = start.captureStudioMutationTicket();
  if (!owner || !page || !pending || !documentKey || !studioLineartEditorReady(start)
    || ticket.authScopeKey !== owner || ticket.workId !== start.workId || !start.canApplyStudioMutation(ticket)) {
    throw new Error("원래 계정에서 편집 가능한 저장 원고와 페이지를 열어 주세요.");
  }
  const binding = JSON.stringify([owner, documentKey, ticket.workId, page.id, page.canvasH]);
  const lease = store.claim(id, owner, binding);
  if (!lease) throw new Error("이미 추가했거나 다른 페이지에서 시작한 전달이에요. 시작한 원고·페이지에서 확인해 주세요.");
  try {
    const result = pending.result ?? await traceCreativeLineart(pending.blob, pending.name, signal);
    signal.throwIfAborted();
    if (!store.current(lease)) throw new Error("선화 전달이 만료되거나 새 결과로 바뀌었어요. 원본 작업에서 다시 선택해 주세요.");
    store.retain(lease, result);
    const current = input.editor(); const latestPage = studioLineartCurrentPage(current);
    if (!studioLineartEditorReady(current) || input.documentKey() !== documentKey || current.pagesHiRef.current !== historyIndex
      || current.studioAuthUserId !== owner || current.workId !== ticket.workId) {
      throw new Error("계정이나 원고의 편집 상태가 바뀌어 선화를 추가하지 않았어요.");
    }
    const latest = resolveStudioFileImageAppend({ ticket, currentTicket: current.captureStudioMutationTicket(),
      canApply: current.canApplyStudioMutation, originalPage: page, currentPage: latestPage,
      originalFrame: null, originalMasterMode: false, currentMasterMode: current.masterEditMode,
      currentMasterElements: [], reviewLocked: current.pageEditLocked });
    if (!latest || latestPage?.canvasH !== page.canvasH) throw new Error("페이지가 바뀌어 선화를 추가하지 않았어요. 시작한 페이지에서 다시 시도해 주세요.");
    const elements = placeCreativeLineart(result, id, pending.name, CANVAS_W, page.canvasH);
    const first = elements[0];
    if (!first || elements.some((element) => latest.some((existing) => existing.id === element.id))) {
      throw new Error("같은 선화가 이미 문서에 있거나 결과가 비어 있어요.");
    }
    signal.throwIfAborted();
    if (!store.current(lease)) throw new Error("선화 전달이 취소되었어요.");
    if (!current.commit([...latest, ...elements], undefined, page.id)) {
      throw new Error("선화를 문서에 추가하지 못했어요. 원본과 트레이싱 결과는 유지했어요.");
    }
    store.finish(lease);
    return { firstId: first.id, count: elements.length };
  } finally { store.release(lease); }
}
