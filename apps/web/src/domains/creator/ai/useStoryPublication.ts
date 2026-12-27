import { useCallback, useEffect, useRef, useState } from "react";

import { creatorWorkHref } from "../publishing/showcase-links";
import {
  assertOwnedStoryWork, loadStoryRemix, saveStoryDraft, storyCloudBinding, storyDocumentFromWork,
  storyPublicationInputKey, storyPublicWorkHref,
} from "./story-workspace-publication";
import { storyServerWorkspaceId, storyWorkspaceStorageKey } from "./story-workspace-document";
import { preserveStoryServerCache, type StoryServerCache } from "./story-workspace-cloud-cache";
import { captureStudioComicAuthScope, studioComicAuthScopeIsCurrent } from "./studio-comic-auth-scope";
import type { useStoryWorkspace } from "./useStoryWorkspace";

import type { WorkDetail } from "@/platform/creator-client";

export interface StorySavedWork { readonly id: string; readonly revision: number }
type WorkspaceState = Pick<ReturnType<typeof useStoryWorkspace>, "document" | "documentGeneration" | "key" | "loading"
  | "blocked" | "needsChoice" | "receipt" | "update" | "replaceDocument" | "saveNow"
  | "getDocument" | "getDocumentGeneration" | "canReplaceInitialDocument">;
interface StoryPublicationOptions {
  readonly workspace: WorkspaceState;
  readonly actorId: string | null;
  readonly authReady: boolean;
  readonly workId?: string;
  readonly remixWorkId?: string;
  readonly onWorkSaved?: (work: StorySavedWork) => void;
}

/** 서버 응답을 권한의 근거로 삼고 계정·문서·백업 교체 뒤의 후속 쓰기를 차단한다. */
export function useStoryPublication(options: StoryPublicationOptions) {
  const { workspace, actorId, authReady, workId, remixWorkId } = options;
  const identity = JSON.stringify([actorId, authReady, workId, remixWorkId, workspace.document.id, workspace.documentGeneration]);
  const storageReady = !workspace.key || !workspace.loading && workspace.receipt !== null;
  const storageBlocked = workspace.blocked || workspace.needsChoice;
  const latest = useRef(options);
  latest.current = options;
  const lifetime = useRef({ active: true, identity, epoch: 0 });
  if (lifetime.current.identity !== identity) {
    lifetime.current.identity = identity;
    lifetime.current.epoch += 1;
  }
  const controllers = useRef(new Map<AbortController, number>());
  const running = useRef<{ token: symbol; epoch: number } | null>(null);
  const serverCache = useRef<StoryServerCache | null>(null);
  const cacheIdentity = useRef(identity);
  if (cacheIdentity.current !== identity) { cacheIdentity.current = identity; serverCache.current = null; }
  const [busy, setBusy] = useState(false);
  const [entryState, setEntryState] = useState<"loading" | "ready" | "blocked">(workId || remixWorkId ? "loading" : "ready");
  const [entryError, setEntryError] = useState("");
  const [retry, setRetry] = useState(0);
  const [noticeState, setNoticeState] = useState<{ identity: string; error: boolean; text: string } | null>(null);
  const setNotice = useCallback((notice: { error: boolean; text: string } | null) => {
    setNoticeState(notice ? { ...notice, identity: lifetime.current.identity } : null);
  }, []);
  const [publicLink, setPublicLink] = useState<{ workId: string; href: string } | null>(null);
  const [remixPreview, setRemixPreview] = useState<{ identity: string; work: WorkDetail } | null>(null);
  useEffect(() => {
    const activeLifetime = lifetime.current, activeControllers = controllers.current;
    activeLifetime.active = true;
    return () => {
      activeLifetime.active = false; activeLifetime.epoch += 1;
      for (const controller of activeControllers.keys()) controller.abort();
      activeControllers.clear();
      running.current = null;
    };
  }, []);
  const capture = useCallback(() => {
    const epoch = lifetime.current.epoch;
    const authScope = captureStudioComicAuthScope();
    const source = latest.current.workspace;
    const documentId = source.getDocument().id;
    const documentGeneration = source.getDocumentGeneration();
    const controller = new AbortController();
    controllers.current.set(controller, epoch);
    const isCurrent = () => lifetime.current.active && lifetime.current.epoch === epoch && !controller.signal.aborted
      && studioComicAuthScopeIsCurrent(authScope) && source.getDocument().id === documentId && source.getDocumentGeneration() === documentGeneration;
    return {
      signal: controller.signal, isCurrent, epoch,
      assertCurrent: () => { if (!isCurrent()) throw new DOMException("문서가 바뀌어 요청을 중단했습니다.", "AbortError"); },
      close: () => { controllers.current.delete(controller); },
      abort: () => { controller.abort(); controllers.current.delete(controller); },
    };
  }, []);

  useEffect(() => {
    const epoch = lifetime.current.epoch;
    for (const [controller, requestEpoch] of controllers.current) {
      if (requestEpoch !== epoch) { controller.abort(); controllers.current.delete(controller); }
    }
    if (running.current && running.current.epoch !== epoch) {
      running.current = null;
      setBusy(false);
    }
  }, [identity]);

  const beginRun = (epoch: number) => {
    const run = { token: Symbol("story-request"), epoch };
    running.current = run; setBusy(true); setNotice(null);
    return run;
  };
  const finishRun = (run: { token: symbol; epoch: number }) => {
    if (running.current?.token !== run.token) return;
    running.current = null;
    if (lifetime.current.active && lifetime.current.epoch === run.epoch) setBusy(false);
  };

  useEffect(() => {
    if (workId && remixWorkId) { setEntryState("blocked"); setEntryError("편집할 작품과 리메이크 원작을 동시에 지정할 수 없습니다."); return; }
    if (!workId && !remixWorkId) { setEntryState("ready"); return; }
    if (!authReady) { setEntryState("loading"); return; }
    if (workId && !actorId) { setEntryState("blocked"); setEntryError("로그인한 뒤 내 서버 스토리를 열 수 있습니다."); return; }
    if (storageBlocked) {
      setEntryState("blocked"); setEntryError("현재 브라우저 원고를 보존하고 있습니다. 저장소 확인이나 복구 선택을 마친 뒤 서버 스토리를 열 수 있습니다."); return;
    }
    if (!storageReady) { setEntryState("loading"); return; }
    const scope = capture();
    const initialDocument = latest.current.workspace.getDocument();
    setEntryState("loading"); setEntryError("");
    void (async () => {
      const { getWork } = await import("@/platform/creator-client");
      scope.assertCurrent();
      const work = remixWorkId ? await loadStoryRemix(remixWorkId, scope) : await getWork(workId ?? "", scope.signal);
      scope.assertCurrent();
      if (!remixWorkId && actorId) assertOwnedStoryWork(work, actorId);
      const binding = initialDocument.cloudBinding;
      const keepLocal = remixWorkId
        ? initialDocument.remixSource?.workId === work.id
        : binding?.actorId === actorId && binding?.workId === work.id;
      if (latest.current.workspace.getDocument() !== initialDocument) throw new Error("서버 스토리를 읽는 동안 현재 작업이 바뀌었습니다. 편집을 보존했습니다. 다시 열어 주세요.");
      if (!keepLocal && latest.current.workspace.canReplaceInitialDocument()) {
        latest.current.workspace.replaceDocument(storyDocumentFromWork(work, actorId, Boolean(remixWorkId)));
      } else if (!keepLocal) {
        setNotice({ error: true, text: "편집하거나 복구한 브라우저 원고와 개인 기록을 보존했습니다. 서버 본문을 다시 열려면 이 원고를 백업한 뒤 새 작업에서 열어 주세요." });
      }
      if (keepLocal && binding && binding.revision !== work.revision) {
        setNotice({ error: true, text: "서버에는 다른 버전이 있습니다. 이 브라우저의 본문과 대화를 보존했습니다. 백업 후 최신 서버 작품을 다시 열어 주세요." });
      }
      const href = !remixWorkId ? storyPublicWorkHref(work) : null;
      setPublicLink(href ? { workId: work.id, href } : null);
      setEntryState("ready");
    })().catch((caught: unknown) => {
      if (scope.isCurrent()) { setEntryState("blocked"); setEntryError(caught instanceof Error ? caught.message : String(caught)); }
    }).finally(scope.close);
    return scope.abort;
  }, [actorId, authReady, capture, remixWorkId, retry, setNotice, storageBlocked, storageReady, workId]);

  const runSave = async (visibility?: "public" | "unlisted") => {
    if (running.current || entryState !== "ready" || latest.current.workspace.loading) return;
    if (!authReady || !actorId) { setNotice({ error: true, text: "로그인 상태를 확인한 뒤 서버에 저장하거나 게시할 수 있습니다." }); return; }
    const scope = capture();
    const document = latest.current.workspace.getDocument();
    const expectedInput = storyPublicationInputKey(document);
    const run = beginRun(scope.epoch);
    try {
      const saved = await saveStoryDraft(document, actorId, scope);
      scope.assertCurrent();
      const binding = storyCloudBinding(saved, actorId);
      let localWarning = "";
      const canonicalKey = storyWorkspaceStorageKey(storyServerWorkspaceId(actorId, saved.id));
      latest.current.workspace.update({ cloudBinding: binding });
      const cachedDocument = latest.current.workspace.getDocument();
      if (latest.current.workspace.key !== canonicalKey) {
        try {
          await preserveStoryServerCache(cachedDocument, serverCache, scope.isCurrent);
        } catch (caught) {
          scope.assertCurrent();
          localWarning = ` 개인 기록을 작품 전용 저장 위치에 복사하지 못했습니다. 현재 대화와 버전을 백업한 뒤 이동해 주세요. ${caught instanceof Error ? caught.message : "브라우저 저장 공간을 확인해 주세요."}`;
        }
      } else if (!await latest.current.workspace.saveNow()) {
        scope.assertCurrent();
        localWarning = " 현재 개인 기록의 브라우저 저장을 확인하지 못했습니다. 복구 상태를 확인하고 대화와 버전을 백업한 뒤 이동해 주세요.";
      }
      scope.assertCurrent();
      if (!localWarning && latest.current.workspace.getDocument() !== cachedDocument) {
        localWarning = " 개인 기록을 보관하는 동안 편집이 추가되어 현재 화면에 남겼습니다. 최신 본문·대화·버전을 함께 보관하려면 다시 저장해 주세요.";
      }
      if (!visibility) {
        const changed = storyPublicationInputKey(latest.current.workspace.getDocument()) !== expectedInput;
        setNotice({ error: false, text: `${changed
          ? "요청 당시 원고를 서버에 저장했습니다. 그 뒤 편집한 내용은 현재 화면에 남아 있으므로 다시 저장해 주세요."
          : "스토리를 서버에 저장했습니다. 개인 대화와 본문 버전은 로컬 백업에 보관합니다."}${localWarning}` });
        if (!localWarning) latest.current.onWorkSaved?.({ id: saved.id, revision: binding.revision });
        return;
      }
      const assertPublishInput = () => {
        scope.assertCurrent();
        if (storyPublicationInputKey(latest.current.workspace.getDocument()) !== expectedInput) {
          throw new Error("저장 중 원고나 표지가 바뀌어 게시를 중단했습니다. 현재 편집을 보존했습니다. 다시 게시해 주세요.");
        }
      };
      assertPublishInput();
      const { createWorkRelease } = await import("@/platform/creator-client");
      assertPublishInput();
      const release = await createWorkRelease(saved.id);
      assertPublishInput();
      if (release.workId !== saved.id || release.workRevision !== binding.revision) {
        throw new Error("릴리스의 원고 버전이 저장한 스토리와 다릅니다. 게시하지 않았습니다. 서버 작품을 확인해 주세요.");
      }
      if (release.state !== "approved") {
        setNotice({ error: false, text: "현재 저장본의 릴리스를 만들었습니다. 공동 작업자의 검토·승인이 필요합니다. 작품 관리에서 승인 후 게시해 주세요." });
        return;
      }
      const { publishWorkRelease } = await import("@/platform/creator-self-publishing-client");
      assertPublishInput();
      const publication = await publishWorkRelease(saved.id, release.id, { visibility });
      scope.assertCurrent();
      if (publication.workId !== saved.id || publication.releaseId !== release.id
        || publication.state !== "published" || publication.visibility !== visibility) {
        throw new Error("서버가 공개 완료를 확인하지 않았습니다. 작품 관리에서 게시 상태를 확인해 주세요.");
      }
      const publicSlug = visibility === "public" ? publication.canonicalSlug.trim() : "";
      setPublicLink({ workId: saved.id, href: creatorWorkHref(publicSlug || saved.id) });
      setNotice({ error: false, text: `${visibility === "public" ? "저장한 스토리 릴리스를 공개했습니다." : "저장한 스토리를 링크로 볼 수 있도록 게시했습니다."}${localWarning}` });
    } catch (caught) { if (scope.isCurrent()) setNotice({ error: true, text: caught instanceof Error ? caught.message : String(caught) }); }
    finally {
      scope.close(); finishRun(run);
    }
  };

  const unpublish = async () => {
    const binding = latest.current.workspace.getDocument().cloudBinding;
    if (running.current || !binding || !actorId || !authReady || binding.actorId !== actorId) return;
    const scope = capture();
    const run = beginRun(scope.epoch);
    try {
      const { getWork } = await import("@/platform/creator-client");
      scope.assertCurrent();
      assertOwnedStoryWork(await getWork(binding.workId, scope.signal), actorId);
      scope.assertCurrent();
      const { unpublishWork } = await import("@/platform/creator-self-publishing-client");
      scope.assertCurrent();
      const result = await unpublishWork(binding.workId);
      scope.assertCurrent();
      if (result.workId !== binding.workId || result.state !== "unpublished") throw new Error("서버가 게시 취소를 확인하지 않았습니다.");
      setPublicLink(null); setNotice({ error: false, text: "서버에서 스토리 게시를 취소했습니다." });
    } catch (caught) { if (scope.isCurrent()) setNotice({ error: true, text: caught instanceof Error ? caught.message : String(caught) }); }
    finally { scope.close(); finishRun(run); }
  };

  const findRemix = async (sourceId: string) => {
    if (running.current) return;
    const scope = capture();
    const previewIdentity = identity;
    const run = beginRun(scope.epoch); setRemixPreview(null);
    try {
      const work = await loadStoryRemix(sourceId.trim(), scope);
      scope.assertCurrent(); setRemixPreview({ identity: previewIdentity, work });
    } catch (caught) { if (scope.isCurrent()) setNotice({ error: true, text: caught instanceof Error ? caught.message : String(caught) }); }
    finally { scope.close(); finishRun(run); }
  };

  const binding = workspace.document.cloudBinding;
  return {
    busy, storageReady: !workspace.loading, entryState, entryError, notice: noticeState?.identity === identity ? noticeState : null, retryLoad: () => setRetry((value) => value + 1),
    saveDraft: () => runSave(), publish: (visibility: "public" | "unlisted") => runSave(visibility), unpublish, findRemix,
    savedWorkId: binding?.actorId === actorId ? binding?.workId ?? null : null,
    publicHref: publicLink && binding?.actorId === actorId && binding?.workId === publicLink.workId ? publicLink.href : null,
    remixPreview: remixPreview?.identity === identity ? remixPreview.work : null,
  };
}
