import { synchronizeServerSessionState } from "@/domains/auth/public/session/auth-session-store";

import type { WorkDetail } from "@/platform/creator-client";

import { forgetOfflineOwnerReceipt, readOfflineOwnerReceipt } from "../../offline/studio-offline-owner-receipt";
import { rememberStudioEditableWork } from "../../offline/studio-recent-owner-work";
import type { StudioSharedDocument } from "../../workspace/shared-document-client";

interface StudioDocumentSourceSession {
  readonly workId: string | null;
  readonly authScopeKey: string | null;
  readonly signal: AbortSignal;
  readonly unavailableMessage: string;
}

/** 공개 UI의 ready와 구분해, owner가 없는 작품 소스의 익명 조회 여부만 서버 세션으로 확인한다. */
export async function verifyStudioDocumentSourceSession({
  workId, authScopeKey, signal, unavailableMessage,
}: StudioDocumentSourceSession): Promise<"current" | "identity-changed"> {
  signal.throwIfAborted();
  if (!workId || authScopeKey) return "current";
  const result = await synchronizeServerSessionState("manual");
  signal.throwIfAborted();
  if (result.status === "indeterminate") throw new Error(unavailableMessage);
  // 인증된 identity가 새로 생기면 Provider의 owner 갱신 effect가 private source를 다시 연다.
  return result.status === "authenticated" ? "identity-changed" : "current";
}

interface StudioDocumentSource {
  readonly work: {
    readonly title: string;
    readonly description: string;
    readonly tags: string[];
    readonly format: "cuttoon" | "upload";
    readonly doc: Record<string, unknown>;
  };
  readonly remixAuthorName: string;
  readonly shared: StudioSharedDocument | null;
  readonly detail: WorkDetail | null;
}

/** 소스 읽기만 선택한다. 취소·identity 전환은 null로 끝나 현재 원고를 hydrate하지 않는다. */
export async function loadStudioDocumentSource(options: StudioDocumentSourceSession & {
  readonly targetId: string;
  readonly remixId: string | null;
  readonly isCurrent: () => boolean;
}): Promise<StudioDocumentSource | null> {
  const { workId, authScopeKey, signal, targetId, remixId, isCurrent } = options;
  if (await verifyStudioDocumentSourceSession(options) === "identity-changed" || !isCurrent()) return null;
  if (workId && authScopeKey) {
    const { canEditStudioSharedDocument, getStudioSharedDocument } = await import("../../workspace/shared-document-client");
    signal.throwIfAborted();
    if (!isCurrent()) return null;
    let shared: StudioSharedDocument;
    try {
      shared = await getStudioSharedDocument(workId, signal);
    } catch (error) {
      if (!signal.aborted && isCurrent() && error instanceof Error && "status" in error
        && [401, 403, 404].some(status => status === error.status)) forgetOfflineOwnerReceipt(workId);
      throw error;
    }
    if (!isCurrent() || signal.aborted) return null;
    if (shared.role === "owner") {
      void readOfflineOwnerReceipt(workId, signal, true);
    } else {
      forgetOfflineOwnerReceipt(workId);
    }
    if (shared.status === "active" && canEditStudioSharedDocument(shared)) {
      void rememberStudioEditableWork(authScopeKey, workId, shared.role === "owner", signal).catch(() => {
        // 기기 이력이 실패해도 서버에서 확인한 원고는 그대로 연다.
      });
    }
    return { work: shared.document, remixAuthorName: "", shared, detail: null };
  }
  const { getWork } = await import("@/platform/creator-client");
  signal.throwIfAborted();
  if (!isCurrent()) return null;
  const isRemix = !workId && remixId === targetId;
  let work = isRemix ? await getWork(targetId, signal, { publicPreview: true }) : await getWork(targetId, signal);
  if (!isCurrent() || signal.aborted) return null;
  if (isRemix && Object.hasOwn(work.doc, "publicDraftRasterOnly")) {
    const { hydrateStudioPublicRasterRemix } = await import("./studio-public-raster-remix");
    work = await hydrateStudioPublicRasterRemix(work, targetId, signal);
    if (!isCurrent() || signal.aborted) return null;
  }
  return { work, remixAuthorName: work.author.name, shared: null, detail: remixId ? null : work };
}
