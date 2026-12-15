import { resolveStudioFileImageAppend } from "../layer/studio-file-image-append";
import { studioPageCanvasWidth } from "../canvas/studio-page-canvas-size";
import { studioEditorInstanceKey } from "../workspace/editor-scope";
import { readStudioProjectDocuments, validIdentity } from "../project/project-document-reader";
import { readStudioProjectLibrary } from "../project/project-library-reader";
import { studioWorkspaceDocumentIdentity } from "../project/workspace-route";
import type { StudioDocumentLayoutRuntime } from "../studio-router/studio-document-layout-context";
import { studioLineartHandoffs } from "../generative/creative-tools/creative-lineart-handoff";
import { placeCreativeLineart, traceCreativeLineart } from "../generative/creative-tools/creative-lineart-trace";
import type { Dispatch, RefObject, SetStateAction } from "react";
import type { StudioEditorMutationTicket } from "../workspace/editor-scope";
import type { Tool } from "../workspace/editor-tool-model";
import type { El } from "../studio-element-model";
import type { PageState } from "../project/page-state";
import type { StudioWorkspaceRoute } from "../project/workspace-route";

/** 실제 세션과 같은 18개 필드 계약만 연결한다. 권한 ticket·페이지 patch·commit 결과의 의미는 그대로 유지한다. */
export interface StudioLineartEditor {
  studioAuthUserId: string | null;
  studioRoute: StudioWorkspaceRoute;
  workId: string | null;
  title: string;
  currentPageId: string;
  currentPageIdRef: RefObject<string>;
  pagesHistoryRef: RefObject<PageState[][]>;
  pagesHiRef: RefObject<number>;
  pagesHi: number;
  importWorkspaceReady: boolean;
  collaborationDocumentLocked: boolean;
  pageEditLocked: boolean;
  masterEditMode: boolean;
  captureStudioMutationTicket: () => StudioEditorMutationTicket;
  canApplyStudioMutation: (ticket: StudioEditorMutationTicket, options?: { allowDuringSave?: boolean | undefined }) => boolean;
  commit: (nextElements: El[], extraPatch?: Partial<Omit<PageState, "id" | "elements">> | undefined, targetPageId?: string | undefined) => boolean;
  setSelectedId: Dispatch<SetStateAction<string | null>>;
  setTool: (value: SetStateAction<Tool>) => void;
}
export type StudioLineartDocument = Pick<StudioDocumentLayoutRuntime,
  "documentKey" | "projectId" | "documentId" | "workId" | "draftId" | "remixId">;

export function studioLineartCurrentPage(editor: StudioLineartEditor) {
  return editor.pagesHistoryRef.current[editor.pagesHiRef.current]?.find((page) => page.id === editor.currentPageIdRef.current);
}
function registeredLocalDocument(projectId: string, documentId: string): boolean {
  try {
    const storage = globalThis.localStorage;
    return readStudioProjectLibrary(storage).projects.some((entry) => entry.id === projectId && entry.status !== "trashed")
      && readStudioProjectDocuments(storage, projectId).documents.some((entry) => entry.id === documentId && entry.status !== "trashed");
  } catch { return false; }
}

/** 로컬 원고의 workId는 null이다. 실제 라우트·등록 메타데이터·계정별 instance key가 함께 일치해야 한다. */
export function studioLineartPageBinding(editor: StudioLineartEditor, document: StudioLineartDocument | null): string | null {
  const owner = editor.studioAuthUserId; const route = editor.studioRoute;
  if (!owner || !document || route.presentation !== "editor" || document.draftId !== null || document.remixId !== null
    || route.draftId !== document.draftId || route.remixSourceWorkId !== document.remixId
    || route.workId !== editor.workId || document.workId !== editor.workId
    || route.projectId !== document.projectId || route.documentId !== document.documentId) return null;
  const { projectId, documentId, workId } = document;
  const canonical = projectId !== null && documentId !== null;
  if ((projectId === null) !== (documentId === null) || (!canonical && !workId)
    || (canonical && (!validIdentity(projectId) || !validIdentity(documentId)))
    || (workId !== null && !validIdentity(workId))) return null;
  const expectedKey = studioEditorInstanceKey({ authScopeKey: owner, workId, remixId: null,
    canonicalDocumentIdentity: canonical ? studioWorkspaceDocumentIdentity(route) : null });
  if (document.documentKey !== expectedKey
    || (workId === null && (!projectId || !documentId || !registeredLocalDocument(projectId, documentId)))) return null;
  const page = studioLineartCurrentPage(editor);
  if (!page || editor.currentPageId !== page.id || !Number.isFinite(page.canvasH) || page.canvasH <= 0) return null;
  return JSON.stringify([owner, document.documentKey, workId, projectId, documentId, page.id, studioPageCanvasWidth(page), page.canvasH]);
}

export function studioLineartEditorReady(editor: StudioLineartEditor, document: StudioLineartDocument | null): boolean {
  if (!editor.importWorkspaceReady || editor.collaborationDocumentLocked || editor.pageEditLocked || editor.masterEditMode
    || editor.pagesHi !== editor.pagesHiRef.current || !studioLineartPageBinding(editor, document)) return false;
  const ticket = editor.captureStudioMutationTicket();
  return ticket.authScopeKey === editor.studioAuthUserId && ticket.workId === editor.workId && editor.canApplyStudioMutation(ticket);
}

/** 이 전달만의 명령 어댑터. 비동기 geometry는 제안이며 문서 변경은 기존 commit 하나만 소유한다. */
export async function appendStudioCreativeLineart(input: {
  readonly id: string;
  readonly editor: () => StudioLineartEditor;
  readonly document: () => StudioLineartDocument | null;
  readonly signal: AbortSignal;
  readonly store?: typeof studioLineartHandoffs;
}): Promise<{ readonly firstId: string; readonly count: number }> {
  const { id, signal } = input; const store = input.store ?? studioLineartHandoffs;
  signal.throwIfAborted();
  const start = input.editor(); const page = studioLineartCurrentPage(start); const document = input.document();
  const binding = studioLineartPageBinding(start, document);
  const historyIndex = start.pagesHiRef.current;
  const owner = start.studioAuthUserId; const pending = store.get(id, owner);
  const ticket = start.captureStudioMutationTicket();
  if (!owner || !page || !pending || !binding || !studioLineartEditorReady(start, document)
    || ticket.authScopeKey !== owner || ticket.workId !== start.workId || !start.canApplyStudioMutation(ticket)) {
    throw new Error("원래 계정에서 편집 가능한 저장 원고와 페이지를 열어 주세요.");
  }
  const pageWidth = studioPageCanvasWidth(page);
  const lease = store.claim(id, owner, binding);
  if (!lease) throw new Error("이미 추가했거나 다른 페이지에서 시작한 전달이에요. 시작한 원고·페이지에서 확인해 주세요.");
  try {
    const result = pending.result ?? await traceCreativeLineart(pending.blob, pending.name, signal);
    signal.throwIfAborted();
    if (!store.current(lease)) throw new Error("선화 전달이 만료되거나 새 결과로 바뀌었어요. 원본 작업에서 다시 선택해 주세요.");
    store.retain(lease, result);
    const current = input.editor(); const latestPage = studioLineartCurrentPage(current); const currentDocument = input.document();
    if (!studioLineartEditorReady(current, currentDocument) || studioLineartPageBinding(current, currentDocument) !== binding || current.pagesHiRef.current !== historyIndex
      || current.studioAuthUserId !== owner || current.workId !== ticket.workId) {
      throw new Error("계정이나 원고의 편집 상태가 바뀌어 선화를 추가하지 않았어요.");
    }
    const latest = resolveStudioFileImageAppend({ ticket, currentTicket: current.captureStudioMutationTicket(),
      canApply: current.canApplyStudioMutation, originalPage: page, currentPage: latestPage,
      originalFrame: null, originalMasterMode: false, currentMasterMode: current.masterEditMode,
      currentMasterElements: [], reviewLocked: current.pageEditLocked });
    if (!latest || latestPage?.canvasH !== page.canvasH || studioPageCanvasWidth(latestPage) !== pageWidth) {
      throw new Error("페이지가 바뀌어 선화를 추가하지 않았어요. 시작한 페이지에서 다시 시도해 주세요.");
    }
    const elements = placeCreativeLineart(result, id, pending.name, pageWidth, page.canvasH);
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
