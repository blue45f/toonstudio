import { useEffect, useId, useRef, useState } from "react";

import type { StoryGenerationRequest } from "./StudioStoryWorkspace";
import { compileTgConceptsToPrompt } from "./story-cut-splitter-suite";
import { appendStoryConversation, applyStoryProposal, recordStoryRevision, storyContinuationText, storyProposalForTurn } from "./story-workspace-conversation";
import { assertStoryWorkspaceBudget, type StoryConversationIntent, type StoryWorkspaceDocument } from "./story-workspace-document";
import { abortOnStudioComicAuthScopeChange, captureStudioComicAuthScope, studioComicAuthScopeIsCurrent } from "./studio-comic-auth-scope";

import { useT } from "@/shared/lib/i18n";

import { STORY_FIELD_CLASS as fieldClass, STORY_BUTTON_CLASS as buttonClass, STORY_PRIMARY_CLASS as primaryClass } from "./story-workspace-ui";

export function StudioStoryConversation({ story, onUpdate, onGenerate }: {
  readonly story: StoryWorkspaceDocument;
  readonly onUpdate: (patch: Partial<StoryWorkspaceDocument>) => void;
  readonly onGenerate: (request: StoryGenerationRequest) => Promise<string>;
}) {
  const t = useT();
  const id = useId();
  const latest = useRef(story);
  latest.current = story;
  const active = useRef(true);
  const request = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ error: boolean; text: string } | null>(null);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; request.current?.abort(); };
  }, []);
  const failure = (caught: unknown) => setNotice({ error: true, text: caught instanceof Error ? caught.message : String(caught) });
  const generate = async (intent: StoryConversationIntent) => {
    const continuing = intent === "continue";
    const prompt = continuing && !story.prompt.trim()
      ? t("studio.story.defaultContinuation", "현재 본문에 이어서 다음 장면을 써 주세요.") : story.prompt;
    if (request.current || !prompt.trim() || (continuing && !story.canvasText.trim())) return;
    const controller = new AbortController();
    const auth = captureStudioComicAuthScope();
    request.current = controller;
    const unsubscribe = abortOnStudioComicAuthScopeChange(auth, controller);
    controller.signal.addEventListener("abort", unsubscribe, { once: true });
    setBusy(true); setNotice(null);
    try {
      if (prompt.length > 6000) throw new Error(t("studio.story.promptLimit", "생성 요청은 6,000자 이하로 입력해 주세요."));
      const output = await onGenerate({
        prompt: `${compileTgConceptsToPrompt(story.agentCategory, story.concepts)}\n\n${prompt}`,
        agentCategory: story.agentCategory, concepts: story.concepts, canvasText: story.canvasText,
        intent, conversation: story.conversation, signal: controller.signal,
      });
      if (!active.current || request.current !== controller || controller.signal.aborted || !studioComicAuthScopeIsCurrent(auth)) return;
      if (!output.trim()) throw new Error(t("studio.story.emptyGeneration", "생성된 본문이 없습니다. 요청을 바꾸어 다시 시도해 주세요."));
      const response = continuing ? storyContinuationText(story.canvasText, output) : output;
      onUpdate(appendStoryConversation(latest.current, { intent, prompt, response, basisRevision: story.bodyRevision }));
      setNotice({ error: false, text: continuing ? t("studio.story.continuationReady", "새 문단을 검토하고 필요하면 수정한 뒤 본문 끝에 추가하세요.")
          : intent === "question" ? t("studio.story.questionAnswered", "추가 질문의 답변을 대화에 보관했습니다. 본문은 그대로입니다.")
          : t("studio.story.generated", "생성 결과를 확인한 뒤 본문에 적용해 주세요.") });
    } catch (caught) { if (active.current && !controller.signal.aborted && studioComicAuthScopeIsCurrent(auth)) failure(caught); }
    finally {
      controller.signal.removeEventListener("abort", unsubscribe);
      unsubscribe();
      if (request.current === controller) { request.current = null; if (active.current) setBusy(false); }
    }
  };
  const appending = story.generatedMode === "append";
  const stale = story.generatedBasisRevision !== null && story.generatedBasisRevision !== story.bodyRevision;
  return <div className="flex min-w-0 flex-col gap-2">
    <div className="flex flex-wrap gap-1">
      <button type="button" className={primaryClass} disabled={busy || !story.prompt.trim()} onClick={() => { void generate("generate"); }}>{busy ? t("studio.story.generating", "생성 중…") : t("studio.story.generate", "AI 스토리 생성")}</button>
      <button type="button" className={buttonClass} disabled={busy || !story.canvasText.trim()} onClick={() => { void generate("continue"); }}>{t("studio.story.continue", "계속 작성")}</button>
      <button type="button" className={buttonClass} disabled={busy || !story.prompt.trim()} onClick={() => { void generate("question"); }}>{t("studio.story.followup", "추가 질문")}</button>
      <button type="button" className={buttonClass} disabled={busy || !story.prompt.trim() || !story.canvasText.trim()} onClick={() => { void generate("revise"); }}>{t("studio.story.requestRevision", "수정 요청")}</button>
      {busy && <button type="button" className={buttonClass} onClick={() => {
        request.current?.abort(); request.current = null; setBusy(false);
      }}>{t("studio.story.cancelGeneration", "생성 취소")}</button>}
    </div>
    {notice && <p role={notice.error ? "alert" : "status"} className={notice.error ? "text-danger" : "text-fg-2"}>{notice.text}</p>}
    {(story.generatedText || appending) && <div className="flex flex-col gap-1">
      <label htmlFor={`${id}-generated`}>{appending ? t("studio.story.continuationReview", "이어 쓸 문단 검토") : t("studio.story.generationResult", "생성 결과 검토")}</label>
      <textarea id={`${id}-generated`} className={fieldClass} rows={6} value={story.generatedText} onChange={(event) => onUpdate({ generatedText: event.target.value })} />
      {stale && <p role="status">{t("studio.story.proposalStale", "이 수정안을 요청한 뒤 본문이 변경되었습니다. 바뀐 본문으로 다시 요청하면 현재 편집을 안전하게 이어갈 수 있습니다.")}</p>}
      <button type="button" className={buttonClass} disabled={stale || !story.generatedText.trim()} onClick={() => {
        try { onUpdate(applyStoryProposal(latest.current)); setNotice(null); } catch (caught) { failure(caught); }
      }}>{appending ? t("studio.story.appendContinuation", "본문 끝에 추가") : t("studio.story.useGenerated", "검토한 결과로 본문 바꾸기")}</button>
      {appending && <button type="button" className={buttonClass} onClick={() => {
        onUpdate({ generatedText: "", generatedBasisRevision: null, generatedMode: "replace" }); setNotice(null);
      }}>{t("studio.story.dismissContinuation", "이어 쓰기 검토 닫기")}</button>}
    </div>}
    <details className="rounded border border-line p-2">
      <summary className="min-h-11 cursor-pointer font-semibold">{t("studio.story.conversation", { count: story.conversation.length }, "작성 대화 {count}개")}</summary>
      <p className="text-xs text-fg-3">{t("studio.story.conversationPrivacy", "최근 40개 대화를 이 브라우저와 백업에 보관합니다. 게시물에는 포함하지 않으며, AI 요청에는 길이 한도 안의 최근 대화를 참고합니다.")}</p>
      <ol className="flex min-w-0 flex-col gap-2">
        {story.conversation.map((turn) => <li key={turn.id} className="rounded border border-line p-2">
          <p className="whitespace-pre-wrap break-words font-semibold">{turn.prompt}</p>
          <p className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-words">{turn.response}</p>
          {turn.intent !== "question" && <button type="button" className={`${buttonClass} mt-2`} onClick={() => {
            onUpdate(storyProposalForTurn(turn)); setNotice(null);
          }}>{turn.intent === "continue" ? t("studio.story.reopenContinuation", "이어 쓸 문단 다시 열기") : t("studio.story.reopenProposal", "수정안으로 다시 열기")}</button>}
        </li>)}
      </ol>
      {story.conversation.length > 0 && <button type="button" className={`${buttonClass} mt-2`} onClick={() => onUpdate({ conversation: [] })}>{t("studio.story.clearConversation", "대화 기록 지우기")}</button>}
    </details>
    <details className="rounded border border-line p-2">
      <summary className="min-h-11 cursor-pointer font-semibold">{t("studio.story.revisions", "본문 버전과 복원")}</summary>
      <p className="text-xs text-fg-3">{t("studio.story.revisionHelp", "수정안 적용·버전 복원 전 본문과 직접 보관한 본문을 최근 10개까지 남깁니다. 표지·대화·설정은 복원 시 유지합니다.")}</p>
      <button type="button" className={buttonClass} disabled={!story.canvasText.trim()} onClick={() => {
        try { onUpdate({ revisions: recordStoryRevision(latest.current, "manual") }); } catch (caught) { failure(caught); }
      }}>{t("studio.story.saveRevision", "현재 본문 버전 보관")}</button>
      {story.revisions.map((revision, index) => <details key={revision.id} className="mt-2 rounded border border-line p-2">
        <summary className="min-h-11 cursor-pointer">{t("studio.story.revisionEntry", { count: index + 1, date: new Date(revision.createdAt).toLocaleString() }, "{count}번 본문 · {date}")}</summary>
        <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words font-sans">{revision.body}</pre>
        <button type="button" className={buttonClass} aria-label={t("studio.story.restoreRevisionLabel", { count: index + 1 }, "{count}번 본문 버전 복원")} onClick={() => {
          try {
            const patch = { canvasText: revision.body, revisions: recordStoryRevision(latest.current, "restore") };
            assertStoryWorkspaceBudget({ ...latest.current, ...patch }); onUpdate(patch);
          } catch (caught) { failure(caught); }
        }}>{t("studio.story.restoreRevision", "이 버전 복원")}</button>
      </details>)}
      {story.revisions.length > 0 && <button type="button" className={`${buttonClass} mt-2`} onClick={() => onUpdate({ revisions: [] })}>{t("studio.story.clearRevisions", "보관한 본문 버전 지우기")}</button>}
    </details>
  </div>;
}
