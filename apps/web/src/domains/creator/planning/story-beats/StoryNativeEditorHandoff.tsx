import { abortOnStudioComicAuthScopeChange, captureStudioComicAuthScope, studioComicAuthScopeIsCurrent } from "../../ai/studio-comic-auth-scope";
import { useEffect, useRef, useState } from "react";
import { useT } from "@/shared/lib/i18n";
import { useApp } from "@/shared/lib/store";
import { useSession } from "@/domains/auth/public/session/auth-session-store";
import type { EpisodePageEditor } from "../StudioEpisodeDocumentHandoff";
import { readStudioEpisodeDocumentTargets } from "../studio-episode-document-handoff";
import { readStoryNativeHandoff, storyHandoffOwner, verifyStoryHandoffImages, type StoryNativeHandoff } from "./story-native-editor-handoff";
import { appendStoryNativePages } from "./story-native-editor-pages";
import { storyNativeStageReferenceOfCut } from "./story-native-stage-reference";
import { storyDocumentContentKey } from "./story-document-validation";

export function StoryNativeEditorHandoff({ projectId, documentId, token, editor }: { projectId: string; documentId: string; token: string; editor: EpisodePageEditor }) {
  const t = useT();
  const { data: session } = useSession();
  const owner = session?.user?.id ?? "guest";
  const authGeneration = useApp((state) => state.authGeneration);
  const [source, setSource] = useState<StoryNativeHandoff | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const scope = JSON.stringify([owner, authGeneration, projectId, documentId, token]);
  const live = useRef(scope);
  const writable = useRef(editor.writable); writable.current = editor.writable;
  const applying = useRef<AbortController | null>(null);
  live.current = scope;
  useEffect(() => {
    const controller = new AbortController(); live.current = scope;
    const readAuthScope = captureStudioComicAuthScope();
    const releaseReadAuth = abortOnStudioComicAuthScopeChange(readAuthScope, controller);
    const currentRead = () => !controller.signal.aborted && studioComicAuthScopeIsCurrent(readAuthScope) && live.current === scope;
    setSource(null); setError(null); setBusy(false);
    void readStoryNativeHandoff(token, projectId, documentId, owner).then(async (value) => {
      if (!currentRead()) return;
      await verifyStoryHandoffImages(value.document, controller.signal);
      if (currentRead()) setSource(value);
    }).catch((cause: unknown) => { if (currentRead()) setError(cause instanceof Error ? cause.message : "원본 인계를 읽지 못했어요."); });
    return () => { releaseReadAuth(); controller.abort(); applying.current?.abort(); live.current = ""; };
  }, [scope, documentId, owner, projectId, token, attempt]);
  const imported = editor.pages.some((page) => page.id.startsWith(`story-${token}-`));
  async function apply() {
    if (!source || busy || !editor.writable || imported) return;
    setBusy(true); setError(null);
    const controller = new AbortController(); applying.current?.abort(); applying.current = controller;
    const authScope = captureStudioComicAuthScope();
    const releaseAuth = abortOnStudioComicAuthScopeChange(authScope, controller);
    const current = () => !controller.signal.aborted && studioComicAuthScopeIsCurrent(authScope) && live.current === scope && storyHandoffOwner() === owner && writable.current;
    try {
      const fresh = await readStoryNativeHandoff(token, projectId, documentId, owner);
      if (!current()) return;
      if (storyDocumentContentKey(fresh.document) !== storyDocumentContentKey(source.document)) throw new Error("저장된 원본이 바뀌었어요. 원본을 다시 읽고 확인해 주세요.");
      const nativeStage = fresh.document.cuts.some((cut) => storyNativeStageReferenceOfCut(cut))
        ? await import("./story-native-stage-handoff") : null;
      const prepared = nativeStage ? await nativeStage.prepareStoryNativeStagePages(fresh, { signal: controller.signal, current }, editor.pages) : null;
      if (!current()) return;
      const target = readStudioEpisodeDocumentTargets(window.localStorage, projectId).documents.find((entry) => entry.id === documentId);
      if (!target) throw new Error("현재 원고의 편집 대상을 확인하지 못했어요.");
      const applied = editor.apply((pages) => {
        if (!current()) return null;
        return nativeStage && prepared
          ? nativeStage.appendPreparedStoryNativeStagePages(pages, fresh, prepared, target.width ?? undefined)
          : appendStoryNativePages(pages, fresh, target.width ?? undefined);
      });
      if (!applied) throw new Error("현재 원고에 적용할 수 없어요. 편집 권한·페이지 한도·기존 적용 여부를 확인해 주세요.");
      setNotice(t("story.handoff.applied", "원본과 편집 가능한 대사를 새 페이지에 추가했어요. 전체 제작 메모는 숨김 레이어에 보관했고 실행 취소로 되돌릴 수 있어요."));
    } catch (cause) { if (current()) setError(cause instanceof Error ? cause.message : "원본 인계를 적용하지 못했어요."); }
    finally { releaseAuth(); controller.abort(); if (applying.current === controller) { applying.current = null; if (live.current === scope) setBusy(false); } }
  }
  const button = "min-h-11 rounded-lg border border-line px-3 text-xs focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50";
  return <aside className="fixed bottom-24 right-3 z-[31] max-h-[50dvh] w-[min(calc(100vw-1.5rem),26rem)] space-y-3 overflow-y-auto rounded-xl border border-line bg-card p-3 text-sm text-fg shadow-lg [word-break:keep-all]" aria-label={t("story.handoff.label", "콘티 원본 인계")} data-testid="story-native-handoff">
    <h2 className="font-semibold">{t("story.handoff.label", "콘티 원본 인계")}</h2>
    {source ? <p>{source.document.title} · {source.document.cuts.length}컷 · {source.document.cuts.filter((cut) => cut.generatedImage).length}장 {t("story.handoff.images", "원본 이미지")}</p> : !error ? <p role="status">{t("story.handoff.loading", "저장된 원본을 확인하는 중…")}</p> : null}
    <button type="button" className={button} disabled={!source || busy || !editor.writable || imported} onClick={() => { void apply(); }}>{imported ? t("story.handoff.alreadyApplied", "이 인계는 원고에 적용됨") : t("story.handoff.append", "기존 원고 뒤에 새 페이지 추가")}</button>
    {error ? <><p role="alert">{error}</p><button type="button" className={button} onClick={() => setAttempt((value) => value + 1)}>{t("story.handoff.retry", "원본 다시 읽기")}</button></> : null}
    {notice ? <p role="status">{notice}</p> : null}
  </aside>;
}
